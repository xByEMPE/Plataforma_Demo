-- cal_06_kits_de_herramientas.sql  (propuesta; SOLO Docker, ensayo en avances-norm-db; nunca en Supabase nube)
-- Catálogo de kits de herramientas (A, B, C, C pararrayos) para la parte fija del informe de reparación PRO-002
-- (spec docs/superpowers/specs/2026-12-23-informe-reparacion-pro002-design.md). Datos de la hoja «herram» del libro
-- «Tools Kit A B C» del usuario.
--
-- Qué hace
-- 1) public.tool_kits: los 4 kits. Son acumulativos: includes_code apunta al kit que contiene (B ⊃ A, C ⊃ B, C_PARARRAYOS ⊃ C).
-- 2) public.tools: cada herramienta se guarda UNA vez, ligada al primer kit que la trae (quantity = piezas; brand_model y
--    serial_number quedan NULL: la hoja no trae datos). notes es interna: el informe nunca la imprime.
-- 3) public.tool_kit_contents(p_kit): lo que lleva un kit con todo lo heredado (recursiva sobre includes_code, solo activos,
--    orden por kit y luego por sort_order). SECURITY INVOKER: la RLS de quien llama manda.
-- 4) RLS: SELECT para el personal (private.is_staff(); el cliente nunca lee el catálogo); INSERT/UPDATE/DELETE con
--    private.has_permission('warehouse', 'write') (Almacén: almacen, ti_dev, ti_lead; el mismo permiso que el resto de Almacén).
--    REVOKE ALL a PUBLIC/anon; authenticated solo SELECT/INSERT/UPDATE/DELETE. Auditoría con private.audit_row_change.
--
-- Decisiones
-- • Ciclos en includes_code: un CHECK no puede verlos; se pone un trigger BEFORE INSERT/UPDATE (private.guard_tool_kit_cycle)
--   que rechaza un kit que se incluya a sí mismo o cuya cadena vuelva a él. La función además usa UNION (no UNION ALL), así que
--   aunque algo se colara no entraría en bucle.
-- • «ERP: pistola de calafateo» aparece en Kit A y en Kit C pararrayos en la hoja: una sola fila (kit A); como los kits son
--   acumulativos ya está en C pararrayos. Por eso C pararrayos tiene 9 filas propias, no 10.
-- • La pistola sopladora Metalbo (dos filas en la hoja) es una fila con quantity = 2.
-- • Categorías traducidas: Esmeriladoras, taladro y pistola de calor / Varios / Sistema de pararrayos / Mantas calefactoras /
--    Vacío, compresor y calentador («#N/A» → Varios).
-- • Datos con ON CONFLICT DO UPDATE sobre las claves naturales (code; kit_code + name): se puede volver a correr.
--
-- Filas propias: A = 13, B = 14, C = 3, C_PARARRAYOS = 9 (10 en la hoja menos la pistola repetida).
-- Acumulado vía tool_kit_contents: A 13, B 27, C 30, C_PARARRAYOS 39.
--
-- Pruebas: docker/local-db/tests/85_cal_06_kits_de_herramientas.sql
-- Reversa (solo Docker): DROP FUNCTION public.tool_kit_contents(text); DROP TABLE public.tools; DROP TABLE public.tool_kits;
--   DROP FUNCTION private.guard_tool_kit_cycle();

BEGIN;

-- 1) Kits -----------------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tool_kits (
  code          text PRIMARY KEY CHECK (code ~ '^[A-Z_]+$'),
  name          text NOT NULL UNIQUE,
  includes_code text REFERENCES public.tool_kits (code),
  sort_order    smallint NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  CHECK (includes_code IS DISTINCT FROM code)
);

CREATE OR REPLACE FUNCTION private.guard_tool_kit_cycle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF NEW.includes_code IS NOT NULL AND EXISTS (
       WITH RECURSIVE up AS (
         SELECT k.code, k.includes_code FROM public.tool_kits k WHERE k.code = NEW.includes_code
         UNION
         SELECT k.code, k.includes_code FROM public.tool_kits k JOIN up ON k.code = up.includes_code)
       SELECT 1 FROM up WHERE up.code = NEW.code) THEN
    RAISE EXCEPTION 'El kit % crearía un ciclo de kits incluidos', NEW.code USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tool_kits_no_cycle ON public.tool_kits;
CREATE TRIGGER tool_kits_no_cycle BEFORE INSERT OR UPDATE OF includes_code ON public.tool_kits
  FOR EACH ROW EXECUTE FUNCTION private.guard_tool_kit_cycle();

-- 2) Herramientas ---------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tools (
  id            smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kit_code      text NOT NULL REFERENCES public.tool_kits (code),
  category      text NOT NULL,
  name          text NOT NULL,
  quantity      smallint NOT NULL DEFAULT 1 CHECK (quantity > 0),
  brand_model   text,
  serial_number text,
  notes         text,   -- interna: no se imprime en el informe
  sort_order    smallint NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  UNIQUE (kit_code, name)
);

-- 3) RLS, privilegios y auditoría --------------------------------------------------------------------------------------------------
ALTER TABLE public.tool_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tool_kits_select ON public.tool_kits;
CREATE POLICY tool_kits_select ON public.tool_kits FOR SELECT TO authenticated USING ((SELECT private.is_staff()));
DROP POLICY IF EXISTS tool_kits_write ON public.tool_kits;
CREATE POLICY tool_kits_write ON public.tool_kits FOR ALL TO authenticated
  USING ((SELECT private.has_permission('warehouse', 'write'))) WITH CHECK ((SELECT private.has_permission('warehouse', 'write')));
DROP POLICY IF EXISTS tools_select ON public.tools;
CREATE POLICY tools_select ON public.tools FOR SELECT TO authenticated USING ((SELECT private.is_staff()));
DROP POLICY IF EXISTS tools_write ON public.tools;
CREATE POLICY tools_write ON public.tools FOR ALL TO authenticated
  USING ((SELECT private.has_permission('warehouse', 'write'))) WITH CHECK ((SELECT private.has_permission('warehouse', 'write')));

REVOKE ALL ON public.tool_kits, public.tools FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tool_kits, public.tools TO authenticated;

DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.tool_kits;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.tool_kits
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();
DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.tools;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.tools
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- 4) Contenido de un kit con todo lo heredado ---------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tool_kit_contents(p_kit text)
RETURNS TABLE (kit_code text, tool_id smallint, category text, name text, quantity smallint, sort_order smallint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $$
  WITH RECURSIVE chain AS (
    SELECT k.code, k.includes_code, k.sort_order FROM public.tool_kits k WHERE k.code = p_kit AND k.is_active
    UNION
    SELECT k.code, k.includes_code, k.sort_order FROM public.tool_kits k JOIN chain c ON k.code = c.includes_code WHERE k.is_active
  )
  SELECT t.kit_code, t.id, t.category, t.name, t.quantity, t.sort_order
    FROM chain c JOIN public.tools t ON t.kit_code = c.code AND t.is_active
   ORDER BY c.sort_order, t.sort_order, t.id;
$$;

REVOKE ALL ON FUNCTION public.tool_kit_contents(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tool_kit_contents(text) TO authenticated;

-- 5) Datos (traducidos; nombres tal cual la hoja) ---------------------------------------------------------------------------------
INSERT INTO public.tool_kits (code, name, includes_code, sort_order) VALUES
  ('A', 'Kit A', NULL, 1), ('B', 'Kit B', 'A', 2), ('C', 'Kit C', 'B', 3), ('C_PARARRAYOS', 'Kit C pararrayos', 'C', 4)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, includes_code = EXCLUDED.includes_code, sort_order = EXCLUDED.sort_order;

WITH cat(k, v) AS (VALUES
  ('E', 'Esmeriladoras, taladro y pistola de calor'), ('V', 'Varios'), ('L', 'Sistema de pararrayos'),
  ('M', 'Mantas calefactoras'), ('C', 'Vacío, compresor y calentador')),
d(kit, c, name, qty, notes, ord) AS (VALUES
  ('A','E','Rectificadora excéntrica 150mm',1,NULL,1),
  ('A','E','Rectificadora 5 "* 125 mm',1,NULL,2),
  ('A','E','Pistola sopladora de aire de calentamiento Metalbo H 1600w',2,NULL,3),
  ('A','E','Lápices abrasivos de diamante 6 mm',1,NULL,4),
  ('A','E','Disco de corte diamantado 125 mm',1,NULL,5),
  ('A','E','Muela de 125 mm de diámetro',1,NULL,6),
  ('A','V','Araldita Gun para 50 ml',1,NULL,7),
  ('A','V','CINTA DE MEDICIÓN 0-3,5m',1,NULL,8),
  ('A','V','Trencha / Formón / Funil',1,NULL,9),
  ('A','V','cuchillo Stanley',1,NULL,10),
  ('A','V','CORTADOR CON RESORTE',1,NULL,11),
  ('A','V','Registrador de datos Ecolog con pantalla',1,NULL,12),
  ('A','L','ERP: pistola de calafateo',1,NULL,13),
  ('B','M','Manta calefactora 1300 * 1300 mm 230v',1,NULL,1),
  ('B','M','Manta calefactora 3800 * 350 mm 230v',1,NULL,2),
  ('B','M','MANTA DE CALENTAMIENTO 1000X500 230V',1,NULL,3),
  ('B','C','BOMBA DE VACÍO SERIE F 2F-10. Bomba aspiradora',1,NULL,4),
  ('B','C','Compresor completo de pistola y tuberías.',1,NULL,5),
  ('B','C','AIR GUN JWL 2 / 8MM TUBO DOBLADO',1,NULL,6),
  ('B','C','Calentador (reparaciones de bajante)',1,NULL,7),
  ('B','C','aspiradora',1,NULL,8),
  ('B','E','Taladro 230 V Bosch',1,NULL,9),
  ('B','V','Escala doméstica 5 kg 1g-int',1,NULL,10),
  ('B','V','Alargadera 50 m (extensión electrica)',1,'Se llevarian las conexiones de VND y el cable se compraria allá calibre 3x10 uso extra rudo 3125w',11),
  ('B','V','Tijeras fibra',1,NULL,12),
  ('B','V','Abrazadera turnus 150mm',1,'Preguntar con vestas si este lo proporcionaria Vestas',13),
  ('B','V','MARTILLO, MADERA DE NYLON HNDL 50X340MM 898G',1,NULL,14),
  ('C','M','2000-430mm 230V 2500W, 150 ºC Manta calefactora para carbono',1,NULL,1),
  ('C','M','1000-590mm 230V 1700W, 150 ºC Manta calefactora para carbono',1,NULL,2),
  ('C','V','Termómetro Fluke para Carbono (Chequeo PT)',1,NULL,3),
  ('C_PARARRAYOS','L','Llave de 17 mm',1,NULL,1),
  ('C_PARARRAYOS','L','JUEGO DE EXTRACTOR, TORNILLO M18-M22 6PC',1,NULL,2),
  ('C_PARARRAYOS','L','CONJUNTO DE HERRAMIENTAS PARA ILUMINAR REP.',1,NULL,3),
  ('C_PARARRAYOS','L','ERP: SET DE HERRAMIENTAS REP. HOJA',1,NULL,4),
  ('C_PARARRAYOS','L','ERP: TORQUE WEENCH 4-240NM',1,NULL,5),
  ('C_PARARRAYOS','V','TORQ / TORNILLOS HEXAGONALES (surtidos)',1,NULL,6),
  ('C_PARARRAYOS','V','ERP: MILÍMETRO DIGITAL',1,NULL,7),
  ('C_PARARRAYOS','L','ERP: herramienta de eliminación de SMT',1,NULL,8),
  ('C_PARARRAYOS','V','MEGGER miliohmetro',1,NULL,9))
INSERT INTO public.tools (kit_code, category, name, quantity, notes, sort_order)
SELECT d.kit, cat.v, d.name, d.qty, d.notes, d.ord FROM d JOIN cat ON cat.k = d.c
ON CONFLICT (kit_code, name) DO UPDATE
  SET category = EXCLUDED.category, quantity = EXCLUDED.quantity, notes = EXCLUDED.notes, sort_order = EXCLUDED.sort_order;

-- Seguros ----------------------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.tool_kits) = 4, 'cal_06: se esperaban 4 kits';
  ASSERT (SELECT count(*) FROM public.tools WHERE kit_code = 'A') = 13, 'cal_06: Kit A debe tener 13 filas propias';
  ASSERT (SELECT count(*) FROM public.tools WHERE kit_code = 'B') = 14, 'cal_06: Kit B debe tener 14 filas propias';
  ASSERT (SELECT count(*) FROM public.tools WHERE kit_code = 'C') = 3, 'cal_06: Kit C debe tener 3 filas propias';
  ASSERT (SELECT count(*) FROM public.tools WHERE kit_code = 'C_PARARRAYOS') = 9, 'cal_06: Kit C pararrayos debe tener 9 filas propias';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('A')) = 13, 'cal_06: contenido de A';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('B')) = 27, 'cal_06: contenido de B debe ser A + B';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('C')) = 30, 'cal_06: contenido de C';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('C_PARARRAYOS')) = 39, 'cal_06: contenido de C pararrayos debe ser todo';
  ASSERT (SELECT count(*) FROM public.tool_kit_contents('C_PARARRAYOS') WHERE name = 'ERP: pistola de calafateo') = 1,
         'cal_06: la pistola de calafateo debe salir una sola vez';
  ASSERT NOT has_table_privilege('anon', 'public.tools', 'SELECT') AND NOT has_table_privilege('anon', 'public.tool_kits', 'SELECT')
     AND NOT has_function_privilege('anon', 'public.tool_kit_contents(text)', 'EXECUTE'),
         'cal_06: anon tiene acceso al catálogo de herramientas';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.tools'::regclass)
     AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.tool_kits'::regclass), 'cal_06: falta RLS';
END $$;

COMMIT;
