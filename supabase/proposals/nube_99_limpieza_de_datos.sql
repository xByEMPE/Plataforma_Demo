-- nube_99_limpieza_de_datos.sql
-- Solo Supabase de pruebas, al final de la migración; borra datos — hay respaldo nube_pruebas_antes_migracion_20261229.dump
-- (docker/local-db/backups/, fuera de git). En Docker no se aplica.
-- Último paso (113) de docs/MIGRACION_NUBE_PRUEBAS.md. Ensayado en docs/ENSAYO_MIGRACION_NUBE.md («Limpieza final»).
--
-- Decisión del usuario (29-dic): la nube de pruebas se queda solo con estos datos, «para que no haya detalle»; lo demás se
-- borra. Corrección del mismo día: el detalle de los daños (fotos, procesos y consumos) SE CONSERVA. También el 29-dic: los
-- datos de salud de los colaboradores (collaborator_health) se borran; los contactos de clientes se conservan; la lista de
-- parques se conserva solo en la inspección con drones (project_farms); la de los proyectos de reparación
-- (project_wind_farms) se borra.
--
-- SE CONSERVA (todas las filas):
--   • Colaboradores: collaborators, collaborator_identity, collaborator_technician_roles,
--     collaborator_consents, collaborator_documents, collaborator_trainings (collaborators.user_id queda en NULL al borrar las
--     cuentas).
--   • Puestos: job_positions, job_position_roles, departments, company_roles, technician_roles.
--   • Materiales: materials, material_groups, material_roles, material_brands, material_fabric_weights, measurement_units, brands.
--   • Herramientas: tools, field_tool_kits, field_tool_kit_items.
--   • Daños y su detalle: repair_damages, repair_damage_sections, repair_damage_signoffs, repair_damage_tools,
--     repair_damage_tool_kits, repair_damage_zones, damage_day_progress, project_damage_photos, repair_photos,
--     repair_damage_photos, repair_blade_photos, repair_process_runs, repair_process_run_materials,
--     repair_process_run_material_lots, repair_process_run_measurements, repair_process_run_sides, process_runs,
--     process_run_corrections, repair_material_consumptions, repair_material_usage, repair_material_usage_lots,
--     material_usage_merge_log; photos solo de reparación (context REPAIR o HELPER_ASSIST, o con damage_id).
--   • Catálogos de daños: repair_damage_families, repair_damage_types, repair_damage_type_aliases, repair_locations,
--     repair_processes, repair_photo_types, repair_parameters, repair_process_parameters, repair_process_material_roles,
--     access_methods.
--   • Parques y máquinas: wind_farms, wind_turbines, wind_turbine_blades, wind_turbine_blade_legacy_refs, mx_states,
--     operating_zones, manufacturers, manufacturer_models, components.
--   • Servicios: services, service_profiles. Clientes: companies, wind_farm_clients, company_contacts,
--     client_access_requirements, client_platforms.
--   • Inspección con drones: projects, turbines, blades, captures, findings, project_farms, pilots, instruments,
--     turbine_stitched_images, turbine_section_aliases, "wtgmFile", wtgm_missing_fields, wtgm_photos, private.storage_prefixes;
--     storage.objects no se toca.
--   • Configuración: role_keys, role_permissions, app_modules, module_actions, business_parameters, document_types,
--     equipment_types, hse_checklist_items, hse_form_templates, inventory_adjustment_reasons, kpi_definitions, leave_types,
--     nonconformity_origins, sst_activity_types, vacation_entitlements, hour_adjustment_reasons, uniform_items, courses,
--     sgi_processes, process_form_fields, vehicle_models, equipment, facilities, hse_assets, vehicles, "app-releases",
--     private.admin_registries, private.registry_write_permissions, private.role_project_scopes, legacy_archive.value_map
--     (mapas que usan los disparadores de la normalización) y storage.buckets.
-- SE CONSERVA EN PARTE (lo que piden las filas conservadas):
--   • projects_backoffice: los proyectos de los daños, fotos, consumos, avances y repartos conservados (solo la fila).
--   • project_teams: los equipos a los que apunta un daño o un reporte conservado (repair_damages.team_id).
--   • project_turbines: en los proyectos conservados, solo los aerogeneradores bloqueados por tener daños o capturas
--     (private.project_locked_turbine_ids; la regla de ops_11 no deja quitarlos).
--   • daily_reports: solo los que referencia una foto o un avance de daño conservado (sin sus hijos).
--   • stored_files: solo los que referencia el expediente o el equipo conservado.
-- SE BORRA: todo lo demás de public (bitácora audit_logs, datos de salud collaborator_health, personal en proyectos, roles de proyecto, reportes, HSE, tickets,
-- avisos, KPI, vacaciones, almacén, vehículos asignados, informes…), las 5 cuentas de auth.users (en cascada staff_members,
-- user_roles, user_profiles, staff_invitations, user_modules, project_access), private.alert_log y las copias de
-- legacy_archive (salvo value_map).
--
-- Seguros: aborta si hay una tabla de public sin clasificar aquí, si una tabla conservada pierde una sola fila, si una tabla
-- clave queda vacía o si queda algo en las tablas que se borran.
-- Todo en una transacción: si algo falla, no borra nada.

BEGIN;
SET LOCAL statement_timeout = 0;

-- 0) Clasificación de las tablas de public ----------------------------------------------------------------------------
CREATE TEMP TABLE n99_clase (tabla text PRIMARY KEY, clase text NOT NULL) ON COMMIT DROP;
INSERT INTO n99_clase
SELECT t, 'conservar' FROM unnest(ARRAY[
  'collaborators', 'collaborator_identity', 'collaborator_technician_roles', 'collaborator_consents',
  'collaborator_documents', 'collaborator_trainings',
  'job_positions', 'job_position_roles', 'departments', 'company_roles', 'technician_roles',
  'materials', 'material_groups', 'material_roles', 'material_brands', 'material_fabric_weights', 'measurement_units', 'brands',
  'tools', 'field_tool_kits', 'field_tool_kit_items',
  'repair_damages', 'repair_damage_sections', 'repair_damage_signoffs', 'repair_damage_tools', 'repair_damage_tool_kits',
  'repair_damage_zones', 'damage_day_progress', 'project_damage_photos', 'repair_photos', 'repair_damage_photos',
  'repair_blade_photos', 'repair_process_runs', 'repair_process_run_materials', 'repair_process_run_material_lots',
  'repair_process_run_measurements', 'repair_process_run_sides', 'process_runs', 'process_run_corrections',
  'repair_material_consumptions', 'repair_material_usage', 'repair_material_usage_lots', 'material_usage_merge_log',
  'repair_damage_families', 'repair_damage_types', 'repair_damage_type_aliases', 'repair_locations', 'repair_processes',
  'repair_photo_types', 'repair_parameters', 'repair_process_parameters', 'repair_process_material_roles', 'access_methods',
  'wind_farms', 'wind_turbines', 'wind_turbine_blades', 'wind_turbine_blade_legacy_refs', 'mx_states', 'operating_zones',
  'manufacturers', 'manufacturer_models', 'components',
  'services', 'service_profiles', 'companies', 'wind_farm_clients', 'company_contacts', 'client_access_requirements',
  'client_platforms',
  'projects', 'turbines', 'blades', 'captures', 'findings', 'project_farms', 'pilots', 'instruments',
  'turbine_stitched_images', 'turbine_section_aliases', 'wtgmFile', 'wtgm_missing_fields', 'wtgm_photos',
  'role_keys', 'role_permissions', 'app_modules', 'module_actions', 'business_parameters', 'document_types', 'equipment_types',
  'hse_checklist_items', 'hse_form_templates', 'inventory_adjustment_reasons', 'kpi_definitions', 'leave_types',
  'nonconformity_origins', 'sst_activity_types', 'vacation_entitlements', 'hour_adjustment_reasons', 'uniform_items', 'courses',
  'sgi_processes', 'process_form_fields', 'vehicle_models', 'equipment', 'facilities', 'hse_assets', 'vehicles', 'app-releases'
]) AS t
UNION ALL SELECT t, 'parcial' FROM unnest(ARRAY[
  'projects_backoffice', 'project_teams', 'project_turbines', 'photos', 'daily_reports', 'stored_files']) AS t
UNION ALL SELECT t, 'por_cuentas' FROM unnest(ARRAY[
  'staff_members', 'user_roles', 'user_profiles', 'staff_invitations', 'user_modules', 'project_access']) AS t
UNION ALL SELECT t, 'borrar' FROM unnest(ARRAY[
  'audit_logs', 'collaborator_health', 'controlled_document_versions', 'controlled_documents', 'corrective_action_files',
  'corrective_action_reschedules', 'corrective_actions', 'customer_complaints', 'daily_report_adjustments', 'daily_report_crew',
  'daily_report_milestones', 'daily_report_segments', 'daily_report_time_totals', 'disciplinary_notices',
  'equipment_assignments', 'equipment_checks', 'hse_anchor_installations', 'hse_checklist_answers',
  'hse_extinguisher_inspections', 'hse_ppe_replacement_items', 'hse_rope_inspections', 'hse_safety_talk_attendees',
  'hse_safety_talks', 'hse_submission_photos', 'hse_vital_signs', 'hse_vehicle_inspections', 'hse_submissions',
  'hse_team_assets', 'inventory_adjustment_items', 'inventory_adjustments', 'kpi_report_signoffs', 'kpi_monthly_reports',
  'kpi_monthly_snapshots', 'leave_request_approvals', 'leave_requests', 'nonconformity_causes', 'safety_incident_injuries',
  'safety_incident_people', 'safety_incidents', 'nonconformities', 'notifications', 'warehouse_receipt_items',
  'warehouse_receipts', 'odoo_requisitions', 'personnel_replacements', 'planning_drafts', 'planning_versions',
  'project_members', 'project_non_working_days', 'project_role_event_members', 'project_role_events',
  'project_team_turbines', 'project_technicians', 'project_wind_farms', 'report_signatures', 'role_assignments',
  'service_ratings', 'service_report_drafts', 'service_report_observations', 'service_report_versions', 'service_reports',
  'sst_calendar_events', 'staffing_request_hires', 'staffing_requests', 'team_material_movement_items',
  'team_material_movement_pieces', 'team_material_movements', 'team_weekly_notes', 'ticket_attachments', 'ticket_comments',
  'tickets', 'training_plan_items', 'training_plans', 'uniform_deliveries', 'vehicle_assignments', 'vehicle_documents',
  'vehicle_insurance_policies', 'vehicle_services', 'weekly_report_signoffs']) AS t;

DO $$
DECLARE v text;
BEGIN
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v
    FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
     AND NOT EXISTS (SELECT 1 FROM n99_clase k WHERE k.tabla = c.relname);
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'nube_99: tablas de public sin clasificar (decidir si se conservan o se borran): %', v;
  END IF;
  SELECT string_agg(k.tabla, ', ') INTO v FROM n99_clase k WHERE to_regclass(format('public.%I', k.tabla)) IS NULL;
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'nube_99: tablas clasificadas que no existen (¿falta aplicar algo?): %', v;
  END IF;
END $$;

-- Conteos de antes (para los avisos y el seguro de «no se pierde nada de lo conservado»)
CREATE TEMP TABLE n99_antes ON COMMIT DROP AS
SELECT k.tabla, k.clase,
       (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', k.tabla), false, true, '')))[1]::text::bigint AS filas
  FROM n99_clase k;

CREATE FUNCTION pg_temp.n99_borrar(p_etiqueta text, p_sql text) RETURNS bigint LANGUAGE plpgsql AS $f$
DECLARE n bigint;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'nube_99: % → % filas borradas', p_etiqueta, n;
  RETURN n;
END $f$;

-- 1) Lo que piden las filas conservadas ----------------------------------------------------------------------------------
CREATE TEMP TABLE n99_fotos ON COMMIT DROP AS
  SELECT id FROM public.photos WHERE context IN ('REPAIR', 'HELPER_ASSIST') OR damage_id IS NOT NULL;
CREATE TEMP TABLE n99_reportes ON COMMIT DROP AS
  SELECT report_id AS id FROM public.photos WHERE id IN (SELECT id FROM n99_fotos) AND report_id IS NOT NULL
  UNION SELECT report_id FROM public.damage_day_progress WHERE report_id IS NOT NULL;
CREATE TEMP TABLE n99_equipos ON COMMIT DROP AS
  SELECT team_id AS id FROM public.repair_damages WHERE team_id IS NOT NULL
  UNION SELECT team_id FROM public.daily_reports WHERE id IN (SELECT id FROM n99_reportes) AND team_id IS NOT NULL;
CREATE TEMP TABLE n99_proyectos ON COMMIT DROP AS
  SELECT project_id AS id FROM public.repair_damages
  UNION SELECT project_id FROM public.repair_photos WHERE project_id IS NOT NULL
  UNION SELECT project_id FROM public.repair_blade_photos WHERE project_id IS NOT NULL
  UNION SELECT project_id FROM public.photos WHERE id IN (SELECT id FROM n99_fotos) AND project_id IS NOT NULL
  UNION SELECT project_id FROM public.repair_material_consumptions WHERE project_id IS NOT NULL
  UNION SELECT project_id FROM public.damage_day_progress WHERE project_id IS NOT NULL
  UNION SELECT project_id FROM public.project_damage_photos WHERE project_id IS NOT NULL
  UNION SELECT project_id FROM public.daily_reports WHERE id IN (SELECT id FROM n99_reportes)
  UNION SELECT project_id FROM public.project_teams WHERE id IN (SELECT id FROM n99_equipos);
CREATE TEMP TABLE n99_archivos ON COMMIT DROP AS
  SELECT file_id AS id FROM public.collaborator_consents WHERE file_id IS NOT NULL
  UNION SELECT file_id FROM public.collaborator_documents WHERE file_id IS NOT NULL
  UNION SELECT file_id FROM public.collaborator_trainings WHERE file_id IS NOT NULL
  UNION SELECT certificate_file_id FROM public.equipment WHERE certificate_file_id IS NOT NULL;

-- 2) Registros y detalle que se borran (hijos antes que padres) --------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'collaborator_health', 'controlled_document_versions', 'controlled_documents', 'corrective_action_files', 'corrective_action_reschedules',
    'corrective_actions', 'customer_complaints', 'daily_report_adjustments', 'daily_report_crew', 'daily_report_milestones',
    'daily_report_segments', 'daily_report_time_totals', 'disciplinary_notices', 'equipment_assignments', 'equipment_checks',
    'hse_anchor_installations', 'hse_checklist_answers', 'hse_extinguisher_inspections', 'hse_ppe_replacement_items',
    'hse_rope_inspections', 'hse_safety_talk_attendees', 'hse_safety_talks', 'hse_submission_photos', 'hse_vital_signs',
    'hse_vehicle_inspections', 'hse_submissions', 'hse_team_assets', 'inventory_adjustment_items', 'inventory_adjustments',
    'kpi_report_signoffs', 'kpi_monthly_reports', 'kpi_monthly_snapshots', 'leave_request_approvals', 'leave_requests',
    'nonconformity_causes', 'safety_incident_injuries', 'safety_incident_people', 'safety_incidents', 'nonconformities',
    'notifications', 'warehouse_receipt_items', 'warehouse_receipts', 'odoo_requisitions', 'personnel_replacements',
    'planning_drafts', 'planning_versions', 'project_members', 'project_non_working_days', 'project_role_event_members',
    'project_role_events', 'project_team_turbines', 'project_technicians', 'project_wind_farms', 'report_signatures',
    'role_assignments', 'service_ratings', 'service_report_drafts', 'service_report_observations', 'service_report_versions',
    'service_reports', 'sst_calendar_events', 'staffing_request_hires', 'staffing_requests', 'team_material_movement_items',
    'team_material_movement_pieces', 'team_material_movements', 'team_weekly_notes', 'ticket_attachments', 'ticket_comments',
    'tickets', 'training_plan_items', 'training_plans', 'uniform_deliveries', 'vehicle_assignments', 'vehicle_documents',
    'vehicle_insurance_policies', 'vehicle_services', 'weekly_report_signoffs']
  LOOP
    PERFORM pg_temp.n99_borrar(t, format('DELETE FROM public.%I', t));
  END LOOP;
END $$;

-- 3) Tablas que se conservan en parte -----------------------------------------------------------------------------------
SELECT pg_temp.n99_borrar('photos (fuera de reparación)',
  'DELETE FROM public.photos WHERE id NOT IN (SELECT id FROM n99_fotos)');
SELECT pg_temp.n99_borrar('daily_reports (sin foto ni avance conservado)',
  'DELETE FROM public.daily_reports WHERE id NOT IN (SELECT id FROM n99_reportes)');
SELECT pg_temp.n99_borrar('project_turbines (no bloqueados, de proyectos conservados)',
  'DELETE FROM public.project_turbines pt WHERE pt.project_id IN (SELECT id FROM n99_proyectos)
     AND NOT (pt.turbine_id = ANY (private.project_locked_turbine_ids(pt.project_id)))');
SELECT pg_temp.n99_borrar('project_teams (sin daño ni reporte conservado)',
  'DELETE FROM public.project_teams WHERE id NOT IN (SELECT id FROM n99_equipos)');
SELECT pg_temp.n99_borrar('projects_backoffice (sin daño ni detalle conservado; en cascada sus aerogeneradores)',
  'DELETE FROM public.projects_backoffice WHERE id NOT IN (SELECT id FROM n99_proyectos)');

-- 4) Cuentas: las 5 de auth.users (en cascada staff_members, user_roles, user_profiles, user_modules, project_access…) -----
SELECT pg_temp.n99_borrar('auth.users (cuentas)', 'DELETE FROM auth.users');
SELECT pg_temp.n99_borrar('stored_files (sin referencia conservada)',
  'DELETE FROM public.stored_files WHERE id NOT IN (SELECT id FROM n99_archivos)');

-- 5) private y legacy_archive ---------------------------------------------------------------------------------------------
SELECT pg_temp.n99_borrar('private.alert_log', 'DELETE FROM private.alert_log');
DO $$
DECLARE t text; n bigint;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c
            WHERE c.relnamespace = 'legacy_archive'::regnamespace AND c.relkind = 'r' AND c.relname <> 'value_map'
            ORDER BY c.relname LOOP
    EXECUTE format('SELECT count(*) FROM legacy_archive.%I', t) INTO n;
    IF n > 0 THEN
      EXECUTE format('TRUNCATE legacy_archive.%I', t);
      RAISE NOTICE 'nube_99: legacy_archive.% → % filas borradas', t, n;
    END IF;
  END LOOP;
END $$;

-- 6) Bitácora: al final, para que se lleve también lo que escribieron los pasos de arriba. Su disparador impide borrar
--    renglones; se apaga solo durante este DELETE (dentro de la transacción).
ALTER TABLE public.audit_logs DISABLE TRIGGER audit_logs_block_row_mutation;
SELECT pg_temp.n99_borrar('audit_logs', 'DELETE FROM public.audit_logs');
ALTER TABLE public.audit_logs ENABLE TRIGGER audit_logs_block_row_mutation;

-- 7) Seguros ------------------------------------------------------------------------------------------------------------
DO $$
DECLARE r record; n bigint; v text := '';
BEGIN
  FOR r IN SELECT * FROM n99_antes ORDER BY tabla LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', r.tabla) INTO n;
    IF r.clase = 'conservar' AND n <> r.filas THEN
      v := v || format(' %s (%s → %s)', r.tabla, r.filas, n);
    ELSIF r.clase IN ('borrar', 'por_cuentas') AND n <> 0 THEN
      v := v || format(' %s (quedan %s)', r.tabla, n);
    END IF;
    IF r.filas <> n THEN
      RAISE NOTICE 'nube_99: resumen % [%]: % → %', r.tabla, r.clase, r.filas, n;
    END IF;
  END LOOP;
  IF v <> '' THEN
    RAISE EXCEPTION 'nube_99: conteos fuera de lo esperado:%', v;
  END IF;

  FOR r IN SELECT unnest(ARRAY['collaborators', 'job_positions', 'job_position_roles', 'materials', 'tools', 'field_tool_kits',
                               'field_tool_kit_items', 'repair_damages', 'repair_photos', 'repair_process_runs',
                               'repair_material_usage', 'repair_damage_types', 'projects_backoffice', 'wind_farms',
                               'wind_turbines', 'services', 'service_profiles', 'components', 'companies', 'projects',
                               'captures', 'role_keys', 'role_permissions']) AS tabla LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', r.tabla) INTO n;
    IF n = 0 THEN RAISE EXCEPTION 'nube_99: la tabla conservada % quedó vacía', r.tabla; END IF;
  END LOOP;

  ASSERT (SELECT count(*) FROM auth.users) = 0, 'nube_99: quedan cuentas en auth.users';
  ASSERT NOT EXISTS (SELECT 1 FROM public.repair_damages d WHERE d.team_id IS NOT NULL
                      AND NOT EXISTS (SELECT 1 FROM public.project_teams t WHERE t.id = d.team_id)),
         'nube_99: un daño perdió su equipo';
  ASSERT (SELECT count(*) FROM legacy_archive.value_map) > 0, 'nube_99: se vació legacy_archive.value_map';
END $$;

COMMIT;
