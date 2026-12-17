# Registros HSE en la app, parte 1 (datos y envío) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la app de campo guarde, valide y envíe los registros HSE (los 12 formatos) igual que la base los espera, sin pantallas todavía.

**Architecture:** Tablas Room espejo de las 15 tablas `hse_*` del servidor (Room v6), reglas puras en `core/data/.../hse/HseRules.kt` (retardo, periodo, PT, rangos, ids UUIDv5), un `HseRepository.submit()` que valida lo mismo que los triggers del servidor y encola todo en la bandeja existente, y un paso de descarga HSE para catálogo y estado del equipo. La bandeja aprende dos cosas: `INSERT` sin actualización y el rechazo definitivo (42501) que no bloquea la cola.

**Tech Stack:** Kotlin 2.4, Room 2.8.5 (SQL a mano en `Migrations.kt`), Hilt, kotlinx-serialization, JUnit4 + Robolectric. Repo: `C:\Users\airsc\Documents\vind-campo-android`.

**Spec:** `C:\Users\airsc\Documents\AVANCES\docs\superpowers\specs\2026-12-16-registros-hse-design.md` (§5 reglas, §6 esquema, §7 app). Esquema real del servidor: migraciones `AVANCES/supabase/migrations/20261217100000_hse_records.sql`, `…101000_hse_record_details.sql`, `…102000_hse_catalog_seed.sql` (unidas en AVANCES `bd810d1`).

**Partes:** este plan es la 1 de 3. Parte 2: diarios en la jornada (tarjeta "Antes de trabajar", signos vitales, plática, cabecera, PT/JSA/LOTO, motor de lista de verificación, resumen de cierre, recordatorio 16:00). Parte 3: "Control HSE" mensual, artículos, Reemplazo de EPP, recordatorios días 1–6. Cada parte se planea cuando termina la anterior.

## Global Constraints

- Trabajar en worktree `vind-campo-android/.worktrees/hse-datos`, rama `feat/hse-datos` desde `main` (8032f7e). Sin push ni merge sin el sí del usuario.
- Commits por ruta, terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca `.env` ni secretos.
- Tablas Room con el nombre del servidor (`hse_submissions`, …); columnas en camelCase como el resto de la app (el gateway real las mapea a snake_case).
- Ids: `uuid` generados en el teléfono. Plantilla `uuidV5(ReportIds.NAMESPACE, "hse-template|<code>|<version>")`, pregunta `"hse-item|<code>|<version>|<item_code>"`, artículo `"hse-asset|<kind>|<code_normalized>"`. Entregas y detalles: `UUID.randomUUID()` (no deterministas: dos teléfonos deben generar dos entregas para que el servidor marque `DUPLICADA`).
- Valores fijos: retardo diario si `capturedAt > reportDate + 20:00` en la zona del proyecto (estricto); mensual si la fecha local de captura `> período + (dueDay − 1)` con `dueDay = 6`; `INGRESO` usa `max(día 6, startDate)` si `startDate` cae en el mismo mes del período. Rangos de signos vitales (fuera de rango, inclusivos): T/A 90–130 / 60–90, FC 60–90, 35.5–37.5 °C, SpO2 ≥ 90. Límites imposibles (rechazo local): sistólica 40–300, diastólica 20–200, FC 20–250, 30–45 °C, SpO2 0–100, edad 0–120.
- Zona horaria: siempre `ProjectEntity.timeZone`, nunca la del teléfono.
- Nada que el servidor rechace con 23514 debe salir del teléfono: `HseRepository.submit` valida lo mismo que los triggers.
- Errores nuevos con el esquema ÁREA-TEMA-NN y sus 3 cadenas en `errors.xml`.
- Sin borrados: anular es `voided`; la bandeja nunca borra filas.

## Review Focus

1. Teléfono en otra zona horaria que el proyecto (o en UTC): retardo, período y "mes futuro" deben salir con la zona del proyecto — prueba `late_uses_project_zone_not_device` (Tarea 1).
2. Captura exactamente a las 20:00:00 del día: no es retardo (el servidor usa `>`) — prueba `daily_late_boundary` (Tarea 1).
3. Entrega rechazada (42501) con sus detalles en cola: los detalles se intentan y se descartan, la cola sigue; un 42501 de una entidad que no es HSE sigue deteniendo la corrida — pruebas `hse_rejection_does_not_block_queue` y `non_hse_rejection_still_stops` (Tarea 6).
4. Placas o códigos con minúsculas, espacios, tabuladores y guiones (`" abc-12 3\t"`) dan el mismo id que el servidor; un código que queda vacío se rechaza — prueba `asset_id_matches_server_vector` y `blank_code_rejected` (Tarea 1).
5. Teléfono con datos de v5 (reportes y bandeja pendiente) que sube a v6: nada se pierde — prueba `migrate5To6_keeps_outbox` (Tarea 3).

---

### Task 1: Reglas puras e ids HSE

**Files:**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/hse/HseRules.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/ids/HseIds.kt`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/hse/HseRulesTest.kt`

**Interfaces:**
- Produces: `object HseIds { fun template(code: String, version: String): UUID; fun item(code: String, version: String, itemCode: String): UUID; fun asset(kind: String, code: String): UUID }` (usa `uuidV5` de `ReportIds.kt`; `asset` normaliza el código).
- Produces: `object HseRules` con:
  - `fun normalizeCode(code: String): String` — mayúsculas, sin espacios en blanco ni `-` (equivale a `upper(regexp_replace(code,'[[:space:]-]','','g'))`).
  - `fun isLateDaily(capturedAt: Instant, reportDate: LocalDate, dueTime: LocalTime, zone: ZoneId): Boolean`
  - `fun isLateMonthly(capturedAt: Instant, period: LocalDate, dueDay: Int, zone: ZoneId, reason: String?, startDate: LocalDate?): Boolean`
  - `fun periodOf(at: Instant, zone: ZoneId): LocalDate` (primer día del mes local)
  - `fun ptValidUntil(coverage: String, reportDate: LocalDate, requested: LocalDate?): LocalDate?` — `null` si `requested` sale de `reportDate..reportDate+6`.
  - `fun vitalOutOfRange(systolic: Int?, diastolic: Int?, heartRate: Int?, temperatureC: Double?, spo2: Int?): Boolean`
  - `fun vitalImpossible(age: Int?, systolic: Int?, diastolic: Int?, heartRate: Int?, temperatureC: Double?, spo2: Int?): Boolean`

- [ ] **Step 1: Write the failing tests** (JUnit4, sin Robolectric)

```kotlin
@Test fun asset_id_matches_server_vector() {
    assertEquals(UUID.fromString("82c85a2c-c8ec-5679-a5b6-c941c75eed79"), HseIds.asset("VEHICULO", " abc-12 3\t"))
}
@Test fun template_and_item_ids_match_server() {
    assertEquals(UUID.fromString("dd97fd89-c620-5eba-9e14-7b8b6c831926"), HseIds.template("PT", "00"))
    assertEquals(UUID.fromString("b065078b-c871-5eff-997a-4135b3ad59c5"), HseIds.item("CABECERA", "01", "CAB-01"))
}
@Test fun blank_code_rejected() { assertEquals("", HseRules.normalizeCode(" - \t")) }
@Test fun daily_late_boundary() {
    val mx = ZoneId.of("America/Mexico_City"); val d = LocalDate.of(2026, 12, 17)
    assertFalse(HseRules.isLateDaily(ZonedDateTime.of(d, LocalTime.of(20, 0), mx).toInstant(), d, LocalTime.of(20, 0), mx))
    assertTrue(HseRules.isLateDaily(ZonedDateTime.of(d, LocalTime.of(20, 0, 1), mx).toInstant(), d, LocalTime.of(20, 0), mx))
}
@Test fun late_uses_project_zone_not_device() {
    // 2026-12-07 01:30 UTC = 2026-12-06 19:30 en México: el día 6 sigue en tiempo
    val at = Instant.parse("2026-12-07T01:30:00Z")
    assertFalse(HseRules.isLateMonthly(at, LocalDate.of(2026, 12, 1), 6, ZoneId.of("America/Mexico_City"), "RUTINARIA", null))
    assertEquals(LocalDate.of(2026, 12, 1), HseRules.periodOf(at, ZoneId.of("America/Mexico_City")))
}
@Test fun ingreso_uses_start_date_same_month_only() {
    val mx = ZoneId.of("America/Mexico_City"); val p = LocalDate.of(2026, 12, 1)
    val day15 = ZonedDateTime.of(LocalDate.of(2026, 12, 15), LocalTime.NOON, mx).toInstant()
    assertFalse(HseRules.isLateMonthly(day15, p, 6, mx, "INGRESO", LocalDate.of(2026, 12, 15)))
    assertTrue(HseRules.isLateMonthly(day15, p, 6, mx, "INGRESO", LocalDate.of(2026, 11, 20)))
    assertTrue(HseRules.isLateMonthly(day15, p, 6, mx, "RUTINARIA", LocalDate.of(2026, 12, 15)))
}
@Test fun pt_valid_until() {
    val d = LocalDate.of(2026, 12, 17)
    assertEquals(d, HseRules.ptValidUntil("DIARIO", d, d.plusDays(3)))
    assertEquals(d.plusDays(6), HseRules.ptValidUntil("SEMANAL", d, null))
    assertEquals(d.plusDays(4), HseRules.ptValidUntil("SEMANAL", d, d.plusDays(4)))
    assertNull(HseRules.ptValidUntil("SEMANAL", d, d.plusDays(7)))
    assertNull(HseRules.ptValidUntil("SEMANAL", d, d.minusDays(1)))
}
@Test fun vital_ranges() {
    assertFalse(HseRules.vitalOutOfRange(130, 90, 60, 37.5, 90))
    assertTrue(HseRules.vitalOutOfRange(131, 80, 70, 36.5, 95))
    assertTrue(HseRules.vitalOutOfRange(null, null, null, null, 89))
    assertFalse(HseRules.vitalOutOfRange(null, null, null, null, null))
    assertTrue(HseRules.vitalImpossible(null, 301, null, null, null, null))
    assertTrue(HseRules.vitalImpossible(121, null, null, null, null, null))
    assertFalse(HseRules.vitalImpossible(40, 120, 80, 70, 36.6, 97))
}
```

- [ ] **Step 2: Run to verify they fail**
Run: `./gradlew :core:data:testDebugUnitTest --tests "com.vindgroup.campo.data.hse.HseRulesTest"` → FAIL (no compila: `HseRules` no existe).

- [ ] **Step 3: Implement `HseIds` and `HseRules`** with the signatures above. `isLateMonthly`: plazo = `period.withDayOfMonth(dueDay)`; con `reason == "INGRESO"` y `startDate` en el mismo año y mes de `period`, plazo = `maxOf(plazo, startDate)`; retardo si `capturedAt.atZone(zone).toLocalDate() > plazo`.

- [ ] **Step 4: Run tests** — mismo comando → PASS.

- [ ] **Step 5: Commit** — `git add core/data/src/main/kotlin/com/vindgroup/campo/data/hse/HseRules.kt core/data/src/main/kotlin/com/vindgroup/campo/data/ids/HseIds.kt core/data/src/test/kotlin/com/vindgroup/campo/data/hse/HseRulesTest.kt` y `git commit -m "feat(hse): reglas de retardo, periodo, PT, signos vitales e ids UUIDv5"`.

---

### Task 2: Errores HSE

**Files:**
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/errors/AppError.kt`
- Modify: `app/src/main/res/values/errors.xml`
- Test: `app/src/test/kotlin/com/vindgroup/campo/ErrorStringsTest.kt` (ya existe; debe seguir pasando)

**Interfaces:**
- Produces (en `AppError`):
  - `class HseDatoFalta(val field: String) : AppError("HSE-DATO-01")` — falta un dato o un valor no es válido para el formato.
  - `object HseFotoFalta : AppError("HSE-FOTO-01")` — PT, JSA/AST, LOTO (salvo "No aplica") y Reemplazo de EPP necesitan al menos una foto.
  - `object HsePtVigencia : AppError("HSE-PT-01")` — el vencimiento del PT semanal debe estar entre el día del registro y 6 días después.
  - `object HseMesFuturo : AppError("HSE-MES-01")` — no se registra un mes que no ha empezado.
  - `object HseSignoImposible : AppError("HSE-VIT-01")` — un signo vital está fuera de lo posible (dedo en el teclado).

- [ ] **Step 1:** Agregar las 5 clases y sus cadenas `error_HSE_DATO_01_title/_cause/_fix`, etc., en español claro para el técnico (p. ej. HSE-PT-01 fix: "Elige una fecha de vencimiento de hoy a 6 días").
- [ ] **Step 2: Run** `./gradlew :app:testDebugUnitTest --tests "com.vindgroup.campo.ErrorStringsTest"` → PASS (la prueba recorre todos los `AppError`; si no los recorre solos, agregarlos a su lista).
- [ ] **Step 3: Commit** — por ruta, `"feat(hse): códigos de error HSE"`.

---

### Task 3: Tablas Room v6 y migración 5→6

**Files:**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/HseEntities.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/HseDao.kt`
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/CampoDatabase.kt` (`VERSION = 6`, entidades, `hseDao()`)
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/Migrations.kt` (`MIGRATION_5_6`)
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/di/DataModule.kt` (registrar)
- Create (generado): `core/data/schemas/com.vindgroup.campo.data.db.CampoDatabase/6.json`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/MigrationTest.kt`

**Interfaces:**
- Produces 15 entidades (columna → tipo Kotlin; `?` = nulo). Llave `id: UUID` salvo donde se indica. Columnas marcadas *local* no van al servidor (Tarea 6).
  - `HseTemplateEntity` (`hse_form_templates`): id, code, version, officialCode?, title, frequency, scope, dueDay: Int?, dueTime: String? ("HH:mm"), active: Boolean.
  - `HseChecklistItemEntity` (`hse_checklist_items`, índice `templateId`): id, templateId, section?, position: Int, itemCode, label, answerKind, options: String? (JSON), asksQuantity, asksExpiry, asksSerial, asksDates, asksValidity, nonNegotiable: Boolean.
  - `HseAssetEntity` (`hse_assets`): id, kind, vehicleId?, code, codeNormalized, description?, active: Boolean.
  - `HseTeamAssetEntity` (`hse_team_assets`, índice `teamId`): id, teamId, assetId, validFrom: LocalDate?, validTo: LocalDate?, voided: Boolean.
  - `HseSubmissionEntity` (`hse_submissions`, índices `[teamId, reportDate]`, `[teamId, period]`, `[collaboratorId, period]`): id, templateId, projectId, teamId?, collaboratorId?, reportId?, reportDate: LocalDate?, turbineId: UUID?, period: LocalDate?, assetId?, reason?, comments?, verdict?, notApplicable: Boolean, coverage?, validUntil: LocalDate?, submittedBy: UUID, signerName, signaturePath?, capturedAt: Instant, captureElapsedMs: Long, captureBootCount: Int, isLate: Boolean, clockSuspect: Boolean, status: String, voided: Boolean; *local:* signatureLocalPath?, signatureSha256?, origin: String (`LOCAL` capturada aquí, `SERVER` descargada).
  - `HseSubmissionPhotoEntity` (`hse_submission_photos`, índice `submissionId`): id, submissionId, photoId, position: Int; *local:* projectId, localPath, thumbPath, sha256, capturedAt, captureElapsedMs, captureBootCount, comment.
  - `HseChecklistAnswerEntity` (`hse_checklist_answers`, único `[submissionId, itemId]`): id, submissionId, itemId, state?, choice: String? (arreglo JSON), textValue?, quantity: Double?, expiryDate?, validityDate?, serialNumber?, deliveryDate?, manufactureDate? (fechas `LocalDate`).
  - `HseVitalSignEntity` (`hse_vital_signs`, índice `submissionId`): id, submissionId, collaboratorId?, personName, company?, age: Int?, systolic: Int?, diastolic: Int?, heartRate: Int?, temperatureC: Double?, spo2: Int?, outOfRange: Boolean, signaturePath?; *local:* signatureLocalPath?, signatureSha256?.
  - `HseSafetyTalkEntity` (`hse_safety_talks`, llave `submissionId`): instructorName, topic, eventType, workCenter?, durationMin: Int?.
  - `HseSafetyTalkAttendeeEntity` (`hse_safety_talk_attendees`, índice `submissionId`): id, submissionId, collaboratorId?, fullName, position?, company?, signaturePath?; *local:* signatureLocalPath?, signatureSha256?.
  - `HseAnchorInstallationEntity` (`hse_anchor_installations`, llave `submissionId`): client?, projectActivity?, turbineHeightM: Double?, verticalTechnicianId?, ropeModel?, ropeSerial?, ropeYear: Int?, carabinerModel?, carabinerSerial?, carabinerYear: Int?.
  - `HseVehicleInspectionEntity` (`hse_vehicle_inspections`, llave `submissionId`): vehicleId?, brandModelYear?, plates?, odometerKm: Int?, fuelLevel?.
  - `HseExtinguisherInspectionEntity` (`hse_extinguisher_inspections`, llave `submissionId`): extinguisherCode?, area?, capacity?, agent?, currentService?, nextService?, hydroLast?, hydroNext? (fechas), anomalies?, correctiveActions?.
  - `HseRopeInspectionEntity` (`hse_rope_inspections`, llave `submissionId`): model?, serialNumber?, manufacturer?, manufactureYear: Int?, purchaseDate?, firstUseDate?, nextReviewDate?.
  - `HsePpeReplacementItemEntity` (`hse_ppe_replacement_items`, índice `submissionId`): id, submissionId, equipment, size?, reason, reasonOther?.
- Produces `HseDao` con `@Upsert` para cada entidad (listas), `@Insert(onConflict = IGNORE)` para entregas y detalles, y estas consultas:
  - `suspend fun templateCount(): Int`
  - `suspend fun activeTemplate(code: String): HseTemplateEntity?`
  - `suspend fun items(templateId: UUID): List<HseChecklistItemEntity>` (por `position`)
  - `suspend fun submission(id: UUID): HseSubmissionEntity?`
  - `suspend fun applyServerState(id: UUID, status: String, isLate: Boolean, clockSuspect: Boolean, voided: Boolean): Int` (UPDATE; devuelve filas)
  - `fun observeTeamDaily(teamId: UUID, reportDate: LocalDate): Flow<List<HseSubmissionEntity>>` (no anuladas)
  - `fun observeTeamMonth(projectId: UUID, teamId: UUID, period: LocalDate): Flow<List<HseSubmissionEntity>>` (no anuladas; incluye las EPP de los integrantes)

- [ ] **Step 1: Write the failing migration tests** en `MigrationTest`, con el patrón existente (`helper.createDatabase(5)`, sembrar, `runMigrationsAndValidate(6, listOf(MIGRATION_5_6))`):
  - `migrate5To6_creates_hse_tables` — tras migrar, `SELECT name FROM sqlite_master WHERE name LIKE 'hse_%' AND type='table'` devuelve las 15 tablas.
  - `migrate5To6_keeps_outbox` — sembrar en v5 un `daily_reports` y una fila `outbox` PENDING; tras migrar siguen con los mismos valores.
- [ ] **Step 2: Run** `./gradlew :core:data:testDebugUnitTest --tests "com.vindgroup.campo.data.MigrationTest"` → FAIL (no existe `MIGRATION_5_6`).
- [ ] **Step 3:** Crear entidades y DAO, subir `VERSION` a 6, compilar una vez para que KSP genere `6.json`, y escribir `MIGRATION_5_6` copiando de `6.json` los `CREATE TABLE` / `CREATE INDEX` exactos (como `MIGRATION_4_5`). Registrar en `DataModule.addMigrations(...)`.
- [ ] **Step 4: Run** el mismo comando y además `--tests "com.vindgroup.campo.data.DatabaseUpgradeTest"` → PASS.
- [ ] **Step 5: Commit** — por ruta (incluye `6.json`), `"feat(hse): tablas HSE en Room (v6) y migración 5→6"`.

---

### Task 4: Catálogo de respaldo incluido en la app

**Files:**
- Create (generado): `core/data/src/main/assets/hse/catalog.json`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/hse/HseCatalog.kt`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/hse/HseCatalogTest.kt`

**Interfaces:**
- Consumes: `HseDao` (Tarea 3), `HseIds` (Tarea 1).
- Produces: `class HseCatalog @Inject constructor(db: CampoDatabase, @ApplicationContext context: Context)` con
  - `fun bundled(): Pair<List<HseTemplateEntity>, List<HseChecklistItemEntity>>` (lee y parsea el asset)
  - `suspend fun ensureSeeded()` — si `templateCount() == 0`, inserta el respaldo; si ya hay catálogo, no hace nada.
  - `suspend fun activeTemplate(code: String): HseTemplateEntity` — llama `ensureSeeded()` primero; sin plantilla activa lanza `AppError.HseDatoFalta("template")`.

- [ ] **Step 1: Generar el asset** desde la base local (contenedor `avances-local-db`, base `prodlike`, ya migrada; el catálogo no tiene datos personales):

```bash
docker exec -i avances-local-db psql -U postgres -d prodlike -Atc "select json_build_object('source','20261217102000_hse_catalog_seed','templates',(select json_agg(t order by t.code) from public.hse_form_templates t),'items',(select json_agg(i order by i.template_id, i.position) from public.hse_checklist_items i))" > core/data/src/main/assets/hse/catalog.json
```
Expected: un JSON con 12 plantillas y 150 preguntas (llaves en snake_case; `due_time` como `"20:00:00"`, se guarda como `"20:00"`).

- [ ] **Step 2: Write the failing tests** (Robolectric):
  - `bundled_has_12_templates_and_150_items` — `bundled().first.size == 12`, `second.size == 150`.
  - `bundled_ids_are_server_ids` — cada plantilla cumple `id == HseIds.template(code, version)` y cada pregunta `id == HseIds.item(code, version, itemCode)`.
  - `bundled_rules` — `PT`: `frequency == "DAILY"`, `dueTime == "20:00"`; `BOTIQUIN`: `dueDay == 6`, 34 preguntas; `LOTO`: `PER_TOWER`.
  - `ensureSeeded_only_when_empty` — con una plantilla ya guardada distinta, `ensureSeeded()` no agrega nada.
- [ ] **Step 3: Run** `./gradlew :core:data:testDebugUnitTest --tests "com.vindgroup.campo.data.hse.HseCatalogTest"` → FAIL.
- [ ] **Step 4: Implement `HseCatalog`** con kotlinx-serialization (`@SerialName` en snake_case, `ignoreUnknownKeys = true`).
- [ ] **Step 5: Run** → PASS. **Step 6: Commit** — por ruta, `"feat(hse): catálogo de formatos incluido en la app"`.

---

### Task 5: Paso de descarga HSE

**Files:**
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/catalog/CatalogStep.kt` (paso `HSE("Formatos HSE", gating = false)` después de `MATERIALES`)
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/catalog/CatalogChunk.kt` (campos `hseTemplates`, `hseItems`, `hseAssets`, `hseTeamAssets`, `hseSubmissions`, también en `plus`)
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/catalog/CatalogWriter.kt`
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/catalog/FakeCatalogGateway.kt` (paso HSE: el catálogo de `HseCatalog.bundled()`, sin artículos ni entregas)
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/catalog/CatalogDownloaderTest.kt`

**Interfaces:**
- Consumes: `HseDao.applyServerState` (Tarea 3), `HseCatalog.bundled()` (Tarea 4).
- Produces: el paso `HSE` trae del servidor las plantillas y preguntas, los artículos y asignaciones de los equipos del colaborador, y los **encabezados** de entregas de esos equipos: mes en curso y anterior, más los diarios de los últimos 7 días. Reglas de `CatalogWriter` para `hseSubmissions`:
  - si la entrega no está en el teléfono, se guarda con `origin = "SERVER"`;
  - si ya está (capturada aquí), solo se actualizan `status`, `isLate`, `clockSuspect` y `voided` con `applyServerState` (lo del servidor manda en esos cuatro);
  - nunca se borra nada.

- [ ] **Step 1: Write the failing tests:**
  - `hse_step_is_last_and_not_gating` — `CatalogStep.entries.last() == HSE` y `!HSE.gating`.
  - `hse_server_submission_inserted_as_server` — un encabezado nuevo queda con `origin == "SERVER"`.
  - `hse_server_state_updates_local_submission` — una entrega local `ENTREGADA` y el mismo id llega `DUPLICADA` e `isLate = true`: queda `DUPLICADA`, `isLate`, y `signatureLocalPath` y `comments` locales sin cambio.
- [ ] **Step 2: Run** `./gradlew :core:data:testDebugUnitTest --tests "com.vindgroup.campo.data.catalog.*"` → FAIL.
- [ ] **Step 3: Implement** (paso, campos, escritura, fake).
- [ ] **Step 4: Run** el mismo comando y `--tests "com.vindgroup.campo.data.DemoDownload*"` → PASS.
- [ ] **Step 5: Commit** — por ruta, `"feat(hse): descarga de formatos, artículos y estado del equipo"`.

---

### Task 6: Bandeja: INSERT sin actualizar, rechazo definitivo y rutas HSE

**Files:**
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/sync/UploadGateway.kt`
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/sync/FakeUploadGateway.kt`
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/sync/SyncEngine.kt`
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/Daos.kt` (`OutboxDao.markRejected`)
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/sync/OutboxPayloads.kt`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/sync/SyncEngineTest.kt`, `OutboxPayloadsTest.kt` (y los fakes de `UploadGateway` en pruebas que dejen de compilar)

**Interfaces:**
- Produces:
  - En `UploadGateway`: `suspend fun insertRow(entity: String, id: String, payloadJson: String, ignoreDuplicates: Boolean): Result<Unit>` (abstracta; `Unconfigured` falla con `SinRedSync`; el fake la registra como `upsertRow`). KDoc: `ignoreDuplicates = true` es `INSERT … ON CONFLICT DO NOTHING`; `false` es `INSERT` simple sin pedir la fila de vuelta.
  - `class ServerRejection(val sqlState: String) : Exception(sqlState)` en `UploadGateway.kt`: el servidor rechazó la fila para siempre.
  - Ops de la bandeja: `"UPSERT"` (como hoy), `"INSERT_IGNORE"` → `insertRow(…, true)`, `"INSERT"` → `insertRow(…, false)`.
  - `OutboxDao.markRejected(id: Long, code: String, at: Instant)`: `state = 'SENT'`, `sentAt = :at`, `lastErrorCode = :code` (una fila SENT con código es una descartada; así ninguna otra consulta cambia).
  - `SyncEngine`: si una fila `hse_*` falla con `ServerRejection("42501")`, se marca con `markRejected` y la corrida sigue. Cualquier otro fallo, o un 42501 de otra entidad, se comporta como hoy (ERROR y alto).
  - `StoragePaths.hsePhoto(projectId, submissionId, photoId) = "field-photos/$projectId/hse/$submissionId/$photoId.jpg"`, `hseSignature(projectId, submissionId) = "signatures/$projectId/hse/$submissionId.png"`, `hsePersonSignature(projectId, submissionId, rowId) = "signatures/$projectId/hse/$submissionId/$rowId.png"`.
  - `OutboxPayloads.keys`: las 13 entidades que envía el teléfono (`hse_assets`, `hse_submissions`, `hse_submission_photos`, `hse_checklist_answers`, `hse_vital_signs`, `hse_safety_talks`, `hse_safety_talk_attendees`, `hse_anchor_installations`, `hse_vehicle_inspections`, `hse_extinguisher_inspections`, `hse_rope_inspections`, `hse_ppe_replacement_items`) con llave `id`, salvo las 1:1 (`hse_safety_talks`, `hse_anchor_installations`, `hse_vehicle_inspections`, `hse_extinguisher_inspections`, `hse_rope_inspections`) con llave `submissionId`. Las plantillas, preguntas y asignaciones no se envían.
  - Columnas solo locales por entidad (un mapa nuevo, además de `LOCAL_ONLY`): `hse_submissions` → `signatureLocalPath`, `signatureSha256`, `origin`; `hse_submission_photos` → `projectId`, `sha256`, `capturedAt`, `captureElapsedMs`, `captureBootCount`, `comment`; `hse_vital_signs` y `hse_safety_talk_attendees` → `signatureLocalPath`, `signatureSha256`.
  - `fileOf`: `hse_submissions` sube la firma (`signatureLocalPath`, `signatureSha256`) a `hseSignature`; `hse_submission_photos` sube la foto a `hsePhoto`; `hse_vital_signs` y `hse_safety_talk_attendees` suben su firma a `hsePersonSignature` (el proyecto se lee de la entrega, como `projectOfReport`). Sin archivo local no hay archivo que subir.

- [ ] **Step 1: Write the failing tests:**
  - `insert_ops_call_insertRow` — filas `INSERT_IGNORE` y `INSERT` llegan al fake por `insertRow` con `ignoreDuplicates` true/false; una `UPSERT` sigue por `upsertRow`.
  - `hse_rejection_does_not_block_queue` — entrega + 2 respuestas (dependientes) + un `daily_reports` posterior; el fake rechaza la entrega con `ServerRejection("42501")`: la entrega queda SENT con `lastErrorCode == "42501"`, las respuestas se intentan y el reporte se envía; `unsentCount() == 0`.
  - `non_hse_rejection_still_stops` — `ServerRejection("42501")` en `daily_reports` deja la fila en ERROR y la corrida se detiene.
  - `hse_payload_omits_local_columns_and_uploads_files` — una `hse_submissions` con firma local da `file.path == "signatures/<p>/hse/<s>.png"` y el JSON no trae `signatureLocalPath`, `signatureSha256` ni `origin`; una `hse_submission_photos` da `field-photos/<p>/hse/<s>/<photo>.jpg` sin `projectId` ni `sha256` en el JSON.
- [ ] **Step 2: Run** `./gradlew :core:data:testDebugUnitTest --tests "com.vindgroup.campo.data.sync.*"` → FAIL.
- [ ] **Step 3: Implement** lo de Interfaces. El fake aprende a rechazar: `fun rejectNext(entity: String, sqlState: String)` (solo pruebas y demo).
- [ ] **Step 4: Run** `./gradlew :core:data:testDebugUnitTest` completo → PASS (las pruebas de envío anteriores no cambian).
- [ ] **Step 5: Commit** — por ruta, `"feat(sync): INSERT sin actualizar, rechazo definitivo HSE y rutas de archivos HSE"`.

---

### Task 7: `HseRepository.submit`: validar como el servidor y encolar

**Files:**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/hse/HseRepository.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/hse/HseDraft.kt`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/hse/HseRepositoryTest.kt`

**Interfaces:**
- Consumes: entidades y `HseDao` (Tarea 3), `HseRules`/`HseIds` (Tarea 1), `HseCatalog.activeTemplate` (Tarea 4), ops y rutas (Tarea 6), errores (Tarea 2), el patrón `attempt{}` + `db.withTransaction` + `SyncScheduler.request()` + `BackupScheduler.request()` de `palas/DamageProgressRepository.kt`.
- Produces:

```kotlin
data class HseDraft(
    val submission: HseSubmissionEntity,
    val newAsset: HseAssetEntity? = null,
    val photos: List<HseSubmissionPhotoEntity> = emptyList(),
    val answers: List<HseChecklistAnswerEntity> = emptyList(),
    val vitalSigns: List<HseVitalSignEntity> = emptyList(),
    val talk: HseSafetyTalkEntity? = null,
    val attendees: List<HseSafetyTalkAttendeeEntity> = emptyList(),
    val anchor: HseAnchorInstallationEntity? = null,
    val vehicle: HseVehicleInspectionEntity? = null,
    val extinguisher: HseExtinguisherInspectionEntity? = null,
    val rope: HseRopeInspectionEntity? = null,
    val ppeItems: List<HsePpeReplacementItemEntity> = emptyList(),
)
class HseRepository @Inject constructor(...) {
    /** Valida, completa (isLate, outOfRange, validUntil, status, rutas de firma) y guarda + encola en una transacción. */
    suspend fun submit(draft: HseDraft): Result<UUID>
}
```

- **Lo que `submit` completa:** `status` = `"PENDIENTE"` en `REEMPLAZO_EPP`, si no `"ENTREGADA"`; `origin = "LOCAL"`; `isLate` con `HseRules` y la zona del proyecto (`INGRESO`: `startDate` del técnico en EPP, el más temprano de los integrantes activos del equipo en los de equipo, de `team_members`); `validUntil` del PT con `ptValidUntil`; `outOfRange` de cada signo; `signaturePath` con las rutas de la Tarea 6 cuando hay firma local. `capturedAt`, `captureElapsedMs`, `captureBootCount` y `clockSuspect` vienen en el borrador (la pantalla los toma con `CaptureClock`/`ClockGuard` al guardar); `submit` no los cambia.
- **Lo que `submit` rechaza** (sin escribir nada), copiando los triggers del servidor:
  - plantilla no activa o desconocida → `HseDatoFalta("template")`;
  - campos por frecuencia (mismo `CASE` del trigger): DAILY `teamId`, `reportDate`; PER_TOWER además `turbineId`; MONTHLY `period` y `teamId`, más `assetId` (TEAM) o `collaboratorId` (PERSON); ON_DEMAND `collaboratorId` → `HseDatoFalta(<columna>)`;
  - `reason` fuera de MONTHLY o fuera de `INGRESO/RUTINARIA/EXTRAORDINARIA`; `teamId` que no es del proyecto (tabla `teams`) → `HseDatoFalta`;
  - `coverage`/`validUntil` en un formato que no es PT; PT sin `coverage` → `HseDatoFalta`; vencimiento fuera de rango → `HsePtVigencia`;
  - `period` que no es día 1, o posterior al mes en curso en la zona del proyecto → `HseMesFuturo` (día ≠ 1 → `HseDatoFalta("period")`);
  - sin foto en PT, JSA_AST, LOTO sin `notApplicable`, o REEMPLAZO_EPP → `HseFotoFalta`; REEMPLAZO_EPP sin equipos, o `reason = OTRO` sin `reasonOther` → `HseDatoFalta`;
  - respuesta con `state` o `choice` que no corresponde al `answerKind`/`options` de su pregunta, o pregunta de otra plantilla → `HseDatoFalta("answers")`;
  - signo imposible (`vitalImpossible`) → `HseSignoImposible`; `eventType`, `fuelLevel` y `reason` de EPP fuera de sus listas, o números negativos (`durationMin`, `odometerKm`, `turbineHeightM`) → `HseDatoFalta`;
  - `newAsset` con `codeNormalized` vacío o `id != HseIds.asset(kind, code)` → `HseDatoFalta("asset")`.
- **Orden y dependencias en la bandeja** (todo en una transacción):
  1. `newAsset` (si hay): `hse_assets`, op `INSERT_IGNORE`.
  2. la entrega: `hse_submissions`, op `INSERT_IGNORE`, `dependsOn` = la fila del artículo nuevo, o si no `outbox.latestId("daily_reports", reportId)` (nulo si el teléfono no tiene el reporte).
  3. cada detalle con `dependsOn` = la fila de la entrega: `hse_vital_signs` op `INSERT`; los demás `INSERT_IGNORE`.

- [ ] **Step 1: Write the failing tests** (Robolectric, base en memoria, catálogo sembrado con `HseCatalog`):
  - `daily_vitals_enqueued_after_report` — signos vitales con `reportId` cuyo reporte ya está en la bandeja: la entrega depende del reporte, cada signo depende de la entrega con op `INSERT`; `outOfRange` true para una sistólica de 140.
  - `pt_semanal_defaults_and_limits` — PT SEMANAL sin vencimiento queda con `reportDate + 6`; con `+7` falla `HsePtVigencia` y no hay filas nuevas en `hse_submissions` ni en `outbox`.
  - `photo_required` — JSA_AST sin fotos → `HseFotoFalta`; LOTO con `notApplicable = true` sin fotos → éxito.
  - `monthly_team_needs_asset_and_flags_late` — BOTIQUIN sin `assetId` → `HseDatoFalta("assetId")`; con artículo nuevo capturado el 7 a las 10:00 locales → `isLate`, y la entrega depende de la fila de `hse_assets`.
  - `future_month_rejected` — `period` = mes siguiente → `HseMesFuturo`.
  - `answer_kind_mismatch_rejected` — `state = "NA"` en una pregunta `OK_NOK` de CABECERA → `HseDatoFalta("answers")`.
  - `ppe_replacement_pending_without_team` — REEMPLAZO_EPP sin `teamId`, con foto y un equipo → `status == "PENDIENTE"`.
- [ ] **Step 2: Run** `./gradlew :core:data:testDebugUnitTest --tests "com.vindgroup.campo.data.hse.*"` → FAIL.
- [ ] **Step 3: Implement** `HseDraft` y `HseRepository` (registrarlo en Hilt como los demás repositorios).
- [ ] **Step 4: Run** `./gradlew :core:data:testDebugUnitTest` y `./gradlew :app:testDebugUnitTest` → PASS, y `./gradlew :app:assembleDebug` → BUILD SUCCESSFUL.
- [ ] **Step 5: Commit** — por ruta, `"feat(hse): guardar y encolar registros HSE con las reglas del servidor"`.

---

## Fuera de este plan (van en las partes 2 y 3)

Pantallas, motor de lista de verificación, firma por renglón, captura de fotos HSE, "Registrado por …" / `HSE-DUP-01`, recordatorios, aviso "Control HSE: te faltan N", sugerencia de cuerda al Técnico de verticales III (depende del campo del colega) y edad desde `collaborators.birth_date` (también del colega; mientras tanto la edad se teclea).
