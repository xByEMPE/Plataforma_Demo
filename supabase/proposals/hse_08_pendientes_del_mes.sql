-- hse_08_pendientes_del_mes.sql  (propuesta; solo Docker, avances-norm-db)
-- Etapa 1b de correcciones del portal (spec docs/superpowers/specs/2026-12-21-portal-correcciones-etapa1b-design.md):
-- el panel HSE de Mi panel muestra los formatos que faltan en el mes, por proyecto, equipo y día.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- private.hse_daily_expectations(p_from, p_to) RETURNS TABLE (project_id, team_id, report_date, turbine_id, template_code,
--   delivered, not_applicable). Los CTE dias/torres/esperadas/entregas de private.kpi_seg_06 (con access_method_code, como
--   quedó tras ops_04) parametrizados por rango [p_from, p_to] (ambos incluidos). Una fila por formato esperado:
--     delivered      = la misma condición del numerador de kpi_seg_06 (entrega a tiempo, o PT semanal vigente).
--     submitted      = hay una entrega ENTREGADA no anulada (y no «no aplica»), a tiempo o tarde, con el mismo cruce
--                      (código/equipo/día/torre, y PT semanal vigente). Es lo que usa el panel: lo tardío ya no falta.
--     not_applicable = hay una entrega «no aplica» (kpi_seg_06 descarta esas filas).
--   Para un mes entero: count(*) FILTER (WHERE delivered AND NOT not_applicable) = sum(numerator) y
--   count(*) FILTER (WHERE NOT not_applicable) = sum(denominator) de kpi_seg_06 (prueba 80, T1). kpi_seg_06 no se toca.
--   Sin acceso para PUBLIC/anon/authenticated (como kpi_seg_06).
--
-- public.hse_pending_month(p_month DEFAULT mes en curso) RETURNS TABLE (project_id, project_code, project_name, team_name,
--   template_code, kind, report_date, turbine_name), SECURITY DEFINER; exige hse:read (si no, 42501).
--   «Hoy» es la fecha local de cada proyecto: (now() AT TIME ZONE projects_backoffice.time_zone)::date (la base corre en UTC;
--   desde las 18:00 de Ciudad de México current_date ya es mañana y los formatos de hoy saldrían antes de su plazo de 20:00).
--   Rango: día 1 del mes de p_month hasta least(fin de mes, ayer local del proyecto); rango vacío (hoy local es día 1, o un mes
--   futuro) → 0 filas de ese proyecto. Límite conocido: el mes por omisión es el de la base (UTC); el front llama sin argumento,
--   así que en la noche del último día del mes (local) el panel ya muestra el mes siguiente (vacío) hasta la medianoche local.
--   kind 'diario' / 'torre': filas de hse_daily_expectations con NOT submitted AND NOT not_applicable (una entrega tardía
--     no falta, aunque para el KPI no cuente como entregada).
--   kind 'mensual': por equipo activo, cada plantilla MONTHLY activa (por código) cuyo plazo ya pasó
--     (día 1 del mes + due_day - 1 < hoy local; en el mes en curso equivale a due_day < día de hoy) y sin entrega
--     ENTREGADA no anulada del equipo con period = día 1 del mes. report_date y turbine_name van en NULL.
--   Solo proyectos en_ejecucion.
-- Idempotente: DROP FUNCTION IF EXISTS de hse_daily_expectations (cambió su tipo de retorno al agregar submitted) y
-- CREATE OR REPLACE de ambas.
--
-- Pruebas: docker/local-db/tests/80_hse_08_pendientes_del_mes.sql

BEGIN;

DROP FUNCTION IF EXISTS private.hse_daily_expectations(date, date);

CREATE OR REPLACE FUNCTION private.hse_daily_expectations(p_from date, p_to date)
RETURNS TABLE (project_id uuid, team_id uuid, report_date date, turbine_id uuid, template_code text,
               delivered boolean, submitted boolean, not_applicable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  WITH dias AS (  -- días trabajados: laborables y con al menos un tramo de TRABAJO
    SELECT r.id AS report_id, r.project_id, r.team_id, r.report_date
      FROM public.daily_reports r
     WHERE r.report_date >= p_from AND r.report_date <= p_to AND NOT r.is_non_working_day
       AND EXISTS (SELECT 1 FROM public.daily_report_segments_effective s WHERE s.report_id = r.id AND s.kind = 'TRABAJO')
  ),
  torres AS (     -- WTG trabajadas cada día
    SELECT DISTINCT d.project_id, d.team_id, d.report_date, s.turbine_id
      FROM dias d JOIN public.daily_report_segments_effective s ON s.report_id = d.report_id
     WHERE s.kind = 'TRABAJO' AND s.turbine_id IS NOT NULL
  ),
  esperadas AS (
    SELECT d.project_id, d.team_id, d.report_date, c.code, NULL::uuid AS turbine_id
      FROM dias d CROSS JOIN (VALUES ('SIGNOS_VITALES'), ('PLATICA'), ('PT'), ('JSA_AST')) AS c(code)
    UNION ALL
    SELECT t.project_id, t.team_id, t.report_date, 'LOTO', t.turbine_id FROM torres t
    UNION ALL
    SELECT t.project_id, t.team_id, t.report_date, 'CABECERA', t.turbine_id
      FROM torres t JOIN public.projects_backoffice p ON p.id = t.project_id
     WHERE lower(btrim(p.access_method_code)) = 'cuerdas'
  ),
  entregas AS (   -- entregas vigentes de formatos diarios y por torre (desde una semana antes, por el PT semanal)
    SELECT s.team_id, s.report_date, s.turbine_id, s.not_applicable, s.is_late, s.coverage, s.valid_until, f.code
      FROM public.hse_submissions s JOIN public.hse_form_templates f ON f.id = s.template_id
     WHERE f.frequency IN ('DAILY', 'PER_TOWER') AND s.status = 'ENTREGADA' AND NOT s.voided
       AND s.report_date >= p_from - 7 AND s.report_date <= p_to
  )
  SELECT e.project_id, e.team_id, e.report_date, e.turbine_id, e.code,
         EXISTS (SELECT 1 FROM entregas g
                  WHERE g.code = e.code AND g.team_id = e.team_id AND g.report_date = e.report_date
                    AND g.turbine_id IS NOT DISTINCT FROM e.turbine_id AND NOT g.is_late AND NOT g.not_applicable)
         OR (e.code = 'PT' AND EXISTS (SELECT 1 FROM entregas g
                                        WHERE g.code = 'PT' AND g.team_id = e.team_id AND g.coverage = 'SEMANAL'
                                          AND g.report_date < e.report_date AND g.valid_until >= e.report_date)),
         EXISTS (SELECT 1 FROM entregas g     -- entregada (a tiempo o tarde)
                  WHERE g.code = e.code AND g.team_id = e.team_id AND g.report_date = e.report_date
                    AND g.turbine_id IS NOT DISTINCT FROM e.turbine_id AND NOT g.not_applicable)
         OR (e.code = 'PT' AND EXISTS (SELECT 1 FROM entregas g
                                        WHERE g.code = 'PT' AND g.team_id = e.team_id AND g.coverage = 'SEMANAL'
                                          AND g.report_date < e.report_date AND g.valid_until >= e.report_date)),
         EXISTS (SELECT 1 FROM entregas g     -- «no aplica»
                  WHERE g.code = e.code AND g.team_id = e.team_id AND g.report_date = e.report_date
                    AND g.turbine_id IS NOT DISTINCT FROM e.turbine_id AND g.not_applicable)
    FROM esperadas e;
$$;

REVOKE ALL ON FUNCTION private.hse_daily_expectations(date, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.hse_pending_month(p_month date DEFAULT date_trunc('month', current_date)::date)
RETURNS TABLE (project_id uuid, project_code text, project_name text, team_name text, template_code text,
               kind text, report_date date, turbine_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
#variable_conflict use_column
DECLARE
  v_from date := date_trunc('month', p_month)::date;
  -- Tope amplio del rango: ninguna zona va más de un día por delante de UTC, así que «ayer» local <= current_date. El tope
  -- real (ayer en la fecha local de cada proyecto) se aplica por proyecto abajo.
  v_to date := least((date_trunc('month', p_month) + interval '1 month')::date - 1, current_date);
BEGIN
  IF NOT (SELECT private.has_permission('hse', 'read')) THEN
    RAISE EXCEPTION 'Sin permiso para ver los pendientes HSE' USING ERRCODE = '42501';
  END IF;

  IF v_from IS NULL OR v_to < v_from THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH proyectos AS (   -- hoy = fecha local del proyecto (la base corre en UTC; el plazo de 20:00 es hora local)
    SELECT p.id, p.code, p.name, (now() AT TIME ZONE p.time_zone)::date AS hoy
      FROM public.projects_backoffice p WHERE p.status = 'en_ejecucion'
  ),
  diarios AS (
    SELECT e.project_id, e.team_id, e.template_code,
           CASE WHEN e.turbine_id IS NULL THEN 'diario' ELSE 'torre' END AS kind, e.report_date, e.turbine_id
      FROM private.hse_daily_expectations(v_from, v_to) e
      JOIN proyectos p ON p.id = e.project_id
     WHERE NOT e.submitted AND NOT e.not_applicable
       AND e.report_date < p.hoy   -- hasta ayer en la fecha local del proyecto
  ),
  plantillas_mensuales AS (   -- una por código (la versión más alta si hubiera varias activas)
    SELECT DISTINCT ON (f.code) f.code, f.due_day
      FROM public.hse_form_templates f
     WHERE f.frequency = 'MONTHLY' AND f.active
     ORDER BY f.code, f.version DESC
  ),
  mensuales AS (
    SELECT t.project_id, t.id AS team_id, m.code AS template_code, 'mensual' AS kind, NULL::date AS report_date,
           NULL::uuid AS turbine_id
      FROM public.project_teams t JOIN proyectos p ON p.id = t.project_id
      CROSS JOIN plantillas_mensuales m
     WHERE t.is_active
       AND v_from + (m.due_day - 1) < p.hoy   -- plazo vencido en la fecha local del proyecto
       AND NOT EXISTS (SELECT 1 FROM public.hse_submissions s JOIN public.hse_form_templates g ON g.id = s.template_id
                        WHERE g.code = m.code AND s.team_id = t.id AND s.period = v_from
                          AND s.status = 'ENTREGADA' AND NOT s.voided)
  ),
  pendientes AS (
    SELECT * FROM diarios UNION ALL SELECT * FROM mensuales
  )
  SELECT p.id, p.code, p.name, t.name, x.template_code, x.kind, x.report_date, w.name
    FROM pendientes x
    JOIN proyectos p ON p.id = x.project_id
    JOIN public.project_teams t ON t.id = x.team_id
    LEFT JOIN public.wind_turbines w ON w.id = x.turbine_id
   ORDER BY p.code, t.name, t.id, x.report_date NULLS LAST, x.kind, x.template_code, w.name;
END
$$;

REVOKE ALL ON FUNCTION public.hse_pending_month(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hse_pending_month(date) TO authenticated;

COMMIT;

-- Reversa (solo Docker):
--   DROP FUNCTION public.hse_pending_month(date);
--   DROP FUNCTION private.hse_daily_expectations(date, date);
