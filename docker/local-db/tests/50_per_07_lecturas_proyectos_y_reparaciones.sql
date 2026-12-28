-- Pruebas de supabase/proposals/per_07_lecturas_proyectos_y_reparaciones.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/per_07_lecturas_proyectos_y_reparaciones.sql; sed '' docker/local-db/tests/50_per_07_lecturas_proyectos_y_reparaciones.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/50_per_07_lecturas_proyectos_y_reparaciones.sql
-- KEVIN = cuenta creada aquí (kevin.per07@prueba.test, supervisor, sin colaborador: no es responsable de ningún proyecto),
-- cambia de rol (lo asigna TI) · FER = repairer@ (técnico del seed ficticio) ·
-- lo esperado se calcula aparte, como postgres

BEGIN;

-- KEVIN: cuenta propia de la prueba (handle_new_user le crea la ficha de personal con rol supervisor). Sin colaborador ligado,
-- así lo que ve de proyectos sale solo del alcance por línea de su rol, no de ser responsable.
INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('7e570000-0000-4000-8000-0000000050a1', 'authenticated', 'authenticated', 'kevin.per07@prueba.test',
        '{"provider":"email","role_key":"supervisor"}', '{"full_name":"Kevin Per07"}', now(), now());
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = '7e570000-0000-4000-8000-0000000050a1')
     AND (SELECT array_agg(role_key) FROM public.user_roles WHERE user_id = '7e570000-0000-4000-8000-0000000050a1') = ARRAY['supervisor'],
         'datos: la cuenta de KEVIN no quedó como personal con rol supervisor';
END $$;

-- Lo esperado (sin RLS): proyectos por línea, los de KEVIN como responsable y los del equipo de FER
CREATE TEMP TABLE esperado AS
WITH kevin AS (SELECT id FROM public.collaborators WHERE user_id = '7e570000-0000-4000-8000-0000000050a1'),
     propios AS (SELECT p.id FROM public.projects_backoffice p, kevin WHERE kevin.id IN (p.planner_id, p.supervisor_id, p.coordinator_id)),
     fer AS (SELECT pt.project_id FROM public.project_technicians pt JOIN public.collaborators c ON c.id = pt.collaborator_id
              WHERE c.user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6' AND pt.team_id IS NOT NULL AND pt.is_active)
SELECT (SELECT count(*) FROM public.projects_backoffice) AS todos,
       (SELECT count(*) FROM public.projects_backoffice WHERE service_line = 'PALAS' OR id IN (SELECT id FROM propios)) AS palas,
       (SELECT count(*) FROM public.projects_backoffice WHERE service_line = 'MANTENIMIENTO' OR id IN (SELECT id FROM propios)) AS mtto,
       (SELECT count(DISTINCT project_id) FROM fer) AS fer_proyectos,
       (SELECT count(*) FROM public.repair_damages) AS danios,
       (SELECT count(*) FROM public.repair_damages d
         WHERE d.project_id IN (SELECT id FROM public.projects_backoffice WHERE service_line = 'PALAS' OR id IN (SELECT id FROM propios))) AS danios_palas,
       (SELECT count(*) FROM public.repair_damages d WHERE d.project_id IN (SELECT project_id FROM fer)) AS danios_fer,
       (SELECT count(*) FROM public.repair_damages d
         WHERE d.status = 'finalizado' AND EXISTS (SELECT 1 FROM public.repair_damage_signoffs s WHERE s.damage_id = d.id AND s.signer_role = 'calidad'))
         AS liberados,
       (SELECT count(*) FROM public.repair_damages d
         WHERE d.project_id IN (SELECT id FROM propios)) AS danios_propios,
       -- ops_07: el supervisor lee, solo lectura, los daños nuevos (sin legado, no archivados) de los proyectos que ve
       (SELECT count(*) FROM public.repair_damages d
         WHERE d.legacy_source IS NULL AND d.legacy_id IS NULL AND NOT d.is_archived
           AND d.project_id IN (SELECT id FROM public.projects_backoffice WHERE service_line = 'PALAS' OR id IN (SELECT id FROM propios)))
         AS danios_sup;

-- Guarda: si cada línea ya da todos los proyectos (p. ej. KEVIN responsable de todos), T2 no distinguiría el alcance por línea
DO $$ BEGIN
  ASSERT (SELECT palas < todos AND mtto < todos FROM esperado), 'datos: el alcance por línea no se distingue de «todos los proyectos»';
END $$;

-- T1 estructura --------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM private.role_project_scopes) = 5, 'T1 faltan reglas de alcance';
  ASSERT (SELECT service_line FROM private.role_project_scopes WHERE role_key = 'supervisor') = 'PALAS', 'T1 el supervisor no es de Palas';
  ASSERT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_key = 'hse' AND module_code = 'repair_reviews' AND action = 'read_published'),
         'T1 HSE no tiene «Consultar lo publicado» (RN-PER-03)';
  ASSERT (SELECT array_agg(role_key ORDER BY role_key) FROM public.role_permissions WHERE module_code = 'repair_reviews' AND action = 'reopen')
       = ARRAY['coord_palas', 'ti_dev', 'ti_lead'], 'T1 reabrir no es del coordinador de palas y TI';
  ASSERT has_function_privilege('authenticated', 'public.project_repair_progress(uuid[])', 'execute'), 'T1 el avance no se puede pedir';
  ASSERT NOT has_function_privilege('anon', 'public.project_repair_progress(uuid[])', 'execute'), 'T1 anon pide el avance';
END $$;

-- Ayudante: TI deja a KEVIN con el rol pedido; la sesión queda como KEVIN
CREATE FUNCTION pg_temp.como_kevin(p_rol text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.set_user_role_key('7e570000-0000-4000-8000-0000000050a1', p_rol);
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{"sub":"7e570000-0000-4000-8000-0000000050a1","email":"kevin.per07@prueba.test","role":"authenticated"}', true);
END $$;

-- T2 E1: proyectos visibles por alcance y daños visibles por afinidad, con RLS real ----------------------------------------------
DO $$
DECLARE r record; e record; proyectos bigint; danios bigint; corridas bigint;
BEGIN
  SELECT * INTO e FROM esperado;
  FOR r IN SELECT * FROM (VALUES
    -- rol,           proyectos esperados, daños esperados (NULL = no se revisa)
    ('supervisor',    e.palas,  e.danios_sup),      -- su línea; desde ops_07 lee los daños nuevos (sin legado, no archivados) de sus proyectos
    ('planner_palas', e.palas,  e.danios_palas),    -- su línea y revisa reparaciones
    ('planner_mtto',  e.mtto,   0::bigint),         -- su línea; no lee reparaciones
    ('comercial',     e.todos,  0::bigint),         -- todos los proyectos; no lee reparaciones
    ('direccion',     e.todos,  0::bigint),         -- todos los proyectos; no lee reparaciones
    ('quality',       e.todos,  e.danios),          -- todos; revisa reparaciones
    ('hse',           e.todos,  e.liberados)        -- todos; solo lo liberado (RN-PER-03)
  ) AS x(rol, esp_proyectos, esp_danios) LOOP
    PERFORM pg_temp.como_kevin(r.rol);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO proyectos FROM public.projects_backoffice;
    SELECT count(*) INTO danios FROM public.repair_damages;
    EXECUTE 'RESET ROLE';
    ASSERT proyectos = r.esp_proyectos, format('T2 %s ve %s proyectos y debería ver %s', r.rol, proyectos, r.esp_proyectos);
    -- supervisor: no es afín (no ve legados ni archivados); desde ops_07 lee, solo lectura, los daños nuevos de sus proyectos
    ASSERT danios = r.esp_danios, format('T2 %s ve %s daños y debería ver %s', r.rol, danios, r.esp_danios);
  END LOOP;
END $$;

-- El técnico (FER = repairer@): solo los proyectos de su equipo y sus daños
SELECT set_config('t.fer_p', (SELECT fer_proyectos::text FROM esperado), true),
       set_config('t.fer_d', (SELECT danios_fer::text FROM esperado), true);
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","email":"repairer@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.projects_backoffice) = current_setting('t.fer_p')::bigint, 'T2 el técnico ve proyectos que no son de su equipo';
  ASSERT (SELECT count(*) FROM public.repair_damages) = current_setting('t.fer_d')::bigint, 'T2 el técnico ve daños fuera de su equipo';
END $$;
RESET ROLE;

-- T3 lo que cuelga del daño sigue la misma regla (corridas de proceso y sus mediciones) --------------------------------------------
DO $$
DECLARE n_sup bigint; n_cal bigint;
BEGIN
  PERFORM pg_temp.como_kevin('supervisor');
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO n_sup FROM public.repair_process_run_measurements;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.como_kevin('quality');
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO n_cal FROM public.repair_process_run_measurements;
  EXECUTE 'RESET ROLE';
  ASSERT n_sup = 0, 'T3 el supervisor ve mediciones de reparación';
  ASSERT n_cal = (SELECT count(*) FROM public.repair_process_run_measurements), 'T3 Calidad no ve todas las mediciones';
END $$;

-- T4 el avance sale para quien no lee reparaciones (solo conteos) ------------------------------------------------------------------
SELECT set_config('t.palas', (SELECT array_agg(DISTINCT d.project_id)::text FROM public.repair_damages d
                               JOIN public.projects_backoffice p ON p.id = d.project_id WHERE p.service_line = 'PALAS'), true);
DO $$
DECLARE filas bigint; total bigint;
BEGIN
  PERFORM pg_temp.como_kevin('supervisor');
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*), coalesce(sum(t.total), 0) INTO filas, total FROM public.project_repair_progress(current_setting('t.palas')::uuid[]) t;
  EXECUTE 'RESET ROLE';
  ASSERT filas > 0 AND total = (SELECT count(*) FROM public.repair_damages d JOIN public.projects_backoffice p ON p.id = d.project_id
                                  WHERE p.service_line = 'PALAS'),
         'T4 el supervisor no recibe el avance de sus proyectos';
  PERFORM pg_temp.como_kevin('planner_mtto');
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO filas FROM public.project_repair_progress(current_setting('t.palas')::uuid[]) t;
  EXECUTE 'RESET ROLE';
  ASSERT filas = 0, 'T4 el planner de mantenimiento recibe el avance de proyectos de Palas';
END $$;

-- T5 reabrir un daño finalizado: solo el coordinador de palas (pregunta 8 de la app) -------------------------------------------------
SELECT set_config('t.cerrado', (SELECT id::text FROM public.repair_damages WHERE status = 'finalizado' ORDER BY id LIMIT 1), true);
DO $$
DECLARE n int;
BEGIN
  PERFORM pg_temp.como_kevin('quality');
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN UPDATE public.repair_damages SET status = 'en_proceso' WHERE id = current_setting('t.cerrado')::uuid;
    ASSERT false, 'T5 Calidad reabrió un daño finalizado';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.como_kevin('coord_palas');
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE public.repair_damages SET status = 'en_proceso' WHERE id = current_setting('t.cerrado')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  EXECUTE 'RESET ROLE';
  ASSERT n = 1, 'T5 el coordinador de palas no pudo reabrir';
END $$;

SELECT 'OK: todas las pruebas de per_07 (lecturas de proyectos y reparaciones) pasaron' AS resultado;

ROLLBACK;
