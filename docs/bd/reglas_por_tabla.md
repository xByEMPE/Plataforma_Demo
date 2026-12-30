# Reglas de la base avances-norm (generado de la base, 2026-12-29)

Por cada tabla: descripción, validaciones (CHECK y únicos), reglas de acceso (RLS) y disparadores.


## access_methods

**Acceso (RLS activa)**
- `access_methods_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `access_methods_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## app-releases

app updates for vndfly.apk

**Acceso (RLS activa)**
- `releases_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `releases_select` (SELECT, anon,authenticated) — usa: `true`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## app_modules

**Validaciones**
- `app_modules_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_:-]*$'::text))

**Acceso (RLS activa)**
- `app_modules_select` (SELECT, authenticated) — usa: `true`
- `app_modules_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## audit_logs

**Acceso (RLS activa)**
- `audit_logs_select_dev` (SELECT, authenticated) — usa: `( SELECT private.has_permission('audit'::text, 'read'::text) AS has_permission)`

**Disparadores**
- `audit_logs_block_row_mutation` → `reject_audit_log_mutation()`
- `audit_logs_block_truncate` → `reject_audit_log_mutation()`


## blades

**Validaciones**
- `blades_turbine_position_key`: UNIQUE (turbine_id, "position")

**Acceso (RLS activa)**
- `blades_delete` (DELETE, authenticated) — usa: `(EXISTS ( SELECT 1 FROM turbines t WHERE ((t.id = blades.turbine_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`
- `blades_insert` (INSERT, authenticated) — revisa: `(EXISTS ( SELECT 1 FROM turbines t WHERE ((t.id = blades.turbine_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`
- `blades_select` (SELECT, authenticated) — usa: `(EXISTS ( SELECT 1 FROM turbines t WHERE ((t.id = blades.turbine_id) AND (t.project_id IN ( SELECT private.readable_project_ids() AS readable_project_ids)) AND ((NOT ( SELECT private.has_role('client'::text) AS has_role)) OR (t.status = 'Aprobado'::text)))))`
- `blades_update` (UPDATE, authenticated) — usa: `(EXISTS ( SELECT 1 FROM turbines t WHERE ((t.id = blades.turbine_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))` — revisa: `(EXISTS ( SELECT 1 FROM turbines t WHERE ((t.id = blades.turbine_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## brands

**Validaciones**
- `brands_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `brands_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)`
- `brands_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## business_parameters

**Validaciones**
- `business_parameters_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))

**Acceso (RLS activa)**
- `business_parameters_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `business_parameters_write` (ALL, authenticated) — usa: `( SELECT private.can_write_parameter_area(business_parameters.area) AS can_write_parameter_area)` — revisa: `( SELECT private.can_write_parameter_area(business_parameters.area) AS can_write_parameter_area)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `business_parameters_sync_trir` → `sync_trir_multiplier()`


## captures

**Validaciones**
- `captures_path_key`: UNIQUE (storage_path)

**Acceso (RLS activa)**
- `captures_delete` (DELETE, authenticated) — usa: `(EXISTS ( SELECT 1 FROM (blades b JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((b.id = captures.blade_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`
- `captures_insert` (INSERT, authenticated) — revisa: `(EXISTS ( SELECT 1 FROM (blades b JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((b.id = captures.blade_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`
- `captures_select` (SELECT, authenticated) — usa: `(EXISTS ( SELECT 1 FROM (blades b JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((b.id = captures.blade_id) AND (t.project_id IN ( SELECT private.readable_project_ids() AS readable_project_ids)) AND ((NOT ( SELECT private.has_role('client'::text) AS has_role)) OR (t.status = 'Aprobado'::text))))`
- `captures_update` (UPDATE, authenticated) — usa: `(EXISTS ( SELECT 1 FROM (blades b JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((b.id = captures.blade_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))` — revisa: `(EXISTS ( SELECT 1 FROM (blades b JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((b.id = captures.blade_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`

**Disparadores**
- `update_captures_modtime` → `update_updated_at_column()`


## client_access_requirements

**Validaciones**
- `client_access_requirements_check`: CHECK (((course_code IS NULL) <> (document_type_code IS NULL)))
- `client_access_requirements_company_id_service_id_course_cod_key`: UNIQUE NULLS NOT DISTINCT (company_id, service_id, course_code, document_type_code)

**Acceso (RLS activa)**
- `client_access_requirements_select` (SELECT, authenticated) — usa: `( SELECT private.can_read_access() AS can_read_access)`
- `client_access_requirements_write` (ALL, authenticated) — usa: `( SELECT private.can_write_access_requirements() AS can_write_access_requirements)` — revisa: `( SELECT private.can_write_access_requirements() AS can_write_access_requirements)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## client_platforms

**Validaciones**
- `client_platforms_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))
- `client_platforms_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `client_platforms_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `client_platforms_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('cliente'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('cliente'::text) AS can_access_registry)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## collaborator_consents

**Validaciones**
- `collaborator_consents_consent_type_check`: CHECK ((consent_type = ANY (ARRAY['datos_personales'::text, 'datos_salud'::text])))

**Acceso (RLS activa)**
- `collaborator_consents_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('personal_data'::text, 'read'::text) AS has_permission)`
- `collaborator_consents_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## collaborator_documents

**Validaciones**
- `collaborator_documents_check`: CHECK (((expires_on IS NULL) OR (issued_on IS NULL) OR (expires_on >= issued_on)))
- `collaborator_documents_file_id_key`: UNIQUE (file_id)

**Acceso (RLS activa)**
- `collaborator_documents_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('personal_data'::text, 'read'::text) AS has_permission)`
- `collaborator_documents_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `collaborator_documents_guard` → `guard_collaborator_document()`


## collaborator_health

**Validaciones**
- `collaborator_health_blood_type_check`: CHECK ((blood_type = ANY (ARRAY['A+'::text, 'A-'::text, 'B+'::text, 'B-'::text, 'AB+'::text, 'AB-'::text, 'O+'::text, 'O-'::text])))

**Acceso (RLS activa)**
- `collaborator_health_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('personal_data'::text, 'read'::text) AS has_permission)`
- `collaborator_health_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `collaborator_health_guard` → `guard_collaborator_health()`


## collaborator_identity

**Validaciones**
- `collaborator_identity_curp_check`: CHECK ((curp ~ '^[A-Z]{4}[0-9]{6}[HM][A-Z]{5}[A-Z0-9][0-9]$'::text))
- `collaborator_identity_curp_key`: UNIQUE (curp)
- `collaborator_identity_nss_check`: CHECK ((nss ~ '^[0-9]{11}$'::text))
- `collaborator_identity_nss_key`: UNIQUE (nss)
- `collaborator_identity_rfc_check`: CHECK ((rfc ~ '^[A-ZÑ&]{4}[0-9]{6}[A-Z0-9]{3}$'::text))
- `collaborator_identity_rfc_key`: UNIQUE (rfc)

**Acceso (RLS activa)**
- `collaborator_identity_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('personal_data'::text, 'read'::text) AS has_permission)`
- `collaborator_identity_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## collaborator_technician_roles

**Validaciones**
- `collaborator_technician_roles_collaborator_id_role_group_key`: UNIQUE (collaborator_id, role_group)

**Acceso (RLS activa)**
- `collaborator_technician_roles_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`
- `collaborator_technician_roles_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `technician_roles_before_write` → `technician_roles_before_write()`


## collaborator_trainings

**Validaciones**
- `collaborator_trainings_check`: CHECK (((expires_on IS NULL) OR (expires_on >= completed_on)))
- `collaborator_trainings_collaborator_id_course_code_complete_key`: UNIQUE NULLS NOT DISTINCT (collaborator_id, course_code, completed_on)
- `collaborator_trainings_file_id_key`: UNIQUE (file_id)
- `collaborator_trainings_no_expiry_check`: CHECK ((no_expiry = (expires_on IS NULL)))

**Acceso (RLS activa)**
- `collaborator_trainings_select` (SELECT, authenticated) — usa: `((collaborator_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('courses'::text, 'read'::text) AS has_permission))`
- `collaborator_trainings_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `collaborator_trainings_default_expiry` → `training_default_expiry()`


## collaborators

Employees and technicians fused in one table (Salvacon RH_COLABORADORES + TECNICOS). Contains sensitive personal data: admin only.

**Validaciones**
- `collaborators_user_id_key`: UNIQUE (user_id)

**Acceso (RLS activa)**
- `collaborators_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`
- `collaborators_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `collaborators_guard_user_id` → `guard_collaborator_user_id()`
- `technician_roles_on_position_change` → `technician_roles_on_position_change()`
- `update_collaborators_modtime` → `update_updated_at_column()`


## companies

**Validaciones**
- `companies_name_key`: UNIQUE (name)
- `companies_roles_check`: CHECK (((roles <@ ARRAY['client'::text, 'oem'::text, 'developer'::text, 'group'::text, 'test'::text]) AND (cardinality(roles) > 0)))

**Acceso (RLS activa)**
- `companies_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('cliente'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('cliente'::text) AS can_access_registry)`
- `companies_select` (SELECT, authenticated) — usa: `private.is_staff()`
- `companies_select_client` (SELECT, authenticated) — usa: `(( SELECT private.has_role('client'::text) AS has_role) AND (id IN ( SELECT r.client_id FROM private.client_project_refs() r(client_id, wind_farm_id, service_id))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_after` → `norm_sync_companies_after()`
- `norm_00_sync_before` → `norm_sync_companies_before()`


## company_contacts

Client contacts (Salvacon ENCARGADOS, de-duplicated). company_id is null when Salvacon had no client for the contact.

**Validaciones**
- `company_contacts_user_id_key`: UNIQUE (user_id)

**Acceso (RLS activa)**
- `company_contacts_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('cliente'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('cliente'::text) AS can_access_registry)`
- `company_contacts_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('catalogs:clientes'::text, 'read'::text) AS has_permission) OR ( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission) OR ( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission) OR (user_id = ( SELECT auth.uid() AS ui`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `company_contacts_guard_user_id` → `guard_contact_user_id()`
- `update_company_contacts_modtime` → `update_updated_at_column()`


## company_roles

**Validaciones**
- `company_roles_role_check`: CHECK ((role = ANY (ARRAY['client'::text, 'oem'::text, 'developer'::text, 'group'::text, 'test'::text])))

**Acceso (RLS activa)**
- `company_roles_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('cliente'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('cliente'::text) AS can_access_registry)`
- `company_roles_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## components

Componentes del aerogenerador (palas, torre, nacelle…). Origen: Salvacon CATALOGO_COMPONENTES

**Validaciones**
- `components_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `components_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('componentes'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('componentes'::text) AS can_access_registry)`
- `components_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## controlled_document_versions

**Validaciones**
- `controlled_document_versions_check`: CHECK (((status = 'BORRADOR'::text) = (submitted_at IS NULL)))
- `controlled_document_versions_check1`: CHECK (((status = 'APROBADO'::text) = (approved_at IS NOT NULL)))
- `controlled_document_versions_check2`: CHECK (((status = 'RECHAZADO'::text) = (NULLIF(btrim(rejection_comment), ''::text) IS NOT NULL)))
- `controlled_document_versions_file_id_key`: UNIQUE (file_id)
- `controlled_document_versions_revision_no_check`: CHECK ((revision_no >= 0))
- `controlled_document_versions_status_check`: CHECK ((status = ANY (ARRAY['BORRADOR'::text, 'EN_REVISION'::text, 'APROBADO'::text, 'RECHAZADO'::text])))

**Acceso (RLS activa)**
- `controlled_document_versions_insert` (INSERT, authenticated) — revisa: `private.can_write_documents(private.document_area(document_id))`
- `controlled_document_versions_select` (SELECT, authenticated) — usa: `private.can_read_document_revision(document_id, revision_no)`
- `controlled_document_versions_update` (UPDATE, authenticated) — usa: `(private.can_write_documents(private.document_area(document_id)) OR private.can_approve_document(document_id))` — revisa: `(private.can_write_documents(private.document_area(document_id)) OR private.can_approve_document(document_id))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `controlled_document_versions_guard` → `guard_document_version()`


## controlled_documents

**Validaciones**
- `controlled_documents_area_check`: CHECK ((area = ANY (ARRAY['calidad'::text, 'hse'::text])))
- `controlled_documents_code_check`: CHECK ((code ~ '^\S+$'::text))
- `controlled_documents_code_key`: UNIQUE (code)
- `controlled_documents_kind_check`: CHECK ((kind = ANY (ARRAY['manual'::text, 'politica'::text, 'procedimiento'::text, 'instructivo'::text, 'formato'::text, 'plan'::text, 'programa'::text, 'registro'::text, 'otro'::text])))

**Acceso (RLS activa)**
- `controlled_documents_insert` (INSERT, authenticated) — revisa: `private.can_write_documents(area)`
- `controlled_documents_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `controlled_documents_update` (UPDATE, authenticated) — usa: `private.can_write_documents(area)` — revisa: `private.can_write_documents(area)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `controlled_documents_guard` → `guard_controlled_document()`


## corrective_action_files

**Validaciones**
- `corrective_action_files_file_id_key`: UNIQUE (file_id)

**Acceso (RLS activa)**
- `corrective_action_files_insert` (INSERT, authenticated) — revisa: `(private.can_write_documents(private.nc_area(private.action_nc(action_id))) OR private.is_action_responsible(action_id))`
- `corrective_action_files_select` (SELECT, authenticated) — usa: `private.can_read_nc(private.action_nc(action_id))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `corrective_action_files_guard` → `guard_corrective_action_file()`


## corrective_action_reschedules

**Validaciones**
- `corrective_action_reschedules_check`: CHECK ((new_due_on <> previous_due_on))
- `corrective_action_reschedules_justification_check`: CHECK ((btrim(justification) <> ''::text))

**Acceso (RLS activa)**
- `corrective_action_reschedules_insert` (INSERT, authenticated) — revisa: `private.is_document_area_head(private.nc_area(private.action_nc(action_id)))`
- `corrective_action_reschedules_select` (SELECT, authenticated) — usa: `private.can_read_nc(private.action_nc(action_id))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `corrective_action_reschedules_apply` → `apply_action_reschedule()`
- `corrective_action_reschedules_guard` → `guard_action_reschedule()`


## corrective_actions

**Acceso (RLS activa)**
- `corrective_actions_insert` (INSERT, authenticated) — revisa: `private.can_write_documents(private.nc_area(nonconformity_id))`
- `corrective_actions_select` (SELECT, authenticated) — usa: `private.can_read_nc(nonconformity_id)`
- `corrective_actions_update` (UPDATE, authenticated) — usa: `(private.can_write_documents(private.nc_area(nonconformity_id)) OR private.is_action_responsible(id))` — revisa: `(private.can_write_documents(private.nc_area(nonconformity_id)) OR private.is_action_responsible(id))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `corrective_actions_guard` → `guard_corrective_action()`
- `corrective_actions_notify` → `notify_corrective_action()`


## courses

**Validaciones**
- `courses_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))
- `courses_default_validity_months_check`: CHECK ((default_validity_months > 0))

**Acceso (RLS activa)**
- `courses_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `courses_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## customer_complaints

**Acceso (RLS activa)**
- `customer_complaints_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission)`
- `customer_complaints_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('quality'::text, 'read'::text) AS has_permission)`
- `customer_complaints_update` (UPDATE, authenticated) — usa: `( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `customer_complaints_guard` → `guard_customer_complaint()`


## daily_report_adjustments

Ajustes de horas de las planners por renglón (RN-HRS-05, P-16). No sobrescriben el dato de la app; solo se agregan. Los totales del día se recalculan en daily_report_time_totals_effective.

**Validaciones**
- `daily_report_adjustments_field_check`: CHECK ((field = ANY (ARRAY['minutes'::text, 'is_rework'::text, 'kind'::text])))
- `daily_report_adjustments_justification_check`: CHECK ((char_length(btrim(justification)) >= 10))

**Acceso (RLS activa)**
- `daily_report_adjustments_insert` (INSERT, authenticated) — revisa: `(( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission) AND (report_id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids)))`
- `daily_report_adjustments_select` (SELECT, authenticated) — usa: `(private.is_report_member(report_id) OR (report_id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `daily_report_adjustments_guard` → `guard_report_adjustment()`


## daily_report_crew

**Validaciones**
- `daily_report_crew_day_role_check`: CHECK ((day_role = ANY (ARRAY['PRINCIPAL'::text, 'AYUDANTE'::text, 'INTEGRANTE'::text])))

**Acceso (RLS activa)**
- `daily_report_crew_insert` (INSERT, authenticated) — revisa: `(private.is_report_member(report_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))`
- `daily_report_crew_select` (SELECT, authenticated) — usa: `(private.is_report_member(report_id) OR (report_id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids)))`
- `daily_report_crew_update` (UPDATE, authenticated) — usa: `private.is_report_member(report_id)` — revisa: `private.is_report_member(report_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## daily_report_milestones

**Validaciones**
- `daily_report_milestones_milestone_check`: CHECK ((milestone = ANY (ARRAY['LLEGADA_PARQUE'::text, 'LLEGADA_SUBESTACION'::text, 'LLEGADA_TORRE'::text, 'FIN_TRABAJO_WTG'::text, 'REGRESO_SUBESTACION'::text, 'SALIDA_PARQUE'::text, 'INICIO_STANDBY'::text, 'FIN_STANDBY'::text, 'INICIO_COMIDA'::text, 'FIN_COMIDA'::text])))
- `daily_report_milestones_photo_id_key`: UNIQUE (photo_id)
- `daily_report_milestones_report_id_seq_key`: UNIQUE (report_id, seq)
- `daily_report_milestones_standby_reason_check`: CHECK ((standby_reason = ANY (ARRAY['CLIMA'::text, 'CLIENTE'::text, 'MATERIAL'::text, 'OTRO'::text])))

**Acceso (RLS activa)**
- `daily_report_milestones_insert` (INSERT, authenticated) — revisa: `(private.is_report_member(report_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))`
- `daily_report_milestones_select` (SELECT, authenticated) — usa: `(private.is_report_member(report_id) OR (report_id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids)))`
- `daily_report_milestones_update` (UPDATE, authenticated) — usa: `(private.is_report_member(report_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))` — revisa: `(private.is_report_member(report_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## daily_report_segments

**Validaciones**
- `daily_report_segments_bucket_check`: CHECK ((bucket = ANY (ARRAY['ORDINARIA'::text, 'HORAS_EXTRAS'::text, 'STANDBY_FUERA_JORNADA'::text, 'NO_COMPUTABLE'::text])))
- `daily_report_segments_check`: CHECK ((ended_at >= started_at))
- `daily_report_segments_kind_check`: CHECK ((kind = ANY (ARRAY['TRASLADO'::text, 'TRABAJO'::text, 'STANDBY'::text, 'COMIDA'::text])))
- `daily_report_segments_minutes_check`: CHECK ((minutes >= 0))
- `daily_report_segments_standby_reason_check`: CHECK ((standby_reason = ANY (ARRAY['CLIMA'::text, 'CLIENTE'::text, 'MATERIAL'::text, 'OTRO'::text])))

**Acceso (RLS activa)**
- `daily_report_segments_insert` (INSERT, authenticated) — revisa: `(private.is_report_member(report_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))`
- `daily_report_segments_select` (SELECT, authenticated) — usa: `(private.is_report_member(report_id) OR (report_id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids)))`
- `daily_report_segments_update` (UPDATE, authenticated) — usa: `private.is_report_member(report_id)` — revisa: `private.is_report_member(report_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## daily_report_time_totals

**Validaciones**
- `daily_report_time_totals_check`: CHECK ((LEAST(base_minutes, travel_minutes, work_minutes, standby_minutes, overtime_minutes, offworkday_standby_minutes, non_computable_minutes, total_minutes) >= 0))

**Acceso (RLS activa)**
- `daily_report_time_totals_insert` (INSERT, authenticated) — revisa: `(private.is_report_member(report_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))`
- `daily_report_time_totals_select` (SELECT, authenticated) — usa: `(private.is_report_member(report_id) OR (report_id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids)))`
- `daily_report_time_totals_update` (UPDATE, authenticated) — usa: `private.is_report_member(report_id)` — revisa: `private.is_report_member(report_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## daily_reports

**Validaciones**
- `daily_reports_flow_check`: CHECK ((flow = ANY (ARRAY['MANTENIMIENTO'::text, 'REPARACION_PALAS'::text])))
- `daily_reports_id_project_id_key`: UNIQUE (id, project_id)
- `daily_reports_missing_evidence_count_check`: CHECK ((missing_evidence_count >= 0))
- `daily_reports_planned_minutes_check`: CHECK ((planned_minutes >= 0))
- `daily_reports_project_id_team_id_report_date_key`: UNIQUE (project_id, team_id, report_date)
- `daily_reports_status_check`: CHECK ((status = ANY (ARRAY['OPEN'::text, 'CLOSED'::text, 'INCOMPLETE'::text])))
- `daily_reports_technician_count_check`: CHECK ((technician_count >= 0))

**Acceso (RLS activa)**
- `daily_reports_insert` (INSERT, authenticated) — revisa: `(private.is_team_member(team_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))`
- `daily_reports_select` (SELECT, authenticated) — usa: `(private.is_team_member(team_id) OR (id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids)))`
- `daily_reports_update` (UPDATE, authenticated) — usa: `(private.is_team_member(team_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))` — revisa: `(private.is_team_member(team_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## damage_day_progress

Avance diario de cada daño de palas (app de campo): proceso en que quedó, estado y foto. Un renglón por daño y reporte.

**Validaciones**
- `damage_day_progress_check`: CHECK (((state <> 'OTRO'::text) OR (char_length(btrim(COALESCE(comment, ''::text))) > 0)))
- `damage_day_progress_check1`: CHECK (((state <> 'CONCLUIDO'::text) OR (process_id_at_close IS NULL)))
- `damage_day_progress_check2`: CHECK (((state = 'CONCLUIDO'::text) OR (no_photo_reason IS NOT NULL) OR ((photo_id IS NOT NULL) AND (photo_sha256 IS NOT NULL) AND (storage_path IS NOT NULL))))
- `damage_day_progress_damage_id_report_id_key`: UNIQUE (damage_id, report_id)
- `damage_day_progress_done_count_at_close_check`: CHECK (((done_count_at_close >= 0) AND (done_count_at_close <= 12)))
- `damage_day_progress_no_photo_reason_check`: CHECK ((char_length(btrim(no_photo_reason)) >= 10))
- `damage_day_progress_photo_sha256_check`: CHECK ((photo_sha256 ~ '^[0-9a-f]{64}$'::text))
- `damage_day_progress_state_check`: CHECK ((state = ANY (ARRAY['EN_CURSO'::text, 'ESPERANDO_CURADO'::text, 'DETENIDO_CLIMA'::text, 'DETENIDO_MATERIAL'::text, 'OTRO'::text, 'CONCLUIDO'::text])))
- `damage_day_progress_zones_at_close_check`: CHECK ((jsonb_typeof(zones_at_close) = 'array'::text))

**Acceso (RLS activa)**
- `damage_day_progress_insert` (INSERT, authenticated) — revisa: `private.is_project_team_member(project_id)`
- `damage_day_progress_select` (SELECT, authenticated) — usa: `((private.is_project_team_member(project_id) OR (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids))) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `damage_day_progress_update` (UPDATE, authenticated) — usa: `private.is_project_team_member(project_id)` — revisa: `private.is_project_team_member(project_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `damage_day_progress_guard` → `guard_damage_day_progress()`
- `damage_day_progress_guard_finalized_damage` → `guard_finalized_damage_children()`


## departments

**Acceso (RLS activa)**
- `departments_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`
- `departments_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## disciplinary_notices

**Validaciones**
- `disciplinary_notices_area_check`: CHECK ((area = ANY (ARRAY['hse'::text, 'rh'::text])))
- `disciplinary_notices_kind_check`: CHECK ((kind = ANY (ARRAY['llamada_verbal'::text, 'acta_administrativa'::text])))

**Acceso (RLS activa)**
- `disciplinary_notices_insert` (INSERT, authenticated) — revisa: `private.can_issue_notice(area)`
- `disciplinary_notices_select` (SELECT, authenticated) — usa: `private.can_read_notice(area)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `disciplinary_notices_guard` → `guard_disciplinary_notice()`


## document_types

**Validaciones**
- `document_types_applies_to_check`: CHECK ((applies_to = ANY (ARRAY['collaborator'::text, 'vehicle'::text])))
- `document_types_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))

**Acceso (RLS activa)**
- `document_types_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `document_types_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## equipment

**Validaciones**
- `equipment_capacity_check`: CHECK ((capacity > (0)::numeric))
- `equipment_check`: CHECK ((parent_equipment_id IS DISTINCT FROM id))
- `equipment_check1`: CHECK (((capacity IS NULL) = (capacity_unit_code IS NULL)))
- `equipment_internal_code_key`: UNIQUE (internal_code)
- `equipment_serial_number_key`: UNIQUE (serial_number)

**Acceso (RLS activa)**
- `equipment_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `equipment_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('equipment'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('equipment'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `equipment_hse_link` → `hse_equipment_link()`


## equipment_assignments

**Validaciones**
- `equipment_assignments_check`: CHECK (((collaborator_id IS NOT NULL) OR (project_id IS NOT NULL)))
- `equipment_assignments_check1`: CHECK (((returned_on IS NULL) OR (returned_on >= assigned_on)))
- `equipment_assignments_check2`: CHECK (((returned_on IS NULL) = (return_condition IS NULL)))
- `equipment_assignments_return_condition_check`: CHECK ((return_condition = ANY (ARRAY['BUENO'::text, 'DANADO'::text, 'EXTRAVIADO'::text])))

**Acceso (RLS activa)**
- `equipment_assignments_select` (SELECT, authenticated) — usa: `((collaborator_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('equipment'::text, 'read'::text) AS has_permission))`
- `equipment_assignments_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('equipment'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('equipment'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## equipment_checks

**Validaciones**
- `equipment_checks_file_id_key`: UNIQUE (file_id)
- `equipment_checks_kind_check`: CHECK ((kind = ANY (ARRAY['revision'::text, 'servicio'::text, 'verificacion'::text])))
- `equipment_checks_result_check`: CHECK ((result = ANY (ARRAY['operable'::text, 'descargado'::text, 'sobrecargado'::text, 'en_mantenimiento'::text, 'no_operable'::text, 'completo'::text, 'incompleto'::text])))

**Acceso (RLS activa)**
- `equipment_checks_insert` (INSERT, authenticated) — revisa: `private.can_check_equipment(private.equipment_area(equipment_id))`
- `equipment_checks_select` (SELECT, authenticated) — usa: `( SELECT private.can_read_equipment_checks() AS can_read_equipment_checks)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `equipment_checks_guard` → `guard_equipment_check()`


## equipment_types

**Validaciones**
- `equipment_types_area_check`: CHECK ((area = ANY (ARRAY['rh'::text, 'hse'::text, 'almacen'::text])))
- `equipment_types_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))
- `equipment_types_inspection_interval_months_check`: CHECK ((inspection_interval_months > 0))
- `equipment_types_service_interval_months_check`: CHECK ((service_interval_months > 0))

**Acceso (RLS activa)**
- `equipment_types_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `equipment_types_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('equipment'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('equipment'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## facilities

**Validaciones**
- `facilities_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `facilities_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `facilities_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('equipment'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('equipment'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## field_tool_kit_items

Contenido completo de cada kit. is_optional: solo cuenta si se marca la casilla del kit.

**Acceso (RLS activa)**
- `field_tool_kit_items_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `field_tool_kit_items_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## field_tool_kits

Kits de herramientas que el técnico puede confirmar en la app. Para retirar uno: is_active = false.

**Validaciones**
- `field_tool_kits_code_check`: CHECK ((code ~ '^[A-Z0-9_]{1,20}$'::text))
- `field_tool_kits_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `field_tool_kits_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `field_tool_kits_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## findings

**Validaciones**
- `findings_confidence_check`: CHECK (((confidence >= (0)::double precision) AND (confidence <= (1)::double precision)))

**Acceso (RLS activa)**
- `findings_delete` (DELETE, authenticated) — usa: `(EXISTS ( SELECT 1 FROM ((captures c JOIN blades b ON ((b.id = c.blade_id))) JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((c.id = findings.capture_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`
- `findings_insert` (INSERT, authenticated) — revisa: `(EXISTS ( SELECT 1 FROM ((captures c JOIN blades b ON ((b.id = c.blade_id))) JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((c.id = findings.capture_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`
- `findings_select` (SELECT, authenticated) — usa: `(EXISTS ( SELECT 1 FROM ((captures c JOIN blades b ON ((b.id = c.blade_id))) JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((c.id = findings.capture_id) AND (t.project_id IN ( SELECT private.readable_project_ids() AS readable_project_ids)) AND ((NOT ( SELECT private.has_role('client'::text) AS h`
- `findings_update` (UPDATE, authenticated) — usa: `(EXISTS ( SELECT 1 FROM ((captures c JOIN blades b ON ((b.id = c.blade_id))) JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((c.id = findings.capture_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))` — revisa: `(EXISTS ( SELECT 1 FROM ((captures c JOIN blades b ON ((b.id = c.blade_id))) JOIN turbines t ON ((t.id = b.turbine_id))) WHERE ((c.id = findings.capture_id) AND (t.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`

**Disparadores**
- `update_findings_modtime` → `update_updated_at_column()`


## hour_adjustment_reasons

Motivos del ajuste de horas (RN-HRS-05). Los da de alta Operaciones; se desactivan, no se borran.

**Validaciones**
- `hour_adjustment_reasons_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))
- `hour_adjustment_reasons_name_check`: CHECK ((char_length(btrim(name)) >= 3))
- `hour_adjustment_reasons_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `hour_adjustment_reasons_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission)`
- `hour_adjustment_reasons_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `hour_adjustment_reasons_update` (UPDATE, authenticated) — usa: `( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## hse_anchor_installations

Cabecera (instalación de anclaje) por torre, 1:1 con la entrega. Las 15 verificaciones van en hse_checklist_answers.

**Validaciones**
- `hse_anchor_installations_turbine_height_m_check`: CHECK (((turbine_height_m IS NULL) OR (turbine_height_m >= (0)::numeric)))

**Acceso (RLS activa)**
- `hse_anchor_installations_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_anchor_installations.submission_id) AS hse_can_write_submission)`
- `hse_anchor_installations_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_anchor_installations.submission_id) AS hse_can_read_submission)`
- `hse_anchor_installations_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_hse_anchor_installations_modtime` → `update_updated_at_column()`


## hse_assets

Artículos inspeccionados cada mes (vehículo, extintor, botiquín, cuerda). id = private.uuid_v5('0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36', 'hse-asset|' || kind || '|' || code_normalized), con code_normalized = upper(regexp_replace(code, '[[:space:]-]', '', 'g')); p. ej. VEHICULO + "abc-12 3" -> nombre "hse-asset|VEHICULO|ABC123". Así dos teléfonos sin red generan el mismo id. Lo exige el trigger hse_assets_id_contract: id NULL se llena, id distinto da 23514; id, kind y code no cambian.

**Validaciones**
- `hse_assets_code_not_empty`: CHECK ((upper(regexp_replace(code, '[[:space:]-]'::text, ''::text, 'g'::text)) <> ''::text))
- `hse_assets_equipment_not_vehicle`: CHECK (((equipment_id IS NULL) OR (kind <> 'VEHICULO'::text)))
- `hse_assets_kind_check`: CHECK ((kind = ANY (ARRAY['VEHICULO'::text, 'EXTINTOR'::text, 'BOTIQUIN'::text, 'CUERDA'::text])))
- `hse_assets_vehicle_only_vehiculo`: CHECK (((vehicle_id IS NULL) OR (kind = 'VEHICULO'::text)))
- `hse_assets_void_needs_timestamp`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))

**Acceso (RLS activa)**
- `hse_assets_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_is_team_member() AS hse_is_team_member)`
- `hse_assets_select` (SELECT, authenticated) — usa: `(( SELECT private.hse_is_team_member() AS hse_is_team_member) OR ( SELECT private.has_permission('hse'::text, 'read'::text) AS has_permission))`
- `hse_assets_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `hse_assets_id_contract` → `hse_asset_id_contract()`
- `hse_assets_link` → `hse_asset_link()`
- `update_hse_assets_modtime` → `update_updated_at_column()`


## hse_checklist_answers

Respuestas de las listas de verificación HSE. El trigger hse_checklist_answers_state valida state contra answer_kind de la pregunta.

**Validaciones**
- `hse_checklist_answers_state_valid`: CHECK (((state IS NULL) OR (state = ANY (ARRAY['OK'::text, 'NO_OK'::text, 'NA'::text, 'B'::text, 'V'::text, 'R'::text, 'D'::text]))))
- `hse_checklist_answers_submission_item_key`: UNIQUE (submission_id, item_id)
- `hse_checklist_answers_void_needs_timestamp`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))

**Acceso (RLS activa)**
- `hse_checklist_answers_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_checklist_answers.submission_id) AS hse_can_write_submission)`
- `hse_checklist_answers_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_checklist_answers.submission_id) AS hse_can_read_submission)`
- `hse_checklist_answers_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `hse_checklist_answers_state` → `hse_checklist_answer_state()`
- `hse_detail_void_stamp` → `hse_detail_void_stamp()`
- `update_hse_checklist_answers_modtime` → `update_updated_at_column()`


## hse_checklist_items

Preguntas de cada lista de verificación HSE. Solo escribe service_role.

**Validaciones**
- `hse_checklist_items_answer_kind_check`: CHECK ((answer_kind = ANY (ARRAY['OK_NOK_NA'::text, 'BVRD_NA'::text, 'OK_NOK'::text, 'CHOICE'::text, 'MULTI'::text, 'TEXT'::text])))
- `hse_checklist_items_template_item_key`: UNIQUE (template_id, item_code)

**Acceso (RLS activa)**
- `hse_checklist_items_select` (SELECT, authenticated) — usa: `true`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_hse_checklist_items_modtime` → `update_updated_at_column()`


## hse_extinguisher_inspections

Inspección de extintor, 1:1 con la entrega. Las 8 casillas van en hse_checklist_answers.

**Acceso (RLS activa)**
- `hse_extinguisher_inspections_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_extinguisher_inspections.submission_id) AS hse_can_write_submission)`
- `hse_extinguisher_inspections_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_extinguisher_inspections.submission_id) AS hse_can_read_submission)`
- `hse_extinguisher_inspections_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_hse_extinguisher_inspections_modtime` → `update_updated_at_column()`


## hse_form_templates

Catálogo de formatos HSE, un renglón por formato y versión. Solo escribe service_role.

**Validaciones**
- `hse_form_templates_code_check`: CHECK ((code = ANY (ARRAY['SIGNOS_VITALES'::text, 'PLATICA'::text, 'CABECERA'::text, 'VEHICULO'::text, 'EPP'::text, 'EXTINTOR'::text, 'BOTIQUIN'::text, 'CUERDA'::text, 'REEMPLAZO_EPP'::text, 'PT'::text, 'JSA_AST'::text, 'LOTO'::text])))
- `hse_form_templates_code_version_key`: UNIQUE (code, version)
- `hse_form_templates_due_day_monthly`: CHECK ((((frequency = 'MONTHLY'::text) = (due_day IS NOT NULL)) AND ((due_day IS NULL) OR ((due_day >= 1) AND (due_day <= 28)))))
- `hse_form_templates_due_time_daily`: CHECK (((frequency = ANY (ARRAY['DAILY'::text, 'PER_TOWER'::text])) = (due_time IS NOT NULL)))
- `hse_form_templates_frequency_check`: CHECK ((frequency = ANY (ARRAY['DAILY'::text, 'PER_TOWER'::text, 'MONTHLY'::text, 'ON_DEMAND'::text])))
- `hse_form_templates_scope_check`: CHECK ((scope = ANY (ARRAY['TEAM'::text, 'PERSON'::text])))

**Acceso (RLS activa)**
- `hse_form_templates_select` (SELECT, authenticated) — usa: `true`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_hse_form_templates_modtime` → `update_updated_at_column()`


## hse_ppe_replacement_items

Equipos solicitados en un Reemplazo de EPP (uno o varios por entrega).

**Validaciones**
- `hse_ppe_replacement_items_other_needs_text`: CHECK (((reason <> 'OTRO'::text) OR (NULLIF(btrim(reason_other), ''::text) IS NOT NULL)))
- `hse_ppe_replacement_items_reason_check`: CHECK ((reason = ANY (ARRAY['DESGASTE'::text, 'DANO_ACCIDENTAL'::text, 'PERDIDA'::text, 'DEFECTO_FABRICA'::text, 'FIN_VIDA_UTIL'::text, 'CAMBIO_TALLA'::text, 'OTRO'::text])))
- `hse_ppe_replacement_items_void_needs_timestamp`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))

**Acceso (RLS activa)**
- `hse_ppe_replacement_items_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_ppe_replacement_items.submission_id) AS hse_can_write_submission)`
- `hse_ppe_replacement_items_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_ppe_replacement_items.submission_id) AS hse_can_read_submission)`
- `hse_ppe_replacement_items_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `hse_detail_void_stamp` → `hse_detail_void_stamp()`
- `update_hse_ppe_replacement_items_modtime` → `update_updated_at_column()`


## hse_rope_inspections

Inspección de cuerda, 1:1 con la entrega. Los puntos B/V/R/D van en hse_checklist_answers.

**Acceso (RLS activa)**
- `hse_rope_inspections_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_rope_inspections.submission_id) AS hse_can_write_submission)`
- `hse_rope_inspections_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_rope_inspections.submission_id) AS hse_can_read_submission)`
- `hse_rope_inspections_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_hse_rope_inspections_modtime` → `update_updated_at_column()`


## hse_safety_talk_attendees

Asistentes de la plática; cada uno firma su renglón en el teléfono de quien registra.

**Validaciones**
- `hse_safety_talk_attendees_void_needs_timestamp`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))

**Acceso (RLS activa)**
- `hse_safety_talk_attendees_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_safety_talk_attendees.submission_id) AS hse_can_write_submission)`
- `hse_safety_talk_attendees_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_safety_talk_attendees.submission_id) AS hse_can_read_submission)`
- `hse_safety_talk_attendees_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `hse_detail_void_stamp` → `hse_detail_void_stamp()`
- `update_hse_safety_talk_attendees_modtime` → `update_updated_at_column()`


## hse_safety_talks

Plática de seguridad (RS), 1:1 con la entrega. La firma del instructor es hse_submissions.signature_path.

**Validaciones**
- `hse_safety_talks_duration_min_check`: CHECK (((duration_min IS NULL) OR (duration_min >= 0)))
- `hse_safety_talks_event_type_check`: CHECK ((event_type = ANY (ARRAY['DIFUSION'::text, 'CAMPANA'::text, 'ATENCION_NC'::text, 'RUTINA'::text])))

**Acceso (RLS activa)**
- `hse_safety_talks_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_safety_talks.submission_id) AS hse_can_write_submission)`
- `hse_safety_talks_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_safety_talks.submission_id) AS hse_can_read_submission)`
- `hse_safety_talks_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_hse_safety_talks_modtime` → `update_updated_at_column()`


## hse_submission_photos

Fotos de una entrega HSE (opcionales; obligatorias en Reemplazo EPP; únicas evidencias de PT, JSA/AST y LOTO).

**Validaciones**
- `hse_submission_photos_submission_photo_key`: UNIQUE (submission_id, photo_id)
- `hse_submission_photos_void_needs_timestamp`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))

**Acceso (RLS activa)**
- `hse_submission_photos_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_submission_photos.submission_id) AS hse_can_write_submission)`
- `hse_submission_photos_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_submission_photos.submission_id) AS hse_can_read_submission)`
- `hse_submission_photos_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `hse_detail_void_stamp` → `hse_detail_void_stamp()`
- `update_hse_submission_photos_modtime` → `update_updated_at_column()`


## hse_submissions

Entrega de un formato HSE desde la app de campo. Las reglas (campos por frecuencia, retardo, duplicados, aprobación) las aplica el trigger private.hse_submission_rules. No se borra: se anula (voided).

**Validaciones**
- `hse_submissions_coverage_check`: CHECK (((coverage IS NULL) OR (coverage = ANY (ARRAY['DIARIO'::text, 'SEMANAL'::text]))))
- `hse_submissions_reason_check`: CHECK (((reason IS NULL) OR (reason = ANY (ARRAY['INGRESO'::text, 'RUTINARIA'::text, 'EXTRAORDINARIA'::text]))))
- `hse_submissions_status_check`: CHECK ((status = ANY (ARRAY['ENTREGADA'::text, 'DUPLICADA'::text, 'PENDIENTE'::text, 'APROBADA'::text, 'RECHAZADA'::text])))
- `hse_submissions_verdict_check`: CHECK (((verdict IS NULL) OR (verdict = ANY (ARRAY['APTO'::text, 'NO_APTO'::text]))))
- `hse_submissions_void_needs_timestamp`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))

**Acceso (RLS activa)**
- `hse_submissions_insert` (INSERT, authenticated) — revisa: `(private.is_project_team_member(project_id) OR ( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff))`
- `hse_submissions_select` (SELECT, authenticated) — usa: `private.hse_can_see_project(project_id)`
- `hse_submissions_update` (UPDATE, authenticated) — usa: `(private.is_project_team_member(project_id) OR ( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff))` — revisa: `(private.is_project_team_member(project_id) OR ( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `hse_submissions_promote` → `hse_submission_promote()`
- `hse_submissions_rules` → `hse_submission_rules()`
- `update_hse_submissions_modtime` → `update_updated_at_column()`


## hse_team_assets

Artículos que el portal asigna a cada equipo (los esperados cada mes). Mientras esté vacía, se espera uno de cada tipo.

**Validaciones**
- `hse_team_assets_valid_range`: CHECK (((valid_to IS NULL) OR (valid_from IS NULL) OR (valid_to >= valid_from)))
- `hse_team_assets_void_needs_timestamp`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))

**Acceso (RLS activa)**
- `hse_team_assets_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`
- `hse_team_assets_select` (SELECT, authenticated) — usa: `(( SELECT private.hse_is_team_member() AS hse_is_team_member) OR ( SELECT private.has_permission('hse'::text, 'read'::text) AS has_permission))`
- `hse_team_assets_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_hse_team_assets_modtime` → `update_updated_at_column()`


## hse_vehicle_inspections

Inspección de vehículo, 1:1 con la entrega. Documentos y puntos van en hse_checklist_answers.

**Validaciones**
- `hse_vehicle_inspections_fuel_level_check`: CHECK (((fuel_level IS NULL) OR (fuel_level = ANY (ARRAY['E'::text, '1/4'::text, '1/2'::text, '3/4'::text, 'F'::text]))))
- `hse_vehicle_inspections_odometer_km_check`: CHECK (((odometer_km IS NULL) OR (odometer_km >= 0)))

**Acceso (RLS activa)**
- `hse_vehicle_inspections_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_vehicle_inspections.submission_id) AS hse_can_write_submission)`
- `hse_vehicle_inspections_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_submission(hse_vehicle_inspections.submission_id) AS hse_can_read_submission)`
- `hse_vehicle_inspections_update` (UPDATE, authenticated) — usa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)` — revisa: `( SELECT private.hse_is_hse_staff() AS hse_is_hse_staff)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_hse_vehicle_inspections_modtime` → `update_updated_at_column()`


## hse_vital_signs

Signos vitales por persona evaluada. Datos sensibles: SELECT solo para private.hse_can_read_health() (HSE con hse:read_health y RH con personal_data:read); UPDATE y anulación solo HSE. El técnico que registra puede insertar pero no leer; reenvía con INSERT simple, el trigger hse_vital_signs_resend ignora ids ya enviados.

**Validaciones**
- `hse_vital_signs_age_check`: CHECK (((age IS NULL) OR ((age >= 0) AND (age <= 120))))
- `hse_vital_signs_sanity`: CHECK ((((systolic IS NULL) OR ((systolic >= 40) AND (systolic <= 300))) AND ((diastolic IS NULL) OR ((diastolic >= 20) AND (diastolic <= 200))) AND ((heart_rate IS NULL) OR ((heart_rate >= 20) AND (heart_rate <= 250))) AND ((temperature_c IS NULL) OR ((temperature_c >= (30)::numeric) AND (temperature_c <= (45)::numeric))) AND ((spo2 IS NULL) OR ((spo2 >= 0) AND (spo2 <= 100)))))
- `hse_vital_signs_void_needs_timestamp`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))

**Acceso (RLS activa)**
- `hse_vital_signs_insert` (INSERT, authenticated) — revisa: `( SELECT private.hse_can_write_submission(hse_vital_signs.submission_id) AS hse_can_write_submission)`
- `hse_vital_signs_select` (SELECT, authenticated) — usa: `( SELECT private.hse_can_read_health() AS hse_can_read_health)`
- `hse_vital_signs_update` (UPDATE, authenticated) — usa: `( SELECT private.has_permission('hse'::text, 'read_health'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('hse'::text, 'read_health'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `hse_detail_void_stamp` → `hse_detail_void_stamp()`
- `hse_vital_signs_range` → `hse_vital_signs_range()`
- `hse_vital_signs_resend` → `hse_vital_signs_resend()`
- `update_hse_vital_signs_modtime` → `update_updated_at_column()`


## instruments

**Validaciones**
- `instruments_serial_number_key`: UNIQUE (serial_number)

**Acceso (RLS activa)**
- `instruments_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `instruments_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## inventory_adjustment_items

**Validaciones**
- `inventory_adjustment_items_quantity_delta_check`: CHECK ((quantity_delta <> (0)::numeric))

**Acceso (RLS activa)**
- `inventory_adjustment_items_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`
- `inventory_adjustment_items_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `inventory_adjustment_items_guard` → `guard_warehouse_document_item()`


## inventory_adjustment_reasons

**Validaciones**
- `inventory_adjustment_reasons_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))
- `inventory_adjustment_reasons_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `inventory_adjustment_reasons_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission)`
- `inventory_adjustment_reasons_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## inventory_adjustments

**Acceso (RLS activa)**
- `inventory_adjustments_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`
- `inventory_adjustments_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `inventory_adjustments_guard` → `guard_warehouse_document()`


## job_position_roles

**Validaciones**
- `job_position_roles_role_key_check`: CHECK ((role_key <> ALL (ARRAY['client'::text, 'ti_lead'::text, 'ti_dev'::text])))

**Acceso (RLS activa)**
- `job_position_roles_select` (SELECT, authenticated) — usa: `private.is_staff()`
- `job_position_roles_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `technician_roles_on_position_role_change` → `technician_roles_on_position_role_change()`
- `update_job_position_roles_modtime` → `update_updated_at_column()`


## job_positions

**Validaciones**
- `job_positions_name_company_key`: UNIQUE (name, company)

**Acceso (RLS activa)**
- `job_positions_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`
- `job_positions_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_before` → `norm_sync_job_positions_before()`
- `update_job_positions_modtime` → `update_updated_at_column()`


## kpi_definitions

**Validaciones**
- `kpi_definitions_area_check`: CHECK ((area = ANY (ARRAY['calidad'::text, 'hse'::text])))
- `kpi_definitions_capture_mode_check`: CHECK ((capture_mode = ANY (ARRAY['calculado'::text, 'manual'::text])))
- `kpi_definitions_check`: CHECK (((target IS NULL) OR (warning_threshold IS NULL) OR
CASE direction
    WHEN 'mayor_mejor'::text THEN (warning_threshold <= target)
    ELSE (warning_threshold >= target)
END))
- `kpi_definitions_code_check`: CHECK ((code ~ '^(CAL|SEG)-[0-9]{2}$'::text))
- `kpi_definitions_direction_check`: CHECK ((direction = ANY (ARRAY['mayor_mejor'::text, 'menor_mejor'::text])))
- `kpi_definitions_multiplier_check`: CHECK ((multiplier > (0)::numeric))

**Acceso (RLS activa)**
- `kpi_definitions_insert` (INSERT, authenticated) — revisa: `private.is_document_area_head(area)`
- `kpi_definitions_select` (SELECT, authenticated) — usa: `private.can_read_documents(area)`
- `kpi_definitions_update` (UPDATE, authenticated) — usa: `private.is_document_area_head(area)` — revisa: `private.is_document_area_head(area)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `kpi_definitions_guard` → `guard_kpi_definition()`


## kpi_monthly_reports

**Validaciones**
- `kpi_monthly_reports_period_month_check`: CHECK ((period_month = (date_trunc('month'::text, (period_month)::timestamp with time zone))::date))

**Acceso (RLS activa)**
- `kpi_monthly_reports_insert` (INSERT, authenticated) — revisa: `( SELECT private.can_write_kpi_report() AS can_write_kpi_report)`
- `kpi_monthly_reports_select` (SELECT, authenticated) — usa: `( SELECT private.can_read_kpis() AS can_read_kpis)`
- `kpi_monthly_reports_update` (UPDATE, authenticated) — usa: `( SELECT private.can_write_kpi_report() AS can_write_kpi_report)` — revisa: `( SELECT private.can_write_kpi_report() AS can_write_kpi_report)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `kpi_monthly_reports_guard` → `guard_kpi_report()`


## kpi_monthly_snapshots

**Validaciones**
- `kpi_monthly_snapshots_denominator_check`: CHECK ((denominator >= (0)::numeric))
- `kpi_monthly_snapshots_kpi_code_period_month_company_id_wind_key`: UNIQUE NULLS NOT DISTINCT (kpi_code, period_month, company_id, wind_farm_id, service_id)
- `kpi_monthly_snapshots_multiplier_check`: CHECK ((multiplier > (0)::numeric))
- `kpi_monthly_snapshots_numerator_check`: CHECK ((numerator >= (0)::numeric))
- `kpi_monthly_snapshots_period_month_check`: CHECK ((period_month = (date_trunc('month'::text, (period_month)::timestamp with time zone))::date))

**Acceso (RLS activa)**
- `kpi_monthly_snapshots_insert` (INSERT, authenticated) — revisa: `private.can_write_documents(private.kpi_area(kpi_code))`
- `kpi_monthly_snapshots_select` (SELECT, authenticated) — usa: `private.can_read_documents(private.kpi_area(kpi_code))`
- `kpi_monthly_snapshots_update` (UPDATE, authenticated) — usa: `private.can_write_documents(private.kpi_area(kpi_code))` — revisa: `private.can_write_documents(private.kpi_area(kpi_code))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `kpi_monthly_snapshots_guard` → `guard_kpi_snapshot()`


## kpi_report_signoffs

**Validaciones**
- `kpi_report_signoffs_role_check`: CHECK ((role = ANY (ARRAY['elaboro_calidad'::text, 'elaboro_hse'::text, 'aprobo_direccion'::text])))

**Acceso (RLS activa)**
- `kpi_report_signoffs_insert` (INSERT, authenticated) — revisa: `private.can_sign_kpi_report(role)`
- `kpi_report_signoffs_select` (SELECT, authenticated) — usa: `( SELECT private.can_read_kpis() AS can_read_kpis)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `kpi_report_signoffs_guard` → `guard_kpi_signoff()`


## leave_request_approvals

**Validaciones**
- `leave_request_approvals_approver_role_check`: CHECK ((approver_role = ANY (ARRAY['jefe_directo'::text, 'rh'::text, 'planner'::text, 'supervisor'::text])))
- `leave_request_approvals_decision_check`: CHECK ((decision = ANY (ARRAY['APROBADA'::text, 'RECHAZADA'::text])))

**Acceso (RLS activa)**
- `leave_request_approvals_insert` (INSERT, authenticated) — revisa: `(( SELECT private.is_staff() AS is_staff) AND (EXISTS ( SELECT 1 FROM leave_requests r WHERE (r.id = leave_request_approvals.request_id))))`
- `leave_request_approvals_select` (SELECT, authenticated) — usa: `(EXISTS ( SELECT 1 FROM leave_requests r WHERE (r.id = leave_request_approvals.request_id)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `leave_request_approvals_guard` → `guard_leave_approval()`
- `leave_request_approvals_resolve` → `leave_request_resolve()`


## leave_requests

**Validaciones**
- `leave_requests_check`: CHECK ((end_date >= start_date))
- `leave_requests_status_check`: CHECK ((status = ANY (ARRAY['PENDIENTE'::text, 'APROBADA'::text, 'RECHAZADA'::text, 'CANCELADA'::text])))

**Acceso (RLS activa)**
- `leave_requests_insert` (INSERT, authenticated) — revisa: `((( SELECT private.is_staff() AS is_staff) AND (collaborator_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id))) OR ( SELECT private.has_permission('leave'::text, 'write'::text) AS has_permission))`
- `leave_requests_select` (SELECT, authenticated) — usa: `((collaborator_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('leave'::text, 'read'::text) AS has_permission) OR (EXISTS ( SELECT 1 FROM collaborators c WHERE ((c.id = leave_requests.collaborator_id) AND (c.manager_id = ( SELECT private.my_colla`
- `leave_requests_update` (UPDATE, authenticated) — usa: `((collaborator_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('leave'::text, 'write'::text) AS has_permission))` — revisa: `((collaborator_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('leave'::text, 'write'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `leave_requests_balance` → `guard_vacation_balance()`
- `leave_requests_guard` → `guard_leave_request()`


## leave_types

**Validaciones**
- `leave_types_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))

**Acceso (RLS activa)**
- `leave_types_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `leave_types_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## manufacturer_models

Turbine models of each manufacturer (N per manufacturer).

**Validaciones**
- `manufacturer_models_capacity_mw_check`: CHECK (((capacity_mw IS NULL) OR (capacity_mw > (0)::numeric)))
- `manufacturer_models_frequency_hz_check`: CHECK (((frequency_hz IS NULL) OR (frequency_hz > (0)::numeric)))
- `manufacturer_models_manufacturer_model_key`: UNIQUE (manufacturer_id, model)
- `manufacturer_models_rated_power_kw_check`: CHECK (((rated_power_kw IS NULL) OR (rated_power_kw > (0)::numeric)))
- `manufacturer_models_rotor_diameter_m_check`: CHECK (((rotor_diameter_m IS NULL) OR (rotor_diameter_m > (0)::numeric)))
- `manufacturer_models_tower_height_m_check`: CHECK (((tower_height_m IS NULL) OR (tower_height_m > (0)::numeric)))
- `manufacturer_models_voltage_v_check`: CHECK (((voltage_v IS NULL) OR (voltage_v > (0)::numeric)))

**Acceso (RLS activa)**
- `manufacturer_models_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('fabricantes'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('fabricantes'::text) AS can_access_registry)`
- `manufacturer_models_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_manufacturer_models_modtime` → `update_updated_at_column()`


## manufacturers

Wind turbine manufacturers: one row per manufacturer.

**Validaciones**
- `manufacturers_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `manufacturers_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('fabricantes'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('fabricantes'::text) AS can_access_registry)`
- `manufacturers_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_before` → `norm_sync_manufacturers_before()`
- `update_manufacturers_modtime` → `update_updated_at_column()`


## material_brands

**Acceso (RLS activa)**
- `material_brands_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)`
- `material_brands_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## material_fabric_weights

**Validaciones**
- `material_fabric_weights_weight_gsm_check`: CHECK ((weight_gsm > 0))

**Acceso (RLS activa)**
- `material_fabric_weights_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)`
- `material_fabric_weights_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## material_groups

**Validaciones**
- `material_groups_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))
- `material_groups_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `material_groups_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `material_groups_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## material_roles

**Acceso (RLS activa)**
- `material_roles_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `material_roles_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## material_usage_merge_log

**Acceso (RLS activa)**
- `material_usage_merge_log_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `material_usage_merge_log_select` (SELECT, authenticated) — usa: `(damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## materials

Repair materials catalog (consumables, tools, substances). Not linked to other tables yet.

**Validaciones**
- `materials_category_check`: CHECK ((category = ANY (ARRAY['consumable'::text, 'tool'::text, 'substance'::text, 'fabric'::text])))
- `materials_category_name_key`: UNIQUE (category, name)
- `materials_code_check`: CHECK ((code ~ '^[A-Z]{3}-([A-ZÁÉÍÓÚ]{3}-)?[0-9]{3,5}$'::text))
- `materials_code_key`: UNIQUE (code)

**Acceso (RLS activa)**
- `materials_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)`
- `materials_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_after` → `norm_sync_material_brands()`
- `update_materials_modtime` → `update_updated_at_column()`


## measurement_units

**Validaciones**
- `measurement_units_code_check`: CHECK ((code ~ '^[a-z]+$'::text))
- `measurement_units_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `measurement_units_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `measurement_units_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('materiales'::text) AS can_access_registry)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## module_actions

**Validaciones**
- `module_actions_action_check`: CHECK ((action ~ '^[a-z][a-z0-9_]*$'::text))

**Acceso (RLS activa)**
- `module_actions_select` (SELECT, authenticated) — usa: `true`
- `module_actions_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## mx_states

**Validaciones**
- `mx_states_code_check`: CHECK ((code ~ '^[A-Z]{3}$'::text))
- `mx_states_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `mx_states_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `mx_states_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission) OR ( SELECT private.has_role('hse'::text) AS has_role))` — revisa: `(( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission) OR ( SELECT private.has_role('hse'::text) AS has_role))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## nonconformities

**Validaciones**
- `nonconformities_area_check`: CHECK ((area = ANY (ARRAY['calidad'::text, 'hse'::text])))
- `nonconformities_area_folio_key`: UNIQUE (area, folio)
- `nonconformities_check`: CHECK (((closed_at IS NULL) OR (verified_on IS NOT NULL)))
- `nonconformities_check1`: CHECK (((verified_on IS NULL) OR (verified_on >= detected_on)))
- `nonconformities_check2`: CHECK (((client_validated_on IS NULL) OR (evidence_sent_at IS NOT NULL)))
- `nonconformities_check3`: CHECK (((client_validated_by IS NULL) OR (client_validated_on IS NOT NULL)))
- `nonconformities_root_cause_method_check`: CHECK ((root_cause_method = ANY (ARRAY['cinco_porques'::text, 'ishikawa'::text])))

**Acceso (RLS activa)**
- `nonconformities_insert` (INSERT, authenticated) — revisa: `(private.can_write_documents(area) OR ((area = 'calidad'::text) AND (origin_code = 'retrabajo'::text) AND ( SELECT private.can_register_rework() AS can_register_rework)))`
- `nonconformities_select` (SELECT, authenticated) — usa: `(private.can_read_documents(area) OR (reported_by = ( SELECT auth.uid() AS uid)) OR private.is_nc_responsible(id))`
- `nonconformities_update` (UPDATE, authenticated) — usa: `private.can_write_documents(area)` — revisa: `private.can_write_documents(area)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `nonconformities_guard` → `guard_nonconformity()`
- `nonconformities_notify` → `notify_nonconformity()`


## nonconformity_causes

**Validaciones**
- `nonconformity_causes_category_check`: CHECK ((category = ANY (ARRAY['mano_de_obra'::text, 'metodo'::text, 'material'::text, 'maquinaria'::text, 'medicion'::text, 'medio_ambiente'::text])))
- `nonconformity_causes_seq_check`: CHECK ((seq >= 1))

**Acceso (RLS activa)**
- `nonconformity_causes_select` (SELECT, authenticated) — usa: `private.can_read_nc(nonconformity_id)`
- `nonconformity_causes_write` (ALL, authenticated) — usa: `private.can_write_documents(private.nc_area(nonconformity_id))` — revisa: `private.can_write_documents(private.nc_area(nonconformity_id))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `nonconformity_causes_guard` → `guard_nonconformity_cause()`


## nonconformity_origins

**Validaciones**
- `nonconformity_origins_area_check`: CHECK ((area = ANY (ARRAY['calidad'::text, 'hse'::text, 'ambas'::text])))
- `nonconformity_origins_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))

**Acceso (RLS activa)**
- `nonconformity_origins_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `nonconformity_origins_write` (ALL, authenticated) — usa: `(( SELECT private.is_document_area_head('calidad'::text) AS is_document_area_head) OR ( SELECT private.is_document_area_head('hse'::text) AS is_document_area_head) OR ( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission))` — revisa: `(( SELECT private.is_document_area_head('calidad'::text) AS is_document_area_head) OR ( SELECT private.is_document_area_head('hse'::text) AS is_document_area_head) OR ( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## notifications

**Validaciones**
- `notifications_body_check`: CHECK (((body IS NULL) OR (char_length(body) <= 1000)))
- `notifications_kind_check`: CHECK ((kind = ANY (ARRAY['ticket'::text, 'sistema'::text])))
- `notifications_link_check`: CHECK (((link IS NULL) OR ((link ~ '^/[A-Za-z0-9]'::text) AND (char_length(link) <= 300))))
- `notifications_title_check`: CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200)))

**Acceso (RLS activa)**
- `notifications_select` (SELECT, authenticated) — usa: `(user_id = ( SELECT auth.uid() AS uid))`
- `notifications_update` (UPDATE, authenticated) — usa: `(user_id = ( SELECT auth.uid() AS uid))` — revisa: `(user_id = ( SELECT auth.uid() AS uid))`

**Disparadores**
- `notifications_guard_email` → `guard_notification_email()`


## odoo_requisitions

**Validaciones**
- `odoo_requisitions_folio_check`: CHECK ((folio ~ '^\S+$'::text))
- `odoo_requisitions_folio_key`: UNIQUE (folio)
- `odoo_requisitions_screenshot_file_id_key`: UNIQUE (screenshot_file_id)

**Acceso (RLS activa)**
- `odoo_requisitions_insert` (INSERT, authenticated) — revisa: `( SELECT private.can_register_requisition() AS can_register_requisition)`
- `odoo_requisitions_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_register_requisition() AS can_register_requisition) OR ( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `odoo_requisitions_guard` → `guard_odoo_requisition()`


## operating_zones

**Validaciones**
- `operating_zones_code_check`: CHECK ((code ~ '^[a-z]+$'::text))
- `operating_zones_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `operating_zones_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `operating_zones_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## personnel_replacements

**Validaciones**
- `personnel_replacements_check`: CHECK ((replacement_collaborator_id <> replaced_collaborator_id))
- `personnel_replacements_check1`: CHECK (((status = 'SOLICITADO'::text) = (authorized_at IS NULL)))
- `personnel_replacements_status_check`: CHECK ((status = ANY (ARRAY['SOLICITADO'::text, 'AUTORIZADO'::text, 'RECHAZADO'::text])))

**Acceso (RLS activa)**
- `personnel_replacements_insert` (INSERT, authenticated) — revisa: `( SELECT private.can_request_replacement() AS can_request_replacement)`
- `personnel_replacements_select` (SELECT, authenticated) — usa: `(( SELECT private.can_read_access() AS can_read_access) OR (requested_by = ( SELECT auth.uid() AS uid)))`
- `personnel_replacements_update` (UPDATE, authenticated) — usa: `private.can_authorize_replacement(project_id)` — revisa: `private.can_authorize_replacement(project_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `personnel_replacements_apply` → `apply_personnel_replacement()`
- `personnel_replacements_guard` → `guard_personnel_replacement()`
- `personnel_replacements_notify` → `notify_personnel_replacement()`


## photos

**Validaciones**
- `photos_blade_position_check`: CHECK ((blade_position = ANY (ARRAY['A'::text, 'B'::text, 'C'::text])))
- `photos_check`: CHECK (((context <> 'DAILY_REPORT'::text) OR (report_id IS NOT NULL)))
- `photos_check1`: CHECK (((context <> 'REPAIR'::text) OR ((damage_id IS NOT NULL) AND (process_id IS NOT NULL) AND (photo_type_id IS NOT NULL))))
- `photos_context_check`: CHECK ((context = ANY (ARRAY['DAILY_REPORT'::text, 'REPAIR'::text, 'HELPER_ASSIST'::text])))
- `photos_height_px_check`: CHECK ((height_px > 0))
- `photos_photo_kind_check`: CHECK ((photo_kind = 'HITO'::text))
- `photos_review_status_check`: CHECK ((review_status = ANY (ARRAY['PENDING'::text, 'APPROVED'::text, 'REJECTED'::text])))
- `photos_sha256_check`: CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))
- `photos_size_bytes_check`: CHECK ((size_bytes >= 0))
- `photos_storage_path_key`: UNIQUE (storage_path)
- `photos_taken_by_role_check`: CHECK ((taken_by_role = ANY (ARRAY['PRINCIPAL'::text, 'AYUDANTE'::text])))
- `photos_width_px_check`: CHECK ((width_px > 0))
- `photos_zone_needs_damage_check`: CHECK (((zone_id IS NULL) OR (damage_id IS NOT NULL)))

**Acceso (RLS activa)**
- `photos_insert` (INSERT, authenticated) — revisa: `(private.is_project_team_member(project_id) OR ( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission))`
- `photos_select` (SELECT, authenticated) — usa: `((private.is_project_team_member(project_id) OR ((damage_id IS NOT NULL) AND (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids))) OR ((report_id IS NOT NULL) AND (report_id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids))) OR ((damage_id IS NULL) A`
- `photos_update` (UPDATE, authenticated) — usa: `(private.is_project_team_member(project_id) OR ( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission))` — revisa: `(private.is_project_team_member(project_id) OR ( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `photos_guard_finalized_damage` → `guard_finalized_damage_children()`
- `photos_reactivate_zone` → `reactivate_captured_zone()`


## pilots

personal con licencias de pilotos RPAS

**Validaciones**
- `pilots_email_unique`: UNIQUE (email)

**Acceso (RLS activa)**
- `pilots_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `pilots_select` (SELECT, authenticated) — usa: `((lower(email) = lower(( SELECT (auth.jwt() ->> 'email'::text)))) OR private.is_staff())`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## planning_drafts

**Validaciones**
- `planning_drafts_snapshot_check`: CHECK ((jsonb_typeof(snapshot) = 'object'::text))

**Acceso (RLS activa)**
- `planning_drafts_delete` (DELETE, authenticated) — usa: `(( SELECT private.can_plan() AS can_plan) AND ((saved_by = ( SELECT auth.uid() AS uid)) OR (saved_at < (now() - '24:00:00'::interval))))`
- `planning_drafts_insert` (INSERT, authenticated) — revisa: `( SELECT private.can_plan() AS can_plan)`
- `planning_drafts_select` (SELECT, authenticated) — usa: `((project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `planning_drafts_update` (UPDATE, authenticated) — usa: `( SELECT private.can_plan() AS can_plan)` — revisa: `( SELECT private.can_plan() AS can_plan)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `planning_drafts_guard` → `guard_planning_draft()`


## planning_versions

**Validaciones**
- `planning_versions_check`: CHECK (((restored_from IS NULL) OR (restored_from < version_no)))
- `planning_versions_restored_from_check`: CHECK ((restored_from >= 1))
- `planning_versions_snapshot_check`: CHECK ((jsonb_typeof(snapshot) = 'object'::text))
- `planning_versions_version_no_check`: CHECK ((version_no >= 1))

**Acceso (RLS activa)**
- `planning_versions_select` (SELECT, authenticated) — usa: `((project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## process_form_fields

Campos que el técnico llena en cada proceso de reparación de palas. field_key es la clave en process_runs.params.

**Validaciones**
- `process_form_fields_check`: CHECK (((unit IS NULL) OR (data_type = 'number'::text)))
- `process_form_fields_data_type_check`: CHECK ((data_type = ANY (ARRAY['text'::text, 'number'::text, 'date'::text, 'textarea'::text])))
- `process_form_fields_field_key_check`: CHECK ((field_key ~ '^[a-z][a-z0-9_]*$'::text))

**Acceso (RLS activa)**
- `process_form_fields_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `process_form_fields_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## process_run_corrections

**Acceso (RLS activa)**
- `process_run_corrections_select` (SELECT, authenticated) — usa: `((NOT ( SELECT private.has_role('client'::text) AS has_role)) AND (EXISTS ( SELECT 1 FROM process_runs r WHERE ((r.id = process_run_corrections.run_id) AND (private.is_damage_member(r.damage_id) OR (r.damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## process_runs

**Validaciones**
- `process_runs_attempt_check`: CHECK ((attempt >= 1))
- `process_runs_damage_id_zone_id_process_id_key`: UNIQUE NULLS NOT DISTINCT (damage_id, zone_id, process_id)
- `process_runs_params_check`: CHECK ((jsonb_typeof(params) = 'object'::text))
- `process_runs_status_check`: CHECK ((status = ANY (ARRAY['BORRADOR'::text, 'NO_REALIZADO'::text, 'ENVIADO_A_CALIDAD'::text, 'APROBADO'::text, 'RECHAZADO'::text])))

**Acceso (RLS activa)**
- `process_runs_insert` (INSERT, authenticated) — revisa: `private.is_damage_member(damage_id)`
- `process_runs_select` (SELECT, authenticated) — usa: `((private.is_damage_member(damage_id) OR (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids))) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `process_runs_update` (UPDATE, authenticated) — usa: `private.is_damage_member(damage_id)` — revisa: `private.is_damage_member(damage_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `process_runs_guard_finalized_damage` → `guard_finalized_damage_children()`
- `process_runs_guard_review` → `guard_process_run_review()`
- `process_runs_reactivate_zone` → `reactivate_captured_zone()`


## project_access

**Acceso (RLS activa)**
- `access_admin_delete` (DELETE, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `access_admin_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `access_admin_update` (UPDATE, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `access_select` (SELECT, authenticated) — usa: `((user_id = ( SELECT auth.uid() AS uid)) OR (( SELECT private.is_staff() AS is_staff) AND ( SELECT private.has_permission('inspections'::text, 'read'::text) AS has_permission)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## project_damage_photos

**Validaciones**
- `project_damage_photos_source_check`: CHECK ((source = ANY (ARRAY['captura'::text, 'inspeccion'::text])))
- `project_damage_photos_storage_path_key`: UNIQUE (storage_path)

**Acceso (RLS activa)**
- `project_damage_photos_select` (SELECT, authenticated) — usa: `private.can_read_damage_photos(damage_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## project_farms

**Acceso (RLS activa)**
- `pfarms_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `pfarms_select` (SELECT, authenticated) — usa: `private.can_read_project(project_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## project_members

**Acceso (RLS activa)**
- `project_members_select` (SELECT, authenticated) — usa: `(project_id IN ( SELECT private.readable_project_ids() AS readable_project_ids))`
- `project_members_write` (ALL, authenticated) — usa: `(project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids))` — revisa: `(project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## project_non_working_days

**Acceso (RLS activa)**
- `project_non_working_days_select` (SELECT, authenticated) — usa: `(project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids))`
- `project_non_working_days_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))` — revisa: `( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## project_role_event_members

**Validaciones**
- `project_role_event_members_role_check`: CHECK ((role = ANY (ARRAY['principal'::text, 'helper'::text])))

**Acceso (RLS activa)**
- `project_role_event_members_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (event_id IN ( SELECT e.id FROM project_role_events e WHERE (e.project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))))` — revisa: `( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)`
- `project_role_event_members_select` (SELECT, authenticated) — usa: `((event_id IN ( SELECT e.id FROM project_role_events e WHERE (e.project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## project_role_events

**Acceso (RLS activa)**
- `project_role_events_admin_write` (ALL, public) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))` — revisa: `( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)`
- `project_role_events_select` (SELECT, public) — usa: `((project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_after` → `norm_sync_role_events()`


## project_team_turbines

**Validaciones**
- `project_team_turbines_project_turbine_key`: UNIQUE (project_id, turbine_id)

**Acceso (RLS activa)**
- `project_team_turbines_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))` — revisa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))`
- `project_team_turbines_select` (SELECT, authenticated) — usa: `((project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `project_team_turbines_guard` → `guard_project_team_turbine()`


## project_teams

**Validaciones**
- `project_teams_id_project_key`: UNIQUE (id, project_id)
- `project_teams_mobilization_order`: CHECK (((demobilized_on IS NULL) OR (mobilized_on IS NULL) OR (demobilized_on >= mobilized_on)))

**Acceso (RLS activa)**
- `project_teams_admin_write` (ALL, public) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))` — revisa: `( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)`
- `project_teams_select` (SELECT, public) — usa: `((project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## project_technicians

**Validaciones**
- `project_technicians_access_status_check`: CHECK ((access_status = ANY (ARRAY['PENDIENTE_DOCUMENTOS'::text, 'ENVIADO_CLIENTE'::text, 'LIBERADO'::text, 'RECHAZADO'::text])))

**Acceso (RLS activa)**
- `project_technicians_access_update` (UPDATE, authenticated) — usa: `( SELECT private.can_manage_access() AS can_manage_access)` — revisa: `( SELECT private.can_manage_access() AS can_manage_access)`
- `project_technicians_admin_write` (ALL, public) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))` — revisa: `( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)`
- `project_technicians_select` (SELECT, public) — usa: `((project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `project_technicians_guard_access` → `guard_technician_access()`


## project_turbines

**Acceso (RLS activa)**
- `project_turbines_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))` — revisa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))`
- `project_turbines_select` (SELECT, authenticated) — usa: `(project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `project_turbines_cover_delete` → `guard_project_turbines_cover()`
- `project_turbines_cover_insert` → `guard_project_turbines_cover()`
- `project_turbines_cover_update` → `guard_project_turbines_cover()`
- `project_turbines_guard` → `guard_project_turbine()`


## project_wind_farms

**Acceso (RLS activa)**
- `project_wind_farms_admin_write` (ALL, public) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))` — revisa: `( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)`
- `project_wind_farms_select` (SELECT, public) — usa: `(project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## projects

**Validaciones**
- `projects_lat_check`: CHECK (((lat IS NULL) OR ((lat >= ('-90'::integer)::double precision) AND (lat <= (90)::double precision))))
- `projects_lon_check`: CHECK (((lon IS NULL) OR ((lon >= ('-180'::integer)::double precision) AND (lon <= (180)::double precision))))
- `projects_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `projects_delete` (DELETE, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `projects_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `projects_select` (SELECT, authenticated) — usa: `(((id IN ( SELECT private.readable_project_ids() AS readable_project_ids)) OR (created_by = ( SELECT auth.uid() AS uid))) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `projects_update` (UPDATE, authenticated) — usa: `(id IN ( SELECT private.writable_project_ids() AS writable_project_ids))` — revisa: `(id IN ( SELECT private.writable_project_ids() AS writable_project_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_after` → `norm_sync_projects_after()`
- `norm_00_sync_before` → `norm_sync_projects_before()`
- `projects_normalize_staff` → `normalize_project_staff()`
- `projects_sync_staff_access` → `sync_staff_project_access()`
- `trg_sync_project_relations` → `sync_project_relations()`
- `update_projects_modtime` → `update_updated_at_column()`


## projects_backoffice

Back-office projects (structure from Salvacon PROYECTOS). Empty on purpose: no data is migrated yet; separate from public.projects.

**Validaciones**
- `projects_backoffice_daily_work_minutes_check`: CHECK (((daily_work_minutes >= 1) AND (daily_work_minutes <= 1440)))
- `projects_backoffice_field_app_check`: CHECK ((field_app = 'NUEVA'::text))
- `projects_backoffice_sales_order_folio_check`: CHECK ((sales_order_folio ~ '^\S+$'::text))
- `projects_backoffice_sales_order_folio_key`: UNIQUE (sales_order_folio)
- `projects_backoffice_service_line_check`: CHECK ((service_line = ANY (ARRAY['MANTENIMIENTO'::text, 'PALAS'::text])))
- `projects_backoffice_status_check`: CHECK (((status IS NULL) OR (status = ANY (ARRAY['planificacion'::text, 'programado'::text, 'en_ejecucion'::text, 'pausado'::text, 'finalizado'::text, 'cancelado'::text, 'rechazado'::text]))))
- `projects_backoffice_time_zone_check`: CHECK ((time_zone ~ '^[A-Za-z]+(/[A-Za-z_]+)+$'::text))
- `projects_backoffice_time_zone_valid`: CHECK (private.is_valid_time_zone(time_zone))
- `projects_backoffice_work_weekdays_check`: CHECK ((work_weekdays <@ ARRAY[(1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint, (7)::smallint]))

**Acceso (RLS activa)**
- `projects_backoffice_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission) AND ((( SELECT private.has_permission('projects'::text, 'read'::text) AS has_permission) AND (( SELECT private.project_scope_all() AS project_scope_all) OR (service_line IN ( SELECT unnest(private.my_project_lines()` — revisa: `( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)`
- `projects_backoffice_select` (SELECT, authenticated) — usa: `(((( SELECT private.has_permission('projects'::text, 'read'::text) AS has_permission) AND (( SELECT private.project_scope_all() AS project_scope_all) OR (service_line IN ( SELECT unnest(private.my_project_lines()) AS unnest)))) OR (((( SELECT private.my_collaborator_id() AS my_collaborator_id) = pla`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_before` → `norm_sync_projects_backoffice_before()`
- `projects_backoffice_assign_code` → `assign_project_code()`
- `projects_backoffice_code_guard` → `guard_project_code()`
- `projects_backoffice_guard_commercial_approval` → `guard_commercial_approval()`
- `projects_backoffice_notify_activation` → `notify_service_activated()`
- `update_projects_backoffice_modtime` → `update_updated_at_column()`


## repair_blade_photos

**Validaciones**
- `repair_blade_photos_context_check`: CHECK ((((damage_id IS NOT NULL) AND (project_id IS NULL) AND (turbine_id IS NULL) AND (blade_position IS NULL)) OR ((damage_id IS NULL) AND (project_id IS NOT NULL))))

**Acceso (RLS activa)**
- `repair_blade_photos_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND ((damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) OR ((damage_id IS NULL) AND (project_id IN ( SELECT private.repair_project_ids() AS repair_project_ids)))))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_blade_photos_select` (SELECT, authenticated) — usa: `((damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) OR ((damage_id IS NULL) AND (project_id IN ( SELECT private.repair_project_ids() AS repair_project_ids))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_damage_families

Familias del catálogo de daños de pala («Catalogo de danos.xlsx», 17-dic)

**Validaciones**
- `repair_damage_families_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))
- `repair_damage_families_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `repair_damage_families_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `repair_damage_families_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_damage_photos

**Acceso (RLS activa)**
- `repair_damage_photos_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_damage_photos_select` (SELECT, authenticated) — usa: `(damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_damage_sections

**Validaciones**
- `repair_damage_sections_status_check`: CHECK (((status >= 0) AND (status <= 3)))

**Acceso (RLS activa)**
- `repair_damage_sections_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_damage_sections_select` (SELECT, authenticated) — usa: `((damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_damage_signoffs

**Acceso (RLS activa)**
- `repair_damage_signoffs_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (signer_role <> 'calidad'::text) AND (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))` — revisa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (signer_role <> 'calidad'::text) AND (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))`
- `repair_damage_signoffs_select` (SELECT, authenticated) — usa: `((damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_damage_tool_kits

Kit de herramientas que el técnico confirmó en un daño. Al guardarlo se llena repair_damage_tools.

**Validaciones**
- `repair_damage_tool_kits_tool_ids_check`: CHECK ((cardinality(tool_ids) > 0))

**Acceso (RLS activa)**
- `repair_damage_tool_kits_insert` (INSERT, authenticated) — revisa: `private.is_damage_member(damage_id)`
- `repair_damage_tool_kits_select` (SELECT, authenticated) — usa: `((NOT ( SELECT private.has_role('client'::text) AS has_role)) AND (private.is_damage_member(damage_id) OR (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids))))`
- `repair_damage_tool_kits_update` (UPDATE, authenticated) — usa: `private.is_damage_member(damage_id)` — revisa: `private.is_damage_member(damage_id)`

**Disparadores**
- `a_guard_released_damage` → `guard_released_damage_tools()`
- `apply_damage_tool_kit` → `apply_damage_tool_kit()`
- `audit_capture_row_changes` → `audit_row_change()`
- `b_prepare_damage_tool_kit` → `prepare_damage_tool_kit()`


## repair_damage_tools

Herramientas usadas en la reparación de un daño, marcadas por el técnico. is_used = false: se desmarcó.

**Acceso (RLS activa)**
- `repair_damage_tools_insert` (INSERT, authenticated) — revisa: `private.is_damage_member(damage_id)`
- `repair_damage_tools_select` (SELECT, authenticated) — usa: `((NOT ( SELECT private.has_role('client'::text) AS has_role)) AND (private.is_damage_member(damage_id) OR (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids))))`
- `repair_damage_tools_update` (UPDATE, authenticated) — usa: `private.is_damage_member(damage_id)` — revisa: `private.is_damage_member(damage_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `repair_damage_tools_guard_released_damage` → `guard_released_damage_tools()`


## repair_damage_type_aliases

**Acceso (RLS activa)**
- `repair_damage_type_aliases_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `repair_damage_type_aliases_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_damage_types

**Validaciones**
- `repair_damage_types_active_complete`: CHECK (((NOT is_active) OR ((family_code IS NOT NULL) AND (location IS NOT NULL))))
- `repair_damage_types_location_check`: CHECK ((location = ANY (ARRAY['interno'::text, 'externo'::text, 'ambos'::text])))
- `repair_damage_types_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `repair_damage_types_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `repair_damage_types_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_damage_zones

Zonas de la pala agregadas a un daño. La principal no está aquí: es repair_damages.location_id. Para contar daños, usar repair_damages.

**Validaciones**
- `repair_damage_zones_damage_id_location_id_key`: UNIQUE (damage_id, location_id)
- `repair_damage_zones_id_damage_id_key`: UNIQUE (id, damage_id)

**Acceso (RLS activa)**
- `repair_damage_zones_insert` (INSERT, authenticated) — revisa: `(private.is_damage_member(damage_id) OR ( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission))`
- `repair_damage_zones_select` (SELECT, authenticated) — usa: `(private.is_damage_member(damage_id) OR (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))`
- `repair_damage_zones_update` (UPDATE, authenticated) — usa: `(private.is_damage_member(damage_id) OR ( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission))` — revisa: `(private.is_damage_member(damage_id) OR ( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission))`

**Disparadores**
- `a_guard_finalized_damage` → `guard_finalized_damage_children()`
- `audit_capture_row_changes` → `audit_row_change()`
- `b_prepare_damage_zone` → `prepare_damage_zone()`


## repair_damages

**Validaciones**
- `repair_damages_damage_age_months_check`: CHECK ((damage_age_months >= 0))
- `repair_damages_edge_side_check`: CHECK ((edge_side = ANY (ARRAY['LE'::text, 'TE'::text])))
- `repair_damages_finalized_only_when_final`: CHECK (((status = 'finalizado'::text) OR ((finalized_by IS NULL) AND (finalized_at IS NULL))))
- `repair_damages_id_project_key`: UNIQUE (id, project_id)
- `repair_damages_severity_check`: CHECK (((severity >= 1) AND (severity <= 5)))
- `repair_damages_shell_side_check`: CHECK ((shell_side = ANY (ARRAY['LW'::text, 'WW'::text])))
- `repair_damages_status_check`: CHECK ((status = ANY (ARRAY['en_proceso'::text, 'finalizado'::text])))

**Acceso (RLS activa)**
- `repair_damages_admin_update` (UPDATE, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))` — revisa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))`
- `repair_damages_app_finalize` (UPDATE, authenticated) — usa: `private.is_project_team_member(project_id)` — revisa: `private.is_project_team_member(project_id)`
- `repair_damages_select` (SELECT, authenticated) — usa: `((id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `repair_damages_supervisor_select` (SELECT, authenticated) — usa: `(( SELECT private.has_role('supervisor'::text) AS has_role) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)) AND (legacy_source IS NULL) AND (legacy_id IS NULL) AND (NOT is_archived) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `repair_damages_app_guard` → `guard_app_damage_update()`
- `repair_damages_archive_guard` → `guard_damage_archive()`
- `repair_damages_finalize` → `repair_damage_finalize()`


## repair_locations

**Validaciones**
- `repair_locations_code_key`: UNIQUE (code)
- `repair_locations_side_check`: CHECK ((side = ANY (ARRAY['LE'::text, 'TE'::text, 'LW'::text, 'WW'::text])))
- `repair_locations_zone_check`: CHECK ((zone = ANY (ARRAY['root'::text, 'mid'::text, 'tip'::text])))
- `repair_locations_zone_side_key`: UNIQUE (zone, side)

**Acceso (RLS activa)**
- `repair_locations_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `repair_locations_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_material_consumptions

**Validaciones**
- `repair_material_consumptions_check`: CHECK (((NOT voided) OR (voided_at IS NOT NULL)))
- `repair_material_consumptions_quantity_check`: CHECK ((quantity > (0)::numeric))
- `repair_material_consumptions_source_check`: CHECK ((source = ANY (ARRAY['app'::text, 'excel_almacen'::text])))
- `repair_material_consumptions_unit_check`: CHECK ((unit = ANY (ARRAY['pza'::text, 'm'::text, 'kg'::text, 'lts'::text, 'galones'::text, 'rollos'::text, 'caja'::text])))
- `repair_material_consumptions_zone_needs_process_check`: CHECK (((zone_id IS NULL) OR (process_id IS NOT NULL)))

**Acceso (RLS activa)**
- `repair_material_consumptions_insert` (INSERT, authenticated) — revisa: `(private.is_project_team_member(project_id) OR ( SELECT private.has_permission('warehouse'::text, 'correct_consumption'::text) AS has_permission))`
- `repair_material_consumptions_select` (SELECT, authenticated) — usa: `((private.is_project_team_member(project_id) OR (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) OR (( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission) AND (project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))) AND`
- `repair_material_consumptions_update` (UPDATE, authenticated) — usa: `(private.is_project_team_member(project_id) OR ( SELECT private.has_permission('warehouse'::text, 'correct_consumption'::text) AS has_permission))` — revisa: `(private.is_project_team_member(project_id) OR ( SELECT private.has_permission('warehouse'::text, 'correct_consumption'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `repair_material_consumptions_guard_finalized_damage` → `guard_finalized_damage_children()`
- `repair_material_consumptions_overuse` → `notify_material_overuse()`
- `repair_material_consumptions_reactivate_zone` → `reactivate_captured_zone()`
- `repair_material_consumptions_void` → `consumption_void()`


## repair_material_usage

**Validaciones**
- `repair_material_usage_damage_material_key`: UNIQUE (damage_id, material_id)

**Acceso (RLS activa)**
- `repair_material_usage_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_material_usage_select` (SELECT, authenticated) — usa: `((damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_material_usage_lots

**Acceso (RLS activa)**
- `repair_material_usage_lots_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (usage_id IN ( SELECT private.visible_material_usage_ids() AS visible_material_usage_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_material_usage_lots_select` (SELECT, authenticated) — usa: `(usage_id IN ( SELECT private.visible_material_usage_ids() AS visible_material_usage_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_parameters

**Acceso (RLS activa)**
- `repair_parameters_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `repair_parameters_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_photo_types

**Validaciones**
- `repair_photo_types_applies_to_check`: CHECK ((applies_to = ANY (ARRAY['reparacion'::text, 'pala'::text, 'material'::text])))
- `repair_photo_types_sort_order_key`: UNIQUE (sort_order)

**Acceso (RLS activa)**
- `repair_photo_types_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `repair_photo_types_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_photos

**Validaciones**
- `repair_photos_file_status_check`: CHECK ((file_status = ANY (ARRAY['pendiente_respaldo'::text, 'disponible'::text, 'perdido'::text])))
- `repair_photos_source_check`: CHECK ((source = ANY (ARRAY['reparacion'::text, 'pala'::text])))

**Acceso (RLS activa)**
- `repair_photos_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND ((damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) OR ((damage_id IS NULL) AND (project_id IN ( SELECT private.repair_project_ids() AS repair_project_ids)))))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_photos_select` (SELECT, authenticated) — usa: `((damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) OR ((damage_id IS NULL) AND (project_id IN ( SELECT private.repair_project_ids() AS repair_project_ids))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_process_material_roles

**Acceso (RLS activa)**
- `repair_process_material_roles_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `repair_process_material_roles_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_process_parameters

**Acceso (RLS activa)**
- `repair_process_parameters_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `repair_process_parameters_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_process_run_material_lots

**Acceso (RLS activa)**
- `repair_process_run_material_lots_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (run_id IN ( SELECT private.visible_repair_run_ids() AS visible_repair_run_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_process_run_material_lots_select` (SELECT, authenticated) — usa: `(run_id IN ( SELECT private.visible_repair_run_ids() AS visible_repair_run_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_process_run_materials

**Acceso (RLS activa)**
- `repair_process_run_materials_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (run_id IN ( SELECT private.visible_repair_run_ids() AS visible_repair_run_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_process_run_materials_select` (SELECT, authenticated) — usa: `(run_id IN ( SELECT private.visible_repair_run_ids() AS visible_repair_run_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_process_run_measurements

**Acceso (RLS activa)**
- `repair_process_run_measurements_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (run_id IN ( SELECT private.visible_repair_run_ids() AS visible_repair_run_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_process_run_measurements_select` (SELECT, authenticated) — usa: `(run_id IN ( SELECT private.visible_repair_run_ids() AS visible_repair_run_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_process_run_sides

**Validaciones**
- `repair_process_run_sides_side_check`: CHECK ((side = ANY (ARRAY['LE'::text, 'TE'::text, 'LW'::text, 'WW'::text])))

**Acceso (RLS activa)**
- `repair_process_run_sides_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (run_id IN ( SELECT private.visible_repair_run_ids() AS visible_repair_run_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_process_run_sides_select` (SELECT, authenticated) — usa: `(run_id IN ( SELECT private.visible_repair_run_ids() AS visible_repair_run_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_process_runs

**Validaciones**
- `repair_process_runs_damage_process_key`: UNIQUE (damage_id, process_id)

**Acceso (RLS activa)**
- `repair_process_runs_admin_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission) AND (damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)))` — revisa: `( SELECT private.has_permission('repair_reviews'::text, 'approve'::text) AS has_permission)`
- `repair_process_runs_select` (SELECT, authenticated) — usa: `((damage_id IN ( SELECT private.visible_damage_ids() AS visible_damage_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## repair_processes

**Validaciones**
- `repair_processes_code_key`: UNIQUE (code)
- `repair_processes_sort_order_key`: UNIQUE (sort_order)

**Acceso (RLS activa)**
- `repair_processes_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('repairs'::text, 'configure'::text) AS has_permission)`
- `repair_processes_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## report_signatures

**Validaciones**
- `report_signatures_signature_sha256_check`: CHECK ((signature_sha256 ~ '^[0-9a-f]{64}$'::text))
- `report_signatures_signer_role_check`: CHECK ((signer_role = ANY (ARRAY['TECNICO_LIDER'::text, 'ENCARGADO_PARQUE'::text])))
- `report_signatures_unsynced_items_count_check`: CHECK ((unsynced_items_count >= 0))

**Acceso (RLS activa)**
- `report_signatures_insert` (INSERT, authenticated) — revisa: `(private.is_report_member(report_id) OR ( SELECT private.has_permission('field_reports'::text, 'write'::text) AS has_permission))`
- `report_signatures_select` (SELECT, authenticated) — usa: `(private.is_report_member(report_id) OR (report_id IN ( SELECT private.visible_daily_report_ids() AS visible_daily_report_ids)))`
- `report_signatures_update` (UPDATE, authenticated) — usa: `private.is_report_member(report_id)` — revisa: `private.is_report_member(report_id)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## role_assignments

Rol del día de cada técnico en su equipo (PRINCIPAL / AYUDANTE), de la app de campo. released_at vacío = rol vigente.

**Validaciones**
- `role_assignments_check`: CHECK (((released_at IS NULL) OR (released_at >= assumed_at)))
- `role_assignments_check1`: CHECK (((release_reason IS NULL) = (released_at IS NULL)))
- `role_assignments_release_reason_check`: CHECK ((release_reason = ANY (ARRAY['CAMBIO_ROL'::text, 'ADMIN'::text, 'PROYECTO_CERRADO'::text])))
- `role_assignments_role_check`: CHECK ((role = ANY (ARRAY['PRINCIPAL'::text, 'AYUDANTE'::text])))

**Acceso (RLS activa)**
- `role_assignments_insert` (INSERT, authenticated) — revisa: `(private.is_team_member(team_id) OR ( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission))`
- `role_assignments_select` (SELECT, authenticated) — usa: `(private.is_team_member(team_id) OR ((project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role))))`
- `role_assignments_update` (UPDATE, authenticated) — usa: `(private.is_team_member(team_id) OR ( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission))` — revisa: `(private.is_team_member(team_id) OR ( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## role_keys

**Validaciones**
- `role_keys_key_check`: CHECK ((key ~ '^[a-z][a-z0-9_]*$'::text))
- `role_keys_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `role_keys_select` (SELECT, authenticated) — usa: `true`
- `role_keys_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `guard_role_catalog` → `guard_role_catalog()`


## role_permissions

**Acceso (RLS activa)**
- `role_permissions_select` (SELECT, authenticated) — usa: `true`
- `role_permissions_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `guard_role_catalog` → `guard_role_catalog()`


## safety_incident_injuries

**Validaciones**
- `safety_incident_injuries_days_lost_check`: CHECK ((days_lost >= 0))

**Acceso (RLS activa)**
- `safety_incident_injuries_select` (SELECT, authenticated) — usa: `( SELECT private.can_read_injuries() AS can_read_injuries)`
- `safety_incident_injuries_write` (ALL, authenticated) — usa: `(( SELECT private.can_read_injuries() AS can_read_injuries) AND ( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission))` — revisa: `(( SELECT private.can_read_injuries() AS can_read_injuries) AND ( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `safety_incident_injuries_guard` → `guard_incident_injury()`


## safety_incident_people

**Validaciones**
- `safety_incident_people_involvement_check`: CHECK ((involvement = ANY (ARRAY['lesionado'::text, 'involucrado'::text, 'testigo'::text])))

**Acceso (RLS activa)**
- `safety_incident_people_select` (SELECT, authenticated) — usa: `( SELECT private.can_read_incidents() AS can_read_incidents)`
- `safety_incident_people_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## safety_incidents

**Validaciones**
- `safety_incidents_folio_key`: UNIQUE (folio)
- `safety_incidents_kind_check`: CHECK ((kind = ANY (ARRAY['accidente'::text, 'incidente'::text, 'near_miss'::text])))

**Acceso (RLS activa)**
- `safety_incidents_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)`
- `safety_incidents_select` (SELECT, authenticated) — usa: `( SELECT private.can_read_incidents() AS can_read_incidents)`
- `safety_incidents_update` (UPDATE, authenticated) — usa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `safety_incidents_guard` → `guard_safety_incident()`


## service_profiles

**Validaciones**
- `service_profiles_flow_check`: CHECK ((flow = ANY (ARRAY['MANTENIMIENTO'::text, 'REPARACION_PALAS'::text])))

**Acceso (RLS activa)**
- `service_profiles_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `service_profiles_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('servicios'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('servicios'::text) AS can_access_registry)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## service_ratings

**Validaciones**
- `service_ratings_score_check`: CHECK (((score >= 1) AND (score <= 5)))

**Acceso (RLS activa)**
- `service_ratings_client_insert` (INSERT, authenticated) — revisa: `((rated_by = ( SELECT private.client_contact_id() AS client_contact_id)) AND private.is_project_client(project_id))`
- `service_ratings_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('quality'::text, 'read'::text) AS has_permission) OR (rated_by = ( SELECT private.client_contact_id() AS client_contact_id)))`
- `service_ratings_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## service_report_drafts

**Validaciones**
- `service_report_drafts_holder_check`: CHECK ((holder = ANY (ARRAY['tecnico'::text, 'coordinador'::text])))

**Acceso (RLS activa)**
- `service_report_drafts_select` (SELECT, authenticated) — usa: `((NOT ( SELECT private.has_role('client'::text) AS has_role)) AND (private.is_repair_team_member(private.report_damage_id(report_id)) OR private.is_repair_report_coordinator(private.report_damage_id(report_id)) OR ( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## service_report_observations

**Acceso (RLS activa)**
- `service_report_observations_insert` (INSERT, authenticated) — revisa: `((private.report_damage_id(report_id) IS NULL) AND private.can_read_report(report_id) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `service_report_observations_select` (SELECT, authenticated) — usa: `(private.can_read_report(report_id) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `service_report_observations_update` (UPDATE, authenticated) — usa: `((private.report_damage_id(report_id) IS NULL) AND private.can_read_report(report_id) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))` — revisa: `((private.report_damage_id(report_id) IS NULL) AND private.can_read_report(report_id) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `service_report_observations_guard` → `guard_report_observation()`


## service_report_versions

**Validaciones**
- `service_report_versions_check`: CHECK (((status = 'ACEPTADO'::text) = (released_at IS NOT NULL)))
- `service_report_versions_check1`: CHECK (((client_signed_at IS NULL) OR (released_at IS NOT NULL)))
- `service_report_versions_client_signature_check`: CHECK ((((client_signed_at IS NULL) = (client_signature_file_id IS NULL)) OR ((client_signature_file_id IS NULL) AND (client_signed_at IS NOT NULL) AND (snapshot IS NOT NULL))))
- `service_report_versions_status_check`: CHECK ((status = ANY (ARRAY['ENVIADO_A_REVISION'::text, 'REVISION_COORDINADOR'::text, 'ENVIADO_A_CALIDAD'::text, 'REVISION_CALIDAD'::text, 'ACEPTADO'::text, 'RECHAZADO'::text])))
- `service_report_versions_version_no_check`: CHECK ((version_no >= 1))

**Acceso (RLS activa)**
- `service_report_versions_insert` (INSERT, authenticated) — revisa: `private.can_author_report(private.report_project_id(report_id))`
- `service_report_versions_select` (SELECT, authenticated) — usa: `(private.can_read_report(report_id) AND ((status = 'ACEPTADO'::text) OR (NOT ( SELECT private.has_role('client'::text) AS has_role))))`
- `service_report_versions_update` (UPDATE, authenticated) — usa: `((private.report_damage_id(report_id) IS NULL) AND private.can_read_report(report_id) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))` — revisa: `((private.report_damage_id(report_id) IS NULL) AND private.can_read_report(report_id) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `service_report_versions_guard` → `guard_report_version()`
- `service_report_versions_guard_repair` → `guard_repair_report_version()`


## service_reports

**Validaciones**
- `service_reports_check`: CHECK (((project_id IS NULL) <> (repair_damage_id IS NULL)))
- `service_reports_check1`: CHECK (((report_type = 'reparacion'::text) = (repair_damage_id IS NOT NULL)))
- `service_reports_folio_key`: UNIQUE (folio)
- `service_reports_repair_damage_id_key`: UNIQUE (repair_damage_id)
- `service_reports_report_type_check`: CHECK ((report_type = ANY (ARRAY['reparacion'::text, 'inspeccion'::text, 'mantenimiento'::text])))

**Acceso (RLS activa)**
- `service_reports_insert` (INSERT, authenticated) — revisa: `((report_type <> 'reparacion'::text) AND private.can_author_report(COALESCE(project_id, private.damage_project_id(repair_damage_id))))`
- `service_reports_select` (SELECT, authenticated) — usa: `private.can_read_report_of(COALESCE(project_id, private.damage_project_id(repair_damage_id)), id)`
- `service_reports_update` (UPDATE, authenticated) — usa: `((report_type <> 'reparacion'::text) AND (( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission) OR ( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)))` — revisa: `((report_type <> 'reparacion'::text) AND (( SELECT private.has_permission('quality'::text, 'write'::text) AS has_permission) OR ( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## services

**Validaciones**
- `services_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `services_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('servicios'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('servicios'::text) AS can_access_registry)`
- `services_select` (SELECT, authenticated) — usa: `private.is_staff()`
- `services_select_client` (SELECT, authenticated) — usa: `(( SELECT private.has_role('client'::text) AS has_role) AND (id IN ( SELECT r.service_id FROM private.client_project_refs() r(client_id, wind_farm_id, service_id))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_services_modtime` → `update_updated_at_column()`


## sgi_processes

**Validaciones**
- `sgi_processes_area_check`: CHECK ((area = ANY (ARRAY['calidad'::text, 'hse'::text])))
- `sgi_processes_code_area_key`: UNIQUE (code, area)
- `sgi_processes_code_check`: CHECK ((code ~ '^\S+$'::text))
- `sgi_processes_code_prefix_check`: CHECK ((code_prefix ~ '^\S+$'::text))
- `sgi_processes_code_prefix_key`: UNIQUE (code_prefix)

**Acceso (RLS activa)**
- `sgi_processes_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `sgi_processes_write` (ALL, authenticated) — usa: `(private.is_document_area_head(area) OR ( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission))` — revisa: `(private.is_document_area_head(area) OR ( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `sgi_processes_guard` → `guard_sgi_process()`


## sst_activity_types

**Validaciones**
- `sst_activity_types_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))
- `sst_activity_types_name_key`: UNIQUE (name)

**Acceso (RLS activa)**
- `sst_activity_types_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `sst_activity_types_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## sst_calendar_events

**Acceso (RLS activa)**
- `sst_calendar_events_delete` (DELETE, authenticated) — usa: `(( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission) AND (completed_on IS NULL))`
- `sst_calendar_events_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)`
- `sst_calendar_events_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('hse'::text, 'read'::text) AS has_permission) OR (responsible_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id)))`
- `sst_calendar_events_update` (UPDATE, authenticated) — usa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('hse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `sst_calendar_events_guard` → `guard_sst_event()`


## staff_invitations

**Validaciones**
- `staff_invitations_email_chk`: CHECK (((email = lower(btrim(email))) AND (length(email) <= 254) AND (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'::text)))
- `staff_invitations_name_chk`: CHECK (((length(btrim(full_name)) >= 2) AND (length(btrim(full_name)) <= 120)))

**Acceso (RLS activa)**
- `staff_inv_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('users'::text, 'create'::text) AS has_permission)`
- `staff_inv_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('users'::text, 'create'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `staff_invitations_guard` → `guard_staff_invitation()`


## staff_members

Personal interno (dev, management+sub_role, technician). Los clientes viven en user_profiles.

**Acceso (RLS activa)**
- `staff_select` (SELECT, authenticated) — usa: `((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.can_read_people() AS can_read_people))`
- `staff_update` (UPDATE, authenticated) — usa: `((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.has_permission('users'::text, 'assign_role'::text) AS has_permission))` — revisa: `((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.has_permission('users'::text, 'assign_role'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `staff_members_guard_update` → `guard_staff_member_update()`
- `staff_members_link_collaborator` → `link_collaborator_account()`
- `staff_members_mirror_user_roles` → `user_roles_mirror()`
- `staff_members_remove_from_projects` → `remove_deleted_staff_from_projects()`
- `staff_members_single_identity` → `guard_single_identity()`
- `staff_members_sync_staff_list` → `sync_staff_list_member()`
- `staff_members_unlink_collaborator` → `link_collaborator_account()`


## staffing_request_hires

**Acceso (RLS activa)**
- `staffing_request_hires_select` (SELECT, authenticated) — usa: `(( SELECT private.can_access_registry('rh'::text) AS can_access_registry) OR ( SELECT private.has_permission('staffing'::text, 'approve'::text) AS has_permission) OR (EXISTS ( SELECT 1 FROM staffing_requests r WHERE ((r.id = staffing_request_hires.staffing_request_id) AND (r.requested_by = ( SELECT `
- `staffing_request_hires_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('staffing'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('staffing'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `staffing_request_hires_guard` → `guard_staffing_hire()`


## staffing_requests

**Validaciones**
- `staffing_requests_check`: CHECK (((status = ANY (ARRAY['AUTORIZADA'::text, 'RECHAZADA'::text])) = (decided_at IS NOT NULL)))
- `staffing_requests_headcount_check`: CHECK ((headcount > 0))
- `staffing_requests_status_check`: CHECK ((status = ANY (ARRAY['PENDIENTE'::text, 'AUTORIZADA'::text, 'RECHAZADA'::text, 'CANCELADA'::text])))

**Acceso (RLS activa)**
- `staffing_requests_insert` (INSERT, authenticated) — revisa: `((( SELECT private.is_staff() AS is_staff) AND (requested_by = ( SELECT private.my_collaborator_id() AS my_collaborator_id))) OR ( SELECT private.has_permission('staffing'::text, 'write'::text) AS has_permission))`
- `staffing_requests_select` (SELECT, authenticated) — usa: `((requested_by = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.can_access_registry('rh'::text) AS can_access_registry) OR ( SELECT private.has_permission('staffing'::text, 'approve'::text) AS has_permission))`
- `staffing_requests_update` (UPDATE, authenticated) — usa: `((requested_by = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('staffing'::text, 'write'::text) AS has_permission) OR ( SELECT private.has_permission('staffing'::text, 'approve'::text) AS has_permission))` — revisa: `((requested_by = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('staffing'::text, 'write'::text) AS has_permission) OR ( SELECT private.has_permission('staffing'::text, 'approve'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `staffing_requests_guard` → `guard_staffing_request()`


## stored_files

**Validaciones**
- `stored_files_bucket_path_key`: UNIQUE (bucket, path)
- `stored_files_bucket_sha256_key`: UNIQUE (bucket, sha256)
- `stored_files_sha256_check`: CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))
- `stored_files_size_bytes_check`: CHECK ((size_bytes >= 0))

**Acceso (RLS activa)**
- `stored_files_delete` (DELETE, authenticated) — usa: `( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission)`
- `stored_files_insert` (INSERT, authenticated) — revisa: `(( SELECT private.is_staff() AS is_staff) AND (uploaded_by = ( SELECT auth.uid() AS uid)))`
- `stored_files_select` (SELECT, authenticated) — usa: `((uploaded_by = ( SELECT auth.uid() AS uid)) OR ( SELECT private.has_permission('system'::text, 'configure'::text) AS has_permission))`
- `stored_files_select_equipment_checks` (SELECT, authenticated) — usa: `((bucket = 'equipment-checks'::text) AND ( SELECT private.can_read_equipment_checks() AS can_read_equipment_checks))`
- `stored_files_select_kpi_reports` (SELECT, authenticated) — usa: `((bucket = 'kpi-reports'::text) AND ( SELECT private.can_read_kpis() AS can_read_kpis))`
- `stored_files_select_nc_evidence` (SELECT, authenticated) — usa: `((bucket = 'nc-evidence'::text) AND private.can_read_nc(private.try_uuid(split_part(path, '/'::text, 1))))`
- `stored_files_select_odoo_requisitions` (SELECT, authenticated) — usa: `((bucket = 'odoo-requisitions'::text) AND (( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_register_requisition() AS can_register_requisition) OR ( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)))`
- `stored_files_select_service_reports` (SELECT, authenticated) — usa: `((bucket = 'service-reports'::text) AND private.can_read_report_file(path))`
- `stored_files_select_sgi_documents` (SELECT, authenticated) — usa: `((bucket = 'sgi-documents'::text) AND private.can_read_document_file(path))`
- `stored_files_select_vehicle_files` (SELECT, authenticated) — usa: `((bucket = 'vehicle-files'::text) AND (( SELECT private.has_permission('vehicles'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_assign_vehicles() AS can_assign_vehicles) OR ( SELECT private.can_load_vehicle_documents() AS can_load_vehicle_documents)))`
- `stored_files_select_weekly_signatures` (SELECT, authenticated) — usa: `((bucket = 'signatures'::text) AND (split_part(path, '/'::text, 1) = 'semanal'::text) AND (( SELECT private.is_staff() AS is_staff) OR private.is_project_client(private.try_uuid(split_part(path, '/'::text, 2)))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## team_material_movement_items

**Validaciones**
- `team_material_movement_items_line_no_check`: CHECK ((line_no >= 1))
- `team_material_movement_items_movement_id_material_id_lot_nu_key`: UNIQUE NULLS NOT DISTINCT (movement_id, material_id, lot_number)
- `team_material_movement_items_quantity_check`: CHECK ((quantity > (0)::numeric))

**Acceso (RLS activa)**
- `team_material_movement_items_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`
- `team_material_movement_items_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `team_material_movement_items_guard` → `guard_material_movement_item()`
- `team_material_movement_items_pieces` → `check_movement_pieces()`


## team_material_movement_pieces

**Acceso (RLS activa)**
- `team_material_movement_pieces_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`
- `team_material_movement_pieces_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `team_material_movement_pieces_count` → `check_movement_pieces()`
- `team_material_movement_pieces_guard` → `guard_material_movement_piece()`


## team_material_movements

**Validaciones**
- `team_material_movements_check`: CHECK ((((kind = ANY (ARRAY['asignacion'::text, 'adicional'::text])) AND (from_team_id IS NULL) AND (to_team_id IS NOT NULL)) OR ((kind = 'sobrante'::text) AND (from_team_id IS NOT NULL) AND (to_team_id IS NOT NULL) AND (from_team_id <> to_team_id)) OR ((kind = 'devolucion'::text) AND (from_team_id IS NOT NULL) AND (to_team_id IS NULL))))
- `team_material_movements_kind_check`: CHECK ((kind = ANY (ARRAY['asignacion'::text, 'adicional'::text, 'sobrante'::text, 'devolucion'::text])))
- `team_material_movements_received_by_collaborator_id_check`: CHECK ((received_by_collaborator_id IS NOT NULL))

**Acceso (RLS activa)**
- `team_material_movements_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`
- `team_material_movements_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `team_material_movements_guard` → `guard_material_movement()`


## team_weekly_notes

**Validaciones**
- `team_weekly_notes_note_check`: CHECK ((btrim(note) <> ''::text))
- `team_weekly_notes_week_start_check`: CHECK ((EXTRACT(isodow FROM week_start) = (1)::numeric))

**Acceso (RLS activa)**
- `team_weekly_notes_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('planning'::text, 'write'::text) AS has_permission)`
- `team_weekly_notes_select` (SELECT, authenticated) — usa: `((team_id IN ( SELECT t.id FROM project_teams t WHERE (t.project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)))) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `team_weekly_notes_update` (UPDATE, authenticated) — usa: `( SELECT private.has_permission('planning'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('planning'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `team_weekly_notes_guard` → `guard_team_weekly_note()`
- `team_weekly_notes_notify` → `notify_work_stopped()`


## technician_roles

**Validaciones**
- `technician_roles_code_role_group_key`: UNIQUE (code, role_group)
- `technician_roles_name_key`: UNIQUE (name)
- `technician_roles_role_group_check`: CHECK ((role_group = ANY (ARRAY['verticales'::text, 'palas'::text])))
- `technician_roles_sort_order_key`: UNIQUE (sort_order)

**Acceso (RLS activa)**
- `technician_roles_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`
- `technician_roles_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## ticket_attachments

**Validaciones**
- `ticket_attachments_check`: CHECK (((content IS NOT NULL) OR (storage_path IS NOT NULL)))
- `ticket_attachments_content_check`: CHECK (((content IS NULL) OR ((content ~ '^[A-Za-z0-9+/]+={0,2}$'::text) AND (char_length(content) <= 2800000))))
- `ticket_attachments_file_name_check`: CHECK ((((char_length(btrim(file_name)) >= 1) AND (char_length(btrim(file_name)) <= 200)) AND (file_name !~* '\.(exe|bat|cmd|com|msi|scr|js|vbs|ps1|sh|jar|dll)$'::text)))
- `ticket_attachments_mime_type_check`: CHECK ((mime_type = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/webp'::text, 'image/gif'::text, 'application/pdf'::text, 'text/plain'::text, 'text/csv'::text, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::text, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'::text])))
- `ticket_attachments_size_bytes_check`: CHECK (((size_bytes >= 1) AND (size_bytes <= 2097152)))

**Acceso (RLS activa)**
- `ticket_attachments_insert` (INSERT, authenticated) — revisa: `(private.is_staff() AND (created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1 FROM tickets t WHERE ((t.id = ticket_attachments.ticket_id) AND (( SELECT private.has_permission('tickets'::text, 'manage'::text) AS has_permission) OR (t.status <> 'cerrado'::text))))) AND ((comment_id IS NULL`
- `ticket_attachments_select` (SELECT, authenticated) — usa: `((EXISTS ( SELECT 1 FROM tickets t WHERE (t.id = ticket_attachments.ticket_id))) AND ((comment_id IS NULL) OR (EXISTS ( SELECT 1 FROM ticket_comments c WHERE (c.id = ticket_attachments.comment_id)))))`

**Disparadores**
- `ticket_attachments_guard` → `ticket_attachments_guard()`


## ticket_comments

**Validaciones**
- `ticket_comments_body_check`: CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 5000)))

**Acceso (RLS activa)**
- `ticket_comments_insert` (INSERT, authenticated) — revisa: `(private.is_staff() AND (author_id = ( SELECT auth.uid() AS uid)) AND ((NOT is_internal) OR ( SELECT private.has_permission('tickets'::text, 'manage'::text) AS has_permission)) AND (EXISTS ( SELECT 1 FROM tickets t WHERE ((t.id = ticket_comments.ticket_id) AND (( SELECT private.has_permission('ticke`
- `ticket_comments_select` (SELECT, authenticated) — usa: `((EXISTS ( SELECT 1 FROM tickets t WHERE (t.id = ticket_comments.ticket_id))) AND ((NOT is_internal) OR ( SELECT private.has_permission('tickets'::text, 'manage'::text) AS has_permission)))`

**Disparadores**
- `ticket_comment_after_insert` → `ticket_comment_after_insert()`


## tickets

Incidencias de la aplicación reportadas por el personal y atendidas por TI.

**Validaciones**
- `tickets_description_check`: CHECK (((description IS NULL) OR (char_length(description) <= 5000)))
- `tickets_module_check`: CHECK (((module IS NULL) OR (char_length(module) <= 80)))
- `tickets_reporter_role_check`: CHECK (((reporter_role IS NULL) OR (char_length(reporter_role) <= 50)))
- `tickets_route_check`: CHECK (((route IS NULL) OR (char_length(route) <= 300)))
- `tickets_severity_check`: CHECK ((severity = ANY (ARRAY['baja'::text, 'media'::text, 'alta'::text, 'urgente'::text])))
- `tickets_status_check`: CHECK ((status = ANY (ARRAY['abierto'::text, 'en_proceso'::text, 'esperando_usuario'::text, 'resuelto'::text, 'cerrado'::text])))
- `tickets_title_check`: CHECK (((char_length(btrim(title)) >= 3) AND (char_length(btrim(title)) <= 200)))

**Acceso (RLS activa)**
- `tickets_insert` (INSERT, authenticated) — revisa: `(private.is_staff() AND (reporter_id = ( SELECT auth.uid() AS uid)) AND (status = 'abierto'::text) AND (assigned_to IS NULL))`
- `tickets_select` (SELECT, authenticated) — usa: `(private.is_master_dev() OR (reporter_id = ( SELECT auth.uid() AS uid)) OR (( SELECT private.has_permission('tickets'::text, 'manage'::text) AS has_permission) AND (assigned_to = ( SELECT auth.uid() AS uid))))`
- `tickets_update` (UPDATE, authenticated) — usa: `(private.is_master_dev() OR (( SELECT private.has_permission('tickets'::text, 'manage'::text) AS has_permission) AND (assigned_to = ( SELECT auth.uid() AS uid))))` — revisa: `(private.is_master_dev() OR (( SELECT private.has_permission('tickets'::text, 'manage'::text) AS has_permission) AND (assigned_to = ( SELECT auth.uid() AS uid))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `tickets_assign_guard` → `tickets_assign_guard()`
- `tickets_before_write` → `tickets_before_write()`
- `tickets_notify_assigned` → `notify_ticket_assigned()`
- `tickets_notify_created` → `notify_ticket_created()`
- `tickets_notify_status` → `notify_ticket_status()`


## tools

**Validaciones**
- `tools_name_key`: UNIQUE (name)
- `tools_quantity_check`: CHECK ((quantity > 0))

**Acceso (RLS activa)**
- `tools_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `tools_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## training_plan_items

**Validaciones**
- `training_plan_items_plan_year_course_code_collaborator_id_key`: UNIQUE (plan_year, course_code, collaborator_id)
- `training_plan_items_planned_month_check`: CHECK (((planned_month >= 1) AND (planned_month <= 12)))

**Acceso (RLS activa)**
- `training_plan_items_select` (SELECT, authenticated) — usa: `((collaborator_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('courses'::text, 'read'::text) AS has_permission))`
- `training_plan_items_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `training_plan_items_guard` → `guard_training_plan_item()`


## training_plans

**Validaciones**
- `training_plans_check`: CHECK (((approved_by IS NULL) OR (approved_at IS NOT NULL)))
- `training_plans_plan_year_check`: CHECK (((plan_year >= 2020) AND (plan_year <= 2100)))

**Acceso (RLS activa)**
- `training_plans_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('courses'::text, 'read'::text) AS has_permission)`
- `training_plans_write` (ALL, authenticated) — usa: `(( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission) OR ( SELECT private.has_permission('courses'::text, 'approve'::text) AS has_permission))` — revisa: `(( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission) OR ( SELECT private.has_permission('courses'::text, 'approve'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `training_plans_guard` → `guard_training_plan()`


## turbine_section_aliases

**Acceso (RLS activa)**
- `turbine_section_aliases_select` (SELECT, authenticated) — usa: `(EXISTS ( SELECT 1 FROM turbines tu WHERE ((tu.id = turbine_section_aliases.turbine_id) AND (tu.project_id IN ( SELECT private.readable_project_ids() AS readable_project_ids)))))`
- `turbine_section_aliases_write` (ALL, authenticated) — usa: `(EXISTS ( SELECT 1 FROM turbines tu WHERE ((tu.id = turbine_section_aliases.turbine_id) AND (tu.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))` — revisa: `(EXISTS ( SELECT 1 FROM turbines tu WHERE ((tu.id = turbine_section_aliases.turbine_id) AND (tu.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## turbine_stitched_images

**Acceso (RLS activa)**
- `turbine_stitched_images_select` (SELECT, authenticated) — usa: `(EXISTS ( SELECT 1 FROM turbines tu WHERE ((tu.id = turbine_stitched_images.turbine_id) AND (tu.project_id IN ( SELECT private.readable_project_ids() AS readable_project_ids)))))`
- `turbine_stitched_images_write` (ALL, authenticated) — usa: `(EXISTS ( SELECT 1 FROM turbines tu WHERE ((tu.id = turbine_stitched_images.turbine_id) AND (tu.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))` — revisa: `(EXISTS ( SELECT 1 FROM turbines tu WHERE ((tu.id = turbine_stitched_images.turbine_id) AND (tu.project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids)))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## turbines

**Validaciones**
- `turbines_project_name_key`: UNIQUE (project_id, turbine_name)

**Acceso (RLS activa)**
- `turbines_delete` (DELETE, authenticated) — usa: `(project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids))`
- `turbines_insert` (INSERT, authenticated) — revisa: `(project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids))`
- `turbines_select` (SELECT, authenticated) — usa: `((project_id IN ( SELECT private.readable_project_ids() AS readable_project_ids)) AND ((NOT ( SELECT private.has_role('client'::text) AS has_role)) OR (status = 'Aprobado'::text)))`
- `turbines_update` (UPDATE, authenticated) — usa: `(project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids))` — revisa: `(project_id IN ( SELECT private.writable_project_ids() AS writable_project_ids))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_after` → `norm_sync_turbines_after()`
- `norm_00_sync_before` → `norm_sync_turbines_before()`


## uniform_deliveries

**Validaciones**
- `uniform_deliveries_quantity_check`: CHECK ((quantity > 0))

**Acceso (RLS activa)**
- `uniform_deliveries_select` (SELECT, authenticated) — usa: `((collaborator_id = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('equipment'::text, 'read'::text) AS has_permission))`
- `uniform_deliveries_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## uniform_items

**Validaciones**
- `uniform_items_code_check`: CHECK ((code ~ '^[a-z][a-z0-9_]*$'::text))

**Acceso (RLS activa)**
- `uniform_items_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `uniform_items_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## user_modules

**Acceso (RLS activa)**
- `user_modules_admin_write` (ALL, authenticated) — usa: `( SELECT private.has_permission('users'::text, 'assign_role'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('users'::text, 'assign_role'::text) AS has_permission)`
- `user_modules_select` (SELECT, authenticated) — usa: `((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.can_read_people() AS can_read_people))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## user_profiles

**Acceso (RLS activa)**
- `profiles_select` (SELECT, authenticated) — usa: `((id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.can_read_people() AS can_read_people))`
- `profiles_update` (UPDATE, authenticated) — usa: `((id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.has_permission('users'::text, 'assign_role'::text) AS has_permission))` — revisa: `((id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.has_permission('users'::text, 'assign_role'::text) AS has_permission))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_modules` → `norm_sync_modules()`
- `user_profiles_guard_update` → `guard_user_profile_update()`
- `user_profiles_mirror_user_roles` → `user_roles_mirror()`
- `user_profiles_single_identity` → `guard_single_identity()`


## user_roles

**Acceso (RLS activa)**
- `user_roles_select` (SELECT, authenticated) — usa: `((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT private.can_read_people() AS can_read_people))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `user_roles_guard` → `guard_user_role()`


## vacation_entitlements

**Validaciones**
- `vacation_entitlements_check`: CHECK ((to_year >= from_year))
- `vacation_entitlements_days_check`: CHECK ((days > 0))
- `vacation_entitlements_from_year_check`: CHECK ((from_year >= 1))

**Acceso (RLS activa)**
- `vacation_entitlements_select` (SELECT, authenticated) — usa: `( SELECT private.is_staff() AS is_staff)`
- `vacation_entitlements_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('rh'::text) AS can_access_registry)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## vehicle_assignments

**Validaciones**
- `vehicle_assignments_vehicle_id_week_start_key`: UNIQUE (vehicle_id, week_start)
- `vehicle_assignments_week_start_check`: CHECK ((EXTRACT(isodow FROM week_start) = (1)::numeric))

**Acceso (RLS activa)**
- `vehicle_assignments_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('vehicles'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_assign_vehicles() AS can_assign_vehicles) OR private.is_team_member(team_id))`
- `vehicle_assignments_write` (ALL, authenticated) — usa: `( SELECT private.can_assign_vehicles() AS can_assign_vehicles)` — revisa: `( SELECT private.can_assign_vehicles() AS can_assign_vehicles)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `vehicle_assignments_guard` → `guard_vehicle_assignment()`


## vehicle_documents

**Validaciones**
- `vehicle_documents_check`: CHECK (((expires_on IS NULL) OR (issued_on IS NULL) OR (expires_on >= issued_on)))
- `vehicle_documents_file_id_key`: UNIQUE (file_id)

**Acceso (RLS activa)**
- `vehicle_documents_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('vehicles'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_assign_vehicles() AS can_assign_vehicles))`
- `vehicle_documents_write` (ALL, authenticated) — usa: `( SELECT private.can_load_vehicle_documents() AS can_load_vehicle_documents)` — revisa: `( SELECT private.can_load_vehicle_documents() AS can_load_vehicle_documents)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `vehicle_documents_guard` → `guard_vehicle_document()`


## vehicle_insurance_policies

**Validaciones**
- `vehicle_insurance_policies_check`: CHECK ((expires_on > starts_on))
- `vehicle_insurance_policies_file_id_key`: UNIQUE (file_id)

**Acceso (RLS activa)**
- `vehicle_insurance_policies_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('vehicles'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_assign_vehicles() AS can_assign_vehicles))`
- `vehicle_insurance_policies_write` (ALL, authenticated) — usa: `( SELECT private.can_manage_vehicles() AS can_manage_vehicles)` — revisa: `( SELECT private.can_manage_vehicles() AS can_manage_vehicles)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## vehicle_models

**Validaciones**
- `vehicle_models_brand_model_key`: UNIQUE (brand, model)
- `vehicle_models_service_interval_km_check`: CHECK ((service_interval_km > 0))
- `vehicle_models_service_interval_months_check`: CHECK ((service_interval_months > 0))

**Acceso (RLS activa)**
- `vehicle_models_field_select` (SELECT, authenticated) — usa: `((( SELECT private.has_role('repairer'::text) AS has_role) OR ( SELECT private.has_role('auxiliar'::text) AS has_role) OR ( SELECT private.is_active_collaborator() AS is_active_collaborator)) AND (NOT ( SELECT private.has_role('client'::text) AS has_role)))`
- `vehicle_models_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('vehicles'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_assign_vehicles() AS can_assign_vehicles))`
- `vehicle_models_write` (ALL, authenticated) — usa: `( SELECT private.can_manage_vehicles() AS can_manage_vehicles)` — revisa: `( SELECT private.can_manage_vehicles() AS can_manage_vehicles)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## vehicle_services

**Validaciones**
- `vehicle_services_file_id_key`: UNIQUE (file_id)
- `vehicle_services_odometer_km_check`: CHECK ((odometer_km >= 0))

**Acceso (RLS activa)**
- `vehicle_services_insert` (INSERT, authenticated) — revisa: `( SELECT private.can_manage_vehicles() AS can_manage_vehicles)`
- `vehicle_services_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('vehicles'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_assign_vehicles() AS can_assign_vehicles))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `vehicle_services_guard` → `guard_vehicle_service()`


## vehicles

**Validaciones**
- `vehicles_license_plate_key`: UNIQUE (license_plate)
- `vehicles_operational_status_check`: CHECK ((operational_status = ANY (ARRAY['activo'::text, 'en_taller'::text, 'fuera_de_servicio'::text])))
- `vehicles_year_check`: CHECK (((year IS NULL) OR ((year >= 1950) AND (year <= 2100))))

**Acceso (RLS activa)**
- `vehicles_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('vehiculos'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('vehiculos'::text) AS can_access_registry)`
- `vehicles_select` (SELECT, authenticated) — usa: `(( SELECT private.has_permission('vehicles'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_assign_vehicles() AS can_assign_vehicles) OR (EXISTS ( SELECT 1 FROM vehicle_assignments va WHERE ((va.vehicle_id = vehicles.id) AND private.is_team_member(va.team_id)))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `update_vehicles_modtime` → `update_updated_at_column()`
- `vehicles_hse_link` → `hse_vehicle_link()`


## warehouse_receipt_items

**Validaciones**
- `warehouse_receipt_items_quantity_check`: CHECK ((quantity > (0)::numeric))

**Acceso (RLS activa)**
- `warehouse_receipt_items_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`
- `warehouse_receipt_items_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `warehouse_receipt_items_guard` → `guard_warehouse_document_item()`


## warehouse_receipts

**Acceso (RLS activa)**
- `warehouse_receipts_insert` (INSERT, authenticated) — revisa: `( SELECT private.has_permission('warehouse'::text, 'write'::text) AS has_permission)`
- `warehouse_receipts_select` (SELECT, authenticated) — usa: `( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission)`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `warehouse_receipts_guard` → `guard_warehouse_document()`


## weekly_report_signoffs

**Validaciones**
- `weekly_report_signoffs_signature_file_id_key`: UNIQUE (signature_file_id)
- `weekly_report_signoffs_signer_name_check`: CHECK ((btrim(signer_name) <> ''::text))
- `weekly_report_signoffs_week_start_check`: CHECK ((EXTRACT(isodow FROM week_start) = (1)::numeric))

**Acceso (RLS activa)**
- `weekly_report_signoffs_reopen` (DELETE, authenticated) — usa: `( SELECT private.is_planner() AS is_planner)`
- `weekly_report_signoffs_select` (SELECT, authenticated) — usa: `((project_id IN ( SELECT private.visible_project_ids() AS visible_project_ids)) OR private.is_project_client(project_id))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## wind_farm_clients

**Acceso (RLS activa)**
- `wfc_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)`
- `wfc_select` (SELECT, authenticated) — usa: `(private.is_staff() OR (EXISTS ( SELECT 1 FROM project_farms pf WHERE ((pf.farm_id = wind_farm_clients.wind_farm_id) AND private.can_read_project(pf.project_id)))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## wind_farms

**Validaciones**
- `wind_farms_cod_year_check`: CHECK (((commercial_operation_year IS NULL) OR ((commercial_operation_year >= 1980) AND (commercial_operation_year <= 2100))))
- `wind_farms_construction_year_check`: CHECK (((construction_year IS NULL) OR ((construction_year >= 1980) AND (construction_year <= 2100))))
- `wind_farms_lat_range`: CHECK (((lat >= ('-90'::integer)::double precision) AND (lat <= (90)::double precision)))
- `wind_farms_latlon_pair`: CHECK (((lat IS NULL) = (lon IS NULL)))
- `wind_farms_lon_range`: CHECK (((lon >= ('-180'::integer)::double precision) AND (lon <= (180)::double precision)))
- `wind_farms_metadata_is_object`: CHECK ((jsonb_typeof(metadata) = 'object'::text))
- `wind_farms_name_key`: UNIQUE (name)
- `wind_farms_operational_status_check`: CHECK (((operational_status IS NULL) OR (operational_status = ANY (ARRAY['operacion'::text, 'no_operativo'::text]))))
- `wind_farms_turbine_count_check`: CHECK (((turbine_count IS NULL) OR (turbine_count >= 0)))
- `wind_farms_wtg_capacity_check`: CHECK (((wtg_capacity_mw IS NULL) OR (wtg_capacity_mw > (0)::numeric)))

**Acceso (RLS activa)**
- `farms_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)`
- `farms_select` (SELECT, authenticated) — usa: `(private.is_staff() OR (EXISTS ( SELECT 1 FROM project_farms pf WHERE ((pf.farm_id = wind_farms.id) AND private.can_read_project(pf.project_id)))))`
- `farms_select_client` (SELECT, authenticated) — usa: `(( SELECT private.has_role('client'::text) AS has_role) AND (id IN ( SELECT r.wind_farm_id FROM private.client_project_refs() r(client_id, wind_farm_id, service_id))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## wind_turbine_blade_legacy_refs

**Acceso (RLS activa)**
- `wind_turbine_blade_legacy_refs_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)`
- `wind_turbine_blade_legacy_refs_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## wind_turbine_blades

**Validaciones**
- `wind_turbine_blades_context_check`: CHECK (((turbine_id IS NOT NULL) OR (wind_farm_id IS NOT NULL) OR (legacy_turbine_name IS NOT NULL)))
- `wind_turbine_blades_turbine_xor_farm_check`: CHECK ((NOT ((turbine_id IS NOT NULL) AND (wind_farm_id IS NOT NULL))))

**Acceso (RLS activa)**
- `wind_turbine_blades_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)`
- `wind_turbine_blades_select` (SELECT, authenticated) — usa: `private.is_staff()`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## wind_turbines

**Acceso (RLS activa)**
- `wturb_admin_write` (ALL, authenticated) — usa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)` — revisa: `( SELECT private.can_access_registry('pe'::text) AS can_access_registry)`
- `wturb_select` (SELECT, authenticated) — usa: `(private.is_staff() OR (EXISTS ( SELECT 1 FROM project_farms pf WHERE ((pf.farm_id = wind_turbines.farm_id) AND private.can_read_project(pf.project_id)))))`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## wtgmFile

**Acceso (RLS activa)**
- `wtgmFile admin all` (ALL, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `wtgmFile read authenticated` (SELECT, authenticated) — usa: `true`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`
- `norm_00_sync_after` → `norm_sync_wtgm()`
- `update_wtgm_file_modtime` → `update_updated_at_column()`


## wtgm_missing_fields

**Acceso (RLS activa)**
- `wtgm_missing_fields_admin_all` (ALL, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `wtgm_missing_fields_read` (SELECT, authenticated) — usa: `true`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## wtgm_photos

**Acceso (RLS activa)**
- `wtgm_photos_admin_all` (ALL, authenticated) — usa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)` — revisa: `( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission)`
- `wtgm_photos_read` (SELECT, authenticated) — usa: `true`

**Disparadores**
- `audit_capture_row_changes` → `audit_row_change()`


## Funciones públicas (RPC) y auxiliares privadas

- `private.access_requirement_check(p_collaborator uuid, p_project uuid)` [SECURITY DEFINER]
- `private.action_nc(p_action uuid)` [SECURITY DEFINER]
- `private.actor_can(p_actor uuid, p_module text, p_action text)` [SECURITY DEFINER]
- `private.actor_identity(p_user uuid)` [SECURITY DEFINER]
- `private.actor_is_master(p_actor uuid)` [SECURITY DEFINER]
- `private.alert_recipients(p_role_keys text[])` [SECURITY DEFINER]
- `private.apply_action_reschedule()` [SECURITY DEFINER]
- `private.apply_damage_tool_kit()` [SECURITY DEFINER]
- `private.apply_personnel_replacement()` [SECURITY DEFINER]
- `private.assert_repair_report_content(p_damage uuid, p_content jsonb)` [SECURITY DEFINER]
- `private.assert_repair_report_ready(p_damage uuid)` [SECURITY DEFINER]
- `private.assign_project_code()`
- `private.audit_auth_event()` [SECURITY DEFINER]
- `private.audit_row_change()` [SECURITY DEFINER]
- `private.build_repair_report_content(p_damage uuid)` [SECURITY DEFINER]
- `private.build_repair_report_snapshot(p_report uuid)` [SECURITY DEFINER]
- `private.business_days(p_from date, p_to date)`
- `private.can_access_registry(p_registry_id text)` [SECURITY DEFINER]
- `private.can_approve_document(p_document uuid)` [SECURITY DEFINER]
- `private.can_assign_vehicles()` [SECURITY DEFINER]
- `private.can_author_report(p_project uuid)` [SECURITY DEFINER]
- `private.can_authorize_replacement(p_project uuid)` [SECURITY DEFINER]
- `private.can_check_equipment(p_area text)` [SECURITY DEFINER]
- `private.can_delete_damage_photo_file(p_name text)` [SECURITY DEFINER]
- `private.can_issue_notice(p_area text)` [SECURITY DEFINER]
- `private.can_load_vehicle_documents()` [SECURITY DEFINER]
- `private.can_manage_access()` [SECURITY DEFINER]
- `private.can_manage_project_damages(p_project uuid)` [SECURITY DEFINER]
- `private.can_manage_vehicles()` [SECURITY DEFINER]
- `private.can_plan()` [SECURITY DEFINER]
- `private.can_read_access()` [SECURITY DEFINER]
- `private.can_read_damage_photo_file(p_name text)` [SECURITY DEFINER]
- `private.can_read_damage_photos(p_damage uuid)` [SECURITY DEFINER]
- `private.can_read_document_file(p_path text)` [SECURITY DEFINER]
- `private.can_read_document_revision(p_document uuid, p_revision smallint)` [SECURITY DEFINER]
- `private.can_read_documents(p_area text)` [SECURITY DEFINER]
- `private.can_read_equipment_checks()` [SECURITY DEFINER]
- `private.can_read_image(obj text)` [SECURITY DEFINER]
- `private.can_read_incidents()` [SECURITY DEFINER]
- `private.can_read_injuries()` [SECURITY DEFINER]
- `private.can_read_kpis()` [SECURITY DEFINER]
- `private.can_read_nc(p_nc uuid)` [SECURITY DEFINER]
- `private.can_read_notice(p_area text)` [SECURITY DEFINER]
- `private.can_read_people()` [SECURITY DEFINER]
- `private.can_read_project(p uuid)` [SECURITY DEFINER]
- `private.can_read_report(p_report uuid)` [SECURITY DEFINER]
- `private.can_read_report_file(p_path text)` [SECURITY DEFINER]
- `private.can_read_report_of(p_project uuid, p_report uuid)` [SECURITY DEFINER]
- `private.can_register_requisition()` [SECURITY DEFINER]
- `private.can_register_rework()` [SECURITY DEFINER]
- `private.can_request_replacement()` [SECURITY DEFINER]
- `private.can_sign_kpi_report(p_role text)` [SECURITY DEFINER]
- `private.can_upload_damage_photo(p_name text)` [SECURITY DEFINER]
- `private.can_write_access_requirements()` [SECURITY DEFINER]
- `private.can_write_documents(p_area text)` [SECURITY DEFINER]
- `private.can_write_kpi_report()` [SECURITY DEFINER]
- `private.can_write_parameter_area(p_area text)` [SECURITY DEFINER]
- `private.can_write_project(p uuid)` [SECURITY DEFINER]
- `private.check_movement_pieces()` [SECURITY DEFINER]
- `private.client_contact_id()` [SECURITY DEFINER]
- `private.client_project_ids()` [SECURITY DEFINER]
- `private.client_project_refs()` [SECURITY DEFINER]
- `private.client_report_photo_paths()` [SECURITY DEFINER]
- `private.complete_repair_report_processes(p_report uuid, p_content jsonb)` [SECURITY DEFINER]
- `private.consumption_damage_label(p_damage uuid)` [SECURITY DEFINER]
- `private.consumption_void()`
- `private.current_document_revision(p_document uuid)` [SECURITY DEFINER]
- `private.damage_measure(p_item jsonb, p_key text)`
- `private.damage_project_id(p_damage uuid)` [SECURITY DEFINER]
- `private.document_area(p_document uuid)` [SECURITY DEFINER]
- `private.equipment_area(p_equipment uuid)` [SECURITY DEFINER]
- `private.guard_action_reschedule()`
- `private.guard_app_damage_update()`
- `private.guard_collaborator_document()`
- `private.guard_collaborator_health()`
- `private.guard_collaborator_user_id()`
- `private.guard_commercial_approval()`
- `private.guard_contact_user_id()`
- `private.guard_controlled_document()`
- `private.guard_corrective_action()`
- `private.guard_corrective_action_file()`
- `private.guard_customer_complaint()`
- `private.guard_damage_archive()`
- `private.guard_damage_day_progress()` [SECURITY DEFINER]
- `private.guard_disciplinary_notice()`
- `private.guard_document_version()`
- `private.guard_equipment_check()`
- `private.guard_finalized_damage_children()`
- `private.guard_incident_injury()`
- `private.guard_kpi_definition()`
- `private.guard_kpi_report()`
- `private.guard_kpi_signoff()`
- `private.guard_kpi_snapshot()`
- `private.guard_leave_approval()`
- `private.guard_leave_request()`
- `private.guard_material_movement()`
- `private.guard_material_movement_item()`
- `private.guard_material_movement_piece()`
- `private.guard_nonconformity()`
- `private.guard_nonconformity_cause()`
- `private.guard_notification_email()`
- `private.guard_odoo_requisition()`
- `private.guard_personnel_replacement()`
- `private.guard_planning_draft()`
- `private.guard_process_run_review()`
- `private.guard_project_code()`
- `private.guard_project_team_turbine()` [SECURITY DEFINER]
- `private.guard_project_turbine()` [SECURITY DEFINER]
- `private.guard_project_turbines_cover()` [SECURITY DEFINER]
- `private.guard_released_damage_tools()`
- `private.guard_repair_report_version()`
- `private.guard_report_adjustment()` [SECURITY DEFINER]
- `private.guard_report_observation()`
- `private.guard_report_version()`
- `private.guard_role_catalog()`
- `private.guard_safety_incident()`
- `private.guard_sgi_process()`
- `private.guard_single_identity()` [SECURITY DEFINER]
- `private.guard_sst_event()`
- `private.guard_staff_invitation()` [SECURITY DEFINER]
- `private.guard_staff_member_update()`
- `private.guard_staffing_hire()`
- `private.guard_staffing_request()`
- `private.guard_team_weekly_note()`
- `private.guard_technician_access()`
- `private.guard_training_plan()`
- `private.guard_training_plan_item()`
- `private.guard_user_profile_update()`
- `private.guard_user_role()` [SECURITY DEFINER]
- `private.guard_vacation_balance()` [SECURITY DEFINER]
- `private.guard_vehicle_assignment()`
- `private.guard_vehicle_document()`
- `private.guard_vehicle_service()`
- `private.guard_warehouse_document()`
- `private.guard_warehouse_document_item()`
- `private.habilitar_rls_en_tablas_nuevas()`
- `private.has_permission(p_module text, p_action text)` [SECURITY DEFINER]
- `private.has_role(p_role text)` [SECURITY DEFINER]
- `private.holds_repair_report(p_report uuid)` [SECURITY DEFINER]
- `private.hour_component(p_kind text, p_bucket text)` — Columna de daily_report_time_totals a la que va un renglón (reparto de la app, 17-dic). La comida siempre es no computable.
- `private.hse_asset_id_contract()` [SECURITY DEFINER]
- `private.hse_asset_link()` [SECURITY DEFINER]
- `private.hse_can_read_health()` [SECURITY DEFINER] — HSE (hse:read_health) o RH (personal_data:read). Solo ellos ven signos vitales; TI no (RN-PER-05).
- `private.hse_can_read_submission(p_submission_id uuid)` [SECURITY DEFINER]
- `private.hse_can_see_project(p_project uuid)` [SECURITY DEFINER]
- `private.hse_can_write_submission(p_submission_id uuid)` [SECURITY DEFINER]
- `private.hse_checklist_answer_state()` [SECURITY DEFINER]
- `private.hse_code_norm(p text)`
- `private.hse_daily_expectations(p_from date, p_to date)` [SECURITY DEFINER]
- `private.hse_detail_void_stamp()`
- `private.hse_equipment_link()` [SECURITY DEFINER]
- `private.hse_is_hse_staff()` [SECURITY DEFINER] — Personal HSE (hse:write): aprueba o rechaza reemplazos de EPP, anula y corrige entregas y detalles, asigna artículos.
- `private.hse_is_team_member()` [SECURITY DEFINER]
- `private.hse_kind_types(p_kind text)`
- `private.hse_seed_catalog()` — Siembra (UPSERT idempotente) el catálogo de los formatos HSE con ids UUIDv5 deterministas
- `private.hse_submission_promote()` [SECURITY DEFINER]
- `private.hse_submission_rules()` [SECURITY DEFINER]
- `private.hse_vehicle_link()` [SECURITY DEFINER]
- `private.hse_vital_signs_range()`
- `private.hse_vital_signs_resend()` [SECURITY DEFINER]
- `private.is_action_responsible(p_action uuid)` [SECURITY DEFINER]
- `private.is_active_collaborator()` [SECURITY DEFINER]
- `private.is_active_user(p_user uuid)` [SECURITY DEFINER]
- `private.is_damage_member(p_damage uuid)` [SECURITY DEFINER]
- `private.is_document_area_head(p_area text)` [SECURITY DEFINER]
- `private.is_fit_for_project(p_collaborator uuid, p_project uuid)` [SECURITY DEFINER]
- `private.is_iso_date(p jsonb)`
- `private.is_kpi_month_closed(p_month date)` [SECURITY DEFINER]
- `private.is_master_dev()` [SECURITY DEFINER]
- `private.is_nc_responsible(p_nc uuid)` [SECURITY DEFINER]
- `private.is_planner()` [SECURITY DEFINER]
- `private.is_project_client(p_project uuid)` [SECURITY DEFINER]
- `private.is_project_team_member(p_project uuid)` [SECURITY DEFINER]
- `private.is_repair_report_coordinator(p_damage uuid)` [SECURITY DEFINER]
- `private.is_repair_team_member(p_damage uuid)` [SECURITY DEFINER]
- `private.is_repair_team_user(p_damage uuid, p_user uuid)` [SECURITY DEFINER]
- `private.is_report_member(p_report uuid)` [SECURITY DEFINER]
- `private.is_staff()` [SECURITY DEFINER]
- `private.is_team_member(p_team uuid)` [SECURITY DEFINER]
- `private.is_technician_position(p_job_position_id uuid)` [SECURITY DEFINER]
- `private.is_valid_time_zone(p_name text)`
- `private.json_array_or_empty(p jsonb)`
- `private.json_string_or_null(p jsonb)`
- `private.kpi_actions_on_time(p_month date, p_area text)` [SECURITY DEFINER]
- `private.kpi_active_projects(p_month date)` [SECURITY DEFINER]
- `private.kpi_area(p_kpi text)` [SECURITY DEFINER]
- `private.kpi_business_days(p_project uuid, p_from date, p_to date)` [SECURITY DEFINER]
- `private.kpi_cal_01(p_month date)` [SECURITY DEFINER]
- `private.kpi_cal_03(p_month date)` [SECURITY DEFINER]
- `private.kpi_cal_04(p_month date)` [SECURITY DEFINER]
- `private.kpi_cal_05(p_month date)` [SECURITY DEFINER]
- `private.kpi_cal_07(p_month date)` [SECURITY DEFINER]
- `private.kpi_cal_08(p_month date)` [SECURITY DEFINER]
- `private.kpi_cal_09(p_month date)` [SECURITY DEFINER]
- `private.kpi_facts(p_code text, p_month date)` [SECURITY DEFINER]
- `private.kpi_local_date(p_ts timestamp with time zone, p_project uuid)` [SECURITY DEFINER]
- `private.kpi_seg_01(p_month date)` [SECURITY DEFINER]
- `private.kpi_seg_02(p_month date)` [SECURITY DEFINER]
- `private.kpi_seg_03(p_month date)` [SECURITY DEFINER]
- `private.kpi_seg_04(p_month date)` [SECURITY DEFINER]
- `private.kpi_seg_05(p_month date)` [SECURITY DEFINER]
- `private.kpi_seg_06(p_month date)` [SECURITY DEFINER]
- `private.kpi_seg_09(p_month date)` [SECURITY DEFINER]
- `private.kpi_seg_10(p_month date)` [SECURITY DEFINER]
- `private.kpi_status(p_direction text, p_value numeric, p_target numeric, p_threshold numeric)`
- `private.leave_request_resolve()` [SECURITY DEFINER]
- `private.link_collaborator_account()` [SECURITY DEFINER]
- `private.lock_project_damage(p_damage uuid)`
- `private.material_stock(p_material uuid)` [SECURITY DEFINER]
- `private.my_client_company_ids()` [SECURITY DEFINER]
- `private.my_collaborator_id()` [SECURITY DEFINER]
- `private.my_project_lines()` [SECURITY DEFINER]
- `private.my_team_project_ids()` [SECURITY DEFINER]
- `private.nc_area(p_nc uuid)` [SECURITY DEFINER]
- `private.nc_fits_complaint(p_nc uuid, p_company uuid)` [SECURITY DEFINER]
- `private.next_incident_folio()` [SECURITY DEFINER]
- `private.next_nc_folio(p_area text)` [SECURITY DEFINER]
- `private.next_project_code(p_yy text)` [SECURITY DEFINER]
- `private.norm_refresh_project_members(p_id uuid)` [SECURITY DEFINER]
- `private.norm_refresh_turbine(p_id uuid)` [SECURITY DEFINER]
- `private.norm_refresh_user_modules(p_user uuid)` [SECURITY DEFINER]
- `private.norm_sync_companies_after()` [SECURITY DEFINER]
- `private.norm_sync_companies_before()` [SECURITY DEFINER]
- `private.norm_sync_job_positions_before()` [SECURITY DEFINER]
- `private.norm_sync_manufacturers_before()` [SECURITY DEFINER]
- `private.norm_sync_material_brands()` [SECURITY DEFINER]
- `private.norm_sync_modules()` [SECURITY DEFINER]
- `private.norm_sync_projects_after()` [SECURITY DEFINER]
- `private.norm_sync_projects_backoffice_before()` [SECURITY DEFINER]
- `private.norm_sync_projects_before()` [SECURITY DEFINER]
- `private.norm_sync_role_events()` [SECURITY DEFINER]
- `private.norm_sync_turbines_after()` [SECURITY DEFINER]
- `private.norm_sync_turbines_before()` [SECURITY DEFINER]
- `private.norm_sync_wtgm()` [SECURITY DEFINER]
- `private.normalize_project_staff()` [SECURITY DEFINER]
- `private.notify_corrective_action()` [SECURITY DEFINER]
- `private.notify_material_overuse()` [SECURITY DEFINER]
- `private.notify_nonconformity()` [SECURITY DEFINER]
- `private.notify_personnel_replacement()` [SECURITY DEFINER]
- `private.notify_service_activated()` [SECURITY DEFINER]
- `private.notify_ticket_assigned()` [SECURITY DEFINER]
- `private.notify_ticket_created()` [SECURITY DEFINER]
- `private.notify_ticket_status()` [SECURITY DEFINER]
- `private.notify_user(p_user uuid, p_kind text, p_title text, p_body text, p_link text)` [SECURITY DEFINER]
- `private.notify_work_stopped()` [SECURITY DEFINER]
- `private.piece_location(p_equipment uuid)` [SECURITY DEFINER]
- `private.piece_locations()` [SECURITY DEFINER]
- `private.prepare_damage_tool_kit()` [SECURITY DEFINER]
- `private.prepare_damage_zone()` [SECURITY DEFINER]
- `private.project_activation_rows()` [SECURITY DEFINER]
- `private.project_closing_rows()` [SECURITY DEFINER]
- `private.project_code_on_insert(p_id uuid, p_code text, p_keep boolean)` [SECURITY DEFINER]
- `private.project_damage_fields(p_project uuid, p_farm uuid, p_item jsonb)`
- `private.project_field_turbine_ids(p_project uuid)` [SECURITY DEFINER]
- `private.project_id_of_blade(b uuid)` [SECURITY DEFINER]
- `private.project_id_of_capture(c uuid)` [SECURITY DEFINER]
- `private.project_id_of_turbine(t uuid)` [SECURITY DEFINER]
- `private.project_locked_turbine_ids(p_project uuid)` [SECURITY DEFINER]
- `private.project_scope_all()` [SECURITY DEFINER]
- `private.project_zone(p_project uuid)` [SECURITY DEFINER]
- `private.protect_master_email()`
- `private.purge_planning_versions()` [SECURITY DEFINER]
- `private.quality_writer_ids()` [SECURITY DEFINER]
- `private.reactivate_captured_zone()` [SECURITY DEFINER]
- `private.readable_project_ids()` [SECURITY DEFINER]
- `private.reject_audit_log_mutation()`
- `private.remove_deleted_staff_from_projects()` [SECURITY DEFINER]
- `private.repair_damage_finalize()`
- `private.repair_project_ids()` [SECURITY DEFINER]
- `private.repair_released(p_damage uuid)` [SECURITY DEFINER]
- `private.repair_report_lists_process(p_list jsonb, p_elem jsonb)`
- `private.repair_report_person_name(p_user uuid)` [SECURITY DEFINER]
- `private.repair_report_technician_user(p_report uuid)` [SECURITY DEFINER]
- `private.repair_value_key_allowed(p_damage uuid, p_process numeric, p_key text)` [SECURITY DEFINER]
- `private.report_damage_id(p_report uuid)` [SECURITY DEFINER]
- `private.report_project_id(p_report uuid)` [SECURITY DEFINER]
- `private.role_fits_account(p_user uuid, p_role_key text)`
- `private.run_daily_alerts()` [SECURITY DEFINER] — Revisión diaria (avi_01): avisos de vencimiento y purga de versiones de planeación. La programa pg_cron en la nube
- `private.service_period(p_hire date, p_on date, OUT period_start date, OUT service_years integer)`
- `private.set_account_role(p_user uuid, p_role_key text)` [SECURITY DEFINER]
- `private.sync_staff_list_member()` [SECURITY DEFINER]
- `private.sync_staff_list_user()` [SECURITY DEFINER]
- `private.sync_staff_project_access()` [SECURITY DEFINER]
- `private.sync_trir_multiplier()` [SECURITY DEFINER]
- `private.sync_user_profile_email()` [SECURITY DEFINER]
- `private.team_material_balance(p_team uuid, p_material uuid)` [SECURITY DEFINER]
- `private.team_material_flows()` [SECURITY DEFINER]
- `private.team_material_flows_all()` [SECURITY DEFINER]
- `private.team_project(p_team uuid)` [SECURITY DEFINER]
- `private.technician_roles_before_write()` [SECURITY DEFINER]
- `private.technician_roles_on_position_change()` [SECURITY DEFINER]
- `private.technician_roles_on_position_role_change()` [SECURITY DEFINER]
- `private.ticket_attachments_guard()` [SECURITY DEFINER]
- `private.ticket_comment_after_insert()` [SECURITY DEFINER]
- `private.tickets_assign_guard()` [SECURITY DEFINER]
- `private.tickets_before_write()` [SECURITY DEFINER]
- `private.training_default_expiry()`
- `private.try_uuid(p text)`
- `private.user_roles_mirror()` [SECURITY DEFINER]
- `private.uuid_v5(p_namespace uuid, p_name text)` — UUID versión 5 (RFC 4122). Namespace de la app: 0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36 (ReportIds.NAMESPACE de vind-campo-android).
- `private.vacation_days_entitled(p_service_years integer)` [SECURITY DEFINER]
- `private.vacation_days_used(p_collaborator uuid, p_period_start date, p_exclude uuid)` [SECURITY DEFINER]
- `private.vehicle_unavailable_reason(p_vehicle uuid, p_on date)` [SECURITY DEFINER]
- `private.visible_daily_report_ids()` [SECURITY DEFINER]
- `private.visible_damage_ids()` [SECURITY DEFINER]
- `private.visible_material_usage_ids()` [SECURITY DEFINER]
- `private.visible_project_ids()` [SECURITY DEFINER]
- `private.visible_repair_run_ids()` [SECURITY DEFINER]
- `private.weekly_dailies(p_project uuid, p_week_start date, OUT daily_reports integer, OUT signed_dailies integer, OUT open_dailies integer)` [SECURITY DEFINER]
- `private.weekly_report_rows()` [SECURITY DEFINER]
- `private.writable_project_ids()` [SECURITY DEFINER]
- `public.admin_create_staff_finalize(p_actor uuid, p_user uuid, p_email text, p_role_key text, p_meta jsonb)` [SECURITY DEFINER]
- `public.admin_create_staff_precheck(p_actor uuid, p_email text, p_full_name text, p_role_key text)` [SECURITY DEFINER]
- `public.admin_create_staff_rollback(p_actor uuid, p_user uuid, p_email text, p_meta jsonb)` [SECURITY DEFINER]
- `public.admin_delete_user_audit(p_actor uuid, p_event text, p_target uuid, p_info jsonb, p_request_id uuid, p_meta jsonb)` [SECURITY DEFINER]
- `public.admin_delete_user_precheck(p_target uuid)` [SECURITY DEFINER]
- `public.admin_email_change_audit(p_actor uuid, p_event text, p_target uuid, p_old_email text, p_new_email text, p_reason text, p_request_id uuid, p_meta jsonb)` [SECURITY DEFINER]
- `public.admin_email_change_precheck(p_target uuid, p_new_email text, p_reason text)` [SECURITY DEFINER]
- `public.archive_project_damage(p_damage uuid)` [SECURITY DEFINER]
- `public.assign_damages_team(p_damages uuid[], p_team uuid)` [SECURITY DEFINER]
- `public.assign_team_material(p_team uuid, p_received_by uuid, p_moved_on date, p_items jsonb)`
- `public.audit_logs_filtered(p_query text, p_table text, p_action text, p_from timestamp with time zone, p_to timestamp with time zone, p_record text, p_txid text, p_user uuid)`
- `public.audit_logs_search(p_query text, p_table text, p_action text, p_from timestamp with time zone, p_to timestamp with time zone, p_record text, p_txid text, p_user uuid, p_limit integer, p_offset integer)`
- `public.audit_logs_stats(p_query text, p_table text, p_action text, p_from timestamp with time zone, p_to timestamp with time zone, p_record text, p_txid text, p_user uuid)`
- `public.audit_logs_tables()`
- `public.collaborator_document_pending()` [SECURITY DEFINER]
- `public.confirm_planning(p_project uuid)` [SECURITY DEFINER]
- `public.correct_process_run_value(p_run uuid, p_key text, p_value jsonb)` [SECURITY DEFINER]
- `public.create_project_damages(p_project uuid, p_items jsonb)` [SECURITY DEFINER]
- `public.decide_commercial_approval(p_project uuid, p_approve boolean, p_reason text)` [SECURITY DEFINER]
- `public.delete_user_account(p_target uuid)` [SECURITY DEFINER]
- `public.get_collaborator_personal_record(p_collaborator uuid)` [SECURITY DEFINER]
- `public.get_current_role_key()` [SECURITY DEFINER]
- `public.get_project_map_data(p_project_id uuid)`
- `public.get_project_progress(p_project_id uuid)`
- `public.handle_new_user()` [SECURITY DEFINER]
- `public.hse_pending_month(p_month date)` [SECURITY DEFINER]
- `public.kpi_close_month(p_month date, p_area text, p_reason text)` [SECURITY DEFINER] — Cierre mensual de los indicadores de un área (P-18): foto desde el día 7 del mes siguiente, recálculo con motivo y NC en borrador por indicador fuera de meta (RN-KPI-06, RN-KPI-07).
- `public.kpi_month_results(p_month date)` [SECURITY DEFINER] — Los indicadores de un mes: foto si el mes está cerrado, captura en los manuales y cálculo en los demás; con valor, meta, umbral y semáforo.
- `public.kpi_value(p_code text, p_month date)` [SECURITY DEFINER] — Numerador y denominador de un indicador en un mes: total (dimensiones vacías) y desglose por cliente, parque y servicio. Sin denominador = sin datos.
- `public.list_selectable_staff()` [SECURITY DEFINER]
- `public.mark_all_notifications_read()`
- `public.my_damage_permissions(p_project uuid)` [SECURITY DEFINER]
- `public.my_permissions()` — Permisos módulo:acción de quien está conectado (unión de sus roles); el portal los usa en lugar de catalog.js (§1.4 paso 2)
- `public.my_registry_access()` [SECURITY DEFINER]
- `public.preview_repair_report(p_report uuid)` [SECURITY DEFINER]
- `public.project_locked_turbines(p_project uuid)` [SECURITY DEFINER]
- `public.project_repair_progress(p_projects uuid[])` [SECURITY DEFINER]
- `public.register_damage_photo(p_damage uuid, p_path text, p_source text, p_capture uuid)` [SECURITY DEFINER]
- `public.register_staff_with_key(p_email text, p_full_name text, p_role_key text, p_password text)` [SECURITY DEFINER]
- `public.release_repair_damage(p_damage uuid)` [SECURITY DEFINER]
- `public.remove_damage_photo(p_photo uuid)` [SECURITY DEFINER]
- `public.restore_planning_version(p_project uuid, p_version integer)` [SECURITY DEFINER]
- `public.return_repair_report_to_technician(p_report uuid, p_reason text)` [SECURITY DEFINER]
- `public.review_process_run(p_run uuid, p_approve boolean, p_comment text)` [SECURITY DEFINER]
- `public.review_repair_report(p_report uuid, p_version smallint, p_approve boolean, p_reason text)` [SECURITY DEFINER]
- `public.rls_auto_enable()` [SECURITY DEFINER]
- `public.save_repair_report_draft(p_report uuid, p_content jsonb)` [SECURITY DEFINER]
- `public.service_report_index()` [SECURITY DEFINER]
- `public.set_user_role_key(target_user_id uuid, new_role_key text)` [SECURITY DEFINER]
- `public.sign_repair_report(p_report uuid, p_version smallint)` [SECURITY DEFINER]
- `public.sign_service_report(p_report uuid, p_version smallint, p_path text, p_mime_type text, p_size_bytes bigint, p_sha256 text)` [SECURITY DEFINER]
- `public.sign_weekly_report(p_project uuid, p_week_start date, p_signer_name text, p_path text, p_mime_type text, p_size_bytes bigint, p_sha256 text)` [SECURITY DEFINER]
- `public.start_repair_report(p_damage uuid)` [SECURITY DEFINER]
- `public.storage_local_can_read(p_bucket text, p_name text)`
- `public.storage_local_delete(p_bucket text, p_names text[])`
- `public.storage_local_put(p_bucket text, p_name text, p_mime text, p_size bigint, p_upsert boolean)`
- `public.submit_repair_report(p_report uuid)` [SECURITY DEFINER]
- `public.sync_project_relations()` [SECURITY DEFINER]
- `public.technician_access_fitness(p_project uuid)` [SECURITY DEFINER]
- `public.ticket_stats()`
- `public.update_project_damage(p_damage uuid, p_patch jsonb)` [SECURITY DEFINER]
- `public.update_updated_at_column()`
- `public.vacation_balance(p_collaborator uuid)`

## Archivos (Storage): políticas

- `app_files_insert` (INSERT) — ((bucket_id = ANY (ARRAY['field-photos'::text, 'signatures'::text])) AND private.is_project_team_member(private.try_uuid(split_part(name, '/'::text, 1))))
- `app_files_select` (SELECT) — ((bucket_id = ANY (ARRAY['field-photos'::text, 'signatures'::text])) AND (private.is_project_team_member(private.try_uuid(split_part(name, '/'::text, 1))) OR ((private.try_uuid(split_part(name, '/'::text, 1)) IN ( SELECT private.visible_project_ids() AS visible_project_ids)) AND (( SELECT private.ha
- `app_files_update` (UPDATE) — ((bucket_id = ANY (ARRAY['field-photos'::text, 'signatures'::text])) AND private.is_project_team_member(private.try_uuid(split_part(name, '/'::text, 1))))
- `certificates_insert` (INSERT) — ((bucket_id = 'certificates'::text) AND ( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission))
- `certificates_select` (SELECT) — ((bucket_id = 'certificates'::text) AND ((private.try_uuid(split_part(name, '/'::text, 1)) = ( SELECT private.my_collaborator_id() AS my_collaborator_id)) OR ( SELECT private.has_permission('courses'::text, 'read'::text) AS has_permission)))
- `certificates_update` (UPDATE) — ((bucket_id = 'certificates'::text) AND ( SELECT private.has_permission('courses'::text, 'write'::text) AS has_permission))
- `damage_photos_files_delete` (DELETE) — ((bucket_id = 'damage-photos'::text) AND private.can_delete_damage_photo_file(name))
- `damage_photos_files_insert` (INSERT) — ((bucket_id = 'damage-photos'::text) AND private.can_upload_damage_photo(name))
- `damage_photos_files_select` (SELECT) — ((bucket_id = 'damage-photos'::text) AND private.can_read_damage_photo_file(name))
- `equipment_checks_files_insert` (INSERT) — ((bucket_id = 'equipment-checks'::text) AND private.can_check_equipment(private.equipment_area(private.try_uuid(split_part(name, '/'::text, 1)))))
- `equipment_checks_files_select` (SELECT) — ((bucket_id = 'equipment-checks'::text) AND ( SELECT private.can_read_equipment_checks() AS can_read_equipment_checks))
- `field_photos_client_report_select` (SELECT) — ((bucket_id = 'field-photos'::text) AND ( SELECT private.has_role('client'::text) AS has_role) AND (name IN ( SELECT private.client_report_photo_paths() AS client_report_photo_paths)))
- `hr_documents_select` (SELECT) — ((bucket_id = 'hr-documents'::text) AND ( SELECT private.has_permission('personal_data'::text, 'read'::text) AS has_permission))
- `hr_documents_update` (UPDATE) — ((bucket_id = 'hr-documents'::text) AND ( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission))
- `hr_documents_write` (INSERT) — ((bucket_id = 'hr-documents'::text) AND ( SELECT private.has_permission('personal_data'::text, 'write'::text) AS has_permission))
- `hse_files_select` (SELECT) — ((bucket_id = ANY (ARRAY['field-photos'::text, 'signatures'::text])) AND (split_part(name, '/'::text, 2) = 'hse'::text) AND ( SELECT private.has_permission('hse'::text, 'read'::text) AS has_permission) AND (private.try_uuid(split_part(name, '/'::text, 1)) IN ( SELECT private.visible_project_ids() AS
- `kpi_reports_files_insert` (INSERT) — ((bucket_id = 'kpi-reports'::text) AND ( SELECT private.can_write_kpi_report() AS can_write_kpi_report))
- `kpi_reports_files_select` (SELECT) — ((bucket_id = 'kpi-reports'::text) AND ( SELECT private.can_read_kpis() AS can_read_kpis))
- `nc_evidence_files_insert` (INSERT) — ((bucket_id = 'nc-evidence'::text) AND (private.can_write_documents(private.nc_area(private.try_uuid(split_part(name, '/'::text, 1)))) OR (private.is_action_responsible(private.try_uuid(split_part(name, '/'::text, 2))) AND (private.action_nc(private.try_uuid(split_part(name, '/'::text, 2))) = privat
- `nc_evidence_files_select` (SELECT) — ((bucket_id = 'nc-evidence'::text) AND private.can_read_nc(private.try_uuid(split_part(name, '/'::text, 1))))
- `odoo_requisitions_files_insert` (INSERT) — ((bucket_id = 'odoo-requisitions'::text) AND ( SELECT private.can_register_requisition() AS can_register_requisition) AND (split_part(name, '/'::text, 1) = (( SELECT auth.uid() AS uid))::text))
- `odoo_requisitions_files_select` (SELECT) — ((bucket_id = 'odoo-requisitions'::text) AND (( SELECT private.has_permission('warehouse'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_register_requisition() AS can_register_requisition) OR ( SELECT private.has_permission('projects'::text, 'write'::text) AS has_permission)))
- `service_reports_files_insert` (INSERT) — ((bucket_id = 'service-reports'::text) AND private.can_read_report_file(name))
- `service_reports_files_select` (SELECT) — ((bucket_id = 'service-reports'::text) AND private.can_read_report_file(name))
- `sgi_documents_files_insert` (INSERT) — ((bucket_id = 'sgi-documents'::text) AND private.can_write_documents(private.document_area(private.try_uuid(split_part(name, '/'::text, 1)))))
- `sgi_documents_files_select` (SELECT) — ((bucket_id = 'sgi-documents'::text) AND private.can_read_document_file(name))
- `signatures_weekly_insert` (INSERT) — ((bucket_id = 'signatures'::text) AND (split_part(name, '/'::text, 1) = 'semanal'::text) AND private.is_project_client(private.try_uuid(split_part(name, '/'::text, 2))))
- `signatures_weekly_select` (SELECT) — ((bucket_id = 'signatures'::text) AND (split_part(name, '/'::text, 1) = 'semanal'::text) AND (( SELECT private.is_staff() AS is_staff) OR private.is_project_client(private.try_uuid(split_part(name, '/'::text, 2)))))
- `vehicle_files_insert` (INSERT) — ((bucket_id = 'vehicle-files'::text) AND ( SELECT private.can_load_vehicle_documents() AS can_load_vehicle_documents) AND (EXISTS ( SELECT 1 FROM vehicles v WHERE (v.id = private.try_uuid(split_part(objects.name, '/'::text, 1))))))
- `vehicle_files_select` (SELECT) — ((bucket_id = 'vehicle-files'::text) AND (( SELECT private.has_permission('vehicles'::text, 'read'::text) AS has_permission) OR ( SELECT private.can_assign_vehicles() AS can_assign_vehicles) OR ( SELECT private.can_load_vehicle_documents() AS can_load_vehicle_documents)))
- `wtgmFile admin delete` (DELETE) — ((bucket_id = 'wtgmFile'::text) AND ( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission))
- `wtgmFile admin insert` (INSERT) — ((bucket_id = 'wtgmFile'::text) AND ( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission))
- `wtgmFile admin select` (SELECT) — ((bucket_id = 'wtgmFile'::text) AND ( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission))
- `wtgmFile admin update` (UPDATE) — ((bucket_id = 'wtgmFile'::text) AND ( SELECT private.has_permission('inspections'::text, 'write'::text) AS has_permission))

## Matriz de permisos por rol

- **almacen**: catalogs:materiales:read, catalogs:materiales:write, equipment:read, equipment:write, menu:catalogs, projects:read, tickets:report, warehouse:correct_consumption, warehouse:read, warehouse:write
- **auxiliar**: menu:my_repair_reports, projects:read, repairs:capture, tickets:report
- **client**: inspections:read, menu:projects, menu:reports_portal, repair_reviews:read_published
- **comercial**: menu:projects, menu:reports_portal, planning:read, projects:approve_commercial, projects:read, projects:write, tickets:report
- **coord_palas**: catalogs:componentes:read, catalogs:componentes:write, catalogs:fabricantes:read, catalogs:fabricantes:write, catalogs:materiales:read, catalogs:materiales:write, catalogs:parques:read, catalogs:parques:write, catalogs:servicios:read, catalogs:servicios:write, inspections:read, inspections:write, menu:catalogs, menu:projects, menu:reports_portal, planning:read, projects:read, repair_reviews:approve, repair_reviews:read_published, repair_reviews:reopen, repairs:capture, repairs:configure, tickets:report, warehouse:correct_consumption, warehouse:read
- **direccion**: courses:approve, courses:read, documents:read, field_reports:read, hr:read, hse:read, inspections:read, menu:projects, menu:reports_portal, personal_data:read, planning:read, projects:read, quality:read, staffing:approve, staffing:read, tickets:report, vehicles:read, warehouse:read
- **gestor_doc**: courses:read, documents:read, documents:write, menu:projects, projects:read, tickets:report, vehicles:read, vehicles:write, warehouse:read
- **hr_admin**: courses:approve, courses:read, courses:write, documents:read, equipment:read, equipment:write, hr:read, hr:write, leave:read, leave:write, menu:projects, personal_data:read, personal_data:write, projects:read, staffing:approve, staffing:read, staffing:write, system:configure, tickets:report, users:assign_role, users:change_email, users:create, users:delete, vehicles:read
- **hse**: equipment:read, equipment:write, hse:read, hse:read_health, hse:write, projects:read, repair_reviews:read_published, tickets:report, vehicles:read
- **hse_aux**: equipment:read, hse:read, hse:read_health, hse:write, projects:read, repair_reviews:read_published, tickets:report, vehicles:read
- **planner_mtto**: catalogs:clientes:read, catalogs:clientes:write, catalogs:componentes:read, catalogs:componentes:write, catalogs:fabricantes:read, catalogs:fabricantes:write, catalogs:materiales:read, catalogs:materiales:write, catalogs:parques:read, catalogs:parques:write, catalogs:servicios:read, catalogs:servicios:write, field_reports:read, field_reports:write, menu:catalogs, menu:projects, menu:reports_portal, planning:read, planning:write, projects:read, projects:write, tickets:report, warehouse:read
- **planner_palas**: catalogs:clientes:read, catalogs:clientes:write, catalogs:componentes:read, catalogs:componentes:write, catalogs:fabricantes:read, catalogs:fabricantes:write, catalogs:materiales:read, catalogs:materiales:write, catalogs:parques:read, catalogs:parques:write, catalogs:servicios:read, catalogs:servicios:write, field_reports:read, field_reports:write, inspections:read, inspections:write, menu:catalogs, menu:projects, menu:reports_portal, menu:wtg_generator, planning:read, planning:write, projects:read, projects:write, repair_reviews:approve, tickets:report, warehouse:read
- **quality**: catalogs:materiales:read, menu:catalogs, projects:read, quality:read, quality:write, repair_reviews:approve, tickets:report
- **repairer**: menu:my_repair_reports, projects:read, repair_reviews:read_published, repairs:capture, tickets:report
- **supervisor**: catalogs:clientes:read, catalogs:clientes:write, catalogs:componentes:read, catalogs:componentes:write, catalogs:fabricantes:read, catalogs:fabricantes:write, catalogs:parques:read, catalogs:parques:write, catalogs:servicios:read, catalogs:servicios:write, inspections:read, inspections:write, leave:read, leave:write, menu:projects, menu:reports_portal, planning:read, projects:read, projects:write, staffing:read, tickets:report, warehouse:read
- **ti_dev**: audit:read, catalogs:clientes:read, catalogs:clientes:write, catalogs:componentes:read, catalogs:componentes:write, catalogs:fabricantes:read, catalogs:fabricantes:write, catalogs:materiales:read, catalogs:materiales:write, catalogs:parques:read, catalogs:parques:write, catalogs:servicios:read, catalogs:servicios:write, courses:read, courses:write, documents:read, documents:write, field_reports:read, field_reports:write, hr:read, hr:write, hse:read, hse:write, inspections:read, inspections:write, menu:catalogs, menu:projects, menu:reports_portal, menu:wtg_generator, planning:read, planning:write, projects:approve_commercial, projects:read, projects:write, quality:read, quality:write, repair_reviews:reopen, repairs:capture, repairs:configure, system:configure, tickets:manage, tickets:report, users:assign_role, users:change_email, users:create, vehicles:read, vehicles:write, warehouse:correct_consumption, warehouse:read, warehouse:write
- **ti_lead**: audit:read, catalogs:clientes:read, catalogs:clientes:write, catalogs:componentes:read, catalogs:componentes:write, catalogs:fabricantes:read, catalogs:fabricantes:write, catalogs:materiales:read, catalogs:materiales:write, catalogs:parques:read, catalogs:parques:write, catalogs:servicios:read, catalogs:servicios:write, changes:approve, courses:read, courses:write, documents:read, documents:write, field_reports:read, field_reports:write, hr:read, hr:write, hse:read, hse:write, inspections:read, inspections:write, menu:catalogs, menu:projects, menu:reports_portal, menu:wtg_generator, planning:read, planning:write, projects:approve_commercial, projects:read, projects:write, quality:read, quality:write, repair_reviews:approve, repair_reviews:read_published, repair_reviews:reopen, repairs:capture, repairs:configure, system:configure, tickets:manage, tickets:report, users:assign_role, users:change_email, users:create, users:delete, vehicles:read, vehicles:write, warehouse:correct_consumption, warehouse:read, warehouse:write
