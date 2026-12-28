# Daños del proyecto (parte B de «asignar daños a equipos») — diseño

Fecha: 2026-12-28 · Rama: `feat/portal-etapa1b` · Base: Docker `avances-norm-db` (nunca la nube sin aprobación).
Aprobado por el usuario el 28-dic («sí, apruebo»). Parte A (equipos del proyecto en el asistente) ya hecha
(`docs/superpowers/specs/2026-12-28-equipos-del-proyecto-design.md`).

## Intención
El informe PRO-002 solo lo arma el equipo del daño (`repair_damages.team_id`) y un daño sin equipo o sin número de
reparación no puede generar informe. Hoy el portal no crea ni asigna daños. El usuario pidió (28-dic):
- «luego asignamos el daño a un equipo»;
- los daños salen **de los hallazgos de una inspección con drones del mismo parque, que ya está en el portal** (primera
  opción) y, **si no existe en la inspección, se captura: foto o fotos del daño, medidas longitudinal y transversal, radio,
  categoría, sección o lado de la pala y tipo de daño (erosión, grieta, etc.); debe permitir agregar n cantidad**;
- **el planner elige** qué hallazgos entran, y **esa regla aplica también para el coordinador de palas**;
- se trabaja en una **pestaña «Daños» del proyecto** (opción A, no dentro del asistente).

## Decisiones del usuario
1. Pestaña «Daños» en el detalle del proyecto (no en el asistente).
2. Fuente 1: hallazgos de la inspección con drones más reciente del parque, elegidos uno por uno.
3. Fuente 2: captura a mano de n daños con fotos y medidas.
4. Lo hacen el planner de palas y el coordinador de palas.
5. Diseño de pantalla aprobado (abajo).

## Respuestas de Enrique (equipo de la app, 28-dic)
1. «La foto de los daños sirve de referencia para los técnicos: ubicarlo en la pala y conocer la severidad del daño de
   manera visual.»
2. «La app no lee fotos del proyecto; si un daño nuevo se crea en el portal, solo se queda en el portal, el técnico no ve
   imágenes.» → un contexto nuevo en `photos` no afecta a la app.
3. «Todo lo de palas y daños viejos no se debe tocar ni leer, estamos en blanco; las palas del registro no deberían
   aparecer ni tocar.» → la pestaña no lista daños viejos (con `legacy_source`/`legacy_*`), la numeración no los cuenta, y
   no se usa ni se crea nada en `wind_turbine_blades`. **Pendiente:** `repair_damages.blade_id` es obligatorio y apunta a
   ese registro; hay que decidir cómo guardar la pala de un daño nuevo (ver «Preguntas abiertas»).

## Preguntas abiertas (en pausa)
- ~~Pala del daño sin tocar el registro~~ **Resuelta (usuario, 28-dic):** «no contamos con información más a detalle de una
  pala; el técnico en sitio captura qué pala trabajará para corroborar si coincide con el daño ligado, y captura número de
  serie. Cuando se cree el proyecto, se selecciona la turbina que se asignará a cada equipo (si aplica) y la pala A, B o C, y
  ahí es donde se ligará el daño, en base al proyecto, número de máquina, pala y equipo.» → el daño nuevo se identifica por
  proyecto + aerogenerador del parque (`turbine_id` → `wind_turbines`) + `blade_position` A/B/C + equipo; `blade_id` queda
  vacío (deja de ser obligatorio) y el número de serie lo captura la app en sitio.
- ~~Dónde se asignan aerogenerador y pala a cada equipo~~ **Resuelta (usuario, 28-dic: «en el equipo y el daño»):** en el
  paso 4 del asistente cada equipo puede elegir sus aerogeneradores del parque (opcional, «si aplica»); al crear o importar
  un daño, su equipo se propone solo con el equipo que tiene ese aerogenerador y se puede cambiar. La pala A/B/C va en cada
  daño. Hace falta guardar los aerogeneradores de cada equipo del proyecto (tabla nueva o columna; lo decide el plan).
- ~~Fotos de referencia para técnicos~~ **Resuelta (usuario, 28-dic: «si»):** el técnico también ve las fotos del daño en el
  portal, en «Mis informes de reparación», solo lectura (además de planner/coordinador en la pestaña «Daños»). No van en la
  app ni en el informe PRO-002.

## Lo que ya existe (no se rehace)
- `repair_damages`: `project_id`, `wind_farm_id`, `turbine_id`, `blade_position` (A/B/C), `blade_id`, `team_id`
  (puede ser NULL: el equipo se asigna después), `location_id` → `repair_locations` (12: Root/Mid/Tip × TE, LW, LE, WW),
  `damage_type_id` → `repair_damage_types` (48 activos, `family_code` → `repair_damage_families`, 6 familias),
  `severity` 1–5 (= categoría), `length_mm`, `width_mm`, `radius_start_mm`, `radius_end_mm`, `shell_side` (LW/WW),
  `edge_side` (LE/TE), `repair_number` (texto), `status` (`en_proceso` | `finalizado`), `is_archived`. RLS: escribe quien
  tiene `repair_reviews:approve` (planner/coordinador de palas, Calidad, TI) con el daño visible; lee `visible_damage_ids`.
- `repair_damage_type_aliases(alias, damage_type_id)`: 75 equivalencias para traducir nombres de la inspección.
- Inspección con drones: `projects` (inspección, `wind_farm_id`), `turbines` (`project_id`, `wind_turbine_id`),
  `blades` (`turbine_id`, `position`, `physical_blade_id`), `captures` (`blade_id`, `storage_path`, `section`,
  `mm_per_px`), `findings` (`capture_id`, `type`, `severity`, `region` jsonb, `attributes` jsonb). En Docker hay 3
  inspecciones y 18 aerogeneradores, **0 capturas y 0 hallazgos** (borrados el 21-dic).
- Fotos de la app: tabla `photos` (`context` ∈ DAILY_REPORT | REPAIR | HELPER_ASSIST; REPAIR exige `damage_id`,
  `process_id` y `photo_type_id`) y bucket `field-photos` (sube solo un miembro del equipo del proyecto:
  `app_files_insert`). `repair_photo_types` id 10 = «Foto Daño antes de intervención» (pre-evaluación).
- La parte A dejó equipos activos por proyecto (`project_teams`) y bloquea quitar un equipo con daños.

## Metas
1. **Pestaña «Daños»** en el detalle del proyecto: lista de daños del proyecto (número, aerogenerador, pala, sección,
   tipo, categoría, medidas, foto miniatura, equipo) con filtros por equipo, aerogenerador y «Sin equipo»; contador.
2. **Importar de la inspección:** abre la inspección con drones más reciente del parque del proyecto (`projects` con el
   mismo `wind_farm_id`, la de fecha más reciente); muestra sus hallazgos por aerogenerador y pala, con foto, tipo,
   severidad y sección; el planner o el coordinador marcan cuáles entran; cada uno se vuelve un daño con su foto, su tipo
   (traducido con `repair_damage_type_aliases`; si no hay equivalencia, queda pendiente de elegir antes de importar), la
   categoría (de la severidad), la sección/lado (de `captures.section`) y las medidas que se puedan calcular
   (`region` × `mm_per_px`). Un hallazgo ya importado al proyecto no se ofrece otra vez.
3. **Capturar daño (n veces):** aerogenerador del parque, pala A/B/C, sección o lado, tipo (familia → tipo), categoría
   1–5, medida longitudinal y transversal (mm), radio de inicio y fin (mm), una o varias fotos. «Guardar y capturar otro»
   conserva aerogenerador y pala.
4. **Número de reparación automático:** consecutivo por proyecto al crear el daño (`A-1`, `A-2`… → se guarda `1`, `2`… en
   `repair_number`; el informe ya imprime `A-<número>`).
5. **Asignar equipo:** menú por renglón con los equipos activos del proyecto, y asignación en lote; los daños sin equipo se
   marcan («Sin equipo: no se puede armar su informe»).
6. **Corregir y quitar:** un daño se corrige mientras no tenga ningún proceso de reparación enviado por la app
   (`process_runs`); se quita (archiva) solo si no tiene trabajo (ningún `process_runs`, consumo ni foto de reparación).

## Quién ve qué
- Planner de palas y coordinador de palas (con el proyecto visible): todo (crear, importar, corregir, asignar, quitar).
- Supervisor y Calidad: solo lectura.
- Cliente y técnicos: no ven la pestaña (los técnicos siguen viendo sus daños en «Mis informes de reparación»).

## No-metas
- Editar las fotos o hallazgos de la inspección; reasignar daños entre proyectos.
- Que la app de campo cree daños (los recibe).
- Validar que el tipo de daño sea interno/externo según la sección (posible después).

## Anti-metas
- Importar dos veces el mismo hallazgo al mismo proyecto.
- Daños con número de reparación repetido dentro del proyecto.
- Que alguien sin permiso suba fotos al proyecto o vea fotos de otro proyecto.
- Borrar un daño con trabajo de campo.

## Enfoques
1. **Pestaña «Daños» del proyecto (elegido):** las fotos se suben al proyecto ya creado; se trabaja en cualquier momento.
2. Dentro del paso 4 del asistente: las fotos solo se pueden subir con el proyecto guardado y el asistente se alarga.

Fotos:
1. **La misma tabla `photos` y el bucket `field-photos`, con un contexto nuevo «daño» (elegido):** el informe PRO-002 y
   la revisión ya leen `photos`.
2. Tabla y bucket aparte: duplica el modelo de fotos.

## Decisiones del controlador (corregibles)
- Contexto nuevo `photos.context = 'DAMAGE'` (exige `damage_id` y `photo_type_id`, sin `process_id`), con
  `photo_type_id = 10` («Foto Daño antes de intervención») para las fotos capturadas y las importadas. Ruta en el bucket
  `field-photos`: `<project_id>/danos/<damage_id>/<archivo>`. Política nueva de subida/lectura para quien escribe daños
  del proyecto (planner/coordinador con `repair_reviews:approve` y el proyecto visible), sin tocar la de la app.
- La foto importada de la inspección se copia como referencia: la fila de `photos` apunta a la imagen de la captura en su
  bucket original (o se copia al de daños si el informe solo puede leer `field-photos` — lo decide el constructor
  revisando cómo el informe firma URLs), y el cliente solo la ve si el informe aceptado la incluye (regla de `cal_07`).
- Columna nueva `repair_damages.source_finding_id uuid NULL REFERENCES findings(id)` con índice único parcial por
  `(project_id, source_finding_id)` para no importar dos veces.
- Número de reparación: función de la base que toma el siguiente consecutivo del proyecto con bloqueo (sin huecos
  obligatorios; un daño archivado no libera su número) y único por proyecto (índice único parcial en
  `(project_id, repair_number)` para daños no archivados).
- Crear/importar por una función de la base (`create_project_damages(p_project uuid, p_items jsonb)`) que valida permiso,
  proyecto visible, aerogenerador del parque, catálogos y medidas (> 0), asigna número y devuelve los ids; las fotos se
  suben después a su ruta y se registran con otra función (`register_damage_photo`). Quitar = archivar con
  `archive_project_damage` que comprueba que no haya trabajo.
- Mapeos de la inspección (lo que guarda la app de inspección, visto en `src/pages/reportViewer/hooks/useDamageActions.js`
  y `useReportData.js`): solo hallazgos con `findings.type = 'damage'` (el enum es damage | anomaly | maintenance |
  feature); severidad (`finding_severity_enum` 1–5) → categoría 1–5 tal cual; tipo = `attributes.damage_type` traducido
  con `repair_damage_type_aliases` (o por nombre exacto del catálogo); medidas = `attributes.length_mm` / `width_mm`
  (respaldo `length` / `width`); radio = `attributes.radius_mm` (respaldo `radius` / `radio`) → `radius_start_mm`, y
  `radius_end_mm` = inicio + longitud si ambas existen; `captures.section` → `repair_locations` por código. Lo que no se
  pueda mapear queda para que el usuario lo elija antes de importar.
- Siguiente número de prueba de base de datos: **90**.

## Cambios del plan (28-dic)
- Las fotos van en una tabla propia `project_damage_photos` y un bucket `damage-photos` en vez de `photos.context='DAMAGE'`
  (`photos` exige datos de la cámara de la app y la app la sincroniza). Ver `docs/superpowers/plans/2026-12-28-danos-del-proyecto.md`.
- Datos de prueba: la inspección con dron de SEDENA restaurada del respaldo del 21-dic (a pedido del usuario), no un seed ficticio.
- Docker no tiene Storage: el gateway local gana un almacenamiento mínimo para probar las fotos.

## Lo que queda al constructor
- Propuesta SQL (`ops_06_danos_del_proyecto.sql` o el siguiente `ops_` libre) + prueba 90 (y más si hace falta).
- Repositorio de daños del proyecto, pestaña, diálogo de captura con subida de fotos, diálogo de importación.
- Seed ficticio: una inspección con drones del parque DOLORES con capturas y hallazgos (uno sin equivalencia de tipo),
  para probar la importación.
- Verificación en navegador como planner y como coordinador.
