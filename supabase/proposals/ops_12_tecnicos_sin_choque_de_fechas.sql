-- ops_12_tecnicos_sin_choque_de_fechas.sql  (APLICADA en avances-norm-db el 2026-12-29; 19 choques previos en el NOTICE;
-- pruebas 101, 49, 50, 76, 78, 87 y 90–100 en verde; reaplicada el 2026-12-30 con el FOR SHARE del proyecto en el
-- disparador de project_technicians, pruebas 101, 102, 87 y 91–95 en verde. SOLO Docker; la nube de pruebas solo con
-- aprobación del usuario)
-- Las pruebas 33, 37, 64, 72 y 87 meten a los técnicos demo (que ya tienen choques en el seed) en otro proyecto: apagan
-- project_technicians_no_overlap solo alrededor de ese armado.
-- Correcciones del planner, 29-dic (docs/superpowers/specs/2026-12-29-correcciones-planner-design.md, secciones 2 y 5).
--
-- Por qué: hoy el planner puede poner al mismo técnico en dos proyectos con fechas cruzadas; nada en la base lo impide y el
-- paso 4 del asistente no avisa.
--
-- Regla: un colaborador no puede estar activo (project_technicians.is_active) en dos proyectos «vigentes» cuyos rangos
-- [start_date, end_date] (inclusivos) se crucen.
--   Vigente = is_active y status en (planificacion, programado, en_ejecucion, pausado) y archived_type nulo. Los borradores
--   (workflow_state 'BORRADOR', status planificacion) cuentan; un proyecto pausado también (sus técnicos siguen apartados).
--   Si a cualquiera de los dos le falta una fecha, no hay choque (no se puede saber). Un rango al revés (inicio > fin) está
--   vacío: tampoco choca.
--
-- Qué hace:
-- 1) private.project_holds_technicians(is_active, status, archived_type): el predicado «vigente».
--    private.technician_conflicts(p_collaborator, p_project, p_start, p_end): asignaciones activas en proyectos vigentes
--    (excepto p_project) que se cruzan con [p_start, p_end]; p_collaborator nulo = todos los colaboradores; sin alguna fecha
--    → sin filas. Sin chequeo de permiso (la usan los disparadores y la RPC).
-- 2) public.technicians_busy(p_project, p_start, p_end) (RPC del paso 4): lo mismo para todos los colaboradores; solo
--    collaborator_id, project_code, start_date y end_date (sin project_id ni otros datos del proyecto). Quien no tiene private.has_permission('projects','write') (el permiso con el que se crean y
--    editan proyectos) → 42501. p_project nulo en el alta.
-- 3) Disparador BEFORE INSERT OR UPDATE OF is_active, project_id, collaborator_id en project_technicians (solo si NEW está
--    activo y es una asignación nueva: alta, reactivación o cambio de proyecto/colaborador; un upsert de una fila que ya
--    existe se revisa solo si la reactiva, en su rama UPDATE): lee el proyecto con FOR SHARE (espera un cambio de fechas
--    simultáneo y ve las nuevas), luego candado por colaborador (pg_advisory_xact_lock(hashtext('tecnico:' || colaborador)))
--    para dos altas simultáneas; si el proyecto es vigente y choca → 23P01 «{nombre} ya está en {código} del {inicio} al {fin}».
-- 4) Disparador AFTER UPDATE OF start_date, end_date, status, is_active, archived_type en projects_backoffice: para cada
--    técnico activo del proyecto (con su candado, en orden), rechaza (23P01, mismo mensaje) solo los choques que existen
--    con NEW y no existían con OLD. Los choques que ya había no bloquean ediciones que no los empeoran.
-- 5) NOTICE con los choques que ya existen (técnico y los dos códigos). No se corrigen.
-- Idempotente (CREATE OR REPLACE, DROP … IF EXISTS). Verificación previa y verificación final.
--
-- Reversa (en este orden):
--   DROP TRIGGER project_technicians_no_overlap ON public.project_technicians;
--   DROP TRIGGER projects_backoffice_technicians_no_overlap ON public.projects_backoffice;
--   DROP FUNCTION private.guard_technician_overlap(); DROP FUNCTION private.guard_project_technicians_overlap();
--   DROP FUNCTION public.technicians_busy(uuid, date, date);
--   DROP FUNCTION private.technician_conflicts(uuid, uuid, date, date);
--   DROP FUNCTION private.project_holds_technicians(boolean, text, text);
-- Pruebas: docker/local-db/tests/101_ops_12_tecnicos_sin_choque_de_fechas.sql

BEGIN;

-- 0) Verificación previa ---------------------------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('private.has_permission(text,text)') IS NULL THEN
    RAISE EXCEPTION 'ops_12: falta private.has_permission(text,text)';
  END IF;
  IF to_regclass('public.project_technicians') IS NULL OR to_regclass('public.projects_backoffice') IS NULL
     OR to_regclass('public.collaborators') IS NULL THEN
    RAISE EXCEPTION 'ops_12: faltan project_technicians, projects_backoffice o collaborators';
  END IF;
  IF to_regprocedure('public.technicians_busy(uuid,date,date)') IS NOT NULL THEN
    RAISE NOTICE 'ops_12 ya aplicada: se vuelve a correr';
  END IF;
END $$;

-- 1) Predicado «vigente» y choques de un colaborador ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.project_holds_technicians(p_is_active boolean, p_status text, p_archived_type text)
 RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $$
  SELECT coalesce(p_is_active, false)
     AND coalesce(p_status IN ('planificacion', 'programado', 'en_ejecucion', 'pausado'), false)
     AND p_archived_type IS NULL;
$$;

-- p_collaborator nulo = todos; p_project se excluye (puede ser nulo: alta); sin alguna fecha o rango al revés → sin filas
CREATE OR REPLACE FUNCTION private.technician_conflicts(p_collaborator uuid, p_project uuid, p_start date, p_end date)
 RETURNS TABLE (collaborator_id uuid, project_id uuid, project_code text, start_date date, end_date date)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT pt.collaborator_id, p.id, p.code, p.start_date, p.end_date
    FROM public.project_technicians pt
    JOIN public.projects_backoffice p ON p.id = pt.project_id
   WHERE pt.is_active
     AND (p_collaborator IS NULL OR pt.collaborator_id = p_collaborator)
     AND p.id IS DISTINCT FROM p_project
     AND private.project_holds_technicians(p.is_active, p.status, p.archived_type)
     AND p_start IS NOT NULL AND p_end IS NOT NULL AND p_start <= p_end
     AND p.start_date IS NOT NULL AND p.end_date IS NOT NULL AND p.start_date <= p.end_date
     AND p.start_date <= p_end AND p.end_date >= p_start
   ORDER BY pt.collaborator_id, p.start_date, p.code;
$$;

-- 2) RPC del paso 4 ---------------------------------------------------------------------------------------------------------------
-- Solo código y fechas del otro proyecto (diseño §2), sin project_id. DROP antes de crear: una versión anterior de esta propuesta
-- devolvía también project_id y CREATE OR REPLACE no puede cambiar el tipo de salida.
DROP FUNCTION IF EXISTS public.technicians_busy(uuid, date, date);
CREATE FUNCTION public.technicians_busy(p_project uuid, p_start date, p_end date)
 RETURNS TABLE (collaborator_id uuid, project_code text, start_date date, end_date date)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT coalesce((SELECT private.has_permission('projects', 'write')), false) THEN
    RAISE EXCEPTION 'Sin permiso para consultar técnicos ocupados' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT c.collaborator_id, c.project_code, c.start_date, c.end_date
                 FROM private.technician_conflicts(NULL, p_project, p_start, p_end) c;
END $$;

-- 3) Disparador de project_technicians -------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_technician_overlap()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_p public.projects_backoffice;
  v_c record;
BEGIN
  IF NOT NEW.is_active THEN RETURN NEW; END IF;
  -- ya estaba activo en el mismo proyecto: no es una asignación nueva
  IF TG_OP = 'UPDATE' AND OLD.is_active AND OLD.project_id = NEW.project_id AND OLD.collaborator_id = NEW.collaborator_id THEN
    RETURN NEW;
  END IF;
  -- INSERT de una fila que ya existe: o falla por la llave, o es un upsert (ON CONFLICT DO UPDATE) y lo revisa la rama UPDATE
  -- si reactiva; un BEFORE INSERT corre antes de saber que hay conflicto
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.project_technicians x
                                   WHERE x.project_id = NEW.project_id AND x.collaborator_id = NEW.collaborator_id) THEN
    RETURN NEW;
  END IF;

  -- FOR SHARE: si otra transacción está cambiando las fechas (o el estado) de este proyecto, la asignación espera a que
  -- termine y lee las fechas nuevas; mientras tanto nadie las cambia. Se toma ANTES del candado por colaborador: el mismo
  -- orden (fila del proyecto → candado del técnico) que el disparador de projects_backoffice, para no cruzarse.
  SELECT * INTO v_p FROM public.projects_backoffice p WHERE p.id = NEW.project_id FOR SHARE;
  IF NOT FOUND OR NOT private.project_holds_technicians(v_p.is_active, v_p.status, v_p.archived_type) THEN
    RETURN NEW;
  END IF;

  -- candado por colaborador: la segunda alta simultánea espera y ve la primera
  PERFORM pg_advisory_xact_lock(hashtext('tecnico:' || NEW.collaborator_id::text));

  SELECT c.project_code, c.start_date, c.end_date, co.full_name INTO v_c
    FROM private.technician_conflicts(NEW.collaborator_id, NEW.project_id, v_p.start_date, v_p.end_date) c
    JOIN public.collaborators co ON co.id = c.collaborator_id
   ORDER BY c.start_date, c.project_code
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '% ya está en % del % al %', v_c.full_name, coalesce(v_c.project_code, 'otro proyecto'),
      to_char(v_c.start_date, 'DD/MM/YYYY'), to_char(v_c.end_date, 'DD/MM/YYYY')
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS project_technicians_no_overlap ON public.project_technicians;
CREATE TRIGGER project_technicians_no_overlap
  BEFORE INSERT OR UPDATE OF is_active, project_id, collaborator_id ON public.project_technicians
  FOR EACH ROW EXECUTE FUNCTION private.guard_technician_overlap();

-- 4) Disparador de projects_backoffice: solo choques nuevos -----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_project_technicians_overlap()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_new boolean := private.project_holds_technicians(NEW.is_active, NEW.status, NEW.archived_type);
  v_old boolean := private.project_holds_technicians(OLD.is_active, OLD.status, OLD.archived_type);
  v_t uuid;
  v_c record;
BEGIN
  -- con NEW no puede haber choques (no vigente o sin fechas), o no cambió nada que los mueva
  IF NOT v_new OR NEW.start_date IS NULL OR NEW.end_date IS NULL
     OR (v_new, NEW.start_date, NEW.end_date) IS NOT DISTINCT FROM (v_old, OLD.start_date, OLD.end_date) THEN
    RETURN NULL;
  END IF;

  FOR v_t IN SELECT pt.collaborator_id FROM public.project_technicians pt
              WHERE pt.project_id = NEW.id AND pt.is_active ORDER BY pt.collaborator_id LOOP
    PERFORM pg_advisory_xact_lock(hashtext('tecnico:' || v_t::text));
    SELECT c.project_code, c.start_date, c.end_date, co.full_name INTO v_c
      FROM private.technician_conflicts(v_t, NEW.id, NEW.start_date, NEW.end_date) c
      JOIN public.collaborators co ON co.id = c.collaborator_id
     WHERE NOT (v_old AND EXISTS (SELECT 1 FROM private.technician_conflicts(v_t, OLD.id, OLD.start_date, OLD.end_date) o
                                   WHERE o.project_id = c.project_id))
     ORDER BY c.start_date, c.project_code
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION '% ya está en % del % al %', v_c.full_name, coalesce(v_c.project_code, 'otro proyecto'),
        to_char(v_c.start_date, 'DD/MM/YYYY'), to_char(v_c.end_date, 'DD/MM/YYYY')
        USING ERRCODE = '23P01';
    END IF;
  END LOOP;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS projects_backoffice_technicians_no_overlap ON public.projects_backoffice;
CREATE TRIGGER projects_backoffice_technicians_no_overlap
  AFTER UPDATE OF start_date, end_date, status, is_active, archived_type ON public.projects_backoffice
  FOR EACH ROW EXECUTE FUNCTION private.guard_project_technicians_overlap();

-- 5) Dueño y permisos de ejecución ------------------------------------------------------------------------------------------------
ALTER FUNCTION private.project_holds_technicians(boolean, text, text) OWNER TO postgres;
ALTER FUNCTION private.technician_conflicts(uuid, uuid, date, date) OWNER TO postgres;
ALTER FUNCTION public.technicians_busy(uuid, date, date) OWNER TO postgres;
ALTER FUNCTION private.guard_technician_overlap() OWNER TO postgres;
ALTER FUNCTION private.guard_project_technicians_overlap() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.project_holds_technicians(boolean, text, text), private.technician_conflicts(uuid, uuid, date, date),
  private.guard_technician_overlap(), private.guard_project_technicians_overlap() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.technicians_busy(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.technicians_busy(uuid, date, date) TO authenticated;

-- 6) Choques que ya existen: solo se avisan ---------------------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  v_n int := 0;
BEGIN
  FOR r IN
    SELECT co.full_name, least(a.project_code, b.project_code) AS c1, greatest(a.project_code, b.project_code) AS c2
      FROM private.technician_conflicts(NULL, NULL, DATE '-infinity', DATE 'infinity') a
      JOIN private.technician_conflicts(NULL, NULL, DATE '-infinity', DATE 'infinity') b
        ON b.collaborator_id = a.collaborator_id AND b.project_id > a.project_id
       AND b.start_date <= a.end_date AND b.end_date >= a.start_date
      JOIN public.collaborators co ON co.id = a.collaborator_id
     ORDER BY 1, 2, 3
  LOOP
    v_n := v_n + 1;
    RAISE NOTICE 'ops_12: choque previo: % está en % y en % con fechas cruzadas', r.full_name, r.c1, r.c2;
  END LOOP;
  RAISE NOTICE 'ops_12: % choques previos de técnicos (no se corrigen)', v_n;
END $$;

-- 7) Verificación final -----------------------------------------------------------------------------------------------------------
DO $$
BEGIN
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.project_technicians'::regclass AND NOT tgisinternal
                   AND tgname = 'project_technicians_no_overlap' AND tgenabled = 'O'),
         'V1 falta el disparador project_technicians_no_overlap';
  ASSERT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.projects_backoffice'::regclass AND NOT tgisinternal
                   AND tgname = 'projects_backoffice_technicians_no_overlap' AND tgenabled = 'O'),
         'V2 falta el disparador projects_backoffice_technicians_no_overlap';
  ASSERT (SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=""'])
            FROM pg_proc p WHERE p.oid IN ('public.technicians_busy(uuid,date,date)'::regprocedure,
                                           'private.technician_conflicts(uuid,uuid,date,date)'::regprocedure,
                                           'private.guard_technician_overlap()'::regprocedure,
                                           'private.guard_project_technicians_overlap()'::regprocedure)),
         'V3 funciones sin SECURITY DEFINER o sin search_path vacío';
  ASSERT has_function_privilege('authenticated', 'public.technicians_busy(uuid,date,date)', 'EXECUTE')
     AND NOT has_function_privilege('anon', 'public.technicians_busy(uuid,date,date)', 'EXECUTE'),
         'V4 permisos de technicians_busy';
  ASSERT NOT has_function_privilege('authenticated', 'private.technician_conflicts(uuid,uuid,date,date)', 'EXECUTE'),
         'V5 authenticated ejecuta una función privada';
END $$;

COMMIT;
