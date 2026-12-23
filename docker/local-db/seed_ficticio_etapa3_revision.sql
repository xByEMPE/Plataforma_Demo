-- seed_ficticio_etapa3_revision.sql — DATOS FICTICIOS para probar la revisión de reparaciones (etapa 3) en Docker (avances-norm-db). NUNCA en Supabase nube.
-- Complemento de seed_ficticio_etapa1b.sql (equipo demo d0d00000-…-0001, aerogenerador de DOLORES y aspa 1b000000-…-04b1 de PE-0001-26).
-- Ids propios con el prefijo 3a000000-…; se corre como postgres (los guards de finalizado y de revisión solo limitan a 'authenticated').
--   (a) Daño 3a000000-…-04d1, en_proceso: EPDR y LFV ENVIADO_A_CALIDAD (con valores de ejemplo), AR NO_REALIZADO y 2 fotos REPAIR de EPDR.
--   (b) Daño 3a000000-…-04d2, finalizado: EPDR, EGCL y LFV APROBADO, sin firma 'calidad' (listo para liberar).
--   Técnico: colaborador …a1 (repairer@vindgroup.test), activo en el equipo demo de PE-0001-26.
-- Idempotente: borra solo sus ids (hijos primero) y vuelve a insertar; una segunda corrida deja los mismos conteos.
--
-- Orden: después de seed_ficticio_etapa1b.sql y de la propuesta cal_05:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_etapa3_revision.sql

BEGIN;

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians pt JOIN public.collaborators c ON c.id = pt.collaborator_id
                  JOIN auth.users u ON u.id = c.user_id
                  WHERE pt.project_id = 'f0f00000-0000-4000-8000-000000000001' AND pt.team_id = 'd0d00000-0000-4000-8000-000000000001'
                    AND pt.is_active AND c.id = '00000000-0000-4000-8000-0000000000a1' AND u.email = 'repairer@vindgroup.test'),
         'etapa 3: repairer@vindgroup.test (colaborador …a1) no está activo en el equipo demo de PE-0001-26';
  ASSERT EXISTS (SELECT 1 FROM public.wind_turbine_blades WHERE id = '1b000000-0000-4000-8000-0000000004b1'),
         'etapa 3: falta el aspa del seed de la etapa 1b (seed_ficticio_etapa1b.sql)';
END $$;

-- Limpieza de los ids propios (hijos primero)
DELETE FROM public.photos WHERE id::text LIKE '3a000000-0000-4000-8000-0000000006f_';
DELETE FROM public.process_runs WHERE id::text LIKE '3a000000-0000-4000-8000-0000000005a_';
DELETE FROM public.repair_damage_signoffs WHERE damage_id IN ('3a000000-0000-4000-8000-0000000004d1', '3a000000-0000-4000-8000-0000000004d2');
DELETE FROM public.repair_damages WHERE id IN ('3a000000-0000-4000-8000-0000000004d1', '3a000000-0000-4000-8000-0000000004d2');

-- Daños: mismo aerogenerador de DOLORES y aspa que los del seed 1b
INSERT INTO public.repair_damages (id, project_id, wind_farm_id, turbine_id, blade_id, blade_position, team_id, location_id, damage_type_id,
                                   status, severity, description, shell_side, edge_side, length_mm, width_mm, depth_mm)
SELECT x.id, d.project_id, d.wind_farm_id, d.turbine_id, d.blade_id, d.blade_position, d.team_id, d.location_id, d.damage_type_id,
       'en_proceso', x.severity, x.descripcion, 'LW', 'LE', x.largo, x.ancho, x.prof
  FROM (VALUES ('3a000000-0000-4000-8000-0000000004d1'::uuid, 3::smallint, 'Daño ficticio por revisar (seed etapa 3)', 420::numeric, 180::numeric, 6::numeric),
               ('3a000000-0000-4000-8000-0000000004d2'::uuid, 2::smallint, 'Daño ficticio listo para liberar (seed etapa 3)', 260::numeric, 90::numeric, 3::numeric))
       AS x(id, severity, descripcion, largo, ancho, prof)
  CROSS JOIN public.repair_damages d
 WHERE d.id = '1b000000-0000-4000-8000-0000000004d2';

-- Procesos: params con las claves de repair_process_parameters (EPDR=1, EGCL=2, LFV=6, AR=10)
INSERT INTO public.process_runs (id, damage_id, process_id, collaborator_id, status, params, submitted_at, attempt,
                                 quality_reviewed_by, quality_reviewed_at, quality_comment)
SELECT x.id, x.damage_id, x.process_id, '00000000-0000-4000-8000-0000000000a1', x.status, x.params::jsonb,
       CASE WHEN x.status = 'NO_REALIZADO' THEN NULL ELSE now() - interval '2 hours' END, 1,
       CASE WHEN x.status = 'APROBADO' THEN (SELECT s.user_id FROM public.staff_members s JOIN auth.users u ON u.id = s.user_id
                                              WHERE u.email = 'quality@vindgroup.test') END,
       CASE WHEN x.status = 'APROBADO' THEN now() - interval '1 hour' END,
       NULL
  FROM (VALUES
    ('3a000000-0000-4000-8000-0000000005a1'::uuid, '3a000000-0000-4000-8000-0000000004d1'::uuid, 1::smallint, 'ENVIADO_A_CALIDAD',
       '{"profundidad": 6.5, "extraccion_max_cw": 120, "extraccion_min_sw": 85}'),
    ('3a000000-0000-4000-8000-0000000005a2'::uuid, '3a000000-0000-4000-8000-0000000004d1'::uuid, 6::smallint, 'ENVIADO_A_CALIDAD',
       '{"numero_capas": 4, "descripcion_capas": "TX-BX-BX-TX", "cw_max": 350, "sw_max": 140, "temp_inicio_curado": 22.5, "temp_media_curado": 40, "temp_fin_curado": 31.5}'),
    ('3a000000-0000-4000-8000-0000000005a3'::uuid, '3a000000-0000-4000-8000-0000000004d1'::uuid, 10::smallint, 'NO_REALIZADO', '{}'),
    ('3a000000-0000-4000-8000-0000000005a4'::uuid, '3a000000-0000-4000-8000-0000000004d2'::uuid, 1::smallint, 'APROBADO',
       '{"profundidad": 3, "extraccion_max_cw": 90, "extraccion_min_sw": 60}'),
    ('3a000000-0000-4000-8000-0000000005a5'::uuid, '3a000000-0000-4000-8000-0000000004d2'::uuid, 2::smallint, 'APROBADO',
       '{"extraccion_max_cw": 95, "extraccion_min_sw": 62}'),
    ('3a000000-0000-4000-8000-0000000005a6'::uuid, '3a000000-0000-4000-8000-0000000004d2'::uuid, 6::smallint, 'APROBADO',
       '{"numero_capas": 3, "descripcion_capas": "TX-BX-BX", "cw_max": 240, "sw_max": 80, "temp_inicio_curado": 23, "temp_media_curado": 38.5, "temp_fin_curado": 30}')
  ) AS x(id, damage_id, process_id, status, params);

-- Fotos de EPDR del daño (a): rutas ficticias (no existen en el storage)
INSERT INTO public.photos (id, context, project_id, turbine_id, blade_position, damage_id, process_id, photo_type_id, taken_by, taken_by_role,
                           captured_at, capture_elapsed_ms, storage_path, sha256, width_px, height_px, size_bytes, watermark_applied,
                           watermark_text, turbine_name_snapshot)
SELECT x.id, 'REPAIR', d.project_id, d.turbine_id, 'A', d.id, 1, x.tipo, '00000000-0000-4000-8000-0000000000a1', 'PRINCIPAL',
       now() - interval '3 hours', 1000, 'seed-etapa3/' || x.id::text || '.jpg', repeat(x.hex, 64), 1280, 960, 180000, true,
       'Seed etapa 3', '12'
  FROM (VALUES ('3a000000-0000-4000-8000-0000000006f1'::uuid, 1::smallint, 'a'),
               ('3a000000-0000-4000-8000-0000000006f2'::uuid, 2::smallint, 'b')) AS x(id, tipo, hex)
  CROSS JOIN public.repair_damages d
 WHERE d.id = '3a000000-0000-4000-8000-0000000004d1';

-- El daño (b) se finaliza al final (sus procesos ya están aprobados); sin firma 'calidad' queda listo para liberar
UPDATE public.repair_damages SET status = 'finalizado', finalized_at = now() - interval '30 minutes',
       finalized_by = '00000000-0000-4000-8000-0000000000a1'
 WHERE id = '3a000000-0000-4000-8000-0000000004d2';

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE id::text LIKE '3a000000-0000-4000-8000-0000000004d_') = 2,
         'etapa 3: faltan los 2 daños';
  ASSERT (SELECT status FROM public.repair_damages WHERE id = '3a000000-0000-4000-8000-0000000004d1') = 'en_proceso',
         'etapa 3: el daño (a) no está en_proceso';
  ASSERT (SELECT count(*) FROM public.process_runs WHERE id::text LIKE '3a000000-0000-4000-8000-0000000005a_') = 6,
         'etapa 3: faltan los 6 procesos';
  ASSERT (SELECT count(*) FROM public.process_runs WHERE damage_id = '3a000000-0000-4000-8000-0000000004d1' AND status = 'ENVIADO_A_CALIDAD') = 2
     AND (SELECT count(*) FROM public.process_runs WHERE damage_id = '3a000000-0000-4000-8000-0000000004d1' AND status = 'NO_REALIZADO') = 1,
         'etapa 3: el daño (a) no tiene 2 ENVIADO_A_CALIDAD y 1 NO_REALIZADO';
  ASSERT (SELECT count(*) FROM public.photos WHERE id::text LIKE '3a000000-0000-4000-8000-0000000006f_' AND context = 'REPAIR' AND process_id = 1) = 2,
         'etapa 3: faltan las 2 fotos de EPDR';
  ASSERT (SELECT d.status = 'finalizado' AND NOT d.is_archived FROM public.repair_damages d WHERE d.id = '3a000000-0000-4000-8000-0000000004d2'),
         'etapa 3: el daño (b) no está finalizado y sin archivar';
  ASSERT (SELECT count(*) FILTER (WHERE status = 'APROBADO') = count(*) AND count(*) >= 1 FROM public.process_runs
           WHERE damage_id = '3a000000-0000-4000-8000-0000000004d2' AND status <> 'NO_REALIZADO'),
         'etapa 3: el daño (b) tiene procesos sin aprobar';
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damage_signoffs WHERE damage_id = '3a000000-0000-4000-8000-0000000004d2' AND signer_role = 'calidad'),
         'etapa 3: el daño (b) ya tiene firma de calidad';
END $$;

COMMIT;
