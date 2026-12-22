import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getClientProjectsRepository } from './clientProjectsRepository';

// Cliente falso encadenable: registra cada llamada y responde según la tabla consultada.
const state = vi.hoisted(() => ({ calls: [], responses: {}, rpc: vi.fn() }));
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
            return Promise.resolve(out ?? { data: [], count: 0, error: null }).then(resolve, reject);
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
  return { supabase: { from: builder, rpc: (...a) => state.rpc(...a) } };
});

const repo = getClientProjectsRepository();
const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opsOf = (call, name) => call.ops.filter((o) => o[0] === name);

const ID = '11111111-1111-4111-8111-111111111111';
const projectRow = (over = {}) => ({
  id: ID, code: 'PE-0821-26', name: 'Reparación de palas', client_name: 'Eólica del Golfo', park_name: 'P.E. Sierra Norte',
  park_city: 'Acuña', park_state: 'Coahuila', service_name: 'Reparación de palas', service_line: 'PALAS',
  start_date: '2026-10-27', end_date: '2026-12-19', actual_start_date: '2026-10-28', actual_end_date: null, turbines_planned: 12,
  ...over,
});

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.rpc.mockReset();
});

const expectNoInternalTables = () => {
  expect(callsOf('projects_backoffice')).toEqual([]);
  expect(callsOf('repair_damages')).toEqual([]);
};

describe('clientProjectsRepository.listProjects', () => {
  it('consulta client_projects y mapea los campos (cliente, ubicación «Ciudad, Estado», línea, WTG)', async () => {
    state.responses.client_projects = { data: [projectRow()], error: null };
    const rows = await repo.listProjects();
    expect(callsOf('client_projects')).toHaveLength(1);
    expect(rows[0]).toEqual({
      id: ID, code: 'PE-0821-26', name: 'Reparación de palas', clientName: 'Eólica del Golfo', parkName: 'P.E. Sierra Norte',
      parkLocation: 'Acuña, Coahuila', serviceName: 'Reparación de palas', line: 'Palas', startDate: '2026-10-27',
      endDate: '2026-12-19', actualStartDate: '2026-10-28', actualEndDate: null, wtg: 12,
    });
    expectNoInternalTables();
  });

  it('una fila con campos nulos se mapea con «—» y null, sin romper', async () => {
    state.responses.client_projects = {
      data: [{ id: 'x', code: null, name: null, client_name: null, park_name: null, park_city: null, park_state: null }],
      error: null,
    };
    const [row] = await repo.listProjects();
    expect(row).toMatchObject({ code: '—', name: '—', clientName: '—', parkName: '—', parkLocation: '—', serviceName: '—', wtg: null });
  });

  it('un error de la base se lanza con su mensaje', async () => {
    state.responses.client_projects = { data: null, error: { message: 'permission denied' } };
    await expect(repo.listProjects()).rejects.toThrow('permission denied');
  });
});

describe('clientProjectsRepository.getProject', () => {
  it('consulta client_projects por id y devuelve el proyecto mapeado', async () => {
    state.responses.client_projects = { data: projectRow(), error: null };
    const p = await repo.getProject(ID);
    const call = callsOf('client_projects')[0];
    expect(opsOf(call, 'eq')[0]).toEqual(['eq', 'id', ID]);
    expect(p).toMatchObject({ id: ID, parkLocation: 'Acuña, Coahuila' });
    expectNoInternalTables();
  });

  it('un id que no es UUID → null sin consultar; sin fila → null', async () => {
    expect(await repo.getProject('no-es-uuid')).toBeNull();
    expect(state.calls).toHaveLength(0);
    state.responses.client_projects = { data: null, error: null };
    expect(await repo.getProject(ID)).toBeNull();
  });
});

describe('clientProjectsRepository.listReleasedDamages', () => {
  it('consulta client_released_damages del proyecto, ordenado por released_at desc, y mapea', async () => {
    state.responses.client_released_damages = {
      data: [{
        id: 'd1', project_id: 'p1', turbine_name: 'A 01', blade_position: 'A', location_code: 'LE-12', damage_type: 'Erosión',
        released_at: '2026-12-10T15:00:00Z',
      }],
      error: null,
    };
    const rows = await repo.listReleasedDamages({ projectId: 'p1' });
    const call = callsOf('client_released_damages')[0];
    expect(opsOf(call, 'eq')).toContainEqual(['eq', 'project_id', 'p1']);
    expect(opsOf(call, 'order')[0]).toEqual(['order', 'released_at', { ascending: false }]);
    expect(rows).toEqual([{
      id: 'd1', projectId: 'p1', turbineName: 'A 01', bladePosition: 'A', locationCode: 'LE-12', damageType: 'Erosión',
      releasedAt: '2026-12-10T15:00:00Z',
    }]);
    expectNoInternalTables();
  });

  it('sin proyecto lista todos los daños liberados que la base le deja ver (sin filtro por proyecto)', async () => {
    await repo.listReleasedDamages();
    const call = callsOf('client_released_damages')[0];
    expect(opsOf(call, 'eq')).toEqual([]);
    expectNoInternalTables();
  });
});
