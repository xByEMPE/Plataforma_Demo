# Etapa 3 (2 de 3) — Informe de reparación PRO-002 — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el técnico arme en el portal el informe oficial VND-F01-COP-OPE-PRO-002 de cada daño, que lo revise el coordinador, que Calidad lo acepte (y eso libere el daño) y que el cliente lo firme, con el PDF dibujado desde una foto fija de cada versión.

**Architecture:** Sobre el circuito `cal_01` (`service_reports` / `service_report_versions` / observaciones) se agrega un borrador editable por informe (`service_report_drafts`, con quién lo tiene: técnico o coordinador), la foto fija `snapshot` en cada versión y funciones de la base que hacen cada paso (iniciar, guardar borrador, enviar, revisar, devolver, firmar). El front tiene un repositorio, un generador de PDF con jsPDF (una función por sección, siguiendo `src/pages/reportViewer/pdf/`) y tres pantallas: técnico, revisión (coordinador y Calidad) y cliente.

**Tech Stack:** PostgreSQL 17 (propuestas + pruebas `DO $$ … ASSERT`), React 18 + Vite, Vitest + RTL, jsPDF 4, Supabase JS.

**Spec:** `docs/superpowers/specs/2026-12-23-informe-reparacion-pro002-design.md` (aprobado 2026-12-24). Formato de referencia: `C:\Users\Usuario\Downloads\ReporteReparacion.pdf` (extraer con `pdftotext -layout`; no cabe en el repo).

## Global Constraints

- Mismos que la etapa 1b y la parte 1: `tx('…')` + `src/i18n/literals.en.json`; archivo nuevo con `tx()` en `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`; colores solo con tokens y UI nueva en `MIGRATED_FILES` de `src/test/no-raw-colors.test.js`; mocks Proxy en línea; SQL solo en `supabase/proposals/` + `docker/local-db/tests/` aplicado en `avances-norm-db`, nunca en la nube; pruebas `BEGIN; … ROLLBACK;` con suplantación; commits por ruta en español con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push; no tocar los `.md` borrados del árbol (DOCUMENTACION_TECNICA, REPORTE_*).
- Siguiente número de prueba: **86**. Rama `feat/portal-etapa1b`.
- El PDF va en español (no pasa por `tx()`); la pantalla sí.
- Revisión del coordinador: roles `coord_palas` o `planner_palas` con el daño visible (`private.visible_damage_ids()`). Calidad: `private.has_permission('quality','write')`. Quien acepta no puede ser quien aprobó como coordinador esa versión.
- Motivos de devolución: obligatorios, mínimo **10** caracteres sin espacios a los lados.
- Se puede iniciar un informe solo si el daño está `finalizado`, no archivado, con ≥1 proceso distinto de `NO_REALIZADO` y todos esos `APROBADO`.
- Todo campo, valor, lista, foto o sección sin dato se **omite** en el PDF.
- Consumos: solo `voided = false`. Paso nulo = «General»: va solo en la lista final.
- Herramientas: las activas de `public.tools` (39) en su `sort_order`, con X en las marcadas.
- Encabezado de cada página: `SISTEMA DE GESTIÓN INTEGRAL` · `Reporte de Reparación de Pala` · `VND-F01-COP-OPE-PRO-002` · `Código: A-<repair_number>` · `Versión: <version_no con 4 dígitos>` · `Actualización: <fecha de la versión dd/mm/aaaa>` · `Página: X de N`; pie `Vindgroup © <año>` · `Pagina X de N`.

## Review Focus

1. **Doble clic en Enviar, Aprobar, Devolver, Aceptar o Firmar:** una sola versión / un solo paso (bloqueo de fila en la base y candado en la pantalla). → T3 y T6/T7.
2. **Alguien que no tiene el borrador lo edita o lo envía** (el técnico después de enviarlo; el coordinador mientras lo tiene el técnico): error claro, nada cambia. → T2.
3. **Cambian los datos de campo después de aceptar** (corrección de valor, consumo nuevo, foto nueva): la versión aceptada se dibuja igual. → T2 (prueba sobre `snapshot`) y T5.
4. **Daño sin fotos, sin materiales o proceso sin valores:** el PDF sale sin esas secciones, sin error ni títulos vacíos. → T5.
5. **Cliente que abre el informe de otra empresa o una versión no aceptada:** no ve nada (ni fila ni fotos). → T3.

---

### Task 1: paso del consumo en la base

**Files:**
- Create: `supabase/proposals/app_06_paso_del_consumo.sql`
- Test: `docker/local-db/tests/86_app_06_paso_del_consumo.sql`

**Interfaces:**
- Produces: `public.repair_material_consumptions.process_id smallint NULL REFERENCES public.repair_processes(id)` (mismo tipo y FK que el script del equipo de la app, `C:\Users\Usuario\Downloads\ENTREGA_MATERIALES_POR_PASO.md`), índice por `process_id`.

- [ ] **Step 1: Prueba que falla** (`86`): la columna existe, es `smallint`, admite nulo, su FK apunta a `repair_processes(id)`; como `repairer@` un consumo con `process_id = 6` y otro con nulo se guardan (en un daño en proceso de su equipo); `process_id = 99` falla por FK; el permiso de lectura del cliente no cambia.
- [ ] **Step 2:** correr la prueba sin la propuesta → FAIL.
- [ ] **Step 3:** propuesta idempotente (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), encabezado que explica que es la misma columna que `app_06` de la app y que ambos scripts pueden correr en cualquier orden; reversa al final.
- [ ] **Step 4:** en seco, aplicar, `notify pgrst, 'reload schema'`, correr 86 y 84, 85 → PASS.
- [ ] **Step 5: Commit** `feat(db): app_06 paso del consumo (misma columna que la app, solo Docker)`.

### Task 2: borrador y foto fija del informe (lado del técnico)

**Files:**
- Create: `supabase/proposals/cal_07_informe_pro002.sql` (parte 1 de 2: borrador, contenido y envío)
- Test: `docker/local-db/tests/87_cal_07_informe_pro002.sql`

**Interfaces:**
- Consumes: T1; `cal_01` (`service_reports`, `service_report_versions`, `guard_report_version`), `cal_05` (procesos aprobados), `cal_06` (`tools`).
- Produces:
  - Tabla `public.service_report_drafts(report_id uuid PK REFERENCES service_reports ON DELETE CASCADE, holder text NOT NULL CHECK (holder IN ('tecnico','coordinador')), content jsonb NOT NULL, return_reason text, updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now())`. RLS: lee el equipo del daño, el coordinador/planner con el daño visible y Calidad; nunca el cliente; nadie escribe directo (solo funciones).
  - Columnas nuevas en `service_report_versions`: `snapshot jsonb` (obligatoria cuando el informe es `reparacion`), `coordinator_approved_by uuid`, `coordinator_approved_at timestamptz`, `coordinator_name text`, `client_signer_name text`.
  - `private.build_repair_report_content(p_damage uuid) RETURNS jsonb` (DEFINER): contenido editable armado de los datos de campo:
    `{ "format_version": 1, "processes": [ { "process_id", "code", "name", "sort_order", "date" (submitted_at::date), "values": [ { "key", "unit", "value" } ], "materials": [ { "material_id", "name", "quantity", "unit", "lot" } ], "photos": [ { "photo_id", "photo_type_id", "type_name", "type_sort", "storage_path", "excluded": false } ] } ], "consumables": [ { "material_id", "name", "serial": "NA", "lot", "expiry": "NA", "quantity", "unit" } ], "tool_ids": [] }`
    procesos sin `NO_REALIZADO`, por `sort_order`; valores de `params` con la unidad de `repair_parameters`; materiales = consumos no anulados con ese `process_id` (sumados por material, lote y unidad); consumibles = todos los consumos no anulados (misma suma); fotos `context = 'REPAIR'` activas del proceso, por `repair_photo_types.sort_order`.
  - `public.start_repair_report(p_damage uuid) RETURNS uuid` (DEFINER): solo un técnico activo del equipo del daño; valida las condiciones de Global Constraints; crea `service_reports` (`report_type 'reparacion'`, `repair_damage_id`, `folio 'A-'||repair_number`) si no existe y el borrador (`holder 'tecnico'`, `content` armado) si no existe; devuelve el id del informe. Errores: «El daño no está finalizado», «El daño tiene procesos sin aprobar», «Solo el técnico del daño inicia su informe».
  - `public.save_repair_report_draft(p_report uuid, p_content jsonb) RETURNS void` (DEFINER): solo quien tiene el borrador (técnico del equipo si `holder='tecnico'`; coordinador/planner con el daño visible si `holder='coordinador'`); valida `format_version = 1`, que los `photo_id` sean un subconjunto de las fotos del daño, que los `tool_ids` existan y estén activos, cantidades > 0. Error si no lo tiene: «El informe no está en tus manos».
  - `public.submit_repair_report(p_report uuid) RETURNS smallint` (DEFINER, `FOR UPDATE` sobre el borrador): crea la versión N+1 con `snapshot` = contenido del borrador sin las fotos `excluded` + cabecera armada en ese momento:
    `"report": { "folio", "code", "version_no", "generated_at" }`, `"damage": { "repair_number", "blade_serial", "repair_type", "damage_type", "relative_humidity", "ambient_temperature", "severity", "depth", "shell_side", "edge_side", "radius_start_mm", "radius_end_mm", "length_mm", "width_mm", "inspection_date" }`, `"turbine": { "name", "model", "manufacturer" }`, `"blade": { "position", "serial_number", "length_m" }`, `"project": { "code", "name", "client_name", "wind_farm_name" }`, `"technician": { "name" }`, `"tools": [ { "id", "category", "name", "used": bool } ]` (las 39 activas).
    Si lo envía el técnico, la versión queda `ENVIADO_A_REVISION` y el borrador pasa a nadie (`holder` se queda, pero `save` exige que no haya versión abierta); si lo envía el coordinador (tras una devolución de Calidad), la versión pasa directo a `ENVIADO_A_CALIDAD` con `coordinator_approved_*` y `coordinator_name`. Avisos: al coordinador/planner del proyecto («Informe de reparación por revisar») o a Calidad («Informe de reparación por aceptar»).

- [ ] **Step 1: Pruebas que fallan** (`87`, parte técnico): `start` rechaza daño en proceso / con procesos pendientes / otro técnico / cliente; crea informe y borrador una sola vez (llamarlo dos veces devuelve el mismo id); el contenido trae procesos en orden de catálogo, sin NO_REALIZADO, materiales por paso, «General» solo en consumibles, fotos por tipo; `save` del técnico guarda herramientas y quita una foto; `save` con un `photo_id` ajeno o una herramienta inexistente falla; `submit` crea la versión 1 `ENVIADO_A_REVISION` con `snapshot` (39 herramientas, sin la foto excluida); después del envío el técnico ya no puede guardar ni enviar («El informe no está en tus manos»); dos `submit` seguidos dejan una sola versión; corregir un valor o agregar un consumo después **no** cambia el `snapshot` de la versión 1; el cliente no lee borradores.
- [ ] **Step 2:** en seco → FAIL.
- [ ] **Step 3:** implementar la parte 1 de `cal_07` (idempotente; bloque final de ASSERTs de permisos y columnas).
- [ ] **Step 4:** en seco con 84–86, aplicar, recargar pgrst, correr 87 → PASS.
- [ ] **Step 5: Commit** `feat(db): cal_07 borrador y foto fija del informe PRO-002 (técnico)`.

### Task 3: revisión, devolución, aceptación y firma

**Files:**
- Modify: `supabase/proposals/cal_07_informe_pro002.sql` (parte 2), `docker/local-db/tests/84_cal_05_revision_de_procesos.sql` (liberar ya no es directo)
- Test: `docker/local-db/tests/87_cal_07_informe_pro002.sql` (parte revisión)

**Interfaces:**
- Consumes: T2.
- Produces:
  - `public.review_repair_report(p_report uuid, p_version smallint, p_approve boolean, p_reason text) RETURNS void` (DEFINER, `FOR UPDATE`): paso del coordinador (versión `ENVIADO_A_REVISION`): aprobar → `ENVIADO_A_CALIDAD` pasando por `REVISION_COORDINADOR`, con `coordinator_approved_by/at/name`, aviso a Calidad; devolver → `RECHAZADO` + observación con el motivo, borrador `holder 'tecnico'` y `return_reason`, aviso al técnico («Informe devuelto por el coordinador»). Paso de Calidad (versión `ENVIADO_A_CALIDAD`): aceptar → `ACEPTADO` pasando por `REVISION_CALIDAD` y escribe la firma `calidad` del daño (si no existe) en la misma transacción, avisos al técnico y a los clientes del proyecto («Informe de reparación disponible»); devolver → `RECHAZADO` + observación, borrador `holder 'coordinador'`, aviso al coordinador/planner («Informe devuelto por Calidad»). Errores: «Sin permiso para revisar este informe», «El motivo debe tener al menos 10 caracteres», «Quien acepta no puede ser quien aprobó como coordinador», «La versión ya no está en revisión».
  - `public.return_repair_report_to_technician(p_report uuid, p_reason text) RETURNS void`: solo el coordinador/planner con el borrador en sus manos; pasa `holder` a `'tecnico'` con el motivo y avisa.
  - `public.sign_repair_report(p_report uuid, p_version smallint) RETURNS void`: firma electrónica del cliente del proyecto sobre la versión `ACEPTADO`; sella `client_signed_by/at` y `client_signer_name` (nombre del contacto ligado o el correo); «Esta versión ya está firmada».
  - Política de lectura de `storage.objects` en el bucket `field-photos` para el cliente: solo rutas que aparecen en el `snapshot` de una versión `ACEPTADO` de sus proyectos (helper `private.client_report_photo_paths()`).
  - `release_repair_damage`: `REVOKE EXECUTE … FROM authenticated` (la aceptación escribe la firma); la prueba 84 cambia sus casos de liberar a llamarla como postgres o a aceptar un informe.
- [ ] **Step 1: Pruebas que fallan** (`87`, parte revisión): coordinador aprueba (aviso a Calidad, nombre guardado) y devuelve con motivo corto → error y largo → borrador al técnico con aviso; supervisor/cliente/otro técnico no revisan; Calidad acepta → versión `ACEPTADO`, firma `calidad` única, `private.repair_released` verdadero, el cliente ve la fila en `client_released_damages` y la versión; Calidad devuelve → borrador al coordinador, que guarda, lo regresa al técnico o lo reenvía (versión nueva directo a Calidad); el mismo usuario con ambos permisos no acepta lo que aprobó; dos aceptaciones seguidas → una sola firma; el cliente firma una vez y la segunda falla; un cliente de otra empresa no ve la versión ni las fotos; el cliente no lee observaciones ni borradores; `authenticated` ya no ejecuta `release_repair_damage`; 84 sigue en verde con su cambio.
- [ ] **Step 2:** en seco → FAIL.
- [ ] **Step 3:** implementar la parte 2 de `cal_07` y ajustar 84.
- [ ] **Step 4:** aplicar, recargar pgrst, correr 84, 85, 86, 87, 78, 81 → PASS.
- [ ] **Step 5: Commit** `feat(db): cal_07 revisión, devolución, aceptación y firma del informe PRO-002`.

### Task 4: repositorio del informe

**Files:**
- Create: `src/data/repositories/repairReportRepository.js`
- Test: `src/data/repositories/repair-report.test.js`

**Interfaces:**
- Consumes: T2, T3.
- Produces `getRepairReportRepository()`:
  - `listMyDamages(): Promise<Array<{ damageId, projectCode, turbine, blade, damageType, status, reportId|null, step: 'procesos'|'listo'|'borrador'|'devuelto'|'en_revision'|'en_calidad'|'aceptado', returnReason|null }>>` — daños del técnico (de sus equipos) con su estado de informe.
  - `listForReview(): Promise<Array<{ reportId, versionNo, step: 'coordinador'|'calidad'|'devuelto_a_coordinador', projectCode, turbine, damageType, technician, submittedAt }>>` — lo que le toca a quien entra (coordinador/planner o Calidad).
  - `getReport(reportId): Promise<{ report, draft|null, versions: Array<{ versionNo, status, snapshot, coordinatorName, clientSignerName, clientSignedAt, createdAt, releasedAt }>, observations: Array<{ versionNo, comment, raisedAt }> }>` (el cliente recibe solo versiones aceptadas, sin observaciones ni borrador).
  - `listTools(): Promise<Array<{ id, category, name }>>`.
  - `start(damageId)`, `saveDraft(reportId, content)`, `submit(reportId)`, `review(reportId, versionNo, approve, reason)`, `returnToTechnician(reportId, reason)`, `sign(reportId, versionNo)` → RPC de T2/T3; error → `Error(mensaje de la base)`.
  - `photoUrl(storagePath): Promise<string|null>` — URL firmada de 1 hora de `field-photos`, `null` si falla.
- [ ] **Step 1: Pruebas que fallan** (Proxy en línea con `state.rpc`): cada acción llama su RPC con los argumentos exactos y propaga el mensaje; `listMyDamages` calcula `step` en los 7 casos; `listForReview` separa coordinador / Calidad / devuelto; `getReport` del cliente filtra; `photoUrl` firma 3600 s y da `null` si falla; lecturas paginadas de a 1000 con orden estable.
- [ ] **Step 2:** `npx vitest run src/data/repositories/repair-report.test.js` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS; lint.
- [ ] **Step 5: Commit** `feat(calidad): repositorio del informe de reparación PRO-002`.

### Task 5: PDF del informe

**Files:**
- Create: `src/pages/repairReport/pdf/buildRepairReportModel.js`, `src/pages/repairReport/pdf/drawRepairReportPdf.js`, y una función por sección en `src/pages/repairReport/pdf/sections/` (`cover`, `contents`, `disclaimer`, `infoTable`, `damageInfo`, `tools`, `processSection`, `consumables`, `signatures`), `src/pages/repairReport/pdf/layout.js` (encabezado/pie)
- Test: `src/pages/repairReport/pdf/repair-report-pdf.test.js`

**Interfaces:**
- Consumes: forma del `snapshot` (T2); etiquetas cortas `src/pages/operations/review/parameterLabels.js`.
- Produces:
  - `buildRepairReportModel(snapshot, { coordinatorName, clientSignerName }) → { header, sections: Array<{ id, title, ... }> }` — puro: decide qué secciones van y en qué orden, omite vacíos, marca herramientas, arma la tabla de firmas («Electrónica» o «Pendiente»).
  - `drawRepairReportPdf(model, { photoUrl }) → Promise<jsPDF>` — A4 vertical, mm; fotos en cuadrícula de 2 columnas con su pie; foto sin URL = recuadro gris con el pie; índice con la página real de cada sección.
  - `downloadRepairReportPdf(snapshot, opts)` — arma y descarga `Informe_<code>_v<version>.pdf`.
  - `diffRepairReportSnapshots(prev, next) → Array<{ section: 'valores'|'materiales'|'consumibles'|'herramientas'|'fotos', label, before, after }>` (en `buildRepairReportModel.js`): qué cambió entre dos versiones (meta 4 del spec); T7 lo muestra.
- Texto fijo «Limitación de responsabilidades»: el del formato (pág. 3), copiado del PDF de referencia.
- [ ] **Step 1: Pruebas que fallan:** el modelo ordena procesos por `sort_order`; omite proceso sin valores ni materiales ni fotos (pero conserva el título si tiene alguno), omite la lista final si no hay consumibles; 39 herramientas con X solo en las usadas; firmas con «Pendiente» sin coordinador/cliente; `diffRepairReportSnapshots` detecta un valor cambiado, un consumible quitado, una herramienta marcada y una foto quitada, y da `[]` entre versiones iguales; encabezado `Código: A-61`, `Versión: 0002`; el PDF de un snapshot completo se genera sin error, tiene «Página: 1 de N» y N > 3; un snapshot sin fotos ni materiales también se genera.
- [ ] **Step 2:** `npx vitest run src/pages/repairReport` → FAIL.
- [ ] **Step 3:** implementar siguiendo el estilo de `src/pages/reportViewer/pdf/`.
- [ ] **Step 4:** PASS; lint; suite completa.
- [ ] **Step 5: Commit** `feat(calidad): PDF del informe de reparación PRO-002`.

### Task 6: «Mis informes de reparación» del técnico

**Files:**
- Create: `src/pages/repairReport/MyRepairReportsPage.jsx`, `src/pages/repairReport/RepairReportEditor.jsx`
- Modify: `src/config/appRoutes.jsx` (rutas `/campo/reparaciones` y `/campo/reparaciones/:damageId` a estas páginas)
- Test: `src/pages/repairReport/my-repair-reports.test.jsx`, `src/pages/repairReport/repair-report-editor.test.jsx`

**Interfaces:**
- Consumes: T4, T5.
- Produces: `RepairReportEditor` reutilizable con `{ reportId, role: 'tecnico'|'coordinador', onSent }` (T7 lo usa para el coordinador).
- [ ] **Step 1: Pruebas que fallan:** la lista muestra cada daño con su estado («Procesos en revisión», «Listo para generar informe», «Borrador», «Devuelto: <motivo>», «En revisión del coordinador», «En revisión de Calidad», «Aceptado»); «Generar informe» solo en `listo` y llama `start`; el editor muestra procesos con valores editables (con la validación de tipo de la parte 1), materiales por paso y consumibles editables (cantidad > 0, quitar renglón), fotos con «Quitar del informe», herramientas por categoría con casillas; «Guardar» llama `saveDraft` con el contenido; «Vista previa» llama `downloadRepairReportPdf`; «Enviar a revisión» pide confirmación, guarda, envía (una sola vez con doble clic) y vuelve a la lista; el motivo de devolución se ve arriba; errores → toast con el mensaje.
- [ ] **Step 2:** `npx vitest run src/pages/repairReport` → FAIL.
- [ ] **Step 3:** implementar con los componentes de Mi panel y la revisión de la parte 1.
- [ ] **Step 4:** PASS; lint; `src/i18n src/test src/config`; suite completa.
- [ ] **Step 5: Commit** `feat(calidad): el técnico arma y envía su informe PRO-002`.

### Task 7: revisión del informe (coordinador y Calidad) y cambio de «Liberar daño»

**Files:**
- Create: `src/pages/quality/RepairReportsReview.jsx`
- Modify: `src/pages/quality/RepairReportsPage.jsx` (pestaña «Informes»), `src/pages/operations/review/DamageReviewDetail.jsx` y `RepairReviewPage.jsx` (sin «Liberar daño»; «Listo para liberar» → «Esperando informe del técnico»), `src/data/repositories/repairReviewRepository.js` si hace falta
- Test: `src/pages/quality/repair-reports-review.test.jsx`, pruebas existentes de la revisión

**Interfaces:**
- Consumes: T4, T5, T6 (`RepairReportEditor`).
- [ ] **Step 1: Pruebas que fallan:** la pestaña lista lo que le toca a quien entra (coordinador: por revisar y devueltos por Calidad; Calidad: por aceptar); abrir muestra versión, técnico, historial de motivos, «Cambios respecto a la versión anterior» (de `diffRepairReportSnapshots`, oculto en la versión 1) y «Ver PDF»; coordinador: «Aprobar» y «Devolver al técnico» (motivo ≥10 con `RejectReasonDialog`); Calidad: «Aceptar y liberar» (con confirmación: «El cliente verá el daño y su informe») y «Devolver al coordinador»; un devuelto por Calidad abre `RepairReportEditor` con `role 'coordinador'` y «Devolver al técnico»; doble clic → una llamada; la revisión de procesos ya no muestra «Liberar daño» y el daño listo dice «Esperando informe del técnico».
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS; lint; `src/pages/operations/review src/pages/quality src/i18n src/test src/config`; suite completa.
- [ ] **Step 5: Commit** `feat(calidad): revisión y aceptación del informe PRO-002`.

### Task 8: el cliente ve y firma el informe

**Files:**
- Modify: `src/pages/operations/review/ClientPublishedRepairsPage.jsx`
- Test: `src/pages/operations/review/client-published-repairs.test.jsx`

**Interfaces:**
- Consumes: T4, T5.
- [ ] **Step 1: Pruebas que fallan:** cada daño liberado con informe muestra «Ver informe» (PDF de la versión aceptada) y «Firmar informe» si no está firmado (confirmación, una sola llamada); firmado → «Firmado el <fecha>»; el PDF del cliente no trae observaciones; daño liberado sin informe (datos viejos) → sin botones.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS; lint; suite completa.
- [ ] **Step 5: Commit** `feat(calidad): el cliente consulta y firma el informe PRO-002`.

### Task 9: datos de prueba, verificación y entrega

**Files:**
- Create: `docker/local-db/seed_ficticio_etapa3_informe.sql`
- Modify: `docs/ENTREGA.md`

- [ ] **Step 1: Seed** (idempotente, ids `3b000000-…`, ASSERT final, como postgres), en `PE-0001-26` con el técnico `repairer@`: (a) daño finalizado con 4 procesos aprobados (EPDR, EGCL, LFV, AP), valores, fotos de los 4 tipos, consumos con paso y «General», listo para generar; (b) informe devuelto por el coordinador con motivo; (c) informe devuelto por Calidad (borrador en el coordinador); (d) informe aceptado sin firmar. Dos corridas → mismos conteos.
- [ ] **Step 2:** navegador (lo hace el controlador): `repairer@` genera (a), marca herramientas, quita una foto, ve la vista previa y envía; `coord_palas`/`planner_palas` lo aprueba y devuelve otro; `quality@` acepta (a) y devuelve otro; `client@` ve (a) en «Reparaciones publicadas», abre el PDF y firma; revisar el PDF contra el formato de referencia (encabezado, índice, secciones, firmas). Capturas.
- [ ] **Step 3:** `docs/ENTREGA.md`: etapa 3 parte 2 hecha (app_06, cal_07, pruebas 86–87, seed nuevo en el orden, siguiente número 88, pasos para la nube). Commit `docs: entrega con el informe PRO-002`.
