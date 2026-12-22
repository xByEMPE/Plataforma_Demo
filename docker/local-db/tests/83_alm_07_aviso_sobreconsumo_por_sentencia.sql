-- Pruebas de supabase/proposals/alm_07_aviso_sobreconsumo_por_sentencia.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/alm_07_aviso_sobreconsumo_por_sentencia.sql; sed '' docker/local-db/tests/83_alm_07_aviso_sobreconsumo_por_sentencia.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/83_alm_07_aviso_sobreconsumo_por_sentencia.sql
-- Proyecto PE-0001-26 (f0f00000-…-000000000001), su equipo demo d0d00000-…-000000000001 y su técnico 00000000-…-0000000000a1;
-- daño del seed 1b000000-…-0000000004d2 (turbina de PE-0001-26). Destinatarios del aviso: usuarios con rol almacen + el usuario
-- del planner del proyecto.
-- Datos propios (ids 83830000-…): tres materiales nuevos con unidad (saldo 0 en el equipo) y una asignación como postgres:
-- material 1 = 5, material 2 = 2, material 3 = 1. Se ejecuta como postgres (el trigger es SECURITY DEFINER; la RLS no cambia nada).
--   T1 un INSERT de 2 renglones del material 1 (3 + 4 = 7 contra 5) cruza el cero: exactamente 1 aviso por destinatario.
--   T2 un INSERT posterior con el saldo ya negativo: 0 avisos nuevos.
--   T3 un INSERT de 1 renglón del material 2 (3 contra 2) cruza el cero: 1 aviso por destinatario.
--   T4 un renglón anulado no cuenta (material 3, 9 anulado + 1 vigente = saldo 0): 0 avisos.
--   T5 el trigger es por sentencia con la tabla de transición new_rows, y la función no la ejecuta authenticated.

BEGIN;

SELECT set_config('t.p1', 'f0f00000-0000-4000-8000-000000000001', true),
       set_config('t.equipo', 'd0d00000-0000-4000-8000-000000000001', true),
       set_config('t.tec', '00000000-0000-4000-8000-0000000000a1', true),
       set_config('t.dano', '1b000000-0000-4000-8000-0000000004d2', true),
       set_config('t.mv', '83830000-0000-4000-8000-0000000003a1', true),
       set_config('t.m1', '83830000-0000-4000-8000-0000000000e1', true),
       set_config('t.m2', '83830000-0000-4000-8000-0000000000e2', true),
       set_config('t.m3', '83830000-0000-4000-8000-0000000000e3', true);
SELECT set_config('t.turbina', (SELECT turbine_id::text FROM public.repair_damages WHERE id = current_setting('t.dano')::uuid), true),
       set_config('t.equipo_nombre', (SELECT name FROM public.project_teams WHERE id = current_setting('t.equipo')::uuid), true),
       set_config('t.destinatarios', (SELECT count(*)::text FROM (
                    SELECT ur.user_id FROM public.user_roles ur WHERE ur.role_key = 'almacen'
                    UNION SELECT c.user_id FROM public.projects_backoffice p JOIN public.collaborators c ON c.id = p.planner_id
                     WHERE p.id = current_setting('t.p1')::uuid) u WHERE u.user_id IS NOT NULL), true);

DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.project_technicians WHERE project_id = current_setting('t.p1')::uuid
                    AND collaborator_id = current_setting('t.tec')::uuid AND team_id = current_setting('t.equipo')::uuid),
         'datos: el técnico 00000000-…-0000000000a1 no está en el equipo d0d00000-…-000000000001 de PE-0001-26';
  ASSERT coalesce(current_setting('t.turbina'), '') <> '', 'datos: falta el daño del seed 1b000000-…-0000000004d2';
  ASSERT current_setting('t.destinatarios')::int >= 2,
         'datos: PE-0001-26 necesita al menos un usuario almacen y un planner con usuario (seed ficticio)';
END $$;

-- Datos propios ---------------------------------------------------------------------------------------------------------------
INSERT INTO public.materials (id, category, name, code, unit)
SELECT x.id, m.category, x.nombre, x.codigo, 'kg'
  FROM (VALUES (current_setting('t.m1')::uuid, 'Material 1 (prueba 83)', 'PRB-PRU-83001'),
               (current_setting('t.m2')::uuid, 'Material 2 (prueba 83)', 'PRB-PRU-83002'),
               (current_setting('t.m3')::uuid, 'Material 3 (prueba 83)', 'PRB-PRU-83003')) AS x(id, nombre, codigo),
       (SELECT category FROM public.materials WHERE unit IS NOT NULL ORDER BY code, id LIMIT 1) m;
INSERT INTO public.team_material_movements (id, kind, to_team_id, received_by_collaborator_id, moved_on, recorded_by)
VALUES (current_setting('t.mv')::uuid, 'adicional', current_setting('t.equipo')::uuid, current_setting('t.tec')::uuid, current_date,
        (SELECT id FROM auth.users WHERE email = 'almacen@vindgroup.test'));
INSERT INTO public.team_material_movement_items (movement_id, line_no, material_id, quantity)
VALUES (current_setting('t.mv')::uuid, 1, current_setting('t.m1')::uuid, 5),
       (current_setting('t.mv')::uuid, 2, current_setting('t.m2')::uuid, 2),
       (current_setting('t.mv')::uuid, 3, current_setting('t.m3')::uuid, 1);

CREATE TEMP TABLE t83_avisos (prueba text, codigo text, cuantos bigint, por_destinatario bigint) ON COMMIT DROP;
CREATE FUNCTION pg_temp.avisos(p_codigo text) RETURNS TABLE (cuantos bigint, por_destinatario bigint) LANGUAGE sql AS $$
  SELECT count(*), coalesce(max(n), 0) FROM (
    SELECT user_id, count(*) AS n FROM public.notifications
     WHERE title = 'Consumo mayor al saldo del equipo' AND body LIKE p_codigo || ':%'
     GROUP BY user_id) x;
$$;
-- cuantos = destinatarios distintos con aviso de ese material; por_destinatario = máximo de avisos de un mismo destinatario.

-- T1 dos renglones en una sentencia cruzan el cero: un aviso por destinatario -----------------------------------------------------
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by, recorded_at)
VALUES ('83830000-0000-4000-8000-0000000000c1', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
        current_setting('t.dano')::uuid, current_setting('t.m1')::uuid, 3, 'kg', current_setting('t.tec')::uuid, now()),
       ('83830000-0000-4000-8000-0000000000c2', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
        current_setting('t.dano')::uuid, current_setting('t.m1')::uuid, 4, 'kg', current_setting('t.tec')::uuid, now());
DO $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM pg_temp.avisos('PRB-PRU-83001');
  ASSERT a.cuantos = current_setting('t.destinatarios')::int AND a.por_destinatario = 1,
         format('T1 un INSERT de 2 renglones que cruza el cero dio %s destinatarios con hasta %s avisos cada uno (se esperaba %s con 1)',
                a.cuantos, a.por_destinatario, current_setting('t.destinatarios'));
  ASSERT (SELECT count(*) FROM public.notifications WHERE title = 'Consumo mayor al saldo del equipo'
            AND body = format('PRB-PRU-83001: saldo -2 en %s (PE-0001-26)', current_setting('t.equipo_nombre')))
       = current_setting('t.destinatarios')::int,
         'T1 el cuerpo del aviso no es «PRB-PRU-83001: saldo -2 en <equipo> (PE-0001-26)»';
END $$;

-- T2 ya negativo: otro consumo no vuelve a avisar ---------------------------------------------------------------------------------
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by, recorded_at)
VALUES ('83830000-0000-4000-8000-0000000000c3', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
        current_setting('t.dano')::uuid, current_setting('t.m1')::uuid, 1, 'kg', current_setting('t.tec')::uuid, now());
DO $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM pg_temp.avisos('PRB-PRU-83001');
  ASSERT a.cuantos = current_setting('t.destinatarios')::int AND a.por_destinatario = 1,
         format('T2 con el saldo ya negativo hubo avisos nuevos (hasta %s por destinatario)', a.por_destinatario);
END $$;

-- T3 un renglón que cruza el cero: un aviso por destinatario --------------------------------------------------------------------
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by, recorded_at)
VALUES ('83830000-0000-4000-8000-0000000000c4', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
        current_setting('t.dano')::uuid, current_setting('t.m2')::uuid, 3, 'kg', current_setting('t.tec')::uuid, now());
DO $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM pg_temp.avisos('PRB-PRU-83002');
  ASSERT a.cuantos = current_setting('t.destinatarios')::int AND a.por_destinatario = 1,
         format('T3 un renglón que cruza el cero dio %s destinatarios con hasta %s avisos (se esperaba %s con 1)',
                a.cuantos, a.por_destinatario, current_setting('t.destinatarios'));
  ASSERT EXISTS (SELECT 1 FROM public.notifications WHERE title = 'Consumo mayor al saldo del equipo'
                    AND body = format('PRB-PRU-83002: saldo -1 en %s (PE-0001-26)', current_setting('t.equipo_nombre'))),
         'T3 el cuerpo del aviso no es «PRB-PRU-83002: saldo -1 en <equipo> (PE-0001-26)»';
END $$;

-- T4 un renglón anulado no cuenta para el saldo ni para el aviso ------------------------------------------------------------------
INSERT INTO public.repair_material_consumptions (id, project_id, turbine_id, damage_id, material_id, quantity, unit, recorded_by, recorded_at,
                                                 voided, voided_at)
VALUES ('83830000-0000-4000-8000-0000000000c5', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
        current_setting('t.dano')::uuid, current_setting('t.m3')::uuid, 9, 'kg', current_setting('t.tec')::uuid, now(), true, now()),
       ('83830000-0000-4000-8000-0000000000c6', current_setting('t.p1')::uuid, current_setting('t.turbina')::uuid,
        current_setting('t.dano')::uuid, current_setting('t.m3')::uuid, 1, 'kg', current_setting('t.tec')::uuid, now(), false, NULL);
DO $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM pg_temp.avisos('PRB-PRU-83003');
  ASSERT a.cuantos = 0, format('T4 un consumo anulado provocó %s avisos', a.cuantos);
END $$;

-- T5 forma del trigger y privilegios ------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.repair_material_consumptions'::regclass
            AND tgname = 'repair_material_consumptions_overuse') = 1,
         'T5 falta el trigger repair_material_consumptions_overuse';
  ASSERT (SELECT (tgtype & 1) = 0 AND tgnewtable = 'new_rows' FROM pg_trigger
           WHERE tgrelid = 'public.repair_material_consumptions'::regclass AND tgname = 'repair_material_consumptions_overuse'),
         'T5 repair_material_consumptions_overuse no es FOR EACH STATEMENT con REFERENCING NEW TABLE AS new_rows';
  ASSERT NOT has_function_privilege('authenticated', 'private.notify_material_overuse()', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'private.notify_material_overuse()', 'EXECUTE'),
         'T5 authenticated o anon pueden ejecutar private.notify_material_overuse()';
END $$;

ROLLBACK;
