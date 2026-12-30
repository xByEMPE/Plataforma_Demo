# Reportes diarios del planner — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El planner ve qué equipos deben reportes diarios y puede consultar cualquier reporte diario desde Mi panel, la
pestaña del proyecto y Operaciones › Reportes, leyendo de la base y usable en un teléfono de 360 px.

**Architecture:** Una función pura calcula los pendientes («equipo × día laborable esperado» menos los reportes
cerrados). Un repositorio nuevo lee `daily_reports` y sus vistas `*_effective` con la RLS existente (sin migraciones). Tres
superficies comparten los mismos componentes de tarjeta, lista y detalle.

**Tech Stack:** React 18 + Vite, JSX (este repo no usa TypeScript), Tailwind con tokens, supabase-js, Vitest + React
Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-planner-reportes-diarios-design.md` — léelo antes de empezar.

## Global Constraints

- Rama `planner`. **Commits locales; no hacer `git push`.** No tocar pantallas de otros roles.
- **Sin cambios de esquema, RLS ni RPC.** Solo lectura. Las horas se leen de `daily_report_segments_effective` y
  `daily_report_time_totals_effective`, nunca de las tablas crudas.
- Todo texto visible pasa por `tx()` (`@/i18n/tx`); el componente llama `useTranslation()`. Las pruebas de i18n del repo
  fallan si falta una traducción: agrega las claves como lo hace `HsePendingSection`.
- Colores solo por tokens (`text-ink`, `border-line-subtle`, …). Cada archivo `.jsx` nuevo entra a `MIGRATED_FILES` en
  `src/test/no-raw-colors.test.js`.
- Móvil primero: una columna de tarjetas; **ningún `<table>` por debajo de `md`**; sin desplazamiento horizontal a
  360 px; áreas táctiles ≥ 44 px (`min-h-11`); máximo dos filtros visibles; el estado nunca se comunica solo con color.
- Estados de carga, vacío y error con `PageState`, `Skeleton`, `EmptyState` (patrón de
  `src/pages/panel/sections/ProjectsProgressSection.jsx`).
- Patrón de repositorio y de sus pruebas: `src/data/repositories/hseRepository.js` y `hse.test.js` (mock de
  `@/lib/supabase` con `vi.hoisted`).
- Hook del repo: no usar `grep -r`, `find` ni `cat` de archivos completos en la terminal; usar lecturas acotadas.
- Verificación final: `npm run lint && npm run test -- --run && npm run build`.

## Review Focus

1. **Proyecto en otra zona horaria cerca de medianoche:** «hoy» se calcula en la `time_zone` del proyecto; a las 23:30 de
   Sonora el día en curso no debe salir como «Falta». (Prueba en Tarea 1.)
2. **Proyecto con `work_weekdays` nulo o vacío:** se usa lunes a viernes (`DEFAULT_WEEKDAYS`), no «todos» ni «ninguno».
   (Tarea 1.)
3. **Más de 25 proyectos activos en la línea:** los pendientes recorren todas las páginas, no solo la primera. (Tarea 2.)
4. **Reporte sin totales o sin fotos** (abierto, o recién sincronizado): la lista muestra «—» en horas y el detalle abre
   sin fallar, con «Sin fotos». (Tareas 2 y 4.)
5. **`reportId` que no existe, no es UUID o es de otro proyecto:** el detalle muestra «No encontramos este reporte» con
   enlace de regreso, no una pantalla en blanco. (Tarea 5.)

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `src/data/repositories/dailyPending.js` (nuevo) | Función pura `computePending` y `todayIn`. Sin Supabase. |
| `src/data/repositories/dailyReportsRepository.js` (nuevo) | Consultas: lista, detalle y pendientes. |
| `src/data/repositories/projectsRepository.js` (modificar) | `listActiveFieldProjects({ line })`. |
| `src/components/dailyReports/dailyReportLabels.js` (nuevo) | Etiquetas de estado, concepto, hito, rol; formato de fecha corta y horas. |
| `src/components/dailyReports/PendingProjectCard.jsx` (nuevo) | Tarjeta de un proyecto con sus equipos y días pendientes. |
| `src/components/dailyReports/DailyReportList.jsx` (nuevo) | Lista de reportes agrupada por fecha. |
| `src/components/dailyReports/DailyReportDetail.jsx` (nuevo) | Detalle de solo lectura de un reporte. |
| `src/pages/panel/sections/PlannerDailySection.jsx` (nuevo) | Sección de Mi panel. |
| `src/pages/operations/projects/ProjectDailyReportsTab.jsx` (nuevo) | Pestaña del proyecto (lista o detalle). |
| `src/pages/operations/reports/DailyReportsPage.jsx` (reescribir) | Operaciones › Reportes. |

---

### Task 1: Cálculo de pendientes (función pura)

**Files:**
- Create: `src/data/repositories/dailyPending.js`
- Test: `src/data/repositories/daily-pending.test.js`

**Interfaces:**
- Produces:
  - `todayIn(timeZone: string, now: Date): string` → `'YYYY-MM-DD'` en esa zona (zona inválida o vacía →
    `DEFAULT_TIME_ZONE` de `./projectWorkday`).
  - `PENDING_WINDOW_DAYS = 7`.
  - `computePending({ projects, teams, reports, holidays, now }): PendingProject[]`
    - `projects: { id, code, name, parkName, startDate, endDate, workWeekdays: number[]|null, timeZone: string|null }[]`
    - `teams: { id, projectId, name, mobilizedOn: string|null, demobilizedOn: string|null }[]` (ya solo activos, en orden)
    - `reports: { projectId, teamId, date, status: 'OPEN'|'CLOSED'|'INCOMPLETE' }[]`
    - `holidays: { projectId, date }[]`
    - `PendingProject = { projectId, code, name, parkName, total: number, teams: { teamId, teamName, days: { date, kind: 'FALTA'|'ABIERTO'|'INCOMPLETO' }[] }[] }`
    - Orden: proyectos por `total` descendente y luego `code`; equipos en el orden de entrada; días ascendentes.
      Equipos y proyectos sin pendientes no aparecen.

- [ ] **Step 1: Escribir las pruebas que fallan.** `now = new Date('2026-12-30T18:00:00Z')` (miércoles 30-dic), proyecto
  base `{ id: 'p1', code: 'PE-0012-26', startDate: '2026-12-01', endDate: '2027-01-31', workWeekdays: [1,2,3,4,5], timeZone: 'America/Mexico_City' }`,
  equipo `{ id: 't1', projectId: 'p1', name: 'Cuadrilla A', mobilizedOn: null, demobilizedOn: null }`. Casos, uno por `it`:
  - sin reportes → días `FALTA` exactamente `['2026-12-23','2026-12-24','2026-12-25','2026-12-28','2026-12-29']`
    (ventana 23–29; 26 y 27 son fin de semana; el 30, hoy, no está).
  - `CLOSED` el 29 → el 29 desaparece; `OPEN` el 28 → `{ date: '2026-12-28', kind: 'ABIERTO' }`; `INCOMPLETE` el 24 →
    `INCOMPLETO`.
  - todos cerrados → `[]`.
  - `holidays: [{ projectId: 'p1', date: '2026-12-25' }]` → el 25 no aparece.
  - `startDate: '2026-12-28'` → solo 28 y 29. `endDate: '2026-12-24'` → solo 23 y 24.
  - equipo con `mobilizedOn: '2026-12-29'` → solo el 29; con `demobilizedOn: '2026-12-23'` → solo el 23.
  - `workWeekdays: null` y `workWeekdays: []` → igual que lunes a viernes; `[6,7]` → solo 26 y 27.
  - reporte `OPEN` en sábado 26 con `workWeekdays` lun–vie → no aparece (día no esperado).
  - zona horaria: `now = new Date('2026-12-30T05:30:00Z')` con `timeZone: 'America/Hermosillo'` (allá es 29-dic 22:30) →
    el 29 **no** aparece y la ventana es 22–28; `todayIn('America/Hermosillo', now) === '2026-12-29'`;
    `todayIn('', now)` y `todayIn('No/Existe', now)` usan `America/Mexico_City` → `'2026-12-29'`.
  - dos proyectos: el de más pendientes va primero; empate → por `code`.
  - `total` = suma de días de todos sus equipos.

- [ ] **Step 2:** `npm run test -- --run src/data/repositories/daily-pending.test.js` → FALLA (módulo no existe).

- [ ] **Step 3: Implementar.** Fechas como cadenas `YYYY-MM-DD` y aritmética en UTC (`Date.UTC`), nunca `new Date(str)`
  local. `todayIn` con `Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })`
  dentro de `try/catch`. Día de la semana ISO: `((getUTCDay() + 6) % 7) + 1`.

- [ ] **Step 4:** misma orden → PASA.

- [ ] **Step 5: Commit** — `feat(operaciones): cálculo de reportes diarios pendientes por equipo y día laborable`.

---

### Task 2: Repositorio de reportes diarios

**Files:**
- Modify: `src/data/repositories/projectsRepository.js` (método nuevo; reutiliza `lineCondition`, `palasServiceIds`,
  `GROUP_STATUSES.activos`, `unwrap`)
- Modify: `src/data/repositories/projects.test.js` (pruebas del método nuevo; el archivo ya tiene cambios sin commit del
  usuario: **no los reviertas**, solo agrega)
- Create: `src/data/repositories/dailyReportsRepository.js`
- Test: `src/data/repositories/daily-reports.test.js`

**Interfaces:**
- Consumes: `computePending`, `PENDING_WINDOW_DAYS`, `todayIn` (Tarea 1).
- Produces:
  - `getProjectsRepository().listActiveFieldProjects({ line?: 'Palas'|'Mantenimiento', projectId?: string })` →
    `{ id, code, name, parkName, startDate, endDate, workWeekdays, timeZone }[]`: proyectos con estado del grupo `activos`
    y `field_app` no nulo, filtrados por línea; **todas las páginas** (tramos de 200 con `.range` hasta que un tramo
    venga incompleto). Con `projectId` (UUID válido) añade `.eq('id', projectId)`.
  - `getDailyReportsRepository()` con:
    - `listReports({ projectId?, projectIds?, from, to })` → `ReportRow[]`, fecha descendente y luego nombre de equipo.
      `ReportRow = { id, projectId, projectCode, projectName, teamId, teamName, date, status, technicianCount, isNonWorkingDay, totalMinutes: number|null }`.
      `totalMinutes` sale de `daily_report_time_totals_effective.total_minutes` (segunda consulta `.in('report_id', ids)`;
      sin fila → `null`). `projectId` que no es UUID → `[]`.
    - `getReport(id)` → `null` si no es UUID o no existe; si no
      `{ report: ReportRow & { closedOffline, openedAt, closedAt }, totals: { travel, work, standby, overtime, total }|null, crew: { name, position, dayRole, isLeader }[], milestones: { seq, milestone, occurredAt, turbineName, standbyReason, photoUrl }[], photos: { id, url, capturedAt, comment }[] }`.
      Minutos de `daily_report_time_totals_effective` (revisa sus columnas en
      `supabase/proposals/hrs_01_ajustes_de_horas.sql` líneas 234–262). Fotos: `photos` con `report_id = id`,
      `context = 'DAILY_REPORT'`, `is_active = true`; URL con
      `supabase.storage.from('field-photos').createSignedUrls(paths, 3600)`; si firmar falla, `photos: []` (no rompe el
      detalle). Nombre del aerogenerador: revisa la columna de nombre de `wind_turbines` en `docs/bd/esquema_avances_norm.sql`.
    - `listPending({ line, projectId?, now = new Date() })` → `PendingProject[]`: `listActiveFieldProjects`; si no hay
      proyectos → `[]` sin más consultas; equipos activos de esos proyectos (`project_teams`: `id, project_id, name,
      mobilized_on, demobilized_on`, orden `sort_order`, `created_at`); `project_non_working_days` de esos proyectos;
      reportes desde `hoy − 8 días` (margen por zonas horarias) hasta hoy; delega en `computePending`.

- [ ] **Step 1: Pruebas que fallan** (mock encadenable de `supabase.from(...)` como en las pruebas de repositorio
  existentes):
  - `listActiveFieldProjects`: pide `field_app` no nulo y estados activos; con 200 filas en el primer tramo pide un
    segundo tramo y concatena (201 resultados con 200 + 1).
  - `listReports`: mapea a `ReportRow`; un reporte sin fila de totales → `totalMinutes: null`; `projectId: 'x'` → `[]` sin
    consultar.
  - `getReport('no-uuid')` → `null` sin consultar; reporte inexistente → `null`; `createSignedUrls` que devuelve error →
    `photos: []` y el resto intacto.
  - `listPending`: sin proyectos → `[]` y `from` no se llama para `daily_reports`; con un proyecto, un equipo y ningún
    reporte, y `now = new Date('2026-12-30T18:00:00Z')` → `total: 5`.
  - error de la base en cualquier consulta → la promesa rechaza con `Error` y su mensaje.

- [ ] **Step 2:** `npm run test -- --run src/data/repositories/daily-reports.test.js src/data/repositories/projects.test.js`
  → FALLAN las nuevas.
- [ ] **Step 3: Implementar** ambos repositorios según las interfaces.
- [ ] **Step 4:** misma orden → PASA.
- [ ] **Step 5: Commit** — `feat(operaciones): repositorio de reportes diarios (lista, detalle y pendientes)`. Usa
  `git add` solo de los archivos de esta tarea; en `projects.test.js` irán también los cambios previos del usuario: avísalo
  en el reporte de la tarea.

---

### Task 3: Tarjeta de pendientes y sección de Mi panel

**Files:**
- Create: `src/components/dailyReports/dailyReportLabels.js`, `src/components/dailyReports/PendingProjectCard.jsx`,
  `src/pages/panel/sections/PlannerDailySection.jsx`
- Modify: `src/pages/panel/sectionRegistry.jsx` (`planner_daily: PlannerDailySection`),
  `src/pages/panel/sections/PlaceholderSections.jsx` (quitar `planner_daily` de `PLACEHOLDER_TEXTS`),
  `src/test/no-raw-colors.test.js`, y las pruebas existentes que esperen el placeholder de `planner_daily`
  (`src/pages/panel/my-panel.test.jsx`)
- Test: `src/pages/panel/sections/planner-daily.test.jsx`

**Interfaces:**
- Consumes: `getDailyReportsRepository().listPending({ line })`.
- Produces:
  - `dailyReportLabels.js`: `STATUS_LABEL = { OPEN: 'Abierto', CLOSED: 'Cerrado', INCOMPLETE: 'Incompleto' }`,
    `PENDING_LABEL = { FALTA: 'Falta', ABIERTO: 'Abierto', INCOMPLETO: 'Incompleto' }`, `ROLE_LABEL`, `MILESTONE_LABEL`,
    `STANDBY_LABEL = { CLIMA: 'Clima', CLIENTE: 'Cliente', MATERIAL: 'Material', OTRO: 'Otro' }` (copia `ROLE_LABEL` y
    `MILESTONE_LABEL` del `DailyReportsPage.jsx` actual), `shortDay(date: string): string` → `'lun 28'` (día de la semana
    abreviado en español + día del mes, calculado en UTC), `hours(min: number|null): string` → `'9.6 h'` o `'—'`.
  - `<PendingProjectCard project={PendingProject} />`: `<section aria-label="{code} · {name}">` cuyo contenido es un
    `Link` a `/operaciones/proyectos/{projectId}/diarios`; nombre, código en `font-mono`, y por equipo una línea por
    tipo en el orden Falta, Abierto, Incompleto: `«Falta: lun 28, mar 29»`. Pie: «Ver reportes».
  - `<PlannerDailySection roleKey line />` (mismas props que `ProjectsProgressSection`): título
    «Reportes diarios pendientes»; hasta **8** tarjetas; si hay más, enlace «Ver los {{n}} proyectos con pendientes» a
    `/operaciones/reportes`; vacío: «Todo al día. No hay reportes diarios pendientes.»

- [ ] **Step 1: Pruebas que fallan** (mock del repositorio como en `hse-pending.test.jsx`, dentro de `MemoryRouter`):
  - con dos proyectos: encabezado «Reportes diarios pendientes», una región por proyecto, y dentro de la primera el texto
    `Falta: lun 28, mar 29` y `Incompleto: mar 29` para `days` 28/29 `FALTA` (Cuadrilla A) y 29 `INCOMPLETO` (Cuadrilla B).
  - el enlace de la tarjeta apunta a `/operaciones/proyectos/p1/diarios`.
  - se llama `listPending` con `{ line: 'Palas' }` cuando `line="Palas"`.
  - `[]` → «Todo al día. No hay reportes diarios pendientes.»
  - 9 proyectos → 8 regiones y el enlace «Ver los 9 proyectos con pendientes» a `/operaciones/reportes`.
  - rechazo → mensaje de error y botón de reintento que vuelve a llamar.
  - `shortDay('2026-12-28') === 'lun 28'`; `hours(576) === '9.6 h'`; `hours(null) === '—'`.
- [ ] **Step 2:** `npm run test -- --run src/pages/panel` → FALLAN las nuevas.
- [ ] **Step 3: Implementar**; actualizar el registro y las pruebas del panel que mencionaban el placeholder.
- [ ] **Step 4:** `npm run test -- --run src/pages/panel src/test src/i18n` → PASA.
- [ ] **Step 5: Commit** — `feat(panel): reportes diarios pendientes del planner con datos de la base`.

---

### Task 4: Lista y detalle de reportes (componentes compartidos)

**Files:**
- Create: `src/components/dailyReports/DailyReportList.jsx`, `src/components/dailyReports/DailyReportDetail.jsx`
- Modify: `src/test/no-raw-colors.test.js`
- Test: `src/components/dailyReports/daily-reports-ui.test.jsx`

**Interfaces:**
- Consumes: `ReportRow`, la forma de `getReport` (Tarea 2) y `dailyReportLabels.js` (Tarea 3).
- Produces:
  - `<DailyReportList rows={ReportRow[]} showProject={boolean} hrefFor={(row) => string} />`: grupos por fecha
    (`<h4>` con `shortDay` + mes), y por reporte un `Link` (`min-h-11`, bloque completo) con equipo, etiqueta de estado
    (texto + token de color), «{{n}} técnicos» y `hours(totalMinutes)`; con `showProject`, además código y nombre del
    proyecto. Sin `<table>`.
  - `<DailyReportDetail data={ReturnType<getReport>} backTo={string} />`: enlace «Volver a los reportes» a `backTo`; en
    este orden: encabezado (fecha, equipo, estado, «Cerrado sin conexión» si `closedOffline`); «Horas por concepto»
    como lista de definiciones Traslado / Trabajo / Standby / Horas extra / Total; «Cuadrilla»; «Línea del día» (hora
    `HH:mm`, hito, aerogenerador, motivo de standby); «Fotos» en cuadrícula `grid-cols-2 sm:grid-cols-3`, cada miniatura
    un enlace que abre la foto en pestaña nueva (`target="_blank" rel="noopener noreferrer"`), `alt` con la hora.

- [ ] **Step 1: Pruebas que fallan:**
  - lista: dos fechas → dos encabezados, la más reciente primero; cada fila es un enlace con el `href` de `hrefFor`;
    `totalMinutes: null` muestra `—`; `showProject` muestra el código; `document.querySelector('table')` es `null`.
  - detalle: las cinco secciones aparecen en el orden indicado (compara posiciones de sus encabezados);
    `totals: null` → «Sin horas registradas»; `photos: []` → «Sin fotos»; `crew: []` → «Sin cuadrilla registrada»;
    `closedOffline: true` → «Cerrado sin conexión»; el enlace de regreso apunta a `backTo`.
- [ ] **Step 2:** `npm run test -- --run src/components/dailyReports` → FALLA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `npm run test -- --run src/components/dailyReports src/test src/i18n` → PASA.
- [ ] **Step 5: Commit** — `feat(operaciones): lista y detalle de reportes diarios para teléfono`.

---

### Task 5: Pestaña «Reportes diarios» del proyecto

**Files:**
- Create: `src/pages/operations/projects/ProjectDailyReportsTab.jsx`
- Modify: `src/pages/operations/projects/ProjectDetailPage.jsx` (montar la pestaña cuando `active === 'diarios'`; leer
  `reportId` de `useParams`; `ProjectPendingTab` solo para las demás), `src/pages/operations/projects/ProjectDetailParts.jsx`
  (quitar `diarios` de `PENDING`; el valor por omisión pasa a `PENDING.semanal`), `src/config/appRoutes.jsx` (ruta nueva),
  `src/config/appRoutes.test.jsx`, `src/test/no-raw-colors.test.js`
- Test: `src/pages/operations/projects/project-daily-reports.test.jsx`

**Interfaces:**
- Consumes: `listReports`, `listPending`, `getReport`; `DailyReportList`, `DailyReportDetail`, `shortDay`.
- Produces:
  - Ruta `route('/operaciones/proyectos/:id/diarios/:reportId', SECTION_PERMISSIONS.proyectos, 'Reporte diario', 'Horas, cuadrilla, hitos y fotos de un reporte diario.', page(() => import('@/pages/operations/projects/ProjectDetailPage'), { tab: 'diarios' }))`,
    declarada **antes** de `/:id/:tab`. Revisa cómo `ProjectDetailPage` recibe `tab` hoy y haz que la prop gane sobre el
    parámetro de la URL.
  - `<ProjectDailyReportsTab project reportId />`:
    - sin `usePermissions().can('field_reports:read')` → `EmptyState` «No tienes permiso para ver los reportes diarios.»
      y no consulta.
    - sin `reportId`: aviso de pendientes del proyecto (`listPending({ line: project.line, projectId: project.id })`):
      «Faltan {{n}} reportes: lun 28, mar 29» (singular «Falta 1 reporte: …»; nada si 0; un fallo de esta consulta no
      rompe la lista); lista de los **últimos 14 días** (`listReports({ projectId, from, to })`) con `DailyReportList` y
      `hrefFor = (r) => /operaciones/proyectos/{project.id}/diarios/{r.id}`; botón «Ver días anteriores» que agrega 14
      días más; vacío: «Este proyecto aún no tiene reportes diarios.»
    - con `reportId`: `getReport(reportId)`; `null` o `report.projectId !== project.id` → «No encontramos este reporte.»
      con enlace a `/operaciones/proyectos/{project.id}/diarios`; si no, `DailyReportDetail` con ese mismo `backTo`.

- [ ] **Step 1: Pruebas que fallan:** lista con filas y sus enlaces; aviso «Faltan 2 reportes: lun 28, mar 29»; el aviso
  no aparece si `listPending` rechaza y la lista sí; «Ver días anteriores» vuelve a llamar `listReports` con `from` 14
  días antes; vacío; sin permiso no se llama al repositorio; `reportId` de otro proyecto y `getReport → null` muestran
  «No encontramos este reporte.»; `reportId` válido muestra el detalle. En `appRoutes.test.jsx`: la ruta nueva existe,
  pide `SECTION_PERMISSIONS.proyectos` y está antes de `/:id/:tab`.
- [ ] **Step 2:** `npm run test -- --run src/pages/operations/projects src/config` → FALLAN las nuevas.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** misma orden más `src/test src/i18n` → PASA (incluidas las pruebas existentes del detalle del proyecto).
- [ ] **Step 5: Commit** — `feat(operaciones): pestaña de reportes diarios del proyecto con detalle por reporte`.

---

### Task 6: Operaciones › Reportes sobre la base

**Files:**
- Rewrite: `src/pages/operations/reports/DailyReportsPage.jsx` (conserva la exportación `weekStart`)
- Modify/replace: la prueba existente de esa página (búscala por `DailyReportsPage` con la herramienta de búsqueda),
  `src/test/no-raw-colors.test.js`
- Delete: `src/data/fixtures/dailyReports.fixture.js` **solo si** ninguna otra importación lo usa.

**Interfaces:**
- Consumes: `listReports({ projectIds, from, to })`, `listPending({ line, projectId })`, `listActiveFieldProjects`,
  `PendingProjectCard`, `DailyReportList`, `SearchableSelect` (`src/components/ui/SearchableSelect.jsx`),
  `PANEL_BY_ROLE[effectiveRoleKey]?.line` (`src/pages/panel/panelSections.js`; rol sin línea → sin filtro de línea).
- Produces: la página con, en este orden: `PageHeader`; filtros **Proyecto** (`SearchableSelect`, primera opción
  «Todos los proyectos») y **Semana** (botones «Semana anterior» / «Semana siguiente» con el rango «28 dic – 3 ene» en
  medio; «siguiente» deshabilitado en la semana actual); bloque «Pendientes» (todas las tarjetas, sin tope, filtradas por
  el proyecto elegido; no depende de la semana; vacío: «Todo al día.»); bloque «Reportes de la semana» con
  `DailyReportList showProject` y `hrefFor` hacia `/operaciones/proyectos/{projectId}/diarios/{id}` (vacío: «No hay
  reportes en esta semana.»); al final «Reporte semanal» con `InDevelopment compact`.

- [ ] **Step 1: Pruebas que fallan:** carga inicial llama `listReports` con lunes a domingo de la semana de hoy (inyecta
  la fecha como hacen las pruebas de `MyPanelPage` con `useToday`, o con `vi.setSystemTime`); «Semana anterior» resta 7
  días; elegir un proyecto vuelve a llamar con ese proyecto y filtra las tarjetas de pendientes; los dos vacíos; error
  con reintento; solo hay dos controles de filtro; `document.querySelector('table')` es `null`.
- [ ] **Step 2:** `npm run test -- --run src/pages/operations/reports` → FALLA.
- [ ] **Step 3: Implementar**; borrar el fixture si quedó sin uso.
- [ ] **Step 4:** `npm run lint && npm run test -- --run && npm run build` → todo PASA, sin advertencias nuevas.
- [ ] **Step 5: Commit** — `feat(operaciones): Reportes diarios conectado a la base, con pendientes y filtro por semana`.

---

### Task 7: Verificación en el navegador (360 px y escritorio)

**Files:** ninguno nuevo, salvo correcciones que salgan de la revisión.

- [ ] **Step 1:** Levantar la app con la herramienta de vista previa (`.claude/launch.json`; créalo si no existe con el
  comando `npm run dev`), entrar con una cuenta de planner de las semillas locales del proyecto.
- [ ] **Step 2:** Si la base local no tiene reportes diarios, sembrar en **local** (nunca en la nube) un proyecto activo
  con app de campo, dos equipos y reportes `CLOSED`, `OPEN`, `INCOMPLETE` y un día faltante. Deja el SQL de la semilla en
  `supabase/seeds/` siguiendo el nombre de los archivos que ya existan ahí; si esa carpeta no existe, pregunta dónde va.
- [ ] **Step 3:** A 360 × 800 revisar Mi panel, `/operaciones/proyectos/:id/diarios`, un detalle de reporte y
  `/operaciones/reportes`: `document.documentElement.scrollWidth <= window.innerWidth` en las cuatro, sin texto encimado,
  enlaces de al menos 44 px de alto. Repetir en escritorio. Revisar la consola sin errores.
- [ ] **Step 4:** Capturas de las cuatro pantallas a 360 px para el reporte final.
- [ ] **Step 5:** Si hubo correcciones, repetir `npm run lint && npm run test -- --run && npm run build` y commit
  `fix(operaciones): ajustes de los reportes diarios en teléfono`.
