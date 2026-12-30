import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDailyReportsRepository } from './appDailyReportsRepository';

// Cliente falso encadenable: registra cada llamada y responde según la tabla consultada.
const state = vi.hoisted(() => ({ calls: [], responses: {}, signed: vi.fn() }));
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
      storage: { from: (bucket) => ({ createSignedUrl: (...a) => state.signed(bucket, ...a) }) },
    },
  };
});

const repo = getDailyReportsRepository();
const ok = (data) => ({ data, error: null });
const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opOf = (call, name) => call.ops.find((o) => o[0] === name);

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.signed.mockReset();
  state.signed.mockImplementation(async (bucket, path) => ({ data: { signedUrl: `https://x/${bucket}/${path}` }, error: null }));
});

const reportRow = (id, over = {}) => ({
  id, report_date: '2026-12-16', status: 'CLOSED', planned_minutes: 576, technician_count: 2,
  project_id: 'p1', team_id: 't1',
  project: { code: 'PE-64-29', name: 'Salitrillos', time_zone: 'America/Tijuana' }, team: { name: 'Equipo demo' },
  ...over,
});
const totalsRow = (reportId, over = {}) => ({
  report_id: reportId, travel_minutes: 45, work_minutes: 411, standby_minutes: 120, overtime_minutes: 120,
  offworkday_standby_minutes: 60, non_computable_minutes: 30, total_minutes: 756, ...over,
});

describe('listDailyReports', () => {
  it('trae los diarios del rango con proyecto, equipo y totales (ordinarias = traslado + trabajo + standby)', async () => {
    state.responses.daily_reports = ok([reportRow('r1'), reportRow('r2', { status: 'OPEN', project: null, team: null })]);
    state.responses.daily_report_time_totals_effective = ok([totalsRow('r1')]);
    const { reports } = await repo.listDailyReports({ from: '2026-12-01', to: '2026-12-30' });
    expect(reports[0]).toEqual({
      id: 'r1', date: '2026-12-16', status: 'CLOSED', plannedMinutes: 576, technicianCount: 2,
      projectId: 'p1', projectCode: 'PE-64-29', projectName: 'Salitrillos', timeZone: 'America/Tijuana',
      teamId: 't1', teamName: 'Equipo demo',
      totals: { travel: 45, work: 411, standby: 120, ordinary: 576, overtime: 120, offworkdayStandby: 60, nonComputable: 30, total: 756 },
    });
    expect(reports[1]).toMatchObject({ id: 'r2', projectCode: null, projectName: null, timeZone: null, teamName: null, totals: null });

    const [call] = callsOf('daily_reports');
    expect(call.ops).toContainEqual(['gte', 'report_date', '2026-12-01']);
    expect(call.ops).toContainEqual(['lte', 'report_date', '2026-12-30']);
    // daily_reports tiene dos llaves hacia project_teams: sin nombrarla, PostgREST rechaza el select anidado
    expect(opOf(call, 'select')[1]).toContain('project_teams!daily_reports_team_id_fkey');
    expect(opOf(call, 'select')[1]).toContain('projects_backoffice!daily_reports_project_id_fkey');
    expect(callsOf('daily_report_time_totals_effective')[0].ops).toContainEqual(['in', 'report_id', ['r1', 'r2']]);
  });

  it('trae las semanas que tocan el rango, solo de los proyectos de esos diarios', async () => {
    state.responses.daily_reports = ok([reportRow('r1'), reportRow('r2', { project_id: 'p2' }), reportRow('r3')]);
    state.responses.weekly_report_status = ok([{
      project_id: 'p1', week_start: '2026-12-14', week_end: '2026-12-20', daily_reports: 5, open_dailies: 1, missing_signatures: 2,
      signer_name: 'Ana', signed_at: '2026-12-21T10:00:00Z', signed: false, ready_to_sign: false,
    }]);
    const { weeks } = await repo.listDailyReports({ from: '2026-12-16', to: '2026-12-30' });
    expect(weeks).toEqual([{
      projectId: 'p1', weekStart: '2026-12-14', weekEnd: '2026-12-20', dailyReports: 5, openDailies: 1, missingSignatures: 2,
      signerName: 'Ana', signedAt: '2026-12-21T10:00:00Z', signed: false, readyToSign: false,
    }]);
    expect(opOf(callsOf('weekly_report_status')[0], 'select')[1]).toContain('week_end, daily_reports');
    const [call] = callsOf('weekly_report_status');
    expect(call.ops).toContainEqual(['lte', 'week_start', '2026-12-30']);
    expect(call.ops).toContainEqual(['gte', 'week_end', '2026-12-16']);
    // la vista también da semanas de proyectos que el usuario no ve: se piden solo las de sus diarios
    expect(call.ops).toContainEqual(['in', 'project_id', ['p1', 'p2']]);
  });

  it('pagina las semanas de 1000 con orden estable y los proyectos por tandas', async () => {
    const ids = Array.from({ length: 201 }, (_, i) => `p${i}`);
    state.responses.daily_reports = ok(ids.map((id) => reportRow(`r-${id}`, { project_id: id })));
    const rows = Array.from({ length: 1001 }, () => ({ project_id: 'p0', week_start: '2026-12-14' }));
    state.responses.weekly_report_status = (call) => {
      const [, from, to] = opOf(call, 'range');
      return ok(opOf(call, 'in')[2].includes('p0') ? rows.slice(from, to + 1) : [{ project_id: 'p200', week_start: '2026-12-14' }]);
    };
    const { weeks } = await repo.listDailyReports({ from: '2026-01-01', to: '2026-12-30' });
    expect(weeks).toHaveLength(1002);
    const calls = callsOf('weekly_report_status');
    const pages = (first) => calls.filter((c) => opOf(c, 'in')[2][0] === first).map((c) => opOf(c, 'range').slice(1));
    expect(pages('p0')).toEqual([[0, 999], [1000, 1999]]);
    expect(pages('p200')).toEqual([[0, 999]]);
    calls.forEach((c) => expect(c.ops.filter((o) => o[0] === 'order')).toEqual([['order', 'week_start'], ['order', 'project_id']]));
  });

  it('pagina de 1000 con orden estable y pide los totales por tandas', async () => {
    const all = Array.from({ length: 1001 }, (_, i) => reportRow(`r${i}`));
    state.responses.daily_reports = (call) => {
      const [, from, to] = opOf(call, 'range');
      return ok(all.slice(from, to + 1));
    };
    state.responses.daily_report_time_totals_effective = (call) => ok(opOf(call, 'in')[2].map((id) => totalsRow(id)));
    const { reports } = await repo.listDailyReports({ from: '2026-01-01', to: '2026-12-30' });
    expect(reports).toHaveLength(1001);
    expect(reports.every((r) => r.totals)).toBe(true);
    expect(callsOf('daily_reports').map((c) => opOf(c, 'range').slice(1))).toEqual([[0, 999], [1000, 1999]]);
    expect(callsOf('daily_reports')[0].ops.filter((o) => o[0] === 'order')).toEqual([['order', 'report_date', { ascending: false }], ['order', 'id']]);
    expect(callsOf('daily_report_time_totals_effective').every((c) => opOf(c, 'in')[2].length <= 200)).toBe(true);
  });

  it('sin diarios no pide totales ni semanas', async () => {
    await expect(repo.listDailyReports({ from: '2026-12-01', to: '2026-12-30' })).resolves.toEqual({ reports: [], weeks: [] });
    expect(callsOf('daily_report_time_totals_effective')).toHaveLength(0);
    expect(callsOf('weekly_report_status')).toHaveLength(0);
  });

  it('propaga el error de la base', async () => {
    state.responses.daily_reports = { data: null, error: { message: 'sin permiso' } };
    await expect(repo.listDailyReports({ from: '2026-12-01', to: '2026-12-30' })).rejects.toThrow('sin permiso');
  });
});

describe('getDailyReport', () => {
  const setup = () => {
    state.responses.daily_reports = ok([reportRow('r1')]);
    state.responses.daily_report_time_totals_effective = ok([totalsRow('r1')]);
    state.responses.daily_report_crew = ok([{ collaborator_id: 'c1', day_role: 'PRINCIPAL', is_leader: true, name_snapshot: 'Luis', position_snapshot: 'Técnico' }]);
    state.responses.daily_report_milestones = ok([
      { id: 'm1', seq: 1, milestone: 'LLEGADA_PARQUE', photo_id: 'f1', occurred_at: '2026-12-16T13:00:00+00:00', standby_reason: null, turbine: null },
      { id: 'm2', seq: 2, milestone: 'INICIO_STANDBY', photo_id: 'f2', occurred_at: '2026-12-16T15:00:00+00:00', standby_reason: 'CLIMA', turbine: { name: '07' } },
    ]);
    state.responses.daily_report_segments_effective = ok([{
      seq: 1, kind: 'TRABAJO', activity_label: 'Trabajo 3', standby_reason: null, started_at: 'a', ended_at: 'b', minutes: 60, bucket: null,
    }]);
    state.responses.report_signatures = ok([{
      signer_name: 'Luis', signer_role: 'TECNICO_LIDER', signed_at: '2026-12-16T22:36:00+00:00', signature_path: 'signatures/p1/r1/r1.png', unsynced_items_count: 0,
    }]);
    state.responses.photos = ok([
      { id: 'f2', storage_path: 'field-photos/p1/r1/f2.jpg', captured_at: '2026-12-16T15:00:00+00:00', watermark_text: 'dos', replaces_photo_id: null },
      { id: 'f9', storage_path: 'field-photos/p1/r1/f9.jpg', captured_at: '2026-12-16T13:00:00+00:00', watermark_text: 'uno', replaces_photo_id: 'f1' },
    ]);
  };

  it('arma el detalle y firma cada archivo en su bucket sin repetir el nombre', async () => {
    setup();
    const d = await repo.getDailyReport('r1');
    expect(d).toMatchObject({ id: 'r1', projectCode: 'PE-64-29', timeZone: 'America/Tijuana', totals: { ordinary: 576, total: 756 } });
    expect(d.crew).toEqual([{ id: 'c1', name: 'Luis', position: 'Técnico', role: 'PRINCIPAL', isLeader: true }]);
    expect(d.milestones[1]).toEqual({ id: 'm2', code: 'INICIO_STANDBY', at: '2026-12-16T15:00:00+00:00', standbyReason: 'CLIMA', turbine: '07' });
    expect(d.segments).toEqual([{
      seq: 1, kind: 'TRABAJO', activity: 'Trabajo 3', standbyReason: null, startedAt: 'a', endedAt: 'b', minutes: 60, bucket: null, turbine: null,
      reclassified: false, travelMinutes: 0, workMinutes: 0, standbyMinutes: 0, overtimeMinutes: 0, offworkdayStandbyMinutes: 0, nonComputableMinutes: 0,
    }]);
    expect(d.signature).toEqual({
      name: 'Luis', role: 'TECNICO_LIDER', at: '2026-12-16T22:36:00+00:00', unsyncedItems: 0, url: 'https://x/signatures/p1/r1/r1.png',
    });
    // En el orden de los hitos; la foto que reemplaza a otra conserva el hito de la original
    expect(d.photos).toEqual([
      { id: 'f9', url: 'https://x/field-photos/p1/r1/f9.jpg', watermark: 'uno', milestone: 'LLEGADA_PARQUE', at: '2026-12-16T13:00:00+00:00', comment: null },
      { id: 'f2', url: 'https://x/field-photos/p1/r1/f2.jpg', watermark: 'dos', milestone: 'INICIO_STANDBY', at: '2026-12-16T15:00:00+00:00', comment: null },
    ]);
    expect(state.signed).toHaveBeenCalledWith('field-photos', 'p1/r1/f2.jpg', 3600);
    expect(state.signed).toHaveBeenCalledWith('signatures', 'p1/r1/r1.png', 3600);
    const [photos] = callsOf('photos');
    expect(photos.ops).toContainEqual(['eq', 'report_id', 'r1']);
    expect(photos.ops).toContainEqual(['eq', 'is_active', true]);
    expect(callsOf('daily_report_segments_effective')[0].ops).toContainEqual(['order', 'seq']);
  });

  it('cada tramo expone su aerogenerador (nombre por id, una sola consulta) y cada foto su comentario', async () => {
    setup();
    state.responses.daily_report_segments_effective = ok([
      { seq: 1, kind: 'TRABAJO', activity_label: 'a', standby_reason: null, started_at: 'a', ended_at: 'b', minutes: 60, bucket: null, turbine_id: 'w1' },
      { seq: 2, kind: 'TRASLADO', activity_label: null, standby_reason: null, started_at: 'b', ended_at: 'c', minutes: 20, bucket: null, turbine_id: 'w1' },
      { seq: 3, kind: 'COMIDA', activity_label: null, standby_reason: null, started_at: 'c', ended_at: 'd', minutes: 30, bucket: null, turbine_id: null },
    ]);
    state.responses.wind_turbines = ok([{ id: 'w1', name: 'WTG 07' }]);
    state.responses.photos = ok([
      { id: 'f2', storage_path: 'field-photos/p1/r1/f2.jpg', captured_at: '2026-12-16T15:00:00+00:00', watermark_text: 'dos', replaces_photo_id: null, comment: 'Pala dañada' },
    ]);
    const d = await repo.getDailyReport('r1');
    expect(d.segments.map((s) => s.turbine)).toEqual(['WTG 07', 'WTG 07', null]);
    expect(callsOf('wind_turbines')).toHaveLength(1);
    expect(callsOf('wind_turbines')[0].ops).toContainEqual(['in', 'id', ['w1']]);
    expect(opOf(callsOf('daily_report_segments_effective')[0], 'select')[1]).toContain('turbine_id');
    expect(d.photos[0].comment).toBe('Pala dañada');
    expect(opOf(callsOf('photos')[0], 'select')[1]).toContain('comment');
  });

  it('pide de la vista de tramos las columnas del reparto y las expone por tramo (reclasificados por la planner)', async () => {
    setup();
    state.responses.daily_report_segments_effective = ok([{
      seq: 2, kind: 'TRABAJO', activity_label: 'a', standby_reason: null, started_at: 'a', ended_at: 'b', minutes: 90, bucket: null, turbine_id: null,
      reclassified: true, travel_minutes: 0, work_minutes: 60, standby_minutes: 0, overtime_minutes: 30, offworkday_standby_minutes: 0, non_computable_minutes: 0,
    }]);
    const d = await repo.getDailyReport('r1');
    const select = opOf(callsOf('daily_report_segments_effective')[0], 'select')[1];
    ['reclassified', 'travel_minutes', 'work_minutes', 'standby_minutes', 'overtime_minutes', 'offworkday_standby_minutes', 'non_computable_minutes']
      .forEach((column) => expect(select).toContain(column));
    expect(d.segments[0]).toMatchObject({
      reclassified: true, bucket: null, travelMinutes: 0, workMinutes: 60, standbyMinutes: 0, overtimeMinutes: 30, offworkdayStandbyMinutes: 0, nonComputableMinutes: 0,
    });
  });

  it('con { photos: false } no consulta las fotos ni firma sus URLs, devuelve photos [] y sigue firmando la firma', async () => {
    setup();
    const d = await repo.getDailyReport('r1', { photos: false });
    expect(callsOf('photos')).toHaveLength(0);
    expect(state.signed).not.toHaveBeenCalledWith('field-photos', expect.anything(), expect.anything());
    expect(state.signed).toHaveBeenCalledWith('signatures', 'p1/r1/r1.png', 3600);
    expect(d.photos).toEqual([]);
    expect(d.signature.url).toBe('https://x/signatures/p1/r1/r1.png');
    expect(d.segments).toHaveLength(1);
  });

  it('sin opciones (o con photos: true) sigue trayendo y firmando las fotos', async () => {
    setup();
    expect((await repo.getDailyReport('r1')).photos).toHaveLength(2);
    expect((await repo.getDailyReport('r1', { photos: true })).photos).toHaveLength(2);
    expect(callsOf('photos')).toHaveLength(2);
  });

  it('sin aerogeneradores en los tramos no consulta wind_turbines; la foto sin comentario da null', async () => {
    setup();
    const d = await repo.getDailyReport('r1');
    expect(callsOf('wind_turbines')).toHaveLength(0);
    expect(d.segments[0].turbine).toBeNull();
    expect(d.photos.every((p) => p.comment === null)).toBe(true);
  });

  it('una foto que no se puede firmar no tumba el detalle', async () => {
    setup();
    state.signed.mockImplementation(async (_b, path) => {
      if (path.endsWith('f9.jpg')) throw new Error('red');
      if (path.endsWith('.png')) return { data: null, error: { message: '400' } };
      return { data: { signedUrl: 'https://x/2' }, error: null };
    });
    const d = await repo.getDailyReport('r1');
    expect(d.photos.map((p) => p.url)).toEqual([null, 'https://x/2']);
    expect(d.signature.url).toBeNull();
  });

  it('abierto, sin firma ni totales, da nulos; si no existe o RLS lo oculta, nulo', async () => {
    state.responses.daily_reports = ok([reportRow('r1', { status: 'OPEN' })]);
    await expect(repo.getDailyReport('r1')).resolves.toMatchObject({ totals: null, signature: null, photos: [], crew: [] });
    state.responses.daily_reports = ok([]);
    await expect(repo.getDailyReport('otro')).resolves.toBeNull();
  });
});
