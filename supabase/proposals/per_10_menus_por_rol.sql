-- per_10_menus_por_rol.sql  (APLICADO en avances-norm-db 2026-12-21; pruebas 76, 50 y 46 en verde; 19 T2 en verde)
-- Etapa 1 de correcciones del portal (spec docs/superpowers/specs/2026-12-19-portal-correcciones-etapa1-design.md, 2026-12-20):
-- cada rol ve solo sus secciones y el cliente ve los proyectos de su empresa sin ver al equipo.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- 1) Módulo nuevo «menu»: permisos que solo deciden qué secciones del menú (y qué rutas) abre el portal; la RLS no los usa.
--    Fuente única: docker/local-db/modelo/permisos_menu.mjs (MENU_GRANTS, MENU_REVOKES); estas filas son las mismas.
-- 2) Calidad ya no captura reparaciones: se quita ('quality', 'repairs', 'capture'). Conserva projects:read y la revisión.
-- 3) Alcance del cliente: private.visible_project_ids() suma los proyectos cuyo client_id es la empresa de la que la cuenta es
--    contacto activo con rol client (mismo criterio que private.client_contact_id() / private.is_project_client() de cal_01).
--    Así el cliente lee esos proyectos en projects_backoffice y su avance (project_repair_progress, solo conteos). Las
--    reparaciones siguen igual: solo lo liberado (visible_damage_ids ya lo daba por is_project_client).
-- 4) El cliente no lee al equipo: las lecturas que cuelgan de visible_project_ids y exponen personas o equipos
--    (project_technicians, project_teams, role_assignments, project_role_events y sus miembros, notas semanales del equipo,
--    planeación) excluyen private.has_role('client'). Los nombres de supervisor/planner/coordinador viven en collaborators,
--    que solo lee el personal (private.is_staff()); el cliente no es personal, así que esos embebidos le llegan vacíos (lo
--    comprueba la prueba).
--    Siguen abiertas al cliente, para la ficha del proyecto: project_turbines, project_wind_farms, project_non_working_days.
-- 4b) El cliente lee el nombre de su empresa, sus parques y sus servicios (empresas, parques y servicios eran solo del personal):
--    políticas SELECT nuevas, solo con rol client y solo las filas a las que apuntan sus proyectos visibles.
-- Idempotente: se puede volver a correr completa (ON CONFLICT, CREATE OR REPLACE, DROP POLICY IF EXISTS).
--
-- Pruebas: docker/local-db/tests/76_per_10_menus_por_rol.sql

BEGIN;

-- 1) Permisos de menú ----------------------------------------------------------------------------------------------------------
INSERT INTO public.app_modules (code, name, hub) VALUES ('menu', 'Menú del portal', 'sis') ON CONFLICT DO NOTHING;
INSERT INTO public.module_actions (module_code, action, description) VALUES
  ('menu', 'projects',          'Ver Proyectos en el menú'),
  ('menu', 'reports_portal',    'Ver el Portal de reportes en el menú'),
  ('menu', 'wtg_generator',     'Ver el Generador WTG en el menú'),
  ('menu', 'catalogs',          'Ver Catálogos en el menú'),
  ('menu', 'my_repair_reports', 'Ver Mis informes de reparación en el menú')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_key, module_code, action)
SELECT r.role_key, 'menu', g.action
  FROM (VALUES
    ('projects',          ARRAY['ti_lead', 'ti_dev', 'direccion', 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas',
                                'comercial', 'gestor_doc', 'hr_admin', 'client']),
    ('reports_portal',    ARRAY['ti_lead', 'ti_dev', 'direccion', 'planner_palas', 'planner_mtto', 'supervisor', 'coord_palas',
                                'comercial', 'client']),
    ('wtg_generator',     ARRAY['ti_lead', 'ti_dev', 'planner_palas']),
    ('catalogs',          ARRAY['ti_lead', 'ti_dev', 'planner_palas', 'planner_mtto', 'coord_palas', 'quality', 'almacen']),
    ('my_repair_reports', ARRAY['repairer', 'auxiliar'])
  ) AS g(action, roles)
  CROSS JOIN LATERAL unnest(g.roles) AS r(role_key)
ON CONFLICT DO NOTHING;

-- 2) Calidad ya no captura reparaciones (MENU_REVOKES) ----------------------------------------------------------------------------
DELETE FROM public.role_permissions WHERE role_key = 'quality' AND module_code = 'repairs' AND action = 'capture';

-- 3) Alcance del cliente: lo de per_07 sin cambio + la rama «cliente» ------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.visible_project_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  WITH yo AS (
    SELECT (SELECT auth.uid()) AS uid, (SELECT private.my_collaborator_id()) AS colab,
           (SELECT private.has_permission('projects', 'read')) AS lee
  ), todos AS (   -- algún rol de la cuenta sin regla de alcance
    SELECT EXISTS (SELECT 1 FROM public.user_roles ur, yo WHERE ur.user_id = yo.uid
                    AND NOT EXISTS (SELECT 1 FROM private.role_project_scopes s WHERE s.role_key = ur.role_key)) AS si
  ), lineas AS (
    SELECT s.service_line FROM public.user_roles ur JOIN private.role_project_scopes s ON s.role_key = ur.role_key, yo
     WHERE ur.user_id = yo.uid AND s.scope = 'linea'
  ), equipo AS (   -- mismo criterio que private.is_project_team_member
    SELECT pt.project_id FROM public.project_technicians pt JOIN public.collaborators c ON c.id = pt.collaborator_id, yo
     WHERE pt.team_id IS NOT NULL AND pt.is_active AND c.user_id = yo.uid
  ), cliente AS (  -- per_10: empresas de las que la cuenta es contacto activo con rol client (criterio de private.client_contact_id)
    SELECT cc.company_id FROM public.company_contacts cc, yo
     WHERE cc.user_id = yo.uid AND cc.is_active AND (SELECT private.has_role('client'))
  )
  SELECT p.id FROM public.projects_backoffice p, yo, todos
   WHERE (yo.lee AND (todos.si OR p.service_line IN (SELECT service_line FROM lineas)))
      OR (yo.colab IS NOT NULL AND yo.colab IN (p.planner_id, p.supervisor_id, p.coordinator_id))
      OR p.id IN (SELECT project_id FROM equipo)
      OR p.client_id IN (SELECT company_id FROM cliente)
$$;

-- 4) El cliente no lee al equipo del proyecto --------------------------------------------------------------------------------------
ALTER POLICY "project_technicians_select" ON public.project_technicians
  USING (project_id IN (SELECT private.visible_project_ids()) AND NOT (SELECT private.has_role('client')));
ALTER POLICY "project_teams_select" ON public.project_teams
  USING (project_id IN (SELECT private.visible_project_ids()) AND NOT (SELECT private.has_role('client')));
ALTER POLICY "role_assignments_select" ON public.role_assignments
  USING (private.is_team_member(team_id)
         OR (project_id IN (SELECT private.visible_project_ids()) AND NOT (SELECT private.has_role('client'))));
ALTER POLICY "project_role_events_select" ON public.project_role_events
  USING (project_id IN (SELECT private.visible_project_ids()) AND NOT (SELECT private.has_role('client')));
ALTER POLICY "project_role_event_members_select" ON public.project_role_event_members
  USING (event_id IN (SELECT e.id FROM public.project_role_events e WHERE e.project_id IN (SELECT private.visible_project_ids()))
         AND NOT (SELECT private.has_role('client')));
ALTER POLICY "team_weekly_notes_select" ON public.team_weekly_notes
  USING (team_id IN (SELECT t.id FROM public.project_teams t WHERE t.project_id IN (SELECT private.visible_project_ids()))
         AND NOT (SELECT private.has_role('client')));
ALTER POLICY "planning_drafts_select" ON public.planning_drafts
  USING (project_id IN (SELECT private.visible_project_ids()) AND NOT (SELECT private.has_role('client')));
ALTER POLICY "planning_versions_select" ON public.planning_versions
  USING (project_id IN (SELECT private.visible_project_ids()) AND NOT (SELECT private.has_role('client')));

-- 4b) El cliente lee los catálogos que cuelgan de SUS proyectos (empresa, parque, servicio) ---------------------------------------
-- Políticas permisivas nuevas, solo para el rol client: las de los demás roles (is_staff, project_farms) quedan igual.
DROP POLICY IF EXISTS "companies_select_client" ON public.companies;
CREATE POLICY "companies_select_client" ON public.companies FOR SELECT TO authenticated
  USING ((SELECT private.has_role('client'))
         AND id IN (SELECT p.client_id FROM public.projects_backoffice p WHERE p.id IN (SELECT private.visible_project_ids())));
DROP POLICY IF EXISTS "services_select_client" ON public.services;
CREATE POLICY "services_select_client" ON public.services FOR SELECT TO authenticated
  USING ((SELECT private.has_role('client'))
         AND id IN (SELECT p.service_id FROM public.projects_backoffice p WHERE p.id IN (SELECT private.visible_project_ids())));
DROP POLICY IF EXISTS "farms_select_client" ON public.wind_farms;
CREATE POLICY "farms_select_client" ON public.wind_farms FOR SELECT TO authenticated
  USING ((SELECT private.has_role('client'))
         AND id IN (SELECT p.wind_farm_id FROM public.projects_backoffice p WHERE p.id IN (SELECT private.visible_project_ids())));

-- 5) Seguro: el personal sigue leyendo a colaboradores sin el rol cliente; las escrituras no se abren al cliente --------------------
DO $$ BEGIN
  ASSERT (SELECT qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'collaborators' AND policyname = 'collaborators_select')
         ~ 'is_staff\(', 'per_10: collaborators ya no se lee solo con is_staff (revisar que el cliente no vea nombres)';
  ASSERT NOT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_key = 'client' AND module_code = 'projects' AND action = 'write'),
         'per_10: el cliente tiene projects:write (las políticas FOR ALL le darían lectura del equipo)';
END $$;

COMMIT;

-- Reversa (solo Docker): volver a crear visible_project_ids() como en per_07 (sin la rama cliente), regresar las 8 políticas a
-- su USING de per_07 / la de role_assignments a «is_team_member(team_id) OR project_id IN visible_project_ids()», borrar
-- companies_select_client, services_select_client y farms_select_client, volver a dar ('quality', 'repairs', 'capture') y
-- borrar el módulo menu (DELETE FROM public.app_modules WHERE code = 'menu' borra en cascada sus acciones y role_permissions).
