import { supabase } from '@/lib/supabase';
import { objectName } from '@/lib/photoPath';

// Repositorio de los reportes diarios y el estado del semanal (Operaciones). Solo datos: sin textos de UI, horas en minutos.
// La base es la autoridad: RLS decide qué proyectos ve cada quien. Los totales y tramos salen de las vistas `_effective`,
// que ya aplican los ajustes de horas; las vistas se consultan aparte por id porque no tienen relación para el select anidado.

const SIGNED_URL_SECONDS = 3600;
const PAGE_SIZE = 1000; // PostgREST corta cada respuesta en max_rows (1000)
const IN_CHUNK = 200; // máximo de ids por `.in()` para no pasar el largo de la URL

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

// Todas las filas por páginas de 1000. `build(from, to)` arma la consulta con orden estable.
const fetchAll = async (build) => {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = unwrap(await build(from, from + PAGE_SIZE - 1)) ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
};

// Se nombra la llave de cada relación: `daily_reports` tiene dos hacia `project_teams` y PostgREST rechaza las ambiguas.
export const REPORT_SELECT = `id, report_date, status, planned_minutes, technician_count, project_id, team_id,
  project:projects_backoffice!daily_reports_project_id_fkey(code, name, time_zone),
  team:project_teams!daily_reports_team_id_fkey(name)`;

const TOTALS_SELECT = `report_id, travel_minutes, work_minutes, standby_minutes, overtime_minutes,
  offworkday_standby_minutes, non_computable_minutes, total_minutes`;

const WEEK_SELECT = 'project_id, week_start, week_end, daily_reports, open_dailies, missing_signatures, signer_name, signed_at, signed, ready_to_sign';

// Un reporte abierto todavía no tiene totales: queda nulo (no cero).
const toTotals = (t) => (t ? {
  travel: t.travel_minutes,
  work: t.work_minutes,
  standby: t.standby_minutes,
  ordinary: t.travel_minutes + t.work_minutes + t.standby_minutes,
  overtime: t.overtime_minutes,
  offworkdayStandby: t.offworkday_standby_minutes,
  nonComputable: t.non_computable_minutes,
  total: t.total_minutes,
} : null);

export const toReport = (r, totals) => ({
  id: r.id,
  date: r.report_date,
  status: r.status,
  plannedMinutes: r.planned_minutes,
  technicianCount: r.technician_count,
  projectId: r.project_id,
  projectCode: r.project?.code ?? null,
  projectName: r.project?.name ?? null,
  timeZone: r.project?.time_zone ?? null,
  teamId: r.team_id,
  teamName: r.team?.name ?? null,
  totals: toTotals(totals),
});

export const toWeek = (w) => ({
  projectId: w.project_id,
  weekStart: w.week_start,
  weekEnd: w.week_end,
  dailyReports: w.daily_reports,
  openDailies: w.open_dailies,
  missingSignatures: w.missing_signatures,
  signerName: w.signer_name ?? null,
  signedAt: w.signed_at ?? null,
  signed: w.signed === true,
  readyToSign: w.ready_to_sign === true,
});

const chunksOf = (ids) => Array.from({ length: Math.ceil(ids.length / IN_CHUNK) }, (_, i) => ids.slice(i * IN_CHUNK, (i + 1) * IN_CHUNK));

export const fetchTotals = async (reportIds) => {
  const pages = await Promise.all(chunksOf(reportIds).map((ids) =>
    supabase.from('daily_report_time_totals_effective').select(TOTALS_SELECT).in('report_id', ids).then(unwrap)));
  return new Map(pages.flatMap((rows) => rows ?? []).map((t) => [t.report_id, t]));
};

// `weekly_report_status` da todas las semanas a cualquier interno, también de proyectos que no ve: se piden solo las de `projectIds`.
export const fetchWeeks = async ({ from, to }, projectIds) => {
  const pages = await Promise.all(chunksOf(projectIds).map((ids) =>
    fetchAll((a, b) =>
      supabase
        .from('weekly_report_status')
        .select(WEEK_SELECT)
        .in('project_id', ids)
        .lte('week_start', to)
        .gte('week_end', from)
        .order('week_start')
        .order('project_id')
        .range(a, b))));
  return pages.flat();
};

/** Diarios de `from` a `to` ('YYYY-MM-DD', incluidos) y estado de las semanas de sus proyectos que tocan ese rango. */
const listDailyReports = async ({ from, to }) => {
  const rows = await fetchAll((a, b) =>
    supabase
      .from('daily_reports')
      .select(REPORT_SELECT)
      .gte('report_date', from)
      .lte('report_date', to)
      .order('report_date', { ascending: false })
      .order('id')
      .range(a, b));
  const [totals, weeks] = await Promise.all([
    fetchTotals(rows.map((r) => r.id)),
    fetchWeeks({ from, to }, [...new Set(rows.map((r) => r.project_id))]),
  ]);
  return { reports: rows.map((r) => toReport(r, totals.get(r.id))), weeks: weeks.map(toWeek) };
};

// Nunca lanza: un archivo que no se puede firmar deja su enlace nulo y el detalle sigue.
const signUrl = async (bucket, path) => {
  try {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(objectName(path), SIGNED_URL_SECONDS);
    return error ? null : (data?.signedUrl ?? null);
  } catch {
    return null;
  }
};

const toPhotos = async (rows, milestones) => {
  const byPhoto = new Map(milestones.map((m) => [m.photo_id, m]));
  const items = rows.map((photo) => ({ photo, milestone: byPhoto.get(photo.id) ?? byPhoto.get(photo.replaces_photo_id) ?? null }));
  const order = ({ milestone }) => milestone?.seq ?? Number.MAX_SAFE_INTEGER;
  items.sort((a, b) => order(a) - order(b) || String(a.photo.captured_at).localeCompare(String(b.photo.captured_at)));
  return Promise.all(items.map(async ({ photo, milestone }) => ({
    id: photo.id,
    url: await signUrl('field-photos', photo.storage_path),
    watermark: photo.watermark_text ?? null,
    milestone: milestone?.milestone ?? null,
    at: milestone?.occurred_at ?? photo.captured_at,
    comment: photo.comment ?? null,
  })));
};

// La vista de tramos no tiene relación declarada hacia `wind_turbines`: los nombres se resuelven por id, en una consulta por tanda.
const fetchTurbineNames = async (ids) => {
  const pages = await Promise.all(chunksOf(ids).map((chunk) =>
    supabase.from('wind_turbines').select('id, name').in('id', chunk).then(unwrap)));
  return new Map(pages.flatMap((rows) => rows ?? []).map((t) => [t.id, t.name ?? null]));
};

// Tramos de la vista efectiva: con ajuste de la planner (`reclassified`) la vista reparte los minutos por columna de los totales.
const SEGMENTS_SELECT = `seq, kind, activity_label, standby_reason, started_at, ended_at, minutes, bucket, turbine_id,
  reclassified, travel_minutes, work_minutes, standby_minutes, overtime_minutes, offworkday_standby_minutes, non_computable_minutes`;

/**
 * Detalle de un diario, o nulo si no existe o RLS no deja verlo.
 * `photos: false` no consulta las fotos ni firma sus URLs (devuelve `photos: []`); la firma del cliente sí se firma.
 */
const getDailyReport = async (id, { photos: withPhotos = true } = {}) => {
  const report = (unwrap(await supabase.from('daily_reports').select(REPORT_SELECT).eq('id', id)) ?? [])[0];
  if (!report) return null;

  const children = (table, select) => supabase.from(table).select(select).eq('report_id', id);
  const [totals, crew, milestones, segments, signatures, photos] = (await Promise.all([
    children('daily_report_time_totals_effective', TOTALS_SELECT).then(unwrap),
    children('daily_report_crew', 'collaborator_id, day_role, is_leader, name_snapshot, position_snapshot')
      .order('is_leader', { ascending: false }).order('name_snapshot').then(unwrap),
    children('daily_report_milestones', 'id, seq, milestone, photo_id, occurred_at, standby_reason, turbine:wind_turbines(name)').order('seq').then(unwrap),
    children('daily_report_segments_effective', SEGMENTS_SELECT).order('seq').then(unwrap),
    children('report_signatures', 'signer_name, signer_role, signed_at, signature_path, unsynced_items_count').then(unwrap),
    withPhotos
      ? children('photos', 'id, storage_path, captured_at, watermark_text, replaces_photo_id, comment').eq('is_active', true).then(unwrap)
      : [],
  ])).map((rows) => rows ?? []);

  const [signature] = signatures;
  const turbineIds = [...new Set(segments.map((s) => s.turbine_id).filter(Boolean))];
  const [signatureUrl, photoItems, turbineNames] = await Promise.all([
    signature ? signUrl('signatures', signature.signature_path) : null,
    toPhotos(photos, milestones),
    fetchTurbineNames(turbineIds),
  ]);

  return {
    ...toReport(report, totals[0]),
    crew: crew.map((c) => ({ id: c.collaborator_id, name: c.name_snapshot, position: c.position_snapshot, role: c.day_role, isLeader: c.is_leader })),
    milestones: milestones.map((m) => ({
      id: m.id, code: m.milestone, at: m.occurred_at, standbyReason: m.standby_reason ?? null, turbine: m.turbine?.name ?? null,
    })),
    segments: segments.map((s) => ({
      seq: s.seq, kind: s.kind, activity: s.activity_label ?? null, standbyReason: s.standby_reason ?? null,
      startedAt: s.started_at, endedAt: s.ended_at, minutes: s.minutes, bucket: s.bucket ?? null,
      turbine: turbineNames.get(s.turbine_id) ?? null,
      reclassified: s.reclassified === true,
      travelMinutes: s.travel_minutes ?? 0, workMinutes: s.work_minutes ?? 0, standbyMinutes: s.standby_minutes ?? 0,
      overtimeMinutes: s.overtime_minutes ?? 0, offworkdayStandbyMinutes: s.offworkday_standby_minutes ?? 0,
      nonComputableMinutes: s.non_computable_minutes ?? 0,
    })),
    photos: photoItems,
    signature: signature ? {
      name: signature.signer_name, role: signature.signer_role, at: signature.signed_at,
      unsyncedItems: signature.unsynced_items_count, url: signatureUrl,
    } : null,
  };
};

const repository = { listDailyReports, getDailyReport };

export const getDailyReportsRepository = () => repository;
