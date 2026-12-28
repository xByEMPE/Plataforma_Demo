-- per_13_crear_proyecto_con_returning.sql  (APLICADO en avances-norm-db 2026-12-28; prueba 90 en verde. SOLO Docker; nunca la
-- nube sin aprobación)
-- Fallo (usuario, 2026-12-28): al crear un proyecto en el portal sale «new row violates row-level security policy for table
-- "projects_backoffice"», con cualquier cuenta (planner de palas, TI).
--
-- Causa: el portal inserta y pide el id de vuelta (INSERT … RETURNING id). Con RETURNING, Postgres exige que la fila nueva
-- también pase las políticas de lectura (SELECT y ALL). Esas políticas preguntan «id IN (SELECT private.visible_project_ids())»
-- y esa función vuelve a leer projects_backoffice con la foto de datos del inicio de la sentencia, donde la fila nueva todavía
-- no existe → la fila nueva nunca es visible → error. Sin RETURNING el INSERT pasa (solo cuenta el WITH CHECK).
--
-- Arreglo: las dos políticas de projects_backoffice revisan las columnas de la propia fila (línea, planner, supervisor,
-- coordinador, cliente) y el equipo del proyecto (project_technicians), sin volver a leer projects_backoffice. Quién ve qué no
-- cambia: los mismos criterios de private.visible_project_ids() (per_06/per_07/per_10) salen a ayudantes que usan las dos
-- partes, y visible_project_ids() se reescribe con ellos (una sola definición de cada criterio):
--   private.project_scope_all()      la cuenta tiene algún rol sin regla de alcance (ve todas las líneas)
--   private.my_project_lines()       líneas de servicio por alcance 'linea' (arreglo, vacío si no hay)
--   private.my_team_project_ids()    proyectos donde la cuenta es técnico activo con equipo
--   private.my_client_company_ids()  empresas de las que la cuenta es contacto activo con rol client
-- En las políticas cada ayudante va dentro de una subconsulta sin correlación ((SELECT …) o IN (SELECT …)): Postgres lo
-- calcula una vez por sentencia, no por fila.
-- Idempotente (CREATE OR REPLACE, DROP POLICY IF EXISTS). Verificación previa: aborta si las políticas no son las de la foto
-- del 2026-12-28 (salvo que per_13 ya esté aplicada).
--
-- Reversa: volver a crear las dos políticas con «id IN (SELECT private.visible_project_ids())» (texto en el punto 0) y la
-- definición anterior de visible_project_ids() (per_10); los ayudantes nuevos pueden quedarse.
-- Prueba: docker/local-db/tests/90_per_13_crear_proyecto_con_returning.sql

BEGIN;

-- 0) Verificación previa (deriva)
DO $$
DECLARE
  v_sel text; v_all text; v_chk text;
BEGIN
  SELECT regexp_replace(qual, '\s+', ' ', 'g') INTO v_sel FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'projects_backoffice' AND policyname = 'projects_backoffice_select';
  SELECT regexp_replace(qual, '\s+', ' ', 'g'), regexp_replace(with_check, '\s+', ' ', 'g') INTO v_all, v_chk FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'projects_backoffice' AND policyname = 'projects_backoffice_admin_write';
  IF v_sel LIKE '%project_scope_all%' AND v_all LIKE '%project_scope_all%' THEN
    IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'projects_backoffice') <> 2 THEN
      RAISE EXCEPTION 'per_13: projects_backoffice tiene otras políticas además de las dos esperadas';
    END IF;
    RAISE NOTICE 'per_13 ya aplicada: se vuelve a correr';
    RETURN;
  END IF;
  IF v_sel IS DISTINCT FROM '((id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (NOT ( SELECT private.has_role(''client''::text) AS has_role)))'
  THEN RAISE EXCEPTION 'per_13: projects_backoffice_select no es la de la foto del 2026-12-28: %', v_sel; END IF;
  IF v_all IS DISTINCT FROM '(( SELECT private.has_permission(''projects''::text, ''write''::text) AS has_permission) AND (id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))'
  THEN RAISE EXCEPTION 'per_13: projects_backoffice_admin_write (USING) no es la de la foto del 2026-12-28: %', v_all; END IF;
  IF v_chk IS DISTINCT FROM '( SELECT private.has_permission(''projects''::text, ''write''::text) AS has_permission)'
  THEN RAISE EXCEPTION 'per_13: projects_backoffice_admin_write (WITH CHECK) no es la de la foto del 2026-12-28: %', v_chk; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'projects_backoffice') <> 2 THEN
    RAISE EXCEPTION 'per_13: projects_backoffice tiene otras políticas además de las dos esperadas';
  END IF;
END $$;

-- 1) Ayudantes (mismos criterios que los CTE de visible_project_ids() de per_10)
CREATE OR REPLACE FUNCTION private.project_scope_all()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
                  WHERE ur.user_id = (SELECT auth.uid())
                    AND NOT EXISTS (SELECT 1 FROM private.role_project_scopes s WHERE s.role_key = ur.role_key));
$$;

CREATE OR REPLACE FUNCTION private.my_project_lines()
 RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT coalesce(array_agg(DISTINCT s.service_line) FILTER (WHERE s.service_line IS NOT NULL), '{}')
    FROM public.user_roles ur JOIN private.role_project_scopes s ON s.role_key = ur.role_key
   WHERE ur.user_id = (SELECT auth.uid()) AND s.scope = 'linea';
$$;

CREATE OR REPLACE FUNCTION private.my_team_project_ids()
 RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$   -- mismo criterio que private.is_project_team_member
  SELECT pt.project_id FROM public.project_technicians pt JOIN public.collaborators c ON c.id = pt.collaborator_id
   WHERE pt.team_id IS NOT NULL AND pt.is_active AND c.user_id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION private.my_client_company_ids()
 RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$   -- criterio de private.client_contact_id (per_10)
  SELECT cc.company_id FROM public.company_contacts cc
   WHERE cc.user_id = (SELECT auth.uid()) AND cc.is_active AND (SELECT private.has_role('client'));
$$;

REVOKE ALL ON FUNCTION private.project_scope_all(), private.my_project_lines(), private.my_team_project_ids(),
  private.my_client_company_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.project_scope_all(), private.my_project_lines(), private.my_team_project_ids(),
  private.my_client_company_ids() TO authenticated;

-- 2) visible_project_ids() con los mismos ayudantes (las demás tablas la siguen usando; aquí la fila ya existe)
CREATE OR REPLACE FUNCTION private.visible_project_ids()
 RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT p.id FROM public.projects_backoffice p
   WHERE ((SELECT private.has_permission('projects', 'read'))
          AND ((SELECT private.project_scope_all()) OR p.service_line IN (SELECT unnest(private.my_project_lines()))))
      OR (SELECT private.my_collaborator_id()) IN (p.planner_id, p.supervisor_id, p.coordinator_id)
      OR p.id IN (SELECT private.my_team_project_ids())
      OR p.client_id IN (SELECT private.my_client_company_ids());
$$;

-- 3) Políticas de projects_backoffice sobre la propia fila (sin volver a leer la tabla)
-- 3b) Se conserva además «id IN visible_project_ids()» (una subconsulta por sentencia, foto del inicio): en filas existentes
--     da lo mismo que el criterio por columnas, pero mantiene el UPDATE como antes. Con RETURNING o WHERE, Postgres revisa
--     también la fila NUEVA de un UPDATE contra estas políticas; solo por columnas, un planner que cambia la línea del
--     proyecto (o quita su propio nombre de responsable) quedaría rechazado, cosa que antes pasaba (auditoría del 28-dic).
DROP POLICY IF EXISTS projects_backoffice_select ON public.projects_backoffice;
CREATE POLICY projects_backoffice_select ON public.projects_backoffice FOR SELECT TO authenticated
USING (
  (    ((SELECT private.has_permission('projects', 'read'))
        AND ((SELECT private.project_scope_all()) OR service_line IN (SELECT unnest(private.my_project_lines()))))
    OR (SELECT private.my_collaborator_id()) IN (planner_id, supervisor_id, coordinator_id)
    OR id IN (SELECT private.my_team_project_ids())
    OR client_id IN (SELECT private.my_client_company_ids())
    OR id IN (SELECT private.visible_project_ids()))   -- 3b
  AND NOT (SELECT private.has_role('client'))
);

DROP POLICY IF EXISTS projects_backoffice_admin_write ON public.projects_backoffice;
CREATE POLICY projects_backoffice_admin_write ON public.projects_backoffice FOR ALL TO authenticated
USING (
  (SELECT private.has_permission('projects', 'write'))
  AND (    ((SELECT private.has_permission('projects', 'read'))
            AND ((SELECT private.project_scope_all()) OR service_line IN (SELECT unnest(private.my_project_lines()))))
        OR (SELECT private.my_collaborator_id()) IN (planner_id, supervisor_id, coordinator_id)
        OR id IN (SELECT private.my_team_project_ids())
        OR client_id IN (SELECT private.my_client_company_ids())
        OR id IN (SELECT private.visible_project_ids()))   -- 3b
)
WITH CHECK ((SELECT private.has_permission('projects', 'write')));

COMMIT;
