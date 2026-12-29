-- Pruebas de supabase/proposals/cal_07_informe_pro002.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/cal_07_informe_pro002.sql; sed '' docker/local-db/tests/87_cal_07_informe_pro002.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/87_cal_07_informe_pro002.sql
-- Cuentas del seed ficticio (@vindgroup.test): repairer@ (técnico 00000000-…-0000000000a1, equipo demo de PE-0001-26),
-- auxiliar@ (técnico …-0000000000a2; aquí sale del equipo de PE-0001-26 y hace de «otro técnico»), coord_palas@ (coordinador
-- …-0000000000c2 de PE-0001-26, también su planner), planner_palas@, quality@, ti_dev@, supervisor@ y client@; y
-- cliente01@cliente.test (cliente de otra empresa).
-- Datos propios (ids 87870000-…) con la turbina y la pala del daño del seed 1b000000-…-0000000004d2, en PE-0001-26:
--   D1 finalizado: EPDR, EN y RN APROBADO (EN va antes que RN en el catálogo aunque su id es mayor) y AR NO_REALIZADO; fotos,
--      consumos por paso, uno «General» (sin paso) y uno anulado.
--   D2 en_proceso · D3 finalizado con LFV todavía ENVIADO_A_CALIDAD · D4 finalizado y archivado.
-- Lo esperado se lee aparte, como postgres (sin RLS).
--
-- Parte 1 (tarea 2): borrador y foto fija (técnico). Parte 2 (tarea 3): revisión, devoluciones, aceptación y firma.

BEGIN;

-- Ayudas: actuar como una cuenta y capturar el error de una sentencia ------------------------------------------------------
CREATE FUNCTION pg_temp.como(p_email text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = p_email), 'email', p_email,
                                                            'role', 'authenticated')::text, true);
$$;
-- Devuelve «SQLSTATE mensaje» (o «sin error») de p_sql ejecutada como p_email con el rol authenticated
CREATE FUNCTION pg_temp.error_de(p_email text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM pg_temp.como(p_email);
  BEGIN
    SET LOCAL ROLE authenticated;
    EXECUTE p_sql;
    r := 'sin error';
  EXCEPTION WHEN OTHERS THEN r := SQLSTATE || ' ' || SQLERRM;
  END;
  RESET ROLE;
  RETURN r;
END $$;
-- Devuelve «N filas» (o «SQLSTATE mensaje») de p_sql ejecutada como p_email con el rol authenticated
CREATE FUNCTION pg_temp.filas_de(p_email text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text; n bigint;
BEGIN
  PERFORM pg_temp.como(p_email);
  BEGIN
    SET LOCAL ROLE authenticated;
    EXECUTE p_sql;
    GET DIAGNOSTICS n = ROW_COUNT;
    r := n || ' filas';
  EXCEPTION WHEN OTHERS THEN r := SQLSTATE || ' ' || SQLERRM;
  END;
  RESET ROLE;
  RETURN r;
END $$;
-- Cuentas de Calidad: las que tienen quality:write por alguno de sus roles
CREATE FUNCTION pg_temp.calidad() RETURNS SETOF uuid LANGUAGE sql AS $$
  SELECT DISTINCT ur.user_id FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
   WHERE rp.module_code = 'quality' AND rp.action = 'write';
$$;
-- Cuántas filas de p_sql ve p_email (con el rol authenticated)
CREATE FUNCTION pg_temp.cuantas(p_email text, p_sql text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  PERFORM pg_temp.como(p_email);
  SET LOCAL ROLE authenticated;
  EXECUTE 'SELECT count(*) FROM (' || p_sql || ') x' INTO n;
  RESET ROLE;
  RETURN n;
END $$;

SELECT set_config('t.p1', 'f0f00000-0000-4000-8000-000000000001', true),
       set_config('t.tec', '00000000-0000-4000-8000-0000000000a1', true),
       set_config('t.aux', '00000000-0000-4000-8000-0000000000a2', true),
       set_config('t.coord_colab', '00000000-0000-4000-8000-0000000000c2', true),
       set_config('t.dano_seed', '1b000000-0000-4000-8000-0000000004d2', true),
       set_config('t.d1', '87870000-0000-4000-8000-0000000000d1', true),
       set_config('t.d2', '87870000-0000-4000-8000-0000000000d2', true),
       set_config('t.d3', '87870000-0000-4000-8000-0000000000d3', true),
       set_config('t.d4', '87870000-0000-4000-8000-0000000000d4', true),
       set_config('t.f1', '87870000-0000-4000-8000-0000000000f1', true),
       set_config('t.f2', '87870000-0000-4000-8000-0000000000f2', true),
       set_config('t.f3', '87870000-0000-4000-8000-0000000000f3', true),
       set_config('t.f4', '87870000-0000-4000-8000-0000000000f4', true),
       set_config('t.f5', '87870000-0000-4000-8000-0000000000f5', true),
       set_config('t.f6', '87870000-0000-4000-8000-0000000000f6', true);
SELECT set_config('t.tec_user', (SELECT user_id::text FROM public.collaborators WHERE id = current_setting('t.tec')::uuid), true),
       set_config('t.coord_user', (SELECT user_id::text FROM public.collaborators WHERE id = current_setting('t.coord_colab')::uuid), true),
       set_config('t.tec_nombre', (SELECT full_name FROM public.collaborators WHERE id = current_setting('t.tec')::uuid), true),
       set_config('t.coord_nombre', (SELECT full_name FROM public.collaborators WHERE id = current_setting('t.coord_colab')::uuid), true),
       set_config('t.turbina', (SELECT turbine_id::text FROM public.repair_damages WHERE id = current_setting('t.dano_seed')::uuid), true),
       set_config('t.pala', (SELECT blade_id::text FROM public.repair_damages WHERE id = current_setting('t.dano_seed')::uuid), true),
       set_config('t.m1', (SELECT id::text FROM public.materials WHERE is_active ORDER BY code LIMIT 1), true),
       set_config('t.m2', (SELECT id::text FROM public.materials WHERE is_active ORDER BY code LIMIT 1 OFFSET 1), true),
       set_config('t.tool1', (SELECT id::text FROM public.tools WHERE is_active ORDER BY sort_order LIMIT 1), true),
       set_config('t.tool2', (SELECT id::text FROM public.tools WHERE is_active ORDER BY sort_order DESC LIMIT 1), true),
       set_config('t.herramientas', (SELECT count(*)::text FROM public.tools WHERE is_active), true);

DO $$ BEGIN
  ASSERT current_setting('t.tec_user') <> '' AND current_setting('t.coord_user') <> '',
         'datos: el técnico a1 o el coordinador c2 no tienen cuenta (repairer@, coord_palas@)';
  ASSERT (SELECT coordinator_id FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid) = current_setting('t.coord_colab')::uuid,
         'datos: c2 no es el coordinador de PE-0001-26';
  ASSERT current_setting('t.turbina') <> '' AND current_setting('t.pala') <> '',
         'datos: falta el daño del seed 1b000000-…-0000000004d2 (turbina y pala de PE-0001-26)';
  ASSERT current_setting('t.m1') <> '' AND current_setting('t.m2') <> '', 'datos: faltan dos materiales activos';
  ASSERT current_setting('t.herramientas')::int = 39, 'datos: public.tools no tiene las 39 herramientas activas';
  ASSERT (SELECT sort_order FROM public.repair_processes WHERE code = 'EN') < (SELECT sort_order FROM public.repair_processes WHERE code = 'RN')
     AND (SELECT id FROM public.repair_processes WHERE code = 'EN') > (SELECT id FROM public.repair_processes WHERE code = 'RN'),
         'datos: EN y RN ya no prueban el orden del catálogo contra el id';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
                  WHERE u.email = 'auxiliar@vindgroup.test' AND ur.role_key = 'auxiliar'),
         'datos: auxiliar@ no tiene su rol de técnico';
END $$;

-- Datos propios ---------------------------------------------------------------------------------------------------------------
-- auxiliar@ sale del equipo de PE-0001-26: queda como técnico de otro equipo
UPDATE public.project_technicians SET is_active = false
 WHERE project_id = current_setting('t.p1')::uuid AND collaborator_id = current_setting('t.aux')::uuid;

-- 28-dic: el lado del técnico es el equipo del daño; los daños de la prueba son del equipo de repairer@ en PE-0001-26
SELECT set_config('t.equipo', (SELECT team_id::text FROM public.project_technicians
                                 WHERE project_id = current_setting('t.p1')::uuid AND collaborator_id = current_setting('t.tec')::uuid
                                   AND is_active), true);
DO $$ BEGIN
  ASSERT current_setting('t.equipo') <> '', 'datos: repairer@ no es técnico activo de un equipo de PE-0001-26';
END $$;
INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number, is_archived, severity,
                                   depth, depth_mm, shell_side, edge_side, radius_start_mm, radius_end_mm, length_mm, width_mm,
                                   relative_humidity, ambient_temperature, inspection_date, repair_type, blade_serial, finalized_by, team_id)
SELECT x.id, current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid, 'A', x.estado, x.numero,
       x.archivado, 3, 'superficial', 2.5, 'LW', 'LE', 12000, 12350, 350, 120, 45, 28, date '2026-12-18', 'Estructural', 'SN-87',
       CASE WHEN x.estado = 'finalizado' THEN current_setting('t.tec')::uuid END, current_setting('t.equipo')::uuid
  FROM (VALUES (current_setting('t.d1')::uuid, 'finalizado', 'INF-87-001', false),
               (current_setting('t.d2')::uuid, 'en_proceso', 'INF-87-002', false),
               (current_setting('t.d3')::uuid, 'finalizado', 'INF-87-003', false),
               (current_setting('t.d4')::uuid, 'finalizado', 'INF-87-004', true)) AS x(id, estado, numero, archivado);

INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
SELECT gen_random_uuid(), x.dano::uuid, (SELECT id FROM public.repair_processes WHERE code = x.proceso), current_setting('t.tec')::uuid,
       x.estado, x.params::jsonb, x.enviado
  -- extraccion_max_cw y espesor_nucleo son parámetros de EPDR y RN en el catálogo; zz_libre no, pero lo mandó la app
  FROM (VALUES (current_setting('t.d1'), 'EPDR', 'APROBADO', '{"extraccion_max_cw": 38, "zz_libre": "ok"}', timestamptz '2026-12-20 03:00+00'),
               (current_setting('t.d1'), 'EN',   'APROBADO', '{}', timestamptz '2026-12-20 18:00+00'),
               (current_setting('t.d1'), 'RN',   'APROBADO', '{"espesor_nucleo": 2}', timestamptz '2026-12-21 18:00+00'),
               (current_setting('t.d1'), 'AR',   'NO_REALIZADO', '{}', NULL),
               (current_setting('t.d2'), 'EPDR', 'ENVIADO_A_CALIDAD', '{}', now()),
               (current_setting('t.d3'), 'EPDR', 'APROBADO', '{}', now()),
               (current_setting('t.d3'), 'LFV',  'ENVIADO_A_CALIDAD', '{}', now()),
               (current_setting('t.d4'), 'EPDR', 'APROBADO', '{}', now())) AS x(dano, proceso, estado, params, enviado);

-- Fotos: en EPDR, «Estado final» (orden 10) se tomó antes que «Estado inicial» (orden 7) y hay una inactiva; una en EN; una de D2
INSERT INTO public.photos (id, context, project_id, turbine_id, blade_position, damage_id, process_id, photo_type_id, taken_by, taken_by_role,
                           captured_at, capture_elapsed_ms, storage_path, sha256, width_px, height_px, size_bytes, watermark_applied,
                           watermark_text, is_active)
SELECT x.id::uuid, 'REPAIR', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, 'A', x.dano::uuid,
       (SELECT id FROM public.repair_processes WHERE code = x.proceso), x.tipo, current_setting('t.tec')::uuid, 'PRINCIPAL',
       now() - x.hace, 1000, 'prueba-87/' || x.id || '.jpg', repeat('e', 64), 1280, 960, 1000, true, 'Prueba 87', x.activa
  FROM (VALUES (current_setting('t.f1'), current_setting('t.d1'), 'EPDR', 4::smallint, interval '3 hours', true),
               (current_setting('t.f2'), current_setting('t.d1'), 'EPDR', 1::smallint, interval '1 hour', true),
               (current_setting('t.f3'), current_setting('t.d1'), 'EN',   2::smallint, interval '1 hour', true),
               (current_setting('t.f4'), current_setting('t.d1'), 'EPDR', 3::smallint, interval '1 hour', false),
               (current_setting('t.f5'), current_setting('t.d2'), 'EPDR', 1::smallint, interval '1 hour', true))
       AS x(id, dano, proceso, tipo, hace, activa);

-- Consumos de D1: m1 en EPDR (2 + 1.5 kg, lote L-1, se suman), m2 en EN (1 pza), m2 «General» (4 pza) y uno anulado
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, lot_serial,
                                                 recorded_by, recorded_at, process_id, voided, voided_at)
SELECT gen_random_uuid(), current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.d1')::uuid,
       x.material::uuid, x.cantidad, x.unidad, x.lote, current_setting('t.tec')::uuid, now(),
       (SELECT id FROM public.repair_processes WHERE code = x.proceso), x.anulado, CASE WHEN x.anulado THEN now() END
  FROM (VALUES (current_setting('t.m1'), 2::numeric,   'kg',  'L-1', 'EPDR', false),
               (current_setting('t.m1'), 1.5::numeric, 'kg',  'L-1', 'EPDR', false),
               (current_setting('t.m1'), 9::numeric,   'kg',  'L-1', 'EPDR', true),
               (current_setting('t.m2'), 1::numeric,   'pza', NULL,  'EN',   false),
               (current_setting('t.m2'), 4::numeric,   'pza', NULL,  NULL,   false)) AS x(material, cantidad, unidad, lote, proceso, anulado);

SELECT set_config('t.avisos_antes', (SELECT count(*)::text FROM public.notifications), true);

-- T1 start_repair_report rechaza -----------------------------------------------------------------------------------------------
DO $$
DECLARE caso record; r text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('daño en proceso',        'repairer@vindgroup.test',    current_setting('t.d2'), 'P0001 El daño no está finalizado'),
      ('procesos pendientes',    'repairer@vindgroup.test',    current_setting('t.d3'), 'P0001 El daño tiene procesos sin aprobar'),
      ('archivado',              'repairer@vindgroup.test',    current_setting('t.d4'), 'P0001 El daño está archivado'),
      ('otro técnico',           'auxiliar@vindgroup.test',    current_setting('t.d1'), '42501 Solo el técnico del daño inicia su informe'),
      ('cliente',                'client@vindgroup.test',      current_setting('t.d1'), '42501 Solo el técnico del daño inicia su informe'),
      ('coordinador',            'coord_palas@vindgroup.test', current_setting('t.d1'), '42501 Solo el técnico del daño inicia su informe'),
      ('daño inexistente',       'repairer@vindgroup.test',    '87870000-0000-4000-8000-0000000000ff',
                                 '42501 Solo el técnico del daño inicia su informe')
    ) AS x(nombre, cuenta, dano, esperado)
  LOOP
    r := pg_temp.error_de(caso.cuenta, format('SELECT public.start_repair_report(%L::uuid)', caso.dano));
    ASSERT r = caso.esperado, format('T1 (%s) se esperaba «%s» y fue «%s»', caso.nombre, caso.esperado, r);
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_reports WHERE repair_damage_id IN (current_setting('t.d1')::uuid,
                       current_setting('t.d2')::uuid, current_setting('t.d3')::uuid, current_setting('t.d4')::uuid)),
         'T1 un intento rechazado dejó un informe';
END $$;

-- T2 el técnico inicia una sola vez --------------------------------------------------------------------------------------------
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT set_config('t.inf', public.start_repair_report(current_setting('t.d1')::uuid)::text, true);
DO $$ BEGIN
  ASSERT public.start_repair_report(current_setting('t.d1')::uuid) = current_setting('t.inf')::uuid,
         'T2 la segunda llamada no devolvió el mismo informe';
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.service_reports WHERE repair_damage_id = current_setting('t.d1')::uuid) = 1
     AND EXISTS (SELECT 1 FROM public.service_reports WHERE id = current_setting('t.inf')::uuid AND report_type = 'reparacion'
                    AND folio = 'PE-0001-26/A-INF-87-001' AND repair_damage_id = current_setting('t.d1')::uuid),
         'T2 no quedó un solo informe de reparación con folio PE-0001-26/A-INF-87-001';
  ASSERT (SELECT count(*) FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) = 1
     AND EXISTS (SELECT 1 FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid AND holder = 'tecnico'
                    AND return_reason IS NULL AND updated_by = current_setting('t.tec_user')::uuid),
         'T2 no quedó un solo borrador en manos del técnico';
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid),
         'T2 iniciar el informe creó una versión';
END $$;

-- T3 el contenido armado de los datos de campo ---------------------------------------------------------------------------------
DO $$
DECLARE
  c jsonb := (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid);
  m1 jsonb := to_jsonb(current_setting('t.m1')); m2 jsonb := to_jsonb(current_setting('t.m2'));
  n1 text := (SELECT name FROM public.materials WHERE id = current_setting('t.m1')::uuid);
  n2 text := (SELECT name FROM public.materials WHERE id = current_setting('t.m2')::uuid);
  esperado jsonb;
BEGIN
  ASSERT c = private.build_repair_report_content(current_setting('t.d1')::uuid),
         'T3 el borrador no es el contenido armado por build_repair_report_content';
  ASSERT c -> 'format_version' = '1' AND c -> 'tool_ids' = '[]', 'T3 format_version o tool_ids iniciales';
  ASSERT (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(c) k) = ARRAY['consumables', 'format_version', 'processes', 'tool_ids'],
         format('T3 claves del contenido: %s', (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(c) k));
  ASSERT (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements(c -> 'processes') WITH ORDINALITY x(p, o)) = '["EPDR", "EN", "RN"]',
         format('T3 procesos (orden del catálogo, sin NO_REALIZADO): %s',
                (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements(c -> 'processes') WITH ORDINALITY x(p, o)));
  ASSERT c #> '{processes,0}' @> jsonb_build_object('process_id', (SELECT id FROM public.repair_processes WHERE code = 'EPDR'),
                                                     'name', (SELECT name FROM public.repair_processes WHERE code = 'EPDR'),
                                                     'sort_order', 1, 'date', '2026-12-19'),
         format('T3 cabecera del proceso EPDR (fecha en la zona del proyecto): %s', c #> '{processes,0}' - 'values' - 'materials' - 'photos');
  ASSERT c #> '{processes,0,values}' = '[{"key": "extraccion_max_cw", "unit": "mm", "value": 38}, {"key": "zz_libre", "unit": null, "value": "ok"}]',
         format('T3 valores de EPDR: %s', c #> '{processes,0,values}');
  ASSERT c #> '{processes,2,values}' = '[{"key": "espesor_nucleo", "unit": "mm", "value": 2}]', 'T3 valores de RN';
  ASSERT c #> '{processes,1,values}' = '[]', 'T3 EN sin valores debe traer []';
  -- materiales por paso: sumados por material, lote y unidad; sin el anulado ni el General
  ASSERT c #> '{processes,0,materials}' = jsonb_build_array(jsonb_build_object('material_id', m1, 'name', n1, 'quantity', 3.5, 'unit', 'kg', 'lot', 'L-1')),
         format('T3 materiales de EPDR: %s', c #> '{processes,0,materials}');
  ASSERT c #> '{processes,1,materials}' = jsonb_build_array(jsonb_build_object('material_id', m2, 'name', n2, 'quantity', 1, 'unit', 'pza', 'lot', NULL)),
         format('T3 materiales de EN (sin el General): %s', c #> '{processes,1,materials}');
  ASSERT c #> '{processes,2,materials}' = '[]', 'T3 RN no tiene materiales';
  -- consumibles: todos los no anulados (General incluido), sumados
  SELECT jsonb_agg(x.o ORDER BY x.n) INTO esperado FROM (VALUES
      (n1, jsonb_build_object('material_id', m1, 'name', n1, 'serial', 'NA', 'lot', 'L-1', 'expiry', 'NA', 'quantity', 3.5, 'unit', 'kg')),
      (n2, jsonb_build_object('material_id', m2, 'name', n2, 'serial', 'NA', 'lot', 'NA', 'expiry', 'NA', 'quantity', 5, 'unit', 'pza'))) AS x(n, o);
  ASSERT c -> 'consumables' = esperado, format('T3 consumibles: %s', c -> 'consumables');
  -- fotos por tipo (Estado inicial antes que Estado final), sin la inactiva
  ASSERT c #> '{processes,0,photos}' = jsonb_build_array(
           jsonb_build_object('photo_id', current_setting('t.f2'), 'photo_type_id', 1, 'type_name', (SELECT name FROM public.repair_photo_types WHERE id = 1),
                              'type_sort', (SELECT sort_order FROM public.repair_photo_types WHERE id = 1),
                              'storage_path', 'prueba-87/' || current_setting('t.f2') || '.jpg', 'excluded', false),
           jsonb_build_object('photo_id', current_setting('t.f1'), 'photo_type_id', 4, 'type_name', (SELECT name FROM public.repair_photo_types WHERE id = 4),
                              'type_sort', (SELECT sort_order FROM public.repair_photo_types WHERE id = 4),
                              'storage_path', 'prueba-87/' || current_setting('t.f1') || '.jpg', 'excluded', false)),
         format('T3 fotos de EPDR: %s', c #> '{processes,0,photos}');
  ASSERT (SELECT jsonb_agg(f -> 'photo_id') FROM jsonb_array_elements(c #> '{processes,1,photos}') f) = jsonb_build_array(current_setting('t.f3')),
         'T3 fotos de EN';
  ASSERT c #> '{processes,2,photos}' = '[]', 'T3 RN no tiene fotos';
END $$;

-- T4 guardar el borrador: herramientas, quitar una foto, corregir un valor; lo que no se guarda ------------------------------------
-- Contenido corregido: herramientas tool1 y tool2, la foto «Estado final» de EPDR (f1, índice 1) excluida, extraccion_max_cw = 39
-- y una unidad que miente («kg» en vez de mm: se guarda, pero la foto fija toma la del catálogo)
SELECT set_config('t.c_bueno', jsonb_set(jsonb_set(jsonb_set(jsonb_set(content, '{tool_ids}', jsonb_build_array(current_setting('t.tool1')::int,
                                                                                                              current_setting('t.tool2')::int)),
                                                            '{processes,0,photos,1,excluded}', 'true'),
                                                  '{processes,0,values,0,value}', '39'),
                                        '{processes,0,values,0,unit}', '"kg"')::text, true)
  FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid;
DO $$
DECLARE
  bueno jsonb := current_setting('t.c_bueno')::jsonb;
  foto_ajena jsonb := jsonb_build_object('photo_id', current_setting('t.f5'), 'photo_type_id', 1, 'type_name', 'x', 'type_sort', 7,
                                         'storage_path', 'x', 'excluded', false);
  foto_de_en jsonb := jsonb_build_object('photo_id', current_setting('t.f3'), 'photo_type_id', 2, 'type_name', 'x', 'type_sort', 8,
                                         'storage_path', 'x', 'excluded', false);
  caso record; r text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('foto de otro daño',      jsonb_insert(bueno, '{processes,0,photos,0}', foto_ajena),
                                 'P0001 Hay fotos que no son de este daño'),
      ('foto de otro proceso',   jsonb_insert(bueno, '{processes,0,photos,0}', foto_de_en),
                                 'P0001 Hay fotos que no son de este daño'),
      ('herramienta inexistente', jsonb_set(bueno, '{tool_ids}', '[32000]'),
                                 'P0001 Hay herramientas que no existen o no están activas'),
      ('herramienta como texto', jsonb_set(bueno, '{tool_ids}', '["1"]'),
                                 'P0001 Hay herramientas que no existen o no están activas'),
      ('herramienta no numérica', jsonb_set(bueno, '{tool_ids}', '["abc", 1]'),
                                 'P0001 Hay herramientas que no existen o no están activas'),
      ('cantidad no numérica',   jsonb_set(bueno, '{consumables,0,quantity}', '"abc"'),
                                 'P0001 Las cantidades deben ser mayores que cero'),
      ('cantidad cero',          jsonb_set(bueno, '{consumables,0,quantity}', '0'),
                                 'P0001 Las cantidades deben ser mayores que cero'),
      ('cantidad de material en texto', jsonb_set(bueno, '{processes,0,materials,0,quantity}', '"3"'),
                                 'P0001 Las cantidades deben ser mayores que cero'),
      ('material inexistente',   jsonb_set(bueno, '{consumables,0,material_id}', '"87870000-0000-4000-8000-0000000000ff"'),
                                 'P0001 Hay materiales que no existen'),
      ('proceso ajeno',          jsonb_set(bueno, '{processes,1,process_id}', (SELECT to_jsonb(id) FROM public.repair_processes WHERE code = 'LFV')),
                                 'P0001 Hay procesos que no son de este daño'),
      ('formato 2',              jsonb_set(bueno, '{format_version}', '2'),
                                 'P0001 Formato del informe no reconocido'),
      ('sin procesos',           bueno - 'processes',
                                 'P0001 Formato del informe no reconocido'),
      ('excluded en texto',      jsonb_set(bueno, '{processes,0,photos,0,excluded}', '"si"'),
                                 'P0001 Formato del informe no reconocido'),
      ('contenido nulo',         NULL::jsonb,
                                 'P0001 Formato del informe no reconocido'),
      ('lote que no es texto',   jsonb_set(bueno, '{consumables,0,lot}', '5'),
                                 'P0001 Formato del informe no reconocido'),
      -- corrección 1: no se quitan procesos; corrección 2: lista blanca y tipos
      ('falta un proceso',       bueno #- '{processes,2}',
                                 'P0001 El borrador debe incluir todos los procesos del daño'),
      ('procesos vacíos',        jsonb_set(bueno, '{processes}', '[]'),
                                 'P0001 El borrador debe incluir todos los procesos del daño'),
      ('clave de más arriba',    bueno || '{"extra": 1}',
                                 'P0001 El borrador tiene campos desconocidos'),
      ('clave de más en proceso', jsonb_set(bueno, '{processes,0,extra}', '1'),
                                 'P0001 El borrador tiene campos desconocidos'),
      ('clave de más en valor',  jsonb_set(bueno, '{processes,0,values,0,nota}', '"x"'),
                                 'P0001 El borrador tiene campos desconocidos'),
      ('clave de más en material', jsonb_set(bueno, '{processes,0,materials,0,precio}', '5'),
                                 'P0001 El borrador tiene campos desconocidos'),
      ('clave de más en foto',   jsonb_set(bueno, '{processes,0,photos,0,nota}', '"x"'),
                                 'P0001 El borrador tiene campos desconocidos'),
      ('clave de más en consumible', jsonb_set(bueno, '{consumables,0,precio}', '5'),
                                 'P0001 El borrador tiene campos desconocidos'),
      ('fecha imposible',        jsonb_set(bueno, '{processes,0,date}', '"2026-13-40"'),
                                 'P0001 Hay fechas de proceso no válidas'),
      ('fecha con otro formato', jsonb_set(bueno, '{processes,0,date}', '"19/12/2026"'),
                                 'P0001 Hay fechas de proceso no válidas'),
      ('fecha numérica',         jsonb_set(bueno, '{processes,0,date}', '20261219'),
                                 'P0001 Hay fechas de proceso no válidas'),
      ('valor objeto',           jsonb_set(bueno, '{processes,0,values,0,value}', '{"a": 1}'),
                                 'P0001 Hay valores que no son texto, número ni sí/no'),
      ('valor arreglo',          jsonb_set(bueno, '{processes,0,values,0,value}', '[1]'),
                                 'P0001 Hay valores que no son texto, número ni sí/no'),
      ('valor de otro proceso',  jsonb_insert(bueno, '{processes,0,values,0}', '{"key": "temp_curado", "unit": "°C", "value": 40}'),
                                 'P0001 Hay valores que no son de este proceso'),
      ('valor inventado',        jsonb_insert(bueno, '{processes,0,values,0}', '{"key": "lo_que_sea", "unit": null, "value": 1}'),
                                 'P0001 Hay valores que no son de este proceso'),
      ('valor repetido',         jsonb_insert(bueno, '{processes,0,values,0}', '{"key": "extraccion_max_cw", "unit": "mm", "value": 1}'),
                                 'P0001 Hay valores repetidos en un proceso')
    ) AS x(nombre, contenido, esperado)
  LOOP
    r := pg_temp.error_de('repairer@vindgroup.test',
                          format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'), caso.contenido));
    ASSERT r = caso.esperado, format('T4 (%s) se esperaba «%s» y fue «%s»', caso.nombre, caso.esperado, r);
  END LOOP;
  -- quien no tiene el borrador no lo guarda
  FOR caso IN SELECT * FROM (VALUES ('coordinador', 'coord_palas@vindgroup.test'), ('Calidad', 'quality@vindgroup.test'),
                                    ('otro técnico', 'auxiliar@vindgroup.test'), ('cliente', 'client@vindgroup.test')) AS x(nombre, cuenta)
  LOOP
    r := pg_temp.error_de(caso.cuenta, format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'), bueno));
    ASSERT r = '42501 El informe no está en tus manos', format('T4 %s guardó el borrador del técnico («%s»)', caso.nombre, r);
  END LOOP;
  ASSERT (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid)
         = private.build_repair_report_content(current_setting('t.d1')::uuid),
         'T4 un guardado rechazado cambió el borrador';
END $$;

SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
-- una clave del catálogo del proceso que la app no mandó sí se acepta (extraccion_min_sw es parámetro de EPDR)
SELECT public.save_repair_report_draft(current_setting('t.inf')::uuid,
         jsonb_insert(current_setting('t.c_bueno')::jsonb, '{processes,0,values,0}', '{"key": "extraccion_min_sw", "unit": "mm", "value": 12}'));
SELECT public.save_repair_report_draft(current_setting('t.inf')::uuid, current_setting('t.c_bueno')::jsonb);
-- iniciar otra vez no borra lo guardado
SELECT public.start_repair_report(current_setting('t.d1')::uuid);
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) = current_setting('t.c_bueno')::jsonb,
         'T4 el borrador no quedó con lo que guardó el técnico (o iniciar otra vez lo reescribió)';
END $$;

-- T5 vista previa = foto fija del próximo envío; quién la pide ----------------------------------------------------------------
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT set_config('t.previa', public.preview_repair_report(current_setting('t.inf')::uuid)::text, true);
RESET ROLE;
DO $$
DECLARE caso record; r text; v jsonb;
BEGIN
  FOR caso IN SELECT * FROM (VALUES ('coord_palas@vindgroup.test'), ('planner_palas@vindgroup.test'), ('quality@vindgroup.test')) AS x(cuenta)
  LOOP
    PERFORM pg_temp.como(caso.cuenta);
    SET LOCAL ROLE authenticated;
    v := public.preview_repair_report(current_setting('t.inf')::uuid);
    RESET ROLE;
    ASSERT v = current_setting('t.previa')::jsonb, format('T5 la vista previa de %s no es la del técnico', caso.cuenta);
  END LOOP;
  FOR caso IN SELECT * FROM (VALUES ('client@vindgroup.test'), ('auxiliar@vindgroup.test'), ('supervisor@vindgroup.test')) AS x(cuenta)
  LOOP
    r := pg_temp.error_de(caso.cuenta, format('SELECT public.preview_repair_report(%L::uuid)', current_setting('t.inf')));
    ASSERT r = '42501 Sin permiso para ver este informe', format('T5 %s vio la vista previa («%s»)', caso.cuenta, r);
  END LOOP;
  r := pg_temp.error_de('repairer@vindgroup.test', 'SELECT public.preview_repair_report(''87870000-0000-4000-8000-0000000000ff''::uuid)');
  ASSERT r = '42501 Sin permiso para ver este informe', format('T5 vista previa de un informe inexistente («%s»)', r);
  -- la versión del informe de reparación no se inserta a mano (ni siquiera el técnico con el borrador en sus manos)
  r := pg_temp.error_de('repairer@vindgroup.test',
                        format('INSERT INTO public.service_report_versions (report_id, version_no, snapshot) VALUES (%L, 1, %L::jsonb)',
                               current_setting('t.inf'), current_setting('t.previa')));
  ASSERT r = '42501 El informe de reparación se envía con submit_repair_report', format('T5 versión insertada a mano («%s»)', r);
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid),
         'T5 quedó una versión';
END $$;

-- T5b la foto fija es lista blanca aunque el borrador esté sucio (escrito como postgres, sin pasar por save) -------------------------
-- Borrador sucio: sin RN, con claves de más (arriba, en EPDR y en un valor), fecha imposible, unidad falsa, un valor de otro proceso,
-- uno con objeto, la foto f5 de otro daño, f2 repetida, f4 inactiva, f3 (de EN) metida en EPDR y herramientas «abc» y 32000.
UPDATE public.service_report_drafts
   SET content = (SELECT jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(
                   (c #- '{processes,2}') || '{"extra": "x"}',
                   '{processes,0,extra}', '"x"'),
                   '{processes,0,date}', '"2026-13-40"'),
                   '{processes,0,values}', (c #> '{processes,0,values}')
                                           || '[{"key": "temp_curado", "unit": "°C", "value": 5},
                                                {"key": "extraccion_min_sw", "unit": "mm", "value": {"a": 1}}]'::jsonb),
                   '{processes,0,photos}', (c #> '{processes,0,photos}')
                                           || jsonb_build_array(jsonb_build_object('photo_id', current_setting('t.f5')),
                                                                jsonb_build_object('photo_id', current_setting('t.f2')),
                                                                jsonb_build_object('photo_id', current_setting('t.f4')),
                                                                jsonb_build_object('photo_id', current_setting('t.f3')))),
                   '{tool_ids}', (c -> 'tool_ids') || '["abc", 32000]')
                     FROM (SELECT current_setting('t.c_bueno')::jsonb AS c) x)
 WHERE report_id = current_setting('t.inf')::uuid;
UPDATE public.service_report_drafts
   SET content = jsonb_set(content, '{processes,0,values,0,nota}', '"x"') WHERE report_id = current_setting('t.inf')::uuid;
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT set_config('t.sucia', public.preview_repair_report(current_setting('t.inf')::uuid)::text, true);
RESET ROLE;
DO $$
DECLARE s jsonb := current_setting('t.sucia')::jsonb; limpia jsonb := current_setting('t.previa')::jsonb;
BEGIN
  ASSERT (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(s) k)
         = ARRAY['blade', 'consumables', 'damage', 'format_version', 'processes', 'project', 'report', 'technician', 'tool_ids', 'tools', 'turbine'],
         format('T5b claves de arriba: %s', (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(s) k));
  ASSERT (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements(s -> 'processes') WITH ORDINALITY x(p, o)) = '["EPDR", "EN", "RN"]',
         'T5b el proceso RN que faltaba en el borrador no salió en la foto fija';
  ASSERT s #> '{processes,2}' = (SELECT p FROM jsonb_array_elements(private.build_repair_report_content(current_setting('t.d1')::uuid) -> 'processes') p
                                   WHERE p ->> 'code' = 'RN') #- '{photos}' || '{"photos": []}',
         format('T5b RN no salió de los datos de campo: %s', s #> '{processes,2}');
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s -> 'processes') p, jsonb_object_keys(p) k
                      WHERE k NOT IN ('process_id', 'code', 'name', 'sort_order', 'date', 'values', 'materials', 'photos')),
         'T5b quedó una clave de más en un proceso';
  ASSERT s #>> '{processes,0,date}' = '2026-12-19', format('T5b fecha imposible: se esperaba la de campo y fue %s', s #> '{processes,0,date}');
  ASSERT s #> '{processes,0,values}' = '[{"key": "extraccion_max_cw", "unit": "mm", "value": 39}, {"key": "zz_libre", "unit": null, "value": "ok"}]',
         format('T5b valores de EPDR (unidad del catálogo, sin el ajeno, sin el objeto, sin clave de más): %s', s #> '{processes,0,values}');
  ASSERT (SELECT jsonb_agg(f -> 'photo_id') FROM jsonb_array_elements(s #> '{processes,0,photos}') f) = jsonb_build_array(current_setting('t.f2')),
         format('T5b fotos de EPDR (sin ajena, repetida, inactiva, de otro proceso ni excluida): %s', s #> '{processes,0,photos}');
  ASSERT s -> 'tool_ids' = limpia -> 'tool_ids', format('T5b tool_ids: %s', s -> 'tool_ids');
  -- sin lo sucio, es la misma foto fija que la del borrador limpio
  ASSERT (s - 'processes') = (limpia - 'processes') AND s #> '{processes,0}' = limpia #> '{processes,0}'
     AND s #> '{processes,1}' = limpia #> '{processes,1}',
         'T5b fuera de lo sucio, la foto fija cambió';
END $$;
UPDATE public.service_report_drafts SET content = current_setting('t.c_bueno')::jsonb WHERE report_id = current_setting('t.inf')::uuid;

-- T5c un proceso aprobado después de armar el borrador: sale en la foto fija; guardar lo agrega (tarea 3) y start lo completa ------
-- (tarea 3, punto 4 de la revisión: guardar agrega con sus datos de campo los procesos que ni el borrador guardado ni lo enviado
-- conocen; así el coordinador, que no llama a start, también puede guardar. Quitar un proceso que el borrador ya tenía sigue fallando.)
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
VALUES ('87870000-0000-4000-8000-0000000000e9', current_setting('t.d1')::uuid, (SELECT id FROM public.repair_processes WHERE code = 'CL'),
        current_setting('t.tec')::uuid, 'APROBADO', '{"temp_curado": 60}', timestamptz '2026-12-22 18:00+00');
DO $$
DECLARE s jsonb; r text; c jsonb;
BEGIN
  PERFORM pg_temp.como('repairer@vindgroup.test');
  SET LOCAL ROLE authenticated;
  s := public.preview_repair_report(current_setting('t.inf')::uuid);
  RESET ROLE;
  ASSERT (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements(s -> 'processes') WITH ORDINALITY x(p, o)) = '["EPDR", "EN", "RN", "CL"]'
     AND s #> '{processes,3,values}' = '[{"key": "temp_curado", "unit": "°C", "value": 60}]',
         format('T5c el proceso nuevo no salió en la foto fija con sus datos de campo: %s', s -> 'processes');
  -- quitar un proceso que el borrador ya tenía sigue fallando
  r := pg_temp.error_de('repairer@vindgroup.test',
                        format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'),
                               current_setting('t.c_bueno')::jsonb #- '{processes,2}'));
  ASSERT r = 'P0001 El borrador debe incluir todos los procesos del daño', format('T5c se guardó un borrador sin RN («%s»)', r);
  -- guardar sin el proceso nuevo lo agrega: CL de campo, lo enviado de los demás se queda
  PERFORM pg_temp.como('repairer@vindgroup.test');
  SET LOCAL ROLE authenticated;
  PERFORM public.save_repair_report_draft(current_setting('t.inf')::uuid, current_setting('t.c_bueno')::jsonb);
  RESET ROLE;
  c := (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid);
  ASSERT (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements(c -> 'processes') WITH ORDINALITY x(p, o)) = '["EPDR", "EN", "RN", "CL"]'
     AND c #> '{processes,0}' = current_setting('t.c_bueno')::jsonb #> '{processes,0}'
     AND c #> '{processes,3}' = (SELECT p FROM jsonb_array_elements(private.build_repair_report_content(current_setting('t.d1')::uuid) -> 'processes') p
                                  WHERE p ->> 'code' = 'CL')
     AND (c - 'processes') = (current_setting('t.c_bueno')::jsonb - 'processes'),
         format('T5c guardar no agregó CL de campo sin tocar lo enviado: %s', c -> 'processes');
  -- iniciar otra vez no cambia nada (CL ya está)
  PERFORM pg_temp.como('repairer@vindgroup.test');
  SET LOCAL ROLE authenticated;
  PERFORM public.start_repair_report(current_setting('t.d1')::uuid);
  RESET ROLE;
  ASSERT (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) = c,
         'T5c start cambió el borrador ya completo';
END $$;
-- (arreglo del escenario: CL deja de existir; start vuelve a quitarlo y el borrador queda como el limpio)
DELETE FROM public.process_runs WHERE id = '87870000-0000-4000-8000-0000000000e9';
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.start_repair_report(current_setting('t.d1')::uuid);
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) = current_setting('t.c_bueno')::jsonb,
         'T5c al quitar CL el borrador no volvió a ser el limpio';
END $$;

-- T6 el técnico envía: versión 1 con su foto fija; ya no está en sus manos -----------------------------------------------------
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
DO $$
DECLARE r text;
BEGIN
  ASSERT public.submit_repair_report(current_setting('t.inf')::uuid) = 1, 'T6 el envío no devolvió la versión 1';
END $$;
RESET ROLE;
DO $$
DECLARE caso record; r text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('enviar otra vez', format('SELECT public.submit_repair_report(%L::uuid)', current_setting('t.inf'))),
      ('guardar',         format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'), current_setting('t.c_bueno')))
    ) AS x(nombre, sentencia)
  LOOP
    r := pg_temp.error_de('repairer@vindgroup.test', caso.sentencia);
    ASSERT r = '42501 El informe no está en tus manos', format('T6 el técnico pudo %s tras enviar («%s»)', caso.nombre, r);
  END LOOP;
  r := pg_temp.error_de('coord_palas@vindgroup.test', format('SELECT public.submit_repair_report(%L::uuid)', current_setting('t.inf')));
  ASSERT r = '42501 El informe no está en tus manos', format('T6 el coordinador envió el borrador del técnico («%s»)', r);
END $$;
DO $$
DECLARE
  s jsonb := (SELECT snapshot FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 1);
  fotos jsonb;
BEGIN
  ASSERT (SELECT count(*) FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid) = 1,
         'T6 dos envíos seguidos dejaron más de una versión';
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 1
                    AND status = 'ENVIADO_A_REVISION' AND created_by = current_setting('t.tec_user')::uuid
                    AND coordinator_approved_by IS NULL AND coordinator_approved_at IS NULL AND coordinator_name IS NULL
                    AND client_signer_name IS NULL),
         'T6 la versión 1 no quedó ENVIADO_A_REVISION, creada por el técnico y sin datos del coordinador';
  ASSERT s = current_setting('t.previa')::jsonb, 'T6 la foto fija no es la vista previa que vio el técnico';
  ASSERT (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(s) k)
         = ARRAY['blade', 'consumables', 'damage', 'format_version', 'processes', 'project', 'report', 'technician', 'tool_ids', 'tools', 'turbine'],
         format('T6 claves de la foto fija: %s', (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(s) k));
  ASSERT s -> 'report' @> jsonb_build_object('folio', 'PE-0001-26/A-INF-87-001', 'code', 'A-INF-87-001', 'version_no', 1)
     AND s #>> '{report,generated_at}' IS NOT NULL,
         format('T6 cabecera report: %s', s -> 'report');
  ASSERT s -> 'damage' = jsonb_build_object('repair_number', 'INF-87-001', 'blade_serial', 'SN-87', 'repair_type', 'Estructural',
                                             'damage_type', NULL, 'relative_humidity', 45, 'ambient_temperature', 28, 'severity', 3,
                                             'depth', '2.5', 'shell_side', 'LW', 'edge_side', 'LE', 'radius_start_mm', 12000,
                                             'radius_end_mm', 12350, 'length_mm', 350, 'width_mm', 120, 'inspection_date', '2026-12-18'),
         format('T6 damage: %s', s -> 'damage');
  ASSERT s -> 'project' = (SELECT jsonb_build_object('code', p.code, 'name', p.name, 'client_name', c.name, 'wind_farm_name', wf.name)
                             FROM public.projects_backoffice p LEFT JOIN public.companies c ON c.id = p.client_id
                             LEFT JOIN public.wind_turbines t ON t.id = current_setting('t.turbina')::uuid
                             LEFT JOIN public.wind_farms wf ON wf.id = coalesce(t.farm_id, p.wind_farm_id)
                            WHERE p.id = current_setting('t.p1')::uuid),
         format('T6 project: %s', s -> 'project');
  ASSERT s #>> '{project,code}' = 'PE-0001-26', 'T6 project.code';
  ASSERT s #>> '{turbine,name}' = (SELECT name FROM public.wind_turbines WHERE id = current_setting('t.turbina')::uuid)
     AND s -> 'turbine' ?& ARRAY['name', 'model', 'manufacturer'],
         format('T6 turbine: %s', s -> 'turbine');
  ASSERT s -> 'blade' @> jsonb_build_object('position', 'A') AND s -> 'blade' ?& ARRAY['position', 'serial_number', 'length_m'],
         format('T6 blade: %s', s -> 'blade');
  ASSERT s -> 'technician' = jsonb_build_object('name', current_setting('t.tec_nombre')), format('T6 technician: %s', s -> 'technician');
  -- herramientas: las 39 activas en su orden, con «used» en las dos marcadas
  ASSERT jsonb_array_length(s -> 'tools') = 39, format('T6 la foto fija trae %s herramientas', jsonb_array_length(s -> 'tools'));
  ASSERT (SELECT jsonb_agg((t ->> 'id')::int ORDER BY o) FROM jsonb_array_elements(s -> 'tools') WITH ORDINALITY x(t, o))
         = (SELECT jsonb_agg(id ORDER BY sort_order, id) FROM public.tools WHERE is_active),
         'T6 las herramientas no van en su sort_order';
  ASSERT (SELECT jsonb_agg((t ->> 'id')::int ORDER BY (t ->> 'id')::int) FROM jsonb_array_elements(s -> 'tools') t WHERE (t ->> 'used')::boolean)
         = (SELECT jsonb_agg(x ORDER BY x) FROM unnest(ARRAY[current_setting('t.tool1')::int, current_setting('t.tool2')::int]) x),
         'T6 las herramientas marcadas no son las dos del borrador';
  ASSERT (SELECT bool_and(t ?& ARRAY['id', 'category', 'name', 'used']) FROM jsonb_array_elements(s -> 'tools') t), 'T6 claves de tools';
  -- sin la foto excluida (y sin la marca «excluded»); el valor corregido sí va
  fotos := s #> '{processes,0,photos}';
  ASSERT (SELECT jsonb_agg(f -> 'photo_id') FROM jsonb_array_elements(fotos) f) = jsonb_build_array(current_setting('t.f2')),
         format('T6 fotos de EPDR en la foto fija: %s', fotos);
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s -> 'processes') p, jsonb_array_elements(p -> 'photos') f WHERE f ? 'excluded'),
         'T6 la foto fija conserva la marca excluded';
  ASSERT s #> '{processes,0,values,0}' = '{"key": "extraccion_max_cw", "unit": "mm", "value": 39}', 'T6 el valor corregido (con la unidad del catálogo) no llegó a la foto fija';
  ASSERT s -> 'consumables' = current_setting('t.c_bueno')::jsonb -> 'consumables', 'T6 consumibles de la foto fija';
  -- aviso al coordinador del proyecto (también es su planner: un solo aviso)
  ASSERT (SELECT count(*) FROM public.notifications WHERE title = 'Informe de reparación por revisar'
             AND body = 'PE-0001-26/A-INF-87-001 · Versión 1') = 1
     AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = current_setting('t.coord_user')::uuid AND kind = 'sistema'
                    AND title = 'Informe de reparación por revisar' AND body = 'PE-0001-26/A-INF-87-001 · Versión 1'),
         'T6 el coordinador no recibió un solo aviso «Informe de reparación por revisar»';
END $$;

-- T7 lo que pasa después en la base no cambia la foto fija -------------------------------------------------------------------
UPDATE public.process_runs SET params = '{"extraccion_max_cw": 41, "zz_libre": "otro"}'
 WHERE damage_id = current_setting('t.d1')::uuid AND process_id = (SELECT id FROM public.repair_processes WHERE code = 'EPDR');
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by, recorded_at, process_id)
VALUES (gen_random_uuid(), current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.d1')::uuid,
        current_setting('t.m1')::uuid, 7, 'kg', current_setting('t.tec')::uuid, now(), (SELECT id FROM public.repair_processes WHERE code = 'EPDR'));
INSERT INTO public.photos (id, context, project_id, turbine_id, blade_position, damage_id, process_id, photo_type_id, taken_by, taken_by_role,
                           captured_at, capture_elapsed_ms, storage_path, sha256, width_px, height_px, size_bytes, watermark_applied, watermark_text)
VALUES (current_setting('t.f6')::uuid, 'REPAIR', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, 'A', current_setting('t.d1')::uuid,
        (SELECT id FROM public.repair_processes WHERE code = 'EPDR'), 2, current_setting('t.tec')::uuid, 'PRINCIPAL', now(), 1000,
        'prueba-87/' || current_setting('t.f6') || '.jpg', repeat('e', 64), 1280, 960, 1000, true, 'Prueba 87');
UPDATE public.tools SET is_active = false WHERE id = current_setting('t.tool1')::smallint;
DO $$
DECLARE estado text; msg text;
BEGIN
  ASSERT (SELECT snapshot FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 1)
         = current_setting('t.previa')::jsonb,
         'T7 la foto fija de la versión 1 cambió con un valor, un consumo, una foto o una herramienta nuevos';
  -- ni postgres cambia la foto fija
  BEGIN
    UPDATE public.service_report_versions SET snapshot = '{}' WHERE report_id = current_setting('t.inf')::uuid AND version_no = 1;
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; msg := SQLERRM;
  END;
  ASSERT estado = '42501' AND msg = 'La foto fija de una versión no cambia',
         format('T7 se reescribió la foto fija (%s «%s»)', estado, coalesce(msg, 'sin error'));
END $$;
UPDATE public.tools SET is_active = true WHERE id = current_setting('t.tool1')::smallint;

-- T8 quién lee el borrador; nadie lo escribe directo --------------------------------------------------------------------------
DO $$
DECLARE caso record; n bigint; r text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES ('repairer@vindgroup.test', 1), ('coord_palas@vindgroup.test', 1), ('planner_palas@vindgroup.test', 1),
                                    ('quality@vindgroup.test', 1), ('auxiliar@vindgroup.test', 0), ('client@vindgroup.test', 0),
                                    ('supervisor@vindgroup.test', 0)) AS x(cuenta, esperado)
  LOOP
    PERFORM pg_temp.como(caso.cuenta);
    SET LOCAL ROLE authenticated;
    n := (SELECT count(*) FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid);
    RESET ROLE;
    ASSERT n = caso.esperado, format('T8 %s lee %s borradores (se esperaba %s)', caso.cuenta, n, caso.esperado);
  END LOOP;
  FOR caso IN SELECT * FROM (VALUES
      ('UPDATE', format('UPDATE public.service_report_drafts SET holder = ''tecnico'', content = ''{}'' WHERE report_id = %L', current_setting('t.inf'))),
      ('INSERT', format('INSERT INTO public.service_report_drafts (report_id, holder, content) VALUES (%L, ''tecnico'', ''{}'')', current_setting('t.inf'))),
      ('DELETE', format('DELETE FROM public.service_report_drafts WHERE report_id = %L', current_setting('t.inf')))
    ) AS x(nombre, sentencia)
  LOOP
    r := pg_temp.error_de('coord_palas@vindgroup.test', caso.sentencia);
    ASSERT r LIKE '42501 %', format('T8 el coordinador hizo %s directo en el borrador («%s»)', caso.nombre, r);
    r := pg_temp.error_de('repairer@vindgroup.test', caso.sentencia);
    ASSERT r LIKE '42501 %', format('T8 el técnico hizo %s directo en el borrador («%s»)', caso.nombre, r);
  END LOOP;
  ASSERT (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) = current_setting('t.c_bueno')::jsonb,
         'T8 un intento directo cambió el borrador';
  -- el cliente tampoco ve la versión enviada (no está aceptada)
  PERFORM pg_temp.como('client@vindgroup.test');
  SET LOCAL ROLE authenticated;
  n := (SELECT count(*) FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid);
  RESET ROLE;
  ASSERT n = 0, 'T8 el cliente ve la versión enviada';
END $$;

-- T9 envío del coordinador (tras una devolución de Calidad): directo a ENVIADO_A_CALIDAD ----------------------------------------
-- (la devolución la hace la tarea 3; aquí se simula como postgres)
UPDATE public.service_report_versions SET status = 'RECHAZADO' WHERE report_id = current_setting('t.inf')::uuid AND version_no = 1;
UPDATE public.service_report_drafts SET holder = 'coordinador', return_reason = 'Falta la foto final del laminado'
 WHERE report_id = current_setting('t.inf')::uuid;
SELECT set_config('t.avisos_t9', (SELECT count(*)::text FROM public.notifications), true);
DO $$
DECLARE caso record; r text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('guardar', format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'), current_setting('t.c_bueno')),
                  '42501 El informe no está en tus manos'),
      ('enviar',  format('SELECT public.submit_repair_report(%L::uuid)', current_setting('t.inf')), '42501 El informe no está en tus manos'),
      ('ver la vista previa', format('SELECT public.preview_repair_report(%L::uuid)', current_setting('t.inf')),
                  '42501 Sin permiso para ver este informe')
    ) AS x(nombre, sentencia, esperado)
  LOOP
    r := pg_temp.error_de('repairer@vindgroup.test', caso.sentencia);
    ASSERT r = caso.esperado, format('T9 el técnico pudo %s con el borrador en manos del coordinador («%s»)', caso.nombre, r);
  END LOOP;
  r := pg_temp.error_de('quality@vindgroup.test', format('SELECT public.submit_repair_report(%L::uuid)', current_setting('t.inf')));
  ASSERT r = '42501 El informe no está en tus manos', format('T9 Calidad envió el borrador del coordinador («%s»)', r);
END $$;
-- el coordinador quita la herramienta 2, ve la vista previa y envía
SELECT set_config('t.c_coord', jsonb_set(current_setting('t.c_bueno')::jsonb, '{tool_ids}', jsonb_build_array(current_setting('t.tool1')::int))::text, true);
SELECT pg_temp.como('coord_palas@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.save_repair_report_draft(current_setting('t.inf')::uuid, current_setting('t.c_coord')::jsonb);
SELECT set_config('t.previa2', public.preview_repair_report(current_setting('t.inf')::uuid)::text, true);
DO $$ BEGIN
  ASSERT public.submit_repair_report(current_setting('t.inf')::uuid) = 2, 'T9 el envío del coordinador no devolvió la versión 2';
END $$;
RESET ROLE;
DO $$
DECLARE s jsonb := (SELECT snapshot FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 2);
        r text;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 2
                    AND status = 'ENVIADO_A_CALIDAD' AND created_by = current_setting('t.coord_user')::uuid
                    AND coordinator_approved_by = current_setting('t.coord_user')::uuid AND coordinator_approved_at IS NOT NULL
                    AND coordinator_name = current_setting('t.coord_nombre')),
         'T9 la versión 2 no quedó ENVIADO_A_CALIDAD con la aprobación y el nombre del coordinador';
  ASSERT s = current_setting('t.previa2')::jsonb, 'T9 la foto fija de la versión 2 no es la vista previa del coordinador';
  ASSERT s #>> '{report,version_no}' = '2' AND s -> 'technician' = jsonb_build_object('name', current_setting('t.tec_nombre')),
         'T9 la versión 2 no lleva su número o cambió el técnico responsable';
  -- la foto fija se arma con los datos de ese momento (catálogos), pero el contenido es el del borrador corregido
  ASSERT s #> '{processes,0,values,0}' = '{"key": "extraccion_max_cw", "unit": "mm", "value": 39}',
         'T9 la versión 2 tomó el valor de campo en vez del del borrador';
  ASSERT (SELECT count(*) FROM jsonb_array_elements(s -> 'tools') t WHERE (t ->> 'used')::boolean) = 1, 'T9 herramientas marcadas en la v2';
  ASSERT (SELECT snapshot FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 1)
         = current_setting('t.previa')::jsonb, 'T9 la versión 1 cambió';
  ASSERT (SELECT return_reason FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) IS NULL,
         'T9 el motivo de la devolución sigue en el borrador tras el envío';
  -- (tarea 3, punto 5: Calidad = las cuentas con quality:write, no solo el rol quality)
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_t9')::bigint
                                                       + (SELECT count(*) FROM pg_temp.calidad())
     AND NOT EXISTS (SELECT 1 FROM pg_temp.calidad() q(user_id)
                      WHERE NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = q.user_id AND n.kind = 'sistema'
                                           AND n.title = 'Informe de reparación por aceptar'
                                           AND n.body = 'PE-0001-26/A-INF-87-001 · Versión 2')),
         'T9 Calidad (quality:write) no recibió (solo) el aviso «Informe de reparación por aceptar»';
  r := pg_temp.error_de('coord_palas@vindgroup.test', format('SELECT public.submit_repair_report(%L::uuid)', current_setting('t.inf')));
  ASSERT r = '42501 El informe no está en tus manos', format('T9 el coordinador envió dos veces («%s»)', r);
  ASSERT (SELECT count(*) FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid) = 2, 'T9 versiones de más';
END $$;

-- T10 el envío revalida el daño: si se reabre, el borrador no se envía ------------------------------------------------------------
UPDATE public.service_report_versions SET status = 'RECHAZADO' WHERE report_id = current_setting('t.inf')::uuid AND version_no = 2;
UPDATE public.service_report_drafts SET holder = 'tecnico' WHERE report_id = current_setting('t.inf')::uuid;
UPDATE public.repair_damages SET status = 'en_proceso' WHERE id = current_setting('t.d1')::uuid;
DO $$
DECLARE r text;
BEGIN
  r := pg_temp.error_de('repairer@vindgroup.test', format('SELECT public.submit_repair_report(%L::uuid)', current_setting('t.inf')));
  ASSERT r = 'P0001 El daño no está finalizado', format('T10 se envió el informe de un daño reabierto («%s»)', r);
  ASSERT (SELECT count(*) FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid) = 2,
         'T10 el envío rechazado dejó versión';
END $$;

-- T11 permisos, columnas y tabla -------------------------------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.start_repair_report(uuid)', 'public.save_repair_report_draft(uuid, jsonb)',
                           'public.submit_repair_report(uuid)', 'public.preview_repair_report(uuid)']
  LOOP
    ASSERT has_function_privilege('authenticated', f, 'EXECUTE'), format('T11 authenticated no ejecuta %s', f);
    ASSERT NOT has_function_privilege('anon', f, 'EXECUTE'), format('T11 anon ejecuta %s', f);
    ASSERT (SELECT prosecdef FROM pg_proc WHERE oid = f::regprocedure), format('T11 %s no es SECURITY DEFINER', f);
    ASSERT (SELECT proconfig FROM pg_proc WHERE oid = f::regprocedure) = ARRAY['search_path=""'], format('T11 %s sin search_path vacío', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['private.build_repair_report_content(uuid)', 'private.build_repair_report_snapshot(uuid)',
                           'private.repair_value_key_allowed(uuid, numeric, text)']
  LOOP
    ASSERT NOT has_function_privilege('authenticated', f, 'EXECUTE') AND NOT has_function_privilege('anon', f, 'EXECUTE'),
           format('T11 %s lo ejecuta una cuenta (salta la RLS)', f);
    ASSERT (SELECT prosecdef FROM pg_proc WHERE oid = f::regprocedure), format('T11 %s no es SECURITY DEFINER', f);
  END LOOP;
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.service_report_drafts'::regclass), 'T11 service_report_drafts sin RLS';
  ASSERT has_table_privilege('authenticated', 'public.service_report_drafts', 'SELECT')
     AND NOT has_table_privilege('authenticated', 'public.service_report_drafts', 'INSERT')
     AND NOT has_table_privilege('authenticated', 'public.service_report_drafts', 'UPDATE')
     AND NOT has_table_privilege('authenticated', 'public.service_report_drafts', 'DELETE')
     AND NOT has_table_privilege('authenticated', 'public.service_report_drafts', 'TRUNCATE'),
         'T11 authenticated debe solo leer service_report_drafts';
  ASSERT NOT has_table_privilege('anon', 'public.service_report_drafts', 'SELECT'), 'T11 anon lee service_report_drafts';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.service_report_drafts'::regclass AND tgname = 'audit_capture_row_changes'),
         'T11 service_report_drafts sin auditoría';
  ASSERT (SELECT array_agg(column_name::text || ':' || data_type ORDER BY column_name) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'service_report_versions'
             AND column_name IN ('snapshot', 'coordinator_approved_by', 'coordinator_approved_at', 'coordinator_name', 'client_signer_name'))
         = ARRAY['client_signer_name:text', 'coordinator_approved_at:timestamp with time zone', 'coordinator_approved_by:uuid',
                 'coordinator_name:text', 'snapshot:jsonb'],
         'T11 columnas nuevas de service_report_versions';
  -- la foto fija es obligatoria en los informes de reparación (también para postgres)
  BEGIN
    INSERT INTO public.service_report_versions (report_id, version_no, created_by)
    VALUES (current_setting('t.inf')::uuid, 3, current_setting('t.tec_user')::uuid);
    ASSERT false, 'T11 se insertó una versión de reparación sin foto fija';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- T12 folio por proyecto: el mismo número de reparación en otro proyecto también inicia; en el mismo proyecto, error claro --------
-- repairer@ entra al equipo demo de PE-0004-26; D5 en PE-0004-26 y D6 en PE-0001-26, los dos con INF-87-001 (como D1)
SELECT set_config('t.p4', 'f0f00000-0000-4000-8000-000000000004', true),
       set_config('t.d5', '87870000-0000-4000-8000-0000000000d5', true),
       set_config('t.d6', '87870000-0000-4000-8000-0000000000d6', true);
-- ops_12: repairer@ ya está en PE-0001-26 con fechas cruzadas; aquí no se prueba el choque (prueba 101)
ALTER TABLE public.project_technicians DISABLE TRIGGER project_technicians_no_overlap;
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, is_active)
VALUES (current_setting('t.p4')::uuid, current_setting('t.tec')::uuid,
        (SELECT id FROM public.project_teams WHERE project_id = current_setting('t.p4')::uuid ORDER BY id LIMIT 1), true)
ON CONFLICT (project_id, collaborator_id) DO UPDATE SET team_id = EXCLUDED.team_id, is_active = true;
ALTER TABLE public.project_technicians ENABLE TRIGGER project_technicians_no_overlap;
INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number, finalized_by, team_id)
SELECT x.id::uuid, x.proyecto::uuid, current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid, 'A', 'finalizado', 'INF-87-001',
       current_setting('t.tec')::uuid,
       (SELECT team_id FROM public.project_technicians WHERE project_id = x.proyecto::uuid AND collaborator_id = current_setting('t.tec')::uuid)
  FROM (VALUES (current_setting('t.d5'), current_setting('t.p4')), (current_setting('t.d6'), current_setting('t.p1'))) AS x(id, proyecto);
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
SELECT gen_random_uuid(), x.dano::uuid, (SELECT id FROM public.repair_processes WHERE code = 'EPDR'), current_setting('t.tec')::uuid,
       'APROBADO', '{}', now()
  FROM (VALUES (current_setting('t.d5')), (current_setting('t.d6'))) AS x(dano);
DO $$
DECLARE r text; inf uuid;
BEGIN
  ASSERT (SELECT code FROM public.projects_backoffice WHERE id = current_setting('t.p4')::uuid) = 'PE-0004-26', 'datos: PE-0004-26';
  PERFORM pg_temp.como('repairer@vindgroup.test');
  SET LOCAL ROLE authenticated;
  inf := public.start_repair_report(current_setting('t.d5')::uuid);
  RESET ROLE;
  ASSERT (SELECT folio FROM public.service_reports WHERE id = inf) = 'PE-0004-26/A-INF-87-001',
         'T12 el mismo número en otro proyecto no inició con su folio';
  r := pg_temp.error_de('repairer@vindgroup.test', format('SELECT public.start_repair_report(%L::uuid)', current_setting('t.d6')));
  ASSERT r = 'P0001 Otro daño ya usa el folio PE-0001-26/A-INF-87-001', format('T12 mismo número en el mismo proyecto («%s»)', r);
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_reports WHERE repair_damage_id = current_setting('t.d6')::uuid),
         'T12 el folio repetido dejó informe';
  -- report.code sale del daño, no del folio
  PERFORM pg_temp.como('repairer@vindgroup.test');
  SET LOCAL ROLE authenticated;
  ASSERT public.preview_repair_report(inf) #>> '{report,code}' = 'A-INF-87-001', 'T12 report.code no es A-<número de reparación>';
  RESET ROLE;
END $$;

-- ═══ Parte 2 (tarea 3): revisión, devoluciones, aceptación y firma ═══════════════════════════════════════════════════════════
-- Estado al llegar: el informe de D1 tiene v1 y v2 RECHAZADO, el borrador (t.c_coord) en manos del técnico y D1 en_proceso (T10).
-- cliente01@cliente.test es cliente de otra empresa (Cliente Uno); client@ es el cliente de PE-0001-26.
UPDATE public.repair_damages SET status = 'finalizado' WHERE id = current_setting('t.d1')::uuid;
UPDATE public.repair_damages SET finalized_by = current_setting('t.tec')::uuid WHERE id = current_setting('t.d1')::uuid;
SELECT set_config('t.cliente_user', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true),
       set_config('t.quality_user', (SELECT id::text FROM auth.users WHERE email = 'quality@vindgroup.test'), true),
       set_config('t.planner_user', (SELECT id::text FROM auth.users WHERE email = 'planner_palas@vindgroup.test'), true),
       set_config('t.ruta_f1', 'prueba-87/' || current_setting('t.f1') || '.jpg', true),
       set_config('t.ruta_f2', 'prueba-87/' || current_setting('t.f2') || '.jpg', true),
       set_config('t.ruta_f5', 'prueba-87/' || current_setting('t.f5') || '.jpg', true),
       set_config('t.ruta_f6', 'prueba-87/' || current_setting('t.f6') || '.jpg', true);
-- los archivos de las fotos en Storage: f2 va en la foto fija; f1 está excluida, f5 es de otro daño y f6 no está en el borrador
INSERT INTO storage.objects (bucket_id, name)
SELECT 'field-photos', x FROM unnest(ARRAY[current_setting('t.ruta_f1'), current_setting('t.ruta_f2'), current_setting('t.ruta_f5'),
                                           current_setting('t.ruta_f6')]) x;
-- Las versiones, observaciones, fotos y daños liberados que ve una cuenta
SELECT set_config('t.q_versiones', format('SELECT 1 FROM public.service_report_versions WHERE report_id = %L', current_setting('t.inf')), true),
       set_config('t.q_informe', format('SELECT 1 FROM public.service_reports WHERE id = %L', current_setting('t.inf')), true),
       set_config('t.q_observaciones', format('SELECT 1 FROM public.service_report_observations WHERE report_id = %L', current_setting('t.inf')), true),
       set_config('t.q_borrador', format('SELECT 1 FROM public.service_report_drafts WHERE report_id = %L', current_setting('t.inf')), true),
       set_config('t.q_liberados', format('SELECT 1 FROM public.client_released_damages WHERE id = %L', current_setting('t.d1')), true),
       set_config('t.q_fotos', format('SELECT 1 FROM storage.objects WHERE bucket_id = ''field-photos'' AND name LIKE ''prueba-87/%%''', ''), true);
DO $$ BEGIN
  ASSERT current_setting('t.cliente_user') <> '' AND private.is_project_client(current_setting('t.p1')::uuid) IS NOT NULL,
         'datos: falta client@';
  ASSERT EXISTS (SELECT 1 FROM public.company_contacts cc JOIN public.projects_backoffice p ON p.client_id = cc.company_id
                  WHERE cc.user_id = current_setting('t.cliente_user')::uuid AND cc.is_active AND p.id = current_setting('t.p1')::uuid),
         'datos: client@ no es contacto de la empresa de PE-0001-26';
  ASSERT EXISTS (SELECT 1 FROM public.company_contacts cc JOIN auth.users u ON u.id = cc.user_id
                  WHERE u.email = 'cliente01@cliente.test' AND cc.is_active
                    AND cc.company_id IS DISTINCT FROM (SELECT client_id FROM public.projects_backoffice WHERE id = current_setting('t.p1')::uuid)),
         'datos: cliente01@cliente.test no es contacto de otra empresa';
  ASSERT (SELECT count(*) FROM pg_temp.calidad()) >= 2, 'datos: hacen falta al menos dos cuentas con quality:write';
  ASSERT current_setting('t.quality_user')::uuid IN (SELECT pg_temp.calidad()), 'datos: quality@ no tiene quality:write';
END $$;

-- T13 el técnico envía la versión 3; quién no revisa; motivo corto; el planner la devuelve con motivo -------------------------
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.submit_repair_report(current_setting('t.inf')::uuid) = 3, 'T13 el envío del técnico no devolvió la versión 3';
END $$;
RESET ROLE;
DO $$
DECLARE caso record; r text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('supervisor',             'supervisor@vindgroup.test',    current_setting('t.inf'), 3, true,  NULL, '42501 Sin permiso para revisar este informe'),
      ('cliente',                'client@vindgroup.test',        current_setting('t.inf'), 3, true,  NULL, '42501 Sin permiso para revisar este informe'),
      ('otro técnico',           'auxiliar@vindgroup.test',      current_setting('t.inf'), 3, true,  NULL, '42501 Sin permiso para revisar este informe'),
      ('el técnico',             'repairer@vindgroup.test',      current_setting('t.inf'), 3, true,  NULL, '42501 Sin permiso para revisar este informe'),
      ('Calidad en el paso del coordinador', 'quality@vindgroup.test', current_setting('t.inf'), 3, true, NULL,
                                 '42501 Sin permiso para revisar este informe'),
      ('informe inexistente',    'coord_palas@vindgroup.test',   '87870000-0000-4000-8000-0000000000ff', 1, true, NULL,
                                 '42501 Sin permiso para revisar este informe'),
      ('motivo corto',           'coord_palas@vindgroup.test',   current_setting('t.inf'), 3, false, 'corto',
                                 'P0001 El motivo debe tener al menos 10 caracteres'),
      ('motivo con relleno',     'coord_palas@vindgroup.test',   current_setting('t.inf'), 3, false, '   corto      ',
                                 'P0001 El motivo debe tener al menos 10 caracteres'),
      ('sin motivo',             'coord_palas@vindgroup.test',   current_setting('t.inf'), 3, false, NULL,
                                 'P0001 El motivo debe tener al menos 10 caracteres'),
      ('versión inexistente',    'coord_palas@vindgroup.test',   current_setting('t.inf'), 9, true,  NULL, 'P0001 La versión ya no está en revisión'),
      ('versión ya decidida',    'coord_palas@vindgroup.test',   current_setting('t.inf'), 1, true,  NULL, 'P0001 La versión ya no está en revisión')
    ) AS x(nombre, cuenta, informe, version, aprobar, motivo, esperado)
  LOOP
    r := pg_temp.error_de(caso.cuenta, format('SELECT public.review_repair_report(%L::uuid, %s::smallint, %L::boolean, %L)',
                                              caso.informe, caso.version, caso.aprobar, caso.motivo));
    ASSERT r = caso.esperado, format('T13 (%s) se esperaba «%s» y fue «%s»', caso.nombre, caso.esperado, r);
  END LOOP;
  ASSERT (SELECT status FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 3) = 'ENVIADO_A_REVISION'
     AND NOT EXISTS (SELECT 1 FROM public.service_report_observations WHERE report_id = current_setting('t.inf')::uuid),
         'T13 un intento rechazado cambió la versión 3 o dejó observación';
END $$;
SELECT set_config('t.avisos_t13', (SELECT count(*)::text FROM public.notifications), true);
SELECT pg_temp.como('planner_palas@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.review_repair_report(current_setting('t.inf')::uuid, 3::smallint, false, '  Falta la foto final del laminado  ');
RESET ROLE;
DO $$
DECLARE r text;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 3
                    AND status = 'RECHAZADO' AND coordinator_approved_by IS NULL AND released_at IS NULL),
         'T13 la versión 3 no quedó RECHAZADO (sin aprobación ni liberación)';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.service_report_versions' AND action = 'UPDATE'
                    AND new_data ->> 'report_id' = current_setting('t.inf') AND new_data ->> 'version_no' = '3'
                    AND new_data ->> 'status' = 'REVISION_COORDINADOR'),
         'T13 la devolución no pasó por REVISION_COORDINADOR';
  ASSERT (SELECT count(*) FROM public.service_report_observations WHERE report_id = current_setting('t.inf')::uuid AND version_no = 3) = 1
     AND EXISTS (SELECT 1 FROM public.service_report_observations WHERE report_id = current_setting('t.inf')::uuid AND version_no = 3
                    AND comment = 'Falta la foto final del laminado' AND raised_by = current_setting('t.planner_user')::uuid),
         'T13 no quedó la observación con el motivo (sin espacios a los lados) del planner';
  ASSERT EXISTS (SELECT 1 FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid AND holder = 'tecnico'
                    AND return_reason = 'Falta la foto final del laminado'),
         'T13 el borrador no volvió al técnico con el motivo';
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_t13')::bigint + 1
     AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = current_setting('t.tec_user')::uuid AND kind = 'sistema'
                    AND title = 'Informe devuelto por el coordinador'
                    AND body = 'PE-0001-26/A-INF-87-001 · Versión 3 · Falta la foto final del laminado'),
         'T13 el técnico no recibió (solo) el aviso «Informe devuelto por el coordinador» con el motivo';
  -- doble clic: la segunda vez la versión ya no está en revisión
  r := pg_temp.error_de('planner_palas@vindgroup.test',
                        format('SELECT public.review_repair_report(%L::uuid, 3::smallint, false, %L)', current_setting('t.inf'), 'Otro motivo bastante largo'));
  ASSERT r = 'P0001 La versión ya no está en revisión', format('T13 segunda devolución («%s»)', r);
END $$;

-- T14 el técnico envía la versión 4; el coordinador la aprueba (pasa a Calidad, con su nombre) --------------------------------
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.submit_repair_report(current_setting('t.inf')::uuid) = 4, 'T14 el envío del técnico no devolvió la versión 4';
END $$;
RESET ROLE;
SELECT set_config('t.avisos_t14', (SELECT count(*)::text FROM public.notifications), true);
SELECT pg_temp.como('coord_palas@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.review_repair_report(current_setting('t.inf')::uuid, 4::smallint, true, NULL);
RESET ROLE;
DO $$
DECLARE r text;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 4
                    AND status = 'ENVIADO_A_CALIDAD' AND created_by = current_setting('t.tec_user')::uuid
                    AND coordinator_approved_by = current_setting('t.coord_user')::uuid AND coordinator_approved_at IS NOT NULL
                    AND coordinator_name = current_setting('t.coord_nombre') AND released_at IS NULL),
         'T14 la versión 4 no quedó ENVIADO_A_CALIDAD con la aprobación y el nombre del coordinador';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.service_report_versions' AND action = 'UPDATE'
                    AND new_data ->> 'report_id' = current_setting('t.inf') AND new_data ->> 'version_no' = '4'
                    AND new_data ->> 'status' = 'REVISION_COORDINADOR'),
         'T14 la aprobación no pasó por REVISION_COORDINADOR';
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_t14')::bigint + (SELECT count(*) FROM pg_temp.calidad())
     AND NOT EXISTS (SELECT 1 FROM pg_temp.calidad() q(user_id)
                      WHERE NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = q.user_id AND n.kind = 'sistema'
                                           AND n.title = 'Informe de reparación por aceptar'
                                           AND n.body = 'PE-0001-26/A-INF-87-001 · Versión 4')),
         'T14 Calidad (quality:write) no recibió (solo) el aviso «Informe de reparación por aceptar»';
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.review_repair_report(%L::uuid, 4::smallint, true, NULL)', current_setting('t.inf')));
  ASSERT r = 'P0001 La versión ya no está en revisión', format('T14 el coordinador aprobó dos veces («%s»)', r);
  -- el coordinador no hace el paso de Calidad: para él la versión ya no está en revisión
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.review_repair_report(%L::uuid, 4::smallint, false, %L)', current_setting('t.inf'), 'Motivo suficientemente largo'));
  ASSERT r = 'P0001 La versión ya no está en revisión', format('T14 el coordinador hizo el paso de Calidad («%s»)', r);
  ASSERT (SELECT status FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 4) = 'ENVIADO_A_CALIDAD'
     AND NOT EXISTS (SELECT 1 FROM public.service_report_observations WHERE report_id = current_setting('t.inf')::uuid AND version_no = 4),
         'T14 un intento del coordinador cambió la versión 4';
  -- el cliente todavía no ve nada
  ASSERT pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_versiones')) = 0
     AND pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_informe')) = 0
     AND pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_liberados')) = 0
     AND pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_fotos')) = 0,
         'T14 el cliente ve el informe, el daño o las fotos antes de que Calidad acepte';
END $$;

-- T15 nadie cambia a mano una versión del informe de reparación (estado ni columnas), ni el informe ---------------------------
DO $$
DECLARE caso record; cuenta text; r text;
BEGIN
  FOREACH cuenta IN ARRAY ARRAY['coord_palas@vindgroup.test', 'quality@vindgroup.test', 'repairer@vindgroup.test'] LOOP
    FOR caso IN SELECT * FROM (VALUES
        ('pasar a REVISION_CALIDAD', format('UPDATE public.service_report_versions SET status = ''REVISION_CALIDAD'' WHERE report_id = %L AND version_no = 4',
                                            current_setting('t.inf'))),
        ('aceptar',                  format('UPDATE public.service_report_versions SET status = ''ACEPTADO'', released_at = now() WHERE report_id = %L AND version_no = 4',
                                            current_setting('t.inf'))),
        ('rechazar',                 format('UPDATE public.service_report_versions SET status = ''RECHAZADO'' WHERE report_id = %L AND version_no = 4',
                                            current_setting('t.inf'))),
        ('cambiar el nombre',        format('UPDATE public.service_report_versions SET coordinator_name = ''Otro'' WHERE report_id = %L AND version_no = 4',
                                            current_setting('t.inf'))),
        ('cambiar el folio',         format('UPDATE public.service_reports SET folio = ''PE-0001-26/A-OTRO'' WHERE id = %L', current_setting('t.inf'))),
        ('cambiar el daño',          format('UPDATE public.service_reports SET repair_damage_id = %L WHERE id = %L', current_setting('t.d2'), current_setting('t.inf')))
      ) AS x(nombre, sentencia)
    LOOP
      r := pg_temp.filas_de(cuenta, caso.sentencia);
      ASSERT r = '0 filas' OR r LIKE '42501 %', format('T15 %s pudo %s directo («%s»)', cuenta, caso.nombre, r);
    END LOOP;
  END LOOP;
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 4
                    AND status = 'ENVIADO_A_CALIDAD' AND coordinator_name = current_setting('t.coord_nombre') AND released_at IS NULL),
         'T15 un UPDATE directo cambió la versión 4';
  ASSERT EXISTS (SELECT 1 FROM public.service_reports WHERE id = current_setting('t.inf')::uuid AND folio = 'PE-0001-26/A-INF-87-001'
                    AND repair_damage_id = current_setting('t.d1')::uuid),
         'T15 un UPDATE directo cambió el informe';
END $$;

-- T15b (seguimiento) observaciones de reparación solo por las funciones; las de inspección siguen igual --------------------------
-- Informe de inspección propio de PE-0001-26 con la versión 1 enviada a revisión (como postgres)
SELECT set_config('t.insp_obs', gen_random_uuid()::text, true);
INSERT INTO public.service_reports (id, project_id, report_type, folio)
VALUES (current_setting('t.insp_obs')::uuid, current_setting('t.p1')::uuid, 'inspeccion', 'INSP-87-OBS');
INSERT INTO public.service_report_versions (report_id, version_no, created_by)
VALUES (current_setting('t.insp_obs')::uuid, 1, current_setting('t.tec_user')::uuid);
DO $$
DECLARE cuenta text; r text;
BEGIN
  FOREACH cuenta IN ARRAY ARRAY['coord_palas@vindgroup.test', 'quality@vindgroup.test'] LOOP
    r := pg_temp.error_de(cuenta, format('INSERT INTO public.service_report_observations (report_id, version_no, comment) VALUES (%L, 4, ''Observación a mano'')',
                                         current_setting('t.inf')));
    ASSERT r LIKE '42501 %', format('T15b %s insertó a mano una observación de reparación («%s»)', cuenta, r);
    r := pg_temp.filas_de(cuenta, format('UPDATE public.service_report_observations SET resolved_at = now() WHERE report_id = %L',
                                         current_setting('t.inf')));
    ASSERT r = '0 filas' OR r LIKE '42501 %', format('T15b %s cerró a mano una observación de reparación («%s»)', cuenta, r);
    r := pg_temp.error_de(cuenta, format('INSERT INTO public.service_report_observations (report_id, version_no, comment) VALUES (%L, 1, %L)',
                                         current_setting('t.insp_obs'), 'Observación de ' || cuenta));
    ASSERT r = 'sin error', format('T15b %s ya no observa un informe de inspección («%s»)', cuenta, r);
  END LOOP;
  r := pg_temp.filas_de('quality@vindgroup.test', format('UPDATE public.service_report_observations SET resolved_at = now() WHERE report_id = %L',
                                                         current_setting('t.insp_obs')));
  ASSERT r = '2 filas', format('T15b Calidad ya no cierra observaciones de inspección («%s»)', r);
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_report_observations WHERE report_id = current_setting('t.inf')::uuid AND version_no = 4)
     AND NOT EXISTS (SELECT 1 FROM public.service_report_observations WHERE report_id = current_setting('t.inf')::uuid AND resolved_at IS NOT NULL),
         'T15b quedó o se cerró a mano una observación de reparación';
END $$;

-- T16 Calidad devuelve la versión 4: el borrador pasa al coordinador con el motivo y aviso ------------------------------------
SELECT set_config('t.avisos_t16', (SELECT count(*)::text FROM public.notifications), true);
DO $$
DECLARE r text;
BEGIN
  r := pg_temp.error_de('quality@vindgroup.test',
                        format('SELECT public.review_repair_report(%L::uuid, 4::smallint, false, %L)', current_setting('t.inf'), '  nueve    '));
  ASSERT r = 'P0001 El motivo debe tener al menos 10 caracteres', format('T16 motivo corto de Calidad («%s»)', r);
END $$;
SELECT pg_temp.como('quality@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.review_repair_report(current_setting('t.inf')::uuid, 4::smallint, false, 'La foto final no muestra el borde de ataque');
RESET ROLE;
DO $$
DECLARE r text;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 4
                    AND status = 'RECHAZADO' AND released_at IS NULL AND coordinator_approved_by = current_setting('t.coord_user')::uuid),
         'T16 la versión 4 no quedó RECHAZADO';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.service_report_versions' AND action = 'UPDATE'
                    AND new_data ->> 'report_id' = current_setting('t.inf') AND new_data ->> 'version_no' = '4'
                    AND new_data ->> 'status' = 'REVISION_CALIDAD'),
         'T16 la devolución no pasó por REVISION_CALIDAD';
  ASSERT EXISTS (SELECT 1 FROM public.service_report_observations WHERE report_id = current_setting('t.inf')::uuid AND version_no = 4
                    AND comment = 'La foto final no muestra el borde de ataque' AND raised_by = current_setting('t.quality_user')::uuid),
         'T16 no quedó la observación de Calidad';
  ASSERT EXISTS (SELECT 1 FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid AND holder = 'coordinador'
                    AND return_reason = 'La foto final no muestra el borde de ataque'),
         'T16 el borrador no pasó al coordinador con el motivo';
  -- el coordinador del proyecto (también su planner y quien aprobó): un solo aviso
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_t16')::bigint + 1
     AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = current_setting('t.coord_user')::uuid AND kind = 'sistema'
                    AND title = 'Informe devuelto por Calidad'
                    AND body = 'PE-0001-26/A-INF-87-001 · Versión 4 · La foto final no muestra el borde de ataque'),
         'T16 el coordinador no recibió (solo) el aviso «Informe devuelto por Calidad»';
  r := pg_temp.error_de('repairer@vindgroup.test',
                        format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'), current_setting('t.c_coord')));
  ASSERT r = '42501 El informe no está en tus manos', format('T16 el técnico guardó el borrador del coordinador («%s»)', r);
  r := pg_temp.error_de('quality@vindgroup.test',
                        format('SELECT public.review_repair_report(%L::uuid, 4::smallint, true, NULL)', current_setting('t.inf')));
  ASSERT r = 'P0001 La versión ya no está en revisión', format('T16 Calidad aceptó lo que devolvió («%s»)', r);
END $$;

-- T17 el coordinador con el borrador: un proceso nuevo (CL) se agrega al guardar; lo regresa al técnico; ciclo hasta reenviar ---
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
VALUES ('87870000-0000-4000-8000-0000000000e9', current_setting('t.d1')::uuid, (SELECT id FROM public.repair_processes WHERE code = 'CL'),
        current_setting('t.tec')::uuid, 'APROBADO', '{"temp_curado": 60}', timestamptz '2026-12-22 18:00+00');
DO $$
DECLARE r text; c jsonb;
BEGIN
  -- quitar un proceso que el borrador ya tenía no se puede; guardar sin el nuevo lo agrega y respeta lo del coordinador
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'),
                               current_setting('t.c_coord')::jsonb #- '{processes,1}'));
  ASSERT r = 'P0001 El borrador debe incluir todos los procesos del daño', format('T17 el coordinador quitó un proceso («%s»)', r);
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'),
                               jsonb_set(current_setting('t.c_coord')::jsonb, '{processes,0,values,0,value}', '40')));
  ASSERT r = 'sin error', format('T17 el coordinador no pudo guardar con un proceso nuevo en el daño («%s»)', r);
  c := (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid);
  ASSERT (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements(c -> 'processes') WITH ORDINALITY x(p, o)) = '["EPDR", "EN", "RN", "CL"]'
     AND c #> '{processes,0,values,0,value}' = '40'
     AND c #> '{processes,3}' = (SELECT p FROM jsonb_array_elements(private.build_repair_report_content(current_setting('t.d1')::uuid) -> 'processes') p
                                  WHERE p ->> 'code' = 'CL')
     AND (c - 'processes') = (current_setting('t.c_coord')::jsonb - 'processes'),
         format('T17 el borrador del coordinador no quedó con lo suyo más CL de campo: %s', c -> 'processes');
  ASSERT (SELECT holder FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) = 'coordinador',
         'T17 guardar cambió quién tiene el borrador';
  -- regresarlo al técnico: solo quien lo tiene, con motivo
  r := pg_temp.error_de('repairer@vindgroup.test',
                        format('SELECT public.return_repair_report_to_technician(%L::uuid, %L)', current_setting('t.inf'), 'Motivo suficientemente largo'));
  ASSERT r = '42501 El informe no está en tus manos', format('T17 el técnico se regresó el borrador («%s»)', r);
  r := pg_temp.error_de('quality@vindgroup.test',
                        format('SELECT public.return_repair_report_to_technician(%L::uuid, %L)', current_setting('t.inf'), 'Motivo suficientemente largo'));
  ASSERT r = '42501 El informe no está en tus manos', format('T17 Calidad regresó el borrador al técnico («%s»)', r);
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.return_repair_report_to_technician(%L::uuid, %L)', current_setting('t.inf'), 'corto'));
  ASSERT r = 'P0001 El motivo debe tener al menos 10 caracteres', format('T17 regresar con motivo corto («%s»)', r);
END $$;
-- T17b (seguimiento) CL deja de contar (NO_REALIZADO): guardar lo que tenía el coordinador (con CL) lo quita y respeta lo demás;
-- un proceso ajeno que el borrador no tenía sigue rechazado; CL vuelve a contar y guardar sin él lo agrega otra vez
UPDATE public.process_runs SET status = 'NO_REALIZADO' WHERE id = '87870000-0000-4000-8000-0000000000e9';
DO $$
DECLARE r text; c jsonb; antes jsonb := (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid);
BEGIN
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'),
                               jsonb_set(antes, '{processes,1,process_id}', (SELECT to_jsonb(id) FROM public.repair_processes WHERE code = 'LFV'))));
  ASSERT r = 'P0001 Hay procesos que no son de este daño', format('T17b el coordinador guardó un proceso ajeno («%s»)', r);
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'),
                               jsonb_set(antes, '{processes,0,values,0,value}', '41')));
  ASSERT r = 'sin error', format('T17b el coordinador no pudo guardar con un proceso que dejó de contar («%s»)', r);
  c := (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid);
  ASSERT (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements(c -> 'processes') WITH ORDINALITY x(p, o)) = '["EPDR", "EN", "RN"]'
     AND c #> '{processes,0,values,0,value}' = '41'
     AND c #> '{processes,1}' = antes #> '{processes,1}' AND c #> '{processes,2}' = antes #> '{processes,2}'
     AND (c - 'processes') = (antes - 'processes'),
         format('T17b no se quitó CL o cambió lo demás del coordinador: %s', c -> 'processes');
END $$;
UPDATE public.process_runs SET status = 'APROBADO' WHERE id = '87870000-0000-4000-8000-0000000000e9';
DO $$
DECLARE r text; c jsonb; antes jsonb := (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid);
BEGIN
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', current_setting('t.inf'), antes));
  ASSERT r = 'sin error', format('T17b el coordinador no pudo guardar con CL de vuelta («%s»)', r);
  c := (SELECT content FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid);
  ASSERT (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements(c -> 'processes') WITH ORDINALITY x(p, o)) = '["EPDR", "EN", "RN", "CL"]'
     AND c #> '{processes,0,values,0,value}' = '41',
         format('T17b CL no volvió con sus datos de campo: %s', c -> 'processes');
END $$;
SELECT set_config('t.avisos_t17', (SELECT count(*)::text FROM public.notifications), true);
SELECT pg_temp.como('coord_palas@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.return_repair_report_to_technician(current_setting('t.inf')::uuid, ' Agrega la medición del curado ');
RESET ROLE;
DO $$
DECLARE r text;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid AND holder = 'tecnico'
                    AND return_reason = 'Agrega la medición del curado'),
         'T17 el borrador no pasó al técnico con el motivo';
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_t17')::bigint + 1
     AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = current_setting('t.tec_user')::uuid AND kind = 'sistema'
                    AND title = 'Informe devuelto por el coordinador'
                    AND body = 'PE-0001-26/A-INF-87-001 · Agrega la medición del curado'),
         'T17 el técnico no recibió (solo) el aviso de la devolución del coordinador';
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.return_repair_report_to_technician(%L::uuid, %L)', current_setting('t.inf'), 'Motivo suficientemente largo'));
  ASSERT r = '42501 El informe no está en tus manos', format('T17 el coordinador lo regresó dos veces («%s»)', r);
END $$;
-- el técnico envía la v5 (con CL); el coordinador la aprueba; Calidad la devuelve; el coordinador la reenvía: v6 directo a Calidad
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.submit_repair_report(current_setting('t.inf')::uuid) = 5, 'T17 el envío del técnico no devolvió la versión 5';
END $$;
RESET ROLE;
SELECT pg_temp.como('coord_palas@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.review_repair_report(current_setting('t.inf')::uuid, 5::smallint, true, NULL);
RESET ROLE;
SELECT pg_temp.como('quality@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.review_repair_report(current_setting('t.inf')::uuid, 5::smallint, false, 'Falta el lote del consumible general');
RESET ROLE;
SELECT pg_temp.como('coord_palas@vindgroup.test');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT public.submit_repair_report(current_setting('t.inf')::uuid) = 6, 'T17 el reenvío del coordinador no devolvió la versión 6';
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT jsonb_agg(p ->> 'code' ORDER BY o) FROM jsonb_array_elements((SELECT snapshot FROM public.service_report_versions
           WHERE report_id = current_setting('t.inf')::uuid AND version_no = 5) -> 'processes') WITH ORDINALITY x(p, o)) = '["EPDR", "EN", "RN", "CL"]',
         'T17 la versión 5 no lleva CL';
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 5 AND status = 'RECHAZADO'
                    AND coordinator_approved_by = current_setting('t.coord_user')::uuid)
     AND EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 6
                    AND status = 'ENVIADO_A_CALIDAD' AND created_by = current_setting('t.coord_user')::uuid
                    AND coordinator_approved_by = current_setting('t.coord_user')::uuid),
         'T17 la versión 5 no quedó RECHAZADO o la 6 no quedó ENVIADO_A_CALIDAD aprobada por el coordinador';
  ASSERT (SELECT holder FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) = 'coordinador'
     AND (SELECT return_reason FROM public.service_report_drafts WHERE report_id = current_setting('t.inf')::uuid) IS NULL,
         'T17 tras el reenvío del coordinador el borrador no quedó de su lado y sin motivo';
END $$;

-- T18 quien aprobó como coordinador no acepta, aunque también tenga quality:write ----------------------------------------------
INSERT INTO public.user_roles (user_id, role_key) VALUES (current_setting('t.coord_user')::uuid, 'quality');
DO $$
DECLARE r text;
BEGIN
  r := pg_temp.error_de('coord_palas@vindgroup.test',
                        format('SELECT public.review_repair_report(%L::uuid, 6::smallint, true, NULL)', current_setting('t.inf')));
  ASSERT r = 'P0001 Quien acepta no puede ser quien aprobó como coordinador', format('T18 el coordinador aceptó lo que aprobó («%s»)', r);
  ASSERT (SELECT status FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 6) = 'ENVIADO_A_CALIDAD',
         'T18 la versión 6 cambió';
END $$;
DELETE FROM public.user_roles WHERE user_id = current_setting('t.coord_user')::uuid AND role_key = 'quality';

-- T19 Calidad acepta la versión 6: ACEPTADO, firma calidad única, daño liberado, avisos al técnico y al cliente ------------------
SELECT set_config('t.avisos_t19', (SELECT count(*)::text FROM public.notifications), true);
SELECT pg_temp.como('quality@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.review_repair_report(current_setting('t.inf')::uuid, 6::smallint, true, NULL);
RESET ROLE;
DO $$
DECLARE caso record; r text;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 6
                    AND status = 'ACEPTADO' AND released_by = current_setting('t.quality_user')::uuid AND released_at IS NOT NULL
                    AND client_signed_at IS NULL),
         'T19 la versión 6 no quedó ACEPTADO, liberada por quality@';
  ASSERT EXISTS (SELECT 1 FROM public.audit_logs WHERE table_name = 'public.service_report_versions' AND action = 'UPDATE'
                    AND new_data ->> 'report_id' = current_setting('t.inf') AND new_data ->> 'version_no' = '6'
                    AND new_data ->> 'status' = 'REVISION_CALIDAD'),
         'T19 la aceptación no pasó por REVISION_CALIDAD';
  ASSERT (SELECT count(*) FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.d1')::uuid AND signer_role = 'calidad') = 1
     AND EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.d1')::uuid AND signer_role = 'calidad'
                    AND signed_by = current_setting('t.quality_user')::uuid AND legacy_signer_id = current_setting('t.quality_user')),
         'T19 no quedó una sola firma calidad de quality@';
  ASSERT private.repair_released(current_setting('t.d1')::uuid), 'T19 el daño no quedó liberado';
  ASSERT (SELECT count(*) FROM public.notifications) = current_setting('t.avisos_t19')::bigint + 2
     AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = current_setting('t.tec_user')::uuid AND kind = 'sistema'
                    AND title = 'Informe de reparación disponible' AND body = 'PE-0001-26/A-INF-87-001 · Versión 6')
     AND EXISTS (SELECT 1 FROM public.notifications WHERE user_id = current_setting('t.cliente_user')::uuid AND kind = 'sistema'
                    AND title = 'Informe de reparación disponible' AND body = 'PE-0001-26/A-INF-87-001 · Versión 6'),
         'T19 el técnico y el cliente no recibieron (solo) el aviso «Informe de reparación disponible»';
  -- doble clic: una sola aceptación y una sola firma
  r := pg_temp.error_de('quality@vindgroup.test',
                        format('SELECT public.review_repair_report(%L::uuid, 6::smallint, true, NULL)', current_setting('t.inf')));
  ASSERT r = 'P0001 La versión ya no está en revisión', format('T19 segunda aceptación («%s»)', r);
  ASSERT (SELECT count(*) FROM public.repair_damage_signoffs WHERE damage_id = current_setting('t.d1')::uuid AND signer_role = 'calidad') = 1,
         'T19 dos aceptaciones dejaron dos firmas';
  -- aceptado: ya nadie tiene el borrador
  FOR caso IN SELECT * FROM (VALUES ('repairer@vindgroup.test'), ('coord_palas@vindgroup.test')) AS x(cuenta) LOOP
    r := pg_temp.error_de(caso.cuenta, format('SELECT public.submit_repair_report(%L::uuid)', current_setting('t.inf')));
    ASSERT r = '42501 El informe no está en tus manos', format('T19 %s envió un informe aceptado («%s»)', caso.cuenta, r);
  END LOOP;
END $$;

-- T20 qué ve el cliente: su versión aceptada y sus fotos; nada de observaciones ni borradores; el de otra empresa, nada ----------
DO $$
DECLARE n bigint; v jsonb;
BEGIN
  ASSERT pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_versiones')) = 1, 'T20 el cliente no ve solo la versión aceptada';
  PERFORM pg_temp.como('client@vindgroup.test');
  SET LOCAL ROLE authenticated;
  v := (SELECT snapshot FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 6);
  RESET ROLE;
  ASSERT v = (SELECT snapshot FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 6),
         'T20 el cliente no lee la foto fija de la versión aceptada';
  ASSERT pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_informe')) = 1, 'T20 el cliente no ve el informe';
  ASSERT pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_liberados')) = 1, 'T20 el cliente no ve el daño liberado';
  ASSERT pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_observaciones')) = 0, 'T20 el cliente lee observaciones';
  ASSERT pg_temp.cuantas('client@vindgroup.test', current_setting('t.q_borrador')) = 0, 'T20 el cliente lee el borrador';
  PERFORM pg_temp.como('client@vindgroup.test');
  SET LOCAL ROLE authenticated;
  n := (SELECT count(*) FROM storage.objects WHERE bucket_id = 'field-photos' AND name = current_setting('t.ruta_f2'));
  v := (SELECT jsonb_agg(name ORDER BY name) FROM storage.objects WHERE bucket_id = 'field-photos' AND name LIKE 'prueba-87/%');
  RESET ROLE;
  ASSERT n = 1 AND v = jsonb_build_array(current_setting('t.ruta_f2')),
         format('T20 el cliente no ve solo la foto que lleva la versión aceptada: %s', v);
  FOR v IN SELECT to_jsonb(x) FROM unnest(ARRAY['q_versiones', 'q_informe', 'q_liberados', 'q_observaciones', 'q_borrador', 'q_fotos']) x LOOP
    n := pg_temp.cuantas('cliente01@cliente.test', current_setting('t.' || (v #>> '{}')));
    ASSERT n = 0, format('T20 el cliente de otra empresa ve %s filas de %s', n, v #>> '{}');
  END LOOP;
END $$;

-- T21 el cliente firma una vez; nadie más firma ---------------------------------------------------------------------------------
DO $$
DECLARE caso record; r text;
BEGIN
  FOR caso IN SELECT * FROM (VALUES
      ('cliente de otra empresa', 'cliente01@cliente.test', 6, '42501 Solo el cliente del proyecto firma el informe'),
      ('coordinador',             'coord_palas@vindgroup.test', 6, '42501 Solo el cliente del proyecto firma el informe'),
      ('Calidad',                 'quality@vindgroup.test', 6, '42501 Solo el cliente del proyecto firma el informe'),
      ('versión rechazada',       'client@vindgroup.test', 5, 'P0001 El cliente firma solo lo liberado'),
      ('versión inexistente',     'client@vindgroup.test', 9, 'P0001 El cliente firma solo lo liberado')
    ) AS x(nombre, cuenta, version, esperado)
  LOOP
    r := pg_temp.error_de(caso.cuenta, format('SELECT public.sign_repair_report(%L::uuid, %s::smallint)', current_setting('t.inf'), caso.version));
    ASSERT r = caso.esperado, format('T21 (%s) se esperaba «%s» y fue «%s»', caso.nombre, caso.esperado, r);
  END LOOP;
  r := pg_temp.error_de('client@vindgroup.test', 'SELECT public.sign_repair_report(''87870000-0000-4000-8000-0000000000ff''::uuid, 1::smallint)');
  ASSERT r = '42501 Solo el cliente del proyecto firma el informe', format('T21 informe inexistente («%s»)', r);
  -- (seguimiento) la firma con archivo de cal_01 ya no firma un informe de reparación
  r := pg_temp.error_de('client@vindgroup.test',
                        format('SELECT public.sign_service_report(%L::uuid, 6::smallint, %L, ''image/png'', 2048, %L)',
                               current_setting('t.inf'), current_setting('t.inf') || '/6/firma.png', repeat('a', 64)));
  ASSERT r = '42501 El informe de reparación se firma con sign_repair_report', format('T21 sign_service_report firmó reparación («%s»)', r);
  ASSERT (SELECT client_signed_at FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 6) IS NULL,
         'T21 un intento rechazado firmó';
END $$;
SELECT pg_temp.como('client@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.sign_repair_report(current_setting('t.inf')::uuid, 6::smallint);
RESET ROLE;
DO $$
DECLARE r text;
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.inf')::uuid AND version_no = 6
                    AND status = 'ACEPTADO' AND client_signed_by = current_setting('t.cliente_user')::uuid AND client_signed_at IS NOT NULL
                    AND client_signer_name = (SELECT name FROM public.company_contacts WHERE user_id = current_setting('t.cliente_user')::uuid)
                    AND client_signature_file_id IS NULL),
         'T21 la firma electrónica no quedó (quién, cuándo y el nombre del contacto, sin archivo)';
  r := pg_temp.error_de('client@vindgroup.test', format('SELECT public.sign_repair_report(%L::uuid, 6::smallint)', current_setting('t.inf')));
  ASSERT r = 'P0001 Esta versión ya está firmada', format('T21 segunda firma («%s»)', r);
END $$;
-- T21b (seguimiento) un informe de inspección aceptado se sigue firmando con sign_service_report (con archivo)
SELECT set_config('t.insp_firma', gen_random_uuid()::text, true);
INSERT INTO public.service_reports (id, project_id, report_type, folio)
VALUES (current_setting('t.insp_firma')::uuid, current_setting('t.p1')::uuid, 'inspeccion', 'INSP-87-FIRMA');
INSERT INTO public.service_report_versions (report_id, version_no, status, created_by, released_at)
VALUES (current_setting('t.insp_firma')::uuid, 1, 'ACEPTADO', current_setting('t.tec_user')::uuid, now());
INSERT INTO storage.objects (bucket_id, name) VALUES ('service-reports', current_setting('t.insp_firma') || '/1/firma.png');
DO $$
DECLARE r text;
BEGIN
  r := pg_temp.error_de('client@vindgroup.test',
                        format('SELECT public.sign_service_report(%L::uuid, 1::smallint, %L, ''image/png'', 2048, %L)',
                               current_setting('t.insp_firma'), current_setting('t.insp_firma') || '/1/firma.png', repeat('a', 64)));
  ASSERT r = 'sin error', format('T21b el cliente ya no firma un informe de inspección («%s»)', r);
  ASSERT EXISTS (SELECT 1 FROM public.service_report_versions WHERE report_id = current_setting('t.insp_firma')::uuid AND version_no = 1
                    AND client_signed_by = current_setting('t.cliente_user')::uuid AND client_signature_file_id IS NOT NULL),
         'T21b la firma con archivo del informe de inspección no quedó';
END $$;

-- T22 los informes de reparación no se escriben directo; los de inspección siguen igual ---------------------------------------
DO $$
DECLARE r text;
BEGIN
  r := pg_temp.error_de('quality@vindgroup.test',
                        format('INSERT INTO public.service_reports (repair_damage_id, report_type, folio) VALUES (%L, ''reparacion'', ''PE-0001-26/A-CUALQUIERA'')',
                               current_setting('t.d2')));
  ASSERT r LIKE '42501 %', format('T22 Calidad insertó un informe de reparación a mano («%s»)', r);
  r := pg_temp.error_de('repairer@vindgroup.test',
                        format('INSERT INTO public.service_reports (repair_damage_id, report_type, folio) VALUES (%L, ''reparacion'', ''PE-0001-26/A-CUALQUIERA'')',
                               current_setting('t.d2')));
  ASSERT r LIKE '42501 %', format('T22 el técnico insertó un informe de reparación a mano («%s»)', r);
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_reports WHERE repair_damage_id = current_setting('t.d2')::uuid OR folio = 'PE-0001-26/A-CUALQUIERA'),
         'T22 quedó un informe de reparación insertado a mano';
  r := pg_temp.error_de('quality@vindgroup.test',
                        format('INSERT INTO public.service_reports (project_id, report_type, folio) VALUES (%L, ''inspeccion'', ''INSP-87-001'')',
                               current_setting('t.p1')));
  ASSERT r = 'sin error', format('T22 Calidad ya no inserta un informe de inspección («%s»)', r);
  r := pg_temp.filas_de('quality@vindgroup.test', 'UPDATE public.service_reports SET due_on = date ''2027-01-15'' WHERE folio = ''INSP-87-001''');
  ASSERT r = '1 filas', format('T22 Calidad ya no cambia un informe de inspección («%s»)', r);
END $$;

-- T23 quién lee las versiones de reparación: coordinador/planner solo de daños que ve; Calidad todas -------------------------------
-- D5 (PE-0004-26, MANTENIMIENTO, del T12): el técnico envía su versión 1
SELECT set_config('t.inf5', (SELECT id::text FROM public.service_reports WHERE repair_damage_id = current_setting('t.d5')::uuid), true);
SELECT pg_temp.como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.submit_repair_report(current_setting('t.inf5')::uuid);
RESET ROLE;
DO $$
DECLARE caso record; n bigint; q text := format('SELECT 1 FROM public.service_report_versions WHERE report_id = %L', current_setting('t.inf5'));
        vis boolean;
BEGIN
  -- planner_palas@ (alcance por línea PALAS; tiene projects:write = registro «proyectos») no ve D5; coord_palas@ (sin regla de
  -- alcance) sí
  FOR caso IN SELECT * FROM (VALUES ('coord_palas@vindgroup.test', true), ('planner_palas@vindgroup.test', false)) AS x(cuenta, esperado) LOOP
    PERFORM pg_temp.como(caso.cuenta);
    SET LOCAL ROLE authenticated;
    vis := current_setting('t.d5')::uuid IN (SELECT private.visible_damage_ids());
    RESET ROLE;
    ASSERT vis = caso.esperado, format('datos: %s %s D5 (PE-0004-26)', caso.cuenta, CASE WHEN vis THEN 've' ELSE 'no ve' END);
  END LOOP;
  PERFORM pg_temp.como('planner_palas@vindgroup.test');
  ASSERT private.can_access_registry('proyectos'), 'datos: planner_palas@ ya no tiene el registro «proyectos» (projects:write)';
  FOR caso IN SELECT * FROM (VALUES ('coord_palas@vindgroup.test', 1), ('planner_palas@vindgroup.test', 0), ('quality@vindgroup.test', 1),
                                    ('ti_dev@vindgroup.test', 1), ('repairer@vindgroup.test', 1), ('client@vindgroup.test', 0)) AS x(cuenta, esperado)
  LOOP
    n := pg_temp.cuantas(caso.cuenta, q);
    ASSERT n = caso.esperado, format('T23 %s lee %s versiones de D5 (se esperaba %s)', caso.cuenta, n, caso.esperado);
  END LOOP;
  -- del daño que sí ven, todas
  ASSERT pg_temp.cuantas('coord_palas@vindgroup.test', current_setting('t.q_versiones')) = 6
     AND pg_temp.cuantas('planner_palas@vindgroup.test', current_setting('t.q_versiones')) = 6,
         'T23 el coordinador o el planner no leen las versiones del daño que ven';
END $$;

-- T24 permisos de las funciones de la parte 2; release_repair_damage ya no es de authenticated ---------------------------------
DO $$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.review_repair_report(uuid, smallint, boolean, text)', 'public.return_repair_report_to_technician(uuid, text)',
                           'public.sign_repair_report(uuid, smallint)']
  LOOP
    ASSERT has_function_privilege('authenticated', f, 'EXECUTE'), format('T24 authenticated no ejecuta %s', f);
    ASSERT NOT has_function_privilege('anon', f, 'EXECUTE'), format('T24 anon ejecuta %s', f);
    ASSERT (SELECT prosecdef FROM pg_proc WHERE oid = f::regprocedure), format('T24 %s no es SECURITY DEFINER', f);
    ASSERT (SELECT proconfig FROM pg_proc WHERE oid = f::regprocedure) = ARRAY['search_path=""'], format('T24 %s sin search_path vacío', f);
  END LOOP;
  ASSERT NOT has_function_privilege('authenticated', 'public.release_repair_damage(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.release_repair_damage(uuid)', 'EXECUTE'),
         'T24 una cuenta ejecuta release_repair_damage';
  r := pg_temp.error_de('quality@vindgroup.test', format('SELECT public.release_repair_damage(%L::uuid)', current_setting('t.d2')));
  ASSERT r LIKE '42501 permission denied%', format('T24 quality@ llamó release_repair_damage («%s»)', r);
  ASSERT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'field_photos_client_report_select'),
         'T24 falta la política de fotos del cliente';
END $$;

-- T25 (28-dic) el lado del técnico es el equipo del daño, no todo el equipo del proyecto; un daño sin equipo no inicia -----------
-- auxiliar@ vuelve a PE-0001-26 en OTRO equipo (Equipo 87 B). D7 (equipo de repairer@, lo finalizó auxiliar@) y D8 sin equipo.
-- D8 necesita team_id NULL (los daños pueden existir sin equipo).
SELECT set_config('t.equipo_b', '87870000-0000-4000-8000-0000000000e2', true),
       set_config('t.d7', '87870000-0000-4000-8000-0000000000d7', true),
       set_config('t.d8', '87870000-0000-4000-8000-0000000000d8', true);
INSERT INTO public.project_teams (id, project_id, name) VALUES (current_setting('t.equipo_b')::uuid, current_setting('t.p1')::uuid, 'Equipo 87 B');
-- ops_12: auxiliar@ ya está en PE-0004-26 con fechas cruzadas; aquí no se prueba el choque (prueba 101)
ALTER TABLE public.project_technicians DISABLE TRIGGER project_technicians_no_overlap;
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, is_active)
VALUES (current_setting('t.p1')::uuid, current_setting('t.aux')::uuid, current_setting('t.equipo_b')::uuid, true)
ON CONFLICT (project_id, collaborator_id) DO UPDATE SET team_id = EXCLUDED.team_id, is_active = true;
ALTER TABLE public.project_technicians ENABLE TRIGGER project_technicians_no_overlap;
ALTER TABLE public.repair_damages ALTER COLUMN team_id DROP NOT NULL;
INSERT INTO public.repair_damages (id, project_id, turbine_id, blade_id, blade_position, status, repair_number, finalized_by, team_id)
SELECT x.id::uuid, current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid, 'A', 'finalizado',
       x.numero, current_setting('t.aux')::uuid, x.equipo::uuid
  FROM (VALUES (current_setting('t.d7'), 'INF-87-007', current_setting('t.equipo')),
               (current_setting('t.d8'), 'INF-87-008', NULL)) AS x(id, numero, equipo);
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at)
SELECT gen_random_uuid(), x.dano::uuid, (SELECT id FROM public.repair_processes WHERE code = 'EPDR'), current_setting('t.tec')::uuid,
       'APROBADO', '{}', now()
  FROM (VALUES (current_setting('t.d7')), (current_setting('t.d8'))) AS x(dano);
DO $$
DECLARE r text; inf uuid; q_inf text; q_borr text; q_ver text; contenido jsonb;
BEGIN
  ASSERT has_function_privilege('authenticated', 'private.is_repair_team_member(uuid)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'private.is_repair_team_user(uuid, uuid)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'private.is_repair_team_member(uuid)', 'EXECUTE'),
         'T25 permisos de las ayudas del equipo del daño';
  -- la app de campo no cambia: auxiliar@ sigue siendo del equipo del proyecto para procesos, fotos y consumos
  PERFORM pg_temp.como('auxiliar@vindgroup.test');
  ASSERT private.is_damage_member(current_setting('t.d7')::uuid), 'T25 is_damage_member cambió (la app de campo depende de él)';
  ASSERT NOT private.is_repair_team_member(current_setting('t.d7')::uuid), 'T25 auxiliar@ (otro equipo) cuenta como equipo del daño';
  PERFORM pg_temp.como('repairer@vindgroup.test');
  ASSERT private.is_repair_team_member(current_setting('t.d7')::uuid), 'T25 repairer@ no cuenta como equipo del daño';
  ASSERT NOT private.is_repair_team_member(current_setting('t.d8')::uuid), 'T25 un daño sin equipo tiene equipo';

  -- iniciar: el otro equipo no; el equipo del daño sí; sin equipo, error claro (y el cliente sigue con 42501)
  r := pg_temp.error_de('auxiliar@vindgroup.test', format('SELECT public.start_repair_report(%L::uuid)', current_setting('t.d7')));
  ASSERT r = '42501 Solo el técnico del daño inicia su informe', format('T25 otro equipo inició («%s»)', r);
  r := pg_temp.error_de('repairer@vindgroup.test', format('SELECT public.start_repair_report(%L::uuid)', current_setting('t.d8')));
  ASSERT r = 'P0001 El daño no tiene equipo asignado', format('T25 daño sin equipo («%s»)', r);
  r := pg_temp.error_de('client@vindgroup.test', format('SELECT public.start_repair_report(%L::uuid)', current_setting('t.d8')));
  ASSERT r = '42501 Solo el técnico del daño inicia su informe', format('T25 cliente ante un daño sin equipo («%s»)', r);
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_reports WHERE repair_damage_id IN (current_setting('t.d7')::uuid, current_setting('t.d8')::uuid)),
         'T25 un inicio rechazado dejó informe';
  PERFORM pg_temp.como('repairer@vindgroup.test');
  SET LOCAL ROLE authenticated;
  inf := public.start_repair_report(current_setting('t.d7')::uuid);
  RESET ROLE;
  ASSERT inf IS NOT NULL, 'T25 el equipo del daño no inició';

  -- leer, guardar y la vista previa: solo el equipo del daño
  q_inf := format('SELECT 1 FROM public.service_reports WHERE id = %L', inf);
  q_borr := format('SELECT 1 FROM public.service_report_drafts WHERE report_id = %L', inf);
  q_ver := format('SELECT 1 FROM public.service_report_versions WHERE report_id = %L', inf);
  ASSERT pg_temp.cuantas('repairer@vindgroup.test', q_inf) = 1 AND pg_temp.cuantas('repairer@vindgroup.test', q_borr) = 1,
         'T25 el equipo del daño no lee su informe o su borrador';
  ASSERT pg_temp.cuantas('auxiliar@vindgroup.test', q_inf) = 0 AND pg_temp.cuantas('auxiliar@vindgroup.test', q_borr) = 0,
         'T25 otro equipo lee el informe o el borrador';
  SELECT content INTO contenido FROM public.service_report_drafts WHERE report_id = inf;
  r := pg_temp.error_de('auxiliar@vindgroup.test', format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', inf, contenido));
  ASSERT r = '42501 El informe no está en tus manos', format('T25 otro equipo guardó («%s»)', r);
  r := pg_temp.error_de('auxiliar@vindgroup.test', format('SELECT public.preview_repair_report(%L::uuid)', inf));
  ASSERT r = '42501 Sin permiso para ver este informe', format('T25 otro equipo pidió la vista previa («%s»)', r);
  r := pg_temp.error_de('auxiliar@vindgroup.test', format('SELECT public.submit_repair_report(%L::uuid)', inf));
  ASSERT r = '42501 El informe no está en tus manos', format('T25 otro equipo envió («%s»)', r);
  r := pg_temp.error_de('repairer@vindgroup.test', format('SELECT public.save_repair_report_draft(%L::uuid, %L::jsonb)', inf, contenido));
  ASSERT r = 'sin error', format('T25 el equipo del daño no guardó («%s»)', r);

  -- avisos del técnico: quien finalizó (auxiliar@) ya no es del equipo del daño → nadie; tras el envío, quien envió
  ASSERT private.repair_report_technician_user(inf) IS NULL, 'T25 el aviso del técnico va a alguien fuera del equipo del daño';
  r := pg_temp.error_de('repairer@vindgroup.test', format('SELECT public.submit_repair_report(%L::uuid)', inf));
  ASSERT r = 'sin error', format('T25 el equipo del daño no envió («%s»)', r);
  ASSERT private.repair_report_technician_user(inf) = current_setting('t.tec_user')::uuid, 'T25 el aviso del técnico no va a quien envió';
  ASSERT pg_temp.cuantas('repairer@vindgroup.test', q_ver) = 1 AND pg_temp.cuantas('auxiliar@vindgroup.test', q_ver) = 0,
         'T25 las versiones no siguen al equipo del daño';
  -- si quien envió sale del equipo, tampoco le llegan
  UPDATE public.project_technicians SET is_active = false
   WHERE project_id = current_setting('t.p1')::uuid AND collaborator_id = current_setting('t.tec')::uuid;
  ASSERT private.repair_report_technician_user(inf) IS NULL, 'T25 el aviso va a quien salió del equipo';
  -- ops_12: repairer@ quedó en PE-0004-26 (T12) con fechas cruzadas; aquí no se prueba el choque (prueba 101)
  ALTER TABLE public.project_technicians DISABLE TRIGGER project_technicians_no_overlap;
  UPDATE public.project_technicians SET is_active = true
   WHERE project_id = current_setting('t.p1')::uuid AND collaborator_id = current_setting('t.tec')::uuid;
  ALTER TABLE public.project_technicians ENABLE TRIGGER project_technicians_no_overlap;
END $$;

SELECT 'OK: todas las pruebas de cal_07 (borrador, foto fija, revisión, aceptación y firma del informe PRO-002) pasaron' AS resultado;

ROLLBACK;
