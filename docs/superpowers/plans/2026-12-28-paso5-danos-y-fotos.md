# Paso 5 «Daños» y fotos con vista previa — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agregar el paso 5 «Daños» al asistente de proyecto (línea Palas) reutilizando la pantalla de daños, y mejorar las fotos del daño (vista previa, quitar, hasta 10).

**Architecture:** Base: propuesta Docker `ops_08` + prueba 92 con `remove_damage_photo` y tope de 10 en `register_damage_photo`. Front: repositorio `removePhoto`, `DamageFormDialog` con miniaturas y fotos existentes, y el asistente con un quinto paso que monta `ProjectDamagesTab` del proyecto guardado.

**Tech Stack:** Postgres 17 + PostgREST (Docker), React 18 + Vite, Vitest + RTL.

**Spec:** `docs/superpowers/specs/2026-12-28-paso5-danos-y-fotos-design.md` (aprobado 28-dic).

## Global Constraints

- SQL solo en Docker `avances-norm-db`; nunca la nube. Propuesta `supabase/proposals/ops_08_fotos_de_danos.sql` + prueba `docker/local-db/tests/92_ops_08_fotos_de_danos.sql` (BEGIN … ROLLBACK); ensayo en seco, aplicar, `notify pgrst, 'reload schema'`. No correr 07/14/15/16.
- `tx('…')` + `src/i18n/literals.en.json`; archivos nuevos en `FILES` (`src/i18n/frontend-por-rol-i18n.test.js`) y `MIGRATED_FILES` (`src/test/no-raw-colors.test.js`); solo tokens; mocks en línea; sin librerías nuevas; commits por ruta en español con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push; no tocar los `.md` borrados de la raíz.
- Textos exactos: «5. Daños» (título de tarjeta = número + «Daños»), «Guardar y seguir con daños», «Terminar», «Capturando daños», «{{n}} daños», «Sin daños», «Guarda los cambios para capturar daños», «{{n}} de 10 fotos», «Máximo 10 fotos por daño», «Quitar».
- Paso 5 solo si la línea del servicio es «Palas».

## Review Focus

1. **Crear y seguir con daños falla a medias** (error al crear): no se pierde el borrador y el error se muestra; reintentar no crea dos proyectos. → T3.
2. **Editar con cambios sin guardar e intentar abrir el paso 5:** no se abre con datos viejos; avisa. → T3.
3. **Recargar la página estando en el paso 5:** vuelve al paso 5 del mismo proyecto (edición), no a un asistente vacío. → T3.
4. **Quitar una foto que falla al borrar el archivo:** la foto desaparece del daño igual y no queda fila apuntando a un archivo borrado. → T1/T2.
5. **Elegir 12 fotos de golpe:** se agregan hasta 10 y se avisa por qué no las demás. → T2.

---

### Task 1: base (ops_08 + prueba 92)

**Files:** Create `supabase/proposals/ops_08_fotos_de_danos.sql`, `docker/local-db/tests/92_ops_08_fotos_de_danos.sql`

**Interfaces (Produces):** `public.remove_damage_photo(p_photo uuid) → text` (SECURITY DEFINER, `search_path=''`, EXECUTE a authenticated): exige `private.can_manage_project_damages(project)` del daño de la foto, desactiva la fila (`is_active=false`) y devuelve su `storage_path`; foto inexistente o ajena → 42501. `register_damage_photo` rechaza con «Máximo 10 fotos por daño» si el daño ya tiene 10 activas (CREATE OR REPLACE conservando todo lo demás de ops_07).

- [ ] **Step 1:** prueba 92: planner y coordinador quitan una foto (fila inactiva, devuelve la ruta; luego pueden borrar el objeto de `storage.objects` por la política de ops_07); supervisor, técnico y cliente → 42501; foto de otro proyecto → 42501; registrar la 11.ª foto → «Máximo 10 fotos por daño»; tras quitar una, la 11.ª entra. Correr sin propuesta → falla.
- [ ] **Step 2:** propuesta (verificación previa, reversa, idempotente); en seco → verde; aplicar; correr 91 y 92.
- [ ] **Step 3: Commit** `feat(db): quitar fotos de un daño y tope de 10 (ops_08, prueba 92)`.

### Task 2: fotos con vista previa, existentes y quitar

**Files:** Modify `src/data/repositories/projectDamagesRepository.js` (`removePhoto(photoId) → void`: RPC `remove_damage_photo` y luego `storage.remove([ruta])` en `damage-photos`; si el borrado del archivo falla no lanza), `src/pages/operations/projects/damages/DamageFormDialog.jsx`, `ProjectDamagesTab.jsx` (pasa las fotos existentes al corregir). Test: `project-damages.test.js`, `damage-form-dialog.test.jsx`.

- [ ] **Step 1: Pruebas que fallan:** elegir 2 fotos muestra 2 miniaturas (`img` con alt «Vista previa de {{archivo}}», `URL.createObjectURL`) y elegir otra vez agrega (3); «Quitar» la saca y libera la URL (`revokeObjectURL`); elegir 12 de golpe agrega hasta 10 y avisa «Máximo 10 fotos por daño»; el contador dice «{{n}} de 10 fotos» contando las ya subidas; al corregir se ven las fotos del daño con «Quitar» → confirma → `removePhoto` → desaparece; si `removePhoto` falla se muestra el error y la foto sigue; `removePhoto` del repositorio llama la RPC y luego borra el archivo, y no lanza si el borrado del archivo falla.
- [ ] **Step 2–4:** FAIL → implementar → PASS (`npx vitest run src/pages/operations/projects src/data/repositories src/i18n src/test`), lint.
- [ ] **Step 5: Commit** `feat(operaciones): fotos del daño con vista previa, hasta 10 y quitar`.

### Task 3: paso 5 «Daños» en el asistente

**Files:** Modify `src/pages/operations/projects/projectWizardLogic.js` (`wizardSteps(line) → string[]`: los 4 de hoy más `'damages'` si `line === 'Palas'`; `WIZARD_STEPS` se conserva para compatibilidad), `ProjectWizardPage.jsx` (usa `wizardSteps`; paso 4 con «Guardar y seguir con daños» principal y «Enviar a planeación»/«Guardar cambios» secundario; tras crear navega a `/operaciones/proyectos/:id/editar` con el paso `damages` (por `location.state` o `?paso=danos`) y limpia el borrador de alta; en edición guarda y pasa al paso 5; paso 5 monta `ProjectDamagesTab` con el proyecto guardado y botón «Terminar» → detalle; tarjeta 5 bloqueada con «Guarda los cambios para capturar daños» si el borrador difiere del guardado), `src/components/templates/WizardTemplate.jsx` (si hace falta un botón secundario junto a Siguiente: prop `secondaryAction`), `damages/ProjectDamagesTab.jsx` (prop opcional `onCountChange(n)` para la tarjeta). Test: `project-wizard.test.jsx`, `project-wizard-logic.test.js`, `templates.test.jsx`.

- [ ] **Step 1: Pruebas que fallan:** línea Palas → 5 tarjetas con «5. Daños»; Mantenimiento → 4; alta: «Guardar y seguir con daños» llama `createProject` una vez y navega al paso 5 del proyecto creado; error al crear → alerta y borrador intacto, reintentar no duplica; «Enviar a planeación» sigue creando y yendo al detalle; edición: «Guardar y seguir con daños» guarda y muestra el paso 5; con cambios sin guardar la tarjeta 5 no abre y avisa; abrir `/…/editar?paso=danos` (o el estado equivalente) muestra el paso 5; en el paso 5 «Terminar» lleva al detalle; tarjeta 5 dice «{{n}} daños» / «Sin daños» / «Capturando daños».
- [ ] **Step 2–4:** FAIL → implementar → PASS; lint; suite completa.
- [ ] **Step 5: Commit** `feat(operaciones): paso 5 Daños en el asistente de proyecto`.

### Task 4: verificación y entrega

- [ ] **Step 1:** navegador (controlador) como `planner_palas@`: crear un proyecto de Palas, «Guardar y seguir con daños», capturar un daño con 3 fotos (ver miniaturas), corregirlo y quitar una foto, «Terminar»; editar el proyecto y abrir el paso 5; comprobar en la base fotos activas/inactivas y archivo borrado.
- [ ] **Step 2:** `docs/ENTREGA.md` (paso 5, fotos, ops_08). Commit `docs: entrega con el paso 5 de daños y las fotos`.
