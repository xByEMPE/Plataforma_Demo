-- Pruebas del catálogo inicial HSE (migración 20261217102000_hse_catalog_seed.sql). Todo se revierte.
-- Uso (ver docker/local-db/hse_rehearsal.sh):
--   docker exec -i avances-local-db psql -U postgres -d prodlike -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/08_hse_catalog_seed.sql
-- Cada bloque DO imprime "OK <caso>" o lanza RAISE EXCEPTION.
BEGIN;

-- ---------- 1) Doce plantillas activas con sus valores ----------
DO $$
DECLARE n int; bad text;
BEGIN
  SELECT count(*) INTO n FROM public.hse_form_templates WHERE active;
  IF n <> 12 THEN RAISE EXCEPTION 'hse_seed_plantillas: se esperaban 12 plantillas activas y hay %', n; END IF;

  SELECT string_agg(e.code, ',') INTO bad
  FROM (VALUES
    ('SIGNOS_VITALES', '00', 'VND-F11-PLN-SST-02', 'DAILY',     'TEAM',   NULL::smallint, '20:00'::time, 'Control de signos vitales'),
    ('PLATICA',        '01', 'VND-F04-PLN-SST-02', 'DAILY',     'TEAM',   NULL,           '20:00',       'Plática de seguridad (RS)'),
    ('CABECERA',       '01', 'VND-F09-PLN-SST-02', 'PER_TOWER', 'TEAM',   NULL,           '20:00',       'Lista de verificación de instalación de cabeceras'),
    ('VEHICULO',       '00', NULL,                 'MONTHLY',   'TEAM',   6,              NULL,          'Revisión de vehículo'),
    ('EPP',            '03', 'VND-F03-PLN-SST-02', 'MONTHLY',   'PERSON', 6,              NULL,          'Revisión de equipos'),
    ('EXTINTOR',       '02', 'GS-F16-PLN-SST-02',  'MONTHLY',   'TEAM',   6,              NULL,          'Programa de revisión de los equipos contra incendios'),
    ('BOTIQUIN',       '05', 'VND-F07-PLN-SST-02', 'MONTHLY',   'TEAM',   6,              NULL,          'Revisión botiquín completo'),
    ('CUERDA',         '00', 'VND-F19-PLN-SST-02', 'MONTHLY',   'TEAM',   6,              NULL,          'Inspección de cuerda'),
    ('REEMPLAZO_EPP',  '00', NULL,                 'ON_DEMAND', 'PERSON', NULL,           NULL,          'Reemplazo de EPP'),
    ('PT',             '00', NULL,                 'DAILY',     'TEAM',   NULL,           '20:00',       'Permiso de trabajo (PT)'),
    ('JSA_AST',        '00', NULL,                 'DAILY',     'TEAM',   NULL,           '20:00',       'JSA / AST'),
    ('LOTO',           '00', NULL,                 'PER_TOWER', 'TEAM',   NULL,           '20:00',       'LOTO (bloqueo y etiquetado)')
  ) AS e(code, version, official_code, frequency, scope, due_day, due_time, title)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.hse_form_templates t
    WHERE t.code = e.code AND t.version = e.version AND t.active
      AND t.official_code IS NOT DISTINCT FROM e.official_code
      AND t.frequency = e.frequency AND t.scope = e.scope
      AND t.due_day IS NOT DISTINCT FROM e.due_day
      AND t.due_time IS NOT DISTINCT FROM e.due_time
      AND t.title = e.title);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'hse_seed_plantillas: valores distintos en %', bad; END IF;
  RAISE NOTICE 'OK hse_seed_plantillas';
END $$;

-- ---------- 2) Conteo y banderas de preguntas por plantilla ----------
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(e.code || '=' || coalesce(c.n, 0), ', ') INTO bad
  FROM (VALUES
    ('VEHICULO', 51), ('EPP', 36), ('BOTIQUIN', 34), ('CUERDA', 6), ('CABECERA', 15), ('EXTINTOR', 8),
    ('SIGNOS_VITALES', 0), ('PLATICA', 0), ('REEMPLAZO_EPP', 0), ('PT', 0), ('JSA_AST', 0), ('LOTO', 0)
  ) AS e(code, n)
  LEFT JOIN (SELECT t.code, count(i.id) AS n
             FROM public.hse_form_templates t JOIN public.hse_checklist_items i ON i.template_id = t.id
             WHERE t.active GROUP BY t.code) c ON c.code = e.code
  WHERE coalesce(c.n, 0) <> e.n;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'hse_seed_conteos: conteo distinto en %', bad; END IF;

  -- Banderas: contar sobre la plantilla activa de cada formato
  IF (SELECT count(*) FROM public.hse_checklist_items i JOIN public.hse_form_templates t ON t.id = i.template_id
      WHERE t.active AND t.code = 'VEHICULO' AND i.non_negotiable) <> 6 THEN RAISE EXCEPTION 'hse_seed_conteos: VEHICULO non_negotiable <> 6'; END IF;
  IF (SELECT count(*) FROM public.hse_checklist_items i JOIN public.hse_form_templates t ON t.id = i.template_id
      WHERE t.active AND t.code = 'VEHICULO' AND i.asks_validity) <> 5 THEN RAISE EXCEPTION 'hse_seed_conteos: VEHICULO asks_validity <> 5'; END IF;
  IF (SELECT count(*) FROM public.hse_checklist_items i JOIN public.hse_form_templates t ON t.id = i.template_id
      WHERE t.active AND t.code = 'EPP' AND i.asks_serial AND i.asks_dates) <> 36 THEN RAISE EXCEPTION 'hse_seed_conteos: EPP asks_serial/asks_dates <> 36'; END IF;
  IF (SELECT count(*) FROM public.hse_checklist_items i JOIN public.hse_form_templates t ON t.id = i.template_id
      WHERE t.active AND t.code = 'BOTIQUIN' AND i.asks_quantity) <> 34 THEN RAISE EXCEPTION 'hse_seed_conteos: BOTIQUIN asks_quantity <> 34'; END IF;
  IF (SELECT count(*) FROM public.hse_checklist_items i JOIN public.hse_form_templates t ON t.id = i.template_id
      WHERE t.active AND t.code = 'BOTIQUIN' AND i.asks_expiry) <> 10 THEN RAISE EXCEPTION 'hse_seed_conteos: BOTIQUIN asks_expiry <> 10'; END IF;
  IF (SELECT count(*) FROM public.hse_checklist_items i JOIN public.hse_form_templates t ON t.id = i.template_id
      WHERE t.active AND t.code = 'CUERDA' AND i.answer_kind = 'BVRD_NA') <> 6 THEN RAISE EXCEPTION 'hse_seed_conteos: CUERDA BVRD_NA <> 6'; END IF;
  RAISE NOTICE 'OK hse_seed_conteos';
END $$;

-- ---------- 3) Ids deterministas UUIDv5 compartidos con la app ----------
DO $$
DECLARE ns constant uuid := '0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36'; v_tpl uuid; v_item uuid;
BEGIN
  SELECT id INTO v_tpl FROM public.hse_form_templates WHERE code = 'EPP' AND version = '03';
  IF v_tpl IS DISTINCT FROM private.uuid_v5(ns, 'hse-template|EPP|03') THEN
    RAISE EXCEPTION 'hse_seed_ids_deterministas: id de EPP 03 es % y no UUIDv5', v_tpl;
  END IF;
  SELECT i.id INTO v_item FROM public.hse_checklist_items i JOIN public.hse_form_templates t ON t.id = i.template_id
   WHERE t.code = 'BOTIQUIN' AND t.version = '05' AND i.item_code = 'BOT-01';
  IF v_item IS DISTINCT FROM private.uuid_v5(ns, 'hse-item|BOTIQUIN|05|BOT-01') THEN
    RAISE EXCEPTION 'hse_seed_ids_deterministas: id de BOT-01 es % y no UUIDv5', v_item;
  END IF;
  -- Todas las preguntas siguen la fórmula
  IF EXISTS (SELECT 1 FROM public.hse_checklist_items i JOIN public.hse_form_templates t ON t.id = i.template_id
             WHERE t.active AND i.id <> private.uuid_v5(ns, 'hse-item|' || t.code || '|' || t.version || '|' || i.item_code)) THEN
    RAISE EXCEPTION 'hse_seed_ids_deterministas: hay preguntas con id fuera de la fórmula';
  END IF;
  RAISE NOTICE 'OK hse_seed_ids_deterministas';
END $$;

-- ---------- 4) Tipos de respuesta de la cabecera ----------
DO $$
DECLARE v_tpl uuid; k text; o jsonb; i int;
BEGIN
  SELECT id INTO v_tpl FROM public.hse_form_templates WHERE code = 'CABECERA' AND active;
  FOR i IN 1..15 LOOP
    SELECT answer_kind, options INTO k, o FROM public.hse_checklist_items WHERE template_id = v_tpl AND item_code = 'CAB-' || lpad(i::text, 2, '0');
    IF k IS NULL THEN RAISE EXCEPTION 'hse_seed_cabecera_tipos: falta CAB-%', i; END IF;
    IF i <= 6 AND (k <> 'OK_NOK' OR o IS NOT NULL) THEN RAISE EXCEPTION 'hse_seed_cabecera_tipos: CAB-% debe ser OK_NOK sin opciones', i; END IF;
    IF i = 7 AND (k <> 'MULTI' OR jsonb_array_length(o) <> 4) THEN RAISE EXCEPTION 'hse_seed_cabecera_tipos: CAB-07 debe ser MULTI con 4 opciones'; END IF;
    IF i = 8 AND (k <> 'MULTI' OR o <> '["Tipo canasta","Alondra","Ahorque","Otro"]'::jsonb) THEN RAISE EXCEPTION 'hse_seed_cabecera_tipos: CAB-08 opciones incorrectas (%)', o; END IF;
    IF i BETWEEN 9 AND 12 AND (k <> 'CHOICE' OR jsonb_typeof(o) <> 'array') THEN RAISE EXCEPTION 'hse_seed_cabecera_tipos: CAB-% debe ser CHOICE', i; END IF;
    IF i = 13 AND (k <> 'MULTI' OR jsonb_typeof(o) <> 'array') THEN RAISE EXCEPTION 'hse_seed_cabecera_tipos: CAB-13 debe ser MULTI'; END IF;
    IF i >= 14 AND (k <> 'TEXT' OR o IS NOT NULL) THEN RAISE EXCEPTION 'hse_seed_cabecera_tipos: CAB-% debe ser TEXT sin opciones', i; END IF;
  END LOOP;
  -- options solo en CHOICE/MULTI
  IF EXISTS (SELECT 1 FROM public.hse_checklist_items WHERE (options IS NOT NULL) <> (answer_kind IN ('CHOICE', 'MULTI'))) THEN
    RAISE EXCEPTION 'hse_seed_cabecera_tipos: options debe existir solo en CHOICE/MULTI';
  END IF;
  RAISE NOTICE 'OK hse_seed_cabecera_tipos';
END $$;

-- ---------- 5) Idempotencia: reaplicar la migración no cambia los conteos ----------
-- El INSERT ... ON CONFLICT (id) DO UPDATE vive en private.hse_seed_catalog() (la migración lo llama); aquí se corre otra vez
-- y, además, se ensucia una etiqueta para comprobar que el UPSERT la restaura.
-- (La prueba llega por stdin: no puede incluir el archivo de la migración con \ir.)
CREATE TEMP TABLE _seed_antes AS
  SELECT (SELECT count(*) FROM public.hse_form_templates) AS plantillas, (SELECT count(*) FROM public.hse_checklist_items) AS preguntas;
UPDATE public.hse_checklist_items SET label = 'x' WHERE item_code = 'BOT-01' AND template_id = private.uuid_v5('0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36', 'hse-template|BOTIQUIN|05');
SELECT private.hse_seed_catalog();
DO $$
DECLARE a record; p int; q int;
BEGIN
  SELECT * INTO a FROM _seed_antes;
  SELECT count(*) INTO p FROM public.hse_form_templates;
  SELECT count(*) INTO q FROM public.hse_checklist_items;
  IF p <> a.plantillas OR q <> a.preguntas THEN
    RAISE EXCEPTION 'hse_seed_idempotente: plantillas % -> %, preguntas % -> %', a.plantillas, p, a.preguntas, q;
  END IF;
  IF (SELECT label FROM public.hse_checklist_items WHERE item_code = 'BOT-01'
        AND template_id = private.uuid_v5('0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36', 'hse-template|BOTIQUIN|05')) = 'x' THEN
    RAISE EXCEPTION 'hse_seed_idempotente: el UPSERT no refrescó la etiqueta';
  END IF;
  RAISE NOTICE 'OK hse_seed_idempotente';
END $$;

-- ---------- 6) La siembra no reactiva un formato que el portal desactivó ----------
UPDATE public.hse_form_templates SET active = false WHERE code = 'PLATICA' AND version = '01';
SELECT private.hse_seed_catalog();
DO $$
BEGIN
  IF (SELECT active FROM public.hse_form_templates WHERE code = 'PLATICA' AND version = '01') THEN
    RAISE EXCEPTION 'hse_seed_respeta_active: la siembra reactivó PLATICA 01';
  END IF;
  RAISE NOTICE 'OK hse_seed_respeta_active';
END $$;

-- ---------- 7) Solo postgres/service_role ejecutan la siembra ----------
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_function_privilege(r, 'private.hse_seed_catalog()', 'EXECUTE') THEN
      RAISE EXCEPTION 'hse_seed_sin_execute: % puede ejecutar private.hse_seed_catalog()', r;
    END IF;
  END LOOP;
  RAISE NOTICE 'OK hse_seed_sin_execute';
END $$;

ROLLBACK;
