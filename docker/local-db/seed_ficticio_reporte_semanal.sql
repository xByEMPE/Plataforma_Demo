-- seed_ficticio_reporte_semanal.sql — DATOS FICTICIOS para ver el reporte semanal del planner en Docker (avances-norm-db).
-- NUNCA en Supabase nube. Va después de seed_ficticio_reportes_diarios.sql (PE-0004-26 con app de campo, equipo demo
-- d0d00000-…-0002, técnico ficticio …a2, cuenta planner_mtto@vindgroup.test). Ids propios con el prefijo 1e000000-…;
-- fechas relativas al lunes de la semana en curso (L0). Se corre como postgres.
-- Deja en PE-0004-26, para el equipo demo, una semana en cada estado:
--   L0−21  «Lista para firma»: el proyecto se adelanta a ese lunes y el equipo se moviliza ese viernes; un solo diario
--          (viernes), cerrado y firmado por el técnico líder. Sin firma del cliente.
--   L0−14  «Firmada»: diarios de lunes a viernes cerrados y firmados, y la firma del cliente en weekly_report_signoffs.
--          Se inserta directo como postgres porque la pantalla donde firma el cliente todavía no existe.
--   L0−7   «Faltan diarios»: lo que dejó seed_ficticio_reportes_diarios.sql (días sin reporte, uno abierto, sin firmas).
--   L0     «En curso», con una nota semanal del equipo demo escrita por la planner de mantenimiento.
-- Para volver a probar «Reabrir semana» basta correr de nuevo este archivo: repone la firma del cliente.
-- Idempotente (ON CONFLICT DO NOTHING / WHERE NOT EXISTS).
--
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_reporte_semanal.sql

BEGIN;

DO $$ BEGIN
  ASSERT (SELECT field_app FROM public.projects_backoffice WHERE id = 'f0f00000-0000-4000-8000-000000000004') IS NOT NULL,
         'semanal: PE-0004-26 no tiene app de campo (corre antes seed_ficticio_reportes_diarios.sql)';
  ASSERT EXISTS (SELECT 1 FROM auth.users u JOIN public.staff_members s ON s.user_id = u.id WHERE u.email = 'planner_mtto@vindgroup.test'),
         'semanal: falta la cuenta planner_mtto@vindgroup.test (seed_ficticio_portal.sql seccion=4)';
END $$;

CREATE TEMP TABLE sw ON COMMIT DROP AS SELECT date_trunc('week', current_date)::date AS l0;

-- El proyecto empieza tres semanas antes y el equipo demo se moviliza el viernes de esa semana
UPDATE public.projects_backoffice p SET start_date = least(p.start_date, sw.l0 - 21)
  FROM sw WHERE p.id = 'f0f00000-0000-4000-8000-000000000004';
UPDATE public.project_teams t SET mobilized_on = least(coalesce(t.mobilized_on, sw.l0 - 17), sw.l0 - 17)
  FROM sw WHERE t.id = 'd0d00000-0000-4000-8000-000000000002';

-- Diarios cerrados: el viernes de L0−21 y de lunes a viernes de L0−14 (los que ya existan en esas fechas se respetan)
INSERT INTO public.daily_reports (id, project_id, team_id, report_date, flow, status, planned_minutes, technician_count,
                                  is_non_working_day, opened_by, opened_at, closed_at)
SELECT ('1e000000-0000-4000-8000-0000000000' || lpad(x.n::text, 2, '0'))::uuid, p.id, 'd0d00000-0000-4000-8000-000000000002',
       sw.l0 + x.d, 'MANTENIMIENTO', 'CLOSED', 576, 1, false, '00000000-0000-4000-8000-0000000000a2',
       (sw.l0 + x.d + time '07:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'),
       (sw.l0 + x.d + time '17:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City')
  FROM sw, (VALUES (1, -17), (2, -14), (3, -13), (4, -12), (5, -11), (6, -10)) AS x(n, d),
       public.projects_backoffice p
 WHERE p.id = 'f0f00000-0000-4000-8000-000000000004'
ON CONFLICT DO NOTHING;

-- Todo diario cerrado del equipo demo en esas dos semanas: cuadrilla, totales y firma del técnico líder
CREATE TEMP TABLE sw_rep ON COMMIT DROP AS
SELECT r.id, r.report_date, coalesce(p.time_zone, 'America/Mexico_City') AS tz
  FROM public.daily_reports r JOIN public.projects_backoffice p ON p.id = r.project_id, sw
 WHERE r.team_id = 'd0d00000-0000-4000-8000-000000000002' AND r.status = 'CLOSED'
   AND r.report_date BETWEEN sw.l0 - 21 AND sw.l0 - 8;

INSERT INTO public.daily_report_crew (report_id, collaborator_id, day_role, is_leader, name_snapshot, position_snapshot)
SELECT id, '00000000-0000-4000-8000-0000000000a2', 'PRINCIPAL', true, 'Técnico Demo Dos (ficticio)', 'Técnico líder' FROM sw_rep
ON CONFLICT DO NOTHING;

INSERT INTO public.daily_report_time_totals (report_id, base_minutes, travel_minutes, work_minutes, standby_minutes, overtime_minutes,
                                             offworkday_standby_minutes, non_computable_minutes, total_minutes, start_at, ordinary_end_at, end_at)
SELECT id, 576, 60, 480, 0, 0, 0, 60, 540,
       (report_date + time '07:00') AT TIME ZONE tz, (report_date + time '16:36') AT TIME ZONE tz, (report_date + time '17:00') AT TIME ZONE tz
  FROM sw_rep
ON CONFLICT DO NOTHING;

INSERT INTO public.report_signatures (report_id, signer_role, signer_name, signature_sha256, signature_path, signed_at, unsynced_items_count)
SELECT id, 'TECNICO_LIDER', 'Técnico Demo Dos (ficticio)', repeat('c', 64), 'ficticio/firmas/' || id || '.png',
       (report_date + time '17:05') AT TIME ZONE tz, 0
  FROM sw_rep
ON CONFLICT DO NOTHING;

-- Firma del cliente de la semana L0−14
INSERT INTO public.weekly_report_signoffs (project_id, week_start, signer_name, signed_by, signature_file_id, signed_at)
SELECT 'f0f00000-0000-4000-8000-000000000004', sw.l0 - 14, 'Cliente Demo (ficticio)', NULL, NULL, (sw.l0 - 6 + time '10:00') AT TIME ZONE 'America/Mexico_City'
  FROM sw
ON CONFLICT DO NOTHING;

-- Nota semanal del equipo demo en la semana en curso
INSERT INTO public.team_weekly_notes (team_id, week_start, note, stops_work, written_by, written_at)
SELECT 'd0d00000-0000-4000-8000-000000000002', sw.l0, 'Semana con viento alto: se priorizan trabajos en nacelle.', false, u.id, now()
  FROM sw, auth.users u
 WHERE u.email = 'planner_mtto@vindgroup.test'
ON CONFLICT DO NOTHING;

DO $$
DECLARE l0 date := date_trunc('week', current_date)::date;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.weekly_report_signoffs WHERE project_id = 'f0f00000-0000-4000-8000-000000000004' AND week_start = l0 - 14),
         'semanal: la semana L0−14 no quedó firmada';
  ASSERT (SELECT count(*) FROM public.daily_reports r
           WHERE r.team_id = 'd0d00000-0000-4000-8000-000000000002' AND r.report_date BETWEEN l0 - 14 AND l0 - 10 AND r.status = 'CLOSED'
             AND EXISTS (SELECT 1 FROM public.report_signatures s WHERE s.report_id = r.id)) = 5,
         'semanal: la semana L0−14 no tiene sus 5 diarios cerrados y firmados';
  ASSERT EXISTS (SELECT 1 FROM public.daily_reports r JOIN public.report_signatures s ON s.report_id = r.id
                  WHERE r.team_id = 'd0d00000-0000-4000-8000-000000000002' AND r.report_date = l0 - 17),
         'semanal: falta el diario firmado de la semana L0−21';
END $$;

COMMIT;
