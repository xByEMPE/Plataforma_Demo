-- ops_10_danos_en_aerogeneradores_del_proyecto.sql  (SOLO Docker; nunca la nube sin aprobación)
-- Petición del usuario (29-dic): «Capturar daño» solo con los aerogeneradores elegidos en el paso 3 del asistente.
-- Depende de ops_07 (daños) y ops_09 (project_turbines).
--
-- Qué hace: create_project_damages y update_project_damage validan cada daño con private.project_damage_fields (ops_07); ahí vive
-- la regla del aerogenerador, así que solo se cambia esa función (las dos RPC no se tocan). Además de ser del parque del
-- proyecto, el aerogenerador debe estar en project_turbines del proyecto CUANDO el proyecto tiene alguno; si no tiene ninguno
-- (proyectos viejos) se mantiene la regla de antes. Mensaje (P0001): «El aerogenerador no es del proyecto».
-- Al corregir un daño, el aerogenerador que ya tiene también se revisa contra project_turbines.
-- Idempotente (CREATE OR REPLACE; conserva permisos). Con verificación previa y verificación final.
--
-- Reversa: volver a aplicar private.project_damage_fields de ops_07 (es decir, esta función sin el bloque «ops_10»).

BEGIN;

DO $$
BEGIN
  ASSERT to_regprocedure('private.project_damage_fields(uuid,uuid,jsonb)') IS NOT NULL, 'falta private.project_damage_fields (ops_07)';
  ASSERT to_regprocedure('public.create_project_damages(uuid,jsonb)') IS NOT NULL, 'falta create_project_damages (ops_07)';
  ASSERT to_regprocedure('public.update_project_damage(uuid,jsonb)') IS NOT NULL, 'falta update_project_damage (ops_07)';
  ASSERT to_regclass('public.project_turbines') IS NOT NULL, 'falta project_turbines (ops_09)';
END $$;

CREATE OR REPLACE FUNCTION private.project_damage_fields(p_project uuid, p_farm uuid, p_item jsonb)
 RETURNS repair_damages
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v public.repair_damages;
  v_key text;
  v_side text;
BEGIN
  IF p_item IS NULL OR jsonb_typeof(p_item) <> 'object' THEN
    RAISE EXCEPTION 'Cada daño debe ser un objeto' USING ERRCODE = 'P0001';
  END IF;
  SELECT k INTO v_key FROM jsonb_object_keys(p_item) k
   WHERE k <> ALL (ARRAY['turbine_id', 'blade_position', 'location_id', 'damage_type_id', 'severity', 'length_mm', 'width_mm',
                         'radius_start_mm', 'radius_end_mm', 'team_id', 'source_finding_id'])
   ORDER BY k LIMIT 1;
  IF v_key IS NOT NULL THEN RAISE EXCEPTION 'Campo desconocido en el daño: %', v_key USING ERRCODE = 'P0001'; END IF;

  v.turbine_id := private.try_uuid(p_item ->> 'turbine_id');
  IF v.turbine_id IS NULL OR p_farm IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.wind_turbines wt WHERE wt.id = v.turbine_id AND wt.farm_id = p_farm) THEN
    RAISE EXCEPTION 'El aerogenerador no es del parque del proyecto' USING ERRCODE = 'P0001';
  END IF;
  -- ops_10: si el proyecto ya eligió sus aerogeneradores (paso 3), el daño solo puede ser de uno de ellos
  IF EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p_project)
     AND NOT EXISTS (SELECT 1 FROM public.project_turbines pt WHERE pt.project_id = p_project AND pt.turbine_id = v.turbine_id) THEN
    RAISE EXCEPTION 'El aerogenerador no es del proyecto' USING ERRCODE = 'P0001';
  END IF;

  IF coalesce(p_item ->> 'blade_position', '') NOT IN ('A', 'B', 'C') THEN
    RAISE EXCEPTION 'La pala debe ser A, B o C' USING ERRCODE = 'P0001';
  END IF;
  v.blade_position := (p_item ->> 'blade_position')::public.blade_position_enum;

  IF coalesce(p_item ->> 'location_id', '') !~ '^[0-9]{1,4}$' THEN
    RAISE EXCEPTION 'La sección de la pala no es válida' USING ERRCODE = 'P0001';
  END IF;
  SELECT l.id, l.side INTO v.location_id, v_side FROM public.repair_locations l WHERE l.id = (p_item ->> 'location_id')::smallint;
  IF NOT FOUND THEN RAISE EXCEPTION 'La sección de la pala no es válida' USING ERRCODE = 'P0001'; END IF;
  v.shell_side := CASE WHEN v_side IN ('LW', 'WW') THEN v_side END;
  v.edge_side := CASE WHEN v_side IN ('LE', 'TE') THEN v_side END;

  v.damage_type_id := private.try_uuid(p_item ->> 'damage_type_id');
  IF v.damage_type_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.repair_damage_types t WHERE t.id = v.damage_type_id AND t.is_active) THEN
    RAISE EXCEPTION 'El tipo de daño no existe o no está activo' USING ERRCODE = 'P0001';
  END IF;

  IF coalesce(p_item ->> 'severity', '') !~ '^[1-5]$' THEN
    RAISE EXCEPTION 'La categoría debe ser de 1 a 5' USING ERRCODE = 'P0001';
  END IF;
  v.severity := (p_item ->> 'severity')::smallint;

  v.length_mm := private.damage_measure(p_item, 'length_mm');
  v.width_mm := private.damage_measure(p_item, 'width_mm');
  v.radius_start_mm := private.damage_measure(p_item, 'radius_start_mm');
  v.radius_end_mm := private.damage_measure(p_item, 'radius_end_mm');
  IF v.radius_end_mm < v.radius_start_mm THEN
    RAISE EXCEPTION 'El radio final no puede ser menor que el inicial' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(p_item -> 'team_id') IS DISTINCT FROM 'null' AND p_item ? 'team_id' THEN
    v.team_id := private.try_uuid(p_item ->> 'team_id');
    IF v.team_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.project_teams pt
                                         WHERE pt.id = v.team_id AND pt.project_id = p_project AND pt.is_active) THEN
      RAISE EXCEPTION 'El equipo no es un equipo activo de este proyecto' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN v;
END $function$;

DO $$
BEGIN
  ASSERT position('El aerogenerador no es del proyecto' IN pg_get_functiondef('private.project_damage_fields(uuid,uuid,jsonb)'::regprocedure)) > 0,
         'V1 la validación del aerogenerador no quedó';
  ASSERT position('project_damage_fields' IN pg_get_functiondef('public.create_project_damages(uuid,jsonb)'::regprocedure)) > 0
     AND position('project_damage_fields' IN pg_get_functiondef('public.update_project_damage(uuid,jsonb)'::regprocedure)) > 0,
         'V2 las RPC ya no usan la validación común';
END $$;

COMMIT;
