// Datos de muestra (mockup) para Operaciones › Reportes diarios y semanales.
// Los campos replican las columnas de supabase/proposals/app_02_tablas_que_escribe_la_app.sql
// (daily_reports, daily_report_crew, daily_report_milestones, daily_report_segments,
// daily_report_time_totals, photos, report_signatures) para cambiar el fixture por consultas después.
// project_name / team_name son los nombres que traerá el join con projects_backoffice y project_teams.

export const DAILY_REPORTS = [
  {
    id: 'dr-1', project_id: 'p-1', project_name: 'La Ventosa · Reparación 2026', team_id: 't-1', team_name: 'Cuadrilla A',
    report_date: '2026-12-14', flow: 'REPARACION_PALAS', status: 'CLOSED', planned_minutes: 600, technician_count: 3,
    is_non_working_day: false, opened_by: 'c-1', opened_at: '2026-12-14T07:02:00-06:00', closed_at: '2026-12-14T18:40:00-06:00',
    closed_offline: false, device_id: 'PB7DVONJB6EQHANZ', app_version: '0.3.0',
  },
  {
    id: 'dr-2', project_id: 'p-1', project_name: 'La Ventosa · Reparación 2026', team_id: 't-1', team_name: 'Cuadrilla A',
    report_date: '2026-12-15', flow: 'REPARACION_PALAS', status: 'CLOSED', planned_minutes: 600, technician_count: 3,
    is_non_working_day: false, opened_by: 'c-1', opened_at: '2026-12-15T07:05:00-06:00', closed_at: '2026-12-15T18:10:00-06:00',
    closed_offline: true, device_id: 'PB7DVONJB6EQHANZ', app_version: '0.3.0',
  },
  {
    id: 'dr-3', project_id: 'p-1', project_name: 'La Ventosa · Reparación 2026', team_id: 't-1', team_name: 'Cuadrilla A',
    report_date: '2026-12-16', flow: 'REPARACION_PALAS', status: 'OPEN', planned_minutes: 600, technician_count: 2,
    is_non_working_day: false, opened_by: 'c-1', opened_at: '2026-12-16T07:00:00-06:00', closed_at: null,
    closed_offline: false, device_id: 'PB7DVONJB6EQHANZ', app_version: '0.3.0',
  },
  {
    id: 'dr-4', project_id: 'p-2', project_name: 'Oaxaca II · Mantenimiento', team_id: 't-2', team_name: 'Cuadrilla B',
    report_date: '2026-12-15', flow: 'MANTENIMIENTO', status: 'INCOMPLETE', planned_minutes: 540, technician_count: 2,
    is_non_working_day: false, opened_by: 'c-4', opened_at: '2026-12-15T07:30:00-06:00', closed_at: '2026-12-15T17:00:00-06:00',
    closed_offline: false, device_id: 'XX-2', app_version: '0.3.0',
  },
];

export const DAILY_REPORT_CREW = [
  { report_id: 'dr-1', collaborator_id: 'c-1', day_role: 'PRINCIPAL', is_leader: true, name_snapshot: 'Juan Pérez', position_snapshot: 'Técnico líder' },
  { report_id: 'dr-1', collaborator_id: 'c-2', day_role: 'AYUDANTE', is_leader: false, name_snapshot: 'Luis Gómez', position_snapshot: 'Técnico' },
  { report_id: 'dr-1', collaborator_id: 'c-3', day_role: 'INTEGRANTE', is_leader: false, name_snapshot: 'Ana Ruiz', position_snapshot: 'Técnico' },
  { report_id: 'dr-2', collaborator_id: 'c-1', day_role: 'PRINCIPAL', is_leader: true, name_snapshot: 'Juan Pérez', position_snapshot: 'Técnico líder' },
  { report_id: 'dr-2', collaborator_id: 'c-2', day_role: 'AYUDANTE', is_leader: false, name_snapshot: 'Luis Gómez', position_snapshot: 'Técnico' },
  { report_id: 'dr-3', collaborator_id: 'c-1', day_role: 'PRINCIPAL', is_leader: true, name_snapshot: 'Juan Pérez', position_snapshot: 'Técnico líder' },
  { report_id: 'dr-4', collaborator_id: 'c-4', day_role: 'PRINCIPAL', is_leader: true, name_snapshot: 'María López', position_snapshot: 'Técnico líder' },
];

const ms = (id, report_id, seq, milestone, occurred_at, extra = {}) => ({
  id, report_id, seq, milestone, turbine_id: null, photo_id: `ph-${id}`, occurred_at, standby_reason: null,
  recorded_by: 'c-1', counts_for_hours: true, wtg_concluded: null, ...extra,
});

export const DAILY_REPORT_MILESTONES = [
  ms('m-1', 'dr-1', 1, 'LLEGADA_PARQUE', '2026-12-14T07:40:00-06:00'),
  ms('m-2', 'dr-1', 2, 'LLEGADA_TORRE', '2026-12-14T08:05:00-06:00', { turbine_id: 'wt-12' }),
  ms('m-3', 'dr-1', 3, 'INICIO_STANDBY', '2026-12-14T11:00:00-06:00', { standby_reason: 'CLIMA' }),
  ms('m-4', 'dr-1', 4, 'FIN_STANDBY', '2026-12-14T12:00:00-06:00'),
  ms('m-5', 'dr-1', 5, 'INICIO_COMIDA', '2026-12-14T14:00:00-06:00', { counts_for_hours: false }),
  ms('m-6', 'dr-1', 6, 'FIN_COMIDA', '2026-12-14T15:00:00-06:00', { counts_for_hours: false }),
  ms('m-7', 'dr-1', 7, 'FIN_TRABAJO_WTG', '2026-12-14T18:00:00-06:00', { turbine_id: 'wt-12', wtg_concluded: false }),
  ms('m-8', 'dr-1', 8, 'SALIDA_PARQUE', '2026-12-14T18:30:00-06:00'),
];

const seg = (report_id, seq, kind, started_at, ended_at, minutes, bucket, extra = {}) => ({
  report_id, seq, pdf_row: seq, kind, detail: null, activity_label: null, turbine_id: null, standby_reason: null,
  started_at, ended_at, minutes, bucket, ...extra,
});

export const DAILY_REPORT_SEGMENTS = [
  seg('dr-1', 1, 'TRASLADO', '2026-12-14T07:02:00-06:00', '2026-12-14T08:05:00-06:00', 63, 'ORDINARIA'),
  seg('dr-1', 2, 'TRABAJO', '2026-12-14T08:05:00-06:00', '2026-12-14T11:00:00-06:00', 175, 'ORDINARIA', { activity_label: 'Reparación WTG-12' }),
  seg('dr-1', 3, 'STANDBY', '2026-12-14T11:00:00-06:00', '2026-12-14T12:00:00-06:00', 60, 'ORDINARIA', { standby_reason: 'CLIMA' }),
  seg('dr-1', 4, 'TRABAJO', '2026-12-14T12:00:00-06:00', '2026-12-14T14:00:00-06:00', 120, 'ORDINARIA', { activity_label: 'Reparación WTG-12' }),
  seg('dr-1', 5, 'COMIDA', '2026-12-14T14:00:00-06:00', '2026-12-14T15:00:00-06:00', 60, 'NO_COMPUTABLE'),
  seg('dr-1', 6, 'TRABAJO', '2026-12-14T15:00:00-06:00', '2026-12-14T18:00:00-06:00', 180, 'HORAS_EXTRAS', { activity_label: 'Reparación WTG-12' }),
];

const totals = (report_id, base, travel, work, standby, overtime, total) => ({
  report_id, base_minutes: base, travel_minutes: travel, work_minutes: work, standby_minutes: standby,
  overtime_minutes: overtime, offworkday_standby_minutes: 0, non_computable_minutes: 60, total_minutes: total,
  start_at: '07:00', ordinary_end_at: '17:00', end_at: '18:30',
});

export const DAILY_REPORT_TIME_TOTALS = [
  totals('dr-1', 600, 63, 475, 60, 90, 598),
  totals('dr-2', 600, 70, 480, 0, 30, 580),
  totals('dr-4', 540, 40, 300, 120, 0, 460),
];

export const REPORT_PHOTOS = [
  { id: 'ph-m-1', context: 'DAILY_REPORT', project_id: 'p-1', report_id: 'dr-1', photo_kind: 'HITO', storage_path: 'photos/dr-1/llegada.jpg', watermark_text: 'La Ventosa 14/12/2026 07:40', captured_at: '2026-12-14T07:40:00-06:00', is_active: true },
  { id: 'ph-m-2', context: 'DAILY_REPORT', project_id: 'p-1', report_id: 'dr-1', photo_kind: 'HITO', storage_path: 'photos/dr-1/torre.jpg', watermark_text: 'WTG-12 14/12/2026 08:05', captured_at: '2026-12-14T08:05:00-06:00', is_active: true },
];

export const REPORT_SIGNATURES = [
  { report_id: 'dr-1', signer_role: 'ENCARGADO_PARQUE', signer_name: 'Ing. Carlos Díaz', signature_path: 'signatures/dr-1.png', signed_at: '2026-12-14T18:35:00-06:00', unsynced_items_count: 0 },
  { report_id: 'dr-2', signer_role: 'TECNICO_LIDER', signer_name: 'Juan Pérez', signature_path: 'signatures/dr-2.png', signed_at: '2026-12-15T18:05:00-06:00', unsynced_items_count: 2 },
];

// weekly_report_signoffs (modelo del portal): estado por equipo y semana (lunes).
export const WEEKLY_REPORT_SIGNOFFS = [
  { team_id: 't-1', week_start: '2026-12-14', status: 'PENDIENTE' },
  { team_id: 't-2', week_start: '2026-12-14', status: 'REVISADO' },
];
