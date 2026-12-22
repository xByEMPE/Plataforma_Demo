-- seed_ficticio_etapa2.sql — DATOS FICTICIOS para probar Almacén de la etapa 2 en Docker (avances-norm-db). NUNCA en Supabase nube.
-- Complemento de seed_ficticio_etapa1b.sql (equipo demo d0d00000-…-0001 y daños 1b000000-…-04d1/04d2 de PE-0001-26).
-- Ids propios con el prefijo 2a000000-…; fechas relativas a hoy (current_date). Se corre como postgres.
--   1) Entrega adicional: hace 10 días, al equipo demo …-0001, 3 materiales del catálogo (con unidad, sin piezas de EPP ni los que
--      ya asignó el seed de la etapa 1b), registrada por almacen@vindgroup.test y recibida por el técnico activo …a1. Es 'adicional'
--      porque la asignación inicial del equipo ya es la del seed 1b (1b000000-…-03a1): un equipo tiene una sola 'asignacion'.
--      Una base sembrada con la versión anterior (que la dejaba como 'asignacion') se corrige con el UPDATE de abajo.
--   2) 5 consumos de campo (source 'app', registrados por …a1) en los daños de PE-0001-26: 3 en la semana anterior y 2 en la actual.
--      El material 2 suma 9 contra 6 asignados: queda Excedido en team_material_balance.
-- Idempotente (ON CONFLICT DO NOTHING / WHERE NOT EXISTS): una segunda corrida no agrega filas.
--
-- Orden: después de seed_ficticio_etapa1b.sql (y de la propuesta alm_06 para la vista repair_material_consumption_v):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_etapa2.sql

BEGIN;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.project_teams WHERE id = 'd0d00000-0000-4000-8000-000000000001') = 1,
         'etapa 2: falta el equipo demo (seed_ficticio_portal.sql seccion=3)';
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians WHERE project_id = 'f0f00000-0000-4000-8000-000000000001'
                    AND collaborator_id = '00000000-0000-4000-8000-0000000000a1' AND team_id = 'd0d00000-0000-4000-8000-000000000001' AND is_active),
         'etapa 2: el técnico …a1 no está activo en el equipo demo de PE-0001-26';
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE id IN ('1b000000-0000-4000-8000-0000000004d1', '1b000000-0000-4000-8000-0000000004d2')) = 2,
         'etapa 2: faltan los daños de PE-0001-26 (seed_ficticio_etapa1b.sql)';
  ASSERT EXISTS (SELECT 1 FROM auth.users u JOIN public.staff_members s ON s.user_id = u.id WHERE u.email = 'almacen@vindgroup.test'),
         'etapa 2: falta la cuenta almacen@vindgroup.test (seed_ficticio_portal.sql seccion=4)';
END $$;

-- 3 materiales de catálogo con unidad, sin piezas y sin los de la asignación de la etapa 1b (orden estable por código)
CREATE TEMP TABLE e2_materiales ON COMMIT DROP AS
SELECT row_number() OVER (ORDER BY mt.code)::int AS n, mt.id, mt.unit
  FROM (SELECT m.id, m.code, m.unit
          FROM public.materials m
         WHERE m.is_active AND m.merged_into_id IS NULL AND m.unit IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.equipment e WHERE e.material_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM public.team_material_movement_items i WHERE i.movement_id = '1b000000-0000-4000-8000-0000000003a1'
                              AND i.material_id = m.id)
         ORDER BY m.code LIMIT 3) mt;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM e2_materiales) = 3, 'etapa 2: el catálogo no tiene 3 materiales con unidad y sin piezas';
END $$;

-- 1) Entrega adicional al equipo demo (hace 10 días) ------------------------------------------------------------------------------
INSERT INTO public.team_material_movements (id, kind, from_team_id, to_team_id, received_by_collaborator_id, moved_on, recorded_by, notes)
SELECT '2a000000-0000-4000-8000-0000000003a1', 'adicional', NULL, 'd0d00000-0000-4000-8000-000000000001',
       '00000000-0000-4000-8000-0000000000a1', current_date - 10, u.id, 'Entrega adicional ficticia (seed etapa 2)'
  FROM auth.users u WHERE u.email = 'almacen@vindgroup.test'
ON CONFLICT (id) DO NOTHING;
UPDATE public.team_material_movements
   SET kind = 'adicional', notes = 'Entrega adicional ficticia (seed etapa 2)'
 WHERE id = '2a000000-0000-4000-8000-0000000003a1' AND kind <> 'adicional';

INSERT INTO public.team_material_movement_items (movement_id, line_no, material_id, quantity)
SELECT '2a000000-0000-4000-8000-0000000003a1', m.n::smallint, m.id, CASE m.n WHEN 1 THEN 12 WHEN 2 THEN 6 ELSE 20 END
  FROM e2_materiales m
 WHERE NOT EXISTS (SELECT 1 FROM public.team_material_movement_items i WHERE i.movement_id = '2a000000-0000-4000-8000-0000000003a1');

-- 2) Consumos de campo en daños de PE-0001-26: semana anterior (martes–jueves) y actual (lunes) ----------------------------------
-- (n material, cantidad, día, daño): el material 2 suma 5 + 4 = 9 contra 6 asignados
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by,
                                                 recorded_at, source)
SELECT x.id, d.project_id, d.turbine_id, d.id, m.id, x.cantidad, m.unit, '00000000-0000-4000-8000-0000000000a1',
       (x.dia + time '10:00') AT TIME ZONE 'America/Mexico_City', 'app'
  FROM (VALUES ('2a000000-0000-4000-8000-0000000002c1'::uuid, 1, 4::numeric, (date_trunc('week', current_date) - interval '6 days')::date, '1b000000-0000-4000-8000-0000000004d2'::uuid),
               ('2a000000-0000-4000-8000-0000000002c2'::uuid, 2, 5::numeric, (date_trunc('week', current_date) - interval '5 days')::date, '1b000000-0000-4000-8000-0000000004d2'::uuid),
               ('2a000000-0000-4000-8000-0000000002c3'::uuid, 3, 6::numeric, (date_trunc('week', current_date) - interval '4 days')::date, '1b000000-0000-4000-8000-0000000004d1'::uuid),
               ('2a000000-0000-4000-8000-0000000002c4'::uuid, 1, 3::numeric, date_trunc('week', current_date)::date,                     '1b000000-0000-4000-8000-0000000004d2'::uuid),
               ('2a000000-0000-4000-8000-0000000002c5'::uuid, 2, 4::numeric, date_trunc('week', current_date)::date,                     '1b000000-0000-4000-8000-0000000004d1'::uuid))
       AS x(id, n, cantidad, dia, damage_id)
  JOIN e2_materiales m ON m.n = x.n
  JOIN public.repair_damages d ON d.id = x.damage_id
ON CONFLICT (id) DO NOTHING;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.team_material_movement_items WHERE movement_id = '2a000000-0000-4000-8000-0000000003a1') = 3,
         'etapa 2: la entrega adicional no tiene sus 3 renglones';
  ASSERT (SELECT kind FROM public.team_material_movements WHERE id = '2a000000-0000-4000-8000-0000000003a1') = 'adicional',
         'etapa 2: la entrega del seed no quedó como adicional';
  ASSERT (SELECT count(*) FROM public.team_material_movements
           WHERE to_team_id = 'd0d00000-0000-4000-8000-000000000001' AND kind = 'asignacion') <= 1,
         'etapa 2: el equipo demo tiene más de una asignacion';
  ASSERT (SELECT count(*) FROM public.repair_material_consumptions WHERE id::text LIKE '2a000000-0000-4000-8000-0000000002c_'
             AND source = 'app' AND NOT voided) = 5,
         'etapa 2: faltan los 5 consumos de campo';
  ASSERT (SELECT count(DISTINCT (recorded_at AT TIME ZONE 'America/Mexico_City')::date - extract(isodow FROM recorded_at AT TIME ZONE 'America/Mexico_City')::int)
            FROM public.repair_material_consumptions WHERE id::text LIKE '2a000000-0000-4000-8000-0000000002c_') = 2,
         'etapa 2: los consumos no caen en 2 semanas distintas (actual y anterior)';
  ASSERT (SELECT sum(rc.quantity) FROM public.repair_material_consumptions rc
           WHERE rc.id::text LIKE '2a000000-0000-4000-8000-0000000002c_' AND rc.material_id = (SELECT id FROM e2_materiales WHERE n = 2))
       > (SELECT quantity FROM public.team_material_movement_items
           WHERE movement_id = '2a000000-0000-4000-8000-0000000003a1' AND material_id = (SELECT id FROM e2_materiales WHERE n = 2)),
         'etapa 2: el material 2 no excede lo asignado';
END $$;

COMMIT;
