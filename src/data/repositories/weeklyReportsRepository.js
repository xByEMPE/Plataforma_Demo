import { supabase } from '@/lib/supabase';
import { getProjectsRepository } from './projectsRepository';
import { addDays, todayIn } from './dailyPending';
import { WEEK_STATE, technicianBreakdown, weekGaps, weekStateOf, weekTeams, weeksBetween } from './weeklyState';
import { REPORT_SELECT, fetchTotals, fetchWeeks, toReport, toWeek } from './appDailyReportsRepository';
import { buildTeam, buildWeeks } from '@/pages/operations/reports/weeklyReports';

// Reporte semanal del planner: estado de cada semana, nota por equipo y reabrir una semana firmada. La base es la autoridad
// (RLS y triggers): un rechazo sale como error. Las lecturas van por tramos de proyectos y de fechas, en una sola pasada
// para todos los proyectos pedidos; `weekly_report_status` nunca se pide sin filtro de proyecto (da todos a cualquier interno).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 1000;
const IN_CHUNK = 100;
const OPEN_WEEKS = 8;

const PROJECT_SELECT = 'id, code, name, start_date, end_date, work_weekdays, time_zone';

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

const chunks = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** Todas las filas de una consulta, en tramos de `PAGE` hasta que uno venga incompleto. */
const fetchAll = async (build) => {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const data = unwrap(await build(from, from + PAGE - 1)) ?? [];
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
};

/** Un lunes válido en 'YYYY-MM-DD' (la fecha existe y cae en lunes). */
const isMonday = (iso) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso ?? ''))) return false;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso && date.getUTCDay() === 1;
};

const toProject = (r) => ({
  id: r.id,
  code: r.code,
  name: r.name,
  startDate: r.start_date ?? null,
  endDate: r.end_date ?? null,
  workWeekdays: r.work_weekdays ?? null,
  timeZone: r.time_zone ?? null,
});

const readProject = async (projectId) => {
  const row = unwrap(await supabase.from('projects_backoffice').select(PROJECT_SELECT).eq('id', projectId).maybeSingle());
  return row ? toProject(row) : null;
};

const readProjects = async (projectIds) => {
  const rows = [];
  for (const ids of chunks(projectIds, IN_CHUNK)) {
    rows.push(...(unwrap(await supabase.from('projects_backoffice').select(PROJECT_SELECT).in('id', ids)) ?? []));
  }
  return rows.map(toProject);
};

const groupBy = (rows, keyOf, map = (r) => r) => {
  const groups = new Map();
  rows.forEach((row) => {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(map(row));
  });
  return groups;
};

/**
 * Equipos, festivos, diarios (con totales si se piden) y estado de las semanas de `projects` entre `from` y `to`
 * (ambas incluidas), en una pasada por tramos de proyectos. Todo agrupado por proyecto.
 */
const loadRange = async (projects, from, to, { totals = false } = {}) => {
  const ids = projects.map((p) => p.id);
  const teamRows = [];
  const holidayRows = [];
  const reportRows = [];
  for (const part of chunks(ids, IN_CHUNK)) {
    const [teamPart, holidayPart, reportPart] = await Promise.all([
      supabase
        .from('project_teams')
        .select('id, project_id, name, is_active, mobilized_on, demobilized_on')
        .in('project_id', part)
        .order('sort_order')
        .order('created_at')
        .then(unwrap),
      fetchAll((a, b) =>
        supabase
          .from('project_non_working_days')
          .select('project_id, non_working_on')
          .in('project_id', part)
          .gte('non_working_on', from)
          .lte('non_working_on', to)
          .order('non_working_on')
          .order('project_id')
          .range(a, b)),
      fetchAll((a, b) =>
        supabase
          .from('daily_reports')
          .select(REPORT_SELECT)
          .in('project_id', part)
          .gte('report_date', from)
          .lte('report_date', to)
          .order('report_date')
          .order('id')
          .range(a, b)),
    ]);
    teamRows.push(...(teamPart ?? []));
    holidayRows.push(...holidayPart);
    reportRows.push(...reportPart);
  }
  const [totalsById, weeks] = await Promise.all([
    totals ? fetchTotals(reportRows.map((r) => r.id)) : new Map(),
    fetchWeeks({ from, to }, ids),
  ]);
  return {
    teams: groupBy(teamRows, (t) => t.project_id, (t) => ({
      id: t.id, name: t.name, isActive: t.is_active !== false, mobilizedOn: t.mobilized_on ?? null, demobilizedOn: t.demobilized_on ?? null,
    })),
    holidays: groupBy(holidayRows, (h) => h.project_id, (h) => h.non_working_on),
    reports: groupBy(reportRows, (r) => r.project_id, (r) => toReport(r, totalsById.get(r.id))),
    statuses: new Map(weeks.map(toWeek).map((w) => [`${w.projectId}|${w.weekStart}`, w])),
  };
};

/** Faltantes de días anteriores a `today`: una semana en curso no debe los días que aún no llegan. */
const pastGaps = (gaps, today) =>
  gaps
    .map((team) => ({ ...team, days: team.days.filter((d) => d.date < today) }))
    .filter((team) => team.days.length > 0);

/** Estado, faltantes y diarios de una semana de un proyecto, con lo que `loadRange` trajo. */
const evaluateWeek = (project, data, weekStart, today) => {
  const weekEnd = addDays(weekStart, 6);
  const reports = (data.reports.get(project.id) ?? []).filter((r) => r.date >= weekStart && r.date <= weekEnd);
  const gaps = weekGaps({
    project,
    teams: data.teams.get(project.id) ?? [],
    reports,
    holidays: data.holidays.get(project.id) ?? [],
    weekStart,
  });
  const status = data.statuses.get(`${project.id}|${weekStart}`) ?? null;
  // El estado se calcula con los faltantes completos; a la pantalla solo se le entregan los de días pasados.
  const state = weekStateOf({ status, gaps, weekStart, today });
  return { weekStart, weekEnd, reports, status, state, gaps: state === WEEK_STATE.RUNNING ? pastGaps(gaps, today) : gaps };
};

const sumTotal = (reports) => reports.reduce((sum, r) => sum + (r.totals?.total ?? 0), 0);

/** Lunes de la última semana terminada (domingo ≤ hoy) y de las `count - 1` anteriores, descendente. */
const finishedWeeks = (today, count) => {
  const [monday] = weeksBetween(today, today);
  const last = addDays(monday, 6) <= today ? monday : addDays(monday, -7);
  return Array.from({ length: count }, (_, i) => addDays(last, -7 * i));
};

const toStatus = (w) => (w
  ? {
    signed: w.signed,
    signerName: w.signerName,
    signedAt: w.signedAt,
    readyToSign: w.readyToSign,
    dailyReports: w.dailyReports,
    openDailies: w.openDailies,
    missingSignatures: w.missingSignatures,
  }
  : null);

const byIds = async (table, column, select, ids, extra = (q) => q) => {
  const rows = [];
  for (const part of chunks(ids, IN_CHUNK)) {
    rows.push(...(unwrap(await extra(supabase.from(table).select(select).in(column, part))) ?? []));
  }
  return rows;
};

const repository = {
  /**
   * Una semana de un proyecto con estado, faltantes, horas por equipo y día, por técnico y notas. `null` si el proyecto
   * no es UUID, `weekStart` no es un lunes válido, el proyecto no se puede leer, la semana es anterior a su inicio o es futura.
   */
  async getWeek(projectId, weekStart, { now = new Date() } = {}) {
    if (!UUID.test(String(projectId ?? '')) || !isMonday(weekStart)) return null;
    const project = await readProject(projectId);
    if (!project) return null;
    const weekEnd = addDays(weekStart, 6);
    if (project.startDate && weekEnd < project.startDate) return null;
    const today = todayIn(project.timeZone, now);
    if (weekStart > weeksBetween(today, today)[0]) return null; // semana futura: aún no existe

    const data = await loadRange([project], weekStart, weekEnd, { totals: true });
    const weekReports = (data.reports.get(project.id) ?? []).filter((r) => r.date >= weekStart && r.date <= weekEnd);
    const reportIds = weekReports.map((r) => r.id);
    const projectTeams = data.teams.get(project.id) ?? [];
    const [signatures, crew, noteRows] = await Promise.all([
      byIds('report_signatures', 'report_id', 'report_id', reportIds),
      byIds('daily_report_crew', 'report_id', 'report_id, collaborator_id, name_snapshot', reportIds),
      byIds('team_weekly_notes', 'team_id', 'team_id, note, stops_work, written_at', projectTeams.map((t) => t.id), (q) => q.eq('week_start', weekStart)),
    ]);
    const signedIds = new Set(signatures.map((s) => s.report_id));
    data.reports.set(project.id, weekReports.map((r) => ({ ...r, signed: signedIds.has(r.id) })));

    const week = evaluateWeek(project, data, weekStart, today);

    const crewByReport = groupBy(crew, (c) => c.report_id, (c) => ({ collaboratorId: c.collaborator_id, name: c.name_snapshot }));
    const noteOf = new Map(noteRows.map((n) => [n.team_id, n]));
    const built = new Map((buildWeeks(week.reports, [])[0]?.teams ?? []).map((t) => [t.teamId, t]));
    const nameOf = new Map(projectTeams.map((t) => [t.id, t.name]));
    // Equipos de la semana: los activos cuyo rango la toca, los que reportaron y los que ya tienen nota.
    const teamIds = new Set([...weekTeams({ teams: projectTeams, reports: week.reports, weekStart }).map((t) => t.id), ...built.keys(), ...noteOf.keys()]);
    const teams = [...teamIds]
      .map((id) => built.get(id) ?? buildTeam({ teamId: id, teamName: nameOf.get(id) ?? null, reports: [] }, weekStart))
      .sort((a, b) => String(a.teamName ?? '').localeCompare(String(b.teamName ?? '')));

    return {
      project: { id: project.id, code: project.code, name: project.name, startDate: project.startDate, endDate: project.endDate, timeZone: project.timeZone },
      weekStart,
      weekEnd,
      state: week.state,
      status: toStatus(week.status),
      gaps: week.gaps,
      teams,
      technicians: technicianBreakdown(week.reports.map((r) => ({ ...r, crew: crewByReport.get(r.id) ?? [] }))),
      // `written_by` apunta a staff_members, que la planner no puede leer: el nombre queda en null.
      notes: teams.map((t) => {
        const row = noteOf.get(t.teamId);
        return {
          teamId: t.teamId,
          teamName: t.teamName,
          note: row?.note ?? null,
          stopsWork: row?.stops_work ?? false,
          writtenAt: row?.written_at ?? null,
          writtenBy: null,
        };
      }),
    };
  },

  /**
   * Semanas de un proyecto entre `from` y `to` (sin bajar del inicio del proyecto ni pasar de hoy), descendentes, solo las
   * que tienen estado. `totalMinutes` suma los totales efectivos de sus diarios.
   */
  async listWeeks({ projectId, from, to, now = new Date() } = {}) {
    if (!UUID.test(String(projectId ?? ''))) return [];
    const project = await readProject(projectId);
    if (!project) return [];
    const today = todayIn(project.timeZone, now);
    const start = project.startDate && project.startDate > from ? project.startDate : from;
    const end = to > today ? today : to;
    if (start > end) return [];
    const mondays = weeksBetween(start, end);
    const data = await loadRange([project], mondays[mondays.length - 1], addDays(mondays[0], 6), { totals: true });
    return mondays
      .map((weekStart) => evaluateWeek(project, data, weekStart, today))
      .filter((w) => w.state !== null)
      .map((w) => ({ weekStart: w.weekStart, weekEnd: w.weekEnd, state: w.state, totalMinutes: sumTotal(w.reports) }));
  },

  /** Estado de una semana en varios proyectos, por código; omite los que no tienen estado (semana sin diarios ni días esperados). */
  async listWeekStates({ projectIds, weekStart, now = new Date() } = {}) {
    const ids = [...new Set((projectIds ?? []).filter((id) => UUID.test(String(id))))];
    if (ids.length === 0 || !isMonday(weekStart)) return [];
    const projects = await readProjects(ids);
    if (projects.length === 0) return [];
    const data = await loadRange(projects, weekStart, addDays(weekStart, 6));
    return projects
      .map((project) => ({ project, week: evaluateWeek(project, data, weekStart, todayIn(project.timeZone, now)) }))
      .filter(({ project, week }) => week.state !== null && !(project.startDate && week.weekEnd < project.startDate))
      .map(({ project, week }) => ({
        projectId: project.id, projectCode: project.code, projectName: project.name, weekStart, state: week.state,
      }))
      .sort((a, b) => String(a.projectCode).localeCompare(String(b.projectCode)));
  },

  /**
   * Proyectos de la línea con semanas terminadas por atender (faltan diarios o lista para firma) entre las últimas
   * `weeks` terminadas. Una sola lectura de datos para todos los proyectos; los que no tienen ninguna no aparecen.
   */
  async listOpenWeeks({ line, now = new Date(), weeks = OPEN_WEEKS } = {}) {
    const projects = await getProjectsRepository().listActiveFieldProjects({ line });
    if (projects.length === 0) return [];
    const plan = projects.map((project) => {
      const today = todayIn(project.timeZone, now);
      const candidates = finishedWeeks(today, weeks).filter((w) => !project.startDate || addDays(w, 6) >= project.startDate);
      return { project, today, candidates };
    });
    const all = plan.flatMap((p) => p.candidates);
    if (all.length === 0) return [];
    const data = await loadRange(projects, all.reduce((a, b) => (a < b ? a : b)), addDays(all.reduce((a, b) => (a > b ? a : b)), 6));
    return plan
      .map(({ project, today, candidates }) => ({
        projectId: project.id,
        code: project.code,
        name: project.name,
        parkName: project.parkName,
        weeks: candidates
          .map((weekStart) => evaluateWeek(project, data, weekStart, today))
          .filter((w) => w.state === WEEK_STATE.MISSING || w.state === WEEK_STATE.READY)
          .map((w) => ({ weekStart: w.weekStart, weekEnd: w.weekEnd, state: w.state })),
      }))
      .filter((p) => p.weeks.length > 0)
      .sort((a, b) => String(a.code).localeCompare(String(b.code)));
  },

  /** Guarda la nota del equipo en la semana (crea o edita). La base rechaza una semana terminada o a quien no es planner. */
  async saveTeamNote({ teamId, weekStart, note, stopsWork = false }) {
    const text = String(note ?? '').trim();
    if (!text) throw new Error('Escribe la nota antes de guardar.');
    // `written_by` y `written_at` los pone la base; no se mandan.
    unwrap(
      await supabase
        .from('team_weekly_notes')
        .upsert({ team_id: teamId, week_start: weekStart, note: text, stops_work: Boolean(stopsWork) }, { onConflict: 'team_id,week_start' }),
    );
  },

  /** Reabre una semana firmada borrando su firma. Si no se borró ninguna fila (otra persona la reabrió o sin permiso) falla. */
  async reopenWeek(projectId, weekStart) {
    const deleted = unwrap(
      await supabase.from('weekly_report_signoffs').delete().eq('project_id', projectId).eq('week_start', weekStart).select(),
    );
    if (!deleted || deleted.length === 0) {
      throw new Error('No se pudo reabrir: la semana ya no está firmada o no tienes permiso.');
    }
  },
};

/** Repositorio del reporte semanal del planner (semanas, nota por equipo y reabrir). */
export const getWeeklyReportsRepository = () => repository;
