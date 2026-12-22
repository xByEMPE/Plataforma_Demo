-- per_12_cliente_inspecciones_viejas.sql  (APLICADO en avances-norm-db 2026-12-22; prueba 81 en verde)
-- Etapa 1b de correcciones del portal (spec docs/superpowers/specs/2026-12-21-portal-correcciones-etapa1b-design.md, decisiones 8
-- y 10): el cliente lee las inspecciones viejas (projects/turbines/blades/captures/findings) sin datos internos.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- Por qué: con project_access el cliente lee projects completo (fila visible = todas las columnas), así que park_manager,
-- technical_lead, review_personnel y sus correos, staff_list, contractor, created_by, storage_prefix o lps_metadata le llegan por
-- PostgREST aunque el front no los muestre; y ve aerogeneradores todavía no aprobados (con sus palas, capturas y hallazgos).
--
-- 1) Vista public.client_inspections con columnas permitidas (dueño postgres, security_barrier; filtra ella misma: solo con rol
--    client y proyectos de private.readable_project_ids()). El status de la inspección se conserva (avance visible al cliente en
--    el mapa de Mi panel, no actividad interna).
-- 2) projects_select: condición vigente AND NOT has_role('client') (el cliente deja de leer projects directo, también embebido).
-- 3) turbines_select: condición vigente AND (NOT has_role('client') OR status = 'Aprobado').
--    blades_select, captures_select, findings_select: en su subconsulta a turbines t se añade
--    AND (NOT has_role('client') OR t.status = 'Aprobado'). No tienen columnas de personal: solo se restringen por fila.
--    Las RPC get_project_map_data y get_project_progress son SECURITY INVOKER y leen solo esas cuatro tablas: quedan filtradas
--    solas (se comprueba abajo y en la prueba 81). turbine_section_aliases y turbine_stitched_images leen turbines con la RLS del
--    llamante en su política, así que también siguen el filtro.
-- 0) Verificación previa de deriva (aborta si las 5 políticas SELECT o los helpers no están como en la foto de pg_policies del
--    2026-12-22, o si alguna de las 5 tablas tiene más o menos políticas permisivas SELECT/ALL que en la foto); se omite cuando
--    per_12 ya está aplicada (existe public.client_inspections).
-- Las políticas de escritura no cambian: ya exigen private.writable_project_ids() (inspections:write o personal activo asignado),
-- así que el cliente no escribe en estas tablas.
-- Idempotente: se puede volver a correr completa (CREATE OR REPLACE, DROP POLICY IF EXISTS).
--
-- Pruebas: docker/local-db/tests/81_per_12_cliente_inspecciones_viejas.sql

BEGIN;

-- 0) Verificación previa (deriva): las políticas de los puntos 2 y 3 se reescriben desde una foto de pg_policies del 2026-12-22.
--    Si la base ya no está como en esa foto (otra propuesta cambió una política o falta un helper), se aborta antes de tocar nada,
--    nombrando lo que no coincide. Si per_12 ya está aplicada (existe public.client_inspections) se omite.
--    Comparación canónica como en per_11: cada condición esperada se crea como política temporal en la misma tabla y se compara su
--    pg_policies.qual (deparse de Postgres, espacios normalizados) con la de la política vigente; la temporal se borra.
DO $$
DECLARE
  v_fn text;
  v_pol record;
  v_actual text;
  v_expected text;
  v_n bigint;
  v_tmp constant text := 'per_12_preflight_tmp';
BEGIN
  IF to_regclass('public.client_inspections') IS NOT NULL THEN
    RAISE NOTICE 'per_12: ya aplicada (existe public.client_inspections); se omite la verificación previa';
    RETURN;
  END IF;

  FOREACH v_fn IN ARRAY ARRAY['private.readable_project_ids()', 'private.writable_project_ids()', 'private.has_role(text)',
                              'public.get_project_map_data(uuid)', 'public.get_project_progress(uuid)'] LOOP
    IF to_regprocedure(v_fn) IS NULL THEN
      RAISE EXCEPTION 'per_12 (verificación previa): falta la función %', v_fn;
    END IF;
  END LOOP;

  FOR v_pol IN
    SELECT * FROM (VALUES
      ('projects', 'projects_select',
       $c$(id IN (SELECT private.readable_project_ids())) OR (created_by = (SELECT auth.uid()))$c$),
      ('turbines', 'turbines_select',
       $c$project_id IN (SELECT private.readable_project_ids())$c$),
      ('blades', 'blades_select',
       $c$EXISTS (SELECT 1 FROM public.turbines t
                   WHERE t.id = blades.turbine_id AND t.project_id IN (SELECT private.readable_project_ids()))$c$),
      ('captures', 'captures_select',
       $c$EXISTS (SELECT 1 FROM public.blades b JOIN public.turbines t ON t.id = b.turbine_id
                   WHERE b.id = captures.blade_id AND t.project_id IN (SELECT private.readable_project_ids()))$c$),
      ('findings', 'findings_select',
       $c$EXISTS (SELECT 1 FROM public.captures c JOIN public.blades b ON b.id = c.blade_id JOIN public.turbines t ON t.id = b.turbine_id
                   WHERE c.id = findings.capture_id AND t.project_id IN (SELECT private.readable_project_ids()))$c$)
    ) AS t(tbl, pol, cond)
  LOOP
    SELECT regexp_replace(pp.qual, '\s+', ' ', 'g') INTO v_actual
      FROM pg_policies pp
     WHERE pp.schemaname = 'public' AND pp.tablename = v_pol.tbl AND pp.policyname = v_pol.pol
       AND pp.cmd = 'SELECT' AND pp.permissive = 'PERMISSIVE' AND pp.roles = ARRAY['authenticated']::name[];
    IF NOT FOUND THEN
      RAISE EXCEPTION 'per_12 (verificación previa): no existe la política %.% (PERMISSIVE, FOR SELECT, TO authenticated)',
                      v_pol.tbl, v_pol.pol;
    END IF;

    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (%s)', v_tmp, v_pol.tbl, v_pol.cond);
    SELECT regexp_replace(pp.qual, '\s+', ' ', 'g') INTO v_expected
      FROM pg_policies pp WHERE pp.schemaname = 'public' AND pp.tablename = v_pol.tbl AND pp.policyname = v_tmp;
    EXECUTE format('DROP POLICY %I ON public.%I', v_tmp, v_pol.tbl);

    IF v_actual IS DISTINCT FROM v_expected THEN
      RAISE EXCEPTION 'per_12 (verificación previa): la política %.% cambió desde la foto del 2026-12-22', v_pol.tbl, v_pol.pol
        USING DETAIL = format('vigente: %s | esperada: %s', v_actual, v_expected),
              HINT = 'Revisar qué propuesta la cambió y actualizar los puntos 2/3 de per_12 antes de aplicarla.';
    END IF;
  END LOOP;

  -- Las políticas permisivas se suman con OR: una política SELECT/ALL de más en una de estas tablas le volvería a abrir la
  -- lectura al cliente aunque la reescrita lo excluya. Se exige el número de la foto del 2026-12-22 (pg_policies, cmd SELECT o
  -- ALL, PERMISSIVE): una por tabla.
  FOR v_pol IN
    SELECT * FROM (VALUES ('projects', 1), ('turbines', 1), ('blades', 1), ('captures', 1), ('findings', 1)) AS t(tbl, n)
  LOOP
    SELECT count(*) INTO v_n FROM pg_policies pp
     WHERE pp.schemaname = 'public' AND pp.tablename = v_pol.tbl AND pp.cmd IN ('SELECT', 'ALL') AND pp.permissive = 'PERMISSIVE';
    IF v_n <> v_pol.n THEN
      RAISE EXCEPTION 'per_12 (verificación previa): public.% tiene % políticas permisivas SELECT/ALL y la foto del 2026-12-22 tiene %',
                      v_pol.tbl, v_n, v_pol.n
        USING HINT = 'Una política permisiva de más se suma con OR y le abriría la lectura al cliente: revisarla antes de aplicar per_12.';
    END IF;
  END LOOP;

  RAISE NOTICE 'per_12: verificación previa en verde (5 políticas como en la foto, sin políticas permisivas de más, helpers y RPC presentes)';
END $$;

-- 1) Vista con columnas permitidas ---------------------------------------------------------------------------------------------------
-- Sin security_invoker: lee como su dueño (postgres) y el filtro por cliente va en el WHERE.
CREATE OR REPLACE VIEW public.client_inspections WITH (security_barrier = true) AS
SELECT p.id, p.name, p.client, p.wind_farm, p.wind_farm_id, p.project_type, p.status, p.turbine_count, p.turbine_model,
       p.start_date, p.end_date, p.created_at, p.lat, p.lon
  FROM public.projects p
 WHERE (SELECT private.has_role('client')) AND p.id IN (SELECT private.readable_project_ids());

ALTER VIEW public.client_inspections OWNER TO postgres;
REVOKE ALL ON public.client_inspections FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.client_inspections TO authenticated;

-- 2) El cliente no lee projects directamente ------------------------------------------------------------------------------------------
-- Condición vigente (pg_policies, 2026-12-22, con sus dos ramas) + AND NOT has_role('client'). PERMISSIVE, FOR SELECT, TO authenticated.
DROP POLICY IF EXISTS "projects_select" ON public.projects;
CREATE POLICY "projects_select" ON public.projects FOR SELECT TO authenticated
  USING (((id IN (SELECT private.readable_project_ids())) OR (created_by = (SELECT auth.uid())))
         AND NOT (SELECT private.has_role('client')));

-- 3) El cliente solo ve aerogeneradores aprobados y lo que cuelga de ellos ----------------------------------------------------------
DROP POLICY IF EXISTS "turbines_select" ON public.turbines;
CREATE POLICY "turbines_select" ON public.turbines FOR SELECT TO authenticated
  USING ((project_id IN (SELECT private.readable_project_ids()))
         AND (NOT (SELECT private.has_role('client')) OR status = 'Aprobado'));

DROP POLICY IF EXISTS "blades_select" ON public.blades;
CREATE POLICY "blades_select" ON public.blades FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.turbines t
                  WHERE t.id = blades.turbine_id AND t.project_id IN (SELECT private.readable_project_ids())
                    AND (NOT (SELECT private.has_role('client')) OR t.status = 'Aprobado')));

DROP POLICY IF EXISTS "captures_select" ON public.captures;
CREATE POLICY "captures_select" ON public.captures FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.blades b JOIN public.turbines t ON t.id = b.turbine_id
                  WHERE b.id = captures.blade_id AND t.project_id IN (SELECT private.readable_project_ids())
                    AND (NOT (SELECT private.has_role('client')) OR t.status = 'Aprobado')));

DROP POLICY IF EXISTS "findings_select" ON public.findings;
CREATE POLICY "findings_select" ON public.findings FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.captures c JOIN public.blades b ON b.id = c.blade_id JOIN public.turbines t ON t.id = b.turbine_id
                  WHERE c.id = findings.capture_id AND t.project_id IN (SELECT private.readable_project_ids())
                    AND (NOT (SELECT private.has_role('client')) OR t.status = 'Aprobado')));

-- 4) Seguros: las RPC del mapa y del avance siguen siendo SECURITY INVOKER (si no, saltarían la RLS de los puntos 2 y 3) y el
--    cliente no tiene inspections:write (writable_project_ids() le abriría las políticas de escritura de las cinco tablas).
DO $$ BEGIN
  ASSERT NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = 'public.get_project_map_data(uuid)'::regprocedure),
         'per_12: get_project_map_data ya no es SECURITY INVOKER (saltaría el filtro por aerogenerador aprobado)';
  ASSERT NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = 'public.get_project_progress(uuid)'::regprocedure),
         'per_12: get_project_progress ya no es SECURITY INVOKER (saltaría el filtro por aerogenerador aprobado)';
  ASSERT NOT EXISTS (SELECT 1 FROM public.role_permissions WHERE role_key = 'client' AND module_code = 'inspections'
                      AND action = 'write'),
         'per_12: el cliente tiene inspections:write (podría escribir en las inspecciones)';
END $$;

COMMIT;

-- Reversa (solo Docker): DROP VIEW public.client_inspections; volver a crear las 5 políticas SELECT con la condición de la foto del
-- 2026-12-22 (la del bloque 0):
--   projects_select  USING ((id IN (SELECT private.readable_project_ids())) OR (created_by = (SELECT auth.uid())))
--   turbines_select  USING (project_id IN (SELECT private.readable_project_ids()))
--   blades_select, captures_select, findings_select: la misma subconsulta EXISTS a turbines t sin
--   «AND (NOT (SELECT private.has_role('client')) OR t.status = 'Aprobado')».
-- Antes de revertir en la base, revertir también el front del cliente (T2 de per_12), que lee client_inspections.
