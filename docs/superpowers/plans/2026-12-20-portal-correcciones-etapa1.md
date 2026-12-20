# Portal: correcciones etapa 1 — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada rol ve solo sus secciones, Progreso General se integra en Proyectos (avance por proyecto, inspecciones viejas con mapa), se puede editar un proyecto, el planner muestra coordenadas del parque y el catálogo de parques abre en lista completa.

**Architecture:** El menú y las rutas se deciden por permisos que entrega la base (`my_permissions()`); los permisos que solo esconden secciones son de un módulo nuevo `menu` (`menu:projects`, …) para no tocar los permisos que también usa la RLS. El front lee la tabla nueva `projects_backoffice` y, para inspecciones con dron/LPS, la tabla vieja `projects` por un repositorio aparte. Todo SQL va a una propuesta aplicada solo en Docker (`avances-norm-db`).

**Tech Stack:** React 18 + Vite, React Router v6, Vitest + React Testing Library (jsdom), Supabase JS, PostgreSQL (propuestas SQL + pruebas `DO $$ … ASSERT`).

**Spec:** `docs/superpowers/specs/2026-12-19-portal-correcciones-etapa1-design.md` (aprobado 2026-12-20).

**Contexto de código:** hechos con archivo:línea en `C:\Users\airsc\AppData\Local\Temp\claude\s\574803220005\scratchpad\recon-etapa1.md` (el controlador lo pasa a quien lo necesite).

## Global Constraints

- Textos en español dentro de `tx('…')`; cada literal nuevo lleva su entrada en `src/i18n/literals.en.json` y el archivo nuevo con `tx()` se agrega a `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`.
- Colores solo con tokens (`text-ink`, `text-ink-muted`, `bg-surface-card`, `border-line-subtle`, `text-brand`…); `src/test/no-raw-colors.test.js` debe seguir en verde.
- Ocultar del menú exige el mismo permiso en la ruta (anti-objetivo del spec: nada de "menú oculto, ruta abierta").
- No quitar `projects:read`, `inspections:write`, `repair_reviews:read_published` ni permisos `catalogs:*` a ningún rol. El único permiso de datos que se quita: `repairs:capture` a `quality`.
- SQL: solo `supabase/proposals/` + `docker/local-db/tests/`, aplicado en `avances-norm-db`. Nunca a producción.
- Commits por ruta (`git commit -- <rutas>`), mensaje en español, terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Verificación por tarea: `npx vitest run <archivos de la tarea>`; al final de cada tarea `npm run lint` y `npx vitest run` completos.
- Shell: un hook bloquea `grep -r`, `find` recursivo, la palabra `cat` y heredocs; usar las herramientas Grep/Glob/Read.

### Permisos de menú (fuente única: `docker/local-db/modelo/permisos_menu.mjs`, Task 1)

| Permiso | Roles |
|---|---|
| `menu:projects` | ti_lead, ti_dev, direccion, planner_palas, planner_mtto, supervisor, coord_palas, comercial, gestor_doc, hr_admin, client |
| `menu:reports_portal` | ti_lead, ti_dev, direccion, planner_palas, planner_mtto, supervisor, coord_palas, comercial, client |
| `menu:wtg_generator` | ti_lead, ti_dev, planner_palas |
| `menu:catalogs` | ti_lead, ti_dev, planner_palas, planner_mtto, coord_palas, quality, almacen |
| `menu:my_repair_reports` | repairer, auxiliar |
| quitar | `quality` → `repairs:capture` |

## Review Focus

1. **"Ver como rol"**: el menú, el aterrizaje de `direccion` y la ocultación de Mi panel usan el rol efectivo (`effectiveRoleKey`), no el real; un TI viendo como Dirección no ve Mi panel. → prueba en Task 1.
2. **Enlaces viejos a `/progress`** (el Dashboard navega ahí con `state.selectedProject`; marcadores) → llegan a Proyectos, nunca a página en blanco ni 403. → prueba en Task 1.
3. **Proyecto sin daños / mantenimiento / total 0** → "Sin avance registrado", nunca "0%", "NaN%" ni barra vacía engañosa. → prueba en Task 6.
4. **Editar un proyecto concluido por URL directa** (`/operaciones/proyectos/:id/editar`) → aviso de solo lectura, sin botón Guardar, `updateProject` rechaza. → prueba en Task 5.
5. **Cliente con enlace directo a otra pestaña** (`/operaciones/proyectos/:id/diarios`) → ve solo Información y nunca nombres de técnicos ni del equipo; la base tampoco se los entrega. → pruebas en Task 6 (front) y Task 8 (RLS).

---

### Task 0 (controlador): preparar la rama

- [ ] **Step 1:** En `C:\Users\airsc\Documents\AVANCES` (rama `feat/operaciones-proyectos`), revisar `git diff src/config/appRoutes.jsx src/i18n/` y correr `npx vitest run src/pages/operations src/i18n src/config`. Si pasa, commitear por ruta las maquetas que dejó la sesión lateral: `src/config/appRoutes.jsx src/i18n/frontend-por-rol-i18n.test.js src/i18n/literals.en.json src/pages/operations/reports src/pages/operations/review src/data/fixtures` ("feat(portal): maquetas de Reportes diarios/semanales y Revisión de reparaciones"). No tocar los `.md` borrados ni los no rastreados.
- [ ] **Step 2:** Crear worktree `.worktrees/portal-etapa1`, rama `feat/portal-etapa1` desde ese commit; `npm ci` ahí; `npx vitest run` en verde como base.

---

### Task 1: Menú y rutas por permisos de menú

**Files:**
- Create: `docker/local-db/modelo/permisos_menu.mjs`
- Modify: `src/lib/permissions/catalog.js`, `src/config/navigation.js`, `src/components/layout/SideNav.jsx`, `src/App.jsx`, `src/config/appRoutes.jsx`
- Test: `src/config/navigation.test.js`, `src/config/appRoutes.test.jsx`, `src/components/layout/sidenav-registries.test.jsx`

**Interfaces:**
- Produces:
  - `MENU_GRANTS: Readonly<Record<string, string[]>>` (permiso → roles, tabla de Global Constraints), `MENU_REVOKES: Readonly<Record<string, string[]>>` (`{ quality: ['repairs:capture'] }`), `menuPermissionsFor(roleKey: string): string[]` = `permissionsFor(roleKey)` − revocados + permisos de menú del rol. En `permisos_menu.mjs`.
  - `SECTION_PERMISSIONS` cambia: `proyectos: 'menu:projects'`, `wtg: 'menu:wtg_generator'`, `campo: 'menu:my_repair_reports'`, `calrep: 'repair_reviews:approve'`, `revision: 'repair_reviews:read_published'`, `docveh: 'documents:read'`, nuevo `reportsPortal: 'menu:reports_portal'`, nuevo `catalogos: 'menu:catalogs'`.
  - En `navigation.js`: `homePathFor(roleKey: string|null): string` (`'direccion'` → `'/operaciones/proyectos'`; resto `'/'`) y `showsMyPanel(roleKey: string|null): boolean` (`false` solo para `'direccion'`).

- [ ] **Step 1: Pruebas que fallan** en `src/config/navigation.test.js` (nuevo `describe('menú por rol (etapa 1)')`, con `menuPermissionsFor` y `getVisibleHubs`; helper `ids(role)` = ids de ítems visibles con `registryIds` de todos los registros):

```js
it.each([
  ['supervisor', { has: ['proyectos', 'reports-portal'], not: ['wtg', 'progress'], noHub: ['cat'] }],
  ['quality', { has: ['calrep', 'calkpi'], not: ['proyectos', 'reports-portal', 'progress', 'campo', 'revision'] }],
  ['hse', { onlyHubs: ['hse'] }],
  ['hse_aux', { onlyHubs: ['hse'] }],
  ['coord_palas', { has: ['proyectos', 'calrep'], not: ['wtg', 'campo', 'revision', 'calkpi'] }],
  ['direccion', { has: ['proyectos', 'reports-portal'] }],
  ['hr_admin', { has: ['proyectos'], not: ['reports-portal'] }],
  ['gestor_doc', { has: ['proyectos'], not: ['reports-portal'] }],
  ['almacen', { not: ['proyectos', 'reports-portal', 'progress'] }],
  ['repairer', { has: ['campo'], not: ['proyectos', 'progress', 'revision', 'reports-portal'] }],
  ['auxiliar', { has: ['campo'], not: ['proyectos', 'progress'] }],
  ['client', { has: ['proyectos', 'reports-portal', 'revision'], not: ['insp', 'capture'] }],
])('%s ve su menú', (role, rule) => { /* aserciones según la regla */ });
it('ningún rol ve Progreso General', () => ROLE_KEYS.forEach((r) => expect(ids(r)).not.toContain('progress')));
it('el ítem campo siempre se llama «Mis informes de reparación»', …);
it('el ítem revision solo lo ve el cliente y se llama «Reparaciones publicadas»', …);
it('homePathFor y showsMyPanel', () => {
  expect(homePathFor('direccion')).toBe('/operaciones/proyectos');
  expect(homePathFor('supervisor')).toBe('/');
  expect(showsMyPanel('direccion')).toBe(false);
  expect(showsMyPanel(null)).toBe(true);
});
```

En `sidenav-registries.test.jsx`: `it('con rol efectivo direccion no pinta «Mi panel»')` y `it('supervisor no ve el hub Catálogos aunque tenga catalogs:*:read')`.
En `appRoutes.test.jsx`: rutas `/operaciones/proyectos` y `/:id` piden `'menu:projects'`; `/operaciones/proyectos/nuevo` sigue `'projects:write'`; `/calidad/reportes` pide `'repair_reviews:approve'`; `/campo/reparaciones` pide `'menu:my_repair_reports'`. Prueba de `App`/router (en el archivo de rutas que ya monta `App`, o nuevo `src/config/legacy-routes.test.jsx`): `/progress` (también con `state.selectedProject`) redirige a `/operaciones/proyectos`; `/reports-portal` sin `menu:reports_portal` → ForbiddenPage; `/wtg-generator` pide `menu:wtg_generator`; `/centro-admin/pe` sin `menu:catalogs` → ForbiddenPage, `/centro-admin/rh` no cambia; `/` con rol efectivo `direccion` → `/operaciones/proyectos`.

- [ ] **Step 2:** `npx vitest run src/config src/components/layout` → FAIL (`menuPermissionsFor` no existe).
- [ ] **Step 3:** Implementar. `navigation.js`: quitar ítem `progress`; `reports-portal` pasa a `section: 'reportsPortal'` (sin `allSessions`); `revision` añade `clientOnly: true` (nuevo flag en `itemVisible`: oculto si `roleKey !== 'client'`); `campo` con `label: 'Mis informes de reparación'` y sin `labelByRole`; `docveh` sin `labelByRole.hse`; `catalogItems` devuelve `[]` si `!can(permissions, SECTION_PERMISSIONS.catalogos)`. Si `allSessions` queda sin usos, quitarlo. `SideNav`: Mi panel solo si `showsMyPanel(effectiveRoleKey)`. `App.jsx`: `/progress` → `<Navigate to="/operaciones/proyectos" replace />`; `/reports-portal` `permission={SECTION_PERMISSIONS.reportsPortal}`; `/wtg-generator` `permission={SECTION_PERMISSIONS.wtg}`; `AdminRegistryRoute`: si `registryId !== 'rh'` y no `can('menu:catalogs')` → `<ForbiddenPage/>`; ruta `/`: si `homePathFor(effectiveRoleKey) !== '/'` → `<Navigate to=… replace/>`. `appRoutes.jsx`: permisos según Interfaces. No borrar todavía `GeneralProgressPage.jsx` (Task 7 reutiliza su lógica).
- [ ] **Step 4:** `npx vitest run src/config src/components/layout` → PASS; luego `npm run lint && npx vitest run` → PASS.
- [ ] **Step 5:** Commit "feat(portal): menú y rutas por permisos de menú (etapa 1)".

---

### Task 2: "Reportes de reparación" unificada en Calidad

**Files:**
- Create: `src/pages/quality/RepairReportsPage.jsx`, `src/pages/quality/repair-reports.test.jsx`
- Modify: `src/config/appRoutes.jsx` (`/calidad/reportes` y `/calidad/reportes/:tab` → `RepairReportsPage`, lazy), `src/App.jsx` o `appRoutes.jsx` (`/operaciones/revision` para personal → `<Navigate to="/calidad/reportes/por-revisar" replace/>`; el cliente sigue en `RepairReviewPage` de solo lectura)

**Interfaces:**
- Consumes: `RepairReviewPage` (`src/pages/operations/review/RepairReviewPage.jsx`, prop opcional `canReview`), `DetailTemplate`/tabs ya usados en `ProjectDetailPage`, `TreeBrowserTemplate`/`EmptyState`.
- Produces: `RepairReportsPage` con pestañas `por-revisar` (por defecto) y `archivo`; URL `/calidad/reportes/:tab`.

- [ ] **Step 1: Pruebas que fallan** (`repair-reports.test.jsx`):
  - `abre en «Por revisar» y muestra la cola` → pestaña seleccionada "Por revisar"; aparece contenido de `RepairReviewPage` (título de la cola de la maqueta).
  - `«Archivo» muestra el árbol vacío` → al pulsar "Archivo" la URL es `/calidad/reportes/archivo` y se ve "Cliente → Año → Mes → aerogenerador" con el aviso "Aún no hay informes aprobados".
  - `pestaña desconocida cae en «Por revisar»` (`/calidad/reportes/xyz`).
  - En la prueba de rutas: personal en `/operaciones/revision` → `/calidad/reportes/por-revisar`; cliente → `RepairReviewPage` sin botones Aprobar/Rechazar.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar `RepairReportsPage()`; título de página "Reportes de reparación". Agregar el archivo a `FILES` del test i18n y sus literales a `literals.en.json`.
- [ ] **Step 4:** Pruebas de la tarea + `npm run lint && npx vitest run` → PASS.
- [ ] **Step 5:** Commit "feat(calidad): Reportes de reparación unifica revisión y archivo".

---

### Task 3: Catálogo de parques en lista por defecto

**Files:**
- Modify: `src/pages/WindFarmsPage.jsx` (≈ líneas 361, 457-467, 550-610), `src/components/windFarms/WindFarmsMap.jsx` (≈82-85)
- Test: `src/pages/wind-farms-page.test.jsx`

- [ ] **Step 1: Pruebas que fallan:**
  - `abre en «Lista» con todos los parques` → con un mock de 2 parques (uno con lat/lon, otro sin) ambos aparecen; la pestaña "Lista" tiene `aria-selected="true"`.
  - `el parque sin coordenadas lo dice en su renglón` → la tarjeta del parque sin lat/lon contiene "Sin coordenadas"; la del otro no.
  - `«Ubicación geográfica» muestra el mapa` → al pulsarla se monta `WindFarmsMap` (mock) con solo los parques con coordenadas.
  - `no hay contadores de coordenadas` → no existe texto que coincida con `/parques (con|sin) coordenadas/` ni `/en mapa/`.
  - `la búsqueda filtra la lista completa`.
  - Ajustar `cardOf`/mocks existentes que suponían que la lista solo mostraba parques sin coordenadas.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar: `role="tablist"` con pestañas "Lista" y "Ubicación geográfica" (reemplaza el toggle `aria-pressed`); `visibleFarms = filterFarms(farms, search, ['name'])`; quitar el párrafo contador y el estado vacío "Todos los parques tienen ubicación…"; `WindFarmCard` muestra "Sin coordenadas" (token de texto atenuado) cuando falta lat o lon.
- [ ] **Step 4:** Pruebas + lint + suite → PASS.
- [ ] **Step 5:** Commit "feat(parques): lista completa por defecto y pestaña de ubicación geográfica".

---

### Task 4: Coordenadas del parque en el planner

**Files:**
- Modify: `src/data/repositories/projectsRepository.js` (`listParks` ≈224), `src/pages/operations/projects/ProjectWizardSteps.jsx` (`LocationStep` ≈79-84), `src/pages/operations/projects/ProjectWizardPage.jsx`
- Test: `src/pages/operations/projects/project-wizard.test.jsx`, `src/data/repositories/projects.test.js`

**Interfaces:**
- Produces: cada parque de `listParks()` trae además `lat: number|null`, `lon: number|null`.

- [ ] **Step 1: Pruebas que fallan:**
  - repo: `listParks` selecciona `lat, lon` y los devuelve (`{ …, lat: 19.43, lon: -99.13 }`).
  - wizard: `al elegir el parque muestra ciudad, estado y coordenadas` → "Coordenadas" con `19.43000, -99.13000` (5 decimales) y la ubicación "Ciudad, Estado".
  - `parque sin coordenadas` → "Sin coordenadas en el catálogo".
  - `al elegir el parque se llena el número de WTG` → `draft.turbines` toma `park.turbineCount` si estaba vacío; si el usuario ya escribió un número, no se pisa.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. Sin columnas nuevas en el proyecto: las coordenadas viven en el parque. No subir `WIZARD_VERSION` (la forma del borrador no cambia).
- [ ] **Step 4:** Pruebas + lint + suite → PASS.
- [ ] **Step 5:** Commit "feat(planner): el asistente muestra coordenadas del parque y llena los WTG".

---

### Task 5: Editar proyecto

**Files:**
- Modify: `src/data/repositories/projectsRepository.js`, `src/data/repositories/projectLifecycle.js` (si hace falta exportar el grupo concluido), `src/pages/operations/projects/ProjectWizardPage.jsx`, `src/pages/operations/projects/ProjectDetailPage.jsx`, `src/config/appRoutes.jsx`
- Test: `src/data/repositories/projects.test.js`, `src/pages/operations/projects/project-wizard.test.jsx`, `src/pages/operations/projects/project-detail.test.jsx`

**Interfaces:**
- Consumes: `getProject(id)` (DETAIL_SELECT), `createProject(draft)` (mismo shape de draft).
- Produces:
  - `isProjectLocked(status: string): boolean` — `true` para `'finalizado'`, `'cancelado'`, `'rechazado'`.
  - `repo.updateProject(id: string, draft: { clientId, windFarmId, serviceId, supervisorId, plannerId, coordinatorId, startDate, endDate, turbines: number, technicianIds: string[], name }): Promise<void>` — actualiza solo `name, client_id, wind_farm_id, service_id, supervisor_id, planner_id, coordinator_id, start_date, end_date, turbines_planned`; nunca `code, status, workflow_state, commercial_approved_at, planning_approved_at`. Técnicos: quitados → `is_active=false`; nuevos → insert; reactivados → `is_active=true`. Lanza `Error('Proyecto concluido: no se puede editar')` si el proyecto está bloqueado.
  - `repo.getProjectDraft(id: string): Promise<WizardDraft & { status: string }>` — proyecto como borrador del asistente (`parkId`, `serviceId`, fechas, `turbines`, responsables, `technicianIds` activos).
  - Ruta `/operaciones/proyectos/:id/editar`, permiso `'projects:write'`, `ProjectWizardPage` con `mode="edit"`.

- [ ] **Step 1: Pruebas que fallan:**
  - repo: `updateProject no toca aprobaciones ni código` → el payload de `update` no tiene `code`, `status`, `workflow_state`, `commercial_approved_at`, `planning_approved_at`.
  - repo: `updateProject desactiva técnicos quitados e inserta los nuevos` (antes `[a,b]`, después `[b,c]` → `a` `is_active=false`, `c` insertado, `b` intacto).
  - repo: `updateProject rechaza un proyecto finalizado` → rechaza con el mensaje y no llama `update`.
  - wizard: `modo edición llega lleno y guarda con updateProject` → campos con los valores del proyecto, botón "Guardar cambios", tras guardar navega a `/operaciones/proyectos/:id`; no llama `createProject` ni `nextProjectCode`.
  - wizard: `proyecto concluido por URL directa` → aviso "Este proyecto está concluido y no se puede editar." y sin botón "Guardar cambios".
  - detalle: `botón Editar` visible con `projects:write` y proyecto no concluido; oculto sin permiso o con proyecto concluido.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. El autoguardado en edición usa la clave `project-wizard-edit:${id}` (no mezcla con el de alta). La bitácora la escribe el trigger existente `audit_capture_row_changes`; no hace falta código.
- [ ] **Step 4:** Pruebas + lint + suite → PASS.
- [ ] **Step 5:** Commit "feat(proyectos): editar un proyecto sin perder aprobaciones".

---

### Task 6: Avance en Proyectos y vista del cliente

**Files:**
- Create: `src/pages/operations/projects/useProjectsProgress.js`, `src/pages/operations/projects/ProgressCell.jsx`
- Modify: `src/pages/operations/projects/ProjectGroup.jsx`, `src/pages/operations/projects/ProjectDetailPage.jsx`, `src/pages/operations/projects/ProjectDetailParts.jsx`, `src/pages/operations/projects/ProjectsListPage.jsx`
- Test: `src/pages/operations/projects/projects-list.test.jsx`, `src/pages/operations/projects/project-detail.test.jsx`

**Interfaces:**
- Consumes: `repo.getProjectProgress(ids: string[]) → Promise<Record<string, {done, total, unit, pct}|null>>`.
- Produces: `useProjectsProgress(ids: string[]) → { progress: Record<string, …|null>, loading: boolean }`; `ProgressCell({ value: {done,total,unit,pct}|null, loading })`.

- [ ] **Step 1: Pruebas que fallan:**
  - `cada proyecto muestra su avance` → fila con `{done:3,total:4,pct:75}` muestra "75%" y "3 de 4"; columna "Avance".
  - `sin avance` → con `null`, con `{done:0,total:0,pct:null}` y para un proyecto de mantenimiento: "Sin avance registrado"; nunca "0%" ni "NaN".
  - `una sola llamada por grupo` → `getProjectProgress` se llama una vez con los ids de la página.
  - cliente (`isClient`): la lista no muestra el botón "Nuevo proyecto" ni la columna de técnicos; el detalle en `/operaciones/proyectos/:id/diarios` muestra solo la pestaña "Información" y ningún nombre de técnico, supervisor, planner ni coordinador.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. Barra de avance con tokens; `role="progressbar"` con `aria-valuenow`.
- [ ] **Step 4:** Pruebas + lint + suite → PASS.
- [ ] **Step 5:** Commit "feat(proyectos): avance por proyecto en la lista y vista del cliente".

---

### Task 7: Inspecciones de la plataforma anterior en Proyectos; retiro de Progreso General

**Files:**
- Create: `src/data/repositories/inspectionProjectsRepository.js`, `src/lib/inspectionProgress.js`, `src/pages/operations/projects/InspectionRows.jsx`, `src/lib/inspection-progress.test.js`, `src/pages/operations/projects/inspection-rows.test.jsx`
- Modify: `src/pages/operations/projects/ProjectGroup.jsx` (pinta también las filas de inspección del grupo)
- Delete: `src/pages/GeneralProgressPage.jsx` (y su entrada en `MIGRATED_FILES` de `no-raw-colors.test.js` y en `src/i18n/new-modules-i18n.test.js`; su import en `App.jsx`)

**Interfaces:**
- Consumes: tabla vieja `projects` vía `fetchFilteredProjects` (`src/utils/projectFiltering.js`), `turbines`, rpc `get_project_progress`, `useProjectMapData`, `buildMapItems`, `TurbineMapSection` (ver recon §9).
- Produces:
  - `inspectionTurbineDone(row: {completed_sections:number}, status: string): boolean` — `completed_sections >= 12` o `status === 'Aprobado'`.
  - `inspectionProgress({ turbines, progressRows, turbineCount }): { done, total, pct } | null` — `total = max(turbineCount, turbines.length)`; `null` si `total === 0`. LPS: completada si `status` ∈ {Completado, Aprobado} o `lps_data` no vacío.
  - `legacyGroup(status: string|null): 'activos'|'planeados'|'concluidos'` — `/complet|finaliz|cerrad|conclu/i` → concluidos; `/planea|program|pendiente/i` → planeados; resto (incl. null) → activos.
  - `listInspectionProjects(): Promise<Array<{ id, kind: 'inspeccion', type: 'LPS'|'Dron', name, clientName, parkName, wtg, status, group, createdYear }>>`.
  - `getInspectionProgress(project): Promise<{done,total,pct}|null>` (para el cliente cuenta solo turbinas `Aprobado`, como hacía Progreso General).

- [ ] **Step 1: Pruebas que fallan:**
  - `inspection-progress.test.js`: 12 secciones → hecha; 11 → no; `Aprobado` con 0 → hecha; `turbineCount 10`, 3 hechas → `{done:3,total:10,pct:30}`; sin turbinas ni conteo → `null`; LPS con `lps_data` → hecha; `legacyGroup('Completado')==='concluidos'`, `legacyGroup(null)==='activos'`, `legacyGroup('Planeado')==='planeados'`.
  - `inspection-rows.test.jsx`: las inspecciones aparecen en su grupo con etiqueta "Inspección · Dron" / "Inspección · LPS", avance y sin enlace al detalle; respetan búsqueda, línea (solo Todas/Palas) y año; "Ver mapa" (solo Dron) despliega `TurbineMapSection`; abrir un reporte llama `window.open('/report-viewer/<id>/<turbina codificada>', '_blank', 'noopener,noreferrer')`; con línea Mantenimiento no aparecen.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar; el avance de cada fila de inspección se pide al mostrarse (no bloquea la lista). Luego borrar `GeneralProgressPage.jsx` y sus referencias.
- [ ] **Step 4:** Pruebas + `npm run lint && npx vitest run && npm run build` → PASS.
- [ ] **Step 5:** Commit "feat(proyectos): inspecciones de la plataforma anterior con avance y mapa; se retira Progreso General".

---

### Task 8: Propuesta SQL de permisos de menú y alcance del cliente

**Files:**
- Create: `supabase/proposals/per_10_menus_por_rol.sql`, `docker/local-db/tests/76_per_10_menus_por_rol.sql`

**Interfaces:**
- Consumes: `MENU_GRANTS`, `MENU_REVOKES` de Task 1 (mismas filas); `private.visible_project_ids()` (per_07:57-76), `private.client_contact_id()` (cal_01:135).
- Produces: módulo `menu` en `public.app_modules`; acciones `projects, reports_portal, wtg_generator, catalogs, my_repair_reports` en `public.module_actions`; filas en `public.role_permissions`; borra `('quality','repairs','capture')`; `visible_project_ids()` incluye además los proyectos con `client_id` = empresa del contacto cliente; el cliente no lee `project_technicians` ni los colaboradores del proyecto.

- [ ] **Step 1: Prueba que falla** (`76_…`, `BEGIN; … ROLLBACK;`, estilo de las pruebas 50-75):
  - T1: para cada permiso `menu:*` los roles de `role_permissions` son exactamente los de la tabla de Global Constraints.
  - T2: `quality` no tiene `repairs:capture` y conserva `projects:read` y `repair_reviews:approve`.
  - T3: con un cliente de prueba (contacto activo de la empresa A) `visible_project_ids()` devuelve los proyectos de A y ninguno de B; `project_repair_progress` le da conteos de A.
  - T4: ese cliente obtiene 0 filas de `project_technicians` de los proyectos de A.
  - T5: un `supervisor` sigue viendo lo mismo que antes (sin cambio de alcance).
- [ ] **Step 2:** En seco: `(sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/per_10_menus_por_rol.sql; sed '' docker/local-db/tests/76_per_10_menus_por_rol.sql) | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -` → falla antes de escribir la propuesta.
- [ ] **Step 3:** Escribir la propuesta (`BEGIN; … COMMIT;`, encabezado "SOLO Docker"); `CREATE OR REPLACE` de `visible_project_ids()` conservando todo lo de per_07 y agregando la rama del cliente; ajustar la política SELECT de `project_technicians` (y de las vistas que expongan nombres del equipo) para excluir `private.has_role('client')`.
- [ ] **Step 4:** En seco → todas las aserciones pasan; aplicar (`… -f - < supabase/proposals/per_10_menus_por_rol.sql`) y correr la prueba ya aplicada + las pruebas 50 (per_07) y 19 → verdes. Marcar en el encabezado "APLICADO en avances-norm-db <fecha>".
- [ ] **Step 5:** Commit "feat(db): per_10 permisos de menú por rol y proyectos del cliente (solo Docker)".

Requiere Docker Desktop encendido; si está apagado, el controlador deja esta tarea al final y lo pide al usuario.

---

### Task 9 (controlador): datos de Docker y prueba por rol

- [ ] **Step 1:** `docker exec avances-norm-db psql -U postgres -At -c "select count(*) filter (where lat is not null), count(*) from public.wind_farms"`. Si faltan coordenadas: consultar en solo lectura `name, lat, lon` de los parques con coordenadas en la nube (`tddtfhmkjlpbcqtahcgf`, solo SELECT, nada de escritura), generar `docker/local-db/generated/wind_farms_coords.sql` (ignorado por git) y aplicarlo a Docker. Si la nube tampoco tiene, avisar al usuario.
- [ ] **Step 2:** Portal de Docker en 5175 desde el worktree (`npx vite --mode norm --port 5175`, copiando el `.env` local de modo norm sin commitearlo). Entrar con cada cuenta `<rol>@vindgroup.test` y comprobar la tabla del spec: menú, aterrizaje (Dirección → Proyectos), Calidad unificada, cliente con sus proyectos sin técnicos, lista de parques, planner con coordenadas, edición de un proyecto (y bloqueo de uno concluido), inspecciones con mapa. Captura de pantalla de cada rol distinto.
- [ ] **Step 3:** Revisión final de la rama (superpowers:subagent-driven-development › final review) y cierre con superpowers:finishing-a-development-branch (sin merge ni push sin el sí del usuario).
