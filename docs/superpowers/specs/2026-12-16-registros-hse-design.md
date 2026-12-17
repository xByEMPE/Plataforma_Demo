# Registros HSE en la app de campo — diseño

Fecha: 2026-12-16 · App: `vind-campo-android` · Base: la que normaliza el colega (Supabase/Postgres)

## 1. Qué se pide y por qué

Hoy los técnicos llenan en papel nueve formatos de seguridad (HSE). Se quieren capturar en la app de campo:

- **Diarios, en la jornada:** Control de signos vitales, Plática de seguridad (RS) y Lista de verificación de cabecera. Además, tres **evidencias con foto** de documentos del cliente: Permiso de trabajo (PT, diario o semanal), JSA/AST (diario) y LOTO (por torre). Se piden antes de empezar a trabajar en la torre, **pero no bloquean el avance**. Lo capturado después de las **20:00**, hora local del parque, queda como **retardo**.
- **Mensuales, en una sección aparte "Control HSE"** (sin relación con la jornada): Checklist de vehículo, Revisión de equipos (EPP), Revisión de extintor, Revisión de botiquín e Inspección de cuerda. La app recuerda a los técnicos **del día 1 al 6 del mes**; lo que se entregue después queda como **retardo**.
- **Bajo demanda:** Reemplazo de EPP, solo cuando se pide un cambio de equipo. Sin fecha ni retardo.

El entregable inmediato es **el esquema de base** para el colega que normaliza la base; con él se implementa después la app. El panel HSE del portal (calendario SST, "SV") podrá leer estos registros más adelante.

## 2. Formatos de origen

| Formato | Código | Versión | Frecuencia | Quién entrega | Retardo |
|---|---|---|---|---|---|
| Control de signos vitales | VND-F11-PLN-SST-02 | 00 | diario (por equipo) | un integrante por todo el equipo, un renglón y una firma por persona | sí, después de las 20:00, al equipo |
| Plática de seguridad (RS) | VND-F04-PLN-SST-02 | 01 | diario (por equipo) | un integrante por todo el equipo, cada asistente firma | sí, después de las 20:00, al equipo |
| Lista de verificación de cabeceras | VND-F09-PLN-SST-02 | 01 | por torre y día | un integrante por todo el equipo | sí, después de las 20:00, al equipo |
| Checklist de vehículo | (Vehiculo.docx, sin código) | — | mensual, por vehículo | cualquiera del equipo | sí, al equipo |
| Revisión de equipos (EPP) | VND-F03-PLN-SST-02 | 03 | mensual | cada técnico, el suyo | sí, al técnico |
| Programa de revisión de extintores | GS-F16-PLN-SST-02 | 02 | mensual, por extintor | cualquiera del equipo | sí, al equipo |
| Revisión botiquín completo | VND-F07-PLN-SST-02 | 05 | mensual, por botiquín | cualquiera del equipo | sí, al equipo |
| Inspección de cuerda | VND-F19-PLN-SST-02 | 00 | mensual, por cuerda (equipo colectivo) | el equipo, de preferencia el Técnico de verticales III | sí, al equipo |
| Reemplazo de EPP | (Reemplazo EPP.docx, sin código) | — | bajo demanda | el técnico que lo pide | no |
| Permiso de trabajo (PT) | documento del cliente, solo foto | — | diario o semanal, por equipo | un integrante por todo el equipo | sí, después de las 20:00 del día en que se captura, al equipo |
| JSA / AST | documento del cliente, solo foto | — | diario (por equipo) | un integrante por todo el equipo | sí, después de las 20:00, al equipo |
| LOTO | documento del cliente, solo foto | — | por torre y día | un integrante por todo el equipo | sí, después de las 20:00, al equipo |

PT, JSA/AST y LOTO no tienen formato propio de VND: el cliente los entrega en papel y la app solo guarda su foto (decisión del usuario, 17-dic-2026).

## 3. Metas, no-metas y anti-metas

**Metas**
- Capturar los nueve formatos con los mismos datos que el papel, sin red y con firma.
- Regla de entrega mensual uniforme: recordatorio del día 1 al 6, retardo después, cierre para el resto del equipo cuando uno lo entrega.
- Regla diaria uniforme: recordatorio a las 16:00 si falta algo, retardo después de las 20:00, hora local del parque.
- Esquema que el colega pueda normalizar y que soporte nuevas versiones de los formatos sin cambiar columnas.

**No-metas (por ahora)**
- Pantallas del portal (panel HSE, asignación de vehículos y equipo a cada equipo: "se adecua después").
- Exportar el formato oficial en PDF.
- Transcribir PT, JSA/AST o LOTO: son documentos del cliente y solo se guarda su foto.
- Avisos enviados desde el servidor: los recordatorios son locales del teléfono.

**Anti-metas (sería un fracaso aunque funcione)**
- Que un registro HSE diario impida registrar hitos o salir del parque.
- Que un técnico sin señal quede con retardo por culpa de la red.
- Que los signos vitales de un técnico los vea cualquiera con acceso a la base.

## 4. Enfoques considerados

- **A. Una tabla por formato con una columna por pregunta.** Fácil de leer, pero más de 300 columnas y una migración por cada versión nueva de un formato.
- **B. Registro genérico de formularios** (definición + pares pregunta–valor). Formatos nuevos sin tocar la base, pero datos sin tipo y reportes difíciles ("presión fuera de rango", "extintores vencidos").
- **C. Mixto (elegido por el usuario).** Una tabla común de entregas con lo que comparten todos (quién, cuándo, equipo, mes, retardo, firma, cierre); las **listas de verificación** como catálogo de preguntas por formato y versión + un renglón por respuesta; y los **datos con medida** en tablas con columnas reales. Los formatos ya cambian de versión (plática v01, EPP v03, botiquín v05), así que una versión nueva se agrega como datos.

## 5. Reglas de negocio

### 5.1 Diarios (en la jornada)

- Aparecen en la pantalla del día, en una tarjeta **"Antes de trabajar"**, en **todas las líneas de servicio** (palas y mantenimiento).
  - **Signos vitales y plática:** desde *Llegada a parque*. Una entrega de cada uno por reporte diario.
  - **Cabecera:** al registrar *Llegada a torre*, para esa torre. Una entrega por torre y reporte. *(Decisión del diseñador: incluye la opción "No se instaló cabecera en esta torre", para torres donde no se trabaja con cuerdas.)*
- **Nunca bloquean.** Si faltan, la tarjeta los muestra como pendientes y el resumen de cierre del día los lista como "No registrado". No hay error que impida avanzar.
- **Retardo diario (decisión del 17-dic-2026):** un registro diario capturado después de las 20:00, hora local del parque, del día al que corresponde (`report_date`) queda como **retardo**, marcado al equipo. Se usa la hora de captura en el teléfono, no la de llegada al servidor (anti-meta 2). Cuenta para SEG-06.
- **Recordatorio diario:** a las 16:00, hora local del parque, notificación local si al equipo le falta algún registro diario del día. Si la jornada ya se cerró, no se envía.
- **Plática de seguridad (RS):** el Registro de plática es la RS que pide el cliente; en la app se llama "Plática de seguridad (RS)".
- **Quién los llena:** cualquier integrante del equipo tiene la opción en su teléfono (Principal o Ayudante). El equipo se pone de acuerdo y **uno solo** lo registra por todos. El registro es **por equipo y por día**. El proyecto y el equipo son los de la tarjeta de *Mis proyectos* desde la que se abrió la jornada.
- **Firma de cada persona (decisión del usuario):** a quien inicia el registro de signos vitales se le habilita la sección donde **cada integrante firma su renglón** en ese mismo teléfono. Lo mismo en la plática: cada asistente firma. Al final se recaba todo por equipo. La firma de quien registra cierra la entrega.
- **Si dos lo registran:** cuando uno ya lo entregó y el teléfono del otro lo sabe, a los demás les aparece "Registrado por Juan" en solo lectura. Si dos lo registran sin red, aplica la regla de duplicados de §5.5.
- **Cabecera pendiente:** si la torre tiene *Llegada a torre* y no tiene cabecera, se ve como pendiente durante el día. Al cerrar el día aparece como "No registrado" en el resumen, sin bloquear. Si la misma torre se visita dos veces en el mismo reporte, se pide una sola cabecera. *(Decisión del diseñador.)*
- **Signos vitales:** un renglón por integrante de la cuadrilla del día (`daily_report_crew`), con edad (del colaborador o capturada), empresa, presión sistólica/diastólica, frecuencia cardiaca, temperatura y saturación. Rangos de referencia del formato: T/A 90/60 a 130/90 mmHg; FC 60 a 90 lpm; temperatura 35.5 a 37.5 °C; SaO2 ≥ 90 %. Fuera de rango: **aviso visible, no bloqueo**; se guarda la marca `out_of_range`.
- **Plática:** instructor, tema, tipo de evento (Difusión, Campaña, Atención NC, Plática de rutina), centro de trabajo, duración, observaciones, asistentes (la cuadrilla viene marcada; se pueden agregar externos con nombre, puesto y empresa) y firma del instructor.
- **Cabecera:** cliente, proyecto y actividad, aerogenerador, altura, técnico vertical, cuerdas y mosquetones (modelo, serie, año), las 15 verificaciones, veredicto **Apto / No apto** y firma.

#### Evidencias con foto: PT, JSA/AST y LOTO

- **Qué se captura:** una o varias fotos del documento del cliente, observaciones opcionales y la firma de quien lo registra. Sin preguntas. Sin al menos una foto no se puede guardar, salvo LOTO "No aplica".
- **JSA/AST:** uno por equipo y por día, desde *Llegada a parque*, como la plática.
- **LOTO:** uno por torre y por día, al registrar *Llegada a torre*, como la cabecera. Incluye la opción **"No aplica en esta torre"** (sin foto), para torres donde no hay bloqueo de energía.
- **PT, diario o semanal (decisión del usuario):** uno por equipo, desde *Llegada a parque*. Al capturarlo, el técnico marca a cuál corresponde:
  - **Diario:** vale solo para ese día.
  - **Semanal:** vale desde ese día hasta la fecha de vencimiento del permiso, que el técnico captura (por defecto, 6 días después; nunca más de 6 días después). Mientras esté vigente, la app no vuelve a pedir PT al equipo y esos días cuentan como entregados.
  - Si el cliente da un permiso nuevo antes de que venza el semanal, se puede registrar otro; el último registrado manda desde su día.
- **Retardo:** el mismo de los diarios (después de las 20:00 del día en que se captura). Un PT semanal solo se mide el día en que se captura.

### 5.2 Mensuales ("Control HSE")

- Sección aparte, entrando desde la tarjeta del proyecto en *Mis proyectos*. Muestra el **mes en curso** y el anterior, con un estado por formato y por equipo/artículo: **Pendiente**, **Entregado**, **Entregado con retardo**, **No entregado** (mes cerrado sin entrega).
- **Periodo:** el mes calendario en la zona horaria del proyecto. La entrega de diciembre corresponde a la revisión hecha en diciembre.
- **Ventana:** del día 1 al 6 del mes (decisión del 17-dic-2026). **Retardo** = la fecha de captura (hora del teléfono al guardar, en la zona del proyecto) es posterior al día 6. Se usa la hora de captura, no la de llegada al servidor (anti-meta 2).
- **Checklist de arranque (motivo `INGRESO`):** cuando un equipo empieza en un proyecto a mitad de mes, el plazo es su primer día de trabajo en el proyecto si cae después del día 6: queda en tiempo si se captura a más tardar ese día. El primer día sale de `project_technicians.start_date`: el del técnico en EPP, y el más temprano de los integrantes del equipo en los formatos de equipo. Si no hay fecha, o cae en otro mes, se usa la regla del día 6. *(Decisión del diseñador: un ingreso del día 1 al 6 conserva el plazo del día 6.)*
- **Cuerda:** la Inspección de cuerda cuenta como un checklist esperado más en SEG-01.
- **A quién se marca:**
  - formatos de equipo (vehículo, extintor, botiquín, cuerda): **al equipo completo**;
  - EPP: **al técnico**.
- **Cómo se calcula** *(decisión del diseñador)*:
  - `is_late` lo escribe el **servidor** con un trigger, a partir de `captured_at`, la zona horaria del proyecto y `due_day`. El teléfono lo calcula igual, solo para mostrarlo.
  - Si la hora del teléfono no cuadra con `capture_elapsed_ms` y `capture_boot_count`, el registro se marca `clock_suspect = true` y HSE lo revisa en el portal. El registro no se rechaza.
  - El retardo de un formato de equipo cuenta para los integrantes activos del equipo en la fecha de captura.
  - "No entregado" no se guarda: se calcula al consultar un mes ya cerrado, comparando los artículos esperados con lo entregado.
- **Cierre para el equipo:** en los formatos de equipo, cuando un integrante entrega el formato de un artículo (un vehículo, un extintor, un botiquín, una cuerda) para el mes, queda **cerrado para los demás**; lo ven como "Entregado por Juan · 3/dic" en solo lectura.
- **Qué artículos se esperan:** los que el portal asigne al equipo (tabla `hse_team_assets`, §6.4). *(Decisión del diseñador: mientras el portal no asigne nada, se espera uno de cada tipo —un vehículo, un extintor, un botiquín, una cuerda— y el técnico identifica el artículo al llenarlo: placas, código del extintor o botiquín, serie de la cuerda.)*
- **Inspección de cuerda:** la puede entregar cualquiera del equipo; la app la sugiere de preferencia al **Técnico de verticales III**, que se identifica por el campo **Trabajos verticales** del colaborador (nivel III) en la base del colega.
- **Recordatorios:**
  - Notificación local del teléfono cada día del 1 al 6, a las 8:00, mientras falte algún formato de ese técnico o de su equipo.
  - Es de mejor esfuerzo (WorkManager): el ahorro de batería de algunos teléfonos puede retrasarla. Por eso, del 1 al 6, al abrir la app también aparece un aviso "Control HSE: te faltan N".
  - Sin red, "faltante" se calcula con el último estado del equipo que se descargó.
  - El día 7 deja de recordar y la sección muestra los retardos.
- **Motivo:** los formatos que lo traen (EPP, botiquín, cuerda, vehículo) guardan *Ingreso / Inspección rutinaria / Inspección extraordinaria*. Una inspección extraordinaria **no** cierra ni sustituye la mensual. *(Decisión del diseñador.)*

### 5.3 Reemplazo de EPP

- Desde "Control HSE", botón **"Solicitar reemplazo"**. Sin periodo ni retardo.
- Datos: solicitante, puesto, proyecto, empresa, fecha, uno o varios equipos (equipo, talla, motivo: Desgaste por uso, Daño accidental, Pérdida, Defecto de fábrica, Fin de vida útil, Cambio de talla, Otro + texto), **fotos de evidencia** y firma del solicitante.
- La verificación de HSE (nombre, puesto, firma, aprobada o rechazada) se hace en el portal. La base deja el estado listo: `PENDIENTE`, `APROBADA`, `RECHAZADA`.

### 5.4 Firmas y fotos

- Cada entrega lleva **la firma de quien la llena** (imagen en Storage), como la firma de cierre que la app ya tiene.
- En signos vitales y plática, además, **cada evaluado y cada asistente firma su renglón** en el teléfono de quien registra (§5.1). Un renglón sin firma se puede guardar, pero se marca "Sin firma" para que HSE lo vea.
- Fotos opcionales en cualquier entrega (el vehículo usa fotos en lugar de "sombrear los golpes"); obligatorias en Reemplazo de EPP. Usan el mismo flujo de fotos de la app (marca de agua, hash, respaldo).

### 5.5 Sin red y conflictos

- Todo se guarda primero en el teléfono y se envía por la bandeja, como los demás registros.
- **Dos integrantes entregan el mismo formato de equipo sin red:** el servidor conserva la entrega con la **hora de captura más temprana**; la otra se guarda como `DUPLICADA` (no se pierde) y la app avisa "Ya lo había entregado Juan". El retardo se calcula con la que se conserva.
- El estado de cierre del equipo se descarga con la sincronización, para que un teléfono sepa que otro ya entregó.

### 5.6 Privacidad

- Los signos vitales son **datos personales sensibles** (LFPDPPP). El técnico que hace el registro levanta los de todo el equipo en la app y los envía. Después ya no los ve, ni él ni nadie del equipo. **En el portal solo los ven HSE y, en su caso, RH** (decisión del usuario). Las correcciones las hace HSE. El resto de registros los lee el equipo y HSE.

## 6. Esquema de base (para el colega)

Convenciones: `snake_case`, llaves `uuid` generadas en el teléfono (los reenvíos no duplican), `timestamptz` en UTC, sin borrados (se anula con `voided`), igual que las tablas de la app ya documentadas.

### 6.1 Catálogo de formatos

**`hse_form_templates`** — un renglón por formato y versión.

| Columna | Tipo | Nota |
|---|---|---|
| id | uuid | |
| code | text | `SIGNOS_VITALES`, `PLATICA`, `CABECERA`, `VEHICULO`, `EPP`, `EXTINTOR`, `BOTIQUIN`, `CUERDA`, `REEMPLAZO_EPP`, `PT`, `JSA_AST`, `LOTO` |
| version | text | versión del formato oficial |
| official_code | text | p. ej. `VND-F07-PLN-SST-02`; nulo si no tiene |
| title | text | |
| frequency | text | `DAILY`, `PER_TOWER`, `MONTHLY`, `ON_DEMAND` |
| scope | text | `TEAM` o `PERSON` (quién responde y a quién se marca el retardo) |
| due_day | smallint | 6 para los mensuales; nulo en los demás |
| due_time | time | 20:00 para los diarios y por torre (hora local del parque); nulo en los demás |
| active | boolean | solo una versión activa por `code` |

Único: (`code`, `version`).

**`hse_checklist_items`** — las preguntas de cada lista de verificación.

| Columna | Tipo | Nota |
|---|---|---|
| id | uuid | |
| template_id | uuid | → hse_form_templates |
| section | text | p. ej. "Material seco", "Documentos", "Revisión del estado del alma" |
| position | integer | orden en pantalla |
| item_code | text | estable entre versiones cuando la pregunta no cambia |
| label | text | texto del formato |
| answer_kind | text | `OK_NOK_NA`, `BVRD_NA` (cuerda), `OK_NOK` (cabecera 1–6), `CHOICE`, `MULTI`, `TEXT` |
| options | jsonb | opciones de `CHOICE`/`MULTI` (p. ej. nudo de cabecera) |
| asks_quantity, asks_expiry, asks_serial, asks_dates, asks_validity | boolean | campos extra del renglón (botiquín: cantidad y caducidad; EPP: serie, fecha de entrega y de fabricación; vehículo/documentos: vigencia) |
| non_negotiable | boolean | puntos NN del vehículo: con NO OK, aviso "no mover el vehículo" |

### 6.2 Entregas (común a todos)

**`hse_submissions`**

| Columna | Tipo | Nulo | Nota |
|---|---|---|---|
| id | uuid | No | |
| template_id | uuid | No | → hse_form_templates (fija código y versión) |
| project_id | uuid | No | → projects_backoffice |
| team_id | uuid | Sí | equipo; nulo solo en Reemplazo EPP |
| collaborator_id | uuid | Sí | técnico dueño (EPP, Reemplazo EPP) |
| report_id | uuid | Sí | → daily_reports (diarios, cuando el teléfono lo conoce) |
| report_date | date | Sí | día del registro diario, en la zona horaria del proyecto |
| turbine_id | uuid | Sí | cabecera |
| period | date | Sí | primer día del mes (mensuales) |
| asset_id | uuid | Sí | → hse_assets (vehículo, extintor, botiquín, cuerda) |
| reason | text | Sí | `INGRESO`, `RUTINARIA`, `EXTRAORDINARIA` |
| comments | text | Sí | observaciones del formato |
| verdict | text | Sí | `APTO` / `NO_APTO` (cabecera, cuerda) |
| not_applicable | boolean | No | cabecera "no se instaló"; LOTO "no aplica en esta torre" |
| coverage | text | Sí | solo PT: `DIARIO` o `SEMANAL`; nulo en los demás |
| valid_until | date | Sí | solo PT: último día que cubre (`DIARIO` = `report_date`; `SEMANAL` = de `report_date` a `report_date` + 6); nulo en los demás |
| submitted_by | uuid | No | quien la llenó |
| signer_name | text | No | |
| signature_path | text | Sí | Storage |
| captured_at | timestamptz | No | hora del teléfono al guardar: base del retardo |
| capture_elapsed_ms, capture_boot_count | bigint, integer | No | como las fotos, para detectar reloj manipulado |
| is_late | boolean | No | mensuales: captura posterior a `due_day` del periodo (con `INGRESO`, posterior al mayor entre ese día y el primer día de trabajo, §5.2); diarios: captura posterior a `due_time` de `report_date`; todo en la zona del proyecto |
| status | text | No | `ENTREGADA`, `DUPLICADA`; Reemplazo EPP: `PENDIENTE`, `APROBADA`, `RECHAZADA` |
| verified_by, verified_at | uuid, timestamptz | Sí | verificación HSE en el portal |
| voided, voided_at, voided_by | boolean, timestamptz, uuid | | anulación |
| created_at, updated_at | timestamptz | No | |

Índices únicos parciales (sobre `status = 'ENTREGADA' AND NOT voided`):
- diarios: (`team_id`, `report_date`, `template_id`) para signos vitales, plática, PT y JSA/AST; (`team_id`, `report_date`, `turbine_id`, `template_id`) para cabecera y LOTO. Se usa la fecha del día y no `report_id` porque el teléfono del Ayudante puede no tener el reporte del equipo. `report_id` se llena cuando el teléfono lo conoce;
- mensuales de equipo: (`team_id`, `template_id`, `period`, `asset_id`) con `reason <> 'EXTRAORDINARIA'`;
- EPP: (`collaborator_id`, `template_id`, `period`) con `reason <> 'EXTRAORDINARIA'`.

**`hse_submission_photos`**: (`submission_id`, `photo_id` → photos, `position`). Ruta: `field-photos/{project_id}/hse/{submission_id}/{photo_id}.jpg`. Firma: `signatures/{project_id}/hse/{submission_id}.png`.

### 6.3 Respuestas de listas de verificación

**`hse_checklist_answers`** — un renglón por pregunta contestada.

| Columna | Tipo | Nota |
|---|---|---|
| id | uuid | |
| submission_id | uuid | → hse_submissions |
| item_id | uuid | → hse_checklist_items |
| state | text | `OK`, `NO_OK`, `NA`, o `B`, `V`, `R`, `D` (cuerda) |
| choice | text[] | opciones elegidas (`CHOICE`/`MULTI`) |
| text_value | text | respuesta libre (cabecera 14 y 15, "Otro") |
| quantity | numeric | botiquín |
| expiry_date, validity_date | date | caducidad (botiquín), vigencia (documentos del vehículo) |
| serial_number | text | EPP |
| delivery_date, manufacture_date | date | EPP |

Único: (`submission_id`, `item_id`). Lo usan: vehículo, EPP, botiquín, cuerda, cabecera y las 8 casillas del extintor.

### 6.4 Datos con medida

**`hse_vital_signs`** — un renglón por persona evaluada.

| Columna | Tipo | Nota |
|---|---|---|
| id | uuid | |
| submission_id | uuid | → hse_submissions |
| collaborator_id | uuid | Sí, nulo si es externo |
| person_name, company | text | |
| age | smallint | |
| systolic, diastolic | smallint | mmHg |
| heart_rate | smallint | lpm |
| temperature_c | numeric(4,1) | |
| spo2 | smallint | % |
| out_of_range | boolean | fuera de los rangos del formato |
| signature_path | text | Sí, ver Q1 |

**`hse_safety_talks`** (1:1 con la entrega): `submission_id`, `instructor_name`, `topic`, `event_type` (`DIFUSION`, `CAMPANA`, `ATENCION_NC`, `RUTINA`), `work_center`, `duration_min`.
**`hse_safety_talk_attendees`**: `id`, `submission_id`, `collaborator_id` (nulo si externo), `full_name`, `position`, `company`, `signature_path` (ver Q1).

**`hse_anchor_installations`** (cabecera, 1:1): `submission_id`, `client`, `project_activity`, `turbine_height_m`, `vertical_technician_id`, `rope_model`, `rope_serial`, `rope_year`, `carabiner_model`, `carabiner_serial`, `carabiner_year`. Las 15 verificaciones van en `hse_checklist_answers`.

**`hse_vehicle_inspections`** (1:1): `submission_id`, `vehicle_id` (→ vehicles), `brand_model_year`, `plates`, `odometer_km`, `fuel_level` (`E`, `1/4`, `1/2`, `3/4`, `F`). Documentos y puntos en respuestas.

**`hse_extinguisher_inspections`** (1:1): `submission_id`, `extinguisher_code`, `area`, `capacity`, `agent`, `current_service`, `next_service`, `hydro_last`, `hydro_next`, `anomalies`, `corrective_actions`. Las casillas (ubicación, señalizado, precinto, manómetro, accionamiento, daños, etiqueta, collarín) en respuestas.

**`hse_rope_inspections`** (1:1): `submission_id`, `model`, `serial_number`, `manufacture_year`, `purchase_date`, `first_use_date`, `manufacturer`, `next_review_date`.

**Botiquín:** encabezado en la entrega (`asset_id` = el botiquín) y los 34 artículos en respuestas con cantidad y caducidad.

**`hse_ppe_replacement_items`** (Reemplazo EPP): `id`, `submission_id`, `equipment`, `size`, `reason` (`DESGASTE`, `DANO_ACCIDENTAL`, `PERDIDA`, `DEFECTO_FABRICA`, `FIN_VIDA_UTIL`, `CAMBIO_TALLA`, `OTRO`), `reason_other`.

### 6.5 Artículos y su asignación (lo llenará el portal; "se adecua después")

**`hse_assets`**: `id`, `kind` (`VEHICULO`, `EXTINTOR`, `BOTIQUIN`, `CUERDA`), `vehicle_id` (→ vehicles, solo `VEHICULO`), `code` (placas del vehículo, código del extintor o botiquín, serie de la cuerda), `code_normalized` (en mayúsculas, sin espacios ni guiones), `description`, `active`. Único: (`kind`, `code_normalized`).
**`hse_team_assets`**: `id`, `team_id`, `asset_id`, `valid_from`, `valid_to`.

Mientras `hse_team_assets` esté vacía aplica la regla de §5.2 y la app crea el artículo al llenar el formato *(decisión del diseñador)*:
- **Id del artículo:** `UUIDv5(kind, code_normalized)`. Así dos teléfonos sin red que capturan las mismas placas o el mismo código generan el mismo id, y el cierre para el equipo funciona.
- **Antes de teclear:** la app ofrece los artículos que el equipo ya usó en meses anteriores, para no escribirlos de nuevo.
- **Permisos:** cualquier integrante de un equipo puede crear artículos. Editarlos o desactivarlos queda para el portal.

### 6.6 Dependencias del colega

- Campo **Trabajos verticales** del colaborador (nivel I/II/III) para sugerir la cuerda al nivel III.
- `collaborators.birth_date` para proponer la edad en signos vitales.
- Quién lee `hse_vital_signs`:
  - **RH:** el acceso al registro `rh` que ya existe (`private.can_access_registry('rh')`, subrol `hr`).
  - **HSE:** un subrol `hse` que el colega debe crear. Mientras no exista, se usa la lista provisional `private.hse_health_readers`.
- **Catálogo inicial:** las preguntas de los nueve formatos se toman tal cual de los formatos actuales. Van en un script de datos (`seed`) que acompaña al esquema; el colega no tiene que transcribirlas. La app incluye una copia de ese mismo catálogo, con la versión de la app, para el primer uso sin red.
- `hse_submissions` lleva además `clock_suspect boolean not null default false` (§5.2).

## 7. App (para la implementación posterior)

- Room: tablas espejo de §6 con columnas solo locales (rutas de foto y firma); migración nueva; catálogo de formatos y preguntas descargado con la sincronización (y un catálogo de respaldo incluido en la app para el primer uso sin red).
- Bandeja: entidades nuevas por tabla, dependientes de `hse_submissions`; las diarias, además, de `daily_reports`.
- Pantallas: tarjeta "Antes de trabajar" en el día; "Control HSE" desde *Mis proyectos*; un motor de lista de verificación que dibuja las preguntas del catálogo; formularios propios para signos vitales, plática, extintor y reemplazo.
- Recordatorios con WorkManager: mensuales del día 1 al 6 a las 8:00; diarios a las 16:00 si falta algún registro del día.
- Errores nuevos en `errors.xml` con el esquema de códigos de la app (p. ej. `HSE-VIT-01` dato fuera de rango, `HSE-DUP-01` ya entregado por otro integrante).

## 8. Preguntas abiertas para el usuario

Ninguna. La firma por persona quedó resuelta en §5.1.

## 9. Lo que queda al constructor

- Textos de pantalla, orden de las tarjetas y diseño visual siguiendo la app.
- Cómo se descarga el estado de cierre del equipo (consulta por periodo y equipo).
- Las políticas RLS concretas, respetando §5.6.
