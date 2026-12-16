# Avance diario de daños en reparación de palas — diseño

**Fecha:** 2026-12-16 · **Estado:** para aprobación · **App:** `vind-campo-android` (Kotlin, Compose, Room)

## 1. Intención

Un daño de pala puede llevar varias jornadas. El técnico debe poder cerrar su día con el daño a medias. Ese día debe quedar registrado qué daños se trabajaron, hasta qué proceso de los 12 se llegó y una foto de cómo quedó el daño.

El fin es que el coordinador y el cliente vean el avance diario de cada daño, y que cada jornada cobrada tenga prueba.

## 2. Cómo funciona hoy (base, 2026-12-16)

- **Lo que ya existe:**
  - Un proceso a medias queda en `BORRADOR` con sus campos (`process_runs.params`) y sus fotos (`repair_photos`) guardados en el teléfono. Se puede retomar otro día (`RepairRepository.saveParams`, `addPhoto`; `ProcessViewModel` guarda al salir).
  - El daño muestra "X de 12 procesos" (`ProcessRules.DamageView.doneCount`; `RepairHomeViewModel`).
  - Cerrar la jornada no revisa daños ni procesos. Hoy ya se puede cerrar con un daño a medias, pero sin dejar rastro.
- **"¿WTG concluido?":** se pregunta por torre al registrar `FIN_TRABAJO_WTG` (`DayScreen`, `DayViewModel`, tabla `turbine_outcomes`) y no tiene relación con los daños.
- **Lo que no existe:**
  - un registro por día del trabajo en un daño;
  - un vínculo entre el reporte diario y los procesos o fotos de reparación;
  - evidencia al dejar un daño a medias.

## 3. Metas, no-metas y anti-metas

**Metas**

1. **Foto al terminar en la torre.** Por cada daño abierto trabajado hoy en esa torre, la app pide una foto obligatoria del estado del daño, el estado en que queda y un comentario opcional. Se pide al registrar *Fin de trabajo en WTG*.
2. **El cierre nunca se bloquea por un proceso incompleto.** Si al registrar la salida del parque falta la foto de avance de algún daño trabajado hoy, la app la pide. El técnico puede salir sin ella dando un motivo, y ese día queda "sin evidencia" (U3).
3. **Avance visible en la app:** "En curso desde 14/dic · 2 jornadas" y "Hoy: de 5 a 7 de 12".
4. **"¿WTG concluido?" sale de los daños:** la torre está concluida solo si todos sus daños lo están.
5. **El registro viaja al servidor** como una entidad más de la bandeja de envío.

**No-metas**

- Pantallas o PDF del portal que muestren este avance; vendrán después, cuando la app hable con el servidor real (P2b).
- Cambiar la secuencia de los 12 procesos, las reglas de Calidad o el mínimo de 10 fotos por proceso.
- Horas por daño o por proceso.

**Anti-metas** (sería un fracaso aunque funcione):

- que el técnico quede bloqueado lejos de la pala sin poder cerrar su día;
- que la foto de avance se pueda tomar de la galería o sin marca de agua;
- que se pierda o se borre un registro de avance.

## 4. Enfoques considerados

| Enfoque | A favor / en contra | Decisión |
|---|---|---|
| **A. Pedir el avance al registrar *Fin de trabajo en WTG*** | El técnico sigue junto a la pala, así que la foto es real. Reemplaza la pregunta suelta de "¿WTG concluido?". Agrega un paso por torre trabajada. | **Elegido por el usuario** |
| B. Botón "Terminar por hoy" dentro del daño, con bloqueo al cerrar el día | El técnico decide cuándo. Si lo olvida, se entera lejos de la pala. | Descartado |
| C. Pedirlo al cerrar la jornada (salida del parque) | Para entonces ya no está frente a la pala; la foto no sería honesta. | Descartado |

## 5. Decisiones del usuario

- **U1 (2026-12-16).** La evidencia es una **foto obligatoria del estado del daño** por cada daño trabajado y no concluido ese día. No basta con las fotos que ya se tomaron en los procesos.
- **U2 (2026-12-16).** La foto se pide **al registrar *Fin de trabajo en WTG*** (enfoque A).
- **U3 (2026-12-16).** Si al salir del parque falta una foto de avance, la app **deja salir con un motivo obligatorio**. Ese día del daño queda marcado "sin evidencia" para el coordinador. No se bloquea de forma absoluta.

## 6. Diseño

### 6.1 Qué es "un daño trabajado hoy"

Un daño cuenta como trabajado si, en la fecha del reporte abierto y en la zona horaria del proyecto, ocurrió en el teléfono cualquiera de estas cosas sobre él:

- una foto de proceso (`repair_photos.capturedAt`);
- un guardado de campos o un cambio de estado de un proceso (`process_runs.updatedAt`);
- un consumo de material (`material_usages.recordedAt`).

**Daño abierto** significa que no está concluido: `DamageView.concluded == false`. Un daño que se concluyó hoy **no** pide foto de avance, porque las fotos de sus procesos ya lo prueban. Aun así queda registrado como trabajado hoy (§6.3, estado `CONCLUIDO`, sin foto).

### 6.2 El flujo en la torre

1. El técnico toma la foto del hito *Fin de trabajo en WTG* (no cambia).
2. **En proyectos de palas**, la app calcula los daños de esa torre trabajados hoy.
   - Si **todos** están concluidos, o no hubo ninguno, la torre queda como concluida o no según §6.5 y no se pide nada más.
   - Si hay daños abiertos, se abre la hoja **"Avance del día"**, que reemplaza la pregunta "¿WTG concluido?".

```
Avance del día · WTG 206
Daños que quedan abiertos hoy:

  Pala B · Daño B-2 · Medio · LE
  Hoy: de 5 a 7 de 12 · queda en 8. Laminado
  Estado: (●) En curso  ( ) Esperando curado
          ( ) Detenido por clima  ( ) Detenido por material  ( ) Otro
  [ Tomar foto de cómo quedó ]      ✓ foto tomada 17:42
  Comentario (opcional) ________

  Pala A · Daño A-1 …   [ Tomar foto ]  (pendiente)

  [ Guardar ]   [ Después ]
```

3. **Contenido de cada renglón:**
   - El **proceso en que queda** lo calcula la app: es el proceso actual, el primero sin resolver. Se muestra sin editar.
   - El **estado** es obligatorio:
     - `EN_CURSO` (por defecto);
     - `ESPERANDO_CURADO`;
     - `DETENIDO_CLIMA`;
     - `DETENIDO_MATERIAL`;
     - `OTRO`, que exige un comentario de al menos 10 caracteres.
   - La **foto** es obligatoria. Se toma solo con la cámara, igual que las demás: marca de agua, GPS, `sha256`, reloj monotónico y conteo de arranques. Se puede repetir mientras el reporte esté abierto; la última foto reemplaza a la anterior en el registro, y la anterior se conserva en el respaldo.
   - El **comentario** es opcional; máximo 500 caracteres (`CommentRules`).
4. **Guardar** exige foto y estado en **todos** los renglones. Si falta alguno, la hoja lo marca y no cierra.
5. **Después** cierra la hoja sin guardar los renglones incompletos. Los daños pendientes aparecen en la lista del día como *"Falta avance: B-2"*, y desde ahí se puede volver a la hoja.
6. Si el técnico vuelve a la misma torre ese día, el siguiente *Fin de trabajo en WTG* vuelve a mostrar la hoja, con lo ya capturado. El registro de ese día **se actualiza**, no se duplica.

### 6.3 Cierre de la jornada

- Al registrar `SALIDA_PARQUE` en un proyecto de palas, la app revisa que cada daño abierto trabajado hoy tenga su registro de avance con foto.
- Si falta alguno, detiene la salida con el aviso **`DIA-AVANCE-01`**: "Falta la foto de avance de: B-2 (WTG 206)." El aviso ofrece dos salidas (U3):
  - **Tomar foto:** abre la hoja de esa torre.
  - **Salir sin foto:** pide un motivo obligatorio, de al menos 10 caracteres, por cada daño faltante. Guarda el registro sin foto, con `noPhotoReason` y el estado que tenía el daño (por defecto `EN_CURSO`), y deja continuar la salida.
- La lista del día, la etiqueta del daño y el registro enviado marcan ese día como **"sin evidencia"**, para que el coordinador lo vea.
- Un proceso incompleto nunca bloquea.
- El **día incompleto automático** (un reporte abierto de una fecha pasada que pasa a `INCOMPLETO`) no cambia: sigue sin bloquear el día nuevo. Los avances que faltaron quedan sin foto, y el coordinador los verá como faltantes.

### 6.4 Avance visible

- **Lista de daños y encabezado del daño:**
  - un daño abierto con algún registro dice *"En curso desde 14/dic · 2 jornadas"*. La fecha es la del primer registro, y las jornadas son el número de fechas distintas con registro;
  - un daño concluido dice *"Concluido el 16/dic · 3 jornadas"*.
- **Lista del día (palas):** bajo cada torre aparece el resumen de sus daños, por ejemplo *"B-2: de 5 a 7 de 12 · Esperando curado"*.
- **"De X a Y":**
  - `Y` es la cuenta de procesos resueltos al guardar el avance (`doneCount`).
  - `X` es la `Y` del registro anterior de ese daño, o 0 si no hay.

### 6.5 "¿WTG concluido?" derivado

- En proyectos de palas ya **no se pregunta**.
- Al registrar *Fin de trabajo en WTG*, la app guarda `turbine_outcomes.wtgConcluded`:
  - `true` si **todos** los daños de esa torre que la app conoce están concluidos;
  - `false` en cualquier otro caso.
- Así se mantiene el campo `wtg_concluded` que espera el contrato.
- En mantenimiento no cambia nada.

### 6.6 Datos (Room v5)

Tabla nueva **`damage_day_progress`**, un renglón por daño y reporte diario:

| Campo | Tipo | Nota |
|---|---|---|
| id | UUID | `UUIDv5(damageId, reportId)`: un solo registro por daño y día |
| damageId, projectId, turbineId | UUID | |
| reportId | UUID | → `daily_reports` |
| reportDate | LocalDate | |
| processIdAtClose | Int? | proceso actual al guardar; null si ya concluyó |
| doneCountAtClose | Int | 0–12 |
| state | enum | `EN_CURSO`, `ESPERANDO_CURADO`, `DETENIDO_CLIMA`, `DETENIDO_MATERIAL`, `OTRO`, `CONCLUIDO` |
| comment | String? | |
| photoId, photoLocalPath, photoThumbPath, photoSha256 | | null solo si `state = CONCLUIDO` o hay `noPhotoReason` |
| noPhotoReason | String? | motivo al salir sin foto (U3); "sin evidencia" |
| photoCapturedAt, photoCaptureElapsedMs, photoCaptureBootCount, photoWatermarkText, gpsLat, gpsLon, gpsAccuracyM | | igual que las demás fotos |
| recordedBy | UUID | quien guardó |
| recordedAt, updatedAt | Instant | |

- **Migración `MIGRATION_4_5`:**
  - genera `schemas/5.json`;
  - agrega el índice único (`damageId`, `reportId`).
- **Fotos:**
  - Ruta en Storage: `field-photos/{projectId}/{damageId}/avance/{photoId}.jpg`.
  - Las fotos entran a `knownPhotoPaths`, para que el reconciliador de huérfanas no las toque.
  - El respaldo público tiene un tipo nuevo `DAMAGE_PROGRESS_PHOTO`, en la carpeta `.../Daño B-2/Avance`.
  - El borrador de foto se marca como usado dentro de la misma transacción, igual que en los consumos de material.
- **Bandeja de envío:** entidad nueva `damage_day_progress`, con llave `id` y dependiente de `daily_reports`. En el servidor sería la tabla `public.damage_day_progress`; hay que agregarla al documento de tablas de la app que recibe el colega.
- **Errores nuevos en `errors.xml`:**
  - `DIA-AVANCE-01`: falta la foto de avance al salir del parque;
  - `AVA-FOTO-01`: no se puede guardar sin foto;
  - `AVA-COM-01`: el estado `OTRO` exige un comentario;
  - `AVA-MOT-01`: el motivo para salir sin foto es obligatorio (mínimo 10 caracteres).
- **Edición:** el registro se puede editar mientras el reporte del día esté `ABIERTO`. Después queda de solo lectura.

### 6.7 Ayudante

- La hoja aparece a quien registra *Fin de trabajo en WTG*, que es el Principal.
- El Ayudante no la ve.
- Las fotos del Ayudante sobre el daño sí cuentan para decidir si el daño se trabajó hoy.

### 6.8 Decisiones del diseñador tras la revisión (corregibles)

- **D1. Torre sin daños conocidos.**
  - Si la app no conoce ningún daño de esa torre, sigue preguntando a mano "¿WTG concluido?", como hoy.
  - Si conoce daños, `wtgConcluded = true` solo si **todos** están concluidos, incluidos los que no se trabajaron hoy. Si alguno sigue abierto, es `false`.
- **D2. Contrato.**
  - La carga de envío es el renglón de §6.6 sin las rutas locales (`photoLocalPath`, `photoThumbPath`), en camelCase, igual que las demás entidades. Se agrega `storagePath`.
  - La ruta de Storage de §6.6 es definitiva.
  - Un renglón `CONCLUIDO` sin foto se envía tal cual.
  - Al reemplazar la foto, el renglón conserva su `id` y cambia `photoId`; el servidor guarda la última.
- **D3. Quién escribe el registro `CONCLUIDO`.**
  - Lo escribe *Fin de trabajo en WTG* para los daños de esa torre concluidos hoy, aunque la hoja no se abra.
  - La revisión de `SALIDA_PARQUE` completa los que falten: los daños concluidos después del FIN de su torre, sin bloquear.
  - Si un daño se reabre el mismo día, deja de estar concluido y vuelve a pedir foto.
- **D4. Trabajo después del FIN.** La hoja se puede abrir desde la lista del día o desde el error, sin un FIN nuevo. `doneCountAtClose` y `processIdAtClose` se calculan al **guardar**.
- **D5. Qué cuenta como trabajado.** Cuenta solo lo hecho en este teléfono:
  - una foto de proceso capturada hoy (del Principal o del Ayudante);
  - un guardado de campos que cambió algo, o un cambio de estado de un proceso;
  - un consumo de material registrado hoy y no anulado.

  Abrir o consultar un proceso no cuenta, y lo que llega del servidor tampoco. El constructor debe asegurar que `process_runs.updatedAt` solo cambie con ediciones reales, o llevar una marca propia de "trabajado".
- **D6. Varios equipos en el mismo daño.** Se asume un solo equipo por daño y día. "X" y "jornadas" se calculan con los registros del teléfono. Si el servidor tiene registros de otro teléfono, el portal los reconcilia después.

## 7. Restricciones

- Todo funciona sin señal y se envía después. Las reglas de fotos son las mismas que las de las demás fotos de evidencia: solo cámara, con marca de agua, `sha256`, GPS, reloj monotónico y conteo de arranques.
- Nada se borra; una foto reemplazada se conserva en el respaldo.
- Solo el Xiaomi `PB7DVONJB6EQHANZ` para pruebas en teléfono.
- No se toca la base de producción.

## 8. Pruebas esperadas

- **Unitarias:**
  - detección de "trabajado hoy" por fotos, campos y consumos, en la zona horaria del proyecto;
  - un daño concluido hoy genera un registro `CONCLUIDO` sin foto;
  - "de X a Y";
  - `DIA-AVANCE-01` y sus botones;
  - el upsert del mismo día no duplica;
  - la migración v4→v5;
  - el derivado de `wtgConcluded`;
  - la entidad en la bandeja.
- **Roborazzi:** la hoja en vertical y horizontal (vacía, con una foto y con error), la lista del día con "Falta avance" y la etiqueta "En curso desde".
- **Xiaomi:**
  - dos días sobre el mismo daño;
  - "Después" y bloqueo en la salida;
  - sin red y luego con red.

## 9. Lo que queda al constructor

- La forma exacta de los componentes de Compose y en qué pantalla vive la hoja: reutilizar `CampoSheet`.
- La forma de calcular "trabajado hoy": consulta SQL o en memoria.
- Los textos finales de los errores, dentro del tono de `errors.xml`.
