-- fn_01_alta_y_baja_de_cuentas.sql
-- La parte de BASE DE DATOS de las Edge Functions de la nube `admin-create-staff-user` y `admin-delete-user`
-- (supabase/functions/). En la nube las cuentas las crea y borra Auth (GoTrue) con la Admin API; las RPC locales
-- register_staff_with_key y delete_user_account escriben auth.users por SQL y se revocan allá (paso 110 de
-- docs/MIGRACION_NUBE_PRUEBAS.md). Estas funciones hacen SOLO lo que queda en la base, con las mismas reglas.
-- Destino: Docker (avances-norm-db) y, cuando se apruebe, la nube de pruebas (después de la lista, antes del paso 110).
-- Solo AGREGA funciones; no cambia tablas, datos ni las RPC locales.
--
-- Todas son SECURITY DEFINER y SOLO las ejecuta service_role (la Edge Function). El actor llega como parámetro: la
-- función lo saca del JWT validado por Auth (getUser), nunca del cuerpo de la petición.
--
--   • admin_create_staff_precheck(actor, correo, nombre, rol)  las validaciones de register_staff_with_key (mismo orden,
--     mismos mensajes y SQLSTATE) salvo la contraseña, que valida la función con el mismo mensaje (así la contraseña no
--     pasa por la base). Devuelve el correo y el nombre normalizados. Además rechaza (23505) un correo con invitación
--     pendiente de OTRO rol: handle_new_user usaría el rol de la invitación y el alta fallaría después (la RPC local lo
--     revertía todo; en la nube la invitación quedaría marcada como aceptada).
--   • admin_create_staff_finalize(actor, usuario, correo, rol)  después de auth.admin.createUser({ app_metadata: { role_key } }):
--     handle_new_user ya creó staff_members y user_roles; aquí se repiten permiso y reglas del rol, se exige una cuenta
--     recién creada con el correo esperado y el alta completa (P0001 si no, y la función borra la cuenta), se anota quién
--     la dio de alta (invited_by, assigned_by) y se audita con el actor.
--   • admin_create_staff_rollback(actor, usuario, correo)  antes de borrar una cuenta cuya alta falló en la base: devuelve
--     a pendiente la invitación consumida y audita STAFF_CREATE_ROLLED_BACK con el actor.
--   • admin_delete_user_audit(actor, evento, usuario, info)  bitácora con el actor del borrado (USER_DELETE_REQUESTED /
--     USER_DELETE / USER_DELETE_FAILED). La validación es la de siempre, admin_delete_user_precheck (staff_04 / rol_03),
--     con el JWT de quien elimina; el borrado lo hace auth.admin.deleteUser y las cascadas y triggers hacen el resto,
--     igual que el DELETE de delete_user_account.
--
-- Pruebas: docker/local-db/tests/99_fn_01_alta_y_baja_de_cuentas.sql

BEGIN;

-- 0) ¿El actor puede dar de alta / eliminar? Igual que has_permission + Master Dev, pero para un actor dado ---------------
CREATE OR REPLACE FUNCTION private.actor_can(p_actor uuid, p_module text, p_action text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p_actor IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
     WHERE ur.user_id = p_actor AND rp.module_code = p_module AND rp.action = p_action);
$function$;

CREATE OR REPLACE FUNCTION private.actor_is_master(p_actor uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p_actor IS NOT NULL AND EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = p_actor AND lower(coalesce(u.email, '')) = 'enrique.hernandez@bo.vindgroup.com.mx');
$function$;

REVOKE ALL ON FUNCTION private.actor_can(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.actor_is_master(uuid) FROM PUBLIC, anon, authenticated;

-- 1) Alta: validaciones de register_staff_with_key ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_staff_precheck(p_actor uuid, p_email text, p_full_name text, p_role_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  master_email     constant text := 'enrique.hernandez@bo.vindgroup.com.mx';
  caller_is_master boolean := private.actor_is_master(p_actor);
  v_email          text := lower(btrim(coalesce(p_email, '')));
  v_name           text := btrim(coalesce(p_full_name, ''));
BEGIN
  -- RN-CTA-03: dar de alta accesos es un permiso de RH y TI
  IF NOT caller_is_master AND NOT private.actor_can(p_actor, 'users', 'create') THEN
    RAISE EXCEPTION 'Solo Recursos Humanos y TI dan de alta accesos' USING ERRCODE = '42501';
  END IF;
  IF v_email = master_email THEN
    RAISE EXCEPTION 'Ese correo esta reservado para el Master Dev' USING ERRCODE = '42501';
  END IF;
  IF p_role_key IS NULL OR p_role_key IN ('client', 'ti_lead') OR NOT EXISTS (SELECT 1 FROM public.role_keys k WHERE k.key = p_role_key) THEN
    RAISE EXCEPTION 'Rol no valido: %', p_role_key USING ERRCODE = '22023';
  END IF;
  IF p_role_key = 'ti_dev' AND NOT caller_is_master THEN
    RAISE EXCEPTION 'Solo % puede registrar el rol dev', master_email USING ERRCODE = '42501';
  END IF;
  IF length(v_name) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Nombre no valido (2 a 120 caracteres)' USING ERRCODE = '22023';
  END IF;
  IF length(v_email) > 254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Correo no valido' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users AS u WHERE lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'Ese correo ya tiene cuenta' USING ERRCODE = '23505';
  END IF;
  -- fn_01: handle_new_user tomaría el rol de la invitación pendiente; con otro rol el alta no puede quedar como se pidió
  IF EXISTS (SELECT 1 FROM public.staff_invitations AS i
              WHERE i.email = v_email AND i.accepted_at IS NULL AND i.role_key IS DISTINCT FROM p_role_key) THEN
    RAISE EXCEPTION 'Ese correo tiene una invitacion pendiente con otro rol' USING ERRCODE = '23505';
  END IF;
  -- La contraseña (8+, mayúscula, minúscula y especial) la valida la Edge Function con el mismo mensaje.
  RETURN jsonb_build_object('ok', true, 'email', v_email, 'full_name', v_name, 'role_key', p_role_key);
END $function$;

-- 2) Alta: lo que hacía register_staff_with_key después de insertar en auth.users ---------------------------------------
-- Ronda 1: recibe el correo esperado, repite las reglas del rol y solo acepta una cuenta recién creada (10 minutos).
DROP FUNCTION IF EXISTS public.admin_create_staff_finalize(uuid, uuid, text, jsonb);   -- firma de la primera versión (solo Docker)
CREATE OR REPLACE FUNCTION public.admin_create_staff_finalize(p_actor uuid, p_user uuid, p_email text, p_role_key text,
                                                              p_meta jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  master_email     constant text := 'enrique.hernandez@bo.vindgroup.com.mx';
  caller_is_master boolean := private.actor_is_master(p_actor);
  v_actor_staff    boolean;
  v_email          text;
  v_created        timestamptz;
BEGIN
  IF NOT caller_is_master AND NOT private.actor_can(p_actor, 'users', 'create') THEN
    RAISE EXCEPTION 'Solo Recursos Humanos y TI dan de alta accesos' USING ERRCODE = '42501';
  END IF;
  IF p_role_key IS NULL OR p_role_key IN ('client', 'ti_lead') OR NOT EXISTS (SELECT 1 FROM public.role_keys k WHERE k.key = p_role_key) THEN
    RAISE EXCEPTION 'Rol no valido: %', p_role_key USING ERRCODE = '22023';
  END IF;
  IF p_role_key = 'ti_dev' AND NOT caller_is_master THEN
    RAISE EXCEPTION 'Solo % puede registrar el rol dev', master_email USING ERRCODE = '42501';
  END IF;
  SELECT u.email, u.created_at INTO v_email, v_created FROM auth.users u WHERE u.id = p_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF lower(coalesce(v_email, '')) <> lower(btrim(coalesce(p_email, '')))
     OR v_created IS NULL OR v_created < now() - interval '10 minutes' THEN
    RAISE EXCEPTION 'La cuenta no es la que se acaba de crear' USING ERRCODE = '22023';
  END IF;
  -- handle_new_user atrapa sus errores para no bloquear a Auth: aquí sí exigimos que el alta haya quedado completa.
  IF NOT EXISTS (SELECT 1 FROM public.staff_members sm WHERE sm.user_id = p_user)
     OR NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p_user AND ur.role_key = p_role_key) THEN
    RAISE EXCEPTION 'No se pudo crear la ficha de personal con su rol' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.staff_members SET invited_by = p_actor WHERE user_id = p_user;
  -- set_account_role anota a quien asigna solo si es personal (en la nube, dentro de Auth, auth.uid() es NULL)
  v_actor_staff := EXISTS (SELECT 1 FROM public.staff_members s WHERE s.user_id = p_actor);
  IF v_actor_staff THEN
    UPDATE public.user_roles SET assigned_by = p_actor
     WHERE user_id = p_user AND role_key = p_role_key AND assigned_by IS NULL;
  END IF;

  INSERT INTO public.audit_logs (user_id, user_role, action, table_name, record_id, old_data, new_data, metadata)
  SELECT p_actor, a.role, 'STAFF_CREATE', 'auth.users', p_user::text, NULL,
         jsonb_build_object('email', v_email, 'role_key', p_role_key),
         jsonb_strip_nulls(coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('actor_email', a.email, 'txid', txid_current()))
    FROM (SELECT 1) AS one LEFT JOIN private.actor_identity(p_actor) AS a ON true;
  RETURN p_user;
END $function$;

-- 2b) Alta revertida (Ronda 1): la Edge Function la llama ANTES de borrar la cuenta recién creada cuando la base falló.
-- Devuelve a pendiente la invitación que handle_new_user marcó como aceptada y deja constancia con el actor. No exige el
-- permiso (si el actor lo perdió entre pasos, igual hay que limpiar), pero solo actúa sobre una cuenta de hace minutos con
-- el correo esperado.
CREATE OR REPLACE FUNCTION public.admin_create_staff_rollback(p_actor uuid, p_user uuid, p_email text, p_meta jsonb DEFAULT '{}'::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_email   text;
  v_created timestamptz;
  v_reset   integer;
BEGIN
  SELECT u.email, u.created_at INTO v_email, v_created FROM auth.users u WHERE u.id = p_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF lower(coalesce(v_email, '')) <> lower(btrim(coalesce(p_email, '')))
     OR v_created IS NULL OR v_created < now() - interval '10 minutes' THEN
    RAISE EXCEPTION 'La cuenta no es la que se acaba de crear' USING ERRCODE = '22023';
  END IF;

  UPDATE public.staff_invitations SET accepted_at = NULL, accepted_user_id = NULL WHERE accepted_user_id = p_user;
  GET DIAGNOSTICS v_reset = ROW_COUNT;

  INSERT INTO public.audit_logs (user_id, user_role, action, table_name, record_id, old_data, new_data, metadata)
  SELECT p_actor, a.role, 'STAFF_CREATE_ROLLED_BACK', 'auth.users', p_user::text,
         jsonb_build_object('email', v_email), NULL,
         jsonb_strip_nulls(coalesce(p_meta, '{}'::jsonb) || jsonb_build_object(
           'actor_email', a.email, 'invitations_reset', v_reset, 'txid', txid_current()))
    FROM (SELECT 1) AS one LEFT JOIN private.actor_identity(p_actor) AS a ON true;
  RETURN v_reset;
END $function$;

-- 3) Baja: bitácora con el actor (la validación es admin_delete_user_precheck con el JWT de quien elimina) ----------------
CREATE OR REPLACE FUNCTION public.admin_delete_user_audit(p_actor uuid, p_event text, p_target uuid, p_info jsonb DEFAULT '{}'::jsonb,
                                                          p_request_id uuid DEFAULT NULL, p_meta jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_event IS NULL OR p_event NOT IN ('USER_DELETE_REQUESTED', 'USER_DELETE', 'USER_DELETE_FAILED') THEN
    RAISE EXCEPTION 'Evento de auditoria no valido: %', p_event USING ERRCODE = '22023';
  END IF;
  -- RN-CTA-08: igual que admin_delete_user_precheck (Master Dev o «Usuarios · Eliminar»)
  IF NOT private.actor_is_master(p_actor) AND NOT private.actor_can(p_actor, 'users', 'delete') THEN
    RAISE EXCEPTION 'Solo el Master Dev o RH pueden eliminar usuarios' USING ERRCODE = '42501';
  END IF;
  IF p_target IS NULL OR p_target = p_actor THEN
    RAISE EXCEPTION 'No puedes eliminar tu propia cuenta' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.audit_logs (user_id, user_role, action, table_name, record_id, old_data, new_data, metadata)
  SELECT p_actor, a.role, p_event, 'auth.users', p_target::text,
         jsonb_strip_nulls(jsonb_build_object('email', p_info ->> 'email', 'role_key', p_info ->> 'role')), NULL,
         jsonb_strip_nulls(coalesce(p_meta, '{}'::jsonb) || jsonb_build_object(
           'actor_email', a.email, 'target_email', p_info ->> 'email', 'request_id', p_request_id, 'txid', txid_current()))
    FROM (SELECT 1) AS one LEFT JOIN private.actor_identity(p_actor) AS a ON true;
END $function$;

-- 4) Solo service_role (en Supabase las funciones nuevas de public se conceden por defecto a anon y authenticated) --------
REVOKE ALL ON FUNCTION public.admin_create_staff_precheck(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_staff_finalize(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_staff_rollback(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_delete_user_audit(uuid, text, uuid, jsonb, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_staff_precheck(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_staff_finalize(uuid, uuid, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_staff_rollback(uuid, uuid, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_user_audit(uuid, text, uuid, jsonb, uuid, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Reversa: DROP FUNCTION public.admin_delete_user_audit(uuid, text, uuid, jsonb, uuid, jsonb),
--   public.admin_create_staff_rollback(uuid, uuid, text, jsonb),
--   public.admin_create_staff_finalize(uuid, uuid, text, text, jsonb), public.admin_create_staff_precheck(uuid, text, text, text),
--   private.actor_is_master(uuid), private.actor_can(uuid, text, text);
