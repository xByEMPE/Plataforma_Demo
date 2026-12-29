-- Pruebas de supabase/proposals/hse_01_accesos.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/hse_01_accesos.sql; sed '' docker/local-db/tests/33_hse_01_accesos.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/33_hse_01_accesos.sql
-- ANNY pasa a Gestor documental · PRUEBA pasa a HSE · DANY pasa a planner de palas · KEVIN = supervisor del proyecto
-- JOSE = técnico del proyecto · FER = su reemplazo · demo = cliente

BEGIN;

-- 22-dic (cuentas reales borradas): PRUEBA = cuenta de supervisor creada dentro de la prueba
-- (handle_new_user crea su ficha con el rol, como la tenía prueba.nuevo@example.com)
INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('00000000-0000-0000-0000-000000000000', '7e570000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated',
        'prueba.nuevo@prueba.test', now(), '{"provider":"email","role_key":"supervisor"}', '{"full_name":"Prueba Nuevo"}', now(), now());

-- 22-dic: KEVIN = supervisor@vindgroup.test (ya tiene ficha de colaborador) · ANNY = planner_mtto@vindgroup.test
-- · DANY = quality@vindgroup.test · JOSE = auxiliar@vindgroup.test · FER = repairer@vindgroup.test · demo = client@vindgroup.test.
-- Ya no se restauran del respaldo las fichas de las cuentas reales.

-- Escenario: un proyecto con equipo activo; JOSE en el equipo, FER fuera; KEVIN es su supervisor.
-- Un curso y un tipo de documento nuevos, para saber exactamente quién los tiene.
SELECT set_config('t.proy', (SELECT p.id::text FROM public.projects_backoffice p
         WHERE EXISTS (SELECT 1 FROM public.project_teams t WHERE t.project_id = p.id AND t.is_active) AND p.client_id IS NOT NULL
           AND p.service_line = 'PALAS'   -- desde per_07 la planner de palas solo ve su línea
         ORDER BY p.id LIMIT 1), true);
SELECT set_config('t.equipo', (SELECT id::text FROM public.project_teams WHERE project_id = current_setting('t.proy')::uuid AND is_active ORDER BY id LIMIT 1), true),
       set_config('t.cliente', (SELECT client_id::text FROM public.projects_backoffice WHERE id = current_setting('t.proy')::uuid), true),
       set_config('t.servicio', (SELECT service_id::text FROM public.projects_backoffice WHERE id = current_setting('t.proy')::uuid), true),
       set_config('t.jose', (SELECT id::text FROM public.collaborators WHERE user_id = '839c5623-7541-8448-5b7e-e50b11bba8d3'), true),
       set_config('t.fer', (SELECT id::text FROM public.collaborators WHERE user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6'), true),
       set_config('t.kevin', (SELECT id::text FROM public.collaborators WHERE user_id = 'f02b52cb-e48e-de69-90a1-8cb30b05495e'), true),
       set_config('t.prueba', (SELECT user_id::text FROM public.staff_members WHERE email = 'prueba.nuevo@prueba.test'), true);
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, is_active)
VALUES (current_setting('t.proy')::uuid, current_setting('t.jose')::uuid, current_setting('t.equipo')::uuid, true)
ON CONFLICT (project_id, collaborator_id) DO UPDATE SET team_id = EXCLUDED.team_id, is_active = true, access_status = NULL,
  access_status_note = NULL, access_requested_at = NULL, access_released_at = NULL, access_docs_complete_at_request = NULL;
UPDATE public.project_technicians SET is_active = false
 WHERE project_id = current_setting('t.proy')::uuid AND collaborator_id = current_setting('t.fer')::uuid;
UPDATE public.projects_backoffice SET supervisor_id = current_setting('t.kevin')::uuid WHERE id = current_setting('t.proy')::uuid;
INSERT INTO public.courses (code, name) VALUES ('prueba_hse_alturas', 'Prueba HSE: trabajo en alturas'),
                                               ('prueba_hse_espacios', 'Prueba HSE: espacios confinados');
INSERT INTO public.document_types (code, name, applies_to) VALUES ('prueba_hse_imss', 'Prueba HSE: alta IMSS', 'collaborator');
INSERT INTO public.stored_files (id, bucket, path, original_name, mime_type, size_bytes, sha256)
VALUES ('cccccccc-0000-5000-8000-000000000001', 'hr-documents', 'prueba/vencido.pdf', 'vencido.pdf', 'application/pdf', 1, repeat('a', 64)),
       ('cccccccc-0000-5000-8000-000000000002', 'hr-documents', 'prueba/vigente.pdf', 'vigente.pdf', 'application/pdf', 1, repeat('b', 64)),
       ('cccccccc-0000-5000-8000-000000000003', 'hr-documents', 'prueba/fer.pdf', 'fer.pdf', 'application/pdf', 1, repeat('c', 64));

SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
SELECT public.set_user_role_key('4ee037b9-2460-868e-e55b-0e4a5fcfeafc', 'gestor_doc'),
       public.set_user_role_key(current_setting('t.prueba')::uuid, 'hse'),
       public.set_user_role_key('10c485f2-b825-fceb-a12d-01eb532f431d', 'planner_palas');
RESET ROLE;

-- T1 estructura y privilegios ------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['client_access_requirements', 'personnel_replacements'] LOOP
    ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || t)::regclass), format('T1 %s sin RLS', t);
    ASSERT NOT has_table_privilege('anon', 'public.' || t, 'select'), format('T1 anon lee %s', t);
    ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = ('public.' || t)::regclass AND tgname = 'audit_capture_row_changes'),
           format('T1 %s sin auditoría', t);
  END LOOP;
  ASSERT NOT has_table_privilege('authenticated', 'public.personnel_replacements', 'delete'), 'T1 se pueden borrar reemplazos';
  ASSERT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'project_technicians'
           AND column_name LIKE 'access\_%') = 5, 'T1 faltan las 5 columnas de acceso';
  ASSERT NOT has_function_privilege('anon', 'public.technician_access_fitness(uuid)', 'execute'), 'T1 anon consulta el apto';
END $$;

-- T2 HSE captura lo que exige el cliente ------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.prueba'), 'email', 'prueba.nuevo@prueba.test', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE c uuid := current_setting('t.cliente')::uuid;
BEGIN
  INSERT INTO public.client_access_requirements (company_id, course_code) VALUES (c, 'prueba_hse_alturas');
  INSERT INTO public.client_access_requirements (company_id, service_id, document_type_code)
  VALUES (c, nullif(current_setting('t.servicio'), '')::uuid, 'prueba_hse_imss');
  BEGIN INSERT INTO public.client_access_requirements (company_id, course_code) VALUES (c, 'prueba_hse_alturas');
    ASSERT false, 'T2 se repitió un requisito';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN INSERT INTO public.client_access_requirements (company_id, course_code, document_type_code) VALUES (c, 'prueba_hse_alturas', 'prueba_hse_imss');
    ASSERT false, 'T2 un requisito con curso y documento a la vez';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claims', '{"sub":"10c485f2-b825-fceb-a12d-01eb532f431d","email":"quality@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN INSERT INTO public.client_access_requirements (company_id, course_code) VALUES (current_setting('t.cliente')::uuid, 'prueba_hse_espacios');
    ASSERT false, 'T2 una planner capturó requisitos del cliente';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T3 apto o no apto, y el acceso de JOSE: enviado sin documentos, rechazado, reenviado completo y liberado -----------------
SELECT set_config('request.jwt.claims', '{"sub":"4ee037b9-2460-868e-e55b-0e4a5fcfeafc","email":"planner_mtto@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE p uuid := current_setting('t.proy')::uuid; j uuid := current_setting('t.jose')::uuid;
BEGIN
  ASSERT (SELECT count(*) FILTER (WHERE NOT met) FROM public.technician_access_fitness(p) WHERE collaborator_id = j
           AND requirement_code LIKE 'prueba_hse_%') = 2, 'T3 JOSE no sale no apto en el curso y el documento (RN-HSE-02)';
  UPDATE public.project_technicians SET access_status = 'ENVIADO_CLIENTE', access_requested_at = '2000-01-01'
   WHERE project_id = p AND collaborator_id = j;
  ASSERT (SELECT access_requested_at > now() - interval '1 minute' AND access_docs_complete_at_request = false
            FROM public.project_technicians WHERE project_id = p AND collaborator_id = j),
         'T3 no se sellaron la fecha y los documentos incompletos al enviarlo (SEG-05)';
  BEGIN UPDATE public.project_technicians SET access_status = 'RECHAZADO' WHERE project_id = p AND collaborator_id = j;
    ASSERT false, 'T3 un rechazo sin la nota del cliente';
  EXCEPTION WHEN check_violation THEN NULL; END;
  UPDATE public.project_technicians SET access_status = 'RECHAZADO', access_status_note = 'Falta curso de alturas'
   WHERE project_id = p AND collaborator_id = j;
END $$;
RESET ROLE;

-- JOSE consigue su curso vigente y su documento (uno vencido y uno vigente)
INSERT INTO public.collaborator_trainings (collaborator_id, course_code, completed_on, expires_on)
VALUES (current_setting('t.jose')::uuid, 'prueba_hse_alturas', current_date - 10, current_date + 300);
INSERT INTO public.collaborator_documents (collaborator_id, document_type_code, file_id, expires_on)
VALUES (current_setting('t.jose')::uuid, 'prueba_hse_imss', 'cccccccc-0000-5000-8000-000000000001', current_date - 1);

SELECT set_config('request.jwt.claims', '{"sub":"4ee037b9-2460-868e-e55b-0e4a5fcfeafc","email":"planner_mtto@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE p uuid := current_setting('t.proy')::uuid; j uuid := current_setting('t.jose')::uuid;
BEGIN
  ASSERT (SELECT string_agg(requirement_code || ':' || met, ',' ORDER BY requirement_code) FROM public.technician_access_fitness(p)
           WHERE collaborator_id = j AND requirement_code LIKE 'prueba_hse_%') = 'prueba_hse_alturas:true,prueba_hse_imss:false',
         'T3 un documento vencido cuenta como vigente';
END $$;
RESET ROLE;
INSERT INTO public.collaborator_documents (collaborator_id, document_type_code, file_id, expires_on)
VALUES (current_setting('t.jose')::uuid, 'prueba_hse_imss', 'cccccccc-0000-5000-8000-000000000002', current_date + 200);

SELECT set_config('request.jwt.claims', '{"sub":"4ee037b9-2460-868e-e55b-0e4a5fcfeafc","email":"planner_mtto@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE p uuid := current_setting('t.proy')::uuid; j uuid := current_setting('t.jose')::uuid;
BEGIN
  UPDATE public.project_technicians SET access_status = 'ENVIADO_CLIENTE' WHERE project_id = p AND collaborator_id = j;
  ASSERT (SELECT access_docs_complete_at_request FROM public.project_technicians WHERE project_id = p AND collaborator_id = j),
         'T3 al reenviarlo completo no quedó que tenía sus documentos';
  UPDATE public.project_technicians SET access_status = 'LIBERADO' WHERE project_id = p AND collaborator_id = j;
  ASSERT (SELECT access_released_at IS NOT NULL FROM public.project_technicians WHERE project_id = p AND collaborator_id = j),
         'T3 no quedó la fecha de liberación (SEG-04)';
  BEGIN UPDATE public.project_technicians SET access_status = 'ENVIADO_CLIENTE' WHERE project_id = p AND collaborator_id = j;
    ASSERT false, 'T3 un acceso liberado volvió a enviado';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;

-- HSE y el supervisor consultan, pero no mueven el acceso (RN-SRV-04)
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.prueba'), 'email', 'prueba.nuevo@prueba.test', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN UPDATE public.project_technicians SET access_status = 'RECHAZADO', access_status_note = 'x'
         WHERE project_id = current_setting('t.proy')::uuid AND collaborator_id = current_setting('t.jose')::uuid;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT (SELECT count(*) FROM public.technician_access_fitness(current_setting('t.proy')::uuid)) > 0, 'T3 HSE no consulta el apto';
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN UPDATE public.project_technicians SET access_status = 'RECHAZADO', access_status_note = 'x'
         WHERE project_id = current_setting('t.proy')::uuid AND collaborator_id = current_setting('t.jose')::uuid;
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT access_status FROM public.project_technicians WHERE project_id = current_setting('t.proy')::uuid
           AND collaborator_id = current_setting('t.jose')::uuid) = 'LIBERADO', 'T3 HSE o el supervisor movieron el acceso';
END $$;

-- T4 reemplazo de JOSE por FER: se pide, no se autoriza incompleto, se autoriza y cambia al técnico --------------------------
SELECT set_config('request.jwt.claims', '{"sub":"10c485f2-b825-fceb-a12d-01eb532f431d","email":"quality@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE p uuid := current_setting('t.proy')::uuid; r uuid;
BEGIN
  INSERT INTO public.personnel_replacements (project_id, replaced_collaborator_id, replacement_collaborator_id, requested_by, docs_complete_at_request)
  VALUES (p, current_setting('t.jose')::uuid, current_setting('t.fer')::uuid, 'f02b52cb-e48e-de69-90a1-8cb30b05495e', true) RETURNING id INTO r;
  PERFORM set_config('t.reemplazo', r::text, false);
  ASSERT (SELECT requested_by = (SELECT auth.uid()) AND docs_complete_at_request = false AND status = 'SOLICITADO'
            FROM public.personnel_replacements WHERE id = r), 'T4 no se sellaron quién pidió y los documentos incompletos';
  BEGIN INSERT INTO public.personnel_replacements (project_id, replaced_collaborator_id, replacement_collaborator_id, requested_by)
        VALUES (p, current_setting('t.jose')::uuid, current_setting('t.kevin')::uuid, (SELECT auth.uid()));
    ASSERT false, 'T4 dos reemplazos pendientes del mismo técnico';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN INSERT INTO public.personnel_replacements (project_id, replaced_collaborator_id, replacement_collaborator_id, requested_by)
        VALUES (p, current_setting('t.fer')::uuid, current_setting('t.kevin')::uuid, (SELECT auth.uid()));
    ASSERT false, 'T4 se reemplazó a alguien que no está activo en el proyecto';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = 'f02b52cb-e48e-de69-90a1-8cb30b05495e'
                    AND title LIKE 'Reemplazo por autorizar%'), 'T4 el supervisor no recibió el aviso';
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","email":"repairer@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN INSERT INTO public.personnel_replacements (project_id, replaced_collaborator_id, replacement_collaborator_id, requested_by)
        VALUES (current_setting('t.proy')::uuid, current_setting('t.jose')::uuid, current_setting('t.kevin')::uuid, (SELECT auth.uid()));
    ASSERT false, 'T4 un técnico pidió un reemplazo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ASSERT (SELECT count(*) FROM public.personnel_replacements) + (SELECT count(*) FROM public.client_access_requirements) = 0,
         'T4 un técnico ve reemplazos o requisitos';
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claims', '{"sub":"4ee037b9-2460-868e-e55b-0e4a5fcfeafc","email":"planner_mtto@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
UPDATE public.personnel_replacements SET status = 'AUTORIZADO' WHERE id = current_setting('t.reemplazo')::uuid;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT status FROM public.personnel_replacements WHERE id = current_setting('t.reemplazo')::uuid) = 'SOLICITADO',
         'T4 alguien que no es el supervisor autorizó el reemplazo';
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN UPDATE public.personnel_replacements SET status = 'AUTORIZADO' WHERE id = current_setting('t.reemplazo')::uuid;
    ASSERT false, 'T4 se autorizó un reemplazo con documentos incompletos (RN-HSE-03)';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;

-- FER completa su curso y su documento
INSERT INTO public.collaborator_trainings (collaborator_id, course_code, completed_on) VALUES (current_setting('t.fer')::uuid, 'prueba_hse_alturas', current_date);
INSERT INTO public.collaborator_documents (collaborator_id, document_type_code, file_id)
VALUES (current_setting('t.fer')::uuid, 'prueba_hse_imss', 'cccccccc-0000-5000-8000-000000000003');

-- ops_12: el técnico demo ya está en otros proyectos con fechas cruzadas; aquí no se prueba el choque (prueba 101)
ALTER TABLE public.project_technicians DISABLE TRIGGER project_technicians_no_overlap;
SELECT set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE r uuid := current_setting('t.reemplazo')::uuid;
BEGIN
  UPDATE public.personnel_replacements SET status = 'AUTORIZADO' WHERE id = r;
  ASSERT (SELECT authorized_by = (SELECT auth.uid()) AND authorized_at IS NOT NULL FROM public.personnel_replacements WHERE id = r),
         'T4 no quedó quién autorizó ni cuándo';
  BEGIN UPDATE public.personnel_replacements SET status = 'RECHAZADO' WHERE id = r;
    ASSERT false, 'T4 se cambió un reemplazo ya decidido';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ALTER TABLE public.project_technicians ENABLE TRIGGER project_technicians_no_overlap;
DO $$
DECLARE p uuid := current_setting('t.proy')::uuid;
BEGIN
  ASSERT (SELECT NOT is_active AND end_date = current_date FROM public.project_technicians
           WHERE project_id = p AND collaborator_id = current_setting('t.jose')::uuid), 'T4 JOSE sigue activo en el proyecto';
  ASSERT (SELECT is_active AND team_id = current_setting('t.equipo')::uuid FROM public.project_technicians
           WHERE project_id = p AND collaborator_id = current_setting('t.fer')::uuid), 'T4 FER no entró al equipo de JOSE (RN-SRV-05)';
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = '10c485f2-b825-fceb-a12d-01eb532f431d'
                    AND title = 'Reemplazo autorizado'), 'T4 quien lo pidió no recibió el aviso';
END $$;

-- T5 el cliente no ve nada --------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4f37862c-c9f1-ce36-7f08-5111f9af837b","email":"client@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.client_access_requirements) + (SELECT count(*) FROM public.personnel_replacements)
       + (SELECT count(*) FROM public.technician_access_fitness(current_setting('t.proy')::uuid)) = 0,
         'T5 el cliente ve requisitos, reemplazos o el apto';
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de hse_01 (accesos) pasaron' AS resultado;

-- Para comparar con el diagrama (spec_vs_db.mjs)
\pset format unaligned
\pset tuples_only on
\echo SPEC_DB_JSON
SELECT json_build_object(
  'cols', (SELECT json_agg(json_build_object('t', c.table_name, 'c', c.column_name, 'type', c.udt_name, 'nn', c.is_nullable = 'NO'))
             FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND (c.table_name IN ('client_access_requirements', 'personnel_replacements')
                                                 OR (c.table_name = 'project_technicians' AND c.column_name LIKE 'access\_%'))),
  'cons', (SELECT json_agg(json_build_object('t', con.conrelid::regclass::text, 'type', con.contype,
                    'cols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.conkey) WITH ORDINALITY k(n, o)
                               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n),
                    'ref', CASE WHEN con.contype = 'f' THEN con.confrelid::regclass::text END,
                    'refcols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.confkey) WITH ORDINALITY k(n, o)
                                  JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n)))
             FROM pg_constraint con
            WHERE con.contype IN ('p', 'f')
              AND con.conrelid IN ('public.client_access_requirements'::regclass, 'public.personnel_replacements'::regclass)));
\echo FIN_SPEC_DB_JSON

ROLLBACK;
