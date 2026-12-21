-- seed_ficticio_portal.sql — DATOS FICTICIOS para probar el portal en Docker (avances-norm-db). NUNCA en Supabase nube.
-- Reconstruye las cuentas que esperan las pruebas docker/local-db/tests/NN_*.sql (mismos UUID y correos que ya nombran)
-- y agrega datos de negocio de ejemplo. Idempotente: cada sección se puede repetir sin duplicar nada.
--
-- Se corre por SECCIONES, cada una en su punto de la cadena (la variable `seccion` es obligatoria y elige cuál):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -v seccion=1 -f - < docker/local-db/seed_ficticio_portal.sql
--
-- Orden completo de la reconstrucción (ver .superpowers/sdd/2026-12-20-portal-correcciones-etapa1/rebuild-db-report.md):
--   0. respaldo docker/local-db/backups/pre_fase_ab_avances-norm-db_20261218_153901.dump (roles anon/authenticated/
--      service_role/authenticator creados antes) → Fases A y B (normalizacion/10 … 60)
--   1. seccion=1  cuentas del 10-dic: 2 dev (Master + dev.local), 4 gerencia, 3 técnicos, 9 clientes
--   2. propuestas de las pruebas 05 … 17 (tickets_01 … rh_05)
--   3. seccion=2  2 personas con cuenta, liga del Master Dev, roles de ANNY y PRUEBA, equipo de KEVIN y 1 proyecto
--                 (base_01 espera 8 ligas en 11 cuentas; rh_06 respalda a todos los colaboradores; per_02 y rh_13
--                 cuentan 117 personas activas, 824 proyectos, 130 renglones de equipo y 144 proyectos con roles)
--   4. propuestas de las pruebas 18 … 75 (rh_06 … ops_03)
--   5. seccion=3  datos de negocio del portal: 3 contactos cliente ligados a cuentas, supervisor/coordinador/equipo en
--                 un proyecto por línea y grupo de estado, 3 inspecciones viejas (2 dron, 1 LPS) con 6 turbinas cada una
--                 (los parques ya traen lat/lon reales de México)
--   6. seccion=4  una cuenta <rol>@vindgroup.test por cada rol menos ti_lead (contraseña del gateway local: local-dev)
-- Las secciones 3 y 4 van al final a propósito: las pruebas 19 (20 cuentas con rol) y 20 (8 ligas) cuentan las cuentas
-- de entonces y dejan de cuadrar con las cuentas por rol; el resto de las pruebas de esquema vigente pasa igual.

SELECT coalesce(:'seccion', '') = '1' AS s1, coalesce(:'seccion', '') = '2' AS s2,
       coalesce(:'seccion', '') = '3' AS s3, coalesce(:'seccion', '') = '4' AS s4 \gset

-- ============================== Sección 1: cuentas del 10-dic (antes de tickets_01) ==============================
\if :s1
BEGIN;
-- Personal: handle_new_user crea staff_members con el rol de raw_app_meta_data; clientes: user_profiles 'client'.
INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT '00000000-0000-0000-0000-000000000000', v.id::uuid, 'authenticated', 'authenticated', v.email, now(),
       jsonb_strip_nulls(jsonb_build_object('provider', 'email', 'role', v.rol, 'sub_role', v.sub_role)),
       jsonb_build_object('full_name', v.nombre), now(), now()
FROM (VALUES
  ('0c1c7b06-22c7-4140-bf16-24e2837ceca5', 'enrique.hernandez@bo.vindgroup.com.mx', 'Enrique Hernández (ficticio)', 'dev', NULL),
  ('02943747-e646-4f85-9513-79b789b53c7b', 'kevin.eduardo@bo.vindgroup.com.mx', 'Kevin Eduardo (ficticio)', 'management', 'administrative'),
  ('77443e72-4006-4a46-97b6-67c015761db9', 'anny.martinez@bo.vindgroup.com.mx', 'Anny Martínez (ficticio)', 'management', 'administrative'),
  ('20b49c06-89d3-41ce-b028-42b16fc960e3', 'prueba.nuevo@example.com', 'Prueba Nuevo (ficticio)', 'management', 'hr'),
  ('21ae31ae-2f87-4b3e-9a7c-ebe324ff63c9', 'danyblasgomez@gmail.com', 'Dany Blas (ficticio)', 'management', 'quality'),
  ('5f4615a4-c138-49ba-9485-710f46b6fdc8', 'fernando.vallejo@vindgroup.com.mx', 'Fernando Vallejo (ficticio)', 'technician', NULL),
  ('c0738b61-0f7f-45a7-b57f-d643bfa2fd64', 'jose.santiago@vindgroup.com.mx', 'José Santiago (ficticio)', 'technician', NULL),
  ('68f11a7d-f66e-43b2-9db3-5e04f8f5ade6', 'osmar.orozco@vindgroup.com.mx', 'Osmar Orozco (ficticio)', 'technician', NULL),
  ('ffaf29ed-4ad2-47ae-8caf-9b7009ded6c6', 'demo@vindgroup.com', 'Cliente Demo', NULL, NULL),
  ('c11e0000-0000-4000-8000-000000000001', 'cliente01@cliente.test', 'Cliente Uno (ficticio)', NULL, NULL),
  ('c11e0000-0000-4000-8000-000000000002', 'cliente02@cliente.test', 'Cliente Dos (ficticio)', NULL, NULL),
  ('c11e0000-0000-4000-8000-000000000003', 'cliente03@cliente.test', 'Cliente Tres (ficticio)', NULL, NULL),
  ('c11e0000-0000-4000-8000-000000000004', 'cliente04@cliente.test', 'Cliente Cuatro (ficticio)', NULL, NULL),
  ('c11e0000-0000-4000-8000-000000000005', 'cliente05@cliente.test', 'Cliente Cinco (ficticio)', NULL, NULL),
  ('c11e0000-0000-4000-8000-000000000006', 'cliente06@cliente.test', 'Cliente Seis (ficticio)', NULL, NULL),
  ('c11e0000-0000-4000-8000-000000000007', 'cliente07@cliente.test', 'Cliente Siete (ficticio)', NULL, NULL),
  ('c11e0000-0000-4000-8000-000000000008', 'cliente08@cliente.test', 'Cliente Ocho (ficticio)', NULL, NULL)
) AS v(id, email, nombre, rol, sub_role)
ON CONFLICT (id) DO NOTHING;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.staff_members WHERE user_id IN ('0c1c7b06-22c7-4140-bf16-24e2837ceca5', '02943747-e646-4f85-9513-79b789b53c7b',
            '77443e72-4006-4a46-97b6-67c015761db9', '20b49c06-89d3-41ce-b028-42b16fc960e3', '21ae31ae-2f87-4b3e-9a7c-ebe324ff63c9',
            '5f4615a4-c138-49ba-9485-710f46b6fdc8', 'c0738b61-0f7f-45a7-b57f-d643bfa2fd64', '68f11a7d-f66e-43b2-9db3-5e04f8f5ade6')) = 8,
         'seed 1: faltan cuentas de personal';
  ASSERT (SELECT count(*) FROM public.user_profiles WHERE id = 'ffaf29ed-4ad2-47ae-8caf-9b7009ded6c6' OR id::text LIKE 'c11e0000-%') = 9,
         'seed 1: faltan clientes';
END $$;
COMMIT;
\endif

-- ============================== Sección 2: cambios del 11 al 15-dic (después de rh_05, antes de rh_06) ===========
\if :s2
BEGIN;
-- El Master Dev con ficha de colaborador (base_01 liga por correo de trabajo: 8 de 11 cuentas). No se crea una ficha
-- nueva (per_02 y rh_13 cuentan 117 personas activas): se reutiliza la del Coordinador de soporte técnico.
UPDATE public.collaborators c
   SET first_name = 'Enrique', last_name = 'Hernández', second_last_name = NULL, work_email = 'enrique.hernandez@bo.vindgroup.com.mx'
 WHERE c.id = (SELECT c2.id FROM public.collaborators c2 JOIN public.job_positions jp ON jp.id = c2.job_position_id
                WHERE jp.name = 'COORDINADOR DE SOPORTE TECNICO' AND c2.is_active ORDER BY c2.id LIMIT 1)
   AND NOT EXISTS (SELECT 1 FROM public.collaborators x WHERE lower(x.work_email) = 'enrique.hernandez@bo.vindgroup.com.mx');

-- KEVIN (supervisor) en el equipo de 2 proyectos concluidos y como supervisor de un tercero (rh_13 respalda 130 renglones
-- de equipo y 144 proyectos con roles; sin esto quedan 128 y 143)
INSERT INTO public.project_technicians (project_id, collaborator_id, is_supervisor)
SELECT p.id, k.id, true
FROM (SELECT id FROM public.collaborators WHERE lower(work_email) = 'kevin.eduardo@bo.vindgroup.com.mx') k
CROSS JOIN LATERAL (SELECT pb.id FROM public.projects_backoffice pb
                     WHERE pb.status = 'finalizado'
                       AND NOT EXISTS (SELECT 1 FROM public.project_technicians t WHERE t.project_id = pb.id AND t.collaborator_id = k.id)
                     ORDER BY pb.id LIMIT 2) p
WHERE NOT EXISTS (SELECT 1 FROM public.project_technicians t WHERE t.collaborator_id = k.id);
UPDATE public.projects_backoffice pb SET supervisor_id = k.id
FROM (SELECT id FROM public.collaborators WHERE lower(work_email) = 'kevin.eduardo@bo.vindgroup.com.mx') k
WHERE pb.id = (SELECT id FROM public.projects_backoffice
                WHERE status = 'finalizado' AND planner_id IS NULL AND supervisor_id IS NULL AND coordinator_id IS NULL
                ORDER BY id LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM public.projects_backoffice x WHERE x.supervisor_id = k.id);

-- Dos personas nuevas con cuenta de personal (HSE y Gestor documental). per_02 cuenta 117 activos: 115 de los datos
-- más estas 2 fichas.
INSERT INTO public.collaborators (id, first_name, last_name, job_position_id, work_email, is_active)
SELECT v.cid::uuid, v.nombre, v.apellido, jp.id, v.email, true
FROM (VALUES ('c0ab0000-0000-4000-8000-0000000000a1', 'Responsable', 'HSE Ficticio', 'RESPONSABLE DE HSE', 'responsable.hse@vindgroup.test'),
             ('c0ab0000-0000-4000-8000-0000000000a2', 'Gestor', 'Documental Ficticio', 'GESTOR DOCUMENTAL', 'gestor.documental@vindgroup.test'))
     AS v(cid, nombre, apellido, puesto, email)
JOIN public.job_positions jp ON jp.name = v.puesto
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT '00000000-0000-0000-0000-000000000000', v.id::uuid, 'authenticated', 'authenticated', v.email, now(),
       '{"provider":"email","role":"management","sub_role":"administrative"}'::jsonb,
       jsonb_build_object('full_name', v.nombre), now(), now()
FROM (VALUES ('5e5e0000-0000-4000-8000-0000000000a1', 'responsable.hse@vindgroup.test', 'Responsable HSE Ficticio'),
             ('5e5e0000-0000-4000-8000-0000000000a2', 'gestor.documental@vindgroup.test', 'Gestor Documental Ficticio')) AS v(id, email, nombre)
ON CONFLICT (id) DO NOTHING;

-- Un proyecto más dado de alta desde el portal en esos días (per_02 cuenta 824 proyectos): reparación de palas programada
INSERT INTO public.projects_backoffice (id, name, client_id, wind_farm_id, service_id, status, start_date, end_date, turbines_planned)
SELECT 'b0ff0000-0000-4000-8000-000000000001', 'Reparación de palas (ficticio) – programado', p.client_id, p.wind_farm_id, p.service_id,
       'programado', date '2027-02-01', date '2027-03-15', '6'
FROM public.projects_backoffice p JOIN public.services s ON s.id = p.service_id
WHERE s.category = 'Servicios de palas' AND p.client_id IS NOT NULL AND p.wind_farm_id IS NOT NULL
ORDER BY p.created_at DESC, p.id LIMIT 1
ON CONFLICT (id) DO NOTHING;

-- Roles finos de esos días: HSE y Gestor documental para las cuentas nuevas, ANNY planner de mantenimiento y PRUEBA el
-- otro supervisor. Solo mientras exista staff_members.role_key (rol_01 lo quita; después el rol vive en user_roles).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'staff_members' AND column_name = 'role_key') THEN
    EXECUTE $q$UPDATE public.staff_members SET role_key = 'hse'
                WHERE user_id = '5e5e0000-0000-4000-8000-0000000000a1' AND role_key <> 'hse'$q$;
    EXECUTE $q$UPDATE public.staff_members SET role_key = 'gestor_doc'
                WHERE user_id = '5e5e0000-0000-4000-8000-0000000000a2' AND role_key <> 'gestor_doc'$q$;
    EXECUTE $q$UPDATE public.staff_members SET role_key = 'planner_mtto'
                WHERE user_id = '77443e72-4006-4a46-97b6-67c015761db9' AND role_key <> 'planner_mtto'$q$;
    EXECUTE $q$UPDATE public.staff_members SET sub_role = 'administrative', role_key = 'supervisor'
                WHERE user_id = '20b49c06-89d3-41ce-b028-42b16fc960e3' AND role_key <> 'supervisor'$q$;
  END IF;
END $$;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.staff_members WHERE user_id IN ('5e5e0000-0000-4000-8000-0000000000a1',
            '5e5e0000-0000-4000-8000-0000000000a2')) = 2, 'seed 2: faltan las 2 cuentas nuevas';
END $$;
COMMIT;
\endif

-- ============================== Sección 3: datos de negocio del portal (después de ops_03) ========================
-- No agrega proyectos de projects_backoffice (per_02 cuenta 824): reutiliza los existentes, uno por línea de servicio y
-- grupo de estado, y les pone supervisor, coordinador y un equipo. Los parques ya traen lat/lon reales de México.
\if :s3
BEGIN;
-- 1) Contactos de cliente ligados a las cuentas cliente01..03 (Proyectos: el cliente ve los proyectos de su empresa)
INSERT INTO public.company_contacts (id, company_id, name, job_title, email, is_active, user_id)
SELECT v.id::uuid, c.id, v.nombre, 'Gerente de parque (ficticio)', v.email, true, v.uid::uuid
FROM (VALUES ('c0c00000-0000-4000-8000-000000000001', 'ENEL GREEN POWER MEXICO', 'Cliente Uno (ficticio)', 'cliente01@cliente.test', 'c11e0000-0000-4000-8000-000000000001'),
             ('c0c00000-0000-4000-8000-000000000002', 'GRUPO COX', 'Cliente Dos (ficticio)', 'cliente02@cliente.test', 'c11e0000-0000-4000-8000-000000000002'),
             ('c0c00000-0000-4000-8000-000000000003', 'EDF', 'Cliente Tres (ficticio)', 'cliente03@cliente.test', 'c11e0000-0000-4000-8000-000000000003'))
     AS v(id, empresa, nombre, email, uid)
JOIN public.companies c ON c.name = v.empresa
ON CONFLICT (id) DO NOTHING;

-- 2) Un proyecto por línea y grupo de estado (activos, planeados, concluidos), de ACCIONA cuando lo hay, con supervisor,
--    coordinador de palas (solo PALAS) y, en los activos, un equipo «Equipo demo» al que la sección 4 suma cuentas.
CREATE TEMP TABLE seed_demo_projects ON COMMIT DROP AS
SELECT x.service_line, x.status, x.id, row_number() OVER (ORDER BY x.service_line, x.status) AS n
FROM (VALUES ('PALAS', 'en_ejecucion'), ('PALAS', 'programado'), ('PALAS', 'finalizado'),
             ('MANTENIMIENTO', 'en_ejecucion'), ('MANTENIMIENTO', 'programado'), ('MANTENIMIENTO', 'finalizado')) AS g(service_line, status)
CROSS JOIN LATERAL (
  SELECT p.service_line, p.status, p.id FROM public.projects_backoffice p LEFT JOIN public.companies c ON c.id = p.client_id
   WHERE p.service_line = g.service_line AND p.status = g.status AND p.wind_farm_id IS NOT NULL
   ORDER BY (c.name = 'ACCIONA') DESC NULLS LAST, p.start_date DESC NULLS LAST, p.id LIMIT 1) x;

UPDATE public.projects_backoffice p
   SET supervisor_id = (SELECT c.id FROM public.collaborators c JOIN public.job_positions jp ON jp.id = c.job_position_id
                         WHERE jp.name = 'SUPERVISOR DE OPERACIONES' AND c.is_active ORDER BY c.work_email LIMIT 1),
       coordinator_id = CASE WHEN p.service_line = 'PALAS' THEN
                          (SELECT c.id FROM public.collaborators c JOIN public.job_positions jp ON jp.id = c.job_position_id
                            WHERE jp.name = 'COORDINADOR DE PALAS' AND c.is_active ORDER BY c.work_email LIMIT 1)
                        ELSE p.coordinator_id END
  FROM seed_demo_projects d WHERE d.id = p.id;

INSERT INTO public.project_teams (id, project_id, name, sort_order, is_active, mobilized_on)
SELECT CASE d.service_line WHEN 'PALAS' THEN 'd0d00000-0000-4000-8000-000000000001'::uuid ELSE 'd0d00000-0000-4000-8000-000000000002'::uuid END,
       d.id, 'Equipo demo', 99, true, current_date - 10
FROM seed_demo_projects d WHERE d.status = 'en_ejecucion'
ON CONFLICT (id) DO NOTHING;

-- 3) Inspecciones de la plataforma anterior (tabla `projects` + `turbines`): 2 de dron y 1 de LPS en un parque de ACCIONA
CREATE TEMP TABLE seed_demo_farm ON COMMIT DROP AS
SELECT f.id, f.name, f.lat, f.lon FROM public.wind_farms f
 WHERE f.lat IS NOT NULL AND f.id IN (SELECT p.wind_farm_id FROM public.projects_backoffice p JOIN public.companies c ON c.id = p.client_id
                                       WHERE c.name = 'ACCIONA')
 ORDER BY f.name LIMIT 1;

INSERT INTO public.projects (id, name, client, wind_farm, wind_farm_id, status, turbine_count, project_type, start_date, lat, lon, turbine_model, lps_metadata)
SELECT v.id::uuid, v.nombre || ' – ' || f.name, 'ACCIONA', f.name, f.id, v.estado, 6, v.tipo, v.inicio::timestamptz, f.lat, f.lon, 'AW-3000 (ficticio)',
       CASE WHEN v.tipo = 'LPS' THEN '{"normativa":"IEC 61400-24","ficticio":true}'::jsonb END
FROM seed_demo_farm f
CROSS JOIN (VALUES ('e0e00000-0000-4000-8000-000000000001', 'Inspección con dron 2026 (ficticio)', 'En progreso', 'DRONE', '2026-11-03'),
                   ('e0e00000-0000-4000-8000-000000000002', 'Inspección con dron 2025 (ficticio)', 'Completado', 'DRONE', '2025-05-12'),
                   ('e0e00000-0000-4000-8000-000000000003', 'Medición LPS 2026 (ficticio)', 'En progreso', 'LPS', '2026-10-20')) AS v(id, nombre, estado, tipo, inicio)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.turbines (project_id, turbine_name, status, model, blade_length, lat, lon, coordinates, inspection_date, lps_data)
SELECT p.id, format('WTG-%s', lpad(i::text, 2, '0')),
       CASE WHEN p.status = 'Completado' THEN 'Aprobado'
            WHEN i <= 2 THEN 'Aprobado' WHEN i <= 4 THEN 'En progreso' ELSE 'Pendiente' END,
       'AW-3000 (ficticio)', 61.2,
       p.lat + 0.004 * i, p.lon - 0.003 * i,
       jsonb_build_object('lat', round((p.lat + 0.004 * i)::numeric, 6), 'lng', round((p.lon - 0.003 * i)::numeric, 6)),
       CASE WHEN p.status = 'Completado' OR i <= 4 THEN p.start_date + make_interval(days => i) END,
       CASE WHEN p.project_type = 'LPS' AND i <= 3 THEN jsonb_build_object('resistencia_ohm', 2.1 + i / 10.0, 'ficticio', true) END
FROM public.projects p CROSS JOIN generate_series(1, 6) AS i
WHERE p.id IN ('e0e00000-0000-4000-8000-000000000001', 'e0e00000-0000-4000-8000-000000000002', 'e0e00000-0000-4000-8000-000000000003')
ON CONFLICT (project_id, turbine_name) DO NOTHING;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.company_contacts WHERE user_id IS NOT NULL) >= 3, 'seed 3: faltan contactos ligados';
  ASSERT (SELECT count(*) FROM public.project_teams WHERE id IN ('d0d00000-0000-4000-8000-000000000001', 'd0d00000-0000-4000-8000-000000000002')) = 2,
         'seed 3: faltan los equipos demo';
  ASSERT (SELECT count(*) FROM public.turbines WHERE project_id::text LIKE 'e0e00000-%') = 18, 'seed 3: faltan turbinas de inspección';
END $$;
COMMIT;
\endif

-- ============================== Sección 4: una cuenta <rol>@vindgroup.test por rol (después de la sección 3) ======
-- Contraseña en el gateway local: local-dev (LOCAL_DEV_PASSWORD). ti_lead no: es solo del Master Dev (enrique).
-- handle_new_user crea la ficha de personal con el rol de app_metadata.role_key; sin role_key, la cuenta es cliente.
\if :s4
BEGIN;
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT '00000000-0000-0000-0000-000000000000',
       md5('vindgroup.test:' || k.key)::uuid,
       'authenticated', 'authenticated', k.key || '@vindgroup.test', extensions.crypt('local-dev', extensions.gen_salt('bf')), now(),
       CASE WHEN k.key = 'client' THEN '{"provider":"email"}'::jsonb
            ELSE jsonb_build_object('provider', 'email', 'role_key', k.key) END,
       jsonb_build_object('full_name', 'Prueba ' || replace(k.key, '_', ' ') || ' (ficticio)'), now(), now()
FROM public.role_keys k
WHERE k.key <> 'ti_lead'
  AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = k.key || '@vindgroup.test');

-- Módulos heredados (user_modules) como los del resto del personal; la prueba 43 los exige a toda cuenta de personal
INSERT INTO public.user_modules (user_id, module_code)
SELECT s.user_id, m.code
FROM public.staff_members s JOIN auth.users u ON u.id = s.user_id
CROSS JOIN unnest(ARRAY['capture', 'progress', 'projects', 'reports-portal', 'wtg-generator']) AS m(code)
WHERE split_part(u.email, '@', 2) = 'vindgroup.test' AND split_part(u.email, '@', 1) IN (SELECT key FROM public.role_keys)
  AND NOT EXISTS (SELECT 1 FROM public.user_modules x WHERE x.user_id = s.user_id AND x.module_code = m.code);

-- El cliente de prueba es contacto de ACCIONA y tiene acceso a 2 inspecciones de la plataforma anterior
INSERT INTO public.company_contacts (id, company_id, name, job_title, email, is_active, user_id)
SELECT 'c0c00000-0000-4000-8000-000000000010', c.id, 'Prueba client (ficticio)', 'Gerente de parque (ficticio)',
       'client@vindgroup.test', true, u.id
FROM public.companies c, auth.users u WHERE c.name = 'ACCIONA' AND u.email = 'client@vindgroup.test'
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.project_access (project_id, user_id)
SELECT p.id, u.id FROM public.projects p, auth.users u
WHERE p.id IN ('e0e00000-0000-4000-8000-000000000001', 'e0e00000-0000-4000-8000-000000000003') AND u.email = 'client@vindgroup.test'
ON CONFLICT DO NOTHING;

-- Ligas cuenta ↔ colaborador: supervisor y coordinador de palas = los que la sección 3 puso en los proyectos;
-- reparador y auxiliar = dos técnicos activos sin cuenta, en el «Equipo demo» de cada proyecto activo.
UPDATE public.collaborators c SET user_id = u.id
FROM auth.users u, public.job_positions jp
WHERE jp.id = c.job_position_id AND c.user_id IS NULL
  AND ((u.email = 'supervisor@vindgroup.test' AND jp.name = 'SUPERVISOR DE OPERACIONES')
    OR (u.email = 'coord_palas@vindgroup.test' AND jp.name = 'COORDINADOR DE PALAS'))
  AND c.id = (SELECT c2.id FROM public.collaborators c2 WHERE c2.job_position_id = jp.id AND c2.is_active ORDER BY c2.work_email LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM public.collaborators x WHERE x.user_id = u.id);

CREATE TEMP TABLE seed_demo_tecnicos ON COMMIT DROP AS
SELECT u.id AS user_id, t.colab, t.team, t.project_id
FROM (VALUES ('repairer@vindgroup.test', 1, 'd0d00000-0000-4000-8000-000000000001'),
             ('auxiliar@vindgroup.test', 2, 'd0d00000-0000-4000-8000-000000000002')) AS v(email, n, team)
JOIN auth.users u ON u.email = v.email
CROSS JOIN LATERAL (
  SELECT x.id AS colab, v.team::uuid AS team, pt.project_id
  FROM (SELECT c.id, row_number() OVER (ORDER BY c.id) AS n
          FROM public.collaborators c JOIN public.job_positions jp ON jp.id = c.job_position_id
         WHERE jp.name = 'TECNICO DE MANTENIMIENTO' AND c.is_active AND c.user_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM public.project_technicians p WHERE p.collaborator_id = c.id AND p.is_active)) x
  JOIN public.project_teams pt ON pt.id = v.team::uuid
  WHERE x.n = v.n) t
WHERE NOT EXISTS (SELECT 1 FROM public.collaborators c WHERE c.user_id = u.id);

UPDATE public.collaborators c SET user_id = t.user_id FROM seed_demo_tecnicos t WHERE c.id = t.colab;
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id, start_date, is_active)
SELECT t.project_id, t.colab, t.team, current_date - 10, true FROM seed_demo_tecnicos t
ON CONFLICT (project_id, collaborator_id) DO NOTHING;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM auth.users WHERE email LIKE '%@vindgroup.test' AND split_part(email, '@', 1) IN (SELECT key FROM public.role_keys))
         = (SELECT count(*) FROM public.role_keys WHERE key <> 'ti_lead'), 'seed 4: falta una cuenta por rol';
  ASSERT NOT EXISTS (SELECT 1 FROM public.role_keys k WHERE k.key <> 'ti_lead' AND NOT EXISTS (
           SELECT 1 FROM public.user_roles ur JOIN auth.users u ON u.id = ur.user_id
            WHERE u.email = k.key || '@vindgroup.test' AND ur.role_key = k.key)), 'seed 4: una cuenta no quedó con su rol';
  ASSERT (SELECT count(*) FROM public.collaborators c JOIN auth.users u ON u.id = c.user_id
           WHERE u.email IN ('repairer@vindgroup.test', 'auxiliar@vindgroup.test', 'supervisor@vindgroup.test', 'coord_palas@vindgroup.test')) = 4,
         'seed 4: faltan ligas de colaborador';
END $$;
COMMIT;
\endif
