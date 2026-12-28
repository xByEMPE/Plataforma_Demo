-- base_04_sin_truncate_para_usuarios.sql  (APLICADO en avances-norm-db el 2026-12-28; prueba 88 en verde)
-- Seguridad: los usuarios de la app (anon y authenticated) ya no pueden vaciar tablas (TRUNCATE), ni crear triggers o
-- llaves foráneas sobre ellas, ni lanzar mantenimiento pesado (MAINTAIN: VACUUM FULL, CLUSTER, REINDEX, REFRESH).
-- SOLO Docker (ensayo en avances-norm-db). En la nube solo con aprobación explícita (ver docs/ENTREGA.md).
--
-- Por qué:
--   Los privilegios por omisión estilo Supabase del esquema public (migración 20261019150000_esquema.sql:
--   «ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated») dan a cada
--   tabla nueva arwdDxtm a anon y authenticated. Varias propuestas ya cambiaron los permisos de sus tablas, pero al
--   28-dic quedaban en public 50 tablas (y 22 vistas) con TRUNCATE para authenticated y 11 tablas con TRUNCATE para anon
--   (repair_damages, collaborators, materials, projects_backoffice, company_contacts, wind_turbine_blades, user_modules,
--   vehicles…), y 146 tablas con MAINTAIN para authenticated. TRUNCATE salta la RLS: cualquier usuario con sesión
--   (también un cliente) podía vaciar esas tablas por cualquier camino de SQL que llegue a TRUNCATE (PostgREST no lo
--   expone, pero sí una función, un endpoint futuro o una conexión filtrada). TRIGGER deja crear triggers en la tabla
--   (con cualquier función de trigger que el rol pueda ejecutar) y REFERENCES, llaves foráneas que la bloquean.
--
-- Qué hace:
--   1) Toma una foto de todos los permisos de las relaciones de public (salvo los que se quitan).
--   2) En cada tabla, tabla particionada, vista, vista materializada y tabla foránea de public:
--      REVOKE TRUNCATE, REFERENCES, TRIGGER[, MAINTAIN] ... FROM PUBLIC, anon, authenticated.
--   3) ALTER DEFAULT PRIVILEGES de postgres (y de supabase_admin si existe y el rol actual puede actuar por él)
--      IN SCHEMA public REVOKE lo mismo ON TABLES: las tablas nuevas ya no lo reciben. Si un rol tiene además una entrada
--      global (sin esquema) que lo dé, también se quita (la de esquema no puede quitar lo que da la global).
--   4) Bloque de seguros (ASSERT): ninguna relación de public da esos privilegios a anon/authenticated/PUBLIC; los
--      privilegios por omisión de los dueños tratados tampoco; y el resto de los permisos (SELECT/INSERT/UPDATE/DELETE de
--      los usuarios, todo lo de postgres y service_role) quedó idéntico a la foto del paso 1.
--
-- DECISIONES (tomadas):
--   D1 Ninguna propuesta ni función depende de que anon/authenticated tengan TRUNCATE, REFERENCES, TRIGGER o MAINTAIN
--      (revisado el 28-dic: ninguna función de public/private hace TRUNCATE, CREATE TRIGGER, LOCK, REFRESH, VACUUM ni crea
--      llaves foráneas; las únicas menciones son pruebas que exigen que NO los tengan: 19, 21, 84 y 87). Se quitan todos.
--   D2 MAINTAIN (PostgreSQL 17+) se suma a lo pedido: es de la misma familia (VACUUM FULL/CLUSTER/REINDEX toman bloqueos
--      exclusivos sobre la tabla) y la app no lo usa. En un servidor < 17 el privilegio no existe y se omite solo.
--   D3 También vistas, vistas materializadas y tablas foráneas: TRIGGER en una vista deja crear triggers INSTEAD OF.
--   D4 service_role y postgres conservan todo. No se toca SELECT/INSERT/UPDATE/DELETE de nadie (la RLS sigue igual).
--   D5 Solo el esquema public: en storage, private, auth y legacy_archive anon/authenticated no tienen ninguno de estos
--      privilegios (revisado el 28-dic) y no hay privilegios por omisión fuera de public.
--   D6 Tablas cuyo dueño no es un rol que el actual pueda representar (p. ej. supabase_admin en la nube): se avisan con
--      WARNING y el bloque de seguros falla si alguna sigue dando estos privilegios (hay que pedir el cambio a su dueño).
--
-- Seguro de aplicar antes o después de las demás propuestas; idempotente (volver a correrlo no cambia nada).
-- Ojo: un «GRANT ALL ON public.x TO authenticated» posterior (o volver a correr la migración 20261019150000_esquema.sql)
-- devuelve estos privilegios a esa tabla: en propuestas nuevas, dar solo SELECT/INSERT/UPDATE/DELETE.
--
-- Pruebas: docker/local-db/tests/88_base_04_sin_truncate_para_usuarios.sql

BEGIN;

-- 1) Foto de los permisos que deben quedar igual -----------------------------------------------------------------------
CREATE TEMP TABLE base04_privs (privilege_type text) ON COMMIT DROP;
INSERT INTO base04_privs VALUES ('TRUNCATE'), ('REFERENCES'), ('TRIGGER');
INSERT INTO base04_privs SELECT 'MAINTAIN' WHERE current_setting('server_version_num')::int >= 170000;   -- D2

CREATE TEMP TABLE base04_antes ON COMMIT DROP AS
SELECT c.oid AS relid, a.grantor, a.grantee, a.privilege_type, a.is_grantable
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
   AND NOT (a.grantee IN (0, 'anon'::regrole::oid, 'authenticated'::regrole::oid)
            AND a.privilege_type IN (SELECT privilege_type FROM base04_privs));

-- 2) Relaciones existentes ---------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_privs text := (SELECT string_agg(privilege_type, ', ') FROM base04_privs);
  r record;
BEGIN
  FOR r IN
    SELECT c.oid::regclass AS rel, c.relowner
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     ORDER BY c.relname
  LOOP
    IF pg_has_role(current_user, r.relowner, 'USAGE') THEN
      EXECUTE format('REVOKE %s ON %s FROM PUBLIC, anon, authenticated', v_privs, r.rel);
    ELSE
      RAISE WARNING 'base_04: % es de % y % no puede cambiar sus permisos (D6)', r.rel, pg_get_userbyid(r.relowner), current_user;
    END IF;
  END LOOP;
END $$;

-- 3) Privilegios por omisión (tablas futuras) --------------------------------------------------------------------------
DO $$
DECLARE
  v_privs text := (SELECT string_agg(privilege_type, ', ') FROM base04_privs);
  v_owner text;
BEGIN
  FOREACH v_owner IN ARRAY ARRAY['postgres', 'supabase_admin'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_owner);
    IF NOT pg_has_role(current_user, v_owner, 'USAGE') THEN
      RAISE WARNING 'base_04: % no puede cambiar los privilegios por omisión de % (D6)', current_user, v_owner;
      CONTINUE;
    END IF;
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE %s ON TABLES FROM PUBLIC, anon, authenticated',
                   v_owner, v_privs);
    -- entrada global (sin esquema) que dé estos privilegios: la de esquema no la puede quitar
    IF EXISTS (SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
                WHERE d.defaclrole = v_owner::regrole AND d.defaclnamespace = 0 AND d.defaclobjtype = 'r'
                  AND a.grantee IN (0, 'anon'::regrole::oid, 'authenticated'::regrole::oid)
                  AND a.privilege_type IN (SELECT privilege_type FROM base04_privs)) THEN
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE %s ON TABLES FROM PUBLIC, anon, authenticated', v_owner, v_privs);
    END IF;
  END LOOP;
END $$;

-- 4) Seguros -----------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_lista text;
BEGIN
  SELECT string_agg(DISTINCT format('%s (%s: %s)', c.relname, r.rolname, p.privilege_type), ', ') INTO v_lista
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   CROSS JOIN (VALUES ('anon'), ('authenticated')) r(rolname)
   CROSS JOIN base04_privs p
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     AND has_table_privilege(r.rolname, c.oid, p.privilege_type);
  ASSERT v_lista IS NULL, format('base_04: relaciones de public que aún dan privilegios a los usuarios: %s', v_lista);

  ASSERT NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                      CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.grantee = 0
                        AND a.privilege_type IN (SELECT privilege_type FROM base04_privs)),
         'base_04: alguna relación de public da TRUNCATE/REFERENCES/TRIGGER/MAINTAIN a PUBLIC';

  SELECT string_agg(format('%s/%s: %s a %s', pg_get_userbyid(d.defaclrole),
                           coalesce(d.defaclnamespace::regnamespace::text, '(global)'), a.privilege_type,
                           CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END), ', ') INTO v_lista
    FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
   WHERE d.defaclobjtype = 'r'
     AND (d.defaclnamespace = 0 OR d.defaclnamespace = 'public'::regnamespace)
     AND pg_has_role(current_user, d.defaclrole, 'USAGE')
     AND a.grantee IN (0, 'anon'::regrole::oid, 'authenticated'::regrole::oid)
     AND a.privilege_type IN (SELECT privilege_type FROM base04_privs);
  ASSERT v_lista IS NULL, format('base_04: privilegios por omisión que aún los dan: %s', v_lista);

  -- todo lo demás quedó igual (SELECT/INSERT/UPDATE/DELETE de los usuarios, todo lo de postgres y service_role)
  SELECT string_agg(DISTINCT format('%s %s %s', x.relid::regclass,
                                    CASE x.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END, x.privilege_type), ', ')
    INTO v_lista
    FROM ((SELECT relid, grantor, grantee, privilege_type, is_grantable FROM base04_antes
           EXCEPT
           SELECT c.oid, a.grantor, a.grantee, a.privilege_type, a.is_grantable
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f'))
          UNION ALL
          (SELECT c.oid, a.grantor, a.grantee, a.privilege_type, a.is_grantable
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
           EXCEPT
           SELECT relid, grantor, grantee, privilege_type, is_grantable FROM base04_antes)) x;
  ASSERT v_lista IS NULL, format('base_04: cambió un permiso que no debía: %s', v_lista);

  ASSERT has_table_privilege('service_role', 'public.repair_damages', 'TRUNCATE'),
         'base_04: service_role perdió TRUNCATE en repair_damages';
END $$;

COMMIT;

-- Reversa (NO recomendada: devuelve a los usuarios la posibilidad de vaciar tablas saltando la RLS). Solo Docker:
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO anon, authenticated;
-- y, relación por relación, solo las que lo tenían antes (listas completas, tomadas de la foto previa):
-- GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.<x> TO authenticated;   -- para (A) y (B); (C) además a anon.
-- (A) 39 tablas:
--   access_methods, brands, collaborator_technician_roles, company_roles, departments, material_brands, material_fabric_weights,
--   material_roles, material_usage_merge_log, project_members, project_role_event_members, repair_blade_photos, repair_damage_photos,
--   repair_damage_sections, repair_damage_type_aliases, repair_damage_types, repair_damages, repair_locations, repair_material_usage,
--   repair_material_usage_lots, repair_parameters, repair_photo_types, repair_photos, repair_process_material_roles, repair_process_parameters,
--   repair_process_run_material_lots, repair_process_run_materials, repair_process_run_measurements, repair_process_run_sides,
--   repair_process_runs, repair_processes, technician_roles, turbine_section_aliases, turbine_stitched_images, user_modules,
--   wind_turbine_blade_legacy_refs, wind_turbine_blades, wtgm_missing_fields, wtgm_photos
-- (B) 22 vistas:
--   collaborator_training_status, controlled_document_revisions, corrective_action_status, daily_report_segments_effective,
--   daily_report_time_totals_effective, equipment_condition, equipment_piece_location, equipment_status, hse_asset_inventory,
--   kpi_monthly_results, material_stock, material_weekly_control, nonconformity_status, project_activation_checklist,
--   project_closing_checklist, sst_calendar_compliance, team_material_balance, team_pending_returns, technician_material_balance,
--   training_plan_item_status, vehicle_status, weekly_report_status
-- (C) 11 tablas, a authenticated Y a anon:
--   collaborators, company_contacts, components, job_positions, manufacturer_models, manufacturers, materials, projects_backoffice, services,
--   vehicles, wind_farm_clients
-- (D) 96 tablas que solo tenían MAINTAIN: GRANT MAINTAIN ON public.<x> TO authenticated;
--   app_modules, business_parameters, client_access_requirements, client_platforms, collaborator_consents, collaborator_documents,
--   collaborator_health, collaborator_identity, collaborator_trainings, controlled_document_versions, controlled_documents,
--   corrective_action_files, corrective_action_reschedules, corrective_actions, courses, customer_complaints, daily_report_adjustments,
--   daily_report_crew, daily_report_milestones, daily_report_segments, daily_report_time_totals, daily_reports, damage_day_progress,
--   disciplinary_notices, document_types, equipment, equipment_assignments, equipment_checks, equipment_types, facilities,
--   hour_adjustment_reasons, inventory_adjustment_items, inventory_adjustment_reasons, inventory_adjustments, kpi_definitions,
--   kpi_monthly_reports, kpi_monthly_snapshots, kpi_report_signoffs, leave_request_approvals, leave_requests, leave_types, material_groups,
--   measurement_units, module_actions, mx_states, nonconformities, nonconformity_causes, nonconformity_origins, odoo_requisitions,
--   operating_zones, personnel_replacements, photos, planning_drafts, planning_versions, process_form_fields, process_runs,
--   project_non_working_days, repair_damage_families, repair_damage_signoffs, repair_material_consumptions, report_signatures,
--   role_assignments, role_keys, role_permissions, safety_incident_injuries, safety_incident_people, safety_incidents, service_profiles,
--   service_ratings, service_report_observations, service_report_versions, service_reports, sgi_processes, sst_activity_types,
--   sst_calendar_events, staffing_request_hires, staffing_requests, stored_files, team_material_movement_items, team_material_movement_pieces,
--   team_material_movements, team_weekly_notes, training_plan_items, training_plans, uniform_deliveries, uniform_items, user_roles,
--   vacation_entitlements, vehicle_assignments, vehicle_documents, vehicle_insurance_policies, vehicle_models, vehicle_services,
--   warehouse_receipt_items, warehouse_receipts, weekly_report_signoffs
