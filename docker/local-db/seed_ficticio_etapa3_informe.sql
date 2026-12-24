-- seed_ficticio_etapa3_informe.sql — DATOS FICTICIOS para probar el informe de reparación PRO-002 (etapa 3, parte 2) en Docker
-- (avances-norm-db). NUNCA en Supabase nube.
-- Complemento de seed_ficticio_etapa1b.sql (equipo demo d0d00000-…-0001, aerogenerador de DOLORES y aspa 1b000000-…-04b1 de
-- PE-0001-26) y de las propuestas cal_05, cal_06, app_06 y cal_07. Ids propios con el prefijo 3b000000-…; técnico repairer@
-- (colaborador …a1, activo en el equipo demo de PE-0001-26). Folio de cada informe: PE-0001-26/A-<repair_number>.
--   (a) Daño 3b000000-…-04d1, A-E3-001: finalizado, EPDR, EGCL, LFV y AP APROBADO con valores, fotos de los 4 tipos de
--       reparación, consumos por paso, «General» (sin paso) y uno anulado; sin informe: listo para generar.
--   (b) Daño 3b000000-…-04d2, A-E3-002: versión 1 devuelta por el coordinador (RECHAZADO; borrador en el técnico con el motivo).
--   (c) Daño 3b000000-…-04d3, A-E3-003: versión 1 aprobada por el coordinador y devuelta por Calidad (RECHAZADO; borrador en el
--       coordinador con el motivo).
--   (d) Daño 3b000000-…-04d4, A-E3-004: versión 1 aceptada por Calidad (firma 'calidad' del daño = liberado), sin firma del cliente.
-- Los datos de campo se insertan como postgres (los guards de finalizado y de revisión solo limitan a 'authenticated'), antes de
-- finalizar cada daño. Los informes (b)–(d) se arman con las funciones reales de cal_07 suplantando a cada cuenta
-- (repairer@ inicia, guarda herramientas y envía; coord_palas@ revisa; quality@ acepta o devuelve): pasan todos sus guards y dejan
-- la foto fija, las observaciones, la firma 'calidad' y los avisos que dejaría la pantalla.
-- Consumos chicos de materiales con saldo en el equipo demo: no disparan el aviso «Consumo mayor al saldo del equipo».
-- Idempotente: borra solo sus ids (hijos primero; el informe con sus versiones, observaciones y borrador se va en cascada desde
-- service_reports: los guards de la versión son BEFORE INSERT OR UPDATE y no frenan el DELETE) y los avisos del informe con
-- sus folios; una segunda corrida deja los mismos conteos. También deshace lo que se haya probado en el navegador con (a)–(d).
--
-- Orden: después de seed_ficticio_etapa3_revision.sql y de las propuestas cal_05, cal_06, app_06 y cal_07:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_etapa3_informe.sql
--   docker exec avances-norm-db psql -U postgres -d postgres -c "notify pgrst, 'reload schema'"

BEGIN;

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians pt JOIN public.collaborators c ON c.id = pt.collaborator_id
                  JOIN auth.users u ON u.id = c.user_id
                  WHERE pt.project_id = 'f0f00000-0000-4000-8000-000000000001' AND pt.team_id = 'd0d00000-0000-4000-8000-000000000001'
                    AND pt.is_active AND c.id = '00000000-0000-4000-8000-0000000000a1' AND u.email = 'repairer@vindgroup.test'),
         'informe: repairer@vindgroup.test (colaborador …a1) no está activo en el equipo demo de PE-0001-26';
  ASSERT EXISTS (SELECT 1 FROM public.repair_damages WHERE id = '1b000000-0000-4000-8000-0000000004d2'),
         'informe: falta el daño del seed de la etapa 1b (seed_ficticio_etapa1b.sql)';
  ASSERT (SELECT count(*) FROM auth.users WHERE email IN ('coord_palas@vindgroup.test', 'quality@vindgroup.test', 'client@vindgroup.test')) = 3,
         'informe: faltan las cuentas coord_palas@, quality@ o client@';
  ASSERT EXISTS (SELECT 1 FROM public.company_contacts cc JOIN auth.users u ON u.id = cc.user_id
                   JOIN public.projects_backoffice p ON p.client_id = cc.company_id
                  WHERE u.email = 'client@vindgroup.test' AND cc.is_active AND p.id = 'f0f00000-0000-4000-8000-000000000001'),
         'informe: client@ no es contacto activo de la empresa de PE-0001-26';
  ASSERT to_regprocedure('public.review_repair_report(uuid, smallint, boolean, text)') IS NOT NULL,
         'informe: falta la propuesta cal_07 (review_repair_report)';
  ASSERT (SELECT count(*) FROM public.materials WHERE is_active AND code IN ('MAT-002', 'HER-MAN-0066', 'HER-MAN-0183', 'HER-MAN-0423')) = 4,
         'informe: faltan los materiales MAT-002, HER-MAN-0066, HER-MAN-0183 o HER-MAN-0423';
END $$;

-- Limpieza de los ids propios (hijos primero) y de los avisos de sus informes ---------------------------------------------------
DELETE FROM public.notifications
 WHERE title IN ('Informe de reparación por revisar', 'Informe de reparación por aceptar', 'Informe devuelto por el coordinador',
                 'Informe devuelto por Calidad', 'Informe de reparación disponible')
   AND split_part(body, ' · ', 1) IN ('PE-0001-26/A-E3-001', 'PE-0001-26/A-E3-002', 'PE-0001-26/A-E3-003', 'PE-0001-26/A-E3-004');
-- versiones, observaciones y borrador se van en cascada (ON DELETE CASCADE)
DELETE FROM public.service_reports WHERE repair_damage_id::text LIKE '3b000000-0000-4000-8000-0000000004d_';
DELETE FROM public.repair_damage_signoffs WHERE damage_id::text LIKE '3b000000-0000-4000-8000-0000000004d_';
DELETE FROM public.repair_material_consumptions WHERE id::text LIKE '3b000000-0000-4000-8000-000000007c__';
DELETE FROM public.photos WHERE id::text LIKE '3b000000-0000-4000-8000-000000006f__';
DELETE FROM public.process_runs WHERE id::text LIKE '3b000000-0000-4000-8000-000000005a__';
DELETE FROM public.repair_damages WHERE id::text LIKE '3b000000-0000-4000-8000-0000000004d_';

-- Daños: mismo aerogenerador de DOLORES, aspa y equipo que el del seed 1b; en_proceso hasta tener sus datos de campo ------------
INSERT INTO public.repair_damages (id, project_id, wind_farm_id, turbine_id, blade_id, blade_position, team_id, location_id, damage_type_id,
                                   status, severity, description, repair_number, repair_type, blade_serial, shell_side, edge_side,
                                   length_mm, width_mm, depth_mm, radius_start_mm, radius_end_mm, relative_humidity,
                                   ambient_temperature, inspection_date)
SELECT x.id, d.project_id, d.wind_farm_id, d.turbine_id, d.blade_id, d.blade_position, d.team_id, d.location_id, d.damage_type_id,
       'en_proceso', x.severity, x.descripcion, x.numero, 'Estructural', 'SN-E3-' || right(x.numero, 3), x.concha, 'LE',
       x.largo, x.ancho, x.prof, x.radio, x.radio + x.largo, x.humedad, x.temp, date '2026-12-15'
  FROM (VALUES
    ('3b000000-0000-4000-8000-0000000004d1'::uuid, 'E3-001', 3::smallint, 'Daño ficticio listo para su informe (seed informe)',
       'LW', 380::numeric, 150::numeric, 4.5::numeric, 18200::numeric, 48::numeric, 27::numeric),
    ('3b000000-0000-4000-8000-0000000004d2'::uuid, 'E3-002', 2::smallint, 'Daño ficticio con informe devuelto por el coordinador (seed informe)',
       'WW', 220::numeric, 80::numeric, 2::numeric, 24100::numeric, 52::numeric, 25::numeric),
    ('3b000000-0000-4000-8000-0000000004d3'::uuid, 'E3-003', 3::smallint, 'Daño ficticio con informe devuelto por Calidad (seed informe)',
       'LW', 300::numeric, 110::numeric, 3.5::numeric, 30500::numeric, 45::numeric, 29::numeric),
    ('3b000000-0000-4000-8000-0000000004d4'::uuid, 'E3-004', 4::smallint, 'Daño ficticio con informe aceptado sin firmar (seed informe)',
       'WW', 520::numeric, 200::numeric, 7::numeric, 36800::numeric, 40::numeric, 31::numeric)
  ) AS x(id, numero, severity, descripcion, concha, largo, ancho, prof, radio, humedad, temp)
  CROSS JOIN public.repair_damages d
 WHERE d.id = '1b000000-0000-4000-8000-0000000004d2';

-- Procesos: params con las claves de repair_process_parameters (EPDR=1, EGCL=2, LFV=6, AR=10, AP=12) ---------------------------
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at, attempt,
                                 quality_reviewed_by, quality_reviewed_at, quality_comment)
SELECT x.id, x.damage_id, x.process_id, '00000000-0000-4000-8000-0000000000a1', x.status, x.params::jsonb,
       CASE WHEN x.status = 'NO_REALIZADO' THEN NULL ELSE x.enviado END, 1,
       CASE WHEN x.status = 'APROBADO' THEN (SELECT s.user_id FROM public.staff_members s JOIN auth.users u ON u.id = s.user_id
                                              WHERE u.email = 'quality@vindgroup.test') END,
       CASE WHEN x.status = 'APROBADO' THEN x.enviado + interval '3 hours' END,
       NULL
  FROM (VALUES
    -- (a) los 4 procesos del formato
    ('3b000000-0000-4000-8000-000000005a01'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 1::smallint, 'APROBADO',
       '{"profundidad": 4.5, "extraccion_max_cw": 110, "extraccion_min_sw": 75}', timestamptz '2026-12-18 15:00+00'),
    ('3b000000-0000-4000-8000-000000005a02'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 2::smallint, 'APROBADO',
       '{"extraccion_max_cw": 115, "extraccion_min_sw": 78}', timestamptz '2026-12-18 19:00+00'),
    ('3b000000-0000-4000-8000-000000005a03'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 6::smallint, 'APROBADO',
       '{"numero_capas": 4, "descripcion_capas": "TX-BX-BX-TX", "cw_max": 320, "sw_max": 130, "temp_inicio_curado": 22, "temp_media_curado": 41.5, "temp_fin_curado": 30}',
       timestamptz '2026-12-19 17:00+00'),
    ('3b000000-0000-4000-8000-000000005a04'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 12::smallint, 'APROBADO',
       '{"extraccion_max_cw": 340, "extraccion_min_sw": 140, "temp_curado": 24}', timestamptz '2026-12-20 16:00+00'),
    -- (b) EPDR y LFV; AR no se hizo
    ('3b000000-0000-4000-8000-000000005a05'::uuid, '3b000000-0000-4000-8000-0000000004d2'::uuid, 1::smallint, 'APROBADO',
       '{"profundidad": 2, "extraccion_max_cw": 60, "extraccion_min_sw": 40}', timestamptz '2026-12-17 15:00+00'),
    ('3b000000-0000-4000-8000-000000005a06'::uuid, '3b000000-0000-4000-8000-0000000004d2'::uuid, 6::smallint, 'APROBADO',
       '{"numero_capas": 2, "descripcion_capas": "BX-BX", "cw_max": 180, "sw_max": 70, "temp_inicio_curado": 23, "temp_media_curado": 39, "temp_fin_curado": 29}',
       timestamptz '2026-12-18 17:00+00'),
    ('3b000000-0000-4000-8000-000000005a07'::uuid, '3b000000-0000-4000-8000-0000000004d2'::uuid, 10::smallint, 'NO_REALIZADO', '{}', NULL),
    -- (c) EPDR, EGCL y LFV
    ('3b000000-0000-4000-8000-000000005a08'::uuid, '3b000000-0000-4000-8000-0000000004d3'::uuid, 1::smallint, 'APROBADO',
       '{"profundidad": 3.5, "extraccion_max_cw": 90, "extraccion_min_sw": 55}', timestamptz '2026-12-16 15:00+00'),
    ('3b000000-0000-4000-8000-000000005a09'::uuid, '3b000000-0000-4000-8000-0000000004d3'::uuid, 2::smallint, 'APROBADO',
       '{"extraccion_max_cw": 95, "extraccion_min_sw": 58}', timestamptz '2026-12-16 19:00+00'),
    ('3b000000-0000-4000-8000-000000005a10'::uuid, '3b000000-0000-4000-8000-0000000004d3'::uuid, 6::smallint, 'APROBADO',
       '{"numero_capas": 3, "descripcion_capas": "TX-BX-TX", "cw_max": 260, "sw_max": 95, "temp_inicio_curado": 21.5, "temp_media_curado": 40, "temp_fin_curado": 31}',
       timestamptz '2026-12-17 17:00+00'),
    -- (d) los 4 procesos del formato
    ('3b000000-0000-4000-8000-000000005a11'::uuid, '3b000000-0000-4000-8000-0000000004d4'::uuid, 1::smallint, 'APROBADO',
       '{"profundidad": 7, "extraccion_max_cw": 150, "extraccion_min_sw": 100}', timestamptz '2026-12-14 15:00+00'),
    ('3b000000-0000-4000-8000-000000005a12'::uuid, '3b000000-0000-4000-8000-0000000004d4'::uuid, 2::smallint, 'APROBADO',
       '{"extraccion_max_cw": 155, "extraccion_min_sw": 104}', timestamptz '2026-12-14 19:00+00'),
    ('3b000000-0000-4000-8000-000000005a13'::uuid, '3b000000-0000-4000-8000-0000000004d4'::uuid, 6::smallint, 'APROBADO',
       '{"numero_capas": 5, "descripcion_capas": "TX-BX-BX-BX-TX", "cw_max": 420, "sw_max": 180, "temp_inicio_curado": 22, "temp_media_curado": 42, "temp_fin_curado": 32}',
       timestamptz '2026-12-15 17:00+00'),
    ('3b000000-0000-4000-8000-000000005a14'::uuid, '3b000000-0000-4000-8000-0000000004d4'::uuid, 12::smallint, 'APROBADO',
       '{"extraccion_max_cw": 440, "extraccion_min_sw": 190, "temp_curado": 25}', timestamptz '2026-12-16 16:00+00')
  ) AS x(id, damage_id, process_id, status, params, enviado);

-- Fotos REPAIR de los 4 tipos de reparación (1 Estado inicial, 2 Preparación, 3 Desarrollo, 4 Estado final); rutas ficticias
-- (no existen en el storage: la pantalla y el PDF muestran el hueco de la foto) -----------------------------------------------
INSERT INTO public.photos (id, context, project_id, turbine_id, blade_position, damage_id, process_id, photo_type_id, taken_by, taken_by_role,
                           captured_at, capture_elapsed_ms, storage_path, sha256, width_px, height_px, size_bytes, watermark_applied,
                           watermark_text, turbine_name_snapshot)
SELECT x.id, 'REPAIR', d.project_id, d.turbine_id, d.blade_position, d.id, x.proceso, x.tipo, '00000000-0000-4000-8000-0000000000a1',
       'PRINCIPAL', timestamptz '2026-12-14 14:00+00' + x.hace, 1000, 'seed-informe/' || x.id::text || '.jpg', repeat(x.hex, 64),
       1280, 960, 180000, true, 'Seed informe PRO-002', t.name
  FROM (VALUES
    -- (a): EPDR los 4 tipos; EGCL, LFV y AP dos cada uno
    ('3b000000-0000-4000-8000-000000006f01'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 1::smallint, 1::smallint, 'a', interval '4 days 1 hour'),
    ('3b000000-0000-4000-8000-000000006f02'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 1::smallint, 2::smallint, 'b', interval '4 days 2 hours'),
    ('3b000000-0000-4000-8000-000000006f03'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 1::smallint, 3::smallint, 'c', interval '4 days 3 hours'),
    ('3b000000-0000-4000-8000-000000006f04'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 1::smallint, 4::smallint, 'd', interval '4 days 4 hours'),
    ('3b000000-0000-4000-8000-000000006f05'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 2::smallint, 2::smallint, 'e', interval '4 days 5 hours'),
    ('3b000000-0000-4000-8000-000000006f06'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 2::smallint, 4::smallint, 'f', interval '4 days 6 hours'),
    ('3b000000-0000-4000-8000-000000006f07'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 6::smallint, 3::smallint, '1', interval '5 days 1 hour'),
    ('3b000000-0000-4000-8000-000000006f08'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 6::smallint, 4::smallint, '2', interval '5 days 2 hours'),
    ('3b000000-0000-4000-8000-000000006f09'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 12::smallint, 1::smallint, '3', interval '6 days 1 hour'),
    ('3b000000-0000-4000-8000-000000006f10'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 12::smallint, 4::smallint, '4', interval '6 days 2 hours'),
    -- (b), (c) y (d): estado inicial en EPDR y estado final en el último proceso
    ('3b000000-0000-4000-8000-000000006f11'::uuid, '3b000000-0000-4000-8000-0000000004d2'::uuid, 1::smallint, 1::smallint, '5', interval '3 days'),
    ('3b000000-0000-4000-8000-000000006f12'::uuid, '3b000000-0000-4000-8000-0000000004d2'::uuid, 6::smallint, 4::smallint, '6', interval '4 days'),
    ('3b000000-0000-4000-8000-000000006f13'::uuid, '3b000000-0000-4000-8000-0000000004d3'::uuid, 1::smallint, 1::smallint, '7', interval '2 days'),
    ('3b000000-0000-4000-8000-000000006f14'::uuid, '3b000000-0000-4000-8000-0000000004d3'::uuid, 6::smallint, 4::smallint, '8', interval '3 days'),
    ('3b000000-0000-4000-8000-000000006f15'::uuid, '3b000000-0000-4000-8000-0000000004d4'::uuid, 1::smallint, 1::smallint, '9', interval '1 hour'),
    ('3b000000-0000-4000-8000-000000006f16'::uuid, '3b000000-0000-4000-8000-0000000004d4'::uuid, 12::smallint, 4::smallint, '0', interval '2 days 3 hours')
  ) AS x(id, damage_id, proceso, tipo, hex, hace)
  JOIN public.repair_damages d ON d.id = x.damage_id
  LEFT JOIN public.wind_turbines t ON t.id = d.turbine_id;

-- Consumos: por paso (process_id) y «General» (process_id null); en (a) además uno anulado (no sale en el informe) -------------
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, lot_serial,
                                                 recorded_by, recorded_at, process_id, voided, voided_at, voided_by)
SELECT x.id, d.project_id, d.turbine_id, d.id, m.id, x.cantidad, m.unit, x.lote, '00000000-0000-4000-8000-0000000000a1',
       timestamptz '2026-12-18 18:00+00', x.proceso, x.anulado, CASE WHEN x.anulado THEN timestamptz '2026-12-18 18:30+00' END,
       CASE WHEN x.anulado THEN '00000000-0000-4000-8000-0000000000a1'::uuid END
  FROM (VALUES
    ('3b000000-0000-4000-8000-000000007c01'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 'HER-MAN-0183', 2::numeric, NULL,      1::smallint,  false),
    ('3b000000-0000-4000-8000-000000007c02'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 'MAT-002',      1::numeric, 'L-2412', 6::smallint,  false),
    ('3b000000-0000-4000-8000-000000007c03'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 'HER-MAN-0066', 1::numeric, NULL,      12::smallint, false),
    ('3b000000-0000-4000-8000-000000007c04'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 'HER-MAN-0423', 1::numeric, NULL,      NULL,         false),
    ('3b000000-0000-4000-8000-000000007c05'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 'MAT-002',      1::numeric, 'L-2412', NULL,         false),
    ('3b000000-0000-4000-8000-000000007c06'::uuid, '3b000000-0000-4000-8000-0000000004d1'::uuid, 'MAT-002',      3::numeric, 'L-2412', 6::smallint,  true),
    ('3b000000-0000-4000-8000-000000007c07'::uuid, '3b000000-0000-4000-8000-0000000004d2'::uuid, 'HER-MAN-0183', 1::numeric, NULL,      1::smallint,  false),
    ('3b000000-0000-4000-8000-000000007c08'::uuid, '3b000000-0000-4000-8000-0000000004d3'::uuid, 'HER-MAN-0066', 1::numeric, NULL,      6::smallint,  false),
    ('3b000000-0000-4000-8000-000000007c09'::uuid, '3b000000-0000-4000-8000-0000000004d4'::uuid, 'MAT-002',      1::numeric, 'L-2412', 6::smallint,  false),
    ('3b000000-0000-4000-8000-000000007c10'::uuid, '3b000000-0000-4000-8000-0000000004d4'::uuid, 'HER-MAN-0423', 1::numeric, NULL,      NULL,         false)
  ) AS x(id, damage_id, material, cantidad, lote, proceso, anulado)
  JOIN public.repair_damages d ON d.id = x.damage_id
  JOIN public.materials m ON m.code = x.material;

-- Se finalizan al final (procesos ya aprobados, fotos y consumos ya puestos): finalizado por el técnico …a1 ---------------------
UPDATE public.repair_damages SET status = 'finalizado', finalized_at = timestamptz '2026-12-21 18:00+00',
       finalized_by = '00000000-0000-4000-8000-0000000000a1'
 WHERE id::text LIKE '3b000000-0000-4000-8000-0000000004d_';

-- Informes (b)–(d) con las funciones de cal_07, suplantando a cada cuenta ------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.seed_como(p_email text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT id FROM auth.users WHERE email = p_email), 'email', p_email,
                                                            'role', 'authenticated')::text, true);
$$;
-- herramientas marcadas: las 8 primeras activas en (d), 4 en (b) y (c)
SELECT set_config('seed_informe.tools8', (SELECT jsonb_agg(id ORDER BY sort_order, id)::text
                                            FROM (SELECT id, sort_order FROM public.tools WHERE is_active ORDER BY sort_order, id LIMIT 8) t), true),
       set_config('seed_informe.tools4', (SELECT jsonb_agg(id ORDER BY sort_order, id)::text
                                            FROM (SELECT id, sort_order FROM public.tools WHERE is_active ORDER BY sort_order, id LIMIT 4) t), true);

-- Técnico: inicia (b), (c) y (d), marca herramientas y envía la versión 1 (ENVIADO_A_REVISION)
SELECT pg_temp.seed_como('repairer@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.start_repair_report(d.id)
  FROM (VALUES ('3b000000-0000-4000-8000-0000000004d2'::uuid), ('3b000000-0000-4000-8000-0000000004d3'::uuid),
               ('3b000000-0000-4000-8000-0000000004d4'::uuid)) AS d(id);
SELECT public.save_repair_report_draft(dr.report_id,
         jsonb_set(dr.content, '{tool_ids}',
                   current_setting(CASE WHEN r.repair_damage_id = '3b000000-0000-4000-8000-0000000004d4' THEN 'seed_informe.tools8'
                                        ELSE 'seed_informe.tools4' END)::jsonb))
  FROM public.service_report_drafts dr JOIN public.service_reports r ON r.id = dr.report_id
 WHERE r.repair_damage_id IN ('3b000000-0000-4000-8000-0000000004d2', '3b000000-0000-4000-8000-0000000004d3',
                              '3b000000-0000-4000-8000-0000000004d4');
SELECT public.submit_repair_report(r.id)
  FROM public.service_reports r
 WHERE r.repair_damage_id IN ('3b000000-0000-4000-8000-0000000004d2', '3b000000-0000-4000-8000-0000000004d3',
                              '3b000000-0000-4000-8000-0000000004d4');
RESET ROLE;

-- Coordinador: devuelve (b) al técnico; aprueba (c) y (d) (ENVIADO_A_CALIDAD)
SELECT pg_temp.seed_como('coord_palas@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.review_repair_report(r.id, 1::smallint, false,
                                   'Falta la temperatura de curado de la laminación y corregir la fecha de EPDR.')
  FROM public.service_reports r WHERE r.repair_damage_id = '3b000000-0000-4000-8000-0000000004d2';
SELECT public.review_repair_report(r.id, 1::smallint, true, NULL)
  FROM public.service_reports r
 WHERE r.repair_damage_id IN ('3b000000-0000-4000-8000-0000000004d3', '3b000000-0000-4000-8000-0000000004d4');
RESET ROLE;

-- Calidad: devuelve (c) al coordinador; acepta (d) (ACEPTADO + firma 'calidad' del daño = liberado)
SELECT pg_temp.seed_como('quality@vindgroup.test');
SET LOCAL ROLE authenticated;
SELECT public.review_repair_report(r.id, 1::smallint, false,
                                   'Las fotos del estado final no muestran el acabado de la pintura; agregar una toma completa.')
  FROM public.service_reports r WHERE r.repair_damage_id = '3b000000-0000-4000-8000-0000000004d3';
SELECT public.review_repair_report(r.id, 1::smallint, true, NULL)
  FROM public.service_reports r WHERE r.repair_damage_id = '3b000000-0000-4000-8000-0000000004d4';
RESET ROLE;
SELECT set_config('request.jwt.claims', '', true);

-- Comprobación final (como postgres, sin RLS) -----------------------------------------------------------------------------------
DO $$
DECLARE
  v_last record;
BEGIN
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE id::text LIKE '3b000000-0000-4000-8000-0000000004d_'
            AND status = 'finalizado' AND NOT is_archived AND finalized_by = '00000000-0000-4000-8000-0000000000a1'
            AND repair_number IS NOT NULL) = 4,
         'informe: faltan los 4 daños finalizados con número de reparación';
  ASSERT (SELECT count(*) FROM public.process_runs WHERE id::text LIKE '3b000000-0000-4000-8000-000000005a__') = 14,
         'informe: faltan los 14 procesos';
  ASSERT (SELECT count(*) FROM public.photos WHERE id::text LIKE '3b000000-0000-4000-8000-000000006f__' AND context = 'REPAIR') = 16,
         'informe: faltan las 16 fotos';
  ASSERT (SELECT count(*) FROM public.repair_material_consumptions WHERE id::text LIKE '3b000000-0000-4000-8000-000000007c__') = 10,
         'informe: faltan los 10 consumos';

  -- (a) listo: 4 APROBADO (EPDR, EGCL, LFV, AP), fotos de los 4 tipos, consumos con paso y «General», sin informe
  ASSERT (SELECT array_agg(rp.code ORDER BY rp.sort_order) FROM public.process_runs r JOIN public.repair_processes rp ON rp.id = r.process_id
           WHERE r.damage_id = '3b000000-0000-4000-8000-0000000004d1' AND r.status = 'APROBADO') = ARRAY['EPDR', 'EGCL', 'LFV', 'AP'],
         'informe (a): no tiene EPDR, EGCL, LFV y AP aprobados';
  ASSERT (SELECT count(DISTINCT photo_type_id) FROM public.photos WHERE damage_id = '3b000000-0000-4000-8000-0000000004d1'
            AND photo_type_id IN (1, 2, 3, 4)) = 4,
         'informe (a): no tiene fotos de los 4 tipos';
  ASSERT EXISTS (SELECT 1 FROM public.repair_material_consumptions WHERE damage_id = '3b000000-0000-4000-8000-0000000004d1'
                   AND NOT voided AND process_id IS NULL)
     AND EXISTS (SELECT 1 FROM public.repair_material_consumptions WHERE damage_id = '3b000000-0000-4000-8000-0000000004d1'
                   AND NOT voided AND process_id IS NOT NULL),
         'informe (a): faltan consumos con paso o «General»';
  ASSERT NOT EXISTS (SELECT 1 FROM public.service_reports WHERE repair_damage_id = '3b000000-0000-4000-8000-0000000004d1'),
         'informe (a): ya tiene informe';

  -- (b) devuelto por el coordinador: última versión RECHAZADO, borrador en el técnico con el motivo
  SELECT v.version_no, v.status, dr.holder, dr.return_reason, v.coordinator_approved_by INTO v_last
    FROM public.service_reports r JOIN public.service_report_versions v ON v.report_id = r.id
    JOIN public.service_report_drafts dr ON dr.report_id = r.id
   WHERE r.repair_damage_id = '3b000000-0000-4000-8000-0000000004d2' ORDER BY v.version_no DESC LIMIT 1;
  ASSERT v_last.version_no = 1 AND v_last.status = 'RECHAZADO' AND v_last.holder = 'tecnico'
     AND char_length(v_last.return_reason) >= 10 AND v_last.coordinator_approved_by IS NULL,
         format('informe (b): se esperaba v1 RECHAZADO con el borrador en el técnico y motivo; fue %s', v_last);

  -- (c) devuelto por Calidad: última versión RECHAZADO (aprobada antes por el coordinador), borrador en el coordinador
  SELECT v.version_no, v.status, dr.holder, dr.return_reason, v.coordinator_approved_by INTO v_last
    FROM public.service_reports r JOIN public.service_report_versions v ON v.report_id = r.id
    JOIN public.service_report_drafts dr ON dr.report_id = r.id
   WHERE r.repair_damage_id = '3b000000-0000-4000-8000-0000000004d3' ORDER BY v.version_no DESC LIMIT 1;
  ASSERT v_last.version_no = 1 AND v_last.status = 'RECHAZADO' AND v_last.holder = 'coordinador'
     AND char_length(v_last.return_reason) >= 10 AND v_last.coordinator_approved_by IS NOT NULL,
         format('informe (c): se esperaba v1 RECHAZADO con el borrador en el coordinador y motivo; fue %s', v_last);

  -- (d) aceptado sin firmar: firma 'calidad' del daño y liberado
  ASSERT (SELECT v.status = 'ACEPTADO' AND v.client_signed_at IS NULL AND v.released_at IS NOT NULL AND v.coordinator_approved_by IS NOT NULL
                 AND jsonb_array_length(v.snapshot -> 'tool_ids') = 8
            FROM public.service_reports r JOIN public.service_report_versions v ON v.report_id = r.id
           WHERE r.repair_damage_id = '3b000000-0000-4000-8000-0000000004d4' ORDER BY v.version_no DESC LIMIT 1),
         'informe (d): la última versión no está ACEPTADO sin firmar (con 8 herramientas)';
  ASSERT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = '3b000000-0000-4000-8000-0000000004d4' AND signer_role = 'calidad'),
         'informe (d): falta la firma calidad del daño';
  ASSERT private.repair_released('3b000000-0000-4000-8000-0000000004d4'),
         'informe (d): el daño no está liberado';
  ASSERT NOT private.repair_released('3b000000-0000-4000-8000-0000000004d1') AND NOT private.repair_released('3b000000-0000-4000-8000-0000000004d2')
     AND NOT private.repair_released('3b000000-0000-4000-8000-0000000004d3'),
         'informe: (a), (b) o (c) quedaron liberados';

  -- observaciones: una por devolución
  ASSERT (SELECT count(*) FROM public.service_report_observations o JOIN public.service_reports r ON r.id = o.report_id
           WHERE r.repair_damage_id::text LIKE '3b000000-0000-4000-8000-0000000004d_') = 2,
         'informe: se esperaban 2 observaciones (las dos devoluciones)';
END $$;

-- Conteos (para comparar corridas)
SELECT (SELECT count(*) FROM public.repair_damages WHERE id::text LIKE '3b000000-0000-4000-8000-0000000004d_') AS danos,
       (SELECT count(*) FROM public.process_runs WHERE id::text LIKE '3b000000-0000-4000-8000-000000005a__') AS procesos,
       (SELECT count(*) FROM public.photos WHERE id::text LIKE '3b000000-0000-4000-8000-000000006f__') AS fotos,
       (SELECT count(*) FROM public.repair_material_consumptions WHERE id::text LIKE '3b000000-0000-4000-8000-000000007c__') AS consumos,
       (SELECT count(*) FROM public.service_reports WHERE repair_damage_id::text LIKE '3b000000-0000-4000-8000-0000000004d_') AS informes,
       (SELECT count(*) FROM public.service_report_versions v JOIN public.service_reports r ON r.id = v.report_id
         WHERE r.repair_damage_id::text LIKE '3b000000-0000-4000-8000-0000000004d_') AS versiones,
       (SELECT count(*) FROM public.service_report_drafts dr JOIN public.service_reports r ON r.id = dr.report_id
         WHERE r.repair_damage_id::text LIKE '3b000000-0000-4000-8000-0000000004d_') AS borradores,
       (SELECT count(*) FROM public.service_report_observations o JOIN public.service_reports r ON r.id = o.report_id
         WHERE r.repair_damage_id::text LIKE '3b000000-0000-4000-8000-0000000004d_') AS observaciones,
       (SELECT count(*) FROM public.repair_damage_signoffs WHERE damage_id::text LIKE '3b000000-0000-4000-8000-0000000004d_') AS firmas,
       (SELECT count(*) FROM public.notifications
         WHERE split_part(body, ' · ', 1) IN ('PE-0001-26/A-E3-001', 'PE-0001-26/A-E3-002', 'PE-0001-26/A-E3-003', 'PE-0001-26/A-E3-004')) AS avisos,
       (SELECT count(*) FROM public.notifications) AS avisos_totales;

COMMIT;
