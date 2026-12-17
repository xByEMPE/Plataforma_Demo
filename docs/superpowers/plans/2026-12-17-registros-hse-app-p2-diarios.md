# Registros HSE en la app, parte 2 (diarios en la jornada) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el equipo registre en la app, desde la jornada, los seis diarios HSE (signos vitales, plática RS, PT, JSA/AST, y por torre cabecera y LOTO), con firma y fotos, sin que nunca bloqueen el avance, y que la app recuerde a las 16:00 lo que falta.

**Architecture:** En `core/data` un rastreador puro (`HseDailyRules`) y su flujo (`HseDailyTracker`) dicen qué diarios faltan para el equipo hoy, a partir de las entregas locales y descargadas. En `:app` (paquete nuevo `com.vindgroup.campo.hse`) cuatro pantallas de formulario arman un `HseDraft` y llaman a `HseRepository.submit` (parte 1). Una tarjeta "Antes de trabajar" en la jornada y en "Apoyo al reparador" abre los formularios. Un recordatorio único por reporte (WorkManager) avisa a las 16:00, hora del parque.

**Tech Stack:** Kotlin 2.4, Compose, Hilt, Room 2.8.5, WorkManager 2.11.2, CameraX (`:core:camera`), JUnit4 + Robolectric (pruebas de pantalla con `createComposeRule`). Repo: `C:\Users\airsc\Documents\vind-campo-android`.

**Spec:** `C:\Users\airsc\Documents\AVANCES\docs\superpowers\specs\2026-12-16-registros-hse-design.md` (§5.1 diarios, §5.4 firmas y fotos, §5.5 duplicados, §5.6 privacidad, §7 app). Parte 1: `docs/superpowers/plans/2026-12-17-registros-hse-app-p1-datos.md` (rama `feat/hse-datos`, head `0aa4d37`).

**Partes:** esta es la 2 de 3. La parte 3 (Control HSE mensual, Reemplazo de EPP, recordatorios días 1–6, catálogo de vehículos) reutiliza el motor de lista de verificación y el andamiaje de formularios de esta parte.

## Global Constraints

- Trabajar en el worktree `vind-campo-android/.worktrees/hse-datos`, rama `feat/hse-datos` (sigue sobre la parte 1). Sin push ni merge sin el sí del usuario.
- Commits por ruta, terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca `.env` ni secretos.
- Pruebas con datos ficticios: modo demo (`FakeCatalogGateway`, `DemoSeed`, `DemoPalasSeed`, `DemoHseSeed`); sin servidor real. Pruebas en dispositivo solo en el Xiaomi `PB7DVONJB6EQHANZ` (`adb -s PB7DVONJB6EQHANZ`), instalando encima con `install -r` (nunca desinstalar ni borrar datos).
- Los diarios **nunca bloquean**: ninguna pantalla de la jornada, firma de cierre ni salida de parque depende de ellos.
- Se registran **por equipo y por día**; cualquier integrante (Principal o Ayudante) puede hacerlo. Por torre: cabecera y LOTO, una entrega por torre y día aunque la torre se visite dos veces.
- Fecha del registro: `reportDate` del reporte local del equipo; sin reporte local, la fecha de hoy en `ProjectEntity.timeZone`. Nunca la zona del teléfono.
- Hora de captura: `CaptureClock.now()` al pulsar Guardar; `clockSuspect` con `ClockGuard.isSuspect(previa, actual)` contra la última captura HSE local.
- Firma de quien registra: obligatoria para guardar (error existente `FIRMA-VACIA-01`). Firmas por renglón (signos vitales, asistentes): opcionales; un renglón sin firma se guarda y se muestra "Sin firma".
- Privacidad (§5.6): una vez guardados, los signos vitales no se muestran a nadie en el teléfono. Toda vista "ya registrado" muestra solo quién, a qué hora, retardo y estado, nunca los datos del formulario.
- Textos en español, de usted, como el resto de la app. Tamaños y colores solo de `Campo` (`core/ui/theme/Tokens.kt`) y componentes de `core/ui/Components.kt`; `heightIn(min=…)`, nunca `height` fijo en textos.
- Errores nuevos con el esquema ÁREA-TEMA-NN y sus 3 cadenas (`_title`, `_cause`, `_fix`) en `app/src/main/res/values/errors.xml`, y agregados a la lista de `ErrorStringsTest`.
- Fotos: el flujo de la app (`CaptureWithPreview`, marca de agua, hash); archivos en `filesDir/photos/`. Firmas HSE en `filesDir/signatures/hse/<uuid>.png`. Nada se borra.
- Retardo diario: lo calcula `HseRepository.submit` (después de las 20:00 del `reportDate`, zona del proyecto, estricto); las pantallas solo lo muestran.

## Review Focus

1. Signos vitales ya guardados: abrir el formulario otra vez (el mismo técnico u otro) muestra solo "Registrado por … · hora", ningún valor ni nombre con su presión — prueba `vitals_saved_shows_no_values` (Tarea 5).
2. El equipo ya entregó un formato (otro teléfono, descargado) y alguien lo abre: solo lectura "Registrado por Juan", sin botón Guardar; si el mío quedó `DUPLICADA` tras descargar, la tarjeta dice "Duplicado: ya lo había entregado …" — pruebas `registered_form_is_read_only` (Tarea 3) y `duplicate_shows_dup_notice` (Tarea 1).
3. PT semanal capturado el lunes con vencimiento el miércoles: martes y miércoles aparecen "Cubierto por PT semanal hasta 19/12"; jueves vuelve a pedirse; un PT diario capturado el martes manda desde el martes (el miércoles se pide de nuevo) — prueba `pt_weekly_coverage_latest_wins` (Tarea 1).
4. Día cerrado (firmado o incompleto): la tarjeta queda en solo lectura y lo que falte dice "No registrado"; el recordatorio de las 16:00 no se envía — pruebas `closed_day_marks_not_registered` (Tarea 1) y `reminder_skips_closed_day` (Tarea 8).
5. La misma torre con dos *Llegada a torre* en el día pide una sola cabecera y un solo LOTO; torres en orden de primera llegada — prueba `tower_visited_twice_asks_once` (Tarea 1).

---

### Task 1: Estado diario HSE del equipo

**Files:**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/hse/HseDaily.kt` (modelos + `HseDailyRules`)
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/hse/HseDailyTracker.kt`
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/HseDao.kt`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/hse/HseDailyRulesTest.kt`, `.../hse/HseDailyTrackerTest.kt`

**Interfaces:**
- Consumes: `HseDao.observeTeamDaily(teamId, reportDate)`, `HseCatalog.ensureSeeded()`, `ReferenceDao.project(id)`, `TurbineEntity`, `MilestoneEntity` (`milestone == Milestone.LLEGADA_TORRE`, `turbineId: String?` = `UUID.toString()`), `DailyReportEntity` (`status: LocalStatus`).
- Produces:
  - `enum class HseDailyForm(val code: String, val perTower: Boolean)`: `SIGNOS_VITALES("SIGNOS_VITALES", false)`, `PLATICA("PLATICA", false)`, `PT("PT", false)`, `JSA_AST("JSA_AST", false)`, `CABECERA("CABECERA", true)`, `LOTO("LOTO", true)` — en ese orden (es el orden de la tarjeta).
  - `enum class HseItemState { PENDIENTE, REGISTRADO, CUBIERTO_PT_SEMANAL, DUPLICADA, NO_REGISTRADO }`
  - `data class HseDailyItem(val form: HseDailyForm, val turbineId: UUID? = null, val turbineName: String? = null, val state: HseItemState, val byName: String? = null, val at: Instant? = null, val late: Boolean = false, val coveredUntil: LocalDate? = null, val submissionId: UUID? = null)`
  - `data class HseDayCard(val projectId: UUID, val teamId: UUID, val reportId: UUID?, val reportDate: LocalDate, val zone: ZoneId, val closed: Boolean, val items: List<HseDailyItem>) { val pending: Int /* PENDIENTE + NO_REGISTRADO */ }`
  - `object HseDailyRules { fun items(date: LocalDate, towers: List<Pair<UUID, String>>, today: List<HseSubmissionEntity>, ptBefore: List<HseSubmissionEntity>, codeOf: Map<UUID, String>, closed: Boolean): List<HseDailyItem> }`
  - `class HseDailyTracker @Inject constructor(db: CampoDatabase, catalog: HseCatalog, clock: Clock) { fun observe(projectId: UUID, teamId: UUID): Flow<HseDayCard> }`
  - `HseDao`: `fun observeTeamReport(teamId: UUID, date: LocalDate): Flow<DailyReportEntity?>` (el más reciente por `openedAt`), `fun observeArrivals(reportId: UUID): Flow<List<MilestoneEntity>>` (`LLEGADA_TORRE`, por `seq`), `fun observeTeamPtBefore(teamId: UUID, date: LocalDate): Flow<List<HseSubmissionEntity>>` (entregas no anuladas de la plantilla `PT` con `reportDate < date` y `reportDate >= date − 6`), `suspend fun latestLocalCapture(): HseSubmissionEntity?` (`origin = 'LOCAL'`, mayor `capturedAt`).

Reglas de `items` (`codeOf`: id de plantilla → código):
- Un renglón por formulario no-por-torre y, por cada torre de `towers` (ya sin repetidos, en orden de primera llegada), uno de `CABECERA` y otro de `LOTO`.
- Entre las entregas de `today` de ese código (y de esa torre si es por torre), no anuladas: si hay `ENTREGADA` → `REGISTRADO` con `byName = signerName`, `at = capturedAt`, `late = isLate`, `submissionId`; si solo hay `DUPLICADA` → `DUPLICADA` (mismos datos de la mía).
- PT sin entrega hoy: se toma la de `ptBefore` con mayor `reportDate` (empate: mayor `capturedAt`), solo `ENTREGADA`; si es `SEMANAL` y `validUntil >= date` → `CUBIERTO_PT_SEMANAL` con `coveredUntil = validUntil`; si no → pendiente.
- Pendiente: `NO_REGISTRADO` si `closed`, si no `PENDIENTE`.

`observe`: fecha = `reportDate` del reporte del equipo de hoy (zona del proyecto) o la fecha de hoy si no hay; `closed = status in (FIRMADO_PENDIENTE, CERRADO, INCOMPLETO)` (`FIRMADO_PENDIENTE` cuenta como cerrado: ya se firmó el cierre); torres de las llegadas del reporte con nombre de `TurbineEntity` (nombre "Torre" si no se encuentra). Llama `catalog.ensureSeeded()` una vez antes de leer plantillas.

- [ ] **Step 1: Pruebas que fallan** (`HseDailyRulesTest`, datos armados a mano)
  - `empty_day_lists_four_team_forms`: sin torres ni entregas → 4 renglones en el orden SIGNOS_VITALES, PLATICA, PT, JSA_AST, todos `PENDIENTE`.
  - `tower_visited_twice_asks_once`: torres `[(T1,"WTG-01"),(T2,"WTG-02")]` → 8 renglones; los últimos cuatro son CABECERA T1, LOTO T1, CABECERA T2, LOTO T2. (El rastreador quita repetidos: ver prueba del tracker.)
  - `registered_shows_signer_time_and_late`: una `ENTREGADA` de PLATICA con `signerName="Juan P."`, `isLate=true` → `REGISTRADO`, `byName == "Juan P."`, `late == true`.
  - `duplicate_shows_dup_notice`: solo una mía `DUPLICADA` de JSA_AST → `DUPLICADA`; si además hay una `ENTREGADA` de otro → `REGISTRADO` con el nombre del otro.
  - `pt_weekly_coverage_latest_wins`: fecha 2026-12-15; PT SEMANAL del 14 con `validUntil` 16 → `CUBIERTO_PT_SEMANAL`, `coveredUntil == 2026-12-16`; con fecha 17 → `PENDIENTE`; con un PT DIARIO del 15 en `ptBefore` y fecha 16 → `PENDIENTE`.
  - `closed_day_marks_not_registered`: `closed = true`, nada entregado → todos `NO_REGISTRADO`, `pending == 4`.
  - `cabecera_not_applicable_counts_as_registered`: CABECERA `ENTREGADA` con `notApplicable = true` para T1 → `REGISTRADO`.
- [ ] **Step 2:** `./gradlew :core:data:testDebugUnitTest --tests "com.vindgroup.campo.data.hse.HseDailyRulesTest"` → falla (no compila).
- [ ] **Step 3:** Implementar `HseDaily.kt` y las consultas de `HseDao` (SQL a mano, sin cambiar el esquema v6: solo `@Query`).
- [ ] **Step 4:** Prueba del rastreador (`HseDailyTrackerTest`, Room en memoria, `HseCatalog` sembrado): `tracker_dedupes_towers_in_arrival_order` (reporte con llegadas T2, T1, T2 → torres T2, T1); `tracker_uses_project_zone_date` (reloj `2026-12-16T03:00Z`, proyecto `America/Mexico_City`, sin reporte → `reportDate == 2026-12-15`); `tracker_sees_saved_submission` (después de `HseRepository.submit` de una JSA → el renglón pasa a `REGISTRADO`).
- [ ] **Step 5:** `./gradlew :core:data:testDebugUnitTest` → todo pasa.
- [ ] **Step 6:** Commit `feat(hse): estado diario HSE del equipo`.

### Task 2: Andamiaje de formularios HSE (contexto, firma, fotos, sello de hora)

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseFormContext.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseFiles.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseFormParts.kt` (composables compartidos)
- Test: `app/src/test/kotlin/com/vindgroup/campo/hse/HseFormContextTest.kt`, `.../hse/HseFilesTest.kt`

**Interfaces:**
- Consumes: Tarea 1 (`HseDailyForm`, `HseDailyItem`, `HseDailyTracker`, `HseDao.latestLocalCapture`), `SessionStore.awaitLoaded()`, `ReferenceDao.project/team/projectMembers`, `renderSignaturePng` y `sha256Hex` (`app/.../sign/SignatureViewModel.kt`, `internal`), `ProcessedPhoto`, `CaptureTime`, `CaptureClock`, `ClockGuard`.
- Produces:
  - `data class HseFormContext(val form: HseDailyForm, val project: ProjectEntity, val teamId: UUID, val me: TeamMemberEntity, val members: List<TeamMemberEntity> /* activos del equipo */, val reportId: UUID?, val reportDate: LocalDate, val turbineId: UUID?, val turbineName: String?, val template: HseTemplateEntity, val existing: HseDailyItem?)`
  - `class HseFormContextLoader @Inject constructor(db: CampoDatabase, sessions: SessionStore, catalog: HseCatalog, tracker: HseDailyTracker) { suspend fun load(form: HseDailyForm, projectId: UUID, teamId: UUID, turbineId: UUID?): HseFormContext }` — `me` = integrante con `collaboratorId` de la sesión (si no está en el equipo: primer integrante activo); `existing` = el renglón de la tarjeta para ese formulario/torre si su estado es `REGISTRADO` o `CUBIERTO_PT_SEMANAL`, si no `null`.
  - `fun HseFormContext.baseSubmission(id: UUID, time: CaptureTime, clockSuspect: Boolean, signature: SavedSignature, comments: String?): HseSubmissionEntity` — `templateId`, `projectId`, `teamId`, `reportId`, `reportDate`, `turbineId` (solo si `form.perTower`), `submittedBy = me.collaboratorId`, `signerName = me.name`, `signatureLocalPath`, `signatureSha256`, hora de `time`, `status = "ENTREGADA"` (submit lo recalcula).
  - `data class SavedSignature(val path: String, val sha256: String)`; `class HseFiles @Inject constructor(@ApplicationContext context: Context) { fun saveSignature(id: UUID, strokes: List<List<Offset>>, pad: Size?): SavedSignature? /* null si no hay trazos */ }`
  - `fun ProcessedPhoto.toHsePhoto(submissionId: UUID, projectId: UUID, position: Int, time: CaptureTime, comment: String?): HseSubmissionPhotoEntity` — `id = UUID.randomUUID()`, `photoId = UUID.nameUUIDFromBytes(sha256.toByteArray())` (como la jornada).
  - `suspend fun HseDao.stamp(clock: CaptureClock): Pair<CaptureTime, Boolean>` — hora actual y sospecha contra `latestLocalCapture()` (sin previa → `false`).
  - Composables: `HseFormScaffold(title: String, subtitle: String, existing: HseDailyItem?, error: String?, saving: Boolean, onDismissError: () -> Unit, onSave: () -> Unit, onBack: () -> Unit, content: @Composable ColumnScope.() -> Unit)` (con `existing != null` muestra solo `HseRegisteredNote(existing)` y no muestra Guardar ni `content`); `HseRegisteredNote(item: HseDailyItem)` ("Registrado por {byName} · {HH:mm}", "Con retardo" si `late`, "Cubierto por PT semanal hasta {dd/MM}"); `SignatureField(label: String, strokes: List<List<Offset>>, onChanged: (List<List<Offset>>) -> Unit, onPadSize: (Size) -> Unit)` (con botón "Borrar"); `PhotoStrip(photos: List<HsePhotoUi>, onAdd: () -> Unit, onRemove: (Int) -> Unit)` con `data class HsePhotoUi(val thumbPath: String)`.
  - Errores en el ViewModel: `codeOf(e)` igual que la jornada (`AppError.code`, si no `"GEN-00"`).

- [ ] **Step 1: Pruebas que fallan**
  - `HseFilesTest.signature_saved_with_sha`: trazos de dos puntos → archivo `signatures/hse/<id>.png` existe y `sha256` = `sha256Hex` de sus bytes; sin trazos → `null`.
  - `HseFilesTest.photo_row_uses_sha_photo_id`: `toHsePhoto` → `photoId == UUID.nameUUIDFromBytes(sha.toByteArray())`, `localPath`/`thumbPath` absolutos, hora de `time`.
  - `HseFormContextTest.context_from_session_and_local_report` (`DayFixture` + reporte abierto): `me` es el de la sesión, `reportId`/`reportDate` del reporte, `existing == null`.
  - `HseFormContextTest.per_tower_base_submission_has_turbine`: CABECERA con torre → `baseSubmission(...).turbineId == torre`; PLATICA → `turbineId == null`, `reportDate` igual.
  - `HseFormContextTest.existing_when_team_registered`: después de un `submit` de JSA_AST → `load(JSA_AST, …).existing?.state == REGISTRADO`.
- [ ] **Step 2:** `./gradlew :app:testDebugUnitTest --tests "com.vindgroup.campo.hse.*"` → falla.
- [ ] **Step 3:** Implementar. `HseFormScaffold` sigue la convención de pantallas (`CampoTopBar`, scroll, `Campo.ScreenPadding`, `PrimaryBigButton("Guardar")` al final, `ErrorSheet` con el código).
- [ ] **Step 4:** Pasan las pruebas; `./gradlew :app:testDebugUnitTest` completo pasa.
- [ ] **Step 5:** Commit `feat(hse): andamiaje de formularios HSE`.

### Task 3: Evidencias con foto (PT, JSA/AST, LOTO) y ruta de formularios

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseEvidenceScreen.kt`, `.../hse/HseEvidenceViewModel.kt`
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseFormHost.kt`
- Modify: `app/src/main/kotlin/com/vindgroup/campo/nav/CampoNavHost.kt`
- Test: `app/src/test/kotlin/com/vindgroup/campo/hse/HseEvidenceViewModelTest.kt`, `.../hse/HseEvidenceScreenTest.kt`

**Interfaces:**
- Consumes: Tarea 2 completa; `HseRepository.submit(draft): Result<UUID>`; `CaptureWithPreview`, `rememberCaptureScreen()`; `HseRules.ptValidUntil` (vía submit).
- Produces:
  - Ruta `Routes.HSE_FORM = "hse/{form}/{projectId}/{teamId}?turbineId={turbineId}"` y `fun Routes.hseForm(form: HseDailyForm, projectId: Any, teamId: Any, turbineId: Any? = null)`; `composable(Routes.HSE_FORM)` llama `HseFormHost(form, onDone = { nav.popBackStack() })`.
  - `@Composable fun HseFormHost(form: HseDailyForm, onDone: () -> Unit)` con `when (form)`: `PT, JSA_AST, LOTO -> HseEvidenceScreen(onDone)`; `CABECERA, SIGNOS_VITALES, PLATICA -> Unit` (las Tareas 4–6 reemplazan su rama; nadie navega aquí hasta la Tarea 7).
  - `HseEvidenceViewModel(handle: SavedStateHandle, loader, repo: HseRepository, files: HseFiles, db, captureClock: CaptureClock)`: estado `HseEvidenceUi(context, photos, comments, coverage: String /* "DIARIO" | "SEMANAL" */, validUntil: LocalDate?, notApplicable: Boolean, strokes, saving, error, done)`; acciones `onPhoto(p, t, comment)`, `onRemovePhoto(i)`, `onCoverage(c)`, `onValidUntil(d)`, `onNotApplicable(b)`, `onSignature(strokes)`, `onSave()`.
- Reglas de pantalla:
  - PT: selector "Diario / Semanal" (por defecto Diario). Semanal muestra "Vence el" con opciones del día del registro +1 … +6 (por defecto +6); se envía `coverage` y `validUntil`.
  - LOTO: casilla "No aplica en esta torre"; marcada oculta las fotos y envía `notApplicable = true` sin fotos. Título "LOTO · {torre}".
  - Fotos: varias; sin fotos y sin "No aplica" → `submit` devuelve `HSE-FOTO-01` y se muestra.
  - Observaciones opcionales → `comments`.
  - Guardar: firma → `HseFiles.saveSignature` (sin trazos → error `FIRMA-VACIA-01`, sin llamar a submit); `stamp`; `baseSubmission`; `submit`. Éxito → `done = true` y la pantalla llama `onDone`.

- [ ] **Step 1: Pruebas que fallan** (`HseEvidenceViewModelTest`, Room en memoria, `DayFixture`, cámara falsa con `processed()`)
  - `jsa_saved_with_photo_and_signature`: una foto + firma → existe la entrega `JSA_AST` con 1 foto, `signatureLocalPath` no nulo, y la bandeja tiene `hse_submissions` y `hse_submission_photos`.
  - `save_without_signature_shows_firma_vacia`: sin trazos → `error == "FIRMA-VACIA-01"`, sin filas.
  - `pt_weekly_default_plus_six`: Semanal sin tocar la fecha → guardada con `coverage == "SEMANAL"` y `validUntil == reportDate + 6`.
  - `loto_not_applicable_without_photo`: LOTO con torre y "No aplica" → guardada con `notApplicable = true`, `turbineId` de la torre, 0 fotos.
  - `pt_without_photo_shows_foto_falta`: PT sin fotos → `error == "HSE-FOTO-01"`.
  - `registered_form_is_read_only` (`HseEvidenceScreenTest`, compose): con una JSA ya entregada por "Juan P." → se ve "Registrado por Juan P." y no existe el botón "Guardar".
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar pantalla, ViewModel, `HseFormHost` y ruta.
- [ ] **Step 4:** `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): PT, JSA/AST y LOTO con foto`.

### Task 4: Motor de lista de verificación y cabecera

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/ChecklistForm.kt` (motor, reutilizable en la parte 3)
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseAnchorScreen.kt`, `.../hse/HseAnchorViewModel.kt`
- Modify: `app/src/main/kotlin/com/vindgroup/campo/hse/HseFormHost.kt` (rama `CABECERA`)
- Test: `app/src/test/kotlin/com/vindgroup/campo/hse/ChecklistAnswersTest.kt`, `.../hse/HseAnchorViewModelTest.kt`, `.../hse/ChecklistFormTest.kt`

**Interfaces:**
- Consumes: Tareas 2–3; `HseDao.items(templateId)`; `HseChecklistItemEntity.options` (texto JSON de un arreglo).
- Produces:
  - `data class ChecklistAnswer(val state: String? = null, val choice: List<String> = emptyList(), val text: String? = null)`
  - `object ChecklistAnswers { fun statesFor(kind: String): List<String>; fun isComplete(item: HseChecklistItemEntity, a: ChecklistAnswer?): Boolean; fun toEntity(submissionId: UUID, item: HseChecklistItemEntity, a: ChecklistAnswer): HseChecklistAnswerEntity }` — estados: `OK_NOK` → `OK, NO_OK`; `OK_NOK_NA` → `OK, NO_OK, NA`; `BVRD_NA` → `B, V, R, D, NA`; otros → ninguno. Completo: con estados → `state` elegido; `CHOICE` → exactamente una opción; `MULTI` y `TEXT` → siempre (opcionales). `toEntity` guarda `choice` como texto JSON del arreglo (`null` si vacío) y `text` en `textValue`.
  - `@Composable fun ChecklistForm(items: List<HseChecklistItemEntity>, answers: Map<UUID, ChecklistAnswer>, onAnswer: (UUID, ChecklistAnswer) -> Unit, showMissing: Boolean)` — agrupa por `section`; etiquetas de estado: `OK` "Bien", `NO_OK` "Mal", `NA` "No aplica", `B` "Bueno", `V` "Vencido", `R` "Regular", `D` "Dañado"; con `showMissing` marca en rojo las incompletas.
  - `HseAnchorViewModel` y pantalla "Cabecera · {torre}": casilla "No se instaló cabecera en esta torre"; si no está marcada: cliente, proyecto y actividad (por defecto el nombre del proyecto), altura del aerogenerador (m), técnico vertical (lista de integrantes del equipo), cuerda y mosquetón (modelo, serie, año), las 15 preguntas con `ChecklistForm`, veredicto **Apto / No apto** (obligatorio), fotos opcionales, firma.
  - Guardado: `notApplicable = true` → sin respuestas, sin `anchor`, sin veredicto; si no, falta una respuesta obligatoria o el veredicto → `showMissing = true` y error `HSE-DATO-01` sin llamar a submit; si todo está → `HseDraft(submission + verdict, answers, anchor = HseAnchorInstallationEntity(...), photos)`.

- [ ] **Step 1: Pruebas que fallan**
  - `ChecklistAnswersTest.states_by_kind` y `complete_rules` (CHOICE sin opción → incompleta; MULTI vacía → completa) y `choice_saved_as_json_array` (`["Acero"]`).
  - `HseAnchorViewModelTest.not_installed_saves_without_answers`: "No se instaló" + firma → entrega `CABECERA` con `notApplicable = true`, 0 respuestas, `turbineId` de la torre.
  - `HseAnchorViewModelTest.missing_answer_blocks_with_dato_falta`: 14 de 15 contestadas → `error == "HSE-DATO-01"`, sin filas.
  - `HseAnchorViewModelTest.full_cabecera_saved`: las 15 contestadas (CAB-07 con dos opciones), veredicto `APTO`, técnico vertical del equipo → 15 respuestas guardadas, `anchor.verticalTechnicianId` correcto, `verdict == "APTO"`.
  - `ChecklistFormTest.choice_click_updates_answer` (compose): tocar "Acero" en CAB-09 llama `onAnswer` con `choice == ["Acero"]`.
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): motor de lista de verificación y cabecera`.

### Task 5: Signos vitales con firma por persona

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseVitalsScreen.kt`, `.../hse/HseVitalsViewModel.kt`
- Modify: `app/src/main/kotlin/com/vindgroup/campo/hse/HseFormHost.kt` (rama `SIGNOS_VITALES`)
- Test: `app/src/test/kotlin/com/vindgroup/campo/hse/HseVitalsViewModelTest.kt`, `.../hse/HseVitalsScreenTest.kt`

**Interfaces:**
- Consumes: Tareas 2–3; `crew(reportId): List<CrewEntity>` (DAO de reportes en `core/data/.../db/Daos.kt`); `HseRules.vitalOutOfRange`, `HseRules.vitalImpossible`.
- Produces: `data class VitalRowUi(val key: UUID, val collaboratorId: UUID?, val name: String, val company: String, val age: String, val systolic: String, val diastolic: String, val heartRate: String, val temperature: String, val spo2: String, val strokes: List<List<Offset>>, val outOfRange: Boolean)`; ViewModel con `onField(key, field, value)`, `onRowSignature(key, strokes)`, `onRemoveRow(key)` ("No se presentó"), `onAddPerson(name, company)`, `onSignature(strokes)`, `onSave()`.
- Reglas:
  - Renglones iniciales: la cuadrilla del reporte (`crew(reportId)`); sin reporte, los integrantes activos del equipo. Externos: nombre y empresa, `collaboratorId = null`.
  - Edad, presión sistólica/diastólica, FC, temperatura (un decimal, coma o punto) y SpO2 son obligatorios por renglón; falta uno → error `HSE-DATO-01` y el campo en rojo, sin llamar a submit. Empresa opcional.
  - Fuera de rango (`HseRules.vitalOutOfRange`): aviso ámbar en el renglón "Fuera de rango" mientras se captura; no bloquea. Imposible → `submit` devuelve `HSE-VIT-01`.
  - Firma por renglón en una hoja con `SignaturePad` ("Firma de {nombre}"); el renglón muestra "Firmado" o "Sin firma". La firma de cada renglón se guarda con `HseFiles.saveSignature(rowId, …)`.
  - Fotos opcionales con `PhotoStrip` (§5.4).
  - Al guardar con éxito, la pantalla se cierra; al volver a abrirla, `existing` la deja en solo lectura (Tarea 2): nunca se muestran valores guardados.

- [ ] **Step 1: Pruebas que fallan**
  - `rows_start_from_crew`: reporte con cuadrilla de 2 → 2 renglones con sus nombres.
  - `missing_value_blocks_with_dato_falta`: un renglón sin SpO2 → `HSE-DATO-01`, sin filas.
  - `out_of_range_warns_and_saves`: sistólica 150 → `outOfRange == true` en la UI y la fila guardada con `outOfRange = true`.
  - `row_without_signature_saved_as_sin_firma`: un renglón firmado y otro no → 2 filas, una con `signatureLocalPath` y otra sin.
  - `removed_row_not_saved`: "No se presentó" en uno → 1 fila.
  - `vitals_saved_shows_no_values` (`HseVitalsScreenTest`, compose): tras guardar con sistólica `128`, abrir de nuevo → se ve "Registrado por", no existe ningún nodo con el texto `128` ni con el nombre de los evaluados.
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): signos vitales con firma por persona`.

### Task 6: Plática de seguridad (RS) con asistentes

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseTalkScreen.kt`, `.../hse/HseTalkViewModel.kt`
- Modify: `app/src/main/kotlin/com/vindgroup/campo/hse/HseFormHost.kt` (rama `PLATICA`; después de esta tarea el `when` ya no tiene ramas vacías)
- Test: `app/src/test/kotlin/com/vindgroup/campo/hse/HseTalkViewModelTest.kt`

**Interfaces:**
- Consumes: Tareas 2–3, 5 (hoja de firma por renglón: reutilizar el mismo composable, moverlo a `HseFormParts.kt` si hace falta).
- Produces: ViewModel con instructor (por defecto `me.name`), tema, tipo de evento, centro de trabajo (por defecto el nombre del proyecto), duración (minutos), observaciones, asistentes (`AttendeeUi(key, collaboratorId, fullName, position, company, present: Boolean, strokes)`), `onAddExternal(name, position, company)`, firma del instructor.
- Reglas:
  - Tipos de evento (etiqueta → valor): "Difusión" → `DIFUSION`, "Campaña" → `CAMPANA`, "Atención NC" → `ATENCION_NC`, "Plática de rutina" → `RUTINA`; sin elegir → `HSE-DATO-01`.
  - Tema obligatorio (`HSE-DATO-01`); instructor obligatorio.
  - Asistentes: la cuadrilla viene marcada como presente (sin reporte: integrantes activos); se puede desmarcar; externos con nombre (obligatorio), puesto y empresa. Solo los presentes se guardan. Firma por asistente opcional ("Sin firma").
  - Observaciones → `submission.comments`. Firma del instructor = firma de la entrega. Fotos opcionales con `PhotoStrip` (§5.4).
  - `HseDraft(submission, talk = HseSafetyTalkEntity(submissionId, instructorName, topic, eventType, workCenter, durationMin), attendees)`.

- [ ] **Step 1: Pruebas que fallan**
  - `talk_saved_with_crew_attendees`: tema, tipo "Plática de rutina", cuadrilla de 2 → `talk.eventType == "RUTINA"`, 2 asistentes con `collaboratorId`.
  - `external_attendee_saved`: un externo "Luis M.", empresa "Cliente" → asistente con `collaboratorId == null`, `company == "Cliente"`.
  - `unchecked_member_not_saved`: desmarcar uno → 1 asistente.
  - `missing_topic_or_event_blocks`: sin tema → `HSE-DATO-01`; sin tipo → `HSE-DATO-01`.
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `./gradlew :app:testDebugUnitTest` → pasa.
- [ ] **Step 5:** Commit `feat(hse): plática de seguridad con asistentes`.

### Task 7: Tarjeta "Antes de trabajar" en la jornada y en Apoyo

**Files:**
- Create: `app/src/main/kotlin/com/vindgroup/campo/hse/HseDailyCard.kt`, `.../hse/HseDayCardViewModel.kt`
- Modify: `app/src/main/kotlin/com/vindgroup/campo/day/DayScreen.kt`, `app/src/main/kotlin/com/vindgroup/campo/palas/HelperScreen.kt`, `app/src/main/kotlin/com/vindgroup/campo/nav/CampoNavHost.kt` (callback de navegación), `app/src/main/res/values/errors.xml`, `app/src/test/.../ErrorStringsTest.kt`, `core/data/.../errors/AppError.kt`
- Test: `app/src/test/kotlin/com/vindgroup/campo/hse/HseDailyCardTest.kt`, ajuste en `app/src/test/kotlin/com/vindgroup/campo/day/DayScreenTest.kt`

**Interfaces:**
- Consumes: Tarea 1 (`HseDailyTracker.observe`), Tarea 3 (`Routes.hseForm`).
- Produces:
  - `HseDayCardViewModel(handle: SavedStateHandle, tracker)`: lee `projectId` y `teamId` de la ruta (las rutas `DAY` y `HELPER` ya los traen) y expone `StateFlow<HseDayCard?>`.
  - `@Composable fun HseDailyCard(card: HseDayCard, onOpen: (HseDailyItem) -> Unit)`: `CampoCard` con título "Antes de trabajar" y subtítulo "Faltan {n}" (o "Todo registrado"); un renglón por item con la etiqueta ("Signos vitales", "Plática de seguridad (RS)", "Permiso de trabajo (PT)", "JSA / AST", "Cabecera · {torre}", "LOTO · {torre}") y su estado: "Pendiente"; "Registrado por {nombre} · {HH:mm}" (+ "Con retardo" con `StatusTag` ámbar); "Cubierto por PT semanal hasta {dd/MM}"; "No registrado" (rojo); "Duplicado: ya lo había entregado otro integrante" con el error `HSE-DUP-01` al tocarlo. Tocar un renglón `PENDIENTE`, `REGISTRADO` o `CUBIERTO_PT_SEMANAL` abre el formulario (que se ve en solo lectura si ya está); con el día cerrado no abre nada.
  - En `DayScreen`: la tarjeta aparece cuando hay reporte (`ui.reportId != null`), arriba de la línea de tiempo, tanto en `OpenItems` como en `ReadOnlyItems`. En `HelperScreen`: siempre, arriba del contenido. Navegación: `DayScreen`/`HelperScreen` reciben `onHseForm: (HseDailyForm, UUID?) -> Unit` y el NavHost navega a `Routes.hseForm(form, projectId, teamId, turbineId)`.
  - Error nuevo `AppError.HseDuplicada` con código `HSE-DUP-01`: título "Ya lo había entregado otro integrante"; causa "Otro integrante del equipo entregó este formato antes y su registro es el que cuenta."; solución "No necesita hacer nada; su registro queda guardado como duplicado para HSE."

- [ ] **Step 1: Pruebas que fallan** (`HseDailyCardTest`, compose)
  - `card_lists_pending_and_registered`: tarjeta con PT `REGISTRADO` por "Ana Demo" a las 08:15 → se ve "Registrado por Ana Demo · 08:15" y "Faltan 3".
  - `closed_card_shows_not_registered_and_no_open`: `closed = true` → "No registrado" y tocarlo no llama `onOpen`.
  - `duplicate_row_shows_dup_error`: renglón `DUPLICADA` → al tocar aparece el título de `HSE-DUP-01`.
  - `DayScreenTest.day_shows_before_work_card`: con el día abierto (primera foto ya tomada) se ve "Antes de trabajar"; antes de la primera foto no.
  - `ErrorStringsTest` incluye `HSE-DUP-01`.
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar e integrar.
- [ ] **Step 4:** `./gradlew :app:testDebugUnitTest` y `./gradlew :app:assembleDebug` → pasan.
- [ ] **Step 5:** Commit `feat(hse): tarjeta Antes de trabajar en la jornada`.

### Task 8: Recordatorio diario de las 16:00

**Files:**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/alerts/HseReminder.kt` (horario puro, interfaz del programador, worker)
- Modify: `core/data/src/main/kotlin/com/vindgroup/campo/data/day/DayRepository.kt` (programar al abrir, cancelar al cerrar, como `overtime`), el módulo Hilt donde se enlaza `WorkManagerOvertimeScheduler`
- Test: `core/data/src/test/kotlin/com/vindgroup/campo/data/alerts/HseReminderTest.kt`

**Interfaces:**
- Consumes: Tarea 1 (`HseDailyTracker`), `OvertimeNotifier` (canal `jornada`, `canPost()`), `DayLinks` para abrir la jornada desde el aviso.
- Produces:
  - `object HseReminderSchedule { fun at(reportDate: LocalDate, zone: ZoneId): Instant /* 16:00 local */; fun shouldNotify(card: HseDayCard, status: LocalStatus): Boolean /* ABIERTO y pending > 0 */ }`
  - `interface HseReminderScheduler { fun schedule(reportId: UUID, at: Instant); fun cancel(reportId: UUID); companion object { val None } }` y `WorkManagerHseReminderScheduler` con trabajo único `hse-daily-<reportId>` (`OneTimeWorkRequest`, `setInitialDelay`; si `at` ya pasó, no programa).
  - `HseReminderWorker`: carga el reporte; si `shouldNotify` → notificación "Registros HSE pendientes" / "Faltan {n} registros HSE de hoy. Después de las 20:00 quedan con retardo." que abre la jornada.
  - `DayRepository`: al abrir el día programa `at(reportDate, zone)`; donde hoy se cancela `overtime` al cerrar, también cancela este.

- [ ] **Step 1: Pruebas que fallan**
  - `at_is_four_pm_project_zone`: `2026-12-17`, `America/Mexico_City` → `2026-12-17T22:00:00Z`.
  - `reminder_skips_closed_day`: `pending = 2` con `CERRADO` o `FIRMADO_PENDIENTE` → `false`; con `ABIERTO` → `true`; `pending = 0` → `false`.
  - `open_day_schedules_and_close_cancels` (fake del programador en `DayRepository`): abrir antes de las 16:00 → `schedule(reportId, 16:00)`; cerrar → `cancel(reportId)`.
- [ ] **Step 2:** Ejecutar → fallan.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `./gradlew :core:data:testDebugUnitTest`, `./gradlew :app:testDebugUnitTest` y `./gradlew :app:assembleDebug` → pasan.
- [ ] **Step 5:** Commit `feat(hse): recordatorio diario de las 16:00`.

### Task 9: Prueba en el Xiaomi con datos ficticios

**Files:** ninguno de código (si aparece un defecto, se corrige en la tarea dueña y se agrega su prueba).

- [ ] **Step 1:** `./gradlew :app:assembleDebug`; respaldar la base del teléfono (`adb -s PB7DVONJB6EQHANZ exec-out run-as com.vindgroup.campo tar -cf - databases files/datastore` a la carpeta temporal); `adb -s PB7DVONJB6EQHANZ install -r app/build/outputs/apk/debug/app-debug.apk`.
- [ ] **Step 2:** En el teléfono (modo demo, el usuario desbloquea; no escribir su PIN): abrir la jornada, *Llegada a parque* → aparece "Antes de trabajar" con 4 pendientes; registrar JSA/AST (foto + firma), PT semanal, plática con la cuadrilla, signos vitales (un renglón fuera de rango y uno sin firma); *Llegada a torre* → aparecen Cabecera y LOTO de esa torre; registrar LOTO "No aplica" y cabecera completa.
- [ ] **Step 3:** Copiar la base y comprobar con `python -I` (sqlite3): 6 entregas del día en `hse_submissions` con `status = 'ENTREGADA'`, sus detalles, y la bandeja sin filas en `ERROR`. Captura de pantalla de la tarjeta con todo registrado.
- [ ] **Step 4:** Abrir otra vez signos vitales → solo "Registrado por …".
- [ ] **Step 5:** Anotar en el registro de ejecución lo visto (capturas y conteos); sin commit si no hubo cambios.

## Fuera de este plan (parte 3 o después)

Control HSE mensual y sus formularios (vehículo, EPP, extintor, botiquín, cuerda), preguntas con cantidad/caducidad/serie/fechas en el motor de lista de verificación, Reemplazo de EPP, recordatorios días 1–6 y aviso "Control HSE: te faltan N", catálogo de vehículos, mostrar y reenviar entregas rechazadas (42501), técnicos prestados de equipos no descargados, edad desde `collaborators.birth_date`, borradores de formulario que sobrevivan a que el sistema cierre la app.
