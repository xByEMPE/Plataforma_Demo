# Reporte semanal del planner (30-dic-2026) — diseño

Rama: `planner` (solo vista del planner). Segundo módulo de tres (diarios ✔ → **semanal** → planeación). Se apoya en lo
construido en `docs/superpowers/specs/2026-12-30-planner-reportes-diarios-design.md`.

## Intención

La planner cierra la semana sin salir de la plataforma: ve en qué estado está cada semana de cada proyecto, qué diarios
impiden mandarla a firma, deja la nota semanal de cada equipo y, si el cliente no da su visto bueno, reabre la semana para
corregir y volver a firma. Facturación solo procesa semanas firmadas (RN-HRS-07).

## Decisiones del usuario (30-dic)

- **Flujo: firma del cliente.** La especificación de pantallas del 9-dic (Pendiente / Revisado / Compartido) quedó
  sustituida por la decisión del 15-dic (RN-HRS-07, `docs/REGLAS_DE_NEGOCIO.md` §6.1 M1). «Revisado» y «Compartido»
  quedan fuera por ahora.
- **Estados:** En curso, Faltan diarios, Lista para firma, Firmada. Con nota por equipo y reabrir.
- **En «Faltan diarios» se muestra cuáles faltan.**
- **Si la planner corrige una semana firmada, la firma se conserva. Si el cliente no da su visto bueno, se corrige y
  vuelve a firma.** (Lectura: corregir no borra la firma; «Reabrir» es la acción explícita para el segundo caso.)
- **Sección de los lunes (Mi panel):** las semanas terminadas que no están listas o no están firmadas.
- Responsivo en cualquier teléfono y opciones simples (regla de los tres módulos).

## Metas / no metas / anti-metas

- Metas: pestaña «Reporte semanal» del proyecto, sección de los lunes en Mi panel y la parte semanal de Operaciones ›
  Reportes, con datos de la base; nota por equipo; reabrir.
- No metas: la pantalla donde **el cliente firma** (vista del cliente, su rama; hoy no existe: hasta que exista, ninguna
  semana llegará a «Firmada» salvo por semilla); PDF y descarga para Drive (RN-HRS-08); ajustar horas (módulo aparte);
  avisos nuevos; cambios de esquema, RLS o RPC.
- Anti-metas: que reabrir sea fácil de tocar por error (borra la firma del cliente); tablas anchas en teléfono; mostrar
  semanas de proyectos que la planner no ve.

## Restricciones (lo que ya existe, ops_01, aplicado y probado)

- Vista `weekly_report_status` (invoker): por `project_id, week_start` (lunes) → `week_end, iso_year, week_no,
  daily_reports, signed_dailies, open_dailies, missing_signatures, signer_name, signed_at, signed, ready_to_sign`.
  Solo tiene filas de semanas **con al menos un diario**. «Terminada» para la base = `week_start + 6 <= current_date`.
- `weekly_report_signoffs`: la planner puede **borrar** la fila (política `weekly_report_signoffs_reopen`,
  `private.is_planner()`); queda en auditoría. No hay UPDATE. Firmar es solo del cliente (`sign_weekly_report`).
- `team_weekly_notes` (`team_id, week_start, note, stops_work, written_by, written_at`): la planner inserta y edita; un
  disparador rechaza editar la nota de una semana que ya terminó (queda como historial) y otro avisa al supervisor si
  `stops_work` pasa a verdadero.
- Firma de cada diario: `report_signatures` (una por reporte), legible con `field_reports:read`.
- Del módulo de diarios se reutiliza: `dailyReportsRepository` (`listReports`), `dailyPending.js` (`addDays`, `todayIn`,
  reglas de día esperado), `dailyReportLabels.js`, `DailyReportList`, `StatusTag`, `listActiveFieldProjects`.

## Enfoques considerados

- **De dónde sale el estado.** (a) Vista `weekly_report_status` + cálculo en el front de las semanas sin ningún diario —
  **elegido**: la base ya decide «lista para firma» y «firmada» con las mismas reglas que valida al firmar; el front solo
  agrega las semanas terminadas que no tienen ni un diario (la vista no las trae) y el detalle de «cuáles faltan».
  (b) Todo en el front desde `daily_reports` — descartado: duplicaría la regla de firma y podría decir «lista» cuando la
  base rechaza. (c) RPC nueva que devuelva todo — descartada: migración y prueba SQL para algo que ya se puede leer.
- **Cuáles faltan.** Función pura que generaliza `computePending` a un rango de fechas (la semana) y añade «cerrado sin
  firma» — elegida, reutiliza reglas ya probadas (días laborables, festivos, fechas del equipo). Alternativa: solo los
  conteos de la vista — descartada: el usuario pidió ver cuáles.
- **Reabrir.** Botón con diálogo de confirmación que nombra al firmante y la fecha — elegido. Sin confirmación —
  descartado (anti-meta).

## Diseño

### Estados (una sola función pura, `weekStateOf`)

| Estado | Regla |
|---|---|
| **Firmada** | la vista dice `signed` |
| **En curso** | la semana no ha terminado (`week_end > hoy`, hoy en la zona del proyecto) |
| **Faltan diarios** | terminó, no está firmada y hay algún faltante (día esperado sin reporte, abierto, incompleto o sin firma) o la base no la da por lista — incluye la semana terminada sin ningún diario pero con días esperados |
| **Lista para firma** | terminó, la vista dice `ready_to_sign` y no hay ningún faltante |

(Se evalúan en ese orden; ver «Día laborable sin reporte».)

Una semana terminada sin diarios **ni días esperados** (proyecto sin app de campo, todo festivo, fuera de fechas) no se
lista.

### «Cuáles faltan» (por equipo y día de esa semana)

- **Falta** — día esperado sin reporte. **Abierto** / **Incompleto** — reporte sin cerrar. **Sin firma** — reporte
  cerrado sin fila en `report_signatures`.
- Mismo formato que la tarjeta de pendientes: «Equipo demo · Falta: vie 25 · Abierto: jue 24 · Sin firma: mié 23».
- (Decisión mía) «Incompleto» cuenta como faltante aunque la base solo bloquee por abiertos y sin firma: en la práctica
  un incompleto tampoco tiene firma.

### 1. Proyecto › pestaña «Reporte semanal»

- Lista de semanas del proyecto, la más reciente primero: «Semana 52 · 21–27 dic», etiqueta de estado (texto + color),
  total de horas de la semana. Rango: desde el inicio del proyecto hasta hoy; se cargan las últimas 8 y «Ver semanas
  anteriores».
- Al tocar una semana se abre su detalle en `/operaciones/proyectos/:id/semanal/:weekStart` (pantalla propia con
  «Volver»), en este orden:
  1. Encabezado: semana, rango, estado. Si está firmada: «Firmada por {nombre} el {fecha}».
  2. Si «Faltan diarios»: el bloque «Cuáles faltan».
  3. **Horas de la semana:** por equipo, una fila por día con sus horas por concepto y el total de la semana (ver «Lo
     que ya trajo la integración»); cada día con reporte lleva al diario de ese día. Tarjetas en teléfono, la tabla de
     Operaciones de `md` hacia arriba. (Decisión mía: por equipo y día, no por técnico.)
  4. **Nota por equipo:** una tarjeta por equipo activo con su nota. Semana en curso: campo de texto, casilla «Esta nota
     detiene el trabajo» y «Guardar» (crea o edita). Semana terminada: solo lectura, con quién y cuándo la escribió, o
     «Sin nota». Solo quien es planner ve el formulario.
  5. **Reabrir** (solo planner, solo «Firmada»): botón secundario al final → diálogo «Se borrará la firma de {nombre}
     del {fecha}. El cliente tendrá que firmar de nuevo. Esto no se puede deshacer.» con «Reabrir semana» y «Cancelar».
     Al confirmar se borra la fila y la semana pasa a «Lista para firma» o «Faltan diarios».
- Corregir diarios de una semana firmada no toca la firma (así lo pidió el usuario); el encabezado sigue diciendo
  «Firmada».

### 2. Mi panel › «Reportes semanales por revisar» (`planner_weekly_monday`, solo lunes)

- Título nuevo: **«Semanas por cerrar»**. Una tarjeta por proyecto con sus semanas terminadas sin firmar, cada una con su
  estado: «Semana 52 · 21–27 dic — Faltan diarios» / «— Lista para firma». Tocar lleva al detalle de esa semana.
- Alcance (decisión mía): proyectos activos de la línea del rol con app de campo (en ejecución y pausados), últimas 8
  semanas. Sin tope de proyectos mostrados menor a 8, igual que la sección de diarios. Vacío: «Todas las semanas están
  firmadas.»
- Se conserva la regla existente: la sección solo aparece los lunes.

### 3. Operaciones › Reportes — bloque «Reporte semanal»

Sustituye el aviso «En desarrollo»: para la semana elegida en el filtro (y el proyecto elegido o todos), una fila por
proyecto con el estado de esa semana y enlace a su detalle. Sin filtros nuevos.

### Datos — `src/data/repositories/weeklyReportsRepository.js` (nuevo)

`listWeeks({ projectId | projectIds, from, to })`, `getWeek(projectId, weekStart)` (estado, faltantes, horas, notas),
`saveTeamNote({ teamId, weekStart, note, stopsWork })`, `reopenWeek(projectId, weekStart)`,
`listOpenWeeks({ line })` para el panel. Lógica pura en `src/data/repositories/weeklyState.js`.

### Teléfono y pruebas

Mismas reglas del módulo de diarios (tarjetas, sin `<table>` en < `md`, sin desplazamiento horizontal, ≥ 44 px, texto con
`tx()`, tokens). Vitest para las funciones puras, el repositorio y cada pantalla; verificación en el navegador contra
Docker con una semilla local que deje una semana en cada estado (la «Firmada» se siembra como postgres, porque la
pantalla del cliente no existe).

## Aclaraciones tras la revisión (decisiones mías salvo donde se indica)

- **Equipos de una semana:** los equipos del proyecto cuyo rango `[mobilized_on, demobilized_on]` toca la semana y que
  están activos, más cualquier equipo (activo o no) que tenga un reporte en esa semana. Para ellos se calculan los
  faltantes y se muestran las tarjetas de nota.
- **Nota en semana terminada:** solo lectura también para crear (aunque la base solo bloquea editar): la regla D2 dice
  que después queda como historial.
- **Semana firmada con diarios pendientes después de la firma:** el estado sigue «Firmada»; debajo se muestra el mismo
  bloque «Cuáles faltan» como aviso, sin cambiar el estado.
- **Calendario del proyecto:** igual que en diarios — `start_date`/`end_date`, `work_weekdays`, `time_zone` y
  `project_non_working_days`. La primera semana es la del `start_date`.
- **Alcance de Operaciones › Reportes:** los mismos proyectos del filtro de esa página (activos con app de campo de la
  línea del rol), solo la semana elegida; consultas por tramos de 100 proyectos como en diarios.

## Día laborable sin reporte — decidido por el usuario (30-dic)

«Un reporte semanal siempre tiene actividad cargada, efectiva o standby»: un día laborable sin reporte es un error de
captura (el técnico no cargó, o no metió el standby por clima). Por eso **la pantalla es estricta**: una semana
terminada con algún día esperado sin reporte está en **«Faltan diarios»** y muestra cuál, aunque la base la dé por
lista (`ready_to_sign` solo mira los diarios que existen).

- Orden de evaluación de `weekStateOf`: Firmada → En curso → Faltan diarios (la base no la da por lista, **o** hay días
  esperados sin reporte, abiertos, incompletos o sin firma) → Lista para firma.
- Diferencia temporal aceptada: hasta el módulo siguiente la base todavía dejaría firmar esa semana. Hoy no hay riesgo
  real porque la pantalla de firma del cliente no existe.
- **Módulo siguiente, fuera de este diseño (acordado: semanal → jornadas de la planner → Gantt):** que las planners (solo
  ellas) puedan agregar una jornada pasada y corregir una mal cargada desde el portal, y alinear la regla de la base para
  que tampoco permita firmar con días sin reporte. En este módulo, «Faltan diarios» solo informa; no hay botón para
  agregar la jornada.

## Lo que ya trajo la integración con `main` (30-dic, commit a2ed1a7) y se reutiliza

Operaciones construyó una vista semanal sobre los datos reales de la app; su página se sustituyó por la de planner, pero
sus piezas siguen en el código y este módulo se apoya en ellas en vez de duplicarlas:

- `getDailyReportsRepository().listDailyReports({ from, to })` (`appDailyReportsRepository.js`) → `{ reports, weeks }`:
  diarios con totales desglosados (`ordinary`, `overtime`, `standby`, `offworkdayStandby`, `nonComputable`, `total`) y el
  estado de `weekly_report_status` de sus proyectos. Ojo (nota de su código): esa vista devuelve semanas de **todos** los
  proyectos a cualquier interno; siempre se filtra por los proyectos visibles. A `WEEK_SELECT` le faltan `signed_at`,
  `daily_reports` y `week_end`: se agregan.
- `buildWeeks(reports, weeks)` y `signoffLabel` (`src/pages/operations/reports/weeklyReports.js`): agrupan por proyecto
  y semana, con una fila por día y equipo y sus sumas. `hoursMinutes` (`src/lib/workHours.js`), `isoWeekLabel`
  (`src/lib/isoWeek`).
- `WeeklyView.jsx` (tabla por equipo con `ScrollTable`): se usa tal cual de `md` hacia arriba; en teléfono las mismas
  cifras van en tarjetas por día. `ReportDetail.jsx` no se usa: el detalle de un diario sigue siendo el de planner
  (`/operaciones/proyectos/:id/diarios/:reportId`).
- En consecuencia, **«Horas de la semana»** del detalle es por equipo y por día con los conceptos de Operaciones
  (Ordinarias, Extras, Standby, Standby fuera de jornada, No computable, Total) y su nota aclaratoria, no los cinco
  conceptos del detalle del diario; las horas se muestran con `hoursMinutes`.

## Descargas en PDF y Excel (segundo plan de este diseño)

Pedido del usuario (30-dic): los reportes diarios y semanales de las planners se descargan en **PDF** y en **Excel**. Esto
deja de ser «no meta». Se construye como **plan aparte, después del plan de pantallas del semanal** (decisión mía: son
entregables independientes). Formatos entregados por el usuario el 30-dic: `Ejemplo reporte diario.pdf` (2 páginas) y
`Ejemplo reporte semanal.pdf` (página 1 de 13), impresos del sistema anterior (Clever). No traen texto: se leyeron
renderizados. No se entregó un formato de Excel: sus reglas son las que el usuario dictó (abajo).

### PDF del reporte diario — «Reporte diario» (bitácora operativa)

En este orden, como el ejemplo:

1. **Encabezado:** «BITÁCORA OPERATIVA | {fecha}», título «Reporte diario», nombre del proyecto; a la derecha logo
   VINDGROUP y «Operación en parque eólico».
2. **Jornada por concepto** (horas‑persona, HH:MM:SS): Traslados, Trabajo efectivo, Tiempo extra. **Datos de operación:**
   Parque, Servicio, Técnico (jefe de equipo), «Torres: {aerogeneradores del día}».
3. Leyenda: «Documento operativo de Vindgroup. Su contenido y evidencias deben compartirse únicamente con los
   responsables autorizados del proyecto.»
4. **Ficha del proyecto:** Nombre del proyecto, Cliente, Responsable del cliente, Fecha de reporte, Nombre del parque,
   Tipo de servicio, Torres, Categoría, Medio de acceso, % de avance («0.00% (0 finalizados de 64 asignados; 2
   trabajados)»), Propiedad de herramientas, Jefe de equipo, Supervisor.
5. **Cronología y trazabilidad:** tabla Hora inicio · Hora fin · Actividades realizadas · WTG · Tiempo traslado · Hrs.
   efectivas trabajadas · Hrs. extra, una fila por tramo; pie con «# técnicos», los nombres completos, «Total» (del
   equipo) y «Total Gral.» (× técnicos).
6. **Evidencias fotográficas:** fotos en orden con su pie (el hito y el aerogenerador) — el mismo orden y descripción
   del detalle en pantalla.
7. **Autorizaciones:** Fecha, Responsable de firma, Firma.

De dónde sale cada dato (todo existe ya en la base): tramos y horas de `daily_report_segments_effective` y
`daily_report_time_totals_effective`; cuadrilla de `daily_report_crew`; fotos y pies de `photos` + hitos; firma de
`report_signatures`; ficha de `projects_backoffice` (`client_contact_id`, `service_category`, `access_method_code`,
`tools_ownership`, supervisor) y `wind_farms`; % de avance de `project_repair_progress` (solo palas; en mantenimiento
se omite la fila).

### PDF del reporte semanal — «Reporte semanal · {lunes} — {domingo}»

1. **Encabezado:** «VINDGROUP · CONTROL OPERATIVO», título con el rango, subtítulo «Consolidado semanal y detalle de
   jornadas», logo.
2. **Ficha:** Proyecto, Cliente, Supervisor, Parque, Servicio, Jefe de equipo.
3. Leyenda: «Totales horas‑persona: suma exacta de las casillas visibles de todos los reportes diarios incluidos en la
   semana, expresada en HH:MM. Después del concentrado se incluye el detalle completo de cada jornada, sus actividades
   y evidencias.»
4. **Concentrado:** tabla Fecha · WTGs · Técnicos · Traslados · Trabajo efectivo · Tiempo extra · Standby por cliente ·
   Standby por clima, una fila por día con reporte, y «Totales semanales».
5. **Detalle de cada jornada:** a continuación, el reporte diario de cada día (secciones 2, 5 y 7 del diario).
   **Sin fotos** (decidido por el usuario el 30-dic: las fotos van solo en el PDF del diario; el semanal y el Excel no
   las llevan).

**Idioma (decidido por el usuario el 30-dic):** el PDF y el Excel se generan en español o en inglés según el idioma
activo en la plataforma; los textos de arriba son la versión en español.

Decisiones mías sobre lo que el ejemplo no resuelve:

- **Varios equipos:** el ejemplo es de un solo equipo (un «Jefe de equipo»). Con varios, un concentrado por equipo, cada
  uno con su jefe, y antes un concentrado total del proyecto. El PDF diario es por equipo (un diario = un equipo).
- **Standby por material u otro motivo:** la base tiene cuatro motivos (clima, cliente, material, otro) y el formato dos
  columnas. Se agrega la columna «Standby otros» solo cuando haya minutos de material u otro.
- **Desglose por técnico** (pedido del usuario): después del concentrado, tabla Técnico (nombre completo) · Días que
  estuvo · horas por concepto · Total, para reflejar los cambios de integrante.
- **Estado de la semana:** si no está firmada, el PDF lleva la marca «Sin firma del cliente» en el encabezado; si lo
  está, «Autorizaciones» muestra nombre, fecha y firma del cliente.
- Horas‑persona = minutos del reporte × integrantes de la cuadrilla de ese día (coincide con el ejemplo: 9:11:22 × 3 =
  27:34:06).

### Excel de horas (diario y semanal)

Columnas iguales a las del concentrado del PDF. Reglas del usuario:

- Si el proyecto tiene **2 o más integrantes**, el libro lleva:
  - el **concentrado total del equipo**; con **varios equipos, una hoja por equipo**;
  - el **concentrado de horas por cada miembro del equipo**, con su **nombre completo**.
- (Lectura mía; no hubo formato de Excel) el concentrado por miembro va en la misma hoja de su equipo, debajo del
  total; con un solo integrante basta el concentrado del equipo. El Excel del diario lleva las filas de la cronología y
  el reparto por miembro de ese día; el del semanal, una fila por día.
- **Dónde se descarga:** botones «Descargar PDF» y «Descargar Excel» en el detalle del diario y en el detalle de la
  semana. Se generan en el navegador con los datos que la persona ya puede ver (sin funciones nuevas en la base); el PDF
  lleva texto real, no una imagen de la pantalla.
- **Horas de cada miembro (decidido por el usuario, 30-dic):** la suma de horas del día de un equipo se **divide en
  partes iguales entre el número de integrantes** de ese día. Con los datos de la base: el total del equipo en un día es
  horas‑persona (horas del reporte × integrantes de la cuadrilla de ese día, `daily_report_crew`) y a cada integrante le
  toca total ÷ integrantes, es decir, las horas del reporte. No se capturan horas distintas por persona.
- **Cambio de integrante (decidido por el usuario):** al técnico que sale se le cuentan las horas hasta el último día que
  estuvo; al que entra, desde su primer día. El semanal muestra **el nombre de cada técnico y los días de esa semana en
  que estuvo**, con sus horas. Sale directo de la cuadrilla de cada diario (una persona aparece solo en los días en que
  figuró en la cuadrilla).
- (Límite, decisión mía) La cuadrilla se guarda por día, no por hora: si el relevo ocurre a media jornada y ambos figuran
  en la cuadrilla de ese día, las horas de ese día se reparten en partes iguales entre todos los que figuran.
- El detalle del semanal en pantalla también lleva este desglose por técnico (nombre, días y horas), no solo el Excel.

Estado técnico: el proyecto ya incluye `jspdf` (sin uso en `src`); no hay librería de Excel — se agrega una (decisión
del constructor, con `npm audit` limpio).

## Lo que queda al constructor

- Forma de las consultas y nombres internos; reutilizar o extender `computePending` frente a escribir una función hermana.
- Cómo saber en el front que la cuenta es planner (rol efectivo `planner_palas` / `planner_mtto`), ya que no hay un
  permiso `modulo:accion` para reabrir ni para la nota; la base es la autoridad y un rechazo se muestra como error.
