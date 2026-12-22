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
  return { supabase: { from: builder } };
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
