# Registros HSE — base de datos: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar en `supabase/migrations` el esquema HSE del diseño (§6), con sus reglas en la base y el catálogo de los nueve formatos, probado en la base local con RLS real, listo para entregar al colega.

**Architecture:** Tres migraciones idempotentes:
1. La base: catálogo, artículos, entregas y triggers de retardo/duplicados/validación.
2. Los detalles: respuestas, tablas con medida y políticas de salud.
3. Los datos del catálogo, con ids deterministas UUIDv5 compartidos con la app.

Cada una tiene su archivo de pruebas SQL con bloques `DO` que imprimen `OK <caso>`. Un script de ensayo las aplica dos veces sobre la base `prodlike` y cuenta los OK.

**Tech Stack:** PostgreSQL (Supabase), plpgsql, pgcrypto, Docker (`avances-local-db`), bash.

**Spec:** `docs/superpowers/specs/2026-12-16-registros-hse-design.md`

## Global Constraints

- Solo base local (`avances-local-db`, base `prodlike`). Nada en Supabase de producción (`tddtfhmkjlpbcqtahcgf`) ni en ninguna base remota.
- Migraciones idempotentes (`IF NOT EXISTS`, `DROP ... IF EXISTS` antes de `CREATE POLICY/TRIGGER`), con `SET LOCAL search_path = public;`. Una segunda aplicación no falla.
- Convenciones: `snake_case`; llaves `uuid` que manda el teléfono, sin default; `timestamptz`; no se borra nada, se anula con `voided, voided_at, voided_by` y `CHECK (NOT voided OR voided_at IS NOT NULL)`; triggers `update_updated_at_column` y `private.audit_row_change` en cada tabla nueva (patrón de `20261215100000_repair_material_consumptions.sql`).
- Sin FK a tablas que todavía no existen en la base: `daily_reports`, `photos`, `wind_turbines` del lado de la app. `report_id`, `photo_id` y `turbine_id` van como `uuid` con `COMMENT` que dice a qué apuntan.
- FKs reales: `projects_backoffice(id)`, `project_teams(id)` (equipo), `collaborators(id)`, `vehicles(id)`.
- Los valores de texto exactos están en el spec (§6): `code` de formato, `frequency`, `scope`, `answer_kind`, `state`, `status`, `reason`, `verdict`, `event_type`, `reason` del reemplazo y `fuel_level`. Se validan con `CHECK`.
- Namespace UUIDv5 compartido con la app: `0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36` (`ReportIds.NAMESPACE` de vind-campo-android).
- Commits con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No hacer push.
- Tests con RLS real: `SET LOCAL ROLE authenticated` + `request.jwt.claims`, con los ayudantes `pg_temp.as_user` y `pg_temp.count_as` de `docker/local-db/tests/05_material_consumptions.sql`. Todo dentro de `BEGIN … ROLLBACK`.

## Review Focus

1. **Dos teléfonos sin red entregan el mismo formato del mismo equipo y mes.** Se espera que quede `ENTREGADA` la de captura más temprana, aunque llegue segunda, y la otra `DUPLICADA` sin perderse. Prueba: T1 `hse_duplicate_earliest_wins`.
2. **Captura el día 5 a las 23:30 en Tijuana, que en UTC ya es el día 6.** Se espera `is_late = false`, porque cuenta la zona del proyecto. Prueba: T1 `hse_late_uses_project_zone`.
3. **Inspección extraordinaria en un mes ya entregado.** Se espera que se acepte sin chocar con el índice único y sin cerrar ni sustituir la mensual. Prueba: T1 `hse_extraordinaria_no_cierra`.
4. **Un técnico consulta los signos vitales de otro equipo.** Se espera que no vea nada: solo HSE y RH los leen, ni siquiera quien los registró. Prueba: T2 `hse_vital_signs_privacidad`.
5. **Placas escritas como `abc-12 3` y `ABC123` en dos teléfonos.** Se espera el mismo artículo y el mismo id. Prueba: T1 `hse_asset_code_normalizado`.

---

### Task 1: Base HSE (catálogo, artículos, entregas, reglas)

**Files:**
- Create: `supabase/migrations/20261217100000_hse_records.sql`
- Create: `docker/local-db/tests/06_hse_records.sql`
- Create: `docker/local-db/hse_rehearsal.sh`

**Interfaces:**
- Produces:
  - `private.uuid_v5(p_namespace uuid, p_name text) RETURNS uuid` (IMMUTABLE; pgcrypto `extensions.digest(..., 'sha1')`).
  - `projects_backoffice.time_zone text NOT NULL DEFAULT 'America/Mexico_City'`.
  - Tablas `hse_form_templates`, `hse_checklist_items`, `hse_assets`, `hse_team_assets` y `hse_submissions`, con las columnas del spec §6.1, §6.2 y §6.5.
  - `hse_submissions` lleva además:
    - `report_date date`;
    - `clock_suspect boolean NOT NULL DEFAULT false`;
    - `created_by uuid DEFAULT auth.uid()`;
    - `dedupe_key text`.
  - `private.hse_can_write_submission(p_submission_id uuid) RETURNS boolean` (SECURITY DEFINER): la entrega existe, no está anulada y `private.can_write_project(project_id)`. La usa la Task 2.

- [ ] **Step 1: Escribir `docker/local-db/hse_rehearsal.sh`** siguiendo `materials_rehearsal.sh`:
  - base `prodlike` con `rehearsal.sh`;
  - `prod_03` y `prod_04` solo si falta `public.project_teams`;
  - aplicar cada migración `2026121710*_hse_*.sql` que exista, dos veces (idempotencia);
  - correr cada `tests/0{6,7,8}_hse_*.sql` que exista y exigir el número de `OK` declarado en una tabla al inicio del script: `06=10`, `07=6`, `08=5`;
  - sin `--load`.

- [ ] **Step 2: Escribir las pruebas `06_hse_records.sql`.**
  - **Datos de prueba:** usuarios técnico A, técnico B (otro proyecto) y staff; proyecto con `project_access` del técnico A; dos `project_teams`; dos colaboradores; un vehículo; plantillas de prueba insertadas como postgres:
    - `T_MENSUAL_EQ`: `MONTHLY`, `TEAM`, `due_day` 5;
    - `T_MENSUAL_PER`: `MONTHLY`, `PERSON`, 5;
    - `T_DIARIO`: `DAILY`, `TEAM`;
    - `T_TORRE`: `PER_TOWER`, `TEAM`;
    - `T_DEMANDA`: `ON_DEMAND`, `PERSON`.
  - **Bloques** (cada uno termina en `RAISE NOTICE 'OK <nombre>'`):
    1. `hse_uuid_v5_rfc`: `private.uuid_v5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'python.org') = '886313e1-3b8a-5372-9b90-0c9aee199e5d'`.
    2. `hse_asset_code_normalizado`: un `hse_assets` con `code 'abc-12 3'` tiene `code_normalized = 'ABC123'`. Un segundo `INSERT` con `kind` `VEHICULO` y code `'ABC123'` falla con `unique_violation`.
    3. `hse_campos_por_frecuencia`: como técnico A, cada caso falla con SQLSTATE `23514`:
       - una entrega `T_MENSUAL_EQ` sin `period`;
       - una sin `asset_id`;
       - una `T_DIARIO` sin `report_date`;
       - una `T_TORRE` sin `turbine_id`;
       - una `T_MENSUAL_PER` sin `collaborator_id`;
       - `period = '2026-12-02'`, que no es el primer día del mes.
    4. `hse_late_due_day`: con proyecto `America/Mexico_City`, periodo `2026-12-01`:
       - `captured_at '2026-12-05 23:00-06'` da `is_late = false`;
       - `'2026-12-06 00:10-06'` da `true`.
    5. `hse_late_uses_project_zone`: con proyecto `America/Tijuana`, `captured_at '2026-12-06 07:30Z'` (día 5 a las 23:30 local) da `false`. Además, un `time_zone` inválido (`'Marte/Olimpo'`) se rechaza con un CHECK, validado contra `pg_timezone_names`.
    6. `hse_late_solo_mensual`: `T_DIARIO` capturado el día 20 da `is_late = false`.
    7. `hse_duplicate_earliest_wins`: dos entregas `T_MENSUAL_EQ` del mismo equipo, periodo y artículo. La primera, capturada a las 10:00, entra `ENTREGADA`. La segunda, capturada a las 09:00, entra después. Resultado: la de las 09:00 queda `ENTREGADA` y la de las 10:00 `DUPLICADA`. Una tercera, capturada a las 11:00, entra directo como `DUPLICADA`. `count(*) = 3`.
    8. `hse_extraordinaria_no_cierra`: con una entrega rutinaria `ENTREGADA`, una con `reason 'EXTRAORDINARIA'` del mismo equipo, periodo y artículo entra `ENTREGADA` con `dedupe_key IS NULL`.
    9. `hse_clock_suspect_futuro`: `captured_at = now() + interval '1 hour'` da `clock_suspect = true`; `now() - interval '1 hour'` da `false`.
    10. `hse_rls_submissions`:
        - el técnico A inserta en su proyecto;
        - el técnico B no puede insertar en ese proyecto (`42501`) y `count_as` le devuelve 0 entregas;
        - staff ve todas;
        - nadie como `authenticated` puede `DELETE` (privilegio revocado);
        - el técnico A no puede pasar `status` a `APROBADA` (CHECK en trigger: solo staff cambia a `APROBADA` o `RECHAZADA`).

- [ ] **Step 3: Correr `bash docker/local-db/hse_rehearsal.sh`.** Debe fallar porque la migración no existe y `06` da `ERROR`.

- [ ] **Step 4: Escribir `20261217100000_hse_records.sql`.**
  1. `CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;`.
  2. `private.uuid_v5` según RFC 4122: SHA-1 de los 16 bytes del namespace más el nombre en UTF-8; primeros 16 bytes, versión `5` y variante `10`.
  3. `ALTER TABLE projects_backoffice ADD COLUMN IF NOT EXISTS time_zone ...` con CHECK `time_zone IN (SELECT name FROM pg_timezone_names)`, implementado con una función `private.is_valid_time_zone(text)` porque un CHECK no admite subconsultas.
  4. Las tablas del spec, con sus CHECK de valores:
     - `hse_assets.code_normalized` es `GENERATED ALWAYS AS (upper(regexp_replace(code, '[[:space:]-]', '', 'g'))) STORED` y lleva índice único (`kind`, `code_normalized`);
     - índice único parcial `hse_form_templates (code) WHERE active`.
  5. Trigger `BEFORE INSERT OR UPDATE` en `hse_submissions`: `private.hse_submission_rules()`, SECURITY DEFINER, con `search_path` vacío. En este orden:
     1. **Leer la plantilla.**
     2. **Validar los campos según `frequency` y `scope`:** `DAILY` exige `team_id` y `report_date`; `PER_TOWER` exige además `turbine_id`; `MONTHLY` + `TEAM` exige `team_id`, `period` y `asset_id`; `MONTHLY` + `PERSON` exige `collaborator_id` y `period`; `ON_DEMAND` exige `collaborator_id`. `period` debe ser el día 1 del mes. Si algo falta: `RAISE ... USING ERRCODE = '23514'`.
     3. **Calcular `dedupe_key`:**
        - `'D|'||team_id||'|'||report_date||'|'||template_id` (`DAILY`);
        - `'T|'||team_id||'|'||report_date||'|'||turbine_id` (`PER_TOWER`);
        - `'M|'||team_id||'|'||template_id||'|'||period||'|'||asset_id` (`MONTHLY` + `TEAM`);
        - `'P|'||collaborator_id||'|'||template_id||'|'||period` (`MONTHLY` + `PERSON`);
        - `NULL` si `reason = 'EXTRAORDINARIA'` o `ON_DEMAND`.
     4. **`is_late`:** si es `MONTHLY`, `(captured_at AT TIME ZONE tz)::date > period + (due_day - 1)`, con `tz` = `projects_backoffice.time_zone`; si no, `false`.
     5. **`clock_suspect`:** `NEW.clock_suspect OR captured_at > now() + interval '10 minutes'`.
     6. **Duplicados (solo en INSERT, con `dedupe_key` no nulo):** si existe una `ENTREGADA` no anulada con la misma llave y `captured_at` mayor que la nueva, esa pasa a `DUPLICADA` y la nueva entra `ENTREGADA`. Si la existente es igual o anterior, la nueva entra `DUPLICADA`.
     7. **Estado:** `ON_DEMAND` entra `PENDIENTE`. El paso a `APROBADA` o `RECHAZADA` solo lo hace `private.is_staff()`, que además llena `verified_by` y `verified_at`.
  6. Índice único parcial: `hse_submissions (dedupe_key) WHERE status = 'ENTREGADA' AND NOT voided AND dedupe_key IS NOT NULL`. Índices simples en `project_id`, `team_id`, `period` y `collaborator_id`.
  7. **RLS:**
     - plantillas y preguntas: `SELECT` para `authenticated`; escritura solo `service_role`;
     - `hse_assets`: `SELECT` e `INSERT` para `authenticated`, `UPDATE` solo `is_staff()`;
     - `hse_team_assets`: `SELECT` para `authenticated`, escritura `is_staff()`;
     - `hse_submissions`: `SELECT` para `is_staff() OR can_write_project(project_id)`; `INSERT` y `UPDATE` con `can_write_project(project_id)`.
     - `REVOKE ALL FROM anon`; a `authenticated` solo `SELECT, INSERT, UPDATE`; sin `DELETE`.
  8. `private.hse_can_write_submission` (ver Interfaces). `COMMENT ON` en cada tabla y en las columnas sin FK.

- [ ] **Step 5: Correr `bash docker/local-db/hse_rehearsal.sh`.** Esperado: `== 06: 10/10 bloques OK`, sin `ERROR`, y la segunda aplicación limpia.

- [ ] **Step 6: Commit.**
```bash
git add -- supabase/migrations/20261217100000_hse_records.sql docker/local-db/tests/06_hse_records.sql docker/local-db/hse_rehearsal.sh
git commit -m "feat(db): base de registros HSE (catálogo, artículos, entregas, retardo y duplicados)" -- supabase/migrations/20261217100000_hse_records.sql docker/local-db/tests/06_hse_records.sql docker/local-db/hse_rehearsal.sh
```

### Task 2: Detalles de las entregas y privacidad de salud

**Files:**
- Create: `supabase/migrations/20261217101000_hse_record_details.sql`
- Create: `docker/local-db/tests/07_hse_record_details.sql`

**Interfaces:**
- Consumes: `hse_submissions`, `hse_checklist_items`, `private.hse_can_write_submission(uuid)` y los datos de prueba de la Task 1 (copiar el bloque de datos de `06`).
- Produces:
  - tablas `hse_submission_photos`, `hse_checklist_answers`, `hse_vital_signs`, `hse_safety_talks`, `hse_safety_talk_attendees`, `hse_anchor_installations`, `hse_vehicle_inspections`, `hse_extinguisher_inspections`, `hse_rope_inspections` y `hse_ppe_replacement_items`, con las columnas del spec §6.2–§6.4;
  - `private.hse_health_readers (user_id uuid PRIMARY KEY, granted_at timestamptz NOT NULL DEFAULT now(), note text)`: lista provisional de usuarios HSE, hasta que el colega cree el subrol `hse`;
  - `private.hse_can_read_health() RETURNS boolean` (SECURITY DEFINER, `search_path` vacío) = `private.can_access_registry('rh')` (RH: subrol `hr`, ya existe) **o** que `auth.uid()` esté en `private.hse_health_readers` (HSE).

- [ ] **Step 1: Escribir `07_hse_record_details.sql`.** Seis bloques:
  1. `hse_answers_unica`: dos respuestas al mismo `item_id` en la misma entrega dan `unique_violation`. `state 'X'` da `check_violation`.
  2. `hse_answers_estados`:
     - una pregunta `OK_NOK_NA` acepta `OK`, `NO_OK` y `NA`, y rechaza `B`;
     - una `BVRD_NA` acepta `B`, `V`, `R`, `D` y `NA`, y rechaza `OK`.

     Se valida con un trigger contra `answer_kind`. `OK_NOK` acepta `OK` y `NO_OK`; `CHOICE`, `MULTI` y `TEXT` exigen `state IS NULL`.
  3. `hse_vital_signs_fuera_de_rango`: el trigger calcula `out_of_range`.
     - `systolic 120, diastolic 80, heart_rate 75, temperature_c 36.5, spo2 97` da `false`.
     - Cada uno de estos da `true`: `systolic 140`; `diastolic 55`; `heart_rate 95`; `temperature_c 37.8`; `spo2 89`.
     - Rangos del spec §5.1, con los límites inclusivos.
  4. `hse_vital_signs_privacidad`:
     - el técnico A inserta signos vitales en su entrega, pero `count_as` le devuelve 0, aunque él los registró;
     - el técnico C, del mismo proyecto, `count_as` = 0;
     - staff `management/administrative` que no está en `hse_health_readers`, `count_as` = 0;
     - usuario `management` con `sub_role = 'hr'` (RH), `count_as` = 1;
     - staff agregado a `private.hse_health_readers` (HSE, como postgres), `count_as` = 1;
     - el técnico B, de otro proyecto, no puede insertar en esa entrega (`42501`);
     - el técnico A no puede hacer `UPDATE` de un renglón ya enviado (0 filas afectadas, porque no lo ve).
  5. `hse_detalle_reenvio`: el técnico A reenvía dos veces sin error.
     - En `hse_vital_signs` usa `INSERT ... ON CONFLICT (id) DO NOTHING`, que no exige permiso de lectura.
     - En `hse_checklist_answers` usa `INSERT ... ON CONFLICT (id) DO UPDATE`.
     - Así se demuestra que el reenvío de la bandeja funciona con RLS.
  6. `hse_detalle_sin_delete`: `DELETE` como `authenticated` en cada tabla de detalle da `42501`.

- [ ] **Step 2: Correr el ensayo.** Esperado: `07` con `ERROR`, porque la migración no existe.

- [ ] **Step 3: Escribir `20261217101000_hse_record_details.sql`.**
  - Tablas, CHECK y FKs: `submission_id` → `hse_submissions` e `item_id` → `hse_checklist_items`.
  - Las tablas 1:1 usan `submission_id` como PRIMARY KEY.
  - Triggers de validación de `state` y de `out_of_range`.
  - **RLS de las tablas que no son de salud:** `SELECT` para `is_staff()` o para quien escribe en el proyecto de la entrega (función SECURITY DEFINER `private.hse_can_read_submission(uuid)`); `INSERT` y `UPDATE` con `private.hse_can_write_submission(submission_id)`.
  - **`hse_vital_signs`:**
    - `SELECT` y `UPDATE` solo para `private.hse_can_read_health()`;
    - `INSERT` con `hse_can_write_submission(submission_id)`. El técnico escribe pero no lee: la app sube los renglones una sola vez y reenvía con `ON CONFLICT DO NOTHING`, o con PostgREST `Prefer: resolution=ignore-duplicates, return=minimal`;
    - las correcciones las hace HSE en el portal.
  - `private.hse_health_readers`: sin acceso para `authenticated`; solo postgres y `service_role` la llenan.
  - Grants como en la Task 1; triggers de `updated_at` y auditoría; `COMMENT ON`.
  - **Rutas de Storage:** `field-photos/{project_id}/hse/{submission_id}/{photo_id}.jpg` y `signatures/{project_id}/hse/{submission_id}.png`, en comentarios de las columnas `*_path`.

- [ ] **Step 4: Correr el ensayo.** Esperado: `== 06: 10/10` y `== 07: 6/6` bloques OK.

- [ ] **Step 5: Commit** de los dos archivos, con el mensaje `feat(db): detalles de registros HSE y privacidad de signos vitales`.

### Task 3: Catálogo inicial de los nueve formatos

**Files:**
- Create: `supabase/migrations/20261217102000_hse_catalog_seed.sql`
- Create: `docker/local-db/tests/08_hse_catalog_seed.sql`

**Interfaces:**
- Consumes: `private.uuid_v5`, `hse_form_templates` y `hse_checklist_items`.
- Produces (la app usa los mismos ids):
  - `id` de plantilla = `private.uuid_v5('0b1f3a00-feca-4360-8d1e-7a5e0b1f3a36', 'hse-template|' || code || '|' || version)`;
  - `id` de pregunta = `private.uuid_v5(ns, 'hse-item|' || code || '|' || version || '|' || item_code)`;
  - `item_code` = `<PREFIJO>-<NN>`, numerado en el orden del formato y de dos dígitos: `VEH-01`, `EPP-01`, `BOT-01`, `CUE-01`, `CAB-01`, `EXT-01`.
  - `section` es el texto del encabezado del formato tal como aparece abajo.

- [ ] **Step 1: Escribir `08_hse_catalog_seed.sql`.** Cinco bloques:
  1. `hse_seed_plantillas`: hay 9 plantillas activas con estos valores (`code`, `version`, `official_code`, `frequency`, `scope`, `due_day`):
     - `SIGNOS_VITALES`, 00, VND-F11-PLN-SST-02, DAILY, TEAM, null
     - `PLATICA`, 01, VND-F04-PLN-SST-02, DAILY, TEAM, null
     - `CABECERA`, 01, VND-F09-PLN-SST-02, PER_TOWER, TEAM, null
     - `VEHICULO`, 00, null, MONTHLY, TEAM, 5
     - `EPP`, 03, VND-F03-PLN-SST-02, MONTHLY, PERSON, 5
     - `EXTINTOR`, 02, GS-F16-PLN-SST-02, MONTHLY, TEAM, 5
     - `BOTIQUIN`, 05, VND-F07-PLN-SST-02, MONTHLY, TEAM, 5
     - `CUERDA`, 00, VND-F19-PLN-SST-02, MONTHLY, TEAM, 5
     - `REEMPLAZO_EPP`, 00, null, ON_DEMAND, PERSON, null
  2. `hse_seed_conteos`: preguntas por plantilla:
     - `VEHICULO` 51 (6 con `non_negotiable`; 5 con `asks_validity`);
     - `EPP` 36 (todas con `asks_serial` y `asks_dates`);
     - `BOTIQUIN` 34 (todas con `asks_quantity`; 10 con `asks_expiry`);
     - `CUERDA` 6 (todas `BVRD_NA`);
     - `CABECERA` 15;
     - `EXTINTOR` 8;
     - `SIGNOS_VITALES`, `PLATICA` y `REEMPLAZO_EPP`: 0.
  3. `hse_seed_ids_deterministas`: el `id` de `EPP` versión 03 es igual a `private.uuid_v5(ns, 'hse-template|EPP|03')`, y el de `BOT-01` sigue la fórmula de pregunta.
  4. `hse_seed_cabecera_tipos`:
     - `CAB-01` a `CAB-06` son `OK_NOK`;
     - `CAB-07` es `MULTI` con 4 opciones;
     - `CAB-08` es `MULTI` con `["Tipo canasta","Alondra","Ahorque","Otro"]`;
     - `CAB-09` a `CAB-12` son `CHOICE`;
     - `CAB-13` es `MULTI`;
     - `CAB-14` y `CAB-15` son `TEXT`.
  5. `hse_seed_idempotente`: correr el `INSERT ... ON CONFLICT (id) DO UPDATE` de la migración otra vez no cambia los conteos.

- [ ] **Step 2: Correr el ensayo.** Esperado: `08` con `ERROR`.

- [ ] **Step 3a: Cotejar las listas de abajo contra los formatos originales** en `C:\Users\airsc\Downloads\`:
  - PDF: con la herramienta Read.
  - `Vehiculo.docx` y `Reemplazo EPP.docx`: con `python -I` y un extractor zipfile/ElementTree guardado en el scratchpad, nunca en Downloads.

  Si una pregunta difiere, manda el formato: corrige la lista y el conteo de la prueba, y anótalo en el reporte.

- [ ] **Step 3: Escribir el seed** con `INSERT ... ON CONFLICT (id) DO UPDATE`. Los textos van tal cual en los formatos, con mayúsculas normales en las preguntas del botiquín (sin el punto final). Cada lista es `section`: preguntas, en orden.

  **VEHICULO** (`OK_NOK_NA`):
  - Documentos (`asks_validity`): Licencia de conducir · Póliza de seguro · Tarjeta de circulación · Verificación ambiental · Comprobante de último mantenimiento
  - Elementos de puertas: Manijas · Seguros · Elevadores del cristal · Bisagras
  - Elementos de exterior: Medallón · Parabrisas · Espejo retrovisor · Espejos laterales · Limpia parabrisas · Neumáticos · Rines · Tuercas/birlos de las llantas · Tapones de llantas · Tapón del tanque de combustible · Placas · Carrocería en buenas condiciones
  - Fluidos: Aceite de motor · Anticongelante · Gasolina/Diésel · Nivel del agua · Nivel de líquido de freno
  - Elementos interior: Indicadores de tablero funcionales · Cinturones de seguridad (NN) · Asientos · Tapetes · Claxon (NN) · Clutch · Freno de servicio (NN) · Freno estacionario (NN) · Radio · Orden y limpieza de cabina · Manijas y elevadores de cristal
  - Sistema de luces: Direccionales · Luces intermitentes · Luces cortas · Luz baja y alta (NN) · Luces de freno (NN) · Luces reversas · Calaveras delanteras · Calaveras traseras
  - Accesorios de seguridad: Neumático de repuesto · Extintor · Botiquín de primeros auxilios · Gato hidráulico y llave · Señalización de emergencia (triángulo o conos) · Alarma de retroceso
  - Las (NN) llevan `non_negotiable = true` y la etiqueta sin "(NN)".

  **EPP** (`OK_NOK_NA`, sección "Equipo"):
  1. Casco con barbuquejo para trabajos en alturas
  2. Arnés
  3. Cabos de anclaje
  4. Anticaídas
  5. Posicionador de trabajo
  6. Retráctil
  7. Guantes de protección mecánica e impacto
  8. Guantes para cuerdas
  9. Mascarilla
  10. Lentes de seguridad
  11. Protectores auditivos
  12. Polainas o viboreras
  13. Chaleco de seguridad
  14. Rodilleras
  15. Linterna frontal
  16. Mosquetón (12)
  17. Cintas anti trauma
  18. Mochila o bolsa porta equipos
  19. Ropa de trabajo
  20. Calzado de seguridad
  21. Eslinga
  22. Dispositivo anticaída para línea flexible
  23. Absorbedor de energía
  24. Descensor autofrenante o de palanca
  25. Bloqueador tipo puño
  26. Pedal de ascensión
  27. Bloqueador ventral de sujeción
  28. Elemento de amarre
  29. Asiento para trabajos en alturas
  30. Sujetador de herramientas
  31. Polea simple
  32. Polea bloqueadora
  33. Bolsa porta herramientas
  34. Guantes dieléctricos clase 0
  35. Careta dieléctrica
  36. Traje contra arco eléctrico

  **BOTIQUIN** (`OK_NOK_NA`, `asks_quantity`):
  - Material seco: Paquete de algodón torunda estéril · Paquete de algodón absorbente · Apósito de tela o vendas adhesivas · Gasas de 10x10 cm · Gasas de 5x7.5 cm · Compresas de gasa de 10x10 cm · Tela adhesiva · Abatelenguas · Gasa con algodón absorbente · Vendas de rollo elástica de 10x5 cm · Venda de rollo elástica de 5x5 cm · Paquete de curitas · Caja de isótopos · Cinta micropore
  - Material líquido (`asks_expiry`): Solución antiséptica · Agua oxigenada · Violeta de genciana/tintura de yodo · Alcohol · Jabón neutro líquido / jabón quirúrgico · Vaselina · Solución estéril inyectable/lava ojos
  - Adicionales (`asks_expiry`): Gel antibacterial · Manta térmica · Compresa fría/caliente desechables
  - Equipo de protección personal: Guantes de látex · Cubrebocas
  - Instrumental: Tijeras Mayo recta · Pinza recta Kelly · Tijera de botón · Pinzas de disección sin dientes · Ligadura de hule · Jeringas desechables con agujas · Lava ojos · Férula moldeable

  **CUERDA** (`BVRD_NA`):
  - Observaciones previas: Comprobar la presencia y la legibilidad del número de serie y del marcado CE; que no se haya superado la vida útil; y comparar con un aparato nuevo la ausencia de modificación o pérdida de un elemento · Comprobar que no se haya superado la vida útil del producto
  - Revisión del estado de la funda: Revisar la funda en toda la longitud de la cuerda: sin cortes, quemaduras, hilos deshilachados, zonas despeluchadas ni rastros de productos químicos
  - Revisión del estado del alma: Control táctil del alma en toda la longitud: puntos duros, abultamientos, zonas blandas o aplastadas
  - Revisión de las fundas plásticas y de los terminales cosidos: Comprobar el estado de las fundas plásticas (desgaste, cortes) · Comprobar los terminales cosidos y las costuras de seguridad: hilos flojos, desgastados o cortados

  **CABECERA** (sección "Listado de verificación"):
  - **CAB-01 a CAB-06** (`OK_NOK`):
    1. La cinta cosida se encuentra en buen estado, inspeccionada y dentro de su vida útil
    2. Los conectores se encuentran en buen estado, inspeccionados y dentro de su vida útil
    3. La cuerda se encuentra en buen estado, inspeccionada y dentro de su vida útil
    4. El nudo de cabecera está bien hecho (bien tejido, sin cuerdas sobrepuestas, chicote sobrante al menos del tamaño del nudo)
    5. El tendido de cuerdas está protegido de aristas, bordes cortantes o tornillería
    6. La longitud de cuerda es igual o mayor a la altura de la turbina y llega al piso (palas y/o torre)
  - **CAB-07** Estructura de anclaje de cabecera (`MULTI`): Orejetas de multiplicadora, Viga estructural de nacelle, Soporte de polipasto, Puntos fijos en exterior de nacelle.
  - **CAB-08** Tipo de anclaje a utilizar con cinta (`MULTI`): Tipo canasta, Alondra, Ahorque, Otro. "Otro" va en `text_value`.
  - **CAB-09** Material de conector (`CHOICE`): Acero, Aluminio.
  - **CAB-10** Tipo de conector (`CHOICE`): Manual, Dual-lock, Triact-lock, Ball-lock.
  - **CAB-11** Diseño del conector (`CHOICE`): Simétrico, Asimétrico, Tipo pera.
  - **CAB-12** Nudo de cabecera (`CHOICE`): Ocho simple, Ocho doble oreja, Nueve.
  - **CAB-13** El tendido de trabajo requiere de (`MULTI`): Ecualización de carga, Desvío de cuerda, Fraccionamiento.
  - **CAB-14** Ecualización: punto auxiliar y nudo utilizado (`TEXT`).
  - **CAB-15** Desvío de cuerda: punto auxiliar y ángulo (no menor a 120°) (`TEXT`).

  **EXTINTOR** (`OK_NOK_NA`, sección "Revisión"): Ubicación y accesibilidad · Señalizado · Precinto · Manómetro · Accionamiento · Daños físicos · Etiqueta informativa · Collarín

- [ ] **Step 4: Correr el ensayo.** Esperado: `06 10/10`, `07 6/6` y `08 5/5` bloques OK, con la segunda aplicación limpia.

- [ ] **Step 5: Commit** de los dos archivos, con el mensaje `feat(db): catálogo inicial de los nueve formatos HSE`.

## Cierre (controlador)

- Agregar al documento del colega "Tablas que usa la app de campo" una sección **"Lo que la app escribe: registros HSE"** con:
  - las tablas de §6 y sus columnas;
  - renglones en el resumen;
  - las rutas de Storage de la Task 2;
  - la dependencia del campo "Trabajos verticales" y del subrol `hse`, con `private.hse_health_readers` como lista temporal (RH ya se resuelve con `can_access_registry('rh')`);
  - `projects_backoffice.time_zone` marcado como "ya en migración".
- Recopilar las decisiones y los pendientes del ledger para el mensaje final.
- No hacer push; no aplicar nada fuera de la base local.
