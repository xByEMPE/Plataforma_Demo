-- Pruebas de supabase/proposals/fn_01_alta_y_baja_de_cuentas.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/fn_01_alta_y_baja_de_cuentas.sql; sed '' docker/local-db/tests/99_fn_01_alta_y_baja_de_cuentas.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/99_fn_01_alta_y_baja_de_cuentas.sql
-- Cuentas del seed ficticio: RH = hr_admin@vindgroup.test (users: create, delete) · KEVIN = supervisor@vindgroup.test (sin
-- permisos de usuarios) · MASTER = enrique.hernandez@bo.vindgroup.com.mx (ti_lead) · dev.local = ti_dev (create, sin delete).
-- La Admin API de Auth se simula como GoTrue: INSERT/DELETE en auth.users SIN claims de JWT (auth.uid() = NULL).

BEGIN;

CREATE FUNCTION pg_temp.como(p_sub text, p_email text, p_role text DEFAULT 'authenticated') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_sub, 'email', p_email, 'role', p_role)::text, true);
$$;
CREATE FUNCTION pg_temp.sin_jwt() RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', '', true);
$$;
-- Ejecuta p_sql con el rol indicado; devuelve 'ok:<resultado>' o el SQLSTATE
CREATE FUNCTION pg_temp.como_rol(p_rol text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  EXECUTE format('SET LOCAL ROLE %I', p_rol);
  BEGIN EXECUTE p_sql INTO r;
  EXCEPTION WHEN OTHERS THEN EXECUTE 'RESET ROLE'; RETURN SQLSTATE; END;
  EXECUTE 'RESET ROLE';
  RETURN 'ok:' || coalesce(r, '');
END $$;
CREATE FUNCTION pg_temp.pre(p_actor uuid, p_email text, p_name text, p_key text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.como_rol('service_role', format('SELECT public.admin_create_staff_precheck(%L, %L, %L, %L)::text', p_actor, p_email, p_name, p_key));
$$;

-- Actores
CREATE TEMP TABLE t_ids AS SELECT
  '9226b1cf-0aea-cfdf-4fa7-a5cc102cf4da'::uuid AS rh,
  'f02b52cb-e48e-de69-90a1-8cb30b05495e'::uuid AS kevin,
  (SELECT id FROM auth.users WHERE lower(email) = 'enrique.hernandez@bo.vindgroup.com.mx') AS master,
  '00000000-0000-4000-8000-00000000d001'::uuid AS devlocal;
GRANT SELECT ON t_ids TO service_role, authenticated;
DO $$ BEGIN
  ASSERT (SELECT master IS NOT NULL FROM t_ids), 'datos: falta la cuenta del Master Dev';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles ur, t_ids WHERE ur.user_id = t_ids.rh AND ur.role_key = 'hr_admin'), 'datos: falta RH';
END $$;

-- T1 solo service_role ejecuta las funciones nuevas ------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT NOT has_function_privilege('authenticated', 'public.admin_create_staff_precheck(uuid,text,text,text)', 'EXECUTE'), 'T1 authenticated ejecuta el precheck';
  ASSERT NOT has_function_privilege('anon', 'public.admin_create_staff_precheck(uuid,text,text,text)', 'EXECUTE'), 'T1 anon ejecuta el precheck';
  ASSERT NOT has_function_privilege('authenticated', 'public.admin_create_staff_finalize(uuid,uuid,text,text,jsonb)', 'EXECUTE'), 'T1 authenticated ejecuta finalize';
  ASSERT NOT has_function_privilege('anon', 'public.admin_create_staff_finalize(uuid,uuid,text,text,jsonb)', 'EXECUTE'), 'T1 anon ejecuta finalize';
  ASSERT NOT has_function_privilege('authenticated', 'public.admin_create_staff_rollback(uuid,uuid,text,jsonb)', 'EXECUTE'), 'T1 authenticated revierte altas';
  ASSERT NOT has_function_privilege('anon', 'public.admin_create_staff_rollback(uuid,uuid,text,jsonb)', 'EXECUTE'), 'T1 anon revierte altas';
  ASSERT NOT has_function_privilege('authenticated', 'public.admin_delete_user_audit(uuid,text,uuid,jsonb,uuid,jsonb)', 'EXECUTE'), 'T1 authenticated audita bajas';
  ASSERT NOT has_function_privilege('anon', 'public.admin_delete_user_audit(uuid,text,uuid,jsonb,uuid,jsonb)', 'EXECUTE'), 'T1 anon audita bajas';
  ASSERT NOT has_function_privilege('authenticated', 'private.actor_can(uuid,text,text)', 'EXECUTE'), 'T1 authenticated ejecuta actor_can';
  ASSERT NOT has_function_privilege('anon', 'private.actor_can(uuid,text,text)', 'EXECUTE'), 'T1 anon ejecuta actor_can';
  ASSERT NOT has_function_privilege('authenticated', 'private.actor_is_master(uuid)', 'EXECUTE'), 'T1 authenticated ejecuta actor_is_master';
  ASSERT NOT has_function_privilege('anon', 'private.actor_is_master(uuid)', 'EXECUTE'), 'T1 anon ejecuta actor_is_master';
  ASSERT to_regprocedure('public.admin_create_staff_finalize(uuid,uuid,text,jsonb)') IS NULL, 'T1 sigue la firma vieja de finalize';
  ASSERT has_function_privilege('service_role', 'public.admin_create_staff_precheck(uuid,text,text,text)', 'EXECUTE'), 'T1 service_role sin precheck';
  ASSERT has_function_privilege('service_role', 'public.admin_create_staff_finalize(uuid,uuid,text,text,jsonb)', 'EXECUTE'), 'T1 service_role sin finalize';
  ASSERT has_function_privilege('service_role', 'public.admin_create_staff_rollback(uuid,uuid,text,jsonb)', 'EXECUTE'), 'T1 service_role sin rollback';
  ASSERT has_function_privilege('service_role', 'public.admin_delete_user_audit(uuid,text,uuid,jsonb,uuid,jsonb)', 'EXECUTE'), 'T1 service_role sin auditoría';
END $$;
SELECT pg_temp.como((SELECT rh::text FROM t_ids), 'hr_admin@vindgroup.test');
DO $$ BEGIN
  ASSERT pg_temp.como_rol('authenticated', $q$SELECT public.admin_create_staff_precheck((SELECT rh FROM t_ids), 'x.fn01@vindgroup.test', 'X Fn01', 'repairer')::text$q$) = '42501',
         'T1 authenticated llamó al precheck';
END $$;
SELECT pg_temp.sin_jwt();

-- T2 precheck: mismas reglas, mensajes y SQLSTATE que register_staff_with_key ------------------------------------------------
DO $$
DECLARE r text; i t_ids%ROWTYPE;
BEGIN
  SELECT * INTO i FROM t_ids;
  r := pg_temp.pre(i.rh, '  Nuevo.Fn01@VindGroup.test ', '  Nuevo Fn01 ', 'planner_mtto');
  ASSERT r LIKE 'ok:%', 'T2 RH no pasó el precheck: ' || r;
  ASSERT (substr(r, 4)::jsonb) = '{"ok": true, "email": "nuevo.fn01@vindgroup.test", "full_name": "Nuevo Fn01", "role_key": "planner_mtto"}'::jsonb,
         'T2 el precheck no normalizó: ' || r;
  ASSERT pg_temp.pre(i.devlocal, 'b.fn01@vindgroup.test', 'B Fn01', 'repairer') LIKE 'ok:%', 'T2 TI (ti_dev) no da de alta';
  ASSERT pg_temp.pre(i.master, 'c.fn01@vindgroup.test', 'C Fn01', 'ti_dev') LIKE 'ok:%', 'T2 el Master no da de alta un dev';
  ASSERT pg_temp.pre(i.kevin, 'd.fn01@vindgroup.test', 'D Fn01', 'repairer') = '42501', 'T2 un supervisor dio de alta';
  ASSERT pg_temp.pre(NULL, 'd.fn01@vindgroup.test', 'D Fn01', 'repairer') = '42501', 'T2 sin actor pasó';
  ASSERT pg_temp.pre(gen_random_uuid(), 'd.fn01@vindgroup.test', 'D Fn01', 'repairer') = '42501', 'T2 un actor inexistente pasó';
  ASSERT pg_temp.pre(i.rh, 'd.fn01@vindgroup.test', 'D Fn01', 'ti_dev') = '42501', 'T2 RH dio de alta un dev';
  ASSERT pg_temp.pre(i.rh, 'Enrique.Hernandez@bo.vindgroup.com.mx', 'Otro', 'repairer') = '42501', 'T2 se usó el correo del Master';
  ASSERT pg_temp.pre(i.master, 'd.fn01@vindgroup.test', 'D Fn01', 'ti_lead') = '22023', 'T2 se dio de alta otro Master Dev';
  ASSERT pg_temp.pre(i.rh, 'd.fn01@vindgroup.test', 'D Fn01', 'client') = '22023', 'T2 se dio de alta un cliente como personal';
  ASSERT pg_temp.pre(i.rh, 'd.fn01@vindgroup.test', 'D Fn01', 'no_existe') = '22023', 'T2 rol inexistente';
  ASSERT pg_temp.pre(i.rh, 'd.fn01@vindgroup.test', 'D Fn01', NULL) = '22023', 'T2 sin rol';
  ASSERT pg_temp.pre(i.rh, 'd.fn01@vindgroup.test', 'D', 'repairer') = '22023', 'T2 nombre corto';
  ASSERT pg_temp.pre(i.rh, 'sin-arroba', 'D Fn01', 'repairer') = '22023', 'T2 correo inválido';
  ASSERT pg_temp.pre(i.rh, 'SUPERVISOR@vindgroup.test', 'D Fn01', 'repairer') = '23505', 'T2 correo que ya tiene cuenta';
  -- el orden es el de la RPC: sin permiso -> 42501 aunque el resto también esté mal
  ASSERT pg_temp.pre(i.kevin, 'sin-arroba', 'D', 'no_existe') = '42501', 'T2 el permiso no se revisó primero';
END $$;

-- T3 invitación pendiente: mismo rol pasa; otro rol se rechaza antes de crear la cuenta ---------------------------------------
SELECT pg_temp.como((SELECT rh::text FROM t_ids), 'hr_admin@vindgroup.test');   -- guard_staff_invitation: RH invita
INSERT INTO public.staff_invitations (email, full_name, role_key) VALUES ('inv.fn01@vindgroup.test', 'Inv Fn01', 'gestor_doc');
SELECT pg_temp.sin_jwt();
DO $$ BEGIN
  ASSERT pg_temp.pre((SELECT rh FROM t_ids), 'inv.fn01@vindgroup.test', 'Inv Fn01', 'gestor_doc') LIKE 'ok:%', 'T3 invitación del mismo rol rechazada';
  ASSERT pg_temp.pre((SELECT rh FROM t_ids), 'inv.fn01@vindgroup.test', 'Inv Fn01', 'repairer') = '23505', 'T3 invitación de otro rol aceptada';
END $$;

-- T4 alta completa: auth.admin.createUser (simulado) + finalize --------------------------------------------------------------
SELECT pg_temp.sin_jwt();
INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('f0010000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'nuevo.fn01@vindgroup.test', now(),
        '{"provider":"email","providers":["email"],"role_key":"planner_mtto"}', '{"full_name":"Nuevo Fn01"}', now(), now());
DO $$
DECLARE r text;
BEGIN
  ASSERT (SELECT assigned_by FROM public.user_roles WHERE user_id = 'f0010000-0000-4000-8000-000000000001' AND role_key = 'planner_mtto') IS NULL,
         'datos: dentro de Auth el rol ya tenía quién lo asignó';
  r := pg_temp.como_rol('service_role', $q$SELECT public.admin_create_staff_finalize((SELECT rh FROM t_ids), 'f0010000-0000-4000-8000-000000000001',
                                                       'Nuevo.Fn01@vindgroup.test', 'planner_mtto', '{"source":"admin-create-staff-user","request_id":"r-1"}')::text$q$);
  ASSERT r = 'ok:f0010000-0000-4000-8000-000000000001', 'T4 finalize falló: ' || r;
  ASSERT (SELECT invited_by FROM public.staff_members WHERE user_id = 'f0010000-0000-4000-8000-000000000001') = (SELECT rh FROM t_ids),
         'T4 invited_by no es quien dio de alta';
  ASSERT (SELECT assigned_by FROM public.user_roles WHERE user_id = 'f0010000-0000-4000-8000-000000000001' AND role_key = 'planner_mtto') = (SELECT rh FROM t_ids),
         'T4 assigned_by no es quien dio de alta';
  ASSERT (SELECT string_agg(role_key, ',') FROM public.user_roles WHERE user_id = 'f0010000-0000-4000-8000-000000000001') = 'planner_mtto',
         'T4 el rol no quedó solo como planner_mtto';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs l, t_ids
                  WHERE l.action = 'STAFF_CREATE' AND l.user_id = t_ids.rh AND l.record_id = 'f0010000-0000-4000-8000-000000000001'
                    AND l.user_role = 'hr_admin' AND l.new_data ->> 'role_key' = 'planner_mtto'
                    AND l.metadata ->> 'actor_email' = 'hr_admin@vindgroup.test' AND l.metadata ->> 'request_id' = 'r-1'),
         'T4 la alta no quedó auditada con el actor';
  -- ya existe: el precheck lo rechaza
  ASSERT pg_temp.pre((SELECT rh FROM t_ids), 'nuevo.fn01@vindgroup.test', 'Nuevo Fn01', 'planner_mtto') = '23505', 'T4 correo repetido aceptado';
END $$;

-- T5 finalize exige el alta completa, el permiso del actor, las reglas del rol y una cuenta recién creada con ese correo ------
SELECT pg_temp.sin_jwt();
INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('f0010000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'sinrol.fn01@vindgroup.test', now(),
        '{"provider":"email","providers":["email"]}', '{"full_name":"Sin Rol"}', now(), now());   -- quedó como cliente
CREATE FUNCTION pg_temp.fin(p_actor uuid, p_user uuid, p_email text, p_key text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.como_rol('service_role', format('SELECT public.admin_create_staff_finalize(%L, %L, %L, %L)::text', p_actor, p_user, p_email, p_key));
$$;
DO $$
DECLARE i t_ids%ROWTYPE;
BEGIN
  SELECT * INTO i FROM t_ids;
  -- fn_02: una cuenta recién creada que quedó como cliente (Auth guarda app_metadata después del INSERT) se convierte en
  -- personal con el rol pedido; antes de fn_02 esto daba P0001. Detalle en la prueba 100.
  ASSERT pg_temp.fin(i.rh, 'f0010000-0000-4000-8000-000000000002', 'sinrol.fn01@vindgroup.test', 'repairer') LIKE 'ok:%',
         'T5 finalize no convirtió en personal la cuenta que quedó como cliente';
  ASSERT EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = 'f0010000-0000-4000-8000-000000000002')
     AND NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = 'f0010000-0000-4000-8000-000000000002'),
         'T5 la conversión dejó perfil de cliente o no creó la ficha';
  ASSERT pg_temp.fin(i.rh, 'f0010000-0000-4000-8000-000000000001', 'nuevo.fn01@vindgroup.test', 'repairer') = 'P0001',
         'T5 finalize aceptó un rol distinto al creado';
  ASSERT pg_temp.fin(i.kevin, 'f0010000-0000-4000-8000-000000000001', 'nuevo.fn01@vindgroup.test', 'planner_mtto') = '42501',
         'T5 finalize con un actor sin permiso';
  ASSERT pg_temp.fin(i.rh, gen_random_uuid(), 'nuevo.fn01@vindgroup.test', 'planner_mtto') = 'P0002',
         'T5 finalize con un usuario inexistente';
  ASSERT pg_temp.fin(i.rh, 'f0010000-0000-4000-8000-000000000001', 'otro@vindgroup.test', 'planner_mtto') = '22023',
         'T5 finalize con otro correo';
  ASSERT pg_temp.fin(i.rh, 'f0010000-0000-4000-8000-000000000001', NULL, 'planner_mtto') = '22023', 'T5 finalize sin correo';
  ASSERT pg_temp.fin(i.rh, 'f0010000-0000-4000-8000-000000000001', 'nuevo.fn01@vindgroup.test', 'client') = '22023', 'T5 finalize con rol client';
  ASSERT pg_temp.fin(i.master, 'f0010000-0000-4000-8000-000000000001', 'nuevo.fn01@vindgroup.test', 'ti_lead') = '22023', 'T5 finalize con ti_lead';
  ASSERT pg_temp.fin(i.rh, 'f0010000-0000-4000-8000-000000000001', 'nuevo.fn01@vindgroup.test', 'ti_dev') = '42501', 'T5 RH finalizó un ti_dev';
  ASSERT pg_temp.fin(i.rh, 'f0010000-0000-4000-8000-000000000001', 'nuevo.fn01@vindgroup.test', 'no_existe') = '22023', 'T5 finalize con rol inexistente';
  -- una cuenta vieja (no la que se acaba de crear) no se finaliza aunque coincida todo
  ASSERT pg_temp.fin(i.rh, i.kevin, 'supervisor@vindgroup.test', 'supervisor') = '22023', 'T5 finalize sobre una cuenta vieja';
END $$;

-- T5b alta revertida: devuelve la invitación a pendiente y audita con el actor -----------------------------------------------
SELECT pg_temp.sin_jwt();
INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('f0010000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'inv.fn01@vindgroup.test', now(),
        '{"provider":"email","providers":["email"],"role_key":"gestor_doc"}', '{"full_name":"Inv Fn01"}', now(), now());
DO $$
DECLARE r text;
BEGIN
  ASSERT (SELECT accepted_user_id FROM public.staff_invitations WHERE email = 'inv.fn01@vindgroup.test') = 'f0010000-0000-4000-8000-000000000003',
         'datos: handle_new_user no consumió la invitación';
  ASSERT pg_temp.como_rol('service_role', $q$SELECT public.admin_create_staff_rollback((SELECT rh FROM t_ids), 'f0010000-0000-4000-8000-000000000003', 'otro@x.com')::text$q$) = '22023',
         'T5b rollback con otro correo';
  ASSERT pg_temp.como_rol('service_role', $q$SELECT public.admin_create_staff_rollback((SELECT rh FROM t_ids), (SELECT kevin FROM t_ids), 'supervisor@vindgroup.test')::text$q$) = '22023',
         'T5b rollback sobre una cuenta vieja';
  ASSERT pg_temp.como_rol('service_role', $q$SELECT public.admin_create_staff_rollback((SELECT rh FROM t_ids), gen_random_uuid(), 'x@x.com')::text$q$) = 'P0002',
         'T5b rollback sobre una cuenta inexistente';
  r := pg_temp.como_rol('service_role', $q$SELECT public.admin_create_staff_rollback((SELECT rh FROM t_ids), 'f0010000-0000-4000-8000-000000000003',
                                              'inv.fn01@vindgroup.test', '{"reason":"finalize: P0001"}')::text$q$);
  ASSERT r = 'ok:1', 'T5b rollback no devolvió una invitación: ' || r;
  ASSERT (SELECT accepted_at IS NULL AND accepted_user_id IS NULL FROM public.staff_invitations WHERE email = 'inv.fn01@vindgroup.test'),
         'T5b la invitación no quedó pendiente';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs l, t_ids
                  WHERE l.action = 'STAFF_CREATE_ROLLED_BACK' AND l.user_id = t_ids.rh AND l.record_id = 'f0010000-0000-4000-8000-000000000003'
                    AND l.metadata ->> 'reason' = 'finalize: P0001' AND (l.metadata ->> 'invitations_reset')::int = 1),
         'T5b la reversa no quedó auditada con el actor';
END $$;
DELETE FROM auth.users WHERE id = 'f0010000-0000-4000-8000-000000000003';   -- auth.admin.deleteUser
DO $$ BEGIN
  ASSERT (SELECT accepted_at IS NULL FROM public.staff_invitations WHERE email = 'inv.fn01@vindgroup.test'), 'T5b la invitación no sigue pendiente tras borrar';
  ASSERT pg_temp.pre((SELECT rh FROM t_ids), 'inv.fn01@vindgroup.test', 'Inv Fn01', 'gestor_doc') LIKE 'ok:%', 'T5b el correo no se puede volver a dar de alta';
END $$;

-- T6 baja: precheck de siempre con el JWT de quien elimina + auditoría con el actor + DELETE de Auth (simulado) ---------------
SELECT pg_temp.como((SELECT rh::text FROM t_ids), 'hr_admin@vindgroup.test');
DO $$
DECLARE r text;
BEGIN
  r := pg_temp.como_rol('authenticated', $q$SELECT public.admin_delete_user_precheck('f0010000-0000-4000-8000-000000000001')::text$q$);
  ASSERT r LIKE 'ok:%' AND substr(r, 4)::jsonb ->> 'role' = 'planner_mtto', 'T6 RH no pasó el precheck de baja: ' || r;
END $$;
SELECT pg_temp.sin_jwt();
DO $$
DECLARE r text;
BEGIN
  r := pg_temp.como_rol('service_role', $q$SELECT public.admin_delete_user_audit((SELECT rh FROM t_ids), 'USER_DELETE_REQUESTED', 'f0010000-0000-4000-8000-000000000001',
        '{"email":"nuevo.fn01@vindgroup.test","role":"planner_mtto"}', 'f0010000-0000-4000-8000-0000000000aa', '{"source":"admin-delete-user"}')::text$q$);
  ASSERT r = 'ok:', 'T6 no se auditó la solicitud: ' || r;
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs l, t_ids
                  WHERE l.action = 'USER_DELETE_REQUESTED' AND l.user_id = t_ids.rh AND l.record_id = 'f0010000-0000-4000-8000-000000000001'
                    AND l.old_data ->> 'role_key' = 'planner_mtto' AND l.metadata ->> 'target_email' = 'nuevo.fn01@vindgroup.test'
                    AND l.metadata ->> 'request_id' = 'f0010000-0000-4000-8000-0000000000aa' AND l.metadata ->> 'source' = 'admin-delete-user'),
         'T6 la auditoría de la baja no tiene actor, objetivo o request_id';
  ASSERT pg_temp.como_rol('service_role', $q$SELECT public.admin_delete_user_audit((SELECT kevin FROM t_ids), 'USER_DELETE', 'f0010000-0000-4000-8000-000000000001')::text$q$) = '42501',
         'T6 auditó la baja de un actor sin permiso';
  ASSERT pg_temp.como_rol('service_role', $q$SELECT public.admin_delete_user_audit((SELECT devlocal FROM t_ids), 'USER_DELETE', 'f0010000-0000-4000-8000-000000000001')::text$q$) = '42501',
         'T6 TI (sin users.delete) auditó una baja';
  ASSERT pg_temp.como_rol('service_role', $q$SELECT public.admin_delete_user_audit((SELECT rh FROM t_ids), 'USER_DELETE', (SELECT rh FROM t_ids))::text$q$) = '42501',
         'T6 auditó la baja de uno mismo';
  ASSERT pg_temp.como_rol('service_role', $q$SELECT public.admin_delete_user_audit((SELECT rh FROM t_ids), 'OTRA_COSA', 'f0010000-0000-4000-8000-000000000001')::text$q$) = '22023',
         'T6 aceptó un evento inválido';
  ASSERT pg_temp.como_rol('service_role', $q$SELECT public.admin_delete_user_audit((SELECT master FROM t_ids), 'USER_DELETE', 'f0010000-0000-4000-8000-000000000001')::text$q$) = 'ok:',
         'T6 el Master no auditó una baja';
END $$;
-- auth.admin.deleteUser: DELETE en auth.users sin JWT; cascadas y triggers limpian igual que delete_user_account
DELETE FROM auth.users WHERE id = 'f0010000-0000-4000-8000-000000000001';
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = 'f0010000-0000-4000-8000-000000000001'), 'T6 quedó la ficha de personal';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = 'f0010000-0000-4000-8000-000000000001'), 'T6 quedó el rol';
END $$;

-- T7 las RPC locales siguen igual (las usa el gateway) -----------------------------------------------------------------------
DO $$ BEGIN
  ASSERT has_function_privilege('authenticated', 'public.register_staff_with_key(text,text,text,text)', 'EXECUTE'), 'T7 se tocó register_staff_with_key';
  ASSERT has_function_privilege('authenticated', 'public.delete_user_account(uuid)', 'EXECUTE'), 'T7 se tocó delete_user_account';
END $$;

SELECT 'OK: todas las pruebas de fn_01 (alta y baja de cuentas para las Edge Functions) pasaron' AS resultado;

ROLLBACK;
