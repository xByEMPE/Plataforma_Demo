-- Pruebas de supabase/proposals/rh_11_equipo_y_uniforme.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/rh_11_equipo_y_uniforme.sql; sed '' docker/local-db/tests/28_rh_11_equipo_y_uniforme.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/28_rh_11_equipo_y_uniforme.sql
-- KEVIN pasa a RH · PRUEBA pasa a HSE · FER y JOSE = técnicos

BEGIN;

-- 22-dic (cuentas reales borradas): PRUEBA = cuenta de supervisor creada dentro de la prueba
-- (handle_new_user crea su ficha con el rol, como la tenía prueba.nuevo@example.com)
-- Equivalencias: KEVIN = supervisor@vindgroup.test · ANNY = planner_mtto@vindgroup.test · FER = repairer@vindgroup.test
--   · JOSE = auxiliar@vindgroup.test (mismos permisos que repairer salvo repair_reviews:read_published) · DANY = quality@vindgroup.test
INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('00000000-0000-0000-0000-000000000000', '7e570000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated',
        'prueba.nuevo@prueba.test', now(), '{"provider":"email","role_key":"supervisor"}', '{"full_name":"Prueba Nuevo"}', now(), now());

SELECT set_config('t.fer', (SELECT id::text FROM public.collaborators WHERE user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6'), true),
       set_config('t.jose', (SELECT id::text FROM public.collaborators WHERE user_id = '839c5623-7541-8448-5b7e-e50b11bba8d3'), true),
       set_config('t.prueba', (SELECT user_id::text FROM public.staff_members WHERE email = 'prueba.nuevo@prueba.test'), true),
       set_config('t.proy', (SELECT id::text FROM public.projects_backoffice ORDER BY id LIMIT 1), true);

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT public.set_user_role_key('f02b52cb-e48e-de69-90a1-8cb30b05495e', 'hr_admin'),
       public.set_user_role_key(current_setting('t.prueba')::uuid, 'hse');
RESET ROLE;

-- T1 estructura -------------------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['equipment_types', 'facilities', 'equipment', 'equipment_assignments', 'uniform_items', 'uniform_deliveries'] LOOP
    ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass), format('T1 %s sin RLS', t);
    ASSERT NOT has_table_privilege('anon', 'public.' || t, 'select'), format('T1 anon lee %s', t);
  END LOOP;
  ASSERT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'equipment_assignments_one_open'), 'T1 falta el único de asignación abierta';
END $$;

-- T2 RH: laptop a una persona, no a dos a la vez; se devuelve con su estado; uniforme ------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE l uuid; a uuid; f uuid := current_setting('t.fer')::uuid; j uuid := current_setting('t.jose')::uuid;
BEGIN
  INSERT INTO public.equipment (equipment_type_code, internal_code, serial_number, brand, model)
  VALUES ('laptop', 'VND-001', 'SN-LAP-1', 'Dell', 'Latitude') RETURNING id INTO l;
  PERFORM set_config('t.laptop', l::text, false);
  INSERT INTO public.equipment_assignments (equipment_id, collaborator_id, assigned_on) VALUES (l, f, current_date - 30) RETURNING id INTO a;
  BEGIN INSERT INTO public.equipment_assignments (equipment_id, collaborator_id, assigned_on) VALUES (l, j, current_date);
    ASSERT false, 'T2 la laptop quedó con dos personas a la vez (RN-RH-09)';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN UPDATE public.equipment_assignments SET returned_on = current_date WHERE id = a;
    ASSERT false, 'T2 se devolvió sin decir en qué estado';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.equipment_assignments SET returned_on = current_date, return_condition = 'BUENO' WHERE id = a;
  INSERT INTO public.equipment_assignments (equipment_id, collaborator_id, assigned_on) VALUES (l, j, current_date);
  BEGIN INSERT INTO public.equipment (equipment_type_code, internal_code) VALUES ('laptop', 'VND-001');
    ASSERT false, 'T2 se repitió un código interno';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  INSERT INTO public.uniform_items (code, name) VALUES ('camisola', 'Camisola');
  INSERT INTO public.uniform_deliveries (collaborator_id, item_code, size, quantity, delivered_on) VALUES (f, 'camisola', 'M', 2, current_date);
  BEGIN INSERT INTO public.uniform_deliveries (collaborator_id, item_code, quantity, delivered_on) VALUES (f, 'camisola', 0, current_date);
    ASSERT false, 'T2 se entregaron 0 prendas';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;

-- T3 HSE: extintor al proyecto con su responsable; kit con componentes -------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.prueba'), 'email', 'prueba.nuevo@prueba.test', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE e uuid; k uuid; t uuid;
BEGIN
  INSERT INTO public.equipment (equipment_type_code, internal_code, capacity, capacity_unit_code, expires_on)
  VALUES ('extintor_pqs', 'EXT-VND-001', 6, 'kg', current_date + 200) RETURNING id INTO e;
  INSERT INTO public.equipment_assignments (equipment_id, collaborator_id, project_id, assigned_on)
  VALUES (e, current_setting('t.fer')::uuid, current_setting('t.proy')::uuid, current_date);
  INSERT INTO public.equipment (equipment_type_code, internal_code) VALUES ('kit_salud', 'KIT-VND-001') RETURNING id INTO k;
  INSERT INTO public.equipment (equipment_type_code, internal_code, parent_equipment_id) VALUES ('termometro', 'T-VND-001', k) RETURNING id INTO t;
  PERFORM set_config('t.kit', k::text, false);
  BEGIN UPDATE public.equipment SET parent_equipment_id = id WHERE id = k; ASSERT false, 'T3 una pieza quedó como componente de sí misma';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.equipment_assignments (equipment_id, assigned_on) VALUES (k, current_date);
    ASSERT false, 'T3 una asignación sin persona ni proyecto';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.equipment (equipment_type_code, internal_code, capacity) VALUES ('extintor_co2', 'EXT-VND-002', 4.5);
    ASSERT false, 'T3 capacidad sin unidad';
  EXCEPTION WHEN check_violation THEN NULL; END;
  ASSERT (SELECT status FROM public.equipment_status WHERE equipment_id = k) = 'disponible', 'T3 el kit no aparece disponible';
  ASSERT (SELECT status FROM public.equipment_status WHERE equipment_id = e) = 'asignado', 'T3 el extintor no aparece asignado';
  BEGIN INSERT INTO public.uniform_items (code, name) VALUES ('botas', 'Botas'); ASSERT false, 'T3 HSE capturó uniforme';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T4 el técnico ve sus asignaciones y entregas, no las ajenas, y no da de alta equipo ----------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","email":"repairer@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.equipment_assignments) = 2, 'T4 el técnico no ve sus 2 asignaciones (laptop devuelta y extintor)';
  ASSERT (SELECT count(*) FROM public.uniform_deliveries) = 1, 'T4 el técnico no ve su uniforme';
  ASSERT (SELECT count(*) FROM public.equipment) >= 4, 'T4 el técnico no ve el catálogo de piezas';
  BEGIN INSERT INTO public.equipment (equipment_type_code, internal_code) VALUES ('laptop', 'VND-999'); ASSERT false, 'T4 el técnico dio de alta equipo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"839c5623-7541-8448-5b7e-e50b11bba8d3","email":"auxiliar@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.equipment_assignments) = 1, 'T4 JOSE no ve solo su laptop';
  -- pendiente de devolver en su baja: lo que tiene abierto
  ASSERT (SELECT count(*) FROM public.equipment_status WHERE collaborator_id = current_setting('t.jose')::uuid) = 1,
         'T4 no aparece lo pendiente de devolver';
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de rh_11 (equipo y uniforme) pasaron' AS resultado;

-- Para comparar con el diagrama (spec_vs_db.mjs)
\pset format unaligned
\pset tuples_only on
\echo SPEC_DB_JSON
SELECT json_build_object(
  'cols', (SELECT json_agg(json_build_object('t', c.table_name, 'c', c.column_name, 'type', c.udt_name, 'nn', c.is_nullable = 'NO'))
             FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name IN ('equipment_types', 'facilities', 'equipment', 'equipment_assignments',
                                                                 'uniform_items', 'uniform_deliveries')),
  'cons', (SELECT json_agg(json_build_object('t', con.conrelid::regclass::text, 'type', con.contype,
                    'cols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.conkey) WITH ORDINALITY k(n, o)
                               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n),
                    'ref', CASE WHEN con.contype = 'f' THEN con.confrelid::regclass::text END,
                    'refcols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.confkey) WITH ORDINALITY k(n, o)
                                  JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n)))
             FROM pg_constraint con
            WHERE con.contype IN ('p', 'f')
              AND con.conrelid IN ('public.equipment_types'::regclass, 'public.facilities'::regclass, 'public.equipment'::regclass,
                                   'public.equipment_assignments'::regclass, 'public.uniform_items'::regclass,
                                   'public.uniform_deliveries'::regclass)));
\echo FIN_SPEC_DB_JSON

ROLLBACK;
