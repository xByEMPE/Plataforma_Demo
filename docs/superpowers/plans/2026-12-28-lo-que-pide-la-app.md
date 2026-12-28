# Lo que pide la app de campo (parte C) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que los proyectos creados en el portal sirvan a la app (interruptor, jornada, aerogeneradores, códigos únicos) y alinear informe, permisos y fotos con lo que la app envía.

**Architecture:** Dos propuestas Docker (`ops_09` datos del proyecto y permisos; `cal_08` informe automático y rutas de fotos) con pruebas 93 y 94; front: paso 3 del asistente (aerogeneradores, jornada, zona horaria, casilla de la app), código asignado por la base, rutas de fotos tolerantes al prefijo y «Quitar daño» para técnicos.

**Tech Stack:** Postgres 17 + PostgREST (Docker), React 18 + Vite, Vitest + RTL.

**Spec:** `docs/superpowers/specs/2026-12-28-lo-que-pide-la-app-design.md` (decisiones del usuario del 28-dic).

## Global Constraints

- SQL solo en Docker `avances-norm-db`; nunca la nube. Pruebas BEGIN … ROLLBACK con suplantación; ensayo en seco, aplicar, `notify pgrst, 'reload schema'`; no correr 07/14/15/16. Volver a correr 49, 50, 76, 78, 87, 90, 91, 92 tras cada propuesta.
- No tocar ni leer daños viejos ni `wind_turbine_blades` más allá de lo que ya hace el informe.
- Front: `tx('…')` + `src/i18n/literals.en.json`; `FILES`/`MIGRATED_FILES`; solo tokens; mocks en línea; sin librerías nuevas; commits por ruta en español con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push; no tocar los `.md` borrados de la raíz.
- Valores: jornada inicial **576** minutos y lunes a viernes `{1,2,3,4,5}`; `work_days_per_week` = cantidad de días; `work_hours_per_week` = `576/60 × días` (redondeo a 2 decimales); `field_app` apagada = `NULL`, encendida = `'NUEVA'`; zona horaria por estado del parque (Quintana Roo → `America/Cancun`; Baja California → `America/Tijuana`; Sonora → `America/Hermosillo`; Baja California Sur, Sinaloa, Nayarit → `America/Mazatlan`; Chihuahua → `America/Chihuahua`; resto o desconocido → `America/Mexico_City`).
- Textos exactos: «Usar en la app de campo», «Aerogeneradores del proyecto», «Todos», «Este parque no tiene aerogeneradores cargados. Dalos de alta en Parques Eólicos.», «Jornada», «Minutos por día», «Días de trabajo», «No se puede quitar: tiene daños o capturas», «Quitar daño».

## Review Focus

1. **Dos personas crean proyecto a la vez:** códigos distintos, sin error. → T1.
2. **Editar quitando un aerogenerador con daños:** la base lo impide con mensaje claro y el portal no lo ofrece. → T1, T3.
3. **Daño finalizado sin número o sin equipo:** el disparador no falla la finalización de la app; el informe queda pendiente con su motivo. → T2.
4. **Foto con ruta `field-photos/…` y sin prefijo:** ambas se ven en el informe, la revisión y el cliente. → T2, T4.
5. **Jornada con sábado:** `work_weekdays` incluye 6 y los totales cuadran. → T3.

---

### Task 1: base — proyecto y permisos (`ops_09` + prueba 93)

**Files:** Create `supabase/proposals/ops_09_proyecto_para_la_app.sql`, `docker/local-db/tests/93_ops_09_proyecto_para_la_app.sql`; Modify `docker/local-db/normalizacion/21_seed_catalogos.sql` (quitar el tipo 11).

**Interfaces (Produces):**
- Código: disparador BEFORE INSERT en `projects_backoffice` que asigna `code = 'PE-' || lpad(n,4,'0') || '-' || yy` con el siguiente número del año entre **todos** los proyectos (SECURITY DEFINER, `pg_advisory_xact_lock`), ignorando el que mande el portal; índice único `projects_backoffice_code_key`. Antes de crearlo, la propuesta renumera duplicados existentes (el más nuevo toma el siguiente libre) y lo lista en NOTICE.
- `project_turbines`: RLS leer con proyecto visible; escribir con `projects:write` y proyecto visible; disparador: aerogenerador del parque del proyecto; DELETE bloqueado con «No se puede quitar: tiene daños o capturas» si hay `repair_damages` (no archivados) o capturas de campo (`photos`, `daily_report_milestones`, `damage_day_progress` u otras con ese `turbine_id` en el proyecto — el constructor lista cuáles revisó).
- Tipo de foto 11: borrar de `repair_photo_types` solo si ninguna fila de `photos`, `repair_photos`, `repair_damage_photos` lo usa (si alguna, abortar con mensaje).
- Columnas `photos.quality_rejected boolean NOT NULL DEFAULT false`, `daily_reports.missing_evidence_count integer NOT NULL DEFAULT 0 CHECK (missing_evidence_count >= 0)`.
- Lectura de `vehicle_models` para técnicos (rol `repairer`/`auxiliar` o colaborador activo).
- Quitar daños: `archive_project_damage` permite planner y coordinador de palas (como hoy) **y** al técnico activo del equipo del daño (`private.is_repair_team_member`); mismas reglas de trabajo de campo; se borra la política `repair_damages_admin_delete` (nadie borra filas).

- [ ] **Step 1:** prueba 93 (falla sin propuesta): dos inserciones sin código → códigos consecutivos únicos; código repetido manual → se ignora y asigna; `project_turbines` de otro parque falla; borrar uno con daño → mensaje exacto; tipo 11 ya no existe; columnas nuevas con sus defaults; técnico lee `vehicle_models`; técnico del equipo archiva un daño sin trabajo de campo y uno de otro equipo no; Calidad no puede borrar ni archivar.
- [ ] **Step 2:** propuesta + seed; en seco; aplicar; pruebas 49, 50, 76, 78, 87, 90, 91, 92, 93.
- [ ] **Step 3: Commit** `feat(db): proyectos listos para la app — códigos únicos, aerogeneradores, permisos y columnas (ops_09, prueba 93)`.

### Task 2: base — informe al finalizar y rutas de fotos (`cal_08` + prueba 94)

**Files:** Create `supabase/proposals/cal_08_informe_al_finalizar.sql`, `docker/local-db/tests/94_cal_08_informe_al_finalizar.sql`.

**Interfaces:** disparador AFTER UPDATE OF `status` en `repair_damages` (a `finalizado`) que crea el borrador del informe con la misma función interna que usa «Generar informe» de cal_07 (leer `supabase/proposals/cal_07_informe_pro002.sql`); si falta número o equipo, no crea y no falla la actualización (deja el daño listo para que el técnico vea «Falta …»). Rutas: una función `private.photo_object_name(path text) → text` que quita el prefijo `field-photos/` o `signatures/`; usarla en `client_report_photo_paths`, en la construcción del snapshot y en cualquier comparación con `storage.objects.name`.

- [ ] **Step 1:** prueba 94: finalizar un daño con número y equipo crea un borrador visible para el técnico; sin número no crea y la finalización pasa; foto con ruta `field-photos/p/d/x.jpg` y sin prefijo aparecen en el snapshot y en las rutas del cliente igual.
- [ ] **Step 2:** propuesta; en seco; aplicar; correr 87, 91, 92, 93, 94.
- [ ] **Step 3: Commit** `feat(db): el informe se crea al finalizar el daño y las rutas de fotos aceptan el prefijo (cal_08, prueba 94)`.

### Task 3: paso 3 del asistente — aerogeneradores, jornada, zona horaria y casilla de la app

**Files:** Modify `src/pages/operations/projects/ProjectWizardSteps.jsx` (`DatesStep`), `projectWizardLogic.js` (borrador `turbineIds`, `dailyWorkMinutes`, `workWeekdays`, `fieldApp`; validación; `projectFields`; `draftFingerprint`; zona horaria por estado), `ProjectWizardPage.jsx` (carga aerogeneradores del parque para el paso 3; tarjeta 3 con «{{n}} WTG» de los elegidos), `src/data/repositories/projectsRepository.js` (guardar/leer `project_turbines`, jornada, `field_app`, `time_zone`; dejar de enviar `code` — lo asigna la base — y leer el código devuelto), `TeamBoard.jsx`/`TeamCard.jsx` (el paso 4 solo ofrece aerogeneradores del proyecto). Tests: `project-wizard.test.jsx`, `project-wizard-logic.test.js`, `projects.test.js`.

- [ ] **Step 1: Pruebas que fallan:** el paso 3 lista los aerogeneradores del parque con casillas y «Todos»; el número se calcula de los elegidos (ya no se escribe a mano); parque sin aerogeneradores → aviso exacto y no deja avanzar; jornada inicia en 576 y lunes–viernes; marcar sábado guarda `{1,2,3,4,5,6}`, `work_days_per_week = 6`, `work_hours_per_week = 57.6`; zona horaria de un parque en Quintana Roo = `America/Cancun`; casilla «Usar en la app de campo» apagada → `field_app` nulo, encendida → `'NUEVA'`; al editar, un aerogenerador con daños aparece bloqueado con «No se puede quitar: tiene daños o capturas»; el paso 4 solo muestra los aerogeneradores del proyecto; crear ya no manda `code` y usa el devuelto.
- [ ] **Step 2–4:** FAIL → implementar → PASS; lint; suite completa.
- [ ] **Step 5: Commit** `feat(operaciones): paso 3 con aerogeneradores, jornada y casilla de la app; código lo asigna la base`.

### Task 4: rutas de fotos en el portal y «Quitar daño» del técnico

**Files:** Create `src/lib/photoPath.js` (`objectName(path) → string` quita `field-photos/` o `signatures/` del inicio); Modify `src/data/repositories/repairReportRepository.js`, `repairReviewRepository.js`, `clientProjectsRepository.js` (o donde se firmen fotos de `photos`) para usar `objectName`; `src/pages/repairReport/MyRepairReportsPage.jsx` (botón «Quitar daño» en daños sin trabajo de campo de su equipo, con confirmación, vía `archive_project_damage`; el borrador automático se abre con «Abrir»). Tests correspondientes.

- [ ] **Step 1:** pruebas: `objectName('field-photos/p/d/x.jpg') === 'p/d/x.jpg'` y sin prefijo igual; los repositorios firman el nombre sin prefijo; «Quitar daño» solo en daños sin trabajo de campo, confirma y recarga; un daño con borrador muestra «Abrir» sin «Generar informe».
- [ ] **Step 2–4:** FAIL → implementar → PASS; lint; suite completa.
- [ ] **Step 5: Commit** `feat(reparación): fotos de la app con o sin prefijo y el técnico puede quitar daños sin trabajo`.

### Task 5: verificación y entrega

- [ ] **Step 1:** navegador (controlador): crear un proyecto de Palas eligiendo aerogeneradores, jornada con sábado y casilla de la app; comprobar en la base código único, `project_turbines`, jornada, `field_app`; intentar quitar un aerogenerador con daños; como técnico quitar un daño sin trabajo.
- [ ] **Step 2:** `docs/ENTREGA.md` (parte C y respuestas a la guía de la app). Commit `docs: entrega con lo que pide la app`.
