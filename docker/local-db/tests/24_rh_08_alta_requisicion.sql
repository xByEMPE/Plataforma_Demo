-- Pruebas de supabase/proposals/rh_08_alta_requisicion.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/rh_08_alta_requisicion.sql; sed '' docker/local-db/tests/24_rh_08_alta_requisicion.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/24_rh_08_alta_requisicion.sql
-- Cuentas ficticias (22-dic se borraron las reales):
-- PLANNER = planner_mtto@vindgroup.test (pide) · TEC = repairer@vindgroup.test · SUP = supervisor@vindgroup.test pasa a RH
-- · QUAL = quality@vindgroup.test, hace de Dirección con un permiso temporal

BEGIN;

-- planner_mtto@ no tiene ficha de colaborador: la prueba le crea una (pide requisiciones a su nombre)
INSERT INTO public.collaborators (id, first_name, last_name, work_email, is_active, department_code, user_id)
VALUES ('7e570000-0000-4000-8000-0000000024c1', 'Planner', 'Prueba 24', 'planner_mtto@vindgroup.test', true, 'operaciones',
        '4ee037b9-2460-868e-e55b-0e4a5fcfeafc');

-- Puesto con al menos 3 personas y otra persona con otro puesto
SELECT set_config('t.puesto', (SELECT job_position_id::text FROM public.collaborators WHERE job_position_id IS NOT NULL
                                GROUP BY 1 HAVING count(*) >= 3 ORDER BY count(*) DESC LIMIT 1), true);
SELECT set_config('t.c1', (SELECT id::text FROM public.collaborators WHERE job_position_id = current_setting('t.puesto')::uuid ORDER BY id LIMIT 1), true),
       set_config('t.c2', (SELECT id::text FROM public.collaborators WHERE job_position_id = current_setting('t.puesto')::uuid ORDER BY id OFFSET 1 LIMIT 1), true),
       set_config('t.c3', (SELECT id::text FROM public.collaborators WHERE job_position_id = current_setting('t.puesto')::uuid ORDER BY id OFFSET 2 LIMIT 1), true),
       set_config('t.otro', (SELECT id::text FROM public.collaborators WHERE job_position_id IS NOT NULL
                               AND job_position_id <> current_setting('t.puesto')::uuid ORDER BY id LIMIT 1), true),
       set_config('t.anny', (SELECT id::text FROM public.collaborators WHERE user_id = '4ee037b9-2460-868e-e55b-0e4a5fcfeafc'), true);
-- DANY hace de Dirección solo dentro de la prueba
INSERT INTO public.role_permissions (role_key, module_code, action) VALUES ('quality', 'staffing', 'approve');

-- T1 estructura -------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.staffing_requests'::regclass), 'T1 sin RLS';
  ASSERT NOT has_table_privilege('anon', 'public.staffing_requests', 'select'), 'T1 anon lee requisiciones';
  ASSERT NOT has_table_privilege('authenticated', 'public.staffing_requests', 'delete'), 'T1 se pueden borrar requisiciones';
END $$;

-- T2 la planner pide una requisición a su nombre ----------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4ee037b9-2460-868e-e55b-0e4a5fcfeafc","email":"planner_mtto@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r uuid; BEGIN
  INSERT INTO public.staffing_requests (requested_by, job_position_id, department_code, headcount, justification)
  VALUES (current_setting('t.anny')::uuid, current_setting('t.puesto')::uuid, 'operaciones', 2, 'Proyecto nuevo') RETURNING id INTO r;
  PERFORM set_config('t.req', r::text, false);
  INSERT INTO public.staffing_requests (requested_by, job_position_id, department_code)
  VALUES (current_setting('t.anny')::uuid, current_setting('t.puesto')::uuid, 'operaciones') RETURNING id INTO r;
  PERFORM set_config('t.req_pend', r::text, false);
  BEGIN INSERT INTO public.staffing_requests (requested_by, job_position_id, department_code)
        VALUES (current_setting('t.c1')::uuid, current_setting('t.puesto')::uuid, 'operaciones');
    ASSERT false, 'T2 pidió una requisición a nombre de otra persona';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO public.staffing_requests (requested_by, job_position_id, department_code, status)
        VALUES (current_setting('t.anny')::uuid, current_setting('t.puesto')::uuid, 'operaciones', 'AUTORIZADA');
    ASSERT false, 'T2 una requisición nació autorizada';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.staffing_requests SET status = 'AUTORIZADA' WHERE id = current_setting('t.req')::uuid;
    ASSERT false, 'T2 la planner autorizó su requisición';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT (SELECT count(*) FROM public.staffing_requests) = 2, 'T2 la planner no ve sus requisiciones';
END $$;
RESET ROLE;

-- T3 un técnico no ve requisiciones ajenas ----------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","email":"repairer@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.staffing_requests) = 0, 'T3 un técnico ve requisiciones ajenas';
END $$;
RESET ROLE;

-- T4 RH ve las requisiciones; registra lo que autorizó Dirección solo con comentario (RN-RH-14, per_01) ---------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT public.set_user_role_key('f02b52cb-e48e-de69-90a1-8cb30b05495e', 'hr_admin');
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.staffing_requests) = 2, 'T4 RH no ve las requisiciones';
  BEGIN UPDATE public.staffing_requests SET status = 'AUTORIZADA' WHERE id = current_setting('t.req')::uuid;
    ASSERT false, 'T4 RH autorizó sin decir cómo autorizó Dirección';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;

-- T5 Dirección (DANY con permiso temporal) autoriza: se sella quién y cuándo --------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"10c485f2-b825-fceb-a12d-01eb532f431d","email":"quality@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  UPDATE public.staffing_requests SET status = 'AUTORIZADA', decision_comment = 'Adelante' WHERE id = current_setting('t.req')::uuid;
  ASSERT (SELECT decided_by = '10c485f2-b825-fceb-a12d-01eb532f431d' AND decided_at IS NOT NULL
            FROM public.staffing_requests WHERE id = current_setting('t.req')::uuid), 'T5 no se selló quién y cuándo autorizó';
END $$;
RESET ROLE;

-- T6 la planner ya no edita una requisición decidida -------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4ee037b9-2460-868e-e55b-0e4a5fcfeafc","email":"planner_mtto@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN UPDATE public.staffing_requests SET headcount = 5 WHERE id = current_setting('t.req')::uuid;
    ASSERT false, 'T6 la planner editó una requisición autorizada';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T7 RH liga a los contratados: puesto correcto, sin pasar de las plazas, solo en autorizadas ---------------------------
SELECT set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE r uuid := current_setting('t.req')::uuid; BEGIN
  INSERT INTO public.staffing_request_hires VALUES (current_setting('t.c1')::uuid, r);
  BEGIN INSERT INTO public.staffing_request_hires VALUES (current_setting('t.otro')::uuid, r);
    ASSERT false, 'T7 se ligó a alguien con otro puesto';
  EXCEPTION WHEN check_violation THEN NULL; END;
  INSERT INTO public.staffing_request_hires VALUES (current_setting('t.c2')::uuid, r);
  BEGIN INSERT INTO public.staffing_request_hires VALUES (current_setting('t.c3')::uuid, r);
    ASSERT false, 'T7 se pasó de las plazas autorizadas';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN INSERT INTO public.staffing_request_hires VALUES (current_setting('t.c3')::uuid, current_setting('t.req_pend')::uuid);
    ASSERT false, 'T7 se ligó un contratado a una requisición pendiente';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN DELETE FROM public.staffing_requests WHERE id = current_setting('t.req_pend')::uuid;
    ASSERT false, 'T7 se borró una requisición';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de rh_08 (alta: requisición) pasaron' AS resultado;

-- Para comparar con el diagrama (spec_vs_db.mjs)
\pset format unaligned
\pset tuples_only on
\echo SPEC_DB_JSON
SELECT json_build_object(
  'cols', (SELECT json_agg(json_build_object('t', c.table_name, 'c', c.column_name, 'type', c.udt_name, 'nn', c.is_nullable = 'NO'))
             FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name IN ('staffing_requests', 'staffing_request_hires')),
  'cons', (SELECT json_agg(json_build_object('t', con.conrelid::regclass::text, 'type', con.contype,
                    'cols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.conkey) WITH ORDINALITY k(n, o)
                               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n),
                    'ref', CASE WHEN con.contype = 'f' THEN con.confrelid::regclass::text END,
                    'refcols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.confkey) WITH ORDINALITY k(n, o)
                                  JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n)))
             FROM pg_constraint con
            WHERE con.contype IN ('p', 'f') AND con.conrelid IN ('public.staffing_requests'::regclass, 'public.staffing_request_hires'::regclass)));
\echo FIN_SPEC_DB_JSON

ROLLBACK;
