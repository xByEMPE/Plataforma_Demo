-- nube_01_wtgmfile_sin_is_admin.sql
-- Solo para la migración de Supabase de pruebas; en Docker no se aplica.
-- Paso previo 0b de docs/MIGRACION_NUBE_PRUEBAS.md (antes de staff_01). Ensayado en docs/ENSAYO_MIGRACION_NUBE.md.
--
-- Por qué: la nube de pruebas tiene en public."wtgmFile" la política vieja wtgm_admin_all (USING private.is_admin()), que
-- Docker nunca tuvo. per_09 exige que ninguna política use is_admin y abortaría. La escritura ya la cubre
-- «wtgmFile admin all» (gerencia o dev hoy; «Inspecciones · Crear y editar» desde rol_04), como en Docker.
-- La lectura de la nube (wtgm_staff_select, solo personal) se conserva: es más estricta que la de Docker
-- («wtgmFile read authenticated», USING true) y ninguna propuesta depende de ella.
-- Idempotente: se puede volver a correr.

BEGIN;

DROP POLICY IF EXISTS wtgm_admin_all ON public."wtgmFile";

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'wtgmFile' AND policyname = 'wtgmFile admin all'),
         'nube_01: falta «wtgmFile admin all»';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'wtgmFile'
                      AND coalesce(qual, '') || coalesce(with_check, '') ~ 'is_admin\('),
         'nube_01: queda una política de wtgmFile con is_admin';
END $$;

COMMIT;
