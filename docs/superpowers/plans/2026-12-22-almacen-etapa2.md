# Etapa 2 — Almacén: asignación inicial y consumo de campo en Mi panel — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En Mi panel de Almacén: asignar material a cada equipo al inicio del proyecto, ver asignado/consumido/restante por equipo, ver el consumo de la semana y descargar en Excel el consumo de campo con el formato de la hoja CONSUMO_REPARACION.

**Architecture:** La base ya tiene los movimientos a equipos (`team_material_movements` + `team_material_movement_items`), la vista `team_material_balance` y `material_weekly_control`. Solo falta la vista de consumo de campo `repair_material_consumption_v` (se borró el 18-dic), que se rehace sobre `repair_material_consumptions` (tabla de la app). El front agrega una sección «Material por equipo» con diálogo de asignación, ajusta el control semanal y reutiliza la exportación de `src/lib/materialConsumption.js` (`write-excel-file`).

**Tech Stack:** PostgreSQL 17 (propuesta + prueba `DO $$ … ASSERT`), React 18 + Vite, Vitest + RTL, Supabase JS, `write-excel-file`.

**Spec:** `docs/superpowers/specs/2026-12-22-almacen-consumo-design.md` (aprobado 2026-12-22).

## Global Constraints

- Mismos que `docs/superpowers/plans/2026-12-22-portal-correcciones-etapa1b.md`: textos en español con `tx('…')` y entrada en `src/i18n/literals.en.json`; archivo nuevo con `tx()` en `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`; colores solo con tokens y archivo nuevo de UI en `MIGRATED_FILES` de `src/test/no-raw-colors.test.js`; mocks Proxy en línea como `src/data/repositories/projects.test.js:6-33`; SQL solo en `supabase/proposals/` + `docker/local-db/tests/` aplicado en `avances-norm-db`, nunca en la nube; pruebas `BEGIN; … ROLLBACK;` con `set_config('request.jwt.claims', …)` + `SET LOCAL ROLE authenticated`; commits por ruta en español terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push.
- Siguiente número de prueba: **82**. Rama `feat/portal-etapa1b`.
- Columnas del Excel de consumo, en este orden exacto: `Fecha, Semana, Año, Reparador, Parque Eólico, Turbina, Tipo de Daño, N° Informe, ID, Consumo Reparacion, Unidad, Descripcion, Comentarios, Lote/Serie`.
- Semana ISO lunes a domingo, sobre la fecha local `America/Mexico_City` de `recorded_at`. Consumos anulados (`voided`) nunca cuentan.
- Sin apartado en el menú; todo en Mi panel del rol `almacen`. `MaterialConsumptionPage` no se conecta al menú.
- Las existencias viven en ODOO: `business_parameters.inventory_overdraw_blocked` se queda en 0.

## Review Focus

1. **Equipo sin técnicos activos:** el diálogo de asignación no puede guardar (no hay quién reciba) → mensaje «Este equipo no tiene técnicos activos» y botón deshabilitado, nunca error de la base. → T3.
2. **Consumo de un material nunca asignado al equipo:** aparece en la tarjeta con Asignado 0 y Excedido, no se esconde. → T2 (la vista de saldo ya lo da; el repositorio no debe filtrarlo).
3. **Rango del Excel sin consumos:** descarga un archivo con solo encabezados, sin error. → T2.
4. **Semana que cruza año** (28-dic-2026 a 03-ene-2027, semana 53): Semana y Año salen 53 y 2026 para el 31-dic y 53/2026 para el 02-ene (ISO), igual en la vista y en el Excel. → T1.
5. **Doble clic en Guardar asignación:** una sola asignación. → T3.

---

### Task 1 (SQL): vista de consumo de campo — `alm_06_vista_consumo_de_campo` + prueba 82

**Files:**
- Create: `supabase/proposals/alm_06_vista_consumo_de_campo.sql`
- Test: `docker/local-db/tests/82_alm_06_vista_consumo_de_campo.sql`

**Interfaces:**
- Produces (para T2): vista `public.repair_material_consumption_v` (`security_invoker = true`, `GRANT SELECT TO authenticated`, sin anulados) con columnas: `id, recorded_on date` (fecha local), `iso_year int, iso_week int, project_id, project_code, project_name, team_id, team_name` («Sin equipo» si el técnico no tiene `team_id` activo en ese proyecto), `repairer` (nombre completo del colaborador que registró), `wind_farm` (nombre del parque del proyecto), `turbine` (nombre del aerogenerador), `damage_id, report_no` (`repair_damages.repair_number`), `damage_type` (nombre del catálogo), `material_id, material_code, material_name, blade_category` (grupo del material), `unit, quantity, lot_serial, comment`.

- [ ] **Step 1: Prueba 82** (datos propios en la transacción, como `docker/local-db/tests/78_per_11_cliente_columnas_permitidas.sql`: en `PE-0001-26`, equipo `d0d00000-…-0001`, técnico de ese equipo; tres consumos: uno normal hoy, uno `voided`, uno con `recorded_at = '2026-12-31 23:30-06'` y otro con `'2027-01-02 10:00-06'`):
  - T1 columnas exactas de la vista y `security_invoker`.
  - T2 como `almacen@`: aparecen los consumos de la prueba excepto el anulado; `team_name` = nombre del equipo; `report_no` y `damage_type` del daño.
  - T3 semana: el del 31-dic → `iso_year=2026, iso_week=53`; el del 02-ene → `iso_year=2026, iso_week=53`; un `recorded_at` de `'2026-12-22 23:30-06'` (05:30 UTC del 23) → `recorded_on = '2026-12-22'`.
  - T4 consumo de un técnico sin equipo en el proyecto → `team_name = 'Sin equipo'`.
  - T5 como `client@`: 0 filas (per_11 ya le quita `repair_material_consumptions`).
  - T6 `business_parameters.inventory_overdraw_blocked` = 0 (o ausente).
- [ ] **Step 2:** Prueba sola → FAIL (vista inexistente).
- [ ] **Step 3: Propuesta** (encabezado como `per_12`, idempotente con `CREATE OR REPLACE VIEW`).
- [ ] **Step 4:** En seco propuesta + prueba → verde; aplicar; `notify pgrst, 'reload schema'`; correr 82, 78 y 81 aplicadas.
- [ ] **Step 5: Commit** `feat(db): alm_06 vista de consumo de campo para Almacén (solo Docker)`.

---

### Task 2: repositorio de Almacén y Excel de consumo

**Files:**
- Modify: `src/data/repositories/warehouseRepository.js`, `src/lib/materialConsumption.js`
- Test: `src/data/repositories/warehouse.test.js`, `src/lib/materialConsumption.test.js`, `src/pages/operations/material-consumption-page.test.jsx` (solo si rompe por el cambio de columnas)

**Interfaces:**
- Consumes: vista de T1; vistas existentes `team_material_balance(team_id, project_id, team_name, material_id, code, material_name, unit, received, sent, consumed, balance, exceeded)`; tablas `project_teams`, `projects_backoffice`, `project_technicians`, `collaborators`, `materials`, `team_material_movements`, `team_material_movement_items`.
- Produces (para T3), en `getWarehouseRepository()`:
  - `listTeamBalances(): Promise<TeamBalanceProject[]>` — proyectos con `status in ('programado','en_ejecucion','pausado')`, todos sus equipos activos (aunque no tengan movimientos) con sus renglones de `team_material_balance`. `TeamBalanceProject = { projectId, projectCode, projectName, teams: Array<{ teamId, teamName, rows: Array<{ materialId, code, name, unit, assigned, consumed, remaining, exceeded }> }> }` (`assigned = received − sent`).
  - `listTeamMembers(teamId): Promise<Array<{ collaboratorId, fullName }>>` — técnicos activos del equipo.
  - `listCatalog(): Promise<Array<{ id, code, name, unit }>>` — materiales activos con unidad, por código.
  - `assignMaterial({ teamId, receivedBy, movedOn, items: Array<{ materialId, quantity }> }): Promise<void>` — `kind = 'asignacion'` si el equipo no tiene ninguna asignación previa, si no `'adicional'`; `recorded_by` = usuario actual; renglones con `line_no` 1..n. Error de la base → `Error(mensaje de la base)`.
- Produces en `src/lib/materialConsumption.js`:
  - `DETAIL_COLUMNS` = las del Global Constraints, en ese orden; `detailRow` usa `recorded_on, iso_week, iso_year, repairer, wind_farm, turbine, damage_type, report_no, material_code, quantity, unit, material_name, comment, lot_serial`.
  - `fetchConsumptions(supabase, { from, to, projectId, … })` filtra `recorded_on` (`gte from`, `lte to`) y `project_id`; orden `recorded_on desc, material_code, id`.
  - `exportConsumptionExcel({ from, to, projectId }): Promise<void>` — consulta y escribe el libro `consumo-materiales-<from>-a-<to>.xlsx` con `DETAIL_COLUMNS`; sin filas → solo encabezados.

- [ ] **Step 1: Pruebas que fallan:** `warehouse.test.js`: `listTeamBalances` incluye un equipo sin movimientos con `rows: []`, calcula `assigned = received − sent`, conserva un renglón con `received = 0` y `consumed > 0` (`exceeded: true`), descarta proyectos finalizados; `assignMaterial` en un equipo sin asignación previa inserta `kind 'asignacion'` y en uno con previa `'adicional'`, renglones con `line_no` 1,2; error de la base → rechaza con su mensaje. `materialConsumption.test.js`: encabezados exactos del Excel; `detailRow` en ese orden; `fetchConsumptions` con `{from:'2026-12-21', to:'2026-12-27', projectId:'p1'}` aplica `gte('recorded_on','2026-12-21')`, `lte('recorded_on','2026-12-27')`, `eq('project_id','p1')`; exportar sin filas escribe solo la fila de encabezados (mock de `write-excel-file/browser`).
- [ ] **Step 2:** `npx vitest run src/data/repositories/warehouse.test.js src/lib/materialConsumption.test.js` → FAIL.
- [ ] **Step 3: Implementar.** Ajustar `MaterialConsumptionPage` y su prueba solo lo necesario para que siga compilando con las columnas nuevas (no se conecta al menú).
- [ ] **Step 4:** Mismos archivos + `src/pages/operations/material-consumption-page.test.jsx` → PASS; `npm run lint`; `npx vitest run` completo (línea base 119 archivos / 1770).
- [ ] **Step 5: Commit** `feat(almacén): repositorio de asignaciones por equipo y Excel de consumo con el formato de Almacén`.

---

### Task 3: Mi panel de Almacén

**Files:**
- Create: `src/pages/panel/sections/WarehouseTeamsSection.jsx`, `src/pages/panel/sections/AssignMaterialDialog.jsx`
- Modify: `src/pages/panel/sections/WarehouseWeekSection.jsx`, `src/pages/panel/panelSections.js` (`almacen`: `follow: ['warehouse_teams', 'warehouse_week']`, `SECTION_IDS`), `src/pages/panel/sectionRegistry.jsx`
- Test: `src/pages/panel/sections/warehouse-teams.test.jsx`, `src/pages/panel/sections/assign-material-dialog.test.jsx` (nuevos), `src/pages/panel/sections/warehouse-week.test.jsx`, `src/pages/panel/panelSections.test.js`, `src/pages/panel/my-panel.test.jsx`

**Interfaces:**
- Consumes: T2 (`listTeamBalances`, `listTeamMembers`, `listCatalog`, `assignMaterial`, `exportConsumptionExcel`); `isoWeekStart`, `shiftWeek`, `isoWeekLabel` de `src/lib/isoWeek.js`.

- [ ] **Step 1: Pruebas que fallan:**
  - `warehouse-teams.test.jsx`: título «Material por equipo»; un bloque por proyecto (código y nombre) y una tarjeta por equipo con columnas `Material, Unidad, Asignado, Consumido, Restante`; restante negativo muestra «Excedido»; equipo sin renglones muestra «Sin material asignado» y su botón «Asignar material»; botón «Asignar material» abre el diálogo y, al guardar, recarga; sin proyectos → «No hay proyectos activos»; error → mensaje y «Reintentar».
  - `assign-material-dialog.test.jsx`: «Agregar renglón» añade renglón; material repetido o cantidad ≤ 0 deshabilita Guardar con su mensaje; «Recibe» lista los técnicos del equipo; equipo sin técnicos → «Este equipo no tiene técnicos activos» y Guardar deshabilitado; fecha por defecto hoy y no admite futura; doble clic en Guardar → una llamada a `assignMaterial`; error → toast con el mensaje y el diálogo sigue abierto con lo capturado.
  - `warehouse-week.test.jsx`: columnas `Equipo, Material, Asignado en la semana, Consumido` (ya no «Recibido» ni «Enviado»); botón «Descargar Excel» llama `exportConsumptionExcel({ from: <lunes>, to: <domingo>, projectId: undefined })` de la semana seleccionada; mientras descarga, deshabilitado; error → mensaje.
  - `panelSections.test.js` / `my-panel.test.jsx`: almacen ve «Material por equipo» y «Control semanal de material».
- [ ] **Step 2:** `npx vitest run src/pages/panel` → FAIL.
- [ ] **Step 3: Implementar** con los componentes de las secciones existentes (`DocEvidenceSection`, `HsePendingSection`) como patrón; registrar archivos nuevos en `FILES` y `MIGRATED_FILES`.
- [ ] **Step 4:** `npx vitest run src/pages/panel src/i18n src/test` → PASS; lint; suite completa.
- [ ] **Step 5: Commit** `feat(almacén): Mi panel con material por equipo, asignación inicial y Excel de consumo`.

---

### Task 4: datos de prueba, verificación y entrega

**Files:**
- Create: `docker/local-db/seed_ficticio_etapa2.sql`
- Modify: `docs/ENTREGA.md`

- [ ] **Step 1: Seed** (idempotente, ids `2a000000-…`, ASSERT final): en el equipo demo `d0d00000-…-0001` de `PE-0001-26`, una asignación de 3 materiales del catálogo (hace 10 días, `recorded_by` = `almacen@vindgroup.test`, recibe el técnico activo del equipo) y 5 consumos de campo `source 'app'` en daños de `PE-0001-26` distribuidos en la semana actual y la anterior, uno de ellos que excede lo asignado. Correrlo dos veces → mismos conteos.
- [ ] **Step 2:** Navegador `http://localhost:5175` como `almacen@vindgroup.test` / `local-dev`: Mi panel muestra la tarjeta del equipo demo con Asignado/Consumido/Restante y un Excedido; asignar 1 material al equipo de `PE-0004-26` y ver que aparece; control semanal con «Asignado en la semana»; «Descargar Excel» descarga un archivo (verificar en la red/consola que se generó sin error). Captura de cada paso.
- [ ] **Step 3:** `docs/ENTREGA.md`: etapa 2 hecha en §5 (qué entrega, propuesta alm_06 y prueba 82, seed nuevo en el orden de seeds, siguiente número 83). Commit `docs: entrega con la etapa 2 (almacén)`.
