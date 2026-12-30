# Reportes diarios del planner (30-dic-2026) — diseño

Rama: `planner` (solo vista del planner). Primer módulo de tres acordados el 30-dic, en este orden: **reportes diarios →
reporte semanal → planeación (Gantt)**. Cada uno lleva su propio diseño y plan. Aprobado por el usuario el 30-dic
(«Sí, adelante»; la definición de «pendiente»: «sí está bien»).

## Intención

El planner da seguimiento diario a sus proyectos sin salir de la plataforma: ve qué equipos deben reportes y puede abrir
cualquier reporte diario para consultarlo. Hoy las tres superficies muestran «En desarrollo» o datos inventados.

## Decisiones del usuario

- **«Pendiente»** = un equipo activo de un proyecto activo **no cerró su reporte de un día laborable ya pasado**: no lo
  abrió (falta), lo dejó `OPEN` o quedó `INCOMPLETE`. **Hoy no cuenta** hasta que termina el día.
- **Responsivo en todos los teléfonos y opciones simples de usar** (pedido expreso del 30-dic). Aplica a los tres módulos.
- Hacer responsivo **todo el sistema** es un apartado aparte, fuera de esta rama (toca vistas de otros departamentos).

## Metas / no metas / anti-metas

- Metas: las tres superficies de abajo leyendo de la base, usables con una mano en un teléfono de 360 px, con pruebas.
- No metas: PDF del reporte; ajustar/corregir horas (la base ya tiene `daily_report_adjustments`, pantalla aparte); firmas;
  la captura del técnico (rama del técnico); el reporte semanal y sus estados (módulo siguiente); cambios de esquema o RLS.
- Anti-metas: tablas anchas con desplazamiento horizontal en teléfono; más de dos filtros a la vista; mostrar reportes de
  proyectos que el planner no ve (la RLS ya lo impide: no se rodea con RPC `SECURITY DEFINER`).

## Restricciones (lo que ya existe)

- Tablas (app_02): `daily_reports` (única por `project_id, team_id, report_date`; `status` OPEN/CLOSED/INCOMPLETE;
  `is_non_working_day`), `daily_report_crew`, `daily_report_milestones`, `daily_report_segments`, `photos`
  (`context = 'DAILY_REPORT'`, bucket `field-photos`). Vistas con ajustes ya aplicados (hrs_01):
  `daily_report_segments_effective` y `daily_report_time_totals_effective` — **se lee de estas**, no de las tablas crudas.
- Lectura: política `daily_reports_select` (per_07) = permiso `field_reports:read` + proyecto visible. Solo lectura aquí.
- Días laborables: `projects_backoffice.work_weekdays` (1 = lunes … 7 = domingo; por omisión lun–vie,
  `projectWorkday.js`), `start_date`/`end_date` y `time_zone` del proyecto.
- Front: React + Vite en JSX (no TS en este repo), textos con `tx()`, colores por tokens (`no-raw-colors`), patrón de
  repositorio en `src/data/repositories`, estados con `PageState`/`Skeleton`/`EmptyState`, tarjetas `BentoCard`.
- `src/pages/operations/reports/DailyReportsPage.jsx` hoy es un mockup sobre `src/data/fixtures/dailyReports.fixture.js`.

## Enfoques considerados

- **Cálculo de pendientes.** (a) En el front: se piden los proyectos activos de la línea, sus equipos y los reportes de
  la ventana, y una función pura arma «equipo × día laborable esperado» y resta los cerrados — **elegido**: sin migración,
  fácil de probar con vitest, y el volumen es chico (≤ 8 proyectos × pocos equipos × 7 días). (b) RPC en la base —
  descartado por ahora: obliga a migración y prueba SQL para una lista de solo lectura; se reconsidera si el semanal la
  necesita. (c) Vista SQL — mismo costo que (b) sin ventaja.
- **Detalle del reporte.** (a) Ruta propia dentro del proyecto — **elegido**: en teléfono es una pantalla completa con
  «Atrás», se puede compartir el enlace y el panel puede apuntar a ella. (b) Diálogo modal — descartado: en teléfono un
  modal largo con fotos se desplaza mal. (c) Fila que se expande — descartado: demasiado contenido para una lista.
- **Pantalla de Operaciones › Reportes.** Reescribir sobre los mismos componentes de la pestaña (lista + detalle) en vez
  de conectar la tabla ancha del mockup — elegido: una sola lista que mantener y cabe en teléfono.

## Diseño

### 0. Datos — `src/data/repositories/dailyReportsRepository.js` (nuevo)

- `listReports({ projectId?, from, to, line? })` → reportes con nombre de proyecto, nombre de equipo, estado, fecha,
  `technician_count` y total de minutos (de `daily_report_time_totals_effective`). Orden: fecha descendente, equipo.
- `getReport(id)` → encabezado + cuadrilla + segmentos efectivos + totales efectivos + hitos + fotos (URL firmada del
  bucket `field-photos`, generada al abrir el detalle).
- `listPending({ line, today })` → usa `listProjects({ group: 'activos', line })`, equipos activos y `listReports` de la
  ventana; delega en la función pura.
- Función pura `computePending(projects, teamsByProject, reports, today)` (archivo propio, sin Supabase):
  - Ventana: los **7 días naturales anteriores a hoy** (hoy excluido), recortada a `[start_date, end_date]` del proyecto.
  - Día esperado: su día de la semana está en `work_weekdays`. «Hoy» se calcula en la `time_zone` del proyecto.
  - **Festivos del proyecto** (decisión mía tras la revisión): las fechas de `project_non_working_days` no son días
    esperados, igual que en `private.kpi_business_days`. Son una entrada más de la función.
  - **Fechas del equipo** (decisión mía): la ventana se recorta además a `[mobilized_on, demobilized_on]` de
    `project_teams` cuando existen; un equipo no debe días anteriores a su movilización ni posteriores a su salida. Un
    equipo ya inactivo (`is_active = false`) no aparece.
  - Por cada equipo activo y día esperado: sin reporte → `FALTA`; `OPEN` → `ABIERTO`; `INCOMPLETE` → `INCOMPLETO`;
    `CLOSED` → no es pendiente. Un reporte con `is_non_working_day = true` cerrado tampoco es pendiente; si está
    `OPEN` o `INCOMPLETE` sí lo es (decisión mía).
  - **Alcance** (decisión mía): todos los proyectos activos visibles de la línea del rol (`PANEL_BY_ROLE[rol].line`), no
    «solo los míos»; se recorren todas las páginas de `listProjects`, no solo la primera. El tope de 8 es solo de tarjetas
    mostradas.
  - Solo proyectos con la app de campo activa (`field_app` no nulo): los demás no generan reportes y no deben «deber».
  - Salida: por proyecto → por equipo → lista de `{ date, kind }`; proyectos sin pendientes no aparecen.

### 1. Mi panel › «Reportes diarios pendientes» (`planner_daily`)

Componente nuevo `src/pages/panel/sections/PlannerDailySection.jsx`, registrado en `sectionRegistry.jsx` en lugar del
placeholder (y se quita `planner_daily` de `PLACEHOLDER_TEXTS`).

```
Reportes diarios pendientes
┌──────────────────────────────────────┐
│ La Ventosa · Reparación 2026         │
│ PE-0012-26                           │
│  Cuadrilla A   Falta: lun 28, mar 29 │
│  Cuadrilla B   Incompleto: mar 29    │
│                       Ver reportes › │
└──────────────────────────────────────┘
```

- Una tarjeta por proyecto (máx. 8, como `ProjectsProgressSection`; si hay más, enlace «Ver todos» a Operaciones ›
  Reportes). Toda la tarjeta es un enlace a `/operaciones/proyectos/:id/diarios`.
- Por equipo, los días agrupados por tipo: «Falta: …», «Abierto: …», «Incompleto: …». Fechas cortas («lun 28»).
- Vacío: «Todo al día. No hay reportes diarios pendientes.» Cargando y error con `PageState` (reintentar).

### 2. Proyecto › pestaña «Reportes diarios»

Componente `ProjectDailyReportsTab` en `src/pages/operations/projects/`; `ProjectDetailPage` lo monta cuando
`active === 'diarios'` (deja de usar `ProjectPendingTab` para esa pestaña).

- Lista agrupada por fecha (más reciente primero). Cada fila: equipo, etiqueta de estado (Cerrado / Abierto /
  Incompleto, con color por token y texto, nunca solo color), técnicos del día y horas totales.
- Arriba, los días pendientes del proyecto (mismo cálculo) como aviso breve: «Faltan 2 reportes: lun 28, mar 29».
- Carga por tramos de 14 días con botón «Ver días anteriores» (sin paginador numérico).
- Tocar una fila abre el detalle en `/operaciones/proyectos/:id/diarios/:reportId` (ruta nueva en `appRoutes.jsx`, mismo
  permiso que el detalle del proyecto + `field_reports:read`).

**Detalle del reporte** (`DailyReportDetail`), solo lectura, en este orden:
1. Encabezado: fecha, equipo, estado, «Cerrado sin conexión» si aplica.
2. Horas por concepto: Traslado, Trabajo, Standby, Horas extra, Total (de los totales efectivos).
3. Cuadrilla: nombre, puesto y rol del día (Principal / Ayudante / Integrante).
4. Línea del día: hitos con hora y aerogenerador; motivo si es standby.
5. Fotos: cuadrícula de miniaturas (2 columnas en teléfono), se amplían al tocar.

### 3. Operaciones › Reportes (`/operaciones/reportes`)

`DailyReportsPage` se reescribe sobre el repositorio y los mismos componentes de lista. Dos filtros: **Proyecto**
(`SearchableSelect`, «Todos» por omisión) y **Semana** (anterior / siguiente, semana actual por omisión). Cada fila lleva
además el nombre del proyecto. Arriba de la lista, un bloque **«Pendientes»** (decisión mía tras la revisión) con las
mismas tarjetas del panel, sin tope, para la línea del rol y filtrado por el proyecto elegido; no depende de la semana
(siempre son los últimos 7 días). Es a donde llega «Ver todos» del panel. La parte «semanal» de esa pantalla queda con «En desarrollo» hasta el módulo siguiente.
Se elimina el fixture cuando ya nada lo use.

### Teléfono y sencillez (regla para las tres superficies)

- Móvil primero: una columna de tarjetas apiladas; desde `sm`/`md` se acomoda en columnas. Nada de `<table>` en < `md`.
- Sin desplazamiento horizontal a 360 px; áreas táctiles ≥ 44 px; texto truncado con `truncate` donde haga falta.
- Máximo dos filtros visibles; sin menús anidados; cada pantalla tiene una sola acción principal evidente.
- Prueba: cada componente se prueba con vitest + Testing Library (estados: cargando, vacío, error, con datos) y
  `computePending` con casos de borde (fin de semana, inicio/fin del proyecto, hoy excluido, día no laborable, proyecto
  sin app de campo). Verificación visual a 360 px y en escritorio en el navegador.

## Lo que queda al constructor

- Nombres internos, forma exacta de las consultas (una con joins o varias), y reutilizar o no piezas del mockup actual.
- El formato corto de fecha, usando la utilidad de fechas que ya tenga el proyecto.
- Si el proyecto de pruebas no tiene reportes, sembrar datos locales para la verificación visual (no en la nube).
