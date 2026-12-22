import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchFilteredProjects } from './projectFiltering';
import { getProjectById, getProjectByName, getProjectHeaderById, projectsSource } from '@/pages/shared/data/projects';

// Cliente falso encadenable: registra cada llamada (tabla + operaciones) y responde según la tabla consultada.
const state = vi.hoisted(() => ({ calls: [], responses: {}, fetchPeopleByIds: vi.fn() }));
vi.mock('@/lib/supabase', () => {
  const builder = (table) => {
    const call = { table, ops: [] };
    state.calls.push(call);
    const chain = new Proxy({}, {
      get: (_, prop) => {
        if (prop === 'then') {
          return (resolve, reject) => {
            const r = state.responses[table];
            return Promise.resolve(r ?? { data: [], error: null }).then(resolve, reject);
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
vi.mock('./people', () => ({ fetchPeopleByIds: (...a) => state.fetchPeopleByIds(...a) }));

const USER = { id: 'u1' };
const opsOf = (call, name) => call.ops.filter((o) => o[0] === name);
const selectOf = (call) => opsOf(call, 'select')[0][1].replace(/\s+/g, ' ').trim();

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.fetchPeopleByIds.mockReset().mockResolvedValue(new Map([['s1', { full_name: 'Ana', email: 'ana@vind.test', role_key: 'supervisor' }]]));
});

describe('fetchFilteredProjects', () => {
  it('personal: lee `projects` con project_access y arma el equipo con las fichas de las personas (igual que antes)', async () => {
    state.responses.projects = { data: [{ id: 'p1', name: 'Sierra', project_access: [{ user_id: 's1' }] }], error: null };
    const rows = await fetchFilteredProjects(USER);
    expect(state.calls.map((c) => c.table)).toEqual(['projects']);
    expect(selectOf(state.calls[0])).toBe('*, project_access ( user_id )');
    expect(opsOf(state.calls[0], 'order')[0]).toEqual(['order', 'created_at', { ascending: false }]);
    expect(state.fetchPeopleByIds).toHaveBeenCalledWith(['s1']);
    expect(rows[0].staff).toEqual([{ id: 's1', full_name: 'Ana', email: 'ana@vind.test', role: 'supervisor' }]);
  });

  it('cliente: lee la vista `client_inspections`, sin embeber project_access ni pedir fichas del personal', async () => {
    state.responses.client_inspections = { data: [{ id: 'p1', name: 'Sierra', wind_farm: 'P.E. Sierra' }], error: null };
    const rows = await fetchFilteredProjects(USER, { client: true });
    expect(state.calls.map((c) => c.table)).toEqual(['client_inspections']);
    expect(selectOf(state.calls[0])).not.toMatch(/project_access/);
    expect(opsOf(state.calls[0], 'order')[0]).toEqual(['order', 'created_at', { ascending: false }]);
    expect(state.fetchPeopleByIds).not.toHaveBeenCalled();
    expect(rows).toEqual([{ id: 'p1', name: 'Sierra', wind_farm: 'P.E. Sierra', staff: [] }]);
  });

  it('cliente: un error de la vista deja la lista vacía', async () => {
    state.responses.client_inspections = { data: null, error: { message: 'x' } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await fetchFilteredProjects(USER, { client: true })).toEqual([]);
  });

  it('sin usuario devuelve [] sin consultar', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await fetchFilteredProjects(null, { client: true })).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });
});

describe('lecturas de un proyecto (pages/shared/data/projects)', () => {
  it('projectsSource: el cliente lee la vista; el personal, la tabla', () => {
    expect(projectsSource(true)).toBe('client_inspections');
    expect(projectsSource(false)).toBe('projects');
  });

  it('getProjectById: el personal sigue con select("*") sobre `projects`; el cliente pide las columnas de la vista', async () => {
    await getProjectById('p1');
    await getProjectById('p1', { client: true });
    const [staff, client] = state.calls;
    expect(staff.table).toBe('projects');
    expect(selectOf(staff)).toBe('*');
    expect(client.table).toBe('client_inspections');
    expect(selectOf(client).split(',').map((c) => c.trim()).sort()).toEqual(
      ['client', 'created_at', 'end_date', 'id', 'lat', 'lon', 'name', 'project_type', 'start_date', 'status', 'turbine_count', 'turbine_model', 'wind_farm', 'wind_farm_id'],
    );
    expect(opsOf(client, 'eq')).toEqual([['eq', 'id', 'p1']]);
  });

  it('getProjectHeaderById y getProjectByName eligen la fuente según `client`', async () => {
    await getProjectHeaderById('p1', { client: true });
    await getProjectByName('Sierra', { client: true });
    await getProjectByName('Sierra');
    expect(state.calls.map((c) => c.table)).toEqual(['client_inspections', 'client_inspections', 'projects']);
    expect(opsOf(state.calls[1], 'eq')).toEqual([['eq', 'name', 'Sierra']]);
  });
});
