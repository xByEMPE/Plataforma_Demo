-- ops_06_dano_con_equipo.sql  (propuesta; solo Docker, avances-norm-db)
-- Todo daño tiene equipo (decisión del 28-dic: «el daño se crea desde nuestro portal; cuando se crea un proyecto se asigna un
-- equipo y se asignan los daños; la app solo los recibe»). El informe PRO-002 es del equipo del daño (cal_07,
-- private.is_repair_team_member): un daño sin equipo no tendría técnico del informe.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- 1) Revisión previa: si algún daño (archivado o no) tiene team_id NULL, se aborta con el conteo; primero se les asigna equipo.
--    Consulta para verlos:  SELECT id, project_id, repair_number, status, is_archived FROM public.repair_damages WHERE team_id IS NULL;
-- 2) public.repair_damages.team_id SET NOT NULL. Desde entonces, crear o dejar un daño sin equipo da 23502 (not_null_violation).
--    La FK repair_damages_team_id_fkey es ON DELETE SET NULL: borrar un equipo con daños también falla con 23502 (antes se
--    quedaban sin equipo); un equipo se da de baja con is_active = false, no se borra.
-- cal_07 sigue respondiendo «El daño no tiene equipo asignado» como red de seguridad (por si se revierte esta propuesta).
-- Idempotente: SET NOT NULL sobre una columna que ya lo es no hace nada.
--
-- Pruebas: docker/local-db/tests/88_ops_06_dano_con_equipo.sql

BEGIN;

DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.repair_damages WHERE team_id IS NULL;
  IF n > 0 THEN
    RAISE EXCEPTION 'ops_06: % daño(s) sin equipo (team_id NULL); asígnales equipo antes de aplicar', n USING ERRCODE = 'P0001';
  END IF;
END $$;

ALTER TABLE public.repair_damages ALTER COLUMN team_id SET NOT NULL;

DO $$ BEGIN
  ASSERT (SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.repair_damages'::regclass AND attname = 'team_id'),
         'ops_06: repair_damages.team_id sigue aceptando NULL';
END $$;

COMMIT;

-- Reversa (solo Docker):
-- ALTER TABLE public.repair_damages ALTER COLUMN team_id DROP NOT NULL;
