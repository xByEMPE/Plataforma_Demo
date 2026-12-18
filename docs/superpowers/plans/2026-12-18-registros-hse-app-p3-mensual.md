# Registros HSE en la app, parte 3 (Control HSE mensual) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada técnico entregue desde la app los cinco formatos mensuales de "Control HSE" (vehículo, EPP, extintor, botiquín, cuerda) y pida Reemplazo de EPP, con el estado del mes visible para todo el equipo y un recordatorio del día 1 al 6 a las 8:00.

**Architecture:** En `core/data` un rastreador puro (`HseMonthlyRules`) y su flujo (`HseMonthlyTracker`) dicen qué artículos y formatos se esperan en el mes y cuáles faltan, a partir de las asignaciones (`hse_team_assets`) y las entregas. Un catálogo de vehículos (Room v7) alimenta el checklist de vehículo. En `:app` una pantalla "Control HSE" (desde *Mis proyectos*) abre los formularios mensuales, que reutilizan el motor de lista de verificación y el andamiaje de la parte 2 y guardan con `HseRepository.submit` (parte 1). Un recordatorio que se reprograma solo (WorkManager) avisa los días 1–6 a las 8:00, hora del proyecto.

**Tech Stack:** Kotlin 2.4, Compose (Material3), Hilt, Room 2.8.5, WorkManager 2.11.2, CameraX (`:core:camera`), JUnit4 + Robolectric. Repo: `C:\Users\airsc\Documents\vind-campo-android`.

**Spec:** `C:\Users\airsc\Documents\AVANCES\docs\superpowers\specs\2026-12-16-registros-hse-design.md` (§5.2 mensuales, §5.3 Reemplazo de EPP, §5.4 firmas y fotos, §5.5 duplicados, §6.5 artículos, §7 app). Partes 1 y 2: `docs/superpowers/plans/2026-12-17-registros-hse-app-p1-datos.md` y `…-p2-diarios.md` (unidas en `main` de la app, `26e525c`). Tabla `vehicles` del colega: `AVANCES/supabase/proposals/prod_03_salvacon_structure.sql:140` y `veh_01_vehiculos.sql` (asignación semanal `vehicle_assignments`).

**Partes:** esta es la 3 de 3.

## Global Constraints

- Worktree nuevo `vind-campo-android/.worktrees/hse-mensual`, rama `feat/hse-mensual` desde `main` (`26e525c`). Sin push ni merge sin el sí del usuario.
- Commits por ruta, terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca `.env` ni secretos.
- Datos ficticios: modo demo (`FakeCatalogGateway`, `DemoSeed`, `DemoPalasSeed`, `DemoHseSeed`); sin servidor real. Dispositivo: solo el Xiaomi `PB7DVONJB6EQHANZ` (`adb -s PB7DVONJB6EQHANZ`), `install -r`, nunca desinstalar ni borrar datos.
- Periodo = primer día del mes en `ProjectEntity.timeZone` (`HseRules.periodOf`), nunca la zona del teléfono. "Mes en curso" = `periodOf(clock.instant(), zona)`; el anterior = ese menos un mes.
- Retardo mensual: lo calcula `HseRepository.submit` (`HseRules.isLateMonthly`, día 6, `INGRESO` con `startDate`); las pantallas solo lo muestran.
- Formatos de equipo (vehículo, extintor, botiquín, cuerda): uno por artículo y mes, lo entrega cualquiera del equipo; entregado por uno queda en solo lectura para los demás ("Entregado por {nombre} · {dd/MM}"). EPP: uno por técnico y mes, el suyo. Una inspección `EXTRAORDINARIA` no cierra ni sustituye la mensual.
- Mes anterior: solo lectura; lo no entregado dice "No entregado" y no se abre. Mes en curso: se puede entregar todo el mes (después del día 6 queda con retardo).
- Artículos esperados (§5.2/§6.5): los asignados al equipo en el periodo; sin asignaciones de un tipo, uno de ese tipo que el técnico identifica al llenar (placas, código, serie). Id del artículo `HseIds.asset(kind, code)`; si no está en el teléfono va como `newAsset` del borrador.
- Firma de quien entrega: obligatoria (`FIRMA-VACIA-01`). Fotos opcionales en los mensuales; obligatorias en Reemplazo de EPP (`HSE-FOTO-01`, ya lo valida `submit`).
- Textos en español, de usted. Tamaños y colores solo de `Campo` (`core/ui/theme/Tokens.kt`) y componentes de `core/ui/Components.kt`; `heightIn(min=…)`, nunca `height` fijo en textos. Errores nuevos (si los hay) con el esquema ÁREA-TEMA-NN, sus 3 cadenas en `errors.xml` y en la lista de `ErrorStringsTest`.
- Faltantes: misma conducta que la parte 2 (hoja "Falta:", rojo y "Entendido" lleva al primero; errores del repositorio con `hseRepoFieldItem`).

## Review Focus

1. Equipo sin artículos asignados y dos teléfonos: uno entrega el botiquín " bot-1 " y el otro abre el formato: el renglón ya dice "Entregado por …" y no pide otro botiquín — prueba `placeholder_slot_closed_by_delivery_of_kind` (Tarea 2).
2. Una inspección `EXTRAORDINARIA` entregada deja el renglón del mes en Pendiente — prueba `extraordinary_does_not_close_slot` (Tarea 2).
3. Hora del teléfono en UTC y proyecto en México: el 7 a las 01:30 UTC sigue siendo día 6 local; el recordatorio se programa a las 8:00 locales y el día 7 local ya no avisa — pruebas `next_run_uses_project_zone` y `no_notice_after_day_six` (Tarea 10).
4. Mes anterior sin entrega: "No entregado" y no abre; mes en curso entregado el día 9: "Entregado con retardo" — prueba `previous_month_not_delivered_is_closed` (Tarea 2) y `closed_month_row_does_not_open` (Tarea 5).
5. EPP es por persona: el compañero entregó el suyo y el mío sigue Pendiente; el suyo no aparece como mío — prueba `epp_is_per_person` (Tarea 2).

---

### Task 1: Catálogo de vehículos (Room v7)

**Files:**
- Modify: `core/data/.../db/HseEntities.kt` (o `Entities.kt`), `.../db/HseDao.kt`, `.../db/CampoDatabase.kt` (`VERSION = 7`), `.../db/Migrations.kt` (`MIGRATION_6_7`), `.../di/DataModule.kt`
- Modify: `.../catalog/CatalogChunk.kt` (campos `vehicles`, `vehicleAssignments`, también en `plus`), `.../catalog/CatalogWriter.kt`, `.../catalog/FakeCatalogGateway.kt`, `.../demo/DemoHseSeed.kt`
- Modify: `.../hse/HseDraftChecks.kt` (+ `HseRepository.kt` si la consulta va ahí)
- Create (generado): `core/data/schemas/com.vindgroup.campo.data.db.CampoDatabase/7.json`
- Test: `core/data/src/test/.../MigrationTest.kt`, `.../catalog/CatalogDownloaderTest.kt`, `.../hse/HseRepositoryTest.kt`

**Interfaces:**
- Produces:
  - `VehicleEntity` (tabla `vehicles`): `id: UUID, licensePlate: String?, brand: String?, model: String?, year: Int?, operationalStatus: String?`. Solo lectura (no se envía).
  - `VehicleAssignmentEntity` (tabla `vehicle_assignments`, índice `teamId`): `id: UUID, vehicleId: UUID, teamId: UUID, weekStart: LocalDate`.
  - `HseDao`: `@Upsert upsertVehicles(rows)`, `@Upsert upsertVehicleAssignments(rows)`, `suspend fun vehicle(id: UUID): VehicleEntity?`, `suspend fun teamVehicles(teamId: UUID): List<VehicleEntity>` (vehículos con alguna asignación al equipo, el de `weekStart` más reciente primero, sin repetidos).
  - El paso `HSE` trae también `vehicles` y `vehicleAssignments` (en el servidor el técnico solo ve los vehículos asignados a su equipo: `per_08_lecturas_resto_y_cuentas.sql:61`).
  - Demo: dos vehículos con los ids que ya usa `DemoHseSeed` (`de000000-0000-4000-8000-0000000000f1` placas `VND-101`, `…00f2` placas `VND-202`; marca/modelo/año ficticios) asignados a su equipo con `weekStart` = lunes 2026-12-14.
  - `submit` rechaza `vehicle.vehicleId` o `newAsset.vehicleId` que no estén en `vehicles` → `HseDatoFalta("vehicleId")` (quita el comentario "pendiente para la parte 3" de `HseDraftChecks`).

- [ ] **Step 1: Pruebas que fallan**
  - `migrate6To7_creates_vehicle_tables` y `migrate6To7_keeps_hse_submissions` (patrón de `MigrationTest`).
  - `hse_step_writes_vehicles` (fake): tras descargar, `teamVehicles(DemoSeed.TEAM)` trae `VND-101`.
  - `unknown_vehicle_rejected`: VEHICULO con `vehicleId` aleatorio → `HseDatoFalta("vehicleId")`; con el de demo → éxito.
- [ ] **Step 2:** `./gradlew :core:data:testDebugUnitTest --tests "*MigrationTest" --tests "*CatalogDownloaderTest" --tests "*HseRepositoryTest"` → falla.
- [ ] **Step 3:** Implementar; `MIGRATION_6_7` con los `CREATE` exactos de `7.json`, registrada en `DataModule`.
- [ ] **Step 4:** `./gradlew :core:data:testDebugUnitTest` y `--tests "*DatabaseUpgradeTest"` → pasan.
- [ ] **Step 5:** Commit `feat(hse): catálogo de vehículos del equipo (Room v7)`.

### Task 2: Estado mensual del equipo

**Files:**
- Create: `core/data/.../hse/HseMonthly.kt` (modelos + `HseMonthlyRules`), `.../hse/HseMonthlyTracker.kt`
- Modify: `core/data/.../db/HseDao.kt`
- Test: `core/data/src/test/.../hse/HseMonthlyRulesTest.kt`, `.../hse/HseMonthlyTrackerTest.kt`

**Interfaces:**
- Consumes: `HseDao.observeTeamMonth`, `HseCatalog.ensureSeeded()`, `ReferenceDao.project/activeMembers`, `TeamMemberEntity.isMe`, `HseRules.periodOf`.
- Produces:
  - `enum class HseMonthlyForm(val code: String, val kind: String?)`: `EPP("EPP", null)`, `VEHICULO("VEHICULO","VEHICULO")`, `EXTINTOR("EXTINTOR","EXTINTOR")`, `BOTIQUIN("BOTIQUIN","BOTIQUIN")`, `CUERDA("CUERDA","CUERDA")` — en ese orden (orden de la pantalla).
  - `enum class HseMonthlyState { PENDIENTE, ENTREGADO, ENTREGADO_RETARDO, DUPLICADA, NO_ENTREGADO }`
  - `data class HseMonthlySlot(val form: HseMonthlyForm, val assetId: UUID?, val assetCode: String?, val state: HseMonthlyState, val byName: String? = null, val at: Instant? = null, val submissionId: UUID? = null)`
  - `data class HseMonthView(val period: LocalDate, val closed: Boolean, val slots: List<HseMonthlySlot>) { val pending: Int /* PENDIENTE */ }`
  - `data class HseMonthlyCard(val projectId: UUID, val teamId: UUID, val me: UUID, val zone: ZoneId, val current: HseMonthView, val previous: HseMonthView)`
  - `object HseMonthlyRules { fun slots(period: LocalDate, closed: Boolean, me: UUID, assigned: List<HseAssetEntity>, submissions: List<HseSubmissionEntity>, codeOf: Map<UUID, String>, assetCode: Map<UUID, String>): List<HseMonthlySlot> }`
  - `class HseMonthlyTracker @Inject constructor(db: CampoDatabase, catalog: HseCatalog, clock: Clock) { fun observe(projectId: UUID, teamId: UUID): Flow<HseMonthlyCard>; suspend fun pendingNow(projectId: UUID, teamId: UUID): Int }`
  - `HseDao`: `fun observeAssignedAssets(teamId: UUID, from: LocalDate, to: LocalDate): Flow<List<HseAssetEntity>>` (asignaciones no anuladas que se cruzan con `[from, to]`, nulos = sin límite; artículos activos; por `code`); `suspend fun assetsUsedByTeam(teamId: UUID, kind: String): List<HseAssetEntity>` (asignados o con entregas del equipo, sin repetidos, por `code`); `suspend fun assets(ids: List<UUID>): List<HseAssetEntity>`.

Reglas de `slots` (solo entregas no anuladas, `reason != "EXTRAORDINARIA"`):
- EPP: un renglón para `me` con las entregas `EPP` de `collaboratorId == me`.
- Por cada tipo de equipo, en orden: un renglón por artículo asignado; más uno por artículo con entrega del tipo que no esté asignado; si no hay ninguno, un renglón sin artículo (`assetId = null`).
- Estado: `ENTREGADA` → `ENTREGADO` (o `ENTREGADO_RETARDO` si `isLate`), con `byName = signerName`, `at = capturedAt`, `submissionId`; solo una `DUPLICADA` mía → `DUPLICADA`; nada → `NO_ENTREGADO` si `closed`, si no `PENDIENTE`.
- `observe`: `me` = integrante `isMe` del equipo; zona del proyecto; mes en curso y anterior (`closed = true` en el anterior).

- [ ] **Step 1: Pruebas que fallan** (`HseMonthlyRulesTest`, datos a mano)
  - `empty_month_lists_five_rows`: sin asignaciones ni entregas → 5 renglones EPP, VEHICULO, EXTINTOR, BOTIQUIN, CUERDA, todos `PENDIENTE`, `assetId == null`.
  - `assigned_assets_one_row_each`: dos extintores asignados → dos renglones EXTINTOR con su código.
  - `placeholder_slot_closed_by_delivery_of_kind`: sin asignaciones, una `ENTREGADA` de BOTIQUIN del artículo `BOT1` por "Juan P." → el renglón BOTIQUIN es `ENTREGADO`, `assetCode == "BOT1"`, y no hay otro BOTIQUIN pendiente.
  - `extraordinary_does_not_close_slot`: solo una `EXTRAORDINARIA` del vehículo → `PENDIENTE`.
  - `epp_is_per_person`: EPP entregado por otro colaborador → mi EPP `PENDIENTE`; el suyo no aparece.
  - `previous_month_not_delivered_is_closed`: `closed = true`, nada → todos `NO_ENTREGADO`; entrega con `isLate` → `ENTREGADO_RETARDO`.
- [ ] **Step 2:** `./gradlew :core:data:testDebugUnitTest --tests "*HseMonthlyRulesTest"` → falla.
- [ ] **Step 3:** Implementar modelos, reglas y consultas (solo `@Query`, sin cambiar el esquema).
- [ ] **Step 4:** `HseMonthlyTrackerTest` (Room en memoria, catálogo sembrado, demo): `tracker_uses_project_zone_period` (reloj `2027-01-01T03:00Z`, México → mes en curso `2026-12-01`); `tracker_sees_saved_submission` (tras `submit` de un BOTIQUIN asignado → `ENTREGADO`); `assigned_asset_out_of_period_ignored` (`validTo` en noviembre → no aparece en diciembre).
- [ ] **Step 5:** `./gradlew :core:data:testDebugUnitTest` → pasa. Commit `feat(hse): estado mensual de Control HSE del equipo`.

### Task 3: Motor de lista de verificación: campos extra, punto no negociable, fechas

**Files:**
- Modify: `app/src/main/kotlin/com/vindgroup/campo/hse/ChecklistForm.kt`, `.../hse/HseFormParts.kt`
- Test: `app/src/test/.../hse/ChecklistAnswersTest.kt`, `.../hse/ChecklistFormTest.kt`

**Interfaces:**
- Produces:
  - `ChecklistAnswer` agrega `quantity: String = ""`, `expiry: LocalDate? = null`, `validity: LocalDate? = null`, `serial: String = ""`, `delivery: LocalDate? = null`, `manufacture: LocalDate? = null` (los diarios no cambian).
  - `ChecklistAnswers.toEntity` llena `quantity` (coma o punto, en blanco → `null`), `expiryDate`, `validityDate`, `serialNumber` (recortado, en blanco → `null`), `deliveryDate`, `manufactureDate`, solo si la pregunta los pide (`asks*`). `isComplete` además: con `asksQuantity`, una cantidad escrita que no es número ≥ 0 → incompleta. Los campos extra son opcionales.
  - `ChecklistForm`: bajo cada pregunta, según sus banderas: `asksQuantity` "Cantidad" (teclado numérico); `asksExpiry` "Caducidad"; `asksValidity` "Vigencia"; `asksSerial` "No. de serie"; `asksDates` "Fecha de entrega" y "Fecha de fabricación". Pregunta `nonNegotiable` con `NO_OK`: nota roja "Punto no negociable: no mueva el vehículo". Por sección con preguntas de estado `OK`: botón "Marcar pendientes como Bien" que pone `OK` solo en las sin contestar.
  - `@Composable fun HseDateField(label: String, value: LocalDate?, onChange: (LocalDate?) -> Unit, modifier: Modifier = Modifier)` en `HseFormParts.kt`: muestra `dd/MM/yyyy` o "Sin fecha"; abre `DatePickerDialog` de Material3 (fechas en UTC del selector convertidas a `LocalDate` sin zona); botón "Quitar".

- [ ] **Step 1: Pruebas que fallan**
  - `ChecklistAnswersTest.extra_fields_saved_only_when_asked`: botiquín con `asksQuantity`+`asksExpiry`, cantidad `"2,5"` → `quantity == 2.5`, `expiryDate` lleno; la misma respuesta en una pregunta sin banderas → ambos `null`.
  - `ChecklistAnswersTest.bad_quantity_is_incomplete`: `"abc"` y `"-1"` → incompleta; `""` → completa.
  - `ChecklistFormTest.non_negotiable_no_ok_warns` (compose): VEH-28 en `NO_OK` → se ve "no mueva el vehículo".
  - `ChecklistFormTest.mark_section_ok_only_unanswered`: sección de 3 con una en `NA` → tras el botón, dos `OK` y la `NA` queda.
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `./gradlew :app:testDebugUnitTest` → pasa (cabecera sin cambios).
- [ ] **Step 5:** Commit `feat(hse): campos de cantidad, fechas y serie en la lista de verificación`.

### Task 4: Andamiaje de formularios mensuales

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/month/HseMonthlyContext.kt`, `.../hse/month/HseMonthlyParts.kt`, `.../hse/month/HseMonthlyFormHost.kt`
- Modify: `.../hse/HsePhotoCapture.kt` (y sus usos diarios), `.../hse/HseFormParts.kt` (`HseFormScaffold`), `.../hse/HseMissing.kt` (`hseRepoFieldItem`), `.../nav/CampoNavHost.kt`
- Test: `app/src/test/.../hse/month/HseMonthlyContextTest.kt`, `.../hse/HseMissingTest.kt` (o el que ya prueba `hseRepoFieldItem`)

**Interfaces:**
- Consumes: Tareas 1–3; `HseFiles`, `HseDao.stamp`, `HseCatalog.activeTemplate`.
- Produces:
  - `data class HseMonthlyContext(val form: HseMonthlyForm, val project: ProjectEntity, val teamId: UUID, val me: TeamMemberEntity, val members: List<TeamMemberEntity>, val period: LocalDate, val zone: ZoneId, val closed: Boolean, val template: HseTemplateEntity, val asset: HseAssetEntity?, val slot: HseMonthlySlot?, val evidence: HseEvidencePhotos?)` — `slot` es el renglón de la tarjeta para ese formato/artículo; si su estado no es `PENDIENTE` el formulario se ve en solo lectura.
  - `class HseMonthlyContextLoader @Inject constructor(db: CampoDatabase, catalog: HseCatalog, tracker: HseMonthlyTracker) { suspend fun load(form: HseMonthlyForm, projectId: UUID, teamId: UUID, period: LocalDate, assetId: UUID?): HseMonthlyContext }`
  - `fun HseMonthlyContext.baseSubmission(id: UUID, time: CaptureTime, clockSuspect: Boolean, signature: SavedSignature, comments: String?, reason: String?, assetId: UUID?): HseSubmissionEntity` — `period`, `teamId`, `assetId` (formatos de equipo), `collaboratorId = me.collaboratorId` (EPP), sin `reportId`/`reportDate`.
  - `fun defaultReason(ctx: HseMonthlyContext): String` — `"INGRESO"` si el `startDate` (del técnico en EPP; el más temprano de los integrantes activos en los de equipo) cae en el mes del periodo, si no `"RUTINARIA"`.
  - `suspend fun HseDao.resolveAsset(kind: String, code: String, vehicleId: UUID?): Pair<UUID, HseAssetEntity?>` — id `HseIds.asset(kind, code)`; segundo valor = artículo nuevo (`code` recortado, `codeNormalized`, `vehicleId`) solo si no está guardado; código vacío al normalizar → `AppError.HseDatoFalta("asset")`.
  - `HsePhotoCapture` deja de depender de `HseFormContext`: recibe `targetOf: (S) -> HsePhotoTarget?` con `data class HsePhotoTarget(val projectId: UUID, …)` que lleva exactamente lo que hoy toma de `HseFormContext` para la marca de agua y `toHsePhoto`; los diarios lo adaptan sin cambiar su conducta.
  - `HseFormScaffold` agrega `registeredText: String? = null`: si no es nulo se ve en solo lectura con ese texto y las fotos de `evidence` (igual que `existing`).
  - Composables en `HseMonthlyParts.kt`: `ReasonSelector(value: String, onChange: (String) -> Unit)` ("Ingreso" `INGRESO`, "Inspección rutinaria" `RUTINARIA`, "Inspección extraordinaria" `EXTRAORDINARIA`; con extraordinaria nota "No sustituye la revisión del mes"); `AssetCodeField(label: String, value: String, suggestions: List<String>, onChange: (String) -> Unit, locked: Boolean, missing: Boolean)` (artículo asignado → `locked`; si no, campo con chips de sugerencias de `assetsUsedByTeam`); `fun monthlyRegisteredText(slot: HseMonthlySlot, zone: ZoneId): String` ("Entregado por {byName} · {dd/MM}", "· Con retardo"; `DUPLICADA` → "Duplicado: ya lo había entregado otro integrante").
  - Rutas: `Routes.HSE_MONTH = "hse-mes/{projectId}/{teamId}"`, `Routes.HSE_MONTH_FORM = "hse-mes/{form}/{projectId}/{teamId}/{period}?assetId={assetId}"` (`period` ISO), `Routes.HSE_PPE = "hse-reemplazo/{projectId}/{teamId}"` y sus funciones `hseMonth(...)`, `hseMonthForm(form, projectId, teamId, period, assetId?)`, `hsePpe(...)`. `HseMonthlyFormHost(form, onDone)` con `when` de ramas vacías (`Unit`) que las Tareas 6–8 llenan; nadie navega aquí hasta la Tarea 5.
  - `hseRepoFieldItem` mapea `period`, `assetId`/`asset` (al campo de código), `reason`, `vehicleId`, `fuelLevel`, `odometerKm`, `ppeItems`, `ppeItems.reason`, `reasonOther` a su destino con etiqueta en español.

- [ ] **Step 1: Pruebas que fallan**
  - `HseMonthlyContextTest.epp_base_submission_is_personal`: EPP → `collaboratorId == me`, `assetId == null`, `period == 2026-12-01`, `reportId == null`.
  - `HseMonthlyContextTest.team_form_uses_assigned_asset`: BOTIQUIN con artículo asignado → `asset.code == "BOT-101"`.
  - `HseMonthlyContextTest.resolve_asset_new_vs_known`: `" bot-1 "` sin guardar → artículo nuevo con `codeNormalized == "BOT1"`; el código de demo `BOT-101` → `null` (ya existe); `" - "` → `HseDatoFalta("asset")`.
  - `HseMonthlyContextTest.default_reason_ingreso_in_start_month`: `startDate` 2026-12-10 → `INGRESO`; noviembre → `RUTINARIA`.
  - `HseMonthlyContextTest.delivered_slot_is_read_only`: tras un `submit` del botiquín → `slot.state == ENTREGADO`.
  - `hseRepoFieldItem` con `fuelLevel` y `reasonOther` → etiqueta y destino no nulos.
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar; los diarios siguen pasando con `HsePhotoTarget`.
- [ ] **Step 4:** `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): andamiaje de formularios mensuales`.

### Task 5: Pantalla "Control HSE" y entrada desde Mis proyectos

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/month/HseMonthScreen.kt`, `.../hse/month/HseMonthViewModel.kt`
- Modify: `.../projects/ProjectsScreen.kt`, `.../projects/ProjectsViewModel.kt`, `.../nav/CampoNavHost.kt`
- Test: `app/src/test/.../hse/month/HseMonthScreenTest.kt`, ajuste en `.../projects/ProjectsScreenTest.kt` (o el que pruebe `ProjectsContent`)

**Interfaces:**
- Consumes: Tarea 2 (`HseMonthlyTracker`), Tarea 4 (rutas, `monthlyRegisteredText`), `HseDao` (solicitudes de reemplazo: consulta nueva `fun observeMyRequests(collaboratorId: UUID, templateId: UUID): Flow<List<HseSubmissionEntity>>`, por `capturedAt` descendente).
- Produces:
  - `HseMonthViewModel(handle, tracker, db, catalog)` con `StateFlow<HseMonthUi?>` (`card`, `requests`).
  - Pantalla "Control HSE" (subtítulo nombre del proyecto · equipo): selector "Este mes" / "Mes anterior" con el nombre del mes ("diciembre 2026"); renglones: "Revisión de equipos (EPP) · {mi nombre}", "Vehículo · {placas}", "Extintor · {código}", "Botiquín · {código}", "Cuerda · {serie}" (sin artículo: "Vehículo", etc.) con su estado: "Pendiente"; "Entregado por …"; `StatusTag` ámbar "Con retardo"; "No entregado" (rojo); duplicado con `HSE-DUP-01` al tocar. Tocar abre `hseMonthForm` (pendiente o entregado → solo lectura); en el mes anterior, "No entregado" no abre. Bajo los tipos de equipo, enlace "Revisar otro {vehículo/extintor/botiquín/cuerda}" que abre el formato sin artículo. Al final: botón "Solicitar reemplazo de EPP" (`hsePpe`) y "Mis solicitudes" (fecha y "Pendiente" / "Aprobada" / "Rechazada").
  - En `ProjectCard`: `NeutralButton("Control HSE")` siempre; del día 1 al 6 (zona del proyecto) con faltantes, nota ámbar "Control HSE: faltan {n}" arriba del botón. `ProjectCardUi` agrega `hsePending: Int?` (nulo fuera de los días 1–6). `ProjectsScreen` recibe `onHse: (ProjectCardUi) -> Unit`.

- [ ] **Step 1: Pruebas que fallan** (compose con datos armados)
  - `month_lists_rows_and_states`: EPP pendiente y botiquín "Entregado por Juan P. · 03/12" con retardo → se ven ambos y "Con retardo".
  - `closed_month_row_does_not_open`: mes anterior con "No entregado" → tocar no navega.
  - `requests_show_status`: una solicitud `APROBADA` → "Aprobada".
  - `ProjectsScreenTest.card_shows_hse_pending_in_window`: `hsePending = 3` → "Control HSE: faltan 3"; `null` → no aparece; el botón "Control HSE" siempre.
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar e integrar.
- [ ] **Step 4:** `./gradlew :app:testDebugUnitTest` y `:app:assembleDebug` → pasan.
- [ ] **Step 5:** Commit `feat(hse): pantalla Control HSE desde Mis proyectos`.

### Task 6: Checklist de vehículo

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/month/HseVehicleScreen.kt`, `.../hse/month/HseVehicleViewModel.kt`
- Modify: `.../hse/month/HseMonthlyFormHost.kt` (rama `VEHICULO`)
- Test: `app/src/test/.../hse/month/HseVehicleViewModelTest.kt`

**Interfaces:**
- Consumes: Tareas 1, 3, 4.
- Reglas:
  - "Vehículo": chips con los vehículos del equipo (`teamVehicles`) y los artículos `VEHICULO` usados (`assetsUsedByTeam`); elegir uno llena placas, "Marca, modelo y año" (`"{brand} {model} {year}"`) y `vehicleId`; "Otro" deja escribir las placas. Placas escritas que coinciden (normalizadas) con un vehículo descargado → se enlaza su `vehicleId`. Con artículo asignado, fijo.
  - Campos: placas (obligatorio), marca/modelo/año, kilometraje (entero ≥ 0, opcional), nivel de combustible (chips `E`, `1/4`, `1/2`, `3/4`, `F`, obligatorio), motivo (`ReasonSelector`, por defecto `defaultReason`), las 51 preguntas (todas obligatorias; documentos con "Vigencia" opcional), observaciones, fotos opcionales con la etiqueta "Fotos de golpes o daños (opcional)", firma.
  - Con algún punto no negociable en `NO_OK`: aviso rojo arriba de Guardar "Hay puntos no negociables en Mal: no mueva el vehículo"; no bloquea.
  - Borrador: `submission` (`assetId`), `newAsset` de `resolveAsset("VEHICULO", placas, vehicleId)`, `vehicle = HseVehicleInspectionEntity(...)`, `answers`, `photos`.

- [ ] **Step 1: Pruebas que fallan** (Room en memoria, demo descargado)
  - `vehicle_saved_with_demo_vehicle`: elegir VND-101, 51 respuestas, combustible `1/2`, firma → entrega `VEHICULO` con `assetId == HseIds.asset("VEHICULO","VND-101")`, `vehicle.vehicleId == …f1`, 51 respuestas.
  - `typed_plates_link_vehicle`: placas `"vnd 101"` → `vehicleId == …f1`.
  - `missing_fuel_or_answer_blocks`: sin combustible → `HSE-DATO-01` y destino de combustible; 50 de 51 → `HSE-DATO-01`, sin filas.
  - `non_negotiable_warns_but_saves`: VEH-33 en `NO_OK` → aviso visible en el estado y se guarda.
- [ ] **Step 2–4:** Ejecutar → fallan; implementar; `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): checklist de vehículo`.

### Task 7: Revisión de equipos (EPP) y botiquín

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/month/HseMonthlyChecklistScreen.kt`, `.../hse/month/HseMonthlyChecklistViewModel.kt` (una pantalla para los dos)
- Modify: `.../hse/month/HseMonthlyFormHost.kt` (ramas `EPP`, `BOTIQUIN`)
- Test: `app/src/test/.../hse/month/HseMonthlyChecklistViewModelTest.kt`

**Interfaces / reglas:**
- EPP: "Revisión de equipos · {mi nombre}"; las 36 preguntas con No. de serie, fecha de entrega y de fabricación (opcionales); motivo; observaciones; fotos opcionales; firma. `collaboratorId = me`, sin artículo.
- Botiquín: código del botiquín (`AssetCodeField`, obligatorio); las 34 preguntas con cantidad y, donde aplica, caducidad; motivo; observaciones; fotos opcionales; firma. `newAsset` con `resolveAsset("BOTIQUIN", código, null)`.

- [ ] **Step 1: Pruebas que fallan**
  - `epp_saved_personal_with_serials`: 36 respuestas, EPP-02 con serie `"A123"` y fechas → entrega `EPP` con `collaboratorId == me` y esa respuesta con `serialNumber == "A123"`.
  - `botiquin_new_code_creates_asset`: código `"bot-9"` sin asignación → `hse_assets` en la bandeja antes de la entrega y `assetId == HseIds.asset("BOTIQUIN","bot-9")`.
  - `botiquin_without_code_blocks`: sin código → `HSE-DATO-01` con destino el código.
  - `epp_ingreso_default`: integrante con `startDate` en el mes → motivo `INGRESO`.
- [ ] **Step 2–4:** Ejecutar → fallan; implementar; `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): revisión de EPP y botiquín`.

### Task 8: Extintor e inspección de cuerda

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/month/HseExtinguisherScreen.kt`, `…ViewModel.kt`, `.../hse/month/HseRopeScreen.kt`, `…ViewModel.kt`
- Modify: `.../hse/month/HseMonthlyFormHost.kt` (ramas `EXTINTOR`, `CUERDA`; después ya no quedan ramas vacías)
- Test: `app/src/test/.../hse/month/HseExtinguisherViewModelTest.kt`, `.../hse/month/HseRopeViewModelTest.kt`

**Interfaces / reglas:**
- Extintor: código (obligatorio, `AssetCodeField`; también va en `extinguisherCode`), área, capacidad, agente, servicio actual y próximo, prueba hidrostática última y próxima (`HseDateField`), las 8 casillas, anomalías, acciones correctivas, fotos opcionales, firma. El formato del extintor no trae motivo (§5.2): sin `ReasonSelector` y `reason = null`. `extinguisher = HseExtinguisherInspectionEntity(...)`.
- Cuerda: modelo, No. de serie (obligatorio; es el código del artículo y `serialNumber`), fabricante, año de fabricación (entero 1950–año actual), fecha de compra, primer uso, próxima revisión, las 6 preguntas (`B`/`V`/`R`/`D`/`NA`), veredicto **Apto / No apto** (obligatorio, `verdict`), motivo, observaciones, fotos opcionales, firma. `rope = HseRopeInspectionEntity(...)`. La sugerencia al Técnico de verticales III queda fuera (el campo del colega no está en la app).

- [ ] **Step 1: Pruebas que fallan**
  - `extinguisher_saved_with_dates`: código `EXT-101` (demo), 8 casillas, próximo servicio → entrega con `extinguisher.nextService` y 8 respuestas, `assetId` del demo, sin `newAsset`.
  - `rope_requires_verdict`: 6 respuestas sin veredicto → `HSE-DATO-01` con destino veredicto; con `NO_APTO` → `verdict == "NO_APTO"`, `rope.serialNumber == "CUE-101"`.
  - `rope_year_out_of_range_blocks`: año `1890` → `HSE-DATO-01`.
- [ ] **Step 2–4:** Ejecutar → fallan; implementar; `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): extintor e inspección de cuerda`.

### Task 9: Reemplazo de EPP

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/month/HsePpeScreen.kt`, `.../hse/month/HsePpeViewModel.kt`
- Modify: `.../nav/CampoNavHost.kt` (`Routes.HSE_PPE`)
- Test: `app/src/test/.../hse/month/HsePpeViewModelTest.kt`

**Interfaces / reglas** (formato oficial "Reemplazo EPP.docx", sin código; el PDF `GS-F01-PLN-SST-02 Reemplazo de equipos` no es el vigente, confirmado por el usuario el 2026-12-18):
- Encabezado de solo lectura: solicitante (`me.name`), puesto (`me.position`), proyecto, fecha de solicitud (hoy en la zona del proyecto). La empresa del trabajador no se captura: el portal la toma del colaborador (la base no tiene columna; decisión del diseñador).
- Equipos (uno o varios): equipo (texto con sugerencias de las 36 etiquetas del EPP), talla (opcional), motivo de baja (chips "Desgaste por uso" `DESGASTE`, "Daño accidental" `DANO_ACCIDENTAL`, "Pérdida" `PERDIDA`, "Defecto de fábrica" `DEFECTO_FABRICA`, "Fin de vida útil" `FIN_VIDA_UTIL`, "Cambio de talla" `CAMBIO_TALLA`, "Otro" `OTRO` con texto obligatorio); "Agregar otro equipo" y quitar.
- Evidencia fotográfica obligatoria; firma del solicitante obligatoria; observaciones opcionales.
- Borrador: `submission` con `teamId`, `collaboratorId = me`, sin periodo ni motivo; `ppeItems`; `photos`. `submit` lo deja `PENDIENTE`. Al guardar vuelve a Control HSE, donde aparece en "Mis solicitudes".

- [ ] **Step 1: Pruebas que fallan**
  - `request_saved_pending_with_items`: dos equipos (uno "Otro: rasgado") + foto + firma → entrega `REEMPLAZO_EPP` `PENDIENTE` con 2 `ppeItems`.
  - `request_without_photo_shows_foto_falta`: sin foto → `HSE-FOTO-01`.
  - `other_reason_needs_text`: "Otro" sin texto → `HSE-DATO-01` con destino ese renglón, sin filas.
  - `no_items_blocks`: sin equipos → `HSE-DATO-01`.
- [ ] **Step 2–4:** Ejecutar → fallan; implementar; `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): solicitud de reemplazo de EPP`.

### Task 10: Recordatorio mensual (días 1–6, 8:00)

**Files:**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/alerts/HseMonthlyReminder.kt`
- Modify: `.../alerts/OvertimeNotifier.kt` (`postHseMonthly`), `app/.../NotificationSetup.kt` (canal), `.../di/AlertsModule.kt`, `app/.../projects/ProjectsViewModel.kt` (asegurar la programación al abrir)
- Test: `core/data/src/test/.../alerts/HseMonthlyReminderTest.kt`

**Interfaces:**
- Produces:
  - `object HseMonthlyReminderSchedule { fun nextRun(now: Instant, zone: ZoneId): Instant /* las 8:00 locales siguientes (estrictamente después de now) en un día 1–6 */; fun inWindow(now: Instant, zone: ZoneId): Boolean /* día local 1–6 y hora ≥ 8:00 */; fun title(): String = "Control HSE pendiente"; fun text(pending: Int): String = "Le faltan $pending formatos de Control HSE. Después del día 6 quedan con retardo." }`
  - `interface HseMonthlyReminderScheduler { fun ensure(at: Instant); companion object { val None } }` y `WorkManagerHseMonthlyReminderScheduler(context, clock)`: trabajo único `hse-monthly` (`REPLACE`, `setInitialDelay`).
  - `class HseMonthlyReminderAlert @Inject constructor(db, tracker: HseMonthlyTracker, notifier: OvertimeNotifier, scheduler: HseMonthlyReminderScheduler, clock: Clock) { suspend fun run(); suspend fun reschedule() }` — `run`: por cada asignación mía activa (`isMe && isActive`) cuyo proyecto esté `inWindow`, suma `pendingNow`; con total > 0 publica; siempre termina con `reschedule()` (el menor `nextRun` entre las zonas de mis proyectos).
  - `HseMonthlyReminderWorker` con el mismo patrón de `HseReminderWorker` (`@EntryPoint`, `Result.retry()` al fallar).
  - `OvertimeNotifier.postHseMonthly(title, text)`: id `1601`, canal nuevo `hse` "Control HSE" (`IMPORTANCE_DEFAULT`, creado en `NotificationSetup`), abre la app en *Mis proyectos*.
  - `ProjectsViewModel` llama `HseMonthlyReminderAlert.reschedule()` al iniciar.

- [ ] **Step 1: Pruebas que fallan**
  - `next_run_uses_project_zone`: `2026-12-03T16:00Z` México (10:00 local) → `2026-12-04T14:00Z`; `2026-12-01T13:00Z` (07:00 local) → `2026-12-01T14:00Z`; `2026-12-06T16:00Z` → `2027-01-01T14:00Z`; `2026-12-15T16:00Z` → `2027-01-01T14:00Z`.
  - `no_notice_after_day_six`: `2026-12-07T01:30Z` → `inWindow == true` (día 6 local, 19:30); `2026-12-07T15:00Z` → `false`.
  - `alert_posts_only_with_pending` (fakes): faltan 2 en el día 3 → publica `text(2)`; faltan 0 → no publica; en ambos casos `ensure` se llama con `nextRun`.
- [ ] **Step 2–4:** Ejecutar → fallan; implementar; `./gradlew :core:data:testDebugUnitTest`, `:app:testDebugUnitTest` y `:app:assembleDebug` → pasan.
- [ ] **Step 5:** Commit `feat(hse): recordatorio mensual de Control HSE`.

### Task 11: Prueba en el Xiaomi con datos ficticios

**Files:** ninguno de código (un defecto se corrige en la tarea dueña con su prueba).

- [ ] **Step 1:** `./gradlew :app:assembleDebug`; respaldar la base del teléfono (`run-as com.vindgroup.campo tar -cf - databases files/datastore` a la carpeta temporal); `adb -s PB7DVONJB6EQHANZ install -r …/app-debug.apk`. "Actualizar" en *Mis proyectos* para bajar el catálogo de vehículos (migración 6→7 sobre los datos de la parte 2).
- [ ] **Step 2:** En el teléfono (el usuario desbloquea; no escribir su PIN): *Mis proyectos* muestra "Control HSE"; abrir; registrar EPP (con una serie), vehículo VND-101 (un punto no negociable en Mal), botiquín BOT-101, extintor EXT-101, cuerda CUE-101 con veredicto; ver "Entregado por …" en cada renglón; revisar otro botiquín con código nuevo; mes anterior en "No entregado"; solicitar un reemplazo con foto y verlo "Pendiente".
- [ ] **Step 3:** Copiar la base y comprobar con `python -I` (sqlite3): 6 entregas mensuales `ENTREGADA` + 1 `PENDIENTE`, sus detalles, artículo nuevo en `hse_assets`, bandeja sin errores.
- [ ] **Step 4:** Anotar lo visto en el registro de ejecución; sin commit si no hubo cambios.

## Fuera de este plan

Sugerir la cuerda al Técnico de verticales III (campo del colega), edad desde `collaborators.birth_date`, gateway real de Supabase, inspección extraordinaria después de haber entregado la del mes, editar o desactivar artículos (portal), mostrar y reenviar entregas rechazadas (42501), verificación de reemplazos (portal).
