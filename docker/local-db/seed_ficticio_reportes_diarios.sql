-- seed_ficticio_reportes_diarios.sql — DATOS FICTICIOS para ver los reportes diarios del planner en Docker (avances-norm-db).
-- NUNCA en Supabase nube. Complemento de seed_ficticio_base_limpia.sql, seed_ficticio_portal.sql (seccion=3) y
-- seed_ficticio_etapa1b.sql (proyecto PE-0004-26 f0f00000-…-0004, equipo demo d0d00000-…-0002, técnico ficticio …a2).
-- Ids propios con el prefijo 1d000000-…; fechas relativas a hoy (current_date). Se corre como postgres.
--   1) PE-0004-26 queda con la app de campo encendida (field_app = 'NUEVA') y jornada lun–vie: sin eso no «debe» reportes.
--   2) Segundo equipo «Equipo demo B» movilizado en el 2.º día laborable anterior a hoy (debe solo los 2 últimos).
--   3) De los 5 días laborables anteriores a hoy (d1 = el más reciente … d5 = el más antiguo), para el equipo demo:
--        d5 CLOSED completo (cuadrilla, tramos, totales, 2 hitos con foto), d4 OPEN, d2 INCOMPLETE; d3 y d1 sin reporte.
--      En Mi panel del planner de mantenimiento: «Falta: d3, d1 · Abierto: d4 · Incompleto: d2» y el equipo B «Falta: d2, d1».
-- Las fotos no existen en Storage (solo la fila): en pantalla el detalle dice «Sin fotos».
-- Idempotente (ON CONFLICT DO NOTHING / WHERE): una segunda corrida no agrega filas.
--
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_reportes_diarios.sql

BEGIN;

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.projects_backoffice WHERE id = 'f0f00000-0000-4000-8000-000000000004' AND status = 'en_ejecucion'),
         'reportes diarios: falta PE-0004-26 en ejecución (seed_ficticio_base_limpia.sql)';
  ASSERT EXISTS (SELECT 1 FROM public.project_teams WHERE id = 'd0d00000-0000-4000-8000-000000000002'),
         'reportes diarios: falta el equipo demo de PE-0004-26 (seed_ficticio_portal.sql seccion=3)';
  ASSERT EXISTS (SELECT 1 FROM public.collaborators WHERE id = '00000000-0000-4000-8000-0000000000a2'),
         'reportes diarios: falta el técnico ficticio …a2 (seed_ficticio_portal.sql seccion=3)';
END $$;

-- 1) App de campo y jornada del proyecto
UPDATE public.projects_backoffice
   SET field_app = 'NUEVA', work_weekdays = coalesce(work_weekdays, '{1,2,3,4,5}'), daily_work_minutes = coalesce(daily_work_minutes, 576)
 WHERE id = 'f0f00000-0000-4000-8000-000000000004' AND field_app IS NULL;

-- Los 5 días laborables (lun–vie) anteriores a hoy: n = 1 el más reciente
CREATE TEMP TABLE rd_dias ON COMMIT DROP AS
SELECT row_number() OVER (ORDER BY d DESC) AS n, d::date AS dia
  FROM generate_series(current_date - 10, current_date - 1, interval '1 day') d
 WHERE extract(isodow FROM d) < 6
 ORDER BY d DESC LIMIT 5;

-- 2) Segundo equipo, movilizado en d2
INSERT INTO public.project_teams (id, project_id, name, sort_order, is_active, mobilized_on)
SELECT '1d000000-0000-4000-8000-0000000000b1', 'f0f00000-0000-4000-8000-000000000004', 'Equipo demo B', 2, true, (SELECT dia FROM rd_dias WHERE n = 2)
ON CONFLICT DO NOTHING;

-- 3) Reportes del equipo demo: d5 cerrado, d4 abierto, d2 incompleto
INSERT INTO public.daily_reports (id, project_id, team_id, report_date, flow, status, planned_minutes, technician_count,
                                  is_non_working_day, opened_by, opened_at, closed_at)
SELECT x.id, p.id, 'd0d00000-0000-4000-8000-000000000002', d.dia, 'MANTENIMIENTO', x.status, 576, x.techs, false,
       '00000000-0000-4000-8000-0000000000a2',
       (d.dia + time '07:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'),
       CASE WHEN x.status = 'OPEN' THEN NULL ELSE (d.dia + time '17:30') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City') END
  FROM (VALUES ('1d000000-0000-4000-8000-000000000005'::uuid, 5, 'CLOSED', 2),
               ('1d000000-0000-4000-8000-000000000004'::uuid, 4, 'OPEN', 2),
               ('1d000000-0000-4000-8000-000000000002'::uuid, 2, 'INCOMPLETE', 1)) AS x(id, n, status, techs)
  JOIN rd_dias d ON d.n = x.n
  JOIN public.projects_backoffice p ON p.id = 'f0f00000-0000-4000-8000-000000000004'
ON CONFLICT DO NOTHING;

-- Lo demás cuelga del reporte cerrado (solo si esta corrida o una anterior lo dejó con ese id)
INSERT INTO public.daily_report_crew (report_id, collaborator_id, day_role, is_leader, name_snapshot, position_snapshot)
SELECT r.id, '00000000-0000-4000-8000-0000000000a2', 'PRINCIPAL', true, 'Técnico Demo Dos (ficticio)', 'Técnico líder'
  FROM public.daily_reports r WHERE r.id = '1d000000-0000-4000-8000-000000000005'
ON CONFLICT DO NOTHING;

INSERT INTO public.daily_report_segments (report_id, seq, pdf_row, kind, standby_reason, started_at, ended_at, minutes, bucket)
SELECT r.id, x.seq, x.seq, x.kind, x.reason,
       (r.report_date + x.t0) AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'),
       (r.report_date + x.t1) AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'), x.minutes, x.bucket
  FROM public.daily_reports r
  JOIN public.projects_backoffice p ON p.id = r.project_id
  CROSS JOIN (VALUES (1, 'TRASLADO', NULL,    time '07:00', time '08:00',  60, 'ORDINARIA'),
                     (2, 'TRABAJO',  NULL,    time '08:00', time '14:00', 360, 'ORDINARIA'),
                     (3, 'COMIDA',   NULL,    time '14:00', time '15:00',  60, 'NO_COMPUTABLE'),
                     (4, 'STANDBY',  'CLIMA', time '15:00', time '15:30',  30, 'ORDINARIA'),
                     (5, 'TRABAJO',  NULL,    time '15:30', time '17:30', 120, 'HORAS_EXTRAS')) AS x(seq, kind, reason, t0, t1, minutes, bucket)
 WHERE r.id = '1d000000-0000-4000-8000-000000000005'
ON CONFLICT DO NOTHING;

INSERT INTO public.daily_report_time_totals (report_id, base_minutes, travel_minutes, work_minutes, standby_minutes, overtime_minutes,
                                             offworkday_standby_minutes, non_computable_minutes, total_minutes, start_at, ordinary_end_at, end_at)
SELECT r.id, 576, 60, 360, 30, 120, 0, 60, 570,
       (r.report_date + time '07:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'),
       (r.report_date + time '16:36') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'),
       (r.report_date + time '17:30') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City')
  FROM public.daily_reports r
  JOIN public.projects_backoffice p ON p.id = r.project_id
 WHERE r.id = '1d000000-0000-4000-8000-000000000005'
ON CONFLICT DO NOTHING;

INSERT INTO public.photos (id, context, project_id, report_id, photo_kind, taken_by, taken_by_role, captured_at, capture_elapsed_ms,
                           storage_path, sha256, width_px, height_px, size_bytes, watermark_applied, watermark_text)
SELECT x.id, 'DAILY_REPORT', r.project_id, r.id, 'HITO', '00000000-0000-4000-8000-0000000000a2', 'PRINCIPAL',
       (r.report_date + x.t) AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'), 1000,
       'ficticio/reportes-diarios/' || x.id || '.jpg', repeat(x.hex, 64), 1280, 960, 120000, true, 'FICTICIO'
  FROM public.daily_reports r
  JOIN public.projects_backoffice p ON p.id = r.project_id
  CROSS JOIN (VALUES ('1d000000-0000-4000-8000-0000000000f1'::uuid, time '07:40', 'a'),
                     ('1d000000-0000-4000-8000-0000000000f2'::uuid, time '17:20', 'b')) AS x(id, t, hex)
 WHERE r.id = '1d000000-0000-4000-8000-000000000005'
ON CONFLICT DO NOTHING;

INSERT INTO public.daily_report_milestones (id, report_id, seq, milestone, photo_id, occurred_at, recorded_by, counts_for_hours)
SELECT x.id, r.id, x.seq, x.milestone, x.photo,
       (r.report_date + x.t) AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'), '00000000-0000-4000-8000-0000000000a2', true
  FROM public.daily_reports r
  JOIN public.projects_backoffice p ON p.id = r.project_id
  CROSS JOIN (VALUES ('1d000000-0000-4000-8000-0000000000e1'::uuid, 1, 'LLEGADA_PARQUE', '1d000000-0000-4000-8000-0000000000f1'::uuid, time '07:40'),
                     ('1d000000-0000-4000-8000-0000000000e2'::uuid, 2, 'SALIDA_PARQUE',  '1d000000-0000-4000-8000-0000000000f2'::uuid, time '17:20')) AS x(id, seq, milestone, photo, t)
 WHERE r.id = '1d000000-0000-4000-8000-000000000005'
ON CONFLICT DO NOTHING;

DO $$ BEGIN
  ASSERT (SELECT field_app FROM public.projects_backoffice WHERE id = 'f0f00000-0000-4000-8000-000000000004') IS NOT NULL,
         'reportes diarios: PE-0004-26 quedó sin app de campo';
  ASSERT (SELECT count(*) FROM public.daily_reports WHERE id::text LIKE '1d000000-0000-4000-8000-00000000000_') = 3,
         'reportes diarios: no quedaron los 3 partes (¿ya había partes del equipo demo en esos días?)';
  ASSERT (SELECT count(*) FROM public.daily_report_milestones WHERE report_id = '1d000000-0000-4000-8000-000000000005') = 2,
         'reportes diarios: faltan los hitos del parte cerrado';
END $$;

COMMIT;
