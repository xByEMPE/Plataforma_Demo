-- Pruebas de supabase/proposals/per_12_cliente_inspecciones_viejas.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/per_12_cliente_inspecciones_viejas.sql; sed '' docker/local-db/tests/81_per_12_cliente_inspecciones_viejas.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/81_per_12_cliente_inspecciones_viejas.sql
-- Cuentas del seed ficticio: client@vindgroup.test (rol client, project_access a las inspecciones e0e00000-…-000000000001 y
-- …-000000000003) y planner_palas@vindgroup.test (personal con inspections:read y write).
-- Lo esperado se calcula aparte, como postgres (sin RLS), para no depender de cuántas inspecciones tenga el seed.
-- Datos propios (ids 81810000-…): una inspección vieja con personal interno (gerente, líder técnico, revisor, contratista,
-- lista de personal con planner_palas, que el trigger completa con su nombre y correo) y project_access del cliente; dos aerogeneradores, uno «Aprobado» y otro «En progreso», cada uno con una
-- pala, una captura (con GPS válido) y un hallazgo con severidad.

BEGIN;

SELECT set_config('t.cliente', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true),
       set_config('t.planner', (SELECT id::text FROM auth.users WHERE email = 'planner_palas@vindgroup.test'), true),
       set_config('t.p', '81810000-0000-4000-8000-0000000000a1', true),
       set_config('t.t_apr', '81810000-0000-4000-8000-0000000000b1', true),
       set_config('t.t_prog', '81810000-0000-4000-8000-0000000000b2', true),
       set_config('t.b_apr', '81810000-0000-4000-8000-0000000000c1', true),
       set_config('t.b_prog', '81810000-0000-4000-8000-0000000000c2', true),
       set_config('t.c_apr', '81810000-0000-4000-8000-0000000000d1', true),
       set_config('t.c_prog', '81810000-0000-4000-8000-0000000000d2', true),
       set_config('t.f_apr', '81810000-0000-4000-8000-0000000000e1', true),
       set_config('t.f_prog', '81810000-0000-4000-8000-0000000000e2', true);

DO $$ BEGIN
  ASSERT current_setting('t.cliente') <> '', 'datos: falta la cuenta client@vindgroup.test (seed ficticio)';
  ASSERT current_setting('t.planner') <> '', 'datos: falta la cuenta planner_palas@vindgroup.test (seed ficticio)';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = current_setting('t.cliente')::uuid AND role_key = 'client'),
         'datos: client@vindgroup.test no tiene el rol client';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = current_setting('t.planner')::uuid AND role_key = 'client'),
         'datos: planner_palas@vindgroup.test tiene el rol client';
  ASSERT EXISTS (SELECT 1 FROM public.project_access WHERE user_id = current_setting('t.cliente')::uuid
                    AND project_id = 'e0e00000-0000-4000-8000-000000000001'),
         'datos: client@vindgroup.test no tiene project_access a la inspección e0e00000-…-000000000001';
END $$;

-- Datos propios ---------------------------------------------------------------------------------------------------------------
INSERT INTO public.projects (id, name, client, status, turbine_count, turbine_model, park_manager, park_manager_email, technical_lead,
                             technical_lead_email, review_personnel, review_personnel_email, contractor, staff_list, storage_prefix,
                             lps_metadata, project_type, start_date, end_date, lat, lon)
VALUES (current_setting('t.p')::uuid, 'Inspección vieja (prueba 81)', 'Cliente prueba 81', 'En progreso', 2, 'Modelo X',
        'Gerente interno (prueba 81)', 'gerente81@example.test', 'Líder interno (prueba 81)', 'lider81@example.test',
        'Revisor interno (prueba 81)', 'revisor81@example.test', 'Contratista (prueba 81)',
        jsonb_build_array(jsonb_build_object('user_id', current_setting('t.planner'), 'role', 'Técnico (prueba 81)')),
        'prueba-81/', '{"interno": true}'::jsonb,
        'DRONE', now() - interval '30 days', now(), 19.4, -99.1);
INSERT INTO public.project_access (project_id, user_id)
VALUES (current_setting('t.p')::uuid, current_setting('t.cliente')::uuid) ON CONFLICT DO NOTHING;
INSERT INTO public.turbines (id, project_id, turbine_name, status, lat, lon)
VALUES (current_setting('t.t_apr')::uuid,  current_setting('t.p')::uuid, 'WTG-81A', 'Aprobado', 19.41, -99.11),
       (current_setting('t.t_prog')::uuid, current_setting('t.p')::uuid, 'WTG-81B', 'En progreso', 19.42, -99.12);
INSERT INTO public.blades (id, turbine_id, position)
VALUES (current_setting('t.b_apr')::uuid,  current_setting('t.t_apr')::uuid,  'A'),
       (current_setting('t.b_prog')::uuid, current_setting('t.t_prog')::uuid, 'A');
INSERT INTO public.captures (id, blade_id, storage_path, section, gps_lat, gps_lon)
VALUES (current_setting('t.c_apr')::uuid,  current_setting('t.b_apr')::uuid,  'prueba-81/a/IMG_0001_S.JPG', 'LE', 19.41, -99.11),
       (current_setting('t.c_prog')::uuid, current_setting('t.b_prog')::uuid, 'prueba-81/b/IMG_0001_S.JPG', 'LE', 19.42, -99.12);
INSERT INTO public.findings (id, capture_id, type, severity)
VALUES (current_setting('t.f_apr')::uuid,  current_setting('t.c_apr')::uuid,  'damage', '3'),
       (current_setting('t.f_prog')::uuid, current_setting('t.c_prog')::uuid, 'damage', '4');

-- Esperados, como postgres --------------------------------------------------------------------------------------------------------
SELECT set_config('t.insp_cli', (SELECT array_agg(pa.project_id ORDER BY pa.project_id)::text FROM public.project_access pa
                                  WHERE pa.user_id = current_setting('t.cliente')::uuid AND private.is_active_user(pa.user_id)), true),
       set_config('t.n_proj', (SELECT count(*)::text FROM public.projects), true);

DO $$ BEGIN
  ASSERT current_setting('t.insp_cli')::uuid[] @> ARRAY[current_setting('t.p')::uuid, 'e0e00000-0000-4000-8000-000000000001'::uuid],
         'datos: el cliente no tiene acceso activo a la inspección de la prueba y a la del seed';
  ASSERT (SELECT array_agg(turbine_id ORDER BY turbine_id) FROM public.get_project_map_data(current_setting('t.p')::uuid))
       = ARRAY[current_setting('t.t_apr')::uuid, current_setting('t.t_prog')::uuid],
         'datos: como postgres, get_project_map_data no da los dos aerogeneradores de la prueba';
  ASSERT (SELECT array_agg(turbine_id ORDER BY turbine_id) FROM public.get_project_progress(current_setting('t.p')::uuid))
       = ARRAY[current_setting('t.t_apr')::uuid, current_setting('t.t_prog')::uuid],
         'datos: como postgres, get_project_progress no da los dos aerogeneradores de la prueba';
END $$;

-- T1 columnas: la vista expone solo lo permitido; dueño postgres, security_barrier, solo SELECT para authenticated ---------------
DO $$
DECLARE prohibidas text[] := ARRAY['park_manager', 'park_manager_email', 'technical_lead', 'technical_lead_email', 'review_personnel',
                                   'review_personnel_email', 'staff_list', 'contractor', 'created_by', 'storage_prefix', 'lps_metadata'];
BEGIN
  ASSERT (SELECT array_agg(column_name::text ORDER BY ordinal_position) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'client_inspections')
       = ARRAY['id', 'name', 'client', 'wind_farm', 'wind_farm_id', 'project_type', 'status', 'turbine_count', 'turbine_model',
               'start_date', 'end_date', 'created_at', 'lat', 'lon'],
         'T1 las columnas de client_inspections no son las permitidas';
  ASSERT NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'client_inspections' AND column_name = ANY (prohibidas)),
         'T1 client_inspections expone una columna de personal o interna';
  ASSERT (SELECT c.relowner::regrole::text FROM pg_class c WHERE c.oid = 'public.client_inspections'::regclass) = 'postgres',
         'T1 client_inspections no es de postgres';
  ASSERT (SELECT 'security_barrier=true' = ANY (c.reloptions) FROM pg_class c WHERE c.oid = 'public.client_inspections'::regclass),
         'T1 client_inspections no es security_barrier';
  ASSERT has_table_privilege('authenticated', 'public.client_inspections', 'SELECT'), 'T1 authenticated no lee client_inspections';
  ASSERT NOT has_table_privilege('authenticated', 'public.client_inspections', 'INSERT')
     AND NOT has_table_privilege('authenticated', 'public.client_inspections', 'UPDATE')
     AND NOT has_table_privilege('authenticated', 'public.client_inspections', 'DELETE'),
         'T1 authenticated puede escribir en client_inspections';
  ASSERT NOT has_table_privilege('anon', 'public.client_inspections', 'SELECT'), 'T1 anon lee client_inspections';
END $$;

SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

-- T2 el cliente no lee projects; lee client_inspections con sus inspecciones ---------------------------------------------------------
DO $$
DECLARE visto uuid[];
BEGIN
  ASSERT (SELECT count(*) FROM public.projects) = 0,
         format('T2 el cliente lee %s filas de projects (con columnas de personal)', (SELECT count(*) FROM public.projects));
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO visto FROM public.client_inspections;
  ASSERT visto = current_setting('t.insp_cli')::uuid[],
         format('T2 client_inspections da %s inspecciones y deberían ser %s', cardinality(visto),
                cardinality(current_setting('t.insp_cli')::uuid[]));
  ASSERT EXISTS (SELECT 1 FROM public.client_inspections
                  WHERE id = current_setting('t.p')::uuid AND name = 'Inspección vieja (prueba 81)' AND client = 'Cliente prueba 81'
                    AND status = 'En progreso' AND turbine_count = 2 AND turbine_model = 'Modelo X' AND project_type = 'DRONE'
                    AND start_date IS NOT NULL AND end_date IS NOT NULL AND lat = 19.4 AND lon = -99.1),
         'T2 la inspección de la prueba sale incompleta en client_inspections';
END $$;

-- T3 el cliente solo ve el aerogenerador aprobado y lo que cuelga de él ------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM public.turbines WHERE project_id = current_setting('t.p')::uuid)
       = ARRAY[current_setting('t.t_apr')::uuid],
         'T3 turbines no da solo el aerogenerador aprobado';
  ASSERT NOT EXISTS (SELECT 1 FROM public.turbines WHERE status IS DISTINCT FROM 'Aprobado'),
         'T3 el cliente ve aerogeneradores sin aprobar (de cualquier inspección)';
  ASSERT (SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM public.blades
           WHERE turbine_id IN (current_setting('t.t_apr')::uuid, current_setting('t.t_prog')::uuid))
       = ARRAY[current_setting('t.b_apr')::uuid],
         'T3 blades no da solo la pala del aerogenerador aprobado';
  ASSERT (SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM public.captures
           WHERE blade_id IN (current_setting('t.b_apr')::uuid, current_setting('t.b_prog')::uuid))
       = ARRAY[current_setting('t.c_apr')::uuid],
         'T3 captures no da solo la captura del aerogenerador aprobado';
  ASSERT (SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM public.findings
           WHERE capture_id IN (current_setting('t.c_apr')::uuid, current_setting('t.c_prog')::uuid))
       = ARRAY[current_setting('t.f_apr')::uuid],
         'T3 findings no da solo el hallazgo del aerogenerador aprobado';
  -- Embebido (como turbines?select=*,projects(*)): la inspección no llega por la relación
  ASSERT NOT EXISTS (SELECT 1 FROM public.turbines t JOIN public.projects p ON p.id = t.project_id),
         'T3 el cliente recibe projects embebido desde turbines';
END $$;

-- T4 las RPC del mapa y del avance (SECURITY INVOKER) quedan filtradas solas ---------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT coalesce(array_agg(turbine_id ORDER BY turbine_id), '{}') FROM public.get_project_map_data(current_setting('t.p')::uuid))
       = ARRAY[current_setting('t.t_apr')::uuid],
         'T4 get_project_map_data no da solo el aerogenerador aprobado';
  ASSERT (SELECT damage_count FROM public.get_project_map_data(current_setting('t.p')::uuid)) = 1,
         'T4 get_project_map_data cuenta hallazgos que no son del aerogenerador aprobado';
  ASSERT (SELECT coalesce(array_agg(turbine_id ORDER BY turbine_id), '{}') FROM public.get_project_progress(current_setting('t.p')::uuid))
       = ARRAY[current_setting('t.t_apr')::uuid],
         'T4 get_project_progress no da solo el aerogenerador aprobado';
END $$;

-- T5 el cliente no escribe: UPDATE sin filas, INSERT rechazado por RLS ---------------------------------------------------------------
DO $$
DECLARE n bigint;
BEGIN
  UPDATE public.turbines SET status = 'Aprobado' WHERE project_id = current_setting('t.p')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 0, format('T5 el cliente actualizó %s aerogeneradores', n);
  BEGIN
    INSERT INTO public.findings (capture_id, type, severity) VALUES (current_setting('t.c_apr')::uuid, 'damage', '1');
    RAISE EXCEPTION 'T5 el cliente insertó un hallazgo';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;  -- esperado: new row violates row-level security policy
  END;
END $$;
RESET ROLE;

DO $$ BEGIN
  ASSERT (SELECT status FROM public.turbines WHERE id = current_setting('t.t_prog')::uuid) = 'En progreso',
         'T5 el estado del aerogenerador sin aprobar cambió';
  ASSERT (SELECT count(*) FROM public.findings WHERE capture_id = current_setting('t.c_apr')::uuid) = 1,
         'T5 quedó un hallazgo insertado por el cliente';
END $$;

-- T6 planner_palas (personal) sigue leyendo projects completo y todos los aerogeneradores ----------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.planner'), 'email', 'planner_palas@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.projects) = current_setting('t.n_proj')::bigint,
         'T6 planner_palas dejó de leer todas las inspecciones';
  ASSERT EXISTS (SELECT 1 FROM public.projects
                  WHERE id = current_setting('t.p')::uuid AND park_manager = 'Gerente interno (prueba 81)'
                    AND park_manager_email = 'gerente81@example.test' AND technical_lead_email = 'lider81@example.test'
                    AND review_personnel_email = 'revisor81@example.test' AND contractor IS NOT NULL
                    AND jsonb_array_length(staff_list) > 0),
         'T6 planner_palas no lee las columnas de personal de la inspección';
  ASSERT (SELECT array_agg(id ORDER BY id) FROM public.turbines WHERE project_id = current_setting('t.p')::uuid)
       = ARRAY[current_setting('t.t_apr')::uuid, current_setting('t.t_prog')::uuid],
         'T6 planner_palas no ve los dos aerogeneradores';
  ASSERT (SELECT count(*) FROM public.findings
           WHERE capture_id IN (current_setting('t.c_apr')::uuid, current_setting('t.c_prog')::uuid)) = 2,
         'T6 planner_palas no ve los dos hallazgos';
  ASSERT (SELECT array_agg(turbine_id ORDER BY turbine_id) FROM public.get_project_map_data(current_setting('t.p')::uuid))
       = ARRAY[current_setting('t.t_apr')::uuid, current_setting('t.t_prog')::uuid],
         'T6 get_project_map_data no da los dos aerogeneradores a planner_palas';
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_inspections), 'T6 client_inspections da filas a quien no es cliente';
END $$;
RESET ROLE;

ROLLBACK;
