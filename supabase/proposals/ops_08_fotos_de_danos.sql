-- ops_08_fotos_de_danos.sql  (PROPUESTA; SOLO Docker avances-norm-db; nunca la nube sin aprobación)
-- Paso 5 «Daños» y fotos con vista previa: spec docs/superpowers/specs/2026-12-28-paso5-danos-y-fotos-design.md,
-- plan docs/superpowers/plans/2026-12-28-paso5-danos-y-fotos.md (tarea 1). Depende de ops_07_danos_del_proyecto.sql.
--
-- Por qué: el portal deja quitar una foto de referencia de un daño y limita a 10 las fotos activas por daño.
--
-- Qué hace:
-- 1) public.remove_damage_photo(p_photo uuid) → text (SECURITY DEFINER, dueño postgres, search_path vacío, EXECUTE a authenticated):
--    bloquea la fila de la foto, exige private.can_manage_project_damages(proyecto de la foto), la desactiva (is_active = false)
--    y devuelve su storage_path para que el portal borre el archivo (la política de borrado de ops_07 lo permite porque ya
--    ninguna foto activa lo usa). Foto inexistente o de un proyecto sin permiso → 42501 con el mismo mensaje (no revela si
--    existe). Idempotente: una foto ya inactiva devuelve su ruta sin cambiar nada. Si el borrado del archivo falla, la foto ya
--    no aparece en el daño y no queda fila activa apuntando a un archivo borrado.
-- 2) public.register_damage_photo: CREATE OR REPLACE con el cuerpo de ops_07 y UNA adición: si el daño ya tiene 10 fotos activas
--    (sin contar la fila de la misma ruta, que es la que un reintento reactiva o reconfirma) → «Máximo 10 fotos por daño».
--    El daño queda bloqueado por lock_project_damage, así que dos registros a la vez no pasan de 10. Mismos permisos.
-- Idempotente (CREATE OR REPLACE). Verificación previa: aborta si faltan las piezas de ops_07.
--
-- Reversa:
--   DROP FUNCTION public.remove_damage_photo(uuid);
--   y volver a correr supabase/proposals/ops_07_danos_del_proyecto.sql (redefine register_damage_photo sin el tope de 10).
-- Prueba: docker/local-db/tests/92_ops_08_fotos_de_danos.sql

BEGIN;

-- 0) Verificación previa (deriva) ----------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_falta text;
BEGIN
  SELECT string_agg(f, ', ') INTO v_falta
    FROM unnest(ARRAY['private.can_manage_project_damages(uuid)', 'private.lock_project_damage(uuid)',
                      'private.can_delete_damage_photo_file(text)',
                      'public.register_damage_photo(uuid,text,text,uuid)']) f
   WHERE to_regprocedure(f) IS NULL;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'ops_08: faltan funciones de ops_07: %', v_falta; END IF;

  IF to_regclass('public.project_damage_photos') IS NULL THEN
    RAISE EXCEPTION 'ops_08: falta public.project_damage_photos (ops_07)';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'project_damage_photos'
         AND column_name IN ('id', 'project_id', 'damage_id', 'storage_path', 'source', 'source_capture_id', 'is_active')) <> 7 THEN
    RAISE EXCEPTION 'ops_08: public.project_damage_photos no tiene las columnas de ops_07';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'damage-photos') THEN
    RAISE EXCEPTION 'ops_08: falta el bucket damage-photos (ops_07)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                    AND policyname = 'damage_photos_files_delete') THEN
    RAISE EXCEPTION 'ops_08: falta la política damage_photos_files_delete (ops_07)';
  END IF;
END $$;

-- 1) Quitar una foto ------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_damage_photo(p_photo uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v public.project_damage_photos;
  v_archived boolean;
BEGIN
  SELECT * INTO v FROM public.project_damage_photos ph WHERE ph.id = p_photo FOR UPDATE;
  SELECT d.is_archived INTO v_archived FROM public.repair_damages d WHERE d.id = v.damage_id;
  -- el permiso va antes de decir nada: foto inexistente y foto ajena dan el mismo error
  IF NOT FOUND OR NOT private.can_manage_project_damages(v.project_id) THEN
    RAISE EXCEPTION 'Sin permiso para gestionar los daños de este proyecto' USING ERRCODE = '42501';
  END IF;
  -- un daño ya quitado (archivado) no admite cambios en sus fotos
  IF v_archived THEN RAISE EXCEPTION 'El daño ya se quitó' USING ERRCODE = 'P0001'; END IF;
  IF v.is_active THEN
    UPDATE public.project_damage_photos ph SET is_active = false WHERE ph.id = v.id;
  END IF;
  RETURN v.storage_path;
END $$;

-- 2) Registrar una foto: tope de 10 activas por daño ------------------------------------------------------------------------------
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

  -- Tope (ops_08): a lo más 10 fotos activas por daño, sin contar la fila de esta misma ruta (la que un reintento reactiva)
  IF (SELECT count(*) FROM public.project_damage_photos ph
       WHERE ph.damage_id = v.id AND ph.is_active AND ph.storage_path <> p_path) >= 10 THEN
    RAISE EXCEPTION 'Máximo 10 fotos por daño' USING ERRCODE = 'P0001';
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

-- 3) Dueño y permisos de ejecución -------------------------------------------------------------------------------------------
ALTER FUNCTION public.remove_damage_photo(uuid) OWNER TO postgres;
ALTER FUNCTION public.register_damage_photo(uuid, text, text, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.remove_damage_photo(uuid), public.register_damage_photo(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_damage_photo(uuid), public.register_damage_photo(uuid, text, text, uuid) TO authenticated;

-- 4) Verificación posterior --------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT to_regprocedure('public.remove_damage_photo(uuid)') IS NOT NULL, 'V1 falta remove_damage_photo';
  ASSERT has_function_privilege('authenticated', 'public.remove_damage_photo(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.remove_damage_photo(uuid)', 'EXECUTE'), 'V2 permisos de remove_damage_photo';
  ASSERT has_function_privilege('authenticated', 'public.register_damage_photo(uuid, text, text, uuid)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.register_damage_photo(uuid, text, text, uuid)', 'EXECUTE'),
         'V3 permisos de register_damage_photo';
  ASSERT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.remove_damage_photo(uuid)'::regprocedure), 'V4 remove_damage_photo no es SECURITY DEFINER';
  ASSERT position('Máximo 10 fotos por daño' IN pg_get_functiondef('public.register_damage_photo(uuid, text, text, uuid)'::regprocedure)) > 0,
         'V5 register_damage_photo sin el tope de 10';
END $$;

COMMIT;
