# Descargas en PDF y Excel de los reportes diario y semanal — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Desde el detalle de un reporte diario y el detalle de una semana, la planner descarga el reporte en PDF (con el
formato de los ejemplos entregados) y en Excel (concentrado por equipo y por integrante).

**Architecture:** Tres capas separadas: (1) un repositorio que reúne todos los datos de un diario o de una semana;
(2) funciones puras que arman el «modelo de exportación» (filas, totales en horas‑persona, reparto por integrante);
(3) dos escritores delgados, PDF y Excel, que solo pintan ese modelo. Se genera en el navegador, sin funciones nuevas en
la base. Las librerías de exportación se cargan con `import()` diferido al pulsar el botón.

**Tech Stack:** React 18 + Vite (JSX), `jspdf` 4 (ya instalado), una librería de Excel por agregar, supabase-js, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-30-planner-reporte-semanal-design.md`, sección «Descargas en PDF y Excel»
(léela completa: ahí están el orden y los textos exactos de cada formato). Los ejemplos originales son
`C:\Users\Usuario\Downloads\Ejemplo reporte diario.pdf` y `Ejemplo reporte semanal.pdf`: **no traen texto extraíble** y
esta máquina no tiene `pdftoppm`; la sección de la spec es su transcripción.

## Global Constraints

- Rama `planner`. **Commits locales por ruta; no hacer `git push`.** Antes de editar un archivo existente,
  `git status --short -- <archivo>`; con cambios ajenos, parar y reportar BLOCKED.
- **Sin cambios de esquema, RLS ni RPC.** Solo lectura. Las horas salen de `daily_report_segments_effective` y
  `daily_report_time_totals_effective`. De personas, solo nombres (snapshots de cuadrilla, `full_name` de
  supervisor, nombre del contacto del cliente); nunca CURP, NSS, RFC, correo ni teléfono.
- **Horas‑persona** = minutos del reporte × integrantes de la cuadrilla de ese día. Regla del usuario: el total del equipo
  se reparte en partes iguales entre los integrantes del día; con cambio de integrante, cada persona cuenta solo los días
  en que figura en la cuadrilla. Formato: `HH:MM:SS` en el PDF diario, `HH:MM` en el semanal y en el Excel (las horas
  pueden pasar de 24: «110:01»).
- Horas del día en la zona del proyecto (`time_zone`; sin zona, `America/Mexico_City`).
- El PDF lleva **texto real** (no una captura de la pantalla), tamaño carta, vertical el diario y horizontal el
  concentrado semanal. Fuente estándar de jsPDF: sustituir caracteres fuera de WinAnsi (p. ej. «≤») antes de escribir.
- Nombres de archivo: `Reporte diario {código} {fecha} {equipo}.pdf|xlsx`, `Reporte semanal {código} {lunes}.pdf|xlsx`
  (sin `/ \ : * ? " < > |`).
- Dependencias: se puede agregar **una** librería de Excel y, si es compatible con `jspdf` 4, `jspdf-autotable`. Tras
  instalar, `npm audit --audit-level=high` sin hallazgos nuevos; si la librería elegida los trae, elegir otra. No usar el
  paquete `xlsx` del registro de npm (versión sin mantenimiento con vulnerabilidades conocidas).
- **Idioma (decidido por el usuario, 30-dic): el PDF y el Excel salen en español o en inglés según el idioma activo.**
  Todo texto, de pantalla y de documento, pasa por `tx()` en el momento de generar; los textos de documento viven como
  literales en español en `exportTexts.js`, con su traducción en `src/i18n/literals.en.json` y registrados en
  `FROM_CONSTANTS` de `src/i18n/frontend-por-rol-i18n.test.js`. Fechas y nombres de día/mes con el locale activo
  (`dateLocale()`). Las funciones puras reciben un traductor `t` (por omisión `tx`) para poder probarse en ambos idiomas.
- **Fotos (decidido por el usuario, 30-dic): solo en el PDF del reporte diario.** El PDF semanal incluye el detalle de
  cada jornada **sin** la sección de evidencias fotográficas, y el Excel no lleva fotos.
- Hook del repo: no usar `cat`, `grep -r` ni `find` en la terminal. Archivos con las herramientas de escritura, no con
  heredocs.
- Verificación final de cada tarea: `npm run lint && npm run test -- --run && npm run build` (2900 pruebas antes de este
  plan; 0 errores de lint, 273 avisos previos).

## Review Focus

1. **Reporte abierto o sin totales:** el PDF/Excel se genera igual, con «—» en horas y la marca «Reporte abierto» /
   «Sin totales»; nunca `NaN` ni `undefined` impresos. (Tareas 1 y 3.)
2. **Fotos que no se pueden descargar** (URL firmada vencida, CORS, archivo inexistente): el PDF **diario** se genera
   sin esa foto y deja el pie «Foto no disponible»; no falla toda la descarga. El semanal ni siquiera las pide.
   (Tareas 2 y 4.)
3. **Semana con varios equipos y con relevo de integrante:** una hoja/concentrado por equipo, total del proyecto, y cada
   técnico con sus días; la suma de los integrantes de un equipo es igual al total del equipo. (Tareas 1 y 3.)
4. **Nombres con caracteres problemáticos** en proyecto o equipo (`/`, `:`, comillas, más de 31 caracteres para el nombre
   de una hoja de Excel, dos equipos con el mismo nombre): el archivo y las hojas se nombran sin romper. (Tareas 1 y 3.)
5. **Doble clic o descarga lenta:** el botón se deshabilita mientras genera y un fallo muestra el error; no se disparan
   dos descargas. (Tarea 5.)

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `src/lib/reportExport/exportTexts.js` (nuevo) | Textos fijos de los documentos (títulos, encabezados de columna, leyendas). |
| `src/lib/reportExport/exportModel.js` (nuevo) | Puro: `buildDailyExport`, `buildWeeklyExport`, formatos de hora, nombres de archivo y de hoja. |
| `src/data/repositories/reportExportRepository.js` (nuevo) | Reúne los datos crudos de un diario o una semana. |
| `src/lib/reportExport/excelSheets.js` (nuevo) | Puro: modelo → hojas (`{ name, rows }[]`). |
| `src/lib/reportExport/writeExcel.js` (nuevo) | Delgado: hojas → archivo con la librería de Excel. |
| `src/lib/reportExport/pdfDaily.js`, `pdfWeekly.js`, `pdfKit.js` (nuevos) | Pintan el modelo con jsPDF. |
| `src/components/reportExport/DownloadButtons.jsx` (nuevo) | Botones «Descargar PDF» / «Descargar Excel». |
| `ProjectDailyReportsTab.jsx`, `ProjectWeeklyTab.jsx` (modificar) | Montar los botones en cada detalle. |

---

### Task 1: Modelo de exportación (puro)

**Files:**
- Create: `src/lib/reportExport/exportTexts.js`, `src/lib/reportExport/exportModel.js`
- Test: `src/lib/reportExport/export-model.test.js`

**Interfaces:**
- Produces:
  - `hhmm(minutes)` → `'110:01'`; `hhmmss(seconds)` → `'27:34:06'`; `null` → `'—'`.
  - `safeFileName(text)` y `sheetName(text, used: Set)` (≤ 31 caracteres, sin `[]:*?/\`, único dentro del libro
    agregando « (2)»).
  - `buildDailyExport({ report, sheet })` → `DailyExport`:
    `{ fileBase, date, projectName, team: { name, leader }, concepts: { travelSec, workSec, overtimeSec } (horas‑persona),
    operation: { park, service, leader, towers: string }, sheetRows: [label, value][] (ficha del proyecto, en el orden de
    la spec; «% de avance» se omite si `sheet.progress` es null), chronology: { start, end, activity, wtg, travelSec,
    workSec, overtimeSec }[], technicians: { count, names: string[] }, totals: { travelSec, workSec, overtimeSec } (del
    equipo), grandTotals (× técnicos), photos: { url, caption }[], signature: { date, signer, url }|null,
    flags: { open: boolean, noTotals: boolean }, members: { name, travelSec, workSec, overtimeSec, totalSec }[] }`.
    - `report` = forma de `getDailyReport` (`src/data/repositories/appDailyReportsRepository.js`): `segments[]` con
      `kind` (TRASLADO, TRABAJO, STANDBY, COMIDA), `activity`, `startedAt`, `endedAt`, `minutes`, `bucket` (ORDINARIA,
      HORAS_EXTRAS, STANDBY_FUERA_JORNADA, NO_COMPUTABLE), `standbyReason`, más `turbine` por tramo (Tarea 2 lo agrega).
    - Cronología: una fila por tramo; tramos consecutivos de TRABAJO con la misma actividad y aerogenerador se funden en
      una fila (inicio del primero, fin del último) con las horas efectivas (ORDINARIA) y extra (HORAS_EXTRAS) sumadas —
      así está en el ejemplo («Inicio y término del trabajo», 09:11:22 efectivas y 00:54:46 extra en una fila).
      TRASLADO llena «Tiempo traslado»; STANDBY y COMIDA van como fila con su actividad y sin horas en esas tres
      columnas.
    - Pies de foto: etiqueta del hito + « - {aerogenerador}» cuando lo hay; sin hito, el comentario; sin nada, «Foto».
  - `buildWeeklyExport({ week, dailies, sheet })` → `WeeklyExport`:
    `{ fileBase, rangeLabel: '07/12/2026 — 13/12/2026', sheetRows, signed: { signer, date }|null,
    teams: { name, leader, rows: { date, wtgs, technicians, travelMin, workMin, overtimeMin, standbyClientMin,
    standbyWeatherMin, standbyOtherMin }[], totals, members: { name, days: string[], …mismos minutos, totalMin }[] }[],
    projectTotals (solo con 2+ equipos), hasStandbyOther: boolean, dailies: DailyExport[] (en orden de fecha y equipo) }`.
    Minutos en horas‑persona. Standby por motivo: de los tramos STANDBY (`CLIENTE`, `CLIMA`; `MATERIAL`/`OTRO`/nulo →
    «otros»). `week` = forma de `getWeek`; `dailies` = `DailyExport` de cada reporte de la semana.

- [ ] **Step 1: Pruebas que fallan** con el caso del ejemplo: un diario de 3 técnicos con tramos TRASLADO 08:18:39–08:23:25
  (286 s), TRASLADO 08:23:25–08:43:17 torre 206 (1192 s), TRABAJO 08:43:17–18:49:25 torre 206 partido en ORDINARIA
  33082 s y HORAS_EXTRAS 3286 s, TRASLADO 18:49:25–19:04:35 (910 s), TRASLADO 19:04:35–19:08:29 (234 s):
  - `totals` = traslado 2622 s (`00:43:42`), efectivas 33082 s (`09:11:22`), extra 3286 s (`00:54:46`);
    `grandTotals` = `02:11:06`, `27:34:06`, `02:44:18`.
  - la cronología funde los dos tramos de TRABAJO en una fila con `wtg: '206'`.
  - `members`: 3 filas, cada una con 33082 s de trabajo; su suma es `grandTotals`.
  - reporte `OPEN` sin totales ni tramos → `flags.open`, `hhmmss(null) === '—'`, sin `NaN` en ningún campo (recorre el
    objeto y verifica).
  - semanal: dos equipos; en el equipo A el técnico X está lun–mié y el técnico Y jue–vie → `members` de A con `days`
    de 3 y 2 fechas y la suma de sus `totalMin` igual al total de A; `projectTotals` = A + B; standby `MATERIAL` →
    `hasStandbyOther: true`.
  - `sheetName('Equipo/A: «norte» con un nombre larguísimo de más de treinta y un caracteres', new Set())` ≤ 31 y sin
    caracteres prohibidos; dos equipos «Equipo 1» → «Equipo 1» y «Equipo 1 (2)».
  - `safeFileName('Reporte diario PE-0004-26 2026-12-23 Equipo: A/B')` no contiene `:` ni `/`.
  - `hhmm(6601) === '110:01'`.
- [ ] **Step 2:** `npm run test -- --run src/lib/reportExport` → FALLA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** misma orden → PASA.
- [ ] **Step 5: Commit** — `feat(operaciones): modelo de exportación de los reportes diario y semanal (horas-persona y reparto por integrante)`.

---

### Task 2: Datos para exportar

**Files:**
- Create: `src/data/repositories/reportExportRepository.js`
- Modify: `src/data/repositories/appDailyReportsRepository.js` (el tramo expone su aerogenerador: agregar
  `turbine:wind_turbines(name)` al select de `daily_report_segments_effective` **solo si** la vista expone `turbine_id` —
  compruébalo en `supabase/proposals/hrs_01_ajustes_de_horas.sql` líneas 170–231; si no, resolver el nombre con una
  consulta a `wind_turbines` por los ids; actualizar su prueba)
- Test: `src/data/repositories/report-export.test.js`

**Interfaces:**
- Consumes: `getDailyReport(id)` y `getWeek(projectId, weekStart)` existentes; `buildDailyExport` / `buildWeeklyExport`.
- Produces `getReportExportRepository()`:
  - `getProjectSheet(projectId)` → `{ code, name, clientName, clientContactName, parkName, serviceName, category,
    accessMethod, toolsOwnership, supervisorName, timeZone, progress: { done, total, worked }|null }`. De
    `projects_backoffice` con sus relaciones (`companies`, `company_contacts` por `client_contact_id`, `wind_farms`,
    `services`, `access_methods` por `access_method_code`, supervisor `collaborators(full_name)`); `progress` de la RPC
    existente `project_repair_progress` solo para proyectos de palas (nulo si no devuelve fila o falla). Revisa los
    nombres de columna de `company_contacts` y `access_methods` en `docs/bd/esquema_avances_norm.sql` (con búsqueda
    acotada, nunca el archivo entero).
  - `getDailyExport(reportId)` → `DailyExport|null` (nulo si el reporte no existe o no se puede leer).
  - `getWeeklyExport(projectId, weekStart)` → `WeeklyExport|null`: `getWeek` + el detalle de cada diario de la semana
    (en paralelo, máximo 6 a la vez) + `getProjectSheet` una sola vez.
- [ ] **Step 1: Pruebas que fallan:** `getProjectSheet` mapea cada campo y no pide columnas personales (el `select` de
  `collaborators` es exactamente `full_name` y el de `company_contacts` solo el nombre); `progress` nulo cuando la RPC
  falla (no rechaza); `getDailyExport` de un id inexistente → `null`; `getWeeklyExport` llama una vez a la ficha y una vez
  por diario; un diario que falla al leerse rechaza toda la exportación con el mensaje de la base (no se exporta una
  semana incompleta en silencio).
- [ ] **Step 2:** `npm run test -- --run src/data/repositories/report-export.test.js` → FALLA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `npm run test -- --run src/data/repositories src/pages/operations/reports` → PASA.
- [ ] **Step 5: Commit** — `feat(operaciones): datos para exportar los reportes diario y semanal`.

---

### Task 3: Excel

**Files:**
- Create: `src/lib/reportExport/excelSheets.js`, `src/lib/reportExport/writeExcel.js`
- Modify: `package.json`, `package-lock.json` (una librería de Excel)
- Test: `src/lib/reportExport/excel-sheets.test.js`

**Interfaces:**
- Produces:
  - `dailySheets(model: DailyExport)` → `{ name, rows: (string|number|null)[][] }[]`: una hoja «{equipo}» con: título y
    ficha; la cronología (mismas columnas del PDF); «Total» y «Total Gral.»; y, **si hay 2 o más integrantes**, el bloque
    «Horas por integrante» (Nombre completo · Traslado · Trabajo efectivo · Tiempo extra · Total).
  - `weeklySheets(model: WeeklyExport)` → con 2+ equipos, primera hoja «Concentrado» (total del proyecto por día); después
    **una hoja por equipo** con: ficha; concentrado del equipo (Fecha · WTGs · Técnicos · Traslados · Trabajo efectivo ·
    Tiempo extra · Standby por cliente · Standby por clima [· Standby otros si `hasStandbyOther`]) y «Totales
    semanales»; y, con 2+ integrantes, «Horas por integrante» (Nombre completo · Días que estuvo · mismas columnas ·
    Total). Las horas van como texto `HH:MM` (no como fracción de día) para que coincidan con el PDF.
  - `writeExcel(sheets, fileName)` → genera y descarga el archivo; importa la librería con `import()` dentro de la
    función.
- [ ] **Step 1: Pruebas que fallan** sobre `dailySheets`/`weeklySheets` (no sobre el archivo binario): nombres de hoja;
  encabezados exactos; con un solo integrante no hay bloque «Horas por integrante»; con relevo, dos filas de integrante
  con sus días («07/12, 08/12, 09/12»); la fila de totales del equipo coincide con la suma de integrantes; la columna
  «Standby otros» aparece solo cuando hay minutos; dos equipos con el mismo nombre → hojas distintas; ninguna celda
  contiene `NaN`/`undefined`.
- [ ] **Step 2:** `npm run test -- --run src/lib/reportExport` → fallan las nuevas.
- [ ] **Step 3:** Elegir e instalar la librería (criterios: genera `.xlsx` en el navegador con varias hojas, mantenida,
  `npm audit --audit-level=high` limpio); implementar. Anotar en el reporte cuál se eligió y por qué.
- [ ] **Step 4:** `npm run lint && npm run test -- --run && npm run build` → PASA; revisar en la salida del build que la
  librería queda en un trozo aparte (carga diferida) y no engorda el paquete principal.
- [ ] **Step 5: Commit** — `feat(operaciones): Excel de horas de los reportes diario y semanal (por equipo y por integrante)`.

---

### Task 4: PDF

**Files:**
- Create: `src/lib/reportExport/pdfKit.js` (utilidades de página: márgenes, salto de página, tabla, texto envuelto,
  imagen desde URL), `src/lib/reportExport/pdfDaily.js`, `src/lib/reportExport/pdfWeekly.js`
- Modify: `package.json` solo si se agrega `jspdf-autotable`
- Test: `src/lib/reportExport/pdf.test.js`

**Interfaces:**
- Produces:
  - `renderDaily(doc, model: DailyExport, assets, { photos = true } = {})` — con `photos: false` omite la sección de
    evidencias fotográficas (así lo usa el semanal). Pinta un diario a partir de la posición actual del documento, en el
    orden de la spec: encabezado («BITÁCORA OPERATIVA | {fecha}», «Reporte diario», proyecto; logo y «Operación en
    parque eólico»); «JORNADA POR CONCEPTO» y «DATOS DE OPERACIÓN»; leyenda de confidencialidad; ficha del proyecto;
    «CRONOLOGÍA Y TRAZABILIDAD» con su pie (# técnicos, nombres, Total, Total Gral.); «EVIDENCIAS FOTOGRÁFICAS»
    (5 por fila, con pie); «AUTORIZACIONES» (Fecha, Responsable de firma, Firma).
  - `dailyPdf(model, assets)` → `jsPDF` (carta vertical) con ese diario y pie de página «n/N».
  - `weeklyPdf(model, assets)` → `jsPDF`: primera página carta horizontal con encabezado («VINDGROUP · CONTROL
    OPERATIVO», «Reporte semanal · {rango}», «Consolidado semanal y detalle de jornadas»), ficha, leyenda de
    horas‑persona, y por equipo su concentrado y «Totales semanales» (con 2+ equipos, antes el total del proyecto);
    «Horas por técnico»; marca «Sin firma del cliente» o el bloque de firma; después, una página nueva por cada diario
    con `renderDaily(…, { photos: false })` (el semanal no lleva fotos).
  - `loadAssets(model, { photos = true } = {})` → `{ logo, photos: Map<url, dataUrl|null>, signature }` (el semanal lo
    llama con `photos: false` y no descarga ninguna): descarga logo
    (`/icons/vindReport.png`; si no sirve como logo, el que use el encabezado de la app), fotos y firma como data‑URL; una
    que falle queda en `null` (Review Focus 2). Las fotos se reducen a un lado máximo de 600 px antes de insertarse.
  - `savePdf(doc, fileName)`.
- [ ] **Step 1: Pruebas que fallan** (jsPDF corre en Vitest; crear el documento con `compress: false` en pruebas y
  buscar texto en `doc.output()`): el diario contiene «Reporte diario», «CRONOLOGÍA Y TRAZABILIDAD», «27:34:06» y los
  tres nombres de técnicos; con el idioma en inglés contiene «Daily report» y no «Reporte diario»; el semanal no
  contiene «EVIDENCIAS FOTOGRÁFICAS» aunque sus diarios tengan fotos; con `photos` cuya data‑URL es `null` contiene «Foto no disponible» y no lanza; reporte
  abierto contiene «Reporte abierto» y ningún «NaN»; el semanal contiene «Reporte semanal · 07/12/2026», «Totales
  semanales», «Sin firma del cliente» cuando `signed` es nulo, y tiene `1 + (páginas de los diarios)` páginas o más; con
  40 tramos la cronología salta de página sin encimar el pie (el número de páginas aumenta).
- [ ] **Step 2:** `npm run test -- --run src/lib/reportExport/pdf.test.js` → FALLA.
- [ ] **Step 3: Implementar.** Tablas con `jspdf-autotable` si es compatible con `jspdf` 4 (compruébalo en su
  `peerDependencies`); si no, con `pdfKit.js`.
- [ ] **Step 4:** `npm run lint && npm run test -- --run && npm run build` → PASA; jsPDF queda en un trozo de carga
  diferida.
- [ ] **Step 5: Commit** — `feat(operaciones): PDF de los reportes diario y semanal con el formato operativo`.

---

### Task 5: Botones de descarga

**Files:**
- Create: `src/components/reportExport/DownloadButtons.jsx`
- Modify: `src/pages/operations/projects/ProjectDailyReportsTab.jsx` (detalle del diario),
  `src/pages/operations/projects/ProjectWeeklyTab.jsx` (detalle de la semana), `no-raw-colors`, i18n
- Test: `src/components/reportExport/download-buttons.test.jsx` y los de las dos pestañas

**Interfaces:**
- Produces `<DownloadButtons loadModel={() => Promise<model|null>} kind="daily"|"weekly" />`: dos botones «Descargar PDF» y
  «Descargar Excel» (`min-h-11`); al pulsar: se deshabilitan ambos y el pulsado dice «Generando…»; llama `loadModel()`
  (nulo → error «No encontramos el reporte para descargar.»), importa en diferido el escritor correspondiente y descarga;
  un fallo muestra `role="alert"` con «No se pudo generar el archivo: {{error}}» y vuelve a habilitar; al terminar,
  `role="status"` «Archivo descargado». Sin doble disparo (Review Focus 5).
- En el detalle del diario: `loadModel = () => repo.getDailyExport(reportId)`; en el de la semana:
  `() => repo.getWeeklyExport(project.id, weekStart)`. Los botones van bajo el encabezado del detalle y solo con
  `field_reports:read`.
- [ ] **Step 1: Pruebas que fallan** (con los escritores simulados): un clic llama una vez a `loadModel` y al escritor
  con el modelo y el nombre de archivo; doble clic rápido → una sola llamada; `loadModel` rechaza → alerta y botones
  habilitados; `loadModel → null` → el mensaje indicado; los botones aparecen en ambos detalles.
- [ ] **Step 2:** `npm run test -- --run src/components/reportExport src/pages/operations/projects` → fallan las nuevas.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** `npm run lint && npm run test -- --run && npm run build` → PASA.
- [ ] **Step 5: Commit** — `feat(operaciones): descargar en PDF y Excel desde el detalle del reporte diario y de la semana`.

---

### Task 6: Verificación con datos locales

- [ ] **Step 1:** Con `dev-docker` y la cuenta ficticia del planner de mantenimiento, generar en el navegador el PDF y el
  Excel del diario sembrado completo y de la semana firmada. El panel del navegador muestra un cuadro de guardar al
  descargar: para **ver** el resultado sin depender de ese cuadro, generar el documento desde la consola de la página
  (importando los módulos) y revisar número de páginas, texto y —para el PDF— una imagen de la primera página.
- [ ] **Step 2:** Comparar contra la sección de la spec: orden de secciones, encabezados de columna, totales en
  horas‑persona, pies de foto, marca «Sin firma del cliente». Abrir el `.xlsx` generado leyendo sus hojas con la misma
  librería y comprobar nombres de hoja y filas.
- [ ] **Step 3:** Corregir lo que salga, repetir el gate y commit `fix(operaciones): ajustes de las descargas tras la
  verificación`.
