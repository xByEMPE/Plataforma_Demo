-- Registros HSE de la app de campo (Task 2: detalles y privacidad de salud). Diseño: docs/superpowers/specs/2026-12-16-registros-hse-design.md
-- (§5.1, §5.4-§5.6, §6.2 hse_submission_photos, §6.3, §6.4).
-- 1) Tablas de detalle de las entregas (migración 20261217100000_hse_records.sql): fotos, respuestas de listas de verificación,
--    signos vitales, plática y asistentes, cabecera, vehículo, extintor, cuerda y reemplazo de EPP.
--    1:1 con la entrega (submission_id es la PK): hse_safety_talks, hse_anchor_installations, hse_vehicle_inspections,
--    hse_extinguisher_inspections, hse_rope_inspections. El resto es N:1 con su propio id (lo manda el teléfono, sin default).
-- 2) Validaciones en la base: state y choice de la respuesta contra answer_kind y options de la pregunta; out_of_range y límites
--    de sanidad de los signos vitales; motivo OTRO del reemplazo exige reason_other.
-- 3) RLS: los detalles siguen a la entrega (lee admin o quien escribe en el proyecto; inserta quien puede escribir la entrega;
--    edita y anula solo HSE, private.hse_is_hse_staff de la migración anterior).
--    Los signos vitales son datos personales sensibles (§5.6): solo los leen HSE (private.hse_staff) y RH
--    (private.can_access_registry('rh')); los corrige y anula HSE. Quien los registra los inserta pero no los vuelve a leer.
-- 4) Anulación de renglones de detalle N:1 (voided, voided_at, voided_by; los sella el trigger hse_detail_void_stamp).
-- No hay DELETE para authenticated. Requiere private.is_admin / private.can_write_project / private.can_access_registry y las
-- funciones de la migración anterior (private.hse_can_write_submission, private.hse_is_hse_staff). Idempotente.
-- private.is_staff() NO se usa: en esta base incluye al rol technician.
SET LOCAL search_path = public;

-- ============================== 1) Tablas ==============================
-- Fotos de la entrega. photo_id apunta a photos.id de la app (sin FK en esta base).
CREATE TABLE IF NOT EXISTS public.hse_submission_photos (
  id uuid PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES public.hse_submissions(id),
  photo_id uuid NOT NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hse_submission_photos_submission_photo_key UNIQUE (submission_id, photo_id));
COMMENT ON TABLE public.hse_submission_photos IS 'Fotos de una entrega HSE (opcionales; obligatorias en Reemplazo EPP).';
COMMENT ON COLUMN public.hse_submission_photos.photo_id IS 'photos.id de la app (tabla del lado de la app, sin FK en esta base). Storage: field-photos/{project_id}/hse/{submission_id}/{photo_id}.jpg';

-- Respuestas de listas de verificación: un renglón por pregunta contestada.
CREATE TABLE IF NOT EXISTS public.hse_checklist_answers (
  id uuid PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES public.hse_submissions(id),
  item_id uuid NOT NULL REFERENCES public.hse_checklist_items(id),
  state text,
  choice text[],
  text_value text,
  quantity numeric,
  expiry_date date,
  validity_date date,
  serial_number text,
  delivery_date date,
  manufacture_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hse_checklist_answers_state_valid CHECK (state IS NULL OR state IN ('OK', 'NO_OK', 'NA', 'B', 'V', 'R', 'D')),
  CONSTRAINT hse_checklist_answers_submission_item_key UNIQUE (submission_id, item_id));
CREATE INDEX IF NOT EXISTS hse_checklist_answers_item_idx ON public.hse_checklist_answers (item_id);
COMMENT ON TABLE public.hse_checklist_answers IS 'Respuestas de las listas de verificación HSE. El trigger hse_checklist_answers_state valida state contra answer_kind de la pregunta.';
COMMENT ON COLUMN public.hse_checklist_answers.state IS 'OK, NO_OK, NA (OK_NOK_NA); B, V, R, D, NA (BVRD_NA, cuerda); OK, NO_OK (OK_NOK); NULL en CHOICE, MULTI y TEXT';
COMMENT ON COLUMN public.hse_checklist_answers.validity_date IS 'Vigencia (documentos del vehículo); expiry_date es la caducidad (botiquín)';

-- Signos vitales: un renglón por persona evaluada. DATOS PERSONALES SENSIBLES (LFPDPPP): ver políticas de salud abajo.
CREATE TABLE IF NOT EXISTS public.hse_vital_signs (
  id uuid PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES public.hse_submissions(id),
  collaborator_id uuid REFERENCES public.collaborators(id),
  person_name text NOT NULL,
  company text,
  age smallint CHECK (age IS NULL OR age BETWEEN 0 AND 120),
  systolic smallint,
  diastolic smallint,
  heart_rate smallint,
  temperature_c numeric(4,1),
  spo2 smallint,
  out_of_range boolean NOT NULL DEFAULT false,
  signature_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS hse_vital_signs_submission_idx ON public.hse_vital_signs (submission_id);
COMMENT ON TABLE public.hse_vital_signs IS 'Signos vitales por persona evaluada. Datos sensibles: SELECT solo para private.hse_can_read_health() (HSE y RH); UPDATE y anulación solo HSE. El técnico que registra puede insertar pero no leer; reenvía con INSERT simple (no ON CONFLICT: exigiría SELECT), el trigger hse_vital_signs_resend ignora ids ya enviados.';
COMMENT ON COLUMN public.hse_vital_signs.collaborator_id IS 'NULL si la persona es externa';
COMMENT ON COLUMN public.hse_vital_signs.out_of_range IS 'Lo calcula el trigger hse_vital_signs_range: T/A 90/60 a 130/90, FC 60 a 90, temperatura 35.5 a 37.5, SpO2 >= 90 (límites inclusivos)';
-- Límites de sanidad (valores físicamente imposibles = error de captura). Cada dato es opcional.
ALTER TABLE public.hse_vital_signs DROP CONSTRAINT IF EXISTS hse_vital_signs_sanity;
ALTER TABLE public.hse_vital_signs ADD CONSTRAINT hse_vital_signs_sanity CHECK (
      (systolic IS NULL OR systolic BETWEEN 40 AND 300)
  AND (diastolic IS NULL OR diastolic BETWEEN 20 AND 200)
  AND (heart_rate IS NULL OR heart_rate BETWEEN 20 AND 250)
  AND (temperature_c IS NULL OR temperature_c BETWEEN 30 AND 45)
  AND (spo2 IS NULL OR spo2 BETWEEN 0 AND 100));
COMMENT ON COLUMN public.hse_vital_signs.signature_path IS 'Firma de la persona evaluada. Storage: signatures/{project_id}/hse/{submission_id}/{id}.png';

CREATE TABLE IF NOT EXISTS public.hse_safety_talks (
  submission_id uuid PRIMARY KEY REFERENCES public.hse_submissions(id),
  instructor_name text NOT NULL,
  topic text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('DIFUSION', 'CAMPANA', 'ATENCION_NC', 'RUTINA')),
  work_center text,
  duration_min integer CHECK (duration_min IS NULL OR duration_min >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
COMMENT ON TABLE public.hse_safety_talks IS 'Plática de seguridad (1:1 con la entrega). La firma del instructor es hse_submissions.signature_path.';

CREATE TABLE IF NOT EXISTS public.hse_safety_talk_attendees (
  id uuid PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES public.hse_submissions(id),
  collaborator_id uuid REFERENCES public.collaborators(id),
  full_name text NOT NULL,
  position text,
  company text,
  signature_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS hse_safety_talk_attendees_submission_idx ON public.hse_safety_talk_attendees (submission_id);
COMMENT ON TABLE public.hse_safety_talk_attendees IS 'Asistentes de la plática; cada uno firma su renglón en el teléfono de quien registra.';
COMMENT ON COLUMN public.hse_safety_talk_attendees.collaborator_id IS 'NULL si el asistente es externo';
COMMENT ON COLUMN public.hse_safety_talk_attendees.signature_path IS 'Storage: signatures/{project_id}/hse/{submission_id}/{id}.png';

CREATE TABLE IF NOT EXISTS public.hse_anchor_installations (
  submission_id uuid PRIMARY KEY REFERENCES public.hse_submissions(id),
  client text,
  project_activity text,
  turbine_height_m numeric(6,1) CHECK (turbine_height_m IS NULL OR turbine_height_m >= 0),
  vertical_technician_id uuid REFERENCES public.collaborators(id),
  rope_model text,
  rope_serial text,
  rope_year smallint,
  carabiner_model text,
  carabiner_serial text,
  carabiner_year smallint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
COMMENT ON TABLE public.hse_anchor_installations IS 'Cabecera (instalación de anclaje) por torre, 1:1 con la entrega. Las 15 verificaciones van en hse_checklist_answers.';

CREATE TABLE IF NOT EXISTS public.hse_vehicle_inspections (
  submission_id uuid PRIMARY KEY REFERENCES public.hse_submissions(id),
  vehicle_id uuid REFERENCES public.vehicles(id),
  brand_model_year text,
  plates text,
  odometer_km integer CHECK (odometer_km IS NULL OR odometer_km >= 0),
  fuel_level text CHECK (fuel_level IS NULL OR fuel_level IN ('E', '1/4', '1/2', '3/4', 'F')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
COMMENT ON TABLE public.hse_vehicle_inspections IS 'Inspección de vehículo, 1:1 con la entrega. Documentos y puntos van en hse_checklist_answers.';

CREATE TABLE IF NOT EXISTS public.hse_extinguisher_inspections (
  submission_id uuid PRIMARY KEY REFERENCES public.hse_submissions(id),
  extinguisher_code text,
  area text,
  capacity text,
  agent text,
  current_service date,
  next_service date,
  hydro_last date,
  hydro_next date,
  anomalies text,
  corrective_actions text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
COMMENT ON TABLE public.hse_extinguisher_inspections IS 'Inspección de extintor, 1:1 con la entrega. Las 8 casillas van en hse_checklist_answers.';

CREATE TABLE IF NOT EXISTS public.hse_rope_inspections (
  submission_id uuid PRIMARY KEY REFERENCES public.hse_submissions(id),
  model text,
  serial_number text,
  manufacture_year smallint,
  purchase_date date,
  first_use_date date,
  manufacturer text,
  next_review_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
COMMENT ON TABLE public.hse_rope_inspections IS 'Inspección de cuerda, 1:1 con la entrega. Los puntos B/V/R/D van en hse_checklist_answers.';

CREATE TABLE IF NOT EXISTS public.hse_ppe_replacement_items (
  id uuid PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES public.hse_submissions(id),
  equipment text NOT NULL,
  size text,
  reason text NOT NULL CHECK (reason IN ('DESGASTE', 'DANO_ACCIDENTAL', 'PERDIDA', 'DEFECTO_FABRICA', 'FIN_VIDA_UTIL', 'CAMBIO_TALLA', 'OTRO')),
  reason_other text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS hse_ppe_replacement_items_submission_idx ON public.hse_ppe_replacement_items (submission_id);
COMMENT ON TABLE public.hse_ppe_replacement_items IS 'Equipos solicitados en un Reemplazo de EPP (uno o varios por entrega).';
COMMENT ON COLUMN public.hse_ppe_replacement_items.reason_other IS 'Obligatorio (no vacío) cuando reason = OTRO';
ALTER TABLE public.hse_ppe_replacement_items DROP CONSTRAINT IF EXISTS hse_ppe_replacement_items_other_needs_text;
ALTER TABLE public.hse_ppe_replacement_items ADD CONSTRAINT hse_ppe_replacement_items_other_needs_text
  CHECK (reason <> 'OTRO' OR nullif(btrim(reason_other), '') IS NOT NULL);

-- Anulación de los renglones N:1 (no se borran). Columnas por ALTER ... IF NOT EXISTS para que también se agreguen sobre una base
-- donde las tablas ya existían; el trigger private.hse_detail_void_stamp (abajo) sella quién y cuándo.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hse_submission_photos', 'hse_checklist_answers', 'hse_vital_signs', 'hse_safety_talk_attendees',
                           'hse_ppe_replacement_items'] LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS voided boolean NOT NULL DEFAULT false, '
                   'ADD COLUMN IF NOT EXISTS voided_at timestamptz, ADD COLUMN IF NOT EXISTS voided_by uuid', t);
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_void_needs_timestamp');
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (NOT voided OR voided_at IS NOT NULL)', t, t || '_void_needs_timestamp');
  END LOOP;
END $$;

COMMENT ON COLUMN public.hse_submissions.signature_path IS 'Firma de quien llena la entrega. Storage: signatures/{project_id}/hse/{submission_id}.png';

-- ============================== 2) Validaciones ==============================
-- state y choice contra answer_kind y options de la pregunta. SECURITY DEFINER para no depender del RLS del catálogo. Error: 23514.
-- CHOICE: exactamente una opción de options; MULTI: cero o más opciones, todas de options (si una opción es literalmente "Otro",
-- el texto va en text_value); en los demás tipos choice va NULL.
CREATE OR REPLACE FUNCTION private.hse_checklist_answer_state() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_kind text;
  v_options jsonb;
  v_allowed text[];
  v_item_template uuid;
  v_ok boolean;
BEGIN
  SELECT answer_kind, options, template_id INTO v_kind, v_options, v_item_template FROM public.hse_checklist_items WHERE id = NEW.item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hse_checklist_answers: la pregunta % no existe', NEW.item_id USING ERRCODE = '23503';
  END IF;
  -- La pregunta debe ser del mismo formato que la entrega.
  IF NOT EXISTS (SELECT 1 FROM public.hse_submissions WHERE id = NEW.submission_id AND template_id = v_item_template) THEN
    RAISE EXCEPTION 'hse_checklist_answers: la pregunta % no pertenece a la plantilla de la entrega %', NEW.item_id, NEW.submission_id
      USING ERRCODE = '23514';
  END IF;
  v_ok := CASE v_kind
    WHEN 'OK_NOK_NA' THEN NEW.state IN ('OK', 'NO_OK', 'NA')
    WHEN 'BVRD_NA'   THEN NEW.state IN ('B', 'V', 'R', 'D', 'NA')
    WHEN 'OK_NOK'    THEN NEW.state IN ('OK', 'NO_OK')
    ELSE NEW.state IS NULL
  END;
  IF NOT coalesce(v_ok, false) THEN
    RAISE EXCEPTION 'hse_checklist_answers: state % no es válido para una pregunta %', coalesce(NEW.state, 'NULL'), v_kind
      USING ERRCODE = '23514';
  END IF;
  v_allowed := CASE WHEN jsonb_typeof(v_options) = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(v_options)) ELSE '{}'::text[] END;
  v_ok := CASE v_kind
    WHEN 'CHOICE' THEN cardinality(NEW.choice) = 1 AND NEW.choice <@ v_allowed
    WHEN 'MULTI'  THEN NEW.choice IS NULL OR NEW.choice <@ v_allowed
    ELSE NEW.choice IS NULL
  END;
  IF NOT coalesce(v_ok, false) THEN
    RAISE EXCEPTION 'hse_checklist_answers: choice % no es válido para una pregunta % con opciones %', coalesce(NEW.choice::text, 'NULL'), v_kind,
      coalesce(v_options::text, 'NULL') USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.hse_checklist_answer_state() FROM PUBLIC;

DROP TRIGGER IF EXISTS hse_checklist_answers_state ON public.hse_checklist_answers;
CREATE TRIGGER hse_checklist_answers_state BEFORE INSERT OR UPDATE ON public.hse_checklist_answers
  FOR EACH ROW EXECUTE FUNCTION private.hse_checklist_answer_state();

-- out_of_range de los signos vitales (rangos del formato, límites inclusivos). Un dato ausente no marca fuera de rango.
CREATE OR REPLACE FUNCTION private.hse_vital_signs_range() RETURNS trigger
  LANGUAGE plpgsql SET search_path TO ''
AS $$
BEGIN
  NEW.out_of_range :=
       coalesce(NEW.systolic NOT BETWEEN 90 AND 130, false)
    OR coalesce(NEW.diastolic NOT BETWEEN 60 AND 90, false)
    OR coalesce(NEW.heart_rate NOT BETWEEN 60 AND 90, false)
    OR coalesce(NEW.temperature_c NOT BETWEEN 35.5 AND 37.5, false)
    OR coalesce(NEW.spo2 < 90, false);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hse_vital_signs_range ON public.hse_vital_signs;
CREATE TRIGGER hse_vital_signs_range BEFORE INSERT OR UPDATE ON public.hse_vital_signs
  FOR EACH ROW EXECUTE FUNCTION private.hse_vital_signs_range();

-- Reenvío idempotente de signos vitales con un INSERT simple. INSERT ... ON CONFLICT (incluso DO NOTHING) hace que PostgreSQL exija
-- además la política SELECT sobre la fila, y el técnico no puede leer signos vitales (42501). Por eso, si el id ya existe, el trigger
-- descarta el renglón en silencio (RETURN NULL: sin error, sin fila, sin auditoría) y la app reenvía con un INSERT común.
-- Solo se descarta si el id ya existe con ESA misma entrega y quien llama puede escribirla (RETURN NULL se salta el RLS y las FK,
-- así que sin esa condición cualquiera podría sondear ids y un insert no autorizado se tragaría sin error). En cualquier otro caso
-- RETURN NEW: el RLS (42501) o la PK (23505) responden como siempre.
CREATE OR REPLACE FUNCTION private.hse_vital_signs_resend() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.hse_vital_signs WHERE id = NEW.id AND submission_id = NEW.submission_id)
     AND private.hse_can_write_submission(NEW.submission_id) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.hse_vital_signs_resend() FROM PUBLIC;

DROP TRIGGER IF EXISTS hse_vital_signs_resend ON public.hse_vital_signs;
CREATE TRIGGER hse_vital_signs_resend BEFORE INSERT ON public.hse_vital_signs
  FOR EACH ROW EXECUTE FUNCTION private.hse_vital_signs_resend();

-- Anulación de renglones de detalle (UPDATE solo HSE por RLS; postgres/service_role también): deja quién y cuándo.
CREATE OR REPLACE FUNCTION private.hse_detail_void_stamp() RETURNS trigger
  LANGUAGE plpgsql SET search_path TO ''
AS $$
BEGIN
  IF NEW.voided AND (TG_OP = 'INSERT' OR NOT OLD.voided) THEN
    NEW.voided_by := coalesce(auth.uid(), NEW.voided_by);
    NEW.voided_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.hse_detail_void_stamp() FROM PUBLIC;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hse_submission_photos', 'hse_checklist_answers', 'hse_vital_signs', 'hse_safety_talk_attendees',
                           'hse_ppe_replacement_items'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS hse_detail_void_stamp ON public.%I', t);
    EXECUTE format('CREATE TRIGGER hse_detail_void_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.hse_detail_void_stamp()', t);
  END LOOP;
END $$;

-- ============================== 3) Funciones de acceso ==============================
-- Lectura de los detalles: admin, o quien puede escribir en el proyecto de la entrega (la entrega puede estar anulada).
-- private.can_write_project ya incluye a management/dev.
CREATE OR REPLACE FUNCTION private.hse_can_read_submission(p_submission_id uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT private.is_admin()
      OR EXISTS (SELECT 1 FROM public.hse_submissions s
                 WHERE s.id = p_submission_id AND private.can_write_project(s.project_id));
$$;
REVOKE ALL ON FUNCTION private.hse_can_read_submission(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.hse_can_read_submission(uuid) TO authenticated, service_role;

-- ¿Puede quien llama leer datos de salud? RH (subrol hr y dev, por private.can_access_registry('rh')) o HSE
-- (private.hse_is_hse_staff: dev o la lista private.hse_staff de la migración anterior).
CREATE OR REPLACE FUNCTION private.hse_can_read_health() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT private.can_access_registry('rh') OR private.hse_is_hse_staff();
$$;
REVOKE ALL ON FUNCTION private.hse_can_read_health() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.hse_can_read_health() TO authenticated, service_role;
COMMENT ON FUNCTION private.hse_can_read_health() IS 'RH (private.can_access_registry(''rh'')) o HSE (private.hse_is_hse_staff). Decisión del usuario: solo ellos ven signos vitales.';

-- ============================== 4) RLS y permisos ==============================
ALTER TABLE public.hse_submission_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_checklist_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_vital_signs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_safety_talks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_safety_talk_attendees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_anchor_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_vehicle_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_extinguisher_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_rope_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_ppe_replacement_items ENABLE ROW LEVEL SECURITY;

-- Detalles que no son de salud: SELECT admin o quien escribe en el proyecto; INSERT con hse_can_write_submission; UPDATE (y anular) solo HSE.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hse_submission_photos', 'hse_checklist_answers', 'hse_safety_talks', 'hse_safety_talk_attendees',
                           'hse_anchor_installations', 'hse_vehicle_inspections', 'hse_extinguisher_inspections',
                           'hse_rope_inspections', 'hse_ppe_replacement_items'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT private.hse_can_read_submission(submission_id)))',
                   t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK ((SELECT private.hse_can_write_submission(submission_id)))',
                   t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING ((SELECT private.hse_is_hse_staff())) WITH CHECK ((SELECT private.hse_is_hse_staff()))',
                   t || '_update', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Signos vitales: el técnico inserta (la app sube los renglones una vez y reenvía con un INSERT simple);
-- solo HSE y RH leen; corrige y anula HSE (como el resto de los detalles). Sin cláusula de creador: quien los registra no los vuelve a leer.
-- ATENCIÓN: ON CONFLICT (aun DO NOTHING) da 42501 al técnico, porque exige SELECT; el reenvío es un INSERT simple (trigger hse_vital_signs_resend).
DROP POLICY IF EXISTS hse_vital_signs_select ON public.hse_vital_signs;
CREATE POLICY hse_vital_signs_select ON public.hse_vital_signs FOR SELECT TO authenticated
  USING ((SELECT private.hse_can_read_health()));
DROP POLICY IF EXISTS hse_vital_signs_insert ON public.hse_vital_signs;
CREATE POLICY hse_vital_signs_insert ON public.hse_vital_signs FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.hse_can_write_submission(submission_id)));
DROP POLICY IF EXISTS hse_vital_signs_update ON public.hse_vital_signs;
CREATE POLICY hse_vital_signs_update ON public.hse_vital_signs FOR UPDATE TO authenticated
  USING ((SELECT private.hse_is_hse_staff())) WITH CHECK ((SELECT private.hse_is_hse_staff()));
REVOKE ALL ON public.hse_vital_signs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hse_vital_signs TO authenticated;
GRANT ALL ON public.hse_vital_signs TO service_role;

-- ============================== 5) updated_at y auditoría ==============================
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hse_submission_photos', 'hse_checklist_answers', 'hse_vital_signs', 'hse_safety_talks', 'hse_safety_talk_attendees',
                           'hse_anchor_installations', 'hse_vehicle_inspections', 'hse_extinguisher_inspections',
                           'hse_rope_inspections', 'hse_ppe_replacement_items'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'update_' || t || '_modtime', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()',
                   'update_' || t || '_modtime', t);
    EXECUTE format('DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.%I', t);
    EXECUTE format('CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.audit_row_change()', t);
  END LOOP;
END $$;
