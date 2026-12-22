-- Pruebas de supabase/proposals/hse_08_pendientes_del_mes.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/hse_08_pendientes_del_mes.sql; sed '' docker/local-db/tests/80_hse_08_pendientes_del_mes.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/80_hse_08_pendientes_del_mes.sql
-- Cuentas del seed ficticio: hse@vindgroup.test (hse:read) y comercial@vindgroup.test (sin hse:read).
-- Datos propios (ids 80800000-…) en el equipo demo d0d00000-…-0001 de PE-0001-26, con el técnico ficticio …-0000000000a1.
--
-- Fechas (la prueba no depende del día ni de la hora en que corre). «Hoy» es la fecha LOCAL del proyecto
-- (now() AT TIME ZONE projects_backoffice.time_zone), no current_date (la base corre en UTC: desde las 18:00 de Ciudad de México
-- current_date ya es mañana):
--   hoy = fecha local de PE-0001-26; mes = date_trunc('month', hoy - 2); d1 = día 1 de ese mes, d2 = día 2. Si hoy es día 3 o
--   más, mes es el mes en curso (d1 y d2 ya pasaron); si hoy es día 1 o 2, mes es el anterior. Así d1 y d2 son siempre < hoy.
--   hse_pending_month se llama con p_month = mes (y, si mes es el mes en curso de la base, se compara con la llamada sin argumento).
--   Además hay un parte de HOY (fecha local) que nunca debe salir como pendiente (T3, contra la fecha local de cada proyecto).
-- T7: con una zona cuya fecha local difiere de la de UTC en este momento, «ayer» y el plazo mensual siguen la fecha local.
-- Partes con TRABAJO: d1 en la torre A; d2 en las torres B y C; hoy en la torre A.
-- Entregas: d1 PLATICA y PT (DIARIO) a tiempo; d2 SIGNOS_VITALES tarde (21:00 local, plazo 20:00): no falta para el panel
-- pero no cuenta como entregado para el KPI; d2 LOTO de la torre C como «no aplica»; EPP mensual del mes.
-- El día 1 del mes (rango vacío) no se puede simular sin mover el reloj: la guarda del rango vacío se cubre con el mes futuro (T4).

BEGIN;

SELECT set_config('t.hse', (SELECT id::text FROM auth.users WHERE email = 'hse@vindgroup.test'), true),
       set_config('t.com', (SELECT id::text FROM auth.users WHERE email = 'comercial@vindgroup.test'), true),
       set_config('t.p1', 'f0f00000-0000-4000-8000-000000000001', true),
       set_config('t.team', 'd0d00000-0000-4000-8000-000000000001', true),
       set_config('t.tec', '00000000-0000-4000-8000-0000000000a1', true),
       set_config('t.mes_actual', date_trunc('month', current_date)::date::text, true);
SELECT set_config('t.tec_user', (SELECT user_id::text FROM public.collaborators WHERE id = current_setting('t.tec')::uuid), true),
       set_config('t.tz', (SELECT coalesce(time_zone, 'America/Mexico_City') FROM public.projects_backoffice
                            WHERE id = current_setting('t.p1')::uuid), true);
SELECT set_config('t.hoy', (now() AT TIME ZONE current_setting('t.tz'))::date::text, true);
SELECT set_config('t.mes', date_trunc('month', current_setting('t.hoy')::date - 2)::date::text, true),
       set_config('t.d1', date_trunc('month', current_setting('t.hoy')::date - 2)::date::text, true),
       set_config('t.d2', (date_trunc('month', current_setting('t.hoy')::date - 2)::date + 1)::text, true),
       -- fecha local de cada proyecto (para T3), calculada como postgres
       set_config('t.hoy_por_proyecto', (SELECT jsonb_object_agg(p.id::text, (now() AT TIME ZONE p.time_zone)::date)::text
                                           FROM public.projects_backoffice p), true);
SELECT set_config('t.wa', (SELECT w.id::text FROM public.wind_turbines w JOIN public.projects_backoffice p ON p.wind_farm_id = w.farm_id
                            WHERE p.id = current_setting('t.p1')::uuid ORDER BY w.name, w.id OFFSET 0 LIMIT 1), true),
       set_config('t.wb', (SELECT w.id::text FROM public.wind_turbines w JOIN public.projects_backoffice p ON p.wind_farm_id = w.farm_id
                            WHERE p.id = current_setting('t.p1')::uuid ORDER BY w.name, w.id OFFSET 1 LIMIT 1), true),
       set_config('t.wc', (SELECT w.id::text FROM public.wind_turbines w JOIN public.projects_backoffice p ON p.wind_farm_id = w.farm_id
                            WHERE p.id = current_setting('t.p1')::uuid ORDER BY w.name, w.id OFFSET 2 LIMIT 1), true);
SELECT set_config('t.wa_name', (SELECT name FROM public.wind_turbines WHERE id = current_setting('t.wa')::uuid), true),
       set_config('t.wb_name', (SELECT name FROM public.wind_turbines WHERE id = current_setting('t.wb')::uuid), true);

DO $$ BEGIN
  ASSERT current_setting('t.hse') <> '' AND current_setting('t.com') <> '', 'datos: faltan hse@ o comercial@ (seed ficticio)';
  ASSERT current_setting('t.tec_user') <> '', 'datos: el técnico ficticio …a1 no existe o no tiene cuenta';
  ASSERT current_setting('t.wa') <> '' AND current_setting('t.wb') <> '' AND current_setting('t.wc') <> '',
         'datos: el parque de PE-0001-26 no tiene tres aerogeneradores';
  ASSERT (SELECT status FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid) = 'en_ejecucion',
         'datos: PE-0001-26 no está en_ejecucion';
  ASSERT (SELECT coalesce(lower(btrim(access_method_code)), '') FROM public.projects_backoffice
           WHERE id = current_setting('t.p1')::uuid) <> 'cuerdas',
         'datos: PE-0001-26 tiene método de acceso cuerdas (esperaría CABECERA)';
  ASSERT EXISTS (SELECT 1 FROM public.project_teams WHERE id = current_setting('t.team')::uuid
                    AND project_id = current_setting('t.p1')::uuid AND is_active),
         'datos: el equipo demo no es un equipo activo de PE-0001-26';
  ASSERT NOT EXISTS (SELECT 1 FROM public.daily_reports WHERE team_id = current_setting('t.team')::uuid
                        AND report_date IN (current_setting('t.d1')::date, current_setting('t.d2')::date, current_setting('t.hoy')::date)),
         'datos: el equipo demo ya tiene partes en d1, d2 u hoy';
  ASSERT NOT EXISTS (SELECT 1 FROM public.hse_submissions WHERE team_id = current_setting('t.team')::uuid
                        AND (report_date >= current_setting('t.mes')::date - 7 OR period >= current_setting('t.mes')::date)),
         'datos: el equipo demo ya tiene entregas HSE en el periodo de la prueba';
  ASSERT (SELECT count(*) FROM public.hse_form_templates
           WHERE active AND code IN ('SIGNOS_VITALES', 'PLATICA', 'PT', 'JSA_AST', 'LOTO', 'EPP')) = 6,
         'datos: faltan plantillas HSE activas (private.hse_seed_catalog)';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                  WHERE ur.user_id = current_setting('t.hse')::uuid AND rp.module_code = 'hse' AND rp.action = 'read'),
         'datos: hse@ no tiene hse:read';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                      WHERE ur.user_id = current_setting('t.com')::uuid AND rp.module_code = 'hse' AND rp.action = 'read'),
         'datos: comercial@ tiene hse:read';
  ASSERT current_setting('t.d2')::date < current_setting('t.hoy')::date, 'datos: d2 no es anterior a hoy (fecha local)';
END $$;

-- Datos propios ---------------------------------------------------------------------------------------------------------------
INSERT INTO public.daily_reports (id, project_id, team_id, report_date, flow, status, planned_minutes, technician_count,
                                  is_non_working_day, opened_by, opened_at)
SELECT x.id, current_setting('t.p1')::uuid, current_setting('t.team')::uuid, x.dia, 'REPARACION_PALAS', 'CLOSED', 480, 2, false,
       current_setting('t.tec')::uuid, (x.dia + time '07:00') AT TIME ZONE current_setting('t.tz')
  FROM (VALUES ('80800000-0000-4000-8000-000000000001'::uuid, current_setting('t.d1')::date),
               ('80800000-0000-4000-8000-000000000002'::uuid, current_setting('t.d2')::date),
               ('80800000-0000-4000-8000-000000000003'::uuid, current_setting('t.hoy')::date)) AS x(id, dia);

INSERT INTO public.daily_report_segments (report_id, seq, pdf_row, kind, turbine_id, started_at, ended_at, minutes, bucket)
SELECT x.rid, x.seq, x.seq, 'TRABAJO', x.wtg,
       (r.report_date + x.desde) AT TIME ZONE current_setting('t.tz'),
       (r.report_date + x.desde + interval '2 hours') AT TIME ZONE current_setting('t.tz'), 120, 'ORDINARIA'
  FROM (VALUES ('80800000-0000-4000-8000-000000000001'::uuid, 1::smallint, current_setting('t.wa')::uuid, time '08:00'),
               ('80800000-0000-4000-8000-000000000002'::uuid, 1::smallint, current_setting('t.wb')::uuid, time '08:00'),
               ('80800000-0000-4000-8000-000000000002'::uuid, 2::smallint, current_setting('t.wc')::uuid, time '11:00'),
               ('80800000-0000-4000-8000-000000000003'::uuid, 1::smallint, current_setting('t.wa')::uuid, time '08:00')) AS x(rid, seq, wtg, desde)
  JOIN public.daily_reports r ON r.id = x.rid;

INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, collaborator_id, report_date, turbine_id, period,
                                    not_applicable, coverage, submitted_by, signer_name, captured_at, capture_elapsed_ms,
                                    capture_boot_count)
SELECT x.id, f.id, current_setting('t.p1')::uuid, current_setting('t.team')::uuid, x.colab, x.dia, x.wtg, x.periodo, x.na, x.cobertura,
       current_setting('t.tec_user')::uuid, 'Técnico Demo Uno (ficticio)',
       (coalesce(x.dia, current_setting('t.d1')::date) + x.hora) AT TIME ZONE current_setting('t.tz'), 1000, 1
  FROM (VALUES ('80800000-0000-4000-8000-0000000000b1'::uuid, 'PLATICA', current_setting('t.d1')::date, NULL::uuid, NULL::date, false, NULL::text, NULL::uuid, time '09:00'),
               ('80800000-0000-4000-8000-0000000000b2'::uuid, 'PT',      current_setting('t.d1')::date, NULL, NULL, false, 'DIARIO', NULL, time '09:00'),
               ('80800000-0000-4000-8000-0000000000b3'::uuid, 'LOTO',    current_setting('t.d2')::date, current_setting('t.wc')::uuid, NULL, true, NULL, NULL, time '09:00'),
               ('80800000-0000-4000-8000-0000000000b4'::uuid, 'EPP',     NULL, NULL, current_setting('t.mes')::date, false, NULL,
                current_setting('t.tec')::uuid, time '09:00'),
               -- tardía: SIGNOS_VITALES de d2 capturado a las 21:00 (plazo 20:00 en la zona del proyecto)
               ('80800000-0000-4000-8000-0000000000b5'::uuid, 'SIGNOS_VITALES', current_setting('t.d2')::date, NULL, NULL, false, NULL, NULL, time '21:00')
       ) AS x(id, code, dia, wtg, periodo, na, cobertura, colab, hora)
  JOIN public.hse_form_templates f ON f.code = x.code AND f.active;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.hse_submissions WHERE id::text LIKE '80800000-%' AND status = 'ENTREGADA' AND NOT is_late) = 4,
         'datos: las 4 entregas a tiempo de la prueba no quedaron ENTREGADA y a tiempo';
  ASSERT (SELECT status = 'ENTREGADA' AND is_late AND NOT voided FROM public.hse_submissions
           WHERE id = '80800000-0000-4000-8000-0000000000b5'::uuid),
         'datos: la entrega tardía de SIGNOS_VITALES no quedó ENTREGADA y tardía';
END $$;

-- T1 consistencia con private.kpi_seg_06 (mes de la prueba y mes en curso, por proyecto) ---------------------------------------
DO $$
DECLARE m date; dif bigint; n_esp bigint; n_ent bigint; n_na bigint; n_sub bigint; n_tarde bigint;
BEGIN
  FOREACH m IN ARRAY ARRAY[current_setting('t.mes')::date, current_setting('t.mes_actual')::date] LOOP
    SELECT count(*) INTO dif
      FROM (SELECT e.project_id, count(*) FILTER (WHERE e.delivered AND NOT e.not_applicable)::numeric AS num,
                   count(*) FILTER (WHERE NOT e.not_applicable)::numeric AS den
              FROM private.hse_daily_expectations(m, (m + interval '1 month')::date - 1) e GROUP BY e.project_id) a
      FULL JOIN (SELECT k.project_id, sum(k.numerator) AS num, sum(k.denominator) AS den
                   FROM private.kpi_seg_06(m) k GROUP BY k.project_id) b ON b.project_id = a.project_id
     WHERE a.num IS DISTINCT FROM b.num OR a.den IS DISTINCT FROM b.den;
    ASSERT dif = 0, format('T1 hse_daily_expectations difiere de kpi_seg_06 en %s proyecto(s) del mes %s', dif, m);
  END LOOP;
  -- el equipo demo en d1-d2: 11 esperadas (d1: 4 diarios + LOTO A; d2: 4 diarios + LOTO B y C), 1 «no aplica»,
  -- 2 entregadas a tiempo (delivered, KPI) y 3 entregadas en total (submitted: + SIGNOS_VITALES tardío de d2)
  SELECT count(*), count(*) FILTER (WHERE delivered AND NOT not_applicable), count(*) FILTER (WHERE not_applicable),
         count(*) FILTER (WHERE submitted AND NOT not_applicable),
         count(*) FILTER (WHERE submitted AND NOT delivered AND template_code = 'SIGNOS_VITALES'
                            AND report_date = current_setting('t.d2')::date)
    INTO n_esp, n_ent, n_na, n_sub, n_tarde
    FROM private.hse_daily_expectations(current_setting('t.d1')::date, current_setting('t.d2')::date)
   WHERE team_id = current_setting('t.team')::uuid;
  ASSERT n_esp = 11, format('T1 esperadas del equipo en d1-d2: %s (debían ser 11)', n_esp);
  ASSERT n_ent = 2, format('T1 entregadas a tiempo del equipo en d1-d2: %s (debían ser 2)', n_ent);
  ASSERT n_na = 1, format('T1 «no aplica» del equipo en d1-d2: %s (debía ser 1)', n_na);
  ASSERT n_sub = 3, format('T1 entregadas (a tiempo o tarde) del equipo en d1-d2: %s (debían ser 3)', n_sub);
  ASSERT n_tarde = 1, 'T1 el SIGNOS_VITALES tardío de d2 no quedó submitted y no delivered';
END $$;

-- T2 hse@: pendientes del mes de PE-0001-26 ----------------------------------------------------------------------------------
-- mensuales esperados (calculados como postgres): plantillas MONTHLY activas cuyo plazo (día due_day) ya pasó en la fecha local
-- del proyecto, menos EPP (entregado)
SELECT set_config('t.want_m', (SELECT coalesce(array_agg(f.code ORDER BY f.code), '{}')::text FROM public.hse_form_templates f
                                WHERE f.frequency = 'MONTHLY' AND f.active AND f.code <> 'EPP'
                                  AND current_setting('t.mes')::date + (f.due_day - 1) < current_setting('t.hoy')::date), true);
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.hse'), 'email', 'hse@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  d1 text := current_setting('t.d1');
  d2 text := current_setting('t.d2');
  got text[]; want text[]; got_m text[]; want_m text[]; n_total bigint; n_default bigint; malos bigint;
BEGIN
  SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO got
    FROM (SELECT h.kind || '|' || h.report_date || '|' || h.template_code || '|' || coalesce(h.turbine_name, '') AS x
            FROM public.hse_pending_month(current_setting('t.mes')::date) h
           WHERE h.project_id = current_setting('t.p1')::uuid AND h.kind IN ('diario', 'torre')) s;
  SELECT array_agg(x ORDER BY x) INTO want
    FROM unnest(ARRAY['diario|' || d1 || '|SIGNOS_VITALES|', 'diario|' || d1 || '|JSA_AST|',
                      'diario|' || d2 || '|PLATICA|',  -- SIGNOS_VITALES de d2 se entregó tarde: ya no falta
                      'diario|' || d2 || '|PT|',             'diario|' || d2 || '|JSA_AST|',
                      'torre|' || d1 || '|LOTO|' || current_setting('t.wa_name'),
                      'torre|' || d2 || '|LOTO|' || current_setting('t.wb_name')]) AS x;
  ASSERT got = want, format('T2 diarios/torre de PE-0001-26: %s (esperados %s)', got, want);

  -- mensuales: plantillas MONTHLY activas cuyo plazo (día due_day) ya pasó, menos EPP (entregado)
  SELECT coalesce(array_agg(h.template_code ORDER BY h.template_code), '{}') INTO got_m
    FROM public.hse_pending_month(current_setting('t.mes')::date) h
   WHERE h.project_id = current_setting('t.p1')::uuid AND h.kind = 'mensual';
  want_m := current_setting('t.want_m')::text[];
  ASSERT got_m = want_m, format('T2 mensuales de PE-0001-26: %s (esperados %s)', got_m, want_m);

  SELECT count(*) INTO malos FROM public.hse_pending_month(current_setting('t.mes')::date) h
   WHERE h.project_id = current_setting('t.p1')::uuid
     AND (h.project_code <> 'PE-0001-26' OR h.project_name IS NULL OR h.team_name <> 'Equipo demo'
          OR (h.kind = 'mensual' AND (h.report_date IS NOT NULL OR h.turbine_name IS NOT NULL))
          OR (h.kind = 'diario' AND (h.report_date IS NULL OR h.turbine_name IS NOT NULL))
          OR (h.kind = 'torre' AND (h.report_date IS NULL OR h.turbine_name IS NULL)));
  ASSERT malos = 0, format('T2 %s fila(s) con columnas incoherentes', malos);

  SELECT count(*) INTO malos FROM public.hse_pending_month(current_setting('t.mes')::date) h
    JOIN public.projects_backoffice p ON p.id = h.project_id WHERE p.status IS DISTINCT FROM 'en_ejecucion';
  ASSERT malos = 0, format('T2 %s fila(s) de proyectos que no están en_ejecucion', malos);

  IF current_setting('t.mes') = current_setting('t.mes_actual') THEN
    SELECT count(*) INTO n_total FROM public.hse_pending_month(current_setting('t.mes')::date);
    SELECT count(*) INTO n_default FROM public.hse_pending_month();
    ASSERT n_total = n_default, format('T2 sin argumento da %s filas y con el mes en curso %s', n_default, n_total);
  END IF;
END $$;
RESET ROLE;

-- T3 hse@: nunca fechas de hoy o futuras en la fecha LOCAL de cada proyecto (hay un parte de hoy con TRABAJO y sin entregas) ----
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.hse'), 'email', 'hse@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE n bigint; hoy jsonb := current_setting('t.hoy_por_proyecto')::jsonb;
BEGIN
  SELECT count(*) INTO n FROM public.hse_pending_month() h
   WHERE h.report_date >= (hoy ->> h.project_id::text)::date;
  ASSERT n = 0, format('T3 hse_pending_month() trae %s fila(s) con fecha de hoy o futura (local)', n);
  SELECT count(*) INTO n FROM public.hse_pending_month(current_setting('t.mes')::date) h
   WHERE h.report_date >= (hoy ->> h.project_id::text)::date;
  ASSERT n = 0, format('T3 hse_pending_month(mes) trae %s fila(s) con fecha de hoy o futura (local)', n);
  SELECT count(*) INTO n FROM public.hse_pending_month(current_setting('t.mes')::date) h
   WHERE h.project_id = current_setting('t.p1')::uuid AND h.report_date = current_setting('t.hoy')::date;
  ASSERT n = 0, format('T3 el parte de hoy (fecha local) de PE-0001-26 sale con %s pendiente(s)', n);
END $$;
RESET ROLE;

-- T4 hse@: un mes futuro no tiene pendientes (rango vacío) -----------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.hse'), 'email', 'hse@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.hse_pending_month((date_trunc('month', current_date) + interval '1 month')::date);
  ASSERT n = 0, format('T4 el mes siguiente trae %s fila(s)', n);
  SELECT count(*) INTO n FROM public.hse_pending_month((date_trunc('month', current_date) + interval '1 month')::date + 14);
  ASSERT n = 0, format('T4 una fecha a mitad del mes siguiente trae %s fila(s)', n);
END $$;
RESET ROLE;

-- T5 comercial@ (sin hse:read): error de permiso 42501 ------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.com'), 'email', 'comercial@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE msg text; estado text;
BEGIN
  BEGIN
    PERFORM public.hse_pending_month();
    msg := NULL;
  EXCEPTION WHEN others THEN
    msg := SQLERRM;
    estado := SQLSTATE;
  END;
  ASSERT estado = '42501', format('T5 comercial@ dio SQLSTATE %s (%s)', estado, msg);
  ASSERT msg = 'Sin permiso para ver los pendientes HSE', format('T5 comercial@ dio %L', msg);
END $$;
RESET ROLE;

-- T6 grants: authenticated ejecuta hse_pending_month (anon no); nadie fuera de postgres ejecuta hse_daily_expectations -----------
DO $$ BEGIN
  ASSERT has_function_privilege('authenticated', 'public.hse_pending_month(date)', 'EXECUTE'),
         'T6 authenticated no puede ejecutar hse_pending_month';
  ASSERT NOT has_function_privilege('anon', 'public.hse_pending_month(date)', 'EXECUTE'),
         'T6 anon puede ejecutar hse_pending_month';
  ASSERT NOT has_function_privilege('authenticated', 'private.hse_daily_expectations(date, date)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'private.hse_daily_expectations(date, date)', 'EXECUTE'),
         'T6 authenticated o anon pueden ejecutar private.hse_daily_expectations';
END $$;

-- T7 «hoy» es la fecha local del proyecto, no la de la base (UTC) ------------------------------------------------------------
-- Se pone a PE-0001-26 una zona cuya fecha local difiere de current_date en este momento: si en UTC son las 10:00 o más,
-- Pacific/Kiritimati (UTC+14: allá ya es mañana); si no, Pacific/Pago_Pago (UTC-11: allá aún es ayer).
--   «ya es mañana»: el parte de current_date (el de «hoy» o uno nuevo) es AYER en local → sus formatos faltan; con current_date
--     la base no los mostraría.
--   «aún es ayer»: un parte de current_date - 1 es HOY en local → no falta todavía; con current_date la base lo mostraría.
--   En ambos casos: ninguna fila con fecha >= fecha local, y el plazo mensual se compara con la fecha local.
SELECT set_config('t.tz7', CASE WHEN extract(hour FROM now() AT TIME ZONE 'UTC') >= 10 THEN 'Pacific/Kiritimati'
                                ELSE 'Pacific/Pago_Pago' END, true);
SELECT set_config('t.local7', (now() AT TIME ZONE current_setting('t.tz7'))::date::text, true);
-- partes con TRABAJO en current_date - 1 y current_date si el equipo aún no tiene uno ese día
INSERT INTO public.daily_reports (id, project_id, team_id, report_date, flow, status, planned_minutes, technician_count,
                                  is_non_working_day, opened_by, opened_at)
SELECT x.id, current_setting('t.p1')::uuid, current_setting('t.team')::uuid, x.dia, 'REPARACION_PALAS', 'CLOSED', 480, 2, false,
       current_setting('t.tec')::uuid, (x.dia + time '07:00') AT TIME ZONE current_setting('t.tz')
  FROM (VALUES ('80800000-0000-4000-8000-000000000004'::uuid, current_date - 1),
               ('80800000-0000-4000-8000-000000000005'::uuid, current_date)) AS x(id, dia)
 WHERE NOT EXISTS (SELECT 1 FROM public.daily_reports r WHERE r.team_id = current_setting('t.team')::uuid AND r.report_date = x.dia);
INSERT INTO public.daily_report_segments (report_id, seq, pdf_row, kind, turbine_id, started_at, ended_at, minutes, bucket)
SELECT r.id, 1, 1, 'TRABAJO', current_setting('t.wa')::uuid,
       (r.report_date + time '08:00') AT TIME ZONE current_setting('t.tz'),
       (r.report_date + time '10:00') AT TIME ZONE current_setting('t.tz'), 120, 'ORDINARIA'
  FROM public.daily_reports r
 WHERE r.id IN ('80800000-0000-4000-8000-000000000004'::uuid, '80800000-0000-4000-8000-000000000005'::uuid);
UPDATE public.projects_backoffice SET time_zone = current_setting('t.tz7') WHERE id = current_setting('t.p1')::uuid;
-- mensuales esperados del mes en curso de la base, con la fecha local (calculados como postgres)
SELECT set_config('t.want_m7', (SELECT coalesce(array_agg(f.code ORDER BY f.code), '{}')::text
                                  FROM (SELECT DISTINCT ON (g.code) g.code, g.due_day FROM public.hse_form_templates g
                                         WHERE g.frequency = 'MONTHLY' AND g.active ORDER BY g.code, g.version DESC) f
                                 WHERE current_setting('t.mes_actual')::date + (f.due_day - 1) < current_setting('t.local7')::date
                                   AND NOT EXISTS (SELECT 1 FROM public.hse_submissions s JOIN public.hse_form_templates g ON g.id = s.template_id
                                                    WHERE g.code = f.code AND s.team_id = current_setting('t.team')::uuid
                                                      AND s.period = current_setting('t.mes_actual')::date
                                                      AND s.status = 'ENTREGADA' AND NOT s.voided)), true);
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.hse'), 'email', 'hse@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  local7 date := current_setting('t.local7')::date;
  n bigint; got text[]; want text[]; got_m text[];
BEGIN
  ASSERT local7 <> current_date, format('T7 datos: la zona %s tiene la misma fecha que UTC (%s)', current_setting('t.tz7'), local7);
  SELECT count(*) INTO n
    FROM (SELECT * FROM public.hse_pending_month((current_date - 1)) UNION ALL SELECT * FROM public.hse_pending_month(current_date)) h
   WHERE h.project_id = current_setting('t.p1')::uuid AND h.report_date >= local7;
  ASSERT n = 0, format('T7 (%s) PE-0001-26 trae %s fila(s) con fecha >= su fecha local %s', current_setting('t.tz7'), n, local7);
  IF local7 > current_date THEN
    -- allá ya es mañana: el parte de current_date es de ayer y todos sus formatos faltan
    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO got
      FROM (SELECT h.kind || '|' || h.template_code || '|' || coalesce(h.turbine_name, '') AS x
              FROM public.hse_pending_month(current_date) h
             WHERE h.project_id = current_setting('t.p1')::uuid AND h.report_date = current_date) s;
    SELECT array_agg(x ORDER BY x) INTO want
      FROM unnest(ARRAY['diario|SIGNOS_VITALES|', 'diario|PLATICA|', 'diario|PT|', 'diario|JSA_AST|',
                        'torre|LOTO|' || current_setting('t.wa_name')]) AS x;
    ASSERT got = want, format('T7 (ya es mañana) faltantes del parte de %s: %s (esperados %s)', current_date, got, want);
  END IF;
  SELECT coalesce(array_agg(h.template_code ORDER BY h.template_code), '{}') INTO got_m
    FROM public.hse_pending_month(current_setting('t.mes_actual')::date) h
   WHERE h.project_id = current_setting('t.p1')::uuid AND h.kind = 'mensual';
  ASSERT got_m = current_setting('t.want_m7')::text[],
         format('T7 (%s) mensuales de PE-0001-26: %s (esperados %s)', current_setting('t.tz7'), got_m, current_setting('t.want_m7'));
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de hse_08 (pendientes HSE del mes) pasaron';

ROLLBACK;
