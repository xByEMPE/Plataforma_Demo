-- Pruebas de supabase/proposals/per_09_plataforma_de_dron.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/per_09_plataforma_de_dron.sql; sed '' docker/local-db/tests/54_per_09_plataforma_de_dron.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin; en Git Bash /tmp/… se convierte en ruta de Windows):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/54_per_09_plataforma_de_dron.sql
-- Cuentas del seed ficticio (las reales de antes se borraron de Docker el 2026-12-22):
--   auxiliar@vindgroup.test cambia de rol (lo asigna TI: dev.local) · repairer@vindgroup.test = técnico ·
--   cliente01@cliente.test = cliente (sin project_access propio en el seed) · lo esperado se calcula como postgres

BEGIN;

SELECT set_config('t.cambia', '839c5623-7541-8448-5b7e-e50b11bba8d3', true),   -- auxiliar@vindgroup.test
       set_config('t.tecnico', '4ba6c96a-ad72-0eb6-f06d-d19dc62c93f6', true),  -- repairer@vindgroup.test
       set_config('t.cliente', 'c11e0000-0000-4000-8000-000000000001', true);  -- cliente01@cliente.test
DO $$ BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = current_setting('t.cambia')::uuid),
         'datos: falta auxiliar@vindgroup.test como personal (seed ficticio)';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = current_setting('t.tecnico')::uuid AND role_key = 'repairer'),
         'datos: falta repairer@vindgroup.test con el rol repairer (seed ficticio)';
  ASSERT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = current_setting('t.cliente')::uuid AND role_key = 'client'),
         'datos: falta cliente01@cliente.test con el rol client (seed ficticio)';
  ASSERT NOT EXISTS (SELECT 1 FROM public.project_access
                      WHERE user_id IN (current_setting('t.cambia')::uuid, current_setting('t.tecnico')::uuid,
                                        current_setting('t.cliente')::uuid)),
         'datos: alguna cuenta de la prueba ya tiene project_access en el seed';
END $$;

-- Datos de prueba: el técnico y el cliente asignados al proyecto P1; la cuenta que cambia de rol al proyecto P2
SELECT set_config('t.p1', (SELECT id::text FROM public.projects ORDER BY id LIMIT 1), true),
       set_config('t.p2', (SELECT id::text FROM public.projects ORDER BY id OFFSET 1 LIMIT 1), true),
       set_config('t.total', (SELECT count(*)::text FROM public.projects), true);
INSERT INTO public.project_access (project_id, user_id) VALUES
  (current_setting('t.p1')::uuid, current_setting('t.tecnico')::uuid),
  (current_setting('t.p1')::uuid, current_setting('t.cliente')::uuid),
  (current_setting('t.p2')::uuid, current_setting('t.cambia')::uuid)
ON CONFLICT DO NOTHING;

CREATE FUNCTION pg_temp.como_rol(p_rol text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000d001","email":"dev.local@vindgroup.test","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.set_user_role_key(current_setting('t.cambia')::uuid, p_rol);
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cambia'), 'email', 'auxiliar@vindgroup.test',
                                                             'role', 'authenticated')::text, true);
END $$;

-- T1 qué ve y qué escribe cada rol (la cuenta que cambia de rol está asignada solo a P2) ---------------------------------------
DO $$
DECLARE r record; vistos bigint; escribe_p1 boolean; escribe_p2 boolean; crea boolean; equipo boolean; pilotos boolean;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    -- rol,          ve todos, escribe en P1 (no asignado), crea proyectos y administra el equipo
    ('direccion',    true,  false, false),   -- solo consulta
    ('supervisor',   true,  true,  true),
    ('coord_palas',  true,  true,  true),
    ('hse',          false, false, false),   -- ya no es «cualquier gerencia»: ve y escribe solo lo asignado
    ('quality',      false, false, false)
  ) AS x(rol, ve_todos, escribe, administra) LOOP
    PERFORM pg_temp.como_rol(r.rol);
    EXECUTE 'SET LOCAL ROLE authenticated';
    SELECT count(*) INTO vistos FROM public.projects;
    escribe_p1 := private.can_write_project(current_setting('t.p1')::uuid);
    escribe_p2 := private.can_write_project(current_setting('t.p2')::uuid);
    crea := true;   -- crear y borrar van juntos (el de prueba no se queda para el siguiente rol)
    BEGIN INSERT INTO public.projects (name) VALUES ('PRUEBA per_09 ' || r.rol);
          DELETE FROM public.projects WHERE name = 'PRUEBA per_09 ' || r.rol;
          ASSERT NOT EXISTS (SELECT 1 FROM public.projects WHERE name = 'PRUEBA per_09 ' || r.rol), 'no se borró';
    EXCEPTION WHEN insufficient_privilege THEN crea := false; END;
    equipo := true;
    BEGIN INSERT INTO public.project_access (project_id, user_id) VALUES (current_setting('t.p2')::uuid, '00000000-0000-4000-8000-00000000d001');
          DELETE FROM public.project_access WHERE project_id = current_setting('t.p2')::uuid AND user_id = '00000000-0000-4000-8000-00000000d001';
    EXCEPTION WHEN insufficient_privilege THEN equipo := false; END;
    pilotos := true;
    BEGIN INSERT INTO public.pilots (name, license) VALUES ('Piloto ' || r.rol, 'LIC-' || r.rol);
    EXCEPTION WHEN insufficient_privilege THEN pilotos := false; END;
    EXECUTE 'RESET ROLE';
    ASSERT (vistos = current_setting('t.total')::bigint) = r.ve_todos,
           format('T1 %s y ver todos los proyectos (%s)', r.rol, vistos);
    ASSERT r.ve_todos OR vistos = 1, format('T1 %s no ve solo su proyecto asignado (%s)', r.rol, vistos);
    ASSERT escribe_p1 = r.escribe, format('T1 %s y escribir en un proyecto no asignado', r.rol);
    ASSERT escribe_p2, format('T1 %s no escribe en su proyecto asignado', r.rol);
    ASSERT crea = r.administra AND equipo = r.administra AND pilotos = r.administra,
           format('T1 %s y crear proyectos (%s), administrar el equipo (%s) o los pilotos (%s)', r.rol, crea, equipo, pilotos);
  END LOOP;
END $$;

-- T2 el técnico: ve y escribe solo lo asignado --------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tecnico'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT array_agg(id::text) FROM public.projects) = ARRAY[current_setting('t.p1')], 'T2 el técnico no ve solo su proyecto';
  ASSERT private.can_write_project(current_setting('t.p1')::uuid), 'T2 el técnico no escribe en su proyecto asignado';
  ASSERT NOT private.can_write_project(current_setting('t.p2')::uuid), 'T2 el técnico escribe en un proyecto ajeno';
  ASSERT (SELECT count(*) FROM public.project_access) = 1, 'T2 el técnico ve accesos ajenos';
END $$;
RESET ROLE;

-- T3 el cliente: lee lo asignado (por la vista client_inspections, per_12), no escribe -------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'cliente01@cliente.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.projects) = 0, 'T3 el cliente lee projects directo (per_12: solo por client_inspections)';
  ASSERT (SELECT array_agg(id::text) FROM public.client_inspections) = ARRAY[current_setting('t.p1')],
         'T3 el cliente no ve solo su proyecto en client_inspections';
  ASSERT private.can_read_project(current_setting('t.p1')::uuid), 'T3 el cliente no lee su proyecto';
  ASSERT NOT private.can_write_project(current_setting('t.p1')::uuid), 'T3 el cliente escribe en su proyecto';
END $$;
RESET ROLE;

SELECT 'OK: todas las pruebas de per_09 (plataforma de dron) pasaron' AS resultado;

ROLLBACK;
