# Daños del proyecto (parte B) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pestaña «Daños» del proyecto donde el planner o el coordinador de palas importan daños de la inspección con dron del parque o los capturan a mano (con fotos), con número de reparación automático y equipo asignado; aerogeneradores por equipo en el paso 4; el técnico ve las fotos del daño.

**Architecture:** Base (propuesta Docker `ops_07` + prueba 91): `blade_id` opcional, `source_finding_id`, número único por proyecto, tabla `project_team_turbines`, tabla `project_damage_photos` + bucket `damage-photos`, y funciones (`create_project_damages`, `update_project_damage`, `assign_damages_team`, `archive_project_damage`, `register_damage_photo`, `my_damage_permissions`). El gateway local gana un almacenamiento mínimo (Docker no tiene Storage). Front: repositorio `projectDamagesRepository`, módulo puro `damageImport.js`, pestaña con diálogos de captura e importación.

**Tech Stack:** Postgres 17 + PostgREST (Docker `avances-norm-db`), gateway Node local, React 18 + Vite, Vitest + RTL, Supabase JS.

**Spec:** `docs/superpowers/specs/2026-12-28-danos-del-proyecto-design.md` (aprobado 28-dic; respuestas del 28-dic sobre pala y equipo al final de «Preguntas abiertas»).

## Global Constraints

- SQL solo en Docker `avances-norm-db`; nunca la nube. Propuesta `supabase/proposals/ops_07_danos_del_proyecto.sql` + prueba `docker/local-db/tests/91_ops_07_danos_del_proyecto.sql` (BEGIN … ROLLBACK, suplantación con `set_config('request.jwt.claims', …)` + `SET LOCAL ROLE authenticated`); ensayo en seco y luego aplicar + `notify pgrst, 'reload schema'`. No correr las pruebas 07/14/15/16.
- No tocar ni leer daños viejos ni el registro de palas (`wind_turbine_blades`): la pestaña excluye daños con `legacy_source` o `legacy_id`; la numeración solo cuenta `repair_number` numéricos; los daños nuevos guardan `blade_id = NULL`.
- El daño se liga por proyecto + `turbine_id` (aerogenerador del parque del proyecto, `wind_turbines.farm_id = projects_backoffice.wind_farm_id`) + `blade_position` (A/B/C) + `team_id` (puede quedar vacío).
- Escriben daños solo cuentas con rol `planner_palas` o `coord_palas` y el proyecto visible. Supervisor y Calidad (`quality`) leen. Cliente y técnicos no ven la pestaña.
- Fotos del daño: solo en el portal (no en la app ni en el informe PRO-002); las ve también el técnico del equipo del daño en «Mis informes de reparación», solo lectura.
- Front: `tx('…')` + `src/i18n/literals.en.json`; archivos nuevos con `tx()` en `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`; UI nueva en `MIGRATED_FILES` de `src/test/no-raw-colors.test.js` (solo tokens); mocks Proxy en línea (estilo `src/data/repositories/repair-report.test.js:5-35`); sin librerías nuevas; commits por ruta en español con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push; no tocar los `.md` borrados de la raíz.
- Textos exactos: pestaña «Daños»; botones «Capturar daño», «Importar de la inspección», «Guardar», «Guardar y capturar otro», «Asignar equipo», «Quitar»; filtro «Sin equipo»; aviso «Sin equipo: no se puede armar su informe»; contador «{{n}} daños»; «Sin daños en este proyecto».
- Datos de prueba: la inspección con dron restaurada de SEDENA (`projects.id = 5e1e69ff-4574-49bd-a816-b16e7544a6a7`, parque SEDENA `ff20c24a-ad3f-4ed1-ac3f-9cd804883df0`, aerogeneradores de la inspección «01»…«05», del parque «WTG 01»…«WTG 05», 51 hallazgos `type='damage'`; sus imágenes están en la nube, no en Docker). No se modifica.

## Decisiones del controlador (corregibles; el diseño las dejaba abiertas)

- **Fotos en tabla propia** `project_damage_photos` y bucket propio `damage-photos`, no en `photos`: `photos` exige datos de la cámara de la app (`sha256`, marca de agua, `taken_by` colaborador; `planner_palas@` no tiene colaborador) y la app sincroniza esa tabla. El diseño lo permitía («lo decide el constructor»).
- **Ubicación** = `repair_locations` (zona Root/Mid/Tip × lado TE/LW/LE/WW); `shell_side` se llena si el lado es LW/WW y `edge_side` si es LE/TE.
- **Importación:** sección de la captura LE→LE, TE→TE, PS→WW, SS→LW; zona por radio ÷ largo de pala (`turbines.blade_length` en m): < 1/3 Root, < 2/3 Mid, si no Tip; sin datos, se elige. Tipo: nombre completo y, si no, el texto después de « - », contra alias y nombres del catálogo (sin acentos ni mayúsculas); sin equivalencia se elige una vez por nombre y se aplica a todos sus hallazgos. Aerogenerador: `turbines.wind_turbine_id` o, si falta, el mismo número (dígitos) en el nombre; sin empate se elige.
- **Cambiar equipo** se permite mientras el daño no esté `finalizado`. **Corregir** solo sin `process_runs`; **quitar** (archivar) solo sin `process_runs`, consumos (`repair_material_consumptions`) ni fotos de reparación (`photos` del daño).
- **Aerogeneradores por equipo** (paso 4): opcionales; un aerogenerador pertenece a un solo equipo por proyecto; cambiar de parque en el paso 2 los limpia.

## Review Focus

1. **Importar dos veces o en dos pestañas a la vez:** el mismo hallazgo no crea dos daños (índice único + error claro «Ya importado»). → T1 (prueba) y T7.
2. **Dos personas capturando a la vez:** los números de reparación no se repiten ni saltan por error (bloqueo por proyecto). → T1.
3. **Daño con trabajo de campo:** no se corrige ni se quita, y el portal explica por qué en lugar de un error crudo. → T1 y T5/T6.
4. **Proyecto cuyo parque no tiene inspección con dron, o inspección sin hallazgos de daño:** el diálogo lo dice y deja capturar a mano. → T7.
5. **Subida de foto que falla a medias:** el daño queda guardado sin esa foto y se avisa cuál falló; no quedan filas de foto sin archivo. → T6.

---

### Task 1: base de datos (ops_07 + prueba 91)

**Files:**
- Create: `supabase/proposals/ops_07_danos_del_proyecto.sql`, `docker/local-db/tests/91_ops_07_danos_del_proyecto.sql`

**Interfaces (Produces):**
- `repair_damages.blade_id` DROP NOT NULL; `repair_damages.source_finding_id uuid NULL REFERENCES findings(id)`; índice único parcial `(project_id, source_finding_id) WHERE source_finding_id IS NOT NULL`; índice único parcial `(project_id, repair_number) WHERE repair_number ~ '^[0-9]+$' AND NOT is_archived` (verificar antes que los datos no lo violen).
- `public.project_team_turbines(project_id uuid, team_id uuid → project_teams ON DELETE CASCADE, turbine_id uuid → wind_turbines, PRIMARY KEY (team_id, turbine_id), UNIQUE (project_id, turbine_id))`; disparador que exige `team.project_id = project_id` y aerogenerador del parque del proyecto; RLS: leer con proyecto visible, escribir con `projects:write` y proyecto visible (como `project_teams`).
- `public.project_damage_photos(id uuid pk, project_id, damage_id → repair_damages, storage_path text UNIQUE, source text CHECK IN ('captura','inspeccion'), source_capture_id uuid NULL, uploaded_by uuid DEFAULT auth.uid(), created_at, is_active bool DEFAULT true)`, FK `(damage_id, project_id) → repair_damages(id, project_id)`; RLS lectura: daño visible y no cliente, o miembro del equipo del daño (`private.is_repair_team_member(damage_id)` de cal_07); escritura solo por las funciones.
- Bucket `damage-photos` (privado), ruta `<project_id>/<damage_id>/<archivo>`; políticas de `storage.objects`: subir si `private.can_manage_project_damages(<project_id>)`; leer si puede leer las fotos de ese daño (misma regla que la tabla).
- `private.can_manage_project_damages(p_project uuid) → boolean`: (`has_role('planner_palas')` o `has_role('coord_palas')`) y proyecto visible.
- RPC (SECURITY DEFINER, `search_path=''`, `authenticated`):
  - `my_damage_permissions(p_project uuid) → jsonb` `{ "can_manage": bool }`.
  - `create_project_damages(p_project uuid, p_items jsonb) → uuid[]`; cada item `{turbine_id, blade_position, location_id, damage_type_id, severity, length_mm?, width_mm?, radius_start_mm?, radius_end_mm?, team_id?, source_finding_id?}`; valida permiso, aerogenerador del parque, catálogos activos, severidad 1–5, medidas > 0, equipo activo del proyecto, hallazgo de una inspección del mismo parque y no importado («Ya importado»); llena `wind_farm_id`, `shell_side`/`edge_side`, `status='en_proceso'`, `blade_id NULL`; numera con `pg_advisory_xact_lock` por proyecto: siguiente = máximo `repair_number` numérico del proyecto (archivados incluidos) + 1.
  - `update_project_damage(p_damage uuid, p_patch jsonb) → void` (mismos campos menos `source_finding_id`; error «El daño ya tiene trabajo de campo; no se puede corregir» si hay `process_runs`).
  - `assign_damages_team(p_damages uuid[], p_team uuid) → int` (NULL quita el equipo; error si alguno está `finalizado`).
  - `archive_project_damage(p_damage uuid) → void` (error «El daño ya tiene trabajo de campo; no se puede quitar»).
  - `register_damage_photo(p_damage uuid, p_path text, p_source text, p_capture uuid DEFAULT NULL) → uuid` (exige que `p_path` empiece por `<project>/<damage>/`).

- [ ] **Step 1: Prueba 91 que falla**, casos: planner y coordinador crean 2 daños (números `1`,`2`, `blade_id` NULL); supervisor, Calidad, técnico y cliente no pueden crear (`insufficient_privilege` o mensaje); aerogenerador de otro parque, severidad 6, medida 0 y equipo de otro proyecto rechazados; mismo hallazgo dos veces → «Ya importado»; con un daño legado `E3-001` el siguiente sigue en el máximo numérico; archivar libera nada (el siguiente no reutiliza); `update`/`archive` con un `process_runs` → mensajes exactos; `assign_damages_team` con un daño `finalizado` → error; `project_team_turbines`: un aerogenerador en dos equipos del proyecto falla, aerogenerador de otro parque falla; `register_damage_photo` con ruta de otro daño falla; técnico del equipo lee `project_damage_photos` de su daño y no de otro.
- [ ] **Step 2:** correrla sin la propuesta → falla.
- [ ] **Step 3:** escribir la propuesta (con verificación previa de deriva y lista de reversa, estilo `per_13`).
- [ ] **Step 4:** en seco (propuesta con `COMMIT` comentado + prueba) → verde; aplicar; `notify pgrst, 'reload schema'`; correr 49, 50, 76, 78, 87, 90 → verdes.
- [ ] **Step 5: Commit** `feat(db): daños del proyecto, aerogeneradores por equipo y fotos de referencia (ops_07, prueba 91)`.

### Task 2: almacenamiento local en el gateway (solo Docker)

**Files:**
- Modify: `docker/local-db/api/gateway.mjs`, `docker/local-db/docker-compose.norm.yml` (volumen escribible `storage_norm:/data`)
- Create: `docker/local-db/api/02_storage_local.sql` (RPC locales, aplicadas con `apply_api.sh` o a mano; encabezado «solo Docker, nunca nube»), `docker/local-db/api/storage-smoke.sh`

**Interfaces (Produces):** rutas que usa `@supabase/storage-js` (versión instalada en `node_modules`; revisar sus URL exactas): subir `POST|PUT /storage/v1/object/{bucket}/{ruta}` (cuerpo binario o FormData, `x-upsert`), firmar `POST /storage/v1/object/sign/{bucket}/{ruta}` `{expiresIn}` → `{signedURL}`, firmar varias `POST /storage/v1/object/sign/{bucket}` `{expiresIn, paths}`, leer firmado `GET /storage/v1/object/sign/{bucket}/{ruta}?token=…`, descargar `GET /storage/v1/object/authenticated/{bucket}/{ruta}`, borrar `DELETE /storage/v1/object/{bucket}` `{prefixes}`. Los permisos los decide la base: RPC `storage_local_put(p_bucket, p_name, p_mime, p_size)` (INSERT en `storage.objects` como la cuenta: aplica RLS) y `storage_local_can_read(p_bucket, p_name) → boolean` (SELECT como la cuenta); el token de lectura es HMAC con el secreto local y caduca. Archivos en `/data/<bucket>/<ruta>`.

- [ ] **Step 1:** `storage-smoke.sh` (curl con token de `planner_palas@`): subir a `damage-photos/<proyecto>/<daño>/a.jpg` → 200; firmar y descargar → mismos bytes; un técnico ajeno no puede firmar → 400/403; subir a un proyecto no visible → 403. Correr → falla (404).
- [ ] **Step 2:** implementar; `docker compose -f docker/local-db/docker-compose.norm.yml up -d gateway` para recrear con el volumen.
- [ ] **Step 3:** smoke → verde; `npx vitest run` sin cambios.
- [ ] **Step 4: Commit** `feat(local): almacenamiento de archivos en el gateway local con permisos de la base`.

### Task 3: repositorio de daños y lógica de importación

**Files:**
- Create: `src/data/repositories/projectDamagesRepository.js`, `src/pages/operations/projects/damages/damageImport.js`
- Test: `src/data/repositories/project-damages.test.js`, `src/pages/operations/projects/damages/damage-import.test.js`

**Interfaces (Produces):** `getProjectDamagesRepository()` con:
- `getPermissions(projectId) → { canManage }` (RPC `my_damage_permissions`).
- `listDamages(projectId) → Damage[]`, `Damage = { id, repairNumber, turbineId, turbineName, bladePosition, locationId, locationCode, damageTypeId, damageTypeName, familyCode, severity, lengthMm, widthMm, radiusStartMm, radiusEndMm, teamId, teamName, status, hasFieldWork, photoCount, sourceFindingId }` (sin `legacy_source`/`legacy_id`, sin archivados; `hasFieldWork` = existe `process_runs`).
- `getCatalogs(projectId) → { turbines:[{id,name}], teams:[{id,name,turbineIds}], locations:[{id,code,zone,side}], families:[{code,name}], types:[{id,name,familyCode}], aliases:[{alias,damageTypeId}] }`.
- `createDamages(projectId, items) → string[]`, `updateDamage(id, patch)`, `assignTeam(ids, teamId|null) → number`, `archiveDamage(id)`.
- `uploadPhoto(projectId, damageId, file|Blob, { source='captura', captureId=null }) → { id, path }` (sube a `damage-photos/<p>/<d>/<uuid>.<ext>`, luego `register_damage_photo`; si el registro falla, borra el archivo).
- `listPhotos(damageIds) → { [damageId]: [{ id, url, source }] }` (URL firmadas, 3600 s).
- `listInspections(parkId) → [{ id, name, date }]` (`projects` con `wind_farm_id` del parque y `project_type='DRONE'`, más reciente primero).
- `listFindings(inspectionId, projectId) → Finding[]` (solo `type='damage'`; `{ id, captureId, capturePath, section, bladePosition, inspectionTurbine:{id,name,windTurbineId,bladeLengthM}, severity, attributes, alreadyImported }`).
- `copyInspectionPhoto(projectId, damageId, capturePath) → boolean` (descarga de `images` y sube a `damage-photos`; false si no se pudo).
- `damageImport.js` (puro): `normalizeName(s)`, `matchDamageType(name, catalogs) → typeId|null`, `matchTurbine(inspectionTurbine, parkTurbines) → turbineId|null`, `sideFromSection('LE'|'TE'|'PS'|'SS') → 'LE'|'TE'|'WW'|'LW'`, `zoneFromRadius(radiusMm, bladeLengthM) → 'root'|'mid'|'tip'|null`, `findingToDraft(finding, catalogs, parkTurbines, teams) → { item, missing: ('tipo'|'aerogenerador'|'zona')[] }` (severidad texto → número; `length_mm`→`length`, `width_mm`→`width`, `radius_mm`→`radius`→`radio`; `radius_end_mm` = inicio + largo si ambos; equipo propuesto = el que tiene ese aerogenerador).

- [ ] **Step 1: Pruebas que fallan:** `matchDamageType('Borde de Ataque (BA) - Erosión de borde de ataque')` → id de «EROSIÓN DE BORDE DE ATAQUE»; `'Otro'` → null; `matchTurbine({name:'04', windTurbineId:null}, [{id:'w4', name:'WTG 04'}])` → `'w4'`; `sideFromSection('PS')` → `'WW'`, `'SS'` → `'LW'`; `zoneFromRadius(5000, 45)` → `'root'`, `(20000, 45)` → `'mid'`, `(40000, 45)` → `'tip'`, `(null, 45)` → null; `findingToDraft` con severidad `'3'`, `length_mm 120`, `radius_mm 20000` → `severity 3`, `lengthMm 120`, `radiusStartMm 20000`, `radiusEndMm 20120`; repositorio: `listDamages` filtra legados y archivados, `uploadPhoto` borra el archivo si `register_damage_photo` falla, `createDamages` llama la RPC con `p_items`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS; lint.
- [ ] **Step 5: Commit** `feat(operaciones): repositorio de daños del proyecto y equivalencias de la inspección`.

### Task 4: aerogeneradores por equipo en el paso 4

**Files:**
- Modify: `src/data/repositories/projectsRepository.js` (`listParkTurbines(parkId) → [{id,name}]` en orden natural; `getProjectDraft` agrega `teams[].turbineIds`; `applyTeams`/`createProject`/`updateProject` sincronizan `project_team_turbines` después de conocer los ids de equipo), `src/pages/operations/projects/projectWizardLogic.js` (`draftFingerprint` incluye `turbineIds`; al cambiar `parkId` se vacían), `ProjectWizardPage.jsx` (carga `listParkTurbines` al tener parque), `ProjectWizardSteps.jsx`, `TeamBoard.jsx`, `TeamCard.jsx`
- Test: `src/data/repositories/projects.test.js`, `src/pages/operations/projects/team-board.test.jsx`, `project-wizard-logic.test.js`

**Interfaces:** `TeamBoard` y `TeamCard` reciben `turbines: [{id,name}]`; `TeamCard` muestra «Aerogeneradores ({{n}})» con sus nombres y «Elegir aerogeneradores» (lista con casillas del parque; uno tomado por otro equipo dice «({{equipo}})» y al marcarlo se mueve).

- [ ] **Step 1: Pruebas que fallan:** marcar «WTG 03» en Equipo 2 cuando lo tiene Equipo 1 lo mueve; guardar sin cambios no escribe `project_team_turbines`; quitar un equipo borra sus filas (cascada) y guardar inserta/borra solo la diferencia; cambiar de parque vacía `turbineIds`; sin parque no aparece «Elegir aerogeneradores».
- [ ] **Step 2–4:** FAIL → implementar → PASS (`npx vitest run src/pages/operations/projects src/data/repositories src/i18n src/test`); lint.
- [ ] **Step 5: Commit** `feat(operaciones): cada equipo elige sus aerogeneradores en el paso 4`.

### Task 5: pestaña «Daños» (lista, filtros, equipo, quitar)

**Files:**
- Create: `src/pages/operations/projects/damages/ProjectDamagesTab.jsx`, `damages/DamagesTable.jsx`
- Modify: `src/pages/operations/projects/ProjectDetailPage.jsx` (pestaña `{ id: 'danos', label: 'Daños', onlyPalas: true }`, oculta para cliente y para cuentas cuyo único rol es `repairer`/`auxiliar`; rama `active === 'danos'`)
- Test: `src/pages/operations/projects/damages/project-damages-tab.test.jsx`, `project-detail.test.jsx`

- [ ] **Step 1: Pruebas que fallan:** lista con número `A-{{n}}`, aerogenerador, pala, ubicación, tipo, «Cat {{n}}», medidas, miniatura (contador de fotos) y equipo; filtros por equipo, aerogenerador y «Sin equipo»; «{{n}} daños»; «Sin equipo: no se puede armar su informe» en los que no tienen; menú «Asignar equipo» por renglón y en lote (casillas); «Quitar» deshabilitado con `hasFieldWork` y título «Ya tiene trabajo de campo»; sin `canManage` no hay botones (solo lectura); vacío «Sin daños en este proyecto»; la pestaña no aparece para cliente ni técnico.
- [ ] **Step 2–4:** FAIL → implementar → PASS; lint.
- [ ] **Step 5: Commit** `feat(operaciones): pestaña Daños del proyecto con equipo y filtros`.

### Task 6: capturar y corregir daños (con fotos)

**Files:**
- Create: `src/pages/operations/projects/damages/DamageFormDialog.jsx`
- Modify: `ProjectDamagesTab.jsx`
- Test: `damages/damage-form-dialog.test.jsx`

- [ ] **Step 1: Pruebas que fallan:** campos aerogenerador, pala A/B/C, zona + lado, familia → tipo, categoría 1–5, longitudinal y transversal (mm), radio inicio y fin (mm), fotos (varias, `accept="image/*"`); equipo propuesto por el aerogenerador y editable; obligatorios aerogenerador, pala, ubicación, tipo, categoría; medidas opcionales > 0 (mensaje «Debe ser mayor que 0»); «Guardar y capturar otro» conserva aerogenerador y pala y limpia lo demás; una foto que falla deja el daño guardado y avisa «No se pudo subir {{archivo}}»; «Corregir» abre lleno y no se ofrece con `hasFieldWork`.
- [ ] **Step 2–4:** FAIL → implementar → PASS; lint.
- [ ] **Step 5: Commit** `feat(operaciones): capturar y corregir daños con fotos`.

### Task 7: importar de la inspección con dron

**Files:**
- Create: `src/pages/operations/projects/damages/ImportFindingsDialog.jsx`
- Modify: `ProjectDamagesTab.jsx`
- Test: `damages/import-findings-dialog.test.jsx`

- [ ] **Step 1: Pruebas que fallan:** lista de inspecciones del parque con la más reciente elegida; hallazgos agrupados por aerogenerador y pala con tipo, «Cat», sección y miniatura (si hay URL); los ya importados no se ofrecen; casillas para elegir; tipos sin equivalencia se eligen una vez por nombre y se aplican a todos; aerogenerador o zona faltante se elige por renglón; «Importar ({{n}})» deshabilitado mientras falte algo; al importar llama `createDamages` con `source_finding_id` y luego `copyInspectionPhoto` (si falla: «{{n}} daños importados sin foto de la inspección»); sin inspecciones: «Este parque no tiene inspecciones con dron. Captura los daños a mano.»; sin hallazgos de daño: «La inspección no tiene hallazgos de daño.».
- [ ] **Step 2–4:** FAIL → implementar → PASS; lint.
- [ ] **Step 5: Commit** `feat(operaciones): importar daños de la inspección con dron`.

### Task 8: el técnico ve las fotos del daño

**Files:**
- Modify: `src/pages/repairReport/RepairReportDamagePage.jsx` (sección «Fotos del daño», solo lectura, arriba del editor; nada si no hay), `src/data/repositories/repairReportRepository.js` (`listDamagePhotos(damageId) → [{id,url}]`, bucket `damage-photos`)
- Test: el archivo de pruebas existente de esa página y `src/data/repositories/repair-report.test.js`

- [ ] **Step 1: Pruebas que fallan:** con 2 fotos se ven 2 imágenes con texto alternativo «Foto del daño {{n}}»; sin fotos no aparece la sección; las fotos no entran al informe (snapshot sin cambios).
- [ ] **Step 2–4:** FAIL → implementar → PASS; lint; suite completa.
- [ ] **Step 5: Commit** `feat(reparación): el técnico ve las fotos de referencia del daño`.

### Task 9: verificación y entrega

**Files:**
- Modify: `docs/ENTREGA.md`

- [ ] **Step 1:** navegador (controlador) como `planner_palas@`: crear un proyecto de reparación de palas en el parque SEDENA con 2 equipos y aerogeneradores repartidos; en «Daños» importar 3 hallazgos de la inspección SEDENA (uno sin equivalencia de tipo), capturar 2 a mano con foto, asignar equipo en lote, corregir uno, quitar uno; como `coord_palas@` lo mismo en lectura/escritura; como técnico del equipo ver las fotos en «Mis informes de reparación»; comprobar en la base números `1…n`, `blade_id` NULL y `source_finding_id`.
- [ ] **Step 2:** `docs/ENTREGA.md` (parte B, ops_07, almacenamiento local, pendientes de nube). Commit `docs: entrega con los daños del proyecto`.
