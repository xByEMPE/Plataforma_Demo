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
  // RPC: se registra como la "tabla" `rpc:<nombre>` con sus argumentos.
  const rpc = (name, args) => {
    state.calls.push({ table: `rpc:${name}`, ops: [['rpc', name, args]] });
    const r = state.responses[`rpc:${name}`];
    return Promise.resolve(r ?? { data: null, error: null });
  };
  return { supabase: { from: builder, rpc } };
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

  it('quita los avisos repetidos con el mismo cuerpo y deja el más reciente', async () => {
    state.responses.notifications = {
      data: [
        { id: 'n3', body: 'RES: saldo -2 en Equipo demo (PE-1)', created_at: '2026-12-23T10:00:00Z' },
        { id: 'n2', body: 'FIB: saldo -1 en Equipo demo (PE-1)', created_at: '2026-12-22T11:00:00Z' },
        { id: 'n1', body: 'RES: saldo -2 en Equipo demo (PE-1)', created_at: '2026-12-22T10:00:00Z' },
      ],
      error: null,
    };
    const out = await repo.listOveruse('2026-12-21');
    const [call] = callsOf('notifications');
    expect(opsOf(call, 'order')).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(out.map((n) => n.id)).toEqual(['n3', 'n2']);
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

  it('pagina el saldo de 1000 en 1000 (max_rows de PostgREST) y une las páginas', async () => {
    const mk = (from, n) => Array.from({ length: n }, (_, i) => ({
      team_id: 't1', material_id: `m${from + i}`, code: `C${String(from + i).padStart(4, '0')}`, material_name: 'X', unit: 'kg',
      received: 1, sent: 0, consumed: 0, balance: 1, exceeded: false,
    }));
    state.responses.team_material_balance = (call) => {
      const [, start] = opsOf(call, 'range')[0] ?? [];
      return { data: start === 0 ? mk(0, 1000) : start === 1000 ? mk(1000, 1) : [], error: null };
    };
    const out = await repo.listTeamBalances();
    const calls = callsOf('team_material_balance');
    expect(calls.map((c) => opsOf(c, 'range')[0].slice(1))).toEqual([[0, 999], [1000, 1999]]);
    calls.forEach((c) => expect(opsOf(c, 'order').length).toBeGreaterThan(0));
    const team = out[1].teams.find((t) => t.teamId === 't1');
    expect(team.rows).toHaveLength(1001);
    expect(team.rows.at(-1).materialId).toBe('m1000');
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

describe('listProjects', () => {
  it('proyectos programados, en ejecución o pausados por código (filtro del Excel)', async () => {
    state.responses.projects_backoffice = {
      data: [
        { id: 'p1', code: 'PE-162-26', name: 'Uno', status: 'en_ejecucion' },
        { id: 'p9', code: 'PE-001-26', name: 'Viejo', status: 'finalizado' },
        { id: 'p2', code: 'PE-100-26', name: 'Dos', status: 'programado' },
      ],
      error: null,
    };
    const out = await repo.listProjects();
    const [call] = callsOf('projects_backoffice');
    expect(opsOf(call, 'in')).toContainEqual(['in', 'status', ['programado', 'en_ejecucion', 'pausado']]);
    expect(out).toEqual([
      { id: 'p2', code: 'PE-100-26', name: 'Dos' },
      { id: 'p1', code: 'PE-162-26', name: 'Uno' },
    ]);
  });

  it('un error de la base lanza con su mensaje', async () => {
    state.responses.projects_backoffice = { data: null, error: { message: 'boom' } };
    await expect(repo.listProjects()).rejects.toThrow('boom');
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
    state.responses.materials = { data: [{ id: 'm1', code: 'RES', name: 'Resina', unit: 'kg', equipment: [] }], error: null };
    const out = await repo.listCatalog();
    const [call] = callsOf('materials');
    expect(opsOf(call, 'eq')).toContainEqual(['eq', 'is_active', true]);
    expect(opsOf(call, 'not')).toContainEqual(['not', 'unit', 'is', null]);
    expect(opsOf(call, 'order')[0]).toEqual(['order', 'code']);
    expect(out).toEqual([{ id: 'm1', code: 'RES', name: 'Resina', unit: 'kg' }]);
  });

  it('excluye los materiales controlados por pieza (con renglones en equipment)', async () => {
    state.responses.materials = {
      data: [
        { id: 'm1', code: 'EPP-001', name: 'Arnés', unit: 'pza', equipment: [{ id: 'e1' }] },
        { id: 'm2', code: 'RES', name: 'Resina', unit: 'kg', equipment: [] },
      ],
      error: null,
    };
    const out = await repo.listCatalog();
    const [call] = callsOf('materials');
    expect(opsOf(call, 'select')[0][1]).toMatch(/equipment\(id\)/);
    expect(opsOf(call, 'is')).toContainEqual(['is', 'equipment', null]);
    expect(out).toEqual([{ id: 'm2', code: 'RES', name: 'Resina', unit: 'kg' }]);
  });
});

describe('listCatalog: materiales fusionados', () => {
  it('excluye los materiales fusionados en otro (merged_into_id)', async () => {
    state.responses.materials = {
      data: [
        { id: 'm1', code: 'RES', name: 'Resina', unit: 'kg', merged_into_id: null, equipment: [] },
        { id: 'm2', code: 'RES-OLD', name: 'Resina vieja', unit: 'kg', merged_into_id: 'm1', equipment: [] },
      ],
      error: null,
    };
    const out = await repo.listCatalog();
    const [call] = callsOf('materials');
    expect(opsOf(call, 'is')).toContainEqual(['is', 'merged_into_id', null]);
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
  it('llama a la RPC atómica con el equipo, quien recibe, la fecha y los renglones en orden', async () => {
    state.responses['rpc:assign_team_material'] = { data: 'mv1', error: null };
    await expect(repo.assignMaterial(INPUT)).resolves.toBeUndefined();
    const calls = callsOf('rpc:assign_team_material');
    expect(calls).toHaveLength(1);
    expect(calls[0].ops[0][2]).toEqual({
      p_team: 't1',
      p_received_by: 'c1',
      p_moved_on: '2026-12-22',
      p_items: [{ material_id: 'm1', quantity: 5 }, { material_id: 'm2', quantity: 2.5 }],
    });
  });

  it('no escribe tablas desde el cliente (el tipo y los renglones los decide la base, en una transacción)', async () => {
    await repo.assignMaterial(INPUT);
    expect(callsOf('team_material_movements')).toHaveLength(0);
    expect(callsOf('team_material_movement_items')).toHaveLength(0);
  });

  it('un error de la base rechaza con su mensaje', async () => {
    state.responses['rpc:assign_team_material'] = {
      data: null,
      error: { message: 'Un material sin unidad de control no se entrega (RN-ALM-02)' },
    };
    await expect(repo.assignMaterial(INPUT)).rejects.toThrow('Un material sin unidad de control no se entrega (RN-ALM-02)');
  });
});
