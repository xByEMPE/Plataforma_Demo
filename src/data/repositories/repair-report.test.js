import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getRepairReportRepository } from './repairReportRepository';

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
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      storage: { from: (bucket) => ({ createSignedUrl: (...a) => state.signed(bucket, ...a) }) },
    },
  };
});

const repo = getRepairReportRepository();
const ok = (data) => ({ data, error: null });
const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opOf = (call, name) => call.ops.find((o) => o[0] === name);

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: null, error: null });
  state.signed.mockReset();
  state.signed.mockImplementation(async (_b, path) => ({ data: { signedUrl: `https://x/${path}` }, error: null }));
});

describe('listDamagePhotos', () => {
  it('lista las fotos activas del daño y firma cada ruta en damage-photos', async () => {
    state.responses.project_damage_photos = ok([{ id: 'p1', storage_path: 'a/1.jpg' }, { id: 'p2', storage_path: 'a/2.jpg' }]);
    await expect(repo.listDamagePhotos('d1')).resolves.toEqual([{ id: 'p1', url: 'https://x/a/1.jpg' }, { id: 'p2', url: 'https://x/a/2.jpg' }]);
    const call = callsOf('project_damage_photos')[0];
    expect(opOf(call, 'eq')).toEqual(['eq', 'damage_id', 'd1']);
    expect(call.ops).toContainEqual(['eq', 'is_active', true]);
    expect(opOf(call, 'order')[1]).toBe('created_at');
    expect(state.signed).toHaveBeenCalledWith('damage-photos', 'a/1.jpg', expect.any(Number));
  });

  it('descarta las que no se pueden firmar y no lanza si la consulta falla', async () => {
    state.responses.project_damage_photos = ok([{ id: 'p1', storage_path: 'a/1.jpg' }, { id: 'p2', storage_path: 'a/2.jpg' }]);
    state.signed.mockImplementation(async (_b, path) => (path === 'a/1.jpg' ? { data: null, error: { message: 'no' } } : { data: { signedUrl: 'u2' }, error: null }));
    await expect(repo.listDamagePhotos('d1')).resolves.toEqual([{ id: 'p2', url: 'u2' }]);
    state.responses.project_damage_photos = { data: null, error: { message: 'rls' } };
    await expect(repo.listDamagePhotos('d1')).resolves.toEqual([]);
  });
});

describe('acciones (RPC)', () => {
  it.each([
    ['saveDraft', ['r1', { a: 1 }], 'save_repair_report_draft', { p_report: 'r1', p_content: { a: 1 } }],
    ['review', ['r1', 2, true, null], 'review_repair_report', { p_report: 'r1', p_version: 2, p_approve: true, p_reason: null }],
    ['review', ['r1', 2, false, 'Falta la foto'], 'review_repair_report', { p_report: 'r1', p_version: 2, p_approve: false, p_reason: 'Falta la foto' }],
    ['review', ['r1', 2, 'si', null], 'review_repair_report', { p_report: 'r1', p_version: 2, p_approve: false, p_reason: null }],
    ['returnToTechnician', ['r1', 'Corregir lotes'], 'return_repair_report_to_technician', { p_report: 'r1', p_reason: 'Corregir lotes' }],
    ['sign', ['r1', 3], 'sign_repair_report', { p_report: 'r1', p_version: 3 }],
  ])('%s llama %s con los argumentos exactos y propaga el mensaje de la base', async (method, args, fn, expected) => {
    await repo[method](...args);
    expect(state.rpc).toHaveBeenCalledWith(fn, expected);

    state.rpc.mockResolvedValue({ data: null, error: { message: 'Solo el técnico puede editar' } });
    await expect(repo[method](...args)).rejects.toThrow('Solo el técnico puede editar');
  });

  it('start y submit devuelven lo que responde la función y propagan el error', async () => {
    state.rpc.mockResolvedValue({ data: 'rep-1', error: null });
    await expect(repo.start('d1')).resolves.toBe('rep-1');
    expect(state.rpc).toHaveBeenCalledWith('start_repair_report', { p_damage: 'd1' });

    state.rpc.mockResolvedValue({ data: 2, error: null });
    await expect(repo.submit('r1')).resolves.toBe(2);
    expect(state.rpc).toHaveBeenCalledWith('submit_repair_report', { p_report: 'r1' });

    state.rpc.mockResolvedValue({ data: null, error: { message: 'El daño no está finalizado' } });
    await expect(repo.start('d1')).rejects.toThrow('El daño no está finalizado');
    await expect(repo.submit('r1')).rejects.toThrow('El daño no está finalizado');
  });

  it('preview devuelve el jsonb y propaga el error', async () => {
    state.rpc.mockResolvedValue({ data: { header: { folio: 'X' } }, error: null });
    await expect(repo.preview('r1')).resolves.toEqual({ header: { folio: 'X' } });
    expect(state.rpc).toHaveBeenCalledWith('preview_repair_report', { p_report: 'r1' });

    state.rpc.mockResolvedValue({ data: null, error: { message: 'Sin acceso' } });
    await expect(repo.preview('r1')).rejects.toThrow('Sin acceso');
  });
});

describe('listMyDamages', () => {
  const dmg = (id, status, runs, over = {}) => ({
    id, status, blade_position: 'A', is_archived: false, legacy_turbine_name: null, repair_number: `N-${id}`, project_id: 'p1', team_id: 't1',
    turbine: { name: `WTG-${id}` }, damage_type: { name: 'Erosión' }, project: { code: 'PE-1-26' },
    runs: runs.map((s) => ({ status: s })), ...over,
  });
  const seed = () => {
    state.responses.project_technicians = ok([{ project_id: 'p1', team_id: 't1' }, { project_id: 'p1', team_id: 't1' }]);
    state.responses.repair_damages = ok([
      dmg('d1', 'en_proceso', ['APROBADO']),            // procesos: no finalizado
      dmg('d2', 'finalizado', ['APROBADO', 'RECHAZADO']), // procesos: uno rechazado
      dmg('d3', 'finalizado', ['APROBADO', 'NO_REALIZADO']), // listo
      dmg('d4', 'finalizado', ['APROBADO']),            // borrador (sin versión)
      dmg('d5', 'finalizado', ['APROBADO']),            // devuelto
      dmg('d6', 'finalizado', ['APROBADO']),            // en_revision
      dmg('d7', 'finalizado', ['APROBADO']),            // en_calidad (calidad)
      dmg('d8', 'finalizado', ['APROBADO']),            // en_calidad (devuelta al coordinador)
      dmg('d9', 'finalizado', ['APROBADO'], { turbine: null, legacy_turbine_name: 'T-viejo' }), // aceptado
      dmg('d10', 'finalizado', ['APROBADO']),           // en_calidad con ENVIADO_A_CALIDAD (el estado real)
      dmg('d11', 'finalizado', ['APROBADO']),           // RECHAZADO sin fila de borrador
    ]);
    state.responses.service_reports = ok(['d4', 'd5', 'd6', 'd7', 'd8', 'd9', 'd10', 'd11'].map((d) => ({ id: `r-${d}`, repair_damage_id: d })));
    state.responses.service_report_versions = ok([
      { report_id: 'r-d5', version_no: 1, status: 'RECHAZADO' },
      { report_id: 'r-d6', version_no: 1, status: 'ENVIADO_A_REVISION' },
      { report_id: 'r-d7', version_no: 1, status: 'REVISION_CALIDAD' },
      { report_id: 'r-d8', version_no: 1, status: 'RECHAZADO' },
      { report_id: 'r-d9', version_no: 1, status: 'RECHAZADO' },
      { report_id: 'r-d9', version_no: 2, status: 'ACEPTADO' },
      { report_id: 'r-d10', version_no: 1, status: 'ENVIADO_A_CALIDAD' },
      { report_id: 'r-d11', version_no: 1, status: 'RECHAZADO' },
    ]);
    state.responses.service_report_drafts = ok([
      { report_id: 'r-d4', holder: 'tecnico', return_reason: null },
      { report_id: 'r-d5', holder: 'tecnico', return_reason: 'Faltan fotos del paso 3' },
      { report_id: 'r-d8', holder: 'coordinador', return_reason: 'x' },
    ]);
  };

  it('calcula el paso de los 7 casos', async () => {
    seed();
    const list = await repo.listMyDamages();
    expect(Object.fromEntries(list.map((d) => [d.damageId, d.step]))).toEqual({
      d1: 'procesos', d2: 'procesos', d3: 'listo', d4: 'borrador', d5: 'devuelto',
      d6: 'en_revision', d7: 'en_calidad', d8: 'en_calidad', d9: 'aceptado', d10: 'en_calidad',
      d11: 'devuelto', // sin borrador se asume que lo tiene el técnico (start_repair_report siempre crea la fila; el borrador del coordinador solo existe tras la devolución de Calidad)
    });
  });

  it('devuelve el motivo solo en devuelto, el reportId y la turbina heredada', async () => {
    seed();
    const byId = Object.fromEntries((await repo.listMyDamages()).map((d) => [d.damageId, d]));
    expect(byId.d5).toMatchObject({ reportId: 'r-d5', returnReason: 'Faltan fotos del paso 3', projectCode: 'PE-1-26', turbine: 'WTG-d5', blade: 'A', damageType: 'Erosión', status: 'finalizado' });
    expect(byId.d4.returnReason).toBeNull();
    expect(byId.d3.reportId).toBeNull();
    expect(byId.d9.turbine).toBe('T-viejo');
  });

  it('listo sin número de reparación (nulo o en blanco) → sin_numero; con informe el número ya no decide el paso', async () => {
    state.responses.project_technicians = ok([{ project_id: 'p1', team_id: 't1' }]);
    state.responses.repair_damages = ok([
      dmg('a', 'finalizado', ['APROBADO'], { repair_number: null }),
      dmg('b', 'finalizado', ['APROBADO'], { repair_number: '   ' }),
      dmg('c', 'en_proceso', ['APROBADO'], { repair_number: null }), // aún en procesos
      dmg('d', 'finalizado', ['APROBADO'], { repair_number: null }), // ya tiene informe
      dmg('e', 'finalizado', ['APROBADO'], { repair_number: 'E3-002' }),
    ]);
    state.responses.service_reports = ok([{ id: 'r-d', repair_damage_id: 'd' }]);
    state.responses.service_report_drafts = ok([{ report_id: 'r-d', holder: 'tecnico', return_reason: null }]);
    const byId = Object.fromEntries((await repo.listMyDamages()).map((d) => [d.damageId, d]));
    expect(Object.fromEntries(Object.entries(byId).map(([k, v]) => [k, v.step]))).toEqual({
      a: 'sin_numero', b: 'sin_numero', c: 'procesos', d: 'borrador', e: 'listo',
    });
    expect(byId.e.repairNumber).toBe('E3-002');
    expect(byId.b.repairNumber).toBeNull();
    expect(opOf(callsOf('repair_damages')[0], 'select')[1]).toContain('repair_number');
  });

  it('solo los daños del equipo del usuario: otro equipo del mismo proyecto, otro proyecto con el mismo equipo o sin equipo no salen', async () => {
    state.responses.project_technicians = ok([{ project_id: 'p1', team_id: 't1' }, { project_id: 'p2', team_id: 't2' }]);
    state.responses.repair_damages = ok([
      dmg('mio', 'en_proceso', []),
      dmg('mio2', 'en_proceso', [], { project_id: 'p2', team_id: 't2' }),
      dmg('otro-equipo', 'en_proceso', [], { team_id: 't9' }),
      dmg('cruzado', 'en_proceso', [], { project_id: 'p2', team_id: 't1' }),
      dmg('sin-equipo', 'en_proceso', [], { team_id: null }),
    ]);
    expect((await repo.listMyDamages()).map((d) => d.damageId)).toEqual(['mio', 'mio2']);
    const [call] = callsOf('repair_damages');
    expect([...opOf(call, 'in')].slice(0, 2)).toEqual(['in', 'team_id']);
    expect([...opOf(call, 'in')[2]].sort()).toEqual(['t1', 't2']);
    expect(opOf(callsOf('project_technicians')[0], 'select')[1]).toContain('team_id');
  });

  it('sin equipos activos no consulta daños', async () => {
    state.responses.project_technicians = ok([]);
    expect(await repo.listMyDamages()).toEqual([]);
    expect(callsOf('repair_damages')).toHaveLength(0);
  });

  it('pide a los técnicos activos con equipo del usuario y lee los daños por páginas de 1000 con orden estable', async () => {
    state.responses.project_technicians = ok([{ project_id: 'p1', team_id: 't1' }]);
    const full = Array.from({ length: 1000 }, (_, i) => dmg(`d${i}`, 'en_proceso', []));
    state.responses.repair_damages = (call) => ok(opOf(call, 'range')[1] === 0 ? full : [dmg('last', 'en_proceso', [])]);
    const list = await repo.listMyDamages();
    expect(list).toHaveLength(1001);

    const tech = callsOf('project_technicians')[0];
    expect(opOf(tech, 'eq')).toEqual(['eq', 'is_active', true]);
    expect(tech.ops).toContainEqual(['eq', 'collaborator.user_id', 'u1']);
    const pages = callsOf('repair_damages');
    expect(pages.map((c) => opOf(c, 'range').slice(1))).toEqual([[0, 999], [1000, 1999]]);
    pages.forEach((c) => expect(opOf(c, 'order')).toEqual(['order', 'id']));
  });
});

describe('listForReview', () => {
  const seedReview = () => {
    state.responses.service_report_versions = (call) => {
      const inOp = call.ops.find((o) => o[0] === 'in');
      if (inOp[1] === 'status') {
        return ok([
          { report_id: 'rA', version_no: 1, status: 'ENVIADO_A_REVISION', created_at: '2026-12-03T10:00:00Z', created_by: 'u-coord', technician_name: 'Ana' },
          { report_id: 'rB', version_no: 2, status: 'ENVIADO_A_CALIDAD', created_at: '2026-12-01T10:00:00Z', created_by: 'u-coord', technician_name: 'Luis' },
        ].filter((v) => inOp[2].includes(v.status)));
      }
      return ok([
        { report_id: 'rC', version_no: 1, status: 'RECHAZADO', created_at: '2026-12-02T10:00:00Z', created_by: 'u-x', technician_name: 'Ana' },
      ]);
    };
    state.responses.service_report_drafts = ok([{ report_id: 'rC', updated_at: '2026-12-05T10:00:00Z' }]);
    state.responses.service_reports = ok([
      { id: 'rA', repair_damage_id: 'dA', folio: 'PE-1-26/A-1' }, { id: 'rB', repair_damage_id: 'dB', folio: 'PE-1-26/A-2' },
      { id: 'rC', repair_damage_id: 'dC', folio: 'PE-1-26/A-3' },
    ]);
    const damage = (id, name) => ({ id, turbine: { name }, damage_type: { name: 'Erosión' }, project: { code: 'PE-1-26' } });
    state.responses.repair_damages = ok([damage('dA', 'WTG-1'), damage('dB', 'WTG-2'), damage('dC', 'WTG-3')]);
  };

  it('coordinador: su cola y lo devuelto por Calidad (submittedAt = cuando Calidad lo devolvió); técnico del snapshot, no created_by', async () => {
    seedReview();
    const list = await repo.listForReview('coordinador');
    expect(list.map((i) => [i.reportId, i.step])).toEqual([['rA', 'coordinador'], ['rC', 'devuelto_a_coordinador']]);
    expect(list[0]).toEqual({
      reportId: 'rA', versionNo: 1, step: 'coordinador', folio: 'PE-1-26/A-1', projectCode: 'PE-1-26', turbine: 'WTG-1', damageType: 'Erosión',
      technician: 'Ana', submittedAt: '2026-12-03T10:00:00Z',
    });
    expect(opOf(callsOf('service_reports')[0], 'select')[1]).toContain('folio');
    expect(list[1]).toMatchObject({ technician: 'Ana', submittedAt: '2026-12-05T10:00:00Z' });
    expect(callsOf('staff_members')).toHaveLength(0);
  });

  it('calidad: solo el paso calidad', async () => {
    seedReview();
    const list = await repo.listForReview('calidad');
    expect(list.map((i) => [i.reportId, i.step, i.technician])).toEqual([['rB', 'calidad', 'Luis']]);
  });

  it('pide el nombre del técnico al snapshot por ruta JSON', async () => {
    seedReview();
    await repo.listForReview('calidad');
    const sel = callsOf('service_report_versions')[0].ops.find((o) => o[0] === 'select')[1];
    expect(sel).toContain('technician_name:snapshot->technician->>name');
  });

  it('la cola solo trae versiones de informes de reparación (inspección y mantenimiento no)', async () => {
    seedReview();
    await repo.listForReview('coordinador');
    await repo.listForReview('calidad');
    const queues = callsOf('service_report_versions').filter((c) => opOf(c, 'in')[1] === 'status');
    expect(queues).toHaveLength(2);
    queues.forEach((c) => {
      expect(opOf(c, 'select')[1]).toContain('report:service_reports!inner(report_type)');
      expect(c.ops).toContainEqual(['eq', 'report.report_type', 'reparacion']);
    });
  });

  it('ignora un borrador del coordinador cuya última versión ya no es RECHAZADO', async () => {
    state.responses.service_report_versions = (call) =>
      (call.ops.find((o) => o[0] === 'in')[1] === 'status'
        ? ok([])
        : ok([
          { report_id: 'rC', version_no: 1, status: 'RECHAZADO', created_at: 'a' },
          { report_id: 'rC', version_no: 2, status: 'ENVIADO_A_CALIDAD', created_at: 'b' },
        ]));
    state.responses.service_report_drafts = ok([{ report_id: 'rC', updated_at: 'x' }]);
    expect(await repo.listForReview('coordinador')).toEqual([]);
  });

  it('sin nada pendiente devuelve vacío', async () => {
    expect(await repo.listForReview('coordinador')).toEqual([]);
    expect(await repo.listForReview('calidad')).toEqual([]);
  });
});

describe('getReport', () => {
  const rows = () => {
    state.responses.service_reports = ok([{ id: 'r1', project_id: null, repair_damage_id: 'd1', report_type: 'reparacion', folio: 'PE-1-26/A-12' }]);
  };

  it('arma informe, borrador, versiones y observaciones en camelCase', async () => {
    rows();
    state.responses.service_report_drafts = ok([{ report_id: 'r1', holder: 'tecnico', content: { x: 1 }, return_reason: 'Motivo largo', updated_at: 't' }]);
    state.responses.service_report_versions = ok([
      { version_no: 1, status: 'RECHAZADO', snapshot: { s: 1 }, coordinator_name: 'Coord', client_signer_name: null, client_signed_at: null, created_at: 'c1', released_at: null },
    ]);
    state.responses.service_report_observations = ok([{ version_no: 1, comment: 'Falta foto', raised_at: 'o1' }]);
    const r = await repo.getReport('r1');
    expect(r.report).toEqual({ id: 'r1', projectId: null, damageId: 'd1', reportType: 'reparacion', folio: 'PE-1-26/A-12' });
    expect(r.draft).toEqual({ holder: 'tecnico', content: { x: 1 }, returnReason: 'Motivo largo', updatedAt: 't' });
    expect(r.versions[0]).toEqual({
      versionNo: 1, status: 'RECHAZADO', snapshot: { s: 1 }, coordinatorName: 'Coord', clientSignerName: null, clientSignedAt: null, createdAt: 'c1', releasedAt: null,
    });
    expect(r.observations).toEqual([{ versionNo: 1, comment: 'Falta foto', raisedAt: 'o1' }]);
  });

  it('para el cliente (RLS: solo aceptadas, sin borrador ni observaciones) no inventa nada', async () => {
    rows();
    state.responses.service_report_versions = ok([
      { version_no: 2, status: 'ACEPTADO', snapshot: { s: 2 }, coordinator_name: 'Coord', client_signer_name: 'Cliente', client_signed_at: 'f', created_at: 'c', released_at: 'r' },
    ]);
    const r = await repo.getReport('r1');
    expect(r.draft).toBeNull();
    expect(r.observations).toEqual([]);
    expect(r.versions.map((v) => v.status)).toEqual(['ACEPTADO']);
    expect(r.versions[0]).toMatchObject({ clientSignerName: 'Cliente', clientSignedAt: 'f', releasedAt: 'r' });
  });

  it('rechaza un informe que no es de reparación', async () => {
    state.responses.service_reports = ok([{ id: 'r2', project_id: 'p', repair_damage_id: null, report_type: 'inspeccion', folio: 'F' }]);
    await expect(repo.getReport('r2')).rejects.toThrow('No es un informe de reparación');
  });

  it('informe inexistente o invisible: error claro; error de la base se propaga', async () => {
    await expect(repo.getReport('nope')).rejects.toThrow('No se encontró el informe');
    state.responses.service_reports = { data: null, error: { message: 'boom' } };
    await expect(repo.getReport('r1')).rejects.toThrow('boom');
  });
});

describe('listTools', () => {
  it('trae solo las activas en su orden, por páginas de 1000', async () => {
    const page = Array.from({ length: 1000 }, (_, i) => ({ id: i, category: 'Manual', name: `H${i}`, extra: 1 }));
    state.responses.tools = (call) => ok(opOf(call, 'range')[1] === 0 ? page : [{ id: 1000, category: null, name: 'Última' }]);
    const tools = await repo.listTools();
    expect(tools).toHaveLength(1001);
    expect(tools[0]).toEqual({ id: 0, category: 'Manual', name: 'H0' });
    const [first, second] = callsOf('tools');
    expect(first.ops).toContainEqual(['eq', 'is_active', true]);
    expect(first.ops.filter((o) => o[0] === 'order').map((o) => o[1])).toEqual(['sort_order', 'id']);
    expect(opOf(second, 'range').slice(1)).toEqual([1000, 1999]);
  });
});

describe('photoUrl', () => {
  it('firma 3600 s en field-photos', async () => {
    await expect(repo.photoUrl('p/a.jpg')).resolves.toBe('https://x/p/a.jpg');
    expect(state.signed).toHaveBeenCalledWith('field-photos', 'p/a.jpg', 3600);
  });

  it('quita el nombre del bucket que guarda la app antes de firmar', async () => {
    await expect(repo.photoUrl('field-photos/p/a.jpg')).resolves.toBe('https://x/p/a.jpg');
    expect(state.signed).toHaveBeenCalledWith('field-photos', 'p/a.jpg', 3600);
  });

  it('da null si hay error o si lanza', async () => {
    state.signed.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect(await repo.photoUrl('p')).toBeNull();
    state.signed.mockRejectedValue(new Error('red'));
    expect(await repo.photoUrl('p')).toBeNull();
  });
});

describe('listParameterTypes', () => {
  it('lee repair_parameters por código y devuelve { código: tipo }', async () => {
    state.responses.repair_parameters = ok([
      { parameter_code: 'numero_capas', value_type: 'integer' },
      { parameter_code: 'descripcion_capas', value_type: 'text' },
    ]);
    await expect(repo.listParameterTypes(['numero_capas', 'descripcion_capas', 'numero_capas'])).resolves.toEqual({
      numero_capas: 'integer', descripcion_capas: 'text',
    });
    const [call] = callsOf('repair_parameters');
    expect(opOf(call, 'select')[1]).toContain('value_type');
    expect([...opOf(call, 'in')[2]].sort()).toEqual(['descripcion_capas', 'numero_capas']);
  });

  it('sin claves no consulta y un error se propaga', async () => {
    await expect(repo.listParameterTypes([])).resolves.toEqual({});
    expect(callsOf('repair_parameters')).toHaveLength(0);
    state.responses.repair_parameters = { data: null, error: { message: 'sin acceso' } };
    await expect(repo.listParameterTypes(['a'])).rejects.toThrow('sin acceso');
  });
});

describe('listClientReports', () => {
  it('une informe y versión aceptada por daño, sin versiones no aceptadas', async () => {
    state.responses.service_reports = ok([{ id: 'r1', repair_damage_id: 'd1' }, { id: 'r2', repair_damage_id: 'd2' }]);
    state.responses.service_report_versions = ok([
      { report_id: 'r1', version_no: 1, snapshot: { a: 1 }, coordinator_name: 'Coord', client_signer_name: null, client_signed_at: null, released_at: '2026-03-01T10:00:00Z' },
      { report_id: 'r1', version_no: 2, snapshot: { a: 2 }, coordinator_name: 'Coord', client_signer_name: 'Ana', client_signed_at: '2026-03-06T10:00:00Z', released_at: '2026-03-05T10:00:00Z' },
    ]);
    const map = await repo.listClientReports(['d1', 'd2', 'd3']);
    expect([...map.keys()]).toEqual(['d1']);
    expect(map.get('d1')).toEqual({
      reportId: 'r1', versionNo: 2, snapshot: { a: 2 }, coordinatorName: 'Coord', clientSignerName: 'Ana', clientSignedAt: '2026-03-06T10:00:00Z',
      releasedAt: '2026-03-05T10:00:00Z',
    });
    expect(opOf(callsOf('service_report_versions')[0], 'select')[1]).toContain('released_at');
    expect(callsOf('service_report_versions')[0].ops).toContainEqual(['eq', 'status', 'ACEPTADO']);
    expect(callsOf('service_reports')[0].ops).toContainEqual(['eq', 'report_type', 'reparacion']);
  });

  it('parte los ids en tandas de 200 y sin ids no consulta', async () => {
    await repo.listClientReports(Array.from({ length: 450 }, (_, i) => `d${i}`));
    expect(callsOf('service_reports')).toHaveLength(3);
    state.calls.length = 0;
    expect((await repo.listClientReports([])).size).toBe(0);
    expect(state.calls).toHaveLength(0);
  });

  it('propaga el error de la base', async () => {
    state.responses.service_reports = { data: null, error: { message: 'sin acceso' } };
    await expect(repo.listClientReports(['d1'])).rejects.toThrow('sin acceso');
  });
});
