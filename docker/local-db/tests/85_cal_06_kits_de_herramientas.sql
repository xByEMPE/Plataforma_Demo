-- Pruebas de supabase/proposals/cal_06_kits_de_herramientas.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/cal_06_kits_de_herramientas.sql; sed '' docker/local-db/tests/85_cal_06_kits_de_herramientas.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/85_cal_06_kits_de_herramientas.sql
-- Cuentas del seed ficticio (@vindgroup.test): repairer@ (personal, sin permiso de Almacén), almacen@ (warehouse:write) y client@.

BEGIN;

SELECT set_config('t.repairer', (SELECT id::text FROM auth.users WHERE email = 'repairer@vindgroup.test'), true),
       set_config('t.almacen', (SELECT id::text FROM auth.users WHERE email = 'almacen@vindgroup.test'), true),
       set_config('t.cliente', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true);
DO $$ BEGIN
  ASSERT current_setting('t.repairer') <> '' AND current_setting('t.almacen') <> '' AND current_setting('t.cliente') <> '',
         'datos: falta repairer@, almacen@ o client@ en el seed';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                  WHERE ur.user_id = current_setting('t.almacen')::uuid AND rp.module_code = 'warehouse' AND rp.action = 'write'),
         'datos: almacen@ no tiene warehouse:write';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                      WHERE ur.user_id = current_setting('t.repairer')::uuid AND rp.module_code = 'warehouse' AND rp.action = 'write'),
         'datos: repairer@ tiene warehouse:write';
END $$;

-- T1 repairer@ (personal) lee las dos tablas y llama a la función; cuenta por kit -----------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.repairer'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE pistola smallint; ult bigint;
BEGIN
  ASSERT (SELECT count(*) FROM public.tool_kits) = 4, 'T1 repairer@ no lee los 4 kits';
  ASSERT (SELECT count(*) FROM public.tools) = 39, 'T1 repairer@ no lee las 39 herramientas';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('A')) = 13, 'T1 Kit A debe dar 13 filas';
  SELECT quantity INTO pistola FROM public.tool_kit_contents('A') WHERE name LIKE 'Pistola sopladora%';
  ASSERT pistola = 2, 'T1 la pistola sopladora debe tener quantity 2';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('B')) = 27
     AND (SELECT count(*) FROM public.tool_kit_contents('B') WHERE kit_code = 'A') = 13
     AND (SELECT count(*) FROM public.tool_kit_contents('B') WHERE kit_code = 'B') = 14, 'T1 Kit B debe ser A (13) + B (14)';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('C')) = 30
     AND (SELECT count(*) FROM public.tool_kit_contents('C') WHERE kit_code = 'C') = 3, 'T1 Kit C debe ser 30 (3 propias)';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('C_PARARRAYOS')) = 39
     AND (SELECT count(*) FROM public.tool_kit_contents('C_PARARRAYOS') WHERE name = 'ERP: pistola de calafateo') = 1
     AND (SELECT count(*) FROM public.tool_kit_contents('C_PARARRAYOS') WHERE kit_code = 'C_PARARRAYOS') = 9,
         'T1 Kit C pararrayos debe traer todo (39) y la pistola de calafateo una vez';
  ASSERT (SELECT array_agg(kit_code ORDER BY ord) FROM (SELECT kit_code, row_number() OVER () AS ord
            FROM public.tool_kit_contents('C_PARARRAYOS')) s WHERE ord IN (1, 14, 28, 31)) = ARRAY['A', 'B', 'C', 'C_PARARRAYOS'],
         'T1 el orden debe ser por kit y luego por sort_order';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('NO_EXISTE')) = 0, 'T1 un kit inexistente debe dar 0 filas';
  ASSERT (SELECT notes FROM public.tools WHERE name LIKE 'Abrazadera turnus%') LIKE 'Preguntar con vestas%', 'T1 falta la nota interna';
  -- la función no devuelve las notas
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p, unnest(p.proargnames) n
                      WHERE p.oid = 'public.tool_kit_contents(text)'::regprocedure AND n IN ('notes', 'brand_model', 'serial_number')),
         'T1 la función expone notas o datos internos';
END $$;
RESET ROLE;

-- T2 client@ no lee nada -----------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.tool_kits) = 0, 'T2 client@ lee tool_kits';
  ASSERT (SELECT count(*) FROM public.tools) = 0, 'T2 client@ lee tools';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('C_PARARRAYOS')) = 0, 'T2 client@ obtiene filas de tool_kit_contents';
END $$;
RESET ROLE;

-- T3 repairer@ no escribe ----------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.repairer'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE estado text; n bigint;
BEGIN
  BEGIN
    INSERT INTO public.tools (kit_code, category, name, sort_order) VALUES ('A', 'Varios', 'Prueba 85', 99);
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T3 repairer@ insertó una herramienta (SQLSTATE %s)', coalesce(estado, 'sin error'));
  -- UPDATE y DELETE: la RLS no deja ninguna fila (o error 42501); en ambos casos el dato no cambia
  BEGIN
    UPDATE public.tools SET quantity = 9 WHERE name = 'Tijeras fibra'; GET DIAGNOSTICS n = ROW_COUNT;
    ASSERT n = 0, 'T3 repairer@ cambió una herramienta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM public.tools WHERE name = 'Tijeras fibra'; GET DIAGNOSTICS n = ROW_COUNT;
    ASSERT n = 0, 'T3 repairer@ borró una herramienta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  estado := NULL;
  BEGIN
    INSERT INTO public.tool_kits (code, name, sort_order) VALUES ('Z', 'Kit Z', 9);
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T3 repairer@ insertó un kit (SQLSTATE %s)', coalesce(estado, 'sin error'));
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT quantity FROM public.tools WHERE name = 'Tijeras fibra') = 1, 'T3 la herramienta cambió';
END $$;

-- T4 almacen@ (warehouse:write) inserta y cambia -----------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.almacen'), 'email', 'almacen@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE n bigint;
BEGIN
  INSERT INTO public.tools (kit_code, category, name, sort_order) VALUES ('B', 'Varios', 'Prueba 85', 99);
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('B')) = 28, 'T4 la herramienta nueva no sale en el kit B';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('C_PARARRAYOS')) = 40, 'T4 la herramienta nueva no se hereda en C pararrayos';
  UPDATE public.tools SET quantity = 3 WHERE name = 'Prueba 85'; GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, 'T4 almacen@ no pudo cambiar la herramienta';
  UPDATE public.tools SET is_active = false WHERE name = 'Prueba 85';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('B')) = 27, 'T4 una herramienta inactiva no debe salir';
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.tools' AND action = 'INSERT'
                    AND new_data ->> 'name' = 'Prueba 85'), 'T4 el alta no quedó en audit_logs';
END $$;

-- T5 sin ciclos y sin acceso de anon -----------------------------------------------------------------------------------------------
DO $$
DECLARE estado text;
BEGIN
  BEGIN UPDATE public.tool_kits SET includes_code = 'C_PARARRAYOS' WHERE code = 'A';
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = 'P0001', format('T5 un ciclo A → C_PARARRAYOS no se rechazó (SQLSTATE %s)', coalesce(estado, 'sin error'));
  estado := NULL;
  BEGIN UPDATE public.tool_kits SET includes_code = 'B' WHERE code = 'B';
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado IS NOT NULL, 'T5 un kit que se incluye a sí mismo no se rechazó';
  ASSERT NOT has_table_privilege('anon', 'public.tools', 'SELECT') AND NOT has_function_privilege('anon', 'public.tool_kit_contents(text)', 'EXECUTE'),
         'T5 anon tiene acceso';
  ASSERT has_function_privilege('authenticated', 'public.tool_kit_contents(text)', 'EXECUTE'), 'T5 authenticated no ejecuta la función';
  ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.tool_kit_contents(text)'::regprocedure)
     AND (SELECT proconfig FROM pg_proc WHERE oid = 'public.tool_kit_contents(text)'::regprocedure) = ARRAY['search_path=""'],
         'T5 la función debe ser SECURITY INVOKER con search_path vacío';
END $$;

ROLLBACK;
