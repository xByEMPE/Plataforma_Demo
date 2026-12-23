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
      location: 'root-LE', damageType: 'Erosión', technician: 'Luis', lastSubmittedAt: '2026-12-03T10:00:00Z', pending: 2, readyToRelease: false,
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
    expect(q[0]).toMatchObject({ pending: 0, readyToRelease: true, technician: 'Ana', projectCode: 'PE-1-26' });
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

  it('suma materiales por código sin anulados', async () => {
    setupDetail([run()], {
      repair_material_consumptions: ok([
        { quantity: '1.5', unit: 'kg', material: { code: 'M1', name: 'Resina' } },
        { quantity: '2', unit: 'kg', material: { code: 'M1', name: 'Resina' } },
        { quantity: '3', unit: 'm', material: { code: 'M2', name: 'Fibra' } },
      ]),
    });
    const d = await repo.getDamageReview('d1');
    expect(d.materials).toEqual([
      { code: 'M1', name: 'Resina', unit: 'kg', quantity: 3.5 },
      { code: 'M2', name: 'Fibra', unit: 'm', quantity: 3 },
    ]);
    const call = callsOf('repair_material_consumptions')[0];
    expect(call.ops).toContainEqual(['eq', 'voided', false]);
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
      { id: 'p1', photoTypeId: 4, url: 'https://x/1' },
      { id: 'p2', photoTypeId: 5, url: null },
    ]);
    expect(state.signed).toHaveBeenCalledWith('field-photos', 'a/1.jpg', 3600);
  });

  it('releasable: finalizado y todos los no NO_REALIZADO aprobados (al menos uno)', async () => {
    setupDetail([run(), run({ id: 'r2', process_id: 2, status: 'NO_REALIZADO' })]);
    expect((await repo.getDamageReview('d1')).releasable).toBe(true);

    setupDetail([run(), run({ id: 'r2', process_id: 2, status: 'ENVIADO_A_CALIDAD' })]);
    expect((await repo.getDamageReview('d1')).releasable).toBe(false);

    setupDetail([run({ status: 'NO_REALIZADO' })]);
    expect((await repo.getDamageReview('d1')).releasable).toBe(false);

    state.responses.repair_damages = ok([damageRow('d1', { status: 'en_proceso' })]);
    state.responses.process_runs = ok([run()]);
    expect((await repo.getDamageReview('d1')).releasable).toBe(false);

    // archivado: la base lo rechaza («El daño está archivado»), la pantalla no ofrece liberarlo
    state.responses.repair_damages = ok([damageRow('d1', { is_archived: true })]);
    expect((await repo.getDamageReview('d1')).releasable).toBe(false);
  });

  it('released y releasedAt salen de la firma calidad', async () => {
    setupDetail([run()], { repair_damage_signoffs: ok([{ signed_at: '2026-12-10T10:00:00Z' }]) });
    const d = await repo.getDamageReview('d1');
    expect(d.damage.released).toBe(true);
    expect(d.damage.releasedAt).toBe('2026-12-10T10:00:00Z');
    expect(d.releasable).toBe(false);
  });
});

describe('acciones', () => {
  it('approve, reject, correctValue y release llaman su RPC con los argumentos exactos', async () => {
    state.rpc.mockResolvedValue({ data: null, error: null });
    await repo.approve('r1');
    await repo.reject('r1', 'Falta la foto final');
    await repo.correctValue('r1', 'temp', 22);
    await repo.release('d1');
    expect(state.rpc.mock.calls).toEqual([
      ['review_process_run', { p_run: 'r1', p_approve: true, p_comment: null }],
      ['review_process_run', { p_run: 'r1', p_approve: false, p_comment: 'Falta la foto final' }],
      ['correct_process_run_value', { p_run: 'r1', p_key: 'temp', p_value: 22 }],
      ['release_repair_damage', { p_damage: 'd1' }],
    ]);
  });

  it('propaga el mensaje de la base', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'El daño tiene procesos sin aprobar' } });
    await expect(repo.release('d1')).rejects.toThrow('El daño tiene procesos sin aprobar');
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
        { material_id: 'm2', quantity: 2, unit: 'kg', material: { code: null, name: 'Sin código B' } },
        { material_id: 'm3', quantity: 3, unit: 'kg', material: { code: 'M3', name: 'Resina' } },
        { material_id: 'm3', quantity: 4, unit: 'lts', material: { code: 'M3', name: 'Resina' } },
        { material_id: 'm3', quantity: 5, unit: 'kg', material: { code: 'M3', name: 'Resina' } },
      ]),
    });
    const d = await repo.getDamageReview('d1');
    expect(d.materials).toEqual([
      { code: null, name: 'Sin código A', unit: 'kg', quantity: 1 },
      { code: null, name: 'Sin código B', unit: 'kg', quantity: 2 },
      { code: 'M3', name: 'Resina', unit: 'kg', quantity: 8 },
      { code: 'M3', name: 'Resina', unit: 'lts', quantity: 4 },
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
