-- Pruebas de supabase/proposals/base_04_sin_truncate_para_usuarios.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/base_04_sin_truncate_para_usuarios.sql; sed '' docker/local-db/tests/88_base_04_sin_truncate_para_usuarios.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/88_base_04_sin_truncate_para_usuarios.sql
-- Cuentas del seed ficticio: client@ (rol client) y repairer@ (técnico de PE-0001-26), ambas @vindgroup.test.
--   T1 client@: TRUNCATE de repair_damages, collaborators y vehicles → 42501; CREATE TRIGGER en repair_damages → 42501.
--   T2 repairer@: lo mismo; y su lectura normal de repair_damages (RLS) sigue funcionando.
--   T3 anon: TRUNCATE de collaborators, vehicles y materials → 42501.
--   T4 catálogo: ninguna relación de public da TRUNCATE/REFERENCES/TRIGGER/MAINTAIN a anon/authenticated/PUBLIC, ni los
--      privilegios por omisión de postgres; los usuarios conservan SELECT/INSERT/UPDATE/DELETE y service_role todo.
--   T5 una tabla nueva de postgres en public no da TRUNCATE/REFERENCES/TRIGGER/MAINTAIN a authenticated ni a anon.

BEGIN;

SELECT set_config('t.cliente', (SELECT id::text FROM auth.users WHERE email = 'client@vindgroup.test'), true),
       set_config('t.tecnico', (SELECT id::text FROM auth.users WHERE email = 'repairer@vindgroup.test'), true);

DO $$
BEGIN
  ASSERT current_setting('t.cliente', true) <> '' AND current_setting('t.tecnico', true) <> '',
         'faltan client@ o repairer@ del seed ficticio';
END $$;

-- T1 client@ -----------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.cliente'), 'email', 'client@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  t text;
  estado text;
BEGIN
  FOREACH t IN ARRAY ARRAY['repair_damages', 'collaborators', 'vehicles'] LOOP
    estado := NULL;
    BEGIN EXECUTE format('TRUNCATE public.%I', t); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
    ASSERT estado = '42501', format('T1 client@ vació %s (SQLSTATE %s)', t, coalesce(estado, 'sin error'));
  END LOOP;
  estado := NULL;
  BEGIN
    CREATE TRIGGER t88_trigger BEFORE UPDATE ON public.repair_damages
      FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE;
  END;
  ASSERT estado = '42501', format('T1 client@ creó un trigger en repair_damages (SQLSTATE %s)', coalesce(estado, 'sin error'));
END $$;
RESET ROLE;

-- T2 repairer@ ---------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tecnico'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  t text;
  estado text;
  n int;
BEGIN
  FOREACH t IN ARRAY ARRAY['repair_damages', 'collaborators', 'vehicles'] LOOP
    estado := NULL;
    BEGIN EXECUTE format('TRUNCATE public.%I', t); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
    ASSERT estado = '42501', format('T2 repairer@ vació %s (SQLSTATE %s)', t, coalesce(estado, 'sin error'));
  END LOOP;
  estado := NULL;
  BEGIN
    CREATE TRIGGER t88_trigger BEFORE UPDATE ON public.repair_damages
      FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE;
  END;
  ASSERT estado = '42501', format('T2 repairer@ creó un trigger en repair_damages (SQLSTATE %s)', coalesce(estado, 'sin error'));

  -- la lectura normal (con RLS) no cambia: el técnico ve los daños de su proyecto
  SELECT count(*) INTO n FROM public.repair_damages;
  ASSERT n > 0, 'T2 repairer@ ya no ve ningún daño (la lectura con RLS cambió)';
END $$;
RESET ROLE;

-- T3 anon --------------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
SET LOCAL ROLE anon;
DO $$
DECLARE
  t text;
  estado text;
BEGIN
  FOREACH t IN ARRAY ARRAY['collaborators', 'vehicles', 'materials'] LOOP
    estado := NULL;
    BEGIN EXECUTE format('TRUNCATE public.%I', t); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
    ASSERT estado = '42501', format('T3 anon vació %s (SQLSTATE %s)', t, coalesce(estado, 'sin error'));
  END LOOP;
END $$;
RESET ROLE;

-- T4 catálogo ----------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_privs text[] := ARRAY['TRUNCATE', 'REFERENCES', 'TRIGGER']
                    || CASE WHEN current_setting('server_version_num')::int >= 170000 THEN ARRAY['MAINTAIN'] ELSE '{}'::text[] END;
  v_lista text;
BEGIN
  SELECT string_agg(DISTINCT format('%s (%s: %s)', c.relname, r.rolname, p), ', ') INTO v_lista
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   CROSS JOIN (VALUES ('anon'), ('authenticated')) r(rolname)
   CROSS JOIN unnest(v_privs) p
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     AND has_table_privilege(r.rolname, c.oid, p);
  ASSERT v_lista IS NULL, format('T4 relaciones de public que dan privilegios a los usuarios: %s', v_lista);

  ASSERT NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                      CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.grantee = 0
                        AND a.privilege_type = ANY (v_privs)),
         'T4 alguna relación de public da estos privilegios a PUBLIC';

  ASSERT NOT EXISTS (SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
                      WHERE d.defaclobjtype = 'r' AND d.defaclrole = 'postgres'::regrole
                        AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
                        AND a.grantee IN (0, 'anon'::regrole::oid, 'authenticated'::regrole::oid)
                        AND a.privilege_type = ANY (v_privs)),
         'T4 los privilegios por omisión de postgres en public aún dan estos privilegios a los usuarios';

  -- lo demás sigue: los usuarios leen y escriben (bajo RLS) y service_role conserva todo
  ASSERT has_table_privilege('authenticated', 'public.repair_damages', 'SELECT, INSERT, UPDATE, DELETE'),
         'T4 authenticated perdió SELECT/INSERT/UPDATE/DELETE en repair_damages';
  ASSERT has_table_privilege('authenticated', 'public.collaborators', 'SELECT'),
         'T4 authenticated perdió SELECT en collaborators';
  ASSERT has_table_privilege('service_role', 'public.repair_damages', 'TRUNCATE, REFERENCES, TRIGGER')
     AND has_table_privilege('service_role', 'public.collaborators', 'TRUNCATE'),
         'T4 service_role perdió privilegios';
END $$;

-- T5 tabla nueva (privilegios por omisión) -----------------------------------------------------------------------------
CREATE TABLE public.t88_tabla_nueva (id int);
DO $$
BEGIN
  ASSERT NOT has_table_privilege('authenticated', 'public.t88_tabla_nueva', 'TRUNCATE')
     AND NOT has_table_privilege('authenticated', 'public.t88_tabla_nueva', 'REFERENCES')
     AND NOT has_table_privilege('authenticated', 'public.t88_tabla_nueva', 'TRIGGER'),
         'T5 una tabla nueva da TRUNCATE/REFERENCES/TRIGGER a authenticated';
  ASSERT NOT has_table_privilege('anon', 'public.t88_tabla_nueva', 'TRUNCATE'),
         'T5 una tabla nueva da TRUNCATE a anon';
  IF current_setting('server_version_num')::int >= 170000 THEN
    ASSERT NOT has_table_privilege('authenticated', 'public.t88_tabla_nueva', 'MAINTAIN'),
           'T5 una tabla nueva da MAINTAIN a authenticated';
  END IF;
  ASSERT has_table_privilege('service_role', 'public.t88_tabla_nueva', 'TRUNCATE'),
         'T5 service_role no recibe TRUNCATE en una tabla nueva';
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  estado text;
BEGIN
  BEGIN TRUNCATE public.t88_tabla_nueva; EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T5 authenticated vació una tabla nueva (SQLSTATE %s)', coalesce(estado, 'sin error'));
END $$;
RESET ROLE;

SELECT 'base_04: T1–T5 en verde' AS resultado;

ROLLBACK;
