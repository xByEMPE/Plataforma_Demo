# Reporte semanal del planner (pantallas) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La planner ve el estado de cada semana de sus proyectos (En curso, Faltan diarios, Lista para firma, Firmada),
qué diarios faltan, las horas por equipo, día y técnico, deja la nota semanal por equipo y puede reabrir una semana
firmada — en la pestaña del proyecto, en Mi panel (lunes) y en Operaciones › Reportes.

**Architecture:** Lógica pura (estado de la semana, faltantes, reparto por técnico) sobre los datos que ya leen
`listDailyReports` y `weekly_report_status`; un repositorio nuevo para semanas, notas y reabrir; pantallas que
reutilizan las piezas del módulo de diarios y la tabla semanal de Operaciones. Sin migraciones.

**Tech Stack:** React 18 + Vite (JSX), Tailwind con tokens, supabase-js, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-planner-reporte-semanal-design.md` — léelo antes de empezar. Este plan
cubre las pantallas; **las descargas en PDF y Excel son un plan aparte** y no se tocan aquí.

## Global Constraints

- Rama `planner`. **Commits locales por ruta; no hacer `git push`.** Puede haber otra sesión con cambios sin commit en
  el mismo árbol: antes de editar un archivo existente, `git status --short -- <archivo>`; si tiene cambios ajenos, parar
  y reportar BLOCKED.
- **Sin cambios de esquema, RLS ni RPC.** Las únicas escrituras: `team_weekly_notes` (insertar/editar) y borrar una fila
  de `weekly_report_signoffs` (reabrir). La base es la autoridad: un rechazo se muestra como error, no se oculta.
- `weekly_report_status` devuelve semanas de todos los proyectos a cualquier interno: **siempre** se filtra por los
  proyectos que se piden.
- Horas con `hoursMinutes` (`src/lib/workHours.js`, «9:36»). Fechas 'YYYY-MM-DD' con aritmética en UTC (`addDays` de
  `src/data/repositories/dailyPending.js`); «hoy» con `todayIn(zona del proyecto, now)`.
- Semana = lunes a domingo. Terminada = `weekEnd <= hoy` (misma regla que la base: `week_start + 6 <= current_date`).
- Todo texto visible pasa por `tx()`; colores solo por tokens; cada `.jsx` nuevo se registra en `MIGRATED_FILES`
  (`src/test/no-raw-colors.test.js`) y en `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`, con sus traducciones.
- Móvil primero: tarjetas apiladas; ningún `<table>` visible por debajo de `md`; sin desplazamiento horizontal a 360 px;
  áreas táctiles ≥ 44 px (`min-h-11`); el estado nunca solo con color.
- Hook del repo: no usar `cat`, `grep -r` ni `find` en la terminal.
- Verificación final de cada tarea de pantalla: `npm run lint && npm run test -- --run && npm run build` (2764 pruebas
  antes de este plan; 0 errores de lint, 273 avisos previos).

## Review Focus

1. **Semana terminada sin ningún diario** (la vista no trae fila): debe salir «Faltan diarios» si tenía días esperados,
   y no listarse si no los tenía. (Tarea 1.)
2. **La base dice «lista» pero falta el reporte de un día laborable:** estado «Faltan diarios», no «Lista para firma».
   (Tarea 1.)
3. **Reabrir rechazado por la base** (cuenta que no es planner, o fila ya borrada por otra persona): mensaje de error y
   la semana se vuelve a leer; nunca se muestra como reabierta sin serlo. (Tareas 2 y 4.)
4. **Nota en semana terminada:** no hay formulario ni para crear; el intento de guardar que la base rechaza muestra el
   error. (Tareas 2 y 4.)
5. **`weekStart` de la URL que no es lunes, no es fecha o es anterior al inicio del proyecto:** «No encontramos esta
   semana» con enlace de regreso. (Tarea 4.)

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `src/data/repositories/dailyPending.js` (modificar) | Extraer `gapsInRange` (faltantes de un rango) y reusarlo en `computePending`. |
| `src/data/repositories/weeklyState.js` (nuevo) | Puro: `weekStateOf`, `weekGaps`, `technicianBreakdown`, `weeksBetween`. |
| `src/data/repositories/weeklyReportsRepository.js` (nuevo) | Semanas, detalle, notas, reabrir, semanas abiertas del panel. |
| `src/components/weeklyReports/weekLabels.js` (nuevo) | Etiquetas de estado y de faltantes; `weekRangeLabel`. |
| `src/components/weeklyReports/WeekStateTag.jsx`, `WeekGaps.jsx`, `WeekHours.jsx`, `TechnicianBreakdown.jsx`, `TeamNoteCard.jsx`, `ReopenWeekButton.jsx`, `WeekRow.jsx` (nuevos) | Piezas de pantalla. |
| `src/pages/operations/projects/ProjectWeeklyTab.jsx` (nuevo) | Pestaña «Reporte semanal»: lista y detalle. |
| `src/pages/panel/sections/PlannerWeeklySection.jsx` (nuevo) | Sección de los lunes. |
| `src/pages/operations/reports/DailyReportsPage.jsx` (modificar) | Bloque «Reporte semanal». |

---

### Task 1: Lógica pura de la semana

**Files:**
- Modify: `src/data/repositories/dailyPending.js`, `src/data/repositories/daily-pending.test.js`
- Create: `src/data/repositories/weeklyState.js`
- Test: `src/data/repositories/weekly-state.test.js`

**Interfaces:**
- Produces (en `dailyPending.js`):
  - `gapsInRange({ project, team, reports, holidays, from, to })` → `{ date, kind: 'FALTA'|'ABIERTO'|'INCOMPLETO' }[]`
    ascendente, con las mismas reglas de hoy (fechas del proyecto y del equipo, día esperado, festivos; un reporte
    OPEN/INCOMPLETE cuenta aunque el día no sea esperado). `reports` son los de ese equipo: `{ date, status }[]`;
    `holidays`: `string[]`. `computePending` pasa a usarla **sin cambiar su resultado** (sus 17+ pruebas siguen verdes).
- Produces (en `weeklyState.js`):
  - `WEEK_STATE = { SIGNED: 'FIRMADA', RUNNING: 'EN_CURSO', MISSING: 'FALTAN_DIARIOS', READY: 'LISTA' }`.
  - `weekGaps({ project, teams, reports, holidays, weekStart })` → `{ teamId, teamName, days: { date, kind }[] }[]`
    (solo equipos con faltantes), `kind` ∈ FALTA, ABIERTO, INCOMPLETO, **SIN_FIRMA** (reporte `CLOSED` con
    `signed === false`). `reports`: `{ teamId, date, status, signed }[]`. Equipos que entran: los activos cuyo rango
    `[mobilizedOn, demobilizedOn]` toca la semana, más cualquier equipo con un reporte en la semana (aunque esté
    inactivo): cada `team` trae `{ id, name, isActive, mobilizedOn, demobilizedOn }`.
  - `weekStateOf({ status, gaps, weekStart, today })` → uno de `WEEK_STATE`, en este orden: `status?.signed` → FIRMADA;
    `addDays(weekStart, 6) > today` → EN_CURSO; `gaps.length > 0 || !status?.readyToSign` → FALTAN_DIARIOS; si no, LISTA.
    Devuelve `null` cuando la semana terminó, no hay `status` (ningún diario) y `gaps` está vacío (no se lista).
  - `technicianBreakdown(reports)` → `{ name, days: string[], minutes: { travel, work, standby, overtime, total } }[]`
    por nombre ascendente; cada `report` trae `{ date, totals|null, crew: { collaboratorId, name }[] }`; a cada persona
    de la cuadrilla de un día se le suman los minutos del reporte de ese día (horas del reporte, no divididas); se agrupa
    por `collaboratorId`; reportes sin `totals` cuentan el día pero no minutos.
  - `weeksBetween(from, to)` → lunes ('YYYY-MM-DD') de cada semana que toca el rango, descendente.

- [ ] **Step 1: Pruebas que fallan.** Proyecto base del plan de diarios (`PE-0012-26`, 2026-12-01 a 2027-01-31, lun–vie,
  `America/Mexico_City`), semana `2026-12-21` (lun) a `2026-12-27`, `today = '2026-12-30'`:
  - `gapsInRange` con `from: '2026-12-21', to: '2026-12-27'` y sin reportes → FALTA 21, 22, 23, 24, 25.
  - `weekGaps`: un equipo con CLOSED+firmado 21–24 y nada el 25 → `[{ …, days: [{ date: '2026-12-25', kind: 'FALTA' }] }]`;
    CLOSED sin firma el 23 → `SIN_FIRMA`; todo cerrado y firmado → `[]`; equipo inactivo con un reporte OPEN el 22 →
    aparece; equipo activo movilizado el 2026-12-28 → no aparece.
  - `weekStateOf`: `signed: true` con faltantes → FIRMADA; semana `2026-12-28` con `today='2026-12-30'` → EN_CURSO;
    `readyToSign: true` con un FALTA → FALTAN_DIARIOS (Review Focus 2); `readyToSign: true` sin faltantes → LISTA;
    `status: null` con faltantes → FALTAN_DIARIOS (Review Focus 1); `status: null` sin faltantes → `null`;
    `weekEnd === today` cuenta como terminada.
  - `technicianBreakdown`: A está 21–23 y B 24–25 (relevo) con 570 min diarios → A `days` de 3 fechas y `total: 1710`,
    B 2 fechas y `total: 1140`; mismo `collaboratorId` con nombre distinto en dos días → una sola fila con el nombre más
    reciente; reporte sin `totals` suma el día y 0 minutos.
  - `weeksBetween('2026-12-09', '2026-12-30')` → `['2026-12-28', '2026-12-21', '2026-12-14', '2026-12-07']`.
- [ ] **Step 2:** `npm run test -- --run src/data/repositories/weekly-state.test.js src/data/repositories/daily-pending.test.js` → fallan las nuevas.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** misma orden → PASA todo.
- [ ] **Step 5: Commit** — `feat(operaciones): estado de la semana, faltantes y reparto por técnico del reporte semanal`.

---

### Task 2: Repositorio del semanal

**Files:**
- Create: `src/data/repositories/weeklyReportsRepository.js`
- Modify: `src/data/repositories/appDailyReportsRepository.js` (solo `WEEK_SELECT`/`toWeek`: agregar `week_end`,
  `daily_reports`, `signed_at` → `weekEnd`, `dailyReports`, `signedAt`; actualizar su prueba `app-daily-reports.test.js`)
- Test: `src/data/repositories/weekly-reports.test.js`

**Interfaces:**
- Consumes: Tarea 1; `getProjectsRepository().listActiveFieldProjects({ line, projectId })` (devuelve también `status`);
  patrón de consultas por tramos de `dailyReportsRepository.js` (`fetchAll`, `chunks`, FKs nombradas
  `daily_reports_project_id_fkey` / `daily_reports_team_id_fkey`).
- Produces `getWeeklyReportsRepository()`:
  - `getWeek(projectId, weekStart, { now } = {})` → `null` si `projectId` no es UUID, `weekStart` no es un lunes válido o
    el proyecto no se puede leer; si no `{ project: { id, code, name, startDate, endDate, timeZone }, weekStart, weekEnd,
    state, status: { signed, signerName, signedAt, readyToSign, dailyReports, openDailies, missingSignatures }|null,
    gaps, teams: { teamId, teamName, days: { date, report: { id, status, totals }|null }[], totals }[] (forma de
    `buildWeeks` de `src/pages/operations/reports/weeklyReports.js`), technicians (de `technicianBreakdown`),
    notes: { teamId, teamName, note, stopsWork, writtenAt, writtenBy: string|null }[] (una entrada por equipo de la
    semana; `note: null` si no hay) }`. Lee: proyecto (`projects_backoffice`: fechas, `work_weekdays`, `time_zone`),
    equipos del proyecto (activos e inactivos), diarios de la semana con totales efectivos, `report_signatures` (solo
    `report_id`) y `daily_report_crew` (`report_id, collaborator_id, name_snapshot`) de esos reportes,
    `project_non_working_days` de la semana, `weekly_report_status` y `team_weekly_notes` de la semana. El nombre de quien
    escribió la nota: `staff_members`/`collaborators` solo si ya hay una relación legible; si no, `null` (no inventar).
  - `listWeeks({ projectId, from, to, now })` → `{ weekStart, weekEnd, state, totalMinutes }[]` descendente, una por
    semana de `weeksBetween(max(from, inicio del proyecto), to)` cuyo `state` no sea `null`.
  - `listWeekStates({ projectIds, weekStart, now })` → `{ projectId, projectCode, projectName, weekStart, state }[]`
    (para Operaciones › Reportes), por código; omite `state === null`.
  - `listOpenWeeks({ line, now, weeks = 8 })` → `{ projectId, code, name, parkName, weeks: { weekStart, weekEnd, state }[] }[]`:
    proyectos de `listActiveFieldProjects({ line })` (en ejecución y pausados), últimas 8 semanas **terminadas** con
    estado FALTAN_DIARIOS o LISTA; proyectos sin ninguna no aparecen; orden por código.
  - `saveTeamNote({ teamId, weekStart, note, stopsWork })` → `upsert` en `team_weekly_notes` por `(team_id, week_start)`
    con `note` recortada; nota vacía → rechaza con `Error('Escribe la nota antes de guardar.')` sin consultar.
  - `reopenWeek(projectId, weekStart)` → `delete` de `weekly_report_signoffs` con `.select()`; si no borró ninguna fila →
    `Error('No se pudo reabrir: la semana ya no está firmada o no tienes permiso.')`.
- [ ] **Step 1: Pruebas que fallan** (mock encadenable de `supabase` como en `daily-reports.test.js`): `getWeek` con
  `weekStart: '2026-12-22'` (martes) → `null` sin consultar; arma `state` FALTAN_DIARIOS con un día sin reporte aunque la
  vista diga `ready_to_sign`; `weekly_report_status` se pide con `.eq('project_id', …)` (nunca sin filtro de proyecto);
  `listOpenWeeks` omite semanas en curso y firmadas y proyectos sin semanas abiertas; `saveTeamNote` hace `upsert` con
  `onConflict: 'team_id,week_start'` y propaga el error de la base; `reopenWeek` con 0 filas borradas rechaza con el
  mensaje indicado (Review Focus 3); nota vacía no consulta.
- [ ] **Step 2:** `npm run test -- --run src/data/repositories` → fallan las nuevas.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** misma orden → PASA.
- [ ] **Step 5: Commit** — `feat(operaciones): repositorio del reporte semanal (semanas, nota por equipo y reabrir)`.

---

### Task 3: Piezas de pantalla del semanal

**Files:**
- Create: `src/components/weeklyReports/weekLabels.js`, `WeekStateTag.jsx`, `WeekGaps.jsx`, `WeekHours.jsx`,
  `TechnicianBreakdown.jsx`, `TeamNoteCard.jsx`, `ReopenWeekButton.jsx`, `WeekRow.jsx`
- Modify: `src/test/no-raw-colors.test.js`, `src/i18n/frontend-por-rol-i18n.test.js`, `src/i18n/literals.en.json`
- Test: `src/components/weeklyReports/weekly-ui.test.jsx`

**Interfaces:**
- Consumes: formas de la Tarea 2; `shortDay` (`dailyReportLabels.js`); `hoursMinutes`; `isoWeekLabel`
  (`src/lib/isoWeek`); `TeamWeek`/tabla de `src/pages/operations/reports/WeeklyView.jsx` (exportar lo que haga falta de
  ese archivo sin cambiar su comportamiento); `AlertDialog` de `src/components/ui/alert-dialog.jsx`.
- Produces:
  - `weekLabels.js`: `WEEK_STATE_LABEL = { FIRMADA: 'Firmada', EN_CURSO: 'En curso', FALTAN_DIARIOS: 'Faltan diarios',
    LISTA: 'Lista para firma' }`, `GAP_LABEL = { FALTA: 'Falta', ABIERTO: 'Abierto', INCOMPLETO: 'Incompleto',
    SIN_FIRMA: 'Sin firma' }`, `weekRangeLabel(weekStart)` → «21–27 dic» / «28 dic – 3 ene».
  - `<WeekStateTag state />` — texto + color por token.
  - `<WeekRow week href />` — enlace `min-h-11`: «Semana 52 · 21–27 dic», etiqueta de estado, `hoursMinutes(totalMinutes)`
    cuando venga.
  - `<WeekGaps gaps />` — título «Cuáles faltan»; por equipo una línea por tipo en el orden Falta, Abierto, Incompleto,
    Sin firma: «Falta: vie 25»; nada si `gaps` está vacío.
  - `<WeekHours teams hrefForReport />` — por equipo: en teléfono una tarjeta por día con sus conceptos (Ordinarias,
    Extras, Standby, Standby fuera de jornada, No computable, Total) y el total de la semana; de `md` hacia arriba la
    tabla de Operaciones (`hidden md:block` / `md:hidden`). Los días con reporte enlazan a `hrefForReport(reportId)`.
    Incluye la nota aclaratoria de Operaciones sobre el standby.
  - `<TechnicianBreakdown technicians />` — título «Horas por técnico»; por persona: nombre completo, «Días: lun 21, mar
    22, mié 23» y horas por concepto con total; vacío: «Sin cuadrilla registrada en la semana».
  - `<TeamNoteCard note editable onSave />` — editable: `<textarea>` con etiqueta «Nota de {equipo}», casilla «Esta nota
    detiene el trabajo» y botón «Guardar» (deshabilitado con texto vacío o mientras guarda; error visible si `onSave`
    rechaza); solo lectura: la nota, «Detiene el trabajo» si aplica, fecha de escritura; sin nota: «Sin nota».
  - `<ReopenWeekButton signerName signedAt onConfirm />` — botón secundario «Reabrir semana» → diálogo con el texto
    «Se borrará la firma de {{nombre}} del {{fecha}}. El cliente tendrá que firmar de nuevo. Esto no se puede deshacer.»
    y acciones «Reabrir semana» / «Cancelar»; error visible si `onConfirm` rechaza; no llama a `onConfirm` al cancelar.
- [ ] **Step 1: Pruebas que fallan:** una por pieza con los textos exactos de arriba; `WeekHours` no deja un `<table>`
  fuera de un contenedor `hidden md:block`; `ReopenWeekButton`: cancelar no llama, confirmar llama una vez, rechazo
  muestra el mensaje; `TeamNoteCard`: guardar llama `onSave({ note, stopsWork })` con el texto recortado, solo lectura
  no tiene `textarea`.
- [ ] **Step 2:** `npm run test -- --run src/components/weeklyReports` → FALLA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `npm run test -- --run src/components/weeklyReports src/pages/operations/reports src/test src/i18n` → PASA.
- [ ] **Step 5: Commit** — `feat(operaciones): piezas del reporte semanal (estado, faltantes, horas, técnicos, nota y reabrir)`.

---

### Task 4: Pestaña «Reporte semanal» del proyecto

**Files:**
- Create: `src/pages/operations/projects/ProjectWeeklyTab.jsx`
- Modify: `src/pages/operations/projects/ProjectDetailPage.jsx` (montarla con `active === 'semanal'`; leer `weekStart`
  de la URL), `ProjectDetailParts.jsx` (quitar `semanal` de `PENDING`; el valor por omisión pasa a `PENDING.docs`),
  `src/config/appRoutes.jsx` (ruta nueva), sus pruebas existentes, `no-raw-colors`, i18n
- Test: `src/pages/operations/projects/project-weekly.test.jsx`

**Interfaces:**
- Consumes: Tareas 2 y 3; estructura de `ProjectDailyReportsTab.jsx` (permiso, carga, respuestas viejas).
- Produces:
  - Ruta `/operaciones/proyectos/:id/semanal/:weekStart` (permiso `SECTION_PERMISSIONS.proyectos`, props
    `{ tab: 'semanal' }`), antes de `/:id/:tab`.
  - `<ProjectWeeklyTab project weekStart />`:
    - sin `can('field_reports:read')` → «No tienes permiso para ver los reportes semanales.» y no consulta.
    - sin `weekStart`: `listWeeks` de las últimas 8 semanas; lista de `WeekRow` con enlace al detalle; «Ver semanas
      anteriores» agrega 8 más hasta el inicio del proyecto; vacío: «Este proyecto aún no tiene semanas con reportes.»
    - con `weekStart`: `getWeek`; `null` → «No encontramos esta semana.» con enlace a la lista (Review Focus 5); si no,
      en este orden: «Volver a las semanas»; encabezado (semana ISO, rango, `WeekStateTag`, y «Firmada por {{nombre}} el
      {{fecha}}» si aplica); `WeekGaps` (también en FIRMADA, como aviso); `WeekHours` (enlaces a
      `/operaciones/proyectos/{id}/diarios/{reportId}`); `TechnicianBreakdown`; una `TeamNoteCard` por equipo, editable
      solo si el rol efectivo es `planner_palas` o `planner_mtto` **y** el estado es EN_CURSO; `ReopenWeekButton` solo
      para planner y estado FIRMADA.
    - Guardar nota y reabrir vuelven a leer la semana al terminar; si la base rechaza, se muestra el error y también se
      vuelve a leer (Review Focus 3 y 4).
- [ ] **Step 1: Pruebas que fallan:** lista con enlaces `/semanal/2026-12-21`; «Ver semanas anteriores» pide 8 semanas
  más; detalle en el orden indicado; planner en EN_CURSO ve el formulario y `saveTeamNote` recibe
  `{ teamId, weekStart, note, stopsWork }`; planner en FALTAN_DIARIOS no ve `textarea`; supervisor no ve formulario ni
  «Reabrir semana»; reabrir confirmado llama `reopenWeek(project.id, weekStart)` y recarga; rechazo muestra el error;
  `getWeek → null` muestra «No encontramos esta semana.»; sin permiso no consulta; la pestaña «Reporte semanal» queda
  seleccionada con `weekStart` en la URL; `appRoutes`: ruta nueva antes de `/:id/:tab`.
- [ ] **Step 2:** `npm run test -- --run src/pages/operations/projects src/config` → fallan las nuevas.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `npm run lint && npm run test -- --run && npm run build` → PASA.
- [ ] **Step 5: Commit** — `feat(operaciones): pestaña de reporte semanal del proyecto con nota por equipo y reabrir`.

---

### Task 5: Mi panel (lunes) y Operaciones › Reportes

**Files:**
- Create: `src/pages/panel/sections/PlannerWeeklySection.jsx`
- Modify: `src/pages/panel/sectionRegistry.jsx`, `src/pages/panel/sections/PlaceholderSections.jsx` (quitar
  `planner_weekly_monday`), `src/pages/panel/my-panel.test.jsx` (hoy busca «Reportes semanales por revisar»),
  `src/pages/operations/reports/DailyReportsPage.jsx` y su prueba, `no-raw-colors`, i18n
- Test: `src/pages/panel/sections/planner-weekly.test.jsx`

**Interfaces:**
- Consumes: `listOpenWeeks({ line })`, `listWeekStates({ projectIds, weekStart })`, `WeekRow`, `WeekStateTag`.
- Produces:
  - `<PlannerWeeklySection roleKey line />`: título **«Semanas por cerrar»**; una tarjeta por proyecto (nombre, «código ·
    parque») con sus semanas como `WeekRow` hacia `/operaciones/proyectos/{projectId}/semanal/{weekStart}`; hasta 8
    proyectos y enlace «Ver los {{n}} proyectos con semanas por cerrar» a `/operaciones/reportes` si hay más; vacío:
    «Todas las semanas están firmadas.»; carga y error con `PageState`. Sigue apareciendo solo los lunes (regla de
    `MyPanelPage`, no se toca).
  - `DailyReportsPage`: el aviso «En desarrollo» del bloque «Reporte semanal» se sustituye por la lista de
    `listWeekStates` para la semana y el proyecto (o proyectos) del filtro: por proyecto, «código · nombre»,
    `WeekStateTag` y enlace al detalle de esa semana; vacío: «Sin reportes en esta semana.»; su fallo no rompe los
    bloques de arriba. Sin filtros nuevos.
- [ ] **Step 1: Pruebas que fallan:** sección con dos proyectos y sus enlaces; vacío; 9 proyectos → 8 y el enlace; error
  con reintento; `my-panel.test.jsx` busca «Semanas por cerrar» los lunes y nada el resto; página: el bloque semanal
  cambia al cambiar de semana y de proyecto, y sigue visible la lista de diarios si `listWeekStates` rechaza.
- [ ] **Step 2:** `npm run test -- --run src/pages/panel src/pages/operations/reports` → fallan las nuevas.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `npm run lint && npm run test -- --run && npm run build` → PASA.
- [ ] **Step 5: Commit** — `feat(panel): semanas por cerrar del planner y estado semanal en Operaciones › Reportes`.

---

### Task 6: Semilla local y verificación en el navegador

- [ ] **Step 1:** Ampliar `docker/local-db/seed_ficticio_reportes_diarios.sql` (o un archivo hermano
  `seed_ficticio_reporte_semanal.sql`, ids `1e000000-…`) para dejar en PE-0004-26, **solo en Docker**: una semana pasada
  completa con todos sus diarios cerrados y firmados (`report_signatures`) y **firmada** (`weekly_report_signoffs`,
  insertada como postgres: la pantalla del cliente no existe); otra completa y firmada por técnicos pero sin firma del
  cliente («Lista para firma»); la semana del 21-dic queda «Faltan diarios» con lo ya sembrado; la actual «En curso».
  Una nota semanal de un equipo en la semana en curso. Idempotente y con `ASSERT` finales, como las demás semillas.
- [ ] **Step 2:** Con `dev-docker` y la cuenta ficticia `planner_mtto@vindgroup.test`, revisar a 375 px y a 1280 px:
  pestaña «Reporte semanal» (lista y los cuatro estados), detalle de cada estado, guardar una nota en la semana en
  curso, reabrir la semana firmada (y volver a sembrarla), Operaciones › Reportes y — forzando lunes solo si hay forma
  sin tocar código — Mi panel. Sin desplazamiento horizontal ni errores en consola.
- [ ] **Step 3:** Corregir lo que salga, repetir el gate y commit `chore(db): semilla ficticia del reporte semanal` (+
  `fix(...)` si hubo ajustes).
