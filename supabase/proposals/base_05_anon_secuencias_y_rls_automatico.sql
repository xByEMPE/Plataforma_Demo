-- base_05_anon_secuencias_y_rls_automatico.sql  (APLICADO en avances-norm-db el 2026-12-28; prueba 89 en verde)
-- Seguridad: anon ya no tiene permisos sobre las tablas de public (salvo lo que pide una política para anon), nadie de
-- la app puede mover las secuencias (setval) y toda tabla nueva de public nace con RLS activada.
-- SOLO Docker (ensayo en avances-norm-db). En la nube solo con aprobación explícita (ver docs/ENTREGA.md).
--
-- Por qué (revisado el 28-dic):
--   1) Tablas nuevas sin RLS: la migración 20261019150000_esquema.sql trae public.rls_auto_enable() (función de event
--      trigger), pero ningún event trigger la llama (pg_event_trigger vacío). Y los privilegios por omisión de postgres en
--      public (tras base_04) dan arwd a anon y a authenticated en cada tabla nueva: una tabla creada sin
--      «ENABLE ROW LEVEL SECURITY» quedaría legible y escribible para anon (sin sesión) por PostgREST.
--   2) anon conservaba arwd en 11 tablas: collaborators, company_contacts, components, job_positions, manufacturer_models,
--      manufacturers, materials, projects_backoffice, services, vehicles, wind_farm_clients (la RLS lo frenaba porque
--      ninguna política de esas tablas es para anon, pero una política «TO public» mal puesta lo abriría). Además
--      app-releases tiene SELECT para anon, que sí usa la política releases_select (anon, authenticated).
--   3) Secuencias: anon y authenticated tenían rwU (SELECT, UPDATE, USAGE) en las 3 secuencias de public
--      (tickets_folio_seq, "app-releases_version_code_seq", tools_id_seq): con UPDATE, cualquier usuario podía hacer
--      setval() y repetir o saltar folios de tickets. Las 3 respaldan columnas identity (tickets.folio, tools.id,
--      "app-releases".version_code), que no piden permisos sobre la secuencia: el INSERT sigue funcionando sin ellos.
--
-- Qué hace:
--   1) Foto de todos los permisos de relaciones y secuencias de public, y de los privilegios por omisión de los dueños
--      tratados (public y globales), salvo los que se quitan.
--   2) Tablas: a anon se le quita todo en cada relación de public, salvo el privilegio que necesite una política de la
--      tabla cuyos roles incluyan anon o PUBLIC (hoy solo SELECT en app-releases).
--   3) Secuencias de public: a PUBLIC, anon y authenticated se les quitan SELECT y UPDATE (adiós setval); USAGE se
--      quita a PUBLIC siempre, a authenticated salvo que la secuencia respalde un DEFAULT nextval(...) de una tabla donde
--      authenticated puede insertar o actualizar alguna columna, y a anon salvo eso mismo y además una política INSERT
--      para anon o PUBLIC en esa tabla (hoy ninguna: las 3 son identity).
--   4) Privilegios por omisión de postgres (y de supabase_admin si existe y el rol actual puede actuar por él) en public:
--      tablas → nada para anon (authenticated conserva arwd: muchas propuestas lo usan y la RLS lo protege);
--      secuencias → nada para PUBLIC/anon, solo USAGE para authenticated (un serial futuro sigue funcionando; setval no).
--      Si hay una entrada global (sin esquema) que lo dé, también se quita (la de esquema no puede quitarla).
--   5) RLS automática: función nueva private.habilitar_rls_en_tablas_nuevas() (dueño postgres, SECURITY INVOKER,
--      search_path = '') y event trigger rls_automatico_en_public ON ddl_command_end WHEN TAG IN ('CREATE TABLE',
--      'CREATE TABLE AS', 'SELECT INTO'): toda tabla (o tabla particionada / partición) nueva de public nace con RLS.
--      Los objetos de extensiones se saltan: las extensiones van en el esquema extensions, no en public.
--   6) Seguros (ASSERT): anon solo conserva lo que pide su política; las secuencias de public no dan SELECT/UPDATE a
--      nadie de la app y USAGE solo donde un DEFAULT nextval lo pide (y donde lo pide, se conserva); los privilegios por
--      omisión quedaron como se dijo; el event trigger existe, está activo y apunta a la función nueva; una tabla de
--      ensayo creada aquí nace con RLS y sin nada para anon (se borra); y todo lo demás (lo de authenticated en tablas,
--      postgres, service_role y los privilegios por omisión que no se tocan) quedó idéntico a la foto del paso 1.
--
-- DECISIONES (tomadas):
--   D1 No se reutiliza public.rls_auto_enable(): falla ABIERTA (si no puede activar la RLS lo anota en el log y deja la
--      tabla creada sin RLS) y vive en public con EXECUTE para anon. La nueva no atrapa errores: si no puede activar la
--      RLS, el CREATE TABLE entero falla (falla cerrada). La vieja no se borra ni se toca: en la nube podría estar
--      conectada a un event trigger del panel de Supabase (p. ej. ensure_rls) y el DROP fallaría; si lo está, conviven
--      (activar la RLS dos veces no hace nada) y la nueva filtra «NOT relrowsecurity».
--   D2 SECURITY INVOKER: quien crea la tabla es su dueño y puede activarle la RLS; no hace falta correr como postgres.
--      Se miran solo relaciones de pg_class con relkind r/p en public (no índices ni secuencias que trae el mismo
--      CREATE TABLE) que no sean de una extensión; el ALTER TABLE de la función no vuelve a disparar el trigger (su
--      etiqueta no está en la lista).
--   D3 Supabase hospedado: crear event triggers pide privilegios especiales (superusuario, o el rol postgres a través
--      de supautils; ahí no se disparan para roles reservados como supabase_admin). La propuesta FALLA CERRADA: si el
--      CREATE EVENT TRIGGER se rechaza, la transacción entera se revierte (no se aplica a medias: ni tablas, ni
--      secuencias, ni privilegios por omisión). Si el dueño decide aplicarla sin la RLS automática, debe quitar a
--      conciencia el paso 5 y sus seguros (y usar la opción de RLS automática del panel de Supabase, si existe).
--   D4 anon: se conserva solo el privilegio que pide una política de la tabla para anon o PUBLIC (cmd ALL = los cuatro),
--      y solo si anon ya lo tenía (no se concede nada nuevo). Revisado: la app no lee como anon ninguna de las 11 tablas
--      (ninguna tiene política para anon, así que hoy anon ya recibía 0 filas); el inicio de sesión usa Auth.
--      Las políticas «TO public» de project_teams/project_turbines/project_wind_farms/project_role_events/
--      project_technicians no cuentan: anon no tiene permisos en esas tablas.
--   D5 Secuencias: identity no necesita permisos (PostgreSQL no los revisa al generar el valor); serial (DEFAULT
--      nextval) sí pide USAGE. Ninguna función de public/private llama a nextval/setval (revisado el 28-dic).
--      authenticated conserva USAGE por omisión para secuencias futuras; si alguien llama nextval() a mano, avanza
--      el folio pero no puede repetirlo.
--   D6 Relaciones o secuencias cuyo dueño no es un rol que el actual pueda representar: se avisan con WARNING y los
--      seguros fallan si alguna sigue dando lo que se quita (hay que pedir el cambio a su dueño), como en base_04.
--   D7 Fuera de alcance (quedan para otra propuesta):
--      - EXECUTE de funciones para anon (los privilegios por omisión «f» de public dan X a anon) y el esquema storage.
--      - «ALTER TABLE … SET SCHEMA public» no dispara el event trigger: una tabla movida a public conserva su RLS de antes.
--      - Las vistas nuevas de public (también las SECURITY DEFINER) reciben arwd para authenticated por los privilegios
--        por omisión; hoy las client_* son de solo lectura (sin reglas ni INSTEAD OF), así que no se puede escribir.
--      - public.rls_auto_enable() conserva EXECUTE para anon (inofensivo: una función de event trigger no se puede
--        llamar directo); borrarla cuando se confirme que el panel de la nube no la usa.
--
-- Seguro de aplicar antes o después de las demás propuestas; idempotente (volver a correrlo no cambia nada).
-- Ojo: un «GRANT ALL ON public.x TO anon» posterior (o volver a correr 20261019150000_esquema.sql) devuelve estos
-- permisos: en propuestas nuevas no dar nada a anon salvo que una política para anon lo pida.
--
-- Pruebas: docker/local-db/tests/89_base_05_anon_secuencias_y_rls_automatico.sql

BEGIN;

-- 1) Fotos de lo que debe quedar igual ---------------------------------------------------------------------------------
CREATE TEMP TABLE base05_antes ON COMMIT DROP AS
SELECT c.oid AS relid, a.grantor, a.grantee, a.privilege_type, a.is_grantable
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault((CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
   AND a.grantee <> 'anon'::regrole::oid
   AND NOT (c.relkind = 'S' AND a.grantee IN (0, 'authenticated'::regrole::oid));

-- privilegios por omisión de postgres/supabase_admin (public y globales), salvo las entradas que se quitan
-- (una vista no admite constantes regrole/regnamespace: se buscan por nombre)
CREATE TEMP VIEW base05_defacl AS
WITH ro AS (SELECT (SELECT oid FROM pg_roles WHERE rolname = 'anon') AS anon,
                   (SELECT oid FROM pg_roles WHERE rolname = 'authenticated') AS authenticated,
                   (SELECT oid FROM pg_namespace WHERE nspname = 'public') AS public)
SELECT d.defaclrole, d.defaclnamespace, d.defaclobjtype, a.grantor, a.grantee, a.privilege_type, a.is_grantable
  FROM pg_default_acl d
 CROSS JOIN ro
 CROSS JOIN LATERAL aclexplode(d.defaclacl) a
 WHERE d.defaclrole IN (SELECT oid FROM pg_roles WHERE rolname IN ('postgres', 'supabase_admin'))
   AND (d.defaclnamespace = 0 OR d.defaclnamespace = ro.public)
   AND NOT (d.defaclobjtype = 'r' AND a.grantee = ro.anon)
   AND NOT (d.defaclobjtype = 'S' AND a.grantee IN (0, ro.anon))
   AND NOT (d.defaclobjtype = 'S' AND a.grantee = ro.authenticated AND a.privilege_type IN ('SELECT', 'UPDATE'));
CREATE TEMP TABLE base05_defacl_antes ON COMMIT DROP AS SELECT * FROM base05_defacl;

-- lo que anon conserva (D4): privilegio que ya tiene y que pide una política de la tabla para anon o PUBLIC
CREATE TEMP TABLE base05_anon_conserva ON COMMIT DROP AS
SELECT DISTINCT c.oid AS relid, a.privilege_type
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relrowsecurity
   AND a.grantee = 'anon'::regrole::oid
   AND EXISTS (SELECT 1 FROM pg_policy p
                WHERE p.polrelid = c.oid
                  AND (0 = ANY (p.polroles) OR 'anon'::regrole::oid = ANY (p.polroles))
                  AND p.polcmd::text IN ('*', CASE a.privilege_type WHEN 'SELECT' THEN 'r' WHEN 'INSERT' THEN 'a'
                                                                    WHEN 'UPDATE' THEN 'w' WHEN 'DELETE' THEN 'd' END));

-- 2) Tablas: anon sin permisos (salvo D4) ------------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT format('%I.%I', n.nspname, c.relname) AS rel, c.relowner,
           string_agg(DISTINCT a.privilege_type, ', ') AS privs
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     CROSS JOIN LATERAL aclexplode(c.relacl) a
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND a.grantee = 'anon'::regrole::oid
       AND NOT EXISTS (SELECT 1 FROM base05_anon_conserva k WHERE k.relid = c.oid AND k.privilege_type = a.privilege_type)
     GROUP BY n.nspname, c.relname, c.relowner
     ORDER BY c.relname
  LOOP
    IF pg_has_role(current_user, r.relowner, 'USAGE') THEN
      EXECUTE format('REVOKE %s ON %s FROM anon', r.privs, r.rel);
    ELSE
      RAISE WARNING 'base_05: % es de % y % no puede quitarle permisos a anon (D6)', r.rel, pg_get_userbyid(r.relowner), current_user;
    END IF;
  END LOOP;
END $$;

-- 3) Secuencias --------------------------------------------------------------------------------------------------------
-- quién usa cada secuencia por un DEFAULT nextval (se calcula tras el paso 2: cuenta lo que anon conserva)
CREATE TEMP TABLE base05_seq_uso ON COMMIT DROP AS
SELECT s.oid AS seqid, format('%I.%I', n.nspname, s.relname) AS seq, s.relowner,
       EXISTS (SELECT 1 FROM pg_depend d JOIN pg_attrdef ad ON ad.oid = d.objid
                WHERE d.classid = 'pg_attrdef'::regclass AND d.refclassid = 'pg_class'::regclass AND d.refobjid = s.oid
                  AND (has_any_column_privilege('authenticated', ad.adrelid, 'INSERT')
                       OR has_any_column_privilege('authenticated', ad.adrelid, 'UPDATE'))) AS usa_authenticated,
       EXISTS (SELECT 1 FROM pg_depend d JOIN pg_attrdef ad ON ad.oid = d.objid
                WHERE d.classid = 'pg_attrdef'::regclass AND d.refclassid = 'pg_class'::regclass AND d.refobjid = s.oid
                  AND has_any_column_privilege('anon', ad.adrelid, 'INSERT')
                  AND EXISTS (SELECT 1 FROM pg_policy p
                               WHERE p.polrelid = ad.adrelid AND p.polcmd::text IN ('a', '*')
                                 AND (0 = ANY (p.polroles) OR 'anon'::regrole::oid = ANY (p.polroles)))) AS usa_anon
  FROM pg_class s JOIN pg_namespace n ON n.oid = s.relnamespace
 WHERE n.nspname = 'public' AND s.relkind = 'S';

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM base05_seq_uso ORDER BY seq LOOP
    IF NOT pg_has_role(current_user, r.relowner, 'USAGE') THEN
      RAISE WARNING 'base_05: la secuencia % es de % y % no puede cambiar sus permisos (D6)', r.seq, pg_get_userbyid(r.relowner), current_user;
      CONTINUE;
    END IF;
    EXECUTE format('REVOKE SELECT, UPDATE ON SEQUENCE %s FROM PUBLIC, anon, authenticated', r.seq);
    EXECUTE format('REVOKE USAGE ON SEQUENCE %s FROM PUBLIC', r.seq);
    IF r.usa_authenticated THEN
      RAISE NOTICE 'base_05: % respalda un DEFAULT nextval de una tabla que authenticated escribe: conserva USAGE', r.seq;
    ELSE
      EXECUTE format('REVOKE USAGE ON SEQUENCE %s FROM authenticated', r.seq);
    END IF;
    IF r.usa_anon THEN
      RAISE NOTICE 'base_05: % respalda un DEFAULT nextval de una tabla con INSERT para anon: anon conserva USAGE', r.seq;
    ELSE
      EXECUTE format('REVOKE USAGE ON SEQUENCE %s FROM anon', r.seq);
    END IF;
  END LOOP;
END $$;

-- 4) Privilegios por omisión (objetos futuros) -------------------------------------------------------------------------
DO $$
DECLARE
  v_owner text;
BEGIN
  FOREACH v_owner IN ARRAY ARRAY['postgres', 'supabase_admin'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_owner);
    IF NOT pg_has_role(current_user, v_owner, 'USAGE') THEN
      RAISE WARNING 'base_05: % no puede cambiar los privilegios por omisión de % (D6)', current_user, v_owner;
      CONTINUE;
    END IF;
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM anon', v_owner);
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon', v_owner);
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE SELECT, UPDATE ON SEQUENCES FROM authenticated', v_owner);
    -- entradas globales (sin esquema) que lo den: la de esquema no las puede quitar
    IF EXISTS (SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
                WHERE d.defaclrole = v_owner::regrole AND d.defaclnamespace = 0 AND d.defaclobjtype = 'r'
                  AND a.grantee = 'anon'::regrole::oid) THEN
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON TABLES FROM anon', v_owner);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
                WHERE d.defaclrole = v_owner::regrole AND d.defaclnamespace = 0 AND d.defaclobjtype = 'S'
                  AND (a.grantee IN (0, 'anon'::regrole::oid)
                       OR (a.grantee = 'authenticated'::regrole::oid AND a.privilege_type IN ('SELECT', 'UPDATE')))) THEN
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE ALL ON SEQUENCES FROM PUBLIC, anon', v_owner);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE SELECT, UPDATE ON SEQUENCES FROM authenticated', v_owner);
    END IF;
  END LOOP;
END $$;

-- 5) RLS automática en tablas nuevas de public (D1, D2, D3) ------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.habilitar_rls_en_tablas_nuevas()
RETURNS event_trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  r record;
BEGIN
  -- sin EXCEPTION: si no se puede activar la RLS, el CREATE TABLE entero falla (falla cerrada)
  FOR r IN
    SELECT DISTINCT pg_catalog.format('%I.%I', n.nspname, c.relname) AS rel
      FROM pg_catalog.pg_event_trigger_ddl_commands() d
      JOIN pg_catalog.pg_class c ON c.oid = d.objid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
       AND NOT d.in_extension                       -- las extensiones van en el esquema extensions
       AND c.relkind IN ('r', 'p')
       AND n.nspname = 'public'
       AND NOT c.relrowsecurity
  LOOP
    EXECUTE pg_catalog.format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', r.rel);
  END LOOP;
END $$;

ALTER FUNCTION private.habilitar_rls_en_tablas_nuevas() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.habilitar_rls_en_tablas_nuevas() FROM PUBLIC, anon, authenticated;

DROP EVENT TRIGGER IF EXISTS rls_automatico_en_public;
CREATE EVENT TRIGGER rls_automatico_en_public ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  EXECUTE FUNCTION private.habilitar_rls_en_tablas_nuevas();

-- ensayo: una tabla nueva nace con RLS y sin nada para anon (se borra en seguida)
CREATE TABLE public.base05_ensayo_rls (id int);
DO $$
BEGIN
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.base05_ensayo_rls'::regclass),
         'base_05: una tabla nueva de public nació sin RLS (el event trigger no actuó)';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                      WHERE c.oid = 'public.base05_ensayo_rls'::regclass AND a.grantee IN (0, 'anon'::regrole::oid)),
         'base_05: una tabla nueva de public da permisos a anon';
END $$;
DROP TABLE public.base05_ensayo_rls;

-- 6) Seguros -----------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_lista text;
BEGIN
  -- anon: solo lo que pide su política (D4)
  SELECT string_agg(DISTINCT format('%I.%I (%s)', n.nspname, c.relname, p.priv), ', ') INTO v_lista
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
                     || CASE WHEN current_setting('server_version_num')::int >= 170000 THEN ARRAY['MAINTAIN'] ELSE '{}'::text[] END) p(priv)
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     AND has_table_privilege('anon', c.oid, p.priv)
     AND NOT EXISTS (SELECT 1 FROM base05_anon_conserva k WHERE k.relid = c.oid AND k.privilege_type = p.priv);
  ASSERT v_lista IS NULL, format('base_05: anon aún tiene permisos en: %s', v_lista);

  SELECT string_agg(format('%I.%I (%s)', n.nspname, c.relname, k.privilege_type), ', ') INTO v_lista
    FROM base05_anon_conserva k JOIN pg_class c ON c.oid = k.relid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT has_table_privilege('anon', k.relid, k.privilege_type);
  ASSERT v_lista IS NULL, format('base_05: anon perdió lo que pide su política: %s', v_lista);

  -- secuencias: nadie de la app con SELECT/UPDATE; USAGE solo donde un DEFAULT nextval lo pide
  SELECT string_agg(DISTINCT format('%s (%s: %s)', u.seq, p.rolname, p.priv), ', ') INTO v_lista
    FROM base05_seq_uso u
   CROSS JOIN (VALUES ('anon', 'SELECT'), ('anon', 'UPDATE'), ('anon', 'USAGE'),
                      ('authenticated', 'SELECT'), ('authenticated', 'UPDATE'), ('authenticated', 'USAGE')) AS p(rolname, priv)
   WHERE has_sequence_privilege(p.rolname, u.seqid, p.priv)
     AND NOT (p.priv = 'USAGE' AND p.rolname = 'anon' AND u.usa_anon)
     AND NOT (p.priv = 'USAGE' AND p.rolname = 'authenticated' AND u.usa_authenticated);
  ASSERT v_lista IS NULL, format('base_05: secuencias de public que aún dan permisos de más: %s', v_lista);

  ASSERT NOT EXISTS (SELECT 1 FROM base05_seq_uso u JOIN pg_class s ON s.oid = u.seqid
                      CROSS JOIN LATERAL aclexplode(s.relacl) a WHERE a.grantee = 0),
         'base_05: alguna secuencia de public da permisos a PUBLIC';

  -- al revés: donde un DEFAULT nextval lo pide, USAGE se conserva
  SELECT string_agg(u.seq, ', ') INTO v_lista
    FROM base05_seq_uso u
   WHERE (u.usa_authenticated AND NOT has_sequence_privilege('authenticated', u.seqid, 'USAGE'))
      OR (u.usa_anon AND NOT has_sequence_privilege('anon', u.seqid, 'USAGE'));
  ASSERT v_lista IS NULL, format('base_05: secuencias que respaldan un DEFAULT de una tabla escribible y perdieron USAGE: %s', v_lista);

  -- privilegios por omisión: lo que se quita ya no está...
  SELECT string_agg(format('%s/%s/%s: %s a %s', pg_get_userbyid(d.defaclrole),
                           coalesce(d.defaclnamespace::regnamespace::text, '(global)'), d.defaclobjtype, a.privilege_type,
                           CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END), ', ') INTO v_lista
    FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
   WHERE (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
     AND pg_has_role(current_user, d.defaclrole, 'USAGE')
     AND ((d.defaclobjtype = 'r' AND a.grantee = 'anon'::regrole::oid)
          OR (d.defaclobjtype = 'S' AND (a.grantee IN (0, 'anon'::regrole::oid)
                                         OR (a.grantee = 'authenticated'::regrole::oid
                                             AND a.privilege_type IN ('SELECT', 'UPDATE')))));
  ASSERT v_lista IS NULL, format('base_05: privilegios por omisión que aún los dan: %s', v_lista);

  -- ...y lo demás quedó igual (en los dos sentidos)
  SELECT string_agg(DISTINCT format('%s/%s/%s: %s a %s', pg_get_userbyid(x.defaclrole),
                                    coalesce(x.defaclnamespace::regnamespace::text, '(global)'), x.defaclobjtype,
                                    x.privilege_type, CASE x.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END), ', ')
    INTO v_lista
    FROM ((SELECT * FROM base05_defacl_antes EXCEPT SELECT * FROM base05_defacl)
          UNION ALL
          (SELECT * FROM base05_defacl EXCEPT SELECT * FROM base05_defacl_antes)) x;
  ASSERT v_lista IS NULL, format('base_05: cambió un privilegio por omisión que no debía: %s', v_lista);

  -- event trigger
  ASSERT EXISTS (SELECT 1 FROM pg_event_trigger
                  WHERE evtname = 'rls_automatico_en_public' AND evtevent = 'ddl_command_end' AND evtenabled IN ('O', 'A')
                    AND evtfoid = 'private.habilitar_rls_en_tablas_nuevas()'::regprocedure
                    AND evttags @> ARRAY['CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO']),
         'base_05: falta el event trigger rls_automatico_en_public (o no está activo)';
  ASSERT NOT has_function_privilege('anon', 'private.habilitar_rls_en_tablas_nuevas()', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'private.habilitar_rls_en_tablas_nuevas()', 'EXECUTE'),
         'base_05: anon/authenticated pueden ejecutar la función del event trigger';

  -- todo lo demás quedó igual (authenticated en tablas, postgres, service_role)
  SELECT string_agg(DISTINCT format('%I.%I %s %s', n.nspname, c.relname,
                                    CASE x.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END, x.privilege_type), ', ')
    INTO v_lista
    FROM ((SELECT relid, grantor, grantee, privilege_type, is_grantable FROM base05_antes
           EXCEPT
           SELECT c.oid, a.grantor, a.grantee, a.privilege_type, a.is_grantable
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault((CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S'))
          UNION ALL
          (SELECT c.oid, a.grantor, a.grantee, a.privilege_type, a.is_grantable
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault((CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) a
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
              AND a.grantee <> 'anon'::regrole::oid
              AND NOT (c.relkind = 'S' AND a.grantee IN (0, 'authenticated'::regrole::oid))
           EXCEPT
           SELECT relid, grantor, grantee, privilege_type, is_grantable FROM base05_antes)) x
    LEFT JOIN pg_class c ON c.oid = x.relid
    LEFT JOIN pg_namespace n ON n.oid = c.relnamespace;
  ASSERT v_lista IS NULL, format('base_05: cambió un permiso que no debía: %s', v_lista);

  ASSERT has_sequence_privilege('service_role', 'public.tickets_folio_seq', 'USAGE, SELECT, UPDATE'),
         'base_05: service_role perdió permisos en tickets_folio_seq';
END $$;

DROP VIEW base05_defacl;

COMMIT;

-- Reversa (NO recomendada: devuelve a anon permisos en tablas, a los usuarios setval y deja tablas nuevas sin RLS). Solo Docker:
-- DROP EVENT TRIGGER IF EXISTS rls_automatico_en_public;
-- DROP FUNCTION IF EXISTS private.habilitar_rls_en_tablas_nuevas();
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon;
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, UPDATE, USAGE ON SEQUENCES TO anon, authenticated;
-- y, solo las que lo tenían antes (listas completas, tomadas de la foto previa del 28-dic):
-- (A) 11 tablas con arwd para anon: GRANT SELECT, INSERT, UPDATE, DELETE ON public.<x> TO anon;
--   collaborators, company_contacts, components, job_positions, manufacturer_models, manufacturers, materials,
--   projects_backoffice, services, vehicles, wind_farm_clients
--   ("app-releases" conservó su SELECT para anon: no hay que devolver nada).
-- (B) 3 secuencias con rwU para anon y authenticated:
--   GRANT SELECT, UPDATE, USAGE ON SEQUENCE public.tickets_folio_seq, public."app-releases_version_code_seq",
--     public.tools_id_seq TO anon, authenticated;
