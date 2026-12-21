# Contexto de sesión — Ingeniería inversa de Vindgroup Rollout

> Archivo para continuar el trabajo en otra sesión. Léelo primero y después lee `Analisis_Rollout_v2.12.24.md`, que es el informe completo.

## Objetivo del usuario
La app es de un proveedor contratado por la empresa del usuario. Tiene muchos fallos y el equipo del proveedor no los atiende. El usuario quiere entender, con evidencia técnica, cómo funciona:
- cómo se enlazan y sincronizan los proyectos según el rol asignado;
- la toma de evidencias;
- el registro de horas;
- las reglas y candados.

El resultado se usará para reclamarle al proveedor.

## Objetivo analizado
- Archivo: `Rollout v2_12_24_1.apk` (en esta carpeta)
- SHA-256: `d6e90a5f6791c50a8ab3944cc0234281fba5fc512b4c7e2126ea3a18e9acaf90`
- Paquete: `com.almasc.rolloutv2`, v2.12.24 (versionCode 2122401), minSdk 24 / targetSdk 36
- Stack: React Native + Expo. **Toda la lógica de negocio está en `assets/index.android.bundle`** (bytecode Hermes v96, 4.5 MB). El código Java del APK es solo de librerías.
- Backend: `https://demo.clevercloudapp.com/api/public/` (plataforma CleverCloud, tablas `TBL_CUSTOM_VINDGROUP_*`, multi-instancia)
- Funcionamiento offline-first: SQLite local con colas de sincronización.
- Nota: `https://github.com/morluto/rea` es la **herramienta** REA, no la app analizada.

## Archivos en esta carpeta
| Archivo | Qué es |
|---|---|
| `Analisis_Rollout_v2.12.24.md` | **Informe final**: resumen ejecutivo C1–C11, roles, horas, evidencias, sincronización, firma, endpoints, esquema SQLite, preguntas para el proveedor |
| `tools/hbc_strings.py` | Parser propio de la tabla de cadenas Hermes v96 → JSON |
| `tools/q.py` | Búsqueda por regex sobre ese JSON: `python -I tools/q.py hstr.json "<regex>" [maxlen]` |
| `context.md` | Este archivo |
| `Esquema_BD_App_Kotlin.md` | Diseño de la BD de la nueva app: tablas, mapeo de campos, flujos y reglas de horas (sección 5c) |
| `esquema_rollout.sql` | DDL v2 del esquema `rollout`: 16 tablas y 6 vistas, palas + mantenimiento + portal (propuesta, no aplicada) |
| `_extraido/` | `out.js` (descompilación), `schema.txt` (SQLite local), cadenas |
| `work/` | `index.android.bundle`, `hstr.json`, `payloads.tsv`, `jsapp/out.js` |

## Cómo regenerar los artefactos de trabajo
Estaban en el scratchpad temporal de la sesión anterior y pueden haberse borrado. Usa un directorio de trabajo propio, por ejemplo `work/`:

```powershell
# 1. Extraer el bundle del APK
New-Item -ItemType Directory -Force work | Out-Null
Add-Type -A System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead("$PWD\Rollout v2_12_24_1.apk")
[IO.Compression.ZipFileExtensions]::ExtractToFile(($z.Entries | ? FullName -eq "assets/index.android.bundle"),"$PWD\work\index.android.bundle",$true)
$z.Dispose()
```
```powershell
# 2. Tabla de cadenas (37 184 cadenas; los índices [n] del informe se refieren a esta tabla)
python -I tools\hbc_strings.py work\index.android.bundle work\hstr.json
```
```powershell
# 3. Descompilar (el usuario ya autorizó instalar hermes-dec; usar un venv aislado)
python -m venv work\hv
work\hv\Scripts\pip install hermes-dec
work\hv\Scripts\hbc-decompiler.exe work\index.android.bundle work\out.js
```
- Resultado: `out.js` de ~32 MB y ~800 000 líneas de pseudo-JS a nivel de registros. Tarda unos minutos; conviene lanzarlo en segundo plano.
- Las funciones conservan su nombre original (`// Original name: X`).
- **Los números de línea de abajo solo valen para esta misma versión de hermes-dec y este mismo APK.** Si no coinciden, ubica cada función por su nombre.
- Herramienta de apoyo: hay un servidor MCP `rea` disponible (`inspect_android_package`, etc.). Evidencia REA del manifiesto: `ev_17f805e067ef5ac6986e24a6b7afd995671153125d320ba46bb9c07b2c7d9be2`.

## Funciones clave en `out.js` (línea aproximada)
| Tema | Función / ubicación |
|---|---|
| Endpoints (objeto `ENDPOINTS`) | ~491515 |
| Estado de roles: con error marca ambos como ocupados | generador de `cargarEstadoRoles`, ~533300–533530 |
| Selección y asunción de rol; guardado solo en SQLite si no hay proyecto en “Ejecución” | `handleRoleSelection`, generador en ~533575 |
| Botón del rol bloqueado (`principalOcupado`) | `onPress`, ~536009 / ~536448 |
| Servicio `asumirRol` / `releaseRol` | ~538700–539050 |
| Única llamada a `release_rol` | `_releaseRoleOnServer`, ~620069. Se usa desde `_runChangeRoleFlow`, ~620155 |
| Logout solo local (`clearSession`) | `authService.logout`, ~478500–478590. `AppNavigator logout`, ~463000–463210 |
| Horas planeadas | `resolveProjectDailyWorkHours`, ~621200–621300 |
| Número de técnicos (por defecto 1) | `resolveProjectTechnicianCount`, ~620876 |
| Validación de jornada incompleta (faltante > 60 s) | generador `NewDailyReport`, ~646716–647250 |
| Firmar con actividades sin sincronizar | ~646461 |
| Candado de un reporte por día | `evaluateDailyReportNavGate`, ~623300–623573 |
| Mínimo de 10 fotos por proceso | ~751919–752100 |
| Marca de agua obligatoria (reporte diario) | `handlePhotoTaken`, ~669169 |
| Marca de agua opcional (evidencias de reparación) | `EvidenciasScreen`, ~768432 / ~769396 |
| Tipo de proyecto (reparación vs. mantenimiento) | `detectProjectType` ~621676, `isBladeRepairProject` ~621760, `supportsMultiWtgFlow` ~621831 |
| Descarga automática solo si servicio == "Reparación de palas" | `ensureTechnicianDataReady`, ~611857 |
| Checklist de mantenimiento de 15 pasos (código muerto) | `ProcessSelectionScreen` ~732195, `getMantenimientoData` ~745167 |
| Catálogo de WTG del ayudante (`preferGeneral = true`) | `handleRoleSelection` ~534118, servicio ~541147 |

Desde la sesión del 2026-12-08 también hay:
- `work/payloads.tsv`: claves que arma cada función.
- `Esquema_BD_App_Kotlin.md` y `esquema_rollout.sql`: propuesta de BD para la app Kotlin. No está aplicada.
- REA no soporta Hermes v96: tanto `open_binary` como `analyze_javascript_application` fallan.

Consejo para leer `out.js`: filtra el ruido con `grep -vE "^case |undefined;$|^\s*r[0-9]+ = r[0-9]+;$"` y busca cadenas, propiedades `\.[A-Za-z_]{5,}` y comparaciones.

## Hallazgos confirmados en el código
- **C1** — Cerrar sesión NO libera el rol en el servidor. Solo “Cambiar rol” (con internet) llama a `release_rol`. La app afirma lo contrario en su mensaje.
- **C2** — Si falla `obtener_estado_actual`, la app pone `principalOcupado` y `ayudanteOcupado` en `true`: nadie puede tomar rol.
- **C3** — Un rol está ocupado si `IdTecnicoPrincipal` (o `IdTecnicoAyudante`) no es nulo y es distinto del técnico actual. La decisión final la toma el servidor en `asumir_rol`.
- **C4** — Sin proyecto en estado “Ejecución”, el rol se guarda solo en el teléfono.
- **C5** — Faltante = horas planeadas × 3600 − (último fin − primer inicio − MEAL). Si el faltante es mayor de 60 s se pide justificarlo, una sola vez, como STANDBY con `jornada_incompleta`. Los standby y los huecos sin eventos cuentan como jornada cubierta.
- **C6** — Si el proyecto no tiene horas planeadas, no hay validación de jornada.
- **C7** — Si falta el número de técnicos, H.H. usa 1.
- **C8** — El mínimo de 10 fotos por proceso está fijo en el código, y además se exige al menos 1 foto por evidencia.
- **C9** — La marca de agua es obligatoria en el reporte diario, pero se omite si falla en las evidencias de reparación.
- **C10** — Se puede “Firmar de todas formas” aunque haya actividades con error de sincronización.
- **C11** — El candado de un reporte por día usa `ID_PROYECTO + ID_TECNICO + FECHA`. Motivos de rechazo: `closed_local`, `duplicate_day_server`, `signed_server`. Sin red depende del estado local (inferido).
- **Otros:**
  - backend `demo.` en producción;
  - instancia 47 fija en el código;
  - datos “mock” como respaldo;
  - token guardado en texto plano en SQLite;
  - correo del firmante limitado a 30 caracteres;
  - fallos de sincronización conocidos (CLOSE_EVENT sin HORA_FIN, varios eventos abiertos, reintentos que duplican);
  - la bitácora `telemetria/acciones` registra cada acción del usuario y se le puede pedir al proveedor como evidencia.

- **C12** — La app solo distingue dos tipos de proyecto: si el texto contiene “reparaci”, es reparación de palas; todo lo demás es “Mantenimiento General”.
- **C13** — El checklist de mantenimiento (15 pasos) es código muerto: el menú nunca se muestra y no hay endpoint para guardarlo.
- **C14** — La descarga automática de aerogeneradores, palas y daños solo ocurre si el servicio es exactamente “Reparación de palas”. Hay 3 reglas distintas para decidir si un proyecto es de reparación. En la base de pruebas hay 81 proyectos en ejecución y solo 14 son de reparación de palas.

## Nueva app Kotlin: decisiones tomadas (2026-12-08/09)
**Objetivo:** reemplazar en campo la app del proveedor con una app nativa Kotlin (Android Studio) para Android 11+ (API 30), ligera para equipos tipo Redmi Note 11 y offline-first.

**Base de datos:** Supabase de pruebas `tddtfhmkjlpbcqtahcgf` (Postgres 17).
- Todo lo que captura la app va en un **esquema nuevo `rollout`**.
- De `public.*` solo se **leen** catálogos: `projects_backoffice`, `project_teams`, `collaborators`, `wind_turbines`, `services`, `repair_damages`, `repair_processes`, `repair_photo_types`.
- `public.projects` es de otra app (dron) y no se usa.
- Archivos de la propuesta: `Esquema_BD_App_Kotlin.md` (diseño) y `esquema_rollout.sql`. **No está aplicado ni probado.**

**Flujos según el servicio** (`rollout.service_profiles`, asignado en el backoffice):
- **Reparación de palas:** igual que la app actual (eventos, 12 procesos, Calidad, asistencia del ayudante).
- **Mantenimiento:** jornada por hitos, cada uno con su foto. **La hora de la foto es la hora oficial del hito.**
  - Flujo: llegada a parque → llegada a subestación → [llegada a torre → fin de trabajo WTG] × n → llegada a subestación (regreso) → salida de parque.
  - Standby y comida se registran como pares inicio/fin con foto.
- **Checklist:** no se incluye. Se definirá en el backoffice y se descargará a la app más adelante.

**Reglas de horas** (validadas con el reporte real “25-11 Reparación de palas P.E. El Porvenir”):
1. Jornada ordinaria = horas planeadas del día (48 h ÷ 5 = **9:36**), medida en **reloj** desde la evidencia de inicio hasta la de cierre en el mismo punto. Se respeta el flujo del día tal cual: la comida **no** recorre la jornada.
2. Pasadas las 9:36, o en un día no laborable:
   - el trabajo y el traslado van a **HRS. EXTRA**, sin etiqueta especial;
   - el standby va a **Standby fuera de jornada**, que no es hora extra.
3. **Comida:** aparece en el reporte con hora de inicio y fin, pero no suma en traslado, efectivas, standby, extra ni total.
4. **Semana:** tiempo extra = suma de las HRS. EXTRA diarias.
5. **Redondeo:** se guardan las horas exactas. Para calcular, cada hora de evidencia se redondea al minuto (≥30 s sube) y los tramos se miden entre horas redondeadas, así la suma de las columnas = total exacto (HH:MM).
6. **Total Gral** = cada columna × número de técnicos (horas-hombre).
7. Formato del PDF: mismas columnas que hoy (TIEMPO TRASLADO, HRS. EFECTIVAS, HRS. EXTRA), un renglón por tramo y la comida en renglón sin tiempos.

## Sincronización con el portal web del usuario
**Objetivo:** que la app Kotlin y el portal web del usuario trabajen al mismo tiempo sobre los mismos datos, en una sección nueva del portal.

**Ciclo de vida:**
1. **Portal → crea el proyecto:** servicio, parque, torres, equipos, técnicos, horas planeadas (jornada 9:36) y flujo del servicio (`service_profiles`).
2. **App ← descarga:** proyectos en ejecución asignados al técnico, catálogo de torres y, en reparación de palas, daños y procesos.
3. **App → envía:** hitos y eventos, fotos, procesos, firmas y bitácora.
4. **Portal ← visualiza:**
   - **avance** por proyecto y torre (WTG tratados/totales, procesos);
   - **evidencias** de los reportes diarios (fotos con hora, WTG y marca de agua);
   - **reportes diarios** en PDF.
5. **Portal → revisión semanal:** reportes semanales **descargables** (horas ordinarias, HRS. EXTRA semanales, standby fuera de jornada, horas-hombre). Se basan en `v_weekly_hours`, `daily_report_time_totals` y `v_daily_report_pdf_totals`.

**Cómo encaja con el esquema propuesto:**
- El portal y la app usan la **misma base Supabase**. La app escribe en `rollout.*`, el portal lee `rollout.*` y administra los catálogos.
- Para el trabajo simultáneo se puede usar **Supabase Realtime** sobre `rollout.*`: el portal ve los avances al momento en que la app sincroniza.
- Las fotos se guardan en **Supabase Storage**. `rollout.photos.storage_path` apunta al archivo y el portal lo muestra con una URL firmada.
- Las **políticas RLS** se definen para los dos clientes: técnico en la app; supervisor, Calidad y administración en el portal.

**Por definir:**
- Dónde se crean los proyectos de la sección nueva: ¿en `public.projects_backoffice` (823 proyectos migrados) o en una tabla propia de `rollout`?
- Tecnología y repositorio del portal. No se ha revisado; está fuera de esta carpeta.
- Formato del reporte semanal descargable (PDF, Excel o ambos) y quién lo aprueba.
- Si la revisión semanal tiene estados (pendiente / revisado / aprobado). Haría falta una tabla `rollout.weekly_reviews`.

## Pendiente
- Validar `esquema_rollout.sql` v2 en la base real (solo se revisó estructura: paréntesis, referencias, RLS) y aplicarlo cuando el usuario lo autorice. La v1 quedó en el scratchpad como respaldo.
- v2 (2026-12-09): `daily_reports.flow` congela el flujo; `planned_minutes` y `technician_count` obligatorios; `daily_report_events` con foto de inicio/fin; `daily_report_segments.pdf_row` (un renglón del PDF aunque el tramo se parta); `weekly_reviews` (propuesta); vistas para el portal; Realtime y Storage como paso aparte.
- Definir las políticas RLS (técnico, supervisor, Calidad) y el origen de las tareas (no hay tabla de tareas en la base de pruebas).
- Diseñar la BD local del teléfono (Room) y la cola de sincronización. La regla es *upsert* por UUID generado en el teléfono.
- Asignar a los 86 servicios su flujo (`REPARACION_PALAS` / `MANTENIMIENTO`).
- La regla de asignación de roles vive en el servidor (`asumir_rol`). Para documentarla hace falta capturar tráfico en un dispositivo de prueba (REA: `capture_*` / `inspect_web_network_capture` con un HAR) o pedirle el código al proveedor.
- Confirmar con una prueba en modo avión cómo se comporta sin red el candado de un reporte por día (C11).

## Preferencias del usuario
- Idioma: español.
- Respuestas concisas.
- La instalación de `hermes-dec` ya quedó autorizada en la sesión anterior. Cualquier otra descarga o instalación hay que pedirla.
