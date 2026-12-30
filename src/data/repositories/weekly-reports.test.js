import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getWeeklyReportsRepository } from './weeklyReportsRepository';

// Cliente falso encadenable: registra cada llamada y responde según la tabla consultada.
const state = vi.hoisted(() => ({ calls: [], responses: {}, active: [] }));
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
vi.mock('./projectsRepository', () => ({
  getProjectsRepository: () => ({ listActiveFieldProjects: async () => state.active }),
}));

const repo = getWeeklyReportsRepository();
const ok = (data) => ({ data, error: null });
const callsOf = (table) => state.calls.filter((c) => c.table === table);
const opOf = (call, name) => call.ops.find((o) => o[0] === name);
const NOW = new Date('2026-12-30T18:00:00Z'); // miércoles; la semana del 28 sigue en curso

const PID = '11111111-1111-4111-8111-111111111111';
const PID2 = '11111111-1111-4111-8111-222222222222';
const TID = '33333333-3333-4333-8333-333333333333';
const TID2 = '33333333-3333-4333-8333-444444444444';
const ZONE = 'America/Mexico_City';

const projectRow = (over = {}) => ({
  id: PID, code: 'PE-1', name: 'Proyecto uno', start_date: '2026-12-07', end_date: null, work_weekdays: [1, 2, 3, 4, 5], time_zone: ZONE, ...over,
});
const teamRow = (over = {}) => ({ id: TID, project_id: PID, name: 'Equipo 1', is_active: true, mobilized_on: null, demobilized_on: null, ...over });
const reportRow = (id, date, over = {}) => ({
  id, report_date: date, status: 'CLOSED', planned_minutes: 576, technician_count: 2, project_id: PID, team_id: TID,
  project: { code: 'PE-1', name: 'Proyecto uno', time_zone: ZONE }, team: { name: 'Equipo 1' }, ...over,
});
const totalsRow = (reportId, total = 540) => ({
  report_id: reportId, travel_minutes: 30, work_minutes: 400, standby_minutes: 20, overtime_minutes: 90,
  offworkday_standby_minutes: 0, non_computable_minutes: 0, total_minutes: total,
});
const statusRow = (weekStart, over = {}) => ({
  project_id: PID, week_start: weekStart, week_end: weekStart, daily_reports: 5, open_dailies: 0, missing_signatures: 0,
  signer_name: null, signed_at: null, signed: false, ready_to_sign: true, ...over,
});
const dayIds = (prefix, monday, count) =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, date: `${monday.slice(0, 8)}${String(Number(monday.slice(8)) + i).padStart(2, '0')}` }));

beforeEach(() => {
  state.calls.length = 0;
  state.responses = {};
  state.active = [];
});

describe('getWeek', () => {
  it('un weekStart que no es lunes o un proyecto que no es UUID → null sin consultar', async () => {
    expect(await repo.getWeek(PID, '2026-12-22', { now: NOW })).toBeNull();
    expect(await repo.getWeek(PID, 'no-es-fecha', { now: NOW })).toBeNull();
    expect(await repo.getWeek('abc', '2026-12-21', { now: NOW })).toBeNull();
    expect(state.calls).toHaveLength(0);
  });

  it('proyecto que no se puede leer, o semana anterior a su inicio → null', async () => {
    state.responses.projects_backoffice = ok(null);
    expect(await repo.getWeek(PID, '2026-12-21', { now: NOW })).toBeNull();
    state.responses.projects_backoffice = ok(projectRow({ start_date: '2026-12-30' }));
    expect(await repo.getWeek(PID, '2026-12-21', { now: NOW })).toBeNull();
  });

  it('arma FALTAN_DIARIOS con un día sin reporte aunque la vista diga ready_to_sign, y pide la vista con el proyecto', async () => {
    const days = dayIds('r', '2026-12-21', 4); // lunes a jueves; falta el viernes 25
    state.responses.projects_backoffice = ok(projectRow());
    state.responses.project_teams = ok([teamRow()]);
    state.responses.daily_reports = ok(days.map((d) => reportRow(d.id, d.date)));
    state.responses.daily_report_time_totals_effective = ok(days.map((d) => totalsRow(d.id)));
    state.responses.report_signatures = ok(days.map((d) => ({ report_id: d.id })));
    state.responses.daily_report_crew = ok([
      { report_id: 'r0', collaborator_id: 'c1', name_snapshot: 'Ana' },
      { report_id: 'r1', collaborator_id: 'c1', name_snapshot: 'Ana' },
    ]);
    state.responses.weekly_report_status = ok([statusRow('2026-12-21', { signed_at: null })]);
    state.responses.team_weekly_notes = ok([
      { team_id: TID, week_start: '2026-12-21', note: 'Lluvia el jueves', stops_work: true, written_at: '2026-12-26T10:00:00Z', written_by: 'u1' },
    ]);

    const week = await repo.getWeek(PID, '2026-12-21', { now: NOW });

    expect(week.state).toBe('FALTAN_DIARIOS');
    expect(week.project).toEqual({ id: PID, code: 'PE-1', name: 'Proyecto uno', startDate: '2026-12-07', endDate: null, timeZone: ZONE });
    expect(week).toMatchObject({ weekStart: '2026-12-21', weekEnd: '2026-12-27' });
    expect(week.gaps).toEqual([{ teamId: TID, teamName: 'Equipo 1', days: [{ date: '2026-12-25', kind: 'FALTA' }] }]);
    expect(week.status).toEqual({
      signed: false, signerName: null, signedAt: null, readyToSign: true, dailyReports: 5, openDailies: 0, missingSignatures: 0,
    });
    expect(week.teams).toHaveLength(1);
    expect(week.teams[0]).toMatchObject({ teamId: TID, teamName: 'Equipo 1', totals: { total: 4 * 540 } });
    expect(week.teams[0].days).toHaveLength(7);
    expect(week.teams[0].days[0].report).toMatchObject({ id: 'r0', status: 'CLOSED', totals: { total: 540 } });
    expect(week.teams[0].days[4].report).toBeNull();
    expect(week.technicians).toEqual([
      { name: 'Ana', days: ['2026-12-21', '2026-12-22'], minutes: { ordinary: 900, overtime: 180, standby: 40, offworkdayStandby: 0, nonComputable: 0, total: 1080 } },
    ]);
    expect(week.notes).toEqual([
      { teamId: TID, teamName: 'Equipo 1', note: 'Lluvia el jueves', stopsWork: true, writtenAt: '2026-12-26T10:00:00Z', writtenBy: null },
    ]);

    const [statusCall] = callsOf('weekly_report_status');
    expect(statusCall.ops).toContainEqual(['in', 'project_id', [PID]]);
    expect(statusCall.ops).toContainEqual(['lte', 'week_start', '2026-12-27']);
    expect(statusCall.ops).toContainEqual(['gte', 'week_end', '2026-12-21']);
    expect(opOf(callsOf('team_weekly_notes')[0], 'in')).toEqual(['in', 'team_id', [TID]]);
    expect(opOf(callsOf('team_weekly_notes')[0], 'eq')).toEqual(['eq', 'week_start', '2026-12-21']);
  });

  it('semana en curso: solo devuelve faltantes de días anteriores a hoy y descarta equipos sin días', async () => {
    // hoy es miércoles 30: lunes 28 y martes 29 sin reporte, jueves 31 y viernes 1 aún no se deben
    state.responses.projects_backoffice = ok(projectRow());
    state.responses.project_teams = ok([teamRow(), teamRow({ id: TID2, name: 'Equipo 2', mobilized_on: '2026-12-31' })]);
    state.responses.weekly_report_status = ok([]);
    const week = await repo.getWeek(PID, '2026-12-28', { now: NOW });
    expect(week.state).toBe('EN_CURSO');
    expect(week.gaps).toEqual([
      { teamId: TID, teamName: 'Equipo 1', days: [{ date: '2026-12-28', kind: 'FALTA' }, { date: '2026-12-29', kind: 'FALTA' }] },
    ]);
    // El equipo movilizado el jueves no debe días aún, pero es de la semana: tiene su tarjeta de nota.
    expect(week.notes.map((n) => n.teamId)).toEqual([TID, TID2]);
  });

  it('semana en curso en su lunes y sin reportes: una nota (note null) por equipo activo; el desmovilizado antes no aparece', async () => {
    const monday = new Date('2026-12-28T18:00:00Z');
    state.responses.projects_backoffice = ok(projectRow());
    state.responses.project_teams = ok([teamRow(), teamRow({ id: TID2, name: 'Equipo 2', demobilized_on: '2026-12-20' })]);
    state.responses.weekly_report_status = ok([]);
    const week = await repo.getWeek(PID, '2026-12-28', { now: monday });
    expect(week.state).toBe('EN_CURSO');
    expect(week.gaps).toEqual([]);
    expect(week.teams.map((t) => t.teamId)).toEqual([TID]);
    expect(week.notes).toEqual([{ teamId: TID, teamName: 'Equipo 1', note: null, stopsWork: false, writtenAt: null, writtenBy: null }]);
  });

  it('una semana futura (después del lunes de hoy) → null; la de hoy sí', async () => {
    state.responses.projects_backoffice = ok(projectRow());
    expect(await repo.getWeek(PID, '2027-01-04', { now: NOW })).toBeNull();
    expect(await repo.getWeek(PID, '2026-12-28', { now: NOW })).not.toBeNull();
  });

  it('firmada: el estado sale de la vista y los datos de la firma se devuelven', async () => {
    const days = dayIds('r', '2026-12-21', 5);
    state.responses.projects_backoffice = ok(projectRow());
    state.responses.project_teams = ok([teamRow()]);
    state.responses.daily_reports = ok(days.map((d) => reportRow(d.id, d.date)));
    state.responses.weekly_report_status = ok([
      statusRow('2026-12-21', { signed: true, signer_name: 'Luis', signed_at: '2026-12-28T15:00:00Z', ready_to_sign: false }),
    ]);
    const week = await repo.getWeek(PID, '2026-12-21', { now: NOW });
    expect(week.state).toBe('FIRMADA');
    expect(week.status).toMatchObject({ signed: true, signerName: 'Luis', signedAt: '2026-12-28T15:00:00Z' });
  });

  it('propaga el error de la base', async () => {
    state.responses.projects_backoffice = ok(projectRow());
    state.responses.project_teams = { data: null, error: { message: 'sin permiso' } };
    await expect(repo.getWeek(PID, '2026-12-21', { now: NOW })).rejects.toThrow('sin permiso');
  });
});

describe('listWeeks', () => {
  it('una fila por semana con estado, sumando los minutos totales, descendente y sin semanas sin estado', async () => {
    const closed = dayIds('a', '2026-12-14', 5);
    state.responses.projects_backoffice = ok(projectRow({ start_date: '2026-12-01' }));
    state.responses.project_teams = ok([teamRow()]);
    state.responses.daily_reports = ok(closed.map((d) => reportRow(d.id, d.date)));
    state.responses.daily_report_time_totals_effective = ok(closed.map((d, i) => totalsRow(d.id, i === 0 ? null : 100)));
    state.responses.weekly_report_status = ok([statusRow('2026-12-14')]);
    const rows = await repo.listWeeks({ projectId: PID, from: '2026-12-01', to: '2026-12-30', now: NOW });
    // 12-28 en curso, 12-21 sin diarios y con días esperados → faltan; 12-14 lista; 12-07 y 11-30 sin diarios → faltan
    expect(rows.map((r) => [r.weekStart, r.weekEnd, r.state, r.totalMinutes])).toEqual([
      ['2026-12-28', '2027-01-03', 'EN_CURSO', 0],
      ['2026-12-21', '2026-12-27', 'FALTAN_DIARIOS', 0],
      ['2026-12-14', '2026-12-20', 'LISTA', 400],
      ['2026-12-07', '2026-12-13', 'FALTAN_DIARIOS', 0],
      ['2026-11-30', '2026-12-06', 'FALTAN_DIARIOS', 0],
    ]);
  });

  it('no baja del inicio del proyecto y no pasa de hoy', async () => {
    state.responses.projects_backoffice = ok(projectRow({ start_date: '2026-12-21' }));
    state.responses.project_teams = ok([teamRow()]);
    const rows = await repo.listWeeks({ projectId: PID, from: '2026-01-01', to: '2027-06-30', now: NOW });
    expect(rows.map((r) => r.weekStart)).toEqual(['2026-12-28', '2026-12-21']);
    expect(opOf(callsOf('weekly_report_status')[0], 'gte')).toEqual(['gte', 'week_end', '2026-12-21']);
  });

  it('un projectId que no es UUID → [] sin consultar', async () => {
    expect(await repo.listWeeks({ projectId: 'x', from: '2026-12-01', to: '2026-12-30', now: NOW })).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });
});

describe('listWeekStates', () => {
  it('estado de una semana por proyecto, por código, sin los que no tienen estado', async () => {
    state.responses.projects_backoffice = ok([
      projectRow({ id: PID2, code: 'PE-0', name: 'Cero', start_date: '2026-12-21' }),
      projectRow(),
      projectRow({ id: '11111111-1111-4111-8111-333333333333', code: 'PE-9', name: 'Nuevo', start_date: '2027-03-01' }),
    ]);
    state.responses.project_teams = ok([
      teamRow(), teamRow({ id: TID2, project_id: PID2, name: 'Equipo 2' }),
    ]);
    state.responses.weekly_report_status = ok([
      statusRow('2026-12-21', { project_id: PID, signed: true, signed_at: '2026-12-28T10:00:00Z', ready_to_sign: false }),
    ]);
    const rows = await repo.listWeekStates({ projectIds: [PID, PID2, '11111111-1111-4111-8111-333333333333', 'basura'], weekStart: '2026-12-21', now: NOW });
    expect(rows).toEqual([
      { projectId: PID2, projectCode: 'PE-0', projectName: 'Cero', weekStart: '2026-12-21', state: 'FALTAN_DIARIOS' },
      { projectId: PID, projectCode: 'PE-1', projectName: 'Proyecto uno', weekStart: '2026-12-21', state: 'FIRMADA' },
    ]);
    // una sola lectura de la vista para todos los proyectos, siempre con filtro de proyecto
    expect(callsOf('weekly_report_status')).toHaveLength(1);
    expect(opOf(callsOf('weekly_report_status')[0], 'in')[2]).toEqual(expect.arrayContaining([PID, PID2]));
  });

  it('un weekStart que no es lunes o sin proyectos → [] sin consultar', async () => {
    expect(await repo.listWeekStates({ projectIds: [PID], weekStart: '2026-12-22', now: NOW })).toEqual([]);
    expect(await repo.listWeekStates({ projectIds: [], weekStart: '2026-12-21', now: NOW })).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });
});

describe('listOpenWeeks', () => {
  const active = (id, code) => ({ id, code, name: `Proyecto ${code}`, parkName: 'Parque', startDate: '2026-12-07', endDate: null, workWeekdays: [1, 2, 3, 4, 5], timeZone: ZONE, status: 'en_ejecucion' });

  it('solo semanas terminadas con faltantes o listas; omite en curso, firmadas y proyectos sin semanas abiertas', async () => {
    state.active = [active(PID2, 'PE-2'), active(PID, 'PE-1')];
    const ready = dayIds('b', '2026-12-14', 5);
    const partial = dayIds('a', '2026-12-21', 4); // falta el viernes 25 → faltan diarios
    state.responses.project_teams = ok([teamRow(), teamRow({ id: TID2, project_id: PID2, name: 'Equipo 2' })]);
    state.responses.daily_reports = ok([...ready, ...partial].map((d) => reportRow(d.id, d.date)));
    state.responses.weekly_report_status = ok([
      statusRow('2026-12-14'), // PID: lista
      statusRow('2026-12-07', { signed: true, signed_at: '2026-12-14T10:00:00Z', ready_to_sign: false }), // PID: firmada
      // PID2: todas firmadas
      statusRow('2026-12-21', { project_id: PID2, signed: true, signed_at: '2026-12-28T10:00:00Z' }),
      statusRow('2026-12-14', { project_id: PID2, signed: true, signed_at: '2026-12-21T10:00:00Z' }),
      statusRow('2026-12-07', { project_id: PID2, signed: true, signed_at: '2026-12-14T10:00:00Z' }),
    ]);
    const rows = await repo.listOpenWeeks({ now: NOW });
    expect(rows).toEqual([
      {
        projectId: PID, code: 'PE-1', name: 'Proyecto PE-1', parkName: 'Parque',
        weeks: [
          { weekStart: '2026-12-21', weekEnd: '2026-12-27', state: 'FALTAN_DIARIOS' },
          { weekStart: '2026-12-14', weekEnd: '2026-12-20', state: 'LISTA' },
        ],
      },
    ]);
    // una pasada para todos los proyectos
    expect(callsOf('weekly_report_status')).toHaveLength(1);
    expect(callsOf('daily_reports')).toHaveLength(1);
    expect(opOf(callsOf('weekly_report_status')[0], 'in')[2]).toEqual([PID2, PID]);
  });

  it('sin proyectos activos → [] sin más consultas', async () => {
    expect(await repo.listOpenWeeks({ now: NOW })).toEqual([]);
    expect(state.calls).toHaveLength(0);
  });

  it('el domingo la semana que termina hoy ya cuenta como terminada', async () => {
    state.active = [active(PID, 'PE-1')];
    state.responses.project_teams = ok([teamRow()]);
    const rows = await repo.listOpenWeeks({ now: new Date('2026-12-27T18:00:00Z'), weeks: 1 });
    expect(rows[0].weeks.map((w) => w.weekStart)).toEqual(['2026-12-21']);
  });
});

describe('saveTeamNote', () => {
  it('hace upsert por equipo y semana con la nota recortada', async () => {
    await repo.saveTeamNote({ teamId: TID, weekStart: '2026-12-21', note: '  Lluvia  ', stopsWork: true });
    const [call] = callsOf('team_weekly_notes');
    expect(opOf(call, 'upsert')).toEqual([
      'upsert', { team_id: TID, week_start: '2026-12-21', note: 'Lluvia', stops_work: true }, { onConflict: 'team_id,week_start' },
    ]);
  });

  it('no manda written_by ni written_at (los pone la base)', async () => {
    await repo.saveTeamNote({ teamId: TID, weekStart: '2026-12-21', note: 'x' });
    const [, row] = opOf(callsOf('team_weekly_notes')[0], 'upsert');
    expect(Object.keys(row).sort()).toEqual(['note', 'stops_work', 'team_id', 'week_start']);
    expect(row.stops_work).toBe(false);
  });

  it('nota vacía → rechaza sin consultar', async () => {
    await expect(repo.saveTeamNote({ teamId: TID, weekStart: '2026-12-21', note: '   ' })).rejects.toThrow('Escribe la nota antes de guardar.');
    expect(state.calls).toHaveLength(0);
  });

  it('propaga el rechazo de la base (semana terminada o sin permiso)', async () => {
    state.responses.team_weekly_notes = { data: null, error: { message: 'La semana ya terminó' } };
    await expect(repo.saveTeamNote({ teamId: TID, weekStart: '2026-12-21', note: 'x' })).rejects.toThrow('La semana ya terminó');
  });
});

describe('reopenWeek', () => {
  it('borra la firma del proyecto y semana pidiendo las filas borradas', async () => {
    state.responses.weekly_report_signoffs = ok([{ project_id: PID }]);
    await repo.reopenWeek(PID, '2026-12-21');
    const [call] = callsOf('weekly_report_signoffs');
    expect(call.ops.map((o) => o[0])).toEqual(expect.arrayContaining(['delete', 'eq', 'select']));
    expect(call.ops).toContainEqual(['eq', 'project_id', PID]);
    expect(call.ops).toContainEqual(['eq', 'week_start', '2026-12-21']);
  });

  it('0 filas borradas (RLS o ya reabierta) → rechaza con el mensaje', async () => {
    state.responses.weekly_report_signoffs = ok([]);
    await expect(repo.reopenWeek(PID, '2026-12-21')).rejects.toThrow('No se pudo reabrir: la semana ya no está firmada o no tienes permiso.');
  });

  it('propaga el error de la base', async () => {
    state.responses.weekly_report_signoffs = { data: null, error: { message: 'boom' } };
    await expect(repo.reopenWeek(PID, '2026-12-21')).rejects.toThrow('boom');
  });
});
