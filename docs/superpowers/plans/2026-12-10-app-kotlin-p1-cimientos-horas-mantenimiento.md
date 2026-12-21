# App Kotlin P1 — Cimientos, motor de horas y jornada de mantenimiento sin red — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una app Android que, sin servidor y sin red, permite a un equipo de mantenimiento registrar su jornada por hitos con foto, ver sus horas calculadas con las reglas de Vindgroup y cerrar el día con firma en lienzo. Los datos quedan listos en la bandeja de salida para la sincronización de P2.

**Architecture:**
- Proyecto Gradle nuevo con los módulos `:app`, `:core:hours` (Kotlin puro), `:core:data` (Room, repositorios y bandeja de salida), `:core:camera` y `:core:ui`.
- Room es la única fuente de verdad. La UI usa Compose con ViewModels y StateFlow.
- En P1 los proyectos vienen de una semilla de demostración (`DemoSeed`, solo en `debug`). La descarga real llega en P2.

**Tech Stack:** Kotlin, Jetpack Compose (Material 3), Navigation Compose, Hilt, Room, CameraX, kotlinx.serialization, java.time. Pruebas: kotlin.test/JUnit5 en `:core:hours`; JUnit4 + Robolectric en los módulos Android; Compose UI Test.

**Spec:**
- `docs/superpowers/specs/2026-12-10-app-kotlin-campo-design.md` (secciones 8–12, 15, 16, 17b, 19)
- `docs/superpowers/specs/2026-12-10-datos-app-portal-design.md` (§4.1–4.4, §5)
- Casos de horas: `C:\Users\airsc\Documents\REA VND\Esquema_BD_App_Kotlin.md` §5c

**Planes siguientes (no incluidos aquí):**
- **P2:** esquema `rollout` v3 + RLS + Storage + RPC `close_daily_report`; inicio de sesión, descarga, roles, sincronización (WorkManager) y errores de red.
- **P3:** flujo de reparación de palas (eventos, 12 procesos, Calidad, apoyo del auxiliar).

## Global Constraints
- **Ubicación del proyecto:** `C:\Users\airsc\Documents\vind-campo-android`, con repositorio git propio (llamada del diseñador). `applicationId` = `com.vindgroup.campo`; paquete base `com.vindgroup.campo`.
- **SDK:** `minSdk = 30` (Android 11). `targetSdk`/`compileSdk` = los que proponga el asistente de Android Studio 2026.1.3 (SDK instalado: android-34 y android-37.0).
- **Versiones:** las versiones de AGP, Kotlin y las librerías se fijan en `gradle/libs.versions.toml`, con las que propone el asistente. Nunca se usan versiones dinámicas (`+`).
- **Descargas:** la primera sincronización de Gradle descarga dependencias. **Hay que pedir permiso al usuario antes de ejecutarla** (regla del usuario: toda descarga o instalación nueva se pide).
- **Zona horaria por defecto del proyecto:** `America/Mexico_City`. Todo se guarda en UTC (`Instant`) y la fecha del reporte es la fecha local del proyecto **al abrir** el día.
- **Jornada base:** `planned_minutes` (por ejemplo, 576 = 9:36). Un día no laborable tiene `planned_minutes = 0`.
- **Redondeo:** cada hora de evidencia se redondea al minuto; desde :30 s sube.
- **Colores de marca:** azul `#0b1f3a`, amarillo `#FECA36`. Splash de 8 000 ms que no se puede saltar.
- **Formato de error:** título, causa, solución, botón de acción y código `AREA-CAUSA-NN` copiable.
- **Imágenes:** JPEG con lado mayor de 1 600 px y calidad 80; miniatura de 320 px; `sha256` del JPEG final.
- **Pruebas:** `:core:hours` → `.\gradlew.bat :core:hours:test`; Android → `.\gradlew.bat testDebugUnitTest`; UI → `.\gradlew.bat :app:testDebugUnitTest` (Compose con Robolectric).

## Review Focus
1. **El técnico cambia la hora del teléfono a mitad del día:** la app no calcula distinto; muestra la alerta `HORA-RELOJ-01` y deja constancia. → prueba en Task 6 (`ClockGuard`) y en Task 5 (marca `clockSuspect` al guardar el hito).
2. **La jornada cruza la medianoche:** el reporte conserva la fecha de apertura y las horas siguen bien. → prueba en Task 3 y en Task 5.
3. **Doble toque en el botón del siguiente paso:** se registra un solo hito. → prueba en Task 5 (idempotencia por `photoId`).
4. **La app se cierra entre la foto y el guardado del hito:** no quedan una foto huérfana ni un paso a medias. → prueba en Task 5 (transacción única).
5. **Permiso de cámara negado:** error `CAM-PERM-01` con el botón "Abrir ajustes", no una pantalla en blanco. → prueba en Task 8.

---

### Task 1: Proyecto, módulos y build

**Files:**
- Create (asistente de Android Studio "Empty Activity", Kotlin DSL, minSdk 30): `C:\Users\airsc\Documents\vind-campo-android\`
- Create: `core/hours/build.gradle.kts` (plugin `org.jetbrains.kotlin.jvm`, JUnit5)
- Create: `core/data/build.gradle.kts`, `core/camera/build.gradle.kts`, `core/ui/build.gradle.kts` (plugin `com.android.library`)
- Modify: `settings.gradle.kts` (incluir los 4 módulos), `gradle/libs.versions.toml` (Hilt, Room, KSP, CameraX, Navigation Compose, kotlinx.serialization, Robolectric)
- Create: `.gitignore` (de Android), `README.md` (cómo compilar y probar)
- Test: `core/hours/src/test/kotlin/com/vindgroup/campo/hours/SmokeTest.kt`

**Interfaces:**
- Produces:
  - `:app` depende de los cuatro `core`;
  - `:core:data` depende de `:core:hours`;
  - `:app` tiene `@HiltAndroidApp class CampoApp : Application`.

- [ ] **Step 1:** Pedir al usuario permiso para la primera sincronización de Gradle (descarga dependencias). Sin permiso, detenerse aquí.
- [ ] **Step 2:** Crear el proyecto con el asistente, agregar los módulos e inicializar git (`git init`, rama `main`).
- [ ] **Step 3:** Escribir `SmokeTest` con `assertEquals(2, 1 + 1)`.
- [ ] **Step 4:** Ejecutar `.\gradlew.bat :core:hours:test assembleDebug`. Esperado: `BUILD SUCCESSFUL`.
- [ ] **Step 5:** Commit: `chore: proyecto base con módulos core`.

---

### Task 2: Motor de horas — modelo y redondeo

**Files:**
- Create: `core/hours/src/main/kotlin/com/vindgroup/campo/hours/Model.kt`
- Create: `core/hours/src/main/kotlin/com/vindgroup/campo/hours/Rounding.kt`
- Test: `core/hours/src/test/kotlin/com/vindgroup/campo/hours/RoundingTest.kt`

**Interfaces:**
- Produces (`Model.kt`):
```kotlin
enum class SegmentKind { TRASLADO, TRABAJO, STANDBY, COMIDA }
enum class Bucket { ORDINARIA, HORAS_EXTRAS, STANDBY_FUERA_JORNADA, NO_COMPUTABLE }
/** Una evidencia: a partir de `at` empieza un tramo de tipo `next`; `next == null` cierra el día. */
data class Mark(val at: Instant, val next: SegmentKind?, val detail: String? = null,
                val label: String? = null, val turbineId: String? = null, val standbyReason: String? = null)
data class DayInput(val marks: List<Mark>, val plannedMinutes: Int, val nonWorkingDay: Boolean)
data class Segment(val seq: Int, val pdfRow: Int, val kind: SegmentKind, val detail: String?, val label: String?,
                   val turbineId: String?, val standbyReason: String?, val start: Instant, val end: Instant,
                   val minutes: Int, val bucket: Bucket)
data class DayTotals(val baseMinutes: Int, val startAt: Instant, val ordinaryEndAt: Instant, val endAt: Instant,
                     val travel: Int, val work: Int, val standby: Int, val overtime: Int,
                     val offworkdayStandby: Int, val nonComputable: Int, val total: Int)
data class DayResult(val segments: List<Segment>, val totals: DayTotals)
sealed class HoursError(val code: String) : Exception(code) {
  class OutOfOrder(val index: Int) : HoursError("HORA-ORDEN-01")
  object NoClose : HoursError("HORA-CIERRE-01")
  object TooFewMarks : HoursError("HORA-MARCAS-01")
}
```
- Produces (`Rounding.kt`): `fun roundToMinute(t: Instant): Instant`.

- [ ] **Step 1: Escribir las pruebas que fallan**
```kotlin
@Test fun `29 segundos baja`() = assertEquals(Instant.parse("2026-11-25T13:36:00Z"), roundToMinute(Instant.parse("2026-11-25T13:36:29Z")))
@Test fun `30 segundos sube`() = assertEquals(Instant.parse("2026-11-25T13:37:00Z"), roundToMinute(Instant.parse("2026-11-25T13:36:30Z")))
@Test fun `45 segundos sube`() = assertEquals(Instant.parse("2026-11-25T13:37:00Z"), roundToMinute(Instant.parse("2026-11-25T13:36:45Z")))
@Test fun `milisegundos se ignoran bajo 30 s`() = assertEquals(Instant.parse("2026-11-25T13:36:00Z"), roundToMinute(Instant.parse("2026-11-25T13:36:29.999Z")))
```
- [ ] **Step 2:** `.\gradlew.bat :core:hours:test`. Esperado: FAIL (no compila: `roundToMinute` no existe).
- [ ] **Step 3:** Implementar `Model.kt` y `roundToMinute`: trunca al minuto y suma 1 minuto si el resto es ≥ 30 000 ms.
- [ ] **Step 4:** `.\gradlew.bat :core:hours:test`. Esperado: PASS.
- [ ] **Step 5:** Commit: `feat(hours): modelo y redondeo al minuto`.

---

### Task 3: Motor de horas — tramos, cubetas y totales

**Files:**
- Create: `core/hours/src/main/kotlin/com/vindgroup/campo/hours/HoursEngine.kt`
- Test: `core/hours/src/test/kotlin/com/vindgroup/campo/hours/HoursEngineTest.kt`
- Test: `core/hours/src/test/kotlin/com/vindgroup/campo/hours/Fixtures.kt` (casos El Porvenir y sintético)

**Interfaces:**
- Consumes: Task 2.
- Produces:
  - `object HoursEngine { fun compute(input: DayInput): DayResult }`, que lanza `HoursError`;
  - `fun DayTotals.manHours(technicianCount: Int): DayTotals`, que multiplica cada columna y el total.

**Reglas (spec §11):**
- Las marcas se redondean y se validan en orden no decreciente (si no, `OutOfOrder`). Debe haber al menos 2 marcas (si no, `TooFewMarks`), y la última debe tener `next == null` (si no, `NoClose`).
- `startAt` = primera marca redondeada. `ordinaryEndAt` = `startAt + plannedMinutes` (si es día no laborable, `plannedMinutes = 0`).
- Cada tramo va de la marca *i* a la *i+1* con el tipo `marks[i].next`. Un tramo que cruza `ordinaryEndAt` se parte en dos con el mismo `pdfRow`. Los tramos de 0 minutos se descartan.
- **Cubetas:**
  - `COMIDA` → `NO_COMPUTABLE` siempre.
  - Antes de `ordinaryEndAt` → `ORDINARIA`.
  - Después: `TRABAJO`/`TRASLADO` → `HORAS_EXTRAS`; `STANDBY` → `STANDBY_FUERA_JORNADA`.
- **Totales:** `travel`/`work`/`standby` = ORDINARIA por tipo; `overtime` = HORAS_EXTRAS; `offworkdayStandby`; `nonComputable`; `total` = todo menos `nonComputable`.

- [ ] **Step 1: Escribir las pruebas que fallan** (hora local −06:00 convertida a UTC en `Fixtures.kt`; `porvenir` usa 576 min)

  Marcas de `porvenir` (25/11/2026):

  | Hora | Tramo que empieza | Detalle / torre |
  |---|---|---|
  | 07:36:45 | TRASLADO | A_SUBESTACION |
  | 08:07:50 | TRASLADO | A_TORRE, WTG 206 |
  | 08:34:02 | TRABAJO | WTG 206 |
  | 17:32:26 | TRASLADO | A_SALIDA |
  | 17:33:00 | cierre (`null`) | |

  Marcas de `sintetico`:

  | Hora | Tramo que empieza | Detalle |
  |---|---|---|
  | 07:01 | TRASLADO | |
  | 07:25 | TRASLADO | |
  | 07:49 | TRABAJO | |
  | 13:00 | COMIDA | |
  | 13:45 | TRABAJO | |
  | 17:50 | STANDBY | CLIMA |
  | 18:15 | TRASLADO | |
  | 18:40 | TRASLADO | |
  | 18:53 | cierre (`null`) | |

```kotlin
@Test fun porvenir() { val t = HoursEngine.compute(porvenir).totals
  assertEquals(listOf(57, 519, 0, 20, 0, 576 + 20), listOf(t.travel, t.work, t.standby, t.overtime, t.offworkdayStandby, t.total))
  assertEquals(local("17:13"), t.ordinaryEndAt); assertEquals(29 * 60 + 48, t.manHours(3).total) }
@Test fun `porvenir trabajo partido es un renglon`() { val s = HoursEngine.compute(porvenir).segments.filter { it.kind == SegmentKind.TRABAJO }
  assertEquals(listOf(519, 19), s.map { it.minutes }); assertEquals(1, s.map { it.pdfRow }.distinct().size) }
@Test fun sintetico() { val t = HoursEngine.compute(sintetico).totals
  assertEquals(listOf(48, 483, 0, 111, 25, 45, 667), listOf(t.travel, t.work, t.standby, t.overtime, t.offworkdayStandby, t.nonComputable, t.total)) }
@Test fun `dia no laborable todo es extra o standby fuera`() { val t = HoursEngine.compute(sintetico.copy(plannedMinutes = 0, nonWorkingDay = true)).totals
  assertEquals(0, t.travel + t.work + t.standby); assertEquals(25, t.offworkdayStandby); assertEquals(642, t.overtime) }
@Test fun `comida cruzando fin de jornada no suma`() { /* comida 16:20–17:00 con base que termina 16:37 */ assertEquals(40, t.nonComputable); assertEquals(0, segmentsAfterEnd(COMIDA, HORAS_EXTRAS)) }
@Test fun `suma de columnas igual a total`() { listOf(porvenir, sintetico).forEach { val t = HoursEngine.compute(it).totals
  assertEquals(t.total, t.travel + t.work + t.standby + t.overtime + t.offworkdayStandby) } }
@Test fun `cruza medianoche`() { /* inicio 20:00, cierre 02:10 del día siguiente, base 576 */ assertEquals(370, t.total) }
@Test fun `marcas desordenadas`() { assertFailsWith<HoursError.OutOfOrder> { HoursEngine.compute(porvenirConMarca2Antes) } }
@Test fun `sin cierre`() { assertFailsWith<HoursError.NoClose> { HoursEngine.compute(porvenir.copy(marks = porvenir.marks.dropLast(1))) } }
```
- [ ] **Step 2:** `.\gradlew.bat :core:hours:test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `HoursEngine.compute` y `manHours` con las reglas de arriba.
- [ ] **Step 4:** `.\gradlew.bat :core:hours:test`. Esperado: PASS (todas, incluidas las de la Task 2).
- [ ] **Step 5:** Commit: `feat(hours): motor de horas con casos El Porvenir y sintético`.

---

### Task 4: Flujo de mantenimiento — siguiente paso, faltantes y marcas

**Files:**
- Create: `core/hours/src/main/kotlin/com/vindgroup/campo/hours/maintenance/MaintenanceFlow.kt`
- Test: `core/hours/src/test/kotlin/com/vindgroup/campo/hours/maintenance/MaintenanceFlowTest.kt`

**Interfaces:**
- Consumes: `Mark`, `SegmentKind` (Task 2).
- Produces:
```kotlin
enum class Milestone { LLEGADA_PARQUE, LLEGADA_SUBESTACION, LLEGADA_TORRE, FIN_TRABAJO_WTG, REGRESO_SUBESTACION,
  SALIDA_PARQUE, INICIO_STANDBY, FIN_STANDBY, INICIO_COMIDA, FIN_COMIDA }
data class MilestoneRecord(val milestone: Milestone, val at: Instant, val turbineId: String? = null, val standbyReason: String? = null)
data class Missing(val code: String, val milestone: Milestone?)   // p. ej. "DIA-FALTA-FOTO-01", SALIDA_PARQUE
object MaintenanceFlow {
  fun allowedNext(done: List<MilestoneRecord>): Set<Milestone>
  fun primaryNext(done: List<MilestoneRecord>): Milestone?        // el botón grande; null si el día terminó
  fun missingForClose(done: List<MilestoneRecord>): List<Missing>
  fun toMarks(done: List<MilestoneRecord>): List<Mark>
}
```

**Reglas:**
- **Secuencia principal:** LLEGADA_PARQUE → LLEGADA_SUBESTACION → LLEGADA_TORRE → FIN_TRABAJO_WTG → (LLEGADA_TORRE | REGRESO_SUBESTACION) → SALIDA_PARQUE.
- **INICIO_STANDBY e INICIO_COMIDA** se permiten después de LLEGADA_PARQUE y antes de SALIDA_PARQUE, siempre que no haya otro abierto. Mientras uno está abierto, solo se permite su FIN.
- **Mapeo a marcas:**

  | Hito | Tramo que empieza (`detail`) |
  |---|---|
  | LLEGADA_PARQUE | TRASLADO (A_SUBESTACION) |
  | LLEGADA_SUBESTACION | TRASLADO (A_TORRE) |
  | LLEGADA_TORRE | TRABAJO (con torre) |
  | FIN_TRABAJO_WTG | TRASLADO (ENTRE_TORRES; si el siguiente hito principal es REGRESO_SUBESTACION, entonces REGRESO_SUBESTACION) |
  | REGRESO_SUBESTACION | TRASLADO (A_SALIDA) |
  | SALIDA_PARQUE | `null` (cierra el día) |
  | INICIO_STANDBY / INICIO_COMIDA | STANDBY / COMIDA |
  | FIN_STANDBY / FIN_COMIDA | se reanuda el tipo y el `detail` del tramo interrumpido |

- [ ] **Step 1: Escribir las pruebas que fallan**
```kotlin
@Test fun `dia vacio solo permite llegada a parque`() = assertEquals(setOf(LLEGADA_PARQUE), MaintenanceFlow.allowedNext(emptyList()))
@Test fun `tras fin de trabajo ofrece otra torre o regreso`() = assertEquals(setOf(LLEGADA_TORRE, REGRESO_SUBESTACION, INICIO_STANDBY, INICIO_COMIDA), MaintenanceFlow.allowedNext(hasta(FIN_TRABAJO_WTG)))
@Test fun `con comida abierta solo fin de comida`() = assertEquals(setOf(FIN_COMIDA), MaintenanceFlow.allowedNext(hasta(LLEGADA_TORRE) + rec(INICIO_COMIDA)))
@Test fun `faltantes para cerrar`() = assertEquals(listOf(Missing("DIA-FALTA-FOTO-01", REGRESO_SUBESTACION), Missing("DIA-FALTA-FOTO-01", SALIDA_PARQUE)), MaintenanceFlow.missingForClose(hasta(FIN_TRABAJO_WTG)))
@Test fun `standby abierto impide cerrar`() = assertTrue(MaintenanceFlow.missingForClose(hasta(REGRESO_SUBESTACION) + rec(INICIO_STANDBY, reason = "CLIMA")).any { it.milestone == FIN_STANDBY })
@Test fun `marcas reanudan trabajo tras comida`() { val k = MaintenanceFlow.toMarks(diaConComida).map { it.next }
  assertEquals(listOf(TRASLADO, TRASLADO, TRABAJO, COMIDA, TRABAJO, TRASLADO, TRASLADO, null), k) }
@Test fun `dia completo produce horas`() = assertEquals(0, MaintenanceFlow.missingForClose(diaCompleto).size)
```
- [ ] **Step 2:** `.\gradlew.bat :core:hours:test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `MaintenanceFlow` con las reglas de arriba.
- [ ] **Step 4:** `.\gradlew.bat :core:hours:test`. Esperado: PASS.
- [ ] **Step 5:** Commit: `feat(hours): flujo de hitos de mantenimiento`.

---

### Task 5: Room, bandeja de salida y repositorio de la jornada

**Files:**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/CampoDatabase.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/Entities.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/Daos.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/ids/ReportIds.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/errors/AppError.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/day/DayRepository.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/day/WorkCalendar.kt`
- Create: `core/data/src/debug/kotlin/com/vindgroup/campo/data/demo/DemoSeed.kt`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/ReportIdsTest.kt`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/DayRepositoryTest.kt` (Robolectric, Room en memoria, reloj fijo)

**Interfaces:**
- Consumes: `HoursEngine`, `MaintenanceFlow`, `Milestone`, `MilestoneRecord` (Tasks 3–4).
- Produces:
  - **Entidades** (nombres de columna = campos de `rollout` v3, spec de datos §4.1–4.4):
    - `ProjectEntity(id, code, name, flow, serviceLine, dailyWorkMinutes: Int?, workHoursPerWeek: Double?, workDaysPerWeek: Int?, workWeekdays: List<Int>, timeZone, fieldApp)`
    - `TeamEntity(id, projectId, name)`
    - `TeamMemberEntity(projectId, teamId, collaboratorId, name, position, isLeader, startDate: LocalDate?, endDate: LocalDate?, isActive)`
    - `TurbineEntity(id, projectId, name)`
    - `NonWorkingDayEntity(projectId, date)`
    - `DailyReportEntity(id, projectId, teamId, reportDate, flow, status: LocalStatus, plannedMinutes, technicianCount, isNonWorkingDay, openedBy, openedAt, closedAt?)` con índice único `(projectId, teamId, reportDate)`
    - `CrewEntity(reportId, collaboratorId, dayRole, isLeader, nameSnapshot, positionSnapshot)`
    - `MilestoneEntity(id, reportId, seq, milestone, turbineId?, photoId, occurredAt, standbyReason?, recordedBy, countsForHours, clockSuspect)` con índices únicos `(reportId, seq)` y `photoId`
    - `PhotoEntity(id, reportId, projectId, turbineId?, kind, capturedAt, captureElapsedMs, gpsLat?, gpsLon?, gpsAccuracyM?, localPath, thumbPath, sha256, widthPx, heightPx, sizeBytes, watermarkApplied, watermarkText, takenBy)`
    - `SegmentEntity` y `TotalsEntity` (espejo del resultado del motor)
    - `SignatureEntity(reportId, signerRole, signerName, localPath, sha256, signedAt, unsyncedItemsCount)`
    - `OutboxEntity(id, entity, entityId, op = "UPSERT", dependsOn?, attempts = 0, nextAttemptAt?, lastErrorCode?, state = "PENDING", createdAt)`
  - `enum class LocalStatus { ABIERTO, FIRMADO_PENDIENTE, CERRADO }`
  - `object ReportIds { val NAMESPACE: UUID = UUID.fromString("0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36"); fun dailyReport(projectId: UUID, teamId: UUID, date: LocalDate): UUID }`: UUID versión 5 (SHA-1) sobre `"$projectId|$teamId|$date"`.
  - `sealed class AppError(val code: String)`:
    - `DiaAbierto(val previousDate: LocalDate)` → `DIA-ABIERTO-01`
    - `ProyectoSinJornada` → `PROY-HORAS-01`
    - `PasoNoPermitido(val milestone)` → `DIA-PASO-01`
    - `FaltanPasos(val missing: List<Missing>)` → `DIA-FALTA-FOTO-01`
    - `EquipoSinIntegrantes` → `EQUIPO-VACIO-01`
  - `object WorkCalendar { fun plannedMinutes(p: ProjectEntity): Int?; fun isNonWorkingDay(p: ProjectEntity, date: LocalDate, holidays: Set<LocalDate>): Boolean }`. `plannedMinutes` usa `dailyWorkMinutes`; si falta, `workHoursPerWeek / workDaysPerWeek × 60`, solo si queda entre 360 y 720; si no, `null`.
  - **`class DayRepository @Inject constructor(db, clock: Clock)`:**
    - `suspend fun openDay(projectId: UUID, teamId: UUID, openedBy: UUID): Result<UUID>`
    - `suspend fun addMilestone(reportId: UUID, m: Milestone, photo: PhotoEntity, turbineId: String?, standbyReason: String?, clockSuspect: Boolean): Result<Unit>`
    - `fun observeDay(reportId: UUID): Flow<DayState>`, donde `DayState(report, milestones, next: Milestone?, allowed: Set<Milestone>, missing: List<Missing>, preview: DayResult?)`
    - `suspend fun sign(reportId: UUID, signature: SignatureEntity): Result<Unit>`

**Reglas:**
- **`openDay`:**
  - `date` = hoy en la `timeZone` del proyecto.
  - Si existe un reporte `ABIERTO` del mismo equipo con fecha anterior → `DiaAbierto`. Uno `FIRMADO_PENDIENTE` no bloquea.
  - Si `plannedMinutes == null` → `ProyectoSinJornada`.
  - Copia en `CrewEntity` a todos los `TeamMemberEntity` activos del equipo cuya fecha cae entre `startDate` y `endDate` (si falta una de las dos, no limita). El que abre es PRINCIPAL; los demás, INTEGRANTE.
  - `technicianCount` = número de integrantes. Si es 0 → `EquipoSinIntegrantes`.
  - Si el reporte de hoy ya existe, devuelve el mismo id.
- **`addMilestone`:** valida con `MaintenanceFlow.allowedNext`. Guarda la foto, el hito y la entrada de la bandeja de salida en **una sola transacción**. Si el `photoId` ya existe, devuelve éxito sin duplicar.
- **Día "El Porvenir" en hitos de mantenimiento** (para las pruebas de las Tasks 5, 9 y 10):

  | Hito | Hora |
  |---|---|
  | LLEGADA_PARQUE | 07:36:45 |
  | LLEGADA_SUBESTACION | 08:07:50 |
  | LLEGADA_TORRE (WTG 206) | 08:34:02 |
  | FIN_TRABAJO_WTG | 17:32:26 |
  | REGRESO_SUBESTACION | 17:32:40 |
  | SALIDA_PARQUE | 17:33:00 |

  Total esperado: 596 min (09:56), con 3 integrantes.
- **`sign`:** exige `missingForClose` vacío. Calcula y guarda los tramos y totales, guarda la firma, pone `FIRMADO_PENDIENTE` y encola todo (reporte, integrantes, tramos, totales, firma).

- [ ] **Step 1: Escribir las pruebas que fallan**
```kotlin
@Test fun `id determinista`() = assertEquals(ReportIds.dailyReport(P, T, D), ReportIds.dailyReport(P, T, D))
@Test fun `id cambia con el equipo`() = assertNotEquals(ReportIds.dailyReport(P, T, D), ReportIds.dailyReport(P, T2, D))
@Test fun `abrir copia equipo completo`() { /* 3 integrantes, 1 con endDate ayer */ assertEquals(2, report.technicianCount); assertEquals(2, crew.size) }
@Test fun `dia anterior abierto bloquea`() = assertEquals("DIA-ABIERTO-01", (repo.openDay(P, T, U).exceptionOrNull() as AppError).code)
@Test fun `dia anterior firmado pendiente no bloquea`() = assertTrue(repo.openDay(P, T, U).isSuccess)
@Test fun `proyecto sin jornada`() = assertEquals("PROY-HORAS-01", (repo.openDay(PsinHoras, T, U).exceptionOrNull() as AppError).code)
@Test fun `jornada derivada 48h entre 5 dias es 576`() = assertEquals(576, WorkCalendar.plannedMinutes(proyecto(null, 48.0, 5)))
@Test fun `jornada derivada 9_6h entre 5 dias es invalida`() = assertNull(WorkCalendar.plannedMinutes(proyecto(null, 9.6, 5)))
@Test fun `doble toque registra un solo hito`() { repo.addMilestone(id, LLEGADA_PARQUE, foto1, null, null, false); repo.addMilestone(id, LLEGADA_PARQUE, foto1, null, null, false); assertEquals(1, milestones(id).size) }
@Test fun `paso no permitido no guarda la foto`() { repo.addMilestone(id, SALIDA_PARQUE, foto2, null, null, false); assertNull(photoDao.get(foto2.id)) }
@Test fun `cada hito encola en la bandeja`() { assertEquals(listOf("photos", "daily_report_milestones"), outbox.map { it.entity }.takeLast(2)) }
@Test fun `firmar con faltantes falla`() = assertEquals("DIA-FALTA-FOTO-01", (repo.sign(id, firma).exceptionOrNull() as AppError).code)
@Test fun `firmar dia porvenir guarda totales y estado`() { assertEquals(LocalStatus.FIRMADO_PENDIENTE, report.status); assertEquals(596, totals.total) }
@Test fun `jornada que cruza medianoche conserva la fecha de apertura`() { assertEquals(LocalDate.parse("2026-11-25"), report.reportDate) }
@Test fun `hito con reloj sospechoso queda marcado`() { assertTrue(milestones(id).last().clockSuspect) }
```
- [ ] **Step 2:** `.\gradlew.bat :core:data:testDebugUnitTest`. Esperado: FAIL.
- [ ] **Step 3:** Implementar las entidades, los DAO (con convertidores de `Instant`, `LocalDate`, `UUID` y `List<Int>`), `CampoDatabase` (versión 1, `exportSchema = true`), `ReportIds`, `AppError`, `WorkCalendar` y `DayRepository`.
- [ ] **Step 4:** Implementar `DemoSeed`: proyecto "Demo Mantenimiento" (576 min, lunes a viernes, `field_app = NUEVA`), 1 equipo de 3 integrantes y 3 torres (WTG 12, WTG 206, WTG 301). Se carga en el primer arranque de `debug`.
- [ ] **Step 5:** `.\gradlew.bat :core:data:testDebugUnitTest`. Esperado: PASS.
- [ ] **Step 6:** Commit: `feat(data): Room, bandeja de salida y repositorio de la jornada`.

---

### Task 6: Cámara, marca de agua y reloj

**Files:**
- Create: `core/camera/src/main/kotlin/com/vindgroup/campo/camera/CaptureClock.kt`
- Create: `core/camera/src/main/kotlin/com/vindgroup/campo/camera/ClockGuard.kt`
- Create: `core/camera/src/main/kotlin/com/vindgroup/campo/camera/ImageProcessor.kt`
- Create: `core/camera/src/main/kotlin/com/vindgroup/campo/camera/Watermark.kt`
- Create: `core/camera/src/main/kotlin/com/vindgroup/campo/camera/CameraCaptureScreen.kt` (Compose + CameraX `ImageCapture`)
- Test: `core/camera/src/test/kotlin/com/vindgroup/campo/camera/ClockGuardTest.kt`
- Test: `core/camera/src/test/kotlin/com/vindgroup/campo/camera/ImageProcessorTest.kt` (Robolectric)

**Interfaces:**
- Produces:
  - `data class CaptureTime(val capturedAt: Instant, val elapsedMs: Long)`
  - `interface CaptureClock { fun now(): CaptureTime }`, con `SystemCaptureClock`, que usa `SystemClock.elapsedRealtime()`
  - `object ClockGuard { fun isSuspect(prev: CaptureTime, curr: CaptureTime, toleranceMs: Long = 120_000): Boolean }`: sospechoso si `|Δpared − Δmonotónico| > tolerancia`
  - `object ImageProcessor { fun scaledSize(w: Int, h: Int, maxSide: Int): Pair<Int, Int>; fun process(src: Bitmap, watermarkLines: List<String>, outDir: File, id: UUID): ProcessedPhoto }`
  - `data class ProcessedPhoto(val path: File, val thumbPath: File, val sha256: String, val width: Int, val height: Int, val sizeBytes: Int, val watermarkText: String)`
  - `fun Watermark.render(bitmap: Bitmap, lines: List<String>): Bitmap`: franja inferior con un fondo `#0b1f3a` al 70 % y texto blanco, con 1 línea por cada dato (proyecto, WTG, hito, fecha y hora local, coordenadas, técnico)
  - `@Composable fun CameraCaptureScreen(watermarkLines: List<String>, onCaptured: (ProcessedPhoto, CaptureTime) -> Unit, onError: (code: String) -> Unit)`

- [ ] **Step 1: Escribir las pruebas que fallan**
```kotlin
@Test fun `reloj normal no es sospechoso`() = assertFalse(ClockGuard.isSuspect(CaptureTime(t0, 1_000), CaptureTime(t0.plusSeconds(600), 601_000)))
@Test fun `adelantar la hora 10 min es sospechoso`() = assertTrue(ClockGuard.isSuspect(CaptureTime(t0, 1_000), CaptureTime(t0.plusSeconds(1200), 601_000)))
@Test fun `escala a 1600 lado mayor`() = assertEquals(1600 to 1200, ImageProcessor.scaledSize(4000, 3000, 1600))
@Test fun `no agranda imagenes chicas`() = assertEquals(800 to 600, ImageProcessor.scaledSize(800, 600, 1600))
@Test fun `procesa foto con miniatura y hash`() { val p = ImageProcessor.process(bitmap(4000, 3000), lines, tmp, id)
  assertEquals(1600, p.width); assertTrue(p.thumbPath.exists()); assertEquals(64, p.sha256.length); assertTrue(p.watermarkText.contains("WTG 206")) }
```
- [ ] **Step 2:** `.\gradlew.bat :core:camera:testDebugUnitTest`. Esperado: FAIL.
- [ ] **Step 3:** Implementar. `process`: escala → marca de agua → JPEG con calidad 80 → miniatura de 320 px → `sha256` del archivo final. Todo en `Dispatchers.IO` desde la pantalla.
- [ ] **Step 4:** Implementar `CameraCaptureScreen`: solo cámara trasera, sin galería en P1. Si el permiso se niega, llama a `onError("CAM-PERM-01")`.
- [ ] **Step 5:** `.\gradlew.bat :core:camera:testDebugUnitTest`. Esperado: PASS.
- [ ] **Step 6:** Commit: `feat(camera): captura con marca de agua, miniatura y detector de reloj`.

---

### Task 7: Tema, splash, navegación y tarjeta de error

**Files:**
- Create: `core/ui/src/main/kotlin/com/vindgroup/campo/ui/theme/Theme.kt`
- Create: `core/ui/src/main/kotlin/com/vindgroup/campo/ui/ErrorCard.kt`
- Create: `core/ui/src/main/kotlin/com/vindgroup/campo/ui/StepList.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/splash/SplashScreen.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/nav/CampoNavHost.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/projects/ProjectsScreen.kt` y `ProjectsViewModel.kt`
- Create: `app/src/main/res/values/errors.xml` (título, causa y solución por código)
- Create: `app/src/main/res/drawable/logo_vind_group.png` (copia de `C:\Users\airsc\Documents\REA VND\assets\brand\logo_vind_group.png`)
- Test: `app/src/test/kotlin/com/vindgroup/campo/SplashScreenTest.kt`
- Test: `app/src/test/kotlin/com/vindgroup/campo/ErrorCardTest.kt`

**Interfaces:**
- Consumes: `AppError.code` (Task 5).
- Produces:
  - `@Composable fun CampoTheme(content)`
  - `@Composable fun ErrorCard(code: String, onAction: () -> Unit, actionLabel: String)`: busca `error_<code>_title/_cause/_fix` en los recursos; si el código no se reconoce, usa `GEN-00`. Muestra el código y un botón "Copiar código".
  - `@Composable fun StepList(steps: List<StepUi>)` con `data class StepUi(val label: String, val state: StepState)` y `enum class StepState { HECHO, SIGUIENTE, PENDIENTE, FALTA }` (FALTA en rojo, con icono y texto, nunca solo color)
  - Rutas: `splash`, `projects`, `day/{projectId}/{teamId}`, `close/{reportId}`, `sign/{reportId}`

- [ ] **Step 1: Escribir las pruebas que fallan**
```kotlin
@Test fun `splash dura 8 segundos aunque toquen`() { compose.mainClock.autoAdvance = false; compose.onRoot().performClick()
  compose.mainClock.advanceTimeBy(7_900); assertFalse(navigated); compose.mainClock.advanceTimeBy(200); assertTrue(navigated) }
@Test fun `error conocido muestra causa solucion y codigo`() { compose.setContent { ErrorCard("DIA-ABIERTO-01", {}, "Completar") }
  compose.onNodeWithText("DIA-ABIERTO-01", substring = true).assertExists(); compose.onNodeWithText("Completar").assertExists() }
@Test fun `error desconocido cae en GEN-00`() { compose.setContent { ErrorCard("XYZ-99", {}, "Reintentar") }; compose.onNodeWithText("GEN-00", substring = true).assertExists() }
```
- [ ] **Step 2:** `.\gradlew.bat :app:testDebugUnitTest`. Esperado: FAIL.
- [ ] **Step 3:** Implementar:
  - **Tema:** azul `#0b1f3a` y amarillo `#FECA36`.
  - **Splash:** logo, "VIND GROUP" y aerogenerador animado (rotor con `rememberInfiniteTransition`). Navega a los 8 000 ms; mientras tanto abre la base y carga `DemoSeed`.
  - **`ProjectsScreen`:** tarjetas con etiqueta Palas/Mantenimiento, equipo y estado de hoy.
  - **`errors.xml`:** todos los códigos de las Tasks 5–6 y `GEN-00`.
- [ ] **Step 4:** `.\gradlew.bat :app:testDebugUnitTest`. Esperado: PASS.
- [ ] **Step 5:** Commit: `feat(app): tema, splash de 8 s, proyectos y tarjeta de error`.

---

### Task 8: Pantalla de jornada de mantenimiento

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/day/DayScreen.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/day/DayViewModel.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/day/MilestoneLabels.kt` (texto en español de cada `Milestone`)
- Test: `app/src/test/kotlin/com/vindgroup/campo/day/DayScreenTest.kt`
- Test: `app/src/test/kotlin/com/vindgroup/campo/day/DayViewModelTest.kt`

**Interfaces:**
- Consumes: `DayRepository.openDay/addMilestone/observeDay`, `DayState`, `CameraCaptureScreen`, `ClockGuard`, `ErrorCard`, `StepList`.
- Produces: `class DayViewModel(...)` con `val state: StateFlow<DayUi>` y estas acciones:
  - `fun onPrimary()`: abre la cámara para `primaryNext`;
  - `fun onSecondary(m: Milestone)`: standby o comida;
  - `fun onPhoto(p: ProcessedPhoto, t: CaptureTime, turbineId: String?, reason: String?)`;
  - `fun onCameraError(code: String)`.

**Comportamiento:**
- **Encabezado:** "Siguiente paso: <hito>". El botón grande corresponde a `primaryNext`; standby y comida son botones secundarios según `allowed`.
- **Torres:** LLEGADA_TORRE pide elegir una torre del proyecto antes de la foto. INICIO_STANDBY pide motivo (CLIMA, CLIENTE, MATERIAL, OTRO).
- **Línea de tiempo:** cada hito con su hora local en HH:MM y su miniatura.
- **Reloj sospechoso:** muestra un aviso `HORA-RELOJ-01` (no bloquea).
- **Día anterior abierto:** si `openDay` devuelve `DiaAbierto`, la pantalla muestra solo `ErrorCard` con el botón "Completar y firmar el cierre de ayer", que navega a ese día.

- [ ] **Step 1: Escribir las pruebas que fallan**
```kotlin
@Test fun `muestra siguiente paso`() { compose.onNodeWithText("Siguiente paso: Llegada a parque").assertExists() }
@Test fun `dia anterior abierto solo ofrece completar`() { compose.onNodeWithText("Completar y firmar el cierre de ayer").assertExists(); compose.onNodeWithText("Iniciar jornada").assertDoesNotExist() }
@Test fun `permiso de camara negado muestra error con ajustes`() { vm.onCameraError("CAM-PERM-01"); compose.onNodeWithText("Abrir ajustes").assertExists() }
@Test fun `llegada a torre exige elegir torre`() { vm.onPrimary() /* estado tras LLEGADA_SUBESTACION */; assertTrue(vm.state.value.askTurbine) }
@Test fun `reloj sospechoso muestra aviso`() { vm.onPhoto(p, tiempoSaltado, null, null); assertEquals("HORA-RELOJ-01", vm.state.value.warning) }
```
- [ ] **Step 2:** `.\gradlew.bat :app:testDebugUnitTest`. Esperado: FAIL.
- [ ] **Step 3:** Implementar `DayViewModel` y `DayScreen` según el boceto 02 (pantalla "jornada mantenimiento").
- [ ] **Step 4:** `.\gradlew.bat :app:testDebugUnitTest`. Esperado: PASS.
- [ ] **Step 5:** Commit: `feat(app): jornada de mantenimiento por hitos`.

---

### Task 9: Cerrar el día y firma en lienzo

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/close/CloseDayScreen.kt` y `CloseDayViewModel.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/close/HoursTable.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/sign/SignatureScreen.kt` y `SignatureViewModel.kt`
- Create: `core/ui/src/main/kotlin/com/vindgroup/campo/ui/SignaturePad.kt`
- Test: `app/src/test/kotlin/com/vindgroup/campo/close/CloseDayScreenTest.kt`
- Test: `app/src/test/kotlin/com/vindgroup/campo/sign/SignatureViewModelTest.kt`

**Interfaces:**
- Consumes: `DayRepository.observeDay/sign`, `DayTotals.manHours`, `StepList`.
- Produces:
  - `@Composable fun HoursTable(result: DayResult, technicianCount: Int)`: renglones agrupados por `pdfRow` con las columnas TIEMPO TRASLADO / HRS. EFECTIVAS / STANDBY / HRS. EXTRA / STANDBY FUERA DE JORNADA; la comida va sin minutos; luego Total y "Total Gral (× N técnicos)", en HH:MM.
  - `@Composable fun SignaturePad(onChanged: (strokes: List<List<Offset>>) -> Unit)` con el botón "Borrar".
  - `SignatureViewModel.sign(role: SignerRole, name: String)`, con `enum class SignerRole { TECNICO_LIDER, ENCARGADO_PARQUE }`. Guarda el PNG en `filesDir/signatures/{reportId}.png`, calcula `sha256` y llama a `DayRepository.sign`.

- [ ] **Step 1: Escribir las pruebas que fallan**
```kotlin
@Test fun `porvenir muestra 9_56 y 29_48`() { compose.onNodeWithText("09:56").assertExists(); compose.onNodeWithText("29:48").assertExists() }
@Test fun `faltantes en rojo y sin pasar a firma`() { compose.onNodeWithText("Falta: Salida de parque", substring = true).assertExists(); compose.onNodeWithText("Pasar a firma").assertIsNotEnabled() }
@Test fun `comida aparece sin minutos`() { compose.onNodeWithText("Comida").assertExists(); /* su fila no tiene valores en columnas */ }
@Test fun `firma vacia no permite cerrar`() { vm.sign(SignerRole.TECNICO_LIDER, "Juan Pérez"); assertEquals("FIRMA-VACIA-01", vm.state.value.errorCode) }
@Test fun `firma sin nombre no permite cerrar`() { vm.onStrokes(trazo); vm.sign(SignerRole.ENCARGADO_PARQUE, " "); assertEquals("FIRMA-NOMBRE-01", vm.state.value.errorCode) }
@Test fun `firmar deja el dia firmado pendiente`() { vm.onStrokes(trazo); vm.sign(SignerRole.TECNICO_LIDER, "Juan Pérez"); assertEquals(LocalStatus.FIRMADO_PENDIENTE, report().status) }
```
- [ ] **Step 2:** `.\gradlew.bat :app:testDebugUnitTest`. Esperado: FAIL.
- [ ] **Step 3:** Implementar según el boceto 02 (pantallas "cerrar el día" y "firma de cierre"). Agregar `FIRMA-VACIA-01` y `FIRMA-NOMBRE-01` a `errors.xml`.
- [ ] **Step 4:** `.\gradlew.bat :app:testDebugUnitTest`. Esperado: PASS.
- [ ] **Step 5:** Commit: `feat(app): cierre del día con tabla de horas y firma`.

---

### Task 10: Rendimiento y verificación en emulador

**Files:**
- Modify: `app/build.gradle.kts` (`release`: `isMinifyEnabled = true`, `isShrinkResources = true`; reglas R8 para Room y kotlinx.serialization)
- Create: `app/src/androidTest/kotlin/com/vindgroup/campo/DayFlowTest.kt` (prueba instrumentada con `FakeCaptureClock` y una cámara falsa que devuelve un bitmap fijo)

**Interfaces:**
- Consumes: todo lo anterior; `CaptureClock` se inyecta con Hilt para poder sustituirlo en la prueba.

- [ ] **Step 1:** Escribir `DayFlowTest`: recorre el día de El Porvenir completo con el reloj falso (07:36:45 → 17:33:00), firma y verifica que la pantalla de cierre muestra `09:56` y `29:48`, y que la bandeja de salida tiene entradas `PENDING`.
- [ ] **Step 2:** Arrancar un emulador API 30 (`emulator -avd <avd>`; si no hay uno, crearlo con Device Manager, **pidiendo permiso al usuario si hace falta descargar la imagen del sistema**).
- [ ] **Step 3:** `.\gradlew.bat connectedDebugAndroidTest`. Esperado: PASS.
- [ ] **Step 4:** `.\gradlew.bat assembleRelease`. Esperado: `BUILD SUCCESSFUL` y un APK < 25 MB (revisar el tamaño de `app/build/outputs/apk/release/*.apk`).
- [ ] **Step 5:** Commit: `test(app): flujo completo de jornada en emulador y build release`.
