-- nube_03_politicas_plataforma_vieja.sql
-- Solo para la migración de Supabase de pruebas; en Docker no se aplica.
-- Paso previo 3a de docs/MIGRACION_NUBE_PRUEBAS.md (después de staff_04: usa private.readable_project_ids() y
-- private.writable_project_ids(), que crea staff_01). Ensayado en docs/ENSAYO_MIGRACION_NUBE.md.
--
-- Por qué: las 18 políticas de lectura y escritura de la plataforma vieja de inspección (projects, turbines, blades, captures,
-- findings) están en la nube escritas con private.can_read_project(…) / private.can_write_project(…) por renglón; en Docker
-- (capa de producción, docker/local-db/prod_baseline/10_prod_layer.sql) con IN (SELECT private.readable_project_ids()) /
-- IN (SELECT private.writable_project_ids()). Deciden lo mismo (per_09 reescribe las cuatro funciones juntas), pero la
-- verificación previa de per_12 compara el texto con la foto de Docker y abortaría. Se reescriben con el texto de Docker
-- (que además evalúa el conjunto una sola vez por consulta). per_12 vuelve a escribir después las 5 de lectura.
-- Idempotente: se puede volver a correr.

BEGIN;

DO $$ BEGIN
  IF to_regprocedure('private.readable_project_ids()') IS NULL OR to_regprocedure('private.writable_project_ids()') IS NULL THEN
    RAISE EXCEPTION 'nube_03: faltan private.readable_project_ids() / private.writable_project_ids() (correr después de staff_01)';
  END IF;
END $$;

-- projects
DROP POLICY IF EXISTS projects_select ON public.projects;
CREATE POLICY projects_select ON public.projects AS PERMISSIVE FOR SELECT TO authenticated
  USING (id IN (SELECT private.readable_project_ids()) OR created_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS projects_update ON public.projects;
CREATE POLICY projects_update ON public.projects AS PERMISSIVE FOR UPDATE TO authenticated
  USING (id IN (SELECT private.writable_project_ids())) WITH CHECK (id IN (SELECT private.writable_project_ids()));

-- turbines
DROP POLICY IF EXISTS turbines_select ON public.turbines;
CREATE POLICY turbines_select ON public.turbines AS PERMISSIVE FOR SELECT TO authenticated
  USING (project_id IN (SELECT private.readable_project_ids()));
DROP POLICY IF EXISTS turbines_insert ON public.turbines;
CREATE POLICY turbines_insert ON public.turbines AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (project_id IN (SELECT private.writable_project_ids()));
DROP POLICY IF EXISTS turbines_update ON public.turbines;
CREATE POLICY turbines_update ON public.turbines AS PERMISSIVE FOR UPDATE TO authenticated
  USING (project_id IN (SELECT private.writable_project_ids())) WITH CHECK (project_id IN (SELECT private.writable_project_ids()));
DROP POLICY IF EXISTS turbines_delete ON public.turbines;
CREATE POLICY turbines_delete ON public.turbines AS PERMISSIVE FOR DELETE TO authenticated
  USING (project_id IN (SELECT private.writable_project_ids()));

-- blades
DROP POLICY IF EXISTS blades_select ON public.blades;
CREATE POLICY blades_select ON public.blades AS PERMISSIVE FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.turbines t WHERE t.id = blades.turbine_id AND t.project_id IN (SELECT private.readable_project_ids())));
DROP POLICY IF EXISTS blades_insert ON public.blades;
CREATE POLICY blades_insert ON public.blades AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.turbines t WHERE t.id = blades.turbine_id AND t.project_id IN (SELECT private.writable_project_ids())));
DROP POLICY IF EXISTS blades_update ON public.blades;
CREATE POLICY blades_update ON public.blades AS PERMISSIVE FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.turbines t WHERE t.id = blades.turbine_id AND t.project_id IN (SELECT private.writable_project_ids())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.turbines t WHERE t.id = blades.turbine_id AND t.project_id IN (SELECT private.writable_project_ids())));
DROP POLICY IF EXISTS blades_delete ON public.blades;
CREATE POLICY blades_delete ON public.blades AS PERMISSIVE FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.turbines t WHERE t.id = blades.turbine_id AND t.project_id IN (SELECT private.writable_project_ids())));

-- captures
DROP POLICY IF EXISTS captures_select ON public.captures;
CREATE POLICY captures_select ON public.captures AS PERMISSIVE FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.blades b JOIN public.turbines t ON t.id = b.turbine_id
                  WHERE b.id = captures.blade_id AND t.project_id IN (SELECT private.readable_project_ids())));
DROP POLICY IF EXISTS captures_insert ON public.captures;
CREATE POLICY captures_insert ON public.captures AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.blades b JOIN public.turbines t ON t.id = b.turbine_id
                       WHERE b.id = captures.blade_id AND t.project_id IN (SELECT private.writable_project_ids())));
DROP POLICY IF EXISTS captures_update ON public.captures;
CREATE POLICY captures_update ON public.captures AS PERMISSIVE FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.blades b JOIN public.turbines t ON t.id = b.turbine_id
                  WHERE b.id = captures.blade_id AND t.project_id IN (SELECT private.writable_project_ids())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.blades b JOIN public.turbines t ON t.id = b.turbine_id
                       WHERE b.id = captures.blade_id AND t.project_id IN (SELECT private.writable_project_ids())));
DROP POLICY IF EXISTS captures_delete ON public.captures;
CREATE POLICY captures_delete ON public.captures AS PERMISSIVE FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.blades b JOIN public.turbines t ON t.id = b.turbine_id
                  WHERE b.id = captures.blade_id AND t.project_id IN (SELECT private.writable_project_ids())));

-- findings
DROP POLICY IF EXISTS findings_select ON public.findings;
CREATE POLICY findings_select ON public.findings AS PERMISSIVE FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.captures c JOIN public.blades b ON b.id = c.blade_id JOIN public.turbines t ON t.id = b.turbine_id
                  WHERE c.id = findings.capture_id AND t.project_id IN (SELECT private.readable_project_ids())));
DROP POLICY IF EXISTS findings_insert ON public.findings;
CREATE POLICY findings_insert ON public.findings AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.captures c JOIN public.blades b ON b.id = c.blade_id JOIN public.turbines t ON t.id = b.turbine_id
                       WHERE c.id = findings.capture_id AND t.project_id IN (SELECT private.writable_project_ids())));
DROP POLICY IF EXISTS findings_update ON public.findings;
CREATE POLICY findings_update ON public.findings AS PERMISSIVE FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.captures c JOIN public.blades b ON b.id = c.blade_id JOIN public.turbines t ON t.id = b.turbine_id
                  WHERE c.id = findings.capture_id AND t.project_id IN (SELECT private.writable_project_ids())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.captures c JOIN public.blades b ON b.id = c.blade_id JOIN public.turbines t ON t.id = b.turbine_id
                       WHERE c.id = findings.capture_id AND t.project_id IN (SELECT private.writable_project_ids())));
DROP POLICY IF EXISTS findings_delete ON public.findings;
CREATE POLICY findings_delete ON public.findings AS PERMISSIVE FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.captures c JOIN public.blades b ON b.id = c.blade_id JOIN public.turbines t ON t.id = b.turbine_id
                  WHERE c.id = findings.capture_id AND t.project_id IN (SELECT private.writable_project_ids())));

-- Seguro: ninguna política de estas 5 tablas decide ya por renglón con can_read_project / can_write_project
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                      AND tablename IN ('projects', 'turbines', 'blades', 'captures', 'findings')
                      AND policyname ~ '_(select|insert|update|delete)$'
                      AND coalesce(qual, '') || coalesce(with_check, '') ~ 'can_(read|write)_project\('),
         'nube_03: queda una política de la plataforma vieja con can_read_project/can_write_project';
END $$;

COMMIT;
