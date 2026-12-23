-- Pruebas de supabase/proposals/cal_06_catalogo_de_herramientas.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/cal_06_catalogo_de_herramientas.sql; sed '' docker/local-db/tests/85_cal_06_catalogo_de_herramientas.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/85_cal_06_catalogo_de_herramientas.sql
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

-- T1 repairer@ (personal) lee la lista completa, en orden ---------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.repairer'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.tools WHERE is_active) = 39, 'T1 repairer@ no lee las 39 herramientas';
  ASSERT (SELECT array_agg(sort_order ORDER BY sort_order, id) FROM public.tools WHERE is_active)
       = (SELECT array_agg(g::smallint) FROM generate_series(1, 39) g), 'T1 el orden global debe ser 1..39 sin huecos';
  ASSERT (SELECT array_agg(name ORDER BY sort_order) FROM public.tools WHERE sort_order IN (1, 13, 14, 39))
       = ARRAY['Rectificadora excéntrica 150mm', 'ERP: pistola de calafateo', 'Manta calefactora 1300 * 1300 mm 230v',
               'MEGGER miliohmetro'], 'T1 el orden no es el de la hoja';
  ASSERT (SELECT quantity FROM public.tools WHERE name LIKE 'Pistola sopladora%') = 2, 'T1 la pistola sopladora debe tener quantity 2';
  ASSERT (SELECT count(*) FROM public.tools WHERE name = 'ERP: pistola de calafateo') = 1, 'T1 la pistola de calafateo debe salir una vez';
  ASSERT (SELECT count(DISTINCT category) FROM public.tools) = 5, 'T1 deben ser 5 categorías';
  ASSERT (SELECT notes FROM public.tools WHERE name LIKE 'Abrazadera turnus%') LIKE 'Preguntar con vestas%', 'T1 falta la nota interna';
END $$;
RESET ROLE;

-- T2 client@ no lee nada -----------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.tools) = 0, 'T2 client@ lee tools';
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
    INSERT INTO public.tools (category, name, sort_order) VALUES ('Varios', 'Prueba 85', 99);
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
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT quantity FROM public.tools WHERE name = 'Tijeras fibra') = 1, 'T3 la herramienta cambió';
END $$;

-- T4 almacen@ (warehouse:write) inserta, cambia y desactiva ------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.almacen'), 'email', 'almacen@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE n bigint; estado text;
BEGIN
  INSERT INTO public.tools (category, name, sort_order) VALUES ('Varios', 'Prueba 85', 40);
  ASSERT (SELECT count(*) FROM public.tools WHERE is_active) = 40, 'T4 la herramienta nueva no sale en la lista';
  BEGIN
    INSERT INTO public.tools (category, name, sort_order) VALUES ('Varios', 'Prueba 85', 41);
  EXCEPTION WHEN unique_violation THEN estado := SQLSTATE; END;
  ASSERT estado = '23505', 'T4 se aceptó un nombre repetido';
  UPDATE public.tools SET quantity = 3 WHERE name = 'Prueba 85'; GET DIAGNOSTICS n = ROW_COUNT;
  ASSERT n = 1, 'T4 almacen@ no pudo cambiar la herramienta';
  UPDATE public.tools SET is_active = false WHERE name = 'Prueba 85';
  ASSERT (SELECT count(*) FROM public.tools WHERE is_active) = 39, 'T4 una herramienta inactiva no debe salir';
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.tools' AND action = 'INSERT'
                    AND new_data ->> 'name' = 'Prueba 85'), 'T4 el alta no quedó en audit_logs';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.tools' AND action = 'UPDATE'
                    AND new_data ->> 'name' = 'Prueba 85' AND new_data ->> 'is_active' = 'false'),
         'T4 la baja no quedó en audit_logs';
END $$;

-- T5 sin acceso de anon y sin restos de kits ---------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT NOT has_table_privilege('anon', 'public.tools', 'SELECT') AND NOT has_table_privilege('anon', 'public.tools', 'INSERT'),
         'T5 anon tiene acceso';
  ASSERT to_regclass('public.tool_kits') IS NULL AND to_regprocedure('public.tool_kit_contents(text)') IS NULL,
         'T5 quedan restos de los kits';
END $$;
SET LOCAL ROLE anon;
DO $$
DECLARE estado text;
BEGIN
  BEGIN PERFORM 1 FROM public.tools; EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T5 anon leyó tools (SQLSTATE %s)', coalesce(estado, 'sin error'));
END $$;
RESET ROLE;

ROLLBACK;
