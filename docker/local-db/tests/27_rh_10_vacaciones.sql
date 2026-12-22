-- Pruebas de supabase/proposals/rh_10_vacaciones.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/rh_10_vacaciones.sql; sed '' docker/local-db/tests/27_rh_10_vacaciones.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/27_rh_10_vacaciones.sql
-- FER = técnico con 3 años (16 días) y jefa directa ANNY (planner) · JOSE = técnico sin fecha de ingreso
-- KEVIN pasa a RH · PRUEBA = supervisor
-- 22-dic (cuentas reales borradas): FER = repairer@vindgroup.test · ANNY = planner_mtto@vindgroup.test
--   · JOSE = auxiliar@vindgroup.test · KEVIN = supervisor@vindgroup.test · PRUEBA = prueba.nuevo@prueba.test (se crea aquí)

BEGIN;

-- ANNY (planner_mtto@) no tiene ficha de colaborador: la prueba le crea una para ser jefa directa de FER
INSERT INTO public.collaborators (id, first_name, last_name, work_email, is_active, department_code, user_id)
VALUES ('7e570000-0000-4000-8000-0000000027c1', 'Planner', 'Prueba 27', 'planner_mtto@vindgroup.test', true, 'operaciones',
        '4ee037b9-2460-868e-e55b-0e4a5fcfeafc');
-- PRUEBA: cuenta de supervisor creada dentro de la prueba (handle_new_user crea su ficha con el rol)
INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('00000000-0000-0000-0000-000000000000', '7e570000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated',
        'prueba.nuevo@prueba.test', now(), '{"provider":"email","role_key":"supervisor"}', '{"full_name":"Prueba Nuevo"}', now(), now());

SELECT set_config('t.fer', (SELECT id::text FROM public.collaborators WHERE user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6'), true),
       set_config('t.jose', (SELECT id::text FROM public.collaborators WHERE user_id = '839c5623-7541-8448-5b7e-e50b11bba8d3'), true),
       set_config('t.anny', (SELECT id::text FROM public.collaborators WHERE user_id = '4ee037b9-2460-868e-e55b-0e4a5fcfeafc'), true),
       set_config('t.prueba', (SELECT user_id::text FROM public.staff_members WHERE email = 'prueba.nuevo@prueba.test'), true),
       set_config('t.lunes', (date_trunc('week', current_date) + interval '7 days')::date::text, true);
UPDATE public.collaborators SET hire_date = current_date - interval '3 years', manager_id = current_setting('t.anny')::uuid
 WHERE id = current_setting('t.fer')::uuid;
UPDATE public.collaborators SET hire_date = NULL WHERE id = current_setting('t.jose')::uuid;

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT public.set_user_role_key('f02b52cb-e48e-de69-90a1-8cb30b05495e', 'hr_admin');
RESET ROLE;

-- T1 estructura y catálogos -------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.leave_requests'::regclass), 'T1 sin RLS';
  ASSERT NOT has_table_privilege('authenticated', 'public.leave_requests', 'delete'), 'T1 se pueden borrar solicitudes';
  ASSERT NOT has_table_privilege('authenticated', 'public.leave_request_approvals', 'update'), 'T1 se pueden editar autorizaciones';
  ASSERT (SELECT count(*) FROM public.vacation_entitlements) = 11, 'T1 faltan los días por antigüedad';
  ASSERT (SELECT array_agg(ur.role_key) FROM public.user_roles ur JOIN public.staff_members s ON s.user_id = ur.user_id
           WHERE s.email = 'prueba.nuevo@prueba.test') = ARRAY['supervisor'], 'T1 PRUEBA no es supervisor';
END $$;

-- T2 el técnico pide: traslape, saldo y autorizarse a sí mismo ---------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","email":"repairer@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE f uuid := current_setting('t.fer')::uuid; l date := current_setting('t.lunes')::date; r uuid;
BEGIN
  INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date) VALUES (f, 'vacaciones', l, l + 4) RETURNING id INTO r;
  PERFORM set_config('t.r1', r::text, false);
  INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date, is_urgent) VALUES (f, 'vacaciones', l + 14, l + 15, true) RETURNING id INTO r;
  PERFORM set_config('t.r3', r::text, false);
  INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date) VALUES (f, 'vacaciones', l + 21, l + 21) RETURNING id INTO r;
  PERFORM set_config('t.r4', r::text, false);
  INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date) VALUES (f, 'vacaciones', l + 35, l + 35) RETURNING id INTO r;
  PERFORM set_config('t.r5', r::text, false);
  INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date) VALUES (f, 'vacaciones', l + 42, l + 42) RETURNING id INTO r;
  PERFORM set_config('t.r6', r::text, false);

  BEGIN INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date) VALUES (f, 'permiso_con_goce', l + 2, l + 3);
    ASSERT false, 'T2 aceptó fechas traslapadas';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
  BEGIN INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date) VALUES (f, 'vacaciones', l + 49, l + 76);
    ASSERT false, 'T2 aceptó más días que el saldo';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.leave_request_approvals (request_id, approver_id, approver_role, decision)
        VALUES (current_setting('t.r1')::uuid, (SELECT auth.uid()), 'jefe_directo', 'APROBADA');
    ASSERT false, 'T2 el técnico se autorizó a sí mismo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE public.leave_requests SET status = 'APROBADA' WHERE id = current_setting('t.r1')::uuid;
    ASSERT false, 'T2 el técnico se puso aprobada';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T3 otro técnico: sin fecha de ingreso no pide vacaciones, no ve ni autoriza lo ajeno -----------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"839c5623-7541-8448-5b7e-e50b11bba8d3","email":"auxiliar@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date)
        VALUES (current_setting('t.jose')::uuid, 'vacaciones', current_setting('t.lunes')::date, current_setting('t.lunes')::date);
    ASSERT false, 'T3 pidió vacaciones sin fecha de ingreso';
  EXCEPTION WHEN check_violation THEN NULL; END;
  ASSERT (SELECT count(*) FROM public.leave_requests) = 0, 'T3 ve solicitudes ajenas';
END $$;
RESET ROLE;

-- T4 la jefa directa autoriza: aprobada; saldo ------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4ee037b9-2460-868e-e55b-0e4a5fcfeafc","email":"planner_mtto@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE b record; BEGIN
  INSERT INTO public.leave_request_approvals (request_id, approver_id, approver_role, decision)
  VALUES (current_setting('t.r1')::uuid, (SELECT auth.uid()), 'jefe_directo', 'APROBADA');
  ASSERT (SELECT status FROM public.leave_requests WHERE id = current_setting('t.r1')::uuid) = 'APROBADA', 'T4 no quedó aprobada';
  SELECT * INTO b FROM public.vacation_balance(current_setting('t.fer')::uuid);
  ASSERT b.service_years = 3 AND b.entitled_days = 16 AND b.used_days = 10 AND b.available_days = 6,
         format('T4 saldo inesperado: %s', row_to_json(b));
END $$;
RESET ROLE;

-- T5 RH: urgente a medias, rechazo, correo con y sin comentario ----------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  INSERT INTO public.leave_request_approvals (request_id, approver_id, approver_role, decision)
  VALUES (current_setting('t.r3')::uuid, (SELECT auth.uid()), 'rh', 'APROBADA');
  ASSERT (SELECT status FROM public.leave_requests WHERE id = current_setting('t.r3')::uuid) = 'PENDIENTE', 'T5 la urgente se aprobó solo con RH';
  INSERT INTO public.leave_request_approvals (request_id, approver_id, approver_role, decision, comment)
  VALUES (current_setting('t.r4')::uuid, (SELECT auth.uid()), 'rh', 'RECHAZADA', 'Cierre de mes');
  ASSERT (SELECT status FROM public.leave_requests WHERE id = current_setting('t.r4')::uuid) = 'RECHAZADA', 'T5 el rechazo no la rechazó';
  INSERT INTO public.leave_request_approvals (request_id, approver_id, approver_role, decision, comment)
  VALUES (current_setting('t.r5')::uuid, (SELECT auth.uid()), 'jefe_directo', 'APROBADA', 'Correo de su jefa del 15-dic');
  ASSERT (SELECT status FROM public.leave_requests WHERE id = current_setting('t.r5')::uuid) = 'APROBADA', 'T5 el correo registrado no la aprobó';
  BEGIN INSERT INTO public.leave_request_approvals (request_id, approver_id, approver_role, decision)
        VALUES (current_setting('t.r6')::uuid, (SELECT auth.uid()), 'supervisor', 'APROBADA');
    ASSERT false, 'T5 RH registró por correo sin comentario';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T6 el supervisor completa la urgente ---------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.prueba'), 'email', 'prueba.nuevo@prueba.test', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  INSERT INTO public.leave_request_approvals (request_id, approver_id, approver_role, decision)
  VALUES (current_setting('t.r3')::uuid, (SELECT auth.uid()), 'supervisor', 'APROBADA');
  ASSERT (SELECT status FROM public.leave_requests WHERE id = current_setting('t.r3')::uuid) = 'APROBADA', 'T6 la urgente no quedó aprobada';
END $$;
RESET ROLE;

-- T7 el técnico cancela la pendiente (y libera las fechas), pero no la aprobada ------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","email":"repairer@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  UPDATE public.leave_requests SET status = 'CANCELADA' WHERE id = current_setting('t.r6')::uuid;
  INSERT INTO public.leave_requests (collaborator_id, leave_type_code, start_date, end_date)
  VALUES (current_setting('t.fer')::uuid, 'permiso_sin_goce', current_setting('t.lunes')::date + 42, current_setting('t.lunes')::date + 42);
  BEGIN UPDATE public.leave_requests SET status = 'CANCELADA' WHERE id = current_setting('t.r1')::uuid;
    ASSERT false, 'T7 el técnico canceló una aprobada';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de rh_10 (vacaciones) pasaron' AS resultado;

-- Para comparar con el diagrama (spec_vs_db.mjs)
\pset format unaligned
\pset tuples_only on
\echo SPEC_DB_JSON
SELECT json_build_object(
  'cols', (SELECT json_agg(json_build_object('t', c.table_name, 'c', c.column_name, 'type', c.udt_name, 'nn', c.is_nullable = 'NO'))
             FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name IN ('leave_types', 'vacation_entitlements', 'leave_requests', 'leave_request_approvals')),
  'cons', (SELECT json_agg(json_build_object('t', con.conrelid::regclass::text, 'type', con.contype,
                    'cols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.conkey) WITH ORDINALITY k(n, o)
                               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n),
                    'ref', CASE WHEN con.contype = 'f' THEN con.confrelid::regclass::text END,
                    'refcols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.confkey) WITH ORDINALITY k(n, o)
                                  JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n)))
             FROM pg_constraint con
            WHERE con.contype IN ('p', 'f')
              AND con.conrelid IN ('public.leave_types'::regclass, 'public.vacation_entitlements'::regclass,
                                   'public.leave_requests'::regclass, 'public.leave_request_approvals'::regclass)));
\echo FIN_SPEC_DB_JSON

ROLLBACK;
