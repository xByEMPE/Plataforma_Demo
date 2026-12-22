# Portal: correcciones etapa 1b — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada rol tiene en Mi panel y en Proyectos lo que necesita para trabajar: el cliente ve sus proyectos sin nada interno (y la base no se lo entrega), Palas ve los datos de inspección (con visor LPS nuevo), Comercial aprueba y rechaza de verdad, el gestor documental, HSE y almacén tienen paneles con datos reales, la edición cambia técnicos y equipos, y el asistente guarda la línea de servicio.

**Architecture:** Tres propuestas SQL (vistas del cliente con columnas permitidas, RPC de aprobación comercial, RPC de pendientes HSE) aplicadas solo en Docker; el resto es front: repositorios nuevos pequeños (`clientProjectsRepository`, `accessRepository`, `hseRepository`, `warehouseRepository`), secciones de Mi panel que sustituyen placeholders, y ramas `isClient` en Proyectos. Gestor documental y almacén no necesitan SQL: sus roles tienen `projects:read` sin regla de alcance (ven todos los proyectos) y las tablas/vistas ya existen. Planner Palas, Coordinador Palas y Supervisor ya tienen `inspections:read` y `menu:projects` (verificado el 22-dic): la sección B no necesita permisos nuevos.

**Tech Stack:** React 18 + Vite, React Router v6, Vitest + React Testing Library (jsdom), Supabase JS, PostgreSQL 17 (propuestas SQL + pruebas `DO $$ … ASSERT`).

**Spec:** `docs/superpowers/specs/2026-12-21-portal-correcciones-etapa1b-design.md` (aprobado 2026-12-22, secciones A–I y decisiones 1–9).

## Global Constraints

- Textos en español dentro de `tx('…')` (`src/i18n/tx.js`); cada literal nuevo con su entrada en `src/i18n/literals.en.json`; cada archivo nuevo con `tx()` se agrega a `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`. El componente que usa `tx` llama `useTranslation()`.
- Colores solo con tokens (`text-ink`, `text-ink-muted`, `bg-surface-card`, `border-line-subtle`, `text-brand`…); cada archivo nuevo de UI se agrega a `MIGRATED_FILES` de `src/test/no-raw-colors.test.js` (salvo que su carpeta ya esté en `MIGRATED_DIRS`).
- SQL: solo `supabase/proposals/<area>_NN_<tema>.sql` + `docker/local-db/tests/NN_<tema>.sql` (números 78, 79, 80), probado en seco y aplicado en `avances-norm-db`. Nunca en la nube. Cada prueba: `BEGIN; … ROLLBACK;`, suplanta con `set_config('request.jwt.claims', …)` + `SET LOCAL ROLE authenticated` como en `docker/local-db/tests/76_per_10_menus_por_rol.sql:102-104`.
- Prueba en seco: `(sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/X.sql; sed '' docker/local-db/tests/NN_X.sql) | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -`. Aplicar: `docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < supabase/proposals/X.sql`, luego `docker exec avances-norm-db psql -U postgres -c "notify pgrst, 'reload schema'"`.
- Mocks de repositorio: el Proxy en línea de `src/data/repositories/projects.test.js:6-33` (`state.responses.<tabla>`, `state.rpc`). Páginas: mock de `@/contexts/PermissionsContext` y del repositorio; permisos de rol desde `docker/local-db/modelo/permisos_por_rol.mjs` (`permissionsFor`).
- Verificación por tarea: `npx vitest run <archivos de la tarea>`; al cerrar cada tarea `npm run lint` y `npx vitest run` completos.
- Shell: un hook bloquea `grep -r`, `find` recursivo, la palabra `cat` y heredocs en Bash; usar Grep/Glob/Read.
- Rama `feat/portal-etapa1b` creada desde `feat/portal-etapa1`. Commits por ruta (`git commit -- <rutas>`), mensaje en español, terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Autor ya configurado en el repo. Nada de push ni merge sin el sí del usuario.

## Review Focus

1. **El cliente por un camino lateral:** embebidos de PostgREST (`projects_backoffice` dentro de otra tabla), `project_repair_progress`, `get_project_progress` o una política de `companies/services/wind_farms` que consulte `projects_backoffice` con la RLS del cliente. Tras quitarle la lectura directa, nada debe romperse ni filtrar columnas internas. → T1 prueba T4–T6.
2. **Rechazo comercial doble o fuera de la cola:** dos clics, un proyecto ya aprobado, o un motivo de menos de 5 caracteres → error claro, sin cambio ni segundo aviso. → T2 prueba T3–T5 y T8 paso 1.
3. **Panel HSE sin días trabajados / mes que empieza hoy (día 1):** sin faltantes, «Sin pendientes», nunca error ni fechas futuras. → T3 prueba T4 y T10 paso 1.
4. **Semana sin movimientos o almacén sin proyectos activos:** tabla vacía con texto «Sin movimientos esta semana», el selector de semana sigue funcionando. → T11 paso 1.
5. **Turbina LPS con `lps_data` vacío `{}` o con valores anidados:** «Sin mediciones registradas»; los objetos anidados se muestran como texto JSON legible, nunca `[object Object]`. → T7 paso 1.

---

### Task 0: preparar la rama

- [ ] **Step 1:** `git switch -c feat/portal-etapa1b` desde `feat/portal-etapa1` (HEAD `8420e5e` o posterior). No tocar los 3 `.md` borrados de la raíz.
- [ ] **Step 2:** `npx vitest run` en verde como base; anotar el conteo (21-dic: 104 archivos, 1615 pruebas). Docker Desktop y `avances-norm-db` arriba.

---

### Task 1 (SQL): el cliente solo lee columnas permitidas — `per_11_cliente_columnas_permitidas`

**Files:**
- Create: `supabase/proposals/per_11_cliente_columnas_permitidas.sql`
- Test: `docker/local-db/tests/78_per_11_cliente_columnas_permitidas.sql`

**Interfaces:**
- Produces (para T5, T6):
  - Vista `public.client_projects` (security_barrier, dueño postgres, `GRANT SELECT TO authenticated`): `id uuid, code text, name text, client_name text, park_name text, park_city text, park_state text, service_name text, service_line text, start_date date, end_date date, actual_start_date date, actual_end_date date, turbines_planned integer`. Filas: proyectos con `private.is_project_client(id)` y solo si `private.has_role('client')`.
  - Vista `public.client_released_damages` (mismas reglas): `id uuid, project_id uuid, turbine_name text, blade_position text, location_code text, damage_type text, released_at timestamptz`. Filas: daños de esos proyectos con `private.repair_released(id)`; `released_at = coalesce(finalized_at, updated_at)`.
  - `private.client_project_ids() RETURNS SETOF uuid` (SECURITY DEFINER, STABLE): ids de proyectos de la empresa del contacto cliente.

- [ ] **Step 1: Escribir la prueba 78** con estas aserciones (como en 76: esperados calculados como postgres en GUCs; datos propios dentro de la transacción: un daño `finalizado` con firma `calidad` en `PE-0001-26` y otro `en_proceso` en el mismo proyecto, ambos de ACCIONA):
  - T1 columnas: `SELECT array_agg(column_name ORDER BY ordinal_position) FROM information_schema.columns WHERE table_name='client_projects'` es exactamente la lista de Interfaces; ninguna vista contiene `comments`, `return_reason`, `rejection_code`, `rejection_phase`, `rejection_detail`, `workflow_state`, `supervisor_id`, `planner_id`, `coordinator_id`, `section_comments`, `quality_control`.
  - T2 como `client@vindgroup.test`: `client_projects` devuelve los 6 `PE-000N-26` de ACCIONA; `client_released_damages` devuelve solo el daño liberado.
  - T3 como cliente: `count(*)` es 0 en `projects_backoffice`, `repair_damages`, `repair_damage_signoffs`, `repair_process_runs`, `repair_material_usage`, `repair_material_consumptions`, `damage_day_progress`, `process_runs`, `repair_damage_sections`.
  - T4 como cliente: `project_repair_progress(ARRAY[<PE-0001-26>])` devuelve `total=2, done=1`; con el id de un proyecto de otra empresa no devuelve fila.
  - T5 como cliente: sigue leyendo `companies` (ACCIONA), `wind_farms` (DOLORES) y `services` de sus proyectos, y `project_turbines`/`project_wind_farms`.
  - T6 como `supervisor@vindgroup.test`: `projects_backoffice` y `repair_damages` siguen visibles (count > 0) — el cambio solo afecta al cliente.
- [ ] **Step 2: Correr en seco solo la prueba** (sin la propuesta) → FAIL en T1 (`relation "client_projects" does not exist`).
- [ ] **Step 3: Escribir la propuesta.** Encabezado como `per_10` (qué, por qué, SOLO Docker, idempotente). Contenido:
  1. `private.client_project_ids()` con el mismo criterio que el CTE `cliente` de `private.visible_project_ids()` (contacto activo + `has_role('client')`).
  2. Las dos vistas (joins a `companies`, `wind_farms`, `services`, `wind_turbines`, `repair_locations`, `repair_damage_types`).
  3. `projects_backoffice_select` y los SELECT de las tablas de T3: añadir `AND NOT (SELECT private.has_role('client'))` (DROP POLICY IF EXISTS + CREATE con la condición vigente que se lee de `pg_policies`, para no perder ramas). Las fotos (`repair_photos`, `repair_damage_photos`, `repair_blade_photos`, `photos`) no cambian.
  4. `companies_select_client`, `services_select_client`, `farms_select_client`: sustituir la subconsulta a `projects_backoffice` por `private.client_project_ids()` (si no, quedan vacías al perder el cliente la lectura directa).
  5. Comprobar `public.project_repair_progress`: es SECURITY DEFINER; si no filtra `p_projects` por `private.visible_project_ids()`, recrearla con ese filtro.
- [ ] **Step 4: En seco propuesta + prueba** → `ROLLBACK` sin errores (todas las T en verde).
- [ ] **Step 5: Aplicar**, recargar el esquema de PostgREST y correr de nuevo 76 y 78 ya aplicadas → sin errores (en 76 solo pueden fallar las aserciones que dependen de datos borrados el 21-dic; anotar cuáles).
- [ ] **Step 6: Commit** `feat(db): per_11 el cliente lee solo columnas permitidas (solo Docker)`.

---

### Task 2 (SQL): aprobación comercial real — `ops_05_aprobacion_comercial`

**Files:**
- Create: `supabase/proposals/ops_05_aprobacion_comercial.sql`
- Test: `docker/local-db/tests/79_ops_05_aprobacion_comercial.sql`

**Interfaces:**
- Produces (para T8): `public.decide_commercial_approval(p_project uuid, p_approve boolean, p_reason text DEFAULT NULL) RETURNS void`, SECURITY DEFINER, `GRANT EXECUTE TO authenticated`. «En la cola» = `status IN ('planificacion','programado') AND workflow_state IN ('POR_APROBAR_COMERCIAL','EN_PLANEACION') AND commercial_approved_at IS NULL AND coalesce(btrim(return_reason),'') = ''`.
  - Aprobar: `workflow_state='APROBADO'`, `commercial_approved_at=now()`.
  - Rechazar: `btrim(p_reason)` de 5+ caracteres; `workflow_state='EN_PLANEACION'`, `return_reason=btrim(p_reason)`; `private.notify_user(<user_id del planner_id>, 'sistema', 'Proyecto devuelto por comercial: ' || coalesce(code, name), btrim(p_reason), '/operaciones/proyectos/' || id || '/editar')`.
  - Errores (`RAISE EXCEPTION` con estos textos, SQLSTATE `42501` el primero, `P0001` los demás): `'Sin permiso para aprobar comercialmente'` (sin `projects:approve_commercial`), `'El proyecto no está esperando aprobación comercial'`, `'El motivo del rechazo debe tener al menos 5 caracteres'`.

- [ ] **Step 1: Escribir la prueba 79** (datos del seed: `PE-0005-26` en `POR_APROBAR_COMERCIAL`; crear dentro de la transacción un segundo proyecto en cola con `planner_id` = colaborador ligado a una cuenta):
  - T1 como `comercial@`: aprobar `PE-0005-26` → `workflow_state='APROBADO'`, `commercial_approved_at` no nulo.
  - T2 como `comercial@`: rechazar el segundo con `'Falta cotización firmada'` → `EN_PLANEACION`, `return_reason` igual, 1 fila nueva en `notifications` para el usuario del planner con `link` `/operaciones/proyectos/<id>/editar`.
  - T3 rechazar otra vez el mismo → excepción «no está esperando…» y sigue habiendo 1 aviso.
  - T4 motivo `'abc'` → excepción del motivo, sin cambios.
  - T5 aprobar `PE-0001-26` (ya `APROBADO`) → excepción «no está esperando…».
  - T6 como `supervisor@` (sin el permiso) → excepción «Sin permiso…».
- [ ] **Step 2: En seco solo la prueba** → FAIL (`function decide_commercial_approval does not exist`).
- [ ] **Step 3: Escribir la propuesta** (función con `SELECT … FOR UPDATE` del proyecto antes de validar la cola, para que dos llamadas simultáneas no pasen ambas).
- [ ] **Step 4: En seco propuesta + prueba** → verde.
- [ ] **Step 5: Aplicar** y recargar esquema.
- [ ] **Step 6: Commit** `feat(db): ops_05 aprobación y rechazo comercial con aviso al planner (solo Docker)`.

---

### Task 3 (SQL): pendientes HSE del mes — `hse_08_pendientes_del_mes`

**Files:**
- Create: `supabase/proposals/hse_08_pendientes_del_mes.sql`
- Test: `docker/local-db/tests/80_hse_08_pendientes_del_mes.sql`

**Interfaces:**
- Produces (para T10):
  - `private.hse_daily_expectations(p_from date, p_to date) RETURNS TABLE (project_id uuid, team_id uuid, report_date date, turbine_id uuid, template_code text, delivered boolean, not_applicable boolean)` — los CTE `dias`, `torres`, `esperadas`, `entregas` de `private.kpi_seg_06` (`supabase/proposals/kpi_04_checklists_y_evidencias.sql:83-125`, con `access_method_code` como quedó tras `ops_04`) parametrizados por rango. `kpi_seg_06` no se toca.
  - `public.hse_pending_month(p_month date DEFAULT date_trunc('month', current_date)::date) RETURNS TABLE (project_id uuid, project_code text, project_name text, team_name text, template_code text, kind text, report_date date, turbine_name text)`, SECURITY DEFINER, exige `private.has_permission('hse','read')` (si no: excepción `42501`). `kind ∈ ('diario','torre','mensual')`. Rango: día 1 del mes a `least(fin de mes, current_date - 1)`; si el rango queda vacío (hoy es día 1) devuelve 0 filas. Diarios/torre: filas de `hse_daily_expectations` con `NOT delivered AND NOT not_applicable`. Mensuales: por proyecto `en_ejecucion` y equipo activo, cada plantilla `MONTHLY` activa con `due_day < extract(day from current_date)` sin `hse_submissions` `ENTREGADA` no anulada del equipo con `period` del mes (`report_date = NULL`, `turbine_name = NULL`). Solo proyectos `en_ejecucion`.

- [ ] **Step 1: Escribir la prueba 80** (datos dentro de la transacción en el equipo demo `d0d00000-…-0001` de `PE-0001-26`: 2 `daily_reports` del mes con un segmento `TRABAJO` con `turbine_id`; entregar `PLATICA` y `PT` del primer día y nada del segundo):
  - T1 consistencia: para el mes, `count(*) FILTER (WHERE delivered AND NOT not_applicable)` y `count(*) FILTER (WHERE NOT not_applicable)` de `hse_daily_expectations` igualan `sum(numerator)` y `sum(denominator)` de `private.kpi_seg_06` del mismo mes.
  - T2 como `hse@`: `hse_pending_month()` incluye `SIGNOS_VITALES` y `JSA_AST` del día 1, los 4 diarios del día 2 y `LOTO` de las dos torres; no incluye `PLATICA` ni `PT` del día 1.
  - T3 como `hse@`: ninguna fila con `report_date >= current_date`.
  - T4 `hse_pending_month(<mes futuro>)` → 0 filas.
  - T5 como `comercial@` → excepción de permiso.
- [ ] **Step 2: En seco solo la prueba** → FAIL (función inexistente).
- [ ] **Step 3: Escribir la propuesta.**
- [ ] **Step 4: En seco propuesta + prueba** → verde. Correr también `69_*` y `70_*` (KPI) aplicadas → sin regresión.
- [ ] **Step 5: Aplicar** y recargar esquema.
- [ ] **Step 6: Commit** `feat(db): hse_08 pendientes HSE del mes por proyecto (solo Docker)`.

---

### Task 4: el asistente guarda la línea de servicio (sección I)

**Files:**
- Modify: `src/pages/operations/projects/projectWizardLogic.js` (`projectFields`, :36), `src/data/repositories/projectsRepository.js` (`editableColumns` :74, `createProject` :349)
- Test: `src/pages/operations/projects/project-wizard.test.jsx`, `src/data/repositories/projects.test.js`

**Interfaces:**
- Produces: `projectFields(...)` devuelve además `serviceLine: 'Palas' | 'Mantenimiento'` (= `service.line`); `editableColumns(draft)` escribe `service_line: DB_LINE[draft.serviceLine]` solo si `draft.serviceLine` está presente.

- [ ] **Step 1: Pruebas que fallan:**
  - `projects.test.js` `describe('createProject')`: con `serviceLine: 'Palas'` el insert lleva `service_line: 'PALAS'`; con `'Mantenimiento'`, `'MANTENIMIENTO'`.
  - `describe('updateProject')`: draft sin `serviceLine` → el update no contiene la clave `service_line`.
  - `project-wizard.test.jsx` `describe('enviar')` (:263): el payload de `createProject` incluye `serviceLine: 'Palas'` para «Reparación de palas»; el `name` sigue siendo `'Reparación de palas · P.E. Sierra Norte'` (sin técnico ni equipo).
- [ ] **Step 2:** `npx vitest run src/data/repositories/projects.test.js src/pages/operations/projects/project-wizard.test.jsx` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `fix(proyectos): el asistente guarda la línea de servicio`.

---

### Task 5: cliente en Proyectos — lista y detalle (sección A)

**Files:**
- Create: `src/data/repositories/clientProjectsRepository.js`, `src/pages/operations/projects/ClientProjectsList.jsx`, `src/pages/operations/projects/ClientProjectDetail.jsx`
- Modify: `src/pages/operations/projects/ProjectsListPage.jsx` (:29, :205-229), `src/pages/operations/projects/ProjectDetailPage.jsx` (:49, :83, :108, :126-140)
- Test: `src/data/repositories/client-projects.test.js` (nuevo), `src/pages/operations/projects/client-projects.test.jsx` (nuevo), `src/pages/operations/projects/projects-list.test.jsx` (bloque cliente :199-210), `src/pages/operations/projects/project-detail.test.jsx` (bloque cliente :65-109)

**Interfaces:**
- Consumes: vistas de T1; `getProjectsRepository().getProjectProgress(ids)` (`{done,total,unit,pct}|null`); `useInspectionProjects()` y `getInspectionProgress` de `InspectionRows.jsx` / `inspectionProjectsRepository.js`; `ProgressCell({value, loading})`.
- Produces: `getClientProjectsRepository()` → `{ listProjects(): Promise<ClientProject[]>, getProject(id: string): Promise<ClientProject|null>, listReleasedDamages({ projectId }?: {projectId?: string}): Promise<ReleasedDamage[]> }`. `ClientProject = { id, code, name, clientName, parkName, parkLocation /* 'Ciudad, Estado' */, serviceName, line, startDate, endDate, actualStartDate, actualEndDate, wtg }`. `ReleasedDamage = { id, projectId, turbineName, bladePosition, locationCode, damageType, releasedAt }`. Lee solo `client_projects` y `client_released_damages`.

- [ ] **Step 1: Pruebas que fallan:**
  - `client-projects.test.js`: `listProjects` consulta la tabla `client_projects` y mapea `client_name→clientName`, `park_city`+`park_state` → `parkLocation: 'Acuña, Coahuila'`; `listReleasedDamages({projectId:'p1'})` consulta `client_released_damages` con `eq('project_id','p1')` y orden `released_at desc`; nunca consulta `projects_backoffice` ni `repair_damages` (`callsOf` vacío).
  - `client-projects.test.jsx` (lista, rol `client`): encabezados exactamente `Código, Proyecto, Parque, Avance`; no hay textos «Activos», «Planeados», «Concluidos», «En ejecución», «Línea», «Horas», ni filtros de cliente/año; las inspecciones de su empresa salen como filas con su avance y sin pill de estado; proyecto sin avance → «Sin avance registrado».
  - (detalle, rol `client`): no se renderiza `LifecycleStepper` ni `StatusPill`; secciones «Avance», «Reparaciones» (muestra «2 en total · 1 liberadas» con progreso `{done:1,total:2}` y 1 daño liberado) e «Informes aprobados por Calidad» (lista aerogenerador y fecha del daño liberado); sin daños liberados → «Aún no hay informes aprobados».
  - `projects-list.test.jsx` / `project-detail.test.jsx`: el personal (rol `supervisor`) sigue viendo grupos, StatusPill y stepper (las pruebas existentes no cambian salvo el bloque cliente, que pasa a comprobar que se monta `ClientProjectsList` / `ClientProjectDetail`).
- [ ] **Step 2:** `npx vitest run src/data/repositories/client-projects.test.js src/pages/operations/projects` → FAIL.
- [ ] **Step 3: Implementar** el repositorio y los dos componentes; en `ProjectsListPage` y `ProjectDetailPage`, `if (isClient) return <ClientProjectsList/>` / `<ClientProjectDetail id={id}/>` antes de cualquier consulta del personal (el cliente no dispara `listProjects`/`getProject` de `projectsRepository`). El detalle del cliente para una inspección (fila de la tabla vieja) sigue abriendo el mapa como hoy.
- [ ] **Step 4:** Mismo comando → PASS. Registrar archivos nuevos en `FILES` (i18n) y `MIGRATED_FILES` (colores).
- [ ] **Step 5: Commit** `feat(proyectos): el cliente ve sus proyectos sin estados ni datos internos`.

---

### Task 6: «Reparaciones publicadas» real y Portal de Reportes sin estado para el cliente (sección A)

**Files:**
- Create: `src/pages/operations/review/ClientPublishedRepairsPage.jsx`
- Modify: `src/config/appRoutes.jsx` (`ReviewRoute` :27-32), `src/pages/ReportsPortalPage.jsx` (:326)
- Test: `src/pages/operations/review/client-published-repairs.test.jsx` (nuevo), `src/config/legacy-routes.test.jsx` (:121-145, :200-208), `src/pages/reports-portal-language.test.jsx`

**Interfaces:**
- Consumes: `getClientProjectsRepository().listReleasedDamages()` y `.listProjects()` (T5).

- [ ] **Step 1: Pruebas que fallan:**
  - `client-published-repairs.test.jsx`: con 3 daños liberados de 2 proyectos, muestra 2 grupos con el nombre del proyecto como encabezado y sus daños (aerogenerador, pala, ubicación, tipo, fecha); sin daños → «Aún no hay reparaciones publicadas»; no aparecen botones Aprobar/Rechazar ni textos de la maqueta (`repairReview.fixture`).
  - `legacy-routes.test.jsx`: `/operaciones/revision` como cliente monta `ClientPublishedRepairsPage` (no `RepairReviewPage`); como `quality` sigue redirigiendo a `/calidad/reportes/por-revisar`.
  - `reports-portal-language.test.jsx`: como cliente no hay `StatusTag` en las tarjetas; como `planner_palas` sí.
- [ ] **Step 2:** `npx vitest run src/pages/operations/review src/config/legacy-routes.test.jsx src/pages/reports-portal-language.test.jsx` → FAIL.
- [ ] **Step 3: Implementar** (en `ReportsPortalPage`, `{!isClient && <StatusTag …/>}`).
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(cliente): reparaciones publicadas con datos reales y portal sin estados internos`.

---

### Task 7: datos de inspección para Palas y visor LPS (sección B)

**Files:**
- Create: `src/components/inspections/InspectionDataPanel.jsx`, `src/pages/LpsViewerPage.jsx`, `src/lib/lpsData.js`
- Modify: `src/pages/operations/projects/InspectionRows.jsx` (`InspectionMap` :88 pasa al componente nuevo; botón «Ver mapa» también para LPS :188-199), `src/data/repositories/inspectionProjectsRepository.js` (`LPS_TURBINES` :10 añade `coordinates`), `src/pages/ProjectsPage.jsx` (`ProjectCard` :123), `src/pages/DataCapturePage.jsx` (`LpsCard` :158), `src/App.jsx` (ruta junto a `/report-viewer` :296-303)
- Test: `src/lib/lps-data.test.js`, `src/components/inspections/inspection-data-panel.test.jsx`, `src/pages/lps-viewer.test.jsx` (nuevos), `src/pages/operations/projects/inspection-rows.test.jsx`, `src/data/repositories/inspection-projects.test.js`, `src/config/legacy-routes.test.jsx`

**Interfaces:**
- Consumes: `getInspectionTurbines(project, {approvedOnly})`, `useProjectMapData`, `buildMapItems`, `TurbineMapSection` (props en `src/components/maps/TurbineMapSection.jsx:64`), `getProjectById`, `getTurbineByProjectAndName` (`src/pages/shared/data/`).
- Produces:
  - `InspectionDataPanel({ project: {id, type: 'Dron'|'LPS'}, approvedOnly?: boolean })` — mapa de aerogeneradores con su estado; al abrir un aerogenerador: Dron → `/report-viewer/:id/:name`, LPS → `/lps-viewer/:id/:name` (nueva pestaña, `noopener,noreferrer`).
  - `lpsEntries(lpsData: unknown): Array<{ key: string, label: string, value: string }>` — omite claves `ficticio`; etiqueta = clave con `_` → espacio y primera letra mayúscula (`resistencia_ohm` → `Resistencia ohm`); números con `toLocaleString`; objetos/arreglos con `JSON.stringify(v, null, 1)`; `{}`, `null` o no-objeto → `[]`.
  - Ruta `/lps-viewer/:projectId/:turbineName` con `<PermissionGuard>` sin props (igual que `/report-viewer`).

- [ ] **Step 1: Pruebas que fallan:**
  - `lps-data.test.js`: `lpsEntries({resistencia_ohm: 2.3, ficticio: true})` → `[{key:'resistencia_ohm', label:'Resistencia ohm', value:'2.3'}]` (en locale `es`); `lpsEntries({})` → `[]`; `lpsEntries({punto:{a:1}})[0].value` contiene `"a": 1` y no `[object Object]`; `lpsEntries(null)` → `[]`.
  - `lps-viewer.test.jsx`: muestra nombre del proyecto, aerogenerador y una fila por entrada; `lps_data: {}` → «Sin mediciones registradas»; como cliente con turbina no `Aprobado` → mensaje de no disponible (mismo criterio que `useReportData.js:61-65`); `id_image_path` presente → imagen; ausente → «Sin fotos».
  - `inspection-data-panel.test.jsx`: para LPS, abrir un aerogenerador hace `window.open('/lps-viewer/<id>/WTG-01', …)`; para Dron, `/report-viewer/…`.
  - `inspection-rows.test.jsx`: las filas LPS también tienen «Ver mapa».
  - `inspection-projects.test.js`: el select LPS incluye `coordinates`.
  - `legacy-routes.test.jsx`: `/lps-viewer/p/WTG-01` existe y se monta con sesión de `planner_palas` y de cliente.
  - `ProjectsPage` y `DataCapturePage`: cada tarjeta tiene botón «Ver datos» que abre un diálogo con `InspectionDataPanel` del proyecto (prueba en `src/pages/inspection-pages-data.test.jsx`, nuevo).
- [ ] **Step 2:** `npx vitest run src/lib/lps-data.test.js src/components/inspections src/pages/lps-viewer.test.jsx src/pages/inspection-pages-data.test.jsx src/pages/operations/projects/inspection-rows.test.jsx src/data/repositories/inspection-projects.test.js src/config/legacy-routes.test.jsx` → FAIL.
- [ ] **Step 3: Implementar.** `InspectionMap` se mueve tal cual a `InspectionDataPanel` (InspectionRows lo importa); `canOpenReport` también para turbinas LPS con estado `done` (`lpsTurbineDone`).
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(inspecciones): datos de inspección para Palas y visor LPS`.

---

### Task 8: Comercial aprueba y rechaza de verdad (sección C)

**Files:**
- Modify: `src/data/repositories/projectsRepository.js` (`listProjects` filtro `awaitingCommercial` :192, `updateProject` :404, nuevo método), `src/pages/panel/sections/CommercialQueueSection.jsx`, `src/components/templates/ReviewQueueTemplate.jsx` (:10), `src/components/ui/AttentionQueue.jsx` (:42-43), `src/pages/operations/projects/ProjectWizardPage.jsx` (`EditProjectWizard` :215)
- Test: `src/data/repositories/projects.test.js`, `src/pages/panel/my-panel.test.jsx` (:200-257), `src/components/templates/templates.test.jsx`, `src/pages/operations/projects/project-wizard.test.jsx`

**Interfaces:**
- Consumes: RPC de T2.
- Produces:
  - `decideCommercialApproval(id: string, approve: boolean, reason?: string): Promise<void>` en `projectsRepository` → `supabase.rpc('decide_commercial_approval', { p_project, p_approve, p_reason })`; lanza `Error(rpc.error.message)`.
  - `listProjects({ awaitingCommercial: true })` añade `.or('return_reason.is.null,return_reason.eq.')`.
  - `getProjectDraft(id)` devuelve además `returnReason` y `workflowState`; `updateProject` añade `return_reason: null` al update cuando el proyecto leído tiene `workflow_state === 'EN_PLANEACION'` y `return_reason` no vacío.
  - `ReviewQueueTemplate` prop `queueWidth?: 'normal' | 'wide'` (`wide` → `lg:grid-cols-[minmax(0,520px)_minmax(0,1fr)]`); `AttentionQueue` prop `wrap?: boolean` (sin `truncate`).

- [ ] **Step 1: Pruebas que fallan:**
  - `projects.test.js`: `decideCommercialApproval('id', false, 'Falta firma')` llama al RPC con `{p_project:'id', p_approve:false, p_reason:'Falta firma'}`; error del RPC → rechaza con su mensaje; el filtro de la cola incluye la condición de `return_reason`; `updateProject` de un proyecto `EN_PLANEACION` con motivo escribe `return_reason: null`, y uno `APROBADO` no escribe la clave.
  - `my-panel.test.jsx` (reemplaza :230-236 y :250): Aprobar llama `decideCommercialApproval(id, true)`, muestra toast «Proyecto aprobado» y el proyecto sale de la cola; Rechazar con motivo llama `(id, false, motivo)` y muestra «Proyecto devuelto a planeación»; error → toast con el mensaje y el proyecto sigue en la cola; mientras se guarda, los botones están deshabilitados (doble clic = una llamada); el título del proyecto largo se ve completo (sin clase `truncate`) y el código aparece como dato secundario.
  - `project-wizard.test.jsx` modo edición: con `returnReason: 'Falta firma'` se ve «Devuelto por comercial: Falta firma».
  - `templates.test.jsx`: `queueWidth="wide"` aplica la clase de 520px.
- [ ] **Step 2:** `npx vitest run src/data/repositories/projects.test.js src/pages/panel/my-panel.test.jsx src/components/templates/templates.test.jsx src/pages/operations/projects/project-wizard.test.jsx` → FAIL.
- [ ] **Step 3: Implementar**; quitar `notDeveloped` de `CommercialQueueSection`.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(comercial): aprobar y rechazar guardan; el rechazo vuelve a planeación con motivo`.

---

### Task 9: gestor documental — evidencia por confirmar y fuera «Pendientes de carga» (sección D)

**Files:**
- Create: `src/data/repositories/accessRepository.js`, `src/pages/panel/sections/DocEvidenceSection.jsx`
- Modify: `src/config/navigation.js` (:47), `src/config/appRoutes.jsx` (:56), `src/lib/permissions/catalog.js` (:47), `src/pages/panel/sectionRegistry.jsx` (:17), `src/pages/panel/sections/PlaceholderSections.jsx` (`doc_evidence` :16)
- Test: `src/data/repositories/access.test.js`, `src/pages/panel/sections/doc-evidence.test.jsx` (nuevos), `src/config/appRoutes.test.jsx` (:17), `src/lib/permissions/catalog.test.js` (:35), `src/config/navigation.test.js` (:133), `src/pages/panel/my-panel.test.jsx` (:93-106)

**Interfaces:**
- Produces: `getAccessRepository()` → `{ listPending(): Promise<AccessRow[]>, setStatus({ projectId, collaboratorId, status, note }): Promise<void> }`.
  - `AccessRow = { projectId, projectCode, projectName, collaboratorId, fullName, status: 'PENDIENTE_DOCUMENTOS'|'ENVIADO_CLIENTE'|'RECHAZADO', note, dueOn: string|null, fit: boolean|null }`.
  - `listPending`: `project_technicians` activos con `access_status` NULL o distinto de `LIBERADO`, de proyectos `programado`/`en_ejecucion` (embebido `project:projects_backoffice(code,name,status)`, `collaborator:collaborators(full_name)`); NULL se devuelve como `'PENDIENTE_DOCUMENTOS'`. `fit` = todos los requisitos `met` del colaborador en `rpc('technician_access_fitness', {p_project})` (una llamada por proyecto; sin requisitos → `true`; error → `null`).
  - `setStatus`: update de `access_status` (y `access_status_note` si viene) por `(project_id, collaborator_id)`; 0 filas o error → `Error('No se pudo cambiar el estatus de acceso')`.
- Transiciones (las mismas que permite el trigger): Pendiente/Rechazado → «Enviar al cliente»; Enviado al cliente → «Liberar» y «Rechazar» (nota obligatoria con `RejectReasonDialog`).

- [ ] **Step 1: Pruebas que fallan:**
  - `access.test.js`: mapeo de filas, NULL → `PENDIENTE_DOCUMENTOS`, `fit` false si algún requisito tiene `met:false`, una llamada RPC por proyecto, `setStatus` con 0 filas lanza.
  - `doc-evidence.test.jsx`: agrupa por proyecto; muestra nombre, estatus, «Apto»/«No apto»/«—»; `dueOn` en 2 días o vencido se marca (texto «Vence pronto» / «Vencido»); botones según estatus como arriba; «Rechazar» exige nota; tras una acción la fila se recarga; lista vacía → «Sin técnicos pendientes de acceso».
  - `appRoutes.test.jsx`: `/documentacion/pendientes` ya no está en `SPEC_PATHS` ni en las rutas; `catalog.test.js`: sin `docpend`; `navigation.test.js`: ni gestor_doc ni hr_admin tienen «Pendientes de carga».
  - `my-panel.test.jsx`: gestor_doc ve «Evidencia documental por confirmar» con datos (no el placeholder).
- [ ] **Step 2:** `npx vitest run src/data/repositories/access.test.js src/pages/panel src/config src/lib/permissions` → FAIL.
- [ ] **Step 3: Implementar**; quitar la clave `«Pendientes de carga»` de `literals.en.json` solo si ya no se usa.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(documentación): evidencia por confirmar con estatus de acceso real; se retira Pendientes de carga`.

---

### Task 10: HSE y auxiliar de seguridad — pendientes de recabar (sección E)

**Files:**
- Create: `src/data/repositories/hseRepository.js`, `src/pages/panel/sections/HsePendingSection.jsx`
- Modify: `src/pages/panel/panelSections.js` (`PANEL_BY_ROLE` :25-41: `hse_aux` = misma entrada que `hse`), `src/pages/panel/sectionRegistry.jsx` (:19)
- Test: `src/data/repositories/hse.test.js`, `src/pages/panel/sections/hse-pending.test.jsx` (nuevos), `src/pages/panel/panelSections.test.js` (:7, :35-46), `src/pages/panel/my-panel.test.jsx`

**Interfaces:**
- Consumes: `hse_pending_month` (T3).
- Produces: `getHseRepository()` → `{ listPendingMonth(): Promise<HsePendingProject[]> }`; `HsePendingProject = { projectId, projectCode, projectName, total, items: Array<{ templateCode, kind, reportDate: string|null, teamName, turbineName: string|null }> }`, ordenado por `total` desc.

- [ ] **Step 1: Pruebas que fallan:**
  - `hse.test.js`: agrupa filas del RPC por proyecto, cuenta `total`, ordena desc; RPC sin filas → `[]`; error → lanza.
  - `hse-pending.test.jsx`: un bloque por proyecto con su total; cada faltante con formato, fecha (`shortDate`) o «Mensual», equipo y torre; vacío → «Sin pendientes este mes»; error → mensaje y botón Reintentar.
  - `panelSections.test.js`: `hse_aux` sale de `SIN_PANEL` y tiene los mismos ids que `hse`.
  - `my-panel.test.jsx`: hse y hse_aux ven «Pendientes de recabar del mes» con datos.
- [ ] **Step 2:** `npx vitest run src/data/repositories/hse.test.js src/pages/panel` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(hse): pendientes de recabar del mes en Mi panel de HSE y auxiliar`.

---

### Task 11: almacén — control semanal (sección F)

**Files:**
- Create: `src/data/repositories/warehouseRepository.js`, `src/pages/panel/sections/WarehouseWeekSection.jsx`, `src/lib/isoWeek.js`
- Modify: `src/pages/panel/panelSections.js` (`almacen: { attention: [], follow: ['warehouse_week'] }`, `SECTION_IDS`), `src/pages/panel/sectionRegistry.jsx`
- Test: `src/lib/iso-week.test.js`, `src/data/repositories/warehouse.test.js`, `src/pages/panel/sections/warehouse-week.test.jsx` (nuevos), `src/pages/panel/panelSections.test.js`

**Interfaces:**
- Produces:
  - `isoWeekStart(date: Date): string` (lunes `YYYY-MM-DD`, hora local), `shiftWeek(weekStart: string, delta: number): string`, `isoWeekLabel(weekStart: string): string` (`'Semana 52 · 21–27 dic 2026'`).
  - `getWarehouseRepository()` → `{ listWeek(weekStart: string): Promise<WarehouseProject[]>, listOveruse(weekStart: string): Promise<Array<{ id, body, createdAt }>> }`.
  - `listWeek`: `material_weekly_control` `eq('week_start', weekStart)` + `project_teams(id, name, project_id)` + `projects_backoffice(id, code, name, status)` filtrado a `en_ejecucion`/`pausado` + `materials(id, name, code, unit)`; resultado `WarehouseProject = { projectId, projectCode, projectName, rows: Array<{ teamName, materialName, unit, received, sent, consumed }> }`.
  - `listOveruse`: `notifications` con `title = 'Consumo mayor al saldo del equipo'` y `created_at` en `[weekStart, weekStart+7)` (el trigger `notify_material_overuse` no tiene otra marca).

- [ ] **Step 1: Pruebas que fallan:**
  - `iso-week.test.js`: `isoWeekStart(new Date(2026,11,27))` → `'2026-12-21'`; `isoWeekStart(new Date(2027,0,3))` → `'2026-12-28'`; `shiftWeek('2026-12-21', -1)` → `'2026-12-14'`; `isoWeekLabel('2026-12-21')` empieza con `'Semana 52'`.
  - `warehouse.test.js`: la consulta usa `week_start`; agrupa por proyecto; descarta proyectos no activos; `listOveruse` filtra por el título exacto y el rango.
  - `warehouse-week.test.jsx`: semana actual por defecto; botones semana anterior/siguiente recargan con la semana nueva; tabla material/recibido/enviado/consumido por proyecto; avisos de sobreconsumo listados arriba; sin filas → «Sin movimientos esta semana» con el selector visible.
  - `panelSections.test.js`: `almacen` sale de `SIN_PANEL` con `follow: ['warehouse_week']`.
- [ ] **Step 2:** `npx vitest run src/lib/iso-week.test.js src/data/repositories/warehouse.test.js src/pages/panel` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(almacén): control semanal de material por proyecto en Mi panel`.

---

### Task 12: panel neutro para roles sin panel (sección G)

**Files:**
- Create: `src/pages/panel/sections/NeutralPanel.jsx`
- Modify: `src/pages/panel/MyPanelPage.jsx` (:47-54)
- Test: `src/pages/panel/my-panel.test.jsx` (:141-144)

- [ ] **Step 1: Pruebas que fallan:** rol `direccion` (y rol nulo) ve «Sin pendientes para tu rol» dentro de `DashboardTemplate` con el título «Mi panel» y no se monta `DashboardPage`; `ti_dev` conserva la pestaña «Mapa de proyectos»; `client` conserva su mapa (`config.map`).
- [ ] **Step 2:** `npx vitest run src/pages/panel/my-panel.test.jsx` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(panel): roles sin panel propio ven un panel neutro`.

---

### Task 13: técnicos y equipos al editar un proyecto (sección H)

**Files:**
- Modify: `src/data/repositories/projectsRepository.js` (`DRAFT_SELECT` :36, `getProjectDraft` :375, `syncTechnicians` :103, nuevo `listProjectTeams`), `src/pages/operations/projects/ProjectWizardSteps.jsx` (`TeamStep` :165-219), `src/pages/operations/projects/projectWizardLogic.js` (`projectFields`)
- Test: `src/data/repositories/projects.test.js` (`updateProject` :472-585), `src/pages/operations/projects/project-wizard.test.jsx` (modo edición :303)

**Interfaces:**
- Produces:
  - Draft con `technicianTeams: Record<collaboratorId, teamId|null>` (de `project_technicians.team_id` de los activos); `projectFields` lo pasa sin cambios.
  - `listProjectTeams(projectId: string): Promise<Array<{ id, name }>>` (`project_teams` activos, orden `sort_order`).
  - `syncTechnicians(projectId, wanted, teams = {})`: nuevos → insert con `team_id: teams[id] ?? null` y `start_date: todayLocal()`; reactivados → `{is_active:true, end_date:null, team_id}`; activos cuyo equipo cambió → update de `team_id`; quitados → `{is_active:false, end_date: todayLocal()}` (sin cambio).

- [ ] **Step 1: Pruebas que fallan:**
  - `projects.test.js`: insert de técnico nuevo lleva `start_date` de hoy y su `team_id`; cambiar de equipo a un activo produce un update solo de `team_id`; proyecto `en_ejecucion` se guarda (no se bloquea); `finalizado` sigue rechazando (:547).
  - `project-wizard.test.jsx` (modo edición, proyecto con 2 equipos): cada técnico seleccionado muestra un selector de equipo con «Sin equipo», «Equipo demo», …; cambiarlo y guardar manda `technicianTeams` con el nuevo id; proyecto sin equipos → no aparece el selector; en creación no aparece.
- [ ] **Step 2:** `npx vitest run src/data/repositories/projects.test.js src/pages/operations/projects/project-wizard.test.jsx` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(proyectos): al editar se cambian técnicos y su equipo, también en ejecución`.

---

### Task 14: datos de prueba de la etapa 1b

**Files:**
- Create: `docker/local-db/seed_ficticio_etapa1b.sql`

**Interfaces:**
- Consumes: datos de `seed_ficticio_base_limpia.sql` y secciones 1, 3 y 4 de `seed_ficticio_portal.sql` (proyectos `f0f00000-…`, equipos `d0d00000-…-0001/0002`, técnicos ficticios `00000000-…-00a1/a2`, inspección LPS `e0e00000-…-0003`).

- [ ] **Step 1: Escribir el seed** (encabezado como los otros; idempotente con `ON CONFLICT DO NOTHING` y `WHERE NOT EXISTS`; como postgres; `ASSERT` final de cada bloque):
  1. HSE: en `PE-0001-26`, `daily_reports` + un segmento `TRABAJO` con `turbine_id` en los 3 días laborables anteriores a hoy dentro del mes; entregar `PLATICA` y `PT` (`coverage 'DIARIO'`) solo del primero. Si hoy es día 1–3 del mes, usar los días que haya (puede quedar vacío; el ASSERT lo tolera).
  2. Acceso: en `PE-0001-26` y `PE-0002-26`, técnicos ficticios con `access_status` NULL, `ENVIADO_CLIENTE` (con `access_requested_at`) y `RECHAZADO` (con nota); `client_docs_due_on` = hoy+2 en uno y hoy−1 en otro.
  3. Almacén: una `asignacion` al equipo `d0d00000-…-0001` con 2 materiales del catálogo en la semana actual (`recorded_by` = usuario de `almacen@vindgroup.test`, receptor = técnico activo del equipo).
  4. Cliente: en `PE-0001-26`, dos `repair_damages` (uno `finalizado` + `repair_damage_signoffs (signer_role 'calidad', legacy_signer_id 'seed')`, otro `en_proceso`) sobre un aerogenerador de DOLORES.
- [ ] **Step 2:** Correrlo dos veces → sin errores y mismos conteos (idempotente).
- [ ] **Step 3:** Añadir a `docs/ENTREGA.md` §3 el orden completo de seeds en base limpia: `seed_ficticio_base_limpia.sql` → `seed_ficticio_portal.sql` secciones 1, 3, 4 → `seed_ficticio_etapa1b.sql`.
- [ ] **Step 4: Commit** `chore(db): seed ficticio para los paneles de la etapa 1b`.

---

### Task 15: verificación final

- [ ] **Step 1:** `npx vitest run` → todo en verde (anotar conteo vs Task 0); `npm run lint` → 0 errores; `npx vite build` → sin errores.
- [ ] **Step 2:** Pruebas de base aplicadas 76–80 → sin errores nuevos (anotar las fallas conocidas por datos borrados el 21-dic).
- [ ] **Step 3:** App con `dev-norm` (puerto 5175) y cuentas `<rol>@vindgroup.test` / `local-dev`, comprobar en el navegador: client (Mis proyectos sin estados, detalle, Reparaciones publicadas con el daño liberado, Portal sin estado), planner_palas (Ver mapa en LPS y visor LPS), comercial (aprobar `PE-0005-26`), planner (aviso en la campana tras un rechazo), gestor_doc, hse, hse_aux, almacen, direccion (panel neutro), edición de `PE-0001-26` cambiando un técnico de equipo. Capturas de cada uno.
- [ ] **Step 4:** Actualizar `docs/ENTREGA.md` §5 (etapa 1b hecha) y §6 (quitar las decisiones ya resueltas el 22-dic). Commit `docs: entrega con la etapa 1b`.
