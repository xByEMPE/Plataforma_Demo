-- Pruebas de supabase/proposals/base_05_anon_secuencias_y_rls_automatico.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/base_05_anon_secuencias_y_rls_automatico.sql; sed '' docker/local-db/tests/89_base_05_anon_secuencias_y_rls_automatico.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada (por stdin):
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/89_base_05_anon_secuencias_y_rls_automatico.sql
-- Cuenta del seed ficticio: repairer@vindgroup.test (técnico de PE-0001-26, es staff: puede abrir tickets).
--   T1 anon: SELECT de collaborators, vehicles y materials, e INSERT/UPDATE/DELETE de manufacturers → 42501 con
--      «permission denied» (privilegio, no RLS: antes el INSERT daba «new row violates row-level security policy» y el
--      UPDATE/DELETE devolvían 0 filas sin error); nextval/setval de tickets_folio_seq → 42501; SELECT de app-releases
--      sigue funcionando.
--   T2 repairer@: setval('public.tickets_folio_seq', 1) y nextval a mano → 42501; abrir un ticket (folio identity)
--      sigue funcionando y recibe folio; también lee collaborators como antes (RLS).
--   T3 tabla nueva: creada por postgres en public nace con RLS y sin permisos para anon (authenticated conserva arwd,
--      pero sin política no ve filas); CREATE TABLE AS, SELECT … INTO y una tabla particionada con su partición también
--      nacen con RLS; una tabla de private y una temporal no.
--   T4 catálogo: anon solo tiene SELECT en app-releases; ninguna secuencia de public da nada a anon ni SELECT/UPDATE a
--      authenticated; privilegios por omisión de postgres sin anon (tablas y secuencias) y con solo USAGE para
--      authenticated en secuencias; event trigger activo con la función de private.

BEGIN;

SELECT set_config('t.tecnico', (SELECT id::text FROM auth.users WHERE email = 'repairer@vindgroup.test'), true);

DO $$
BEGIN
  ASSERT current_setting('t.tecnico', true) <> '', 'falta repairer@ del seed ficticio';
END $$;

-- T1 anon --------------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
SET LOCAL ROLE anon;
DO $$
DECLARE
  t text;
  estado text;
  mensaje text;
  n int;
BEGIN
  FOREACH t IN ARRAY ARRAY['collaborators', 'vehicles', 'materials'] LOOP
    estado := NULL; mensaje := NULL;
    BEGIN EXECUTE format('SELECT count(*) FROM public.%I', t);
    EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; mensaje := SQLERRM; END;
    ASSERT estado = '42501' AND mensaje ILIKE 'permission denied%',
           format('T1 anon leyó %s (SQLSTATE %s: %s)', t, coalesce(estado, 'sin error'), mensaje);
  END LOOP;

  -- escrituras: antes de base_05 el INSERT también daba 42501, pero por la RLS («new row violates row-level security
  -- policy») y el UPDATE/DELETE devolvían 0 filas sin error; ahora los cuatro fallan por privilegio
  estado := NULL; mensaje := NULL;
  BEGIN INSERT INTO public.manufacturers (name) VALUES ('t89 anon');
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; mensaje := SQLERRM; END;
  ASSERT estado = '42501' AND mensaje ILIKE 'permission denied%',
         format('T1 anon INSERT en manufacturers no falló por privilegio (SQLSTATE %s: %s)', coalesce(estado, 'sin error'), mensaje);
  estado := NULL; mensaje := NULL;
  BEGIN UPDATE public.manufacturers SET name = name WHERE false;
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; mensaje := SQLERRM; END;
  ASSERT estado = '42501' AND mensaje ILIKE 'permission denied%',
         format('T1 anon UPDATE en manufacturers no falló por privilegio (SQLSTATE %s: %s)', coalesce(estado, 'sin error'), mensaje);
  estado := NULL; mensaje := NULL;
  BEGIN DELETE FROM public.manufacturers WHERE false;
  EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; mensaje := SQLERRM; END;
  ASSERT estado = '42501' AND mensaje ILIKE 'permission denied%',
         format('T1 anon DELETE en manufacturers no falló por privilegio (SQLSTATE %s: %s)', coalesce(estado, 'sin error'), mensaje);

  estado := NULL;
  BEGIN PERFORM setval('public.tickets_folio_seq', 1); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T1 anon movió tickets_folio_seq (SQLSTATE %s)', coalesce(estado, 'sin error'));
  estado := NULL;
  BEGIN PERFORM nextval('public.tickets_folio_seq'); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T1 anon avanzó tickets_folio_seq (SQLSTATE %s)', coalesce(estado, 'sin error'));

  -- lo que sí puede: la lista de versiones de la app
  SELECT count(*) INTO n FROM public."app-releases";
  ASSERT n >= 0, 'T1 anon no pudo leer app-releases';
END $$;
RESET ROLE;

-- T2 repairer@ ---------------------------------------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('t.tecnico'), 'email', 'repairer@vindgroup.test',
                                                          'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  estado text;
  v_folio bigint;
  n int;
BEGIN
  estado := NULL;
  BEGIN PERFORM setval('public.tickets_folio_seq', 1); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T2 repairer@ movió tickets_folio_seq (SQLSTATE %s)', coalesce(estado, 'sin error'));
  estado := NULL;
  BEGIN PERFORM nextval('public.tickets_folio_seq'); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T2 repairer@ avanzó tickets_folio_seq a mano (SQLSTATE %s)', coalesce(estado, 'sin error'));
  estado := NULL;
  BEGIN PERFORM setval('public.tools_id_seq', 1); EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T2 repairer@ movió tools_id_seq (SQLSTATE %s)', coalesce(estado, 'sin error'));

  -- abrir un ticket sigue funcionando: el folio (identity) no pide permisos sobre la secuencia
  INSERT INTO public.tickets (title, description, severity, reporter_id)
  VALUES ('t89 ticket de prueba', 'base_05: folio sin permisos de secuencia', 'baja', current_setting('t.tecnico')::uuid)
  RETURNING folio INTO v_folio;
  ASSERT v_folio IS NOT NULL AND v_folio > 0, 'T2 el ticket nuevo no recibió folio';

  -- la lectura normal (con RLS) no cambia
  SELECT count(*) INTO n FROM public.collaborators;
  ASSERT n > 0, 'T2 repairer@ ya no ve colaboradores (la lectura con RLS cambió)';
END $$;
RESET ROLE;

-- T3 tabla nueva (event trigger + privilegios por omisión) -------------------------------------------------------------
CREATE TABLE public.t89_tabla_nueva (id int);
INSERT INTO public.t89_tabla_nueva VALUES (1);
CREATE TABLE public.t89_tabla_as AS SELECT 1 AS id;
SELECT 1 AS id INTO public.t89_select_into;
CREATE TABLE public.t89_padre (id int, k int) PARTITION BY LIST (k);
CREATE TABLE public.t89_hija PARTITION OF public.t89_padre FOR VALUES IN (1);
-- negativos: fuera de public no se toca
CREATE TABLE private.t89_privada (id int);
CREATE TEMP TABLE t89_temporal (id int);
DO $$
DECLARE
  v_lista text;
BEGIN
  SELECT string_agg(t, ', ') INTO v_lista
    FROM unnest(ARRAY['public.t89_tabla_nueva', 'public.t89_tabla_as', 'public.t89_select_into',
                      'public.t89_padre', 'public.t89_hija']) t
   WHERE NOT (SELECT relrowsecurity FROM pg_class WHERE oid = t::regclass);
  ASSERT v_lista IS NULL, format('T3 tablas nuevas de public que nacieron sin RLS: %s', v_lista);
  ASSERT NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'private.t89_privada'::regclass),
         'T3 una tabla nueva de private recibió RLS (el trigger solo debe actuar en public)';
  ASSERT NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 't89_temporal'::regclass),
         'T3 una tabla temporal recibió RLS (el trigger solo debe actuar en public)';
  ASSERT NOT has_table_privilege('anon', 'public.t89_tabla_nueva', 'SELECT')
     AND NOT has_table_privilege('anon', 'public.t89_tabla_nueva', 'INSERT')
     AND NOT has_table_privilege('anon', 'public.t89_tabla_nueva', 'UPDATE')
     AND NOT has_table_privilege('anon', 'public.t89_tabla_nueva', 'DELETE'),
         'T3 una tabla nueva da permisos a anon';
  ASSERT has_table_privilege('authenticated', 'public.t89_tabla_nueva', 'SELECT, INSERT, UPDATE, DELETE'),
         'T3 authenticated ya no recibe arwd en tablas nuevas';
END $$;
SET LOCAL ROLE anon;
DO $$
DECLARE
  estado text;
BEGIN
  BEGIN PERFORM count(*) FROM public.t89_tabla_nueva; EXCEPTION WHEN OTHERS THEN estado := SQLSTATE; END;
  ASSERT estado = '42501', format('T3 anon leyó una tabla nueva (SQLSTATE %s)', coalesce(estado, 'sin error'));
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n FROM public.t89_tabla_nueva;
  ASSERT n = 0, 'T3 authenticated ve filas de una tabla nueva sin política (la RLS no está activa)';
END $$;
RESET ROLE;

-- T4 catálogo ----------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_lista text;
BEGIN
  SELECT string_agg(DISTINCT format('%s (%s)', c.oid::regclass, p), ', ') INTO v_lista
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     AND has_table_privilege('anon', c.oid, p)
     AND NOT (c.relname = 'app-releases' AND p = 'SELECT');
  ASSERT v_lista IS NULL, format('T4 anon tiene permisos en: %s', v_lista);
  ASSERT has_table_privilege('anon', 'public."app-releases"', 'SELECT'), 'T4 anon perdió SELECT en app-releases';

  SELECT string_agg(DISTINCT format('%s (%s: %s)', s.oid::regclass, p.rolname, p.priv), ', ') INTO v_lista
    FROM pg_class s
    JOIN pg_namespace n ON n.oid = s.relnamespace
   CROSS JOIN (VALUES ('anon', 'USAGE'), ('anon', 'SELECT'), ('anon', 'UPDATE'),
                      ('authenticated', 'SELECT'), ('authenticated', 'UPDATE')) AS p(rolname, priv)
   WHERE n.nspname = 'public' AND s.relkind = 'S'
     AND CASE WHEN s.relkind = 'S' THEN has_sequence_privilege(p.rolname, s.oid, p.priv) ELSE false END;   -- CASE: el planificador puede evaluarla antes del filtro
  ASSERT v_lista IS NULL, format('T4 secuencias de public que dan permisos: %s', v_lista);
  ASSERT has_sequence_privilege('service_role', 'public.tickets_folio_seq', 'USAGE, SELECT, UPDATE'),
         'T4 service_role perdió permisos en tickets_folio_seq';

  ASSERT NOT EXISTS (SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
                      WHERE d.defaclrole = 'postgres'::regrole
                        AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
                        AND ((d.defaclobjtype IN ('r', 'S') AND a.grantee IN (0, 'anon'::regrole::oid))
                             OR (d.defaclobjtype = 'S' AND a.grantee = 'authenticated'::regrole::oid
                                 AND a.privilege_type <> 'USAGE'))),
         'T4 los privilegios por omisión de postgres aún dan permisos a anon o SELECT/UPDATE de secuencias a authenticated';

  ASSERT EXISTS (SELECT 1 FROM pg_event_trigger
                  WHERE evtname = 'rls_automatico_en_public' AND evtevent = 'ddl_command_end' AND evtenabled IN ('O', 'A')
                    AND evtfoid = 'private.habilitar_rls_en_tablas_nuevas()'::regprocedure),
         'T4 falta el event trigger rls_automatico_en_public';
  ASSERT (SELECT p.proconfig @> ARRAY['search_path=""'] AND NOT p.prosecdef
            FROM pg_proc p WHERE p.oid = 'private.habilitar_rls_en_tablas_nuevas()'::regprocedure),
         'T4 la función del event trigger no tiene search_path vacío o es SECURITY DEFINER';
END $$;

SELECT 'base_05: T1–T4 en verde' AS resultado;

ROLLBACK;
