# Avance diario de daños en reparación de palas — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Al registrar *Fin de trabajo en WTG*, la app pide por cada daño abierto trabajado hoy en esa torre una foto de cómo quedó, su estado y un comentario opcional. La jornada nunca se bloquea por procesos incompletos y se puede salir del parque sin foto si se da un motivo. El avance de cada día se guarda, se muestra y se envía.

**Architecture:**
- **Datos:** una tabla Room nueva `damage_day_progress` (v5), un renglón por daño y reporte, con id `UUIDv5(damageId, reportId)`. Una marca `process_runs.workedAt` que solo escriben las ediciones locales reales.
- **Repositorio:** `DamageProgressRepository` calcula los daños trabajados hoy, valida y guarda, y encola la entidad `damage_day_progress` y su respaldo.
- **Jornada:** `DayRepository` se engancha en `FIN_TRABAJO_WTG` y `SALIDA_PARQUE`.
- **Pantalla:** la hoja "Avance del día" reemplaza a "¿WTG concluido?" en palas.

**Tech Stack:** Kotlin, Jetpack Compose, Hilt, Room (KSP), Robolectric, Roborazzi 1.81.0.

**Spec:** `C:\Users\airsc\Documents\AVANCES\docs\superpowers\specs\2026-12-16-avance-diario-danos-palas-design.md` (decisiones U1–U3 en §5; D1–D6 en §6.8).

**Repo de trabajo:** `C:\Users\airsc\Documents\vind-campo-android`. Abreviaturas:
- `D = core/data/src/main/kotlin/com/vindgroup/campo/data`
- `A = app/src/main/kotlin/com/vindgroup/campo`
- `AT = app/src/test/kotlin/com/vindgroup/campo`
- `DT = core/data/src/test/kotlin/com/vindgroup/campo/data`

**Mapa del código:** `C:\Users\airsc\AppData\Local\Temp\claude\s\558564629708\scratchpad\mapa-avance-diario.md`. Tiene file:line de cada precedente. El precedente directo es el consumo de materiales, commits e101f72..f13084f.

## Global Constraints

- **Estados** (`enum class ProgressState`): `EN_CURSO` (por defecto), `ESPERANDO_CURADO`, `DETENIDO_CLIMA`, `DETENIDO_MATERIAL`, `OTRO`, `CONCLUIDO`.
- **Textos de los estados en pantalla:** "En curso", "Esperando curado", "Detenido por clima", "Detenido por material", "Otro". `CONCLUIDO` nunca se elige a mano.
- **Comentarios:**
  - `OTRO` exige un comentario de al menos 10 caracteres sin contar espacios (`CommentRules.isValid`).
  - El comentario mide como máximo 500 caracteres (`CommentRules.MAX`).
  - El motivo para salir sin foto exige al menos 10 caracteres.
- **Códigos de error nuevos** (en `AppError` y en `errors.xml`, con `_title`, `_cause` y `_fix`, y añadidos a `ErrorStringsTest`):
  - `DIA-AVANCE-01`: falta la foto de avance al salir del parque;
  - `AVA-FOTO-01`: guardar sin foto;
  - `AVA-COM-01`: `OTRO` sin comentario;
  - `AVA-MOT-01`: motivo corto o vacío.
- **Storage:** `field-photos/{projectId}/{damageId}/avance/{photoId}.jpg`.
- **Respaldo:** tipo `DAMAGE_PROGRESS_PHOTO`, en la carpeta `Avance`, dentro de la carpeta del daño (la misma estructura que `Materiales`).
- **Bandeja de envío:**
  - entidad `damage_day_progress`, llave `id`, tabla Room `damage_day_progress`;
  - `dependsOn` es el último envío de `daily_reports` de ese reporte;
  - campos locales que no se envían: `photoLocalPath` y `photoThumbPath`.
- **Edición:** un avance solo se crea o edita si el reporte está `ABIERTO`.
- **"Trabajado hoy" (D5):** cuenta lo hecho en este teléfono en la fecha del reporte y en la zona del proyecto, desde `reportDate.atStartOfDay(zone)` hasta el día siguiente:
  - una foto de proceso, en `repair_photos.capturedAt`, del Principal o del Ayudante;
  - un `process_runs.workedAt` dentro del rango;
  - un `material_usages.recordedAt` dentro del rango con `voided = 0`.

  Abrir o consultar no cuenta, y lo descargado del servidor tampoco (`workedAt` llega nulo).
- **"¿WTG concluido?" (D1):** en palas, si la app conoce al menos un daño de esa torre, el valor es `true` solo si todos están concluidos, y ya no se pregunta. Si no conoce ninguno, se pregunta como hoy.
- **Ayudante:** el Ayudante no ve la hoja (§6.7).
- **Fotos:** solo con la cámara y con el flujo de borradores existente (`CaptureDrafts`). El borrador se marca USED dentro de la transacción del guardado. GPS: se guarda lo que da el flujo actual, que hoy es nulo en las fotos del día.
- **Datos:** nada se borra. Una foto reemplazada se conserva en el respaldo como revisión, igual que en los consumos.
- **Commits:** terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No hacer push ni merge.
- **Build:** `JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"`; `.\gradlew.bat test '-Pksp.incremental=false'`; `:app:assembleDebug`.
- **Teléfono:** solo el Xiaomi, con `adb -s PB7DVONJB6EQHANZ`. Nunca el Samsung.

## Review Focus

1. **Navegar no es trabajar.** Un daño que el técnico solo abrió hoy, o cuyos procesos llegaron del servidor, no debe pedir foto ni bloquear la salida. Prueba en la Task 2.
2. **Volver a la misma torre el mismo día.** El segundo *Fin de trabajo en WTG* muestra lo ya capturado y no duplica el registro. Prueba en la Task 3.
3. **Un daño concluido después del FIN de su torre.** En la salida se registra como `CONCLUIDO` y no se pide foto. Prueba en la Task 5.
4. **El reporte de un día viejo pasa a `INCOMPLETO`.** Los avances quedan como estaban y no se pueden editar (`ABIERTO` es obligatorio). Prueba en la Task 3.
5. **Rotación o muerte del proceso con la hoja abierta y la foto tomada.** La foto se recupera por el borrador (`?draft=`), como en los consumos. Prueba en la Task 6.

---

### Task 1: Room v5 — tabla `damage_day_progress` y marca `workedAt`

**Files:**
- Create: `D/db/DamageProgressEntities.kt`, `D/db/DamageProgressDao.kt`
- Modify: `D/db/RepairEntities.kt` (`ProcessRunEntity` + `workedAt`), `D/db/CampoDatabase.kt` (entidad, `damageProgressDao()`, `VERSION = 5`, KDoc), `D/db/Migrations.kt` (`MIGRATION_4_5`), `D/di/DataModule.kt` (`addMigrations(MIGRATION_2_3, MIGRATION_3_4, MIGRATION_4_5)`), `D/ids/ReportIds.kt`
- Generated: `core/data/schemas/com.vindgroup.campo.data.db.CampoDatabase/5.json`
- Test: `DT/MigrationTest.kt`, `DT/ids/ReportIdsTest.kt` (o el test existente de `ReportIds`)

**Interfaces:**
- Produces:
  - `enum class ProgressState { EN_CURSO, ESPERANDO_CURADO, DETENIDO_CLIMA, DETENIDO_MATERIAL, OTRO, CONCLUIDO }` en `DamageProgressEntities.kt`.
  - `@Entity(tableName = "damage_day_progress", indices = [Index(value = ["damageId", "reportId"], unique = true), Index("reportId")]) data class DamageDayProgressEntity`, con estos campos:
    - `id: UUID`, `damageId: UUID`, `projectId: UUID`, `turbineId: UUID`, `reportId: UUID`, `reportDate: LocalDate`;
    - `processIdAtClose: Int?`, `doneCountAtClose: Int`, `state: ProgressState`, `comment: String?`;
    - `photoId: UUID?`, `photoLocalPath: String?`, `photoThumbPath: String?`, `photoSha256: String?`;
    - `photoCapturedAt: Instant?`, `photoCaptureElapsedMs: Long?`, `photoCaptureBootCount: Int?`, `photoWatermarkText: String?`;
    - `gpsLat: Double?`, `gpsLon: Double?`, `gpsAccuracyM: Double?`;
    - `noPhotoReason: String?`, `recordedBy: UUID`, `recordedAt: Instant`, `updatedAt: Instant`.
  - `ProcessRunEntity.workedAt: Instant? = null`.
  - `DamageProgressDao`:
    - `upsert(e: DamageDayProgressEntity)`;
    - `suspend fun byId(id: UUID): DamageDayProgressEntity?`;
    - `suspend fun forReport(reportId: UUID): List<DamageDayProgressEntity>`;
    - `fun observeForReport(reportId: UUID): Flow<List<DamageDayProgressEntity>>`;
    - `fun observeHistory(damageId: UUID): Flow<List<DamageDayProgressEntity>>`, ordenado por `reportDate`;
    - `suspend fun history(damageId: UUID): List<DamageDayProgressEntity>`;
    - `fun observeForProject(projectId: UUID): Flow<List<DamageDayProgressEntity>>`.
  - `ReportIds.damageDayProgress(damageId: UUID, reportId: UUID): UUID` (uuidV5).

- [ ] **Step 1: Write the failing tests.**
  - `MigrationTest.migrate4To5_keepsDataAndAddsProgress()`, con el mismo patrón que `migrate3To4_keepsDataAndAddsTables`:
    - crea v4 con datos semilla;
    - corre `runMigrationsAndValidate(5, listOf(MIGRATION_4_5))`;
    - verifica que los conteos previos no cambian, que `damage_day_progress` existe vacía y que `process_runs` tiene la columna `workedAt` nula en las filas viejas;
    - hace un INSERT manual en `damage_day_progress`.
  - `ReportIdsTest.damageDayProgress_isDeterministicAndDistinct()`: dos llamadas iguales dan el mismo UUID; cambiar el reporte da otro.
- [ ] **Step 2: Run them and confirm they fail.** `.\gradlew.bat :core:data:testDebugUnitTest --tests "*MigrationTest" --tests "*ReportIds*"` → FAIL (no existen `MIGRATION_4_5` ni `damageDayProgress`).
- [ ] **Step 3: Implement the entities, the DAO, `MIGRATION_4_5` and `VERSION = 5`.**
  - Compila una vez para que KSP genere `5.json`.
  - Copia el SQL de `CREATE TABLE`/`CREATE INDEX` de `5.json` a `MIGRATION_4_5`.
  - Agrega `ALTER TABLE process_runs ADD COLUMN workedAt INTEGER`.
- [ ] **Step 4: Run them and confirm they pass.** El mismo comando → PASS. Corre también `:core:data:testDebugUnitTest` completo → PASS.
- [ ] **Step 5: Commit.** `feat(db): v5 con damage_day_progress y process_runs.workedAt`

### Task 2: Marca de trabajo real y consulta "trabajado hoy"

**Files:**
- Modify: `D/palas/RepairRepository.kt`, `D/db/RepairDao.kt`
- Test: `DT/palas/RepairRepositoryTest.kt` (o el test existente del repositorio), `DT/palas/WorkedTodayTest.kt`

**Interfaces:**
- Consumes: `ProcessRunEntity.workedAt` (Task 1).
- Produces:
  - `RepairDao.workedDamageIds(projectId: UUID, from: Instant, to: Instant): List<UUID>`: SQL con UNION de:
    - `repair_photos` donde `capturedAt` está en [from, to);
    - `process_runs` donde `workedAt` está en [from, to);
    - `material_usages` donde `recordedAt` está en [from, to) y `voided = 0`.

    Se limita a los daños del proyecto (`repair_damages.projectId`).
  - `RepairRepository` escribe `workedAt = clock.instant()` solo en estas operaciones:
    - `saveParams`, cuando los params cambian o se crea la fila;
    - `addPhoto`;
    - `markNotDone`, `reactivate` y `sendToQuality`.

    No lo escriben la revisión de Calidad ni `insertRunsIfAbsent`, que viene de la descarga.
  - `workedAt` es solo local: agrégalo a `OutboxPayloads.LOCAL_ONLY` para que no viaje en el envío de `process_runs`.

- [ ] **Step 1: Write the failing tests.** En `WorkedTodayTest`:
  - `photoToday_countsAsWorked`
  - `paramsChangeToday_countsAsWorked`
  - `voidedConsumption_doesNotCount`
  - `downloadedRun_doesNotCount`: un run insertado con `insertRunsIfAbsent` y `updatedAt` de hoy no cuenta.
  - `openingWithoutChange_doesNotCount`: `saveParams` con los mismos params sobre una fila existente no cambia `workedAt`.
  - `yesterday_doesNotCount`: el rango es la fecha del reporte en la zona del proyecto.
  - `qualityReview_doesNotSetWorkedAt`
- [ ] **Step 2: Run them and confirm they fail.** `.\gradlew.bat :core:data:testDebugUnitTest --tests "*WorkedTodayTest"` → FAIL.
- [ ] **Step 3: Implement `workedDamageIds` and the `workedAt` writes** in the operations listed under Interfaces.
- [ ] **Step 4: Run them and confirm they pass.** Corre también `:core:data:testDebugUnitTest` completo → PASS.
- [ ] **Step 5: Commit.** `feat(palas): marca de trabajo real y consulta de daños trabajados hoy`

### Task 3: `DamageProgressRepository`, envío y errores

**Files:**
- Create: `D/palas/DamageProgressRepository.kt`
- Modify: `D/errors/AppError.kt`, `D/sync/OutboxPayloads.kt` (`keys`, `tables`, `StoragePaths.damageProgressPhoto`, rama en `fileOf`), `D/db/P2aDaos.kt` (`knownPhotoPaths` con UNION de `damage_day_progress.photoLocalPath` y `photoThumbPath`), `app/src/main/res/values/errors.xml`, `AT/ErrorStringsTest.kt`
- Test: `DT/palas/DamageProgressRepositoryTest.kt`, `DT/sync/OutboxPayloadsTest.kt`

**Interfaces:**
- Consumes: Task 1 (entidad y DAO), Task 2 (`workedDamageIds`), `ProcessRules`/`DamageView` (`doneCount`, `concluded`, `current`), `RepairRepository.observeDamages`, `DayRepository.zoneOf`/`DailyReportEntity`.
- Produces:
  - `data class ProgressPhoto(id: UUID, localPath: String, thumbPath: String, sha256: String, capturedAt: Instant, elapsedMs: Long, bootCount: Int, watermarkText: String, gpsLat: Double?, gpsLon: Double?, gpsAccuracyM: Double?, draftId: UUID? = null)`.
  - `data class ProgressInput(state: ProgressState, comment: String?, photo: ProgressPhoto?)`.
  - `data class ProgressRow(damage: DamageView, record: DamageDayProgressEntity?, fromCount: Int)`. `fromCount` es el `doneCountAtClose` del registro anterior de ese daño, o 0.
  - `class DamageProgressRepository @Inject constructor(db: CampoDatabase, clock: Clock, sessions: SessionStore, scheduler: SyncScheduler, backup: BackupScheduler = BackupScheduler {})` con:
    - `suspend fun pendingFor(reportId: UUID, turbineId: UUID?): List<ProgressRow>`: los daños abiertos y trabajados hoy de esa torre (todas si es `null`), con su registro si ya existe.
    - `suspend fun save(reportId: UUID, damageId: UUID, input: ProgressInput, by: UUID): Result<UUID>`:
      - requiere el reporte `ABIERTO`;
      - foto obligatoria (si falta, `AVA-FOTO-01`);
      - `OTRO` exige comentario (`AVA-COM-01`);
      - comentario de 500 caracteres como máximo;
      - calcula `processIdAtClose` y `doneCountAtClose` al guardar (D4);
      - hace upsert con id determinista;
      - si la foto cambió, agrega una revisión al respaldo;
      - marca el borrador como usado dentro de la transacción;
      - encola en la bandeja.
    - `suspend fun saveWithoutPhoto(reportId: UUID, damageId: UUID, reason: String, by: UUID): Result<UUID>`: si el motivo es corto, `AVA-MOT-01`. Guarda el estado previo del registro o `EN_CURSO`, con `noPhotoReason`.
    - `suspend fun recordConcludedInTx(report: DailyReportEntity, turbineId: UUID?, by: UUID)`: para los daños trabajados hoy y concluidos que aún no tienen registro, escribe `CONCLUIDO` sin foto con `doneCountAtClose = 12`. La llama `DayRepository` dentro de su transacción.
    - `suspend fun missingInTx(report: DailyReportEntity): List<MissingProgress>`. `MissingProgress(damageId, damageCode, turbineName)` son los daños abiertos y trabajados hoy sin registro, o con registro sin foto y sin motivo.
    - `fun observeHistory(damageId: UUID): Flow<List<DamageDayProgressEntity>>` y `fun observeForProject(projectId: UUID)`.
  - `AppError`:
    - `class FaltaAvance(val missing: List<MissingProgress>) : AppError("DIA-AVANCE-01")`;
    - `object AvanceSinFoto : AppError("AVA-FOTO-01")`;
    - `object AvanceSinComentario : AppError("AVA-COM-01")`;
    - `object MotivoInvalido : AppError("AVA-MOT-01")`.
  - `StoragePaths.damageProgressPhoto(projectId: String, damageId: String, photoId: String) = "field-photos/$projectId/$damageId/avance/$photoId.jpg"`.

- [ ] **Step 1: Write the failing tests** in `DamageProgressRepositoryTest`:
  - `save_requiresPhoto` → `AVA-FOTO-01`
  - `otro_requiresComment` → `AVA-COM-01`
  - `save_twiceSameDay_upsertsOneRow`: el mismo id y una sola fila.
  - `save_computesCountsAtSaveTime`: avanzar un proceso después del FIN y volver a guardar cambia `doneCountAtClose`.
  - `save_marksDraftUsed_andEnqueuesWithDependsOnDailyReport`
  - `replacePhoto_addsBackupRevision`
  - `save_onIncompleteReport_fails`: el reporte en `INCOMPLETO` rechaza el guardado y el registro no cambia.
  - `saveWithoutPhoto_shortReason` → `AVA-MOT-01`; un motivo válido guarda `noPhotoReason`.
  - `pendingFor_excludesConcludedAndNotWorked`
  - `recordConcluded_writesConcluidoWithoutPhoto`
  - `missing_listsOpenWorkedWithoutRecord`
  - `fromCount_usesPreviousRecord`

  En `OutboxPayloadsTest`: `damageDayProgress_payload` lleva `storagePath`, no lleva `photoLocalPath` ni `photoThumbPath`, y un `CONCLUIDO` sin foto no tiene archivo.

  En `knownPhotoPaths`: incluye las rutas de avance.
- [ ] **Step 2: Run them and confirm they fail.** `.\gradlew.bat :core:data:testDebugUnitTest --tests "*DamageProgress*" --tests "*OutboxPayloads*"` → FAIL.
- [ ] **Step 3: Implement.**
  - Reusa los patrones `attempt{}`, `useDraft`, `enqueue` y `backUp` de `MaterialUsageRepository`.
  - La foto lleva `id = UUID.nameUUIDFromBytes(sha256)`, como en materiales.
  - Agrega las 4 entradas de `errors.xml` en español, con el tono de `error_MAT_CERR_01_*`, y súmalas a `ErrorStringsTest.codes`.
- [ ] **Step 4: Run the tests and confirm they pass.** Corre también `:core:data:testDebugUnitTest` y `:app:testDebugUnitTest --tests "*ErrorStringsTest"` → PASS.
- [ ] **Step 5: Commit.** `feat(palas): repositorio del avance diario, envío y errores`

### Task 4: Respaldo de las fotos de avance

**Files:**
- Modify (siguiendo cada rama `MATERIAL_PHOTO`): `D/backup/BackupInfo.kt` (`BackupKind.DAMAGE_PROGRESS_PHOTO`, `ProgressBackupInfo`), `D/backup/BackupQueue.kt` (`resolve` y `progressPhoto(id)`), `D/backup/BackupPaths.kt` (`PROGRESS_FOLDER = "Avance"`, ruta y despacho), `D/backup/BackupText.kt`, `D/backup/BackupStartup.kt`, `D/db/P2aDaos.kt` (`backfillProgressPhotos(now)`)
- Test: el test de BackupQueue/BackupPaths donde se probó `MATERIAL_PHOTO`

**Interfaces:**
- Consumes: Task 3 (`DamageProgressRepository` encola `DAMAGE_PROGRESS_PHOTO`).
- Produces: `BackupKind.DAMAGE_PROGRESS_PHOTO = "DAMAGE_PROGRESS_PHOTO"` y la ruta pública `…/WTG {n}/Pala {X}/Daño {code}/Avance/{archivo}.jpg`.

- [ ] **Step 1: Write the failing tests:**
  - `progressPhoto_resolvesSource`
  - `progressPhoto_pathUnderAvanceFolder`
  - `backfill_addsMissingProgressPhotos`
  - `concluidoWithoutPhoto_isNotBackedUp`
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** with the same structure as `MATERIAL_PHOTO`.
- [ ] **Step 4: Run them and confirm they pass.** Corre también `:core:data:testDebugUnitTest` → PASS.
- [ ] **Step 5: Commit.** `feat(backup): respaldo de fotos de avance diario`

### Task 5: Enganches en la jornada — FIN de torre y salida del parque

**Files:**
- Modify: `D/day/DayRepository.kt` (`addInTx`), `D/di/...` si hace falta inyectar `DamageProgressRepository` (los repos son `@Inject constructor`)
- Test: `DT/day/DayRepositoryTest.kt`, `AT/palas/PalasDayTest.kt`

**Interfaces:**
- Consumes: Task 3 (`recordConcludedInTx`, `missingInTx`, `AppError.FaltaAvance`), `RepairRepository`/`ProcessRules` para los daños de una torre (filtra `observeDamages(projectId)` por `damage.turbineId`).
- Produces:
  - En palas, en `addInTx`:
    - Con `FIN_TRABAJO_WTG`:
      - llama `recordConcludedInTx(report, turbine, by)`;
      - si la app conoce al menos un daño de esa torre, hace upsert de `TurbineOutcomeEntity(wtgConcluded = todosConcluidos)` y encola `daily_report_milestones`, igual que `setTurbineOutcome`.
    - Con `SALIDA_PARQUE`:
      - antes de `closeInTx`, llama `recordConcludedInTx(report, null, by)`;
      - después revisa `missingInTx(report)`; si la lista no está vacía, lanza `AppError.FaltaAvance(missing)`, que deshace la transacción y descarta la foto como con `DIA-FIRMA-01`.
  - En mantenimiento nada cambia.
  - `DayState`/`observeDay` expone `progress: List<DamageDayProgressEntity>` para la Task 6.

- [ ] **Step 1: Write the failing tests:**
  - `finWtg_withKnownDamagesAllConcluded_setsOutcomeTrue`
  - `finWtg_withOpenDamageNotWorkedToday_setsOutcomeFalse`
  - `finWtg_withoutKnownDamages_leavesOutcomeUnset`: se sigue preguntando.
  - `finWtg_damageConcludedToday_writesConcluido`
  - `salida_withMissingProgress_failsWithDiaAvance01_andReportStaysOpen`
  - `salida_afterProgressSaved_closes`
  - `salida_afterSaveWithoutPhoto_closes`
  - `salida_damageConcludedAfterFin_writesConcluido_noBlock` (Review Focus 3)
  - `maintenance_unchanged`
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement** within the same transaction as `addInTx`. `DayRepository` recibe `DamageProgressRepository` por constructor. Actualiza `DayFixture` (`AT/day/DayTestSupport.kt`), `PalasFixture` y los demás lugares que construyen `DayRepository` a mano.
- [ ] **Step 4: Run them and confirm they pass.** Corre también `:core:data:testDebugUnitTest` y `:app:testDebugUnitTest --tests "*PalasDayTest" --tests "*DayViewModelTest"` → PASS.
- [ ] **Step 5: Commit.** `feat(dia): avance obligatorio en FIN de torre y salida con DIA-AVANCE-01`

### Task 6: Hoja "Avance del día", foto y salida sin foto

**Files:**
- Create: `A/day/ProgressSheet.kt` (`fun BoxScope.ProgressSheet(state: ProgressSheetState, actions: ProgressActions)` sobre `CampoSheet`), `A/day/ProgressSheetState.kt` (estado y acciones)
- Modify: `D/photos/PhotoTarget.kt` (`@SerialName("AVANCE") data class DamageProgressEvidence(projectId, reportId, damageId, teamId, memberId)`, con la ruta del día), `A/day/DayViewModel.kt`, `A/day/DayScreen.kt` (en palas con daños conocidos se muestra `ProgressSheet` en lugar de `ConcludedSheet`; `DayErrorSheet` para `DIA-AVANCE-01`; renglón "Falta avance: B-2" en la lista del día)
- Test: `AT/day/ProgressSheetViewModelTest.kt` (o casos en `DayViewModelTest`), `AT/day/DayScreenTest.kt`

**Interfaces:**
- Consumes: Task 3 (`pendingFor`, `save`, `saveWithoutPhoto`), Task 5 (`AppError.FaltaAvance.missing`, `DayState.progress`), `CaptureDrafts`/`CaptureWithPreview(commentRequired = false)`.
- Produces:
  - `DayUi.progressSheet: ProgressSheetState?`
  - `ProgressSheetState(turbineName, rows: List<ProgressRowUi>, saving: Boolean, error: String?)`
  - `ProgressRowUi(damageId, title "Pala B · Daño B-2 · Medio · LE", counts "Hoy: de 5 a 7 de 12 · queda en 8. Laminado", state, comment, hasPhoto, photoTime, missing: Boolean)`
  - Acciones del VM:
    - `onProgressState(damageId, ProgressState)`, `onProgressComment(damageId, String)`, `onProgressPhoto(damageId)` (abre la cámara);
    - `onProgressSave()`: guarda todos los renglones; si alguno no tiene foto, los marca y no cierra;
    - `onProgressLater()` ("Después"), `onOpenProgress(turbineId?)`;
    - `onLeaveWithoutPhoto(reasons: Map<UUID, String>)`.
  - `DIA-AVANCE-01` muestra la lista de faltantes con dos botones:
    - "Tomar foto" llama `onOpenProgress(turbine)`;
    - "Salir sin foto" pide un motivo por daño y llama `saveWithoutPhoto`. Después el técnico vuelve a tomar la foto de salida, como tras `DIA-FIRMA-01`.

- [ ] **Step 1: Write the failing tests:**
  - `finWtg_withOpenWorkedDamages_opensProgressSheet_insteadOfConcluded`
  - `finWtg_withoutKnownDamages_showsConcludedAsk`
  - `save_withMissingPhoto_marksRowAndStaysOpen`
  - `later_closesSheet_andDayListShowsFaltaAvance`
  - `secondFinSameTower_showsSavedRows`
  - `helper_neverSeesProgressSheet`
  - `diaAvance01_offersTakePhotoAndLeaveWithoutPhoto`
  - `leaveWithoutPhoto_shortReason_showsAvaMot01`
  - `photoDraft_recoveredAfterProcessDeath` (Review Focus 5)
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.** La foto entra por `onCaptured` → borrador con `PhotoTarget.DamageProgressEvidence` → `onPhoto` bajo `photoLock` y `handledPhotos`, como en `MaterialsViewModel.onPhoto`. La marca de agua usa `WatermarkInfo` con la torre, la pala, el código y el tipo de daño.
- [ ] **Step 4: Run them and confirm they pass.** Corre también `:app:testDebugUnitTest` → PASS.
- [ ] **Step 5: Commit.** `feat(dia): hoja Avance del día con foto y salida con motivo`

### Task 7: Avance visible en la lista de daños y en la lista del día

**Files:**
- Modify: `A/palas/RepairHomeViewModel.kt` (`damageCard`), `A/palas/ProcessListViewModel.kt` (`damageSubtitle`), `A/day/DayViewModel.kt` y `DayScreen.kt` (resumen bajo cada torre)
- Test: `AT/palas/RepairHomeViewModelTest.kt`, `AT/palas/ProcessListViewModelTest.kt`, `AT/day/DayViewModelTest.kt`

**Interfaces:**
- Consumes: Task 3 (`observeHistory`, `observeForProject`).
- Produces:
  - Etiqueta del daño:
    - abierto con historial: `"En curso desde 14/dic · 2 jornadas"`;
    - concluido: `"Concluido el 16/dic · 3 jornadas"`;
    - si algún día tiene `noPhotoReason`, se agrega `" · sin evidencia"`.
  - La fecha usa `dd/MMM` en español y minúsculas, sin punto. Las jornadas son el número de `reportDate` distintas.
  - Resumen bajo cada torre en el día: `"B-2: de 5 a 7 de 12 · Esperando curado"`.

- [ ] **Step 1: Write the failing tests:**
  - `damageCard_inProgressSince`
  - `damageCard_concludedOn`
  - `damageCard_withoutEvidence_suffix`
  - `daySummary_fromToCounts`
  - `noHistory_keepsCurrentTags` ("Sin iniciar" y "En curso" como hoy)
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and confirm they pass.** Corre también `:app:testDebugUnitTest` → PASS.
- [ ] **Step 5: Commit.** `feat(palas): avance diario visible en daños y en la jornada`

### Task 8: Capturas de pantalla y verificación completa

**Files:**
- Create: `AT/screenshots/ProgressScreenshotTest.kt` (base con `prefix`, vertical `"v"` y horizontal `"h"`, `setFontScale(1.3f)`, igual que `MaterialsScreenshotBase`)
- Generated: `app/src/test/screenshots/avance_{v,h}_*.png`

- [ ] **Step 1: Write the screenshot tests:**
  - `hoja_vacia` (dos daños sin foto)
  - `hoja_con_foto`
  - `hoja_error_falta_foto`
  - `hoja_otro_comentario`
  - `error_dia_avance_01`
  - `motivo_salir_sin_foto`
  - `lista_dia_falta_avance`
  - `dano_en_curso_desde`
- [ ] **Step 2: Record them.** `.\gradlew.bat :app:recordRoborazziDebug`. Mira cada PNG nuevo con el Read: nada cortado a 1.3 y el título fuera de la barra de estado.
- [ ] **Step 3: Run the full verification:**
  - `.\gradlew.bat test '-Pksp.incremental=false'` dos veces, ambas `BUILD SUCCESSFUL`. Las fallas intermitentes conocidas (`ProjectsViewModelTest` overtime y `DayViewModelTest` "hora antes del paso anterior") se reportan aparte.
  - `.\gradlew.bat :app:verifyRoborazziDebug`. Ya fallan antes de este trabajo `BocetosScreenshotTest > perfil` y `LetraGrandeScreenshotTest > perfil`.
  - `.\gradlew.bat :app:assembleDebug`.
- [ ] **Step 4: Commit.** `test(dia): capturas de la hoja Avance del día`
- [ ] **Step 5: Device test, run by the controller.** En el Xiaomi:
  - Instala sobre la versión actual y comprueba que la base sube a v5 sin perder datos.
  - **Día 1:** trabaja el daño B-2 → FIN de la WTG 206 → la hoja aparece → foto y "Esperando curado" → salida.
  - **Día 2:** cambia la fecha del reporte con el fixture de demo o espera al día siguiente → "En curso desde · 2 jornadas".
  - **"Después" y salida:** `DIA-AVANCE-01` → salir sin foto con motivo.
  - **Sin red y con red:** la entidad `damage_day_progress` pasa a SENT.

## Cierre

- Revisión final de toda la rama. No hay merge ni push sin un sí del usuario.
- **Documento de tablas del colega** ([Tablas que usa la app de campo](https://claude.ai/artifact/FKbXNfku3uKXJmnYHUWrvJ)):
  - agregar `public.damage_day_progress`, con las columnas de la Task 1 en snake_case y la ruta de Storage;
  - agregar `process_runs.worked_at` como dato solo local; no se envía.
