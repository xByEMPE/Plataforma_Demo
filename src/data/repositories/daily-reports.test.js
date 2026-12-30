import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getDailyReportsRepository } from './dailyReportsRepository';

// Cliente falso encadenable: registra cada llamada y responde según la tabla consultada.
const state = vi.hoisted(() => ({ calls: [], responses: {}, rpc: vi.fn(), sign: vi.fn() }));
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
      storage: { from: (bucket) => ({ createSignedUrls: (...a) => state.sign(bucket, ...a) }) },
    },
  };
});

const repo = getDailyReportsRepository();
const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opsOf = (call, name) => call.ops.filter((o) => o[0] === name);

const PID = '11111111-1111-4111-8111-111111111111';
const RID = '22222222-2222-4222-8222-222222222222';
const TID = '33333333-3333-4333-8333-333333333333';

const dbReport = (over = {}) => ({
  id: RID, project_id: PID, team_id: TID, report_date: '2026-12-29', status: 'CLOSED', technician_count: 3,
  is_non_working_day: false, closed_offline: false, opened_at: '2026-12-29T14:00:00Z', closed_at: '2026-12-29T23:00:00Z',
  project: { code: 'PE-162-26', name: 'Supervisión PER I' }, team: { name: 'Equipo 1' },
  ...over,
});

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.sign.mockReset().mockResolvedValue({ data: [], error: null });
});

describe('listReports', () => {
  it('mapea la fila a ReportRow, con minutos de la vista de totales vigentes', async () => {
    state.responses.daily_reports = { data: [dbReport()], error: null };
    state.responses.daily_report_time_totals_effective = { data: [{ report_id: RID, total_minutes: 540 }], error: null };
    const rows = await repo.listReports({ projectId: PID, from: '2026-12-01', to: '2026-12-30' });
    expect(rows).toEqual([{
      id: RID, projectId: PID, projectCode: 'PE-162-26', projectName: 'Supervisión PER I', teamId: TID, teamName: 'Equipo 1',
      date: '2026-12-29', status: 'CLOSED', technicianCount: 3, isNonWorkingDay: false, totalMinutes: 540,
    }]);
    const call = callsOf('daily_reports')[0];
    expect(opsOf(call, 'eq')).toEqual([['eq', 'project_id', PID]]);
    expect(opsOf(call, 'gte')[0]).toEqual(['gte', 'report_date', '2026-12-01']);
    expect(opsOf(call, 'lte')[0]).toEqual(['lte', 'report_date', '2026-12-30']);
    expect(opsOf(callsOf('daily_report_time_totals_effective')[0], 'in')[0]).toEqual(['in', 'report_id', [RID]]);
  });

  it('un reporte sin fila de totales queda con totalMinutes null', async () => {
    state.responses.daily_reports = { data: [dbReport({ status: 'OPEN' })], error: null };
    state.responses.daily_report_time_totals_effective = { data: [], error: null };
    const [row] = await repo.listReports({ projectId: PID, from: '2026-12-01', to: '2026-12-30' });
    expect(row.totalMinutes).toBeNull();
  });

  it('ordena por fecha descendente y luego por nombre de equipo', async () => {
    state.responses.daily_reports = {
      data: [
        dbReport({ id: 'a', team: { name: 'Beta' } }),
        dbReport({ id: 'b', team: { name: 'Alfa' } }),
        dbReport({ id: 'c', report_date: '2026-12-30', team: { name: 'Zeta' } }),
      ],
      error: null,
    };
    const rows = await repo.listReports({ projectIds: [PID], from: '2026-12-01', to: '2026-12-30' });
    expect(rows.map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(opsOf(callsOf('daily_reports')[0], 'in')[0]).toEqual(['in', 'project_id', [PID]]);
  });

  it('pide un segundo tramo si el primero viene lleno y concatena, con orden estable', async () => {
    const full = Array.from({ length: 1000 }, (_, i) => dbReport({ id: `r${i}`, team: { name: 'Equipo' } }));
    state.responses.daily_reports = (call) =>
      ({ data: opsOf(call, 'range')[0][1] === 0 ? full : [dbReport({ id: 'ultimo', report_date: '2026-12-01' })], error: null });
    const rows = await repo.listReports({ projectIds: [PID], from: '2026-12-01', to: '2026-12-30' });
    expect(rows).toHaveLength(1001);
    expect(rows[1000].id).toBe('ultimo');
    const calls = callsOf('daily_reports');
    expect(calls.map((c) => opsOf(c, 'range')[0])).toEqual([['range', 0, 999], ['range', 1000, 1999]]);
    expect(opsOf(calls[0], 'order')).toEqual([['order', 'report_date', { ascending: false }], ['order', 'id']]);
  });

  it('divide una lista grande de projectIds en lotes', async () => {
    state.responses.daily_reports = { data: [], error: null };
    const ids = Array.from({ length: 250 }, (_, i) => `p${i}`);
    await repo.listReports({ projectIds: ids, from: '2026-12-01', to: '2026-12-30' });
    expect(callsOf('daily_reports').map((c) => opsOf(c, 'in')[0][2].length)).toEqual([100, 100, 50]);
  });

  it('un projectId que no es UUID devuelve [] sin consultar', async () => {
    expect(await repo.listReports({ projectId: 'x', from: '2026-12-01', to: '2026-12-30' })).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });

  it('sin reportes no consulta los totales', async () => {
    state.responses.daily_reports = { data: [], error: null };
    expect(await repo.listReports({ from: '2026-12-01', to: '2026-12-30' })).toEqual([]);
    expect(callsOf('daily_report_time_totals_effective')).toHaveLength(0);
  });

  it('un error de la base rechaza con su mensaje', async () => {
    state.responses.daily_reports = { data: null, error: { message: 'permission denied' } };
    await expect(repo.listReports({ from: '2026-12-01', to: '2026-12-30' })).rejects.toThrow('permission denied');
  });

  it('un error en los totales también rechaza', async () => {
    state.responses.daily_reports = { data: [dbReport()], error: null };
    state.responses.daily_report_time_totals_effective = { data: null, error: { message: 'fallo de totales' } };
    await expect(repo.listReports({ from: '2026-12-01', to: '2026-12-30' })).rejects.toThrow('fallo de totales');
  });
});

describe('getReport', () => {
  const totals = { travel_minutes: 30, work_minutes: 300, standby_minutes: 20, overtime_minutes: 10, total_minutes: 360 };
  const fill = () => {
    state.responses.daily_reports = { data: dbReport(), error: null };
    state.responses.daily_report_time_totals_effective = { data: { report_id: RID, ...totals }, error: null };
    state.responses.daily_report_crew = {
      data: [
        { name_snapshot: 'Beto', position_snapshot: 'Técnico', day_role: 'AYUDANTE', is_leader: false },
        { name_snapshot: 'Ana', position_snapshot: 'Líder', day_role: 'PRINCIPAL', is_leader: true },
      ],
      error: null,
    };
    state.responses.daily_report_milestones = {
      data: [{ seq: 1, milestone: 'LLEGADA_TORRE', occurred_at: '2026-12-29T15:00:00Z', standby_reason: null, photo_id: 'ph1', turbine: { name: 'WTG 3' } }],
      error: null,
    };
    state.responses.photos = {
      data: [
        { id: 'ph1', storage_path: 'a/1.jpg', captured_at: '2026-12-29T15:00:00Z', comment: null },
        { id: 'ph2', storage_path: 'a/2.jpg', captured_at: '2026-12-29T16:00:00Z', comment: 'Pala B' },
      ],
      error: null,
    };
    state.sign.mockResolvedValue({
      data: [{ path: 'a/1.jpg', signedUrl: 'https://f/1', error: null }, { path: 'a/2.jpg', signedUrl: 'https://f/2', error: null }],
      error: null,
    });
  };

  it('un id que no es UUID devuelve null sin consultar', async () => {
    expect(await repo.getReport('no-uuid')).toBeNull();
    expect(state.calls).toHaveLength(0);
  });

  it('un reporte inexistente devuelve null', async () => {
    state.responses.daily_reports = { data: null, error: null };
    expect(await repo.getReport(RID)).toBeNull();
  });

  it('devuelve la zona horaria del proyecto, o la de México si falta', async () => {
    fill();
    state.responses.daily_reports = { data: dbReport({ project: { code: 'A', name: 'B', time_zone: 'America/Hermosillo' } }), error: null };
    expect((await repo.getReport(RID)).report.timeZone).toBe('America/Hermosillo');
    state.responses.daily_reports = { data: dbReport({ project: { code: 'A', name: 'B', time_zone: null } }), error: null };
    expect((await repo.getReport(RID)).report.timeZone).toBe('America/Mexico_City');
  });

  it('arma reporte, totales, equipo (líder primero), hitos y fotos firmadas', async () => {
    fill();
    const out = await repo.getReport(RID);
    expect(out.report).toMatchObject({ id: RID, teamName: 'Equipo 1', timeZone: 'America/Mexico_City', closedOffline: false, openedAt: '2026-12-29T14:00:00Z', closedAt: '2026-12-29T23:00:00Z', totalMinutes: 360 });
    expect(out.totals).toEqual({ travel: 30, work: 300, standby: 20, overtime: 10, total: 360 });
    expect(out.crew).toEqual([
      { name: 'Ana', position: 'Líder', dayRole: 'PRINCIPAL', isLeader: true },
      { name: 'Beto', position: 'Técnico', dayRole: 'AYUDANTE', isLeader: false },
    ]);
    expect(out.milestones).toEqual([
      { seq: 1, milestone: 'LLEGADA_TORRE', occurredAt: '2026-12-29T15:00:00Z', turbineName: 'WTG 3', standbyReason: null, photoUrl: 'https://f/1' },
    ]);
    expect(out.photos).toEqual([
      { id: 'ph1', url: 'https://f/1', capturedAt: '2026-12-29T15:00:00Z', comment: null, milestone: 'LLEGADA_TORRE', turbineName: 'WTG 3', standbyReason: null },
      { id: 'ph2', url: 'https://f/2', capturedAt: '2026-12-29T16:00:00Z', comment: 'Pala B', milestone: null, turbineName: null, standbyReason: null },
    ]);
    const photos = callsOf('photos')[0];
    expect(opsOf(photos, 'eq')).toEqual([['eq', 'report_id', RID], ['eq', 'context', 'DAILY_REPORT'], ['eq', 'is_active', true]]);
    expect(state.sign).toHaveBeenCalledWith('field-photos', ['a/1.jpg', 'a/2.jpg'], 3600);
  });

  it('fotos: hito por photo_id, respaldo por replaces_photo_id, orden ascendente por hora y sin hito → null', async () => {
    fill();
    state.responses.daily_report_milestones = {
      data: [
        { seq: 1, milestone: 'INICIO_STANDBY', occurred_at: '2026-12-29T15:00:00Z', standby_reason: 'CLIMA', photo_id: 'ph1', turbine: { name: 'WTG 3' } },
        { seq: 2, milestone: 'FIN_STANDBY', occurred_at: '2026-12-29T17:00:00Z', standby_reason: null, photo_id: 'old', turbine: null },
      ],
      error: null,
    };
    state.responses.photos = {
      data: [
        { id: 'ph3', storage_path: 'a/3.jpg', captured_at: '2026-12-29T18:00:00Z', comment: null, replaces_photo_id: null },
        { id: 'ph2', storage_path: 'a/2.jpg', captured_at: '2026-12-29T17:30:00Z', comment: 'Nueva', replaces_photo_id: 'old' },
        { id: 'ph1', storage_path: 'a/1.jpg', captured_at: '2026-12-29T15:00:00Z', comment: null, replaces_photo_id: null },
        { id: 'ph0', storage_path: 'a/0.jpg', captured_at: '2026-12-29T15:00:00Z', comment: null, replaces_photo_id: null },
      ],
      error: null,
    };
    state.sign.mockResolvedValue({
      data: ['0', '1', '2', '3'].map((n) => ({ path: `a/${n}.jpg`, signedUrl: `https://f/${n}`, error: null })),
      error: null,
    });
    const out = await repo.getReport(RID);
    expect(out.photos.map((p) => p.id)).toEqual(['ph0', 'ph1', 'ph2', 'ph3']);
    expect(out.photos.map((p) => [p.milestone, p.turbineName, p.standbyReason])).toEqual([
      [null, null, null], ['INICIO_STANDBY', 'WTG 3', 'CLIMA'], ['FIN_STANDBY', null, null], [null, null, null],
    ]);
    expect(JSON.stringify(opsOf(callsOf('photos')[0], 'select'))).toContain('replaces_photo_id');
  });

  it('si firmar las fotos falla, photos queda [] y el resto del detalle sigue', async () => {
    fill();
    state.sign.mockResolvedValue({ data: null, error: { message: 'storage caído' } });
    const out = await repo.getReport(RID);
    expect(out.photos).toEqual([]);
    expect(out.milestones[0].photoUrl).toBeNull();
    expect(out.crew).toHaveLength(2);
    expect(out.totals.total).toBe(360);
  });

  it('un reporte abierto sin totales ni fotos abre con totals null y photos []', async () => {
    fill();
    state.responses.daily_report_time_totals_effective = { data: null, error: null };
    state.responses.photos = { data: [], error: null };
    state.responses.daily_report_milestones = { data: [], error: null };
    const out = await repo.getReport(RID);
    expect(out.totals).toBeNull();
    expect(out.report.totalMinutes).toBeNull();
    expect(out.photos).toEqual([]);
    expect(state.sign).not.toHaveBeenCalled();
  });

  it('un error de la base rechaza con su mensaje', async () => {
    fill();
    state.responses.daily_report_crew = { data: null, error: { message: 'fallo del equipo' } };
    await expect(repo.getReport(RID)).rejects.toThrow('fallo del equipo');
  });
});

describe('listPending', () => {
  const NOW = new Date('2026-12-30T18:00:00Z');
  // `listActiveFieldProjects` ya devuelve el proyecto mapeado (incluido su estado).
  const project = { id: PID, code: 'PE-162-26', name: 'Uno', status: 'en_ejecucion', start_date: null, end_date: null, work_weekdays: null, time_zone: 'America/Hermosillo', farm: { name: 'P.E. Sierra' } };

  it('sin proyectos devuelve [] y no consulta daily_reports', async () => {
    state.responses.projects_backoffice = { data: [], error: null };
    expect(await repo.listPending({ line: 'Palas', now: NOW })).toEqual([]);
    expect(callsOf('daily_reports')).toHaveLength(0);
    expect(callsOf('project_teams')).toHaveLength(0);
  });

  it('un proyecto con un equipo y ningún reporte debe los 5 días laborables de la ventana', async () => {
    state.responses.projects_backoffice = { data: [project], error: null };
    state.responses.project_teams = {
      data: [{ id: TID, project_id: PID, name: 'Equipo 1', mobilized_on: null, demobilized_on: null }],
      error: null,
    };
    state.responses.project_non_working_days = { data: [], error: null };
    state.responses.daily_reports = { data: [], error: null };
    const out = await repo.listPending({ line: 'Palas', now: NOW });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ projectId: PID, code: 'PE-162-26', total: 5 });
    const reports = callsOf('daily_reports')[0];
    expect(opsOf(reports, 'gte')[0]).toEqual(['gte', 'report_date', '2026-12-22']);
    expect(opsOf(reports, 'lte')[0]).toEqual(['lte', 'report_date', '2026-12-30']);
    expect(opsOf(callsOf('project_teams')[0], 'eq')).toContainEqual(['eq', 'is_active', true]);
  });

  it('los días no laborables se filtran desde el inicio de la ventana y se paginan', async () => {
    state.responses.projects_backoffice = { data: [project], error: null };
    state.responses.project_teams = { data: [], error: null };
    state.responses.project_non_working_days = (call) =>
      ({ data: opsOf(call, 'range')[0][1] === 0 ? Array.from({ length: 1000 }, () => ({ project_id: PID, non_working_on: '2026-12-25' })) : [], error: null });
    state.responses.daily_reports = { data: [], error: null };
    await repo.listPending({ line: 'Palas', now: NOW });
    const calls = callsOf('project_non_working_days');
    expect(opsOf(calls[0], 'gte')[0]).toEqual(['gte', 'non_working_on', '2026-12-22']);
    expect(opsOf(calls[0], 'lte')[0]).toEqual(['lte', 'non_working_on', '2026-12-30']);
    expect(calls).toHaveLength(2);
  });

  it('un proyecto pausado no debe reportes: no hay pendientes ni consultas de equipos, días ni reportes', async () => {
    state.responses.projects_backoffice = { data: [{ ...project, status: 'pausado' }], error: null };
    state.responses.project_teams = {
      data: [{ id: TID, project_id: PID, name: 'Equipo 1', mobilized_on: null, demobilized_on: null }],
      error: null,
    };
    expect(await repo.listPending({ line: 'Palas', now: NOW })).toEqual([]);
    expect(callsOf('project_teams')).toHaveLength(0);
    expect(callsOf('project_non_working_days')).toHaveLength(0);
    expect(callsOf('daily_reports')).toHaveLength(0);
  });

  it('con un proyecto en ejecución y otro pausado, solo el primero genera pendientes', async () => {
    const OTHER = '44444444-4444-4444-8444-444444444444';
    state.responses.projects_backoffice = { data: [project, { ...project, id: OTHER, status: 'pausado' }], error: null };
    state.responses.project_teams = {
      data: [{ id: TID, project_id: PID, name: 'Equipo 1', mobilized_on: null, demobilized_on: null }],
      error: null,
    };
    const out = await repo.listPending({ line: 'Palas', now: NOW });
    expect(out.map((p) => p.projectId)).toEqual([PID]);
    expect(opsOf(callsOf('project_teams')[0], 'in')[0]).toEqual(['in', 'project_id', [PID]]);
  });

  it('un error de la base rechaza con su mensaje', async () => {
    state.responses.projects_backoffice = { data: [project], error: null };
    state.responses.project_teams = { data: null, error: { message: 'sin permiso a equipos' } };
    await expect(repo.listPending({ line: 'Palas', now: NOW })).rejects.toThrow('sin permiso a equipos');
  });
});
