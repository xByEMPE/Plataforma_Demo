-- Registros HSE de la app de campo (Task 1: base). Diseño: docs/superpowers/specs/2026-12-16-registros-hse-design.md (§5.2, §5.5, §6.1, §6.2, §6.5).
-- 1) private.uuid_v5 (RFC 4122) y zona horaria del proyecto (projects_backoffice.time_zone).
-- 2) Catálogo: hse_form_templates, hse_checklist_items. Artículos: hse_assets, hse_team_assets.
-- 3) Entregas: hse_submissions, con las reglas en la base (trigger private.hse_submission_rules): campos por frecuencia,
--    llave de duplicado (dedupe_key), retardo según la zona del proyecto, reloj sospechoso, "gana la captura más temprana"
--    (las no sospechosas primero), promoción de la siguiente DUPLICADA al anular la ENTREGADA (private.hse_submission_promote)
--    y quién puede aprobar/rechazar/anular: solo HSE (private.hse_is_hse_staff, lista private.hse_staff), no todo management.
-- Los detalles (respuestas, signos vitales, etc.) van en la migración siguiente y usan private.hse_can_write_submission.
-- Requiere private.is_admin / private.can_write_project / public.update_updated_at_column / private.audit_row_change y
-- las tablas public.projects_backoffice, project_teams, collaborators y vehicles (estructura Salvacon).
-- Idempotente.
SET LOCAL search_path = public;

-- ============================== 1) Utilidades ==============================
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- UUID versión 5 (RFC 4122): SHA-1 de los 16 bytes del namespace + el nombre en UTF-8; 16 primeros bytes, versión 5, variante 10.
-- Misma regla que ReportIds de la app (vind-campo-android): dos teléfonos sin red generan el mismo id para el mismo nombre.
CREATE OR REPLACE FUNCTION private.uuid_v5(p_namespace uuid, p_name text) RETURNS uuid
  LANGUAGE sql IMMUTABLE STRICT SET search_path TO ''
AS $$
  SELECT encode(
           set_byte(set_byte(h, 6, (get_byte(h, 6) & 15) | 80), 8, (get_byte(h, 8) & 63) | 128),
           'hex')::uuid
  FROM (SELECT substring(extensions.digest(decode(replace(p_namespace::text, '-', ''), 'hex') || convert_to(p_name, 'UTF8'), 'sha1')
                         FROM 1 FOR 16) AS h) s;
$$;
COMMENT ON FUNCTION private.uuid_v5(uuid, text) IS 'UUID versión 5 (RFC 4122). Namespace de la app: 0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36 (ReportIds.NAMESPACE de vind-campo-android).';

-- Un CHECK no admite subconsultas: la validación contra pg_timezone_names va en una función.
CREATE OR REPLACE FUNCTION private.is_valid_time_zone(p_name text) RETURNS boolean
  LANGUAGE sql STABLE SET search_path TO ''
AS $$ SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_name); $$;

ALTER TABLE public.projects_backoffice ADD COLUMN IF NOT EXISTS time_zone text NOT NULL DEFAULT 'America/Mexico_City';
ALTER TABLE public.projects_backoffice DROP CONSTRAINT IF EXISTS projects_backoffice_time_zone_valid;
ALTER TABLE public.projects_backoffice ADD CONSTRAINT projects_backoffice_time_zone_valid
  CHECK (private.is_valid_time_zone(time_zone));
COMMENT ON COLUMN public.projects_backoffice.time_zone IS 'Zona horaria IANA del proyecto (pg_timezone_names): define el periodo y el retardo de los registros HSE';

-- Usuarios HSE (aprueban, anulan, corrigen detalles y leen salud), hasta que el colega cree el subrol `hse`.
-- No es private.is_admin(): eso es todo management. Sin políticas ni permisos para authenticated: solo postgres y service_role la llenan.
-- Antes se llamaba private.hse_health_readers (nunca llegó a producción): se renombra si existe, o se descarta si ya hay hse_staff.
DO $$
BEGIN
  IF to_regclass('private.hse_health_readers') IS NOT NULL THEN
    IF to_regclass('private.hse_staff') IS NULL THEN
      ALTER TABLE private.hse_health_readers RENAME TO hse_staff;
    ELSE
      DROP TABLE private.hse_health_readers;
    END IF;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS private.hse_staff (
  user_id uuid PRIMARY KEY,
  granted_at timestamptz NOT NULL DEFAULT now(),
  note text);
ALTER TABLE private.hse_staff ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.hse_staff FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.hse_staff TO service_role;
COMMENT ON TABLE private.hse_staff IS 'Usuarios HSE (provisional hasta que exista el subrol hse): aprueban/rechazan, anulan, corrigen detalles, asignan artículos y leen signos vitales. Solo postgres y service_role la llenan.';

-- ¿Es quien llama del personal HSE? dev o la lista private.hse_staff. Los llamadores sin sesión (postgres/service_role) no pasan
-- por aquí: los triggers les dan pleno poder aparte (auth.uid() nulo) y service_role salta el RLS.
CREATE OR REPLACE FUNCTION private.hse_is_hse_staff() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT private.is_dev() OR EXISTS (SELECT 1 FROM private.hse_staff s WHERE s.user_id = (SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION private.hse_is_hse_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.hse_is_hse_staff() TO authenticated, service_role;

-- ============================== 2) Catálogo de formatos ==============================
CREATE TABLE IF NOT EXISTS public.hse_form_templates (
  id uuid PRIMARY KEY,
  code text NOT NULL,
  version text NOT NULL,
  official_code text,
  title text NOT NULL,
  frequency text NOT NULL CHECK (frequency IN ('DAILY', 'PER_TOWER', 'MONTHLY', 'ON_DEMAND')),
  scope text NOT NULL CHECK (scope IN ('TEAM', 'PERSON')),
  due_day smallint,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hse_form_templates_code_version_key UNIQUE (code, version),
  CONSTRAINT hse_form_templates_due_day_monthly CHECK ((frequency = 'MONTHLY') = (due_day IS NOT NULL) AND (due_day IS NULL OR due_day BETWEEN 1 AND 28)));
-- Códigos válidos (PT, JSA_AST y LOTO: formatos solo con foto). Restricción con nombre para poder reaplicarla en bases anteriores.
ALTER TABLE public.hse_form_templates DROP CONSTRAINT IF EXISTS hse_form_templates_code_check;
ALTER TABLE public.hse_form_templates ADD CONSTRAINT hse_form_templates_code_check
  CHECK (code IN ('SIGNOS_VITALES', 'PLATICA', 'CABECERA', 'VEHICULO', 'EPP', 'EXTINTOR', 'BOTIQUIN', 'CUERDA', 'REEMPLAZO_EPP', 'PT', 'JSA_AST', 'LOTO'));
-- Hora local de corte de los formatos diarios y por torre (20:00 en la zona del proyecto); NULL en los demás.
ALTER TABLE public.hse_form_templates ADD COLUMN IF NOT EXISTS due_time time;
-- Bases que ya tenían la versión anterior (sin due_time, o con corte 17:00, y con plazo al día 5): se completan antes de la restricción.
UPDATE public.hse_form_templates SET due_time = '20:00' WHERE frequency IN ('DAILY', 'PER_TOWER') AND (due_time IS NULL OR due_time = '17:00');
UPDATE public.hse_form_templates SET due_day = 6 WHERE frequency = 'MONTHLY' AND due_day = 5;
ALTER TABLE public.hse_form_templates DROP CONSTRAINT IF EXISTS hse_form_templates_due_time_daily;
ALTER TABLE public.hse_form_templates ADD CONSTRAINT hse_form_templates_due_time_daily
  CHECK ((frequency IN ('DAILY', 'PER_TOWER')) = (due_time IS NOT NULL));
-- Solo una versión activa por formato.
CREATE UNIQUE INDEX IF NOT EXISTS hse_form_templates_one_active_per_code ON public.hse_form_templates (code) WHERE active;
COMMENT ON TABLE public.hse_form_templates IS 'Catálogo de formatos HSE, un renglón por formato y versión. Solo escribe service_role.';

CREATE TABLE IF NOT EXISTS public.hse_checklist_items (
  id uuid PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES public.hse_form_templates(id),
  section text,
  position integer NOT NULL,
  item_code text NOT NULL,
  label text NOT NULL,
  answer_kind text NOT NULL CHECK (answer_kind IN ('OK_NOK_NA', 'BVRD_NA', 'OK_NOK', 'CHOICE', 'MULTI', 'TEXT')),
  options jsonb,
  asks_quantity boolean NOT NULL DEFAULT false,
  asks_expiry boolean NOT NULL DEFAULT false,
  asks_serial boolean NOT NULL DEFAULT false,
  asks_dates boolean NOT NULL DEFAULT false,
  asks_validity boolean NOT NULL DEFAULT false,
  non_negotiable boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hse_checklist_items_template_item_key UNIQUE (template_id, item_code));
CREATE INDEX IF NOT EXISTS hse_checklist_items_template_idx ON public.hse_checklist_items (template_id, position);
COMMENT ON TABLE public.hse_checklist_items IS 'Preguntas de cada lista de verificación HSE. Solo escribe service_role.';
COMMENT ON COLUMN public.hse_checklist_items.item_code IS 'Estable entre versiones cuando la pregunta no cambia';
COMMENT ON COLUMN public.hse_checklist_items.non_negotiable IS 'Punto NN del vehículo: con NO OK, aviso "no mover el vehículo"';

-- ============================== 3) Artículos y su asignación ==============================
CREATE TABLE IF NOT EXISTS public.hse_assets (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('VEHICULO', 'EXTINTOR', 'BOTIQUIN', 'CUERDA')),
  vehicle_id uuid REFERENCES public.vehicles(id),
  code text NOT NULL,
  code_normalized text GENERATED ALWAYS AS (upper(regexp_replace(code, '[[:space:]-]', '', 'g'))) STORED,
  description text,
  active boolean NOT NULL DEFAULT true,
  voided boolean NOT NULL DEFAULT false,
  voided_at timestamptz,
  voided_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hse_assets_vehicle_only_vehiculo CHECK (vehicle_id IS NULL OR kind = 'VEHICULO'),
  CONSTRAINT hse_assets_code_not_empty CHECK (upper(regexp_replace(code, '[[:space:]-]', '', 'g')) <> ''),
  CONSTRAINT hse_assets_void_needs_timestamp CHECK (NOT voided OR voided_at IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS hse_assets_kind_code_normalized_key ON public.hse_assets (kind, code_normalized);
COMMENT ON TABLE public.hse_assets IS 'Artículos inspeccionados cada mes (vehículo, extintor, botiquín, cuerda). '
  'id = private.uuid_v5(''0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36'', ''hse-asset|'' || kind || ''|'' || code_normalized), '
  'con code_normalized = upper(regexp_replace(code, ''[[:space:]-]'', '''', ''g'')); p. ej. VEHICULO + "abc-12 3" -> nombre "hse-asset|VEHICULO|ABC123". '
  'Así dos teléfonos sin red generan el mismo id. Lo exige el trigger hse_assets_id_contract: id NULL se llena, id distinto da 23514; id, kind y code no cambian.';
COMMENT ON COLUMN public.hse_assets.code IS 'Placas del vehículo, código del extintor o botiquín, serie de la cuerda, como la escribió el técnico';
COMMENT ON COLUMN public.hse_assets.code_normalized IS 'code en mayúsculas, sin espacios ni guiones (generada); misma expresión que usa el id';

-- Contrato del id (Ruling 17). SECURITY DEFINER: authenticated no tiene USAGE en el esquema extensions (digest de private.uuid_v5).
-- code_normalized es generada y en un BEFORE trigger aún no tiene valor: se repite aquí la misma expresión sobre NEW.code.
CREATE OR REPLACE FUNCTION private.hse_asset_id_contract() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_expected uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.code IS DISTINCT FROM OLD.code THEN
      RAISE EXCEPTION 'hse_assets: id, kind y code no cambian (el id es el UUIDv5 de kind y code)' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  v_expected := private.uuid_v5('0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36',
                                'hse-asset|' || NEW.kind || '|' || upper(regexp_replace(NEW.code, '[[:space:]-]', '', 'g')));
  IF NEW.id IS NULL THEN
    NEW.id := v_expected;
  ELSIF NEW.id IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'hse_assets: el id % no es el UUIDv5 de (%, %): se esperaba %', NEW.id, NEW.kind, NEW.code, v_expected
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.hse_asset_id_contract() FROM PUBLIC;

DROP TRIGGER IF EXISTS hse_assets_id_contract ON public.hse_assets;
CREATE TRIGGER hse_assets_id_contract BEFORE INSERT OR UPDATE ON public.hse_assets
  FOR EACH ROW EXECUTE FUNCTION private.hse_asset_id_contract();

CREATE TABLE IF NOT EXISTS public.hse_team_assets (
  id uuid PRIMARY KEY,
  team_id uuid NOT NULL REFERENCES public.project_teams(id),
  asset_id uuid NOT NULL REFERENCES public.hse_assets(id),
  valid_from date,
  valid_to date,
  voided boolean NOT NULL DEFAULT false,
  voided_at timestamptz,
  voided_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hse_team_assets_valid_range CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from),
  CONSTRAINT hse_team_assets_void_needs_timestamp CHECK (NOT voided OR voided_at IS NOT NULL));
CREATE INDEX IF NOT EXISTS hse_team_assets_team_idx ON public.hse_team_assets (team_id);
CREATE INDEX IF NOT EXISTS hse_team_assets_asset_idx ON public.hse_team_assets (asset_id);
COMMENT ON TABLE public.hse_team_assets IS 'Artículos que el portal asigna a cada equipo (los esperados cada mes). Mientras esté vacía, se espera uno de cada tipo.';

-- ============================== 4) Entregas ==============================
CREATE TABLE IF NOT EXISTS public.hse_submissions (
  id uuid PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES public.hse_form_templates(id),
  project_id uuid NOT NULL REFERENCES public.projects_backoffice(id),
  team_id uuid REFERENCES public.project_teams(id),
  collaborator_id uuid REFERENCES public.collaborators(id),
  report_id uuid,
  report_date date,
  turbine_id uuid,
  period date,
  asset_id uuid REFERENCES public.hse_assets(id),
  reason text CHECK (reason IS NULL OR reason IN ('INGRESO', 'RUTINARIA', 'EXTRAORDINARIA')),
  comments text,
  verdict text CHECK (verdict IS NULL OR verdict IN ('APTO', 'NO_APTO')),
  not_applicable boolean NOT NULL DEFAULT false,
  coverage text,
  valid_until date,
  submitted_by uuid NOT NULL,
  signer_name text NOT NULL,
  signature_path text,
  captured_at timestamptz NOT NULL,
  capture_elapsed_ms bigint NOT NULL,
  capture_boot_count integer NOT NULL,
  is_late boolean NOT NULL DEFAULT false,
  clock_suspect boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ENTREGADA' CHECK (status IN ('ENTREGADA', 'DUPLICADA', 'PENDIENTE', 'APROBADA', 'RECHAZADA')),
  verified_by uuid,
  verified_at timestamptz,
  dedupe_key text,
  created_by uuid DEFAULT auth.uid(),
  voided boolean NOT NULL DEFAULT false,
  voided_at timestamptz,
  voided_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hse_submissions_void_needs_timestamp CHECK (NOT voided OR voided_at IS NOT NULL));
-- Permiso de trabajo (PT): cubre un día o una semana. Bases anteriores: se agregan las columnas.
ALTER TABLE public.hse_submissions ADD COLUMN IF NOT EXISTS coverage text;
ALTER TABLE public.hse_submissions ADD COLUMN IF NOT EXISTS valid_until date;
ALTER TABLE public.hse_submissions DROP CONSTRAINT IF EXISTS hse_submissions_coverage_check;
ALTER TABLE public.hse_submissions ADD CONSTRAINT hse_submissions_coverage_check CHECK (coverage IS NULL OR coverage IN ('DIARIO', 'SEMANAL'));

COMMENT ON TABLE public.hse_submissions IS 'Entrega de un formato HSE desde la app de campo. Las reglas (campos por frecuencia, retardo, duplicados, aprobación) las aplica el trigger private.hse_submission_rules. No se borra: se anula (voided).';
COMMENT ON COLUMN public.hse_submissions.report_id IS 'Reporte diario de la app (daily_reports.id; tabla del lado de la app, sin FK en esta base). Se llena cuando el teléfono lo conoce';
COMMENT ON COLUMN public.hse_submissions.turbine_id IS 'Aerogenerador de la cabecera (wind_turbines.id de la app; sin FK en esta base)';
COMMENT ON COLUMN public.hse_submissions.report_date IS 'Día del registro diario, en la zona horaria del proyecto';
COMMENT ON COLUMN public.hse_submissions.period IS 'Primer día del mes (formatos mensuales)';
COMMENT ON COLUMN public.hse_submissions.submitted_by IS 'auth.users.id de quien la llenó (sin FK: el teléfono lo manda tal cual)';
COMMENT ON COLUMN public.hse_submissions.captured_at IS 'Hora del teléfono al guardar: base del retardo (no la de llegada al servidor)';
COMMENT ON COLUMN public.hse_submissions.is_late IS 'Lo escribe el trigger, en la zona del proyecto y con captured_at (no la llegada al servidor). Mensuales: fecha local de captura posterior al día due_day del periodo (en INGRESO, al mayor entre ese día y la fecha de arranque en project_technicians, si es del mismo mes). Diarios y por torre: captura posterior a due_time de report_date. Bajo demanda: nunca';
COMMENT ON COLUMN public.hse_submissions.clock_suspect IS 'Reloj del teléfono dudoso: captured_at en el futuro; fecha local de captura (zona del proyecto) antes de period o más de 31 días después del fin de su mes (mensuales); a más de 1 día de report_date (diarios y por torre); o marcado por la app (capture_elapsed_ms / capture_boot_count). HSE lo revisa; no se rechaza, pero una sospechosa nunca desplaza a una no sospechosa';
COMMENT ON COLUMN public.hse_submissions.dedupe_key IS 'Llave de cierre (la calcula el trigger): una sola ENTREGADA por llave. NULL en EXTRAORDINARIA (solo mensuales) y ON_DEMAND. EPP: P|proyecto|colaborador|plantilla|periodo';
COMMENT ON COLUMN public.hse_submissions.coverage IS 'Solo en el permiso de trabajo (PT, obligatorio): DIARIO o SEMANAL. NULL en los demás formatos (23514)';
COMMENT ON COLUMN public.hse_submissions.valid_until IS 'Solo en el PT: último día que cubre. DIARIO = report_date; SEMANAL = por omisión report_date + 6 y entre report_date y report_date + 6. El retardo se juzga solo con report_date';
COMMENT ON COLUMN public.hse_submissions.reason IS 'Motivo de la inspección; solo en formatos mensuales (23514 en los demás)';
COMMENT ON COLUMN public.hse_submissions.created_by IS 'Usuario autenticado que insertó la fila (la fija el trigger). Solo él corrige las columnas editables, mientras no esté anulada, aprobada ni rechazada';
COMMENT ON COLUMN public.hse_submissions.created_at IS 'Hora del servidor al insertar (la fija el trigger; no la del teléfono)';
COMMENT ON COLUMN public.hse_submissions.verified_by IS 'Usuario HSE que aprobó o rechazó (Reemplazo EPP); lo llena el trigger';

-- Una sola ENTREGADA vigente por llave (sustituye a los tres índices parciales del diseño: la llave ya trae el tipo de formato).
CREATE UNIQUE INDEX IF NOT EXISTS hse_submissions_dedupe_key_entregada
  ON public.hse_submissions (dedupe_key) WHERE status = 'ENTREGADA' AND NOT voided AND dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS hse_submissions_project_idx ON public.hse_submissions (project_id);
CREATE INDEX IF NOT EXISTS hse_submissions_team_idx ON public.hse_submissions (team_id);
CREATE INDEX IF NOT EXISTS hse_submissions_period_idx ON public.hse_submissions (period);
CREATE INDEX IF NOT EXISTS hse_submissions_collaborator_idx ON public.hse_submissions (collaborator_id);

-- ============================== 5) Reglas de las entregas ==============================
-- BEFORE INSERT OR UPDATE. SECURITY DEFINER: lee plantilla y proyecto, y demota la entrega anterior, sin depender del RLS del que llama.
-- Aprobar/rechazar, anular y editar libremente: solo HSE (private.hse_is_hse_staff: dev o private.hse_staff), o llamadores sin sesión
-- de usuario (postgres/service_role: auth.uid() nulo). private.is_admin() NO basta (es todo management) y private.is_staff() tampoco
-- (en esta base incluye al rol technician).
CREATE OR REPLACE FUNCTION private.hse_submission_rules() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  t record;
  v_tz text;
  v_local date;
  v_deadline date;
  v_start date;
  v_uid uuid := auth.uid();
  v_may_verify boolean;
  v_exist record;
  v_missing text;
  v_status text;
BEGIN
  -- Reintento de la app (INSERT ... ON CONFLICT (id) DO NOTHING): si el id ya existe no se toca nada ni se demota a nadie.
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.hse_submissions WHERE id = NEW.id) THEN
    RETURN NEW;
  END IF;

  -- Cambios internos de estado hechos por estos mismos triggers (bandera local a la transacción): la democión ENTREGADA -> DUPLICADA
  -- (al llegar una captura que gana) y la promoción DUPLICADA -> ENTREGADA (private.hse_submission_promote, al anular la ENTREGADA).
  -- La bandera la puede fijar cualquiera con set_config; por eso se exige además pg_trigger_depth() > 1: un UPDATE de usuario corre
  -- a profundidad 1 y solo el UPDATE anidado de un trigger llega a 2.
  -- Solo cambia status: cualquier otra columna que alguien intentara cambiar con la bandera puesta se descarta.
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1 AND coalesce(current_setting('hse.demoting', true), '') = 'on'
     AND ((OLD.status = 'ENTREGADA' AND NEW.status = 'DUPLICADA') OR (OLD.status = 'DUPLICADA' AND NEW.status = 'ENTREGADA')) THEN
    v_status := NEW.status;
    NEW := OLD;
    NEW.status := v_status;
    RETURN NEW;
  END IF;

  v_may_verify := v_uid IS NULL OR private.hse_is_hse_staff();

  -- Quien no es HSE (con sesión de usuario) solo corrige su propia entrega, mientras no esté anulada, aprobada ni rechazada,
  -- y solo estas columnas; el resto de la fila queda como la dejó el servidor.
  -- updated_at se excluye porque lo fija el trigger update_updated_at_column. Error: 42501.
  IF TG_OP = 'UPDATE' AND NOT v_may_verify THEN
    IF OLD.created_by IS DISTINCT FROM v_uid OR OLD.voided OR OLD.status IN ('APROBADA', 'RECHAZADA') THEN
      RAISE EXCEPTION 'hse_submissions: solo quien creó la entrega la corrige, y solo mientras no esté anulada, aprobada ni rechazada'
        USING ERRCODE = '42501';
    END IF;
    IF (to_jsonb(NEW) - ARRAY['comments', 'verdict', 'not_applicable', 'signer_name', 'signature_path', 'report_id', 'updated_at'])
       IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['comments', 'verdict', 'not_applicable', 'signer_name', 'signature_path', 'report_id', 'updated_at']) THEN
      RAISE EXCEPTION 'hse_submissions: solo HSE puede cambiar columnas distintas de comments, verdict, not_applicable, signer_name, signature_path y report_id'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 1) Plantilla
  SELECT * INTO t FROM public.hse_form_templates WHERE id = NEW.template_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hse_submissions: la plantilla % no existe', NEW.template_id USING ERRCODE = '23503';
  END IF;

  -- El equipo debe ser del proyecto de la entrega (este trigger demota entregas ajenas con permisos del dueño: no se confía en el RLS).
  IF NEW.team_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.project_teams WHERE id = NEW.team_id AND project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'hse_submissions: el equipo % no pertenece al proyecto %', NEW.team_id, NEW.project_id USING ERRCODE = '23514';
  END IF;

  -- Zona del proyecto: fecha local de la captura (retardo y reloj sospechoso) y mes en curso (periodos futuros).
  SELECT time_zone INTO v_tz FROM public.projects_backoffice WHERE id = NEW.project_id;
  v_tz := coalesce(v_tz, 'America/Mexico_City');
  v_local := (NEW.captured_at AT TIME ZONE v_tz)::date;

  -- 2) Campos según frecuencia y alcance
  IF NEW.reason IS NOT NULL AND t.frequency <> 'MONTHLY' THEN
    RAISE EXCEPTION 'hse_submissions: reason solo aplica a formatos mensuales (% es %)', t.code, t.frequency USING ERRCODE = '23514';
  END IF;
  v_missing := CASE
    WHEN t.frequency = 'DAILY' AND NEW.team_id IS NULL THEN 'team_id'
    WHEN t.frequency = 'DAILY' AND NEW.report_date IS NULL THEN 'report_date'
    WHEN t.frequency = 'PER_TOWER' AND NEW.team_id IS NULL THEN 'team_id'
    WHEN t.frequency = 'PER_TOWER' AND NEW.report_date IS NULL THEN 'report_date'
    WHEN t.frequency = 'PER_TOWER' AND NEW.turbine_id IS NULL THEN 'turbine_id'
    WHEN t.frequency = 'MONTHLY' AND NEW.period IS NULL THEN 'period'
    WHEN t.frequency = 'MONTHLY' AND t.scope = 'TEAM' AND NEW.team_id IS NULL THEN 'team_id'
    WHEN t.frequency = 'MONTHLY' AND t.scope = 'TEAM' AND NEW.asset_id IS NULL THEN 'asset_id'
    WHEN t.frequency = 'MONTHLY' AND t.scope = 'PERSON' AND NEW.team_id IS NULL THEN 'team_id'
    WHEN t.frequency = 'MONTHLY' AND t.scope = 'PERSON' AND NEW.collaborator_id IS NULL THEN 'collaborator_id'
    WHEN t.frequency = 'ON_DEMAND' AND NEW.collaborator_id IS NULL THEN 'collaborator_id'
  END;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'hse_submissions: el formato % (%/%) exige %', t.code, t.frequency, t.scope, v_missing USING ERRCODE = '23514';
  END IF;
  -- Cobertura del permiso de trabajo (PT): obligatoria ahí y prohibida en los demás formatos.
  IF t.code = 'PT' THEN
    IF NEW.coverage IS NULL THEN
      RAISE EXCEPTION 'hse_submissions: el PT exige coverage (DIARIO o SEMANAL)' USING ERRCODE = '23514';
    ELSIF NEW.coverage = 'DIARIO' THEN
      NEW.valid_until := NEW.report_date;
    ELSE
      NEW.valid_until := coalesce(NEW.valid_until, NEW.report_date + 6);
      IF NEW.valid_until < NEW.report_date OR NEW.valid_until > NEW.report_date + 6 THEN
        RAISE EXCEPTION 'hse_submissions: valid_until % debe estar entre report_date % y report_date + 6', NEW.valid_until, NEW.report_date
          USING ERRCODE = '23514';
      END IF;
    END IF;
  ELSIF NEW.coverage IS NOT NULL OR NEW.valid_until IS NOT NULL THEN
    RAISE EXCEPTION 'hse_submissions: coverage y valid_until solo aplican al PT (% no los lleva)', t.code USING ERRCODE = '23514';
  END IF;
  IF NEW.period IS NOT NULL AND NEW.period <> date_trunc('month', NEW.period)::date THEN
    RAISE EXCEPTION 'hse_submissions: period % debe ser el primer día del mes', NEW.period USING ERRCODE = '23514';
  END IF;
  IF NEW.period IS NOT NULL AND NEW.period > date_trunc('month', now() AT TIME ZONE v_tz)::date THEN
    RAISE EXCEPTION 'hse_submissions: period % es posterior al mes en curso en la zona del proyecto (%)', NEW.period, v_tz
      USING ERRCODE = '23514';
  END IF;

  -- 3) Llave de duplicado (EPP: por proyecto, el mismo colaborador puede estar en dos proyectos)
  NEW.dedupe_key := CASE
    WHEN t.frequency = 'ON_DEMAND' OR (t.frequency = 'MONTHLY' AND NEW.reason = 'EXTRAORDINARIA') THEN NULL
    WHEN t.frequency = 'DAILY' THEN 'D|' || NEW.team_id::text || '|' || NEW.report_date::text || '|' || NEW.template_id::text
    WHEN t.frequency = 'PER_TOWER' THEN 'T|' || NEW.team_id::text || '|' || NEW.report_date::text || '|' || NEW.turbine_id::text || '|' || NEW.template_id::text
    WHEN t.scope = 'TEAM' THEN 'M|' || NEW.team_id::text || '|' || NEW.template_id::text || '|' || NEW.period::text || '|' || NEW.asset_id::text
    ELSE 'P|' || NEW.project_id::text || '|' || NEW.collaborator_id::text || '|' || NEW.template_id::text || '|' || NEW.period::text
  END;

  -- 4) Retardo, todo en la zona del proyecto y con la captura (captured_at), no la llegada al servidor:
  --  * Mensuales: tarde si la fecha local de captura pasa del plazo = period + (due_day - 1). En INGRESO el plazo es el mayor entre ese
  --    día y la fecha de arranque (project_technicians.start_date: la del colaborador si es PERSON, la más temprana del equipo si es TEAM),
  --    solo si el arranque es del mismo mes que period.
  --  * Diarios y por torre: tarde si captured_at pasa de la hora local due_time (20:00) de report_date.
  --  * Bajo demanda: nunca.
  NEW.is_late := false;
  IF t.frequency = 'MONTHLY' THEN
    v_deadline := NEW.period + (t.due_day - 1);
    IF NEW.reason = 'INGRESO' THEN
      IF t.scope = 'PERSON' THEN
        SELECT min(pt.start_date) INTO v_start FROM public.project_technicians pt
         WHERE pt.project_id = NEW.project_id AND pt.collaborator_id = NEW.collaborator_id;
      ELSE
        SELECT min(pt.start_date) INTO v_start FROM public.project_technicians pt
         WHERE pt.project_id = NEW.project_id AND pt.team_id = NEW.team_id;
      END IF;
      IF v_start IS NOT NULL AND date_trunc('month', v_start)::date = NEW.period THEN
        v_deadline := greatest(v_deadline, v_start);
      END IF;
    END IF;
    NEW.is_late := v_local > v_deadline;
  ELSIF t.frequency IN ('DAILY', 'PER_TOWER') THEN
    NEW.is_late := NEW.captured_at > ((NEW.report_date + t.due_time) AT TIME ZONE v_tz);
  END IF;

  -- 5) Reloj sospechoso (la app también puede marcarlo): captura en el futuro, o fecha local de captura lejos de la del registro
  -- (mensuales: antes de period o más de 31 días después del último día de su mes; diarios y por torre: a más de 1 día de report_date).
  -- Pegajoso: en UPDATE nadie lo apaga (HSE lo revisa en el portal).
  NEW.clock_suspect := NEW.clock_suspect
    OR NEW.captured_at > now() + interval '10 minutes'
    OR (t.frequency = 'MONTHLY' AND (v_local < NEW.period OR v_local > (NEW.period + interval '1 month')::date - 1 + 31))
    OR (t.frequency IN ('DAILY', 'PER_TOWER') AND abs(v_local - NEW.report_date) > 1)
    OR (TG_OP = 'UPDATE' AND OLD.clock_suspect);

  -- Autor y fechas del servidor: con sesión de usuario no se pueden falsear
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL THEN NEW.created_by := v_uid; END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
  ELSE
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  END IF;

  -- 7a) Aprobar / rechazar: solo HSE (o sin sesión de usuario); deja quién y cuándo
  IF TG_OP = 'INSERT' THEN
    IF NOT v_may_verify THEN
      IF NEW.status IN ('APROBADA', 'RECHAZADA') THEN
        RAISE EXCEPTION 'hse_submissions: solo HSE puede crear una entrega APROBADA o RECHAZADA' USING ERRCODE = '42501';
      END IF;
      NEW.verified_by := NULL;
      NEW.verified_at := NULL;
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('APROBADA', 'RECHAZADA') THEN
    IF NOT v_may_verify THEN
      RAISE EXCEPTION 'hse_submissions: solo HSE puede aprobar o rechazar' USING ERRCODE = '42501';
    END IF;
    NEW.verified_by := coalesce(v_uid, NEW.verified_by);
    NEW.verified_at := now();
  END IF;

  -- Anulación (solo llega aquí HSE o sin sesión): quién y cuándo
  IF TG_OP = 'UPDATE' AND NEW.voided AND NOT OLD.voided THEN
    NEW.voided_by := coalesce(v_uid, NEW.voided_by);
    NEW.voided_at := coalesce(NEW.voided_at, now());
  END IF;

  -- 6) y 7b) Estado: duplicados (solo INSERT) y estados permitidos por frecuencia
  IF t.frequency = 'ON_DEMAND' THEN
    IF TG_OP = 'INSERT' THEN
      IF NOT (NEW.status IN ('APROBADA', 'RECHAZADA') AND v_may_verify) THEN NEW.status := 'PENDIENTE'; END IF;
    ELSIF NEW.status NOT IN ('PENDIENTE', 'APROBADA', 'RECHAZADA') THEN
      RAISE EXCEPTION 'hse_submissions: estado % no válido para %', NEW.status, t.code USING ERRCODE = '23514';
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.status := 'ENTREGADA';
    IF NEW.dedupe_key IS NOT NULL AND NOT NEW.voided THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(NEW.dedupe_key, 0));
      SELECT id, captured_at, clock_suspect INTO v_exist FROM public.hse_submissions
        WHERE dedupe_key = NEW.dedupe_key AND status = 'ENTREGADA' AND NOT voided
        FOR UPDATE;
      IF FOUND THEN
        -- Gana la no sospechosa y, entre iguales, la captura más temprana (false < true): una sospechosa nunca desplaza a una
        -- no sospechosa, aunque diga haberse capturado antes.
        IF (NEW.clock_suspect, NEW.captured_at) < (v_exist.clock_suspect, v_exist.captured_at) THEN
          -- La nueva gana: la anterior pasa a DUPLICADA (no se pierde) y la nueva entra ENTREGADA.
          PERFORM set_config('hse.demoting', 'on', true);
          UPDATE public.hse_submissions SET status = 'DUPLICADA' WHERE id = v_exist.id;
          PERFORM set_config('hse.demoting', 'off', true);
        ELSE
          NEW.status := 'DUPLICADA';
        END IF;
      END IF;
    END IF;
  ELSIF NEW.status NOT IN ('ENTREGADA', 'DUPLICADA') THEN
    RAISE EXCEPTION 'hse_submissions: estado % no válido para %', NEW.status, t.code USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.hse_submission_rules() FROM PUBLIC;

DROP TRIGGER IF EXISTS hse_submissions_rules ON public.hse_submissions;
CREATE TRIGGER hse_submissions_rules BEFORE INSERT OR UPDATE ON public.hse_submissions
  FOR EACH ROW EXECUTE FUNCTION private.hse_submission_rules();

-- AFTER UPDATE: cuando la ENTREGADA de una llave se anula, deja de ser ENTREGADA o cambia de llave, la siguiente DUPLICADA vigente
-- de esa llave sube a ENTREGADA (las no sospechosas primero, luego la captura más temprana). Va en AFTER porque en BEFORE la fila
-- anterior sigue ocupando el índice único. La promoción es un UPDATE anidado con la bandera hse.demoting (profundidad 2), que
-- hse_submission_rules acepta solo como DUPLICADA -> ENTREGADA. Con la bandera puesta a profundidad > 1 (la democión o la propia
-- promoción) no se hace nada: la democión de un INSERT no debe promover a nadie.
CREATE OR REPLACE FUNCTION private.hse_submission_promote() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_next uuid;
BEGIN
  IF pg_trigger_depth() > 1 AND coalesce(current_setting('hse.demoting', true), '') = 'on' THEN
    RETURN NULL;
  END IF;
  IF OLD.dedupe_key IS NULL OR OLD.status <> 'ENTREGADA' OR OLD.voided
     OR (NEW.status = 'ENTREGADA' AND NOT NEW.voided AND NEW.dedupe_key IS NOT DISTINCT FROM OLD.dedupe_key) THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(OLD.dedupe_key, 0));
  IF EXISTS (SELECT 1 FROM public.hse_submissions WHERE dedupe_key = OLD.dedupe_key AND status = 'ENTREGADA' AND NOT voided) THEN
    RETURN NULL;
  END IF;
  SELECT id INTO v_next FROM public.hse_submissions
    WHERE dedupe_key = OLD.dedupe_key AND status = 'DUPLICADA' AND NOT voided AND id <> NEW.id
    ORDER BY clock_suspect, captured_at, created_at, id
    LIMIT 1
    FOR UPDATE;
  IF FOUND THEN
    PERFORM set_config('hse.demoting', 'on', true);
    UPDATE public.hse_submissions SET status = 'ENTREGADA' WHERE id = v_next;
    PERFORM set_config('hse.demoting', 'off', true);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.hse_submission_promote() FROM PUBLIC;

DROP TRIGGER IF EXISTS hse_submissions_promote ON public.hse_submissions;
CREATE TRIGGER hse_submissions_promote AFTER UPDATE ON public.hse_submissions
  FOR EACH ROW EXECUTE FUNCTION private.hse_submission_promote();

-- ¿Puede quien llama escribir sobre esta entrega? (la entrega existe, no está anulada y tiene permiso de escritura en su proyecto).
-- La usan las políticas de las tablas de detalle (migración siguiente).
CREATE OR REPLACE FUNCTION private.hse_can_write_submission(p_submission_id uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.hse_submissions s
                 WHERE s.id = p_submission_id AND NOT s.voided AND private.can_write_project(s.project_id));
$$;
REVOKE ALL ON FUNCTION private.hse_can_write_submission(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.hse_can_write_submission(uuid) TO authenticated, service_role;

-- ¿Es integrante de algún equipo de campo (técnico con permiso de escritura en algún proyecto) o admin? Puede dar de alta artículos.
-- Usa private.can_write_project para copiar su criterio (rol técnico/service_ai activo + project_access), sea cual sea su origen.
CREATE OR REPLACE FUNCTION private.hse_is_team_member() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT private.is_admin()
    OR EXISTS (SELECT 1 FROM public.project_access pa
               WHERE pa.user_id = (SELECT auth.uid()) AND private.can_write_project(pa.project_id));
$$;
REVOKE ALL ON FUNCTION private.hse_is_team_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.hse_is_team_member() TO authenticated, service_role;

-- ============================== 6) RLS y permisos ==============================
ALTER TABLE public.hse_form_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_team_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hse_submissions ENABLE ROW LEVEL SECURITY;

-- Catálogo: lectura para todo authenticated; sin políticas de escritura (service_role salta el RLS).
DROP POLICY IF EXISTS hse_form_templates_select ON public.hse_form_templates;
CREATE POLICY hse_form_templates_select ON public.hse_form_templates FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS hse_checklist_items_select ON public.hse_checklist_items;
CREATE POLICY hse_checklist_items_select ON public.hse_checklist_items FOR SELECT TO authenticated USING (true);

-- Artículos y asignaciones: los ven los integrantes de equipos de campo y management (no los clientes); los crean los integrantes
-- de equipos de campo (el técnico los da de alta al llenar el formato) y admin; editarlos y asignarlos es de HSE (private.hse_is_hse_staff).
DROP POLICY IF EXISTS hse_assets_select ON public.hse_assets;
CREATE POLICY hse_assets_select ON public.hse_assets FOR SELECT TO authenticated
  USING ((SELECT private.hse_is_team_member()) OR (SELECT private.is_admin()));
DROP POLICY IF EXISTS hse_assets_insert ON public.hse_assets;
CREATE POLICY hse_assets_insert ON public.hse_assets FOR INSERT TO authenticated WITH CHECK ((SELECT private.hse_is_team_member()));
DROP POLICY IF EXISTS hse_assets_update ON public.hse_assets;
CREATE POLICY hse_assets_update ON public.hse_assets FOR UPDATE TO authenticated
  USING ((SELECT private.hse_is_hse_staff())) WITH CHECK ((SELECT private.hse_is_hse_staff()));

DROP POLICY IF EXISTS hse_team_assets_select ON public.hse_team_assets;
CREATE POLICY hse_team_assets_select ON public.hse_team_assets FOR SELECT TO authenticated
  USING ((SELECT private.hse_is_team_member()) OR (SELECT private.is_admin()));
DROP POLICY IF EXISTS hse_team_assets_insert ON public.hse_team_assets;
CREATE POLICY hse_team_assets_insert ON public.hse_team_assets FOR INSERT TO authenticated WITH CHECK ((SELECT private.hse_is_hse_staff()));
DROP POLICY IF EXISTS hse_team_assets_update ON public.hse_team_assets;
CREATE POLICY hse_team_assets_update ON public.hse_team_assets FOR UPDATE TO authenticated
  USING ((SELECT private.hse_is_hse_staff())) WITH CHECK ((SELECT private.hse_is_hse_staff()));

-- Entregas: private.can_write_project ya incluye a management/dev (private.is_admin), que leen todo; aprobar, anular y editar
-- fuera de las columnas del autor lo decide el trigger (solo HSE).
-- No se usa private.is_staff(): en esta base incluye al rol technician y dejaría leer todos los proyectos.
DROP POLICY IF EXISTS hse_submissions_select ON public.hse_submissions;
CREATE POLICY hse_submissions_select ON public.hse_submissions FOR SELECT TO authenticated
  USING ((SELECT private.can_write_project(project_id)));
DROP POLICY IF EXISTS hse_submissions_insert ON public.hse_submissions;
CREATE POLICY hse_submissions_insert ON public.hse_submissions FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.can_write_project(project_id)));
DROP POLICY IF EXISTS hse_submissions_update ON public.hse_submissions;
CREATE POLICY hse_submissions_update ON public.hse_submissions FOR UPDATE TO authenticated
  USING ((SELECT private.can_write_project(project_id)))
  WITH CHECK ((SELECT private.can_write_project(project_id)));

REVOKE ALL ON public.hse_form_templates, public.hse_checklist_items, public.hse_assets, public.hse_team_assets, public.hse_submissions FROM anon;
REVOKE ALL ON public.hse_form_templates, public.hse_checklist_items, public.hse_assets, public.hse_team_assets, public.hse_submissions FROM authenticated;
GRANT SELECT ON public.hse_form_templates, public.hse_checklist_items TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hse_assets, public.hse_team_assets, public.hse_submissions TO authenticated;
GRANT ALL ON public.hse_form_templates, public.hse_checklist_items, public.hse_assets, public.hse_team_assets, public.hse_submissions TO service_role;

-- ============================== 7) updated_at y auditoría ==============================
DROP TRIGGER IF EXISTS update_hse_form_templates_modtime ON public.hse_form_templates;
CREATE TRIGGER update_hse_form_templates_modtime BEFORE UPDATE ON public.hse_form_templates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.hse_form_templates;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR UPDATE OR DELETE ON public.hse_form_templates
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

DROP TRIGGER IF EXISTS update_hse_checklist_items_modtime ON public.hse_checklist_items;
CREATE TRIGGER update_hse_checklist_items_modtime BEFORE UPDATE ON public.hse_checklist_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.hse_checklist_items;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR UPDATE OR DELETE ON public.hse_checklist_items
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

DROP TRIGGER IF EXISTS update_hse_assets_modtime ON public.hse_assets;
CREATE TRIGGER update_hse_assets_modtime BEFORE UPDATE ON public.hse_assets
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.hse_assets;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR UPDATE OR DELETE ON public.hse_assets
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

DROP TRIGGER IF EXISTS update_hse_team_assets_modtime ON public.hse_team_assets;
CREATE TRIGGER update_hse_team_assets_modtime BEFORE UPDATE ON public.hse_team_assets
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.hse_team_assets;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR UPDATE OR DELETE ON public.hse_team_assets
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

DROP TRIGGER IF EXISTS update_hse_submissions_modtime ON public.hse_submissions;
CREATE TRIGGER update_hse_submissions_modtime BEFORE UPDATE ON public.hse_submissions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.hse_submissions;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR UPDATE OR DELETE ON public.hse_submissions
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();
