-- Pruebas de supabase/proposals/per_11_cliente_columnas_permitidas.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/per_11_cliente_columnas_permitidas.sql; sed '' docker/local-db/tests/78_per_11_cliente_columnas_permitidas.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/78_per_11_cliente_columnas_permitidas.sql
-- Cuentas del seed ficticio (docker/local-db/seed_ficticio_portal.sql): client@vindgroup.test (contacto de ACCIONA) y
-- supervisor@vindgroup.test; proyectos PE-0001-26..PE-0006-26 (ids f0f00000-0000-4000-8000-00000000000N).
-- Lo esperado se calcula aparte, como postgres (sin RLS), para no depender de cuántos daños o proyectos tenga el seed.
-- Datos propios (ids 78780000-…): en PE-0001-26 un daño finalizado con firma de calidad (liberado), otro en_proceso y otro
-- liberado pero archivado; del daño liberado, una fila en cada tabla de reparación (procesos, materiales, consumo, avance diario,
-- secciones) y tres fotos de la app (una válida, una rechazada) más una del daño en_proceso; una empresa ajena con un proyecto y
-- un daño liberado; una turbina y un parque en las tablas puente de PE-0001-26; el supervisor entra a un equipo de PE-0001-26
-- (su rol no lee reparaciones si no es del equipo).

BEGIN;

SELECT set_config('t.cliente', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true),
       set_config('t.sup', (SELECT id::text FROM auth.users WHERE email = 'supervisor@vindgroup.test'), true),
       set_config('t.p1', 'f0f00000-0000-4000-8000-000000000001', true),
       set_config('t.otro', '78780000-0000-4000-8000-0000000000a1', true),
       set_config('t.otra', '78780000-0000-4000-8000-0000000000c1', true),
       set_config('t.dano_lib', '78780000-0000-4000-8000-0000000000d1', true),
       set_config('t.dano_proc', '78780000-0000-4000-8000-0000000000d2', true),
       set_config('t.dano_ajeno', '78780000-0000-4000-8000-0000000000d3', true),
       set_config('t.dano_arch', '78780000-0000-4000-8000-0000000000d4', true);
SELECT set_config('t.acciona', (SELECT client_id::text FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid), true),
       set_config('t.farm_p1', (SELECT wind_farm_id::text FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid), true),
       set_config('t.svc_p1', (SELECT service_id::text FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid), true);
SELECT set_config('t.turbina', (SELECT wt.id::text FROM public.wind_turbines wt WHERE wt.farm_id = current_setting('t.farm_p1')::uuid
                                 ORDER BY wt.name, wt.id LIMIT 1), true),
       set_config('t.lugar', (SELECT min(id)::text FROM public.repair_locations), true),
       set_config('t.tipo', (SELECT id::text FROM public.repair_damage_types ORDER BY name, id LIMIT 1), true),
       set_config('t.sup_colab', (SELECT c.id::text FROM public.collaborators c
                                   WHERE c.user_id = current_setting('t.sup')::uuid ORDER BY c.id LIMIT 1), true),
       set_config('t.proceso', (SELECT min(id)::text FROM public.repair_processes), true),
       set_config('t.tipo_foto', (SELECT min(id)::text FROM public.repair_photo_types), true),
       set_config('t.material', (SELECT id::text FROM public.materials ORDER BY id LIMIT 1), true);

DO $$ BEGIN
  ASSERT current_setting('t.cliente') <> '', 'datos: falta la cuenta client@vindgroup.test (seed ficticio)';
  ASSERT current_setting('t.sup') <> '' AND current_setting('t.sup_colab') <> '',
         'datos: falta la cuenta supervisor@vindgroup.test o su colaborador (seed ficticio)';
  ASSERT current_setting('t.acciona') <> '' AND current_setting('t.farm_p1') <> '' AND current_setting('t.svc_p1') <> '',
         'datos: PE-0001-26 no existe o no tiene empresa, parque o servicio';
  ASSERT current_setting('t.turbina') <> '' AND current_setting('t.lugar') <> '' AND current_setting('t.tipo') <> '',
         'datos: faltan turbinas en el parque de PE-0001-26 o catálogos de ubicación/tipo de daño';
  ASSERT current_setting('t.proceso') <> '' AND current_setting('t.tipo_foto') <> '' AND current_setting('t.material') <> '',
         'datos: faltan catálogos de procesos, tipos de foto o materiales';
  ASSERT EXISTS (SELECT 1 FROM public.company_contacts WHERE user_id = current_setting('t.cliente')::uuid AND is_active
                    AND company_id = current_setting('t.acciona')::uuid),
         'datos: client@vindgroup.test no es contacto activo de la empresa de PE-0001-26';
END $$;

-- Datos propios ---------------------------------------------------------------------------------------------------------------
INSERT INTO public.companies (id, name) VALUES (current_setting('t.otra')::uuid, 'Empresa ajena (prueba 78)');
INSERT INTO public.projects_backoffice (id, code, name, client_id, wind_farm_id, service_id, service_line)
VALUES (current_setting('t.otro')::uuid, 'PX-0078-26', 'Proyecto ajeno (prueba 78)', current_setting('t.otra')::uuid,
        current_setting('t.farm_p1')::uuid, current_setting('t.svc_p1')::uuid, 'PALAS');
INSERT INTO public.wind_turbine_blades (id, turbine_id, position)
VALUES ('78780000-0000-4000-8000-0000000000b1', current_setting('t.turbina')::uuid, 'A');
-- todo daño de la prueba lleva equipo (el primero del proyecto; el proyecto ajeno estrena el suyo)
INSERT INTO public.project_teams (id, project_id, name)
VALUES (gen_random_uuid(), current_setting('t.otro')::uuid, 'Equipo ajeno (prueba 78)');
INSERT INTO public.repair_damages (id, project_id, wind_farm_id, turbine_id, blade_id, blade_position, location_id, damage_type_id, status,
                                   is_archived, team_id)
SELECT x.id, x.proyecto, current_setting('t.farm_p1')::uuid, current_setting('t.turbina')::uuid,
       '78780000-0000-4000-8000-0000000000b1'::uuid, 'A', current_setting('t.lugar')::smallint, current_setting('t.tipo')::uuid, x.estado,
       x.archivado, (SELECT t.id FROM public.project_teams t WHERE t.project_id = x.proyecto ORDER BY t.id LIMIT 1)
  FROM (VALUES (current_setting('t.dano_lib')::uuid,   current_setting('t.p1')::uuid,   'finalizado', false),
               (current_setting('t.dano_proc')::uuid,  current_setting('t.p1')::uuid,   'en_proceso', false),
               (current_setting('t.dano_ajeno')::uuid, current_setting('t.otro')::uuid, 'finalizado', false),
               (current_setting('t.dano_arch')::uuid,  current_setting('t.p1')::uuid,   'finalizado', true)) AS x(id, proyecto, estado, archivado);
INSERT INTO public.repair_damage_signoffs (damage_id, signer_role, legacy_signer_id)
VALUES (current_setting('t.dano_lib')::uuid, 'calidad', 'prueba-78'), (current_setting('t.dano_ajeno')::uuid, 'calidad', 'prueba-78'),
       (current_setting('t.dano_arch')::uuid, 'calidad', 'prueba-78');
-- con los aerogeneradores que ya tienen daños o capturas en PE-0001-26 (ops_11 no deja dejarlos fuera del proyecto)
INSERT INTO public.project_turbines (project_id, turbine_id)
SELECT DISTINCT current_setting('t.p1')::uuid, x.id
  FROM unnest(ARRAY[current_setting('t.turbina')::uuid] || private.project_locked_turbine_ids(current_setting('t.p1')::uuid)) AS x(id)
ON CONFLICT DO NOTHING;
INSERT INTO public.project_wind_farms (project_id, wind_farm_id, is_primary)
VALUES (current_setting('t.p1')::uuid, current_setting('t.farm_p1')::uuid, true) ON CONFLICT DO NOTHING;
INSERT INTO public.project_teams (id, project_id, name)
VALUES ('78780000-0000-4000-8000-0000000000e1', current_setting('t.p1')::uuid, 'Equipo prueba 78');
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id)
VALUES (current_setting('t.p1')::uuid, current_setting('t.sup_colab')::uuid, '78780000-0000-4000-8000-0000000000e1');
-- Hijos del daño liberado: antes de per_11 el cliente los leía por visible_damage_ids() (read_published + liberado)
INSERT INTO public.repair_process_runs (damage_id, process_id, comments, quality_comments)
VALUES (current_setting('t.dano_lib')::uuid, current_setting('t.proceso')::smallint, 'interno', 'interno');
INSERT INTO public.repair_material_usage (damage_id, material_id, quantity)
VALUES (current_setting('t.dano_lib')::uuid, current_setting('t.material')::uuid, '1');
INSERT INTO public.daily_reports (id, project_id, team_id, report_date, flow, status, planned_minutes, technician_count,
                                  is_non_working_day, opened_by, opened_at)
VALUES ('78780000-0000-4000-8000-0000000000e2', current_setting('t.p1')::uuid, '78780000-0000-4000-8000-0000000000e1', current_date,
        'REPARACION_PALAS', 'CLOSED', 0, 1, false, current_setting('t.sup_colab')::uuid, now());
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, comment, recorded_by,
                                                 recorded_at)
VALUES (gen_random_uuid(), current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.dano_lib')::uuid,
        current_setting('t.material')::uuid, 1, 'pza', 'interno', current_setting('t.sup_colab')::uuid, now());
INSERT INTO public.damage_day_progress (id, project_id, turbine_id, damage_id, report_id, report_date, done_count_at_close, state, comment,
                                        recorded_by, recorded_at)
VALUES (gen_random_uuid(), current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.dano_lib')::uuid,
        '78780000-0000-4000-8000-0000000000e2', current_date, 1, 'CONCLUIDO', 'interno', current_setting('t.sup_colab')::uuid, now());
INSERT INTO public.process_runs (id, damage_id, process_id, status, params, quality_comment)
VALUES (gen_random_uuid(), current_setting('t.dano_lib')::uuid, current_setting('t.proceso')::smallint, 'APROBADO', '{}', 'interno');
INSERT INTO public.repair_damage_sections (damage_id, section_code, status, comment)
VALUES (current_setting('t.dano_lib')::uuid, 'S1', 3, 'interno');
INSERT INTO public.photos (id, context, project_id, damage_id, process_id, photo_type_id, taken_by, captured_at, capture_elapsed_ms,
                           storage_path, sha256, width_px, height_px, size_bytes, watermark_applied, watermark_text, review_status,
                           rejection_comment, comment)
SELECT x.id, 'REPAIR', current_setting('t.p1')::uuid, x.dano, current_setting('t.proceso')::smallint,
       current_setting('t.tipo_foto')::smallint, current_setting('t.sup_colab')::uuid, now(), 0, x.ruta, repeat(x.h, 64), 1, 1, 1,
       true, 'marca', x.revision, x.rechazo, 'comentario interno'
  FROM (VALUES ('78780000-0000-4000-8000-0000000000f1'::uuid, current_setting('t.dano_lib')::uuid,  'prueba-78/lib.jpg',  'a',
                'APPROVED', NULL),
               ('78780000-0000-4000-8000-0000000000f2'::uuid, current_setting('t.dano_lib')::uuid,  'prueba-78/rech.jpg', 'b',
                'REJECTED', 'rechazo interno'),
               ('78780000-0000-4000-8000-0000000000f3'::uuid, current_setting('t.dano_proc')::uuid, 'prueba-78/proc.jpg', 'c',
                'PENDING', NULL)) AS x(id, dano, ruta, h, revision, rechazo);

DO $$
DECLARE tabla text; n bigint;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['repair_damage_signoffs', 'repair_process_runs', 'repair_material_usage', 'repair_material_consumptions',
                               'damage_day_progress', 'process_runs', 'repair_damage_sections', 'photos'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE damage_id = %L', tabla, current_setting('t.dano_lib')) INTO n;
    ASSERT n > 0, format('datos: no hay fila de %s del daño liberado', tabla);
  END LOOP;
END $$;

-- Esperados, como postgres --------------------------------------------------------------------------------------------------------
SELECT set_config('t.proy_cli', (SELECT array_agg(p.id ORDER BY p.id)::text FROM public.projects_backoffice p
                                  WHERE p.client_id IN (SELECT cc.company_id FROM public.company_contacts cc
                                                         WHERE cc.user_id = current_setting('t.cliente')::uuid AND cc.is_active)), true),
       set_config('t.p1_total', (SELECT count(*)::text FROM public.repair_damages WHERE project_id = current_setting('t.p1')::uuid), true),
       set_config('t.p1_hechos', (SELECT count(*) FILTER (WHERE status = 'finalizado')::text FROM public.repair_damages
                                   WHERE project_id = current_setting('t.p1')::uuid), true);
SELECT set_config('t.n_pturb', (SELECT count(*)::text FROM public.project_turbines
                                 WHERE project_id = ANY (current_setting('t.proy_cli')::uuid[])), true),
       set_config('t.n_pwf', (SELECT count(*)::text FROM public.project_wind_farms
                               WHERE project_id = ANY (current_setting('t.proy_cli')::uuid[])), true);

DO $$ BEGIN
  ASSERT current_setting('t.proy_cli')::uuid[] @> ARRAY(SELECT ('f0f00000-0000-4000-8000-00000000000' || n)::uuid
                                                          FROM generate_series(1, 6) n),
         'datos: los 6 proyectos PE-000N-26 del seed no son de la empresa del cliente';
  ASSERT NOT current_setting('t.otro')::uuid = ANY (current_setting('t.proy_cli')::uuid[]), 'datos: el proyecto ajeno es del cliente';
  ASSERT current_setting('t.p1_total')::int >= 3 AND current_setting('t.p1_hechos')::int >= 2, 'datos: no se crearon los daños propios';
END $$;

-- T1 columnas: las vistas exponen solo lo permitido; dueño postgres, security_barrier, solo SELECT para authenticated -----------
DO $$
DECLARE prohibidas text[] := ARRAY['comments', 'return_reason', 'rejection_code', 'rejection_phase', 'rejection_detail',
                                   'workflow_state', 'supervisor_id', 'planner_id', 'coordinator_id', 'section_comments',
                                   'quality_control', 'comment', 'rejection_comment', 'review_status', 'reviewed_by', 'reviewed_at',
                                   'taken_by', 'watermark_text', 'gps_lat', 'gps_lon', 'quality_comment', 'quality_comments'];
        v text;
BEGIN
  ASSERT (SELECT array_agg(column_name::text ORDER BY ordinal_position) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'client_projects')
       = ARRAY['id', 'code', 'name', 'client_name', 'park_name', 'park_city', 'park_state', 'service_name', 'service_line',
               'start_date', 'end_date', 'actual_start_date', 'actual_end_date', 'turbines_planned'],
         'T1 las columnas de client_projects no son las permitidas';
  ASSERT (SELECT array_agg(column_name::text ORDER BY ordinal_position) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'client_released_damages')
       = ARRAY['id', 'project_id', 'turbine_name', 'blade_position', 'location_code', 'damage_type', 'released_at'],
         'T1 las columnas de client_released_damages no son las permitidas';
  ASSERT (SELECT array_agg(column_name::text ORDER BY ordinal_position) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'client_damage_photos')
       = ARRAY['id', 'damage_id', 'storage_path', 'photo_type', 'captured_at'],
         'T1 las columnas de client_damage_photos no son las permitidas';
  ASSERT NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public'
                        AND table_name IN ('client_projects', 'client_released_damages', 'client_damage_photos')
                        AND column_name = ANY (prohibidas)),
         'T1 una vista del cliente expone una columna interna';
  FOREACH v IN ARRAY ARRAY['public.client_projects', 'public.client_released_damages', 'public.client_damage_photos'] LOOP
    ASSERT (SELECT c.relowner::regrole::text FROM pg_class c WHERE c.oid = v::regclass) = 'postgres', format('T1 %s no es de postgres', v);
    ASSERT (SELECT 'security_barrier=true' = ANY (c.reloptions) FROM pg_class c WHERE c.oid = v::regclass),
           format('T1 %s no es security_barrier', v);
    ASSERT has_table_privilege('authenticated', v, 'SELECT'), format('T1 authenticated no lee %s', v);
    ASSERT NOT has_table_privilege('authenticated', v, 'INSERT') AND NOT has_table_privilege('authenticated', v, 'UPDATE')
       AND NOT has_table_privilege('authenticated', v, 'DELETE'), format('T1 authenticated puede escribir en %s', v);
    ASSERT NOT has_table_privilege('anon', v, 'SELECT'), format('T1 anon lee %s', v);
  END LOOP;
END $$;

SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

-- T2 el cliente ve sus proyectos (los de ACCIONA) y solo lo liberado ---------------------------------------------------------------
DO $$
DECLARE visto uuid[];
BEGIN
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO visto FROM public.client_projects;
  ASSERT visto = current_setting('t.proy_cli')::uuid[],
         format('T2 client_projects da %s proyectos y deberían ser %s', cardinality(visto), cardinality(current_setting('t.proy_cli')::uuid[]));
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_projects WHERE id = current_setting('t.otro')::uuid), 'T2 el cliente ve el proyecto ajeno';
  ASSERT EXISTS (SELECT 1 FROM public.client_projects
                  WHERE id = current_setting('t.p1')::uuid AND code = 'PE-0001-26' AND client_name IS NOT NULL
                    AND park_name IS NOT NULL AND service_name IS NOT NULL AND service_line IS NOT NULL),
         'T2 PE-0001-26 sale sin código, empresa, parque o servicio';
  ASSERT EXISTS (SELECT 1 FROM public.client_released_damages
                  WHERE id = current_setting('t.dano_lib')::uuid AND project_id = current_setting('t.p1')::uuid
                    AND turbine_name IS NOT NULL AND blade_position = 'A' AND location_code IS NOT NULL
                    AND damage_type IS NOT NULL AND released_at IS NOT NULL),
         'T2 el daño liberado no sale (completo) en client_released_damages';
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_released_damages WHERE id = current_setting('t.dano_proc')::uuid),
         'T2 el cliente ve un daño en_proceso';
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_released_damages WHERE id = current_setting('t.dano_ajeno')::uuid),
         'T2 el cliente ve un daño de otra empresa';
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_released_damages WHERE id = current_setting('t.dano_arch')::uuid),
         'T2 el cliente ve un daño liberado pero archivado';
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_released_damages WHERE project_id <> ALL (current_setting('t.proy_cli')::uuid[])),
         'T2 client_released_damages da daños de proyectos que no son del cliente';
  -- fotos: la válida del daño liberado sí; la rechazada y la del daño en_proceso no
  ASSERT (SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM public.client_damage_photos
           WHERE damage_id IN (current_setting('t.dano_lib')::uuid, current_setting('t.dano_proc')::uuid))
       = ARRAY['78780000-0000-4000-8000-0000000000f1'::uuid],
         'T2 client_damage_photos no da solo la foto válida del daño liberado';
  ASSERT EXISTS (SELECT 1 FROM public.client_damage_photos
                  WHERE id = '78780000-0000-4000-8000-0000000000f1' AND damage_id = current_setting('t.dano_lib')::uuid
                    AND storage_path = 'prueba-78/lib.jpg' AND photo_type IS NOT NULL AND captured_at IS NOT NULL),
         'T2 la foto del daño liberado sale incompleta';
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_damage_photos
                      WHERE damage_id NOT IN (SELECT id FROM public.client_released_damages)),
         'T2 client_damage_photos da fotos de daños que el cliente no tiene liberados';
END $$;

-- T3 el cliente ya no lee las tablas internas directamente (todas tienen al menos una fila del daño liberado, que antes leía) ---
DO $$
DECLARE tabla text; n bigint;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['projects_backoffice', 'repair_damages', 'repair_damage_signoffs', 'repair_process_runs',
                               'repair_material_usage', 'repair_material_consumptions', 'damage_day_progress', 'process_runs',
                               'repair_damage_sections', 'photos'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', tabla) INTO n;
    ASSERT n = 0, format('T3 el cliente lee %s filas de %s', n, tabla);
  END LOOP;
END $$;

-- T4 el avance (SECURITY DEFINER) da los conteos reales de sus proyectos y nada de otra empresa -----------------------------------
DO $$
DECLARE hechos integer; total integer;
BEGIN
  SELECT t.done, t.total INTO hechos, total FROM public.project_repair_progress(ARRAY[current_setting('t.p1')::uuid]) t;
  ASSERT total = current_setting('t.p1_total')::int AND hechos = current_setting('t.p1_hechos')::int,
         format('T4 el avance de PE-0001-26 da %s/%s y debería dar %s/%s', hechos, total,
                current_setting('t.p1_hechos'), current_setting('t.p1_total'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_repair_progress(ARRAY[current_setting('t.otro')::uuid])),
         'T4 el cliente recibe el avance de un proyecto de otra empresa';
END $$;

-- T5 el cliente sigue leyendo su empresa, sus parques y servicios, y las tablas puente de sus proyectos -----------------------------
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.companies WHERE id = current_setting('t.acciona')::uuid AND name IS NOT NULL),
         'T5 el cliente ya no lee su empresa';
  ASSERT NOT EXISTS (SELECT 1 FROM public.companies WHERE id = current_setting('t.otra')::uuid), 'T5 el cliente lee la empresa ajena';
  ASSERT EXISTS (SELECT 1 FROM public.wind_farms WHERE id = current_setting('t.farm_p1')::uuid AND name IS NOT NULL),
         'T5 el cliente ya no lee el parque de sus proyectos';
  ASSERT EXISTS (SELECT 1 FROM public.services WHERE id = current_setting('t.svc_p1')::uuid AND name IS NOT NULL),
         'T5 el cliente ya no lee el servicio de sus proyectos';
  ASSERT (SELECT count(*) FROM public.project_turbines) = current_setting('t.n_pturb')::bigint
     AND current_setting('t.n_pturb')::int > 0, 'T5 el cliente no lee project_turbines de sus proyectos';
  ASSERT (SELECT count(*) FROM public.project_wind_farms) = current_setting('t.n_pwf')::bigint
     AND current_setting('t.n_pwf')::int > 0, 'T5 el cliente no lee project_wind_farms de sus proyectos';
END $$;
RESET ROLE;

-- T6 el supervisor (personal) sigue leyendo proyectos y reparaciones: el cambio solo afecta al cliente -------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.sup'), 'email', 'supervisor@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.projects_backoffice) > 0, 'T6 el supervisor dejó de leer projects_backoffice';
  ASSERT (SELECT count(*) FROM public.repair_damages) > 0, 'T6 el supervisor dejó de leer repair_damages';
  ASSERT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.dano_lib')::uuid),
         'T6 el supervisor dejó de leer repair_damage_signoffs';
  ASSERT EXISTS (SELECT 1 FROM public.damage_day_progress WHERE damage_id = current_setting('t.dano_lib')::uuid),
         'T6 el supervisor dejó de leer damage_day_progress';
  ASSERT EXISTS (SELECT 1 FROM public.photos WHERE id = '78780000-0000-4000-8000-0000000000f2'),
         'T6 el supervisor dejó de leer photos (con su comentario de rechazo)';
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_projects) AND NOT EXISTS (SELECT 1 FROM public.client_released_damages)
     AND NOT EXISTS (SELECT 1 FROM public.client_damage_photos),
         'T6 las vistas del cliente dan filas a quien no es cliente';
END $$;
RESET ROLE;

ROLLBACK;
