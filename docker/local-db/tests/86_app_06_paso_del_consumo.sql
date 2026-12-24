-- Pruebas de supabase/proposals/app_06_paso_del_consumo.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/app_06_paso_del_consumo.sql; sed '' docker/local-db/tests/86_app_06_paso_del_consumo.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/86_app_06_paso_del_consumo.sql
-- (El equipo de la app tiene su propia prueba de la misma columna, numerada 78 en su repositorio.)
-- Cuentas del seed ficticio: repairer@ (técnico 00000000-…-0000000000a1, equipo demo de PE-0001-26) y client@ (rol client).
-- Daño 3a000000-…-0000000004d1: en_proceso en PE-0001-26 (se verifica antes de usarlo).
-- Lo esperado se lee aparte, como postgres (sin RLS).

BEGIN;

SELECT set_config('t.tec_user', (SELECT user_id::text FROM public.collaborators WHERE id = '00000000-0000-4000-8000-0000000000a1'), true),
       set_config('t.cliente', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true),
       set_config('t.dano', '3a000000-0000-4000-8000-0000000004d1', true),
       set_config('t.tec', '00000000-0000-4000-8000-0000000000a1', true),
       set_config('t.c1', '86860000-0000-4000-8000-0000000000c1', true),
       set_config('t.c2', '86860000-0000-4000-8000-0000000000c2', true),
       set_config('t.c3', '86860000-0000-4000-8000-0000000000c3', true);
SELECT set_config('t.proyecto', (SELECT project_id::text FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid), true),
       set_config('t.turbina', (SELECT turbine_id::text FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid), true),
       set_config('t.material', (SELECT id::text FROM public.materials ORDER BY code LIMIT 1), true),
       set_config('t.proc6', (SELECT id::text FROM public.repair_processes WHERE id = 6), true),
       set_config('t.politicas_antes', (SELECT count(*)::text FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_material_consumptions'), true);

DO $$ BEGIN
  ASSERT current_setting('t.tec_user') <> '' AND current_setting('t.cliente') <> '', 'datos: faltan repairer@ o client@';
  ASSERT (SELECT status FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid) = 'en_proceso',
         'datos: el daño 3a000000-…-0000000004d1 no está en_proceso';
  ASSERT current_setting('t.material') <> '' AND current_setting('t.proc6') = '6', 'datos: falta un material o el proceso 6';
END $$;

-- T1 La columna ------------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'repair_material_consumptions'
             AND column_name = 'process_id') = 'smallint', 'T1: process_id no existe o no es smallint';
  ASSERT (SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'repair_material_consumptions'
             AND column_name = 'process_id') = 'YES', 'T1: process_id no admite nulo';
  ASSERT EXISTS (SELECT 1 FROM pg_constraint c
                  WHERE c.conrelid = 'public.repair_material_consumptions'::regclass AND c.contype = 'f'
                    AND c.confrelid = 'public.repair_processes'::regclass
                    AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = c.conrelid AND attname = 'process_id')]
                    AND c.confkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = c.confrelid AND attname = 'id')]),
         'T1: process_id no tiene FK a repair_processes(id)';
  ASSERT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'repair_material_consumptions'
                    AND indexdef LIKE '%(process_id)%'), 'T1: falta el índice por process_id';
END $$;

-- T2 El técnico guarda con paso y General ------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tec_user'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by,
                                                   recorded_at, process_id)
  VALUES (current_setting('t.c1')::uuid, current_setting('t.proyecto')::uuid, current_setting('t.turbina')::uuid,
          current_setting('t.dano')::uuid, current_setting('t.material')::uuid, 2, 'kg', current_setting('t.tec')::uuid, now(), 6),
         (current_setting('t.c2')::uuid, current_setting('t.proyecto')::uuid, current_setting('t.turbina')::uuid,
          current_setting('t.dano')::uuid, current_setting('t.material')::uuid, 1, 'pza', current_setting('t.tec')::uuid, now(), NULL);
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT process_id FROM public.repair_material_consumptions WHERE id = current_setting('t.c1')::uuid) = 6,
         'T2: el consumo con paso 6 no guardó el paso';
  ASSERT EXISTS (SELECT 1 FROM public.repair_material_consumptions WHERE id = current_setting('t.c2')::uuid AND process_id IS NULL),
         'T2: el consumo General no se guardó con paso nulo';
END $$;

-- T3 Un paso que no existe falla por la FK ------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tec_user'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by,
                                                     recorded_at, process_id)
    VALUES (current_setting('t.c3')::uuid, current_setting('t.proyecto')::uuid, current_setting('t.turbina')::uuid,
            current_setting('t.dano')::uuid, current_setting('t.material')::uuid, 1, 'kg', current_setting('t.tec')::uuid, now(), 99);
    ASSERT false, 'T3: process_id = 99 se guardó';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END $$;
RESET ROLE;

-- T4 El cliente sigue sin leer consumos (permisos sin cambio) -------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.repair_material_consumptions) = 0, 'T4: el cliente lee consumos';
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_material_consumptions')
         = current_setting('t.politicas_antes')::int, 'T4: cambió el número de políticas de repair_material_consumptions';
END $$;

ROLLBACK;
