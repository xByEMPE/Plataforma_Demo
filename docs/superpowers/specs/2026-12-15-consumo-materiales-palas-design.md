# Consumo de materiales en reparación de palas — diseño

Fecha: 2026-12-15 · Alcance: app de campo Android (`vind-campo-android`) + web AVANCES + Supabase.
Ejemplo de hoy: `PROYECTO ALMACEN ERVIN.xlsx` (hojas CATALOGO, CONSUMO_REPARACION, ENTRADAS, INVENTARIO).

## 1. Intención
El reparador de palas anota en la app, mientras trabaja, qué materiales y cuánto consumió en cada reparación (daño), con foto de evidencia opcional. En la web se ve el total consumido y se exporta. Sustituye la hoja CONSUMO_REPARACION del Excel que hoy se llena a mano.

Por qué (lectura del controlador, no corregida por el usuario): saber cuánto material cuesta cada reparación y controlar el consumo.

## 2. Metas, no-metas, anti-metas
- **Metas**
  - Registro por **daño** desde la app, sin conexión, con unidad fija por material, cantidad decimal, lote/serie opcional y foto opcional.
  - Totales y detalle en la web, con exportación a Excel que tenga las columnas de CONSUMO_REPARACION.
- **No-metas (por ahora)**
  - Entradas al almacén, stock e inventario: las hojas ENTRADAS e INVENTARIO quedan fuera.
  - Costos y precios.
  - Registro por proceso.
  - Alertas de stock mínimo.
- **Anti-metas**
  - Que el reparador elija la unidad y meta "kg" donde va "pza".
  - Que se pierda o duplique un consumo por falta de red.
  - Que anotar materiales frene el flujo del proceso: no es obligatorio para enviar a Calidad.

## 3. Restricciones
- App:
  - offline-first con la bandeja de envío existente (outbox: PENDING→SENDING→SENT|ERROR, upsert por UUID, sin duplicados);
  - nunca borra lo capturado;
  - lista fija de códigos de error;
  - cada cambio de esquema Room lleva Migration y prueba;
  - letra legible (tokens de `Tokens.kt`) y diálogos desplazables.
- El servidor de la app hoy es **ficticio** (P2a). La conexión real con Supabase llega en P2b. Hasta entonces, lo que se capture en la app no llega a la web (ver §8, decisión 1).
- Base de datos: los cambios se entregan como migración en `supabase/migrations` y propuesta. **No se aplican en producción sin aprobación del usuario.**
- Ya existe `public.materials` (`category` ∈ consumable/tool/substance, `name`, `description`, `brands`, único `(category,name)`, RLS por registro `materiales`), sin clave ni unidad y sin relación con nada.
- Teléfono de pruebas: solo el Xiaomi `PB7DVONJB6EQHANZ`.

## 4. Enfoques considerados
| Enfoque | Ventaja | Costo |
|---|---|---|
| **Por daño (elegido por el usuario)** | Igual que el Excel. El total por reparación sale directo y se anota menos. | No dice en qué proceso se usó. |
| Por proceso | Más detalle (laminado vs. pintura). | Se repiten materiales en varios procesos y hay más toques. |
| Solo en la web (sin app) | Rápido de construir. | No cumple "durante el proceso de trabajo". |

## 5. Diseño

### 5.1 Datos (Supabase)
- **`public.materials`: agregar**
  - `code text unique` (p. ej. `MAT-001`);
  - `unit text not null`, con los valores del catálogo: `pza`, `m`, `kg`, `lts`, `galones`, `rollos`, `caja`;
  - `commercial_presentation text`;
  - `blade_category text` (categoría del Excel, p. ej. "Consumibles de Vacío");
  - `active boolean default true`.
- **Unidades:** se normalizan a minúsculas, así que "Kg" y "kg" quedan como `kg`. La categoría existente (consumable/tool/substance) se mapea por defecto a `consumable`. Esto es decisión del controlador; se puede corregir en la web.
- **Carga inicial:** los ~75 materiales de la hoja CATALOGO. La fuente es un script de importación que se revisa antes de aplicarlo.
- **Nueva tabla `rollout.repair_material_usages`** (o en el esquema donde vivan `process_runs`/`photos` en P2b; lo verifica el builder):
  - `id uuid pk` (lo genera la app);
  - `damage_id` → daño; `project_id`; `turbine_id`;
  - `material_id` → `materials`;
  - `quantity numeric(12,4) > 0`;
  - `unit text`: copia de la unidad del material al momento de registrar, para que el histórico no cambie si cambia el catálogo;
  - `lot_serial text null`;
  - `comment text null`;
  - `photo_id uuid null` (foto opcional, misma tubería que las fotos de reparación);
  - `recorded_by` (colaborador); `recorded_at timestamptz`;
  - `voided boolean default false`, `voided_at`, `voided_by`: anular en vez de borrar;
  - `created_at`, `updated_at`.
- **RLS:**
  - el reparador inserta y actualiza lo suyo mientras el daño no esté cerrado;
  - personal interno (`is_staff`) lee;
  - auditoría con el trigger existente.
- **Vista `repair_material_consumption_v`** para la web y la exportación. Por fila: fecha inicio/término de la reparación (min/max de `recorded_at` o de las fechas del daño, a decidir por el builder según lo que exista), reparador, parque, turbina, pala/código del daño, tipo de daño, nº de informe (si existe en el modelo; si no, columna vacía), clave MAT, cantidad, unidad, descripción, lote/serie y comentario. Excluye las anuladas.

### 5.2 App de campo (palas)
- **Pantalla del daño** (lista de procesos del daño): nueva sección **"Materiales usados"**:
  - una lista con descripción, cantidad, unidad y miniatura si hay foto;
  - un total por material si se repite;
  - el botón **"+ Agregar material"**.
- **Agregar o editar (hoja inferior):**
  1. **Material:** buscador por nombre o clave dentro del catálogo descargado, con los recientes primero.
  2. **Cantidad:** teclado numérico, decimales con punto o coma, hasta 4 decimales, > 0. La unidad se muestra fija junto al campo (p. ej. "0.4 kg").
  3. **Lote / serie (opcional).**
  4. **Comentario (opcional).**
  5. **Foto (opcional):** usa la cámara existente con marca de agua y vista previa. Aquí el comentario de la foto **no** es obligatorio: el material ya da contexto (decisión del controlador). La foto se respalda en Documents/VND APP como las demás.
  - **Guardar** encola el registro en la bandeja (tabla nueva en la cola, después del daño).
- **Editar o anular:** se permite mientras el daño tenga algún proceso que no esté APROBADO ni NO_REALIZADO (ver §6b). Anular deja la fila con `voided=true`; nunca se borra. Una anulación por error se corrige agregando de nuevo.
- **Catálogo:** la descarga inicial suma un paso "Materiales" (reanudable como los demás). Los materiales `active=false` no se ofrecen, pero se siguen mostrando en registros viejos.
- **Room:** tablas `materials` y `material_usages` (+ Migration v3→v4 y su prueba). El respaldo y el envío siguen las reglas actuales.
- **Quién:** el reparador. Para el auxiliar de reparación, ver §8, decisión 3.

### 5.3 Web (AVANCES)
- **Registro "Materiales":** se suman las columnas Clave, Unidad, Presentación, Categoría de pala y Activo.
- **Nueva página "Consumo de materiales" (Operaciones):**
  - Filtros: rango de fechas, parque, turbina, reparador, material y categoría.
  - Pestaña **"Totales"**: material, clave, unidad y total consumido en el filtro, con el número de reparaciones.
  - Pestaña **"Detalle"**: una fila por registro, con las columnas de CONSUMO_REPARACION.
  - **Exportar a Excel (.xlsx)** de la pestaña activa, con encabezados en español y cantidades numéricas, sin texto.
  - Estados: vacío ("Sin consumos en este rango"), cargando, error.
- **Acceso:** los mismos roles que hoy ven operaciones de palas. El builder lo confirma en `rbac` / matriz de permisos del plan de trabajo.

## 6. Pruebas y verificación
- **App:**
  - unitarias de repositorio: encolado sin duplicados, anulación sin borrar, edición bloqueada tras APROBADO;
  - Migration v3→v4;
  - UI con letra 1.3 y en horizontal;
  - un escenario sin red → reconexión;
  - comprobación en el Xiaomi.
- **Web:** Vitest + RTL de la página (filtros, totales, exportación) y prueba de la vista SQL en `docker/local-db/tests`.
- **SQL:** migración probada en la base local de docker, nunca directo en producción.

## 6b. Respuestas a la revisión del builder (decisiones del controlador, marcadas como tal)
- **Daños en Supabase.** `public.repair_damages` existe (cargado del sistema anterior, con `status` como `en_proceso` / `finalizado`). `usages.damage_id` es una **FK real** a `public.repair_damages(id)`. `photo_id` queda **sin FK** (nullable): la tabla de fotos de reparación del contrato llega con P2b.
- **Materiales existentes** *(decisión del controlador)*. `public.materials` ya tiene unas 68 filas reales del sistema anterior, en mayúsculas y sin unidad (p. ej. ORBITAL / tool, PEEL PLY / consumable).
  - Se conservan intactas: no se borran ni se fusionan.
  - Los 75 materiales del Excel entran como filas nuevas con `code` y `unit`. Para no chocar con el único `(category,name)`, se usa el nombre del Excel tal cual. Si coincidiera exactamente con uno existente, se completa esa fila con code y unit en vez de duplicarla.
  - `unit` es **nullable** en la tabla.
  - La app y el formulario de consumo solo ofrecen materiales con `code` y `unit`.
  - En el registro web, las filas sin unidad se muestran con la marca "Sin unidad" para completarlas después.
  - `blade_category` queda como columna aparte. `category` (consumable/tool/substance) no cambia; las filas nuevas usan `consumable`.
- **Cuándo deja de poder editarse** *(decisión del controlador)*:
  - En la app, se edita y anula mientras el daño tenga algún proceso que no esté APROBADO ni NO_REALIZADO. Es decir, se bloquea cuando todos sus procesos están cerrados. Esto sustituye la regla anterior de "ningún proceso APROBADO", que bloquearía demasiado pronto: el proceso 1 se aprueba mientras se trabaja en el 5.
  - En el servidor, RLS bloquea inserción y edición cuando `repair_damages.status = 'finalizado'`.
- **Servidor de la app hasta P2b** *(decisión del controlador, igual que P2a)*:
  - Se amplía el servidor ficticio. `FakeCatalogGateway` sirve el catálogo de los 75 materiales (datos de demo en main) y `FakeUploadGateway` acepta la tabla `repair_material_usages` con upsert por UUID.
  - Las claves del payload siguen los nombres de columna de §5.1, para que P2b solo cambie el gateway.
- **Ediciones y anulaciones en la bandeja.** Cada cambio encola la fila completa y el servidor hace upsert por `id`: la última escritura gana.
  - El orden de dependencia es material → daño → consumo.
  - La foto se encola como las fotos de reparación y apunta al consumo.
  - La web es de **solo lectura** sobre los consumos, así que no hay conflictos.
- **Claves locales.** `DamageEntity.id` es `UUID`. `material_usages.damageId` también es UUID.

## 7. Lo que queda al builder
- El esquema exacto (`rollout` vs `public`) y los nombres de FK a daños, parques y turbinas, según lo que exista en Supabase.
- De dónde salen "Fecha inicio/término" y "Nº informe" en la vista.
- La librería de exportación .xlsx ya usada en AVANCES (o la más ligera, si no hay ninguna).

## 8. Decisiones del usuario (2026-12-15)
1. **Se carga el histórico del Excel.** La hoja CONSUMO_REPARACION tiene unas 385 filas, que se cargan para que la web tenga datos antes de P2b. Cómo se hace *(decisión del controlador)*:
   - Va en un script de importación revisable con salida SQL. Se prueba primero en la base local de docker. En **producción, solo con la aprobación del usuario**.
   - Cada fila lleva `source = 'excel_almacen'`. `damage_id` es **nullable** solo para estas filas: el Excel identifica la reparación por parque ("LA MESA"), número de turbina, tipo de daño y nº de informe, no por el id del daño.
   - Se guardan las columnas `legacy_park`, `legacy_turbine`, `legacy_damage_type`, `legacy_report_no`, `legacy_started_on` y `legacy_finished_on`, y la vista las usa cuando no hay `damage_id`. Un CHECK exige `damage_id` o `source = 'excel_almacen'`.
   - El material se enlaza por la clave MAT. La unidad se normaliza.
   - El campo comentario se guarda en `comment`. Si trae "LOTE:" o "SERIE:", ese dato se copia también a `lot_serial`.
   - Una fila sin clave MAT válida o con cantidad ≤ 0 se reporta y no se carga.
   - El script es idempotente: genera un UUID determinista por fila, así que cargarlo dos veces no duplica nada.
2. **Ventana de edición: hasta que se cierre el daño.** Es la regla de §6b: en la app, hasta que todos sus procesos estén cerrados; en el servidor, `status = 'finalizado'`.
3. **Solo el reparador registra materiales.** El auxiliar no ve el botón. En el servidor, RLS exige que `recorded_by` tenga rol de reparador en el equipo del daño. El builder confirma cómo se expresa ese rol en el modelo.
