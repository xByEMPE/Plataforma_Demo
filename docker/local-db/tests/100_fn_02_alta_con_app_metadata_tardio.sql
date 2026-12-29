-- Pruebas de supabase/proposals/fn_02_alta_con_app_metadata_tardio.sql. Todo se revierte (ROLLBACK).
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/100_fn_02_alta_con_app_metadata_tardio.sql
-- Simula a Auth (GoTrue) como en la nube: INSERT en auth.users SIN app_metadata.role_key (handle_new_user la toma como
-- cliente) y después UPDATE del app_metadata; luego la Edge Function llama a finalize con service_role.

BEGIN;

CREATE FUNCTION pg_temp.fin(p_actor uuid, p_user uuid, p_email text, p_key text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  SET LOCAL ROLE service_role;
  BEGIN
    SELECT public.admin_create_staff_finalize(p_actor, p_user, p_email, p_key, '{}'::jsonb)::text INTO r;
  EXCEPTION WHEN OTHERS THEN RESET ROLE; RETURN SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE;
  RETURN 'ok';
END $$;

CREATE TEMP TABLE t AS SELECT
  (SELECT id FROM auth.users WHERE lower(email) = 'enrique.hernandez@bo.vindgroup.com.mx') AS master,
  '9226b1cf-0aea-cfdf-4fa7-a5cc102cf4da'::uuid AS rh,
  'f02b52cb-e48e-de69-90a1-8cb30b05495e'::uuid AS kevin,
  gen_random_uuid() AS nuevo, gen_random_uuid() AS otro, gen_random_uuid() AS viejo;
SELECT set_config('request.jwt.claims', '', true);

-- Cuentas como las deja Auth: sin role_key en el INSERT
INSERT INTO auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT '00000000-0000-0000-0000-000000000000', x.id, 'authenticated', 'authenticated', x.email,
       '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', x.nombre), x.creada, x.creada
  FROM t, LATERAL (VALUES (t.nuevo, 'prueba.fn02@vindgroup.test', 'Prueba Fn Dos', now()),
                          (t.otro, 'prueba.fn02b@vindgroup.test', 'Otra Prueba', now()),
                          (t.viejo, 'prueba.fn02c@vindgroup.test', 'Cuenta Vieja', now() - interval '1 hour')) AS x(id, email, nombre, creada);
UPDATE auth.users u SET raw_app_meta_data = u.raw_app_meta_data || '{"role_key":"repairer"}'
  FROM t WHERE u.id IN (t.nuevo, t.otro, t.viejo);

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.user_profiles p, t WHERE p.id IN (t.nuevo, t.otro, t.viejo)) = 3,
         'datos: handle_new_user no las tomó como cliente (¿ya no reproduce el caso de la nube?)';
END $$;

-- T1 RH convierte la cuenta en personal: ficha, rol técnico, sin perfil de cliente ni rol client, auditado
DO $$ DECLARE r text; BEGIN
  r := pg_temp.fin((SELECT rh FROM t), (SELECT nuevo FROM t), 'Prueba.FN02@vindgroup.test', 'repairer');
  ASSERT r = 'ok', 'T1 finalize falló: ' || r;
  ASSERT EXISTS (SELECT 1 FROM public.staff_members s, t WHERE s.user_id = t.nuevo AND s.full_name = 'Prueba Fn Dos'
                   AND s.invited_by = t.rh AND s.is_active), 'T1 sin ficha de personal correcta';
  ASSERT (SELECT array_agg(role_key) FROM public.user_roles ur, t WHERE ur.user_id = t.nuevo) = ARRAY['repairer'],
         'T1 roles distintos de repairer';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_profiles p, t WHERE p.id = t.nuevo), 'T1 quedó el perfil de cliente';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs a, t WHERE a.action = 'STAFF_CREATE' AND a.record_id = t.nuevo::text
                   AND a.user_id = t.rh), 'T1 sin auditoría';
END $$;

-- T2 sin permiso (supervisor) no convierte nada; T3 cuenta de hace una hora tampoco
DO $$ DECLARE r text; BEGIN
  r := pg_temp.fin((SELECT kevin FROM t), (SELECT otro FROM t), 'prueba.fn02b@vindgroup.test', 'repairer');
  ASSERT r LIKE '42501%', 'T2 un supervisor finalizó: ' || r;
  ASSERT EXISTS (SELECT 1 FROM public.user_profiles p, t WHERE p.id = t.otro), 'T2 se tocó el perfil sin permiso';
  ASSERT NOT EXISTS (SELECT 1 FROM public.staff_members s, t WHERE s.user_id = t.otro), 'T2 creó ficha sin permiso';
  r := pg_temp.fin((SELECT rh FROM t), (SELECT viejo FROM t), 'prueba.fn02c@vindgroup.test', 'repairer');
  ASSERT r LIKE '22023%', 'T3 convirtió una cuenta vieja: ' || r;
  ASSERT NOT EXISTS (SELECT 1 FROM public.staff_members s, t WHERE s.user_id = t.viejo), 'T3 creó ficha a una cuenta vieja';
END $$;

-- T4 correo que no coincide y rol client se rechazan sin convertir
DO $$ DECLARE r text; BEGIN
  r := pg_temp.fin((SELECT rh FROM t), (SELECT otro FROM t), 'otro.correo@vindgroup.test', 'repairer');
  ASSERT r LIKE '22023%', 'T4 aceptó otro correo: ' || r;
  r := pg_temp.fin((SELECT rh FROM t), (SELECT otro FROM t), 'prueba.fn02b@vindgroup.test', 'client');
  ASSERT r LIKE '22023%', 'T4 aceptó rol client: ' || r;
  ASSERT EXISTS (SELECT 1 FROM public.user_profiles p, t WHERE p.id = t.otro), 'T4 se tocó el perfil';
END $$;

-- T5 la cuenta que handle_new_user SÍ dejó como personal (camino de Docker) sigue igual: no se duplica nada
DO $$ DECLARE r text; v uuid := gen_random_uuid(); BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', 'prueba.fn02d@vindgroup.test',
          '{"provider":"email","role_key":"planner_palas"}', '{"full_name":"Planner Prueba"}', now(), now());
  ASSERT EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = v), 'datos: handle_new_user no creó la ficha';
  r := pg_temp.fin((SELECT rh FROM t), v, 'prueba.fn02d@vindgroup.test', 'planner_palas');
  ASSERT r = 'ok', 'T5 finalize falló en el camino normal: ' || r;
  ASSERT (SELECT count(*) FROM public.staff_members WHERE user_id = v) = 1
     AND (SELECT array_agg(role_key) FROM public.user_roles WHERE user_id = v) = ARRAY['planner_palas'], 'T5 cambió el camino normal';
END $$;

-- T6 solo service_role
DO $$ BEGIN
  ASSERT NOT has_function_privilege('authenticated', 'public.admin_create_staff_finalize(uuid,uuid,text,text,jsonb)', 'EXECUTE'), 'T6 authenticated ejecuta finalize';
  ASSERT NOT has_function_privilege('anon', 'public.admin_create_staff_finalize(uuid,uuid,text,text,jsonb)', 'EXECUTE'), 'T6 anon ejecuta finalize';
  ASSERT has_function_privilege('service_role', 'public.admin_create_staff_finalize(uuid,uuid,text,text,jsonb)', 'EXECUTE'), 'T6 service_role sin finalize';
END $$;

\echo '100_fn_02: OK'
ROLLBACK;
