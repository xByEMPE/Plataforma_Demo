import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getHseRepository } from './hseRepository';

const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a) => state.rpc(...a) } }));

const repo = getHseRepository();
const row = (over = {}) => ({
  project_id: 'p1', project_code: 'PE-1-26', project_name: 'Uno', team_name: 'Equipo demo', template_code: 'RS',
  kind: 'diario', report_date: '2026-12-10', turbine_name: null, ...over,
});

beforeEach(() => state.rpc.mockReset().mockResolvedValue({ data: [], error: null }));

describe('listPendingMonth', () => {
  it('llama al RPC hse_pending_month sin argumentos (la base usa el mes en curso)', async () => {
    await repo.listPendingMonth();
    expect(state.rpc).toHaveBeenCalledWith('hse_pending_month');
  });

  it('agrupa por proyecto, cuenta el total y ordena por total descendente', async () => {
    state.rpc.mockResolvedValue({
      data: [
        row(),
        row({ project_id: 'p2', project_code: 'PE-2-26', project_name: 'Dos', template_code: 'PT', kind: 'torre', turbine_name: 'T-07', report_date: '2026-12-11' }),
        row({ project_id: 'p2', project_code: 'PE-2-26', project_name: 'Dos', template_code: 'SV', kind: 'mensual', report_date: null }),
        row({ project_id: 'p2', project_code: 'PE-2-26', project_name: 'Dos', template_code: 'JSA', report_date: '2026-12-12' }),
      ],
      error: null,
    });
    const out = await repo.listPendingMonth();
    expect(out.map((p) => [p.projectId, p.total])).toEqual([['p2', 3], ['p1', 1]]);
    expect(out[0]).toMatchObject({ projectCode: 'PE-2-26', projectName: 'Dos' });
    expect(out[0].items[0]).toEqual({ templateCode: 'PT', kind: 'torre', reportDate: '2026-12-11', teamName: 'Equipo demo', turbineName: 'T-07' });
    expect(out[0].items[1]).toEqual({ templateCode: 'SV', kind: 'mensual', reportDate: null, teamName: 'Equipo demo', turbineName: null });
  });

  it('agrupa por project_id, no por nombre: dos proyectos con el mismo equipo siguen separados', async () => {
    state.rpc.mockResolvedValue({ data: [row(), row({ project_id: 'p2', project_code: 'PE-2-26' })], error: null });
    expect(await repo.listPendingMonth()).toHaveLength(2);
  });

  it('sin filas devuelve []', async () => {
    expect(await repo.listPendingMonth()).toEqual([]);
    state.rpc.mockResolvedValue({ data: null, error: null });
    expect(await repo.listPendingMonth()).toEqual([]);
  });

  it('un error de la base lanza con su mensaje', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'permission denied', code: '42501' } });
    await expect(repo.listPendingMonth()).rejects.toThrow('permission denied');
  });
});
