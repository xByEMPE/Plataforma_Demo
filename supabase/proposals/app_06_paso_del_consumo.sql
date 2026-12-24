-- app_06_paso_del_consumo.sql
-- Etapa 3, parte 2 (informe de reparación PRO-002, tarea 1): en qué paso del proceso de reparación se usó cada material.
-- SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- Es LA MISMA columna que define el script app_06_paso_del_consumo.sql del equipo de la app de campo (su repositorio; entrega
-- ENTREGA_MATERIALES_POR_PASO.md): repair_material_consumptions.process_id smallint, nulo = «General», ligada a repair_processes(id).
-- Este archivo es la copia de nuestra propuesta para que el portal no dependa de que el otro se haya corrido: los dos scripts son
-- idempotentes y pueden correr en cualquier orden y cualquier número de veces (ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT
-- EXISTS y la FK solo se agrega si la columna no tiene ya alguna). No cambia permisos ni políticas, ni toca filas existentes
-- (las que ya había quedan en «General»). Necesita app_02 aplicada antes.
--
-- Nota: el índice se llama repair_material_consumptions_process_id_idx. Si el script de la app usa otro nombre, la base puede
-- quedar con dos índices iguales; es inofensivo y se borra uno a mano.
--
-- Pruebas: docker/local-db/tests/86_app_06_paso_del_consumo.sql (en el repositorio de la app lleva el número 78).

BEGIN;

ALTER TABLE public.repair_material_consumptions
  ADD COLUMN IF NOT EXISTS process_id smallint;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint c
                  WHERE c.conrelid = 'public.repair_material_consumptions'::regclass AND c.contype = 'f'
                    AND c.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a
                                           WHERE a.attrelid = c.conrelid AND a.attname = 'process_id')]) THEN
    ALTER TABLE public.repair_material_consumptions
      ADD CONSTRAINT repair_material_consumptions_process_id_fkey FOREIGN KEY (process_id) REFERENCES public.repair_processes (id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS repair_material_consumptions_process_id_idx
  ON public.repair_material_consumptions (process_id);

-- Comprobación de seguridad -------------------------------------------------------------------------------------------------------
DO $$
BEGIN
  ASSERT (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public'
             AND table_name = 'repair_material_consumptions' AND column_name = 'process_id') = 'smallint',
         'app_06: process_id no es smallint';
  ASSERT (SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public'
             AND table_name = 'repair_material_consumptions' AND column_name = 'process_id') = 'YES',
         'app_06: process_id debe admitir nulo (General)';
  ASSERT EXISTS (SELECT 1 FROM pg_constraint c
                  WHERE c.conrelid = 'public.repair_material_consumptions'::regclass AND c.contype = 'f'
                    AND c.confrelid = 'public.repair_processes'::regclass
                    AND c.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attname = 'process_id')]),
         'app_06: process_id no tiene FK a repair_processes';
  ASSERT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'repair_material_consumptions'
                    AND indexdef LIKE '%(process_id)%'),
         'app_06: falta el índice por process_id';
END $$;

COMMIT;

-- Reversa (solo Docker; si la app ya envía el paso, revertir antes su lado):
-- DROP INDEX IF EXISTS public.repair_material_consumptions_process_id_idx;
-- ALTER TABLE public.repair_material_consumptions DROP COLUMN process_id;   -- quita también la FK
