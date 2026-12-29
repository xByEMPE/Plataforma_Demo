-- fn_02_alta_con_app_metadata_tardio.sql
-- Corrige el alta de personal en la NUBE (Edge Function admin-create-staff-user). Destino: Docker y Supabase de pruebas.
--
-- Hallazgo (29-dic, nube de pruebas, 4 intentos desde «Crear acceso»): Auth (GoTrue) inserta la fila de auth.users SIN
-- el app_metadata personalizado y lo guarda después. Así handle_new_user no ve app_metadata.role_key, toma la cuenta como
-- CLIENTE (user_profiles + rol client) y admin_create_staff_finalize falla con «No se pudo crear la ficha de personal con
-- su rol» (la función revierte y borra la cuenta). En Docker no pasaba porque el gateway inserta la fila ya con el rol.
--
-- Arreglo: finalize, que ya exige actor con permiso, rol válido y una cuenta recién creada con el correo esperado, ahora
-- convierte esa cuenta en personal si handle_new_user la dejó como cliente: borra el perfil de cliente (con su rol y sus
-- módulos, por los disparadores de siempre), crea la ficha en staff_members (nombre de user_metadata) y le pone el rol con
-- private.set_account_role. Lo demás de finalize no cambia.
-- Pruebas: docker/local-db/tests/100_fn_02_alta_con_app_metadata_tardio.sql

BEGIN;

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
  v_name           text;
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
  SELECT u.email, u.created_at, btrim(coalesce(u.raw_user_meta_data ->> 'full_name', ''))
    INTO v_email, v_created, v_name
    FROM auth.users u WHERE u.id = p_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF lower(coalesce(v_email, '')) <> lower(btrim(coalesce(p_email, '')))
     OR v_created IS NULL OR v_created < now() - interval '10 minutes' THEN
    RAISE EXCEPTION 'La cuenta no es la que se acaba de crear' USING ERRCODE = '22023';
  END IF;

  -- fn_02: Auth guarda app_metadata después del INSERT; si handle_new_user la tomó como cliente, se convierte en personal
  IF NOT EXISTS (SELECT 1 FROM public.staff_members sm WHERE sm.user_id = p_user) THEN
    DELETE FROM public.user_profiles WHERE id = p_user;
    INSERT INTO public.staff_members (user_id, email, full_name, invited_by)
    VALUES (p_user, v_email, nullif(v_name, ''), p_actor);
    PERFORM private.set_account_role(p_user, p_role_key);
  END IF;

  -- handle_new_user atrapa sus errores para no bloquear a Auth: aquí sí exigimos que el alta haya quedado completa.
  IF NOT EXISTS (SELECT 1 FROM public.staff_members sm WHERE sm.user_id = p_user)
     OR NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p_user AND ur.role_key = p_role_key)
     OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p_user AND ur.role_key <> p_role_key)
     OR EXISTS (SELECT 1 FROM public.user_profiles up WHERE up.id = p_user) THEN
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

REVOKE ALL ON FUNCTION public.admin_create_staff_finalize(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_staff_finalize(uuid, uuid, text, text, jsonb) TO service_role;

COMMIT;
