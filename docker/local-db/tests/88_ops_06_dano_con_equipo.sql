-- Pruebas de supabase/proposals/ops_06_dano_con_equipo.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_06_dano_con_equipo.sql; sed '' docker/local-db/tests/88_ops_06_dano_con_equipo.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/88_ops_06_dano_con_equipo.sql
-- Datos: el daño del seed 1b000000-…-0000000004d2 (turbina y pala de PE-0001-26) y el primer equipo de PE-0001-26.
-- coord_palas@ crea daños por la API (repair_damages_admin_write: repair_reviews:approve).

BEGIN;

SELECT set_config('t.p1', 'f0f00000-0000-4000-8000-000000000001', true),
       set_config('t.turbina', (SELECT turbine_id::text FROM public.repair_damages WHERE id = '1b000000-0000-4000-8000-0000000004d2'), true),
       set_config('t.pala', (SELECT blade_id::text FROM public.repair_damages WHERE id = '1b000000-0000-4000-8000-0000000004d2'), true),
       set_config('t.equipo', (SELECT id::text FROM public.project_teams WHERE project_id = 'f0f00000-0000-4000-8000-000000000001'
                                ORDER BY id LIMIT 1), true),
       set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = 'coord_palas@vindgroup.test'),
                                                          'email', 'coord_palas@vindgroup.test', 'role', 'authenticated')::text, true);

DO $$ BEGIN
  ASSERT current_setting('t.turbina') <> '' AND current_setting('t.equipo') <> '',
         'datos: falta el daño del seed 1b000000-…-0000000004d2 o un equipo de PE-0001-26';
END $$;

-- T1 la columna no acepta NULL y no queda ningún daño sin equipo ----------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.repair_damages'::regclass AND attname = 'team_id'),
         'T1 repair_damages.team_id acepta NULL';
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damages WHERE team_id IS NULL), 'T1 hay daños sin equipo';
END $$;

-- T2 crear un daño sin equipo falla (23502) como postgres y por la API; con equipo, sí -------------------------------------------
DO $$
DECLARE r text;
BEGIN
  BEGIN
    INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number)
    VALUES ('88880000-0000-4000-8000-0000000000d1', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
            current_setting('t.pala')::uuid, 'A', 'en_proceso', 'INF-88-001');
    r := 'sin error';
  EXCEPTION WHEN OTHERS THEN r := SQLSTATE;
  END;
  ASSERT r = '23502', format('T2 postgres creó un daño sin equipo (%s)', r);

  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number)
    VALUES ('88880000-0000-4000-8000-0000000000d2', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
            current_setting('t.pala')::uuid, 'A', 'en_proceso', 'INF-88-002');
    r := 'sin error';
  EXCEPTION WHEN OTHERS THEN r := SQLSTATE;
  END;
  ASSERT r = '23502', format('T2 coord_palas@ creó un daño sin equipo (%s)', r);
  INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number, team_id)
  VALUES ('88880000-0000-4000-8000-0000000000d3', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
          current_setting('t.pala')::uuid, 'A', 'en_proceso', 'INF-88-003', current_setting('t.equipo')::uuid);
  -- quitarle el equipo a un daño tampoco
  BEGIN
    UPDATE public.repair_damages SET team_id = NULL WHERE id = '88880000-0000-4000-8000-0000000000d3';
    r := 'sin error';
  EXCEPTION WHEN OTHERS THEN r := SQLSTATE;
  END;
  ASSERT r = '23502', format('T2 se quitó el equipo a un daño (%s)', r);
  RESET ROLE;
  ASSERT (SELECT team_id FROM public.repair_damages WHERE id = '88880000-0000-4000-8000-0000000000d3') = current_setting('t.equipo')::uuid,
         'T2 el daño con equipo no quedó creado';
END $$;

SELECT 'OK: todas las pruebas de ops_06 (todo daño tiene equipo) pasaron' AS resultado;

ROLLBACK;
