-- cal_06_catalogo_de_herramientas.sql  (propuesta; SOLO Docker, ensayo en avances-norm-db; nunca en Supabase nube)
-- Catálogo PLANO de herramientas para la parte fija del informe de reparación PRO-002
-- (spec docs/superpowers/specs/2026-12-23-informe-reparacion-pro002-design.md). Datos de la hoja «herram» del libro
-- «Tools Kit A B C» del usuario. El informe imprime SIEMPRE la lista completa y marca con X las herramientas usadas
-- (las que se elijan en el portal): «tiene que ser toda la lista completa, no por kit».
--
-- Qué hace
-- 1) Limpia la versión anterior por kits (ya ensayada en Docker): DROP de public.tool_kit_contents(text),
--    de public.tool_kits y de private.guard_tool_kit_cycle(). Si public.tools todavía tiene la columna kit_code (forma
--    anterior) se BORRA y se vuelve a crear, para que la base ya aplicada quede idéntica a una aplicación desde cero
--    (mismas columnas, mismas restricciones, identidad desde 1). Los datos se recargan abajo.
-- 2) public.tools: cada herramienta UNA vez (name UNIQUE). category agrupa en el informe; quantity = piezas (pistola de
--    calor = 2); brand_model y serial_number quedan NULL (la hoja no los trae); notes es interna: el informe nunca la imprime.
--    sort_order es un orden global único: el de la hoja (lo del kit A, luego B, luego C, luego pararrayos).
-- 3) RLS: SELECT para el personal (private.is_staff(); el cliente nunca lee el catálogo); INSERT/UPDATE/DELETE con
--    private.has_permission('warehouse', 'write') (Almacén: almacen, ti_dev, ti_lead; el mismo permiso que el resto de Almacén).
--    REVOKE ALL a PUBLIC/anon; authenticated solo SELECT/INSERT/UPDATE/DELETE. Auditoría con private.audit_row_change.
--
-- Decisiones
-- • «ERP: pistola de calafateo» aparece dos veces en la hoja (kit A y kit C pararrayos): una sola fila, en su primer lugar.
-- • La pistola sopladora Metalbo (dos filas en la hoja) es una fila con quantity = 2.
-- • Categorías traducidas (5): Esmeriladoras, taladro y pistola de calor / Varios / Sistema de pararrayos /
--   Mantas calefactoras / Vacío, compresor y calentador («#N/A» → Varios).
-- • Datos con ON CONFLICT (name) DO UPDATE: se puede volver a correr. Para retirar una herramienta: is_active = false
--   (no se borra; los informes ya emitidos la pueden citar).
--
-- Total: 39 herramientas activas.
--
-- Pruebas: docker/local-db/tests/85_cal_06_catalogo_de_herramientas.sql
-- Reversa (solo Docker): DROP TABLE public.tools;

BEGIN;

-- 1) Fuera la versión por kits ------------------------------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.tool_kit_contents(text);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'tools' AND column_name = 'kit_code') THEN
    DROP TABLE public.tools;
  END IF;
END $$;
DROP TABLE IF EXISTS public.tool_kits;
DROP FUNCTION IF EXISTS private.guard_tool_kit_cycle();

-- 2) Herramientas ---------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tools (
  id            smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category      text NOT NULL,
  name          text NOT NULL UNIQUE,
  quantity      smallint NOT NULL DEFAULT 1 CHECK (quantity > 0),
  brand_model   text,
  serial_number text,
  notes         text,   -- interna: no se imprime en el informe
  sort_order    smallint NOT NULL,
  is_active     boolean NOT NULL DEFAULT true
);

-- 3) RLS, privilegios y auditoría --------------------------------------------------------------------------------------------------
ALTER TABLE public.tools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tools_select ON public.tools;
CREATE POLICY tools_select ON public.tools FOR SELECT TO authenticated USING ((SELECT private.is_staff()));
DROP POLICY IF EXISTS tools_write ON public.tools;
CREATE POLICY tools_write ON public.tools FOR ALL TO authenticated
  USING ((SELECT private.has_permission('warehouse', 'write'))) WITH CHECK ((SELECT private.has_permission('warehouse', 'write')));

REVOKE ALL ON public.tools FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tools TO authenticated;

DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.tools;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR DELETE OR UPDATE ON public.tools
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- 4) Datos (traducidos; nombres tal cual la hoja; orden global de la hoja) ----------------------------------------------------------
WITH cat(k, v) AS (VALUES
  ('E', 'Esmeriladoras, taladro y pistola de calor'), ('V', 'Varios'), ('L', 'Sistema de pararrayos'),
  ('M', 'Mantas calefactoras'), ('C', 'Vacío, compresor y calentador')),
d(c, name, qty, notes, ord) AS (VALUES
  ('E','Rectificadora excéntrica 150mm',1,NULL,1),
  ('E','Rectificadora 5 "* 125 mm',1,NULL,2),
  ('E','Pistola sopladora de aire de calentamiento Metalbo H 1600w',2,NULL,3),
  ('E','Lápices abrasivos de diamante 6 mm',1,NULL,4),
  ('E','Disco de corte diamantado 125 mm',1,NULL,5),
  ('E','Muela de 125 mm de diámetro',1,NULL,6),
  ('V','Araldita Gun para 50 ml',1,NULL,7),
  ('V','CINTA DE MEDICIÓN 0-3,5m',1,NULL,8),
  ('V','Trencha / Formón / Funil',1,NULL,9),
  ('V','cuchillo Stanley',1,NULL,10),
  ('V','CORTADOR CON RESORTE',1,NULL,11),
  ('V','Registrador de datos Ecolog con pantalla',1,NULL,12),
  ('L','ERP: pistola de calafateo',1,NULL,13),
  ('M','Manta calefactora 1300 * 1300 mm 230v',1,NULL,14),
  ('M','Manta calefactora 3800 * 350 mm 230v',1,NULL,15),
  ('M','MANTA DE CALENTAMIENTO 1000X500 230V',1,NULL,16),
  ('C','BOMBA DE VACÍO SERIE F 2F-10. Bomba aspiradora',1,NULL,17),
  ('C','Compresor completo de pistola y tuberías.',1,NULL,18),
  ('C','AIR GUN JWL 2 / 8MM TUBO DOBLADO',1,NULL,19),
  ('C','Calentador (reparaciones de bajante)',1,NULL,20),
  ('C','aspiradora',1,NULL,21),
  ('E','Taladro 230 V Bosch',1,NULL,22),
  ('V','Escala doméstica 5 kg 1g-int',1,NULL,23),
  ('V','Alargadera 50 m (extensión electrica)',1,'Se llevarian las conexiones de VND y el cable se compraria allá calibre 3x10 uso extra rudo 3125w',24),
  ('V','Tijeras fibra',1,NULL,25),
  ('V','Abrazadera turnus 150mm',1,'Preguntar con vestas si este lo proporcionaria Vestas',26),
  ('V','MARTILLO, MADERA DE NYLON HNDL 50X340MM 898G',1,NULL,27),
  ('M','2000-430mm 230V 2500W, 150 ºC Manta calefactora para carbono',1,NULL,28),
  ('M','1000-590mm 230V 1700W, 150 ºC Manta calefactora para carbono',1,NULL,29),
  ('V','Termómetro Fluke para Carbono (Chequeo PT)',1,NULL,30),
  ('L','Llave de 17 mm',1,NULL,31),
  ('L','JUEGO DE EXTRACTOR, TORNILLO M18-M22 6PC',1,NULL,32),
  ('L','CONJUNTO DE HERRAMIENTAS PARA ILUMINAR REP.',1,NULL,33),
  ('L','ERP: SET DE HERRAMIENTAS REP. HOJA',1,NULL,34),
  ('L','ERP: TORQUE WEENCH 4-240NM',1,NULL,35),
  ('V','TORQ / TORNILLOS HEXAGONALES (surtidos)',1,NULL,36),
  ('V','ERP: MILÍMETRO DIGITAL',1,NULL,37),
  ('L','ERP: herramienta de eliminación de SMT',1,NULL,38),
  ('V','MEGGER miliohmetro',1,NULL,39))
INSERT INTO public.tools (category, name, quantity, notes, sort_order)
SELECT cat.v, d.name, d.qty, d.notes, d.ord FROM d JOIN cat ON cat.k = d.c
ON CONFLICT (name) DO UPDATE
  SET category = EXCLUDED.category, quantity = EXCLUDED.quantity, notes = EXCLUDED.notes, sort_order = EXCLUDED.sort_order;

-- Seguros ----------------------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.tools WHERE is_active) = 39, 'cal_06: se esperaban 39 herramientas activas';
  ASSERT (SELECT count(DISTINCT name) FROM public.tools) = (SELECT count(*) FROM public.tools), 'cal_06: nombres repetidos';
  ASSERT (SELECT count(DISTINCT sort_order) FROM public.tools WHERE is_active) = 39, 'cal_06: sort_order repetido';
  ASSERT NOT EXISTS (SELECT 1 FROM public.tools WHERE category NOT IN (
           'Esmeriladoras, taladro y pistola de calor', 'Varios', 'Sistema de pararrayos', 'Mantas calefactoras',
           'Vacío, compresor y calentador')), 'cal_06: categoría fuera de las 5 traducidas';
  ASSERT (SELECT quantity FROM public.tools WHERE name LIKE 'Pistola sopladora%') = 2, 'cal_06: la pistola de calor debe ser 2';
  ASSERT (SELECT count(*) FROM public.tools WHERE name = 'ERP: pistola de calafateo') = 1,
         'cal_06: la pistola de calafateo debe estar una sola vez';
  ASSERT to_regclass('public.tool_kits') IS NULL, 'cal_06: quedó la tabla tool_kits';
  ASSERT to_regprocedure('public.tool_kit_contents(text)') IS NULL AND to_regprocedure('private.guard_tool_kit_cycle()') IS NULL,
         'cal_06: quedaron funciones de kits';
  ASSERT NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'tools' AND column_name = 'kit_code'),
         'cal_06: tools todavía tiene kit_code';
  ASSERT NOT has_table_privilege('anon', 'public.tools', 'SELECT'), 'cal_06: anon tiene acceso al catálogo de herramientas';
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.tools'::regclass), 'cal_06: falta RLS';
END $$;

COMMIT;
