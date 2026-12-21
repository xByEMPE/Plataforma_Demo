# Datos de la app de campo y del portal — diseño

**Fecha:** 2026-12-10 · **Estado:** borrador para aprobación · **Fases:** F4 (esquema `rollout`) y F5 (reportes en el portal)
**Documento hermano:** `2026-12-10-app-kotlin-campo-design.md`
**Base analizada:** Supabase `tddtfhmkjlpbcqtahcgf`, consultada en vivo el 2026-12-10 (solo lectura). Propuesta previa: `C:\Users\airsc\Documents\REA VND\esquema_rollout.sql` v2, que no está aplicada.

---

## 1. Intención
Definir qué campos necesita la base para que:
1. la app guarde lo que captura en campo y lo envíe;
2. el portal lo reciba y lo muestre en cada pantalla definida en `2026-12-09-frontend-por-rol-design.md`;
3. quede registrado qué hay que normalizar después en la base actual, sin tocar todavía los datos que funcionan.

**Criterio:** cada campo existe porque una pantalla del portal o un paso de la app lo usa. Si nadie lo lee ni lo escribe, no entra.

## 2. Principios (heredados del plan maestro)
- **Quién escribe qué.**
  - La app escribe **solo** en `rollout.*`.
  - El portal escribe catálogos y proyectos en `public.*`, y en `rollout.*` solo la revisión: comentarios, revisión semanal, revisión de reparaciones y cambio de rol por administrador.
- **Cómo lee el portal.** Lee por **vistas** con `security_invoker`, de modo que respetan la RLS de quien consulta.
- **`public.*` solo crece.**
  - Se agregan columnas nulas o con valor por defecto; nada se renombra ni se borra.
  - Los proyectos legados (`lifecycle_version = 1`) no se modifican.
- **Identificadores y Storage.**
  - Los UUID los genera el teléfono, así que todo envío es un *upsert*.
  - El reporte diario usa un UUID determinista (ver el documento de la app, sección 10).
- **Archivos.** Van al bucket privado `field-photos` (fotos, miniaturas, firmas y PDF). La base guarda solo la ruta.

## 3. De la pantalla del portal al dato

| Pantalla del portal (rol) | Lo que muestra | Sale de |
|---|---|---|
| Proyectos → tarjeta (planners, supervisor) | código, nombre, cliente, parque, línea, técnicos, **horas del día anterior**, **horas de la semana** | `projects_backoffice` + `project_technicians` + **`v_project_hours_summary`** (nueva) |
| Mi panel → avance (planners, supervisor, coordinador) | % de avance por máquina o por reparación | **`v_project_progress`** (nueva) |
| Mi panel → reportes diarios pendientes (planners) | por proyecto y equipo: días sin reporte cerrado | **`v_pending_daily_reports`** (nueva) |
| Mi panel → los lunes, semanales por revisar (planners) | equipos con semana cerrada sin revisar | `weekly_reviews` (ajustada) + **`v_pending_weekly_reviews`** |
| Detalle → Reportes diarios → lista | fecha, equipo, estado (abierto/firmado/cerrado), quién firmó, total y H-H | `daily_reports` + `report_signatures` + `v_daily_report_pdf_totals` |
| Detalle → Reporte diario → horas (`HoursTable`) | renglones con hora de inicio/fin, actividad, WTG y columnas TRASLADO / EFECTIVAS / STANDBY / EXTRA / STANDBY FUERA DE JORNADA; totales y Total Gral | `v_daily_report_pdf_rows` + `v_daily_report_pdf_totals` |
| Detalle → Reporte diario → integrantes | nombre, rol del día, líder | **`daily_report_crew`** (nueva) |
| Detalle → Reporte diario → fotos (`PhotoGallery`) | miniatura, foto, hito/evento, WTG, hora, GPS, si vino de galería | `v_daily_report_evidence` (+ `thumb_path`) |
| Detalle → Reporte diario → comentarios que salen en el PDF | autor, fecha, texto, "incluir en PDF" | **`report_comments`** (nueva) |
| Detalle → Reporte diario → Descargar PDF | PDF con encabezado, renglones, totales, firma y comentarios | vistas anteriores + `report_signatures.signature_path`; el PDF se genera en el portal (jsPDF) y se puede guardar en `daily_reports.pdf_path` |
| Detalle → Reporte semanal (`HoursTable` concepto × día) | por equipo: cada día con sus columnas, total semanal, extra semanal y Total Gral × integrantes; estado Pendiente/Revisado/Compartido; comentarios; PDF | **`v_weekly_hours_by_day`** (nueva) + `v_weekly_hours` (ajustada) + `weekly_reviews` + `report_comments` |
| Portal de reportes diarios/semanales | tabla filtrable por proyecto, fecha y línea; descarga individual o por lote | vistas anteriores + `projects_backoffice.service_line` |
| Coordinador → reparaciones por revisar | daño, WTG, pala, **qué técnico envió**, fecha, procesos y fotos; aprobar/rechazar/publicar | **`repair_reports`** (nueva) + `process_runs` + `photos` |
| Coordinador → retrasos y motivos | standby por motivo y por equipo | **`v_project_standby_reasons`** (nueva) |
| Calidad → Cliente → Año → Mes → WTG | reportes de reparación | `repair_reports` + `repair_damages` + `projects_backoffice.client_id` |
| Planner → cambiar roles | titulares vigentes y solicitudes abiertas | `role_assignments` + `role_change_requests` |
| Ciclo de vida → "técnicos en sitio" (Movilización → En ejecución) | primera llegada a parque del proyecto | `v_project_first_arrival` (nueva) |

## 4. Esquema `rollout` v3 — campos

Las tablas que no aparecen aquí se quedan **como en la v2**: `service_profiles` (con un campo nuevo), `role_assignments`, `role_change_requests`, `daily_report_segments`, `daily_report_time_totals`, `process_status_events`, `process_form_fields`, `client_contacts` y `action_log`.

### 4.1 `daily_reports` — un reporte **por equipo** y día (cambia)
| Campo | Tipo | Nota |
|---|---|---|
| id | uuid PK | UUIDv5(project, team, fecha): mismo id en los dos teléfonos |
| project_id | uuid → projects_backoffice | |
| team_id | uuid → project_teams **not null** | antes podía ser nulo |
| report_date | date | fecha local del proyecto |
| service_id, flow | uuid, text | flujo congelado al abrir |
| opened_by | uuid → collaborators | antes `collaborator_id`; quien inició (el Principal) |
| status | OPEN / CLOSED | CLOSED solo vía RPC `close_daily_report` |
| signature_status | NONE / SIGNED | CLOSED ⇒ SIGNED |
| is_non_working_day | boolean | se deriva del calendario del proyecto (§5) |
| planned_minutes | int not null | congelado: `daily_work_minutes` del proyecto |
| technician_count | smallint not null | congelado: número de filas de `daily_report_crew` (check con trigger) |
| wtgs_planned | smallint | del proyecto, para el encabezado del PDF |
| header_snapshot | jsonb | cliente, parque, servicio, supervisor, jefe de equipo, medio de acceso: copia congelada para el PDF legal |
| pdf_path | text | PDF generado (portal) |
| opened_at, closed_at, closed_offline, device_id, app_version, created_at, updated_at | | igual que la v2 |
| **unique** | (project_id, team_id, report_date) | antes era por técnico |

Se quitan `collaborator_id` (pasa a `opened_by`), `technician_names` (lo sustituye `daily_report_crew`) y `wtgs_treated`, `wtgs_total` y `progress_pct`: son datos derivados y salen de `v_project_progress`.

### 4.2 `daily_report_crew` — integrantes del día (nueva)
| Campo | Tipo | Nota |
|---|---|---|
| report_id | uuid → daily_reports | PK compuesta |
| collaborator_id | uuid → collaborators | PK compuesta |
| day_role | PRINCIPAL / AYUDANTE / INTEGRANTE | según `role_assignments` vigente; INTEGRANTE si no tiene rol |
| is_leader | boolean | copia de `project_technicians.is_leader` |
| name_snapshot | text | nombre tal como sale en el PDF |
| position_snapshot | text | puesto tal como sale en el PDF |

**Origen:** `project_technicians` con `team_id` = el del reporte, `is_active` y la fecha dentro de `start_date`–`end_date` (decisión del usuario, 2026-12-10).

### 4.3 `daily_report_milestones` y `daily_report_events` (cambia)
- Se agrega `recorded_by uuid → collaborators`: el Ayudante registra en el mismo reporte.
- Se agrega `counts_for_hours boolean not null default true`: es `false` en lo que registra el Ayudante, para que solo la línea del Principal genere horas.
- Lo demás queda igual que en la v2.

### 4.4 `photos` (cambia)
- Se agrega `thumb_path text`: miniatura de 320 px para la galería del portal.
- Se agregan `turbine_name_snapshot` y `watermark_text` (texto de la marca de agua), para la ficha de la foto.

### 4.5 `report_comments` — comentarios que salen en el PDF (nueva)
| Campo | Tipo | Nota |
|---|---|---|
| id | uuid PK | |
| target | DAILY / WEEKLY | |
| daily_report_id | uuid → daily_reports | si target = DAILY |
| weekly_review_id | uuid → weekly_reviews | si target = WEEKLY |
| author_id | uuid → collaborators | planner, supervisor, coordinador |
| body | text not null | |
| include_in_pdf | boolean default true | |
| created_at, updated_at, deleted_at | timestamptz | se borra lógicamente, para auditoría |

Check: exactamente uno de los dos ids, según `target`.

### 4.6 `weekly_reviews` — por equipo (cambia)
| Campo | Tipo | Nota |
|---|---|---|
| id | uuid PK | |
| project_id, team_id | uuid | **unique (project_id, team_id, week_start)** |
| week_start | date | lunes |
| status | PENDIENTE_REVISION / REVISADO / COMPARTIDO | estados del portal |
| reviewed_by, reviewed_at | | |
| shared_by, shared_at | | "compartir con el equipo" |
| export_path | text | PDF semanal |
| created_at, updated_at | | |

La fila se crea al cerrarse el último día laborable de la semana del equipo (trigger), o la crea el portal.

### 4.7 `repair_reports` — revisión de una reparación (nueva; sustituye la `repair_report_reviews` del plan maestro)
| Campo | Tipo | Nota |
|---|---|---|
| id | uuid PK | generado en el teléfono o en el portal |
| damage_id | uuid → repair_damages | |
| project_id, turbine_id, blade_position | | copia para los filtros de Calidad y del coordinador |
| attempt | smallint | 1, 2… cada reenvío tras un rechazo |
| status | ENVIADO / EN_REVISION / APROBADO / RECHAZADO / PUBLICADO_CLIENTE | |
| submitted_by, submitted_at | uuid, timestamptz | "{técnico} concluyó y envió" |
| reviewed_by, reviewed_at, rejection_reason | | coordinador o planner de palas |
| published_by, published_at | | visible para el cliente |
| external_report_system, external_report_no | text | coexistencia con Clever (D8) |

Unique: (damage_id, attempt). Los `process_runs` del envío se ligan por `damage_id`; su `status` y `quality_comment` siguen en `process_runs`.

### 4.8 `service_profiles` (agrega un campo)
- `progress_unit text not null check in ('WTG','REPARACION')`: es la medida de avance.
- Valor por defecto: REPARACION si el flujo es de reparación de palas y WTG en los demás casos. Se puede cambiar por servicio.

### 4.9 RPC y vistas nuevas
| Objeto | Qué devuelve / hace |
|---|---|
| `close_daily_report(report_id)` | Valida en una transacción que la firma esté subida, que todas las fotos activas tengan `storage_path` y que existan los totales. Marca CLOSED, o devuelve un código de error. |
| `v_project_hours_summary` | Por proyecto: H-H de ayer y de la semana en curso, por concepto. |
| `v_project_progress` | Por proyecto: unidad, concluidas, asignadas y %. **WTG:** torres con `is_concluded` / `project_turbines`. **REPARACION:** `repair_reports` APROBADO o PUBLICADO / daños no archivados del proyecto. |
| `v_pending_daily_reports` | Por proyecto en ejecución × equipo activo × día laborable desde el inicio hasta ayer: días sin reporte CLOSED. |
| `v_pending_weekly_reviews` | `weekly_reviews` en PENDIENTE_REVISION. |
| `v_weekly_hours_by_day` | Por equipo y fecha: columnas del día, `technician_count` y H-H. |
| `v_weekly_hours` | Igual que en la v2, pero agrupada por **equipo** en lugar de por técnico. |
| `v_project_standby_reasons` | Minutos de standby por proyecto, equipo, semana y motivo. |
| `v_project_first_arrival` | Primera LLEGADA_PARQUE o ARRIVAL del proyecto. Sugiere pasar a "En ejecución". |
| `v_repair_review_queue` | `repair_reports` ENVIADO o EN_REVISION, con técnico, WTG y pala, por antigüedad. |

### 4.10 Identidad (se simplifica)
- Se elimina `rollout.app_users`.
- Se usa `public.collaborators.user_id` (plan maestro F1, decisión §2.3): una sola forma de enlazar la cuenta con la persona.
- La app no funciona hasta que ese vínculo exista para el técnico. El error es `AUTH-LINK-01`: "Tu cuenta no está ligada a un colaborador; pide a RH/TI que la liguen".

### 4.11 RLS (resumen; el detalle va en el plan)
- **Técnico** (`collaborators.user_id = auth.uid()`):
  - lee y escribe reportes de los equipos donde está en `project_technicians` activo;
  - lee los catálogos de sus proyectos.
- **Planner de palas / planner de mantenimiento:** lee los proyectos de su `service_line`; escribe `report_comments` y `weekly_reviews`, y cambia roles (ADMIN).
- **Supervisor:** lee avance y reportes; cambia roles.
- **Coordinador de palas:** lee y escribe `repair_reports`.
- **Calidad:** lee `repair_reports` y `process_runs`; escribe la revisión de procesos.
- **Cliente:** solo `repair_reports` en PUBLICADO_CLIENTE.

## 5. Lo que el portal necesita en `public.projects_backoffice` (aditivo)

Campos del asistente "Nuevo proyecto" frente a lo que ya existe:

| Campo del asistente | Hoy | Acción |
|---|---|---|
| Código | `code` (`PE-NNN-YY`) | ya existe; `next_project_code()` (plan maestro) |
| Fecha inicio / fin | `start_date`, `end_date` | ya existe |
| Parque / ubicación | `wind_farm_id` → `wind_farms.city/state` | ya existe |
| Cliente | `client_id` | ya existe |
| Modelo de máquina | `wind_farms.wtg_model_id` | se lee del parque |
| Encargado del parque | `client_contact_id` (no está claro si es él) | **agregar `park_manager_contact_id`** → `company_contacts` |
| Supervisor / planner / coordinador | `supervisor_id`, `planner_id`, `coordinator_id` | ya existe |
| Técnicos y equipos | `project_teams`, `project_technicians` | ya existe; ver §6 N17 |
| Línea de servicio y servicio | `service_id`; la línea no existe | **agregar `service_line`** (plan maestro) |
| Número de WTG | `turbines_planned` (texto), `turbines_involved`, `turbines_planning_cap` | **agregar `turbines_assigned int`**; las torres concretas van en `project_turbines` |
| Estado | 4 columnas | **agregar `lifecycle_state` + `lifecycle_version`** (plan maestro) |

**Lo que necesita la app** para calcular las horas:

| Campo | Hoy | Acción |
|---|---|---|
| Jornada diaria en minutos | se deriva de `work_hours_per_week / work_days_per_week` | **agregar `daily_work_minutes int`** (obligatorio en proyectos nuevos; en los legados se calcula). Hay datos de horas incorrectos; ver N12. |
| Días laborables | solo existe `work_days_per_week` | **agregar `work_weekdays smallint[]`** (ISO 1–7). Valor por defecto: 5 → lunes a viernes, 6 → lunes a sábado, 7 → todos. |
| Días no laborables puntuales | no existe | **nueva `rollout.project_non_working_days(project_id, date, reason)`**, administrada desde el portal |
| Zona horaria | no existe | **agregar `time_zone text default 'America/Mexico_City'`** |
| Usa app nueva | no existe | **agregar `field_app text default 'ROLLOUT'`** (ROLLOUT / NUEVA); solo NUEVA si `lifecycle_version = 2` (U1, U3) |

## 6. Análisis de la base actual (para normalizar después)

Lo que ya está en el plan maestro (N1–N10) no se repite. Hallazgos nuevos, verificados en vivo el 2026-12-10:

| # | Hallazgo | Evidencia | Forma normal / riesgo | Propuesta (después) |
|---|---|---|---|---|
| N11 | El estado del proyecto se contradice entre columnas | 33 combinaciones de `status`, `workflow_state`, `stage` y `archived_type`; por ejemplo, `en_ejecucion` + `APROBADO` + `rechazo_planificacion` | 3FN; un mismo hecho en 4 lugares | Ya cubierto por N7 (`lifecycle_state`); se agrega una tabla de mapeo de combinación legada → estado, revisada por el usuario |
| N12 | Horas planeadas mal capturadas | combinaciones `5d/9.60h`, `7d/67.20h`, `6d/48h`; 2 proyectos en ejecución sin horas y 1 con menos de 6 h/día | Dato derivado guardado de dos formas | `daily_work_minutes` explícito; reporte de proyectos a corregir antes de que la app los use |
| N13 | Puesto y especialidad del técnico en texto libre | unas 80 variantes de `technician_role/specialty` (mayúsculas, acentos, sinónimos) | 1FN/3FN | Catálogo `specialties` + `job_positions` (ya existe) con equivalencias; el rol del día (Principal/Ayudante) es otra cosa y vive en `rollout` |
| N14 | Dos formas de enlazar usuario y colaborador | `rollout.app_users` (propuesta) contra `collaborators.user_id` (plan maestro) | Redundancia | Solo `collaborators.user_id` (§4.10) |
| N15 | Los reportes de campo del sistema anterior **no se migraron** | Solo existen en CSV: bitácora de actividades diarias 329 398 filas; horas no trabajadas 13 068; firmas 15 230; evidencias de reporte 1 961; días por técnico 253 701; revisiones semanales 370; reportes diarios y semanales con técnicos y actividades **en JSON dentro de una columna** | 1FN (listas en JSON); hay historial que el portal no puede mostrar | Cargar sin cambios en `legacy.salvacon_*` y exponerlos por una vista de solo lectura "Histórico". **No mezclarlos** con `rollout`: las reglas de horas eran otras. |
| N16 | Historial de roles como eventos de texto | `project_role_events` (274 filas), con textos como "Asumió rol principal" o "Liberación administrativa de roles" | Tipo de evento en texto libre | Mapear a `rollout.role_assignments` (una fila por periodo de titularidad); el original queda como legado |
| N17 | Equipos incompletos | En los 81 proyectos en ejecución hay 202 técnicos activos y **132 no tienen equipo**. 46 equipos activos: 31 con 1 persona, 4 con 2, 9 con 3 y 1 con 4 | Sin equipo no hay reporte por equipo ni par Principal/Ayudante | Limpieza en el portal antes de usar la app (ver P2) |
| N18 | Contactos del cliente duplicados | `rollout.client_contacts` (la app) contra `public.company_contacts` | Redundancia | Se conserva en `rollout` lo que captura el técnico y se agrega `company_contact_id` cuando el planner lo valida |
| N19 | Torres sin datos | `wind_turbines` solo tiene `id`, `farm_id` y `name` | Faltan coordenadas y modelo | Opcional: `lat`, `lon` y `model_id` para el mapa del portal y la validación de GPS |

## 7. Enfoques considerados
| Enfoque | Trade-off |
|---|---|
| **A. Esquema `rollout` aparte + vistas para el portal (elegido)** | No toca lo que funciona; el portal lee lo mismo que calculó la app; las vistas aíslan al portal de cambios internos. |
| B. Escribir directo en tablas de `public` | Menos tablas, pero mezcla datos de campo con los legados y arriesga romper el portal actual y la app del proveedor mientras conviven. |
| C. Calcular las horas solo en el portal | Una sola implementación, pero el técnico no vería sus horas sin red y el PDF podría diferir de lo que firmó. |

## 7b. Ajustes tras la revisión (ver §17b del documento de la app)
- **`photos`, `daily_report_milestones` y `daily_report_events`:** agregar `late_after_close boolean not null default false`. Lo pone un trigger si el reporte ya estaba CLOSED; solo se aceptan filas con `counts_for_hours = false`.
- **Trigger de roles:** rechaza tomar o liberar un rol con el día ABIERTO, **excepto** `release_reason = 'ADMIN'` desde el portal.
- **`daily_report_time_totals.computed_by`:** se elimina. Las horas no se editan después de la firma; un trigger lo impide.
- **Vista nueva `v_crew_conflicts`:** colaboradores que aparecen en más de un `daily_report_crew` el mismo día.
- **Vista nueva `v_projects_missing_workday`:** proyectos en ejecución sin jornada válida.

## 8. Decisiones del usuario sobre los puntos abiertos (2026-12-10)
| # | Decisión | Efecto |
|---|---|---|
| U1 | **Paso a la app nueva por proyecto.** | `projects_backoffice.field_app text check in ('ROLLOUT','NUEVA')`, que activa el planner. La app descarga solo los proyectos con `NUEVA`, y `v_pending_daily_reports` cuenta solo esos. |
| U2 | **El reporte lleva siempre al equipo completo.** Las ausencias no se registran en el reporte. | `daily_report_crew` = todos los integrantes asignados y vigentes en esa fecha. No se edita en la app ni en el portal. |
| U3 | **Solo proyectos nuevos.** Los proyectos en ejecución de hoy (incluidos los 132 técnicos sin equipo) se quedan en Rollout; la app nueva solo trabaja con proyectos creados en el portal nuevo. | `field_app = 'NUEVA'` solo se permite si `lifecycle_version = 2`. El asistente "Nuevo proyecto" exige que todo técnico tenga equipo. N17 queda como limpieza de datos legados, sin bloquear la app. |
| U4 | **Hay servicios con un solo integrante.** | Un equipo de 1 es válido: trabaja como Principal, sin Ayudante, y el Total Gral se multiplica × 1. La app no pide Ayudante. |
| — | Histórico de Salvacon (N15): **llamada del diseñador** | Se deja para después de F5. No bloquea la app, porque la app solo usa proyectos nuevos. |
