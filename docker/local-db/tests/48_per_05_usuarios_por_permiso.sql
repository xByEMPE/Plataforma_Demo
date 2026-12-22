-- Pruebas de supabase/proposals/per_05_usuarios_por_permiso.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/per_05_usuarios_por_permiso.sql; sed '' docker/local-db/tests/48_per_05_usuarios_por_permiso.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/48_per_05_usuarios_por_permiso.sql
-- DEV = TI (ti_dev) · MASTER = Master Dev · KEVIN = supervisor@, cambia de rol (supervisor o RH) · FER = repairer@ (técnico) ·
-- CLI = client@ (cliente) — cuentas del seed ficticio salvo DEV y MASTER

BEGIN;

SELECT set_config('t.fer', '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6', true),
       set_config('t.cli', '4f37862c-c9f1-ce36-7f08-5111f9af837b', true),
       set_config('t.dev', '00000000-0000-4000-8000-00000000d001', true),
       set_config('t.kevin', 'f02b52cb-e48e-de69-90a1-8cb30b05495e', true);

-- T1 módulo, acciones, permisos y funciones sin rol grueso -----------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.module_actions WHERE module_code = 'users') = 4, 'T1 faltan acciones de usuarios';
  ASSERT (SELECT array_agg(role_key || ':' || action ORDER BY role_key, action) FROM public.role_permissions WHERE module_code = 'users')
       = ARRAY['hr_admin:assign_role', 'hr_admin:change_email', 'hr_admin:create', 'hr_admin:delete',
               'ti_dev:assign_role', 'ti_dev:change_email', 'ti_dev:create',
               'ti_lead:assign_role', 'ti_lead:change_email', 'ti_lead:create', 'ti_lead:delete'],
         'T1 los permisos de usuarios no son los de RH y TI';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname IN ('update_user_role', 'register_staff_member', 'register_staff_with_key',
                                                             'admin_email_change_precheck', 'admin_delete_user_precheck')
                       AND (prosrc ~ 'is_admin\(' OR prosrc ~ 'sub_role::text = ''hr''')),
         'T1 una función de usuarios sigue con el rol grueso o el sub-rol';
END $$;

-- Ayudante: TI deja a KEVIN con el rol pedido y la sesión queda como KEVIN
CREATE FUNCTION pg_temp.como_kevin(p_rol text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.set_user_role_key('f02b52cb-e48e-de69-90a1-8cb30b05495e', p_rol);
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{"sub":"f02b52cb-e48e-de69-90a1-8cb30b05495e","email":"supervisor@vindgroup.test","role":"authenticated"}', true);
END $$;

-- T2 un supervisor (gerencia) ya no gestiona usuarios (B2, RN-PER-04) -------------------------------------------------------
SELECT pg_temp.como_kevin('supervisor');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM public.set_user_role_key(current_setting('t.fer')::uuid, 'auxiliar'); ASSERT false, 'T2 el supervisor asignó un rol';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.register_staff_with_key('nuevo.sup@vindgroup.test', 'Nuevo Sup', 'repairer', 'Prueba#2026x'); ASSERT false, 'T2 el supervisor dio un alta';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- (caminos viejos update_user_role y register_staff_member: retirados en rol_04)
  BEGIN PERFORM public.admin_email_change_precheck(current_setting('t.cli')::uuid, 'otro.correo@cliente.test', 'Cambio de contacto');
    ASSERT false, 'T2 el supervisor cambió el correo de un cliente';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.admin_delete_user_precheck(current_setting('t.fer')::uuid); ASSERT false, 'T2 el supervisor eliminó un usuario';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T3 Recursos Humanos sí: asigna, da de alta, cambia correos de clientes y elimina; las demás reglas siguen ---------------------
SELECT pg_temp.como_kevin('hr_admin');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.set_user_role_key(current_setting('t.fer')::uuid, 'auxiliar'), 'T3 RH no pudo asignar un rol';
  ASSERT public.register_staff_with_key('nuevo.rh@vindgroup.test', 'Nuevo RH', 'repairer', 'Prueba#2026x') IS NOT NULL, 'T3 RH no pudo dar un alta';
  PERFORM public.admin_email_change_precheck(current_setting('t.cli')::uuid, 'otro.correo@cliente.test', 'Cambio de contacto');
  PERFORM public.admin_delete_user_precheck(current_setting('t.fer')::uuid);
  -- reglas que no cambian
  BEGIN PERFORM public.set_user_role_key(current_setting('t.kevin')::uuid, 'supervisor'); ASSERT false, 'T3 RH cambió su propio rol';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.set_user_role_key(current_setting('t.dev')::uuid, 'supervisor'); ASSERT false, 'T3 RH cambió una cuenta de TI';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.register_staff_with_key('nuevo.dev@vindgroup.test', 'Nuevo Dev', 'ti_dev', 'Prueba#2026x'); ASSERT false, 'T3 RH dio de alta a TI';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T4 TI (no Master): asigna y cambia correos, pero no elimina (RN-CTA-08) -----------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.set_user_role_key(current_setting('t.fer')::uuid, 'repairer'), 'T4 TI no pudo asignar un rol';
  PERFORM public.admin_email_change_precheck(current_setting('t.cli')::uuid, 'otro.correo@cliente.test', 'Cambio de contacto');
  BEGIN PERFORM public.admin_delete_user_precheck(current_setting('t.fer')::uuid); ASSERT false, 'T4 un DEV que no es el Master eliminó un usuario';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- T5 el Master Dev elimina --------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"0c1c7b06-22c7-4140-bf16-24e2837ceca5","email":"enrique.hernandez@bo.vindgroup.com.mx","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM public.admin_delete_user_precheck(current_setting('t.fer')::uuid);
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de per_05 (usuarios por permiso) pasaron' AS resultado;

ROLLBACK;
