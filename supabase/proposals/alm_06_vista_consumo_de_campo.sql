-- alm_06_vista_consumo_de_campo.sql  (APLICADO en avances-norm-db 2026-12-22; prueba 82 en verde)
-- Etapa 2 de Almacén (spec docs/superpowers/specs/2026-12-22-almacen-consumo-design.md; plan
-- docs/superpowers/plans/2026-12-22-almacen-etapa2.md, tarea 1): vista de consumo de campo para Mi panel de Almacén y su Excel
-- (hoja CONSUMO_REPARACION). SOLO Docker (ensayo en avances-norm-db). Nunca se aplica en Supabase nube.
--
-- Por qué: la vista repair_material_consumption_v se borró el 18-dic; se rehace sobre repair_material_consumptions (tabla de la
-- app de campo) con lo que pide el Excel: fecha local, semana ISO, equipo, reparador, parque, turbina, daño, material y lote.
--
-- 1) private.consumption_damage_label(uuid): N° de informe (repair_damages.repair_number) y tipo de daño (catálogo) de un daño.
--    Almacén lee repair_material_consumptions (warehouse:read) pero no repair_damages (visible_damage_ids no lo incluye y no se le
--    abre: trae comentarios y datos de calidad). SECURITY DEFINER que solo devuelve esas dos etiquetas, y solo a quien ya lee los
--    consumos del daño por la política repair_material_consumptions_select (warehouse:read con el proyecto visible, o miembro del
--    equipo del proyecto); nunca al cliente.
-- 2) Vista public.repair_material_consumption_v (security_invoker = true: la RLS de cada tabla es la del que consulta; los
--    catálogos van con LEFT JOIN para que un nombre no visible no esconda el consumo). Sin anulados (voided).
--    - recorded_on: fecha local America/Mexico_City de recorded_at; iso_year / iso_week: semana ISO (lunes a domingo) de esa fecha
--      (el 02-ene-2027 es semana 53 de 2026).
--    - team_id / team_name: el equipo del técnico que registró (project_technicians.team_id en ese proyecto); «Sin equipo» si no
--      tiene. Misma regla que private.team_material_flows_all() (consumido de team_material_balance y material_weekly_control),
--      para que el Excel y las tarjetas por equipo cuadren.
--    - wind_farm: parque del proyecto (projects_backoffice.wind_farm_id); si el proyecto no lo tiene, el de la turbina.
--    - blade_category: grupo del material (material_groups.name, la «Categoría» del Excel); materials.blade_category si no tiene
--      grupo (hoy blade_category está vacío en todos los materiales).
-- 3) business_parameters.inventory_overdraw_blocked se queda en 0 (las existencias viven en ODOO): se comprueba, no se cambia.
-- Idempotente: se puede volver a correr completa (CREATE OR REPLACE).
--
-- Pruebas: docker/local-db/tests/82_alm_06_vista_consumo_de_campo.sql

BEGIN;

-- 1) Etiquetas del daño para quien ya lee sus consumos ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.consumption_damage_label(p_damage uuid)
RETURNS TABLE (report_no text, damage_type text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT d.repair_number, dt.name
    FROM public.repair_damages d
    LEFT JOIN public.repair_damage_types dt ON dt.id = d.damage_type_id
   WHERE d.id = p_damage
     AND NOT (SELECT private.has_role('client'))
     AND (((SELECT private.has_permission('warehouse', 'read')) AND d.project_id IN (SELECT private.visible_project_ids()))
          OR private.is_project_team_member(d.project_id));
$$;

ALTER FUNCTION private.consumption_damage_label(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.consumption_damage_label(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.consumption_damage_label(uuid) TO authenticated;

-- 2) Vista de consumo de campo -----------------------------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.repair_material_consumption_v WITH (security_invoker = true) AS
SELECT rc.id,
       (rc.recorded_at AT TIME ZONE 'America/Mexico_City')::date                                      AS recorded_on,
       extract(isoyear FROM (rc.recorded_at AT TIME ZONE 'America/Mexico_City')::date)::integer      AS iso_year,
       extract(week FROM (rc.recorded_at AT TIME ZONE 'America/Mexico_City')::date)::integer         AS iso_week,
       rc.project_id,
       p.code                                                                                         AS project_code,
       p.name                                                                                         AS project_name,
       pt.team_id,
       CASE WHEN pt.team_id IS NULL THEN 'Sin equipo' ELSE t.name END                                 AS team_name,
       c.full_name                                                                                    AS repairer,
       coalesce(wf.name, twf.name)                                                                    AS wind_farm,
       wt.name                                                                                        AS turbine,
       rc.damage_id,
       lbl.report_no,
       lbl.damage_type,
       rc.material_id,
       m.code                                                                                         AS material_code,
       m.name                                                                                         AS material_name,
       coalesce(mg.name, m.blade_category)                                                            AS blade_category,
       rc.unit,
       rc.quantity,
       rc.lot_serial,
       rc.comment
  FROM public.repair_material_consumptions rc
  LEFT JOIN public.projects_backoffice p ON p.id = rc.project_id
  LEFT JOIN public.project_technicians pt
         ON pt.project_id = rc.project_id AND pt.collaborator_id = rc.recorded_by AND pt.team_id IS NOT NULL
  LEFT JOIN public.project_teams t ON t.id = pt.team_id
  LEFT JOIN public.collaborators c ON c.id = rc.recorded_by
  LEFT JOIN public.wind_farms wf ON wf.id = p.wind_farm_id
  LEFT JOIN public.wind_turbines wt ON wt.id = rc.turbine_id
  LEFT JOIN public.wind_farms twf ON twf.id = wt.farm_id
  LEFT JOIN public.materials m ON m.id = rc.material_id
  LEFT JOIN public.material_groups mg ON mg.code = m.group_code
  LEFT JOIN LATERAL private.consumption_damage_label(rc.damage_id) lbl ON true
 WHERE NOT rc.voided;

ALTER VIEW public.repair_material_consumption_v OWNER TO postgres;
REVOKE ALL ON public.repair_material_consumption_v FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.repair_material_consumption_v TO authenticated;

-- 3) Seguros ------------------------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  ASSERT coalesce((SELECT value FROM public.business_parameters WHERE code = 'inventory_overdraw_blocked'), 0) = 0,
         'alm_06: business_parameters.inventory_overdraw_blocked no es 0 (las existencias viven en ODOO)';
  ASSERT (SELECT 'security_invoker=true' = ANY (c.reloptions) FROM pg_class c
           WHERE c.oid = 'public.repair_material_consumption_v'::regclass),
         'alm_06: repair_material_consumption_v no quedó security_invoker';
  ASSERT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'repair_material_consumptions'
                    AND policyname = 'repair_material_consumptions_select' AND qual LIKE '%has_role(''client''::text)%'),
         'alm_06: la política repair_material_consumptions_select ya no excluye al cliente (per_11)';
END $$;

COMMIT;

-- Reversa (solo Docker): DROP VIEW public.repair_material_consumption_v; DROP FUNCTION private.consumption_damage_label(uuid);
-- Antes de revertir en la base, revertir también el front de Almacén (T2 de la etapa 2), que lee la vista.
