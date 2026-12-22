import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getWarehouseRepository } from './warehouseRepository';

// Cliente falso encadenable: registra cada llamada y responde según la tabla consultada.
const state = vi.hoisted(() => ({ calls: [], responses: {} }));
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
      auth: { getUser: async () => ({ data: { user: { id: 'u-almacen' } }, error: null }) },
    },
  };
});

const repo = getWarehouseRepository();
const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opsOf = (call, name) => call.ops.filter((o) => o[0] === name);

const CONTROL = [
  { team_id: 't1', material_id: 'm1', week_start: '2026-12-21', received: '10', sent: 2, consumed: 3 },
  { team_id: 't2', material_id: 'm2', week_start: '2026-12-21', received: 0, sent: 0, consumed: 1.5 },
  { team_id: 't1', material_id: 'm2', week_start: '2026-12-21', received: 5, sent: 1, consumed: 0 },
  { team_id: 't3', material_id: 'm1', week_start: '2026-12-21', received: 9, sent: 9, consumed: 9 },
];
const TEAMS = [
  { id: 't1', name: 'Equipo demo', project_id: 'p1' },
  { id: 't2', name: 'Equipo demo', project_id: 'p2' },
  { id: 't3', name: 'Equipo viejo', project_id: 'p3' },
];
const PROJECTS = [
  { id: 'p1', code: 'PE-162-26', name: 'Uno', status: 'en_ejecucion' },
  { id: 'p2', code: 'PE-100-26', name: 'Dos', status: 'pausado' },
  { id: 'p3', code: 'PE-050-26', name: 'Tres', status: 'terminado' },
];
const MATERIALS = [
  { id: 'm1', name: 'Resina', code: 'RES', unit: 'kg' },
  { id: 'm2', name: 'Fibra', code: 'FIB', unit: 'm' },
];

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {
    material_weekly_control: { data: CONTROL, error: null },
    project_teams: { data: TEAMS, error: null },
    projects_backoffice: { data: PROJECTS, error: null },
    materials: { data: MATERIALS, error: null },
    notifications: { data: [], error: null },
  };
});

describe('listWeek', () => {
  it('consulta la vista por week_start', async () => {
    await repo.listWeek('2026-12-21');
    const [call] = callsOf('material_weekly_control');
    expect(opsOf(call, 'eq')).toContainEqual(['eq', 'week_start', '2026-12-21']);
  });

  it('agrupa por proyecto, ordena por código y une equipo, material y unidad', async () => {
    const out = await repo.listWeek('2026-12-21');
    expect(out.map((p) => [p.projectId, p.projectCode, p.projectName])).toEqual([
      ['p2', 'PE-100-26', 'Dos'],
      ['p1', 'PE-162-26', 'Uno'],
    ]);
    expect(out[0].rows).toEqual([{ teamName: 'Equipo demo', materialName: 'Fibra', unit: 'm', received: 0, sent: 0, consumed: 1.5 }]);
    expect(out[1].rows).toEqual([
      { teamName: 'Equipo demo', materialName: 'Fibra', unit: 'm', received: 5, sent: 1, consumed: 0 },
      { teamName: 'Equipo demo', materialName: 'Resina', unit: 'kg', received: 10, sent: 2, consumed: 3 },
    ]);
  });

  it('pide solo proyectos en ejecución o pausados y descarta los demás aunque lleguen', async () => {
    const out = await repo.listWeek('2026-12-21');
    const [call] = callsOf('projects_backoffice');
    expect(opsOf(call, 'in')).toContainEqual(['in', 'status', ['en_ejecucion', 'pausado']]);
    expect(out.map((p) => p.projectId)).not.toContain('p3');
  });

  it('sin movimientos devuelve [] sin consultar equipos', async () => {
    state.responses.material_weekly_control = { data: [], error: null };
    expect(await repo.listWeek('2026-12-21')).toEqual([]);
    expect(callsOf('project_teams')).toHaveLength(0);
  });

  it('un error de la base lanza con su mensaje', async () => {
    state.responses.material_weekly_control = { data: null, error: { message: 'permission denied' } };
    await expect(repo.listWeek('2026-12-21')).rejects.toThrow('permission denied');
  });
});

describe('listOveruse', () => {
  it('filtra por el título exacto y el rango [lunes, lunes siguiente) en hora local', async () => {
    state.responses.notifications = { data: [{ id: 'n1', body: 'RES: saldo -2 en Equipo demo', created_at: '2026-12-22T10:00:00Z' }], error: null };
    const out = await repo.listOveruse('2026-12-21');
    const [call] = callsOf('notifications');
    expect(opsOf(call, 'eq')).toContainEqual(['eq', 'title', 'Consumo mayor al saldo del equipo']);
    expect(opsOf(call, 'gte')).toContainEqual(['gte', 'created_at', new Date('2026-12-21T00:00:00').toISOString()]);
    expect(opsOf(call, 'lt')).toContainEqual(['lt', 'created_at', new Date('2026-12-28T00:00:00').toISOString()]);
    expect(out).toEqual([{ id: 'n1', body: 'RES: saldo -2 en Equipo demo', createdAt: '2026-12-22T10:00:00Z' }]);
  });

  it('un error de la base lanza con su mensaje', async () => {
    state.responses.notifications = { data: null, error: { message: 'boom' } };
    await expect(repo.listOveruse('2026-12-21')).rejects.toThrow('boom');
  });
});

describe('listTeamBalances', () => {
  const BAL_PROJECTS = [
    { id: 'p1', code: 'PE-162-26', name: 'Uno', status: 'en_ejecucion' },
    { id: 'p2', code: 'PE-100-26', name: 'Dos', status: 'programado' },
    { id: 'p9', code: 'PE-001-26', name: 'Viejo', status: 'finalizado' },
  ];
  const BAL_TEAMS = [
    { id: 't1', name: 'Equipo B', project_id: 'p1', sort_order: 2 },
    { id: 't2', name: 'Equipo A', project_id: 'p1', sort_order: 1 },
    { id: 't3', name: 'Equipo sin material', project_id: 'p2', sort_order: 1 },
    { id: 't9', name: 'Equipo viejo', project_id: 'p9', sort_order: 1 },
  ];
  const BALANCE = [
    { team_id: 't1', project_id: 'p1', team_name: 'Equipo B', material_id: 'm1', code: 'RES', material_name: 'Resina', category: 'X', unit: 'kg', received: '10', sent: '2', consumed: '3', balance: '5', exceeded: false },
    { team_id: 't1', project_id: 'p1', team_name: 'Equipo B', material_id: 'm2', code: 'FIB', material_name: 'Fibra', category: 'X', unit: 'm', received: 0, sent: 0, consumed: 1.5, balance: -1.5, exceeded: true },
  ];

  beforeEach(() => {
    state.responses.projects_backoffice = { data: BAL_PROJECTS, error: null };
    state.responses.project_teams = { data: BAL_TEAMS, error: null };
    state.responses.team_material_balance = { data: BALANCE, error: null };
  });

  it('pide proyectos programados, en ejecución o pausados y sus equipos activos', async () => {
    await repo.listTeamBalances();
    const [projects] = callsOf('projects_backoffice');
    expect(opsOf(projects, 'in')).toContainEqual(['in', 'status', ['programado', 'en_ejecucion', 'pausado']]);
    const [teams] = callsOf('project_teams');
    expect(opsOf(teams, 'eq')).toContainEqual(['eq', 'is_active', true]);
  });

  it('descarta proyectos finalizados aunque lleguen y ordena por código', async () => {
    const out = await repo.listTeamBalances();
    expect(out.map((p) => [p.projectId, p.projectCode, p.projectName])).toEqual([
      ['p2', 'PE-100-26', 'Dos'],
      ['p1', 'PE-162-26', 'Uno'],
    ]);
  });

  it('incluye un equipo sin movimientos con rows vacío', async () => {
    const out = await repo.listTeamBalances();
    expect(out[0].teams).toEqual([{ teamId: 't3', teamName: 'Equipo sin material', rows: [] }]);
  });

  it('calcula assigned = received − sent y conserva un consumo sin asignación como excedido', async () => {
    const out = await repo.listTeamBalances();
    const p1 = out[1];
    expect(p1.teams.map((t) => t.teamId)).toEqual(['t2', 't1']);
    expect(p1.teams[1].rows).toEqual([
      { materialId: 'm2', code: 'FIB', name: 'Fibra', unit: 'm', assigned: 0, consumed: 1.5, remaining: -1.5, exceeded: true },
      { materialId: 'm1', code: 'RES', name: 'Resina', unit: 'kg', assigned: 8, consumed: 3, remaining: 5, exceeded: false },
    ]);
  });

  it('sin proyectos activos devuelve [] sin consultar equipos', async () => {
    state.responses.projects_backoffice = { data: [], error: null };
    expect(await repo.listTeamBalances()).toEqual([]);
    expect(callsOf('project_teams')).toHaveLength(0);
  });

  it('un error de la base lanza con su mensaje', async () => {
    state.responses.team_material_balance = { data: null, error: { message: 'permission denied' } };
    await expect(repo.listTeamBalances()).rejects.toThrow('permission denied');
  });
});

describe('listTeamMembers', () => {
  it('devuelve los técnicos activos del equipo por nombre', async () => {
    state.responses.project_technicians = {
      data: [
        { collaborator_id: 'c2', collaborators: { full_name: 'Zoe Ruiz' } },
        { collaborator_id: 'c1', collaborators: { full_name: 'Ana Pérez' } },
      ],
      error: null,
    };
    const out = await repo.listTeamMembers('t1');
    const [call] = callsOf('project_technicians');
    expect(opsOf(call, 'eq')).toEqual(expect.arrayContaining([['eq', 'team_id', 't1'], ['eq', 'is_active', true]]));
    expect(out).toEqual([
      { collaboratorId: 'c1', fullName: 'Ana Pérez' },
      { collaboratorId: 'c2', fullName: 'Zoe Ruiz' },
    ]);
  });
});

describe('listCatalog', () => {
  it('pide materiales activos con unidad, por código', async () => {
    state.responses.materials = { data: [{ id: 'm1', code: 'RES', name: 'Resina', unit: 'kg' }], error: null };
    const out = await repo.listCatalog();
    const [call] = callsOf('materials');
    expect(opsOf(call, 'eq')).toContainEqual(['eq', 'is_active', true]);
    expect(opsOf(call, 'not')).toContainEqual(['not', 'unit', 'is', null]);
    expect(opsOf(call, 'order')[0]).toEqual(['order', 'code']);
    expect(out).toEqual([{ id: 'm1', code: 'RES', name: 'Resina', unit: 'kg' }]);
  });
});

describe('assignMaterial', () => {
  const INPUT = {
    teamId: 't1',
    receivedBy: 'c1',
    movedOn: '2026-12-22',
    items: [{ materialId: 'm1', quantity: 5 }, { materialId: 'm2', quantity: 2.5 }],
  };
  const isInsert = (call) => opsOf(call, 'insert').length > 0;
  const isDelete = (call) => opsOf(call, 'delete').length > 0;
  /** Movimientos: la consulta de asignación previa responde `prior`; el insert devuelve el id del encabezado. */
  const movements = (prior) => (call) => {
    if (isInsert(call)) return { data: { id: 'mv1' }, error: null };
    if (isDelete(call)) return { data: null, error: null };
    return { data: prior, error: null };
  };

  beforeEach(() => {
    state.responses.team_material_movement_items = { data: null, error: null };
  });

  it('sin asignación previa inserta kind asignacion con renglones 1..n', async () => {
    state.responses.team_material_movements = movements([]);
    await repo.assignMaterial(INPUT);
    const [prior, header] = callsOf('team_material_movements');
    expect(opsOf(prior, 'eq')).toEqual(expect.arrayContaining([['eq', 'to_team_id', 't1'], ['eq', 'kind', 'asignacion']]));
    expect(opsOf(header, 'insert')[0][1]).toEqual({
      kind: 'asignacion',
      to_team_id: 't1',
      received_by_collaborator_id: 'c1',
      moved_on: '2026-12-22',
      recorded_by: 'u-almacen',
    });
    expect(opsOf(header, 'select')).toContainEqual(['select', 'id']);
    expect(opsOf(header, 'single')).toHaveLength(1);
    const [items] = callsOf('team_material_movement_items');
    expect(opsOf(items, 'insert')[0][1]).toEqual([
      { movement_id: 'mv1', line_no: 1, material_id: 'm1', quantity: 5 },
      { movement_id: 'mv1', line_no: 2, material_id: 'm2', quantity: 2.5 },
    ]);
  });

  it('con una asignación previa inserta kind adicional', async () => {
    state.responses.team_material_movements = movements([{ id: 'old' }]);
    await repo.assignMaterial(INPUT);
    const header = callsOf('team_material_movements').find(isInsert);
    expect(opsOf(header, 'insert')[0][1].kind).toBe('adicional');
  });

  it('un error de la base al guardar el encabezado rechaza con su mensaje', async () => {
    state.responses.team_material_movements = (call) => (isInsert(call)
      ? { data: null, error: { message: 'Quien recibe o devuelve debe ser técnico de ese equipo' } }
      : { data: [], error: null });
    await expect(repo.assignMaterial(INPUT)).rejects.toThrow('Quien recibe o devuelve debe ser técnico de ese equipo');
    expect(callsOf('team_material_movement_items')).toHaveLength(0);
  });

  it('si fallan los renglones borra el encabezado recién creado y rechaza con el mensaje de la base', async () => {
    state.responses.team_material_movements = movements([]);
    state.responses.team_material_movement_items = { data: null, error: { message: 'Un material sin unidad de control no se entrega (RN-ALM-02)' } };
    await expect(repo.assignMaterial(INPUT)).rejects.toThrow('Un material sin unidad de control no se entrega (RN-ALM-02)');
    const del = callsOf('team_material_movements').find(isDelete);
    expect(del).toBeDefined();
    expect(opsOf(del, 'eq')).toContainEqual(['eq', 'id', 'mv1']);
  });
});
