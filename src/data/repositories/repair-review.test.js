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
      location: 'root-LE', damageType: 'Erosión', technician: 'Luis', lastSubmittedAt: '2026-12-03T10:00:00Z', pending: 2,
    });
    expect(q[0].technician).toBe('Ana');
    const runs = callsOf('process_runs')[0];
    expect(runs.ops.find((o) => o[0] === 'eq')).toEqual(['eq', 'status', 'ENVIADO_A_CALIDAD']);
  });

  it('sin procesos enviados devuelve vacío sin más consultas', async () => {
    state.responses.process_runs = ok([]);
    expect(await repo.listQueue()).toEqual([]);
    expect(callsOf('repair_damages')).toHaveLength(0);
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
    { parameter_code: 'temp', unit: '°C', description: 'Temperatura' },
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
      { key: 'temp', label: 'Temperatura', unit: '°C', value: 21, correction: null },
      { key: 'otro', label: 'otro', unit: null, value: 'x', correction: null },
    ]);
    expect(d.processes[0].technician).toBe('Ana');
    expect(d.damage).toMatchObject({ id: 'd1', blade: 'B', status: 'finalizado', released: false, releasedAt: null, turbine: 'WTG-07' });
  });

  it('pega la última corrección por clave con el nombre de quien corrigió (o su uuid)', async () => {
    setupDetail([run({ status: 'ENVIADO_A_CALIDAD', params: { temp: 25 } })], {
      process_run_corrections: ok([
        { run_id: 'r1', param_key: 'temp', old_value: 20, new_value: 22, corrected_by: 'u1', corrected_at: '2026-12-04T10:00:00Z' },
        { run_id: 'r1', param_key: 'temp', old_value: 22, new_value: 25, corrected_by: 'u2', corrected_at: '2026-12-05T10:00:00Z' },
      ]),
      staff_members: ok([{ user_id: 'u1', full_name: 'Revisor Uno' }]),
    });
    const d = await repo.getDamageReview('d1');
    expect(d.processes[0].values[0].correction).toEqual({ oldValue: 22, by: 'u2', at: '2026-12-05T10:00:00Z' });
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

describe('listArchive', () => {
  it('agrupa cliente, año y mes de signed_at, lo más reciente primero', async () => {
    state.responses.repair_damage_signoffs = ok([
      { damage_id: 'd1', signed_at: '2026-12-10T18:00:00Z' },
      { damage_id: 'd2', signed_at: '2026-12-20T18:00:00Z' },
      { damage_id: 'd3', signed_at: '2026-06-15T18:00:00Z' },
      { damage_id: 'd4', signed_at: '2025-03-15T18:00:00Z' },
    ]);
    const other = { code: 'PE-2-26', client: { name: 'Zeta' } };
    state.responses.repair_damages = ok([
      damageRow('d1'), damageRow('d2'), damageRow('d3'),
      damageRow('d4', { project: other, turbine: { name: 'WTG-01' } }),
    ]);
    const a = await repo.listArchive();
    expect(a.map((g) => [g.client, g.year, g.month, g.damages.map((d) => d.damageId)])).toEqual([
      ['Eólica del Golfo', 2026, 12, ['d2', 'd1']],
      ['Eólica del Golfo', 2026, 6, ['d3']],
      ['Zeta', 2025, 3, ['d4']],
    ]);
    expect(a[2].damages[0]).toEqual({ damageId: 'd4', projectCode: 'PE-2-26', turbine: 'WTG-01', damageType: 'Erosión', releasedAt: '2025-03-15T18:00:00Z' });
    const sig = callsOf('repair_damage_signoffs')[0];
    expect(sig.ops).toContainEqual(['eq', 'signer_role', 'calidad']);
  });

  it('sin firmas devuelve vacío', async () => {
    state.responses.repair_damage_signoffs = ok([]);
    expect(await repo.listArchive()).toEqual([]);
  });
});
