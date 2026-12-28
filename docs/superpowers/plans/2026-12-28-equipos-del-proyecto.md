# Equipos del proyecto en el asistente (parte A) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En el paso 4 «Equipo» del asistente de proyecto, crear los equipos («Agregar equipo»), asignar cada técnico a un equipo y filtrar los menús de supervisor, planner y coordinador por rol.

**Architecture:** El borrador del asistente gana `teams` (equipos con clave local) y `technicianTeams` pasa a apuntar a esa clave. El repositorio guarda los equipos (`project_teams`: crear, renombrar, desactivar) antes de los técnicos y traduce claves a ids. Las personas traen todos sus roles de puesto para filtrar los menús. La base ya deja escribir `project_teams` a quien tiene `projects:write`.

**Tech Stack:** React 18 + Vite, Vitest + RTL, Supabase JS (PostgREST local).

**Spec:** `docs/superpowers/specs/2026-12-28-equipos-del-proyecto-design.md` (aprobado 2026-12-28).

## Global Constraints

- `tx('…')` + `src/i18n/literals.en.json`; archivo nuevo con `tx()` en `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`; colores solo con tokens (UI nueva en `MIGRATED_FILES` de `src/test/no-raw-colors.test.js`); mocks Proxy en línea (estilo `src/data/repositories/projects.test.js:6-33`); commits por ruta en español con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push; no tocar los `.md` borrados del árbol.
- Roles por puesto (`job_positions` → `job_position_roles.role_key`): Supervisor = `supervisor`; Planner = `planner_palas` si la línea del servicio es «Palas», `planner_mtto` si es «Mantenimiento»; Coordinador = `coord_palas`; Técnico = `repairer` (ya existe).
- Para avanzar del paso 4: al menos un equipo; cada técnico marcado con equipo; ningún equipo vacío; nombre de equipo obligatorio y sin repetir (sin distinguir mayúsculas ni espacios a los lados).
- Nombres por omisión de equipos nuevos: «Equipo 1», «Equipo 2»… (el siguiente número libre).
- Quitar un equipo deja a sus técnicos sin equipo; al guardar, un equipo que ya existía en la base se desactiva (`is_active = false`), nunca se borra.
- Siguiente número de prueba de base de datos: **90** (solo si hiciera falta una propuesta; hoy no hace falta: la política `project_teams_admin_write` ya deja escribir con `projects:write`).

## Review Focus

1. **Borrador viejo guardado en el navegador** (versión anterior del asistente, sin `teams`): se descarta o se adapta sin romper la pantalla. → T2.
2. **Editar un proyecto que ya tiene equipos y técnicos asignados:** aparecen sus equipos con su nombre y cada técnico en el suyo; guardar sin cambios no crea, renombra ni desactiva nada. → T1 y T3.
3. **La persona guardada como supervisor/planner/coordinador ya no tiene ese rol** (cambió de puesto): sigue apareciendo seleccionada, marcada «(sin el rol)», en lugar de quedar en blanco. → T3.
4. **Doble clic en «Agregar equipo» o nombres repetidos/vacíos:** dos equipos con nombres distintos; los repetidos/vacíos bloquean con mensaje. → T2 y T3.
5. **Un solo equipo:** los técnicos marcados se asignan solos a ese equipo (también los que ya estaban marcados al crearlo). → T3.

---

### Task 1: repositorio de proyectos con equipos y roles

**Files:**
- Modify: `src/data/repositories/projectsRepository.js`
- Test: `src/data/repositories/projects.test.js`

**Interfaces:**
- Produces:
  - Personas del catálogo (`listPeople` o la función que hoy arma `{ id, name, isTechnician }`, ~línea 360): agregan `roles: string[]` con **todos** los `role_key` del puesto (hoy solo lee el primero). `isTechnician` se conserva (= `roles.includes('repairer')`).
  - `getProjectDraft(id)` agrega `teams: Array<{ key: string, id: string, name: string }>` (equipos activos por `sort_order`; `key = id`) y `technicianTeams` queda `{ [collaboratorId]: teamKey|null }` (con `teamKey = team_id`).
  - Borrador de entrada (`createProject(draft)` / `updateProject(id, draft)`): `draft.teams: Array<{ key: string, id?: string|null, name: string }>` y `draft.technicianTeams: { [collaboratorId]: teamKey }` (las claves de equipos nuevos son locales, p. ej. `new-1`).
  - `syncTeams(projectId, teams): Promise<Map<teamKey, teamId>>` (privada): inserta los equipos sin `id` (nombre recortado, `sort_order` según su posición, `is_active true`), actualiza nombre/orden de los que cambiaron, y desactiva (`is_active false`) los activos de la base que ya no vienen en `teams`. Devuelve el mapa clave → id (los existentes se mapean a sí mismos).
  - `createProject` y `updateProject` llaman `syncTeams` antes de `syncTechnicians` y le pasan `technicianTeams` traducido a ids. `listProjectTeams` se conserva (otras pantallas lo usan).

- [ ] **Step 1: Pruebas que fallan:** personas con dos roles de puesto → `roles` trae ambos; `getProjectDraft` devuelve `teams` en orden y `technicianTeams` por id; `updateProject` con un equipo nuevo (`{ key: 'new-1', name: ' Equipo 3 ' }`) inserta `{ project_id, name: 'Equipo 3', sort_order, is_active: true }` y guarda al técnico con el id devuelto; renombrar un equipo existente hace un update solo de ese; quitar un equipo de `teams` lo desactiva (update `is_active: false`, nunca delete); sin cambios en equipos → ninguna escritura en `project_teams`; `createProject` crea los equipos antes de los técnicos; un error de la base al crear equipos se propaga con su mensaje y no guarda técnicos.
- [ ] **Step 2:** `npx vitest run src/data/repositories/projects.test.js` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS; `npm run lint`.
- [ ] **Step 5: Commit** `feat(operaciones): el repositorio guarda los equipos del proyecto y los roles de cada persona`.

### Task 2: lógica del asistente (borrador y validación del paso 4)

**Files:**
- Modify: `src/pages/operations/projects/projectWizardLogic.js`, `src/pages/operations/projects/ProjectWizardPage.jsx` (dejar de cargar `catalog.teams` aparte: los equipos vienen en el borrador)
- Test: `src/pages/operations/projects/project-wizard-logic.test.js` (o el archivo de pruebas de la lógica que ya exista; usarlo)

**Interfaces:**
- Consumes: T1 (forma de `teams` y `technicianTeams`).
- Produces: `INITIAL_DRAFT.teams = []`; `WIZARD_VERSION = 2` (un borrador guardado con versión 1 se descarta al cargar, como ya hace el asistente con versiones distintas — verificar y, si no lo hace, agregarlo); `draftFingerprint` incluye `teams`; `projectFields`/lo que arma el guardado pasa `teams`; `validateStep('team', draft, ctx)` agrega estos errores (texto exacto, con `tx`): «Agrega al menos un equipo», «Ponle nombre a cada equipo», «Hay equipos con el mismo nombre», «Asigna un equipo a cada técnico», «El equipo {{nombre}} no tiene técnicos»; helpers puros exportados `nextTeamName(teams) → string` («Equipo N» con el menor N libre) y `newTeamKey(teams) → string` (`new-N` único).

- [ ] **Step 1: Pruebas que fallan:** cada error aparece en su caso y desaparece al corregir; nombres repetidos con mayúsculas/espacios distintos cuentan como repetidos; `nextTeamName([])` = «Equipo 1», con «Equipo 1» y «Equipo 3» → «Equipo 2»; `newTeamKey` nunca repite; un borrador versión 1 guardado se descarta sin error.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS; lint.
- [ ] **Step 5: Commit** `feat(operaciones): el asistente valida equipos y técnicos en el paso 4`.

### Task 3: paso 4 «Equipo» (menús por rol, equipos y técnicos)

**Files:**
- Modify: `src/pages/operations/projects/ProjectWizardSteps.jsx` (`TeamStep`; si crece de más, mover la sección de equipos a `src/pages/operations/projects/TeamsSection.jsx`)
- Test: `src/pages/operations/projects/project-wizard.test.jsx`

**Interfaces:**
- Consumes: T1 (`people[].roles`), T2 (`nextTeamName`, `newTeamKey`, errores de validación).
- Produces: `TeamStep` con props `{ draft, set, people, line }` (ya no recibe `teams`: usa `draft.teams`).

- [ ] **Step 1: Pruebas que fallan:**
  - Supervisor lista solo personas con rol `supervisor`; Planner solo `planner_palas` con línea «Palas» y solo `planner_mtto` con «Mantenimiento»; Coordinador solo `coord_palas`; la persona guardada sin el rol sigue seleccionada con «(sin el rol)».
  - «Agregar equipo» agrega «Equipo 1», luego «Equipo 2»; el nombre se edita en su campo; «Quitar» lo elimina y sus técnicos quedan «Sin equipo».
  - Al marcar un técnico aparece su menú de equipo con los equipos del borrador; con un solo equipo, marcar un técnico lo asigna solo, y crear el primer equipo asigna a los técnicos ya marcados.
  - Los errores de T2 se muestran en el paso y bloquean «Siguiente/Guardar».
  - Editar un proyecto con equipos muestra sus nombres y la asignación de cada técnico.
- [ ] **Step 2:** `npx vitest run src/pages/operations/projects` → FAIL.
- [ ] **Step 3:** implementar con los componentes y tokens que ya usa el paso.
- [ ] **Step 4:** PASS; `npx vitest run src/pages/operations/projects src/i18n src/test src/config`; lint; suite completa (línea base 131 archivos / 2028).
- [ ] **Step 5: Commit** `feat(operaciones): paso 4 con equipos del proyecto y menús filtrados por rol`.

### Task 4: verificación y entrega

**Files:**
- Modify: `docs/ENTREGA.md`

- [ ] **Step 1:** navegador (lo hace el controlador) como un planner de palas: crear un proyecto con 2 equipos y técnicos repartidos; editarlo, renombrar un equipo, quitar otro (sus técnicos al restante) y guardar; comprobar en la base `project_teams` (uno desactivado) y `project_technicians.team_id`; menús de supervisor/planner/coordinador filtrados.
- [ ] **Step 2:** `docs/ENTREGA.md`: equipos del proyecto (parte A) hecha; parte B pendiente (daños: de la inspección con drones elegidos por planner o coordinador de palas, o capturados a mano). Commit `docs: entrega con los equipos del proyecto`.
