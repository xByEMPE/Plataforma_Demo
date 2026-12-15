-- Consumo de materiales por daño en reparación de palas.
-- 1) Catálogo public.materials: clave, unidad fija, presentación comercial, categoría de pala y bandera de activo.
-- 2) Tabla nueva public.repair_material_consumptions (NO toca la tabla anterior public.repair_material_usage, de Salvacon).
-- 3) Vista public.repair_material_consumption_v (security_invoker: respeta el RLS de la tabla).
-- Requiere el esquema F5 (public.repair_damages, repair_damage_types) y private.can_write_project / private.is_staff.
-- Idempotente. El CHECK de categoría de materials (incluye 'fabric' desde F5) no se toca.
SET LOCAL search_path = public;

-- ============================== 1) Catálogo de materiales ==============================
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS code text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS unit text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS commercial_presentation text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS blade_category text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS materials_code_key ON public.materials (code);

ALTER TABLE public.materials DROP CONSTRAINT IF EXISTS materials_unit_check;
ALTER TABLE public.materials ADD CONSTRAINT materials_unit_check
  CHECK (unit IS NULL OR unit IN ('pza', 'm', 'kg', 'lts', 'galones', 'rollos', 'caja'));

COMMENT ON COLUMN public.materials.code IS 'Clave MAT del almacén (única)';
COMMENT ON COLUMN public.materials.unit IS 'Unidad fija del material (pza, m, kg, lts, galones, rollos, caja); NULL = sin unidad definida';
COMMENT ON COLUMN public.materials.commercial_presentation IS 'Presentación comercial (p. ej. "bote 1 gal")';
COMMENT ON COLUMN public.materials.blade_category IS 'Categoría del material en reparación de palas';

-- ============================== 2) Consumos ==============================
CREATE TABLE IF NOT EXISTS public.repair_material_consumptions (
  id uuid PRIMARY KEY,
  source text NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'excel_almacen')),
  damage_id uuid REFERENCES public.repair_damages(id),
  project_id uuid REFERENCES public.projects_backoffice(id),
  turbine_id uuid,
  material_id uuid NOT NULL REFERENCES public.materials(id),
  quantity numeric(12,4) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL CHECK (unit IN ('pza', 'm', 'kg', 'lts', 'galones', 'rollos', 'caja')),
  lot_serial text,
  comment text,
  photo_id uuid,
  photo_storage_path text,
  recorded_by uuid,
  recorded_by_name text,
  recorded_at timestamptz NOT NULL,
  voided boolean NOT NULL DEFAULT false,
  voided_at timestamptz,
  voided_by uuid,
  legacy_park text,
  legacy_turbine text,
  legacy_damage_type text,
  legacy_report_no text,
  legacy_started_on date,
  legacy_finished_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT repair_material_consumptions_damage_or_excel CHECK (damage_id IS NOT NULL OR source = 'excel_almacen'));

-- Una fila anulada siempre dice cuándo (idempotente: también se aplica si la tabla ya existía).
ALTER TABLE public.repair_material_consumptions DROP CONSTRAINT IF EXISTS repair_material_consumptions_void_needs_timestamp;
ALTER TABLE public.repair_material_consumptions ADD CONSTRAINT repair_material_consumptions_void_needs_timestamp
  CHECK (NOT voided OR voided_at IS NOT NULL);

COMMENT ON TABLE public.repair_material_consumptions IS 'Material consumido por daño de reparación de palas (app de campo) e histórico del Excel del almacén (source = excel_almacen). No se borra: se anula (voided).';
COMMENT ON COLUMN public.repair_material_consumptions.damage_id IS 'NULL solo en filas del Excel del almacén, que identifican la reparación por parque/turbina/tipo de daño/informe (columnas legacy_*)';
COMMENT ON COLUMN public.repair_material_consumptions.photo_id IS 'Foto opcional del consumo; vive en la propia fila, no en repair_photos';

CREATE INDEX IF NOT EXISTS repair_material_consumptions_damage_idx ON public.repair_material_consumptions (damage_id);
CREATE INDEX IF NOT EXISTS repair_material_consumptions_material_idx ON public.repair_material_consumptions (material_id);
CREATE INDEX IF NOT EXISTS repair_material_consumptions_project_idx ON public.repair_material_consumptions (project_id);
CREATE INDEX IF NOT EXISTS repair_material_consumptions_recorded_idx ON public.repair_material_consumptions (recorded_at);

-- RLS: lectura para staff; alta/edición con permiso de escritura en el proyecto y mientras el daño no esté finalizado; sin DELETE.
ALTER TABLE public.repair_material_consumptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS repair_material_consumptions_select ON public.repair_material_consumptions;
CREATE POLICY repair_material_consumptions_select ON public.repair_material_consumptions FOR SELECT TO authenticated
  USING (private.is_staff());
-- Regla única de escritura (SECURITY DEFINER: no depende del RLS de repair_damages, que solo lee staff; service_ai escribe sin ser staff).
-- Solo filas de la app, con el daño existente, del mismo proyecto, no finalizado, y con permiso de escritura en el proyecto.
-- Las filas excel_almacen las cargan postgres/service_role (saltan el RLS): authenticated nunca las escribe.
CREATE OR REPLACE FUNCTION private.can_write_consumption(p_project_id uuid, p_damage_id uuid, p_source text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT p_source = 'app'
    AND EXISTS (SELECT 1 FROM public.repair_damages d
                WHERE d.id = p_damage_id AND d.project_id = p_project_id AND d.status <> 'finalizado')
    AND private.can_write_project(p_project_id);
$$;
REVOKE ALL ON FUNCTION private.can_write_consumption(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_write_consumption(uuid, uuid, text) TO authenticated;

-- Nombre del colaborador (solo full_name): collaborators solo la leen quienes tienen el registro de RH.
-- Solo staff (mismo criterio que la política SELECT de la tabla): para cualquier otro llamador devuelve NULL, de modo que la
-- función no sirve para enumerar nombres de colaboradores por id. service_role no es staff: la vista le muestra recorded_by_name.
CREATE OR REPLACE FUNCTION private.collaborator_display_name(p_id uuid) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$ SELECT CASE WHEN private.is_staff() THEN (SELECT full_name FROM public.collaborators WHERE id = p_id) END; $$;
REVOKE ALL ON FUNCTION private.collaborator_display_name(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.collaborator_display_name(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.collaborator_display_name(uuid) TO service_role;

DROP POLICY IF EXISTS repair_material_consumptions_insert ON public.repair_material_consumptions;
CREATE POLICY repair_material_consumptions_insert ON public.repair_material_consumptions FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.can_write_consumption(project_id, damage_id, source)));
DROP POLICY IF EXISTS repair_material_consumptions_update ON public.repair_material_consumptions;
CREATE POLICY repair_material_consumptions_update ON public.repair_material_consumptions FOR UPDATE TO authenticated
  USING ((SELECT private.can_write_consumption(project_id, damage_id, source)))
  WITH CHECK ((SELECT private.can_write_consumption(project_id, damage_id, source)));

REVOKE ALL ON public.repair_material_consumptions FROM anon;
REVOKE ALL ON public.repair_material_consumptions FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.repair_material_consumptions TO authenticated;
GRANT ALL ON public.repair_material_consumptions TO service_role;

DROP TRIGGER IF EXISTS update_repair_material_consumptions_modtime ON public.repair_material_consumptions;
CREATE TRIGGER update_repair_material_consumptions_modtime BEFORE UPDATE ON public.repair_material_consumptions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS audit_capture_row_changes ON public.repair_material_consumptions;
CREATE TRIGGER audit_capture_row_changes AFTER INSERT OR UPDATE OR DELETE ON public.repair_material_consumptions
  FOR EACH ROW EXECUTE FUNCTION private.audit_row_change();

-- ============================== 3) Vista ==============================
-- Filas de la app: fechas = primer/último día con consumo del daño (sobre las filas no anuladas); parque, turbina, tipo de daño
-- e informe salen de repair_damages. Filas del Excel: columnas legacy_*. started_on/finished_on usan la fecha local (America/Mexico_City) de recorded_at.
-- damage_code = posición de pala + nº de reparación (p. ej. "B-INF-4501"); NULL en filas del Excel.
CREATE OR REPLACE VIEW public.repair_material_consumption_v WITH (security_invoker = true) AS
SELECT
  c.id,
  c.source,
  c.project_id,
  CASE WHEN c.source = 'app' THEN min((c.recorded_at AT TIME ZONE 'America/Mexico_City')::date) OVER (PARTITION BY c.damage_id) ELSE c.legacy_started_on END AS started_on,
  CASE WHEN c.source = 'app' THEN max((c.recorded_at AT TIME ZONE 'America/Mexico_City')::date) OVER (PARTITION BY c.damage_id) ELSE c.legacy_finished_on END AS finished_on,
  coalesce(private.collaborator_display_name(c.recorded_by), c.recorded_by_name) AS repairer,
  CASE WHEN c.source = 'app' THEN wf.name ELSE c.legacy_park END AS wind_farm,
  CASE WHEN c.source = 'app' THEN coalesce(wt.name, d.legacy_turbine_name) ELSE c.legacy_turbine END AS turbine,
  CASE WHEN c.source = 'app' THEN concat_ws('-', d.blade_position::text, d.repair_number) END AS damage_code,
  CASE WHEN c.source = 'app' THEN dt.name ELSE c.legacy_damage_type END AS damage_type,
  CASE WHEN c.source = 'app' THEN d.repair_number ELSE c.legacy_report_no END AS report_no,
  m.code AS material_code,
  m.name AS material_name,
  m.blade_category,
  c.quantity,
  c.unit,
  c.lot_serial,
  c.comment,
  c.recorded_at
FROM public.repair_material_consumptions c
JOIN public.materials m ON m.id = c.material_id
LEFT JOIN public.repair_damages d ON d.id = c.damage_id
LEFT JOIN public.wind_farms wf ON wf.id = d.wind_farm_id
LEFT JOIN public.wind_turbines wt ON wt.id = d.turbine_id
LEFT JOIN public.repair_damage_types dt ON dt.id = d.damage_type_id
WHERE NOT c.voided;

COMMENT ON VIEW public.repair_material_consumption_v IS 'Consumos de materiales no anulados, con parque/turbina/daño resueltos. security_invoker: aplica el RLS de las tablas al usuario que consulta.';

REVOKE ALL ON public.repair_material_consumption_v FROM anon;
GRANT SELECT ON public.repair_material_consumption_v TO authenticated;
GRANT ALL ON public.repair_material_consumption_v TO service_role;
