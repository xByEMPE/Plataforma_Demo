-- Pruebas de supabase/proposals/app_05_rol_del_dia_y_campos_de_proceso.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/app_05_rol_del_dia_y_campos_de_proceso.sql; sed '' docker/local-db/tests/67_app_05_rol_del_dia_y_campos_de_proceso.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/67_app_05_rol_del_dia_y_campos_de_proceso.sql
-- JOSE y FER = técnicos (JOSE entra al equipo; FER queda fuera) · dev.local = TI (repairs:configure)
-- Cuentas (repunte 22-dic): FER 5f4615a4 → repairer@vindgroup.test (seed ficticio). JOSE c0738b61 → técnico repairer creado aquí (7e570000-…67a1,
-- jose.app05@prueba.test, colaborador 7e570000-…67c1): T1 necesita que JOSE no sea de ningún otro equipo, y los técnicos
-- del seed (repairer@ y auxiliar@) están en los dos equipos activos.

BEGIN;

INSERT INTO auth.users (id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('7e570000-0000-4000-8000-0000000067a1', 'authenticated', 'authenticated', 'jose.app05@prueba.test',
        '{"provider":"email","role_key":"repairer"}', '{"full_name":"Jose App05"}', now(), now());
INSERT INTO public.collaborators (id, first_name, last_name, user_id)
VALUES ('7e570000-0000-4000-8000-0000000067c1', 'Jose', 'App05 (prueba 67)', '7e570000-0000-4000-8000-0000000067a1');
DO $$ BEGIN
  ASSERT (SELECT string_agg(role_key, ',') FROM public.user_roles WHERE user_id = '7e570000-0000-4000-8000-0000000067a1') = 'repairer',
         'datos: el técnico de la prueba no quedó como repairer';
END $$;

SELECT set_config('t.proy', (SELECT t.project_id::text FROM public.project_teams t WHERE t.is_active ORDER BY t.project_id LIMIT 1), true);
SELECT set_config('t.equipo', (SELECT id::text FROM public.project_teams WHERE project_id = current_setting('t.proy')::uuid AND is_active ORDER BY id LIMIT 1), true),
       set_config('t.otro_equipo', (SELECT id::text FROM public.project_teams WHERE project_id <> current_setting('t.proy')::uuid ORDER BY id LIMIT 1), true),
       set_config('t.jose', (SELECT id::text FROM public.collaborators WHERE user_id = '7e570000-0000-4000-8000-0000000067a1'), true),
       set_config('t.fer', (SELECT id::text FROM public.collaborators WHERE user_id = '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6'), true);
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, is_active)
VALUES (current_setting('t.proy')::uuid, current_setting('t.jose')::uuid, current_setting('t.equipo')::uuid, true)
ON CONFLICT (project_id, collaborator_id) DO UPDATE SET team_id = EXCLUDED.team_id, is_active = true;
UPDATE public.project_technicians SET is_active = false
 WHERE project_id = current_setting('t.proy')::uuid AND collaborator_id = current_setting('t.fer')::uuid;

-- T1 JOSE (la app) asume y libera roles con las reglas de unicidad ---------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"7e570000-0000-4000-8000-0000000067a1","email":"jose.app05@prueba.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE p uuid := current_setting('t.proy')::uuid; eq uuid := current_setting('t.equipo')::uuid;
        j uuid := current_setting('t.jose')::uuid; f uuid := current_setting('t.fer')::uuid;
        r1 uuid := 'aaaaaaaa-0000-5000-8000-0000000067a1';
BEGIN
  INSERT INTO public.role_assignments (id, project_id, team_id, role, collaborator_id, assumed_at, device_id, app_version)
  VALUES (r1, p, eq, 'PRINCIPAL', j, now() - interval '2 hours', 'tel-01', '1.0.0');
  -- reenvío de la app: upsert por id
  INSERT INTO public.role_assignments (id, project_id, team_id, role, collaborator_id, assumed_at)
  VALUES (r1, p, eq, 'PRINCIPAL', j, now() - interval '2 hours') ON CONFLICT (id) DO NOTHING;
  ASSERT (SELECT count(*) FROM public.role_assignments WHERE project_id = p) = 1, 'T1 el reenvío duplicó el rol';
  BEGIN
    INSERT INTO public.role_assignments (id, project_id, team_id, role, collaborator_id, assumed_at)
    VALUES (gen_random_uuid(), p, eq, 'PRINCIPAL', f, now());
    ASSERT false, 'T1 hubo dos principales vigentes en el equipo';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.role_assignments (id, project_id, team_id, role, collaborator_id, assumed_at)
    VALUES (gen_random_uuid(), p, eq, 'AYUDANTE', j, now());
    ASSERT false, 'T1 una persona tuvo dos roles vigentes en el proyecto';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    UPDATE public.role_assignments SET released_at = now() WHERE id = r1;
    ASSERT false, 'T1 se liberó un rol sin motivo';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    UPDATE public.role_assignments SET released_at = now() - interval '3 hours', release_reason = 'CAMBIO_ROL' WHERE id = r1;
    ASSERT false, 'T1 se liberó un rol antes de asumirlo';
  EXCEPTION WHEN check_violation THEN NULL; END;
  -- cambio de rol: libera el de principal y asume el de ayudante
  UPDATE public.role_assignments SET released_at = now(), release_reason = 'CAMBIO_ROL', released_by = j WHERE id = r1;
  INSERT INTO public.role_assignments (id, project_id, team_id, role, collaborator_id, assumed_at)
  VALUES (gen_random_uuid(), p, eq, 'AYUDANTE', j, now());
  ASSERT (SELECT count(*) FROM public.role_assignments WHERE project_id = p AND released_at IS NULL) = 1, 'T1 no quedó un solo rol vigente';
  BEGIN
    INSERT INTO public.role_assignments (id, project_id, team_id, role, collaborator_id, assumed_at)
    VALUES (gen_random_uuid(), current_setting('t.proy')::uuid, current_setting('t.otro_equipo')::uuid, 'PRINCIPAL', j, now());
    ASSERT false, 'T1 aceptó un equipo de otro proyecto';
  EXCEPTION WHEN foreign_key_violation OR insufficient_privilege THEN NULL; END;
  BEGIN
    DELETE FROM public.role_assignments WHERE id = r1;
    ASSERT false, 'T1 la app borró un rol';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T2 FER (fuera del equipo) no ve ni escribe roles de ese equipo -----------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6","email":"repairer@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.role_assignments WHERE project_id = current_setting('t.proy')::uuid) = 0, 'T2 FER ve roles de otro equipo';
  BEGIN
    INSERT INTO public.role_assignments (id, project_id, team_id, role, collaborator_id, assumed_at)
    VALUES (gen_random_uuid(), current_setting('t.proy')::uuid, current_setting('t.equipo')::uuid, 'PRINCIPAL', current_setting('t.fer')::uuid, now());
    ASSERT false, 'T2 FER asumió un rol en un equipo que no es suyo';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- el técnico lee los campos de proceso, pero no los configura
  PERFORM 1 FROM public.process_form_fields;
  BEGIN
    INSERT INTO public.process_form_fields (process_id, field_key, label, data_type, sort_order) VALUES (1, 'profundidad', 'Profundidad', 'number', 1);
    ASSERT false, 'T2 un técnico configuró campos de proceso';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T3 TI (repairs:configure) da de alta campos de proceso con sus reglas ------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.process_form_fields) = 0, 'T3 los campos de proceso debían empezar vacíos';
  INSERT INTO public.process_form_fields (process_id, field_key, label, data_type, unit, is_required, sort_order)
  VALUES (1, 'profundidad', 'Profundidad del daño', 'number', 'mm', true, 1),
         (8, 'temperatura_media_curado', 'Temperatura media de curado', 'number', '°C', false, 1),
         (6, 'descripcion_capas', 'Secuencia de telas', 'text', NULL, false, 2);
  BEGIN
    INSERT INTO public.process_form_fields (process_id, field_key, label, data_type, unit, sort_order) VALUES (6, 'lote', 'Lote', 'text', 'mm', 3);
    ASSERT false, 'T3 aceptó unidad en un campo que no es número';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.process_form_fields (process_id, field_key, label, data_type, sort_order) VALUES (6, 'fecha', 'Fecha', 'datetime', 4);
    ASSERT false, 'T3 aceptó un tipo de dato que no existe';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.process_form_fields (process_id, field_key, label, data_type, sort_order) VALUES (13, 'x', 'X', 'text', 1);
    ASSERT false, 'T3 aceptó un proceso que no existe';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  ASSERT (SELECT count(*) FROM public.process_form_fields) = 3, 'T3 no quedaron los 3 campos';
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de app_05 (rol del día y campos de proceso) pasaron' AS resultado;

-- Para comparar con el diagrama (spec_vs_db.mjs)
\pset format unaligned
\pset tuples_only on
\echo SPEC_DB_JSON
SELECT json_build_object(
  'cols', (SELECT json_agg(json_build_object('t', c.table_name, 'c', c.column_name, 'type', c.udt_name, 'nn', c.is_nullable = 'NO'))
             FROM information_schema.columns c
            WHERE c.table_schema = 'public' AND c.table_name IN ('role_assignments', 'process_form_fields')),
  'cons', (SELECT json_agg(json_build_object('t', con.conrelid::regclass::text, 'type', con.contype,
                    'cols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.conkey) WITH ORDINALITY k(n, o)
                               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n),
                    'ref', CASE WHEN con.contype = 'f' THEN con.confrelid::regclass::text END,
                    'refcols', (SELECT json_agg(a.attname ORDER BY k.o) FROM unnest(con.confkey) WITH ORDINALITY k(n, o)
                                  JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n)))
             FROM pg_constraint con
            WHERE con.contype IN ('p', 'f')
              AND con.conrelid IN ('public.role_assignments'::regclass, 'public.process_form_fields'::regclass)));
\echo FIN_SPEC_DB_JSON

ROLLBACK;
