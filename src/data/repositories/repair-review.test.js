import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getRepairReviewRepository } from './repairReviewRepository';

// Cliente falso encadenable: registra cada llamada y responde según la tabla consultada.
const state = vi.hoisted(() => ({ calls: [], responses: {}, rpc: vi.fn(), signed: vi.fn() }));
vi.mock('@/lib/supabase', () => {
  const builder = (table) => {
    const call = { table, ops: [] };
    state.calls.push(call);
    const chain = new Proxy({}, {
      get: (_, prop) => {
        if (prop === 'then') {
          return (resolve, reject) => {
            const r = state.responses[table];
            const out = typeof r === 'function' ? r(call) : r;
            return Promise.resolve(out ?? { data: [], error: null }).then(resolve, reject);
          };
        }
        return (...args) => {
          call.ops.push([prop, ...args]);
          return chain;
        };
      },
    });
    return chain;
  };
  return {
    supabase: {
      from: builder,
      rpc: (...a) => state.rpc(...a),
      storage: { from: (bucket) => ({ createSignedUrl: (...a) => state.signed(bucket, ...a) }) },
    },
  };
});

const repo = getRepairReviewRepository();
const ok = (data) => ({ data, error: null });
const callsOf = (table) => state.calls.filter((c) => c.table === table);

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.rpc.mockReset();
  state.signed.mockReset();
  state.signed.mockImplementation(async (_b, path) => ({ data: { signedUrl: `https://x/${path}` }, error: null }));
});

const damageRow = (id, over = {}) => ({
  id, status: 'finalizado', blade_position: 'B',
  turbine: { name: 'WTG-07' }, location: { code: 'root-LE' }, damage_type: { name: 'Erosión' },
  project: { code: 'PE-1-26', name: 'Proyecto Uno', client: { name: 'Eólica del Golfo' } },
  ...over,
});

describe('listQueue', () => {
  it('agrupa por daño, cuenta pendientes, toma al técnico del envío más reciente y ordena lo más viejo primero', async () => {
    state.responses.process_runs = ok([
      { damage_id: 'd1', collaborator_id: 'c1', submitted_at: '2026-12-02T10:00:00Z', updated_at: '2026-12-02T10:00:00Z' },
      { damage_id: 'd1', collaborator_id: 'c2', submitted_at: '2026-12-03T10:00:00Z', updated_at: '2026-12-03T10:00:00Z' },
      { damage_id: 'd2', collaborator_id: 'c1', submitted_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' },
    ]);
    state.responses.repair_damages = ok([damageRow('d1'), damageRow('d2', { blade_position: 'A' })]);
    state.responses.collaborators = ok([{ id: 'c1', full_name: 'Ana' }, { id: 'c2', full_name: 'Luis' }]);

    const q = await repo.listQueue();
    expect(q.map((i) => i.damageId)).toEqual(['d2', 'd1']);
    expect(q[1]).toEqual({
      damageId: 'd1', projectCode: 'PE-1-26', projectName: 'Proyecto Uno', turbine: 'WTG-07', blade: 'B',
      location: 'root-LE', damageType: 'Erosión', technician: 'Luis', lastSubmittedAt: '2026-12-03T10:00:00Z', pendingSince: '2026-12-02T10:00:00Z', timeZone: null, pending: 2, readyToRelease: false,
    });
    expect(q[0].technician).toBe('Ana');
    const runs = callsOf('process_runs')[0];
    expect(runs.ops.find((o) => o[0] === 'eq')).toEqual(['eq', 'status', 'ENVIADO_A_CALIDAD']);
  });

  it('sin procesos enviados ni daños listos devuelve vacío', async () => {
    state.responses.process_runs = ok([]);
    state.responses.repair_damages = ok([]);
    expect(await repo.listQueue()).toEqual([]);
  });

  it('espera desde el envío más antiguo (sin importar el orden de llegada) y lleva la zona horaria del proyecto', async () => {
    state.responses.process_runs = ok([
      { damage_id: 'd1', collaborator_id: 'c1', submitted_at: '2026-12-03T10:00:00Z', updated_at: '2026-12-09T10:00:00Z' },
      { damage_id: 'd1', collaborator_id: 'c1', submitted_at: null, updated_at: '2026-12-01T10:00:00Z' },
    ]);
    state.responses.repair_damages = ok([damageRow('d1', { project: { code: 'PE-1-26', name: 'Uno', time_zone: 'America/Tijuana' } })]);
    state.responses.collaborators = ok([{ id: 'c1', full_name: 'Ana' }]);
    expect((await repo.listQueue())[0]).toMatchObject({ pendingSince: '2026-12-01T10:00:00Z', lastSubmittedAt: '2026-12-03T10:00:00Z', timeZone: 'America/Tijuana' });
  });

  const rr = (status, at = '2026-12-05T10:00:00Z') => ({ status, collaborator_id: 'c1', submitted_at: at, updated_at: at });
  const readyRow = (id, runs, over = {}) => damageRow(id, { is_archived: false, runs, signoffs: [], ...over });
  const readyQueue = async (rows) => {
    state.responses.process_runs = ok([]);
    state.responses.repair_damages = ok(rows);
    state.responses.collaborators = ok([{ id: 'c1', full_name: 'Ana' }]);
    return repo.listQueue();
  };

  it('daños listos para liberar: finalizado, todos APROBADO (NO_REALIZADO no cuenta), sin firma calidad', async () => {
    const q = await readyQueue([
      readyRow('ok', [rr('APROBADO'), rr('NO_REALIZADO')]),
      readyRow('signed', [rr('APROBADO')], { signoffs: [{ signer_role: 'calidad' }] }),
      readyRow('otra-firma', [rr('APROBADO')], { signoffs: [{ signer_role: 'coordinador' }] }),
      readyRow('rechazado', [rr('APROBADO'), rr('RECHAZADO')]),
      readyRow('enviado', [rr('APROBADO'), rr('ENVIADO_A_CALIDAD')]),
      readyRow('borrador', [rr('APROBADO'), rr('BORRADOR')]),
      readyRow('solo-no-realizado', [rr('NO_REALIZADO')]),
      readyRow('sin-runs', []),
      readyRow('archivado', [rr('APROBADO')], { is_archived: true }),
      readyRow('no-finalizado', [rr('APROBADO')], { status: 'en_proceso' }),
    ]);
    expect(q.map((i) => i.damageId)).toEqual(['ok', 'otra-firma']);
    expect(q[0]).toMatchObject({ pending: 0, pendingSince: null, readyToRelease: true, technician: 'Ana', projectCode: 'PE-1-26' });
    const call = callsOf('repair_damages')[0];
    expect(call.ops).toEqual(expect.arrayContaining([['eq', 'status', 'finalizado'], ['eq', 'is_archived', false]]));
  });

  it('los listos para liberar van después de los pendientes', async () => {
    state.responses.process_runs = ok([{ damage_id: 'p1', collaborator_id: 'c1', submitted_at: '2026-12-09T10:00:00Z', updated_at: '2026-12-09T10:00:00Z' }]);
    state.responses.repair_damages = (call) => (call.ops.some((o) => o[0] === 'in')
      ? ok([damageRow('p1')])
      : ok([readyRow('r1', [rr('APROBADO', '2026-12-01T10:00:00Z')])]));
    state.responses.collaborators = ok([{ id: 'c1', full_name: 'Ana' }]);
    const q = await repo.listQueue();
    expect(q.map((i) => [i.damageId, i.readyToRelease])).toEqual([['p1', false], ['r1', true]]);
  });

  it('pagina los daños listos con orden estable', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => readyRow(`a${i}`, [rr('ENVIADO_A_CALIDAD')]));
    let n = 0;
    state.responses.process_runs = ok([]);
    state.responses.repair_damages = () => ok(n++ === 0 ? full : [readyRow('z', [rr('APROBADO')])]);
    state.responses.collaborators = ok([{ id: 'c1', full_name: 'Ana' }]);
    const q = await repo.listQueue();
    expect(q.map((i) => i.damageId)).toEqual(['z']);
    const calls = callsOf('repair_damages');
    expect(calls).toHaveLength(2);
    expect(calls[0].ops).toEqual(expect.arrayContaining([['order', 'id'], ['range', 0, 999]]));
    expect(calls[1].ops).toEqual(expect.arrayContaining([['range', 1000, 1999]]));
  });

  it('propaga el error de la base', async () => {
    state.responses.process_runs = { data: null, error: { message: 'sin permiso' } };
    await expect(repo.listQueue()).rejects.toThrow('sin permiso');
  });
});

const run = (over = {}) => ({
  id: 'r1', damage_id: 'd1', process_id: 1, collaborator_id: 'c1', status: 'APROBADO', params: {}, submitted_at: '2026-12-02T10:00:00Z',
  attempt: 1, quality_comment: null, quality_reviewed_at: null, process: { name: 'Evaluación' }, ...over,
});

const consumption = (id, over = {}) => ({
  id, material_id: 'm1', quantity: '1', unit: 'kg', lot_serial: 'L-1', comment: 'ok', photo_storage_path: null, photo_captured_at: null,
  recorded_by: 'c1', recorded_at: '2026-12-30T14:00:00Z', process_id: 1, material: { code: 'M1', name: 'Resina' }, process: { name: 'Evaluación', sort_order: 1 }, zone: null, ...over,
});

const setupDetail = (runs, extra = {}) => {
  state.responses.repair_damages = ok([damageRow('d1')]);
  state.responses.process_runs = ok(runs);
  state.responses.collaborators = ok([{ id: 'c1', full_name: 'Ana' }]);
  state.responses.repair_parameters = ok([
    { parameter_code: 'temp', unit: '°C', description: 'Temperatura', value_type: 'numeric' },
  ]);
  state.responses.process_run_corrections = ok([]);
  state.responses.staff_members = ok([]);
  state.responses.photos = ok([]);
  state.responses.repair_material_consumptions = ok([]);
  state.responses.repair_damage_signoffs = ok([]);
  Object.assign(state.responses, extra);
};

describe('getDamageReview', () => {
  it('devuelve null si el daño no existe', async () => {
    state.responses.repair_damages = ok([]);
    expect(await repo.getDamageReview('x')).toBeNull();
  });

  it('excluye NO_REALIZADO, ordena por proceso y etiqueta parámetros', async () => {
    setupDetail([
      run({ id: 'r2', process_id: 2, status: 'APROBADO', params: { temp: 21, otro: 'x' } }),
      run({ id: 'r1', process_id: 1, status: 'APROBADO' }),
      run({ id: 'r3', process_id: 3, status: 'NO_REALIZADO' }),
    ]);
    const d = await repo.getDamageReview('d1');
    expect(d.processes.map((p) => p.runId)).toEqual(['r1', 'r2']);
    expect(d.processes[1].values).toEqual([
      { key: 'temp', label: 'Temperatura', unit: '°C', valueType: 'numeric', value: 21, correction: null },
      { key: 'otro', label: 'otro', unit: null, valueType: null, value: 'x', correction: null },
    ]);
    expect(d.processes[0].technician).toBe('Ana');
    expect(d.damage).toMatchObject({ id: 'd1', blade: 'B', status: 'finalizado', released: false, releasedAt: null, turbine: 'WTG-07' });
    expect(callsOf('repair_parameters')[0].ops.find((o) => o[0] === 'select')[1]).toContain('value_type');
  });

  it('ordena los procesos por sort_order del catálogo (y luego por id), no por id', async () => {
    // RN (id 4) va en el lugar 5 y EN (id 5) en el 4
    setupDetail([
      run({ id: 'rn', process_id: 4, process: { name: 'Reemplazo De Núcleo', sort_order: 5 } }),
      run({ id: 'en', process_id: 5, process: { name: 'Eliminación Del Núcleo', sort_order: 4 } }),
      run({ id: 'epdr', process_id: 1, process: { name: 'Evaluación', sort_order: 1 } }),
      run({ id: 'empate-b', process_id: 9, process: { name: 'B', sort_order: 9 } }),
      run({ id: 'empate-a', process_id: 8, process: { name: 'A', sort_order: 9 } }),
    ]);
    const d = await repo.getDamageReview('d1');
    expect(d.processes.map((p) => p.runId)).toEqual(['epdr', 'en', 'rn', 'empate-a', 'empate-b']);
    expect(callsOf('process_runs')[0].ops.find((o) => o[0] === 'select')[1]).toContain('repair_processes(name, sort_order)');
  });

  it('«antes» es el valor original de la app (la primera corrección); quién y cuándo, de la última', async () => {
    setupDetail([run({ status: 'ENVIADO_A_CALIDAD', params: { temp: 25 } })], {
      process_run_corrections: ok([
        { run_id: 'r1', param_key: 'temp', old_value: 22, new_value: 25, corrected_by: 'u2', corrected_at: '2026-12-05T10:00:00Z' },
        { run_id: 'r1', param_key: 'temp', old_value: 20, new_value: 22, corrected_by: 'u1', corrected_at: '2026-12-04T10:00:00Z' },
      ]),
      staff_members: ok([{ user_id: 'u1', full_name: 'Revisor Uno' }]),
    });
    const d = await repo.getDamageReview('d1');
    expect(d.processes[0].values[0].correction).toEqual({ oldValue: 20, by: 'u2', at: '2026-12-05T10:00:00Z' });
  });

  it('sin marca de corrección si el valor actual ya no es el que dejó Calidad (la app lo reenvió)', async () => {
    setupDetail([run({ status: 'ENVIADO_A_CALIDAD', params: { temp: 30, nota: 'bien' } })], {
      process_run_corrections: ok([
        { run_id: 'r1', param_key: 'temp', old_value: 20, new_value: 25, corrected_by: 'u1', corrected_at: '2026-12-04T10:00:00Z' },
        { run_id: 'r1', param_key: 'nota', old_value: 'mal', new_value: 'bien', corrected_by: 'u1', corrected_at: '2026-12-04T10:00:00Z' },
      ]),
    });
    const d = await repo.getDamageReview('d1');
    expect(d.processes[0].values.find((v) => v.key === 'temp').correction).toBeNull();
    expect(d.processes[0].values.find((v) => v.key === 'nota').correction).toEqual({ oldValue: 'mal', by: 'u1', at: '2026-12-04T10:00:00Z' });
  });

  it('usa el nombre del revisor cuando existe', async () => {
    setupDetail([run({ params: { temp: 25 } })], {
      process_run_corrections: ok([{ run_id: 'r1', param_key: 'temp', old_value: 20, new_value: 25, corrected_by: 'u1', corrected_at: '2026-12-04T10:00:00Z' }]),
      staff_members: ok([{ user_id: 'u1', full_name: 'Revisor Uno' }]),
    });
    const d = await repo.getDamageReview('d1');
    expect(d.processes[0].values[0].correction.by).toBe('Revisor Uno');
  });

  it('una entrada por consumo no anulado, con lote, comentario, proceso, zona, técnico y foto firmada', async () => {
    setupDetail([run()], {
      collaborators: ok([{ id: 'c1', full_name: 'Ana' }, { id: 'c2', full_name: 'Beto' }]),
      repair_material_consumptions: ok([
        consumption('k2', { process: { name: 'Laminación', sort_order: 6 }, zone: { location: { code: 'Tip-LE' } }, recorded_by: 'c2', recorded_at: '2026-12-30T10:00:00Z' }),
        consumption('k1', { quantity: '0.25', lot_serial: ' NA ', comment: '  ', photo_storage_path: 'field-photos/p1/d1/materiales/k1.jpg', photo_captured_at: '2026-12-30T14:00:07Z' }),
      ]),
    });
    const d = await repo.getDamageReview('d1');
    expect(d.materials).toEqual([
      { id: 'k1', code: 'M1', name: 'Resina', quantity: 0.25, unit: 'kg', lot: 'NA', comment: null, process: { number: 1, name: 'Evaluación' }, zone: null,
        technician: 'Ana', at: '2026-12-30T14:00:00Z', photo: { url: 'https://x/p1/d1/materiales/k1.jpg', capturedAt: '2026-12-30T14:00:07Z' } },
      { id: 'k2', code: 'M1', name: 'Resina', quantity: 1, unit: 'kg', lot: 'L-1', comment: 'ok', process: { number: 6, name: 'Laminación' }, zone: 'Tip-LE',
        technician: 'Beto', at: '2026-12-30T10:00:00Z', photo: null },
    ]);
    expect(state.signed).toHaveBeenCalledWith('field-photos', 'p1/d1/materiales/k1.jpg', 3600);
    const call = callsOf('repair_material_consumptions')[0];
    expect(call.ops).toContainEqual(['eq', 'voided', false]);
  });

  it('un consumo sin proceso, sin material en el catálogo o con foto que no se puede firmar no rompe', async () => {
    setupDetail([run()], {
      repair_material_consumptions: ok([consumption('k1', { material: null, process_id: null, process: null, recorded_by: 'otro', photo_storage_path: 'field-photos/x.jpg' })]),
    });
    state.signed.mockResolvedValue({ data: null, error: { message: '400' } });
    const d = await repo.getDamageReview('d1');
    expect(d.materials[0]).toMatchObject({ code: null, name: null, process: null, technician: null, photo: { url: null } });
  });

  it('distingue el consumo general (sin proceso) del que tiene un proceso que falta en el catálogo', async () => {
    setupDetail([run()], { repair_material_consumptions: ok([consumption('k1', { process_id: null, process: null }), consumption('k2', { process_id: 99, process: null })]) });
    const { materials } = await repo.getDamageReview('d1');
    expect(materials.map((m) => m.process)).toEqual([null, { number: null, name: null }]);
  });

  it('pide exactamente las columnas que usa de materiales, fotos y herramientas', async () => {
    setupDetail([run()], { repair_damage_tools: ok([{ tool_id: 1, is_used: true }]) });
    await repo.getDamageReview('d1');
    const selectOf = (table) => callsOf(table)[0].ops.find((o) => o[0] === 'select')[1].replace(/\s+/g, ' ');
    expect(selectOf('repair_material_consumptions')).toBe(
      'id, material_id, quantity, unit, lot_serial, comment, photo_storage_path, photo_captured_at, recorded_by, recorded_at, process_id, '
      + 'material:materials(code, name), process:repair_processes(name, sort_order), zone:repair_damage_zones(location:repair_locations(code))');
    expect(selectOf('photos')).toBe('id, process_id, zone_id, photo_type_id, storage_path, captured_at, quality_rejected, type:repair_photo_types(name, sort_order)');
    expect(selectOf('repair_damage_zones')).toBe('id, is_active, location:repair_locations(code)');
    expect(selectOf('repair_damage_tool_kits')).toBe('kit_code, includes_optional, confirmed_by, confirmed_at');
    expect(selectOf('repair_damage_tools')).toBe('tool_id, is_used');
    expect(selectOf('tools')).toBe('id, category, name, brand_model, serial_number, sort_order, is_active');
    expect(selectOf('process_runs')).toContain('zone_id');
  });

  it('total solo de los materiales con dos o más consumos en la misma unidad', async () => {
    setupDetail([run()], {
      repair_material_consumptions: ok([
        consumption('k1', { quantity: '1.5' }), consumption('k2', { quantity: '2' }), consumption('k3', { unit: 'lts' }),
        consumption('k4', { material_id: 'm2', material: { code: 'M2', name: 'Fibra' } }),
      ]),
    });
    expect((await repo.getDamageReview('d1')).materialTotals).toEqual([{ code: 'M1', name: 'Resina', unit: 'kg', quantity: 3.5 }]);
  });

  it('da la zona horaria del proyecto', async () => {
    setupDetail([run()]);
    state.responses.repair_damages = ok([damageRow('d1', { project: { code: 'PE', time_zone: 'America/Tijuana' } })]);
    expect((await repo.getDamageReview('d1')).damage.timeZone).toBe('America/Tijuana');
    expect(callsOf('repair_damages')[0].ops.find((o) => o[0] === 'select')[1]).toContain('time_zone');
  });

  it('la unidad sale del catálogo aunque la app mande la clave en mayúsculas; etiqueta y tipo no cambian', async () => {
    setupDetail([run({ params: { PROFUNDIDAD: '100', POSICION: '4 m' } })]);
    state.responses.repair_parameters = (call) => ok([
      { parameter_code: 'profundidad', unit: 'mm', description: 'Profundidad del daño', value_type: 'numeric' },
    ].filter((p) => call.ops.find((o) => o[0] === 'in')[2].includes(p.parameter_code)));
    const d = await repo.getDamageReview('d1');
    expect(d.processes[0].values).toEqual([
      { key: 'PROFUNDIDAD', label: 'PROFUNDIDAD', unit: 'mm', valueType: null, value: '100', correction: null },
      { key: 'POSICION', label: 'POSICION', unit: null, valueType: null, value: '4 m', correction: null },
    ]);
  });

  it.each([
    ['EXTRACCION_MAXIMA_CW', 'extraccion_max_cw'], ['EXTRACCION_MINIMA_SW', 'extraccion_min_sw'], ['TEMPERATURA_CURADO', 'temp_curado'],
    ['INICIO_TEMPERATURA_CURADO', 'temp_inicio_curado'], ['TEMPERATURA_MEDIA_CURADO', 'temp_media_curado'], ['TEMPERATURA_FIN_CURADO', 'temp_fin_curado'],
  ])('la unidad de %s es la de %s, sin cambiar etiqueta ni tipo', async (key, code) => {
    setupDetail([run({ params: { [key]: '7' } })]);
    state.responses.repair_parameters = (call) => ok([{ parameter_code: code, unit: 'u', description: 'Nota técnica', value_type: 'numeric' }]
      .filter((p) => call.ops.find((o) => o[0] === 'in')[2].includes(p.parameter_code)));
    const d = await repo.getDamageReview('d1');
    expect(d.processes[0].values).toEqual([{ key, label: key, unit: 'u', valueType: null, value: '7', correction: null }]);
  });

  describe('el mismo proceso en varias zonas', () => {
    const zones = ok([{ id: 'zB', is_active: true, location: { code: 'Tip-LE' } }, { id: 'zA', is_active: true, location: { code: 'Mid-TE' } }]);
    const photo = (id, processId, zoneId, over = {}) => ({
      id, process_id: processId, zone_id: zoneId, photo_type_id: 2, storage_path: `field-photos/${id}.jpg`, captured_at: '2026-12-21T10:00:00Z', type: { name: 'Lijado', sort_order: 2 }, ...over,
    });

    it('cada fila lleva su zona y solo las fotos de su proceso y su zona; primero el daño principal', async () => {
      setupDetail([run({ id: 'rB', zone_id: 'zB' }), run({ id: 'rA', zone_id: 'zA' }), run({ id: 'r0', zone_id: null }), run({ id: 'r2', process_id: 2, zone_id: 'zB' })], {
        repair_damage_zones: zones,
        photos: ok([photo('f0', 1, null), photo('fB', 1, 'zB'), photo('f2', 2, 'zB')]),
      });
      const d = await repo.getDamageReview('d1');
      expect(d.damage.hasZones).toBe(true);
      expect(d.processes.map((p) => [p.runId, p.zone, p.photos.map((f) => f.id)])).toEqual([
        ['r0', null, ['f0']], ['rA', { code: 'Mid-TE' }, []], ['rB', { code: 'Tip-LE' }, ['fB']], ['r2', { code: 'Tip-LE' }, ['f2']],
      ]);
      expect(callsOf('repair_damage_zones')[0].ops).toContainEqual(['eq', 'damage_id', 'd1']);
    });

    it('sin zonas, o solo con zonas quitadas que no se usaron, no hay que distinguir', async () => {
      setupDetail([run()]);
      expect((await repo.getDamageReview('d1')).damage.hasZones).toBe(false);
      setupDetail([run()], { repair_damage_zones: ok([{ id: 'zA', is_active: false, location: { code: 'Mid-TE' } }]) });
      expect((await repo.getDamageReview('d1')).damage.hasZones).toBe(false);
    });

    it('un proceso en una zona quitada conserva su zona', async () => {
      setupDetail([run({ zone_id: 'zA' })], { repair_damage_zones: ok([{ id: 'zA', is_active: false, location: { code: 'Mid-TE' } }]) });
      const d = await repo.getDamageReview('d1');
      expect(d.damage.hasZones).toBe(true);
      expect(d.processes[0].zone).toEqual({ code: 'Mid-TE' });
    });

    it('las fotos van por tipo y luego por hora, con el nombre del tipo', async () => {
      setupDetail([run()], { photos: ok([
        photo('f3', 1, null, { photo_type_id: 9, type: { name: 'Final', sort_order: 9 } }), photo('f2', 1, null, { captured_at: '2026-12-21T11:00:00Z' }), photo('f1', 1, null), photo('f4', 1, null, { type: null }),
      ]) });
      const d = await repo.getDamageReview('d1');
      expect(d.processes[0].photos.map((p) => [p.id, p.typeName])).toEqual([['f1', 'Lijado'], ['f2', 'Lijado'], ['f3', 'Final'], ['f4', null]]);
    });
  });

  it('tras un reenvío salen las fotos nuevas y no las reemplazadas; cada una dice si Calidad la marcó', async () => {
    const rows = [
      { id: 'vieja', process_id: 1, storage_path: 'a/1.jpg', is_active: false, quality_rejected: true },
      { id: 'nueva', process_id: 1, storage_path: 'a/2.jpg', is_active: true, quality_rejected: false },
      { id: 'marcada', process_id: 1, storage_path: 'a/3.jpg', is_active: true, quality_rejected: true },
    ];
    setupDetail([run({ status: 'RECHAZADO' })], { photos: (call) => ok(rows.filter((r) => call.ops.every(([op, col, v]) => op !== 'eq' || col === 'damage_id' || r[col] === v))) });
    const { processes } = await repo.getDamageReview('d1');
    expect(processes[0].photos.map((p) => [p.id, p.qualityRejected])).toEqual([['nueva', false], ['marcada', true]]);
  });

  it('firma las fotos 1 hora, o deja url null si falla', async () => {
    setupDetail([run()], {
      photos: ok([
        { id: 'p1', process_id: 1, photo_type_id: 4, storage_path: 'a/1.jpg' },
        { id: 'p2', process_id: 1, photo_type_id: 5, storage_path: 'a/2.jpg' },
      ]),
    });
    state.signed.mockImplementation(async (_b, path) => (path === 'a/2.jpg'
      ? { data: null, error: { message: 'no' } }
      : { data: { signedUrl: 'https://x/1' }, error: null }));
    const d = await repo.getDamageReview('d1');
    expect(d.processes[0].photos).toEqual([
      { id: 'p1', typeName: null, qualityRejected: false, url: 'https://x/1' },
      { id: 'p2', typeName: null, qualityRejected: false, url: null },
    ]);
    expect(state.signed).toHaveBeenCalledWith('field-photos', 'a/1.jpg', 3600);
  });

  it('firma la ruta sin el nombre del bucket que guarda la app', async () => {
    setupDetail([run()], { photos: ok([{ id: 'p1', process_id: 1, photo_type_id: 4, storage_path: 'field-photos/proy/a.jpg' }]) });
    const d = await repo.getDamageReview('d1');
    expect(state.signed).toHaveBeenCalledWith('field-photos', 'proy/a.jpg', 3600);
    expect(d.processes[0].photos[0].url).toBe('https://x/proy/a.jpg');
  });

  it('released y releasedAt salen de la firma calidad', async () => {
    setupDetail([run()], { repair_damage_signoffs: ok([{ signed_at: '2026-12-10T10:00:00Z' }]) });
    const d = await repo.getDamageReview('d1');
    expect(d.damage.released).toBe(true);
    expect(d.damage.releasedAt).toBe('2026-12-10T10:00:00Z');
  });
});

describe('herramientas del daño', () => {
  const tool = (id, over = {}) => ({ id, category: 'Varios', name: `H${id}`, brand_model: null, serial_number: null, sort_order: id, is_active: true, ...over });
  const mark = (toolId, isUsed = true) => ({ tool_id: toolId, is_used: isUsed });

  it('trae el kit con quién y cuándo, y separa usadas de no usadas en el orden del catálogo', async () => {
    setupDetail([run()], {
      repair_damage_tool_kits: ok([{ kit_code: 'C', includes_optional: true, confirmed_by: 'c1', confirmed_at: '2026-12-30T14:02:00Z' }]),
      repair_damage_tools: ok([mark(3), mark(1), mark(2, false)]),
      tools: ok([tool(1, { sort_order: 9, brand_model: 'Bosch', serial_number: 'S-1' }), tool(2), tool(3)]),
    });
    const { tools } = await repo.getDamageReview('d1');
    expect(tools).toEqual({
      failed: false,
      kit: { code: 'C', includesOptional: true, confirmedBy: 'Ana', confirmedAt: '2026-12-30T14:02:00Z' },
      used: [
        { id: 3, category: 'Varios', name: 'H3', brandModel: null, serialNumber: null, isActive: true },
        { id: 1, category: 'Varios', name: 'H1', brandModel: 'Bosch', serialNumber: 'S-1', isActive: true },
      ],
      unused: [{ id: 2, category: 'Varios', name: 'H2', brandModel: null, serialNumber: null, isActive: true }],
    });
    expect(callsOf('repair_damage_tools')[0].ops).toContainEqual(['eq', 'damage_id', 'd1']);
    expect(callsOf('tools')[0].ops).toContainEqual(['in', 'id', [3, 1, 2]]);
  });

  it('una herramienta de baja sigue saliendo y una que falta en el catálogo va al final sin nombre', async () => {
    setupDetail([run()], { repair_damage_tools: ok([mark(8), mark(1)]), tools: ok([tool(1, { is_active: false })]) });
    const { tools } = await repo.getDamageReview('d1');
    expect(tools.kit).toBeNull();
    expect(tools.used.map((t) => [t.id, t.name, t.category, t.isActive])).toEqual([[1, 'H1', 'Varios', false], [8, null, null, true]]);
  });

  it('sin kit ni marcas queda vacío y no consulta el catálogo', async () => {
    setupDetail([run()]);
    expect((await repo.getDamageReview('d1')).tools).toEqual({ failed: false, kit: null, used: [], unused: [] });
    expect(callsOf('tools')).toHaveLength(0);
  });

  it.each(['repair_damage_tool_kits', 'repair_damage_tools', 'tools'])('si falla %s, el resto del detalle llega', async (table) => {
    setupDetail([run()], { repair_damage_tools: ok([mark(1)]), tools: ok([tool(1)]), [table]: { data: null, error: { message: 'sin permiso' } } });
    const d = await repo.getDamageReview('d1');
    expect(d.tools).toEqual({ failed: true, kit: null, used: [], unused: [] });
    expect(d.processes).toHaveLength(1);
  });
});

describe('acciones', () => {
  it('approve, reject, correctValue llaman su RPC con los argumentos exactos', async () => {
    state.rpc.mockResolvedValue({ data: null, error: null });
    state.responses.process_runs = ok([{ damage_id: 'd1', process_id: 1, zone_id: null, status: 'RECHAZADO', quality_comment: 'Falta la foto final' }]);
    await repo.approve('r1');
    await repo.reject('r1', 'Falta la foto final');
    await repo.correctValue('r1', 'temp', 22);
    expect(state.rpc.mock.calls).toEqual([
      ['review_process_run', { p_run: 'r1', p_approve: true, p_comment: null }],
      ['review_process_run', { p_run: 'r1', p_approve: false, p_comment: 'Falta la foto final' }],
      ['correct_process_run_value', { p_run: 'r1', p_key: 'temp', p_value: 22 }],
    ]);
  });

  describe('rechazar marcando las fotos que hay que repetir', () => {
    // `process_runs` y `photos` en memoria: cada consulta aplica sus filtros y lo que se actualiza se guarda
    const REASON = 'Falta la foto final';
    const SENT = { attempt: 1, submittedAt: 's1' };
    const REVIEW = { comment: REASON, attempt: 1, submittedAt: 's1', reviewedAt: 'v1' };
    const DOWN = { data: null, error: { message: 'red' } };
    let runs;
    let photos;
    let log;
    let onUpdate;
    let onRead;
    const card = (id, over = {}) => ({ id, damage_id: 'd1', process_id: 2, zone_id: null, is_active: true, quality_rejected: false, ...over });
    const matches = (row, ops) => ops.every(([op, col, v]) => (op === 'eq' || op === 'is' ? row[col] === v : op === 'in' ? v.includes(row[col]) : true));
    const marked = () => photos.filter((p) => p.quality_rejected).map((p) => p.id);
    const updates = () => callsOf('photos').map((c) => c.ops.find((o) => o[0] === 'update')).filter(Boolean).map((o) => o[1]);
    const r1 = () => runs.find((r) => r.id === 'r1');
    const landReject = (args) => Object.assign(runs.find((r) => r.id === args.p_run), { status: 'RECHAZADO', quality_comment: args.p_comment, quality_reviewed_at: 'v1' });
    const resend = () => Object.assign(r1(), { status: 'ENVIADO_A_CALIDAD', attempt: 2, submitted_at: 's2' });

    beforeEach(() => {
      const row = { damage_id: 'd1', process_id: 2, zone_id: null, status: 'ENVIADO_A_CALIDAD', attempt: 1, submitted_at: 's1', quality_comment: null, quality_reviewed_at: null };
      runs = [{ ...row, id: 'r0', process_id: 3 }, { ...row, id: 'r1' }];
      photos = [card('f1'), card('f2'), card('f3')];
      log = [];
      onUpdate = null;
      onRead = null;
      state.rpc.mockImplementation(async (fn, args) => { log.push(fn); landReject(args); return { data: null, error: null }; });
      state.responses.process_runs = (call) => { log.push('process_runs'); return onRead?.() ?? ok(runs.filter((r) => matches(r, call.ops)).map((r) => ({ ...r }))); };
      state.responses.photos = (call) => {
        const update = call.ops.find((o) => o[0] === 'update');
        log.push(update ? 'update' : 'select');
        const failure = update && onUpdate?.();
        if (failure) return failure;
        const rows = photos.filter((p) => matches(p, call.ops));
        if (update) rows.forEach((p) => Object.assign(p, update[1]));
        return ok(rows.map((p) => ({ id: p.id, quality_rejected: p.quality_rejected })));
      };
    });

    it('sin fotos: rechaza y no actualiza ninguna', async () => {
      expect(await repo.reject('r1', REASON)).toEqual({ outcome: 'done', marked: 0, missing: 0 });
      expect(state.rpc.mock.calls).toEqual([['review_process_run', { p_run: 'r1', p_approve: false, p_comment: REASON }]]);
      expect(updates()).toEqual([]);
    });

    it('con dos fotos: primero rechaza y después marca solo esas, y solo esa columna', async () => {
      expect(await repo.reject('r1', REASON, ['f1', 'f3'], SENT)).toEqual({ outcome: 'done', marked: 2, missing: 0 });
      expect(marked()).toEqual(['f1', 'f3']);
      expect(updates()).toEqual([{ quality_rejected: true }]);
      expect(log).toEqual(['review_process_run', 'process_runs', 'select', 'update']);
    });

    it('quita la marca de un rechazo anterior, con o sin fotos nuevas', async () => {
      photos[1].quality_rejected = true;
      await repo.reject('r1', REASON, ['f1'], SENT);
      expect(marked()).toEqual(['f1']);
      await repo.reject('r1', REASON, [], SENT);
      expect(marked()).toEqual([]);
    });

    it('no toca las fotos de otra zona, otro proceso, otro daño ni las reemplazadas', async () => {
      const others = [card('z', { zone_id: 'zA' }), card('p', { process_id: 3 }), card('d', { damage_id: 'd2' }), card('i', { is_active: false })];
      others.forEach((p) => { p.quality_rejected = true; });
      photos.push(...others);
      await repo.reject('r1', REASON, ['f1'], SENT);
      expect(marked()).toEqual(['f1', 'z', 'p', 'd', 'i']);
    });

    it('en una zona acota a las fotos de esa zona', async () => {
      r1().zone_id = 'zA';
      photos.push(card('z1', { zone_id: 'zA' }), card('z2', { zone_id: 'zA', quality_rejected: true }), card('zB', { zone_id: 'zB', quality_rejected: true }));
      await repo.reject('r1', REASON, ['z1'], SENT);
      expect(marked()).toEqual(['z1', 'zB']);
    });

    it('una foto que no es de esa tarjeta no se marca, y se cuenta como faltante', async () => {
      photos.push(card('z', { zone_id: 'zA' }));
      expect(await repo.reject('r1', REASON, ['f1', 'z'], SENT)).toEqual({ outcome: 'done', marked: 1, missing: 1 });
      expect(marked()).toEqual(['f1']);
    });

    it('si falla la marca reintenta una vez, sin volver a rechazar', async () => {
      let n = 0;
      onUpdate = () => (n++ === 0 ? DOWN : null);
      await repo.reject('r1', REASON, ['f1'], SENT);
      expect(marked()).toEqual(['f1']);
      expect(state.rpc).toHaveBeenCalledTimes(1);
    });

    it('si la marca falla dos veces, el error dice que sí se rechazó y qué rechazo fue', async () => {
      onUpdate = () => DOWN;
      await expect(repo.reject('r1', REASON, ['f1'], SENT)).rejects.toMatchObject({ rejected: true, unconfirmed: false, message: 'red', review: REVIEW });
      expect(updates()).toHaveLength(2);
      expect(state.rpc).toHaveBeenCalledTimes(1);
    });

    it('rechazado, pero sin poder leer el proceso: identifica el rechazo por el envío y el motivo', async () => {
      onRead = () => DOWN;
      await expect(repo.reject('r1', REASON, ['f1'], SENT)).rejects.toMatchObject({ rejected: true, unconfirmed: false, review: { ...SENT, comment: REASON } });
    });

    it('si las reglas filtran filas sin dar error, también es un fallo', async () => {
      onUpdate = () => ok([{ id: 'f1' }]);
      await expect(repo.reject('r1', REASON, ['f1', 'f2'], SENT)).rejects.toMatchObject({ rejected: true, message: 'No se actualizaron todas las fotos' });
    });

    describe('el rechazo da error', () => {
      const lost = (landed) => state.rpc.mockImplementation(async (_fn, args) => { if (landed) landReject(args); return { data: null, error: { message: 'Failed to fetch' } }; });

      it('y no se guardó: no toca fotos y sale el mensaje original', async () => {
        lost(false);
        const error = await repo.reject('r1', REASON, ['f1'], SENT).catch((e) => e);
        expect(error.message).toBe('Failed to fetch');
        expect(error.rejected).toBeUndefined();
        expect(callsOf('photos')).toHaveLength(0);
      });

      it('pero sí se guardó (se perdió la respuesta): sigue con la marca', async () => {
        lost(true);
        expect(await repo.reject('r1', REASON, ['f1'], SENT)).toEqual({ outcome: 'done', marked: 1, missing: 0 });
        expect(marked()).toEqual(['f1']);
        expect(state.rpc).toHaveBeenCalledTimes(1);
      });

      it.each([
        ['otro motivo', { quality_comment: 'Otro motivo distinto' }], ['otro intento', { attempt: 2 }], ['otro envío', { submitted_at: 's2' }], ['aprobado', { status: 'APROBADO' }],
      ])('y el proceso tiene %s: no es este rechazo, no marca nada', async (_name, over) => {
        state.rpc.mockImplementation(async (_fn, args) => { Object.assign(landReject(args), over); return { data: null, error: { message: 'El proceso no está enviado a Calidad' } }; });
        await expect(repo.reject('r1', REASON, ['f1'], SENT)).rejects.toThrow('El proceso no está enviado a Calidad');
        expect(callsOf('photos')).toHaveLength(0);
      });

      it('y tampoco se puede comprobar: queda sin confirmar, con lo necesario para comprobarlo después', async () => {
        lost(true);
        onRead = () => DOWN;
        await expect(repo.reject('r1', REASON, ['f1'], SENT)).rejects.toMatchObject({ rejected: true, unconfirmed: true, review: { ...SENT, comment: REASON } });
      });
    });

    describe('markPhotos (Reintentar)', () => {
      beforeEach(() => { landReject({ p_run: 'r1', p_comment: REASON }); });

      it('solo marca, sin rechazar', async () => {
        expect(await repo.markPhotos('r1', ['f2'], REVIEW)).toEqual({ outcome: 'done', marked: 1, missing: 0 });
        expect(marked()).toEqual(['f2']);
        expect(state.rpc).not.toHaveBeenCalled();
      });

      it('no pisa nada si el proceso se reenvió o se volvió a rechazar, aunque sea con el mismo motivo', async () => {
        resend();
        expect(await repo.markPhotos('r1', ['f1'], REVIEW)).toEqual({ outcome: 'superseded' });
        Object.assign(r1(), { status: 'RECHAZADO', quality_reviewed_at: 'v2' });
        expect(await repo.markPhotos('r1', ['f1'], REVIEW)).toEqual({ outcome: 'superseded' });
        expect(await repo.markPhotos('r1', ['f1'], { ...SENT, comment: REASON })).toEqual({ outcome: 'superseded' });
        expect(callsOf('photos')).toHaveLength(0);
      });

      it('mismo intento, otra fecha de revisión: también es otro rechazo', async () => {
        r1().quality_reviewed_at = 'v2';
        expect(await repo.markPhotos('r1', ['f1'], REVIEW)).toEqual({ outcome: 'superseded' });
      });

      it('marca las que siguen activas y cuenta las que el técnico ya reemplazó', async () => {
        photos[0].is_active = false;
        expect(await repo.markPhotos('r1', ['f1', 'f2'], REVIEW)).toEqual({ outcome: 'done', marked: 1, missing: 1 });
        expect(marked()).toEqual(['f2']);
        photos[1].is_active = false;
        expect(await repo.markPhotos('r1', ['f1', 'f2'], REVIEW)).toEqual({ outcome: 'done', marked: 0, missing: 2 });
      });

      it('sin confirmar: si el rechazo nunca se guardó, lo dice y no marca', async () => {
        Object.assign(r1(), { status: 'ENVIADO_A_CALIDAD', quality_comment: null, quality_reviewed_at: null });
        expect(await repo.markPhotos('r1', ['f1'], { ...SENT, comment: REASON })).toEqual({ outcome: 'notSaved' });
        expect(marked()).toEqual([]);
      });

      it('si vuelve a fallar después de leer el proceso, el error lleva el rechazo exacto', async () => {
        onUpdate = () => DOWN;
        await expect(repo.markPhotos('r1', ['f1'], { ...SENT, comment: REASON })).rejects.toMatchObject({ review: REVIEW });
      });
    });
  });

  it('ya no expone release: la libera Calidad al aceptar el informe', () => {
    expect(repo.release).toBeUndefined();
  });

  it('propaga el mensaje de la base', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'El daño tiene procesos sin aprobar' } });
    await expect(repo.approve('r1')).rejects.toThrow('El daño tiene procesos sin aprobar');
    await expect(repo.reject('r1', 'x')).rejects.toThrow('El daño tiene procesos sin aprobar');
    await expect(repo.correctValue('r1', 'k', 1)).rejects.toThrow('El daño tiene procesos sin aprobar');
  });
});

const archived = (id, signedAt, over = {}) => damageRow(id, { signoff: [{ signed_at: signedAt }], ...over });

describe('listArchive', () => {
  it('agrupa cliente, año y mes de signed_at, lo más reciente primero', async () => {
    const other = { code: 'PE-2-26', client: { name: 'Zeta' } };
    state.responses.repair_damages = ok([
      archived('d1', '2026-12-10T18:00:00Z'), archived('d2', '2026-12-20T18:00:00Z'), archived('d3', '2026-06-15T18:00:00Z'),
      archived('d4', '2025-03-15T18:00:00Z', { project: other, turbine: { name: 'WTG-01' } }),
    ]);
    const a = await repo.listArchive();
    expect(a.map((g) => [g.client, g.year, g.month, g.damages.map((d) => d.damageId)])).toEqual([
      ['Eólica del Golfo', 2026, 12, ['d2', 'd1']],
      ['Eólica del Golfo', 2026, 6, ['d3']],
      ['Zeta', 2025, 3, ['d4']],
    ]);
    expect(a[2].damages[0]).toEqual({ damageId: 'd4', projectCode: 'PE-2-26', turbine: 'WTG-01', blade: 'B', location: 'root-LE', damageType: 'Erosión', releasedAt: '2025-03-15T18:00:00Z' });
  });

  it('filtra por firma calidad con embed interno, sin .in() de ids de firmas', async () => {
    state.responses.repair_damages = ok([archived('d1', '2026-12-10T18:00:00Z')]);
    await repo.listArchive();
    const call = callsOf('repair_damages')[0];
    expect(call.ops.find((o) => o[0] === 'select')[1]).toContain('repair_damage_signoffs!inner(signed_at)');
    expect(call.ops).toContainEqual(['eq', 'signoff.signer_role', 'calidad']);
    expect(call.ops).toContainEqual(['order', 'id']);
    expect(call.ops.some((o) => o[0] === 'in')).toBe(false);
    expect(callsOf('repair_damage_signoffs')).toHaveLength(0);
  });

  it('pide más de una página con orden estable hasta una página corta', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => archived(`a${i}`, '2026-12-10T18:00:00Z'));
    state.responses.repair_damages = (call) => {
      const [, from] = call.ops.find((o) => o[0] === 'range');
      return ok(from === 0 ? full : [archived('last', '2026-12-11T18:00:00Z')]);
    };
    const a = await repo.listArchive();
    const ranges = callsOf('repair_damages').map((c) => c.ops.find((o) => o[0] === 'range').slice(1));
    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
    expect(a.flatMap((g) => g.damages)).toHaveLength(1001);
  });

  it('un daño reabierto o archivado con firma vieja no entra', async () => {
    state.responses.repair_damages = ok([
      archived('ok', '2026-12-10T18:00:00Z'),
      archived('reabierto', '2026-12-10T18:00:00Z', { status: 'en_proceso' }),
      archived('archivado', '2026-12-10T18:00:00Z', { is_archived: true }),
    ]);
    const a = await repo.listArchive();
    expect(a.flatMap((g) => g.damages.map((d) => d.damageId))).toEqual(['ok']);
    const call = callsOf('repair_damages')[0];
    expect(call.ops).toContainEqual(['eq', 'status', 'finalizado']);
    expect(call.ops).toContainEqual(['eq', 'is_archived', false]);
  });

  it('usa el nombre legado del aerogenerador si no hay vínculo', async () => {
    state.responses.repair_damages = ok([archived('d1', '2026-12-10T18:00:00Z', { turbine: null, legacy_turbine_name: 'T-LEGADO' })]);
    expect((await repo.listArchive())[0].damages[0].turbine).toBe('T-LEGADO');
  });

  it('sin firmas devuelve vacío', async () => {
    state.responses.repair_damages = ok([]);
    expect(await repo.listArchive()).toEqual([]);
  });
});

describe('correcciones del repaso 1', () => {
  it('materiales sin código y en distintas unidades no se mezclan', async () => {
    setupDetail([run()], {
      repair_material_consumptions: ok([
        { material_id: 'm1', quantity: 1, unit: 'kg', material: { code: null, name: 'Sin código A' } },
        { material_id: 'm1', quantity: 1, unit: 'kg', material: { code: null, name: 'Sin código A' } },
        { material_id: 'm2', quantity: 2, unit: 'kg', material: { code: null, name: 'Sin código B' } },
        { material_id: 'm3', quantity: 3, unit: 'kg', material: { code: 'M3', name: 'Resina' } },
        { material_id: 'm3', quantity: 4, unit: 'lts', material: { code: 'M3', name: 'Resina' } },
        { material_id: 'm3', quantity: 5, unit: 'kg', material: { code: 'M3', name: 'Resina' } },
      ]),
    });
    const d = await repo.getDamageReview('d1');
    expect(d.materials).toHaveLength(6);
    expect(d.materialTotals).toEqual([
      { code: null, name: 'Sin código A', unit: 'kg', quantity: 2 },
      { code: 'M3', name: 'Resina', unit: 'kg', quantity: 8 },
    ]);
  });

  it('detalle: reabierto o archivado con firma vieja no está liberado', async () => {
    for (const over of [{ status: 'en_proceso' }, { is_archived: true }]) {
      setupDetail([run()], { repair_damage_signoffs: ok([{ signed_at: '2026-12-10T10:00:00Z' }]) });
      state.responses.repair_damages = ok([damageRow('d1', over)]);
      const d = await repo.getDamageReview('d1');
      expect(d.damage.released).toBe(false);
      expect(d.damage.releasedAt).toBeNull();
    }
  });

  it('cola y detalle usan el nombre legado del aerogenerador', async () => {
    state.responses.process_runs = ok([{ damage_id: 'd1', collaborator_id: 'c1', submitted_at: '2026-12-02T10:00:00Z', updated_at: '2026-12-02T10:00:00Z' }]);
    state.responses.repair_damages = ok([damageRow('d1', { turbine: null, legacy_turbine_name: 'T-LEGADO' })]);
    state.responses.collaborators = ok([{ id: 'c1', full_name: 'Ana' }]);
    expect((await repo.listQueue())[0].turbine).toBe('T-LEGADO');
    setupDetail([run()]);
    state.responses.repair_damages = ok([damageRow('d1', { turbine: null, legacy_turbine_name: 'T-LEGADO' })]);
    expect((await repo.getDamageReview('d1')).damage.turbine).toBe('T-LEGADO');
  });
});
