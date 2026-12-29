-- Pasos puntuales 110 y 112 de docs/MIGRACION_NUBE_PRUEBAS.md (solo nube; en Docker esas RPC se quedan porque las usa el
-- gateway local). Lo corre cadena_nube.sql.
-- 110: en la nube las altas y bajas de cuentas van por las Edge Functions admin-create-staff-user / admin-delete-user
-- (Auth Admin API + fn_01). Estas dos RPC escriben auth.users sin pasar por Auth: nadie las ejecuta, tampoco service_role
-- (decisión del 29-dic: las funciones no las usan).
BEGIN;
REVOKE EXECUTE ON FUNCTION public.register_staff_with_key(text, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.delete_user_account(uuid) FROM PUBLIC, anon, authenticated, service_role;
DO $$
BEGIN
  ASSERT NOT has_function_privilege('authenticated', 'public.register_staff_with_key(text,text,text,text)', 'EXECUTE')
     AND NOT has_function_privilege('service_role', 'public.register_staff_with_key(text,text,text,text)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'public.delete_user_account(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('service_role', 'public.delete_user_account(uuid)', 'EXECUTE'),
    'paso 110: una RPC local sigue ejecutable';
END $$;
COMMIT;

-- 112: PostgREST relee el esquema
NOTIFY pgrst, 'reload schema';
