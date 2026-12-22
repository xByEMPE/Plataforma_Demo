import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getAccessRepository } from './accessRepository';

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

const repo = getAccessRepository();
const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opsOf = (call, name) => call.ops.filter((o) => o[0] === name);

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const tech = (over = {}) => ({
  project_id: P1, collaborator_id: 'c1', access_status: null, access_status_note: null, client_docs_due_on: '2026-12-24',
  project: { code: 'PE-162-26', name: 'Supervisión P.E. PER I', status: 'programado' },
  collaborator: { full_name: 'Daniel Cruz' },
  ...over,
});
const req = (collaboratorId, met) => ({ collaborator_id: collaboratorId, full_name: 'x', requirement_id: `r-${Math.random()}`, met });

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.rpc.mockReset().mockResolvedValue({ data: [], error: null });
});

describe('listPending', () => {
  it('pide técnicos activos sin acceso liberado de proyectos programados o en ejecución', async () => {
    await repo.listPending();
    const call = callsOf('project_technicians')[0];
    const select = opsOf(call, 'select')[0][1];
    expect(select).toMatch(/project:projects_backoffice!inner\(\s*code,\s*name,\s*status\s*\)/);
    expect(select).toMatch(/collaborator:collaborators\(\s*full_name\s*\)/);
    expect(opsOf(call, 'eq')).toContainEqual(['eq', 'is_active', true]);
    expect(opsOf(call, 'in')).toContainEqual(['in', 'project.status', ['programado', 'en_ejecucion']]);
    expect(opsOf(call, 'or')[0]).toEqual(['or', 'access_status.is.null,access_status.neq.LIBERADO']);
  });

  it('mapea las filas; sin estatus = PENDIENTE_DOCUMENTOS', async () => {
    state.responses.project_technicians = {
      data: [tech(), tech({ collaborator_id: 'c2', access_status: 'RECHAZADO', access_status_note: 'Falta DC-3', client_docs_due_on: null, collaborator: { full_name: 'Ana López' } })],
      error: null,
    };
    const rows = await repo.listPending();
    expect(rows).toEqual([
      { projectId: P1, projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I', collaboratorId: 'c2', fullName: 'Ana López',
        status: 'RECHAZADO', note: 'Falta DC-3', dueOn: null, fit: true },
      { projectId: P1, projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I', collaboratorId: 'c1', fullName: 'Daniel Cruz',
        status: 'PENDIENTE_DOCUMENTOS', note: null, dueOn: '2026-12-24', fit: true },
    ]);
  });

  it('fit: false si algún requisito no se cumple, true si todos o si no hay requisitos', async () => {
    state.responses.project_technicians = {
      data: [tech(), tech({ collaborator_id: 'c2', collaborator: { full_name: 'Ana López' } }), tech({ collaborator_id: 'c3', collaborator: { full_name: 'Beto Ruiz' } })],
      error: null,
    };
    state.rpc.mockResolvedValue({ data: [req('c1', true), req('c1', false), req('c2', true), req('c2', true)], error: null });
    const rows = await repo.listPending();
    const fitOf = (id) => rows.find((r) => r.collaboratorId === id).fit;
    expect(fitOf('c1')).toBe(false);
    expect(fitOf('c2')).toBe(true);
    expect(fitOf('c3')).toBe(true);
  });

  it('una llamada RPC por proyecto; si la RPC falla, fit = null solo en ese proyecto', async () => {
    state.responses.project_technicians = {
      data: [
        tech(), tech({ collaborator_id: 'c2', collaborator: { full_name: 'Ana López' } }),
        tech({ project_id: P2, collaborator_id: 'c3', project: { code: 'PE-170-26', name: 'Reparación', status: 'en_ejecucion' } }),
      ],
      error: null,
    };
    state.rpc.mockImplementation(async (_, { p_project }) => (p_project === P2 ? { data: null, error: { message: 'boom' } } : { data: [], error: null }));
    const rows = await repo.listPending();
    expect(state.rpc).toHaveBeenCalledTimes(2);
    expect(state.rpc).toHaveBeenCalledWith('technician_access_fitness', { p_project: P1 });
    expect(state.rpc).toHaveBeenCalledWith('technician_access_fitness', { p_project: P2 });
    expect(rows.find((r) => r.collaboratorId === 'c3').fit).toBeNull();
    expect(rows.find((r) => r.collaboratorId === 'c1').fit).toBe(true);
  });

  it('un error de la consulta se propaga', async () => {
    state.responses.project_technicians = { data: null, error: { message: 'permission denied' } };
    await expect(repo.listPending()).rejects.toThrow('permission denied');
  });
});

describe('setStatus', () => {
  it('actualiza el estatus (y la nota si viene) por proyecto y colaborador', async () => {
    state.responses.project_technicians = { data: [{ project_id: P1 }], error: null };
    await repo.setStatus({ projectId: P1, collaboratorId: 'c1', status: 'RECHAZADO', note: 'Falta DC-3' });
    const call = callsOf('project_technicians')[0];
    expect(opsOf(call, 'update')[0]).toEqual(['update', { access_status: 'RECHAZADO', access_status_note: 'Falta DC-3' }]);
    expect(opsOf(call, 'eq')).toEqual([['eq', 'project_id', P1], ['eq', 'collaborator_id', 'c1']]);
  });

  it('sin nota no toca access_status_note', async () => {
    state.responses.project_technicians = { data: [{ project_id: P1 }], error: null };
    await repo.setStatus({ projectId: P1, collaboratorId: 'c1', status: 'ENVIADO_CLIENTE' });
    expect(opsOf(callsOf('project_technicians')[0], 'update')[0]).toEqual(['update', { access_status: 'ENVIADO_CLIENTE' }]);
  });

  it('0 filas actualizadas lanza', async () => {
    state.responses.project_technicians = { data: [], error: null };
    await expect(repo.setStatus({ projectId: P1, collaboratorId: 'c1', status: 'LIBERADO' })).rejects.toThrow('No se pudo cambiar el estatus de acceso');
  });

  it('un error de la base lanza', async () => {
    state.responses.project_technicians = { data: null, error: { message: 'transición no permitida' } };
    await expect(repo.setStatus({ projectId: P1, collaboratorId: 'c1', status: 'LIBERADO' })).rejects.toThrow('No se pudo cambiar el estatus de acceso');
  });
});
