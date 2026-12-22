# Etapa 3 (1 de 3) — Revisión de reparaciones con datos reales — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que Calidad, el coordinador y el planner de palas revisen en el portal los procesos que manda la app (aprobar, rechazar con motivo y aviso al técnico, corregir un valor con rastro), liberen el daño y consulten el archivo de liberados.

**Architecture:** La base ya guarda procesos (`process_runs`), fotos (`photos`) y consumos; ya valida quién revisa (`guard_process_run_review`) y qué es «liberado» (`private.repair_released`). Una propuesta `cal_05` agrega tres funciones (revisar, corregir valor, liberar), una tabla de correcciones y fecha/autor en la firma de liberación. El front cambia la maqueta `RepairReviewPage` y la pestaña Archivo de `RepairReportsPage` a datos reales con un repositorio nuevo.

**Tech Stack:** PostgreSQL 17 (propuesta + prueba `DO $$ … ASSERT`), React 18 + Vite, Vitest + RTL, Supabase JS (storage firmado para fotos).

**Spec:** `docs/superpowers/specs/2026-12-22-revision-reparaciones-design.md` (aprobado 2026-12-22).

## Global Constraints

- Mismos que `docs/superpowers/plans/2026-12-22-portal-correcciones-etapa1b.md`: `tx('…')` + `src/i18n/literals.en.json`; archivo nuevo con `tx()` en `FILES` de `src/i18n/frontend-por-rol-i18n.test.js`; colores solo con tokens y UI nueva en `MIGRATED_FILES` de `src/test/no-raw-colors.test.js`; mocks Proxy en línea; SQL solo en `supabase/proposals/` + `docker/local-db/tests/` aplicado en `avances-norm-db`, nunca en la nube; pruebas `BEGIN; … ROLLBACK;` con suplantación; commits por ruta en español con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; sin push.
- Siguiente número de prueba: **84**. Rama `feat/portal-etapa1b`.
- Revisores = quien tiene `repair_reviews:approve` (quality, coord_palas, planner_palas, ti_lead); ven los daños que da `private.visible_damage_ids()`. El cliente nunca ve procesos ni correcciones (per_11).
- Motivo de rechazo: obligatorio, mínimo **10** caracteres (sin espacios a los lados).
- Los procesos `NO_REALIZADO` no se muestran y no cuentan para liberar. «Liberable» = daño `finalizado` y todos sus procesos distintos de `NO_REALIZADO` en `APROBADO` (y al menos uno).

## Review Focus

1. **Doble clic en Aprobar, Rechazar o Liberar:** una sola acción. → T3.
2. **Liberar un daño con un proceso todavía ENVIADO o en BORRADOR:** error claro «El daño tiene procesos sin aprobar», sin firma. → T1.
3. **Corregir un valor de un proceso ya aprobado o rechazado:** no se permite (solo ENVIADO_A_CALIDAD). → T1.
4. **Técnico sin cuenta** (colaborador sin `user_id`) cuyo proceso se rechaza: el rechazo se guarda y no falla por el aviso. → T1.
5. **Daño sin fotos o proceso sin parámetros:** el detalle muestra «Sin fotos» / «Sin valores capturados», nunca error. → T3.

---

### Task 1 (SQL): `cal_05_revision_de_procesos` + prueba 84

**Files:**
- Create: `supabase/proposals/cal_05_revision_de_procesos.sql`
- Test: `docker/local-db/tests/84_cal_05_revision_de_procesos.sql`

**Interfaces:**
- Produces (para T2):
  - `repair_damage_signoffs`: columnas nuevas `signed_by uuid` (→ `auth.users`) y `signed_at timestamptz NOT NULL DEFAULT now()`; las filas existentes quedan con `now()` de la migración.
  - Tabla `public.process_run_corrections(id uuid PK default, run_id uuid NOT NULL → process_runs ON DELETE CASCADE, param_key text NOT NULL, old_value jsonb, new_value jsonb, corrected_by uuid NOT NULL, corrected_at timestamptz NOT NULL default now())`, RLS: SELECT con la misma regla que `process_runs_select` (sin cliente); sin INSERT/UPDATE/DELETE para `authenticated` (solo la función escribe). Auditoría como las demás tablas.
  - `public.review_process_run(p_run uuid, p_approve boolean, p_comment text DEFAULT NULL) RETURNS void` — SECURITY DEFINER, `SET search_path TO ''`; exige `repair_reviews:approve` y que el daño esté en `private.visible_damage_ids()` del que llama (42501 «Sin permiso para revisar este proceso»); solo `ENVIADO_A_CALIDAD` (P0001 «El proceso no está enviado a Calidad»); rechazar exige `btrim(p_comment)` de 10+ (P0001 «El motivo del rechazo debe tener al menos 10 caracteres»); escribe `status`, `quality_comment` (en rechazo), `quality_reviewed_by = auth.uid()`, `quality_reviewed_at = now()`; al rechazar, `private.notify_user(<user del colaborador del proceso>, 'sistema', 'Proceso rechazado por Calidad', '<proceso> · <código del proyecto> · <motivo>', NULL)` (si no tiene cuenta, no avisa y no falla).
  - `public.correct_process_run_value(p_run uuid, p_key text, p_value jsonb) RETURNS void` — SECURITY DEFINER; mismo permiso; solo `ENVIADO_A_CALIDAD`; `p_key` debe existir en `params` (P0001 «El valor no existe en el proceso»); guarda la fila en `process_run_corrections` y actualiza `params`.
  - `public.release_repair_damage(p_damage uuid) RETURNS void` — SECURITY DEFINER; mismo permiso; daño `finalizado` (P0001 «El daño no está finalizado»); todos los procesos ≠ `NO_REALIZADO` en `APROBADO` y al menos uno (P0001 «El daño tiene procesos sin aprobar»); sin firma `calidad` previa (P0001 «El daño ya está liberado»); inserta `repair_damage_signoffs(damage_id, signer_role 'calidad', legacy_signer_id auth.uid()::text, signed_by auth.uid())`.
  - Las tres con `GRANT EXECUTE TO authenticated` (revocado a PUBLIC/anon).

- [ ] **Step 1: Prueba 84** (datos propios en la transacción, estilo `docker/local-db/tests/82_alm_06_vista_consumo_de_campo.sql`: un daño en `PE-0001-26` con 3 procesos —EPDR ENVIADO, LFV ENVIADO, AR NO_REALIZADO—, colaborador del proceso con cuenta y otro sin cuenta):
  - T1 como `quality@`: aprobar EPDR → APROBADO con revisor y fecha; rechazar LFV con «Falta foto final del laminado» → RECHAZADO con el comentario y 1 aviso al usuario del técnico; rechazar con «corto» → error del motivo; revisar un APROBADO → error «no está enviado».
  - T2 corregir: en un proceso ENVIADO cambiar `params.espesor_mm` de 2 a 3 → `params` actualizado y 1 fila en `process_run_corrections` con old 2 / new 3; corregir un APROBADO → error; clave inexistente → error.
  - T3 liberar: con LFV RECHAZADO → «procesos sin aprobar»; con el daño `en_proceso` → «no está finalizado»; todo aprobado (AR NO_REALIZADO ignorado) y finalizado → firma `calidad` con `signed_by` y `private.repair_released(d)` = true; liberar otra vez → «ya está liberado».
  - T4 técnico sin cuenta: rechazar su proceso funciona y no crea aviso.
  - T5 como `planner_palas@` (tiene approve) sobre un daño que no ve → 42501; como `supervisor@` (sin approve) → 42501; como `client@` → 42501 y 0 filas de `process_run_corrections`.
  - T6 grants: `anon` sin EXECUTE.
- [ ] **Step 2:** Prueba sola → FAIL (funciones inexistentes).
- [ ] **Step 3: Propuesta** (encabezado como `alm_06`, idempotente: `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `DROP POLICY IF EXISTS`; reversa documentada).
- [ ] **Step 4:** En seco → verde; aplicar; `notify pgrst, 'reload schema'`; correr 84, 78, 81, 82 aplicadas.
- [ ] **Step 5: Commit** `feat(db): cal_05 revisión de procesos, corrección con rastro y liberación del daño (solo Docker)`.

---

### Task 2: repositorio de revisión

**Files:**
- Create: `src/data/repositories/repairReviewRepository.js`
- Test: `src/data/repositories/repair-review.test.js`

**Interfaces:**
- Consumes: T1; tablas `process_runs`, `photos`, `repair_material_consumptions`, `repair_damages`, `repair_processes(id, name, code)`, `repair_parameters(parameter_code, unit, value_type, description)`, `repair_process_parameters(process_id, parameter_code)`, `projects_backoffice`, `wind_turbines`, `repair_locations`, `repair_damage_types`, `collaborators`, `companies`, `repair_damage_signoffs`, `process_run_corrections`; storage `field-photos`.
- Produces `getRepairReviewRepository()`:
  - `listQueue(): Promise<QueueItem[]>` — daños con ≥1 proceso `ENVIADO_A_CALIDAD`; `QueueItem = { damageId, projectCode, projectName, turbine, blade, location, damageType, technician, lastSubmittedAt, pending }`, orden `lastSubmittedAt` asc (lo más viejo primero).
  - `getDamageReview(damageId): Promise<DamageReview|null>` — `{ damage: { id, projectCode, turbine, blade, location, damageType, status, released: boolean, releasedAt }, processes: Array<{ runId, processId, processName, status, attempt, submittedAt, technician, qualityComment, reviewedAt, values: Array<{ key, label, unit, value, correction: { oldValue, by, at } | null }>, photos: Array<{ id, photoTypeId, url: string|null }> }>, materials: Array<{ code, name, unit, quantity }>, releasable: boolean }`; sin `NO_REALIZADO`; procesos en orden de `repair_processes.id`; `label` = `repair_parameters.description` (o la clave); `url` firmada de 1 hora o `null` si falla; materiales sin anulados, sumados por material.
  - `approve(runId)`, `reject(runId, comment)`, `correctValue(runId, key, value)`, `release(damageId)` → RPC de T1; error → `Error(mensaje de la base)`.
  - `listArchive(): Promise<Array<{ client, year, month, damages: Array<{ damageId, projectCode, turbine, damageType, releasedAt }> }>>` — daños con firma `calidad`, agrupados cliente → año → mes de `signed_at` (hora local), más recientes primero.
- [ ] **Step 1: Pruebas que fallan** (Proxy en línea con `state.rpc`): cola agrupa y ordena, cuenta pendientes; detalle excluye NO_REALIZADO, ordena por proceso, etiqueta parámetros, pega la última corrección por clave, suma materiales sin anulados, `releasable` según la regla de Global Constraints, URL firmada (mock de `storage.from('field-photos').createSignedUrl`) y `null` si falla; las cuatro acciones llaman su RPC con los argumentos exactos y propagan el mensaje; archivo agrupa cliente/año/mes.
- [ ] **Step 2:** `npx vitest run src/data/repositories/repair-review.test.js` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4:** PASS; lint; suite completa (línea base 122 archivos / 1828).
- [ ] **Step 5: Commit** `feat(calidad): repositorio de revisión de reparaciones con datos reales`.

---

### Task 3: pantallas Por revisar y Archivo

**Files:**
- Modify: `src/pages/operations/review/RepairReviewPage.jsx` (deja de usar `@/data/fixtures/repairReview.fixture`), `src/pages/quality/RepairReportsPage.jsx` (pestaña Archivo)
- Create: `src/pages/operations/review/DamageReviewDetail.jsx`, `src/pages/quality/RepairArchive.jsx`
- Test: `src/pages/operations/review/repair-review-page.test.jsx`, `src/pages/quality/repair-reports.test.jsx`, `src/pages/operations/review/damage-review-detail.test.jsx` (nuevo)

**Interfaces:**
- Consumes: T2.

- [ ] **Step 1: Pruebas que fallan:**
  - Lista: un renglón por daño con proyecto, aerogenerador, pala, ubicación, tipo, técnico, «N procesos por revisar»; vacío → «No hay reparaciones por revisar»; error → mensaje y «Reintentar»; clic abre el detalle.
  - Detalle: procesos en orden con estado, intento, técnico, valores con su unidad y «Corregido por Calidad (antes: X)» cuando hay corrección; fotos (miniaturas) o «Sin fotos»; «Sin valores capturados» si no hay; materiales del daño.
  - Acciones (solo con `repair_reviews:approve` y estado ENVIADO): «Aprobar» llama `approve`; «Rechazar» abre `RejectReasonDialog` (mínimo 10) y llama `reject`; «Corregir» en un valor abre un campo, guarda con `correctValue` y recarga; doble clic → una llamada; error → toast con el mensaje.
  - «Liberar daño» visible solo si `releasable`; llama `release`, recarga y muestra «Liberado el <fecha>»; un daño liberado no muestra acciones.
  - Archivo: árbol cliente → año → mes con sus daños; clic abre el detalle en solo lectura; vacío → «Aún no hay reparaciones liberadas».
  - Sin `repair_reviews:approve` (solo lectura) no hay botones.
- [ ] **Step 2:** `npx vitest run src/pages/operations/review src/pages/quality` → FAIL.
- [ ] **Step 3: Implementar** con los componentes existentes (`ReviewQueueTemplate`, `AttentionQueue`, `ApprovalBar`, `RejectReasonDialog`, `TreeBrowserTemplate`); quitar el fixture si ya nadie lo usa (y su archivo si queda huérfano).
- [ ] **Step 4:** `npx vitest run src/pages/operations/review src/pages/quality src/i18n src/test src/config` → PASS; lint; suite completa.
- [ ] **Step 5: Commit** `feat(calidad): revisión de reparaciones y archivo con datos reales`.

---

### Task 4: datos de prueba, verificación y entrega

**Files:**
- Create: `docker/local-db/seed_ficticio_etapa3_revision.sql`
- Modify: `docs/ENTREGA.md`

- [ ] **Step 1: Seed** (idempotente, ids `3a000000-…`, ASSERT final, como postgres): en `PE-0001-26`, dos daños nuevos sobre un aerogenerador de DOLORES: (a) `en_proceso` con EPDR y LFV ENVIADO_A_CALIDAD (params de ejemplo según `repair_process_parameters`) y AR NO_REALIZADO; (b) `finalizado` con todos sus procesos APROBADO (listo para liberar). Fotos `photos` con `context 'REPAIR'`, `storage_path` ficticio, para EPDR de (a). Técnico = colaborador del equipo demo con cuenta (`repairer@vindgroup.test`). Correr dos veces → mismos conteos.
- [ ] **Step 2:** Navegador como `quality@vindgroup.test` / `local-dev`: Calidad → Reportes de reparación → Por revisar muestra el daño (a); aprobar EPDR, corregir un valor de LFV y rechazarlo con motivo; como `repairer@` ver el aviso en la campana; liberar el daño (b); Archivo lo muestra; como `client@` aparece en «Reparaciones publicadas». Capturas.
- [ ] **Step 3:** `docs/ENTREGA.md`: etapa 3 (parte 1) hecha en §5 (propuesta cal_05, prueba 84, seed nuevo en el orden, siguiente número 85). Commit `docs: entrega con la revisión de reparaciones`.
