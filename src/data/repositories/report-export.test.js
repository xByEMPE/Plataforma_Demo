import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getReportExportRepository } from './reportExportRepository';

// Cliente falso encadenable (solo se consulta `projects_backoffice`) y repositorios vecinos simulados.
const state = vi.hoisted(() => ({
  calls: [], responses: {}, progress: vi.fn(), daily: vi.fn(), week: vi.fn(), inFlight: 0, maxInFlight: 0,
}));
vi.mock('@/lib/supabase', () => {
  const builder = (table) => {
    const call = { table, ops: [] };
    state.calls.push(call);
    const chain = new Proxy({}, {
      get: (_, prop) => {
        if (prop === 'then') {
          return (resolve, reject) => Promise.resolve(state.responses[table] ?? { data: null, error: null }).then(resolve, reject);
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
vi.mock('./projectsRepository', () => ({ getProjectsRepository: () => ({ getProjectProgress: (...a) => state.progress(...a) }) }));
vi.mock('./appDailyReportsRepository', () => ({ getDailyReportsRepository: () => ({ getDailyReport: (...a) => state.daily(...a) }) }));
vi.mock('./weeklyReportsRepository', () => ({ getWeeklyReportsRepository: () => ({ getWeek: (...a) => state.week(...a) }) }));

const repo = getReportExportRepository();
const ok = (data) => ({ data, error: null });
const sheetCall = () => state.calls.find((c) => c.table === 'projects_backoffice');
const selectOf = (call) => call.ops.find((o) => o[0] === 'select')[1];

const projectRow = (over = {}) => ({
  code: 'PE-64-29', name: 'Salitrillos', time_zone: 'America/Tijuana', tools_ownership: 'Propias', service_category: 'Palas',
  client: { name: 'Cliente SA' }, contact: { name: 'Ana Torres' }, farm: { name: 'Parque Eólico' }, service: { name: 'Reparación de palas' },
  access: { name: 'Cuerdas' }, supervisor: { full_name: 'Luis Pérez' },
  ...over,
});

const dailyRow = (id, over = {}) => ({
  id, date: '2026-12-16', status: 'CLOSED', plannedMinutes: 576, technicianCount: 2, projectId: 'p1', projectCode: 'PE-64-29',
  projectName: 'Salitrillos', timeZone: 'America/Tijuana', teamId: 't1', teamName: 'Equipo A',
  totals: { travel: 60, work: 360, standby: 0, ordinary: 420, overtime: 0, offworkdayStandby: 0, nonComputable: 0, total: 420 },
  crew: [{ id: 'c1', name: 'Luis', position: 'Técnico', role: 'PRINCIPAL', isLeader: true }, { id: 'c2', name: 'Ana', position: 'Técnico', role: 'PRINCIPAL', isLeader: false }],
  milestones: [], segments: [], photos: [], signature: null,
  ...over,
});

const weekOf = (ids) => ({
  project: { id: 'p1', code: 'PE-64-29', name: 'Salitrillos', startDate: '2026-12-01', endDate: null, timeZone: 'America/Tijuana' },
  weekStart: '2026-12-14', weekEnd: '2026-12-20', status: { signed: false },
  teams: [{ teamId: 't1', teamName: 'Equipo A', days: ids.map((id, i) => ({ date: `2026-12-${14 + i}`, report: { id } })).concat([{ date: '2026-12-20', report: null }]) }],
});

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.inFlight = 0;
  state.maxInFlight = 0;
  state.progress.mockReset().mockResolvedValue({ p1: { done: 3, total: 4, unit: 'reparación', pct: 75 } });
  state.daily.mockReset();
  state.week.mockReset();
});

describe('getProjectSheet', () => {
  it('mapea cada campo de la ficha y el avance', async () => {
    state.responses.projects_backoffice = ok(projectRow());
    await expect(repo.getProjectSheet('p1')).resolves.toEqual({
      code: 'PE-64-29', name: 'Salitrillos', clientName: 'Cliente SA', clientContactName: 'Ana Torres', parkName: 'Parque Eólico',
      serviceName: 'Reparación de palas', category: 'Palas', accessMethod: 'Cuerdas', toolsOwnership: 'Propias',
      supervisorName: 'Luis Pérez', timeZone: 'America/Tijuana', progress: { done: 3, total: 4 },
    });
    expect(sheetCall().ops).toContainEqual(['eq', 'id', 'p1']);
    expect(state.progress).toHaveBeenCalledWith(['p1']);
  });

  it('no pide columnas personales: supervisor solo full_name y contacto solo name', async () => {
    state.responses.projects_backoffice = ok(projectRow());
    await repo.getProjectSheet('p1');
    const select = selectOf(sheetCall());
    expect(select).toMatch(/collaborators!projects_backoffice_supervisor_id_fkey\(full_name\)/);
    expect(select).toMatch(/company_contacts!projects_backoffice_client_contact_id_fkey\(name\)/);
    expect(select).toMatch(/access_methods!projects_backoffice_access_method_code_fkey\(name\)/);
    expect(select).not.toMatch(/curp|nss|rfc|email|phone|\*/i);
  });

  it('el avance es nulo si la RPC falla (no rechaza) o no hay fila del proyecto', async () => {
    state.responses.projects_backoffice = ok(projectRow());
    state.progress.mockRejectedValue(new Error('rpc caída'));
    await expect(repo.getProjectSheet('p1')).resolves.toMatchObject({ code: 'PE-64-29', progress: null });
    state.progress.mockResolvedValue({ p1: null });
    await expect(repo.getProjectSheet('p1')).resolves.toMatchObject({ progress: null });
  });

  it('deja nulos los campos que faltan y el avance sin «trabajados»', async () => {
    state.responses.projects_backoffice = ok(projectRow({ contact: null, supervisor: null, access: null, farm: null }));
    state.progress.mockResolvedValue({ p1: { done: 1, total: 2, worked: 5 } });
    const sheet = await repo.getProjectSheet('p1');
    expect(sheet).toMatchObject({ clientContactName: null, supervisorName: null, accessMethod: null, parkName: null, progress: { done: 1, total: 2 } });
    expect(sheet.progress).not.toHaveProperty('worked');
  });

  it('propaga el error de la base y da nulo si el proyecto no existe', async () => {
    state.responses.projects_backoffice = { data: null, error: { message: 'sin permiso' } };
    await expect(repo.getProjectSheet('p1')).rejects.toThrow('sin permiso');
    state.responses.projects_backoffice = ok(null);
    await expect(repo.getProjectSheet('p1')).resolves.toBeNull();
    expect(state.progress).not.toHaveBeenCalled();
  });
});

describe('getDailyExport', () => {
  it('un reporte inexistente (o que RLS oculta) da null', async () => {
    state.daily.mockResolvedValue(null);
    await expect(repo.getDailyExport('nada')).resolves.toBeNull();
    expect(state.calls).toHaveLength(0);
  });

  it('arma el modelo del diario con la ficha del proyecto', async () => {
    state.daily.mockResolvedValue(dailyRow('r1'));
    state.responses.projects_backoffice = ok(projectRow());
    const model = await repo.getDailyExport('r1');
    expect(state.daily).toHaveBeenCalledWith('r1');
    expect(model.isoDate).toBe('2026-12-16');
    expect(model.fileBase).toContain('PE-64-29');
    expect(model.team).toMatchObject({ id: 't1' });
    expect(model.sheetRows.flat()).toContain('Cliente SA');
  });
});

describe('getWeeklyExport', () => {
  it('pide una vez la ficha y una vez cada diario de la semana, y arma el semanal', async () => {
    state.week.mockResolvedValue(weekOf(['r1', 'r2', 'r3']));
    state.daily.mockImplementation(async (id) => dailyRow(id, { date: `2026-12-${14 + Number(id.slice(1)) - 1}` }));
    state.responses.projects_backoffice = ok(projectRow());
    const model = await repo.getWeeklyExport('p1', '2026-12-14');
    expect(state.week).toHaveBeenCalledWith('p1', '2026-12-14');
    expect(state.calls.filter((c) => c.table === 'projects_backoffice')).toHaveLength(1);
    expect(state.daily.mock.calls.map((c) => c[0])).toEqual(['r1', 'r2', 'r3']);
    // El semanal no usa fotos: no se piden ni se firman
    state.daily.mock.calls.forEach((call) => expect(call[1]).toEqual({ photos: false }));
    expect(model.dailies).toHaveLength(3);
    expect(model.teams).toHaveLength(1);
    expect(model.fileBase).toContain('2026-12-14');
  });

  it('una semana inexistente da null sin consultar nada más', async () => {
    state.week.mockResolvedValue(null);
    await expect(repo.getWeeklyExport('p1', '2026-12-14')).resolves.toBeNull();
    expect(state.daily).not.toHaveBeenCalled();
    expect(state.calls).toHaveLength(0);
  });

  it('lee como máximo 6 diarios a la vez', async () => {
    const ids = Array.from({ length: 14 }, (_, i) => `r${i + 1}`);
    state.week.mockResolvedValue(weekOf(ids));
    state.responses.projects_backoffice = ok(projectRow());
    state.daily.mockImplementation(async (id) => {
      state.inFlight += 1;
      state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
      await new Promise((r) => setTimeout(r, 5));
      state.inFlight -= 1;
      return dailyRow(id);
    });
    await repo.getWeeklyExport('p1', '2026-12-14');
    expect(state.daily).toHaveBeenCalledTimes(14);
    expect(state.maxInFlight).toBe(6);
  });

  it('un diario que falla rechaza toda la exportación con el mensaje de la base', async () => {
    state.week.mockResolvedValue(weekOf(['r1', 'r2']));
    state.responses.projects_backoffice = ok(projectRow());
    state.daily.mockImplementation(async (id) => {
      if (id === 'r2') throw new Error('sin permiso en segmentos');
      return dailyRow(id);
    });
    await expect(repo.getWeeklyExport('p1', '2026-12-14')).rejects.toThrow('sin permiso en segmentos');
  });

  it('un diario de la semana que ya no se puede leer también rechaza (no se exporta incompleta en silencio)', async () => {
    state.week.mockResolvedValue(weekOf(['r1']));
    state.responses.projects_backoffice = ok(projectRow());
    state.daily.mockResolvedValue(null);
    await expect(repo.getWeeklyExport('p1', '2026-12-14')).rejects.toThrow(/reporte diario/);
  });
});
