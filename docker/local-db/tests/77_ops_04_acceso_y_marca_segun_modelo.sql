-- Pruebas de supabase/proposals/ops_04_acceso_y_marca_segun_modelo.sql. Todo se revierte (ROLLBACK).
-- En seco (antes de aplicar):
--   (sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/ops_04_acceso_y_marca_segun_modelo.sql; sed '' docker/local-db/tests/77_ops_04_acceso_y_marca_segun_modelo.sql) \
--     | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
-- Ya aplicada:
--   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/77_ops_04_acceso_y_marca_segun_modelo.sql

BEGIN;

DO $$
DECLARE d uuid; m uuid; b smallint;
BEGIN
  -- T1 columnas con el nombre del diagrama V7
  ASSERT (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND (table_name, column_name) IN
           (('repair_damages','access_method_code'), ('projects_backoffice','access_method_code'),
            ('material_brands','brand_id'), ('repair_material_usage','brand_id'))) = 4, 'T1 faltan columnas del modelo';
  ASSERT NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND (table_name, column_name) IN
           (('repair_damages','access_method'), ('projects_backoffice','access_method'), ('material_brands','brand'),
            ('repair_material_usage','brand'), ('repair_material_usage','brand_norm'))), 'T1 quedó una columna vieja';

  -- T2 ningún daño fuera del catálogo y el respaldo completo
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damages r WHERE r.access_method_code IS NOT NULL
                       AND NOT EXISTS (SELECT 1 FROM public.access_methods a WHERE a.code = r.access_method_code)),
         'T2 quedó un método de acceso fuera del catálogo';
  ASSERT (SELECT count(*) FROM legacy_archive.repair_damages_access_method_pre_ops04) = 844, 'T2 el respaldo no tiene los 844 daños';

  -- T3 la base rechaza texto libre en el daño
  SELECT id INTO d FROM public.repair_damages ORDER BY id LIMIT 1;
  BEGIN
    UPDATE public.repair_damages SET access_method_code = 'Cuerdas' WHERE id = d;
    ASSERT false, 'T3 se aceptó texto libre como método de acceso del daño';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  -- T4 la marca de un consumo acepta solo marcas del catálogo
  SELECT id INTO b FROM public.brands ORDER BY id LIMIT 1;
  BEGIN
    UPDATE public.repair_material_usage SET brand_id = 32000 WHERE id = (SELECT id FROM public.repair_material_usage ORDER BY id LIMIT 1);
    ASSERT false, 'T4 se aceptó una marca fuera del catálogo';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  -- T5 el sincronizador de marcas del material sigue funcionando con brand_id
  SELECT id INTO m FROM public.materials WHERE category <> 'fabric' ORDER BY id LIMIT 1;
  UPDATE public.materials SET brands = (SELECT name FROM public.brands WHERE id = b) WHERE id = m;
  ASSERT EXISTS (SELECT 1 FROM public.material_brands WHERE material_id = m AND brand_id = b), 'T5 no se ligó la marca al material';

  -- T6 kpi_seg_06 corre con la columna renombrada
  PERFORM private.kpi_seg_06(date_trunc('month', current_date)::date);
END $$;

SELECT 'OK: todas las pruebas de ops_04 (método de acceso y marca según el modelo V7) pasaron' AS resultado;

ROLLBACK;
