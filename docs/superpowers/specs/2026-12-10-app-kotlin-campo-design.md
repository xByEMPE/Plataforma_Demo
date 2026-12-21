# App de campo Kotlin (reemplazo de Rollout) — diseño

**Fecha:** 2026-12-10 · **Estado:** borrador para aprobación · **Fase del plan maestro:** F4 (`docs/superpowers/plans/2026-12-09-roadmap-adecuacion-plataforma.md`)
**Documento hermano:** `2026-12-10-datos-app-portal-design.md` (campos de la base y lo que lee el portal)
**Insumos:** `C:\Users\airsc\Documents\REA VND\` → `context.md`, `Analisis_Rollout_v2.12.24.md` (hallazgos C1–C14), `Esquema_BD_App_Kotlin.md`, `esquema_rollout.sql` v2, `bocetos/` (pantallas aprobadas para el cliente)

---

## 1. Intención

La app actual del proveedor (Vindgroup Rollout v2.12.24, React Native) falla en campo y el proveedor no la corrige. Las tres quejas principales:
1. "El reporte anterior no quedó cerrado" aunque el técnico lo cerró y guardó, y no lo deja iniciar el día nuevo.
2. "No puedo seleccionar mi rol" (reparador / auxiliar).
3. Errores que no dicen la causa.

Las tres tienen causa en el código del proveedor (C1–C4, C11; ver `Analisis_Rollout_v2.12.24.md`). La app nueva las corrige de raíz y además:
- registra la jornada de **mantenimiento** (la app actual solo sirve bien para reparación de palas, C12–C14);
- calcula las horas con las reglas de Vindgroup (validadas con el reporte real de El Porvenir del 25/11);
- sincroniza con el portal web (Blade Platform) para que planners, supervisor, coordinador y Calidad vean el avance, las evidencias y los reportes diarios y semanales.

**Éxito:** un equipo trabaja un día completo sin señal, cierra con firma, y al recuperar señal el portal muestra el reporte con los mismos totales que vio el técnico, sin duplicados y sin mensajes sin causa.

## 2. Objetivos
- Offline-first: todo se captura sin internet; la sincronización es automática y visible.
- Un reporte diario **por equipo** por día. Los integrantes son los que el planner asignó a ese equipo en el proyecto.
- La app muestra siempre el siguiente paso y resalta en rojo lo que falta.
- Cada error dice qué pasó, por qué y qué hacer. Lleva un botón para corregirlo y un código de soporte.
- Horas idénticas en app, base y PDF, al minuto.
- Funciona fluido en gama baja/media (referencia: Redmi Note 11, Android 11+).

## 3. No objetivos (v1)
- Checklist de mantenimiento: se definirá en el portal más adelante.
- Captura web de reparaciones (F6, en el portal).
- HSE (RS/PT/JSA/SV): se captura en el portal (F10).
- Planeación/Gantt.
- iOS.

## 4. Anti-objetivos (aunque funcione, sería un fracaso)
- Que un día cerrado y firmado vuelva a aparecer como "no cerrado".
- Que alguien se quede sin poder tomar su rol sin saber por qué ni a quién acudir.
- Que reenviar datos duplique eventos, fotos u horas.
- Que la hora de una evidencia se pueda editar a mano.
- Que la app toque o rompa lo que hoy funciona en la base (tablas `public.*` y la app del proveedor, mientras conviven).

## 5. Restricciones
- Android 11+ (API 30), Kotlin, Android Studio. Entorno verificado: Android Studio con JBR 25, SDK con platforms 34/37 y build-tools 34/36.
- Base: Supabase (Postgres 17), proyecto de pruebas `tddtfhmkjlpbcqtahcgf`. Todo lo que escribe la app va al esquema nuevo `rollout`. De `public.*` solo lee.
- Proyecto canónico: `public.projects_backoffice`. Equipos e integrantes: `public.project_teams` y `public.project_technicians`.
- La app no maneja "tareas": descarga lo que define el proyecto según su línea de servicio (decisión D9).
- No hay firma desde el portal ni cierre sin firma.

## 6. Enfoques considerados
| Enfoque | Qué implica | Por qué sí / no |
|---|---|---|
| **A. App nativa Kotlin offline-first que escribe a `rollout` (elegido)** | Compose + Room + cola de sincronización propia; el portal lee vistas de `rollout` | Control total del cierre, los roles y los errores, que son las tres quejas. Rinde bien en gama baja. Es la decisión del plan maestro (F4). |
| B. Corregir o seguir con la app del proveedor | Depender del proveedor | Las fallas están en su lógica central (C1–C11) y no las atiende. |
| C. Capturar desde el portal web (PWA) | Una sola base de código | La cámara, el GPS, el reloj monotónico, el trabajo sin señal y el segundo plano son frágiles en el navegador. La captura en torre necesita algo más robusto. |

## 7. Decisiones ya tomadas por el usuario
1. **Flujo según el servicio.** Cada proyecto tiene una línea (Palas o Mantenimiento). Un técnico puede tener proyectos de las dos líneas y la app se adapta **por proyecto**.
2. **Reparación de palas:** igual que la app actual (eventos con foto de inicio y de fin, 12 procesos, Calidad, apoyo del auxiliar).
3. **Mantenimiento:** jornada por hitos, cada uno con su foto. **La hora de la foto es la hora oficial del hito.**
   - Flujo: llegada a parque → llegada a subestación → [llegada a torre → fin de trabajo WTG] × n → regreso a subestación → salida de parque.
   - Standby y comida son pares inicio/fin con foto.
4. **Reglas de horas:** ver la sección 11.
5. **Reporte diario por equipo** (2026-12-10). Lo integran quienes el planner asignó a ese equipo en el proyecto.
6. **Roles.**
   - Cada equipo tiene un reparador (Técnico Principal) y un auxiliar (Ayudante).
   - El rol se elige en sitio antes de iniciar el día y se conserva entre días.
   - No se puede cambiar con la jornada en operación.
   - Solo se cambia en "Cambiar rol": con internet y con ambos técnicos cerrando sesión.
   - No existe "tomar el rol con motivo".
   - El responsable, el supervisor o el planner de palas puede cambiar roles desde el portal.
7. **Cierre del día.**
   - Requiere la firma del técnico líder o del encargado de parque, dibujada en un lienzo.
   - La firma se guarda en el teléfono y se envía al servidor; con eso el día queda cerrado por completo.
   - No hay "cerrar sin firma".
8. **Splash y primer inicio.**
   - Splash de ~8 s con el logo, "VIND GROUP" y una animación eólica. Siempre completa, no se puede saltar; la carga corre en paralelo.
   - Sin datos descargados, aparece la pantalla "sin datos" que pide iniciar sesión.
   - Al iniciar sesión se descargan el perfil y los proyectos.
9. **Bocetos aprobados para presentar:** `REA VND/bocetos/` (01 splash, 02 generales y mantenimiento, 03 reparación de palas).

## 8. Arquitectura

```
UI (Jetpack Compose, Material 3, una Activity, Navigation Compose)
  └─ ViewModels (StateFlow)
      └─ Repositorios (una sola fuente de verdad: Room)
          ├─ Room (SQLite): catálogos descargados + captura + bandeja de salida (outbox)
          ├─ Motor de horas (Kotlin puro, sin Android) ← probado con casos reales
          ├─ Cámara (CameraX) + marca de agua + reloj
          └─ Sincronización (WorkManager) ⇄ Supabase (supabase-kt: Auth, Postgrest, Storage)
```

- **Módulos Gradle:**
  - `:app`: UI y navegación.
  - `:core:data`: Room, repositorios y sincronización.
  - `:core:hours`: motor de horas, puro y probable en la JVM.
  - `:core:camera`.
  - `:core:ui`: tema VIND (azul #0b1f3a, amarillo #FECA36) y componentes.
- **Inyección de dependencias:** Hilt.
- **Serialización:** kotlinx.serialization.
- **Fechas:** java.time. Se guarda en UTC y se muestra en la zona del proyecto (`America/Mexico_City` por defecto).
- **Sesión:**
  - El token de Supabase se cifra con Android Keystore (EncryptedSharedPreferences/DataStore cifrado). Esto corrige el token en texto plano de la app actual.
  - La sesión dura mientras el refresh token sea válido.
  - Cerrar sesión sin internet está permitido, pero se avisa que el cambio de rol necesita red.

## 9. Pantallas y navegación

Las pantallas y su aspecto están en los bocetos. Todas siguen la misma regla: **encabezado con el siguiente paso, lista de pasos con ✓ / pendiente / ✗ en rojo, y un solo botón principal**.

| # | Pantalla | Qué hace |
|---|---|---|
| 1 | Splash | 8 s siempre completos. Mientras tanto: abre Room, revisa la sesión y, si hay red, arranca la sincronización. |
| 2 | Sin datos / Inicio de sesión | Correo y contraseña de Supabase Auth. Luego descarga paso a paso: perfil → proyectos → equipos e integrantes → torres → en palas, daños, procesos y campos de proceso. Los errores tienen código (p. ej. `AUTH-NET-01` sin internet). |
| 3 | Mis proyectos | Solo los proyectos en ejecución marcados "Usa app nueva" donde el técnico está asignado y activo. Cada tarjeta lleva una etiqueta Palas/Mantenimiento, el equipo, el rol actual y el estado de hoy. |
| 4 | Inicio del día (por proyecto) | Si el día anterior quedó abierto, el **único** botón es "Completar y firmar el cierre de ayer". Si no hay rol, se elige rol. Si no, "Iniciar jornada" (primera foto). |
| 5 | Elegir rol | Principal / Ayudante con el nombre de quien lo tiene. Si el rol está ocupado, dice quién lo tiene y qué hacer: "Cambiar rol" o pedirlo al supervisor/planner. Requiere red la primera vez en el proyecto. |
| 6 | Jornada de mantenimiento | Línea de tiempo de hitos. El botón grande es el siguiente hito. "Standby" y "Comida" como acciones secundarias. Al elegir torre se elige la WTG de las asignadas. |
| 7 | Jornada de palas | Eventos (traslado, trabajo en WTG, comida, standby, salida) con foto de inicio y de fin. Daños por pala y 12 procesos con mínimo 10 fotos. Calidad y rechazos. "¿WTG concluido?" al cerrar un trabajo. |
| 8 | Apoyo del auxiliar (palas) | El auxiliar toma evidencias para el técnico. El técnico las aprueba o rechaza con comentario. |
| 9 | Cerrar el día | Resumen de horas del día (columnas del PDF) y Total Gral × integrantes. Lista de lo que falta, en rojo. Botón "Pasar a firma". |
| 10 | Firma de cierre | Elegir Técnico líder / Encargado de parque, nombre y firma en lienzo (con "Borrar"). Botón "Firmar y cerrar el día". |
| 11 | Cambiar rol | Explica los requisitos (internet, sin jornada en operación, ambos cierran sesión) y muestra qué falta ("Falta que Juan P. cierre sesión"). Indica que el responsable, el supervisor o el planner puede hacerlo desde el portal. |
| 12 | Sincronización | Pendientes por enviar, último envío correcto y errores con código, causa, solución y botón "Reintentar"/"Corregir". |
| 13 | Perfil | Datos del colaborador, versión, "Copiar código de soporte", cerrar sesión. |

**Splash, pantalla "sin datos" e inicio de sesión:** como en el boceto 01. La sesión y los catálogos quedan en el teléfono; sin red, la app abre directo en "Mis proyectos".

## 10. Reporte diario por equipo

- **Identificador determinista.** `report_id = UUIDv5(espacio_VIND, project_id + "|" + team_id + "|" + fecha_local)`.
  - El reparador y el auxiliar calculan el mismo id sin red, así que cada uno escribe en el mismo reporte.
  - Reenviar nunca duplica.
  - El candado "uno por equipo y día" lo garantiza la base (`unique(project_id, team_id, report_date)`).
- **Integrantes.**
  - Al abrir el día se congela la lista de integrantes en `daily_report_crew`. Son los registros de `project_technicians` de ese equipo, activos y con la fecha dentro de su `start_date`–`end_date`.
  - `technician_count` = número de integrantes; con él se multiplica el Total Gral.
  - Ver el pendiente P1 sobre ausencias.
- **Quién captura qué.**
  - El **Principal** lleva la línea de tiempo oficial del equipo: hitos o eventos que definen las horas.
  - El **Ayudante** registra sus evidencias y apoyos en el mismo reporte (`recorded_by`), pero **no** mueve las horas del equipo.
- **Estados locales:**
  - `ABIERTO`
  - `FIRMADO_PENDIENTE`: firmado en el teléfono, falta enviar.
  - `CERRADO`: el servidor confirmó.
- **Regla del día nuevo** (corrige la queja 1):
  - Si ayer está `FIRMADO_PENDIENTE`, el día nuevo **sí** se puede iniciar. La firma existe; solo falta enviarla y la sincronización sigue en segundo plano.
  - Si ayer está `ABIERTO`, la app lleva directo a completarlo y firmarlo. Dice exactamente qué falta, por ejemplo "Falta la foto de salida de parque".
  - El estado "cerrado" del servidor siempre gana sobre el del teléfono: si el servidor dice CERRADO, el teléfono lo adopta.
  - Ya no existen los 4 puntos de cierre locales de la app actual ni "reabrir".
- **Cierre atómico:**
  1. La firma se sube al Storage.
  2. La app llama al RPC `rollout.close_daily_report(report_id)`.
  3. El RPC valida en una sola transacción: firma subida, fotos subidas, totales coherentes. Solo entonces marca `CLOSED`.
  4. Si algo falta, el RPC responde con un código, por ejemplo `SYNC-FIRMA-01`, y la app lo explica.

## 11. Motor de horas (`:core:hours`)

Entrada: la línea de tiempo del Principal (horas exactas de las fotos), `planned_minutes`, si el día es no laborable y `technician_count`. Salida: los tramos (`segments`) y los totales (`time_totals`), exactamente como se guardan en la base.

**Reglas acordadas:**
1. **Jornada ordinaria = horas planeadas del día** (48 h ÷ 5 = **9:36**). Es una ventana de reloj que empieza en la evidencia de inicio y corre hasta la evidencia de cierre en el mismo punto. La comida **no** recorre la ventana.
2. **Fuera de la jornada ordinaria** (después de las 9:36, o todo el día si es no laborable):
   - trabajo y traslado van a **HRS. EXTRA**, sin etiqueta especial;
   - el standby va a **Standby fuera de jornada**, que no es hora extra.
3. **Comida:** aparece en el PDF con hora de inicio y fin. No suma en ninguna columna ni en el total.
4. **Semana:** tiempo extra semanal = suma de las HRS. EXTRA de cada día.
5. **Redondeo:**
   - Cada hora de evidencia se redondea al minuto (≥30 s sube).
   - Los tramos se miden entre horas ya redondeadas, encadenados sin huecos.
   - Así, la suma de las columnas en HH:MM = total exacto.
6. **Total Gral** = cada columna × integrantes del equipo (horas-hombre).
7. **Tramo partido:** un tramo que cruza el fin de la jornada ordinaria se parte en dos filas con el mismo `pdf_row`, y en el PDF sigue siendo un solo renglón.

**Casos de prueba obligatorios** (pruebas unitarias en la JVM; deben coincidir al minuto con la base y con el PDF del portal):
- **El Porvenir 25/11:**
  - Llegada 07:36:45 → 07:37. Salida 17:33:00 → 17:33.
  - Traslado 0:57 · efectivas 8:39 · extra 0:20 = **9:56** por técnico.
  - Con 3 técnicos: **29:48** Total Gral.
- **Sintético con comida y standby:**
  - Inicio 07:01; fin de la jornada ordinaria 16:37.
  - 00:48 / 08:03 / 01:51 / 00:25 = 11:07.
- **Casos borde:**
  - día no laborable (todo es extra o standby fuera de jornada);
  - comida que cruza el fin de la jornada ordinaria;
  - standby que cruza el fin de la jornada ordinaria;
  - segundos :29 y :30;
  - reloj del teléfono cambiado a mitad del día (se detecta con el reloj monotónico y genera una alerta, no un cálculo distinto).

## 12. Cámara, reloj y evidencias
- **Cámara:** CameraX solo con la cámara. La galería se permite solo con motivo (`from_gallery` + `gallery_reason`), y queda registrado.
- **Marca de agua obligatoria en todas las fotos:** proyecto, WTG, hito o evento, fecha y hora, coordenadas, técnico. `watermark_applied` siempre se guarda; esto corrige C9.
- **Hora oficial = `captured_at`** (reloj del teléfono al disparar). Además se guardan:
  - `capture_elapsed_ms` (reloj monotónico), para detectar si cambiaron la hora;
  - `gps_time`, si hay señal;
  - coordenadas y precisión.
- **Imágenes:**
  - Se comprimen a JPEG de ~1600 px de lado mayor, con calidad 80.
  - Se genera una miniatura de 320 px para el portal.
  - Se calcula `sha256` para no subir dos veces.
- **Subida:** primero el archivo a Storage (`field-photos/{project_id}/{report_id}/{photo_id}.jpg`) y después la fila con `storage_path`.
- **Mínimos:** en palas, mínimo 10 fotos por proceso y al menos 1 por evidencia, como hoy (C8). La regla viene del portal, no fija en el código.

## 13. Sincronización
- **Bandeja de salida en Room.**
  - Cada cambio genera una entrada con `entity`, `entity_id`, `op` (upsert), `depends_on`, `attempts`, `next_attempt_at`, `last_error_code` y `state`.
  - Todo es *upsert* por UUID generado en el teléfono, así que es idempotente.
- **Orden de envío:**
  1. `role_assignments`
  2. `daily_reports` + `daily_report_crew`
  3. archivo de foto → fila de `photos`
  4. `milestones` / `events`
  5. `process_runs`
  6. `segments` + `time_totals`
  7. firma (archivo → fila)
  8. `close_daily_report`
- **Cuándo corre:**
  - WorkManager con restricción de red;
  - al volver la señal;
  - al abrir la app;
  - al pulsar "Sincronizar ahora".
  - Los reintentos usan espera exponencial (30 s → 30 min).
  - Los errores 4xx no se reintentan solos: se muestran con su código y su solución.
- **Descarga (portal → app):**
  - Al iniciar sesión y en cada sincronización: proyectos, equipos, integrantes, roles vigentes, torres asignadas y estado de cierre de los últimos 7 días.
  - En palas, además: daños, procesos, campos de proceso y rechazos de Calidad.
  - Es incremental por `updated_at`.
- **Bitácora:** `action_log` registra pantallas y acciones clave, igual que la telemetría actual. Sirve de evidencia en caso de disputa.

## 14. Roles (corrige "no puedo seleccionar mi rol")
- El candado vive en la base. Índices únicos parciales:
  - un titular por rol, equipo y proyecto;
  - un rol por persona y proyecto.
- Tomar un rol requiere red. La app nunca pone "ocupado" por un error de red (C2). Muestra `ROL-NET-01`: "Sin conexión para confirmar tu rol. Conéctate y reintenta."
- Si el rol está ocupado, se muestra quién lo tiene y dos salidas: "Cambiar rol" (si es tu compañero de equipo) o "Pedir al supervisor/planner" (cambio desde el portal, `release_reason = ADMIN`).
- **Cambiar rol:**
  1. Uno solicita el cambio (`role_change_requests`).
  2. Cada técnico cierra sesión con internet, lo que libera su rol.
  3. Al volver a entrar, cada uno elige su nuevo rol.
  - La app muestra qué falta en cada paso.
- No se puede cambiar el rol con una jornada `ABIERTO` (trigger en la base).

## 15. Errores
- **Formato fijo de cada error:**
  - título (qué pasó);
  - causa (por qué);
  - solución (qué hacer);
  - botón de acción;
  - código de soporte copiable: `AREA-CAUSA-NN` + id corto del dispositivo.
- **Catálogo inicial:**
  - `AUTH-NET-01`, `AUTH-CRED-01`
  - `ROL-NET-01`, `ROL-OCUPADO-01`, `ROL-JORNADA-01`
  - `DIA-ABIERTO-01`, `DIA-FALTA-FOTO-01`
  - `SYNC-FIRMA-01`, `SYNC-FOTO-01`, `SYNC-RLS-01`
  - `HORA-RELOJ-01`
  - `QC-REJ-NN`
  - Se completa en el plan.
- Nunca se muestra un error de librería crudo. Si no se reconoce, sale `GEN-00` con el código de soporte y se guarda en `action_log`.

## 16. Rendimiento en gama baja
- R8 con minificación y optimización. Baseline Profiles para el arranque y para la pantalla de jornada.
- Listas perezosas (LazyColumn) y miniaturas en lugar de fotos completas.
- Las fotos se procesan en segundo plano (Dispatchers.IO), con un solo encode por foto.
- Meta: arranque en frío < 2 s sin contar la splash, foto → siguiente paso < 1 s y APK < 25 MB.

## 17. Seguridad
- RLS en todas las tablas de `rollout`:
  - el técnico ve y escribe solo los reportes de sus equipos;
  - el portal lee según el rol.
  - Las políticas se definen en el documento de datos.
- Storage privado; el portal usa URLs firmadas.
- No se guardan contraseñas. El token se cifra con Keystore.

## 17b. Reglas del reporte compartido (llamadas del diseñador tras la revisión; el usuario puede corregirlas)
1. **Solo el teléfono del Principal** abre el día (crea la fila de `daily_reports` y `daily_report_crew`), lleva la línea de tiempo oficial, cierra y firma.
   - El Ayudante y los demás integrantes escriben solo hitos, eventos y fotos con `counts_for_hours = false`.
   - Si el reporte aún no existe en el servidor, lo del Ayudante espera en su bandeja de salida (`depends_on`) y se envía cuando el Principal sincroniza.
   - Al Ayudante **no** se le bloquea el día nuevo, porque el cierre no depende de él.
2. **Evidencias del Ayudante que llegan después del cierre:**
   - se aceptan como **anexo tardío** (`late_after_close = true`, se calcula en la base);
   - no cambian horas ni firma y no reabren el día;
   - el portal las muestra marcadas.
   - Así no se pierde nada y el día no vuelve a "no cerrado".
3. **Integrantes además de Principal y Ayudante** (equipos de 3 o 4):
   - Si los dos roles ya están ocupados, la app asigna "Integrante" sin mostrar un error.
   - El integrante ve la jornada en modo lectura y puede tomar evidencias de apoyo.
   - Nunca ve "rol no disponible".
4. **Teléfono del Principal perdido o descompuesto con el día ABIERTO:**
   - Única excepción a "no cambiar rol en operación": el supervisor, el planner o el responsable reasigna al Principal desde el portal (`release_reason = ADMIN`).
   - El teléfono del nuevo Principal descarga lo que ya estaba en el servidor y continúa.
   - Las fotos que no se sincronizaron se pierden con el teléfono; queda constancia en `action_log`.
5. **Autoridad de las horas:**
   - Las calcula la app (motor Kotlin). La base solo valida coherencia con sus checks (suma de columnas = total, ventana ordinaria).
   - **Después de la firma, nadie modifica las horas.** Las correcciones van como comentario en el PDF.
   - `computed_by = 'PORTAL'` se elimina. Hay un solo motor.
6. **Proyecto sin jornada configurada:**
   - Si falta `daily_work_minutes`, se usa `work_hours_per_week / work_days_per_week`, siempre que dé entre 6 y 12 h.
   - Si no, la app bloquea con `PROY-HORAS-01`: "El proyecto no tiene jornada configurada; pide a tu planner que la capture". El portal lista esos proyectos.
7. **Técnico en dos proyectos o equipos el mismo día:** no se bloquea; puede ser legítimo. La vista `v_crew_conflicts` avisa al planner.
8. **Alcance del plan:** se harán dos planes.
   - **(1)** esquema `rollout` v3, RLS, Storage y app Kotlin;
   - **(2)** pantallas del portal para la fase F5 (reportes, comentarios, semanal, PDF, cambio de rol por ADMIN). Este plan va después y usa las vistas del (1).

## 18. Lo que queda al implementador
- Estructura interna de paquetes, nombres de clases y librerías menores (Coil para imágenes, la librería del lienzo de firma).
- Textos exactos de los errores, siguiendo el formato de la sección 15.
- Diseño fino de componentes, partiendo de los bocetos.

## 19. Decisiones del usuario tras la revisión (2026-12-10)
- **Solo proyectos nuevos.**
  - La app trabaja únicamente con proyectos creados en el portal nuevo y marcados "Usa app nueva" (`field_app = 'NUEVA'`).
  - Los proyectos en ejecución de hoy siguen en Rollout hasta que concluyan.
  - "Mis proyectos" filtra por esa marca.
- **Equipo completo siempre.** El reporte lleva a todos los integrantes asignados; las ausencias no se registran.
- **Equipos de 1 persona son válidos.** El técnico trabaja como Principal, sin Ayudante; Total Gral × 1.

## 20. Decisiones del usuario tras la revisión final (2026-12-10)

Prevalecen sobre lo dicho antes en este documento (§10, §12, §17b).

- **No se cierra un día después.** No existe camino para completar un día anterior.
- **Cierre:** al terminar (último hito REGRESO_SUBESTACION, sin standby ni comida abiertos) se captura la **firma del responsable** (rol y nombre) con horas preliminares; después la **foto de salida de parque** cierra el reporte: se calculan y guardan los tramos y totales y el reporte queda *firmado, pendiente de envío*. La salida sin firma se rechaza (`DIA-FIRMA-01`).
- **Día sin salida:** al cambiar la fecha local del proyecto queda **INCOMPLETO** automáticamente; no bloquea el día nuevo y lo revisa el coordinador en el portal. El contrato `rollout` v3 necesita el estado `INCOMPLETE` (pendiente P2).
- **No hay turnos que crucen la medianoche.**
- **Marca de agua:** solo parque eólico, WTG a trabajar (si aplica), número de daño (si aplica), equipo y fecha con hora. Sin GPS, sin técnico, sin actividad.
- **Reloj hacia atrás:** un hito con hora anterior al paso previo se rechaza (`HORA-ORDEN-02`) y se pide repetir la foto con la hora automática activada.
