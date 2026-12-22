-- Pruebas de supabase/proposals/hse_02_calendario_sst.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/hse_02_calendario_sst.sql; sed '' docker/local-db/tests/34_hse_02_calendario_sst.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/34_hse_02_calendario_sst.sql
-- PRUEBA pasa a HSE · KEVIN = supervisor (gerencia) · JOSE = técnico · DEV = TI (registro de parques) · demo = cliente

BEGIN;

-- 22-dic (cuentas reales borradas): PRUEBA = cuenta de supervisor creada dentro de la prueba
-- (handle_new_user crea su ficha con el rol, como la tenía prueba.nuevo@example.com)
-- Equivalencias: KEVIN = supervisor@vindgroup.test · ANNY = planner_mtto@vindgroup.test · FER = repairer@vindgroup.test
--   · JOSE = auxiliar@vindgroup.test (mismos permisos que repairer salvo repair_reviews:read_published) · DANY = quality@vindgroup.test
--   · demo = client@vindgroup.test (cliente de ACCIONA con contacto y accesos a proyectos)
INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('00000000-0000-0000-0000-000000000000', '7e570000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated',
        'prueba.nuevo@prueba.test', now(), '{"provider":"email","role_key":"supervisor"}', '{"full_name":"Prueba Nuevo"}', now(), now());

SELECT set_config('t.proy', (SELECT p.id::text FROM public.projects_backoffice p JOIN public.wind_farms w ON w.id = p.wind_farm_id
         WHERE w.state_code IS NOT NULL ORDER BY p.id LIMIT 1), true);
SELECT set_config('t.zona', (SELECT s.zone_code FROM public.projects_backoffice p JOIN public.wind_farms w ON w.id = p.wind_farm_id
         JOIN public.mx_states s ON s.code = w.state_code WHERE p.id = current_setting('t.proy')::uuid), true),
       set_config('t.parque', (SELECT wind_farm_id::text FROM public.projects_backoffice WHERE id = current_setting('t.proy')::uuid), true),
       set_config('t.prueba', (SELECT user_id::text FROM public.staff_members WHERE email = 'prueba.nuevo@prueba.test'), true);

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT public.set_user_role_key(current_setting('t.prueba')::uuid, 'hse');
RESET ROLE;

-- T1 estructura, catálogos y parques ligados a su estado ----------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['operating_zones', 'mx_states', 'sst_activity_types', 'sst_calendar_events'] LOOP
    ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass), format('T1 %s sin RLS', t);
    ASSERT NOT has_table_privilege('anon', 'public.' || t, 'select'), format('T1 anon lee %s', t);
    ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = ('public.' || t)::regclass AND tgname = 'audit_capture_row_changes'),
           format('T1 %s sin auditoría', t);
  END LOOP;
  ASSERT (SELECT reloptions::text FROM pg_class WHERE oid = 'public.sst_calendar_compliance'::regclass) LIKE '%security_invoker=true%',
         'T1 la vista no respeta la RLS de quien consulta';
  ASSERT (SELECT string_agg(code, ',' ORDER BY code) FROM public.operating_zones) = 'norte,sur', 'T1 las zonas no son Norte y Sur';
  ASSERT (SELECT count(*) FROM public.mx_states) = 32 AND (SELECT count(*) FROM public.sst_activity_types) = 8,
         'T1 faltan estados o tipos de actividad';
  ASSERT (SELECT zone_code FROM public.mx_states WHERE code = 'OAX') = 'sur' AND (SELECT zone_code FROM public.mx_states WHERE code = 'TAM') = 'norte',
         'T1 Oaxaca (Istmo) debe ser Sur y Tamaulipas Norte';
  ASSERT NOT EXISTS (SELECT 1 FROM public.wind_farms WHERE state_code IS NULL), 'T1 un parque quedó sin clave de estado';
END $$;

-- T2 el estado del parque se captura por clave del catálogo (desde hse_04 ya no hay texto) ------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE w uuid := current_setting('t.parque')::uuid;
BEGIN
  UPDATE public.wind_farms SET state_code = 'ZAC' WHERE id = w;
  ASSERT (SELECT s.zone_code FROM public.wind_farms f JOIN public.mx_states s ON s.code = f.state_code WHERE f.id = w) = 'norte',
         'T2 Zacatecas no quedó en la zona Norte';
  BEGIN UPDATE public.wind_farms SET state_code = 'XXX' WHERE id = w;
    ASSERT false, 'T2 se guardó una clave de estado que no existe';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.wind_farms SET state_code = (SELECT code FROM public.mx_states WHERE zone_code = current_setting('t.zona') ORDER BY code LIMIT 1)
 WHERE id = current_setting('t.parque')::uuid;

-- T3 la jefa de HSE mueve un estado de zona (hse_05 quitó los hospitales: RN-HSE-15 fuera de alcance) -------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.prueba'), 'email', 'prueba.nuevo@prueba.test', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE n int;
BEGIN
  UPDATE public.mx_states SET zone_code = zone_code WHERE code = 'JAL';
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, 'T3 la jefa de HSE no pudo mover un estado de zona';
END $$;
RESET ROLE;

-- T4 Calendario SST: visitas con su zona, realizadas, cumplimiento; quién ve y quién captura ---------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.prueba'), 'email', 'prueba.nuevo@prueba.test', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE s uuid; v uuid; x uuid; otra text := CASE current_setting('t.zona') WHEN 'norte' THEN 'sur' ELSE 'norte' END;
BEGIN
  INSERT INTO public.sst_calendar_events (activity_type_code, planned_on) VALUES ('simulacro', '2027-03-10') RETURNING id INTO s;
  INSERT INTO public.sst_calendar_events (activity_type_code, planned_on, project_id)
  VALUES ('visita_proyectos', '2027-03-20', current_setting('t.proy')::uuid) RETURNING id INTO v;
  ASSERT (SELECT zone_code FROM public.sst_calendar_events WHERE id = v) = current_setting('t.zona'), 'T4 la visita no tomó la zona del parque';
  BEGIN INSERT INTO public.sst_calendar_events (activity_type_code, planned_on, project_id, zone_code)
        VALUES ('visita_proyectos', '2027-03-21', current_setting('t.proy')::uuid, otra);
    ASSERT false, 'T4 una visita con una zona distinta a la de su proyecto';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.sst_calendar_events (activity_type_code, planned_on) VALUES ('visita_proyectos', '2027-03-22');
    ASSERT false, 'T4 una visita sin zona';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.sst_calendar_events SET completed_on = current_date + 1 WHERE id = s;
    ASSERT false, 'T4 una actividad realizada en el futuro';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.sst_calendar_events SET completed_on = current_date WHERE id = s;
  ASSERT (SELECT sum(planned) = 2 AND sum(completed) = 1 FROM public.sst_calendar_compliance WHERE plan_year = 2027 AND plan_month = 3),
         'T4 el cumplimiento de marzo no es 1 de 2 (RN-HSE-14)';
  DELETE FROM public.sst_calendar_events WHERE id = s;
  ASSERT EXISTS (SELECT 1 FROM public.sst_calendar_events WHERE id = s), 'T4 se borró una actividad realizada';
  INSERT INTO public.sst_calendar_events (activity_type_code, planned_on, zone_code) VALUES ('reunion', '2027-03-25', 'sur') RETURNING id INTO x;
  DELETE FROM public.sst_calendar_events WHERE id = x;
  ASSERT NOT EXISTS (SELECT 1 FROM public.sst_calendar_events WHERE id = x), 'T4 no se pudo quitar una actividad pendiente';
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  -- per_08: el calendario lo consulta HSE (y el responsable de cada actividad); el supervisor no tiene «HSE · Consultar»
  ASSERT (SELECT count(*) FROM public.sst_calendar_events WHERE planned_on >= '2027-03-01') = 0, 'T4 el supervisor ve el calendario de HSE';
  UPDATE public.mx_states SET zone_code = 'norte' WHERE code = 'OAX';
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT zone_code FROM public.mx_states WHERE code = 'OAX') = 'sur', 'T4 el supervisor movió un estado de zona';
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"839c5623-7541-8448-5b7e-e50b11bba8d3","email":"auxiliar@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.sst_calendar_events) = 0, 'T4 un técnico ve el calendario SST';
  BEGIN INSERT INTO public.sst_calendar_events (activity_type_code, planned_on) VALUES ('curso', '2027-04-01');
    ASSERT false, 'T4 un técnico capturó una actividad';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T5 el cliente no ve catálogos ni calendario --------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4f37862c-c9f1-ce36-7f08-5111f9af837b","email":"client@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.mx_states) + (SELECT count(*) FROM public.sst_calendar_events) = 0,
         'T5 el cliente ve estados o el calendario';
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de hse_02 (calendario SST) pasaron' AS resultado;

-- Para comparar con el diagrama (spec_vs_db.mjs)
\pset format unaligned
\pset tuples_only on
\echo SPEC_DB_JSON
SELECT json_build_object(
  'cols', (SELECT json_agg(json_build_object('t', c.table_name, 'c', c.column_name, 'type', c.udt_name, 'nn', c.is_nullable = 'NO'))
             FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND (c.table_name IN ('operating_zones', 'mx_states', 'sst_activity_types',
                                                                  'sst_calendar_events')
                                                 OR (c.table_name = 'wind_farms' AND c.column_name IN ('state_code')))),
  'cons', (SELECT json_agg(json_build_object('t', con.conrelid::regclass::text, 'type', con.contype,
                    'cols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.conkey) WITH ORDINALITY k(n, o)
                               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n),
                    'ref', CASE WHEN con.contype = 'f' THEN con.confrelid::regclass::text END,
                    'refcols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.confkey) WITH ORDINALITY k(n, o)
                                  JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n)))
             FROM pg_constraint con
            WHERE con.contype IN ('p', 'f')
              AND (con.conrelid IN ('public.operating_zones'::regclass, 'public.mx_states'::regclass,
                                    'public.sst_activity_types'::regclass, 'public.sst_calendar_events'::regclass)
                   OR (con.conrelid = 'public.wind_farms'::regclass AND con.confrelid IN ('public.mx_states'::regclass)))));
\echo FIN_SPEC_DB_JSON

ROLLBACK;
