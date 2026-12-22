-- per_11_cliente_columnas_permitidas.sql  (APLICADO en avances-norm-db 2026-12-22; prueba 78 en verde)
-- Etapa 1b de correcciones del portal (spec docs/superpowers/specs/2026-12-21-portal-correcciones-etapa1b-design.md, sección A):
-- el cliente ve sus proyectos sin nada interno, y la base no se lo entrega aunque lo pida por la API.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- Por qué: con per_10 el cliente lee projects_backoffice y repair_damages completos (fila visible = todas las columnas), así
-- que comments, return_reason, rejection_*, workflow_state, responsables, section_comments o quality_control le llegan por
-- PostgREST aunque el front no los muestre. La RLS filtra filas, no columnas.
--
-- 1) private.client_project_ids(): proyectos de las empresas de las que la cuenta es contacto activo con rol client (mismo
--    criterio que el CTE «cliente» de private.visible_project_ids(), per_10). private.client_project_refs(): empresa, parque y
--    servicio de esos proyectos, para las políticas de catálogos (SECURITY DEFINER: no pasan por la RLS de projects_backoffice).
-- 2) Vistas del cliente con columnas permitidas (dueño postgres, security_barrier; filtran ellas mismas por cliente):
--    public.client_projects, public.client_released_damages (solo daños liberados, private.repair_released, y no archivados) y
--    public.client_damage_photos (fotos de la app, tabla photos, de esos daños liberados; sin comentarios ni revisión).
-- 3) El cliente deja de leer directamente projects_backoffice y las tablas de reparación (repair_damages, firmas, procesos,
--    materiales, consumos, avance diario, secciones) y photos (trae comment, rejection_comment, review_status, reviewed_by): a la
--    condición vigente de cada política SELECT (copiada de pg_policies el 2026-12-22, sin quitar ramas) se le añade
--    AND NOT private.has_role('client'). repair_photos, repair_damage_photos y repair_blade_photos no tienen columnas de
--    comentarios o revisión y no cambian (decisión 8 de la spec, revisada el 22-dic).
-- 4) companies/services/farms_select_client leen de private.client_project_refs() (si no, quedan vacías al perder el cliente
--    la lectura directa de projects_backoffice).
-- 5) public.project_repair_progress(uuid[]) ya filtra por private.visible_project_ids() (SECURITY DEFINER): no cambia; se
--    comprueba abajo.
-- Idempotente: se puede volver a correr completa (CREATE OR REPLACE, DROP POLICY IF EXISTS).
--
-- Pruebas: docker/local-db/tests/78_per_11_cliente_columnas_permitidas.sql

BEGIN;

-- 1) Proyectos del cliente ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.client_project_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p.id FROM public.projects_backoffice p
   WHERE p.client_id IN (SELECT cc.company_id FROM public.company_contacts cc
                          WHERE cc.user_id = (SELECT auth.uid()) AND cc.is_active AND (SELECT private.has_role('client')))
$$;

CREATE OR REPLACE FUNCTION private.client_project_refs() RETURNS TABLE (client_id uuid, wind_farm_id uuid, service_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT p.client_id, p.wind_farm_id, p.service_id FROM public.projects_backoffice p
   WHERE p.id IN (SELECT private.client_project_ids())
$$;

REVOKE ALL ON FUNCTION private.client_project_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.client_project_refs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.client_project_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION private.client_project_refs() TO authenticated;

-- 2) Vistas con columnas permitidas ------------------------------------------------------------------------------------------------
-- Sin security_invoker: leen como su dueño (postgres) y el filtro por cliente va en el WHERE.
CREATE OR REPLACE VIEW public.client_projects WITH (security_barrier = true) AS
SELECT p.id, p.code, p.name,
       c.name AS client_name,
       f.name AS park_name, f.city AS park_city, f.state_code AS park_state,
       s.name AS service_name, p.service_line,
       p.start_date, p.end_date, p.actual_start_date, p.actual_end_date,
       p.turbines_planned_norm AS turbines_planned
  FROM public.projects_backoffice p
  LEFT JOIN public.companies c ON c.id = p.client_id
  LEFT JOIN public.wind_farms f ON f.id = p.wind_farm_id
  LEFT JOIN public.services s ON s.id = p.service_id
 WHERE (SELECT private.has_role('client')) AND p.id IN (SELECT private.client_project_ids());

CREATE OR REPLACE VIEW public.client_released_damages WITH (security_barrier = true) AS
SELECT d.id, d.project_id,
       coalesce(t.name, d.legacy_turbine_name) AS turbine_name,
       d.blade_position::text AS blade_position,
       l.code AS location_code,
       dt.name AS damage_type,
       coalesce(d.finalized_at, d.updated_at) AS released_at
  FROM public.repair_damages d
  LEFT JOIN public.wind_turbines t ON t.id = d.turbine_id
  LEFT JOIN public.repair_locations l ON l.id = d.location_id
  LEFT JOIN public.repair_damage_types dt ON dt.id = d.damage_type_id
 WHERE (SELECT private.has_role('client')) AND d.project_id IN (SELECT private.client_project_ids())
   AND NOT d.is_archived AND private.repair_released(d.id);

-- Fotos de la app (photos) de los daños liberados: sin comment, rejection_comment, revisión, autor, GPS ni marca de agua; fuera
-- las inactivas y las rechazadas por Calidad.
CREATE OR REPLACE VIEW public.client_damage_photos WITH (security_barrier = true) AS
SELECT ph.id, ph.damage_id, ph.storage_path,
       pt.name AS photo_type,
       ph.captured_at
  FROM public.photos ph
  JOIN public.repair_damages d ON d.id = ph.damage_id
  LEFT JOIN public.repair_photo_types pt ON pt.id = ph.photo_type_id
 WHERE (SELECT private.has_role('client')) AND d.project_id IN (SELECT private.client_project_ids())
   AND NOT d.is_archived AND private.repair_released(d.id)
   AND coalesce(ph.is_active, true) AND ph.review_status IS DISTINCT FROM 'REJECTED';

ALTER VIEW public.client_projects OWNER TO postgres;
ALTER VIEW public.client_released_damages OWNER TO postgres;
ALTER VIEW public.client_damage_photos OWNER TO postgres;
REVOKE ALL ON public.client_projects, public.client_released_damages, public.client_damage_photos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.client_projects, public.client_released_damages, public.client_damage_photos TO authenticated;

-- 3) El cliente no lee directamente las tablas internas -------------------------------------------------------------------------
-- Condición vigente (pg_policies, 2026-12-22) + AND NOT has_role('client'). Todas son PERMISSIVE, FOR SELECT, TO authenticated.
DROP POLICY IF EXISTS "projects_backoffice_select" ON public.projects_backoffice;
CREATE POLICY "projects_backoffice_select" ON public.projects_backoffice FOR SELECT TO authenticated
  USING ((id IN (SELECT private.visible_project_ids())) AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "repair_damages_select" ON public.repair_damages;
CREATE POLICY "repair_damages_select" ON public.repair_damages FOR SELECT TO authenticated
  USING ((id IN (SELECT private.visible_damage_ids())) AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "repair_damage_signoffs_select" ON public.repair_damage_signoffs;
CREATE POLICY "repair_damage_signoffs_select" ON public.repair_damage_signoffs FOR SELECT TO authenticated
  USING ((damage_id IN (SELECT private.visible_damage_ids())) AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "repair_process_runs_select" ON public.repair_process_runs;
CREATE POLICY "repair_process_runs_select" ON public.repair_process_runs FOR SELECT TO authenticated
  USING ((damage_id IN (SELECT private.visible_damage_ids())) AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "repair_material_usage_select" ON public.repair_material_usage;
CREATE POLICY "repair_material_usage_select" ON public.repair_material_usage FOR SELECT TO authenticated
  USING ((damage_id IN (SELECT private.visible_damage_ids())) AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "repair_material_consumptions_select" ON public.repair_material_consumptions;
CREATE POLICY "repair_material_consumptions_select" ON public.repair_material_consumptions FOR SELECT TO authenticated
  USING ((private.is_project_team_member(project_id)
          OR (damage_id IN (SELECT private.visible_damage_ids()))
          OR ((SELECT private.has_permission('warehouse', 'read')) AND (project_id IN (SELECT private.visible_project_ids()))))
         AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "damage_day_progress_select" ON public.damage_day_progress;
CREATE POLICY "damage_day_progress_select" ON public.damage_day_progress FOR SELECT TO authenticated
  USING ((private.is_project_team_member(project_id) OR (damage_id IN (SELECT private.visible_damage_ids())))
         AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "process_runs_select" ON public.process_runs;
CREATE POLICY "process_runs_select" ON public.process_runs FOR SELECT TO authenticated
  USING ((private.is_damage_member(damage_id) OR (damage_id IN (SELECT private.visible_damage_ids())))
         AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "repair_damage_sections_select" ON public.repair_damage_sections;
CREATE POLICY "repair_damage_sections_select" ON public.repair_damage_sections FOR SELECT TO authenticated
  USING ((damage_id IN (SELECT private.visible_damage_ids())) AND NOT (SELECT private.has_role('client')));

DROP POLICY IF EXISTS "photos_select" ON public.photos;
CREATE POLICY "photos_select" ON public.photos FOR SELECT TO authenticated
  USING ((private.is_project_team_member(project_id)
          OR ((damage_id IS NOT NULL) AND (damage_id IN (SELECT private.visible_damage_ids())))
          OR ((report_id IS NOT NULL) AND (report_id IN (SELECT private.visible_daily_report_ids())))
          OR ((damage_id IS NULL) AND (report_id IS NULL) AND (project_id IN (SELECT private.repair_project_ids()))))
         AND NOT (SELECT private.has_role('client')));

-- 4) Catálogos del cliente sin pasar por la RLS de projects_backoffice --------------------------------------------------------
DROP POLICY IF EXISTS "companies_select_client" ON public.companies;
CREATE POLICY "companies_select_client" ON public.companies FOR SELECT TO authenticated
  USING ((SELECT private.has_role('client')) AND id IN (SELECT r.client_id FROM private.client_project_refs() r));
DROP POLICY IF EXISTS "services_select_client" ON public.services;
CREATE POLICY "services_select_client" ON public.services FOR SELECT TO authenticated
  USING ((SELECT private.has_role('client')) AND id IN (SELECT r.service_id FROM private.client_project_refs() r));
DROP POLICY IF EXISTS "farms_select_client" ON public.wind_farms;
CREATE POLICY "farms_select_client" ON public.wind_farms FOR SELECT TO authenticated
  USING ((SELECT private.has_role('client')) AND id IN (SELECT r.wind_farm_id FROM private.client_project_refs() r));

-- 5) Seguros: el avance sigue filtrado; las políticas FOR ALL no le abren lectura al cliente -------------------------------------
DO $$ BEGIN
  ASSERT (SELECT p.prosecdef AND pg_get_functiondef(p.oid) ~ 'visible_project_ids\(\)'
            FROM pg_proc p WHERE p.oid = 'public.project_repair_progress(uuid[])'::regprocedure),
         'per_11: project_repair_progress ya no es SECURITY DEFINER filtrado por visible_project_ids()';
  ASSERT NOT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_key = 'client'
                      AND (module_code, action) IN (('projects', 'write'), ('repair_reviews', 'approve'))),
         'per_11: el cliente tiene projects:write o repair_reviews:approve (las políticas FOR ALL le darían lectura directa)';
END $$;

COMMIT;

-- Reversa (solo Docker): DROP VIEW public.client_damage_photos, public.client_released_damages, public.client_projects; volver a
-- crear las 10 políticas SELECT del punto 3 (las 9 de reparación y photos_select) sin «AND NOT (SELECT private.has_role('client'))»; volver a crear companies/services/farms_select_client
-- como en per_10 (subconsulta a projects_backoffice con visible_project_ids()); DROP FUNCTION private.client_project_refs(),
-- private.client_project_ids().
