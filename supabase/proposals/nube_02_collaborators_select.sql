-- nube_02_collaborators_select.sql
-- Solo para la migración de Supabase de pruebas; en Docker no se aplica.
-- Paso previo 0c de docs/MIGRACION_NUBE_PRUEBAS.md (antes de staff_01). Ensayado en docs/ENSAYO_MIGRACION_NUBE.md.
--
-- Por qué: en Docker el personal lee public.collaborators con la política collaborators_select (USING private.is_staff());
-- en la nube de pruebas solo existe collaborators_admin_write (RH). per_10 exige collaborators_select en su seguro y
-- abortaría. Decisión del usuario (29-dic): el personal lee colaboradores como en Docker (tras rh_05 la tabla solo guarda
-- datos laborales; los datos personales viven en el expediente de rh_07, que solo lee RH).
-- Misma definición que la política viva de avances-norm-db.
-- Idempotente: se puede volver a correr.

BEGIN;

DROP POLICY IF EXISTS collaborators_select ON public.collaborators;
CREATE POLICY collaborators_select ON public.collaborators AS PERMISSIVE FOR SELECT TO authenticated
  USING (private.is_staff());

DO $$ BEGIN
  ASSERT (SELECT qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'collaborators' AND policyname = 'collaborators_select')
         ~ 'is_staff\(', 'nube_02: collaborators_select no quedó con is_staff';
END $$;

COMMIT;
