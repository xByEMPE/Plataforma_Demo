-- ops_11_aerogeneradores_con_daños_en_el_proyecto.sql  (APLICADA en avances-norm-db el 2026-12-29; relleno: 0 filas; pruebas 49,
-- 50, 76, 78, 87 y 90–98 en verde. SOLO Docker; nunca la nube sin aprobación)
-- Ronda final de correcciones de «Lo que pide la app» (vista del planner), 29-dic. Depende de ops_09 (project_turbines y su
-- guardia), ops_10 y app_07, app_08 y app_09 (repair_damage_tools, repair_damage_tool_kits, repair_damage_zones).
--
-- Por qué: los proyectos viejos (sin filas en project_turbines) ya tienen daños vivos (p. ej. PE-0001-26, PE-0007-26,
-- PE-0008-26 y PE-0010-26 en Docker). El paso 3 del asistente solo protegía los aerogeneradores que ya estaban en
-- project_turbines: al guardar el paso 3 de un proyecto así se podían dejar fuera los aerogeneradores con daños. Y la guardia de
-- ops_09 y archive_project_damage no miraban las tablas de la app (herramientas, kits y zonas).
--
-- «Daños o capturas» de un proyecto en un aerogenerador (lo mismo que ya revisa la guardia de ops_09 al quitar uno, más la app):
--   daños no quitados (repair_damages, is_archived = false; también los legados: la guardia de ops_09 tampoco los distingue y
--   no se pueden quitar desde el portal); capturas con proyecto y aerogenerador en photos, damage_day_progress,
--   repair_material_consumptions, daily_report_milestones y daily_report_segments (proyecto por daily_reports), repair_photos,
--   repair_blade_photos, hse_submissions; y, de cualquier daño del proyecto en ese aerogenerador (aun quitado): process_runs,
--   repair_damage_tools marcadas (is_used), repair_damage_tool_kits y repair_damage_zones.
--
-- Qué hace:
-- 1) private.project_field_turbine_ids(proyecto): aerogeneradores con daños o capturas del proyecto (cualquier parque).
--    private.project_locked_turbine_ids(proyecto): los mismos, solo los del parque del proyecto (los únicos que pueden estar en
--    project_turbines; uno de otro parque no lo puede arreglar el planner y no cuenta).
--    public.project_locked_turbines(p_project) (RPC del asistente): los bloqueados; quien no ve el proyecto (o el cliente) → 42501
--    «Sin permiso para ver este proyecto». El paso 3 los muestra elegidos y sin poder quitarlos, estén o no en project_turbines.
-- 2) Relleno: a cada proyecto que YA tiene project_turbines se le agregan los aerogeneradores bloqueados que le faltan (NOTICE
--    con cuántos). Solo los del parque del proyecto; los de otro parque salen en un NOTICE y no se agregan (seguro en la nube).
-- 3) Disparadores por sentencia en project_turbines (AFTER, con tablas de transición; private.guard_project_turbines_cover):
--    · INSERT y UPDATE: para cada proyecto tocado que termina con al menos un aerogenerador, si alguno bloqueado no está en
--      project_turbines → «Hay daños o capturas en aerogeneradores fuera del proyecto» (P0001). Un proyecto sin ninguno sigue con
--      la regla vieja (ops_10). El asistente manda los bloqueados en el mismo INSERT (vienen elegidos).
--    · DELETE (y las filas viejas de un UPDATE): solo revisa los aerogeneradores quitados, con el mismo mensaje. No vuelve a
--      revisar todo el proyecto: una captura nueva fuera del proyecto no debe impedir quitar otro aerogenerador, porque el
--      asistente quita primero y agrega (los bloqueados) después. La guardia por fila de ops_09 ya rechaza antes el caso normal.
-- 4) Trabajo de campo de la app (re-definiciones con CREATE OR REPLACE: el cuerpo actual de la base, sacado con
--    pg_get_functiondef, más los EXISTS nuevos; nada más cambia):
--    · private.guard_project_turbine (ops_09): quitar un aerogenerador también se rechaza si un daño del proyecto en él (aun
--      quitado) tiene herramientas marcadas (repair_damage_tools.is_used), un kit confirmado o zonas agregadas.
--    · public.archive_project_damage (ops_09): «El daño ya tiene trabajo de campo; no se puede quitar» también con herramientas
--      marcadas, kit confirmado o zonas agregadas.
-- Idempotente (CREATE OR REPLACE, DROP … IF EXISTS, ON CONFLICT DO NOTHING). Verificación previa y verificación final.
--
-- Reversa (en este orden):
--   DROP TRIGGER project_turbines_cover_insert ON public.project_turbines;
--   DROP TRIGGER project_turbines_cover_update ON public.project_turbines;
--   DROP TRIGGER project_turbines_cover_delete ON public.project_turbines;
--   DROP FUNCTION private.guard_project_turbines_cover();
--   DROP FUNCTION public.project_locked_turbines(uuid); DROP FUNCTION private.project_locked_turbine_ids(uuid);
--   DROP FUNCTION private.project_field_turbine_ids(uuid);
--   volver a correr el punto 2 (guard_project_turbine) y el punto 6 (archive_project_damage) de ops_09;
--   (las filas de project_turbines agregadas por el relleno se quedan: ver el NOTICE)
-- Prueba: docker/local-db/tests/95_ops_11_aerogeneradores_con_danos_en_el_proyecto.sql

BEGIN;

-- 0) Verificación previa ---------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_falta text;
BEGIN
  SELECT string_agg(f, ', ') INTO v_falta
    FROM unnest(ARRAY['private.guard_project_turbine()', 'public.archive_project_damage(uuid)', 'private.has_role(text)',
                      'private.visible_project_ids()', 'private.can_manage_project_damages(uuid)',
                      'private.is_repair_team_member(uuid)', 'private.project_damage_fields(uuid,uuid,jsonb)']) f
   WHERE to_regprocedure(f) IS NULL;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'ops_11: faltan funciones de las que depende: %', v_falta; END IF;

  SELECT string_agg(t, ', ') INTO v_falta
    FROM unnest(ARRAY['public.project_turbines', 'public.projects_backoffice', 'public.wind_turbines', 'public.repair_damages',
                      'public.photos', 'public.damage_day_progress', 'public.repair_material_consumptions',
                      'public.daily_report_milestones', 'public.daily_report_segments', 'public.daily_reports',
                      'public.repair_photos', 'public.repair_blade_photos', 'public.hse_submissions', 'public.process_runs',
                      'public.repair_damage_tools', 'public.repair_damage_tool_kits', 'public.repair_damage_zones']) t
   WHERE to_regclass(t) IS NULL;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'ops_11: faltan tablas de las que depende: %', v_falta; END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.project_turbines'::regclass
                    AND tgname = 'project_turbines_guard' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'ops_11: falta el disparador project_turbines_guard (ops_09)';
  END IF;
  IF to_regprocedure('private.guard_project_turbines_cover()') IS NOT NULL THEN RAISE NOTICE 'ops_11 ya aplicada: se vuelve a correr'; END IF;
END $$;

-- 1) Aerogeneradores con daños o capturas del proyecto ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.project_field_turbine_ids(p_project uuid)
 RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT coalesce(array_agg(s.t ORDER BY s.t), '{}'::uuid[]) FROM (
    SELECT d.turbine_id AS t FROM public.repair_damages d WHERE d.project_id = p_project AND NOT d.is_archived
    UNION SELECT x.turbine_id FROM public.photos x WHERE x.project_id = p_project
    UNION SELECT x.turbine_id FROM public.damage_day_progress x WHERE x.project_id = p_project
    UNION SELECT x.turbine_id FROM public.repair_material_consumptions x WHERE x.project_id = p_project
    UNION SELECT x.turbine_id FROM public.daily_report_milestones x JOIN public.daily_reports r ON r.id = x.report_id
           WHERE r.project_id = p_project
    UNION SELECT x.turbine_id FROM public.daily_report_segments x JOIN public.daily_reports r ON r.id = x.report_id
           WHERE r.project_id = p_project
    UNION SELECT x.turbine_id FROM public.repair_photos x WHERE x.project_id = p_project
    UNION SELECT x.turbine_id FROM public.repair_blade_photos x WHERE x.project_id = p_project
    UNION SELECT x.turbine_id FROM public.hse_submissions x WHERE x.project_id = p_project
    -- trabajo de campo de cualquier daño del proyecto (aun quitado)
    UNION SELECT d.turbine_id FROM public.process_runs x JOIN public.repair_damages d ON d.id = x.damage_id
           WHERE d.project_id = p_project
    UNION SELECT d.turbine_id FROM public.repair_damage_tools x JOIN public.repair_damages d ON d.id = x.damage_id
           WHERE d.project_id = p_project AND x.is_used
    UNION SELECT d.turbine_id FROM public.repair_damage_tool_kits x JOIN public.repair_damages d ON d.id = x.damage_id
           WHERE d.project_id = p_project
    UNION SELECT d.turbine_id FROM public.repair_damage_zones x JOIN public.repair_damages d ON d.id = x.damage_id
           WHERE d.project_id = p_project
  ) s
  WHERE s.t IS NOT NULL;
$$;

-- Solo los del parque del proyecto (los que pueden estar en project_turbines)
CREATE OR REPLACE FUNCTION private.project_locked_turbine_ids(p_project uuid)
 RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT coalesce(array_agg(wt.id ORDER BY wt.id), '{}'::uuid[])
    FROM public.projects_backoffice p
    JOIN public.wind_turbines wt ON wt.farm_id = p.wind_farm_id
   WHERE p.id = p_project AND wt.id = ANY (private.project_field_turbine_ids(p_project));
$$;

-- RPC del asistente (paso 3): aerogeneradores que no se pueden quitar del proyecto
CREATE OR REPLACE FUNCTION public.project_locked_turbines(p_project uuid)
 RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF p_project IS NULL OR (SELECT private.has_role('client'))
     OR p_project NOT IN (SELECT private.visible_project_ids()) THEN
    RAISE EXCEPTION 'Sin permiso para ver este proyecto' USING ERRCODE = '42501';
  END IF;
  RETURN private.project_locked_turbine_ids(p_project);
END $$;

-- 2) Relleno: proyectos que ya tienen project_turbines ---------------------------------------------------------------------------
DO $$
DECLARE
  v_n int;
  r record;
BEGIN
  INSERT INTO public.project_turbines (project_id, turbine_id)
  SELECT p.id, t.id
    FROM public.projects_backoffice p
   CROSS JOIN LATERAL unnest(private.project_locked_turbine_ids(p.id)) AS t(id)
   WHERE EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p.id)
     AND NOT EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p.id AND pt.turbine_id = t.id)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'ops_11: % aerogeneradores con daños o capturas agregados a project_turbines', v_n;

  -- los de otro parque no se pueden agregar (la guardia de ops_09 lo rechaza): solo se avisan
  FOR r IN
    SELECT p.id, p.code, t.id AS turbine_id
      FROM public.projects_backoffice p
     CROSS JOIN LATERAL unnest(private.project_field_turbine_ids(p.id)) AS t(id)
     WHERE EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p.id)
       AND NOT (t.id = ANY (private.project_locked_turbine_ids(p.id)))
     ORDER BY p.code, t.id
  LOOP
    RAISE NOTICE 'ops_11: el proyecto % (%) tiene daños o capturas en el aerogenerador %, que no es de su parque: no se agrega',
      r.code, r.id, r.turbine_id;
  END LOOP;
END $$;

-- 3) Disparadores por sentencia: los bloqueados siempre dentro del proyecto ---------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_project_turbines_cover()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_p uuid;
BEGIN
  -- Filas nuevas (INSERT, UPDATE): cada proyecto tocado que termina con aerogeneradores debe tener todos sus bloqueados
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    FOR v_p IN SELECT DISTINCT n.project_id FROM nuevas n LOOP
      IF EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = v_p)
         AND EXISTS (SELECT 1 FROM unnest(private.project_locked_turbine_ids(v_p)) AS t(id)
                      WHERE NOT EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = v_p AND pt.turbine_id = t.id)) THEN
        RAISE EXCEPTION 'Hay daños o capturas en aerogeneradores fuera del proyecto' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;
  -- Filas viejas (DELETE, UPDATE): solo los aerogeneradores quitados que siguen fuera, si el proyecto conserva alguno
  IF TG_OP IN ('DELETE', 'UPDATE') THEN
    FOR v_p IN SELECT DISTINCT o.project_id FROM viejas o LOOP
      IF EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = v_p)
         AND EXISTS (SELECT 1 FROM viejas o
                      WHERE o.project_id = v_p AND o.turbine_id = ANY (private.project_locked_turbine_ids(v_p))
                        AND NOT EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = v_p AND pt.turbine_id = o.turbine_id)) THEN
        RAISE EXCEPTION 'Hay daños o capturas en aerogeneradores fuera del proyecto' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS project_turbines_cover_insert ON public.project_turbines;
CREATE TRIGGER project_turbines_cover_insert AFTER INSERT ON public.project_turbines
  REFERENCING NEW TABLE AS nuevas FOR EACH STATEMENT EXECUTE FUNCTION private.guard_project_turbines_cover();
DROP TRIGGER IF EXISTS project_turbines_cover_update ON public.project_turbines;
CREATE TRIGGER project_turbines_cover_update AFTER UPDATE ON public.project_turbines
  REFERENCING OLD TABLE AS viejas NEW TABLE AS nuevas FOR EACH STATEMENT EXECUTE FUNCTION private.guard_project_turbines_cover();
DROP TRIGGER IF EXISTS project_turbines_cover_delete ON public.project_turbines;
CREATE TRIGGER project_turbines_cover_delete AFTER DELETE ON public.project_turbines
  REFERENCING OLD TABLE AS viejas FOR EACH STATEMENT EXECUTE FUNCTION private.guard_project_turbines_cover();

-- 4) Trabajo de campo de la app en la guardia de ops_09 y en archive_project_damage ----------------------------------------------
-- cuerpo actual (pg_get_functiondef, 2026-12-29) + repair_damage_tools (is_used), repair_damage_tool_kits y repair_damage_zones
CREATE OR REPLACE FUNCTION private.guard_project_turbine()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p uuid;
  t uuid;
BEGIN
  -- Baja (DELETE, o UPDATE que cambia el proyecto o el aerogenerador): no si hay daños o capturas en ese aerogenerador
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND (NEW.project_id, NEW.turbine_id) IS DISTINCT FROM (OLD.project_id, OLD.turbine_id)) THEN
    p := OLD.project_id;
    t := OLD.turbine_id;
    -- borrado en cascada (el proyecto o el aerogenerador ya no existen): pasa
    IF EXISTS (SELECT 1 FROM public.projects_backoffice x WHERE x.id = p)
       AND EXISTS (SELECT 1 FROM public.wind_turbines x WHERE x.id = t)
       AND (   EXISTS (SELECT 1 FROM public.repair_damages d WHERE d.project_id = p AND d.turbine_id = t AND NOT d.is_archived)
            OR EXISTS (SELECT 1 FROM public.photos x WHERE x.project_id = p AND x.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.damage_day_progress x WHERE x.project_id = p AND x.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.repair_material_consumptions x WHERE x.project_id = p AND x.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.daily_report_milestones x JOIN public.daily_reports r ON r.id = x.report_id
                        WHERE r.project_id = p AND x.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.daily_report_segments x JOIN public.daily_reports r ON r.id = x.report_id
                        WHERE r.project_id = p AND x.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.repair_photos x WHERE x.project_id = p AND x.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.repair_blade_photos x WHERE x.project_id = p AND x.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.hse_submissions x WHERE x.project_id = p AND x.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.process_runs x JOIN public.repair_damages d ON d.id = x.damage_id
                        WHERE d.project_id = p AND d.turbine_id = t)
            -- ops_11: trabajo de campo de la app (app_07, app_08, app_09) de cualquier daño de ese aerogenerador en el proyecto
            OR EXISTS (SELECT 1 FROM public.repair_damage_tools x JOIN public.repair_damages d ON d.id = x.damage_id
                        WHERE d.project_id = p AND d.turbine_id = t AND x.is_used)
            OR EXISTS (SELECT 1 FROM public.repair_damage_tool_kits x JOIN public.repair_damages d ON d.id = x.damage_id
                        WHERE d.project_id = p AND d.turbine_id = t)
            OR EXISTS (SELECT 1 FROM public.repair_damage_zones x JOIN public.repair_damages d ON d.id = x.damage_id
                        WHERE d.project_id = p AND d.turbine_id = t)) THEN
      RAISE EXCEPTION 'No se puede quitar: tiene daños o capturas' USING ERRCODE = 'P0001';
    END IF;
    -- baja permitida: el reparto del paso 4 solo tiene aerogeneradores del proyecto
    DELETE FROM public.project_team_turbines x WHERE x.project_id = p AND x.turbine_id = t;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;

  -- Alta o cambio: el aerogenerador debe ser del parque del proyecto
  IF NOT EXISTS (SELECT 1 FROM public.wind_turbines wt JOIN public.projects_backoffice x ON x.wind_farm_id = wt.farm_id
                  WHERE wt.id = NEW.turbine_id AND x.id = NEW.project_id) THEN
    RAISE EXCEPTION 'El aerogenerador no es del parque del proyecto' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.archive_project_damage(p_damage uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v public.repair_damages;
BEGIN
  SELECT * INTO v FROM public.repair_damages d WHERE d.id = p_damage FOR UPDATE;
  -- daño inexistente y daño ajeno dan el mismo error
  IF NOT FOUND OR (SELECT private.has_role('client'))
     OR NOT (private.can_manage_project_damages(v.project_id) OR private.is_repair_team_member(v.id)) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar los daños de este proyecto' USING ERRCODE = '42501';
  END IF;
  IF v.legacy_source IS NOT NULL OR v.legacy_id IS NOT NULL THEN
    RAISE EXCEPTION 'Este daño no se gestiona desde el portal' USING ERRCODE = 'P0001';
  END IF;
  IF v.is_archived THEN RAISE EXCEPTION 'El daño ya se quitó' USING ERRCODE = 'P0001'; END IF;
  IF v.status = 'finalizado'
     OR EXISTS (SELECT 1 FROM public.process_runs r WHERE r.damage_id = p_damage)
     OR EXISTS (SELECT 1 FROM public.repair_material_consumptions m WHERE m.damage_id = p_damage)
     OR EXISTS (SELECT 1 FROM public.photos ph WHERE ph.damage_id = p_damage)
     OR EXISTS (SELECT 1 FROM public.damage_day_progress g WHERE g.damage_id = p_damage)
     -- ops_11: trabajo de campo de la app (app_07, app_08, app_09)
     OR EXISTS (SELECT 1 FROM public.repair_damage_tools x WHERE x.damage_id = p_damage AND x.is_used)
     OR EXISTS (SELECT 1 FROM public.repair_damage_tool_kits x WHERE x.damage_id = p_damage)
     OR EXISTS (SELECT 1 FROM public.repair_damage_zones x WHERE x.damage_id = p_damage) THEN
    RAISE EXCEPTION 'El daño ya tiene trabajo de campo; no se puede quitar' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.repair_damages d SET is_archived = true, updated_at = now() WHERE d.id = p_damage;
END $function$;

-- 5) Dueño y permisos de ejecución -------------------------------------------------------------------------------------------
ALTER FUNCTION private.project_field_turbine_ids(uuid) OWNER TO postgres;
ALTER FUNCTION private.project_locked_turbine_ids(uuid) OWNER TO postgres;
ALTER FUNCTION public.project_locked_turbines(uuid) OWNER TO postgres;
ALTER FUNCTION private.guard_project_turbines_cover() OWNER TO postgres;
ALTER FUNCTION private.guard_project_turbine() OWNER TO postgres;
ALTER FUNCTION public.archive_project_damage(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.project_field_turbine_ids(uuid), private.project_locked_turbine_ids(uuid),
  private.guard_project_turbines_cover(), private.guard_project_turbine() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.project_locked_turbines(uuid), public.archive_project_damage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_locked_turbines(uuid), public.archive_project_damage(uuid) TO authenticated;

-- 6) Verificación final ----------------------------------------------------------------------------------------------------------
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.project_turbines'::regclass AND NOT tgisinternal
            AND tgname IN ('project_turbines_cover_insert', 'project_turbines_cover_update', 'project_turbines_cover_delete')) = 3,
         'V1 faltan los disparadores por sentencia de project_turbines';
  ASSERT NOT EXISTS (
           SELECT 1 FROM public.projects_backoffice p
            CROSS JOIN LATERAL unnest(private.project_locked_turbine_ids(p.id)) AS t(id)
            WHERE EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p.id)
              AND NOT EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p.id AND pt.turbine_id = t.id)),
         'V2 hay proyectos con daños o capturas en aerogeneradores fuera de project_turbines';
  ASSERT position('repair_damage_zones' IN pg_get_functiondef('private.guard_project_turbine()'::regprocedure)) > 0
     AND position('repair_damage_tool_kits' IN pg_get_functiondef('private.guard_project_turbine()'::regprocedure)) > 0,
         'V3 guard_project_turbine sin las tablas de la app';
  ASSERT position('repair_damage_zones' IN pg_get_functiondef('public.archive_project_damage(uuid)'::regprocedure)) > 0
     AND position('is_repair_team_member' IN pg_get_functiondef('public.archive_project_damage(uuid)'::regprocedure)) > 0,
         'V4 archive_project_damage sin las tablas de la app o sin el técnico del equipo';
  ASSERT has_function_privilege('authenticated', 'public.project_locked_turbines(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.project_locked_turbines(uuid)', 'EXECUTE'),
         'V5 permisos de project_locked_turbines';
  ASSERT NOT has_function_privilege('authenticated', 'private.project_field_turbine_ids(uuid)', 'EXECUTE'),
         'V6 authenticated ejecuta una función privada';
END $$;

COMMIT;
