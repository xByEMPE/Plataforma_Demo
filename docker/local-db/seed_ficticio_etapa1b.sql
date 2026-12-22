-- seed_ficticio_etapa1b.sql — DATOS FICTICIOS para probar los paneles de la etapa 1b en Docker (avances-norm-db). NUNCA en Supabase nube.
-- Complemento de seed_ficticio_base_limpia.sql y de las secciones 1, 3 y 4 de seed_ficticio_portal.sql (proyectos f0f00000-…,
-- equipos demo d0d00000-…-0001 en PE-0001-26 y …-0002 en PE-0004-26, técnicos ficticios 00000000-…-00a1/a2, cuentas <rol>@vindgroup.test).
-- Ids propios con el prefijo 1b000000-…; fechas relativas a hoy (current_date). Se corre como postgres.
--   1) HSE (Mi panel de HSE y auxiliar): partes con TRABAJO en los 3 días laborables (lun–vie) anteriores a hoy dentro del mes,
--      en PE-0004-26 / equipo demo …-0002 con el técnico …a2; del primero de esos días se entregan PLATICA y PT (DIARIO), lo
--      demás queda pendiente. Si hoy es día 1–3 del mes hay menos días (o ninguno). Va en PE-0004-26 y no en PE-0001-26 para no
--      chocar con la prueba 80, que exige que el equipo demo de PE-0001-26 no tenga partes ni entregas HSE en el mes.
--   2) Acceso (Mi panel del Gestor documental): en PE-0001-26 …a1 sin estatus (fecha límite del cliente hoy+2) y …a2 ENVIADO_CLIENTE
--      (hoy−1, vencida); en PE-0002-26 …a1 RECHAZADO con nota y …a2 sin estatus.
--   3) Almacén (control semanal): una asignación de hoy al equipo demo …-0001 con 2 materiales del catálogo (con unidad y sin
--      piezas de EPP), registrada por almacen@vindgroup.test y recibida por …a1. No hay entradas de almacén: la existencia de
--      esos materiales queda en negativo (como postgres no corre la guarda RN-ALM-03).
--   4) Cliente (client@vindgroup.test, contacto de ACCIONA): en PE-0001-26 dos daños sobre un aerogenerador de DOLORES (el 4.º por
--      nombre; el 1.º lo usa la prueba 78 para su pala A): uno finalizado con firma de calidad (liberado) y otro en_proceso.
-- Idempotente (ON CONFLICT DO NOTHING / WHERE NOT EXISTS): una segunda corrida no agrega filas.
--
-- Orden en una base limpia:
--   1. docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_base_limpia.sql
--   2. seed_ficticio_portal.sql con seccion=1, seccion=3 y seccion=4
--   3. docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_etapa1b.sql

BEGIN;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.projects_backoffice WHERE id::text LIKE 'f0f00000-%') = 6,
         'etapa 1b: faltan los proyectos ficticios (seed_ficticio_base_limpia.sql)';
  ASSERT (SELECT count(*) FROM public.project_teams WHERE id IN ('d0d00000-0000-4000-8000-000000000001', 'd0d00000-0000-4000-8000-000000000002')) = 2,
         'etapa 1b: faltan los equipos demo (seed_ficticio_portal.sql seccion=3)';
  ASSERT (SELECT count(*) FROM public.collaborators WHERE id IN ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2')
             AND user_id IS NOT NULL) = 2,
         'etapa 1b: los técnicos ficticios no existen o no tienen cuenta (seed_ficticio_portal.sql seccion=3)';
  ASSERT EXISTS (SELECT 1 FROM auth.users u JOIN public.staff_members s ON s.user_id = u.id WHERE u.email = 'almacen@vindgroup.test'),
         'etapa 1b: falta la cuenta almacen@vindgroup.test (seed_ficticio_portal.sql seccion=4)';
END $$;

-- Aerogenerador de DOLORES para los tramos de TRABAJO y los daños (el 4.º por nombre del parque de PE-0001-26)
CREATE TEMP TABLE e1b_turbina ON COMMIT DROP AS
SELECT w.id, p.wind_farm_id
  FROM public.projects_backoffice p
  JOIN public.wind_turbines w ON w.farm_id = p.wind_farm_id
 WHERE p.id = 'f0f00000-0000-4000-8000-000000000001'
 ORDER BY w.name, w.id OFFSET 3 LIMIT 1;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM e1b_turbina) = 1, 'etapa 1b: el parque de PE-0001-26 no tiene al menos 4 aerogeneradores';
END $$;

-- 1) HSE: partes de los 3 días laborables anteriores a hoy dentro del mes (PE-0004-26, equipo demo …-0002) ---------------------
CREATE TEMP TABLE e1b_dias ON COMMIT DROP AS
SELECT ('1b000000-0000-4000-8000-00000000010' || row_number() OVER (ORDER BY dia))::uuid AS id, dia
  FROM (SELECT d::date AS dia
          FROM generate_series(date_trunc('month', current_date)::date, current_date - 1, interval '1 day') d
         WHERE extract(isodow FROM d) < 6
         ORDER BY d DESC LIMIT 3) x;

INSERT INTO public.daily_reports (id, project_id, team_id, report_date, flow, status, planned_minutes, technician_count,
                                  is_non_working_day, opened_by, opened_at, closed_at)
SELECT d.id, 'f0f00000-0000-4000-8000-000000000004', 'd0d00000-0000-4000-8000-000000000002', d.dia, 'MANTENIMIENTO', 'CLOSED', 480, 1,
       false, '00000000-0000-4000-8000-0000000000a2',
       (d.dia + time '07:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'),
       (d.dia + time '17:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City')
  FROM e1b_dias d
  JOIN public.projects_backoffice p ON p.id = 'f0f00000-0000-4000-8000-000000000004'
ON CONFLICT DO NOTHING;

INSERT INTO public.daily_report_segments (report_id, seq, pdf_row, kind, turbine_id, started_at, ended_at, minutes, bucket)
SELECT r.id, 1, 1, 'TRABAJO', (SELECT id FROM e1b_turbina),
       (r.report_date + time '08:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'),
       (r.report_date + time '12:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'), 240, 'ORDINARIA'
  FROM public.daily_reports r
  JOIN public.projects_backoffice p ON p.id = r.project_id
 WHERE r.id::text LIKE '1b000000-0000-4000-8000-00000000010_'
ON CONFLICT DO NOTHING;

-- Entregas del primer día (el más antiguo): PLATICA y PT diario, a tiempo (09:00 local, plazo 20:00)
INSERT INTO public.hse_submissions (id, template_id, project_id, team_id, report_date, coverage, submitted_by, signer_name, captured_at,
                                    capture_elapsed_ms, capture_boot_count)
SELECT x.id, f.id, r.project_id, r.team_id, r.report_date, x.cobertura, c.user_id, 'Técnico Demo Dos (ficticio)',
       (r.report_date + time '09:00') AT TIME ZONE coalesce(p.time_zone, 'America/Mexico_City'), 1000, 1
  FROM (VALUES ('1b000000-0000-4000-8000-0000000001b1'::uuid, 'PLATICA', NULL::text),
               ('1b000000-0000-4000-8000-0000000001b2'::uuid, 'PT',      'DIARIO')) AS x(id, code, cobertura)
  JOIN public.hse_form_templates f ON f.code = x.code AND f.active
  JOIN public.daily_reports r ON r.id = '1b000000-0000-4000-8000-000000000101'
  JOIN public.projects_backoffice p ON p.id = r.project_id
  JOIN public.collaborators c ON c.id = '00000000-0000-4000-8000-0000000000a2'
 WHERE NOT EXISTS (SELECT 1 FROM public.hse_submissions s WHERE s.id = x.id);

DO $$
DECLARE n_dias int := (SELECT count(*) FROM e1b_dias);
BEGIN
  ASSERT (SELECT count(*) FROM public.daily_reports WHERE id::text LIKE '1b000000-0000-4000-8000-00000000010_') >= n_dias,
         'etapa 1b HSE: faltan partes de los días laborables del mes';
  ASSERT NOT EXISTS (SELECT 1 FROM public.daily_reports r WHERE r.id::text LIKE '1b000000-0000-4000-8000-00000000010_'
                        AND NOT EXISTS (SELECT 1 FROM public.daily_report_segments s WHERE s.report_id = r.id AND s.kind = 'TRABAJO')),
         'etapa 1b HSE: hay partes sin tramo de TRABAJO';
  -- con al menos un día trabajado, las 2 entregas del primero quedan ENTREGADA y a tiempo; si hoy es día 1 del mes, ninguna
  ASSERT (SELECT count(*) FROM public.hse_submissions WHERE id::text LIKE '1b000000-0000-4000-8000-0000000001b_'
             AND status = 'ENTREGADA' AND NOT is_late AND NOT voided)
         = CASE WHEN EXISTS (SELECT 1 FROM public.daily_reports WHERE id = '1b000000-0000-4000-8000-000000000101') THEN 2 ELSE 0 END,
         'etapa 1b HSE: las entregas PLATICA y PT del primer día no quedaron ENTREGADA y a tiempo';
END $$;

-- 2) Acceso de técnicos (PE-0001-26 y PE-0002-26) ---------------------------------------------------------------------------------
UPDATE public.project_technicians SET client_docs_due_on = current_date + 2
 WHERE project_id = 'f0f00000-0000-4000-8000-000000000001' AND collaborator_id = '00000000-0000-4000-8000-0000000000a1'
   AND access_status IS NULL AND client_docs_due_on IS NULL;

INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, start_date, is_active, access_status, access_status_note,
                                        access_requested_at, client_docs_due_on)
VALUES ('f0f00000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a2', NULL, current_date - 10, true,
        'ENVIADO_CLIENTE', NULL, now() - interval '2 days', current_date - 1),
       ('f0f00000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000a1', NULL, current_date + 3, true,
        'RECHAZADO', 'El cliente pide la constancia DC-3 de trabajo en alturas vigente (ficticio)', now() - interval '3 days', NULL),
       ('f0f00000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-0000000000a2', NULL, current_date + 3, true,
        NULL, NULL, NULL, NULL)
ON CONFLICT (project_id, collaborator_id) DO NOTHING;

DO $$ BEGIN
  ASSERT (SELECT array_agg(concat_ws('|', p.code, right(pt.collaborator_id::text, 2), coalesce(pt.access_status, '-'))
                           ORDER BY p.code, pt.collaborator_id)
            FROM public.project_technicians pt JOIN public.projects_backoffice p ON p.id = pt.project_id
           WHERE pt.project_id IN ('f0f00000-0000-4000-8000-000000000001', 'f0f00000-0000-4000-8000-000000000002')
             AND pt.collaborator_id IN ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2'))
         = ARRAY['PE-0001-26|a1|-', 'PE-0001-26|a2|ENVIADO_CLIENTE', 'PE-0002-26|a1|RECHAZADO', 'PE-0002-26|a2|-'],
         'etapa 1b acceso: los estatus de los técnicos ficticios no son los esperados';
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians WHERE project_id = 'f0f00000-0000-4000-8000-000000000001'
                    AND collaborator_id = '00000000-0000-4000-8000-0000000000a2' AND access_requested_at IS NOT NULL
                    AND client_docs_due_on IS NOT NULL),
         'etapa 1b acceso: el ENVIADO_CLIENTE no tiene fecha de solicitud o fecha límite';
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians WHERE project_id = 'f0f00000-0000-4000-8000-000000000001'
                    AND collaborator_id = '00000000-0000-4000-8000-0000000000a1' AND client_docs_due_on IS NOT NULL),
         'etapa 1b acceso: el técnico sin estatus de PE-0001-26 no tiene fecha límite del cliente';
  ASSERT (SELECT nullif(btrim(access_status_note), '') IS NOT NULL FROM public.project_technicians
           WHERE project_id = 'f0f00000-0000-4000-8000-000000000002' AND collaborator_id = '00000000-0000-4000-8000-0000000000a1'),
         'etapa 1b acceso: el RECHAZADO no lleva nota';
END $$;

-- 3) Almacén: asignación de esta semana al equipo demo …-0001 ---------------------------------------------------------------------
INSERT INTO public.team_material_movements (id, kind, from_team_id, to_team_id, received_by_collaborator_id, moved_on, recorded_by, notes)
SELECT '1b000000-0000-4000-8000-0000000003a1', 'asignacion', NULL, 'd0d00000-0000-4000-8000-000000000001',
       '00000000-0000-4000-8000-0000000000a1', current_date, u.id, 'Asignación ficticia (seed etapa 1b)'
  FROM auth.users u WHERE u.email = 'almacen@vindgroup.test'
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.team_material_movement_items (movement_id, line_no, material_id, quantity)
SELECT '1b000000-0000-4000-8000-0000000003a1', m.n::smallint, m.id, CASE m.n WHEN 1 THEN 10 ELSE 4 END
  FROM (SELECT mt.id, row_number() OVER (ORDER BY mt.code) AS n
          FROM public.materials mt
         WHERE mt.is_active AND mt.merged_into_id IS NULL AND mt.unit IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.equipment e WHERE e.material_id = mt.id)
         ORDER BY mt.code LIMIT 2) m
 WHERE NOT EXISTS (SELECT 1 FROM public.team_material_movement_items i WHERE i.movement_id = '1b000000-0000-4000-8000-0000000003a1');

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.team_material_movement_items WHERE movement_id = '1b000000-0000-4000-8000-0000000003a1') = 2,
         'etapa 1b almacén: la asignación no tiene sus 2 renglones';
  -- si la asignación es de esta semana (corrida de hoy), el control semanal ya la refleja (material_weekly_control lee
  -- private.team_material_flows(), que exige warehouse:read; como postgres se mira la fuente sin el filtro de permiso)
  ASSERT (SELECT moved_on < date_trunc('week', current_date)::date FROM public.team_material_movements
           WHERE id = '1b000000-0000-4000-8000-0000000003a1')
      OR (SELECT count(DISTINCT f.material_id) FROM private.team_material_flows_all() f
           WHERE f.team_id = 'd0d00000-0000-4000-8000-000000000001' AND f.flow_on >= date_trunc('week', current_date)::date
             AND f.received > 0) = 2,
         'etapa 1b almacén: material_weekly_control no muestra los 2 materiales en la semana actual';
END $$;

-- 4) Cliente: daños de PE-0001-26, uno liberado (finalizado + firma de calidad) y otro en_proceso --------------------------------
INSERT INTO public.wind_turbine_blades (id, turbine_id, position)
SELECT '1b000000-0000-4000-8000-0000000004b1', t.id, 'A' FROM e1b_turbina t
ON CONFLICT DO NOTHING;

INSERT INTO public.repair_damages (id, project_id, wind_farm_id, turbine_id, blade_id, blade_position, team_id, location_id, damage_type_id,
                                   status, severity, description)
SELECT x.id, 'f0f00000-0000-4000-8000-000000000001', t.wind_farm_id, t.id, b.id, 'A', 'd0d00000-0000-4000-8000-000000000001',
       (SELECT min(id) FROM public.repair_locations), (SELECT id FROM public.repair_damage_types ORDER BY name, id LIMIT 1),
       x.estado, x.severidad, x.descripcion
  FROM (VALUES ('1b000000-0000-4000-8000-0000000004d1'::uuid, 'finalizado', 3::smallint, 'Daño ficticio liberado al cliente (seed etapa 1b)'),
               ('1b000000-0000-4000-8000-0000000004d2'::uuid, 'en_proceso', 2::smallint, 'Daño ficticio en proceso (seed etapa 1b)'))
       AS x(id, estado, severidad, descripcion)
  CROSS JOIN e1b_turbina t
  JOIN public.wind_turbine_blades b ON b.turbine_id = t.id AND b.position = 'A' AND b.removed_on IS NULL
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.repair_damage_signoffs (damage_id, signer_role, legacy_signer_id)
VALUES ('1b000000-0000-4000-8000-0000000004d1', 'calidad', 'seed')
ON CONFLICT DO NOTHING;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE id::text LIKE '1b000000-0000-4000-8000-0000000004d_'
             AND project_id = 'f0f00000-0000-4000-8000-000000000001' AND NOT is_archived) = 2,
         'etapa 1b cliente: faltan los 2 daños de PE-0001-26';
  ASSERT private.repair_released('1b000000-0000-4000-8000-0000000004d1'), 'etapa 1b cliente: el daño finalizado no quedó liberado';
  ASSERT NOT private.repair_released('1b000000-0000-4000-8000-0000000004d2'), 'etapa 1b cliente: el daño en_proceso quedó liberado';
END $$;

COMMIT;
