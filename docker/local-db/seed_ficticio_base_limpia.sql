-- seed_ficticio_base_limpia.sql — DATOS FICTICIOS para probar el portal en Docker (avances-norm-db). NUNCA en Supabase nube.
-- Complemento de seed_ficticio_portal.sql para una base LIMPIA (21-dic-2026: se vaciaron proyectos, reparaciones e
-- inspecciones y se conservaron colaboradores, parques, materiales, catálogos y usuarios). Las secciones 3 y 4 de
-- seed_ficticio_portal.sql reutilizan proyectos existentes y ligan cuentas a colaboradores sin cuenta; aquí se crean antes:
--   • 4 colaboradores ficticios (supervisor, coordinador de palas y 2 técnicos), ordenados para que esas secciones los elijan
--     a ellos y no a personas reales (correo que empieza con «0.» y UUID 00000000-…).
--   • 6 proyectos ficticios de ACCIONA en DOLORES: PALAS y MANTENIMIENTO × en ejecución, programado y finalizado.
--     El programado de MANTENIMIENTO queda en POR_APROBAR_COMERCIAL para probar la cola de Comercial.
-- Idempotente (ON CONFLICT DO NOTHING).
--
-- Orden en una base limpia:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_base_limpia.sql
--   y luego seed_ficticio_portal.sql con seccion=1, seccion=3 y seccion=4 (la 2 es historia previa a rh_06; no aplica).

BEGIN;

-- 1) Colaboradores ficticios ----------------------------------------------------------------------------------------------------
INSERT INTO public.collaborators (id, first_name, last_name, job_position_id, department_code, work_email, hire_date, is_active)
SELECT v.id::uuid, v.nombre, '(ficticio)', jp.id, 'operaciones', v.correo, DATE '2026-01-05', true
FROM (VALUES ('00000000-0000-4000-8000-0000000000c1', 'Supervisor Demo',   'SUPERVISOR DE OPERACIONES', '0.supervisor.demo@vindgroup.test'),
             ('00000000-0000-4000-8000-0000000000c2', 'Coordinador Demo',  'COORDINADOR DE PALAS',      '0.coord-palas.demo@vindgroup.test'),
             ('00000000-0000-4000-8000-0000000000a1', 'Técnico Demo Uno',  'TECNICO DE MANTENIMIENTO',  '0.tecnico1.demo@vindgroup.test'),
             ('00000000-0000-4000-8000-0000000000a2', 'Técnico Demo Dos',  'TECNICO DE MANTENIMIENTO',  '0.tecnico2.demo@vindgroup.test'))
     AS v(id, nombre, puesto, correo)
JOIN public.job_positions jp ON jp.name = v.puesto
ON CONFLICT (id) DO NOTHING;

-- 2) Proyectos ficticios ----------------------------------------------------------------------------------------------------------
INSERT INTO public.projects_backoffice
  (id, code, name, client_id, wind_farm_id, service_id, service_category, service_line, status, workflow_state,
   start_date, end_date, actual_start_date, actual_end_date, turbines_planned, turbines_involved,
   planning_approved_at, commercial_approved_at, comments)
SELECT v.id::uuid, v.codigo, v.nombre, c.id, f.id, s.id, s.category, v.linea, v.estado, v.flujo,
       current_date + v.ini, current_date + v.fin,
       CASE WHEN v.estado IN ('en_ejecucion', 'finalizado') THEN current_date + v.ini END,
       CASE WHEN v.estado = 'finalizado' THEN current_date + v.fin END,
       '6', 6,
       CASE WHEN v.flujo = 'APROBADO' THEN now() END,
       CASE WHEN v.flujo = 'APROBADO' THEN now() END,
       'Proyecto ficticio para probar el portal'
FROM (VALUES
  ('f0f00000-0000-4000-8000-000000000001', 'PE-0001-26', 'Reparación de palas DOLORES (ficticio)',       'PALAS',         'en_ejecucion', 'APROBADO',              -10,  20),
  ('f0f00000-0000-4000-8000-000000000002', 'PE-0002-26', 'Reparación de palas DOLORES fase 2 (ficticio)', 'PALAS',         'programado',   'APROBADO',                3,  30),
  ('f0f00000-0000-4000-8000-000000000003', 'PE-0003-26', 'Reparación de palas DOLORES 2026-1 (ficticio)', 'PALAS',         'finalizado',   'APROBADO',              -90, -60),
  ('f0f00000-0000-4000-8000-000000000004', 'PE-0004-26', 'Mantenimiento DOLORES (ficticio)',              'MANTENIMIENTO', 'en_ejecucion', 'APROBADO',               -7,  14),
  ('f0f00000-0000-4000-8000-000000000005', 'PE-0005-26', 'Mantenimiento DOLORES fase 2 (ficticio)',       'MANTENIMIENTO', 'programado',   'POR_APROBAR_COMERCIAL',   5,  25),
  ('f0f00000-0000-4000-8000-000000000006', 'PE-0006-26', 'Mantenimiento DOLORES 2026-1 (ficticio)',       'MANTENIMIENTO', 'finalizado',   'APROBADO',             -120, -95)
) AS v(id, codigo, nombre, linea, estado, flujo, ini, fin)
JOIN public.companies c ON c.name = 'ACCIONA'
JOIN public.wind_farms f ON f.name = 'DOLORES'
CROSS JOIN LATERAL (SELECT s.id, s.category FROM public.services s
                     WHERE s.is_active AND s.category = CASE v.linea WHEN 'PALAS' THEN 'Servicios de palas' ELSE 'Mantenimiento' END
                     ORDER BY s.name LIMIT 1) s
ON CONFLICT (id) DO NOTHING;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.collaborators WHERE id::text LIKE '00000000-0000-4000-8000-0000000000%') = 4,
         'base limpia: faltan colaboradores ficticios';
  ASSERT (SELECT count(*) FROM public.projects_backoffice WHERE id::text LIKE 'f0f00000-%') = 6, 'base limpia: faltan proyectos ficticios';
  -- Las secciones 3 y 4 eligen por correo (supervisor, coordinador) y por id (técnicos): deben salir los ficticios
  ASSERT (SELECT c.id FROM public.collaborators c JOIN public.job_positions jp ON jp.id = c.job_position_id
           WHERE jp.name = 'SUPERVISOR DE OPERACIONES' AND c.is_active ORDER BY c.work_email LIMIT 1) = '00000000-0000-4000-8000-0000000000c1',
         'base limpia: el supervisor elegido no es el ficticio';
  ASSERT (SELECT c.id FROM public.collaborators c JOIN public.job_positions jp ON jp.id = c.job_position_id
           WHERE jp.name = 'COORDINADOR DE PALAS' AND c.is_active ORDER BY c.work_email LIMIT 1) = '00000000-0000-4000-8000-0000000000c2',
         'base limpia: el coordinador elegido no es el ficticio';
  ASSERT (SELECT array_agg(id ORDER BY id) FROM (SELECT c.id FROM public.collaborators c JOIN public.job_positions jp ON jp.id = c.job_position_id
           WHERE jp.name = 'TECNICO DE MANTENIMIENTO' AND c.is_active AND c.user_id IS NULL ORDER BY c.id LIMIT 2) x)
         = ARRAY['00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2']::uuid[],
         'base limpia: los técnicos elegidos no son los ficticios';
END $$;

COMMIT;
