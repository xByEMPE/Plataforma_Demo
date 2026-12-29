-- nube_00_storage_buckets_del_plan.sql
-- Solo para la migración de Supabase de pruebas; en Docker no se aplica.
-- Paso previo 0a de docs/MIGRACION_NUBE_PRUEBAS.md (antes de staff_01). Ensayado en docs/ENSAYO_MIGRACION_NUBE.md.
--
-- Por qué: la nube de pruebas tiene en storage.objects reglas propias que Docker no tiene. Con ellas, los buckets que maneja
-- el plan quedarían abiertos de más (decisión del usuario, 29-dic: «cerrar certificates como en Docker; nada fuera de las
-- reglas de Docker en los buckets del plan»), y rol_04 abortaría porque reescribe 4 políticas de wtgmFile que aquí no existen.
--   • storage_staff_all (ALL para todo el personal) cubre images, certificates, lps, pc-releases, pc_releases, app-releases y
--     wtgmFile. Se angosta a los buckets que solo tiene la nube (images, lps, pc-releases, pc_releases, app-releases): salen
--     certificates (lo usa rh_09 para constancias de RH) y wtgmFile (Generador WTG, reglas de rol_04).
--   • storage_client_read_certs (el cliente lee certificates por prefijo de proyecto) no existe en Docker: se borra.
--   • El bucket certificates es público en la nube y privado en Docker: se pone privado. El 29-dic no tenía archivos.
--   • Las 4 políticas «wtgmFile admin select/insert/update/delete» que crean las migraciones del repo (20261024120000) y que
--     Docker tiene: se crean con la misma condición que hoy tiene en la nube «wtgmFile admin all» (gerencia o dev). rol_04
--     las pasa después a «Inspecciones · Crear y editar», igual que en Docker.
-- Las reglas definitivas de certificates las pone rh_09 (certificates_insert/select/update), como en Docker.
-- Idempotente: se puede volver a correr.

BEGIN;

DO $$ BEGIN
  IF to_regclass('storage.objects') IS NULL OR to_regclass('storage.buckets') IS NULL THEN
    RAISE EXCEPTION 'nube_00: falta storage.objects o storage.buckets';
  END IF;
  IF to_regprocedure('public.get_current_user_role()') IS NULL THEN
    RAISE EXCEPTION 'nube_00: falta public.get_current_user_role() (correr antes de rol_04)';
  END IF;
END $$;

-- 1) storage_staff_all solo para los buckets que únicamente tiene la nube
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'storage_staff_all') THEN
    ALTER POLICY storage_staff_all ON storage.objects
      USING (bucket_id = ANY (ARRAY['images', 'lps', 'pc-releases', 'pc_releases', 'app-releases']) AND private.is_staff())
      WITH CHECK (bucket_id = ANY (ARRAY['images', 'lps', 'pc-releases', 'pc_releases', 'app-releases']) AND private.is_staff());
  END IF;
END $$;

-- 2) certificates: privado y sin la lectura de cliente de la plataforma vieja
DROP POLICY IF EXISTS storage_client_read_certs ON storage.objects;
UPDATE storage.buckets SET public = false WHERE id = 'certificates' AND public;

-- 3) wtgmFile: las 4 políticas del bucket como en Docker (antes de rol_04)
DROP POLICY IF EXISTS "wtgmFile admin select" ON storage.objects;
CREATE POLICY "wtgmFile admin select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'wtgmFile' AND (public.get_current_user_role())::text = ANY (ARRAY['management', 'dev']));
DROP POLICY IF EXISTS "wtgmFile admin insert" ON storage.objects;
CREATE POLICY "wtgmFile admin insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'wtgmFile' AND (public.get_current_user_role())::text = ANY (ARRAY['management', 'dev']));
DROP POLICY IF EXISTS "wtgmFile admin update" ON storage.objects;
CREATE POLICY "wtgmFile admin update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'wtgmFile' AND (public.get_current_user_role())::text = ANY (ARRAY['management', 'dev']))
  WITH CHECK (bucket_id = 'wtgmFile' AND (public.get_current_user_role())::text = ANY (ARRAY['management', 'dev']));
DROP POLICY IF EXISTS "wtgmFile admin delete" ON storage.objects;
CREATE POLICY "wtgmFile admin delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'wtgmFile' AND (public.get_current_user_role())::text = ANY (ARRAY['management', 'dev']));

-- 4) Seguro
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'certificates' AND public), 'nube_00: certificates sigue público';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                      AND policyname NOT LIKE 'wtgmFile admin %'
                      AND coalesce(qual, '') || coalesce(with_check, '') ~ '(certificates|wtgmFile)'),
         'nube_00: queda una política de storage.objects de la nube sobre certificates o wtgmFile';
  ASSERT (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
           AND policyname LIKE 'wtgmFile admin %') = 4, 'nube_00: faltan las 4 políticas del bucket wtgmFile';
END $$;

COMMIT;
