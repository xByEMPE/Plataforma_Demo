# per_12: el cliente lee las inspecciones viejas sin datos internos — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El cliente deja de recibir, por cualquier camino, los nombres y correos del personal de las inspecciones viejas y los aerogeneradores no aprobados (y sus palas, capturas y hallazgos); las pantallas del cliente siguen funcionando.

**Architecture:** Igual que per_11. `projects` tiene columnas de personal → el cliente pierde su lectura directa y lee la vista `public.client_inspections` con columnas permitidas. `turbines`, `blades`, `captures` y `findings` no tienen columnas de personal → solo se restringen por fila: el cliente ve únicamente aerogeneradores con `status = 'Aprobado'` y lo que cuelga de ellos. Las RPC `get_project_map_data` y `get_project_progress` son SECURITY INVOKER y leen solo esas cuatro tablas, así que quedan filtradas solas. El front del cliente cambia cada lectura de `projects` por la vista. El cliente no escribe en estas tablas (las políticas de escritura exigen `inspections:write` o personal activo asignado).

**Tech Stack:** PostgreSQL 17 (propuesta + prueba `DO $$ … ASSERT`), React 18 + Vite, Vitest + RTL, Supabase JS.

**Spec:** `docs/superpowers/specs/2026-12-21-portal-correcciones-etapa1b-design.md`, decisiones 8 y 10.

## Global Constraints

- Los mismos de `docs/superpowers/plans/2026-12-22-portal-correcciones-etapa1b.md` (tx()/literals.en.json, tokens, mocks Proxy en línea, SQL solo en `supabase/proposals/` + `docker/local-db/tests/` aplicado en `avances-norm-db`, nunca en la nube; pruebas `BEGIN; … ROLLBACK;` con `set_config('request.jwt.claims', …)` + `SET LOCAL ROLE authenticated`; commits por ruta en español terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push).
- Siguiente número de prueba: 81. La propuesta lleva el preflight de deriva como per_11 (se salta si ya está aplicada).
- Rama `feat/portal-etapa1b`.

## Review Focus

1. **Embebidos:** `turbines?select=*,projects(*)` o `findings?select=*,captures(*,blades(*,turbines(*)))` como cliente no deben traer columnas de personal ni aerogeneradores sin aprobar.
2. **RPC del mapa y del avance** como cliente: solo aerogeneradores aprobados.
3. **Pantallas del cliente con un proyecto sin aerogeneradores aprobados:** listas vacías con su texto, nunca error.
4. **Personal sin cambios:** planner_palas/supervisor siguen leyendo `projects` completo y todos los aerogeneradores.

---

### Task 1 (SQL): `per_12_cliente_inspecciones_viejas` + prueba 81

**Files:**
- Create: `supabase/proposals/per_12_cliente_inspecciones_viejas.sql`
- Test: `docker/local-db/tests/81_per_12_cliente_inspecciones_viejas.sql`

**Interfaces:**
- Produces (para T2): vista `public.client_inspections` (security_barrier, dueño postgres, defaults revocados, `GRANT SELECT TO authenticated`): `id, name, client, wind_farm, wind_farm_id, project_type, status, turbine_count, turbine_model, start_date, end_date, created_at, lat, lon`. Filas: `projects` con `id IN (SELECT private.readable_project_ids())` y solo si `private.has_role('client')`. `status` de la inspección se conserva (es avance visible al cliente en el mapa de Mi panel, no actividad interna).

- [ ] **Step 1: Prueba 81** (estilo 78; datos propios en la transacción: un proyecto viejo con `project_access` del cliente, dos aerogeneradores —uno `Aprobado`, otro `En progreso`— cada uno con pala, captura y hallazgo; esperados calculados como postgres):
  - T1 columnas exactas de `client_inspections`; ninguna de `park_manager, park_manager_email, technical_lead, technical_lead_email, review_personnel, review_personnel_email, staff_list, contractor, created_by, storage_prefix, lps_metadata`; dueño, security_barrier y grants.
  - T2 como `client@`: `projects` → 0 filas; `client_inspections` → el proyecto de la prueba (y los de su `project_access`).
  - T3 como cliente: `turbines`, `blades`, `captures`, `findings` del proyecto → solo los del aerogenerador aprobado.
  - T4 como cliente: `get_project_map_data(p)` y `get_project_progress(p)` → solo `turbine_id` del aprobado.
  - T5 como cliente: UPDATE de `turbines.status` e INSERT en `findings` del proyecto → 0 filas / error de RLS.
  - T6 como `planner_palas@`: `projects` completo (con columnas de personal) y ambos aerogeneradores visibles.
- [ ] **Step 2:** Prueba sola en seco → FAIL (vista inexistente).
- [ ] **Step 3: Propuesta:** preflight de deriva (helpers `private.readable_project_ids`, `private.has_role`; condiciones actuales de `projects_select`, `turbines_select`, `blades_select`, `captures_select`, `findings_select` iguales a las de hoy, leídas de `pg_policies` el 22-dic; se salta si la vista ya existe) → vista → `projects_select`: condición actual `AND NOT (SELECT private.has_role('client'))` → `turbines_select`: `AND (NOT (SELECT private.has_role('client')) OR status = 'Aprobado')` → `blades_select`, `captures_select`, `findings_select`: en su subconsulta a `turbines t` añadir `AND (NOT (SELECT private.has_role('client')) OR t.status = 'Aprobado')`. Idempotente, con reversa documentada.
- [ ] **Step 4:** En seco propuesta + prueba → verde. Aplicar, recargar esquema de PostgREST, correr 76, 78, 81 aplicadas.
- [ ] **Step 5: Commit** `feat(db): per_12 el cliente lee las inspecciones viejas sin datos internos (solo Docker)`.

---

### Task 2: el front del cliente lee `client_inspections`

**Files:**
- Modify: `src/utils/projectFiltering.js` (`fetchFilteredProjects`, :12-42), `src/pages/shared/data/projects.js` (`getProjectById` :6, `getProjectHeaderById` :10, `getProjectByName` :13), `src/data/repositories/inspectionProjectsRepository.js` (`listInspectionProjects` :39), y sus llamadores del cliente: `src/pages/ReportsPortalPage.jsx` (:102), `src/pages/DashboardPage.jsx` (:79), `src/pages/reportViewer/hooks/useReportData.js` (:49), `src/pages/LpsViewerPage.jsx` (:53), `src/pages/damageEditor/hooks/useEditorData.js` (:25, :39)
- Test: `src/utils/project-filtering.test.js` (nuevo), `src/data/repositories/inspection-projects.test.js`, `src/pages/lps-viewer.test.jsx`, `src/pages/reports-portal-language.test.jsx`

**Interfaces:**
- Consumes: vista de T1.
- Produces: `projectsSource(isClient: boolean): 'client_inspections' | 'projects'` en `src/pages/shared/data/projects.js`; `getProjectById(id, { client = false } = {})`, `getProjectHeaderById(id, { client })`, `getProjectByName(name, { client })` usan `projectsSource(client)`; con `client`, `getProjectById` selecciona las columnas de la vista en vez de `*`. `fetchFilteredProjects(user, { client = false } = {})`: con `client`, lee `client_inspections` sin el embebido `project_access` y sin `fetchPeopleByIds` (`staffDetails = []`). `listInspectionProjects({ client = false } = {})` igual. Los llamadores pasan `isClient` de `usePermissions()`.

- [ ] **Step 1: Pruebas que fallan:** `project-filtering.test.js`: con `client` consulta `client_inspections`, no embebe `project_access` y no llama a `fetchPeopleByIds`; sin `client`, igual que hoy (`projects`, `*, project_access ( user_id )`). `inspection-projects.test.js`: `listInspectionProjects({client:true})` consulta `client_inspections`. `lps-viewer.test.jsx`: como cliente `getProjectHeaderById` lee `client_inspections`. `reports-portal-language.test.jsx`: el cliente llama `fetchFilteredProjects(user, { client: true })`.
- [ ] **Step 2:** Correr esos archivos → FAIL.
- [ ] **Step 3: Implementar** en los archivos listados; el personal no cambia en nada.
- [ ] **Step 4:** Mismos archivos → PASS; `npm run lint`; `npx vitest run` completo (línea base 118 archivos / 1760).
- [ ] **Step 5: Commit** `feat(cliente): las pantallas del cliente leen las inspecciones por la vista permitida`.

---

### Task 3: verificación

- [ ] **Step 1:** Como `client@vindgroup.test` en `http://localhost:5175`: Mis proyectos (filas de inspección con avance y Ver mapa), Mi panel (mapa), Portal de Reportes (proyectos y aerogeneradores aprobados), visor de reporte de un aerogenerador aprobado y visor LPS → cargan sin errores de consola. Con la sesión del cliente, `fetch` directo a `/rest/v1/projects?select=*` → `[]`; `/rest/v1/turbines?select=id,status` → solo `Aprobado`.
- [ ] **Step 2:** Como `planner_palas@`: Inspecciones de Palas y LPS muestran todo como antes.
- [ ] **Step 3:** `docs/ENTREGA.md`: per_12 (prueba 81) en §5 y siguiente número 82. Commit `docs: entrega con per_12`.
