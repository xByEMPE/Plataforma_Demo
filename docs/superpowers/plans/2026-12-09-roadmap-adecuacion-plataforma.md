# Roadmap: Adecuación de Blade Platform a ERP operativo por rol 

> **Para agentes:** este es un plan **maestro** (multi-subsistema). Cada fase se convierte en su propio plan TDD detallado (`docs/superpowers/plans/AAAA-MM-DD-fN-<nombre>.md`) con superpowers:writing-plans antes de implementarse, y se ejecuta con superpowers:subagent-driven-development. Pasos con checkbox (`- [ ]`).

**Objetivo:** evolucionar el portal de inspección de palas a un ERP interno donde cada departamento/rol ve solo su información, con proyectos unificados, reportes diarios/semanales alimentados por una app Kotlin offline-first, y módulos de Calidad, HSE, RH, Gestión documental y TI — sin perder los datos migrados de Salvacon.

**Arquitectura:** Supabase (Postgres + RLS + Storage + Edge Functions + Realtime) como única fuente de verdad; React/Vite para el portal; app Android nativa (Kotlin, Compose, Room, WorkManager) escribiendo a un esquema `rollout` aislado. Cambios de BD con patrón *expand → backfill → contract* (nunca destructivo sobre datos legados). Permisos resueltos en BD (`my_permissions()` + RLS), la UI solo los refleja.

**Stack:** React 18.2 · Vite 6.4 · supabase-js 2.109 · react-router 7 · i18next · jsPDF 4 · Vitest 5 · Postgres 17 (Supabase) · Kotlin 2.x · Jetpack Compose · Room · WorkManager · supabase-kt · FCM.

**Insumos:** `PLAN DE TRABAJO PARA ADECUACION DE PLATAFORMA WEB.md` (alcance), BD `tddtfhmkjlpbcqtahcgf` (analizada 2026-12-09), `C:\Users\airsc\Documents\REA VND\` (`Esquema_BD_App_Kotlin.md`, `esquema_rollout.sql`, `Analisis_Rollout_v2.12.24.md`), `2025. GS-F05-PLN-SST-02 CALENDARIO SST.xlsx`, `resumen de reparaciones act.xlsx`.

---

## 1. Diagnóstico del estado actual

### 1.1 Base de datos (Supabase, 188 MB, 39 migraciones aplicadas)

| Dominio | Tablas (filas) | Observación |
|---|---|---|
| Inspección drone (módulo vigente) | `projects`(1), `turbines`(0), `blades`(0), `captures`(0), `findings`(0), `project_access`(0), `wtgmFile`(0) | Funcional pero casi vacío en esta BD. Modelo propio, desconectado del back-office. |
| Back-office Salvacon (migrado) | `projects_backoffice`(823), `project_wind_farms`(871), `project_turbines`(35 561), `project_teams`(110), `project_technicians`(2 388), `project_role_events`(274) | Proyectos 2021–2026; código `PE-NNN-YY`. **Este es el núcleo operativo real.** |
| Reparaciones (migrado) | `repair_damages`(1 208), `repair_process_runs`(4 988), `repair_material_usage`(19 340), `repair_photos`(46 907) + catálogos `repair_processes/locations/damage_types/photo_types` | **Las 46 907 fotos tienen `storage_path = NULL` y `file_status = pendiente_respaldo`: los archivos no están en Storage.** |
| Catálogos | `companies`(40), `company_contacts`(184), `wind_farms`(79), `wind_turbines`(3 445), `wind_farm_clients`(113), `manufacturers`(8), `manufacturer_models`(41), `components`(16), `materials`(73), `services`(117), `job_positions`(57), `vehicles`(0), `instruments`(0), `pilots`(0) | Base sólida para los catálogos pedidos. |
| Personas e identidad | `user_profiles`(5), `collaborators`(259; 204 técnicos, 115 activos) | **No existe vínculo `user_profiles ↔ collaborators`.** Sin él no se puede filtrar "mis proyectos" ni usar la app. |
| RBAC | `access_role_enum` = client, technician, admin, service_ai, dev, management; `management_sub_role_enum` = administrative, hr, quality; `private.sub_role_registry_access` (13 filas) | Faltan: planner palas/mtto, supervisor, coordinador palas, gestor documental, HSE, reparador, auxiliar, líder TI vs desarrollador. |
| Auditoría | `audit_logs` 116 517 filas / 102 MB en 2 semanas | El 95 % viene de las cargas masivas de migración (fotos, turbinas). Requiere retención y excluir cargas bulk. |
| Storage | buckets `images`, `certificates`, `lps`, `app-releases`, `pc-releases` **públicos**; `wtgmFile` privado; 866 objetos | Reportes de cliente accesibles por URL pública. |

**Hallazgos de seguridad (Supabase advisors):**
- CRÍTICO: `legacy.id_map` sin RLS (expuesto a `anon`/`authenticated`). SQL de remediación propuesto (no aplicado): `ALTER TABLE legacy.id_map ENABLE ROW LEVEL SECURITY;` + revocar `anon, authenticated` (solo lo usa la migración).
- WARN: 6 funciones `SECURITY DEFINER` ejecutables por `authenticated` (`update_user_role`, `admin_email_change_precheck`, `check_project_write_permission`, `get_current_user_role`, `list_selectable_staff`, `my_registry_access`) — revisar que cada una valide rol internamente.
- WARN: protección de contraseñas filtradas desactivada.
- Perf: 31 FKs sin índice, 34 pares de políticas permisivas duplicadas (patrón `*_admin_write[ALL]` + `*_select`), `pilots_select` re-evalúa `auth.*` por fila.

**Hallazgos del código (repo web):**
- El código referencia la tabla `staff_members` (no existe en BD) y las Edge Functions `admin-create-staff-user` / `admin-delete-user` (no desplegadas ni en el repo) → alta/baja de usuarios desde `/settings` probablemente rota.
- Sin autosave/offline en formularios (requisito explícito de no perder captura).
- Sin librerías de Excel, Gantt ni notificaciones in-app; PDF sí (jsPDF).
- `repomix` incluye `docker/salvacon/work` (GB de CSV) → agregar a `.repomixignore`.

### 1.2 Normalización — diagnóstico y acción

| # | Problema | Forma normal violada | Acción (expand → contract) |
|---|---|---|---|
| N1 | Dos modelos de proyecto (`projects` vs `projects_backoffice`) y de turbina (`turbines` vs `wind_turbines`) | Redundancia entre entidades | `projects_backoffice` = proyecto canónico. Añadir `projects.backoffice_project_id` y `turbines.wind_turbine_id` (FK nulas). Vista `v_projects_unified` para la lista única. No renombrar tablas en uso. |
| N2 | `project_farms` (0 filas, `project_id` sin FK) duplica `project_wind_farms` | Redundancia | Deprecar `project_farms` tras verificar que el código no la usa. |
| N3 | Cliente del parque en 3 lugares: `wind_farms.company_id`, `wind_farms.client_id`, `wind_farm_clients` | 3FN | `wind_farm_clients` canónico (M:N, histórico); `company_id` = propietario; `client_id` → vista derivada; eliminar en fase de contracción. |
| N4 | `wind_farms.manufacturer`/`wtg_model` texto junto a `manufacturer_id`/`wtg_model_id` | 3FN | Backfill de IDs faltantes, UI solo usa IDs, texto queda como `legacy_*`. |
| N5 | `projects` (inspección): `client`, `wind_farm`, `park_manager*`, `technical_lead*` texto; `staff_list` jsonb | 1FN/3FN | Al vincular con back-office (N1), leer de FKs; `staff_list` → `project_access` (ya existe trigger `sync_staff_project_access`). |
| N6 | `projects_backoffice.service_category` duplica `services.category`; `component` texto; `manufacturer`/`contractor` texto; `turbines_planned` texto | 3FN | `services.service_lines[]` (enum `palas`/`mantenimiento`) + `projects_backoffice.service_line`; `component_id` FK; conservar textos como legado. |
| N7 | Estado del proyecto en 4 columnas solapadas (`status`, `workflow_state`, `stage`, `archived_type`) | 3FN | Nueva `lifecycle_state` + tabla `project_state_events` (historial). Proyectos legados: `lifecycle_version = 1` y se mapean en vista, **sin modificar sus columnas**. |
| N8 | `collaborators`: `contract_end_date` texto + `contract_end_on` date; `department`/`area` texto; PII (CURP, NSS, RFC) en la misma tabla que datos operativos | 3FN + seguridad | Catálogos `departments`; mover PII a `collaborator_private` (RLS solo RH); `contract_end_date` → legado. |
| N9 | `pilots` sin PK; `materials.brands` lista en texto; `companies.roles text[]` | 1FN | PK `id`; `material_brands`; `company_roles` (o enum array aceptado si solo es filtro). |
| N10 | `repair_damages.legacy_turbine_name`, `legacy_data` | — (legado) | Mantener intacto; resolver `turbine_id` faltantes con reporte de conciliación. |

---

## 2. Decisiones de arquitectura (fijas para todas las fases)

1. **Proyecto canónico:** `public.projects_backoffice`. El módulo de inspección drone sigue usando `public.projects`, enlazado por `backoffice_project_id`.
2. **Línea de servicio:** enum `service_line_enum = ('palas','mantenimiento')`. Un servicio puede pertenecer a **una o ambas** líneas (D2): `services.service_lines service_line_enum[] not null` (check: al menos una). Al crear el proyecto se elige **una** línea entre las permitidas por el servicio y se guarda en `projects_backoffice.service_line`; ese valor es el filtro de RLS de planners y el que decide el flujo de la app.
3. **Identidad:** `collaborators.user_id uuid unique references user_profiles(id)`. Todo usuario operativo es colaborador; los clientes no.
4. **RBAC por permisos, no por rutas:**
   - `private.app_roles(code pk, department, name)` con: `ti_lead`, `ti_dev`, `hse`, `quality`, `planner_palas`, `planner_mtto`, `supervisor`, `coord_palas`, `commercial` (gestor comercial, D5), `doc_manager`, `hr_admin`, `repairer`, `assistant`, `client`.
   - `private.user_app_roles(user_id, role_code)` (un usuario puede tener >1 rol).
   - `private.role_permissions(role_code, permission)` con permisos `modulo:accion` (p. ej. `projects:write`, `hse:read`, `tickets:manage`).
   - RPC `public.my_permissions() returns text[]` y helper `private.has_perm(text) returns boolean` usado por RLS.
   - `access_role_enum`/`sub_role` se conservan como "nivel" (dev/management/technician/client) para no romper `RoleGuard`; se migra a permisos módulo por módulo.
5. **Ciclo de vida de proyectos nuevos (`lifecycle_version = 2`):**
   `PLANEACION → APROBADO_COMERCIAL → CARGA_DOCUMENTAL → MOVILIZACION → EN_EJECUCION → CONCLUIDO`, con salidas `PAUSADO(motivo)` ↔ anterior, `RECHAZADO_COMERCIAL(motivo)` desde `PLANEACION` y `CANCELADO(motivo)`. Solo el rol `commercial` puede pasar `PLANEACION → APROBADO_COMERCIAL | RECHAZADO_COMERCIAL` (D5). Transiciones solo vía RPC `transition_project(p_project uuid, p_to text, p_reason text, p_evidence jsonb)`; reglas en BD: `CARGA_DOCUMENTAL→MOVILIZACION` requiere checklist documental completo + evidencia; `MOVILIZACION` vence a los 15 días de `APROBADO_COMERCIAL` (alerta); `MOVILIZACION→EN_EJECUCION` al confirmar técnicos en sitio (desde app o portal).
6. **Código de proyecto nuevo:** `PE-{seq}-{YY}` continúa el formato existente + sufijo aleatorio corto si se requiere unicidad global: `PE-0163-26-K7Q` (función `private.next_project_code()`; unique index).
7. **Reportes de campo:** esquema `rollout` de `REA VND/esquema_rollout.sql`, validado contra la BD viva, con RLS completas antes de exponerlo. El portal lee por vistas `security_invoker`.
8. **Archivos:** buckets nuevos privados (`project-docs`, `field-photos`, `hr-docs`, `hse-docs`, `quality-docs`) con URLs firmadas; ruta `{entidad}/{id}/{uuid}.{ext}`.
9. **Notificaciones:** tabla `notifications(user_id, type, title, payload jsonb, read_at)` + Realtime en web + Edge Function `push-dispatch` (FCM) con `device_tokens` para Android. Recordatorios por `pg_cron`.
10. **Google Drive (Workspace corporativo, D4):** cuenta de servicio de Google Cloud agregada como miembro de las **Unidades compartidas** de cada área (sin delegación de dominio). Edge Function `drive-proxy` lista/sube/descarga en carpetas registradas en `drive_folders(module, label, drive_folder_id)`. Credenciales solo en secretos de Supabase; el navegador nunca recibe tokens.
    **Sincronización bidireccional** (Excel de Calidad y similares): el archivo pasa a **Google Sheets** nativo (la API de Sheets permite leer/escribir celdas; un `.xlsx` binario no). Cada fila lleva una columna clave oculta (`row_uuid` = id en BD) y `updated_at`.
    - Portal → Sheet: trigger encola cambios en `sync_outbox`; Edge Function `sheets-sync` los aplica por lote (upsert por `row_uuid`).
    - Sheet → Portal: Apps Script `onEdit` instalable llama a `sheets-sync` con firma HMAC; respaldo con `pg_cron` cada 10 min comparando `revisionId`.
    - Conflictos: gana el `updated_at` más reciente por fila; el perdedor queda en `sync_conflicts` para revisión. Columnas derivadas (SEM, Cliente, "Informe en Clever") protegidas en el Sheet y nunca se leen de vuelta.
11. **Excel:** `exceljs` (importación de parques, export de Calidad/HSE). No usar `xlsx` de npm (versión pública con CVEs).
12. **Autosave web:** hook `useDraft(key, value)` sobre IndexedDB (`idb-keyval`), guardado con debounce 1 s + `beforeunload`, restauración al reabrir y borrado al guardar en servidor.
13. **Gantt:** `frappe-gantt` (MIT, ligero) envuelto en componente propio; export PDF con jsPDF + `svg2pdf.js`.
14. **Desarrollador bajo aprobación del líder (D1 = ambos):**
    - *Datos en el portal:* las escrituras de `ti_dev` sobre tablas de negocio no se aplican directo; RPC `propose_change(table, record_id, op, payload)` crea `change_requests(status PENDIENTE|APROBADO|RECHAZADO)`; el líder aprueba y `apply_change_request(id)` (SECURITY DEFINER) la ejecuta, quedando en `audit_logs` con ambos usuarios.
    - *Código y despliegues:* `CODEOWNERS` = líder, protección de `main` con revisión obligatoria del líder, y GitHub Environment `production` con el líder como *required reviewer* en `deploy.yml`. Migraciones a producción solo desde ese job.
15. **Reportes externos (Clever, D8):** transición gradual. `repair_damages` gana `external_report_system text` y `external_report_no text` (único por sistema); el reporte puede venir de Clever o del flujo nuevo app/portal, y Calidad ve ambos en la misma vista.
16. **App sin "tareas" (D9):** la app descarga lo que define el proyecto según su `service_line`: palas → WTG asignadas, palas A/B/C y daños; mantenimiento → WTG asignadas y cadena de hitos. No se crea tabla de tareas.

---

## 3. Matriz rol → módulos

| Módulo / sección | TI líder | TI dev | Planner palas | Planner mtto | Supervisor | Coord. palas | Comercial | Gestor doc. | Calidad | HSE | RH | Reparador / Aux. | Cliente |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Tickets (gestión) / Auditoría | W | W* | — | — | — | — | — | — | — | — | — | — | — |
| Reportar ticket (botón global) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Panel principal propio | ✓ | ✓ | palas | mtto | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Proyectos | W | W* | W (palas) | W (mtto) | W | R | R (planeados) | R | R | R | R | R (asignados) | — |
| Aprobación comercial | W | W* | — | — | — | — | W | — | — | — | — | — | — |
| Planeación (Gantt) | W | W* | W (palas) | W (mtto) | R | R | R | — | — | — | — | — | — |
| Inspecciones de palas | W | W* | W | — | W | W | — | — | — | — | — | — | R + descarga |
| Portal reportes diarios/semanales | W | W* | ✓ (palas) | ✓ (mtto) | — | — | — | — | — | — | — | — | — |
| Portal reportes inspección/reparación (aprobar) | W | W* | W | — | — | W | — | — | R | — | — | — | R (publicados) |
| Parques, Fabricantes, Componentes | W | W* | W | W | W | W | — | — | — | — | — | — | — |
| Clientes, Servicios | W | W* | W | W | W | — | — | — | — | — | — | — | — |
| Materiales | W | W* | W | — | — | W | — | — | R | — | — | — | — |
| Vehículos / Colaboradores | W | W* | — | — | — | — | — | W | — | R | W / R | — | — |
| Control de calidad por reparaciones, KPI, versiones doc. | W | W* | — | — | — | — | — | — | W | — | — | — | — |
| HSE (cumplimiento, calendario, equipos, control doc.) | W | W* | — | — | — | — | — | — | — | W | — | — | — |
| Cursos y exámenes | W | W* | — | — | — | — | — | — | — | — | W | R (propios, app) | — |
| Informes de reparación (captura) | W | W* | — | — | — | R | — | — | R | — | — | W (propios) | — |
| Encuesta de satisfacción | W | W* | — | — | — | — | — | — | W | — | — | — | responde (enlace) |

`W*` = el desarrollador propone; el líder aprueba (decisión 14). RH: `W` colaboradores, `R` vehículos y proyectos. Planner/supervisor filtrados por `service_line` vía RLS.

---

## 4. Fases

Estimación con 2 desarrolladores web (líder + dev) y 1 desarrollador Android en paralelo desde F4. Duraciones en semanas.

| Fase | Nombre | Semanas | Depende de |
|---|---|---|---|
| F0 | Saneamiento y cimientos | 1.5 | — |
| F1 | Identidad, RBAC por rol y Tickets | 2.5 | F0 |
| F2 | Núcleo operativo normalizado + catálogos | 2.5 | F1 |
| F3 | Proyectos unificados, ciclo de vida, aprobación comercial y autosave | 3.5 | F2 |
| F4 | Esquema `rollout` + App Kotlin MVP (pista Android) | 8 (paralelo) | F1, F2 |
| F5 | Reportes diarios/semanales en portal + paneles de planners | 3 | F3, F4 (esquema) |
| F6 | Reparaciones: captura web, revisión y publicación + panel coordinador | 3 | F3, F5 |
| F7 | Planeación (Gantt) + PDF | 2 | F3 |
| F8 | Gestión documental + RH + recordatorios + Drive | 3.5 | F2, F3 |
| F9 | Calidad (incl. encuesta y sync bidireccional con Sheets) | 4 | F6, F8 |
| F10 | HSE | 3 | F3, F8 |
| F11 | Endurecimiento, migración de fotos y salida a producción | 2 | todas |

Ruta crítica web ≈ 28–30 semanas; la app Kotlin llega a MVP en la semana ~12 y a versión completa con F6/F8.

Cada fase cierra con el flujo de CLAUDE.md: **UX/UI → implementar → Tester → Code Reviewer → Auditor → Optimizer**, y con `npm run lint && npm run test -- --run && npm run build` + `npm audit --audit-level=high` en verde. Toda migración se ensaya primero en `docker/local-db` o en una branch de Supabase.

### F0 — Saneamiento y cimientos
- [ ] RLS en `legacy.id_map` + revocar `anon`/`authenticated` (aprobación del usuario antes de aplicar).
- [ ] Revisar las 6 funciones SECURITY DEFINER expuestas; revocar EXECUTE donde no se use desde el cliente.
- [ ] Activar protección de contraseñas filtradas (Auth settings, manual).
- [ ] Índices para las 31 FKs sin cubrir; consolidar políticas `*_admin_write[ALL]` en `INSERT/UPDATE/DELETE` separadas para eliminar las 34 duplicadas.
- [ ] Auditoría: excluir cargas bulk (`SET LOCAL app.skip_audit`), política de retención (p. ej. 12 meses) y partición mensual de `audit_logs`.
- [ ] Reconciliar código ↔ BD: quitar referencias a `staff_members`; versionar y desplegar `admin-create-staff-user` / `admin-delete-user` (o eliminarlas del front). Sincronizar `supabase/migrations/` local con las 39 remotas (faltan las f1–f5 de Salvacon).
- [ ] `.repomixignore` con `docker/salvacon/work`.
- [ ] Inventario de fotos de reparación: obtener acceso al storage del proveedor anterior (P2), contrastar `repair_photos.file_name` con el listado remoto y reportar faltantes (copia en F11; puede adelantarse si el proveedor tiene fecha de baja).
- **Entregable:** advisors de seguridad sin críticos; migraciones locales = remotas.

### F1 — Identidad, RBAC por rol y Tickets
- [ ] Migración: `collaborators.user_id` + backfill por `work_email` (243 colaboradores con correo) con reporte de no-coincidencias.
- [ ] Tablas `private.app_roles`, `private.user_app_roles`, `private.role_permissions` + seed de la matriz §3; `my_permissions()`, `private.has_perm()`.
- [ ] Front: `usePermissions()` reemplaza a `useRolePermissions`; `SideNav` y guards (`PermissionGuard`) se generan desde permisos; tests de visibilidad por rol (un test por rol de la matriz).
- [ ] Administración de usuarios (`/settings`): asignar roles múltiples, departamento y línea de servicio.
- [ ] Tickets: tablas `tickets(id, code, reporter_id, module, title, description, severity, status, assignee_id, created_at, closed_at)`, `ticket_comments`, `ticket_attachments`; botón global "Reportar problema" (captura ruta y versión); bandeja TI con estados `ABIERTO → EN_PROCESO → RESUELTO → CERRADO`.
- [ ] TI dev con aprobación (decisión 14): `change_requests`, `propose_change()`, `apply_change_request()`, bandeja de aprobación del líder; `CODEOWNERS`, protección de `main` y Environment `production` con revisor obligatorio.
- **Entregable:** cada rol ve solo su menú; RLS probadas con pruebas SQL por rol (`docker/local-db`).

### F2 — Núcleo operativo normalizado + catálogos
- [ ] `service_line_enum`; `services.service_lines[]` + backfill (`Mantenimiento`→{mantenimiento}, `Servicios de palas`→{palas}, `Servicios de verticales` y `Supervisión`→{palas, mantenimiento}); editable por servicio desde el catálogo.
- [ ] `projects_backoffice`: `service_line`, `lifecycle_version` (legado=1), `lifecycle_state`, `component_id`, `park_manager_contact_id`, `turbines_assigned int`; `project_state_events`.
- [ ] Vínculos N1 (`projects.backoffice_project_id`, `turbines.wind_turbine_id`) y vista `v_projects_unified`.
- [ ] N3/N4/N6/N8/N9 (expand + backfill; contracción en F11).
- [ ] Infra de notificaciones (`notifications`, Realtime, campana en `Header`).
- [ ] Catálogos editables con `AdminRegistryPage`: Parques (+ importación Excel con validación y vista previa), Fabricantes/Modelos, Componentes (hoy solo lectura → editable), Clientes/Contactos, Materiales, Servicios (subtipo filtrado por línea).
- **Entregable:** catálogos completos con permisos por rol; reporte de conciliación de datos legados sin pérdidas (conteos antes = después).

### F3 — Proyectos unificados, ciclo de vida y autosave
- [ ] UX/UI: lista única ordenada **Activos → Planeados → Concluidos** (inspección + operación), tarjeta con nombre, cliente, parque, técnicos, horas del día anterior y de la semana.
- [ ] Wizard "Nuevo proyecto" (botón): código automático, fechas, parque, ubicación (derivada del parque), cliente, modelo de máquina, encargado de parque, supervisor, planner, coordinador, técnicos, línea de servicio, servicio, # WTG; autosave IndexedDB (`useDraft`).
- [ ] RPC `transition_project` + reglas §2.5; checklist documental requerido para avanzar (tabla `project_doc_requirements` – se puebla en F8, aquí el gate).
- [ ] Panel del gestor comercial: proyectos en `PLANEACION` esperando aprobación, con resumen (cliente, parque, servicio, fechas, # WTG, planeación si existe); botones Aprobar / Rechazar (motivo obligatorio); notificación al planner.
- [ ] Detalle de proyecto con pestañas: Información, Reportes diarios, Reporte semanal, Documentación, Planeación, Inspecciones (si aplica).
- [ ] Unificar "Inspecciones de palas" dentro de Proyectos (las rutas actuales `/projects`, `/progress` siguen funcionando).
- **Entregable:** crear proyecto sobrevive a recarga/cierre del navegador sin pérdida; legados intactos (test de no-modificación).

### F4 — Esquema `rollout` + App Kotlin MVP (pista paralela)
- [ ] Validar `esquema_rollout.sql` contra la BD viva (tipos de FK, `blade_position_enum`, smallint de catálogos de reparación) y **escribir todas las políticas RLS** (hoy 0); exponer el esquema en la API; bucket privado `field-photos`.
- [ ] `rollout.service_profiles.flow` por servicio (REPARACION_PALAS / MANTENIMIENTO) administrado desde el portal.
- [ ] Proyecto Android: Kotlin + Compose, minSdk 30, MVVM, Room, cola de sincronización con UUID cliente (upsert idempotente), WorkManager, supabase-kt (Auth, Postgrest, Storage), FCM.
- [ ] Descarga por proyecto según `service_line` (decisión 16): sin tareas; Room guarda proyectos asignados, WTG, palas/daños o hitos.
- [ ] Flujos: login → proyectos asignados → reporte diario palas (eventos con foto inicio/fin) o mantenimiento (hitos por foto), cálculo de horas por concepto idéntico a §5c (tests de paridad con reportes reales), firma, envío.
- [ ] Captura de reparación por daño/proceso (12 procesos, mínimo 10 fotos) y envío a calidad.
- [ ] Notificaciones de cursos/exámenes (datos de F8) y asignaciones.
- **Entregable:** APK interno funcionando offline 24 h y sincronizando sin duplicados; publicado vía `app-releases`.

### F5 — Reportes diarios/semanales + paneles de planners
- [ ] Vistas: `v_daily_report_pdf_rows`, `v_weekly_hours` (suma por concepto × # técnicos), `v_pending_daily_reports`, `v_pending_weekly_reviews`.
- [ ] Detalle de reporte diario/semanal con fotos de evidencia; comentarios (`report_comments`) que se imprimen en el PDF correspondiente; estados semanales `PENDIENTE_REVISION → REVISADO → COMPARTIDO`.
- [ ] PDF diario y semanal (jsPDF, plantilla existente); descarga individual y por lote.
- [ ] Portal de reportes diarios/semanales con filtro Palas/Mantenimiento.
- [ ] Panel planner: avance de proyectos, reportes diarios pendientes por equipo; los lunes, semanales pendientes de revisión.
- **Entregable:** totales del PDF = totales de la vista = totales de la app (test de paridad).

### F6 — Reparaciones: captura, revisión, publicación + panel coordinador
- [ ] Reparador/auxiliar (web): proyecto → WTG asignadas → pala A/B/C → daños precargados (`repair_damages`) → completar/corregir formulario y fotos → enviar.
- [ ] Coexistencia con Clever (decisión 15): columnas `external_report_system/no` y backfill de los números del Excel de Calidad; el portal muestra el origen del reporte.
- [ ] `repair_report_reviews` con estados `ENVIADO → EN_REVISION → APROBADO | RECHAZADO → PUBLICADO_CLIENTE`; notificación "{técnico} concluyó y envió para revisión" al coordinador.
- [ ] Portal de reportes de inspección/reparación: validar y publicar; el cliente ve/descarga solo publicados.
- [ ] Panel coordinador: pendientes de revisión (prioridad), avance de proyectos activos, KPI por equipo (real vs plan de F7), retrasos y motivos (`delay_reasons` + standby de app).
- **Entregable:** flujo completo app/web → coordinador → cliente con RLS verificada.

### F7 — Planeación (Gantt) + PDF (Planners)
- [ ] `project_plans(id, project_id, version, status)`, `plan_tasks(id, plan_id, name, start_date, end_date, wtg_id, team_id, depends_on)`.
- [ ] Editor Gantt por línea de servicio; baseline usado por KPI de F6/F9.
- [ ] Exportar planeación a PDF.
- **Entregable:** planeación descargable; desviación plan vs real calculada.

### F8 — Gestión documental + RH + recordatorios + Drive
- [ ] `documents(id, owner_type[collaborator|vehicle|company|project], owner_id, doc_type_id, version, issued_on, expires_on, storage_path, drive_file_id)`, `document_types(requires_expiry, alert_days)`.
- [ ] `project_doc_requirements` + evidencia de entrega al cliente (gate de F3).
- [ ] `pg_cron` diario: vencimientos a 30/15/7 días → `notifications` (gestor documental, RH).
- [ ] Integración Google Workspace (decisión 10): proyecto GCP, cuenta de servicio, alta en Unidades compartidas, `drive-proxy`, `drive_folders`; prueba de lectura/escritura por área.
- [ ] Panel gestor documental: proyectos pendientes de carga documental; pestañas Vehículos y Colaboradores; carpetas Drive vía `drive-proxy`.
- [ ] RH: alta/baja de colaboradores, puestos (crear si no existe), PII en `collaborator_private`, documentos por colaborador, certificaciones/cursos con vencimiento; `training_events(name, type[curso|examen_medico], link, location, starts_at)` + `training_attendees` → push a la app; panel con "esta semana".
- **Entregable:** recordatorios automáticos funcionando; RH solo lectura en Proyectos y Vehículos.

### F9 — Calidad
- [ ] Panel: reportes de reparación navegables **Cliente → Año → Mes → WTG**.
- [ ] KPI semanales y mensuales por cliente, parque y tipo de servicio: Cumplimiento de plazos %, Cumplimiento SGI %, Tasa de retrabajos %, Calificación promedio del cliente, Cumplimiento de entrega de informes %; comparación semana vs anterior con nota de causa (`kpi_weekly_notes`); tablero mensual para Dirección.
- [ ] Encuesta de satisfacción (D6): `surveys` (plantilla versionada), `survey_invitations(project_id, contact_id, token_hash, sent_at, expires_at)`, `survey_responses`; al pasar a `CONCLUIDO` se envía un enlace de un solo uso al contacto del cliente (Edge Function pública que valida el token, sin login). Alimenta "Calificación promedio del cliente".
- [ ] Estado de proyecto vs plan (a tiempo / retraso / adelantado) con estados en progreso, concluido, pausado (motivo), finalizado, cancelado.
- [ ] **Control de calidad por reparaciones:** réplica de `resumen de reparaciones act.xlsx` como vista sobre `repair_damages` + `repair_quality_reviews(report_no unique, findings)` + catálogo de hallazgos (fotos repetidas, descripción no coincide, falta firma, falta evidencia inicial, evidencia desordenada, WTG incorrecta). Columnas SEM/Cliente/"Informe en Clever" derivadas. **Sincronización bidireccional** con el Google Sheet de Drive (decisión 10): conversión inicial del `.xlsx` a Sheet con `row_uuid`, `sheets-sync`, Apps Script `onEdit`, tabla `sync_conflicts` y pantalla para resolverlos.
- [ ] Control de versiones de documentos (`controlled_documents`, `document_versions`) con consulta y descarga.
- **Entregable:** KPI reproducibles con SQL; Excel exportado idéntico al formato actual.

### F10 — HSE
- [ ] Modelo: `hse_concepts` = RS (Reunión de Inicio de Jornada, RIJ), PT (Permiso de Trabajo), JSA (Análisis de Seguridad en el Trabajo), SV (Signos Vitales); `hse_daily_checks(project_id, team_id, date, concept, result[cumplido|incumplimiento|na])` (✓ = cumplido; ✗ e I = incumplimiento, D11; NA); `hse_day_status(project_id, team_id, date, status[activo|standby|pausado|festivo], reason)`; vista `v_hse_compliance_monthly` (% = cumplido / (cumplido + incumplimiento) y banda 94/71/0 con su consecuencia: felicitación / llamada de atención / acta administrativa por reincidencia).
- [ ] Generación automática del mes nuevo desde proyectos activos (sin recaptura de cuadrillas).
- [ ] Pestañas (agrupación de las 19 hojas aprobada, D10): 1) Cumplimiento mensual de proyectos, 2) Calendario SST, 3) Vehículos e inspección vehicular, 4) Extintores, 5) Kits de salud y botiquines, 6) Mantenimiento de canastilla y accesorios; + **Control documental HSE** (carpetas Drive como subsecciones).
- [ ] Importación inicial de 2026 desde el Excel con normalización de variantes (`STAN BY`, `SB`, `NA `, etc.). Regla: ✗ (`FALSE`) e `I` → `incumplimiento` **solo en fechas pasadas**; los ✗ pre-llenados en días futuros (p. ej. diciembre) no se importan (el día queda sin registro hasta capturarse).
- **Entregable:** panel HSE con lo pendiente del mes en curso; % de cumplimiento calculado, no capturado.

### F11 — Endurecimiento y salida a producción
- [ ] Migración de las 46 907 fotos desde el storage del proveedor anterior (D7) a un bucket privado `repair-photos`: script por lotes reanudable (registro por `repair_photos.id`), copia servidor-a-servidor, verificación sha256 y tamaño, `file_status` → `respaldado` y `storage_path` poblado. Prueba piloto con 500 fotos antes del total. Depende de P2.
- [ ] Contracción de columnas duplicadas (N3, N4, N6, N8) tras 2 semanas sin lecturas.
- [ ] E2E por rol, pruebas de carga sobre listas (35k `project_turbines`), revisión de seguridad completa, capacitación por departamento.

---

## 5. Restricciones globales
- Información legada (Salvacon e inspección) **no se modifica**: solo columnas nuevas nulas, vistas y backfills aditivos; conteos por tabla se verifican antes/después.
- Ningún DDL directo en producción: migración versionada en `supabase/migrations/`, ensayada local/branch, aplicada con aprobación.
- RLS obligatoria en toda tabla nueva, con prueba SQL por rol.
- UI en español con claves i18n (`src/locales/{es,en}`).
- Movilización máximo 15 días después de la aprobación comercial.
- No secretos en el repo (`.env` fuera de git).

## 6. Review Focus (riesgos que las pruebas deben cubrir)
1. Corte de luz/red a mitad de captura (web y app) → nada se pierde; al volver se ofrece restaurar.
2. Usuario con dos roles (p. ej. planner palas + supervisor) → ve la unión de permisos, nunca proyectos de la otra línea por error.
3. Proyecto legado abierto en la UI nueva → se muestra con estado mapeado y no se puede "transicionar" accidentalmente.
4. Redondeo de horas en app vs portal → mismos totales al minuto (CHECKs de BD rechazarían diferencias).
5. Cliente intentando abrir un reporte no publicado por URL directa → denegado por RLS/Storage firmado.
6. Misma fila editada a la vez en el portal y en el Google Sheet → gana la más reciente, la otra queda en `sync_conflicts` visible para Calidad; nunca se pierde en silencio.

## 7. Decisiones del usuario (2026-12-09)
| # | Decisión | Dónde aplica |
|---|---|---|
| D1 | El desarrollador requiere aprobación del líder **en datos y en despliegues** | §2.14, F1 |
| D2 | Un servicio puede ser de **Palas, Mantenimiento o ambos**; el proyecto elige una | §2.2, F2 |
| D3 | RS = Reunión de Inicio de Jornada (RIJ), SV = Signos Vitales, I = Incumplimiento | F10 |
| D4 | Google Workspace corporativo; Excel de Calidad con **sincronización bidireccional** | §2.10, F8, F9 |
| D5 | Rol **Gestor comercial**: ve proyectos planificados y aprueba/rechaza | §2.4, §2.5, F3 |
| D6 | Calificación del cliente **por encuesta** | F9 |
| D7 | Fotos legadas en el storage de **otro proveedor** | F0, F11 |
| D8 | Clever se reemplaza **gradualmente** (conviven) | §2.15, F6, F9 |
| D9 | **Sin tareas** en la app; todo se descarga del proyecto según su servicio | §2.16, F4 |
| D10 | Agrupación de las 19 hojas HSE en 6 pestañas + Control documental HSE: **aprobada** | F10 |
| D11 | En HSE, ✗ e I significan lo mismo: **incumplimiento** | F10 |

## 8. Pendientes por confirmar
| # | Pregunta | Fase |
|---|---|---|
| P1 | "Cumplimiento del SGI (%)": ¿también sale de la encuesta, o de auditorías internas / checklist? (pendiente del usuario) | F9 — bloquea solo ese KPI |
| P2 | Storage del proveedor anterior: ¿qué servicio es (S3, Azure, FTP, URLs públicas), cómo se accede y hay fecha de baja del contrato? (pendiente del usuario) | F0 inventario, F11 copia |
