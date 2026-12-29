-- ops_09_proyecto_para_la_app.sql  (APLICADA en avances-norm-db el 2026-12-28 y reaplicada con la ronda de correcciones 1 el
-- 2026-12-29; pruebas 49, 50, 76, 78, 87, 90, 91, 92 y 93 en verde. SOLO Docker; nunca la nube sin aprobación)
-- Lo que pide la app de campo (parte C): spec docs/superpowers/specs/2026-12-28-lo-que-pide-la-app-design.md (decisiones del
-- usuario del 28-dic), plan .superpowers/sdd/2026-12-28-lo-que-pide-la-app (tarea 1). Depende de ops_07, ops_08 y per_13.
--
-- Por qué: los proyectos creados en el portal deben servir a la app (códigos únicos, aerogeneradores del proyecto) y los permisos
-- y columnas deben cuadrar con lo que la app envía y lee.
--
-- Qué hace:
-- 1) Código de proyecto (decisión 3: «no debe haber repetidos, ni en pruebas»):
--    · Antes del índice, renumera los repetidos que ya existen: en cada código repetido se queda el proyecto más antiguo
--      (created_at, id) y cada uno de los demás toma el siguiente número libre del año de su código; cada cambio sale en un NOTICE.
--    · Índice único projects_backoffice_code_key (code).
--    · Siguiente código del año: private.next_project_code(año) (SECURITY DEFINER para ver TODOS los proyectos aunque la cuenta
--      no los vea): toma el candado del año (pg_advisory_xact_lock) y devuelve 'PE-' || número de 4 cifras (más si pasa de
--      9999) || '-' || año; número = máximo de los códigos bien formados '^PE-([0-9]{1,9})-([0-9]{2})$' de ese año + 1 (un
--      código mal formado o enorme, p. ej. 'PE-99999999999-26', no cuenta y no rompe las altas). La usan la renumeración y
--      el disparador.
--    · Disparador BEFORE INSERT projects_backoffice_assign_code (private.assign_project_code; año = fecha del alta en
--      America/Mexico_City). Cuentas (authenticated/anon, el portal): siempre ignora el code que manden y asigna el siguiente.
--      postgres/service_role (seeds, importaciones): si mandan un código bien formado que nadie usa, se queda; si no, se
--      asigna. Dos altas a la vez esperan una a la otra (candado del año) y salen con números distintos, sin error.
--      INSERT … RETURNING (per_13) sigue funcionando y devuelve el código asignado (el portal debe leerlo de ahí y dejar de
--      mandarlo).
--      Upsert (INSERT … ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code …): si el id ya existe, el disparador deja en NEW el
--      código que ya tiene el proyecto, así que EXCLUDED.code = el código actual y el upsert NO lo reescribe (ni gasta número).
--    · Disparador BEFORE UPDATE OF code projects_backoffice_code_guard (private.guard_project_code): una cuenta
--      (authenticated/anon) no cambia el código → 42501 «El código del proyecto lo asigna el sistema». postgres sí puede
--      (correcciones a mano, como la renumeración).
-- 2) public.project_turbines (aerogeneradores del proyecto, paso 3 del asistente):
--    · RLS: lee quien ve el proyecto; escribe projects:write con el proyecto visible (USING y WITH CHECK). Políticas TO authenticated.
--    · Disparador project_turbines_guard (BEFORE INSERT OR UPDATE OR DELETE):
--      - alta o cambio: el aerogenerador debe ser del parque del proyecto («El aerogenerador no es del parque del proyecto», 23514);
--      - baja (o cambio de proyecto/aerogenerador): «No se puede quitar: tiene daños o capturas» (P0001) si el proyecto tiene, en
--        ese aerogenerador, daños no quitados (repair_damages, is_archived = false) o capturas de campo. Tablas de capturas
--        revisadas (todas las de public con turbine_id ligadas a un proyecto): photos, damage_day_progress,
--        repair_material_consumptions, daily_report_milestones y daily_report_segments (proyecto por daily_reports),
--        repair_photos, repair_blade_photos, hse_submissions, y process_runs de cualquier daño (aun quitado) de ese
--        aerogenerador en el proyecto (trabajo de campo). No se revisan: project_team_turbines (reparto del paso 4, no es
--        captura), blades/turbine_* (inspección con dron, sin proyecto del portal), wind_turbine_blades (no se lee).
--      - baja permitida: se borran también las filas de project_team_turbines de ese proyecto y aerogenerador (el reparto del
--        paso 4 solo tiene aerogeneradores del proyecto).
--      - Si el proyecto o el aerogenerador ya no existe (borrado en cascada desde projects_backoffice o wind_turbines), la baja pasa.
--    · project_team_turbines (ops_07): private.guard_project_team_turbine exige además que el aerogenerador esté en
--      project_turbines de ese proyecto («El aerogenerador no es del proyecto», 23514). Antes se completa project_turbines con
--      los pares (proyecto, aerogenerador) que ya estaban repartidos en project_team_turbines (NOTICE con cuántos).
-- 3) Tipo de foto 11 «Bote: lote y caducidad» (decisión 4): se borra de repair_photo_types solo si ninguna fila de photos,
--    repair_photos ni repair_damage_photos lo usa; si alguna lo usa, aborta con mensaje. La foto del bote va en el consumo
--    (repair_material_consumptions.photo_id / photo_storage_path / lot_serial). También se quita del seed 21_seed_catalogos.sql.
-- 4) Columnas aprobadas que faltan: photos.quality_rejected boolean NOT NULL DEFAULT false y
--    daily_reports.missing_evidence_count integer NOT NULL DEFAULT 0 CHECK (missing_evidence_count >= 0).
-- 5) vehicle_models: política vehicle_models_field_select para que los técnicos lean marca y modelo: rol repairer o auxiliar,
--    o colaborador activo (private.is_active_collaborator); nunca el cliente. Las políticas que ya había se quedan.
-- 6) Quitar daños (decisión 2: archivar, nunca borrar):
--    · public.archive_project_damage: además del planner y el coordinador de palas (private.can_manage_project_damages, como hoy),
--      el técnico activo del equipo del daño (private.is_repair_team_member). Mismas reglas: daño no legado, no quitado, sin
--      trabajo de campo (process_runs, consumos, fotos, avance diario) ni finalizado. Mismos mensajes que ops_07.
--    · Se borra la política repair_damages_admin_delete y se quita DELETE de repair_damages a authenticated: nadie borra filas.
--    · Disparador repair_damages_archive_guard: una cuenta (authenticated) no cambia is_archived con un UPDATE directo (Calidad y
--      TI tenían repair_damages_admin_update): se quita solo con archive_project_damage (corre como postgres).
-- Idempotente (IF NOT EXISTS, CREATE OR REPLACE, DROP … IF EXISTS). Verificación previa: aborta si faltan las piezas de las que
-- depende o si el tipo 11 está en uso.
-- OJO: volver a correr ops_07 después de ops_09 vuelve a crear repair_damages_admin_delete (y su verificación previa espera 5
-- políticas); no hacerlo sin volver a correr ops_09 después.
--
-- Reversa (en este orden):
--   DROP TRIGGER repair_damages_archive_guard ON public.repair_damages; DROP FUNCTION private.guard_damage_archive();
--   GRANT DELETE ON public.repair_damages TO authenticated;
--   CREATE POLICY repair_damages_admin_delete ON public.repair_damages FOR DELETE TO authenticated
--     USING ((SELECT private.has_permission('repair_reviews', 'approve')) AND id IN (SELECT private.visible_damage_ids()));
--   volver a correr el punto 6 de ops_07 para archive_project_damage (solo lock_project_damage);
--   DROP POLICY vehicle_models_field_select ON public.vehicle_models; DROP FUNCTION private.is_active_collaborator();
--   ALTER TABLE public.daily_reports DROP COLUMN missing_evidence_count; ALTER TABLE public.photos DROP COLUMN quality_rejected;
--   INSERT INTO public.repair_photo_types (id, name, is_pre_assessment, applies_to, sort_order)
--     VALUES (11, 'Bote: lote y caducidad', false, 'material', 11);
--   volver a correr el punto 3 de ops_07 (guard_project_team_turbine sin la regla de project_turbines);
--   DROP TRIGGER project_turbines_guard ON public.project_turbines; DROP FUNCTION private.guard_project_turbine();
--   (las filas de project_turbines completadas desde project_team_turbines se quedan)
--   políticas de project_turbines como estaban (TO public): project_turbines_select USING (project_id IN visible_project_ids()),
--     project_turbines_admin_write FOR ALL USING (projects:write AND project_id IN visible_project_ids())
--     WITH CHECK (projects:write);
--   DROP TRIGGER projects_backoffice_code_guard ON public.projects_backoffice; DROP FUNCTION private.guard_project_code();
--   DROP TRIGGER projects_backoffice_assign_code ON public.projects_backoffice; DROP FUNCTION private.assign_project_code();
--   DROP FUNCTION private.next_project_code(text);
--   DROP INDEX public.projects_backoffice_code_key;   (los códigos renumerados se quedan: ver los NOTICE)
-- Prueba: docker/local-db/tests/93_ops_09_proyecto_para_la_app.sql

BEGIN;

-- 0) Verificación previa (deriva) ----------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_falta text;
  v_uso text;
BEGIN
  SELECT string_agg(f, ', ') INTO v_falta
    FROM unnest(ARRAY['private.has_role(text)', 'private.has_permission(text,text)', 'private.visible_project_ids()',
                      'private.is_repair_team_member(uuid)', 'private.can_manage_project_damages(uuid)',
                      'private.lock_project_damage(uuid)', 'public.archive_project_damage(uuid)',
                      'private.project_scope_all()', 'private.audit_row_change()',
                      'private.guard_project_team_turbine()']) f
   WHERE to_regprocedure(f) IS NULL;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'ops_09: faltan funciones de las que depende: %', v_falta; END IF;

  SELECT string_agg(t, ', ') INTO v_falta
    FROM unnest(ARRAY['public.projects_backoffice', 'public.project_turbines', 'public.wind_turbines', 'public.repair_damages',
                      'public.photos', 'public.damage_day_progress', 'public.repair_material_consumptions',
                      'public.daily_report_milestones', 'public.daily_report_segments', 'public.daily_reports',
                      'public.repair_photos', 'public.repair_blade_photos', 'public.hse_submissions',
                      'public.repair_photo_types', 'public.repair_damage_photos', 'public.vehicle_models',
                      'public.collaborators', 'public.project_team_turbines', 'public.project_teams',
                      'public.process_runs']) t
   WHERE to_regclass(t) IS NULL;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'ops_09: faltan tablas de las que depende: %', v_falta; END IF;

  -- project_turbines: PK (project_id, turbine_id) y sus dos políticas (las de la foto del 2026-12-28 o las de ops_09)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.project_turbines'::regclass
                    AND conname = 'project_turbines_pkey' AND contype = 'p') THEN
    RAISE EXCEPTION 'ops_09: falta la PK de project_turbines';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'project_turbines') <> 2
     OR (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'project_turbines'
            AND policyname IN ('project_turbines_select', 'project_turbines_admin_write')) <> 2 THEN
    RAISE EXCEPTION 'ops_09: project_turbines tiene políticas inesperadas';
  END IF;

  -- repair_damages: las 5 políticas de ops_07 o las 4 de ops_09 (sin admin_delete)
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages'
         AND policyname IN ('repair_damages_select', 'repair_damages_app_finalize', 'repair_damages_admin_update',
                            'repair_damages_supervisor_select')) <> 4
     OR (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages'
            AND policyname NOT IN ('repair_damages_select', 'repair_damages_app_finalize', 'repair_damages_admin_update',
                                   'repair_damages_supervisor_select', 'repair_damages_admin_delete')) > 0 THEN
    RAISE EXCEPTION 'ops_09: las políticas de repair_damages no son las de ops_07';
  END IF;

  -- Tipo de foto 11: nadie debe usarlo
  SELECT string_agg(x, ', ') INTO v_uso FROM (
    SELECT 'photos (' || count(*) || ')' AS x FROM public.photos WHERE photo_type_id = 11 HAVING count(*) > 0
    UNION ALL SELECT 'repair_photos (' || count(*) || ')' FROM public.repair_photos WHERE photo_type_id = 11 HAVING count(*) > 0
    UNION ALL SELECT 'repair_damage_photos (' || count(*) || ')' FROM public.repair_damage_photos WHERE photo_type_id = 11
              HAVING count(*) > 0) u;
  IF v_uso IS NOT NULL THEN
    RAISE EXCEPTION 'ops_09: el tipo de foto 11 «Bote: lote y caducidad» está en uso (%); no se puede quitar', v_uso;
  END IF;

  IF to_regclass('public.projects_backoffice_code_key') IS NOT NULL THEN RAISE NOTICE 'ops_09 ya aplicada: se vuelve a correr'; END IF;
END $$;

-- 1) Código de proyecto -----------------------------------------------------------------------------------------------------
-- 1a) Siguiente código del año (con el candado del año; lo usan la renumeración y el disparador)
CREATE OR REPLACE FUNCTION private.next_project_code(p_yy text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_n bigint;
BEGIN
  IF p_yy IS NULL OR p_yy !~ '^[0-9]{2}$' THEN RAISE EXCEPTION 'Año de código no válido: %', p_yy USING ERRCODE = '22023'; END IF;
  -- Un alta a la vez por año: la segunda espera a que la primera termine y ya ve su código (READ COMMITTED: cada consulta de
  -- esta función toma una foto nueva de los datos después del candado)
  PERFORM pg_advisory_xact_lock(hashtextextended('ops_09.project_code:' || p_yy, 0));
  -- solo códigos bien formados (1 a 9 cifras): uno mal formado o enorme no cuenta ni desborda
  SELECT coalesce(max((regexp_match(p.code, '^PE-([0-9]{1,9})-([0-9]{2})$'))[1]::bigint), 0) + 1 INTO v_n
    FROM public.projects_backoffice p
   WHERE (regexp_match(p.code, '^PE-([0-9]{1,9})-([0-9]{2})$'))[2] = p_yy;
  RETURN 'PE-' || CASE WHEN v_n > 9999 THEN v_n::text ELSE lpad(v_n::text, 4, '0') END || '-' || p_yy;
END $$;

-- 1b) Renumerar repetidos: se queda el más antiguo; los demás toman el siguiente número libre del año de su código
DO $$
DECLARE
  r record;
  v_nuevo text;
BEGIN
  FOR r IN
    SELECT p.id, p.code, p.name, p.created_at
      FROM (SELECT x.*, row_number() OVER (PARTITION BY x.code ORDER BY x.created_at, x.id) AS k
              FROM public.projects_backoffice x WHERE x.code IS NOT NULL) p
     WHERE p.k > 1
     ORDER BY p.created_at, p.id
  LOOP
    v_nuevo := private.next_project_code(coalesce((regexp_match(r.code, '^PE-([0-9]{1,9})-([0-9]{2})$'))[2],
                                                  to_char(r.created_at AT TIME ZONE 'America/Mexico_City', 'YY')));
    UPDATE public.projects_backoffice SET code = v_nuevo WHERE id = r.id;
    RAISE NOTICE 'ops_09: código repetido % → % (proyecto %, «%», creado %)', r.code, v_nuevo, r.id, r.name, r.created_at;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS projects_backoffice_code_key ON public.projects_backoffice (code);

-- 1c) Asignación al insertar. project_code_on_insert (SECURITY DEFINER) ve todos los proyectos y calcula el código; el
--     disparador (assign_project_code, abajo) decide con current_user si se respeta el código mandado.
CREATE OR REPLACE FUNCTION private.project_code_on_insert(p_id uuid, p_code text, p_keep boolean)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_actual text;
  v_yy text;
BEGIN
  -- Upsert ON CONFLICT (id): el proyecto ya existe → se devuelve su código, así EXCLUDED.code no lo cambia
  IF p_id IS NOT NULL THEN
    SELECT p.code INTO v_actual FROM public.projects_backoffice p WHERE p.id = p_id;
    IF FOUND THEN RETURN v_actual; END IF;
  END IF;
  -- seeds e importaciones (postgres, service_role): un código bien formado que nadie usa se queda
  v_yy := (regexp_match(p_code, '^PE-([0-9]{1,9})-([0-9]{2})$'))[2];
  IF p_keep AND v_yy IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('ops_09.project_code:' || v_yy, 0));
    IF NOT EXISTS (SELECT 1 FROM public.projects_backoffice p WHERE p.code = p_code) THEN RETURN p_code; END IF;
  END IF;
  RETURN private.next_project_code(to_char(now() AT TIME ZONE 'America/Mexico_City', 'YY'));
END $$;

-- SECURITY INVOKER a propósito: mira current_user (dentro de SECURITY DEFINER sería siempre postgres); lo que necesita ver
-- de todos los proyectos lo hacen next_project_code y project_code_on_insert.
CREATE OR REPLACE FUNCTION private.assign_project_code()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $$
BEGIN
  NEW.code := private.project_code_on_insert(NEW.id, NEW.code, current_user NOT IN ('authenticated', 'anon'));
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS projects_backoffice_assign_code ON public.projects_backoffice;
CREATE TRIGGER projects_backoffice_assign_code BEFORE INSERT ON public.projects_backoffice
  FOR EACH ROW EXECUTE FUNCTION private.assign_project_code();

-- 1d) Una cuenta no cambia el código (lo asigna el sistema)
CREATE OR REPLACE FUNCTION private.guard_project_code()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'El código del proyecto lo asigna el sistema' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS projects_backoffice_code_guard ON public.projects_backoffice;
CREATE TRIGGER projects_backoffice_code_guard BEFORE UPDATE OF code ON public.projects_backoffice
  FOR EACH ROW EXECUTE FUNCTION private.guard_project_code();

-- 2) Aerogeneradores del proyecto --------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_project_turbine()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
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
END $$;

DROP TRIGGER IF EXISTS project_turbines_guard ON public.project_turbines;
CREATE TRIGGER project_turbines_guard BEFORE INSERT OR UPDATE OR DELETE ON public.project_turbines
  FOR EACH ROW EXECUTE FUNCTION private.guard_project_turbine();

ALTER TABLE public.project_turbines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_turbines_select ON public.project_turbines;
CREATE POLICY project_turbines_select ON public.project_turbines FOR SELECT TO authenticated
  USING (project_id IN (SELECT private.visible_project_ids()));
DROP POLICY IF EXISTS project_turbines_admin_write ON public.project_turbines;
CREATE POLICY project_turbines_admin_write ON public.project_turbines FOR ALL TO authenticated
  USING ((SELECT private.has_permission('projects', 'write')) AND project_id IN (SELECT private.visible_project_ids()))
  WITH CHECK ((SELECT private.has_permission('projects', 'write')) AND project_id IN (SELECT private.visible_project_ids()));
REVOKE ALL ON public.project_turbines FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_turbines TO authenticated;

-- 2b) El reparto del paso 4 (project_team_turbines) solo con aerogeneradores del proyecto
DO $$
DECLARE v_n int;
BEGIN
  INSERT INTO public.project_turbines (project_id, turbine_id)
  SELECT DISTINCT x.project_id, x.turbine_id FROM public.project_team_turbines x
   WHERE NOT EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = x.project_id AND pt.turbine_id = x.turbine_id)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'ops_09: % aerogeneradores agregados a project_turbines desde project_team_turbines', v_n;
END $$;

-- cuerpo de ops_07 y UNA regla nueva (antes de «ya es de otro equipo»): el aerogenerador debe estar en project_turbines
CREATE OR REPLACE FUNCTION private.guard_project_team_turbine()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.project_teams t WHERE t.id = NEW.team_id AND t.project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'El equipo no es de este proyecto' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_teams t WHERE t.id = NEW.team_id AND t.is_active) THEN
    RAISE EXCEPTION 'El equipo no está activo' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.wind_turbines wt JOIN public.projects_backoffice p ON p.wind_farm_id = wt.farm_id
                  WHERE wt.id = NEW.turbine_id AND p.id = NEW.project_id) THEN
    RAISE EXCEPTION 'El aerogenerador no es del parque del proyecto' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = NEW.project_id AND pt.turbine_id = NEW.turbine_id) THEN
    RAISE EXCEPTION 'El aerogenerador no es del proyecto' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.project_team_turbines x
              WHERE x.project_id = NEW.project_id AND x.turbine_id = NEW.turbine_id AND x.team_id <> NEW.team_id
                AND NOT (TG_OP = 'UPDATE' AND x.team_id = OLD.team_id AND x.turbine_id = OLD.turbine_id)) THEN
    RAISE EXCEPTION 'El aerogenerador ya es de otro equipo del proyecto' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $$;

-- 3) Tipo de foto 11 ------------------------------------------------------------------------------------------------------------
DO $$
DECLARE v_n int;
BEGIN
  -- otra vez dentro de la transacción, ya con las tablas a la vista: si alguna fila lo usa, se aborta
  IF EXISTS (SELECT 1 FROM public.photos WHERE photo_type_id = 11)
     OR EXISTS (SELECT 1 FROM public.repair_photos WHERE photo_type_id = 11)
     OR EXISTS (SELECT 1 FROM public.repair_damage_photos WHERE photo_type_id = 11) THEN
    RAISE EXCEPTION 'ops_09: el tipo de foto 11 está en uso; no se puede quitar';
  END IF;
  DELETE FROM public.repair_photo_types WHERE id = 11;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RAISE NOTICE 'ops_09: el tipo de foto 11 ya no existía'; ELSE RAISE NOTICE 'ops_09: tipo de foto 11 «Bote: lote y caducidad» quitado'; END IF;
END $$;

-- 4) Columnas aprobadas -------------------------------------------------------------------------------------------------------
ALTER TABLE public.photos ADD COLUMN IF NOT EXISTS quality_rejected boolean NOT NULL DEFAULT false;
ALTER TABLE public.daily_reports ADD COLUMN IF NOT EXISTS missing_evidence_count integer NOT NULL DEFAULT 0;
DO $$ BEGIN
  ALTER TABLE public.daily_reports
    ADD CONSTRAINT daily_reports_missing_evidence_count_check CHECK (missing_evidence_count >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5) Lectura de vehicle_models para técnicos -----------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.is_active_collaborator()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.collaborators c WHERE c.user_id = (SELECT auth.uid()) AND c.is_active);
$$;

DROP POLICY IF EXISTS vehicle_models_field_select ON public.vehicle_models;
CREATE POLICY vehicle_models_field_select ON public.vehicle_models FOR SELECT TO authenticated
  USING (((SELECT private.has_role('repairer')) OR (SELECT private.has_role('auxiliar')) OR (SELECT private.is_active_collaborator()))
         AND NOT (SELECT private.has_role('client')));

-- 6) Quitar daños: planner, coordinador de palas y técnico del equipo; nadie borra filas ---------------------------------------
CREATE OR REPLACE FUNCTION public.archive_project_damage(p_damage uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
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
     OR EXISTS (SELECT 1 FROM public.damage_day_progress g WHERE g.damage_id = p_damage) THEN
    RAISE EXCEPTION 'El daño ya tiene trabajo de campo; no se puede quitar' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.repair_damages d SET is_archived = true, updated_at = now() WHERE d.id = p_damage;
END $$;

DROP POLICY IF EXISTS repair_damages_admin_delete ON public.repair_damages;
REVOKE DELETE ON public.repair_damages FROM authenticated, anon;

-- Una cuenta no cambia is_archived con un UPDATE directo (se quita solo con archive_project_damage, que corre como postgres)
CREATE OR REPLACE FUNCTION private.guard_damage_archive()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NEW.is_archived IS DISTINCT FROM OLD.is_archived THEN
    RAISE EXCEPTION 'Un daño solo se quita con «Quitar daño»' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS repair_damages_archive_guard ON public.repair_damages;
CREATE TRIGGER repair_damages_archive_guard BEFORE UPDATE OF is_archived ON public.repair_damages
  FOR EACH ROW EXECUTE FUNCTION private.guard_damage_archive();

-- 7) Dueño y permisos de ejecución -------------------------------------------------------------------------------------------
ALTER FUNCTION private.next_project_code(text) OWNER TO postgres;
ALTER FUNCTION private.project_code_on_insert(uuid, text, boolean) OWNER TO postgres;
ALTER FUNCTION private.assign_project_code() OWNER TO postgres;
ALTER FUNCTION private.guard_project_code() OWNER TO postgres;
ALTER FUNCTION private.guard_project_turbine() OWNER TO postgres;
ALTER FUNCTION private.guard_project_team_turbine() OWNER TO postgres;
ALTER FUNCTION private.is_active_collaborator() OWNER TO postgres;
ALTER FUNCTION private.guard_damage_archive() OWNER TO postgres;
ALTER FUNCTION public.archive_project_damage(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.next_project_code(text), private.project_code_on_insert(uuid, text, boolean),
  private.assign_project_code(), private.guard_project_code(), private.guard_project_turbine(),
  private.guard_project_team_turbine(), private.guard_damage_archive(), private.is_active_collaborator()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_active_collaborator() TO authenticated;   -- la usa la política (corre como authenticated)
-- el disparador del código corre como quien inserta (SECURITY INVOKER) y llama a esta. Solo calcula y devuelve un código (no
-- escribe nada); el esquema private no está expuesto en PostgREST.
GRANT EXECUTE ON FUNCTION private.project_code_on_insert(uuid, text, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.archive_project_damage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_project_damage(uuid) TO authenticated;

-- 8) Verificación posterior --------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.projects_backoffice GROUP BY code HAVING count(*) > 1), 'V1 quedan códigos repetidos';
  ASSERT (SELECT indisunique FROM pg_index WHERE indexrelid = 'public.projects_backoffice_code_key'::regclass), 'V2 falta el índice único de code';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.projects_backoffice'::regclass
                    AND tgname = 'projects_backoffice_assign_code' AND NOT tgisinternal), 'V3 falta el disparador del código';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.project_turbines'::regclass
                    AND tgname = 'project_turbines_guard' AND NOT tgisinternal), 'V4 falta el disparador de project_turbines';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.project_turbines'::regclass), 'V5 project_turbines sin RLS';
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_photo_types WHERE id = 11), 'V6 sigue el tipo de foto 11';
  ASSERT (SELECT is_nullable = 'NO' AND column_default = 'false' FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'photos' AND column_name = 'quality_rejected'), 'V7 photos.quality_rejected';
  ASSERT (SELECT is_nullable = 'NO' AND column_default = '0' FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'daily_reports' AND column_name = 'missing_evidence_count'),
         'V8 daily_reports.missing_evidence_count';
  ASSERT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vehicle_models'
                    AND policyname = 'vehicle_models_field_select'), 'V9 falta vehicle_models_field_select';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages' AND cmd IN ('DELETE', 'ALL')),
         'V10 repair_damages sigue con una política de borrado';
  ASSERT NOT has_table_privilege('authenticated', 'public.repair_damages', 'DELETE'), 'V11 authenticated sigue borrando daños';
  ASSERT position('is_repair_team_member' IN pg_get_functiondef('public.archive_project_damage(uuid)'::regprocedure)) > 0,
         'V12 archive_project_damage sin el técnico del equipo';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.projects_backoffice'::regclass
                    AND tgname = 'projects_backoffice_code_guard' AND NOT tgisinternal), 'V13 falta el guardia del código';
  ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'private.assign_project_code()'::regprocedure),
         'V14 assign_project_code no debe ser SECURITY DEFINER (mira current_user)';
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_team_turbines x WHERE NOT EXISTS (
           SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = x.project_id AND pt.turbine_id = x.turbine_id)),
         'V15 hay reparto del paso 4 con aerogeneradores que no son del proyecto';
  ASSERT position('El aerogenerador no es del proyecto' IN pg_get_functiondef('private.guard_project_team_turbine()'::regprocedure)) > 0,
         'V16 guard_project_team_turbine sin la regla de project_turbines';
END $$;

COMMIT;
