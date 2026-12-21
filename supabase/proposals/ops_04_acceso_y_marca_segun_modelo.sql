-- ops_04_acceso_y_marca_segun_modelo.sql  (APLICADO 2026-12-21 en avances-norm-db; respaldo previo docker/local-db/backups/pre_ops04_avances-norm-db_20261221.dump)
-- Pedido del usuario (21-dic): que Docker quede igual al diagrama relacional V7 («modelo vigente 3FN + catálogos»).
-- La comparación V7 ↔ Docker encontró 4 columnas distintas; las 190 tablas del diagrama ya existen.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube sin aprobación.
--
-- Qué hace (respaldo en legacy_archive.repair_damages_access_method_pre_ops04):
--   • repair_damages.access_method: texto libre («Cuerdas», «PISO», «En Piso», «Interna»…) → código del catálogo
--     access_methods con el mapa ya existente legacy_archive.value_map (dominio access_method): 844 daños; 364 sin método.
--     Se renombra a access_method_code y queda FK a access_methods(code).
--   • projects_backoffice.access_method (ya FK desde ops_03) → se renombra a access_method_code.
--   • material_brands.brand (ya FK a brands) → brand_id.
--   • repair_material_usage.brand_norm (ya FK a brands) → brand_id; se quita la columna de texto brand (vacía: 0 de 8433).
--   • Ajusta los dos textos de función que nombran esas columnas: private.kpi_seg_06 y private.norm_sync_material_brands.
--     Políticas, vistas e índices siguen la columna solos (Postgres los liga por posición, no por nombre).
--
-- Front: el portal no lee estas columnas (DataCapturePage usa access_method de la tabla vieja projects, otra tabla).
-- App de campo: no las lee ni escribe.
--
-- Pruebas: docker/local-db/tests/77_ops_04_acceso_y_marca_segun_modelo.sql

BEGIN;

-- 1. Método de acceso del daño: texto → código del catálogo
CREATE TABLE legacy_archive.repair_damages_access_method_pre_ops04 AS
  SELECT id, access_method FROM public.repair_damages WHERE access_method IS NOT NULL;

UPDATE public.repair_damages d
   SET access_method = (SELECT m.canonical FROM legacy_archive.value_map m
                         WHERE m.domain = 'access_method' AND m.raw_key = legacy_archive.norm_key(d.access_method))
 WHERE d.access_method IS NOT NULL;

ALTER TABLE public.repair_damages RENAME COLUMN access_method TO access_method_code;
ALTER TABLE public.repair_damages ADD CONSTRAINT repair_damages_access_method_code_fkey
  FOREIGN KEY (access_method_code) REFERENCES public.access_methods (code) ON UPDATE CASCADE;
ALTER INDEX IF EXISTS public.repair_damages_access_method_idx RENAME TO repair_damages_access_method_code_idx;
COMMENT ON COLUMN public.repair_damages.access_method_code IS 'Método de acceso del catálogo access_methods (ops_04).';

-- 2. Método de acceso del proyecto: solo nombre
ALTER TABLE public.projects_backoffice RENAME COLUMN access_method TO access_method_code;
ALTER TABLE public.projects_backoffice RENAME CONSTRAINT projects_backoffice_access_method_fkey TO projects_backoffice_access_method_code_fkey;
ALTER INDEX IF EXISTS public.projects_backoffice_access_method_idx RENAME TO projects_backoffice_access_method_code_idx;

-- 3. Marcas
ALTER TABLE public.material_brands RENAME COLUMN brand TO brand_id;
ALTER TABLE public.material_brands RENAME CONSTRAINT material_brands_brand_fkey TO material_brands_brand_id_fkey;
ALTER INDEX IF EXISTS public.material_brands_brand_idx RENAME TO material_brands_brand_id_idx;

DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_material_usage WHERE brand IS NOT NULL),
         'ops_04: repair_material_usage.brand tiene datos; no se quita';
END $$;
ALTER TABLE public.repair_material_usage DROP COLUMN brand;
ALTER TABLE public.repair_material_usage RENAME COLUMN brand_norm TO brand_id;
ALTER TABLE public.repair_material_usage RENAME CONSTRAINT repair_material_usage_brand_norm_fkey TO repair_material_usage_brand_id_fkey;

-- 4. Funciones que nombran las columnas en su texto
DO $$
DECLARE def text;
BEGIN
  def := pg_get_functiondef('private.kpi_seg_06(date)'::regprocedure);
  ASSERT position('p.access_method)' IN def) > 0, 'ops_04: kpi_seg_06 ya no usa p.access_method';
  EXECUTE replace(def, 'p.access_method)', 'p.access_method_code)');

  def := pg_get_functiondef('private.norm_sync_material_brands()'::regprocedure);
  ASSERT position('material_brands (material_id, brand)' IN def) > 0, 'ops_04: norm_sync_material_brands cambió';
  EXECUTE replace(def, 'material_brands (material_id, brand)', 'material_brands (material_id, brand_id)');
END $$;

DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE access_method_code IS NOT NULL) = 844, 'ops_04: no quedaron 844 daños con método';
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE access_method_code = 'cuerdas') = 625, 'ops_04: no quedaron 625 daños en cuerdas';
  ASSERT (SELECT count(*) FROM public.repair_damages WHERE access_method_code = 'piso') = 25, 'ops_04: no quedaron 25 daños en piso';
END $$;

COMMIT;

-- Reversa (solo Docker):
--   ALTER TABLE public.repair_damages DROP CONSTRAINT repair_damages_access_method_code_fkey;
--   ALTER TABLE public.repair_damages RENAME COLUMN access_method_code TO access_method;
--   UPDATE public.repair_damages d SET access_method = b.access_method FROM legacy_archive.repair_damages_access_method_pre_ops04 b WHERE b.id = d.id;
--   ALTER TABLE public.projects_backoffice RENAME COLUMN access_method_code TO access_method;
--   ALTER TABLE public.material_brands RENAME COLUMN brand_id TO brand;
--   ALTER TABLE public.repair_material_usage RENAME COLUMN brand_id TO brand_norm; ALTER TABLE public.repair_material_usage ADD COLUMN brand text;
--   y volver a correr el replace inverso en kpi_seg_06 y norm_sync_material_brands.
