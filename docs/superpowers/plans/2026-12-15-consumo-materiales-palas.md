# Consumo de materiales en reparación de palas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el reparador anote por daño, en la app de campo, los materiales que consumió (cantidad, unidad fija, lote/serie y foto opcionales), y que la web muestre los totales y exporte a Excel, con el histórico del Excel del almacén ya cargado.

**Architecture:**
- **Base de datos:** una migración en Supabase agrega la clave y la unidad al catálogo `public.materials` y crea la tabla nueva `public.repair_material_consumptions` y la vista `public.repair_material_consumption_v` (con `security_invoker`).
- **Histórico:** un script de Python lee el Excel y genera el SQL del catálogo y del histórico, que nunca se aplica en producción sin aprobación. Genera también el JSON del catálogo para el servidor ficticio de la app.
- **App:** guarda los consumos en Room v4 y los manda por la bandeja de salida actual.
- **Web:** lee la vista, suma por material y exporta `.xlsx`.

**Tech Stack:**
- Supabase/Postgres 15 (docker `avances-local-db`).
- Python 3.12 + openpyxl 3.1 + pytest.
- React 18 + Vite + Vitest + RTL, con `write-excel-file` (dependencia nueva).
- Kotlin 2.4 / Compose / Hilt / Room / Robolectric + Roborazzi.

**Spec:** `docs/superpowers/specs/2026-12-15-consumo-materiales-palas-design.md` (AVANCES). Los executors leen spec y plan.

**Repos y ramas:**
- AVANCES (`C:\Users\airsc\Documents\AVANCES`), rama `feat/consumo-materiales`, Tasks 1–5.
  - Precondición: la sección Operaciones (`OperationsProjectsPage`, ruta `/operaciones/proyectos`) existe solo sin commit en `feat/operaciones-proyectos`. La rama nueva sale de esa rama después de que el usuario la confirme. Si no la confirma, se pregunta antes de empezar la Task 5.
- vind-campo-android (`C:\Users\airsc\Documents\vind-campo-android`), rama `feat/consumo-materiales` desde `main`, Tasks 6–10.

## Global Constraints

- **Respuestas al usuario:** en español.
- **Cambios de esquema:**
  - Nada se aplica en el Supabase de producción (`tddtfhmkjlpbcqtahcgf`). Todo se prueba en la base local docker `prodlike`.
  - El SQL del histórico es una **propuesta** que el usuario aprueba aparte.
- **Datos fuera de git:** el SQL generado con datos del Excel (nombres de reparadores, parques) va a `docker/local-db/generated/`, que está en `.gitignore`. Nunca se hace commit de él. Sí se hace commit del script y de sus pruebas.
- **Unidades permitidas** (minúsculas): `pza`, `m`, `kg`, `lts`, `galones`, `rollos`, `caja`.
- **Cantidad:**
  - `numeric(12,4)`, mayor que 0, hasta 4 decimales.
  - La app acepta coma o punto como separador.
  - En Room se guarda como texto normalizado, con punto y sin ceros sobrantes (`"0.4"`).
- **Lo que no se borra nunca:**
  - Un consumo no se borra: se anula (`voided = true`, `voidedAt`, `voidedBy`).
  - Los 68 materiales existentes no se borran ni se fusionan.
- **Solo el reparador registra:** el auxiliar (`HelperScreen`) no ve la sección.
- **Hasta cuándo se edita:**
  - App: se puede editar o anular mientras el daño tenga algún proceso que no esté en `APROBADO` ni en `NO_REALIZADO`.
  - Servidor: se bloquea cuando `repair_damages.status = 'finalizado'`.
- **App:**
  - Offline primero: todo consumo pasa por la bandeja (`outbox`) con upsert por UUID.
  - Letra con los tokens de `core/ui/.../Tokens.kt` y diálogos desplazables.
  - Cada cambio de esquema Room lleva su Migration y su prueba en `MigrationTest`.
- **Teléfono:** solo el Xiaomi `PB7DVONJB6EQHANZ`, siempre con `adb -s PB7DVONJB6EQHANZ`. El Samsung `RF8RC178WFL` no se toca nunca.
- **Commits:**
  - Terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Nunca incluyen `.env`.
  - Nada de push sin un sí del usuario.
- **Verificación:**
  - Web: `npm run lint && npm run test -- --run && npm run build` y `npm audit --audit-level=high`.
  - Python: `ruff check tools/materials && pytest -q tools/materials`.
  - App: `JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"`, `.\gradlew.bat test '-Pksp.incremental=false'` y `:app:assembleDebug`.

## Rulings del plan (decisiones del controlador)

- **Tabla nueva, no la del sistema anterior.** Ya existe `public.repair_material_usage`, de Salvacon (`quantity text`, `damage_id NOT NULL`). Queda **intacta** y fuera de la vista. La tabla nueva se llama `public.repair_material_consumptions`, en el esquema `public` porque ahí viven `repair_damages` y `materials`.
- **Foto del consumo.** No usa `repair_photos`, que exige proceso y tipo de foto. La foto va dentro de la propia fila del consumo (`photoId`, `photoLocalPath`, `photoThumbPath`, `photoSha256`, `photoCapturedAt`, `photoWatermarkText`). Se sube con la fila, igual que las fotos de reparación: `fileOf` + `StoragePaths.materialPhoto`. En el servidor queda `photo_id` + `photo_storage_path`. El respaldo usa el tipo nuevo `MATERIAL_PHOTO`.
- **Claves del payload de la app.** Van con los nombres de columna de Room (camelCase), como todas las demás tablas de `OutboxPayloads`. P2b traduce todas las tablas igual.
- **Rol en el servidor.** Ningún dato del servidor separa al reparador del auxiliar. La regla "solo reparador" la aplica la app. RLS de escritura pide `private.can_write_project(project_id)` y que el daño no esté `finalizado`.
- **Paso nuevo de descarga.** El paso `MATERIALES` se agrega **al final** de `CatalogStep`. En los teléfonos que ya habían terminado `PALAS`, la descarga se reanuda solo en ese paso.
- **Exportación.** Se hace con `write-excel-file`, que es ligera y no tiene avisos altos. `xlsx` (SheetJS en npm) tiene avisos altos, así que no se usa.

## Review Focus

1. **Vista sin RLS:** si la vista no lleva `security_invoker = true`, se salta el RLS de la tabla y un cliente vería todos los consumos. La prueba SQL debe confirmar que un usuario `client` lee 0 filas (Task 1).
2. **Más de 1 000 filas:** PostgREST corta en 1 000. La web debe paginar y sumar todo; el histórico ya trae unas 385 filas (Task 4).
3. **Decimales:** al sumar 0.0104 + 0.4 debe salir exactamente 0.4104, sin errores de punto flotante como 0.41040000000000004, ni en la web ni en la app (Tasks 4 y 8).
4. **Excel con datos sucios:** unidades como "Kg" o "KG ", claves MAT inexistentes, cantidades vacías o negativas y fechas guardadas como texto. Estas filas se reportan y no rompen la carga. Una segunda ejecución no duplica nada (Task 2).
5. **Daño cerrado:** cuando todos sus procesos quedan cerrados, ni el botón ni la edición deben permitir cambios, tampoco desde una hoja que ya estaba abierta. En la base, la inserción en un daño `finalizado` falla (Tasks 1 y 8).

---

### Task 1: Migración Supabase — catálogo, tabla de consumos, RLS y vista

**Files:**
- Create: `supabase/migrations/20261215100000_repair_material_consumptions.sql`
- Create: `docker/local-db/tests/05_material_consumptions.sql`
- Create: `docker/local-db/materials_rehearsal.sh`

**Interfaces:**
- Produces (lo usan las Tasks 2, 4 y 5):
  - `public.materials` suma las columnas `code text UNIQUE`, `unit text NULL` (CHECK con las unidades permitidas, o NULL), `commercial_presentation text`, `blade_category text` y `active boolean NOT NULL DEFAULT true`.
  - `public.repair_material_consumptions`:
    - `id uuid PK`
    - `source text NOT NULL DEFAULT 'app'`, CHECK en `('app','excel_almacen')`
    - `damage_id uuid NULL` → `repair_damages(id)`
    - `project_id uuid NULL` → `projects_backoffice(id)`
    - `turbine_id uuid NULL`
    - `material_id uuid NOT NULL` → `materials(id)`
    - `quantity numeric(12,4) NOT NULL` con CHECK `> 0`
    - `unit text NOT NULL` (mismo CHECK de unidades)
    - `lot_serial text`, `comment text`
    - `photo_id uuid`, `photo_storage_path text`
    - `recorded_by uuid`, `recorded_by_name text`, `recorded_at timestamptz NOT NULL`
    - `voided boolean NOT NULL DEFAULT false`, `voided_at timestamptz`, `voided_by uuid`
    - `legacy_park text`, `legacy_turbine text`, `legacy_damage_type text`, `legacy_report_no text`
    - `legacy_started_on date`, `legacy_finished_on date`
    - `created_at`, `updated_at`
    - CHECK `damage_id IS NOT NULL OR source = 'excel_almacen'`
  - `public.repair_material_consumption_v` (`security_invoker = true`, excluye las filas `voided`), con las columnas `id, source, project_id, started_on, finished_on, repairer, wind_farm, turbine, damage_code, damage_type, report_no, material_code, material_name, blade_category, quantity, unit, lot_serial, comment, recorded_at`.

- [ ] **Step 1: Escribir las pruebas SQL que fallan.** En `05_material_consumptions.sql`, siguiendo el patrón de `04_rbac_management.sql` (`BEGIN … ROLLBACK`, `SET LOCAL ROLE authenticated` + `request.jwt.claims`), un bloque `DO` por caso, con `RAISE EXCEPTION` si falla:
  - `materials_code_unit`: insertar un material con `code 'MAT-T01'` y `unit 'kg'` funciona; con `unit 'Kg'` falla por el CHECK.
  - `consumption_needs_damage_unless_excel`: con `source='app'` y `damage_id NULL` falla; con `source='excel_almacen'` y `damage_id NULL` funciona.
  - `quantity_positive`: con `quantity 0` falla; con `0.0104` se guarda como `0.0104`.
  - `finalizado_blocks_write`: un usuario con permiso de escritura en el proyecto inserta en un daño `en_proceso`, pero en un daño `finalizado` el INSERT lanza error de RLS (`42501`).
  - `view_excludes_voided_and_respects_rls`: un staff lee en la vista las filas no anuladas; una fila con `voided=true` no aparece; un usuario `client` lee 0 filas.
  - `view_dates_app_rows`: dos consumos `app` del mismo daño, uno el 2026-12-01 y otro el 2026-12-03, dan en la vista `started_on = 2026-12-01` y `finished_on = 2026-12-03` en ambas filas. Para una fila Excel salen `legacy_started_on` / `legacy_finished_on`.
- [ ] **Step 2: Escribir `materials_rehearsal.sh`.**
  1. Corre `rehearsal.sh`.
  2. Si `public.repair_damages` no existe, aplica `docker/salvacon/work/f5_esquema.sql`.
  3. Aplica la migración nueva.
  4. Corre `tests/05`.
  5. Con `--load <archivo.sql>`, aplica además el SQL generado en la Task 2.

  Usa el mismo estilo que `rbac_rehearsal.sh`.
- [ ] **Step 3: Correrlo para ver que falla.** Run: `bash docker/local-db/materials_rehearsal.sh`. Expected: error "relation public.repair_material_consumptions does not exist".
- [ ] **Step 4: Implementar la migración.** Que sea idempotente: `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE VIEW … WITH (security_invoker = true)`. Detalles:
  - La categoría `'fabric'` ya existe en el CHECK de F5. No se toca.
  - **Políticas:**
    - `SELECT`: `private.is_staff()`.
    - `INSERT/UPDATE`: `private.can_write_project(project_id)` y `NOT EXISTS (SELECT 1 FROM repair_damages d WHERE d.id = damage_id AND d.status = 'finalizado')`.
    - Sin `DELETE` para `authenticated`.
  - **Triggers:** `update_updated_at_column` y `private.audit_row_change`, como en `materials`.
  - **Vista, para filas `app`:**
    - `started_on` y `finished_on` son `min()` / `max(recorded_at::date)` sobre el daño, como funciones de ventana.
    - `repairer` = nombre del colaborador `recorded_by`.
    - `wind_farm`, `turbine`, `damage_type` y `report_no` salen de `repair_damages` por sus FK (`repair_number` → `report_no`). Confirmar los nombres de columna en `esquema_ensayo_prod.sql` y `f5_esquema.sql`.
    - `damage_code` = posición de pala + número, como lo muestra la app.
  - **Vista, para filas Excel:** las columnas `legacy_*` y `recorded_by_name`.
- [ ] **Step 5: Correrlo para ver que pasa.** Run: `bash docker/local-db/materials_rehearsal.sh`. Expected: termina sin `ERROR` y los 6 bloques imprimen `OK`.
- [ ] **Step 6: Commit.** `git add supabase/migrations/20261215100000_repair_material_consumptions.sql docker/local-db/tests/05_material_consumptions.sql docker/local-db/materials_rehearsal.sh && git commit -m "feat(db): consumos de materiales por daño (tabla, RLS, vista)"`.

### Task 2: Importador del Excel (catálogo + histórico)

**Files:**
- Create: `tools/materials/import_almacen.py`
- Create: `tools/materials/test_import_almacen.py`
- Modify: `.gitignore` (agrega `docker/local-db/generated/`)

**Interfaces:**
- Consumes: las columnas de la Task 1.
- Produces:
  - CLI: `python -I tools/materials/import_almacen.py <excel> --sql-out docker/local-db/generated/materials_load.sql --app-json-out <ruta>` imprime en stdout un resumen (`materiales: N, consumos: N, rechazados: N`) y la lista de rechazados con el número de fila y el motivo.
  - El JSON para la app es una lista de `{id, code, name, unit, bladeCategory, active}` (lo usa la Task 7).
  - Funciones públicas:
    - `normalize_unit(raw: str) -> str | None`
    - `parse_quantity(raw) -> Decimal | None`
    - `extract_lot(comment: str | None) -> str | None`
    - `material_id(code: str) -> uuid.UUID`
    - `consumption_id(registro: str, code: str, ordinal: int) -> uuid.UUID`
    - `read_catalog(wb) -> list[Material]`
    - `read_consumptions(wb, catalog) -> tuple[list[Consumption], list[Rejected]]`
    - `render_sql(materials, consumptions) -> str`

- [ ] **Step 1: Escribir las pruebas que fallan.** Construir en el propio test un libro pequeño con openpyxl, con hojas `CATALOGO` y `CONSUMO_REPARACION`. Los encabezados van en la fila 3, para probar que se buscan por la celda `ID`. No se usan los datos reales.
  - `test_normalize_unit`:
    - `"Kg" → "kg"`, `" KG " → "kg"`, `"Galones" → "galones"`, `"pz" → "pza"`, `"pieza" → "pza"`, `"lt" → "lts"`, `"litros" → "lts"`;
    - `"onzas" → None`.
  - `test_parse_quantity`:
    - `0.4 → Decimal("0.4")`, `"0,0104" → Decimal("0.0104")`;
    - `""`, `None`, `0` y `-1` dan `None`;
    - `"1.23456"` da `None` (más de 4 decimales).
  - `test_extract_lot`:
    - `"LOTE:1000040123 (06/06/2027)" → "1000040123"`;
    - `"serie: AB-12"` da `"AB-12"`;
    - `"sin dato"` da `None`.
  - `test_ids_are_deterministic`: `material_id("MAT-001")` da el mismo valor en dos llamadas; también `consumption_id("5","MAT-002",1)`.
  - `test_read_consumptions_rejects_bad_rows`: una fila con `MAT-999` (no está en el catálogo) y otra con cantidad vacía salen en `Rejected`, con los motivos `"clave MAT desconocida"` y `"cantidad inválida"`. Las válidas toman la unidad del catálogo.
  - `test_ordinal_for_repeated_material`: el mismo registro y el mismo MAT dos veces producen ordinales 1 y 2, con ids distintos.
  - `test_render_sql_is_idempotent_shape`:
    - el SQL contiene `ON CONFLICT (id) DO UPDATE` para los consumos;
    - contiene `UPDATE public.materials SET code` con `WHERE code IS NULL AND upper(name) = upper(` para enlazar los materiales existentes;
    - contiene `source` `'excel_almacen'`;
    - va envuelto en `BEGIN; … COMMIT;`.
  - `test_dates_text_or_datetime`: `"15/03/2026"` y `datetime(2026,3,15)` dan `date(2026,3,15)`. `recorded_at` es la fecha de término a las 12:00 `America/Mexico_City`.
- [ ] **Step 2: Correrlas para ver que fallan.** Run: `pytest -q tools/materials`. Expected: falla con `ModuleNotFoundError: import_almacen`.
- [ ] **Step 3: Implementar `import_almacen.py`.**
  - **Lectura:** `openpyxl.load_workbook(path, data_only=True, read_only=True)`. Los encabezados se buscan por texto, sin importar mayúsculas ni acentos (ID, Descripción, Unidad, …).
  - **Ids:** UUID v5 con un `NAMESPACE` fijo declarado en el módulo, sobre `"material|<code>"` y `"excel_almacen|<registro>|<code>|<ordinal>"`.
  - **SQL generado:** todos los valores pasan por una función que escapa las comillas; nada de texto se interpola sin escapar. Los materiales nuevos entran con `category 'consumable'`.
- [ ] **Step 4: Correrlas para ver que pasan.** Run: `ruff check tools/materials && pytest -q tools/materials`. Expected: `8 passed`.
- [ ] **Step 5: Probar con el Excel real, sin commit del resultado.**
  - Run: `python -I tools/materials/import_almacen.py "C:\Users\airsc\Downloads\PROYECTO ALMACEN ERVIN.xlsx" --sql-out docker/local-db/generated/materials_load.sql --app-json-out ../vind-campo-android/core/data/src/main/resources/demo/materials.json`
  - Run: `bash docker/local-db/materials_rehearsal.sh --load docker/local-db/generated/materials_load.sql`, dos veces.
  - Expected: alrededor de 75 materiales y de 385 consumos, menos los rechazados que se listen. La segunda carga deja los mismos conteos (`SELECT count(*)` igual).
- [ ] **Step 6: Commit (solo el script, las pruebas y `.gitignore`).** `git add tools/materials .gitignore && git commit -m "feat(tools): importador del Excel de almacén (catálogo y consumos)"`.

### Task 3: Web — registro "Materiales" con clave y unidad

**Files:**
- Modify: `src/config/adminRegistries.js` (bloque `materiales` ~345–370 y `MATERIAL_CATEGORIES` ~60–64)
- Modify: `src/components/admin/AdminRegistryTemplate.jsx` y/o `RegistryCards.jsx`, solo si no hay forma de mostrar un texto cuando la celda está vacía.
- Test: `src/config/admin-registries-materials.test.js`

**Interfaces:**
- Consumes: las columnas de `materials` de la Task 1.
- Produces: `MATERIAL_UNITS = { pza:'Pieza', m:'Metro', kg:'Kilogramo', lts:'Litro', galones:'Galón', rollos:'Rollo', caja:'Caja' }`, exportada desde `adminRegistries.js` (la usa la Task 5 para las etiquetas).

- [ ] **Step 1: Escribir la prueba que falla.** `admin-registries-materials.test.js`:
  - el registro `materiales` tiene columnas con las claves `code`, `name`, `unit`, `commercial_presentation`, `blade_category` y `active`;
  - `source.select` incluye `code, unit, commercial_presentation, blade_category, active` y `source.order` es `'code'`;
  - `MATERIAL_CATEGORIES.fabric === 'Tela'`;
  - el campo de formulario `unit` es `input: 'select'` con las 7 opciones de `MATERIAL_UNITS`;
  - la columna `unit` muestra `'Sin unidad'` cuando el valor es null. Se prueba con RTL renderizando la tabla del registro con una fila `{unit: null}` y buscando el texto `Sin unidad`.
- [ ] **Step 2: Correrla para ver que falla.** Run: `npm run test -- --run src/config/admin-registries-materials.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar.** Si el renderizador de columnas no acepta texto para vacíos, agregar la propiedad `empty` a la definición de columna: `{ key:'unit', label:'Unidad', type:'enum', options: MATERIAL_UNITS, empty:'Sin unidad' }`, y mostrarla en la tabla y en las tarjetas.
- [ ] **Step 4: Correr la prueba y la suite del registro.** Run: `npm run test -- --run src/config src/components/admin`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): catálogo de materiales con clave, unidad y presentación"`.

### Task 4: Web — lectura, totales y exportación

**Files:**
- Create: `src/lib/materialConsumption.js`
- Test: `src/lib/materialConsumption.test.js`
- Modify: `package.json` (dependencia `write-excel-file`)

**Interfaces:**
- Consumes: la vista `repair_material_consumption_v` (Task 1).
- Produces (lo usa la Task 5):
  - `fetchConsumptions(supabase, filters) -> Promise<Row[]>`
    - `filters = { from?: 'YYYY-MM-DD', to?: 'YYYY-MM-DD', windFarm?: string, turbine?: string, repairer?: string, materialCode?: string, bladeCategory?: string }`
    - Pide páginas de 1000 con `.range()` hasta que una página llegue con menos de 1000 filas.
    - Filtra por `finished_on` (o `recorded_at::date`, según la vista) entre `from` y `to`.
  - `totalsByMaterial(rows) -> Array<{ materialCode, materialName, unit, total: string, repairs: number }>`
    - Ordenado por `materialCode`.
    - Suma exacta en enteros de diezmilésimas: `Math.round(Number(q) * 10000)`.
    - `total` se formatea sin ceros sobrantes (`"0.4104"`, `"3"`).
  - `DETAIL_COLUMNS` (el orden de la hoja CONSUMO_REPARACION):
    - `Fecha inicio`, `Fecha termino`, `Reparador`, `Parque Eólico`, `Turbina`, `Tipo de Daño`, `N° Informe`, `ID`, `Consumo Reparacion`, `Unidad`, `Descripcion`, `Lote/Serie`, `Comentarios`.
    - El usuario no pidió `N° Registro`, así que no va.
  - `TOTAL_COLUMNS`: `ID`, `Descripcion`, `Unidad`, `Total consumido`, `Reparaciones`.
  - `exportWorkbook({ kind: 'detalle' | 'totales', rows }) -> Promise<void>` llama a `writeXlsxFile` con el nombre `consumo-materiales-<kind>-<YYYY-MM-DD>.xlsx`. Las cantidades van como `Number`, las fechas como `Date` y lo demás como `String`.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `totalsByMaterial sums exactly`: filas `MAT-027` con `0.0104` y `0.4`, y `MAT-021` con `1`, dan `[{materialCode:'MAT-021', total:'1', repairs:1}, {materialCode:'MAT-027', total:'0.4104', repairs:…}]`. `repairs` cuenta los `damage_code + report_no` distintos.
  - `fetchConsumptions pages past 1000`: un supabase simulado que devuelve 1000, 1000 y 3 filas da 2003 filas y llama a `range(0,999)`, `range(1000,1999)` y `range(2000,2999)`.
  - `fetchConsumptions applies filters`: con `{windFarm:'LA MESA', from:'2026-01-01'}` se llama a `eq('wind_farm','LA MESA')` y a `gte` sobre la fecha.
  - `exportWorkbook detail columns`: con `write-excel-file` simulado (`vi.mock`), el encabezado del primer argumento es igual a `DETAIL_COLUMNS` y la celda de cantidad es de tipo `Number`.
- [ ] **Step 2: Correrlas para ver que fallan.** Run: `npm run test -- --run src/lib/materialConsumption.test.js`. Expected: FAIL.
- [ ] **Step 3: Instalar e implementar.**
  - Run: `npm install write-excel-file`.
  - Implementar las funciones de arriba en `materialConsumption.js`.
- [ ] **Step 4: Correr las pruebas y la auditoría.** Run: `npm run test -- --run src/lib/materialConsumption.test.js && npm audit --audit-level=high`. Expected: PASS, sin avisos altos.
- [ ] **Step 5: Commit.** `git add package.json package-lock.json src/lib/materialConsumption* && git commit -m "feat(web): totales y exportación de consumo de materiales"`.

### Task 5: Web — página "Consumo de materiales"

**Files:**
- Create: `src/pages/operations/MaterialConsumptionPage.jsx`
- Test: `src/pages/operations/material-consumption-page.test.jsx`
- Modify: `src/App.jsx` (ruta), `src/components/layout/SideNav.jsx` (`operationsItems`), `src/i18n/literals.en.json` (textos nuevos)

**Interfaces:**
- Consumes: `fetchConsumptions`, `totalsByMaterial`, `exportWorkbook`, `DETAIL_COLUMNS` y `TOTAL_COLUMNS` (Task 4); el cliente de `src/lib/supabase.js`.
- Produces: la ruta `/operaciones/consumo-materiales`, protegida por `RoleGuard` y `RegistryGuard registryId="proyectos"`, igual que `/operaciones/proyectos`.

- [ ] **Step 1: Escribir las pruebas que fallan** (simulando el módulo de la Task 4):
  - `muestra totales por defecto`: aparece la pestaña "Totales" activa y una fila con `MAT-027` y `0.4104`.
  - `cambia a detalle`: al hacer clic en "Detalle" aparecen los encabezados de `DETAIL_COLUMNS`.
  - `filtra`: escribir un parque y pulsar "Aplicar" llama a `fetchConsumptions` con `windFarm` puesto.
  - `exporta la pestaña activa`: en "Detalle", "Exportar a Excel" llama a `exportWorkbook` con `kind:'detalle'`.
  - `vacío`: sin filas aparece "Sin consumos en este rango" y el botón de exportar queda deshabilitado.
  - `error`: si `fetchConsumptions` rechaza, aparece "No se pudo cargar el consumo" con el botón "Reintentar".
  - `navegación`: `SideNav` muestra el enlace "Consumo de materiales" a `/operaciones/consumo-materiales`, extendiendo `sidenav-registries.test.jsx`.
  - Además, `new-modules-i18n.test.js` sigue en verde: todos los `tx()` nuevos tienen su traducción.
- [ ] **Step 2: Correrlas para ver que fallan.** Run: `npm run test -- --run src/pages/operations src/components/layout`. Expected: FAIL.
- [ ] **Step 3: Implementar la página.**
  - Mismo armazón que `OperationsProjectsPage`: `PageHeader` con overline "Centro de Operaciones" y título "Consumo de materiales", `BentoCard` y `EmptyState`.
  - **Filtros:** fechas desde y hasta, y parque, turbina, reparador y material, como texto o select. Al cargar la página los filtros arrancan vacíos.
  - **Pestañas:** Radix Tabs (`@radix-ui/react-tabs`).
  - **Tablas:** accesibles, con `<table>` y `<th scope="col">`.
  - **Cantidades:** alineadas a la derecha.
- [ ] **Step 4: Correr la verificación completa.** Run: `npm run lint && npm run test -- --run && npm run build`. Expected: todo en verde.
- [ ] **Step 5: Verificar en el navegador** con el dev server (`preview_start`) contra la base local docker con datos de la Task 2, si el entorno local la conecta. Si no, con datos simulados. Captura de "Totales" y del archivo exportado abierto.
- [ ] **Step 6: Commit.** `git commit -m "feat(web): página de consumo de materiales con exportación a Excel"`.

### Task 6: App — Room v4 (materiales y consumos)

**Files (vind-campo-android):**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/MaterialEntities.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/db/MaterialDao.kt`
- Modify:
  - `CampoDatabase.kt`: entidades, `materialDao()`, `VERSION = 4` y el KDoc "v4: consumo de materiales".
  - `Migrations.kt`: `MIGRATION_3_4`.
  - El módulo Hilt que registra las migraciones (`addMigrations(MIGRATION_2_3, MIGRATION_3_4)`).
- Generated: `core/data/schemas/.../4.json`.
- Test: `core/data/src/test/.../MigrationTest.kt` (caso nuevo) y `MaterialDaoTest.kt`.

**Interfaces:**
- Produces:
  - `MaterialEntity`, tabla `materials`:
    - `@PrimaryKey id: UUID`, `code: String`, `name: String`, `unit: String`, `bladeCategory: String?`, `active: Boolean`.
  - `MaterialUsageEntity`, tabla `material_usages`, con índice por `damageId`:
    - `@PrimaryKey id: UUID`
    - `projectId: UUID`, `turbineId: UUID`, `damageId: UUID`, `materialId: UUID`
    - `quantity: String`, `unit: String`
    - `lotSerial: String?`, `comment: String?`
    - `photoId: UUID?`, `photoLocalPath: String?`, `photoThumbPath: String?`, `photoSha256: String?`, `photoCapturedAt: Instant?`, `photoWatermarkText: String?`
    - `recordedBy: UUID`, `recordedAt: Instant`
    - `voided: Boolean = false`, `voidedAt: Instant? = null`, `voidedBy: UUID? = null`
    - `updatedAt: Instant`
  - `MaterialDao`:
    - `upsertMaterials(list)`
    - `observeActiveMaterials(): Flow<List<MaterialEntity>>` (ordenada por `code`)
    - `material(id: UUID): MaterialEntity?`
    - `upsertUsage(u)`
    - `usage(id: UUID): MaterialUsageEntity?`
    - `observeUsages(damageId: UUID): Flow<List<MaterialUsageWithMaterial>>` (solo las no anuladas, por `recordedAt`)
    - `recentMaterialIds(recordedBy: UUID, limit: Int): List<UUID>`
  - `MaterialUsageWithMaterial(usage: MaterialUsageEntity, code: String, name: String)` (Room `@Embedded` + columnas).

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `MigrationTest.migrate3To4_keepsDataAndAddsTables`: crea la v3 con una fila en `repair_photos` y en `outbox`, migra a 4, comprueba que esas filas siguen y que se pueden insertar y leer filas en `materials` y `material_usages`.
  - `MaterialDaoTest.observeUsagesHidesVoided`: dos consumos, uno con `voided=true`; `observeUsages` emite solo el otro.
  - `MaterialDaoTest.recentMaterialIdsByRecorder`: devuelve los ids de los más recientes primero, sin repetir, como máximo `limit`.
- [ ] **Step 2: Correrlas para ver que fallan.** Run: `.\gradlew.bat :core:data:testDebugUnitTest --tests "*MigrationTest*" --tests "*MaterialDaoTest*" '-Pksp.incremental=false'`. Expected: no compila o falla.
- [ ] **Step 3: Implementar.**
  - Entidades, DAO y `VERSION = 4`.
  - `MIGRATION_3_4` con el SQL copiado de `schemas/.../4.json` una vez generado.
  - Se registra igual que `MIGRATION_2_3`.
- [ ] **Step 4: Correr la suite de `core:data`.** Run: `.\gradlew.bat :core:data:testDebugUnitTest '-Pksp.incremental=false'`. Expected: PASS.
- [ ] **Step 5: Commit.** Incluye `4.json`: `git commit -m "feat(data): Room v4 con materiales y consumos"`.

### Task 7: App — descarga del catálogo de materiales

**Files:**
- Modify:
  - `data/catalog/CatalogStep.kt`: agrega `MATERIALES("Materiales")` al final.
  - `CatalogChunk.kt`: `materials: List<MaterialEntity> = emptyList()` y `plus`.
  - `CatalogWriter.kt`: `materialDao().upsertMaterials`.
  - `FakeCatalogGateway.kt`: `CatalogStep.MATERIALES -> CatalogChunk(materials = demoMaterials)`.
- Create:
  - `core/data/src/main/resources/demo/materials.json` (lo genera la Task 2; si no está, 10 materiales escritos a mano con claves MAT-001…MAT-010 y unidades de las 7 permitidas).
  - `data/catalog/DemoMaterials.kt`: `fun loadDemoMaterials(): List<MaterialEntity>` lee el recurso con `kotlinx.serialization`.
- Test: `CatalogDownloaderTest` (casos nuevos) y `DemoMaterialsTest`.

**Interfaces:**
- Consumes: `MaterialEntity` y `MaterialDao` (Task 6).
- Produces: el teléfono tiene `materials` llenos después de la descarga.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `CatalogDownloaderTest.downloadsMaterialsStep`: tras `download(id)`, `materialDao().observeActiveMaterials().first()` no está vacío e `isComplete(id)` es `true`.
  - `CatalogDownloaderTest.resumesOnlyMaterialsAfterUpgrade`: con `download_state.lastCompletedStep = "PALAS"`, `download(id)` pide al gateway **solo** `MATERIALES`. Se verifica con un gateway espía.
  - `DemoMaterialsTest.allUnitsAllowedAndCodesUnique`: todas las unidades están en `{pza,m,kg,lts,galones,rollos,caja}` y las claves no se repiten.
- [ ] **Step 2: Correrlas para ver que fallan.**
- [ ] **Step 3: Implementar.** La lista de pasos de la pantalla de descarga muestra "Materiales" sin cambios en la UI, porque usa `CatalogStep.label`. Comprobarlo con la captura existente de Roborazzi; si cambia, regrabarla.
- [ ] **Step 4: Correr `:core:data:testDebugUnitTest` y `:app:testDebugUnitTest`.** Expected: PASS. Regrabar la captura de la descarga si cambió (`-Proborazzi.test.record=true`) y revisarla.
- [ ] **Step 5: Commit.** `git commit -m "feat(data): paso de descarga de materiales"`.

### Task 8: App — repositorio de consumos (reglas, bandeja, respaldo)

**Files:**
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/palas/MaterialUsageRepository.kt`
- Create: `core/data/src/main/kotlin/com/vindgroup/campo/data/palas/Quantity.kt`
- Modify:
  - `data/sync/OutboxPayloads.kt`: clave `"repair_material_consumptions" to listOf("id")` y su `fileOf`.
  - `StoragePaths.materialPhoto(projectId, damageId, photoId) = "field-photos/$projectId/$damageId/materiales/$photoId.jpg"`.
  - `data/backup/BackupInfo.kt`: `MATERIAL_PHOTO`.
  - `BackupQueue.kt`: la rama de `MATERIAL_PHOTO` lee `photoLocalPath` de `material_usages`.
  - `P2aDaos.kt`: reconciliación de `MATERIAL_PHOTO`, como en `REPAIR_PHOTO`.
- Test: `MaterialUsageRepositoryTest.kt`, `QuantityTest.kt`, y casos nuevos en `OutboxPayloadsTest` y `BackupQueueTest`.

**Interfaces:**
- Consumes: `MaterialDao` (Task 6); `RepairDao` / `RepairRepository.observeDamage` para el estado de los procesos; `OutboxDao`.
- Produces (lo usa la Task 9):
  - `object Quantity { fun parse(text: String): BigDecimal?; fun format(value: BigDecimal): String }`. `parse` acepta coma o punto, exige > 0, hasta 4 decimales y ≤ 99 999 999.9999.
  - `data class MaterialInput(materialId: UUID, quantityText: String, lotSerial: String?, comment: String?, photo: MaterialPhoto?)`
  - `data class MaterialPhoto(id: UUID, localPath: String, thumbPath: String, sha256: String, capturedAt: Instant, watermarkText: String)`
  - En `MaterialUsageRepository`:
    - `fun canEdit(damageId: UUID): Flow<Boolean>`: es `true` si algún proceso del daño no está en `APROBADO` ni en `NO_REALIZADO`. Un daño sin filas de proceso cuenta como abierto.
    - `suspend fun add(damageId: UUID, input: MaterialInput, by: UUID): Result<UUID>`
    - `suspend fun edit(usageId: UUID, input: MaterialInput, by: UUID): Result<Unit>`
    - `suspend fun void(usageId: UUID, by: UUID): Result<Unit>`
    - `fun observe(damageId: UUID): Flow<MaterialsUi>` con `MaterialsUi(items: List<MaterialUsageWithMaterial>, totals: List<MaterialTotal>)` y `MaterialTotal(code: String, name: String, unit: String, total: String)`.
  - **Errores** (de la lista fija de `AppError`; si alguno no existe, se agrega con este código):
    - `MAT-CANT-01` "Cantidad inválida";
    - `MAT-CERR-01` "El daño ya está cerrado: no se pueden cambiar materiales";
    - `MAT-DESC-01` "Material no encontrado".

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `QuantityTest`:
    - `parse("0,4") == BigDecimal("0.4")`;
    - `parse("0.0104")` funciona;
    - `parse("1.23456")`, `parse("0")`, `parse("-1")`, `parse("abc")` y `parse("")` dan `null`;
    - `format(BigDecimal("3.5000")) == "3.5"`;
    - `format(BigDecimal("3")) == "3"`.
  - `MaterialUsageRepositoryTest`:
    - `addCopiesUnitFromCatalogAndEnqueues`: el consumo guarda `unit` igual a la del material, `quantity "0.4"`, y la bandeja tiene una fila `repair_material_consumptions` con su id en `PENDING`.
    - `editUpsertsSameIdWithoutDuplicatingOutboxRows`: tras `add` + `edit`, sigue habiendo un solo consumo y las filas de la bandeja de ese id siguen la regla actual (la última pendiente reemplaza a la anterior). Nunca hay dos consumos.
    - `voidKeepsRowAndHidesIt`: tras `void`, `usage(id)` existe con `voided=true` y `observe(damageId).first().items` no lo contiene.
    - `closedDamageRejectsAll`: con todos los procesos en `APROBADO` o `NO_REALIZADO`, `add`, `edit` y `void` fallan con `MAT-CERR-01` y no se escribe nada.
    - `openWhileAnyProcessOpen`: con el proceso 1 en `APROBADO` y el 2 en `BORRADOR`, `canEdit` emite `true`.
    - `totalsSumExactly`: `0.0104 + 0.4` del mismo material da `total == "0.4104"`.
    - `invalidQuantityRejected`: `"0"` falla con `MAT-CANT-01`.
    - `photoIsBackedUpAndUploaded`: un `add` con foto crea un `backup_items` `MATERIAL_PHOTO` de revisión 0. `OutboxPayloads.build` de esa fila trae `storagePath` = `field-photos/<p>/<d>/materiales/<photo>.jpg`; el `FileUpload` trae su `sha256`, y `photoLocalPath` y `photoThumbPath` no van en el JSON.
  - `OutboxPayloadsTest.materialUsageWithoutPhotoHasNoFile`: sin foto, `file == null`.
- [ ] **Step 2: Correrlas para ver que fallan.**
- [ ] **Step 3: Implementar.**
  - **Escritura:** `add`, `edit` y `void` vuelven a comprobar `canEdit` dentro de la misma transacción de Room (`db.withTransaction`), así una hoja abierta antes del cierre no logra escribir.
  - **Bandeja:** se encola con `dependsOn = null`, porque el daño viene del servidor.
  - **Campos locales:** se suman a `LOCAL_ONLY` `photoLocalPath` y `photoThumbPath`.
  - **Foto:** el archivo y el respaldo usan las mismas funciones que `RepairRepository.backUp`.
- [ ] **Step 4: Correr `:core:data:testDebugUnitTest`.** Expected: PASS, sin pruebas previas rotas.
- [ ] **Step 5: Commit.** `git commit -m "feat(palas): repositorio de consumo de materiales"`.

### Task 9: App — sección "Materiales usados" y hoja de captura

**Files:**
- Create:
  - `app/src/main/kotlin/com/vindgroup/campo/palas/MaterialsSection.kt`: lista, totales y botón.
  - `app/src/main/kotlin/com/vindgroup/campo/palas/MaterialSheet.kt`: hoja inferior desplazable.
  - `app/src/main/kotlin/com/vindgroup/campo/palas/MaterialsViewModel.kt`.
- Modify: `ProcessListScreen.kt`: la sección va debajo de la lista de procesos, en `ProcessListContent`.
- Test:
  - `app/src/test/.../palas/MaterialsViewModelTest.kt`
  - `MaterialsScreenshotTest.kt` (Roborazzi: lista con 2 consumos y totales, hoja vacía, hoja con error, daño cerrado; a `fontScale 1.3` y en horizontal)

**Interfaces:**
- Consumes: `MaterialUsageRepository`, `Quantity` y `MaterialInput` (Task 8); `MaterialDao.observeActiveMaterials` y `recentMaterialIds` (Task 6); `session.collaboratorId` como `by`.
- Produces:
  - `MaterialsViewModel` (Hilt; lee `damageId` y `projectId` de `SavedStateHandle`, como `ProcessListViewModel`).
  - `state: StateFlow<MaterialsState>`, con `MaterialsState(items, totals, canEdit: Boolean, sheet: SheetState?)`.
  - `SheetState(editingId: UUID?, query: String, options: List<MaterialOption>, selected: MaterialOption?, quantityText: String, lotSerial: String, comment: String, photo: MaterialPhoto?, error: String?)`.
  - Acciones: `openNew()`, `openEdit(id)`, `search(q)`, `select(option)`, `setQuantity(t)`, `setLot(t)`, `setComment(t)`, `save()`, `void(id)`, `dismiss()`.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `MaterialsViewModelTest`:
    - `searchMatchesNameOrCode`: `"mat-027"` y `"ampreg"` encuentran `MAT-027`.
    - `recentFirst`: con un consumo previo de `MAT-021`, la lista sin búsqueda empieza por `MAT-021`.
    - `saveShowsUnitAndClosesSheet`: elegir material + `"0,4"` + `save()` cierra la hoja, y `items` trae `0.4 kg`.
    - `invalidQuantityShowsError`: `"0"` + `save()` deja la hoja abierta con `error == "Cantidad inválida"`.
    - `closedDamageHidesActions`: con el daño cerrado, `canEdit=false` y `openNew()` no abre la hoja.
  - Textos de pantalla exactos:
    - título de sección "Materiales usados";
    - botón "+ Agregar material";
    - en la hoja, "Material", "Cantidad", "Lote / serie (opcional)", "Comentario (opcional)", "Foto (opcional)", "Guardar" y "Anular";
    - vacío: "Aún no hay materiales registrados en este daño";
    - cerrado: "Daño cerrado: los materiales ya no se pueden cambiar".
- [ ] **Step 2: Correrlas para ver que fallan.**
- [ ] **Step 3: Implementar la UI.**
  - **Unidad:** fija junto al campo de cantidad, como `suffix` del `OutlinedTextField`.
  - **Teclado:** `KeyboardType.Decimal`.
  - **Anular:** pide confirmación con un diálogo desplazable: "¿Anular este material? Quedará registrado como anulado.".
  - **Auxiliar:** `HelperScreen` no cambia.
  - En esta task el botón de foto queda **oculto**. Se agrega en la Task 10.
- [ ] **Step 4: Correr `:app:testDebugUnitTest`, grabar y revisar las capturas.** Expected: PASS. A `fontScale 1.3` ningún texto se corta.
- [ ] **Step 5: Commit.** `git commit -m "feat(palas): sección de materiales usados por daño"`.

### Task 10: App — foto opcional del consumo

**Files:**
- Modify:
  - `core/data/.../photos/PhotoTarget.kt`: `MaterialEvidence(projectId: UUID, damageId: UUID, usageId: UUID?, teamId: UUID, memberId: UUID)`.
  - `MaterialsViewModel.kt` y `MaterialSheet.kt`: botón "Foto (opcional)", miniatura y "Quitar foto".
  - La recuperación de borradores (`CaptureDrafts.accepts`), como en `ProcessViewModel` líneas ~238 y ~535.
- Test: casos nuevos en `MaterialsViewModelTest` y captura de la hoja con foto.

**Interfaces:**
- Consumes: la cámara y los borradores existentes (`CaptureDrafts.create/review`), y `MaterialPhoto` (Task 8).
- Produces: un consumo guardado con `photoId` y sus campos de foto.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `photoIsOptional`: guardar sin foto funciona y deja `photoId == null`.
  - `photoAttachesToSheet`: un borrador `MaterialEvidence` para este daño, al revisarse, llena `sheet.photo`. Tras `save()`, el consumo trae `photoId` igual al id del borrador.
  - `draftRecoveredAfterProcessDeath`: un borrador `MaterialEvidence` pendiente, al recrear el ViewModel, vuelve a abrir la hoja con la foto.
  - `noCommentRequired`: con foto y sin comentario se guarda sin error.
- [ ] **Step 2: Correrlas para ver que fallan.**
- [ ] **Step 3: Implementar.** La marca de agua y la vista previa son las que ya existen. El comentario no es obligatorio.
- [ ] **Step 4: Correr `.\gradlew.bat test '-Pksp.incremental=false'` y `:app:assembleDebug`.** Expected: la suite completa en verde (más de 517 pruebas) y el APK generado.
- [ ] **Step 5: Probar en el Xiaomi.**
  - `adb -s PB7DVONJB6EQHANZ install -r app/build/outputs/apk/debug/app-debug.apk`.
  - **Recorrido:**
    1. Abrir un daño.
    2. Agregar `MAT-027` con `0,4` (debe mostrar `kg`).
    3. Agregar otro con foto.
    4. Editar el primero y luego anularlo.
  - **Sin red:** quitar la red (con el sí del usuario, como en P2a), capturar, reconectar y ver que la bandeja queda en `SENT`.
  - **Daño cerrado:** cerrar el daño (todos los procesos aprobados u omitidos) y comprobar que aparece el aviso y no hay botón.
  - Capturas de cada paso.
- [ ] **Step 6: Commit.** `git commit -m "feat(palas): foto opcional en el consumo de materiales"`.

---

## Cierre

- **Revisión final:** de las dos ramas.
- **Antes de integrar:**
  - no se hace merge ni push sin el sí del usuario;
  - aplicar la migración y el SQL del histórico en producción es una petición aparte, que pide la aprobación explícita del usuario.
- **Pendiente para P2b:**
  - la traducción del payload de `repair_material_consumptions` al servidor real;
  - el rol de reparador en RLS.

### Compuertas obligatorias para P2b

Ninguna de las dos se puede saltar: sin ellas el consumo capturado en la app puede rebotar en silencio o mezclar ids.

- **P2b-1. Daño cerrado: app vs. servidor.**
  - La app decide si un daño está cerrado con los `process_runs` locales; el servidor lo decide con `repair_damages.status = 'finalizado'` (política de escritura de `repair_material_consumptions`).
  - Los daños de Salvacon llegan `finalizado` y sin runs: la app los vería editables y el servidor rechazaría cada alta.
  - Descargar el estado del daño en PALAS y exigir `status != 'finalizado'` en `canEdit`.
  - La pasarela de P2b debe traducir los rechazos de RLS, 403 y FK a un estado terminal REJECTED que no bloquee el resto de la bandeja de salida ni el cierre de sesión (SES-PEND-01) y que muestre un error con código.
  - Acordar con el usuario quién pone `finalizado` y cuándo.
- **P2b-2. IDs del catálogo demo.**
  - El JSON demo de P2a usa `uuid5(code)`; los materiales enlazados por nombre en la base conservan su id original.
  - Room no tiene índice único sobre `materials.code`.
  - Antes de servir el catálogo real: o se limpian los datos demo de P2a al actualizar, o se vuelven a indexar por `code`; y se añade un índice único sobre `code` en la siguiente migración de Room.
  - Además: `photoSha256`, `photoCapturedAt` y `photoWatermarkText` no tienen columna en el servidor; decidir si se añade `photo_captured_at`.
