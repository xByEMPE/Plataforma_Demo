-- Pruebas de supabase/proposals/alm_06_vista_consumo_de_campo.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/alm_06_vista_consumo_de_campo.sql; sed '' docker/local-db/tests/82_alm_06_vista_consumo_de_campo.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/82_alm_06_vista_consumo_de_campo.sql
-- Cuentas del seed ficticio: almacen@vindgroup.test (rol almacen, warehouse:read) y client@vindgroup.test (rol client).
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
INSERT INTO public.repair_damages (id, project_id, wind_farm_id, turbine_id, blade_id, blade_position, damage_type_id, status, repair_number)
VALUES (current_setting('t.dano')::uuid, current_setting('t.p1')::uuid, nullif(current_setting('t.farm_dano'), '')::uuid,
        current_setting('t.turbina')::uuid, current_setting('t.pala')::uuid, 'A', current_setting('t.tipo')::uuid, 'en_proceso',
        'INF-82-001');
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
  ASSERT coalesce((SELECT value FROM public.business_parameters WHERE code = 'inventory_overdraw_blocked'), 0) = 0,
         'T6 business_parameters.inventory_overdraw_blocked no es 0';
END $$;

ROLLBACK;
