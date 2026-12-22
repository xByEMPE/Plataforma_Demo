import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getInspectionProgress, getInspectionTurbines, listInspectionProjects } from './inspectionProjectsRepository';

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
  return { supabase: { from: builder, rpc: (...a) => state.rpc(...a) } };
});

const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opsOf = (call, name) => call.ops.filter((o) => o[0] === name);

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.rpc.mockReset().mockResolvedValue({ data: [], error: null });
});

describe('listInspectionProjects', () => {
  it('lee la tabla anterior `projects` del más reciente al más antiguo y la convierte en filas de inspección', async () => {
    state.responses.projects = {
      data: [
        { id: 'd1', name: 'Inspección dron Sierra', client: 'Eólica del Golfo', wind_farm: 'P.E. Sierra', status: 'En progreso', turbine_count: 30, project_type: 'DRONE', created_at: '2025-03-04T10:00:00Z' },
        { id: 'l1', name: 'LPS Norte', client: null, wind_farm: null, status: 'Completado', turbine_count: null, project_type: 'LPS', created_at: '2024-11-01T10:00:00Z' },
      ],
      error: null,
    };
    const rows = await listInspectionProjects();
    const call = callsOf('projects')[0];
    expect(opsOf(call, 'order')[0]).toEqual(['order', 'created_at', { ascending: false }]);
    expect(rows).toEqual([
      { id: 'd1', kind: 'inspeccion', type: 'Dron', name: 'Inspección dron Sierra', clientName: 'Eólica del Golfo', parkName: 'P.E. Sierra', wtg: 30, status: 'En progreso', group: 'activos', createdYear: 2025 },
      { id: 'l1', kind: 'inspeccion', type: 'LPS', name: 'LPS Norte', clientName: '—', parkName: '—', wtg: null, status: 'Completado', group: 'concluidos', createdYear: 2024 },
    ]);
  });

  it('un error de la base se propaga', async () => {
    state.responses.projects = { data: null, error: { message: 'permission denied' } };
    await expect(listInspectionProjects()).rejects.toThrow('permission denied');
  });

  it('cliente: lee la vista `client_inspections` (no la tabla `projects`) con las mismas columnas y orden', async () => {
    state.responses.client_inspections = {
      data: [{ id: 'd1', name: 'Inspección dron Sierra', client: 'Eólica del Golfo', wind_farm: 'P.E. Sierra', status: 'Aprobado', turbine_count: 30, project_type: 'DRONE', created_at: '2025-03-04T10:00:00Z' }],
      error: null,
    };
    const rows = await listInspectionProjects({ client: true });
    expect(callsOf('projects')).toHaveLength(0);
    const call = callsOf('client_inspections')[0];
    expect(opsOf(call, 'select')[0][1]).toBe('id, name, client, wind_farm, status, turbine_count, project_type, created_at');
    expect(opsOf(call, 'order')[0]).toEqual(['order', 'created_at', { ascending: false }]);
    expect(rows.map((r) => r.id)).toEqual(['d1']);
  });

  it('personal (por omisión): sigue leyendo la tabla `projects`', async () => {
    await listInspectionProjects({ client: false });
    expect(callsOf('projects')).toHaveLength(1);
    expect(callsOf('client_inspections')).toHaveLength(0);
  });
});

describe('getInspectionProgress', () => {
  const dron = { id: 'd1', type: 'Dron', wtg: 10 };

  it('dron: turbinas del proyecto + rpc get_project_progress (12 secciones o Aprobado)', async () => {
    state.responses.turbines = { data: [{ id: 't1', status: 'Aprobado' }, { id: 't2', status: 'En progreso' }, { id: 't3', status: 'En progreso' }], error: null };
    state.rpc.mockResolvedValue({ data: [{ turbine_id: 't2', completed_sections: 12 }, { turbine_id: 't3', completed_sections: 4 }], error: null });
    expect(await getInspectionProgress(dron)).toEqual({ done: 2, total: 10, pct: 20 });
    expect(state.rpc).toHaveBeenCalledWith('get_project_progress', { p_project_id: 'd1' });
    expect(opsOf(callsOf('turbines')[0], 'eq')[0]).toEqual(['eq', 'project_id', 'd1']);
  });

  it('cliente: cuenta solo las turbinas Aprobado', async () => {
    state.responses.turbines = { data: [{ id: 't1', status: 'Aprobado' }, { id: 't2', status: 'En progreso' }], error: null };
    state.rpc.mockResolvedValue({ data: [{ turbine_id: 't2', completed_sections: 12 }], error: null });
    expect(await getInspectionProgress(dron, { approvedOnly: true })).toEqual({ done: 1, total: 10, pct: 10 });
  });

  it('LPS: no llama a la rpc; usa estado y lps_data', async () => {
    state.responses.turbines = { data: [{ id: 'a', status: 'Pendiente', lps_data: { fotos: [1] } }, { id: 'b', status: 'Pendiente', lps_data: {} }], error: null };
    expect(await getInspectionProgress({ id: 'l1', type: 'LPS', wtg: 4 })).toEqual({ done: 1, total: 4, pct: 25 });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('sin turbinas ni conteo → null', async () => {
    expect(await getInspectionProgress({ id: 'x', type: 'Dron', wtg: null })).toBeNull();
  });

  it('un error de la rpc se propaga', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'rpc caída' } });
    await expect(getInspectionProgress(dron)).rejects.toThrow('rpc caída');
  });
});

describe('getInspectionTurbines', () => {
  it('dron: trae coordenadas y foto para el mapa; el cliente recibe solo las Aprobado', async () => {
    state.responses.turbines = { data: [{ id: 't1', status: 'Aprobado', turbine_name: 'A01' }, { id: 't2', status: 'En progreso', turbine_name: 'A02' }], error: null };
    const out = await getInspectionTurbines({ id: 'd1', type: 'Dron' }, { approvedOnly: true });
    expect(out.turbines.map((t) => t.id)).toEqual(['t1']);
    expect(opsOf(callsOf('turbines')[0], 'select')[0][1]).toMatch(/coordinates/);
  });

  it('LPS: trae coordenadas para el mapa además de lps_data, sin la rpc', async () => {
    state.responses.turbines = { data: [{ id: 'a', status: 'Pendiente', turbine_name: 'WTG-01', lps_data: {} }], error: null };
    const out = await getInspectionTurbines({ id: 'l1', type: 'LPS' });
    const select = opsOf(callsOf('turbines')[0], 'select')[0][1];
    expect(select).toMatch(/\bcoordinates\b/);
    expect(select).toMatch(/\blps_data\b/);
    expect(out).toEqual({ turbines: [{ id: 'a', status: 'Pendiente', turbine_name: 'WTG-01', lps_data: {} }], progressRows: [] });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
