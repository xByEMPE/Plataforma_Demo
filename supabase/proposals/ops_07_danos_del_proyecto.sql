-- ops_07_danos_del_proyecto.sql  (APLICADA en avances-norm-db el 2026-12-28, reaplicada con la ronda de correcciones 1 y la ronda
-- final; pruebas 91, 49, 50, 76, 78, 87 y 90 en verde. SOLO Docker; nunca la nube sin aprobación)
-- Daños del proyecto (parte B de «asignar daños a equipos»): spec docs/superpowers/specs/2026-12-28-danos-del-proyecto-design.md,
-- plan docs/superpowers/plans/2026-12-28-danos-del-proyecto.md (tarea 1).
--
-- Por qué: el informe PRO-002 solo lo arma el equipo del daño y un daño sin equipo o sin número de reparación no genera informe;
-- hoy el portal no crea ni asigna daños. El planner y el coordinador de palas los importan de la inspección con dron del parque o
-- los capturan a mano (con fotos de referencia para el técnico), con número de reparación automático y equipo.
-- Los daños viejos y el registro de palas (wind_turbine_blades) no se tocan ni se leen: un daño nuevo se liga por proyecto +
-- aerogenerador del parque (turbine_id) + pala A/B/C + equipo, con blade_id NULL.
--
-- Qué hace:
-- 1) repair_damages: blade_id deja de ser obligatorio; columna source_finding_id → findings (ON DELETE SET NULL: si la app de
--    inspección borra el hallazgo, el daño se queda); índice único parcial (project_id, source_finding_id) para no importar dos
--    veces; índice único parcial (project_id, repair_number) para números puramente numéricos de daños no archivados.
-- 2) public.project_team_turbines (aerogeneradores de cada equipo, paso 4 del asistente, opcional): PK (team_id, turbine_id),
--    UNIQUE (project_id, turbine_id) (un aerogenerador es de un solo equipo por proyecto), FK (team_id, project_id) →
--    project_teams; guarda: equipo del proyecto, aerogenerador del parque del proyecto, mensaje claro si ya es de otro equipo.
--    RLS como project_teams: lee quien ve el proyecto (no el cliente); escribe projects:write con el proyecto visible.
-- 3) public.project_damage_photos (fotos de referencia del daño; no van a la app ni al PRO-002) y bucket privado damage-photos,
--    ruta <project_id>/<damage_id>/<archivo>, solo imágenes de hasta 15 MB (límites del bucket donde storage.buckets los
--    tiene: Supabase nube). Escritura solo por register_damage_photo. Lectura (tabla y archivos): el técnico
--    activo del equipo del daño (private.is_repair_team_member, cal_07) o la oficina que revisa reparaciones con el proyecto
--    visible (repair_reviews:approve o repairs:configure: planner y coordinador de palas, Calidad, TI). Nunca el cliente.
--    OJO: no se usa visible_damage_ids() para la oficina porque esa función da a cualquier técnico del proyecto todos los daños
--    del proyecto, y el técnico solo debe ver las fotos de los daños de su equipo.
-- 4) private.can_manage_project_damages(p_project): rol planner_palas o coord_palas y el proyecto visible (no cliente).
-- 5) Funciones (SECURITY DEFINER, dueño postgres, search_path vacío, para authenticated):
--    my_damage_permissions (can_manage y can_read: quién lee los daños en el portal), create_project_damages,
--    update_project_damage, assign_damages_team, archive_project_damage, register_damage_photo.
--    Validan permiso, aerogenerador del parque, catálogos activos, categoría 1–5, medidas > 0, equipo activo del proyecto y
--    hallazgo de una inspección del mismo parque. Número de reparación: candado por proyecto (pg_advisory_xact_lock)
--    y siguiente = máximo repair_number numérico del proyecto (archivados y legados incluidos) + 1; los números tipo 'E3-001' no
--    cuentan; un daño quitado (archivado) no libera su número.
--    Corregir: solo sin process_runs. Quitar (archivar): sin process_runs, consumos (repair_material_consumptions), fotos de
--    reparación (photos), avance diario (damage_day_progress) ni estado finalizado. Cambiar equipo: mientras no esté finalizado.
--    Las funciones no tocan daños legados (legacy_source o legacy_id) ni archivados.
-- 6) Políticas de repair_damages (ronda de correcciones 1, decisión del 28-dic):
--    · repair_damages_admin_write (FOR ALL) se cambia por repair_damages_admin_update y repair_damages_admin_delete (mismo USING:
--      repair_reviews:approve y daño visible; WITH CHECK = permiso y proyecto visible). Sin política de INSERT para authenticated:
--      un daño nuevo entra solo por create_project_damages (antes Calidad o TI podían insertar a mano en cualquier proyecto con
--      blade_id NULL y cualquier número). Ni el portal (src/) ni ninguna función de la base inserta daños como authenticated.
--    · repair_damages_supervisor_select: el supervisor lee, solo lectura, los daños nuevos (sin legacy_source ni legacy_id, no
--      archivados) de los proyectos que ve; los viejos siguen sin leerse. Lo mismo para sus fotos (can_read_damage_photos).
--    repair_damages_select y repair_damages_app_finalize se conservan.
-- 7) Bucket damage-photos: borrar un archivo solo si ninguna foto activa lo usa (limpieza tras un registro fallido); por eso
--    authenticated recibe DELETE en storage.objects (como en Supabase nube; OJO: activa también en Docker la política ya
--    existente «wtgmFile admin delete», que hasta hoy no tenía efecto por falta del privilegio).
-- Idempotente (IF NOT EXISTS, CREATE OR REPLACE, DROP … IF EXISTS). Verificación previa: aborta si faltan las piezas de las que
-- depende o si hay números de reparación repetidos que romperían el índice único.
--
-- Reversa (en este orden):
--   DROP POLICY repair_damages_supervisor_select, repair_damages_admin_update, repair_damages_admin_delete ON public.repair_damages;
--   CREATE POLICY repair_damages_admin_write ON public.repair_damages TO authenticated
--     USING ((SELECT private.has_permission('repair_reviews', 'approve')) AND id IN (SELECT private.visible_damage_ids()))
--     WITH CHECK ((SELECT private.has_permission('repair_reviews', 'approve')));
--   DROP POLICY damage_photos_files_insert ON storage.objects; DROP POLICY damage_photos_files_select ON storage.objects;
--   DROP POLICY damage_photos_files_delete ON storage.objects; REVOKE DELETE ON storage.objects FROM authenticated;
--   DELETE FROM storage.objects WHERE bucket_id = 'damage-photos'; DELETE FROM storage.buckets WHERE id = 'damage-photos';
--   DROP FUNCTION public.my_damage_permissions(uuid), public.create_project_damages(uuid, jsonb),
--     public.update_project_damage(uuid, jsonb), public.assign_damages_team(uuid[], uuid), public.archive_project_damage(uuid),
--     public.register_damage_photo(uuid, text, text, uuid);
--   DROP TABLE public.project_damage_photos, public.project_team_turbines;
--   DROP FUNCTION private.lock_project_damage(uuid), private.project_damage_fields(uuid, uuid, jsonb),
--     private.damage_measure(jsonb, text), private.guard_project_team_turbine(), private.can_upload_damage_photo(text),
--     private.can_read_damage_photo_file(text), private.can_delete_damage_photo_file(text), private.can_read_damage_photos(uuid),
--     private.can_manage_project_damages(uuid);
--   DROP INDEX public.repair_damages_project_number_key, public.repair_damages_project_finding_key,
--     public.repair_damages_source_finding_idx;
--   ALTER TABLE public.repair_damages DROP COLUMN source_finding_id;
--   ALTER TABLE public.repair_damages ALTER COLUMN blade_id SET NOT NULL;   -- solo si no quedan daños con blade_id NULL
-- Prueba: docker/local-db/tests/91_ops_07_danos_del_proyecto.sql

BEGIN;

-- 0) Verificación previa (deriva) ----------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_falta text;
  v_dups text;
BEGIN
  SELECT string_agg(f, ', ') INTO v_falta
    FROM unnest(ARRAY['private.has_role(text)', 'private.has_permission(text,text)', 'private.visible_project_ids()',
                      'private.is_repair_team_member(uuid)', 'private.try_uuid(text)', 'private.audit_row_change()']) f
   WHERE to_regprocedure(f) IS NULL;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'ops_07: faltan funciones de las que depende: %', v_falta; END IF;

  SELECT string_agg(t, ', ') INTO v_falta
    FROM unnest(ARRAY['public.repair_damages', 'public.project_teams', 'public.wind_turbines', 'public.repair_locations',
                      'public.repair_damage_types', 'public.process_runs', 'public.repair_material_consumptions', 'public.photos',
                      'public.damage_day_progress', 'public.findings', 'public.captures', 'public.blades', 'public.turbines',
                      'public.projects', 'storage.buckets', 'storage.objects']) t
   WHERE to_regclass(t) IS NULL;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'ops_07: faltan tablas de las que depende: %', v_falta; END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.repair_damages'::regclass
                    AND conname = 'repair_damages_id_project_key' AND contype = 'u') THEN
    RAISE EXCEPTION 'ops_07: falta UNIQUE (id, project_id) en repair_damages (la FK de las fotos lo usa)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.project_teams'::regclass
                    AND conname = 'project_teams_id_project_key' AND contype = 'u') THEN
    RAISE EXCEPTION 'ops_07: falta UNIQUE (id, project_id) en project_teams';
  END IF;
  -- Políticas de repair_damages: o las de la foto del 2026-12-28 (admin_write FOR ALL, select, app_finalize) o las de ops_07
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages'
         AND policyname IN ('repair_damages_select', 'repair_damages_app_finalize')) <> 2 THEN
    RAISE EXCEPTION 'ops_07: faltan repair_damages_select o repair_damages_app_finalize';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages'
                AND policyname = 'repair_damages_admin_write') THEN
    SELECT regexp_replace(qual, '\s+', ' ', 'g') || ' | ' || regexp_replace(with_check, '\s+', ' ', 'g') || ' | ' || cmd
      INTO v_falta FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'repair_damages' AND policyname = 'repair_damages_admin_write';
    IF v_falta IS DISTINCT FROM '(( SELECT private.has_permission(''repair_reviews''::text, ''approve''::text) AS has_permission) AND (id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids))) | ( SELECT private.has_permission(''repair_reviews''::text, ''approve''::text) AS has_permission) | ALL' THEN
      RAISE EXCEPTION 'ops_07: repair_damages_admin_write no es la de la foto del 2026-12-28: %', v_falta;
    END IF;
    IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages') <> 3 THEN
      RAISE EXCEPTION 'ops_07: repair_damages tiene políticas inesperadas';
    END IF;
    v_falta := NULL;
  ELSIF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages'
            AND policyname IN ('repair_damages_admin_update', 'repair_damages_admin_delete', 'repair_damages_supervisor_select')) <> 3
     OR (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages') <> 5 THEN
    RAISE EXCEPTION 'ops_07: las políticas de repair_damages no son ni las de la foto del 2026-12-28 ni las de ops_07';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'repair_damages'
                    AND column_name = 'blade_id') THEN
    RAISE EXCEPTION 'ops_07: repair_damages.blade_id no existe';
  END IF;

  SELECT string_agg(format('%s/%s (%s)', project_id, repair_number, n), ', ') INTO v_dups
    FROM (SELECT project_id, repair_number, count(*) AS n FROM public.repair_damages
           WHERE repair_number ~ '^[0-9]+$' AND NOT is_archived GROUP BY 1, 2 HAVING count(*) > 1) x;
  IF v_dups IS NOT NULL THEN
    RAISE EXCEPTION 'ops_07: hay números de reparación repetidos en un proyecto (%); corregirlos antes del índice único', v_dups;
  END IF;

  IF to_regclass('public.project_damage_photos') IS NOT NULL THEN RAISE NOTICE 'ops_07 ya aplicada: se vuelve a correr'; END IF;
END $$;

-- 1) repair_damages ----------------------------------------------------------------------------------------------------------
ALTER TABLE public.repair_damages ALTER COLUMN blade_id DROP NOT NULL;
ALTER TABLE public.repair_damages ADD COLUMN IF NOT EXISTS source_finding_id uuid REFERENCES public.findings(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS repair_damages_project_finding_key
  ON public.repair_damages (project_id, source_finding_id) WHERE source_finding_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS repair_damages_source_finding_idx
  ON public.repair_damages (source_finding_id) WHERE source_finding_id IS NOT NULL;   -- para la FK al borrar un hallazgo
CREATE UNIQUE INDEX IF NOT EXISTS repair_damages_project_number_key
  ON public.repair_damages (project_id, repair_number) WHERE repair_number ~ '^[0-9]+$' AND NOT is_archived;

-- 1b) Políticas de repair_damages: sin INSERT directo (solo create_project_damages); el supervisor lee los daños nuevos
DROP POLICY IF EXISTS repair_damages_admin_write ON public.repair_damages;
DROP POLICY IF EXISTS repair_damages_admin_update ON public.repair_damages;
CREATE POLICY repair_damages_admin_update ON public.repair_damages FOR UPDATE TO authenticated
  USING ((SELECT private.has_permission('repair_reviews', 'approve')) AND id IN (SELECT private.visible_damage_ids()))
  WITH CHECK ((SELECT private.has_permission('repair_reviews', 'approve')) AND project_id IN (SELECT private.visible_project_ids()));
DROP POLICY IF EXISTS repair_damages_admin_delete ON public.repair_damages;
CREATE POLICY repair_damages_admin_delete ON public.repair_damages FOR DELETE TO authenticated
  USING ((SELECT private.has_permission('repair_reviews', 'approve')) AND id IN (SELECT private.visible_damage_ids()));
DROP POLICY IF EXISTS repair_damages_supervisor_select ON public.repair_damages;
CREATE POLICY repair_damages_supervisor_select ON public.repair_damages FOR SELECT TO authenticated
  USING ((SELECT private.has_role('supervisor')) AND NOT (SELECT private.has_role('client'))
         AND legacy_source IS NULL AND legacy_id IS NULL AND NOT is_archived
         AND project_id IN (SELECT private.visible_project_ids()));

-- 2) Permiso y lectura de fotos -----------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.can_manage_project_damages(p_project uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT p_project IS NOT NULL
     AND ((SELECT private.has_role('planner_palas')) OR (SELECT private.has_role('coord_palas')))
     AND NOT (SELECT private.has_role('client'))
     AND p_project IN (SELECT private.visible_project_ids());
$$;

-- Quién lee las fotos de un daño (tabla y archivos): nunca el cliente;
--   · el técnico activo del equipo del daño, si el daño no está quitado;
--   · la oficina que revisa reparaciones (repair_reviews:approve o repairs:configure) con el proyecto visible;
--   · el supervisor con el proyecto visible, solo daños nuevos (sin legado) no quitados (misma regla que
--     repair_damages_supervisor_select).
CREATE OR REPLACE FUNCTION private.can_read_damage_photos(p_damage uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT p_damage IS NOT NULL
     AND NOT (SELECT private.has_role('client'))
     AND EXISTS (
       SELECT 1 FROM public.repair_damages d
        WHERE d.id = p_damage
          AND (   (NOT d.is_archived AND private.is_repair_team_member(d.id))
               OR (((SELECT private.has_permission('repair_reviews', 'approve')) OR (SELECT private.has_permission('repairs', 'configure')))
                   AND d.project_id IN (SELECT private.visible_project_ids()))
               OR ((SELECT private.has_role('supervisor'))
                   AND NOT d.is_archived AND d.legacy_source IS NULL AND d.legacy_id IS NULL
                   AND d.project_id IN (SELECT private.visible_project_ids()))));
$$;

-- Ruta del bucket damage-photos: <project_id>/<damage_id>/<archivo> (sin subcarpetas ni «/» final); el daño debe ser de ese
-- proyecto, nuevo y no quitado, y la cuenta debe gestionar los daños del proyecto
CREATE OR REPLACE FUNCTION private.can_upload_damage_photo(p_name text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.repair_damages d
     WHERE d.id = private.try_uuid(split_part(p_name, '/', 2))
       AND d.project_id = private.try_uuid(split_part(p_name, '/', 1))
       AND split_part(p_name, '/', 3) <> '' AND split_part(p_name, '/', 4) = '' AND right(p_name, 1) <> '/'
       AND NOT d.is_archived AND d.legacy_source IS NULL AND d.legacy_id IS NULL
       AND private.can_manage_project_damages(d.project_id));
$$;

CREATE OR REPLACE FUNCTION private.can_read_damage_photo_file(p_name text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.repair_damages d
     WHERE d.id = private.try_uuid(split_part(p_name, '/', 2))
       AND d.project_id = private.try_uuid(split_part(p_name, '/', 1))
       AND private.can_read_damage_photos(d.id));
$$;

-- 3) Aerogeneradores por equipo ------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_team_turbines (
  project_id uuid NOT NULL REFERENCES public.projects_backoffice(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.project_teams(id) ON DELETE CASCADE,
  turbine_id uuid NOT NULL REFERENCES public.wind_turbines(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_team_turbines_pkey PRIMARY KEY (team_id, turbine_id),
  CONSTRAINT project_team_turbines_project_turbine_key UNIQUE (project_id, turbine_id),
  CONSTRAINT project_team_turbines_team_project_fkey FOREIGN KEY (team_id, project_id)
    REFERENCES public.project_teams(id, project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS project_team_turbines_turbine_idx ON public.project_team_turbines (turbine_id);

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
  IF EXISTS (SELECT 1 FROM public.project_team_turbines x
              WHERE x.project_id = NEW.project_id AND x.turbine_id = NEW.turbine_id AND x.team_id <> NEW.team_id
                AND NOT (TG_OP = 'UPDATE' AND x.team_id = OLD.team_id AND x.turbine_id = OLD.turbine_id)) THEN
    RAISE EXCEPTION 'El aerogenerador ya es de otro equipo del proyecto' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS project_team_turbines_guard ON public.project_team_turbines;
CREATE TRIGGER project_team_turbines_guard BEFORE INSERT OR UPDATE ON public.project_team_turbines
  FOR EACH ROW EXECUTE FUNCTION private.guard_project_team_turbine();
DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.project_team_turbines;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.project_team_turbines
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

ALTER TABLE public.project_team_turbines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_team_turbines_select ON public.project_team_turbines;
CREATE POLICY project_team_turbines_select ON public.project_team_turbines FOR SELECT TO authenticated
  USING (project_id IN (SELECT private.visible_project_ids()) AND NOT (SELECT private.has_role('client')));
DROP POLICY IF EXISTS project_team_turbines_admin_write ON public.project_team_turbines;
CREATE POLICY project_team_turbines_admin_write ON public.project_team_turbines FOR ALL TO authenticated
  USING ((SELECT private.has_permission('projects', 'write')) AND project_id IN (SELECT private.visible_project_ids()))
  WITH CHECK ((SELECT private.has_permission('projects', 'write')) AND project_id IN (SELECT private.visible_project_ids()));
REVOKE ALL ON public.project_team_turbines FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_team_turbines TO authenticated;

-- 4) Fotos de referencia del daño --------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_damage_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects_backoffice(id) ON DELETE CASCADE,
  damage_id uuid NOT NULL,
  storage_path text NOT NULL,
  source text NOT NULL,
  source_capture_id uuid REFERENCES public.captures(id) ON DELETE SET NULL,
  uploaded_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  CONSTRAINT project_damage_photos_storage_path_key UNIQUE (storage_path),
  CONSTRAINT project_damage_photos_source_check CHECK (source IN ('captura', 'inspeccion')),
  CONSTRAINT project_damage_photos_damage_fkey FOREIGN KEY (damage_id, project_id)
    REFERENCES public.repair_damages(id, project_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS project_damage_photos_damage_idx ON public.project_damage_photos (damage_id, project_id);
CREATE INDEX IF NOT EXISTS project_damage_photos_project_idx ON public.project_damage_photos (project_id);
CREATE INDEX IF NOT EXISTS project_damage_photos_capture_idx ON public.project_damage_photos (source_capture_id)
  WHERE source_capture_id IS NOT NULL;

DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.project_damage_photos;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.project_damage_photos
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

ALTER TABLE public.project_damage_photos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS project_damage_photos_select ON public.project_damage_photos;
CREATE POLICY project_damage_photos_select ON public.project_damage_photos FOR SELECT TO authenticated
  USING (private.can_read_damage_photos(damage_id));
REVOKE ALL ON public.project_damage_photos FROM anon, authenticated;
GRANT SELECT ON public.project_damage_photos TO authenticated;   -- se escribe solo con register_damage_photo

-- 5) Ayudantes de las funciones --------------------------------------------------------------------------------------------
-- Medida opcional en mm: null si falta; número (o texto numérico) > 0
CREATE OR REPLACE FUNCTION private.damage_measure(p_item jsonb, p_key text)
 RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path TO ''
AS $$
DECLARE
  v jsonb := p_item -> p_key;
  v_txt text;
  n numeric;
BEGIN
  IF v IS NULL OR jsonb_typeof(v) = 'null' THEN RETURN NULL; END IF;
  v_txt := btrim(v #>> '{}');
  IF jsonb_typeof(v) = 'string' AND v_txt = '' THEN RETURN NULL; END IF;
  IF jsonb_typeof(v) NOT IN ('number', 'string') OR v_txt !~ '^-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$' THEN
    RAISE EXCEPTION 'Las medidas deben ser números' USING ERRCODE = 'P0001';
  END IF;
  n := v_txt::numeric;
  IF n <= 0 THEN RAISE EXCEPTION 'Las medidas deben ser mayores que cero' USING ERRCODE = 'P0001'; END IF;
  RETURN n;
END $$;

-- Valida un daño (alta o corrección ya combinada) y devuelve los campos listos para guardar (sin número ni hallazgo)
CREATE OR REPLACE FUNCTION private.project_damage_fields(p_project uuid, p_farm uuid, p_item jsonb)
 RETURNS public.repair_damages LANGUAGE plpgsql STABLE SET search_path TO ''
AS $$
DECLARE
  v public.repair_damages;
  v_key text;
  v_side text;
BEGIN
  IF p_item IS NULL OR jsonb_typeof(p_item) <> 'object' THEN
    RAISE EXCEPTION 'Cada daño debe ser un objeto' USING ERRCODE = 'P0001';
  END IF;
  SELECT k INTO v_key FROM jsonb_object_keys(p_item) k
   WHERE k <> ALL (ARRAY['turbine_id', 'blade_position', 'location_id', 'damage_type_id', 'severity', 'length_mm', 'width_mm',
                         'radius_start_mm', 'radius_end_mm', 'team_id', 'source_finding_id'])
   ORDER BY k LIMIT 1;
  IF v_key IS NOT NULL THEN RAISE EXCEPTION 'Campo desconocido en el daño: %', v_key USING ERRCODE = 'P0001'; END IF;

  v.turbine_id := private.try_uuid(p_item ->> 'turbine_id');
  IF v.turbine_id IS NULL OR p_farm IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.wind_turbines wt WHERE wt.id = v.turbine_id AND wt.farm_id = p_farm) THEN
    RAISE EXCEPTION 'El aerogenerador no es del parque del proyecto' USING ERRCODE = 'P0001';
  END IF;

  IF coalesce(p_item ->> 'blade_position', '') NOT IN ('A', 'B', 'C') THEN
    RAISE EXCEPTION 'La pala debe ser A, B o C' USING ERRCODE = 'P0001';
  END IF;
  v.blade_position := (p_item ->> 'blade_position')::public.blade_position_enum;

  IF coalesce(p_item ->> 'location_id', '') !~ '^[0-9]{1,4}$' THEN
    RAISE EXCEPTION 'La sección de la pala no es válida' USING ERRCODE = 'P0001';
  END IF;
  SELECT l.id, l.side INTO v.location_id, v_side FROM public.repair_locations l WHERE l.id = (p_item ->> 'location_id')::smallint;
  IF NOT FOUND THEN RAISE EXCEPTION 'La sección de la pala no es válida' USING ERRCODE = 'P0001'; END IF;
  v.shell_side := CASE WHEN v_side IN ('LW', 'WW') THEN v_side END;
  v.edge_side := CASE WHEN v_side IN ('LE', 'TE') THEN v_side END;

  v.damage_type_id := private.try_uuid(p_item ->> 'damage_type_id');
  IF v.damage_type_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.repair_damage_types t WHERE t.id = v.damage_type_id AND t.is_active) THEN
    RAISE EXCEPTION 'El tipo de daño no existe o no está activo' USING ERRCODE = 'P0001';
  END IF;

  IF coalesce(p_item ->> 'severity', '') !~ '^[1-5]$' THEN
    RAISE EXCEPTION 'La categoría debe ser de 1 a 5' USING ERRCODE = 'P0001';
  END IF;
  v.severity := (p_item ->> 'severity')::smallint;

  v.length_mm := private.damage_measure(p_item, 'length_mm');
  v.width_mm := private.damage_measure(p_item, 'width_mm');
  v.radius_start_mm := private.damage_measure(p_item, 'radius_start_mm');
  v.radius_end_mm := private.damage_measure(p_item, 'radius_end_mm');
  IF v.radius_end_mm < v.radius_start_mm THEN
    RAISE EXCEPTION 'El radio final no puede ser menor que el inicial' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(p_item -> 'team_id') IS DISTINCT FROM 'null' AND p_item ? 'team_id' THEN
    v.team_id := private.try_uuid(p_item ->> 'team_id');
    IF v.team_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.project_teams pt
                                         WHERE pt.id = v.team_id AND pt.project_id = p_project AND pt.is_active) THEN
      RAISE EXCEPTION 'El equipo no es un equipo activo de este proyecto' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN v;
END $$;

-- Bloquea un daño que gestiona el portal (permiso, no legado, no quitado) y lo devuelve
CREATE OR REPLACE FUNCTION private.lock_project_damage(p_damage uuid)
 RETURNS public.repair_damages LANGUAGE plpgsql SET search_path TO ''
AS $$
DECLARE
  v public.repair_damages;
BEGIN
  SELECT * INTO v FROM public.repair_damages d WHERE d.id = p_damage FOR UPDATE;
  IF NOT FOUND OR NOT private.can_manage_project_damages(v.project_id) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar los daños de este proyecto' USING ERRCODE = '42501';
  END IF;
  IF v.legacy_source IS NOT NULL OR v.legacy_id IS NOT NULL THEN
    RAISE EXCEPTION 'Este daño no se gestiona desde el portal' USING ERRCODE = 'P0001';
  END IF;
  IF v.is_archived THEN RAISE EXCEPTION 'El daño ya se quitó' USING ERRCODE = 'P0001'; END IF;
  RETURN v;
END $$;

-- 6) Funciones del portal ------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_damage_permissions(p_project uuid)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT jsonb_build_object(
    'can_manage', coalesce(private.can_manage_project_damages(p_project), false),
    -- can_read (ronda final): quién lee los daños del proyecto en el portal; misma oficina que lee las fotos (repair_reviews:approve
    -- o repairs:configure) o el supervisor, con el proyecto visible y nunca el cliente. Sin él, el portal oculta la pestaña.
    'can_read', coalesce(p_project IS NOT NULL
      AND NOT (SELECT private.has_role('client'))
      AND p_project IN (SELECT private.visible_project_ids())
      AND ((SELECT private.has_permission('repair_reviews', 'approve')) OR (SELECT private.has_permission('repairs', 'configure'))
           OR (SELECT private.has_role('supervisor'))), false));
$$;

CREATE OR REPLACE FUNCTION public.create_project_damages(p_project uuid, p_items jsonb)
 RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_farm uuid;
  v_next numeric;
  v_item jsonb;
  v public.repair_damages;
  v_finding uuid;
  v_id uuid;
  v_ids uuid[] := '{}';
  v_constraint text;
BEGIN
  IF NOT private.can_manage_project_damages(p_project) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar los daños de este proyecto' USING ERRCODE = '42501';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'No hay daños para guardar' USING ERRCODE = 'P0001';
  END IF;
  SELECT p.wind_farm_id INTO v_farm FROM public.projects_backoffice p WHERE p.id = p_project;
  IF v_farm IS NULL THEN
    RAISE EXCEPTION 'El proyecto no tiene parque: elígelo antes de capturar daños' USING ERRCODE = 'P0001';
  END IF;

  -- Un alta a la vez por proyecto: dos personas capturando no repiten ni saltan números
  PERFORM pg_advisory_xact_lock(hashtextextended('ops_07.repair_number:' || p_project::text, 0));
  SELECT coalesce(max(d.repair_number::numeric), 0) + 1 INTO v_next
    FROM public.repair_damages d WHERE d.project_id = p_project AND d.repair_number ~ '^[0-9]+$';

  FOR v_item IN SELECT a.e FROM jsonb_array_elements(p_items) WITH ORDINALITY AS a(e, i) ORDER BY a.i LOOP
    v := private.project_damage_fields(p_project, v_farm, v_item);

    v_finding := NULL;
    IF jsonb_typeof(v_item -> 'source_finding_id') IS DISTINCT FROM 'null' AND v_item ? 'source_finding_id' THEN
      v_finding := private.try_uuid(v_item ->> 'source_finding_id');
      IF v_finding IS NULL OR NOT EXISTS (
           SELECT 1 FROM public.findings f
             JOIN public.captures c ON c.id = f.capture_id
             JOIN public.blades b ON b.id = c.blade_id
             JOIN public.turbines t ON t.id = b.turbine_id
             JOIN public.projects i ON i.id = t.project_id
            WHERE f.id = v_finding AND f.type = 'damage' AND i.wind_farm_id = v_farm) THEN
        RAISE EXCEPTION 'El hallazgo no es un daño de una inspección de este parque' USING ERRCODE = 'P0001';
      END IF;
      IF EXISTS (SELECT 1 FROM public.repair_damages d WHERE d.project_id = p_project AND d.source_finding_id = v_finding) THEN
        RAISE EXCEPTION 'Ya importado' USING ERRCODE = 'P0001', DETAIL = v_finding::text;
      END IF;
    END IF;

    BEGIN
      INSERT INTO public.repair_damages (project_id, wind_farm_id, turbine_id, blade_position, team_id, location_id, damage_type_id,
                                         severity, length_mm, width_mm, radius_start_mm, radius_end_mm, shell_side, edge_side,
                                         repair_number, status, blade_id, source_finding_id)
      VALUES (p_project, v_farm, v.turbine_id, v.blade_position, v.team_id, v.location_id, v.damage_type_id,
              v.severity, v.length_mm, v.width_mm, v.radius_start_mm, v.radius_end_mm, v.shell_side, v.edge_side,
              v_next::text, 'en_proceso', NULL, v_finding)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF v_constraint = 'repair_damages_project_finding_key' THEN   -- otra pestaña lo importó al mismo tiempo
        RAISE EXCEPTION 'Ya importado' USING ERRCODE = 'P0001', DETAIL = v_finding::text;
      END IF;
      RAISE EXCEPTION 'Otro daño del proyecto ya usa el número de reparación %', v_next::text USING ERRCODE = 'P0001';
    END;
    v_ids := v_ids || v_id;
    v_next := v_next + 1;
  END LOOP;
  RETURN v_ids;
END $$;

CREATE OR REPLACE FUNCTION public.update_project_damage(p_damage uuid, p_patch jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_cur public.repair_damages;
  v public.repair_damages;
  v_key text;
  v_farm uuid;
  v_merged jsonb;
BEGIN
  v_cur := private.lock_project_damage(p_damage);
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'Los cambios del daño deben ser un objeto' USING ERRCODE = 'P0001';
  END IF;
  SELECT k INTO v_key FROM jsonb_object_keys(p_patch) k
   WHERE k <> ALL (ARRAY['turbine_id', 'blade_position', 'location_id', 'damage_type_id', 'severity', 'length_mm', 'width_mm',
                         'radius_start_mm', 'radius_end_mm', 'team_id'])
   ORDER BY k LIMIT 1;
  IF v_key IS NOT NULL THEN RAISE EXCEPTION 'Campo no editable: %', v_key USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.process_runs r WHERE r.damage_id = p_damage) THEN
    RAISE EXCEPTION 'El daño ya tiene trabajo de campo; no se puede corregir' USING ERRCODE = 'P0001';
  END IF;
  IF v_cur.status = 'finalizado' THEN
    RAISE EXCEPTION 'El daño está finalizado y no admite cambios' USING ERRCODE = 'P0001';
  END IF;

  SELECT p.wind_farm_id INTO v_farm FROM public.projects_backoffice p WHERE p.id = v_cur.project_id;
  -- lo que no viene en el parche se queda como está; el equipo solo se valida si viene (uno ya inactivo no impide corregir)
  v_merged := jsonb_build_object('turbine_id', v_cur.turbine_id, 'blade_position', v_cur.blade_position,
                                 'location_id', v_cur.location_id, 'damage_type_id', v_cur.damage_type_id,
                                 'severity', v_cur.severity, 'length_mm', v_cur.length_mm, 'width_mm', v_cur.width_mm,
                                 'radius_start_mm', v_cur.radius_start_mm, 'radius_end_mm', v_cur.radius_end_mm) || p_patch;
  v := private.project_damage_fields(v_cur.project_id, v_farm, v_merged);
  IF NOT p_patch ? 'team_id' THEN v.team_id := v_cur.team_id; END IF;

  UPDATE public.repair_damages d
     SET wind_farm_id = v_farm, turbine_id = v.turbine_id, blade_position = v.blade_position, location_id = v.location_id,
         shell_side = v.shell_side, edge_side = v.edge_side, damage_type_id = v.damage_type_id, severity = v.severity,
         length_mm = v.length_mm, width_mm = v.width_mm, radius_start_mm = v.radius_start_mm, radius_end_mm = v.radius_end_mm,
         team_id = v.team_id, updated_at = now()
   WHERE d.id = p_damage;
END $$;

CREATE OR REPLACE FUNCTION public.assign_damages_team(p_damages uuid[], p_team uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_ids uuid[];
  v_found int;
  v_projects int;
  v_project uuid;
  v_legacy boolean;
  v_archived boolean;
  v_final boolean;
  v_projects_changed boolean;
  v_n int;
BEGIN
  SELECT coalesce(array_agg(DISTINCT x), '{}') INTO v_ids FROM unnest(p_damages) x WHERE x IS NOT NULL;
  IF cardinality(v_ids) = 0 THEN RETURN 0; END IF;

  -- Primero el permiso (sin bloquear ni mirar filas de proyectos ajenos), luego el candado
  SELECT count(*), count(DISTINCT d.project_id), (array_agg(d.project_id))[1]
    INTO v_found, v_projects, v_project
    FROM public.repair_damages d WHERE d.id = ANY (v_ids);
  IF v_found <> cardinality(v_ids) OR v_projects <> 1 OR NOT private.can_manage_project_damages(v_project) THEN
    IF v_projects > 1 AND NOT EXISTS (SELECT 1 FROM public.repair_damages d WHERE d.id = ANY (v_ids)
                                         AND NOT private.can_manage_project_damages(d.project_id)) THEN
      RAISE EXCEPTION 'Los daños deben ser del mismo proyecto' USING ERRCODE = 'P0001';
    END IF;
    RAISE EXCEPTION 'Sin permiso para gestionar los daños de este proyecto' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.repair_damages d WHERE d.id = ANY (v_ids) ORDER BY d.id FOR UPDATE;
  SELECT bool_or(d.project_id <> v_project), bool_or(d.legacy_source IS NOT NULL OR d.legacy_id IS NOT NULL),
         bool_or(d.is_archived), bool_or(d.status = 'finalizado')
    INTO v_projects_changed, v_legacy, v_archived, v_final
    FROM public.repair_damages d WHERE d.id = ANY (v_ids);
  IF v_projects_changed THEN RAISE EXCEPTION 'Los daños deben ser del mismo proyecto' USING ERRCODE = 'P0001'; END IF;
  IF v_legacy THEN RAISE EXCEPTION 'Este daño no se gestiona desde el portal' USING ERRCODE = 'P0001'; END IF;
  IF v_archived THEN RAISE EXCEPTION 'El daño ya se quitó' USING ERRCODE = 'P0001'; END IF;
  IF v_final THEN RAISE EXCEPTION 'Hay daños finalizados: su equipo ya no cambia' USING ERRCODE = 'P0001'; END IF;
  IF p_team IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.project_teams pt
                                         WHERE pt.id = p_team AND pt.project_id = v_project AND pt.is_active) THEN
    RAISE EXCEPTION 'El equipo no es un equipo activo de este proyecto' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.repair_damages d SET team_id = p_team, updated_at = now() WHERE d.id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

CREATE OR REPLACE FUNCTION public.archive_project_damage(p_damage uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v public.repair_damages;
BEGIN
  v := private.lock_project_damage(p_damage);
  IF v.status = 'finalizado'
     OR EXISTS (SELECT 1 FROM public.process_runs r WHERE r.damage_id = p_damage)
     OR EXISTS (SELECT 1 FROM public.repair_material_consumptions m WHERE m.damage_id = p_damage)
     OR EXISTS (SELECT 1 FROM public.photos ph WHERE ph.damage_id = p_damage)
     OR EXISTS (SELECT 1 FROM public.damage_day_progress g WHERE g.damage_id = p_damage) THEN
    RAISE EXCEPTION 'El daño ya tiene trabajo de campo; no se puede quitar' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.repair_damages d SET is_archived = true, updated_at = now() WHERE d.id = p_damage;
END $$;

CREATE OR REPLACE FUNCTION public.register_damage_photo(p_damage uuid, p_path text, p_source text, p_capture uuid DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v public.repair_damages;
  v_prefix text;
  v_farm uuid;
  v_id uuid;
BEGIN
  v := private.lock_project_damage(p_damage);
  IF p_source IS NULL OR p_source NOT IN ('captura', 'inspeccion') THEN
    RAISE EXCEPTION 'El origen de la foto debe ser captura o inspeccion' USING ERRCODE = 'P0001';
  END IF;
  v_prefix := v.project_id::text || '/' || v.id::text || '/';
  IF p_path IS NULL OR left(p_path, length(v_prefix)) <> v_prefix OR length(p_path) = length(v_prefix)
     OR strpos(substr(p_path, length(v_prefix) + 1), '/') > 0 THEN
    RAISE EXCEPTION 'La ruta de la foto no es de este daño' USING ERRCODE = 'P0001';
  END IF;
  IF p_source = 'captura' AND p_capture IS NOT NULL THEN
    RAISE EXCEPTION 'Una foto capturada no lleva captura de la inspección' USING ERRCODE = 'P0001';
  END IF;
  IF p_source = 'inspeccion' THEN
    SELECT p.wind_farm_id INTO v_farm FROM public.projects_backoffice p WHERE p.id = v.project_id;
    IF p_capture IS NULL OR NOT EXISTS (
         SELECT 1 FROM public.captures c
           JOIN public.blades b ON b.id = c.blade_id
           JOIN public.turbines t ON t.id = b.turbine_id
           JOIN public.projects i ON i.id = t.project_id
          WHERE c.id = p_capture AND i.wind_farm_id = v_farm) THEN
      RAISE EXCEPTION 'La captura no es de una inspección de este parque' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- No quedan filas de foto sin archivo: primero se sube (storage.objects) y luego se registra
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'damage-photos' AND o.name = p_path) THEN
    RAISE EXCEPTION 'La foto no se ha subido' USING ERRCODE = 'P0001', DETAIL = p_path;
  END IF;

  INSERT INTO public.project_damage_photos (project_id, damage_id, storage_path, source, source_capture_id, uploaded_by)
  VALUES (v.project_id, v.id, p_path, p_source, p_capture, (SELECT auth.uid()))
  ON CONFLICT (storage_path) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN   -- la misma ruta ya estaba registrada (reintento; es de este daño por el prefijo): se reactiva si hacía falta
    UPDATE public.project_damage_photos ph
       SET is_active = true, source = p_source, source_capture_id = p_capture
     WHERE ph.storage_path = p_path
    RETURNING ph.id INTO v_id;
  END IF;
  RETURN v_id;
END $$;

-- Borrar un archivo (limpieza de una subida cuyo registro falló): quien puede subirlo, y solo si ninguna foto activa lo usa
CREATE OR REPLACE FUNCTION private.can_delete_damage_photo_file(p_name text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT private.can_upload_damage_photo(p_name)
     AND NOT EXISTS (SELECT 1 FROM public.project_damage_photos ph WHERE ph.storage_path = p_name AND ph.is_active);
$$;

-- 7) Dueño y permisos de ejecución -------------------------------------------------------------------------------------------
ALTER FUNCTION private.can_delete_damage_photo_file(text) OWNER TO postgres;
ALTER FUNCTION private.can_manage_project_damages(uuid) OWNER TO postgres;
ALTER FUNCTION private.can_read_damage_photos(uuid) OWNER TO postgres;
ALTER FUNCTION private.can_upload_damage_photo(text) OWNER TO postgres;
ALTER FUNCTION private.can_read_damage_photo_file(text) OWNER TO postgres;
ALTER FUNCTION private.guard_project_team_turbine() OWNER TO postgres;
ALTER FUNCTION private.damage_measure(jsonb, text) OWNER TO postgres;
ALTER FUNCTION private.project_damage_fields(uuid, uuid, jsonb) OWNER TO postgres;
ALTER FUNCTION private.lock_project_damage(uuid) OWNER TO postgres;
ALTER FUNCTION public.my_damage_permissions(uuid) OWNER TO postgres;
ALTER FUNCTION public.create_project_damages(uuid, jsonb) OWNER TO postgres;
ALTER FUNCTION public.update_project_damage(uuid, jsonb) OWNER TO postgres;
ALTER FUNCTION public.assign_damages_team(uuid[], uuid) OWNER TO postgres;
ALTER FUNCTION public.archive_project_damage(uuid) OWNER TO postgres;
ALTER FUNCTION public.register_damage_photo(uuid, text, text, uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION private.can_manage_project_damages(uuid), private.can_read_damage_photos(uuid),
  private.can_upload_damage_photo(text), private.can_read_damage_photo_file(text), private.guard_project_team_turbine(),
  private.damage_measure(jsonb, text), private.project_damage_fields(uuid, uuid, jsonb), private.lock_project_damage(uuid),
  private.can_delete_damage_photo_file(text)
  FROM PUBLIC, anon, authenticated;
-- las de las políticas (corren como authenticated)
GRANT EXECUTE ON FUNCTION private.can_manage_project_damages(uuid), private.can_read_damage_photos(uuid),
  private.can_upload_damage_photo(text), private.can_read_damage_photo_file(text), private.can_delete_damage_photo_file(text)
  TO authenticated;
REVOKE ALL ON FUNCTION public.my_damage_permissions(uuid), public.create_project_damages(uuid, jsonb),
  public.update_project_damage(uuid, jsonb), public.assign_damages_team(uuid[], uuid), public.archive_project_damage(uuid),
  public.register_damage_photo(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_damage_permissions(uuid), public.create_project_damages(uuid, jsonb),
  public.update_project_damage(uuid, jsonb), public.assign_damages_team(uuid[], uuid), public.archive_project_damage(uuid),
  public.register_damage_photo(uuid, text, text, uuid) TO authenticated;

-- 8) Bucket damage-photos (privado) y sus políticas ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public) VALUES ('damage-photos', 'damage-photos', false) ON CONFLICT (id) DO NOTHING;
-- Límites del bucket (ronda final): solo imágenes de hasta 15 MB. En Supabase nube storage.buckets tiene file_size_limit y
-- allowed_mime_types; el storage local de Docker no (su pasarela no los aplica): ahí se omite con un aviso.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'storage' AND table_name = 'buckets'
                AND column_name = 'file_size_limit')
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'storage' AND table_name = 'buckets'
                    AND column_name = 'allowed_mime_types') THEN
    EXECUTE $u$UPDATE storage.buckets
                  SET file_size_limit = 15728640,
                      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic']
                WHERE id = 'damage-photos'$u$;
  ELSE
    RAISE NOTICE 'storage.buckets sin file_size_limit/allowed_mime_types (Docker): límites del bucket damage-photos omitidos';
  END IF;
END $$;
DROP POLICY IF EXISTS damage_photos_files_insert ON storage.objects;
CREATE POLICY damage_photos_files_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'damage-photos' AND private.can_upload_damage_photo(name));
DROP POLICY IF EXISTS damage_photos_files_select ON storage.objects;
CREATE POLICY damage_photos_files_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'damage-photos' AND private.can_read_damage_photo_file(name));
DROP POLICY IF EXISTS damage_photos_files_delete ON storage.objects;
CREATE POLICY damage_photos_files_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'damage-photos' AND private.can_delete_damage_photo_file(name));
GRANT DELETE ON storage.objects TO authenticated;   -- como en Supabase nube; cada bucket lo limita con sus políticas

-- 9) Verificación posterior --------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT is_nullable = 'YES' FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'repair_damages' AND column_name = 'blade_id'), 'V1 blade_id sigue obligatorio';
  ASSERT to_regclass('public.repair_damages_project_finding_key') IS NOT NULL
     AND to_regclass('public.repair_damages_project_number_key') IS NOT NULL, 'V2 faltan los índices únicos de repair_damages';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.project_team_turbines'::regclass)
     AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.project_damage_photos'::regclass), 'V3 tablas nuevas sin RLS';
  ASSERT NOT has_table_privilege('authenticated', 'public.project_damage_photos', 'INSERT'), 'V4 authenticated inserta fotos directo';
  ASSERT (SELECT NOT public FROM storage.buckets WHERE id = 'damage-photos'), 'V5 el bucket damage-photos no es privado';
  ASSERT NOT has_function_privilege('anon', 'public.create_project_damages(uuid, jsonb)', 'EXECUTE'), 'V6 anon ejecuta las funciones';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages'
                        AND cmd IN ('INSERT', 'ALL')), 'V7 repair_damages sigue con una política que deja insertar directo';
  ASSERT (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damages') = 5,
         'V8 repair_damages no tiene las 5 políticas esperadas';
END $$;

COMMIT;
