-- cal_07_informe_pro002.sql  (parte 1 APLICADA en avances-norm-db el 2026-12-24, reaplicada con la corrección 1 de la revisión;
-- prueba 87 parte 1 en verde)
-- Etapa 3, parte 2 de Calidad: informe de reparación VND-F01-COP-OPE-PRO-002 (spec
-- docs/superpowers/specs/2026-12-23-informe-reparacion-pro002-design.md; plan 2026-12-24-informe-reparacion-pro002, tareas 2 y 3).
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- Dos partes en el mismo archivo (cada una idempotente; se puede volver a correr completo):
--   Parte 1 (tarea 2): borrador editable del informe, foto fija de cada versión y envío (lado del técnico).
--   Parte 2 (tarea 3): revisión del coordinador, devoluciones, aceptación de Calidad y firma del cliente.
--
-- ── Parte 1 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Por qué: el informe oficial se arma con los datos de campo del daño (procesos aprobados, valores, fotos y consumos), lo corrige
-- quien lo tiene en sus manos (técnico o coordinador) sin tocar los datos de campo, y cada envío congela una foto fija (snapshot)
-- de la que se dibuja el PDF. Todo pasa por funciones SECURITY DEFINER (dueño postgres, search_path vacío) que validan permiso,
-- alcance y estado de una vez.
--
-- 1) public.service_report_drafts: un borrador por informe (report_id PK → service_reports ON DELETE CASCADE), holder
--    'tecnico' | 'coordinador' (quién lo tiene), content jsonb, return_reason (motivo de la última devolución; la escribe la
--    parte 2 y el envío lo limpia), updated_by/updated_at. RLS: lo lee el equipo del daño (private.is_damage_member), el
--    coordinador o planner de palas con el daño visible y Calidad (quality:write); nunca el cliente. authenticated solo SELECT:
--    nadie lo escribe directo. Auditado.
-- 2) service_report_versions: columnas snapshot jsonb, coordinator_approved_by (→ staff_members, como released_by),
--    coordinator_approved_at, coordinator_name, client_signer_name. Guarda private.guard_repair_report_version:
--    · en un informe de reparación la versión lleva snapshot (también para postgres: 23514) y una cuenta authenticated no la
--      inserta a mano (42501 «El informe de reparación se envía con submit_repair_report»): si no, el técnico podía saltarse el
--      borrador, el candado y la validación del daño con un POST directo, como permitía cal_01 (política
--      service_report_versions_insert). Los informes de inspección y mantenimiento siguen como en cal_01.
--    · la foto fija de una versión no cambia nunca (ni postgres): «La foto fija de una versión no cambia».
--    OJO: la prueba 29 (cal_01) recorría el circuito con un informe de reparación insertado a mano; desde cal_07 lo recorre con
--    uno de inspección (los informes de reparación se prueban en la 87).
-- 3) Quién tiene el borrador (private.holds_repair_report): holder 'tecnico' → técnico activo del equipo del daño
--    (private.is_damage_member, el mismo criterio de la app); holder 'coordinador' → coord_palas o planner_palas con el daño
--    visible (private.is_repair_report_coordinator). Y además no hay versión abierta: la última no existe o está RECHAZADO.
--    Tras enviar, holder se queda como estaba, pero nadie lo tiene hasta que la parte 2 lo devuelva.
-- 4) private.build_repair_report_content(p_damage): contenido editable armado de los datos de campo:
--    { format_version: 1, processes: [ { process_id, code, name, sort_order, date, values: [ {key, unit, value} ],
--      materials: [ {material_id, name, quantity, unit, lot} ], photos: [ {photo_id, photo_type_id, type_name, type_sort,
--      storage_path, excluded: false} ] } ], consumables: [ {material_id, name, serial: 'NA', lot, expiry: 'NA', quantity, unit} ],
--      tool_ids: [] }
--    · procesos distintos de NO_REALIZADO, en repair_processes.sort_order; date = submitted_at en la zona horaria del proyecto
--      (projects_backoffice.time_zone, por omisión America/Mexico_City), no la de la sesión.
--    · values = todas las claves de params (orden alfabético), con la unidad de repair_parameters (null si no está).
--    · materials = consumos no anulados con ese process_id, sumados por material, lote y unidad (lot null si no hay).
--    · consumables = todos los consumos no anulados del daño (los «General», sin paso, solo aquí), misma suma; lot 'NA' si no hay.
--    · photos = fotos REPAIR activas del daño y del proceso, por repair_photo_types.sort_order y hora de captura.
-- 5) private.build_repair_report_snapshot(p_report): la foto fija que congelaría el envío ahora (la usan submit y preview, así
--    que la vista previa es exactamente la versión que se enviaría). Se arma con LISTA BLANCA (nada del borrador entra si no está
--    aquí; corrección 1 de la revisión):
--    · procesos = los process_runs del daño distintos de NO_REALIZADO, en repair_processes.sort_order (NO los que diga el
--      borrador: quien lo tiene no puede quitar un proceso aprobado). Cada uno {process_id, code, name, sort_order, date, values,
--      materials, photos}; code/name/sort_order del catálogo. Del borrador solo se toma lo editable de ese proceso: date (si es
--      'AAAA-MM-DD' o null; si no, la de campo), values, materials y qué fotos quedan. Si el borrador no trae el proceso (p. ej.
--      se aprobó después de armarlo), sale completo de los datos de campo (build_repair_report_content).
--    · values: {key, unit, value}; solo claves del proceso (private.repair_value_key_allowed: repair_process_parameters del
--      proceso o una clave que ya mandó la app en sus params), valor escalar (texto, número, sí/no o null), la primera si se
--      repite; unit SIEMPRE de repair_parameters (no la del borrador).
--    · materials {material_id, name, quantity, unit, lot} y consumables {material_id, name, serial, lot, expiry, quantity, unit}:
--      material existente (name del catálogo), cantidad numérica > 0, unit/lot/serial/expiry texto o null.
--    · photos {photo_id, photo_type_id, type_name, type_sort, storage_path} (sin excluded): fotos REPAIR activas del daño y de
--      ese proceso que el borrador lista sin excluded = true; una sola vez cada una; datos y orden (tipo, captura) de la base.
--    · tool_ids: ids de herramientas activas, en su sort_order.
--    · más la cabecera armada en ese momento:
--      report { folio (service_reports.folio), code ('A-' || repair_number del daño, el «Código» del formato), version_no (la
--               siguiente), generated_at (now()) },
--      damage { repair_number, blade_serial, repair_type, damage_type (nombre), relative_humidity, ambient_temperature, severity,
--               depth, shell_side, edge_side, radius_start_mm, radius_end_mm, length_mm, width_mm, inspection_date },
--      turbine { name, model, manufacturer, tower_height_m }, blade { position, serial_number, length_m, manufacturer, model },
--      project { code, name, client_name, wind_farm_name }, technician { name },
--      tools [ { id, category, name, used } ] (las activas de public.tools en su sort_order; used = está en tool_ids).
--    · depth = coalesce(depth_mm::text, depth): la app manda depth_mm (numérico); depth (texto) es del legado.
--    · technician.name = el colaborador que finalizó el daño (repair_damages.finalized_by, el técnico que lo cerró en la app);
--      si no hay, el del último proceso enviado. No depende de quién envía ni de quién pide la vista previa.
--    · turbine: nombre de wind_turbines (o legacy_turbine_name); modelo y fabricante del catálogo del parque
--      (manufacturer_models / manufacturers, o el texto de wind_farms); tower_height_m del modelo («altura» del formato).
--      blade.manufacturer / blade.model y turbine.tower_height_m van de más respecto al plan: los pide la tabla de información
--      del formato (fabricante del componente, modelo de pala, altura).
-- 6) public.start_repair_report(p_damage) → id del informe: solo un técnico activo del equipo del daño (42501 «Solo el técnico
--    del daño inicia su informe»; también si el daño no existe o es el cliente). Daño no archivado («El daño está archivado»),
--    finalizado («El daño no está finalizado») y con ≥1 proceso, todos los distintos de NO_REALIZADO en APROBADO («El daño tiene
--    procesos sin aprobar»). Crea service_reports (reparacion, folio '<código del proyecto>/A-<repair_number>', único entre
--    proyectos) si no existe y el borrador (holder 'tecnico', contenido armado) si no existe. Bloquea la fila del daño (dos inicios
--    a la vez dan un solo informe). Sin número de reparación: «El daño no tiene número de reparación»; otro daño del mismo
--    proyecto con el mismo número: «Otro daño ya usa el folio <folio>». Llamarlo otra vez devuelve el mismo id y no toca lo
--    guardado, salvo los procesos de un borrador viejo: mientras no haya versión abierta, pone los procesos realizados del daño
--    (los que ya tenía, con sus correcciones; los nuevos, con los datos de campo; quita los que ya no cuentan).
-- 7) public.save_repair_report_draft(p_report, p_content): solo quien tiene el borrador (42501 «El informe no está en tus
--    manos»). Valida (P0001), en este orden: format_version = 1 y la forma (processes / consumables / tool_ids arreglos de
--    objetos; cada proceso con process_id numérico y values / materials / photos arreglos de objetos; key texto; excluded
--    booleano; unit / lot / serial / expiry texto o null) → «Formato del informe no reconocido»; claves fuera de la lista blanca
--    (arriba, proceso, valor, material, foto, consumible) → «El borrador tiene campos desconocidos»; procesos del daño, sin
--    NO_REALIZADO y sin repetir → «Hay procesos que no son de este daño»; que estén todos → «El borrador debe incluir todos los
--    procesos del daño»; date 'AAAA-MM-DD' real o null → «Hay fechas de proceso no válidas»; value escalar → «Hay valores que no
--    son texto, número ni sí/no»; key del proceso → «Hay valores que no son de este proceso»; sin repetir → «Hay valores repetidos
--    en un proceso»; fotos REPAIR activas del daño y de ese mismo proceso → «Hay fotos que no son de este daño»; herramientas
--    existentes y activas (números) → «Hay herramientas que no existen o no están activas»; materiales existentes → «Hay
--    materiales que no existen»; cantidades numéricas > 0 → «Las cantidades deben ser mayores que cero». No toca los datos de
--    campo. (La unidad de un valor no se valida: la foto fija la toma del catálogo.)
-- 8) public.submit_repair_report(p_report) → número de versión. Bloquea primero el daño (FOR SHARE: no se reabre mientras se
--    congela) y luego el borrador (FOR UPDATE; dos envíos a la vez: una versión y un «El informe no está en tus manos»); mismo
--    orden que start. Solo quien lo tiene; revalida el daño (las mismas reglas que start: si lo reabrieron no se envía).
--    Inserta la versión N+1 con la foto fija y created_by = quien envía (la FK apunta a staff_members):
--    · el técnico → ENVIADO_A_REVISION; aviso «Informe de reparación por revisar» al coordinador y al planner del proyecto
--      (projects_backoffice.coordinator_id / planner_id con cuenta; uno por persona).
--    · el coordinador (tras una devolución de Calidad) → ENVIADO_A_CALIDAD con coordinator_approved_by/at y coordinator_name
--      (su nombre de colaborador o de personal); aviso «Informe de reparación por aceptar» a las cuentas con rol quality.
--    Cuerpo del aviso: «<folio> · Versión <N>» (el folio ya lleva el código del proyecto); sin liga (pantallas de la tarea 6).
--    Limpia return_reason del borrador.
--    guard_report_version (cal_01) es INVOKER y deja pasar a postgres: estas funciones validan todo por su cuenta.
-- 9) public.preview_repair_report(p_report) → jsonb: la foto fija que submit congelaría ahora (misma función), sin escribir
--    nada. La pide quien tiene el borrador o un revisor: coord_palas / planner_palas con el daño visible, o quality:write. Nunca
--    el cliente. Si no: 42501 «Sin permiso para ver este informe». No valida el estado del daño (eso lo hace el envío).
-- Los constructores (4 y 5) no los ejecuta ninguna cuenta: leen todo sin RLS.
--
-- Pruebas: docker/local-db/tests/87_cal_07_informe_pro002.sql

BEGIN;

-- ═══ Parte 1: borrador y envío ═════════════════════════════════════════════════════════════════════════════════════════════

-- 1) Borrador ------------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_report_drafts (
  report_id     uuid PRIMARY KEY REFERENCES public.service_reports (id) ON DELETE CASCADE,
  holder        text NOT NULL CHECK (holder IN ('tecnico', 'coordinador')),
  content       jsonb NOT NULL,
  return_reason text,
  updated_by    uuid,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- 2) Columnas de la versión -------------------------------------------------------------------------------------------------------
ALTER TABLE public.service_report_versions
  ADD COLUMN IF NOT EXISTS snapshot jsonb,
  ADD COLUMN IF NOT EXISTS coordinator_approved_by uuid REFERENCES public.staff_members (user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS coordinator_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS coordinator_name text,
  ADD COLUMN IF NOT EXISTS client_signer_name text;

-- 3) Ayudas de acceso ------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.report_damage_id(p_report uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT r.repair_damage_id FROM public.service_reports r WHERE r.id = p_report;
$$;

-- Coordinador de palas (o planner de palas) que ve el daño
CREATE OR REPLACE FUNCTION private.is_repair_report_coordinator(p_damage uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT ((SELECT private.has_role('coord_palas')) OR (SELECT private.has_role('planner_palas')))
     AND p_damage IN (SELECT private.visible_damage_ids());
$$;

-- Tiene el borrador en sus manos: es de su lado (holder) y no hay una versión abierta (la última no existe o fue RECHAZADO)
CREATE OR REPLACE FUNCTION private.holds_repair_report(p_report uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.service_report_drafts dr JOIN public.service_reports r ON r.id = dr.report_id
     WHERE dr.report_id = p_report
       AND NOT (SELECT private.has_role('client'))
       AND coalesce((SELECT v.status FROM public.service_report_versions v WHERE v.report_id = p_report
                      ORDER BY v.version_no DESC LIMIT 1), 'RECHAZADO') = 'RECHAZADO'
       AND CASE dr.holder WHEN 'tecnico' THEN private.is_damage_member(r.repair_damage_id)
                          WHEN 'coordinador' THEN private.is_repair_report_coordinator(r.repair_damage_id)
                          ELSE false END);
$$;

-- El daño está listo para su informe (mismas reglas y mensajes que release_repair_damage de cal_05)
CREATE OR REPLACE FUNCTION private.assert_repair_report_ready(p_damage uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_status text;
  v_archived boolean;
BEGIN
  SELECT d.status, d.is_archived INTO v_status, v_archived FROM public.repair_damages d WHERE d.id = p_damage;
  IF v_archived THEN
    RAISE EXCEPTION 'El daño está archivado' USING ERRCODE = 'P0001';
  END IF;
  IF v_status IS DISTINCT FROM 'finalizado' THEN
    RAISE EXCEPTION 'El daño no está finalizado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.process_runs r WHERE r.damage_id = p_damage AND r.status NOT IN ('APROBADO', 'NO_REALIZADO'))
     OR NOT EXISTS (SELECT 1 FROM public.process_runs r WHERE r.damage_id = p_damage AND r.status = 'APROBADO') THEN
    RAISE EXCEPTION 'El daño tiene procesos sin aprobar' USING ERRCODE = 'P0001';
  END IF;
END $$;

-- 4) Contenido editable armado de los datos de campo ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.build_repair_report_content(p_damage uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  WITH d AS (
    SELECT d.id, coalesce(p.time_zone, 'America/Mexico_City') AS tz
      FROM public.repair_damages d JOIN public.projects_backoffice p ON p.id = d.project_id
     WHERE d.id = p_damage
  ), cons AS (   -- consumos no anulados, sumados por paso, material, lote y unidad
    SELECT c.process_id, c.material_id, m.name, c.lot_serial, c.unit, sum(c.quantity) AS quantity
      FROM public.repair_material_consumptions c JOIN public.materials m ON m.id = c.material_id
     WHERE c.damage_id = p_damage AND NOT c.voided
     GROUP BY c.process_id, c.material_id, m.name, c.lot_serial, c.unit
  )
  SELECT jsonb_build_object(
    'format_version', 1,
    'processes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'process_id', rp.id, 'code', rp.code, 'name', rp.name, 'sort_order', rp.sort_order,
               'date', (r.submitted_at AT TIME ZONE d.tz)::date,
               'values', coalesce((SELECT jsonb_agg(jsonb_build_object('key', e.key, 'unit', par.unit, 'value', e.value) ORDER BY e.key)
                                     FROM jsonb_each(r.params) e
                                     LEFT JOIN public.repair_parameters par ON par.parameter_code = e.key), '[]'::jsonb),
               'materials', coalesce((SELECT jsonb_agg(jsonb_build_object('material_id', c.material_id, 'name', c.name,
                                                                          'quantity', c.quantity, 'unit', c.unit, 'lot', c.lot_serial)
                                                       ORDER BY c.name, c.lot_serial, c.unit)
                                        FROM cons c WHERE c.process_id = r.process_id), '[]'::jsonb),
               'photos', coalesce((SELECT jsonb_agg(jsonb_build_object('photo_id', ph.id, 'photo_type_id', ph.photo_type_id,
                                                                       'type_name', pt.name, 'type_sort', pt.sort_order,
                                                                       'storage_path', ph.storage_path, 'excluded', false)
                                                    ORDER BY pt.sort_order, ph.captured_at, ph.id)
                                     FROM public.photos ph JOIN public.repair_photo_types pt ON pt.id = ph.photo_type_id
                                    WHERE ph.damage_id = p_damage AND ph.process_id = r.process_id
                                      AND ph.context = 'REPAIR' AND ph.is_active), '[]'::jsonb))
             ORDER BY rp.sort_order)
        FROM public.process_runs r JOIN public.repair_processes rp ON rp.id = r.process_id
       WHERE r.damage_id = p_damage AND r.status <> 'NO_REALIZADO'), '[]'::jsonb),
    'consumables', coalesce((
      SELECT jsonb_agg(jsonb_build_object('material_id', x.material_id, 'name', x.name, 'serial', 'NA',
                                          'lot', coalesce(x.lot_serial, 'NA'), 'expiry', 'NA', 'quantity', x.quantity, 'unit', x.unit)
                       ORDER BY x.name, x.lot_serial, x.unit)
        FROM (SELECT c.material_id, c.name, c.lot_serial, c.unit, sum(c.quantity) AS quantity
                FROM cons c GROUP BY c.material_id, c.name, c.lot_serial, c.unit) x), '[]'::jsonb),
    'tool_ids', '[]'::jsonb)
  FROM d;
$$;

-- 5a) Ayudas de forma (puras) y de valores ----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.json_array_or_empty(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN jsonb_typeof(p) = 'array' THEN p ELSE '[]'::jsonb END;
$$;

CREATE OR REPLACE FUNCTION private.json_string_or_null(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN jsonb_typeof(p) = 'string' THEN p ELSE 'null'::jsonb END;
$$;

-- Texto 'AAAA-MM-DD' que es una fecha real
CREATE OR REPLACE FUNCTION private.is_iso_date(p jsonb) RETURNS boolean
LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT CASE WHEN jsonb_typeof(p) = 'string' AND (p #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
              THEN pg_input_is_valid(p #>> '{}', 'date') ELSE false END;
$$;

-- Un valor pertenece al proceso si su clave es parámetro del proceso en el catálogo (repair_process_parameters) o ya viene en
-- los params que mandó la app para ese proceso del daño (así un borrador armado de los datos de campo siempre se puede guardar)
CREATE OR REPLACE FUNCTION private.repair_value_key_allowed(p_damage uuid, p_process numeric, p_key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.repair_process_parameters x WHERE x.process_id::numeric = p_process AND x.parameter_code = p_key)
      OR EXISTS (SELECT 1 FROM public.process_runs r
                  WHERE r.damage_id = p_damage AND r.process_id::numeric = p_process AND r.params ? p_key);
$$;

-- 5) Foto fija: procesos realizados del daño + partes editables del borrador (lista blanca) + cabecera de ese momento ------------
CREATE OR REPLACE FUNCTION private.build_repair_report_snapshot(p_report uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_content jsonb;
  v_damage uuid;
  v_folio text;
  v_next integer;
  v_field jsonb;
  v_tool_ids jsonb;
  v_processes jsonb;
  v_consumables jsonb;
  v_header jsonb;
BEGIN
  SELECT dr.content, r.repair_damage_id, r.folio INTO v_content, v_damage, v_folio
    FROM public.service_report_drafts dr JOIN public.service_reports r ON r.id = dr.report_id
   WHERE dr.report_id = p_report;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_next := coalesce((SELECT max(v.version_no) FROM public.service_report_versions v WHERE v.report_id = p_report), 0) + 1;
  v_field := private.build_repair_report_content(v_damage);

  -- herramientas: solo ids de herramientas activas, en su sort_order
  SELECT coalesce(jsonb_agg(tl.id ORDER BY tl.sort_order, tl.id), '[]'::jsonb) INTO v_tool_ids
    FROM public.tools tl
   WHERE tl.is_active
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(private.json_array_or_empty(v_content -> 'tool_ids')) x
                  WHERE CASE WHEN jsonb_typeof(x) = 'number' THEN (x #>> '{}')::numeric = tl.id ELSE false END);

  -- procesos: los realizados del daño (no los que diga el borrador), en el orden del catálogo. De cada uno, el borrador solo
  -- aporta la fecha, los valores, los materiales y qué fotos quedan; si el borrador no lo trae, todo sale de los datos de campo.
  WITH pr AS (
    SELECT rp.id, rp.code, rp.name, rp.sort_order,
           (SELECT y.p FROM jsonb_array_elements(private.json_array_or_empty(v_content -> 'processes')) WITH ORDINALITY y(p, o)
             WHERE jsonb_typeof(y.p) = 'object'
               AND CASE WHEN jsonb_typeof(y.p -> 'process_id') = 'number' THEN (y.p ->> 'process_id')::numeric = rp.id ELSE false END
             ORDER BY y.o LIMIT 1) AS e,
           (SELECT fp FROM jsonb_array_elements(v_field -> 'processes') fp WHERE (fp ->> 'process_id')::integer = rp.id) AS f
      FROM public.process_runs r JOIN public.repair_processes rp ON rp.id = r.process_id
     WHERE r.damage_id = v_damage AND r.status <> 'NO_REALIZADO'
  ), x AS (
    SELECT pr.id, pr.code, pr.name, pr.sort_order, pr.f, coalesce(pr.e, pr.f) AS e FROM pr
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'process_id', x.id, 'code', x.code, 'name', x.name, 'sort_order', x.sort_order,
           'date', CASE WHEN private.is_iso_date(x.e -> 'date') OR x.e -> 'date' = 'null'::jsonb THEN x.e -> 'date'
                        ELSE x.f -> 'date' END,
           -- valores: clave del proceso, valor escalar, sin repetir; la unidad siempre del catálogo
           'values', coalesce((
              SELECT jsonb_agg(jsonb_build_object('key', v.k, 'unit', par.unit, 'value', v.val) ORDER BY v.o)
                FROM (SELECT DISTINCT ON (z.ve ->> 'key') z.ve ->> 'key' AS k, coalesce(z.ve -> 'value', 'null'::jsonb) AS val, z.o
                        FROM jsonb_array_elements(private.json_array_or_empty(x.e -> 'values')) WITH ORDINALITY z(ve, o)
                       WHERE jsonb_typeof(z.ve) = 'object' AND jsonb_typeof(z.ve -> 'key') = 'string'
                         AND coalesce(jsonb_typeof(z.ve -> 'value'), 'null') IN ('string', 'number', 'boolean', 'null')
                         AND private.repair_value_key_allowed(v_damage, x.id, z.ve ->> 'key')
                       ORDER BY z.ve ->> 'key', z.o) v
                LEFT JOIN public.repair_parameters par ON par.parameter_code = v.k), '[]'::jsonb),
           -- materiales: existentes, cantidad > 0; nombre del catálogo
           'materials', coalesce((
              SELECT jsonb_agg(jsonb_build_object('material_id', mat.id, 'name', mat.name, 'quantity', m.e -> 'quantity',
                                                  'unit', private.json_string_or_null(m.e -> 'unit'),
                                                  'lot', private.json_string_or_null(m.e -> 'lot')) ORDER BY m.o)
                FROM jsonb_array_elements(private.json_array_or_empty(x.e -> 'materials')) WITH ORDINALITY m(e, o)
                JOIN public.materials mat ON mat.id = private.try_uuid(m.e ->> 'material_id')
               WHERE CASE WHEN jsonb_typeof(m.e -> 'quantity') = 'number' THEN (m.e ->> 'quantity')::numeric > 0 ELSE false END),
              '[]'::jsonb),
           -- fotos: las activas REPAIR del daño y de ese proceso que el borrador lista sin excluir (una vez cada una)
           'photos', coalesce((
              SELECT jsonb_agg(jsonb_build_object('photo_id', ph.id, 'photo_type_id', ph.photo_type_id, 'type_name', pt.name,
                                                  'type_sort', pt.sort_order, 'storage_path', ph.storage_path)
                               ORDER BY pt.sort_order, ph.captured_at, ph.id)
                FROM public.photos ph JOIN public.repair_photo_types pt ON pt.id = ph.photo_type_id
               WHERE ph.damage_id = v_damage AND ph.process_id = x.id AND ph.context = 'REPAIR' AND ph.is_active
                 -- (alias con columna explícita: un «f» suelto se resolvería como la columna x.f de afuera)
                 AND ph.id IN (SELECT private.try_uuid(fx.e ->> 'photo_id')
                                 FROM jsonb_array_elements(private.json_array_or_empty(x.e -> 'photos')) fx(e)
                                WHERE fx.e -> 'excluded' IS DISTINCT FROM 'true'::jsonb)), '[]'::jsonb))
         ORDER BY x.sort_order), '[]'::jsonb)
    INTO v_processes
    FROM x;

  SELECT coalesce(jsonb_agg(jsonb_build_object('material_id', mat.id, 'name', mat.name,
                                               'serial', private.json_string_or_null(c.e -> 'serial'),
                                               'lot', private.json_string_or_null(c.e -> 'lot'),
                                               'expiry', private.json_string_or_null(c.e -> 'expiry'),
                                               'quantity', c.e -> 'quantity', 'unit', private.json_string_or_null(c.e -> 'unit'))
                            ORDER BY c.o), '[]'::jsonb)
    INTO v_consumables
    FROM jsonb_array_elements(private.json_array_or_empty(v_content -> 'consumables')) WITH ORDINALITY c(e, o)
    JOIN public.materials mat ON mat.id = private.try_uuid(c.e ->> 'material_id')
   WHERE CASE WHEN jsonb_typeof(c.e -> 'quantity') = 'number' THEN (c.e ->> 'quantity')::numeric > 0 ELSE false END;

  SELECT jsonb_build_object(
    'report', jsonb_build_object('folio', v_folio, 'code', 'A-' || nullif(btrim(d.repair_number), ''), 'version_no', v_next,
                                 'generated_at', now()),
    'damage', jsonb_build_object(
      'repair_number', d.repair_number, 'blade_serial', d.blade_serial, 'repair_type', d.repair_type, 'damage_type', dt.name,
      'relative_humidity', d.relative_humidity, 'ambient_temperature', d.ambient_temperature, 'severity', d.severity,
      'depth', coalesce(d.depth_mm::text, d.depth), 'shell_side', d.shell_side, 'edge_side', d.edge_side,
      'radius_start_mm', d.radius_start_mm, 'radius_end_mm', d.radius_end_mm, 'length_mm', d.length_mm, 'width_mm', d.width_mm,
      'inspection_date', d.inspection_date),
    'turbine', jsonb_build_object('name', coalesce(t.name, d.legacy_turbine_name), 'model', coalesce(mm.model, wf.wtg_model),
                                  'manufacturer', coalesce(mf.name, wf.manufacturer), 'tower_height_m', mm.tower_height_m),
    'blade', jsonb_build_object('position', d.blade_position, 'serial_number', b.serial_number, 'length_m', b.length_m,
                                'manufacturer', b.manufacturer, 'model', b.model),
    'project', jsonb_build_object('code', p.code, 'name', p.name, 'client_name', co.name, 'wind_farm_name', wf.name),
    'technician', jsonb_build_object('name', (
      SELECT c.full_name FROM public.collaborators c
       WHERE c.id = coalesce(d.finalized_by, (SELECT r.collaborator_id FROM public.process_runs r
                                               WHERE r.damage_id = d.id AND r.status <> 'NO_REALIZADO' AND r.collaborator_id IS NOT NULL
                                               ORDER BY r.submitted_at DESC NULLS LAST, r.id LIMIT 1)))),
    'tools', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', tl.id, 'category', tl.category, 'name', tl.name, 'used', v_tool_ids @> to_jsonb(tl.id))
                       ORDER BY tl.sort_order, tl.id)
        FROM public.tools tl WHERE tl.is_active), '[]'::jsonb))
    INTO v_header
    FROM public.repair_damages d
    JOIN public.projects_backoffice p ON p.id = d.project_id
    LEFT JOIN public.repair_damage_types dt ON dt.id = d.damage_type_id
    LEFT JOIN public.wind_turbines t ON t.id = d.turbine_id
    LEFT JOIN public.wind_farms wf ON wf.id = coalesce(t.farm_id, d.wind_farm_id, p.wind_farm_id)
    LEFT JOIN public.manufacturer_models mm ON mm.id = wf.wtg_model_id
    LEFT JOIN public.manufacturers mf ON mf.id = coalesce(mm.manufacturer_id, wf.manufacturer_id)
    LEFT JOIN public.wind_turbine_blades b ON b.id = d.blade_id
    LEFT JOIN public.companies co ON co.id = p.client_id
   WHERE d.id = v_damage;

  RETURN jsonb_build_object('format_version', 1, 'processes', v_processes, 'consumables', v_consumables, 'tool_ids', v_tool_ids)
         || v_header;
END $$;

-- 6) Iniciar el informe ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.start_repair_report(p_damage uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_number text;
  v_project_code text;
  v_folio text;
  v_report uuid;
  v_content jsonb;
  v_merged jsonb;
BEGIN
  SELECT nullif(btrim(d.repair_number), ''), p.code INTO v_number, v_project_code
    FROM public.repair_damages d JOIN public.projects_backoffice p ON p.id = d.project_id
   WHERE d.id = p_damage
     FOR UPDATE OF d;
  IF NOT FOUND OR NOT private.is_damage_member(p_damage) OR (SELECT private.has_role('client')) THEN
    RAISE EXCEPTION 'Solo el técnico del daño inicia su informe' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_repair_report_ready(p_damage);

  SELECT r.id INTO v_report FROM public.service_reports r WHERE r.repair_damage_id = p_damage;
  IF v_report IS NULL THEN
    IF v_number IS NULL THEN
      RAISE EXCEPTION 'El daño no tiene número de reparación' USING ERRCODE = 'P0001';
    END IF;
    v_folio := v_project_code || '/A-' || v_number;
    BEGIN
      INSERT INTO public.service_reports (repair_damage_id, report_type, folio)
      VALUES (p_damage, 'reparacion', v_folio)
      RETURNING id INTO v_report;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'Otro daño ya usa el folio %', v_folio USING ERRCODE = 'P0001';
    END;
  END IF;

  INSERT INTO public.service_report_drafts (report_id, holder, content, updated_by)
  VALUES (v_report, 'tecnico', private.build_repair_report_content(p_damage), (SELECT auth.uid()))
  ON CONFLICT (report_id) DO NOTHING;

  -- Borrador viejo (un proceso se aprobó o dejó de contar después de armarlo): mientras no haya versión abierta, se ponen los
  -- procesos realizados del daño en el orden del catálogo, cada uno con lo que ya tenía el borrador o, si es nuevo, con los
  -- datos de campo. Lo demás del borrador no cambia.
  SELECT dr.content INTO v_content FROM public.service_report_drafts dr WHERE dr.report_id = v_report FOR UPDATE;
  IF coalesce((SELECT v.status FROM public.service_report_versions v WHERE v.report_id = v_report
                ORDER BY v.version_no DESC LIMIT 1), 'RECHAZADO') = 'RECHAZADO' THEN
    SELECT coalesce(jsonb_agg(coalesce(
             (SELECT y.p FROM jsonb_array_elements(private.json_array_or_empty(v_content -> 'processes')) WITH ORDINALITY y(p, o)
               WHERE jsonb_typeof(y.p) = 'object'
                 AND CASE WHEN jsonb_typeof(y.p -> 'process_id') = 'number'
                          THEN (y.p ->> 'process_id')::numeric = (fp.e ->> 'process_id')::numeric ELSE false END
               ORDER BY y.o LIMIT 1),
             fp.e) ORDER BY fp.o), '[]'::jsonb)
      INTO v_merged
      FROM jsonb_array_elements(private.build_repair_report_content(p_damage) -> 'processes') WITH ORDINALITY fp(e, o);
    IF v_merged IS DISTINCT FROM v_content -> 'processes' THEN
      UPDATE public.service_report_drafts
         SET content = jsonb_set(content, '{processes}', v_merged), updated_by = (SELECT auth.uid()), updated_at = now()
       WHERE report_id = v_report;
    END IF;
  END IF;
  RETURN v_report;
END $$;

-- 7) Guardar el borrador ---------------------------------------------------------------------------------------------------------
-- El orden importa: cada paso recorre solo lo que el anterior ya garantizó (jsonb_object_keys / jsonb_array_elements fallan con
-- otro tipo). Los cast van dentro de CASE (SQL no garantiza el orden de evaluación de OR / AND).
CREATE OR REPLACE FUNCTION private.assert_repair_report_content(p_damage uuid, p_content jsonb) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  -- a) forma de arriba
  IF p_content IS NULL OR jsonb_typeof(p_content) <> 'object' OR p_content -> 'format_version' IS DISTINCT FROM '1'::jsonb
     OR jsonb_typeof(p_content -> 'processes') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_content -> 'consumables') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_content -> 'tool_ids') IS DISTINCT FROM 'array'
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p WHERE jsonb_typeof(p) <> 'object')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'consumables') c WHERE jsonb_typeof(c) <> 'object') THEN
    RAISE EXCEPTION 'Formato del informe no reconocido' USING ERRCODE = 'P0001';
  END IF;
  -- b) claves conocidas arriba, en cada proceso y en cada consumible
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_content) k WHERE k NOT IN ('format_version', 'processes', 'consumables', 'tool_ids'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_object_keys(p) k
                 WHERE k NOT IN ('process_id', 'code', 'name', 'sort_order', 'date', 'values', 'materials', 'photos'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'consumables') c, jsonb_object_keys(c) k
                 WHERE k NOT IN ('material_id', 'name', 'serial', 'lot', 'expiry', 'quantity', 'unit')) THEN
    RAISE EXCEPTION 'El borrador tiene campos desconocidos' USING ERRCODE = 'P0001';
  END IF;
  -- c) forma de cada proceso y de sus listas
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p
              WHERE jsonb_typeof(p -> 'process_id') IS DISTINCT FROM 'number'
                 OR jsonb_typeof(p -> 'values') IS DISTINCT FROM 'array' OR jsonb_typeof(p -> 'materials') IS DISTINCT FROM 'array'
                 OR jsonb_typeof(p -> 'photos') IS DISTINCT FROM 'array')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p,
                     jsonb_array_elements(private.json_array_or_empty(p -> 'values') || private.json_array_or_empty(p -> 'materials')
                                          || private.json_array_or_empty(p -> 'photos')) e
                 WHERE jsonb_typeof(e) <> 'object') THEN
    RAISE EXCEPTION 'Formato del informe no reconocido' USING ERRCODE = 'P0001';
  END IF;
  -- d) claves conocidas en valores, materiales y fotos
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'values') v, jsonb_object_keys(v) k
              WHERE k NOT IN ('key', 'unit', 'value'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'materials') m,
                     jsonb_object_keys(m) k
                 WHERE k NOT IN ('material_id', 'name', 'quantity', 'unit', 'lot'))
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'photos') f, jsonb_object_keys(f) k
                 WHERE k NOT IN ('photo_id', 'photo_type_id', 'type_name', 'type_sort', 'storage_path', 'excluded')) THEN
    RAISE EXCEPTION 'El borrador tiene campos desconocidos' USING ERRCODE = 'P0001';
  END IF;
  -- e) tipos de lo que se copia a la foto fija
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'values') v
              WHERE jsonb_typeof(v -> 'key') IS DISTINCT FROM 'string')
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'photos') f
                 WHERE f ? 'excluded' AND jsonb_typeof(f -> 'excluded') <> 'boolean')
     OR EXISTS (SELECT 1 FROM (SELECT m FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'materials') m
                               UNION ALL SELECT c FROM jsonb_array_elements(p_content -> 'consumables') c) x(m),
                     unnest(ARRAY['unit', 'lot', 'serial', 'expiry']) k
                 WHERE x.m ? k AND jsonb_typeof(x.m -> k) NOT IN ('string', 'null')) THEN
    RAISE EXCEPTION 'Formato del informe no reconocido' USING ERRCODE = 'P0001';
  END IF;

  -- f) procesos: del daño, realizados, sin repetir; y todos
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p
              WHERE NOT EXISTS (SELECT 1 FROM public.process_runs r
                                 WHERE r.damage_id = p_damage AND r.status <> 'NO_REALIZADO'
                                   AND r.process_id::numeric = (p ->> 'process_id')::numeric))
     OR (SELECT count(*) <> count(DISTINCT (p ->> 'process_id')::numeric) FROM jsonb_array_elements(p_content -> 'processes') p) THEN
    RAISE EXCEPTION 'Hay procesos que no son de este daño' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.process_runs r
              WHERE r.damage_id = p_damage AND r.status <> 'NO_REALIZADO'
                AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p
                                 WHERE (p ->> 'process_id')::numeric = r.process_id)) THEN
    RAISE EXCEPTION 'El borrador debe incluir todos los procesos del daño' USING ERRCODE = 'P0001';
  END IF;

  -- g) fecha de cada proceso: 'AAAA-MM-DD' o null
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p
              WHERE p ? 'date' AND p -> 'date' <> 'null'::jsonb AND NOT private.is_iso_date(p -> 'date')) THEN
    RAISE EXCEPTION 'Hay fechas de proceso no válidas' USING ERRCODE = 'P0001';
  END IF;

  -- h) valores: escalares, del proceso y sin repetir
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'values') v
              WHERE v ? 'value' AND jsonb_typeof(v -> 'value') NOT IN ('string', 'number', 'boolean', 'null')) THEN
    RAISE EXCEPTION 'Hay valores que no son texto, número ni sí/no' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'values') v
              WHERE NOT private.repair_value_key_allowed(p_damage, (p ->> 'process_id')::numeric, v ->> 'key')) THEN
    RAISE EXCEPTION 'Hay valores que no son de este proceso' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'values') v
              GROUP BY p ->> 'process_id', v ->> 'key' HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Hay valores repetidos en un proceso' USING ERRCODE = 'P0001';
  END IF;

  -- i) fotos: REPAIR activas del daño y del mismo proceso
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'photos') f
              WHERE NOT EXISTS (SELECT 1 FROM public.photos ph
                                 WHERE ph.id = private.try_uuid(f ->> 'photo_id') AND ph.damage_id = p_damage
                                   AND ph.context = 'REPAIR' AND ph.is_active
                                   AND ph.process_id::numeric = (p ->> 'process_id')::numeric)) THEN
    RAISE EXCEPTION 'Hay fotos que no son de este daño' USING ERRCODE = 'P0001';
  END IF;

  -- j) herramientas activas del catálogo
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_content -> 'tool_ids') x
              WHERE CASE WHEN jsonb_typeof(x) = 'number'
                         THEN NOT EXISTS (SELECT 1 FROM public.tools tl WHERE tl.is_active AND tl.id::numeric = (x #>> '{}')::numeric)
                         ELSE true END) THEN
    RAISE EXCEPTION 'Hay herramientas que no existen o no están activas' USING ERRCODE = 'P0001';
  END IF;

  -- k) materiales y cantidades (por paso y lista final)
  IF EXISTS (SELECT 1 FROM (SELECT m FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'materials') m
                            UNION ALL SELECT c FROM jsonb_array_elements(p_content -> 'consumables') c) x(m)
              WHERE NOT EXISTS (SELECT 1 FROM public.materials mat WHERE mat.id = private.try_uuid(x.m ->> 'material_id'))) THEN
    RAISE EXCEPTION 'Hay materiales que no existen' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM (SELECT m FROM jsonb_array_elements(p_content -> 'processes') p, jsonb_array_elements(p -> 'materials') m
                            UNION ALL SELECT c FROM jsonb_array_elements(p_content -> 'consumables') c) x(m)
              WHERE CASE WHEN jsonb_typeof(x.m -> 'quantity') = 'number' THEN (x.m ->> 'quantity')::numeric <= 0 ELSE true END) THEN
    RAISE EXCEPTION 'Las cantidades deben ser mayores que cero' USING ERRCODE = 'P0001';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.save_repair_report_draft(p_report uuid, p_content jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  PERFORM 1 FROM public.service_report_drafts dr WHERE dr.report_id = p_report FOR UPDATE;
  IF NOT FOUND OR NOT private.holds_repair_report(p_report) THEN
    RAISE EXCEPTION 'El informe no está en tus manos' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_repair_report_content(private.report_damage_id(p_report), p_content);
  UPDATE public.service_report_drafts
     SET content = p_content, updated_by = (SELECT auth.uid()), updated_at = now()
   WHERE report_id = p_report;
END $$;

-- 8) Enviar: congela la versión N+1 ----------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_repair_report(p_report uuid) RETURNS smallint
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_holder text;
  v_uid uuid := (SELECT auth.uid());
  v_damage uuid := private.report_damage_id(p_report);
  v_snapshot jsonb;
  v_next smallint;
  v_body text;
BEGIN
  -- primero el daño (FOR SHARE: nadie lo reabre mientras se congela) y luego el borrador: el mismo orden que start
  PERFORM 1 FROM public.repair_damages d WHERE d.id = v_damage FOR SHARE;
  SELECT dr.holder INTO v_holder FROM public.service_report_drafts dr WHERE dr.report_id = p_report FOR UPDATE;
  IF NOT FOUND OR NOT private.holds_repair_report(p_report) THEN
    RAISE EXCEPTION 'El informe no está en tus manos' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_repair_report_ready(v_damage);

  v_snapshot := private.build_repair_report_snapshot(p_report);
  v_next := (v_snapshot #>> '{report,version_no}')::smallint;

  IF v_holder = 'tecnico' THEN
    INSERT INTO public.service_report_versions (report_id, version_no, status, created_by, snapshot)
    VALUES (p_report, v_next, 'ENVIADO_A_REVISION', v_uid, v_snapshot);
  ELSE
    INSERT INTO public.service_report_versions (report_id, version_no, status, created_by, snapshot, coordinator_approved_by,
                                                coordinator_approved_at, coordinator_name)
    VALUES (p_report, v_next, 'ENVIADO_A_CALIDAD', v_uid, v_snapshot, v_uid, now(),
            coalesce((SELECT c.full_name FROM public.collaborators c WHERE c.user_id = v_uid),
                     (SELECT s.full_name FROM public.staff_members s WHERE s.user_id = v_uid)));
  END IF;

  UPDATE public.service_report_drafts SET return_reason = NULL, updated_by = v_uid, updated_at = now() WHERE report_id = p_report;

  v_body := concat_ws(' · ', v_snapshot #>> '{report,folio}', 'Versión ' || v_next);
  IF v_holder = 'tecnico' THEN
    PERFORM private.notify_user(u.user_id, 'sistema', 'Informe de reparación por revisar', v_body, NULL)
       FROM (SELECT DISTINCT c.user_id FROM public.projects_backoffice p
               JOIN public.collaborators c ON c.id IN (p.coordinator_id, p.planner_id)
              WHERE p.id = private.damage_project_id(v_damage) AND c.user_id IS NOT NULL) u;
  ELSE
    PERFORM private.notify_user(u.user_id, 'sistema', 'Informe de reparación por aceptar', v_body, NULL)
       FROM (SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role_key = 'quality') u;
  END IF;
  RETURN v_next;
END $$;

-- 9) Vista previa: la foto fija que el envío congelaría ahora, sin escribir nada --------------------------------------------------
CREATE OR REPLACE FUNCTION public.preview_repair_report(p_report uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_damage uuid := private.report_damage_id(p_report);
BEGIN
  IF v_damage IS NULL OR (SELECT private.has_role('client'))
     OR NOT EXISTS (SELECT 1 FROM public.service_report_drafts dr WHERE dr.report_id = p_report)
     OR NOT (private.holds_repair_report(p_report) OR private.is_repair_report_coordinator(v_damage)
             OR (SELECT private.has_permission('quality', 'write'))) THEN
    RAISE EXCEPTION 'Sin permiso para ver este informe' USING ERRCODE = '42501';
  END IF;
  RETURN private.build_repair_report_snapshot(p_report);
END $$;

-- 2b) Guarda de la versión de reparación (después de private.guard_report_version de cal_01, por nombre) --------------------------
CREATE OR REPLACE FUNCTION private.guard_repair_report_version() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.snapshot IS DISTINCT FROM OLD.snapshot THEN
      RAISE EXCEPTION 'La foto fija de una versión no cambia' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF private.report_damage_id(NEW.report_id) IS NOT NULL THEN   -- informe de reparación
    IF current_user = 'authenticated' THEN
      RAISE EXCEPTION 'El informe de reparación se envía con submit_repair_report' USING ERRCODE = '42501';
    END IF;
    IF NEW.snapshot IS NULL THEN
      RAISE EXCEPTION 'La versión del informe de reparación lleva su foto fija' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS service_report_versions_guard_repair ON public.service_report_versions;
CREATE TRIGGER service_report_versions_guard_repair BEFORE INSERT OR UPDATE ON public.service_report_versions
  FOR EACH ROW EXECUTE FUNCTION private.guard_repair_report_version();

-- Dueño, ejecución y RLS ---------------------------------------------------------------------------------------------------------
ALTER FUNCTION private.report_damage_id(uuid) OWNER TO postgres;
ALTER FUNCTION private.is_repair_report_coordinator(uuid) OWNER TO postgres;
ALTER FUNCTION private.holds_repair_report(uuid) OWNER TO postgres;
ALTER FUNCTION private.assert_repair_report_ready(uuid) OWNER TO postgres;
ALTER FUNCTION private.assert_repair_report_content(uuid, jsonb) OWNER TO postgres;
ALTER FUNCTION private.build_repair_report_content(uuid) OWNER TO postgres;
ALTER FUNCTION private.build_repair_report_snapshot(uuid) OWNER TO postgres;
ALTER FUNCTION private.json_array_or_empty(jsonb) OWNER TO postgres;
ALTER FUNCTION private.json_string_or_null(jsonb) OWNER TO postgres;
ALTER FUNCTION private.is_iso_date(jsonb) OWNER TO postgres;
ALTER FUNCTION private.repair_value_key_allowed(uuid, numeric, text) OWNER TO postgres;
ALTER FUNCTION public.start_repair_report(uuid) OWNER TO postgres;
ALTER FUNCTION public.save_repair_report_draft(uuid, jsonb) OWNER TO postgres;
ALTER FUNCTION public.submit_repair_report(uuid) OWNER TO postgres;
ALTER FUNCTION public.preview_repair_report(uuid) OWNER TO postgres;

-- Las de la RLS (y del guarda, que corre como authenticated) las ejecuta authenticated; las demás solo las funciones de arriba
REVOKE ALL ON FUNCTION private.report_damage_id(uuid), private.is_repair_report_coordinator(uuid), private.holds_repair_report(uuid),
  private.assert_repair_report_ready(uuid), private.assert_repair_report_content(uuid, jsonb), private.build_repair_report_content(uuid),
  private.build_repair_report_snapshot(uuid), private.guard_repair_report_version(), private.json_array_or_empty(jsonb),
  private.json_string_or_null(jsonb), private.is_iso_date(jsonb), private.repair_value_key_allowed(uuid, numeric, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.report_damage_id(uuid), private.is_repair_report_coordinator(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.start_repair_report(uuid), public.save_repair_report_draft(uuid, jsonb), public.submit_repair_report(uuid),
  public.preview_repair_report(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_repair_report(uuid), public.save_repair_report_draft(uuid, jsonb), public.submit_repair_report(uuid),
  public.preview_repair_report(uuid) TO authenticated;

ALTER TABLE public.service_report_drafts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_report_drafts_select ON public.service_report_drafts;
CREATE POLICY service_report_drafts_select ON public.service_report_drafts FOR SELECT TO authenticated
  USING (NOT (SELECT private.has_role('client'))
         AND (private.is_damage_member(private.report_damage_id(report_id))
              OR private.is_repair_report_coordinator(private.report_damage_id(report_id))
              OR (SELECT private.has_permission('quality', 'write'))));
REVOKE ALL ON public.service_report_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.service_report_drafts TO authenticated;

DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.service_report_drafts;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.service_report_drafts
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- Seguros de la parte 1 ------------------------------------------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.start_repair_report(uuid)', 'public.save_repair_report_draft(uuid, jsonb)',
                           'public.submit_repair_report(uuid)', 'public.preview_repair_report(uuid)']
  LOOP
    ASSERT has_function_privilege('authenticated', f, 'EXECUTE') AND NOT has_function_privilege('anon', f, 'EXECUTE'),
           format('cal_07: %s debe ejecutarlo solo authenticated', f);
    ASSERT (SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = f::regprocedure),
           format('cal_07: %s debe ser SECURITY DEFINER con search_path vacío', f);
  END LOOP;
  ASSERT NOT has_function_privilege('authenticated', 'private.build_repair_report_content(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'private.build_repair_report_snapshot(uuid)', 'EXECUTE'),
         'cal_07: una cuenta ejecuta los constructores del informe (leen sin RLS)';
  ASSERT NOT has_table_privilege('authenticated', 'public.service_report_drafts', 'INSERT')
     AND NOT has_table_privilege('authenticated', 'public.service_report_drafts', 'UPDATE')
     AND NOT has_table_privilege('authenticated', 'public.service_report_drafts', 'DELETE')
     AND NOT has_table_privilege('authenticated', 'public.service_report_drafts', 'TRUNCATE')
     AND NOT has_table_privilege('anon', 'public.service_report_drafts', 'SELECT'),
         'cal_07: el borrador se escribe directo o lo lee anon';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.service_report_drafts'::regclass), 'cal_07: borrador sin RLS';
  ASSERT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'service_report_versions'
             AND column_name IN ('snapshot', 'coordinator_approved_by', 'coordinator_approved_at', 'coordinator_name', 'client_signer_name')) = 5,
         'cal_07: faltan columnas en service_report_versions';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.service_report_versions'::regclass
                    AND tgname = 'service_report_versions_guard_repair'),
         'cal_07: falta el guarda de la versión de reparación';
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_report_versions v JOIN public.service_reports r ON r.id = v.report_id
                      WHERE r.report_type = 'reparacion' AND v.snapshot IS NULL),
         'cal_07: hay versiones de reparación sin foto fija (de antes de cal_07): revisarlas antes de aplicar';
END $$;

-- ═══ Parte 2: revisión, devoluciones, aceptación y firma (tarea 3) ═══════════════════════════════════════════════════════════

COMMIT;

-- Reversa (solo Docker), parte 1:
-- BEGIN;
--   DROP TRIGGER service_report_versions_guard_repair ON public.service_report_versions;
--   DROP TABLE public.service_report_drafts;   -- antes que las funciones: su política usa report_damage_id
--   DROP FUNCTION public.preview_repair_report(uuid), public.submit_repair_report(uuid), public.save_repair_report_draft(uuid, jsonb),
--     public.start_repair_report(uuid), private.guard_repair_report_version(), private.assert_repair_report_content(uuid, jsonb),
--     private.build_repair_report_snapshot(uuid), private.build_repair_report_content(uuid), private.assert_repair_report_ready(uuid),
--     private.holds_repair_report(uuid), private.is_repair_report_coordinator(uuid), private.report_damage_id(uuid),
--     private.repair_value_key_allowed(uuid, numeric, text), private.is_iso_date(jsonb), private.json_string_or_null(jsonb),
--     private.json_array_or_empty(jsonb);
--   ALTER TABLE public.service_report_versions DROP COLUMN snapshot, DROP COLUMN coordinator_approved_by,
--     DROP COLUMN coordinator_approved_at, DROP COLUMN coordinator_name, DROP COLUMN client_signer_name;
-- COMMIT;
-- Antes de revertir en la base, revertir también el front del informe (tareas 4 a 7), que llama a estas funciones.
