# Correcciones del planner — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Servicio y Parque con búsqueda; un técnico no puede estar en dos proyectos con fechas cruzadas; los proyectos de
Palas quedan «Borrador» hasta «Terminar» y se pueden descartar.

**Architecture:** La base es la autoridad: disparadores y RPC en dos propuestas (`ops_12`, `ops_13`) con su prueba SQL en
Docker. El front (React) consulta la RPC de técnicos ocupados en el paso 4, crea los proyectos de Palas como borrador,
los termina con «Terminar»/«Enviar a planeación» y ofrece «Descartar borrador» en el detalle.

**Tech Stack:** React + Vite, Vitest + Testing Library, Supabase/PostgREST, Postgres 17 (Docker `avances-norm-db`).

**Spec:** `docs/superpowers/specs/2026-12-29-correcciones-planner-design.md`

## Global Constraints

- Rama `planner`; solo vista del planner. Nada se sube a la repo; nada se aplica en la nube sin aprobación del usuario.
- SQL: `supabase/proposals/<nombre>.sql` con `BEGIN … COMMIT` + prueba `docker/local-db/tests/NN_*.sql` (BEGIN…ROLLBACK,
  impersonación `set_config('request.jwt.claims', …)` + `SET LOCAL ROLE authenticated`). En seco:
  `(sed 's/^COMMIT;$/-- (en seco)/' PROP; sed 's/^BEGIN;$//' TEST) | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -`;
  aplicar y `notify pgrst, 'reload schema'`. Nunca correr las pruebas 07/14/15/16.
- Front: textos con `tx()` y su entrada en `src/i18n/literals.en.json`; archivos nuevos con texto en `FILES` de
  `src/i18n/frontend-por-rol-i18n.test.js`; componentes nuevos sin colores crudos y en `MIGRATED_FILES` de
  `src/test/no-raw-colors.test.js`. Mocks de supabase en línea (Proxy), como los tests vecinos.
- Estados: `workflow_state = 'BORRADOR'` (nuevo), `'EN_PLANEACION'`, `'POR_APROBAR_COMERCIAL'`, `'APROBADO'`.
- Vigente para el choque: `is_active` y `status in ('planificacion','programado','en_ejecucion','pausado')` y
  `archived_type is null`; rangos `[start_date, end_date]` inclusivos; sin alguna fecha no hay choque. Borradores cuentan.
- Error de choque: SQLSTATE `23P01`. Etiqueta de ocupado en el paso 4: «En {{codigo}} · {{fechas}}».
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; `git add` por ruta.
- Verificación final: `npx vitest run`, `npx eslint` sobre lo tocado, pruebas SQL 101 y 102 y las vecinas 49, 50, 76, 78,
  87, 90–100.

## Review Focus

1. Cambiar las fechas en el paso 3 de un proyecto que ya tiene técnicos → el paso 4 marca de inmediato a los que chocan
   con las fechas nuevas y la base no deja guardar un choque (prueba en Task 3 y Task 2-T4).
2. Dos planners asignan al mismo técnico a la vez en proyectos con fechas cruzadas → solo uno se guarda (candado por
   colaborador; prueba Task 2-T6 con dos inserciones en la misma transacción).
3. Un proyecto que ya tenía técnicos repetidos antes de `ops_12` se edita sin tocar fechas ni técnicos → se guarda
   (Task 2-T5).
4. Descartar un borrador con daños capturados en el paso 5 → desaparece todo; con trabajo de campo, se niega
   (Task 4-T4/T5).
5. Escribir en Servicio un texto con acentos o mayúsculas distintas («reparacion de PALAS») → aparece «Reparación de
   palas» (Task 1).

---

### Task 1: SearchableSelect en Servicio y Parque

**Files:**
- Create: `src/components/ui/SearchableSelect.jsx`
- Create: `src/components/ui/searchable-select.test.jsx`
- Modify: `src/pages/operations/projects/ProjectWizardSteps.jsx` (ServiceStep y LocationStep)
- Modify: `src/pages/operations/projects/project-wizard.test.jsx` (helper `choose`), `src/pages/operations/projects/location-step.test.jsx`
- Modify: `src/i18n/literals.en.json`, `src/i18n/frontend-por-rol-i18n.test.js`, `src/test/no-raw-colors.test.js`

**Interfaces:**
- Produces: `SearchableSelect({ id, value, options, onChange, placeholder, disabled = false, describedBy })` —
  `options: Array<{ value: string, label: string }>`, `onChange(value: string)`. Renderiza `input role="combobox"` con el
  `id` (la `<label htmlFor>` existente sigue funcionando), `aria-expanded`, `aria-controls`, `aria-activedescendant`; lista
  `role="listbox"` con `role="option"` y `data-value={value}`. Exporta también `normalize(text): string` (minúsculas, sin
  acentos, recortado).

- [ ] **Step 1: tests del componente** (`searchable-select.test.jsx`):
  - `filtra por subcadena sin acentos ni mayúsculas`: opciones `Reparación de palas`, `Inspección LPS`; escribir
    `reparacion de PALAS` → solo una opción visible con ese texto.
  - `elegir con clic llama onChange con el value y muestra la etiqueta`: clic en la opción → `onChange('s-rep')`; con
    `value="s-rep"` el input muestra `Reparación de palas`.
  - `teclado`: foco, `ArrowDown` ×2, `Enter` → `onChange` con la segunda opción; `Escape` cierra (`aria-expanded="false"`).
  - `sin coincidencias`: escribir `zzz` → texto `Sin coincidencias`.
  - `disabled`: input deshabilitado, no abre la lista.
  - `al salir sin elegir, vuelve a la etiqueta del value actual` (blur con texto a medias).
- [ ] **Step 2:** `npx vitest run src/components/ui/searchable-select.test.jsx` → FAIL (no existe).
- [ ] **Step 3:** implementar `SearchableSelect.jsx` (estado `query`/`open`/`active`; filtra con `normalize`; tokens
  `INPUT` de `@/lib/classes` para el campo y clases de tokens para la lista).
- [ ] **Step 4:** usar `SearchableSelect` en `ServiceStep` (`id="wz-service"`, placeholder `Elige un servicio`, opciones de
  `services`) y en `LocationStep` (`id="wz-park"`, placeholder `Elige un parque`, `disabled={parkLocked}`, `describedBy`
  igual que hoy, `onChange={onPark}`).
- [ ] **Step 5:** actualizar el helper `choose(label, value)` de `project-wizard.test.jsx`: si el campo tiene
  `role="combobox"`, enfoca, abre y hace clic en `[role=option][data-value="value"]`; si no, `fireEvent.change` como hoy.
  Mismo cambio en `location-step.test.jsx` (líneas con `getByLabelText('Parque')`).
- [ ] **Step 6:** `npx vitest run src/components/ui src/pages/operations/projects src/i18n src/test/no-raw-colors.test.js`
  → PASS. `npx eslint` sobre los archivos tocados → 0 errores.
- [ ] **Step 7:** commit `feat(portal): servicio y parque con búsqueda en el asistente`.

### Task 2: ops_12 — técnicos sin choque de fechas (base)

**Files:**
- Create: `supabase/proposals/ops_12_tecnicos_sin_choque_de_fechas.sql`
- Create: `docker/local-db/tests/101_ops_12_tecnicos_sin_choque_de_fechas.sql`

**Interfaces:**
- Produces: `public.technicians_busy(p_project uuid, p_start date, p_end date) RETURNS TABLE (collaborator_id uuid,
  project_id uuid, project_code text, start_date date, end_date date)` — `SECURITY DEFINER`, `search_path ''`; si el
  llamador no tiene `private.has_permission('projects','write')` → `42501`; con `p_start` o `p_end` nulos → sin filas;
  `p_project` puede ser nulo (alta); excluye `p_project`. `GRANT EXECUTE … TO authenticated`.
- Produces: `private.technician_conflicts(p_collaborator uuid, p_project uuid, p_start date, p_end date)` (misma salida,
  sin chequeo de permiso; la usan disparadores y RPC).
- Produces: disparador `BEFORE INSERT OR UPDATE OF is_active, project_id, collaborator_id` en `project_technicians`
  (solo si `NEW.is_active`): `pg_advisory_xact_lock(hashtext('tecnico:' || NEW.collaborator_id))`; si hay choque con las
  fechas del proyecto de `NEW.project_id` y ese proyecto es vigente → `23P01` «{{nombre}} ya está en {{codigo}} del
  {{inicio}} al {{fin}}».
- Produces: disparador `AFTER UPDATE OF start_date, end_date, status, is_active, archived_type` en `projects_backoffice`:
  para cada técnico activo, rechaza (`23P01`) solo los choques que existen con NEW y no existían con OLD.
- Al final: `RAISE NOTICE` con los choques que ya había (técnico, los dos códigos), sin corregirlos.

- [ ] **Step 1: prueba 101** (datos de Docker; crear dentro de la prueba dos proyectos de Palas con fechas
  2027-03-01→2027-03-31 (A) y 2027-03-15→2027-04-10 (B), uno 2027-05-01→2027-05-31 (C), y un técnico T activo):
  - T1 T en A; insertar T en B → `23P01` y el mensaje contiene el código de A; insertar T en C → ok.
  - T2 B pasa a `cancelado` → ya se puede insertar T en B; vuelve a `planificacion` → `23P01` (el AFTER UPDATE).
  - T3 mover C a 2027-03-20→2027-03-25 con T dentro → `23P01`; moverlo a junio → ok.
  - T4 `technicians_busy(B, '2027-03-15','2027-04-10')` como planner_palas → fila de T con el código de A;
    `technicians_busy(NULL, NULL, NULL)` → 0 filas; como cliente (`client@vindgroup.test`) → `42501`.
  - T5 choque previo: con el disparador apagado solo para preparar, dejar T en A y B; reactivar; `UPDATE` del nombre de B
    → ok; ampliar B para cruzar con C (donde está T) → `23P01`.
  - T6 dos inserciones de T en A y en B en la misma transacción → la segunda `23P01`.
  - T7 un proyecto sin `end_date` no choca con nada.
  - `\echo '101_ops_12: OK'` y `ROLLBACK`.
- [ ] **Step 2:** correr la prueba en seco con la propuesta → FAIL antes de escribir la propuesta (funciones inexistentes).
- [ ] **Step 3:** escribir `ops_12` (funciones, disparadores, RPC, grants, NOTICE de choques previos).
- [ ] **Step 4:** en seco → `101_ops_12: OK`; aplicar en Docker; correr 101 aplicada y las vecinas 76, 78, 87, 90–95 →
  OK.
- [ ] **Step 5:** commit `feat(db): un técnico no puede estar en dos proyectos con fechas cruzadas (ops_12)`.

### Task 3: técnicos ocupados en el paso 4 (front)

**Files:**
- Modify: `src/data/repositories/projectsRepository.js` (nuevo método; orden de `updateProject`)
- Modify: `src/pages/operations/projects/ProjectWizardPage.jsx`, `ProjectWizardSteps.jsx` (TeamStep), `TeamBoard.jsx`,
  `TechnicianPool.jsx`
- Test: `src/data/repositories/projects.test.js`, `src/pages/operations/projects/team-board.test.jsx`,
  `src/pages/operations/projects/project-wizard.test.jsx`
- Modify: `src/i18n/literals.en.json`

**Interfaces:**
- Consumes: `public.technicians_busy` (Task 2).
- Produces: `repository.listBusyTechnicians(projectId: string|null, start: string, end: string) →
  Promise<Record<collaboratorId, { code: string, start: string, end: string }>>` (un registro por técnico: el primer
  choque); sin fechas → `{}`.
- Produces: prop `busy` (mismo mapa) en `TeamStep` → `TeamBoard` → `TechnicianPool`.

- [ ] **Step 1: tests**
  - repo `listBusyTechnicians`: llama `rpc('technicians_busy', { p_project, p_start, p_end })` y arma el mapa; sin fechas
    no llama a la RPC.
  - team-board: técnico en `busy` y fuera del proyecto → fila sin `draggable`, etiqueta `En PE-0001-26 · 1 mar – 31 mar`,
    no cuenta en `Disponibles (n)`; `assign` de un ocupado no lo agrega (simular drop con su id).
  - team-board: técnico ya en el proyecto que además aparece en `busy` → se muestra con su equipo y una nota de choque, y
    se puede quitar.
  - wizard: al entrar al paso 4 con fechas, consulta `listBusyTechnicians(projectId|null, start, end)`; si cambian las
    fechas en el paso 3 y se vuelve al 4, consulta de nuevo.
  - wizard: al guardar, error de la base con `code: '23P01'` → se muestra su mensaje y el asistente sigue en el paso 4.
- [ ] **Step 2:** correr esos tests → FAIL.
- [ ] **Step 3:** implementar: método del repo; en `ProjectWizardPage` cargar `busy` cuando `step === 'team'` con
  `[project?.id ?? null, draft.startDate, draft.endDate]`; pasar `busy` hasta el pool; en `TechnicianPool` fila no
  arrastrable + etiqueta con fechas cortas (`d mmm`, como `shortDate`); en `TeamBoard.assign` ignorar ids ocupados que no
  estén ya en el proyecto; el mensaje `23P01` al guardar se muestra con el mismo aviso de error que hoy.
- [ ] **Step 4:** `updateProject`: quitar técnicos que salen **antes** del `update` del proyecto y agregar los nuevos al
  final (extraer de `syncTechnicians` la parte de bajas). Test del repo: el orden de llamadas es bajas → update →
  altas.
- [ ] **Step 5:** `npx vitest run src/data/repositories src/pages/operations/projects src/i18n` → PASS; eslint → 0.
- [ ] **Step 6:** commit `feat(portal): el paso 4 marca a los técnicos ocupados en otro proyecto`.

### Task 4: ops_13 — borrador y descartar borrador (base)

**Files:**
- Create: `supabase/proposals/ops_13_borrador_del_asistente.sql`
- Create: `docker/local-db/tests/102_ops_13_borrador_del_asistente.sql`

**Interfaces:**
- Produces: disparador `BEFORE UPDATE OF workflow_state` en `projects_backoffice`: de `BORRADOR` solo a `BORRADOR` o
  `EN_PLANEACION`; de otro estado a `BORRADOR` → rechazo (`22023`). Además `status` de un borrador no puede cambiar
  (`22023`).
- Produces: `public.discard_project_draft(p_project uuid) RETURNS void` — `SECURITY DEFINER`; exige
  `private.has_permission('projects','write')` y que el proyecto esté dentro del alcance de escritura del llamador (mismo
  predicado que el `USING` de la política `projects_backoffice_admin_write`); `FOR UPDATE`; si no es `BORRADOR` → `22023`;
  si hay trabajo de campo (`damage_day_progress`, `repair_process_runs`, `repair_photos`, `daily_reports` o `photos` del
  proyecto) → `42501`; borra en orden: hijos de daños, `repair_damages`, `project_technicians`, `project_team_turbines`,
  `project_teams`, `project_turbines`, `project_wind_farms`, y el proyecto; audita `PROJECT_DRAFT_DISCARDED` con el
  código. `GRANT EXECUTE … TO authenticated`.

- [ ] **Step 1: prueba 102** (como planner_palas en Docker):
  - T1 insertar proyecto Palas con `workflow_state='BORRADOR'` → ok; no aparece en la cola de comercial (consulta de ops_05).
  - T2 `BORRADOR` → `EN_PLANEACION` ok; `EN_PLANEACION` → `BORRADOR` → `22023`; borrador → `APROBADO` → rechazo.
  - T3 borrador con aerogeneradores, equipo, técnico y un daño (con zona) → `discard_project_draft` lo borra todo (0 filas
    en cada tabla para ese id) y queda la auditoría.
  - T4 con una fila en `damage_day_progress` → `42501` y no se borra nada.
  - T5 proyecto en `EN_PLANEACION` → `22023`; cliente → `42501`; planner de otra línea (planner_mtto) sobre uno de Palas →
    `42501`.
  - `\echo '102_ops_13: OK'` y `ROLLBACK`.
- [ ] **Step 2:** en seco sin propuesta → FAIL.
- [ ] **Step 3:** escribir `ops_13`.
- [ ] **Step 4:** en seco → OK; aplicar en Docker; correr 102 y las vecinas 87, 91–95, 101 → OK.
- [ ] **Step 5:** commit `feat(db): proyectos de palas en borrador hasta terminar y descartar borrador (ops_13)`.

### Task 5: borrador en el asistente, la lista y el detalle (front)

**Files:**
- Modify: `src/data/repositories/projectsRepository.js`, `src/data/repositories/projectLifecycle.js`
- Modify: `src/pages/operations/projects/ProjectWizardPage.jsx`, `ProjectDetailPage.jsx`,
  `src/components/ui/LifecycleStepper.jsx`
- Test: `src/data/repositories/projects.test.js`, `projects.logic.test.js`,
  `src/pages/operations/projects/project-wizard.test.jsx`, `project-detail.test.jsx`, `projects-list.test.jsx`
- Modify: `src/i18n/literals.en.json`

**Interfaces:**
- Consumes: `discard_project_draft` (Task 4).
- Produces: `createProject(draft, { asDraft: boolean })` — `asDraft` → `workflow_state: 'BORRADOR'`, si no
  `'EN_PLANEACION'`; `finishDraft(id) → Promise<void>` (PATCH `workflow_state='EN_PLANEACION'` donde
  `workflow_state='BORRADOR'`; 0 filas no es error); `discardDraft(id) → Promise<void>` (rpc `discard_project_draft`).
- Produces: `lifecycleOf({ status, code, commercialApprovedAt, workflowState })` → con `workflowState === 'BORRADOR'` y
  `status === 'planificacion'`: `{ id: 'planeacion', label: 'Borrador', group: 'planeados', pill: 'pending', draft: true }`.
- Produces: `LifecycleStepper` prop opcional `draft: boolean` → el paso `planeacion` dice `Borrador`.

- [ ] **Step 1: tests**
  - logic: `lifecycleOf({ status: 'planificacion', workflowState: 'BORRADOR' })` → label `Borrador`, `draft: true`;
    con `EN_PLANEACION` → `Planeación` (sin cambio).
  - repo: `createProject(d, { asDraft: true })` inserta `workflow_state: 'BORRADOR'`; sin opción → `EN_PLANEACION`;
    `finishDraft` filtra por `workflow_state=BORRADOR`; `discardDraft` llama la RPC.
  - wizard Palas alta: «Guardar y seguir con daños» → `createProject(…, { asDraft: true })`; «Terminar» en el paso 5 →
    `finishDraft(id)` y navega al detalle; botón secundario «Enviar a planeación» del paso 4 → crea con `asDraft: true` y
    luego `finishDraft` (o `asDraft: false`), y navega al detalle.
  - wizard Mantenimiento alta → `asDraft: false`, sin `finishDraft`.
  - wizard edición de un borrador: el secundario del paso 4 dice `Enviar a planeación` y llama `finishDraft`; «Guardar y
    seguir con daños» no lo llama; edición de un proyecto `EN_PLANEACION`: el secundario sigue `Guardar cambios` y no
    llama `finishDraft`.
  - lista: fila de un borrador muestra `Borrador` en la columna Estado.
  - detalle: borrador → pill `Borrador`, stepper con `Borrador`, botón `Descartar borrador` (solo con `projects:write`);
    confirmar → `discardDraft(id)` y vuelve a la lista; error `42501` → muestra el mensaje y se queda. Proyecto no borrador
    → sin botón.
- [ ] **Step 2:** correr esos tests → FAIL.
- [ ] **Step 3:** implementar: mapper de filas pasa `workflowState`; `getProject` devuelve `workflowState` (ya existe);
  wizard usa `asDraft` según línea Palas en alta, llama `finishDraft` al terminar y cambia la etiqueta del secundario en
  edición de borrador; detalle con botón y diálogo de confirmación (mismo patrón de confirmación que ya use la app);
  `LifecycleStepper` con `draft`.
- [ ] **Step 4:** `npx vitest run` completo → PASS; `npx eslint src` sobre lo tocado → 0.
- [ ] **Step 5:** commit `feat(portal): proyectos de palas en borrador hasta terminar y botón descartar borrador`.

### Task 6: prueba en el navegador y entrega

**Files:**
- Modify: `docs/ENTREGA.md` (sección de correcciones del planner)

- [ ] **Step 1:** en `localhost:5175` con Docker (planner_palas@vindgroup.test / local-dev): buscar «reparacion» en
  Servicio y «dolo» en Parque; crear un borrador de Palas con un técnico y fechas que choquen con un proyecto existente →
  el técnico sale «En PE-… · …» y no se arrastra; sin terminar → la lista dice «Borrador» y Comercial no lo ve; «Terminar»
  → «Planeación»; crear otro borrador y descartarlo → desaparece y libera al técnico.
- [ ] **Step 2:** actualizar `docs/ENTREGA.md` (qué cambió, propuestas `ops_12`/`ops_13` y pruebas 101/102 pendientes de
  aplicar en la nube de pruebas con aprobación).
- [ ] **Step 3:** commit `docs: entrega de las correcciones del planner`.
