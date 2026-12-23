-- cal_05_revision_de_procesos.sql  (APLICADO en avances-norm-db 2026-12-22; reaplicado 2026-12-23 con las correcciones de la
-- revisión final; prueba 84 en verde)
-- Etapa 3, parte 1 de Calidad (spec docs/superpowers/specs/2026-12-22-revision-reparaciones-design.md; plan
-- docs/superpowers/plans/2026-12-22-revision-reparaciones.md, tarea 1): revisión en el portal de los procesos que manda la app de
-- campo, corrección de valores con rastro y liberación del daño. SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en
-- Supabase nube.
--
-- Por qué: la pantalla de revisión era una maqueta. Aprobar/rechazar, corregir y liberar se hacen con funciones que validan todo
-- de una vez (permiso, alcance, estado) para no dejar cambios a medias ni depender del orden de los guardas.
--
-- Revisor = quien tiene repair_reviews:approve (quality, coord_palas, planner_palas, ti_lead) Y ve el daño por
-- private.visible_damage_ids(). Las tres funciones son SECURITY DEFINER (dueño postgres): corren con current_user = postgres, así
-- que private.guard_process_run_review y private.guard_finalized_damage_children las dejan pasar (también sobre un daño ya
-- finalizado, que es justo el que se libera). Por eso cada función valida el permiso y el alcance por su cuenta.
--
-- 1) repair_damage_signoffs: signed_by uuid (→ auth.users, ON DELETE SET NULL) y signed_at timestamptz NOT NULL DEFAULT now(). Las
--    firmas que ya existían quedan con el now() de esta migración (no se sabe cuándo se firmaron).
--    1b) (corrección de la revisión) la firma 'calidad' ya no se escribe a mano: solo con release_repair_damage.
-- 6) (corrección de la revisión) process_runs ya no se escribe directo con approve: guard_process_run_review solo da poderes de
--    revisor fuera de authenticated y process_runs_insert/update quedan para el equipo del daño (la app).
-- 2) Tabla public.process_run_corrections: bitácora de valores corregidos por Calidad (valor anterior y nuevo, quién y cuándo).
--    RLS: SELECT con la misma regla que process_runs_select (miembro del equipo del daño o daño visible; nunca el cliente, per_11).
--    authenticated no inserta, cambia ni borra: solo la escribe public.correct_process_run_value. Auditada (audit_row_change).
-- 3) public.review_process_run(p_run, p_approve, p_comment DEFAULT NULL): solo ENVIADO_A_CALIDAD. Rechazar exige motivo de 10+
--    caracteres (sin espacios a los lados) y avisa al usuario del técnico (private.notify_user; si el técnico no tiene cuenta no
--    avisa y no falla). Al aprobar, quality_comment queda con el comentario opcional (o NULL): así no se arrastra el motivo de un
--    rechazo anterior que la app reenvió. quality_reviewed_by = el revisor si está en staff_members (la FK apunta ahí), si no NULL
--    (como el guarda de app_02). (corrección de la revisión final) Rechazar un proceso de un daño ya finalizado (la app puede
--    finalizar con procesos todavía enviados) lo devuelve a en_proceso en la misma transacción: si no, guard_finalized_damage_children
--    no deja al técnico reenviar y el daño se pierde de todas las listas. finalized_at/finalized_by los limpia
--    private.repair_damage_finalize y el cambio queda en audit_logs; el aviso al técnico lo dice. Un daño ya liberado
--    (private.repair_released) no se rechaza: «El daño ya está liberado».
-- 4) public.correct_process_run_value(p_run, p_key, p_value): solo ENVIADO_A_CALIDAD y solo una clave que ya existe en params.
--    p_value NULL (SQL) se guarda como JSON null. Si el valor no cambia no escribe nada. (corrección de la revisión final) Si la
--    clave está en repair_parameters, el valor (no null) debe ser del tipo de value_type: numeric → número («El valor debe ser
--    numérico»), integer → número entero («El valor debe ser un número entero»), text → texto («El valor debe ser texto»).
-- 5) public.release_repair_damage(p_damage): daño finalizado y no archivado («El daño está archivado»); todos sus procesos distintos
--    de NO_REALIZADO en APROBADO y al menos uno; sin firma calidad previa. Escribe la firma 'calidad' (legacy_signer_id =
--    auth.uid()::text, signed_by = auth.uid()).
--    Bloquea la fila del daño (FOR UPDATE): dos liberaciones simultáneas dan una firma y un «ya está liberado».
-- Errores: 42501 «Sin permiso para revisar este proceso» (revisar y corregir; también si el proceso no existe) y «Sin permiso para
-- liberar este daño»; P0001 para las reglas de estado y motivo (textos en la prueba 84).
-- Solo authenticated ejecuta las tres funciones. Idempotente: se puede volver a correr completa.
--
-- Pruebas: docker/local-db/tests/84_cal_05_revision_de_procesos.sql

BEGIN;

-- 1) Fecha y autor de la firma de liberación -----------------------------------------------------------------------------------
ALTER TABLE public.repair_damage_signoffs
  ADD COLUMN IF NOT EXISTS signed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS signed_at timestamptz NOT NULL DEFAULT now();

-- 1b) La firma 'calidad' (= liberado, la que ve el cliente) solo la escribe public.release_repair_damage. Antes la política
--     repair_damage_signoffs_admin_write (FOR ALL, per_06/per_07) dejaba a cualquier revisor insertar, cambiar o borrar firmas a
--     mano y así liberar un daño con procesos pendientes o rechazados (anti-meta del spec). Se rehace con el mismo nombre (per_06 y
--     per_07 la alteran por nombre) y sin 'calidad' en USING ni en WITH CHECK: un revisor sigue escribiendo a mano las otras firmas
--     del legado ('tecnico', 'cliente'; las del informe del proyecto 2), solo en daños que ve. TRUNCATE salta la RLS: se le quita
--     a authenticated (junto con REFERENCES y TRIGGER, que no usa).
--     OJO: volver a correr per_06 o per_07 después de cal_05 regresaría el USING sin la restricción; correr cal_05 otra vez.
DROP POLICY IF EXISTS repair_damage_signoffs_admin_write ON public.repair_damage_signoffs;
CREATE POLICY repair_damage_signoffs_admin_write ON public.repair_damage_signoffs FOR ALL TO authenticated
  USING ((SELECT private.has_permission('repair_reviews', 'approve')) AND signer_role <> 'calidad'
         AND damage_id IN (SELECT private.visible_damage_ids()))
  WITH CHECK ((SELECT private.has_permission('repair_reviews', 'approve')) AND signer_role <> 'calidad'
              AND damage_id IN (SELECT private.visible_damage_ids()));
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.repair_damage_signoffs FROM authenticated;

-- 2) Bitácora de correcciones ----------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.process_run_corrections (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id       uuid NOT NULL REFERENCES public.process_runs (id) ON DELETE CASCADE,
  param_key    text NOT NULL,
  old_value    jsonb,
  new_value    jsonb,
  corrected_by uuid NOT NULL,
  corrected_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS process_run_corrections_run_id_idx ON public.process_run_corrections (run_id);

ALTER TABLE public.process_run_corrections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS process_run_corrections_select ON public.process_run_corrections;
CREATE POLICY process_run_corrections_select ON public.process_run_corrections FOR SELECT TO authenticated
  USING (NOT (SELECT private.has_role('client'))
         AND EXISTS (SELECT 1 FROM public.process_runs r
                      WHERE r.id = run_id
                        AND (private.is_damage_member(r.damage_id) OR r.damage_id IN (SELECT private.visible_damage_ids()))));

REVOKE ALL ON public.process_run_corrections FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.process_run_corrections TO authenticated;

DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.process_run_corrections;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.process_run_corrections
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- 3) Aprobar o rechazar un proceso enviado -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.review_process_run(p_run uuid, p_approve boolean, p_comment text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_run public.process_runs%ROWTYPE;
  v_approve boolean := coalesce(p_approve, false);   -- NULL no aprueba: se trata como rechazo (y exige motivo)
  v_comment text := nullif(btrim(p_comment), '');
  v_user uuid;
  v_process text;
  v_project text;
  v_reopen boolean := false;
BEGIN
  SELECT * INTO v_run FROM public.process_runs WHERE id = p_run FOR UPDATE;
  IF NOT FOUND OR NOT (SELECT private.has_permission('repair_reviews', 'approve'))
     OR v_run.damage_id NOT IN (SELECT private.visible_damage_ids()) THEN
    RAISE EXCEPTION 'Sin permiso para revisar este proceso' USING ERRCODE = '42501';
  END IF;
  IF v_run.status <> 'ENVIADO_A_CALIDAD' THEN
    RAISE EXCEPTION 'El proceso no está enviado a Calidad' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_approve AND coalesce(char_length(v_comment), 0) < 10 THEN
    RAISE EXCEPTION 'El motivo del rechazo debe tener al menos 10 caracteres' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_approve THEN
    -- un rechazo sobre un daño finalizado lo devuelve a en_proceso (si no, el técnico no puede reenviar); uno liberado no se toca
    SELECT d.status = 'finalizado' INTO v_reopen FROM public.repair_damages d WHERE d.id = v_run.damage_id FOR UPDATE;
    IF v_reopen AND private.repair_released(v_run.damage_id) THEN
      RAISE EXCEPTION 'El daño ya está liberado' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.process_runs
     SET status = CASE WHEN v_approve THEN 'APROBADO' ELSE 'RECHAZADO' END,
         quality_comment = v_comment,
         -- la FK apunta a staff_members: un revisor que no es personal queda NULL (como el guarda de app_02)
         quality_reviewed_by = (SELECT s.user_id FROM public.staff_members s WHERE s.user_id = (SELECT auth.uid())),
         quality_reviewed_at = now(),
         updated_at = now()
   WHERE id = p_run;

  IF v_reopen THEN
    -- private.repair_damage_finalize limpia finalized_at/finalized_by; audit_row_change deja el rastro
    UPDATE public.repair_damages SET status = 'en_proceso', updated_at = now() WHERE id = v_run.damage_id;
  END IF;

  IF NOT v_approve THEN
    SELECT c.user_id INTO v_user FROM public.collaborators c WHERE c.id = v_run.collaborator_id;
    IF v_user IS NOT NULL THEN
      SELECT rp.name INTO v_process FROM public.repair_processes rp WHERE rp.id = v_run.process_id;
      SELECT p.code INTO v_project
        FROM public.repair_damages d JOIN public.projects_backoffice p ON p.id = d.project_id
       WHERE d.id = v_run.damage_id;
      PERFORM private.notify_user(v_user, 'sistema', 'Proceso rechazado por Calidad',
                                  concat_ws(' · ', v_process, v_project, v_comment,
                                            CASE WHEN v_reopen THEN 'El daño volvió a en proceso' END), NULL);
    END IF;
  END IF;
END $$;

ALTER FUNCTION public.review_process_run(uuid, boolean, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.review_process_run(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_process_run(uuid, boolean, text) TO authenticated;

-- 4) Corregir un valor capturado, con rastro -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.correct_process_run_value(p_run uuid, p_key text, p_value jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_run public.process_runs%ROWTYPE;
  v_new jsonb := coalesce(p_value, 'null'::jsonb);
  v_type text;
BEGIN
  SELECT * INTO v_run FROM public.process_runs WHERE id = p_run FOR UPDATE;
  IF NOT FOUND OR NOT (SELECT private.has_permission('repair_reviews', 'approve'))
     OR v_run.damage_id NOT IN (SELECT private.visible_damage_ids()) THEN
    RAISE EXCEPTION 'Sin permiso para revisar este proceso' USING ERRCODE = '42501';
  END IF;
  IF v_run.status <> 'ENVIADO_A_CALIDAD' THEN
    RAISE EXCEPTION 'El proceso no está enviado a Calidad' USING ERRCODE = 'P0001';
  END IF;
  IF p_key IS NULL OR NOT (v_run.params ? p_key) THEN
    RAISE EXCEPTION 'El valor no existe en el proceso' USING ERRCODE = 'P0001';
  END IF;
  -- el tipo del catálogo manda (claves fuera de repair_parameters, y el JSON null, pasan sin revisar)
  SELECT p.value_type INTO v_type FROM public.repair_parameters p WHERE p.parameter_code = p_key;
  IF jsonb_typeof(v_new) <> 'null' THEN
    IF v_type IN ('numeric', 'integer') AND jsonb_typeof(v_new) <> 'number' THEN
      RAISE EXCEPTION 'El valor debe ser numérico' USING ERRCODE = 'P0001';
    END IF;
    IF v_type = 'integer' AND (v_new #>> '{}')::numeric <> trunc((v_new #>> '{}')::numeric) THEN
      RAISE EXCEPTION 'El valor debe ser un número entero' USING ERRCODE = 'P0001';
    END IF;
    IF v_type = 'text' AND jsonb_typeof(v_new) <> 'string' THEN
      RAISE EXCEPTION 'El valor debe ser texto' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF v_run.params -> p_key = v_new THEN
    RETURN;
  END IF;

  INSERT INTO public.process_run_corrections (run_id, param_key, old_value, new_value, corrected_by)
  VALUES (p_run, p_key, v_run.params -> p_key, v_new, (SELECT auth.uid()));

  UPDATE public.process_runs
     SET params = jsonb_set(params, ARRAY[p_key], v_new),
         updated_at = now()
   WHERE id = p_run;
END $$;

ALTER FUNCTION public.correct_process_run_value(uuid, text, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.correct_process_run_value(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_process_run_value(uuid, text, jsonb) TO authenticated;

-- 5) Liberar el daño (firma calidad) ----------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.release_repair_damage(p_damage uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_status text;
  v_archived boolean;
BEGIN
  SELECT d.status, d.is_archived INTO v_status, v_archived FROM public.repair_damages d WHERE d.id = p_damage FOR UPDATE;
  IF NOT FOUND OR NOT (SELECT private.has_permission('repair_reviews', 'approve'))
     OR p_damage NOT IN (SELECT private.visible_damage_ids()) THEN
    RAISE EXCEPTION 'Sin permiso para liberar este daño' USING ERRCODE = '42501';
  END IF;
  IF v_archived THEN
    RAISE EXCEPTION 'El daño está archivado' USING ERRCODE = 'P0001';
  END IF;
  IF v_status <> 'finalizado' THEN
    RAISE EXCEPTION 'El daño no está finalizado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.process_runs r
              WHERE r.damage_id = p_damage AND r.status NOT IN ('APROBADO', 'NO_REALIZADO'))
     OR NOT EXISTS (SELECT 1 FROM public.process_runs r WHERE r.damage_id = p_damage AND r.status = 'APROBADO') THEN
    RAISE EXCEPTION 'El daño tiene procesos sin aprobar' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.repair_damage_signoffs s WHERE s.damage_id = p_damage AND s.signer_role = 'calidad') THEN
    RAISE EXCEPTION 'El daño ya está liberado' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.repair_damage_signoffs (damage_id, signer_role, legacy_signer_id, signed_by)
  VALUES (p_damage, 'calidad', (SELECT auth.uid())::text, (SELECT auth.uid()));
END $$;

ALTER FUNCTION public.release_repair_damage(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.release_repair_damage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_repair_damage(uuid) TO authenticated;

-- 6) Sin atajos: la revisión solo pasa por las funciones de arriba ------------------------------------------------------------------
--    Antes (app_02/per_06) quien tenía repair_reviews:approve escribía process_runs directo (PATCH /process_runs): aprobaba un
--    BORRADOR o un RECHAZADO, rechazaba sin motivo ni aviso, cambiaba params de un APROBADO sin bitácora o insertaba procesos ya
--    APROBADO, y luego release_repair_damage aceptaba el daño. Ahora:
--    - guard_process_run_review: los poderes de revisor (APROBADO/RECHAZADO y los campos quality_*) solo los tiene quien NO es
--      authenticated: el dueño de las funciones SECURITY DEFINER (postgres) o un rol de servicio. Toda cuenta del portal o de la app,
--      tenga o no approve, sigue las reglas de la app (un APROBADO ya no se toca; no aprueba ni rechaza; quality_* se conservan).
--      La rama de la app queda exactamente como estaba.
--    - process_runs_insert / process_runs_update: solo el equipo del daño (la app). Se quita la rama de approve: un revisor que no
--      está en el equipo no escribe la tabla (ni BORRADOR); revisa y corrige con review_process_run / correct_process_run_value.
--      Se eligió quitarla de la política (además del guarda) porque con solo el guarda un revisor fuera del equipo seguiría pudiendo
--      cambiar params de un ENVIADO o RECHAZADO sin bitácora, o devolverlo a BORRADOR.
--    OJO: volver a correr app_02 o per_06 después de cal_05 regresaría la rama de approve; correr cal_05 otra vez.
CREATE OR REPLACE FUNCTION private.guard_process_run_review()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
DECLARE
  -- cal_05: solo las funciones de revisión (dueño postgres) o un rol de servicio; ninguna cuenta authenticated, aunque tenga approve
  v_reviewer boolean := current_user <> 'authenticated';
BEGIN
  IF NOT v_reviewer THEN
    IF TG_OP = 'UPDATE' AND OLD.status = 'APROBADO' THEN
      RAISE EXCEPTION 'El proceso ya está aprobado por Calidad' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IN ('APROBADO', 'RECHAZADO') AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
      RAISE EXCEPTION 'Solo Calidad aprueba o rechaza un proceso' USING ERRCODE = '42501';
    END IF;
    -- los campos de Calidad no los cambia la app: se conservan aunque los reenvíe
    IF TG_OP = 'UPDATE' THEN
      NEW.quality_reviewed_by := OLD.quality_reviewed_by;
      NEW.quality_reviewed_at := OLD.quality_reviewed_at;
      NEW.quality_comment := OLD.quality_comment;
    ELSE
      NEW.quality_reviewed_by := NULL;
      NEW.quality_reviewed_at := NULL;
      NEW.quality_comment := NULL;
    END IF;
  ELSIF NEW.status IN ('APROBADO', 'RECHAZADO') AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    NEW.quality_reviewed_by := coalesce(NEW.quality_reviewed_by,
                                        (SELECT s.user_id FROM public.staff_members s WHERE s.user_id = (SELECT auth.uid())));
    NEW.quality_reviewed_at := coalesce(NEW.quality_reviewed_at, now());
  END IF;
  RETURN NEW;
END $$;

ALTER POLICY process_runs_insert ON public.process_runs
  WITH CHECK (private.is_damage_member(damage_id));
ALTER POLICY process_runs_update ON public.process_runs
  USING (private.is_damage_member(damage_id))
  WITH CHECK (private.is_damage_member(damage_id));

-- Seguros ----------------------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT prosrc NOT LIKE '%has_permission%' AND prosrc LIKE '%current_user <> ''authenticated''%'
            FROM pg_proc WHERE oid = 'private.guard_process_run_review()'::regprocedure),
         'cal_05: guard_process_run_review todavía da poderes de revisor a una cuenta authenticated';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'process_runs' AND cmd <> 'SELECT'
                        AND (coalesce(qual, '') LIKE '%repair_reviews%' OR coalesce(with_check, '') LIKE '%repair_reviews%')),
         'cal_05: una política de escritura de process_runs todavía deja escribir a quien tiene approve';
  ASSERT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'process_runs'
                    AND policyname = 'process_runs_select' AND qual LIKE '%has_role(''client''::text)%'),
         'cal_05: process_runs_select ya no excluye al cliente (per_11); revisar la política de process_run_corrections';
  ASSERT NOT has_table_privilege('authenticated', 'public.process_run_corrections', 'INSERT')
     AND NOT has_table_privilege('authenticated', 'public.process_run_corrections', 'UPDATE')
     AND NOT has_table_privilege('authenticated', 'public.process_run_corrections', 'DELETE'),
         'cal_05: authenticated no debe escribir process_run_corrections (solo la función)';
  ASSERT NOT has_function_privilege('anon', 'public.review_process_run(uuid, boolean, text)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.correct_process_run_value(uuid, text, jsonb)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.release_repair_damage(uuid)', 'EXECUTE'),
         'cal_05: anon ejecuta alguna función de revisión';
  ASSERT (SELECT qual LIKE '%signer_role <> ''calidad''::text%' AND with_check LIKE '%signer_role <> ''calidad''::text%'
            FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damage_signoffs'
             AND policyname = 'repair_damage_signoffs_admin_write'),
         'cal_05: repair_damage_signoffs_admin_write deja escribir la firma calidad a mano';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_damage_signoffs'
                        AND cmd <> 'SELECT' AND policyname <> 'repair_damage_signoffs_admin_write'),
         'cal_05: otra política de escritura en repair_damage_signoffs';
  ASSERT NOT has_table_privilege('authenticated', 'public.repair_damage_signoffs', 'TRUNCATE'),
         'cal_05: authenticated puede vaciar repair_damage_signoffs (TRUNCATE salta la RLS)';
END $$;

COMMIT;

-- Reversa (solo Docker): DROP FUNCTION public.release_repair_damage(uuid); DROP FUNCTION public.correct_process_run_value(uuid, text, jsonb);
-- DROP FUNCTION public.review_process_run(uuid, boolean, text); DROP TABLE public.process_run_corrections;
-- ALTER TABLE public.repair_damage_signoffs DROP COLUMN signed_at, DROP COLUMN signed_by;
-- ALTER POLICY repair_damage_signoffs_admin_write ON public.repair_damage_signoffs
--   USING ((SELECT private.has_permission('repair_reviews', 'approve')) AND damage_id IN (SELECT private.visible_damage_ids()))
--   WITH CHECK ((SELECT private.has_permission('repair_reviews', 'approve')));   -- la de per_07
-- GRANT TRUNCATE, REFERENCES, TRIGGER ON public.repair_damage_signoffs TO authenticated;   -- (no recomendado)
-- Para 6): volver a correr la sección de private.guard_process_run_review de app_02 (v_reviewer := current_user <> 'authenticated'
-- OR has_permission('repair_reviews', 'approve')) y las ALTER POLICY process_runs_insert / process_runs_update de per_06.
-- Antes de revertir en la base, revertir también el front de revisión (T2/T3 de la etapa 3), que llama a estas funciones.
