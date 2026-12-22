-- Pruebas de supabase/proposals/per_10_menus_por_rol.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/per_10_menus_por_rol.sql; sed '' docker/local-db/tests/76_per_10_menus_por_rol.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/76_per_10_menus_por_rol.sql
-- Cuentas del seed ficticio (docker/local-db/seed_ficticio_portal.sql): client@vindgroup.test (contacto de cliente) y
-- supervisor@vindgroup.test. Lo esperado se calcula aparte, como postgres (sin RLS).
-- Con per_11 (supabase/proposals/per_11_cliente_columnas_permitidas.sql, prueba 78) el cliente ya no lee projects_backoffice
-- ni repair_damages directamente: lo que ve de sus proyectos se comprueba en las vistas public.client_projects y
-- public.client_released_damages, y el avance en project_repair_progress.
-- El caso del cliente (T3–T4b) necesita una empresa con proyectos con daños, técnicos y responsables, y otra con daños; si la
-- base no la tiene (datos borrados el 21-dic), se salta con un aviso y siguen T1, T2 y T5.

BEGIN;

-- T1 permisos de menú: exactamente las filas de docker/local-db/modelo/permisos_menu.mjs (MENU_GRANTS) -------------------------
DO $$
DECLARE r record; roles text[];
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.app_modules WHERE code = 'menu'), 'T1 falta el módulo menu';
  ASSERT (SELECT array_agg(action ORDER BY action) FROM public.module_actions WHERE module_code = 'menu')
       = ARRAY['catalogs', 'my_repair_reports', 'projects', 'reports_portal', 'wtg_generator'], 'T1 las acciones del módulo menu no son las 5';
  FOR r IN SELECT * FROM (VALUES
    ('projects',          ARRAY['client', 'comercial', 'coord_palas', 'direccion', 'gestor_doc', 'hr_admin', 'planner_mtto',
                                'planner_palas', 'supervisor', 'ti_dev', 'ti_lead']),
    ('reports_portal',    ARRAY['client', 'comercial', 'coord_palas', 'direccion', 'planner_mtto', 'planner_palas', 'supervisor',
                                'ti_dev', 'ti_lead']),
    ('wtg_generator',     ARRAY['planner_palas', 'ti_dev', 'ti_lead']),
    ('catalogs',          ARRAY['almacen', 'coord_palas', 'planner_mtto', 'planner_palas', 'quality', 'ti_dev', 'ti_lead']),
    ('my_repair_reports', ARRAY['auxiliar', 'repairer'])
  ) AS x(accion, esperados) LOOP
    SELECT array_agg(role_key ORDER BY role_key) INTO roles
      FROM public.role_permissions WHERE module_code = 'menu' AND action = r.accion;
    ASSERT roles = r.esperados, format('T1 menu:%s lo tienen %s y debería ser %s', r.accion, roles, r.esperados);
  END LOOP;
END $$;

-- T2 Calidad ya no captura reparaciones, pero conserva Proyectos y la revisión ------------------------------------------------
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_key = 'quality' AND module_code = 'repairs' AND action = 'capture'),
         'T2 Calidad sigue con repairs:capture';
  ASSERT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_key = 'quality' AND module_code = 'projects' AND action = 'read'),
         'T2 Calidad perdió projects:read';
  ASSERT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_key = 'quality' AND module_code = 'repair_reviews' AND action = 'approve'),
         'T2 Calidad perdió repair_reviews:approve';
  ASSERT (SELECT count(*) FROM public.role_permissions WHERE module_code = 'repairs' AND action = 'capture') > 0,
         'T2 se borró repairs:capture de otros roles';
END $$;

-- Caso del cliente: empresa A = la que más proyectos tiene con daños, técnicos y responsables; B = otra con daños. El contacto
-- de client@vindgroup.test se pasa a A (se revierte al final).
SELECT set_config('t.cliente', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true),
       set_config('t.empresa_a', (SELECT p.client_id::text FROM public.projects_backoffice p
                                   WHERE p.client_id IS NOT NULL AND num_nonnulls(p.planner_id, p.supervisor_id, p.coordinator_id) > 0
                                     AND EXISTS (SELECT 1 FROM public.repair_damages d WHERE d.project_id = p.id)
                                     AND EXISTS (SELECT 1 FROM public.project_technicians t WHERE t.project_id = p.id)
                                   GROUP BY p.client_id ORDER BY count(*) DESC, p.client_id LIMIT 1), true);
SELECT set_config('t.empresa_b', (SELECT p.client_id::text FROM public.projects_backoffice p
                                   WHERE p.client_id IS NOT NULL AND p.client_id::text <> current_setting('t.empresa_a')
                                     AND EXISTS (SELECT 1 FROM public.repair_damages d WHERE d.project_id = p.id)
                                   GROUP BY p.client_id ORDER BY count(*) DESC, p.client_id LIMIT 1), true);
SELECT coalesce(current_setting('t.empresa_a', true), '') <> '' AND coalesce(current_setting('t.empresa_b', true), '') <> ''
       AS hay_caso_cliente \gset
\if :hay_caso_cliente
SELECT set_config('t.proy_a', (SELECT array_agg(id ORDER BY id)::text FROM public.projects_backoffice
                                 WHERE client_id::text = current_setting('t.empresa_a')), true),
       set_config('t.proy_b', (SELECT array_agg(id ORDER BY id)::text FROM public.projects_backoffice
                                 WHERE client_id::text = current_setting('t.empresa_b')), true);
SELECT set_config('t.tec_a', (SELECT count(*)::text FROM public.project_technicians
                               WHERE project_id = ANY (current_setting('t.proy_a')::uuid[])), true),
       set_config('t.resp_a', (SELECT count(DISTINCT c.id)::text FROM public.projects_backoffice p
                                JOIN public.collaborators c ON c.id IN (p.planner_id, p.supervisor_id, p.coordinator_id)
                                WHERE p.id = ANY (current_setting('t.proy_a')::uuid[])), true),
       set_config('t.hechos_a', (SELECT count(*) FILTER (WHERE status = 'finalizado')::text FROM public.repair_damages
                                  WHERE project_id = ANY (current_setting('t.proy_a')::uuid[])), true),
       set_config('t.total_a', (SELECT count(*)::text FROM public.repair_damages
                                 WHERE project_id = ANY (current_setting('t.proy_a')::uuid[])), true);
-- Catálogos que cuelgan de los proyectos: los de A, y los de B que no comparte con A. Los parques que el cliente ya leía
-- por la plataforma anterior (project_access → project_farms, per_09) no cuentan como «de B».
SELECT set_config('t.svc_a', (SELECT coalesce(array_agg(DISTINCT service_id), '{}')::text FROM public.projects_backoffice
                               WHERE id = ANY (current_setting('t.proy_a')::uuid[]) AND service_id IS NOT NULL), true),
       set_config('t.farm_a', (SELECT coalesce(array_agg(DISTINCT wind_farm_id), '{}')::text FROM public.projects_backoffice
                                WHERE id = ANY (current_setting('t.proy_a')::uuid[]) AND wind_farm_id IS NOT NULL), true);
SELECT set_config('t.svc_b', (SELECT coalesce(array_agg(DISTINCT service_id), '{}')::text FROM public.projects_backoffice
                               WHERE id = ANY (current_setting('t.proy_b')::uuid[]) AND service_id IS NOT NULL
                                 AND service_id <> ALL (current_setting('t.svc_a')::uuid[])), true),
       set_config('t.farm_b', (SELECT coalesce(array_agg(DISTINCT wind_farm_id), '{}')::text FROM public.projects_backoffice
                                WHERE id = ANY (current_setting('t.proy_b')::uuid[]) AND wind_farm_id IS NOT NULL
                                  AND wind_farm_id <> ALL (current_setting('t.farm_a')::uuid[])
                                  AND wind_farm_id NOT IN (SELECT pf.farm_id FROM public.project_farms pf JOIN public.project_access pa
                                                             ON pa.project_id = pf.project_id
                                                           WHERE pa.user_id = current_setting('t.cliente')::uuid)), true);
-- per_11: lo que el cliente debe ver en las vistas, y los colaboradores (responsables y técnicos de A) que no debe leer
SELECT set_config('t.nombres_a', (SELECT string_agg(concat_ws('|', p.id, c.name, f.name, s.name), ';' ORDER BY p.id)
                                   FROM public.projects_backoffice p
                                   LEFT JOIN public.companies c ON c.id = p.client_id
                                   LEFT JOIN public.wind_farms f ON f.id = p.wind_farm_id
                                   LEFT JOIN public.services s ON s.id = p.service_id
                                  WHERE p.id = ANY (current_setting('t.proy_a')::uuid[])), true),
       set_config('t.lib_a', (SELECT coalesce(array_agg(d.id ORDER BY d.id), '{}')::text FROM public.repair_damages d
                               WHERE d.project_id = ANY (current_setting('t.proy_a')::uuid[]) AND NOT d.is_archived
                                 AND private.repair_released(d.id)), true),
       set_config('t.resp_ids_a', (SELECT coalesce(array_agg(DISTINCT c.id), '{}')::text FROM public.projects_backoffice p
                                    JOIN public.collaborators c ON c.id IN (p.planner_id, p.supervisor_id, p.coordinator_id)
                                    WHERE p.id = ANY (current_setting('t.proy_a')::uuid[])), true),
       set_config('t.tec_ids_a', (SELECT coalesce(array_agg(DISTINCT pt.collaborator_id), '{}')::text FROM public.project_technicians pt
                                   WHERE pt.project_id = ANY (current_setting('t.proy_a')::uuid[])), true);

DO $$ BEGIN
  ASSERT cardinality(current_setting('t.svc_a')::uuid[]) > 0 AND cardinality(current_setting('t.farm_a')::uuid[]) > 0,
         'datos: los proyectos de A no tienen servicio ni parque';
  ASSERT cardinality(current_setting('t.farm_b')::uuid[]) > 0, 'datos: B no tiene parques propios';
  ASSERT current_setting('t.cliente') <> '', 'datos: falta la cuenta client@vindgroup.test (seed ficticio)';
  ASSERT current_setting('t.empresa_a') <> '' AND current_setting('t.empresa_b') <> '', 'datos: faltan empresas con proyectos y daños';
  ASSERT current_setting('t.tec_a')::int > 0 AND current_setting('t.resp_a')::int > 0, 'datos: la empresa A no tiene técnicos ni responsables';
  ASSERT current_setting('t.total_a')::int > 0, 'datos: la empresa A no tiene daños';
  ASSERT EXISTS (SELECT 1 FROM public.company_contacts WHERE user_id = current_setting('t.cliente')::uuid AND is_active),
         'datos: el cliente no es contacto activo de ninguna empresa';
END $$;

UPDATE public.company_contacts SET company_id = current_setting('t.empresa_a')::uuid
 WHERE user_id = current_setting('t.cliente')::uuid;

SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

-- T3 el cliente ve los proyectos de su empresa (A) y ninguno de B (en client_projects; projects_backoffice directo ya no, per_11);
-- de las reparaciones, solo las liberadas de A; el avance le da los conteos de A ----------------------------------------------
DO $$
DECLARE a uuid[] := current_setting('t.proy_a')::uuid[]; b uuid[] := current_setting('t.proy_b')::uuid[];
        filas bigint; hechos bigint; total bigint;
BEGIN
  ASSERT (SELECT count(*) FROM private.visible_project_ids() v WHERE v = ANY (a)) = cardinality(a),
         'T3 visible_project_ids() no da todos los proyectos de la empresa del cliente';
  ASSERT NOT EXISTS (SELECT 1 FROM private.visible_project_ids() v WHERE v <> ALL (a)),
         'T3 visible_project_ids() da al cliente proyectos de otra empresa';
  ASSERT (SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM public.client_projects) = a,
         'T3 el cliente no ve en client_projects (solo) los proyectos de su empresa';
  ASSERT NOT EXISTS (SELECT 1 FROM public.client_projects WHERE id = ANY (b)), 'T3 el cliente ve proyectos de la empresa B';
  ASSERT (SELECT count(*) FROM public.projects_backoffice) = 0, 'T3 el cliente lee projects_backoffice directamente (per_11)';
  ASSERT (SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM public.client_released_damages) = current_setting('t.lib_a')::uuid[],
         'T3 client_released_damages no da (solo) las reparaciones liberadas de la empresa del cliente';
  SELECT count(*), coalesce(sum(t.done), 0), coalesce(sum(t.total), 0) INTO filas, hechos, total
    FROM public.project_repair_progress(a || b) t;
  ASSERT filas > 0 AND hechos = current_setting('t.hechos_a')::bigint AND total = current_setting('t.total_a')::bigint,
         format('T3 el avance del cliente da %s/%s y debería dar %s/%s', hechos, total, current_setting('t.hechos_a'), current_setting('t.total_a'));
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_repair_progress(b) t), 'T3 el cliente recibe el avance de la empresa B';
END $$;

-- T3b el cliente lee el nombre de su empresa, de sus parques y de sus servicios (los embebidos client/farm/service del front),
-- y nada de lo que solo es de otra empresa ------------------------------------------------------------------------------------
DO $$
DECLARE svc_a uuid[] := current_setting('t.svc_a')::uuid[]; farm_a uuid[] := current_setting('t.farm_a')::uuid[];
        svc_b uuid[] := current_setting('t.svc_b')::uuid[]; farm_b uuid[] := current_setting('t.farm_b')::uuid[];
BEGIN
  ASSERT (SELECT array_agg(id) FROM public.companies WHERE name IS NOT NULL) = ARRAY[current_setting('t.empresa_a')::uuid],
         'T3b el cliente no lee solo el nombre de su empresa';
  ASSERT NOT EXISTS (SELECT 1 FROM public.companies WHERE id = current_setting('t.empresa_b')::uuid), 'T3b el cliente lee la empresa B';
  ASSERT (SELECT count(*) FROM public.services WHERE id = ANY (svc_a) AND name IS NOT NULL) = cardinality(svc_a),
         'T3b el cliente no lee los servicios de sus proyectos';
  ASSERT NOT EXISTS (SELECT 1 FROM public.services WHERE id <> ALL (svc_a)), 'T3b el cliente lee servicios que no son de sus proyectos';
  ASSERT NOT EXISTS (SELECT 1 FROM public.services WHERE id = ANY (svc_b)), 'T3b el cliente lee servicios de la empresa B';
  ASSERT (SELECT count(*) FROM public.wind_farms WHERE id = ANY (farm_a) AND name IS NOT NULL) = cardinality(farm_a),
         'T3b el cliente no lee los parques de sus proyectos';
  ASSERT NOT EXISTS (SELECT 1 FROM public.wind_farms WHERE id = ANY (farm_b)), 'T3b el cliente lee parques de la empresa B';
  -- lo que lee el front (per_11): cada proyecto de A con el nombre de su empresa, parque y servicio, igual que como postgres
  ASSERT (SELECT string_agg(concat_ws('|', id, client_name, park_name, service_name), ';' ORDER BY id) FROM public.client_projects)
       = current_setting('t.nombres_a'),
         'T3b client_projects no da los proyectos del cliente con el nombre de su empresa, parque y servicio';
END $$;

-- T4 el cliente no lee el equipo: ni técnicos, ni equipos, ni responsables (los embebidos supervisor/planner/coordinator del
-- front, LIST_SELECT/DETAIL_SELECT de projectsRepository.js, vuelven sin nombre) ----------------------------------------------
DO $$
DECLARE a uuid[] := current_setting('t.proy_a')::uuid[];
BEGIN
  ASSERT (SELECT count(*) FROM public.project_technicians WHERE project_id = ANY (a)) = 0, 'T4 el cliente lee project_technicians';
  ASSERT (SELECT count(*) FROM public.project_teams WHERE project_id = ANY (a)) = 0, 'T4 el cliente lee project_teams';
  ASSERT (SELECT count(*) FROM public.role_assignments WHERE project_id = ANY (a)) = 0, 'T4 el cliente lee role_assignments';
  ASSERT (SELECT count(*) FROM public.project_role_events WHERE project_id = ANY (a)) = 0, 'T4 el cliente lee project_role_events';
  ASSERT (SELECT count(*) FROM public.project_role_event_members) = 0, 'T4 el cliente lee project_role_event_members';
  ASSERT (SELECT count(*) FROM public.team_weekly_notes) = 0, 'T4 el cliente lee team_weekly_notes';
  ASSERT (SELECT count(*) FROM public.planning_drafts) = 0 AND (SELECT count(*) FROM public.planning_versions) = 0,
         'T4 el cliente lee la planeación';
  -- per_11: client_projects no trae ids de personas (prueba 78 T1); los colaboradores responsables y técnicos de A, calculados
  -- como postgres, no los lee por ningún lado
  ASSERT (SELECT count(*) FROM public.collaborators WHERE id = ANY (current_setting('t.resp_ids_a')::uuid[])) = 0,
         'T4 el cliente lee el nombre de supervisor, planner o coordinador';
  ASSERT (SELECT count(*) FROM public.collaborators WHERE id = ANY (current_setting('t.tec_ids_a')::uuid[])) = 0,
         'T4 el cliente lee nombres de técnicos';
END $$;
RESET ROLE;

-- T4b contacto inactivo → nada (en T3 el mismo cliente sí veía los proyectos de A)
UPDATE public.company_contacts SET is_active = false WHERE user_id = current_setting('t.cliente')::uuid;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.client_projects) = 0, 'T4b un contacto inactivo sigue viendo proyectos';
  ASSERT (SELECT count(*) FROM public.client_released_damages) = 0, 'T4b un contacto inactivo sigue viendo reparaciones';
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_repair_progress(current_setting('t.proy_a')::uuid[])),
         'T4b un contacto inactivo sigue recibiendo el avance';
END $$;
RESET ROLE;
\else
DO $$ BEGIN
  RAISE NOTICE 'T3–T4b omitidas: no hay una empresa con proyectos con daños, técnicos y responsables y otra con daños (datos borrados el 21-dic)';
END $$;
\endif

-- T5 el supervisor ve lo mismo que con per_07 (línea PALAS, donde es responsable y su equipo) y sí lee los técnicos ------------
SELECT set_config('t.sup', (SELECT id::text FROM auth.users WHERE email = 'supervisor@vindgroup.test'), true);
SELECT set_config('t.sup_esperado', (
  WITH colab AS (SELECT c.id FROM public.collaborators c WHERE c.user_id = current_setting('t.sup')::uuid LIMIT 1),
       equipo AS (SELECT pt.project_id FROM public.project_technicians pt JOIN public.collaborators c ON c.id = pt.collaborator_id
                   WHERE pt.team_id IS NOT NULL AND pt.is_active AND c.user_id = current_setting('t.sup')::uuid)
  SELECT coalesce(array_agg(p.id ORDER BY p.id), '{}')::text FROM public.projects_backoffice p
   WHERE p.service_line = 'PALAS'
      OR (SELECT id FROM colab) IN (p.planner_id, p.supervisor_id, p.coordinator_id)
      OR p.id IN (SELECT project_id FROM equipo)), true);
SELECT set_config('t.sup_tec', (SELECT count(*)::text FROM public.project_technicians
                                 WHERE project_id = ANY (current_setting('t.sup_esperado')::uuid[])), true),
       set_config('t.n_empresas', (SELECT count(*)::text FROM public.companies), true),
       set_config('t.n_servicios', (SELECT count(*)::text FROM public.services), true),
       set_config('t.n_parques', (SELECT count(*)::text FROM public.wind_farms), true);
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.sup'), 'email', 'supervisor@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE visto uuid[];
BEGIN
  ASSERT current_setting('t.sup') <> '', 'datos: falta la cuenta supervisor@vindgroup.test (seed ficticio)';
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO visto FROM public.projects_backoffice;
  ASSERT visto = current_setting('t.sup_esperado')::uuid[],
         format('T5 el supervisor ve %s proyectos y debería ver %s', cardinality(visto), cardinality(current_setting('t.sup_esperado')::uuid[]));
  ASSERT (SELECT count(*) FROM public.project_technicians) = current_setting('t.sup_tec')::bigint,
         'T5 el supervisor dejó de leer los técnicos de sus proyectos';
  ASSERT (SELECT count(*) FROM public.companies) = current_setting('t.n_empresas')::bigint
     AND (SELECT count(*) FROM public.services) = current_setting('t.n_servicios')::bigint
     AND (SELECT count(*) FROM public.wind_farms) = current_setting('t.n_parques')::bigint,
         'T5 el supervisor (personal) dejó de leer todos los catálogos';
END $$;
RESET ROLE;

ROLLBACK;
