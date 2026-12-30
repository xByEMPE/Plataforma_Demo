import { supabase } from '@/lib/supabase';
import { getProjectsRepository } from './projectsRepository';
import { addDays, computePending, todayIn } from './dailyPending';
import { DEFAULT_TIME_ZONE } from './projectWorkday';
import { objectName } from '@/lib/photoPath';
// Lo que construyó Operaciones sobre los datos de la app (lista con semanas y detalle con tramos y firma): mismas
// funciones, en su propio módulo. Se exponen aquí para que haya un solo repositorio de reportes diarios.
import { getDailyReportsRepository as getAppDailyReportsRepository } from './appDailyReportsRepository';

// Reportes diarios del campo (solo lectura, con la RLS existente). Las horas salen de las vistas `*_effective`
// (con los ajustes del planner), nunca de las tablas crudas.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DASH = '—';
const PHOTO_BUCKET = 'field-photos';
const PHOTO_URL_SECONDS = 3600;
const PAGE = 1000;
const IN_CHUNK = 100;
/** Margen de la consulta de pendientes: la ventana (7 días) más un día por las zonas horarias. */
const PENDING_QUERY_DAYS = 8;

const REPORT_SELECT = `
  id, project_id, team_id, report_date, status, technician_count, is_non_working_day, closed_offline, opened_at, closed_at,
  project:projects_backoffice!daily_reports_project_id_fkey(code, name, time_zone),
  team:project_teams!daily_reports_team_id_fkey(name)`;

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

const chunks = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** Todas las filas de una consulta, en tramos de `PAGE` hasta que uno venga incompleto. `build(from, to)` arma cada tramo. */
const fetchAll = async (build) => {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const data = unwrap(await build(from, from + PAGE - 1)) ?? [];
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
};

const toRow = (r, totalMinutes) => ({
  id: r.id,
  projectId: r.project_id,
  projectCode: r.project?.code ?? DASH,
  projectName: r.project?.name ?? DASH,
  teamId: r.team_id,
  teamName: r.team?.name ?? DASH,
  date: r.report_date,
  status: r.status,
  technicianCount: r.technician_count ?? 0,
  isNonWorkingDay: Boolean(r.is_non_working_day),
  totalMinutes: totalMinutes ?? null,
});

/** Minutos totales vigentes por reporte (mapa id → minutos); un reporte sin fila no aparece. */
const totalMinutesOf = async (reportIds) => {
  const minutes = new Map();
  for (const ids of chunks(reportIds, IN_CHUNK)) {
    const data = unwrap(await supabase.from('daily_report_time_totals_effective').select('report_id, total_minutes').in('report_id', ids));
    (data ?? []).forEach((t) => minutes.set(t.report_id, t.total_minutes));
  }
  return minutes;
};

/**
 * URLs firmadas por ruta de almacenamiento (la llave es la ruta tal como viene en `photos.storage_path`). La app de campo
 * guarda la ruta con el nombre del bucket al inicio y Storage firma la ruta DENTRO del bucket: se firma `objectName(ruta)`.
 * Si firmar falla, un mapa vacío: el detalle abre sin fotos.
 */
const signPhotos = async (paths) => {
  if (paths.length === 0) return new Map();
  try {
    const names = paths.map(objectName);
    const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(names, PHOTO_URL_SECONDS);
    if (error || !data) return new Map();
    const byName = new Map(data.filter((d) => d?.signedUrl && !d.error).map((d) => [d.path, d.signedUrl]));
    return new Map(paths.filter((p) => byName.has(objectName(p))).map((p) => [p, byName.get(objectName(p))]));
  } catch {
    return new Map();
  }
};

const repository = {
  ...getAppDailyReportsRepository(), // listDailyReports, getDailyReport
  /**
   * Reportes de un proyecto (`projectId`) o de varios (`projectIds`) entre dos fechas (YYYY-MM-DD, ambas incluidas), por
   * fecha descendente y luego nombre de equipo. `totalMinutes` es null si el reporte aún no tiene totales.
   * Un `projectId` que no es UUID → [] sin consultar.
   */
  async listReports({ projectId, projectIds, from, to } = {}) {
    if (projectId != null && !UUID.test(String(projectId))) return [];
    // Con `projectIds` se consulta por lotes (la URL no crece sin límite); cada lote se pagina completo.
    const scopes = projectIds ? chunks(projectIds, IN_CHUNK) : [null];
    const data = [];
    for (const ids of scopes) {
      data.push(
        ...(await fetchAll((a, b) => {
          let query = supabase.from('daily_reports').select(REPORT_SELECT);
          if (projectId) query = query.eq('project_id', projectId);
          if (ids) query = query.in('project_id', ids);
          if (from) query = query.gte('report_date', from);
          if (to) query = query.lte('report_date', to);
          return query.order('report_date', { ascending: false }).order('id').range(a, b);
        })),
      );
    }
    if (data.length === 0) return [];
    const minutes = await totalMinutesOf(data.map((r) => r.id));
    return data
      .map((r) => toRow(r, minutes.get(r.id)))
      .sort((a, b) => b.date.localeCompare(a.date) || a.teamName.localeCompare(b.teamName, 'es'));
  },

  /**
   * Detalle de un reporte: totales vigentes, equipo del día, hitos y fotos con URL firmada. Un id que no es UUID o que
   * no existe → null.
   */
  async getReport(id) {
    if (!UUID.test(String(id ?? ''))) return null;
    const head = unwrap(await supabase.from('daily_reports').select(REPORT_SELECT).eq('id', id).maybeSingle());
    if (!head) return null;
    const [totals, crew, milestones, photos] = await Promise.all([
      supabase.from('daily_report_time_totals_effective').select('*').eq('report_id', id).maybeSingle(),
      supabase.from('daily_report_crew').select('name_snapshot, position_snapshot, day_role, is_leader').eq('report_id', id),
      supabase
        .from('daily_report_milestones')
        .select('seq, milestone, occurred_at, standby_reason, photo_id, turbine:wind_turbines(name)')
        .eq('report_id', id)
        .order('seq'),
      supabase
        .from('photos')
        .select('id, storage_path, captured_at, comment, replaces_photo_id')
        .eq('report_id', id)
        .eq('context', 'DAILY_REPORT')
        .eq('is_active', true)
        .order('captured_at'),
    ]);
    const totalsRow = unwrap(totals);
    const photoRows = unwrap(photos) ?? [];
    const urls = await signPhotos(photoRows.map((p) => p.storage_path));
    const milestoneRows = unwrap(milestones) ?? [];
    const byPhoto = new Map(milestoneRows.filter((m) => m.photo_id).map((m) => [m.photo_id, m]));
    const urlOf = new Map(photoRows.map((p) => [p.id, urls.get(p.storage_path) ?? null]));
    return {
      report: {
        ...toRow(head, totalsRow?.total_minutes),
        timeZone: head.project?.time_zone || DEFAULT_TIME_ZONE,
        closedOffline: Boolean(head.closed_offline),
        openedAt: head.opened_at ?? null,
        closedAt: head.closed_at ?? null,
      },
      totals: totalsRow
        ? {
            travel: totalsRow.travel_minutes ?? 0,
            work: totalsRow.work_minutes ?? 0,
            standby: totalsRow.standby_minutes ?? 0,
            overtime: totalsRow.overtime_minutes ?? 0,
            total: totalsRow.total_minutes ?? 0,
          }
        : null,
      crew: (unwrap(crew) ?? [])
        .map((c) => ({ name: c.name_snapshot, position: c.position_snapshot, dayRole: c.day_role, isLeader: Boolean(c.is_leader) }))
        .sort((a, b) => Number(b.isLeader) - Number(a.isLeader) || a.name.localeCompare(b.name, 'es')),
      milestones: milestoneRows.map((m) => ({
        seq: m.seq,
        milestone: m.milestone,
        occurredAt: m.occurred_at,
        turbineName: m.turbine?.name ?? null,
        standbyReason: m.standby_reason ?? null,
        photoUrl: urlOf.get(m.photo_id) ?? null,
      })),
      photos: photoRows
        .filter((p) => urls.has(p.storage_path))
        .map((p) => {
          // El hito apunta a la foto original; si la foto la reemplazó otra, se empareja por `replaces_photo_id`.
          const m = byPhoto.get(p.id) ?? byPhoto.get(p.replaces_photo_id) ?? null;
          return {
            id: p.id,
            url: urls.get(p.storage_path),
            capturedAt: p.captured_at,
            comment: p.comment ?? null,
            milestone: m?.milestone ?? null,
            turbineName: m?.turbine?.name ?? null,
            standbyReason: m?.standby_reason ?? null,
          };
        })
        .sort((a, b) => String(a.capturedAt).localeCompare(String(b.capturedAt)) || String(a.id).localeCompare(String(b.id))),
    };
  },

  /**
   * Pendientes de los proyectos en ejecución de una línea (o de uno): equipo × día esperado de los últimos 7 días sin
   * reporte cerrado. Un proyecto pausado no debe reportes. Sin proyectos en ejecución con la app de campo → [] sin más consultas. Pasa a `computePending` TODOS los
   * reportes de la ventana (un reporte abierto o incompleto cuenta aunque el día no fuera laborable).
   */
  async listPending({ line, projectId, now = new Date() } = {}) {
    const active = await getProjectsRepository().listActiveFieldProjects({ line, projectId });
    const projects = active.filter((p) => p.status === 'en_ejecucion');
    if (projects.length === 0) return [];
    const projectIds = projects.map((p) => p.id);
    const to = todayIn('UTC', now);
    const from = addDays(to, -PENDING_QUERY_DAYS);

    const teams = [];
    const holidays = [];
    const reports = [];
    for (const ids of chunks(projectIds, IN_CHUNK)) {
      const teamRows = unwrap(
        await supabase
          .from('project_teams')
          .select('id, project_id, name, mobilized_on, demobilized_on')
          .in('project_id', ids)
          .eq('is_active', true)
          .order('sort_order')
          .order('created_at'),
      );
      (teamRows ?? []).forEach((t) =>
        teams.push({ id: t.id, projectId: t.project_id, name: t.name, mobilizedOn: t.mobilized_on ?? null, demobilizedOn: t.demobilized_on ?? null }),
      );
      const holidayRows = await fetchAll((a, b) =>
        supabase
          .from('project_non_working_days')
          .select('project_id, non_working_on')
          .in('project_id', ids)
          .gte('non_working_on', from)
          .lte('non_working_on', to)
          .order('non_working_on')
          .order('project_id')
          .range(a, b),
      );
      holidayRows.forEach((h) => holidays.push({ projectId: h.project_id, date: h.non_working_on }));
      const reportRows = await fetchAll((a, b) =>
        supabase
          .from('daily_reports')
          .select('project_id, team_id, report_date, status')
          .in('project_id', ids)
          .gte('report_date', from)
          .lte('report_date', to)
          .order('report_date')
          .order('id')
          .range(a, b),
      );
      reportRows.forEach((r) => reports.push({ projectId: r.project_id, teamId: r.team_id, date: r.report_date, status: r.status }));
    }
    return computePending({ projects, teams, reports, holidays, now });
  },
};

/** Repositorio de reportes diarios del campo (lista, detalle y pendientes). */
export const getDailyReportsRepository = () => repository;
