-- Pruebas de supabase/proposals/alm_06_vista_consumo_de_campo.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/alm_06_vista_consumo_de_campo.sql; sed '' docker/local-db/tests/82_alm_06_vista_consumo_de_campo.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/82_alm_06_vista_consumo_de_campo.sql
-- Cuentas del seed ficticio: almacen@vindgroup.test (rol almacen, warehouse:read/write), planner_palas@vindgroup.test (solo
-- warehouse:read) y client@vindgroup.test (rol client). T7–T10 prueban public.assign_team_material (entrega atómica).
-- Proyecto PE-0001-26 (f0f00000-…-000000000001), equipo d0d00000-…-000000000001 y su técnico 00000000-…-0000000000a1.
-- Lo esperado (nombres de equipo, parque, turbina, tipo de daño, grupo) se calcula aparte, como postgres (sin RLS).
-- Datos propios (ids 82820000-…): un daño en_proceso con N° de informe en PE-0001-26 (turbina y pala del daño del seed
-- 1b000000-…-0000000004d2); un técnico en PE-0001-26 sin equipo; seis consumos: uno normal hoy, uno anulado, uno el
-- 31-dic-2026 23:30 y otro el 02-ene-2027 10:00 (semana ISO 53 de 2026), uno el 22-dic-2026 23:30 hora de México
-- (05:30 UTC del 23) y uno del técnico sin equipo.

BEGIN;

SELECT set_config('t.alm', (SELECT id::text FROM auth.users WHERE email = 'almacen@vindgroup.test'), true),
       set_config('t.cliente', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true),
       set_config('t.p1', 'f0f00000-0000-4000-8000-000000000001', true),
       set_config('t.equipo', 'd0d00000-0000-4000-8000-000000000001', true),
       set_config('t.tec', '00000000-0000-4000-8000-0000000000a1', true),
       set_config('t.tec_sin', '82820000-0000-4000-8000-0000000000a3', true),
       set_config('t.dano_seed', '1b000000-0000-4000-8000-0000000004d2', true),
       set_config('t.dano', '82820000-0000-4000-8000-0000000000d1', true),
       set_config('t.c_hoy', '82820000-0000-4000-8000-0000000000c1', true),
       set_config('t.c_anulado', '82820000-0000-4000-8000-0000000000c2', true),
       set_config('t.c_31dic', '82820000-0000-4000-8000-0000000000c3', true),
       set_config('t.c_02ene', '82820000-0000-4000-8000-0000000000c4', true),
       set_config('t.c_22dic', '82820000-0000-4000-8000-0000000000c5', true),
       set_config('t.c_sin', '82820000-0000-4000-8000-0000000000c6', true);
SELECT set_config('t.turbina', (SELECT turbine_id::text FROM public.repair_damages WHERE id = current_setting('t.dano_seed')::uuid), true),
       set_config('t.pala', (SELECT blade_id::text FROM public.repair_damages WHERE id = current_setting('t.dano_seed')::uuid), true),
       set_config('t.farm_dano', (SELECT wind_farm_id::text FROM public.repair_damages WHERE id = current_setting('t.dano_seed')::uuid), true),
       set_config('t.tipo', (SELECT id::text FROM public.repair_damage_types ORDER BY name, id LIMIT 1), true),
       set_config('t.material', (SELECT id::text FROM public.materials WHERE group_code IS NOT NULL ORDER BY code, id LIMIT 1), true);

DO $$ BEGIN
  ASSERT current_setting('t.alm') <> '', 'datos: falta la cuenta almacen@vindgroup.test (seed ficticio)';
  ASSERT current_setting('t.cliente') <> '', 'datos: falta la cuenta client@vindgroup.test (seed ficticio)';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = current_setting('t.alm')::uuid AND role_key = 'almacen'),
         'datos: almacen@vindgroup.test no tiene el rol almacen';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = current_setting('t.cliente')::uuid AND role_key = 'client'),
         'datos: client@vindgroup.test no tiene el rol client';
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians WHERE project_id = current_setting('t.p1')::uuid
                    AND collaborator_id = current_setting('t.tec')::uuid AND team_id = current_setting('t.equipo')::uuid AND is_active),
         'datos: el técnico 00000000-…-0000000000a1 no está activo en el equipo d0d00000-…-000000000001 de PE-0001-26';
  ASSERT current_setting('t.turbina') <> '' AND current_setting('t.pala') <> '',
         'datos: falta el daño del seed 1b000000-…-0000000004d2 (turbina y pala de PE-0001-26)';
  ASSERT current_setting('t.tipo') <> '' AND current_setting('t.material') <> '',
         'datos: faltan tipos de daño o materiales con grupo';
END $$;

-- Datos propios ---------------------------------------------------------------------------------------------------------------
-- todo daño de la prueba lleva equipo (el primero del proyecto)
INSERT INTO public.repair_damages (id, project_id, wind_farm_id, turbine_id, blade_id, blade_position, damage_type_id, status, repair_number,
                                   team_id)
VALUES (current_setting('t.dano')::uuid, current_setting('t.p1')::uuid, nullif(current_setting('t.farm_dano'), '')::uuid,
        current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid, 'A', current_setting('t.tipo')::uuid, 'en_proceso',
        'INF-82-001', (SELECT t.id FROM public.project_teams t WHERE t.project_id = current_setting('t.p1')::uuid ORDER BY t.id LIMIT 1));
INSERT INTO public.collaborators (id, first_name, last_name) VALUES (current_setting('t.tec_sin')::uuid, 'Técnico', 'Sin Equipo (prueba 82)');
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id)
VALUES (current_setting('t.p1')::uuid, current_setting('t.tec_sin')::uuid, NULL);
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, lot_serial, comment,
                                                 recorded_by, recorded_at, voided, voided_at)
SELECT x.id, current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid, current_setting('t.dano')::uuid,
       current_setting('t.material')::uuid, x.cantidad, 'pza', x.lote, x.comentario, x.quien, x.cuando, x.anulado,
       CASE WHEN x.anulado THEN now() END
  FROM (VALUES (current_setting('t.c_hoy')::uuid,     2.5, 'L-82',  'prueba 82 hoy',     current_setting('t.tec')::uuid,     now(), false),
               (current_setting('t.c_anulado')::uuid, 9,   NULL,    'prueba 82 anulado', current_setting('t.tec')::uuid,     now(), true),
               (current_setting('t.c_31dic')::uuid,   1,   NULL,    'prueba 82 31-dic',  current_setting('t.tec')::uuid,
                '2026-12-31 23:30-06'::timestamptz, false),
               (current_setting('t.c_02ene')::uuid,   1,   NULL,    'prueba 82 02-ene',  current_setting('t.tec')::uuid,
                '2027-01-02 10:00-06'::timestamptz, false),
               (current_setting('t.c_22dic')::uuid,   1,   NULL,    'prueba 82 22-dic',  current_setting('t.tec')::uuid,
                '2026-12-22 23:30-06'::timestamptz, false),
               (current_setting('t.c_sin')::uuid,     3,   NULL,    'prueba 82 sin eq.', current_setting('t.tec_sin')::uuid, now(), false))
       AS x(id, cantidad, lote, comentario, quien, cuando, anulado);

-- Esperados, como postgres --------------------------------------------------------------------------------------------------------
SELECT set_config('t.equipo_nombre', (SELECT name FROM public.project_teams WHERE id = current_setting('t.equipo')::uuid), true),
       set_config('t.tec_nombre', (SELECT full_name FROM public.collaborators WHERE id = current_setting('t.tec')::uuid), true),
       set_config('t.parque', (SELECT wf.name FROM public.projects_backoffice p JOIN public.wind_farms wf ON wf.id = p.wind_farm_id
                                WHERE p.id = current_setting('t.p1')::uuid), true),
       set_config('t.turbina_nombre', (SELECT name FROM public.wind_turbines WHERE id = current_setting('t.turbina')::uuid), true),
       set_config('t.tipo_nombre', (SELECT name FROM public.repair_damage_types WHERE id = current_setting('t.tipo')::uuid), true),
       set_config('t.mat_codigo', (SELECT code FROM public.materials WHERE id = current_setting('t.material')::uuid), true),
       set_config('t.mat_nombre', (SELECT name FROM public.materials WHERE id = current_setting('t.material')::uuid), true),
       set_config('t.grupo', (SELECT g.name FROM public.materials m JOIN public.material_groups g ON g.code = m.group_code
                               WHERE m.id = current_setting('t.material')::uuid), true),
       set_config('t.hoy_local', (now() AT TIME ZONE 'America/Mexico_City')::date::text, true);

DO $$ BEGIN
  ASSERT current_setting('t.equipo_nombre') <> '' AND current_setting('t.tec_nombre') <> '' AND current_setting('t.parque') <> ''
     AND current_setting('t.turbina_nombre') <> '' AND current_setting('t.tipo_nombre') <> '' AND current_setting('t.grupo') <> '',
         'datos: falta algún nombre esperado (equipo, técnico, parque de PE-0001-26, turbina, tipo de daño o grupo del material)';
  ASSERT (SELECT count(*) FROM public.repair_material_consumptions WHERE damage_id = current_setting('t.dano')::uuid) = 6,
         'datos: no se crearon los seis consumos de la prueba';
END $$;

-- T1 columnas exactas, security_invoker, solo SELECT para authenticated -------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT array_agg(column_name::text ORDER BY ordinal_position) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'repair_material_consumption_v')
       = ARRAY['id', 'recorded_on', 'iso_year', 'iso_week', 'project_id', 'project_code', 'project_name', 'team_id', 'team_name',
               'repairer', 'wind_farm', 'turbine', 'damage_id', 'report_no', 'damage_type', 'material_id', 'material_code',
               'material_name', 'blade_category', 'unit', 'quantity', 'lot_serial', 'comment'],
         'T1 las columnas de repair_material_consumption_v no son las acordadas';
  ASSERT (SELECT array_agg(data_type::text ORDER BY ordinal_position) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'repair_material_consumption_v'
             AND column_name IN ('recorded_on', 'iso_year', 'iso_week'))
       = ARRAY['date', 'integer', 'integer'],
         'T1 recorded_on no es date o iso_year/iso_week no son integer';
  ASSERT (SELECT 'security_invoker=true' = ANY (c.reloptions) FROM pg_class c
           WHERE c.oid = 'public.repair_material_consumption_v'::regclass),
         'T1 repair_material_consumption_v no es security_invoker';
  ASSERT has_table_privilege('authenticated', 'public.repair_material_consumption_v', 'SELECT'),
         'T1 authenticated no lee repair_material_consumption_v';
  ASSERT NOT has_table_privilege('authenticated', 'public.repair_material_consumption_v', 'INSERT')
     AND NOT has_table_privilege('authenticated', 'public.repair_material_consumption_v', 'UPDATE')
     AND NOT has_table_privilege('authenticated', 'public.repair_material_consumption_v', 'DELETE'),
         'T1 authenticated puede escribir en repair_material_consumption_v';
  ASSERT NOT has_table_privilege('anon', 'public.repair_material_consumption_v', 'SELECT'), 'T1 anon lee repair_material_consumption_v';
  -- Sin anulados, también como postgres
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_material_consumption_v v JOIN public.repair_material_consumptions rc ON rc.id = v.id
                      WHERE rc.voided),
         'T1 la vista da consumos anulados';
END $$;

SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.alm'), 'email', 'almacen@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

-- T2 Almacén ve los consumos de la prueba menos el anulado, con equipo, N° de informe y tipo de daño -----------------------------
DO $$
DECLARE visto uuid[];
BEGIN
  SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO visto FROM public.repair_material_consumption_v
   WHERE damage_id = current_setting('t.dano')::uuid;
  ASSERT visto = ARRAY[current_setting('t.c_hoy')::uuid, current_setting('t.c_31dic')::uuid, current_setting('t.c_02ene')::uuid,
                       current_setting('t.c_22dic')::uuid, current_setting('t.c_sin')::uuid],
         format('T2 Almacén ve %s consumos de la prueba y deberían ser 5 (sin el anulado)', cardinality(visto));
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_material_consumption_v WHERE id = current_setting('t.c_anulado')::uuid),
         'T2 Almacén ve el consumo anulado';
  ASSERT EXISTS (SELECT 1 FROM public.repair_material_consumption_v
                  WHERE id = current_setting('t.c_hoy')::uuid
                    AND recorded_on = current_setting('t.hoy_local')::date
                    AND project_id = current_setting('t.p1')::uuid AND project_code = 'PE-0001-26' AND project_name IS NOT NULL
                    AND team_id = current_setting('t.equipo')::uuid AND team_name = current_setting('t.equipo_nombre')
                    AND repairer = current_setting('t.tec_nombre') AND wind_farm = current_setting('t.parque')
                    AND turbine = current_setting('t.turbina_nombre') AND damage_id = current_setting('t.dano')::uuid
                    AND report_no = 'INF-82-001' AND damage_type = current_setting('t.tipo_nombre')
                    AND material_id = current_setting('t.material')::uuid AND material_code = current_setting('t.mat_codigo')
                    AND material_name = current_setting('t.mat_nombre') AND blade_category = current_setting('t.grupo')
                    AND unit = 'pza' AND quantity = 2.5 AND lot_serial = 'L-82' AND comment = 'prueba 82 hoy'),
         'T2 el consumo de hoy sale incompleto o con datos distintos (equipo, informe, tipo de daño, parque, turbina, material)';
END $$;

-- T3 semana ISO y fecha local de México ---------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.repair_material_consumption_v
                  WHERE id = current_setting('t.c_31dic')::uuid AND recorded_on = '2026-12-31' AND iso_year = 2026 AND iso_week = 53),
         'T3 el consumo del 31-dic-2026 no sale en 2026-12-31, semana 53 de 2026';
  ASSERT EXISTS (SELECT 1 FROM public.repair_material_consumption_v
                  WHERE id = current_setting('t.c_02ene')::uuid AND recorded_on = '2027-01-02' AND iso_year = 2026 AND iso_week = 53),
         'T3 el consumo del 02-ene-2027 no sale en 2027-01-02, semana 53 de 2026 (ISO)';
  ASSERT EXISTS (SELECT 1 FROM public.repair_material_consumption_v
                  WHERE id = current_setting('t.c_22dic')::uuid AND recorded_on = '2026-12-22' AND iso_year = 2026 AND iso_week = 52),
         'T3 el consumo del 22-dic-2026 23:30 (México) no sale en 2026-12-22 (fecha local, no la UTC del 23)';
END $$;

-- T4 técnico sin equipo en el proyecto -> «Sin equipo» ----------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.repair_material_consumption_v
                  WHERE id = current_setting('t.c_sin')::uuid AND team_id IS NULL AND team_name = 'Sin equipo'
                    AND repairer = 'Técnico Sin Equipo (prueba 82)' AND quantity = 3),
         'T4 el consumo del técnico sin equipo no sale con team_name = «Sin equipo»';
END $$;
RESET ROLE;

-- T5 el cliente no ve consumos de campo (per_11 le quita repair_material_consumptions) ni etiquetas de daños ----------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.repair_material_consumption_v) = 0,
         format('T5 el cliente lee %s filas de repair_material_consumption_v', (SELECT count(*) FROM public.repair_material_consumption_v));
  ASSERT NOT EXISTS (SELECT 1 FROM private.consumption_damage_label(current_setting('t.dano')::uuid)),
         'T5 el cliente obtiene el N° de informe y el tipo de un daño con private.consumption_damage_label';
END $$;
RESET ROLE;

-- T6 las existencias viven en ODOO: no se bloquean entregas sin existencia ----------------------------------------------------------
DO $$ BEGIN
  -- Sin el renglón el guarda de alm_02 lo toma como 1 (bloquear): tiene que existir y valer 0.
  ASSERT (SELECT value FROM public.business_parameters WHERE code = 'inventory_overdraw_blocked') IS NOT DISTINCT FROM 0,
         'T6 business_parameters.inventory_overdraw_blocked no existe o no es 0';
END $$;

-- T7–T10 public.assign_team_material: entrega atómica -----------------------------------------------------------------------------
-- Equipo propio 82820000-…-0000000000f1 en PE-0004-26 (f0f00000-…-000000000004), sin movimientos aunque Almacén ya haya entregado a
-- los equipos del seed desde la app, y su técnico propio activo 82820000-…-0000000000a4; dos materiales activos con unidad que no se
-- controlan por pieza (sin equipment); un material propio sin unidad (82820000-…-0000000000e1).
SELECT set_config('t.planner', (SELECT id::text FROM auth.users WHERE email = 'planner_palas@vindgroup.test'), true),
       set_config('t.p4', 'f0f00000-0000-4000-8000-000000000004', true),
       set_config('t.equipo2', '82820000-0000-4000-8000-0000000000f1', true),
       set_config('t.tec2', '82820000-0000-4000-8000-0000000000a4', true),
       set_config('t.m_sin', '82820000-0000-4000-8000-0000000000e1', true);
INSERT INTO public.project_teams (id, project_id, name, sort_order)
VALUES (current_setting('t.equipo2')::uuid, current_setting('t.p4')::uuid, 'Equipo prueba 82', 99);
INSERT INTO public.collaborators (id, first_name, last_name) VALUES (current_setting('t.tec2')::uuid, 'Técnico', 'Equipo (prueba 82)');
INSERT INTO public.project_technicians (project_id, collaborator_id, team_id)
VALUES (current_setting('t.p4')::uuid, current_setting('t.tec2')::uuid, current_setting('t.equipo2')::uuid);
SELECT set_config('t.m1', (SELECT id::text FROM public.materials m WHERE m.is_active AND m.unit IS NOT NULL
                             AND NOT EXISTS (SELECT 1 FROM public.equipment e WHERE e.material_id = m.id) ORDER BY code, id LIMIT 1), true),
       set_config('t.m2', (SELECT id::text FROM public.materials m WHERE m.is_active AND m.unit IS NOT NULL
                             AND NOT EXISTS (SELECT 1 FROM public.equipment e WHERE e.material_id = m.id) ORDER BY code, id OFFSET 1 LIMIT 1), true);
INSERT INTO public.materials (id, category, name, code, unit)
SELECT current_setting('t.m_sin')::uuid, m.category, 'Material sin unidad (prueba 82)', 'PRB-SIN-82820', NULL
  FROM public.materials m WHERE m.id = current_setting('t.m1')::uuid;

DO $$ BEGIN
  ASSERT current_setting('t.planner') <> '', 'datos: falta la cuenta planner_palas@vindgroup.test (seed ficticio)';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_key = ur.role_key
                      WHERE ur.user_id = current_setting('t.planner')::uuid AND rp.module_code = 'warehouse' AND rp.action = 'write'),
         'datos: planner_palas@vindgroup.test tiene warehouse:write';
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians WHERE team_id = current_setting('t.equipo2')::uuid
                    AND collaborator_id = current_setting('t.tec2')::uuid AND is_active),
         'datos: el técnico 82820000-…-0000000000a4 no está activo en el equipo 82820000-…-0000000000f1';
  ASSERT NOT EXISTS (SELECT 1 FROM public.team_material_movements WHERE to_team_id = current_setting('t.equipo2')::uuid),
         'datos: el equipo 82820000-…-0000000000f1 ya tiene movimientos';
  ASSERT coalesce(current_setting('t.m1'), '') <> '' AND coalesce(current_setting('t.m2'), '') <> '',
         'datos: faltan dos materiales activos con unidad y sin control por pieza';
  ASSERT has_function_privilege('authenticated', 'public.assign_team_material(uuid, uuid, date, jsonb)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.assign_team_material(uuid, uuid, date, jsonb)', 'EXECUTE')
     AND NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.assign_team_material(uuid, uuid, date, jsonb)'::regprocedure),
         'T7 assign_team_material no es SECURITY INVOKER o la ejecuta alguien más que authenticated';
END $$;

SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.alm'), 'email', 'almacen@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

-- T7 Almacén: la primera entrega es 'asignacion' con sus renglones 1..n; la segunda, 'adicional' ----------------------------------
DO $$
DECLARE v1 uuid; v2 uuid;
BEGIN
  v1 := public.assign_team_material(current_setting('t.equipo2')::uuid, current_setting('t.tec2')::uuid, current_date,
          jsonb_build_array(jsonb_build_object('material_id', current_setting('t.m1'), 'quantity', 5),
                            jsonb_build_object('material_id', current_setting('t.m2'), 'quantity', 2.5)));
  ASSERT EXISTS (SELECT 1 FROM public.team_material_movements
                  WHERE id = v1 AND kind = 'asignacion' AND to_team_id = current_setting('t.equipo2')::uuid AND from_team_id IS NULL
                    AND received_by_collaborator_id = current_setting('t.tec2')::uuid AND moved_on = current_date
                    AND recorded_by = current_setting('t.alm')::uuid),
         'T7 la primera entrega no quedó como asignacion del equipo, con quien recibe y recorded_by = Almacén';
  ASSERT (SELECT array_agg(array[line_no::text, material_id::text, quantity::text] ORDER BY line_no)
            FROM public.team_material_movement_items WHERE movement_id = v1)
       = ARRAY[ARRAY['1', current_setting('t.m1'), '5'], ARRAY['2', current_setting('t.m2'), '2.5']],
         'T7 los renglones de la asignación no son 1 y 2 con sus materiales y cantidades';

  v2 := public.assign_team_material(current_setting('t.equipo2')::uuid, current_setting('t.tec2')::uuid, current_date,
          jsonb_build_array(jsonb_build_object('material_id', current_setting('t.m1'), 'quantity', 1)));
  ASSERT (SELECT kind FROM public.team_material_movements WHERE id = v2) = 'adicional',
         'T7 la segunda entrega al mismo equipo no quedó como adicional';
  ASSERT (SELECT count(*) FROM public.team_material_movement_items WHERE movement_id = v2) = 1,
         'T7 la entrega adicional no tiene su renglón';
END $$;

-- T8 renglones inválidos: error claro y NINGÚN encabezado nuevo (todo en una transacción) ------------------------------------------
DO $$
DECLARE
  antes bigint := (SELECT count(*) FROM public.team_material_movements);
  caso record;
  msg text;
BEGIN
  FOR caso IN
    SELECT * FROM (VALUES
      ('vacío',        '[]'::jsonb, 'La asignación necesita al menos un material'),
      ('cantidad 0',   jsonb_build_array(jsonb_build_object('material_id', current_setting('t.m1'), 'quantity', 0)),
                       'Cada material necesita una cantidad mayor a 0'),
      -- 'NaN'::numeric es mayor que cualquier número: sin esta regla pasaría el «> 0» y el CHECK de la tabla.
      ('cantidad NaN', jsonb_build_array(jsonb_build_object('material_id', current_setting('t.m1'), 'quantity', 'NaN')),
                       'Cada material necesita una cantidad mayor a 0'),
      ('repetido',     jsonb_build_array(jsonb_build_object('material_id', current_setting('t.m1'), 'quantity', 1),
                                         jsonb_build_object('material_id', current_setting('t.m1'), 'quantity', 2)),
                       'Un material no se repite en la misma asignación'),
      ('sin unidad',   jsonb_build_array(jsonb_build_object('material_id', current_setting('t.m1'), 'quantity', 1),
                                         jsonb_build_object('material_id', current_setting('t.m_sin'), 'quantity', 1)),
                       'Un material sin unidad de control no se entrega (RN-ALM-02)')
    ) AS x(nombre, items, esperado)
  LOOP
    msg := NULL;
    BEGIN
      PERFORM public.assign_team_material(current_setting('t.equipo2')::uuid, current_setting('t.tec2')::uuid, current_date, caso.items);
    EXCEPTION WHEN OTHERS THEN msg := SQLERRM;
    END;
    ASSERT msg = caso.esperado, format('T8 (%s) se esperaba «%s» y fue «%s»', caso.nombre, caso.esperado, coalesce(msg, 'sin error'));
    ASSERT (SELECT count(*) FROM public.team_material_movements) = antes,
           format('T8 (%s) quedó un encabezado sin renglones', caso.nombre);
  END LOOP;
END $$;
RESET ROLE;

-- T9 sin warehouse:write (planner_palas) no entrega; T10 el cliente tampoco --------------------------------------------------------
DO $$
DECLARE
  cuenta record;
  antes bigint;
  estado text;
BEGIN
  FOR cuenta IN SELECT * FROM (VALUES ('T9', current_setting('t.planner'), 'planner_palas@vindgroup.test'),
                                      ('T10', current_setting('t.cliente'), 'client@vindgroup.test')) AS x(prueba, sub, email)
  LOOP
    antes := (SELECT count(*) FROM public.team_material_movements);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', cuenta.sub, 'email', cuenta.email, 'role', 'authenticated')::text, true);
    estado := NULL;
    BEGIN
      SET LOCAL ROLE authenticated;
      PERFORM public.assign_team_material(current_setting('t.equipo2')::uuid, current_setting('t.tec2')::uuid, current_date,
                jsonb_build_array(jsonb_build_object('material_id', current_setting('t.m1'), 'quantity', 1)));
    EXCEPTION WHEN OTHERS THEN estado := SQLSTATE;
    END;
    RESET ROLE;
    ASSERT estado = '42501', format('%s %s entrega material a un equipo (SQLSTATE %s)', cuenta.prueba, cuenta.email, coalesce(estado, 'sin error'));
    ASSERT (SELECT count(*) FROM public.team_material_movements) = antes, format('%s %s dejó un encabezado', cuenta.prueba, cuenta.email);
  END LOOP;
END $$;

ROLLBACK;
