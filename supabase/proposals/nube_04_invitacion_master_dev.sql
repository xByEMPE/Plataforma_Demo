-- nube_04_invitacion_master_dev.sql
-- Solo Supabase de pruebas (tddtfhmkjlpbcqtahcgf), después de la migración y la limpieza (que dejó 0 cuentas). En Docker no.
-- Decisión del usuario (29-dic): arrancar la nube con la cuenta del Master Dev.
--
-- Sin cuentas nadie puede usar el alta (Edge Function admin-create-staff-user), y el guardia de invitaciones no deja invitar
-- ti_lead ni el correo del Master (correcto para el portal). Por eso esta invitación se escribe con el guardia apagado SOLO
-- durante este INSERT, dentro de la transacción. Luego el usuario crea la cuenta en Authentication → Add user (con
-- «Auto Confirm User») y handle_new_user la toma: ficha en staff_members + rol ti_lead; actor_is_master la reconoce por
-- el correo. Ensayado el 29-dic sobre la copia de la nube (ensayo3): ficha, rol ti_lead, invitación aceptada, 0 perfiles de
-- cliente, is_master_dev() y has_permission('users','create') verdaderos.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) THEN
    RAISE EXCEPTION 'nube_04: ya hay cuentas; el Master se da de alta por el portal';
  END IF;
END $$;
ALTER TABLE public.staff_invitations DISABLE TRIGGER staff_invitations_guard;
INSERT INTO public.staff_invitations (email, full_name, role_key, invited_by)
VALUES ('enrique.hernandez@bo.vindgroup.com.mx', 'Enrique Hernández', 'ti_lead', NULL);
ALTER TABLE public.staff_invitations ENABLE TRIGGER staff_invitations_guard;
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.staff_invitations WHERE accepted_at IS NULL) = 1, 'nube_04: no quedó una sola invitación';
  ASSERT (SELECT tgenabled FROM pg_trigger WHERE tgname = 'staff_invitations_guard') = 'O', 'nube_04: el guardia quedó apagado';
END $$;
COMMIT;
