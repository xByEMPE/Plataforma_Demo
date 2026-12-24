# Etapa 3 (2 de 3) — Informe de reparación VND-F01-COP-OPE-PRO-002 — diseño

Fecha: 2026-12-23 · Rama: `feat/portal-etapa1b` · Base: Docker `avances-norm-db` (nunca la nube sin aprobación).
Formato de referencia: `C:\Users\Usuario\Downloads\ReporteReparacion.pdf` (59 págs., WTG 301 El Porvenir, reporte 61; ≈258 MB,
no cabe en el repo: extraer texto con `pdftotext -layout`).

## Intención
Que el portal arme solo el informe oficial de reparación de cada daño, con el formato PRO-002, y que ese informe recorra el
circuito de revisión y firma: lo genera el técnico, lo revisa el coordinador de palas, Calidad lo acepta (y eso libera el daño
al cliente) y el cliente lo firma. Hoy el informe se arma a mano en Word.

Dicho por el usuario (23-dic):
- «Lo estático es hasta antes del reporte de imágenes»; la parte variable (una sección por proceso con sus valores y fotos)
  se genera según los procesos de cada reparación, con los datos que ya manda la app.
- «Cuando el técnico marque el daño como finalizado, al generar el reporte genere la tabla de consumibles utilizados.»
- Es **el documento oficial**: pasa por revisión y firma del cliente.

Decisiones del usuario (23-dic, en la conversación):
1. **Liberar = aceptar el informe** (opción A): el botón «Liberar daño» de la parte 1 se convierte en aceptar el informe; el
   cliente ve el daño y su informe al mismo tiempo.
2. **Herramientas:** las marca en el portal quien arma el informe (opción A).
3. **Quién arma el informe: el técnico** (opción A), desde «Mis informes de reparación».
4. **Cómo se guarda:** cada versión guarda una foto fija de sus datos y el PDF se dibuja en el navegador con jsPDF (opción 1).
5. **Circuito con devoluciones (23-dic):** el coordinador aprueba (pasa a Calidad) o **devuelve al técnico** con motivo; Calidad
   acepta (libera) o **devuelve al coordinador** con motivo; el coordinador corrige él mismo o lo devuelve al técnico.
6. **Las correcciones cambian solo el informe** (23-dic): el técnico y el coordinador corrigen el borrador del informe en el
   portal (no en la app); los datos de campo y el Excel de Almacén se quedan con lo capturado.
7. **Herramientas = lista completa (23-dic):** se imprimen las 39 herramientas del catálogo `public.tools` (propuesta `cal_06`,
   del Excel «Tools Kit A B C») y el técnico marca con X solo las que usó. No hay kits ni herramientas por paso.
8. **Materiales por paso, sin tablas de X (23-dic):** «La app de campo tiene una secuencia de pasos definidos, en cada secuencia
   el técnico carga lo consumido en esa secuencia (lista de materiales y consumibles), no hace marcación de 1 x 1 y eso es lo
   que plasma en el reporte PDF; si algún campo o valor no corresponde simplemente se omite.» Las tablas fijas «Sustancias
   químicas utilizadas» y «Descripción de telas empleadas» del ejemplo **no** se imprimen como listas con X.

## Lo que ya existe (no se rehace)
- **Circuito de informes** `cal_01` (aplicado en Docker, sin pantallas): `service_reports` (uno por daño, `report_type
  'reparacion'`, `folio`) y `service_report_versions` (`version_no`, `status` ENVIADO_A_REVISION → REVISION_COORDINADOR →
  ENVIADO_A_CALIDAD | RECHAZADO → REVISION_CALIDAD → ACEPTADO | RECHAZADO; `released_by/at`; `client_signed_by/at`,
  `client_signature_file_id`; `file_id`). `private.guard_report_version`: versión nueva solo si la anterior fue rechazada;
  coordinador = `repair_reviews:approve`, Calidad = `quality:write`; no se acepta con observaciones abiertas; una versión
  aceptada o rechazada no cambia. `service_report_observations` (motivos de coordinador/Calidad; el cliente no las ve).
  `sign_service_report` (hoy exige subir una imagen de firma al bucket `service-reports`).
- `private.repair_released(d)` ya cuenta como liberado un daño finalizado con informe ACEPTADO (o firma `calidad`). La vista
  del cliente `client_released_damages` usa esa función.
- Parte 1 (`cal_05`): procesos aprobados por Calidad, correcciones con rastro, `release_repair_damage` (firma `calidad`),
  pantallas Por revisar / Archivo, etiquetas cortas de parámetros (`src/pages/operations/review/parameterLabels.js`).
- Datos de la app: `repair_damages` (número de reparación, serie de pala, fecha, temperatura y humedad, `severity` =
  categorización, profundidad, concha `shell_side`, borde `edge_side`, radios, largo y ancho), `process_runs.params`,
  `photos` (`photo_type_id`: Estado inicial del daño, Preparación de la superficie, Desarrollo de la preparación, Estado final;
  más las de pre-evaluación y «Bote: lote y caducidad»), `repair_material_consumptions` (material, cantidad, unidad,
  `lot_serial`). Proyecto/aerogenerador/pala: cliente, nombre del proyecto, modelo y fabricante, longitud y serie de pala.
- PDF: jsPDF ya está instalado; el visor de inspecciones arma su informe por páginas (`src/pages/reportViewer/pdf/`).
- El técnico (`repairer`) tiene en el menú «Mis informes de reparación» (`/campo/reparaciones`), hoy sin contenido.

## Metas
1. **Generar informe (técnico):** en «Mis informes de reparación», cada daño suyo muestra su estado. Cuando el daño está
   `finalizado` y todos sus procesos realizados están APROBADO por Calidad (≥1), aparece «Generar informe»: el técnico marca
   las herramientas usadas, ve la vista previa del PDF y lo envía a revisión. Eso crea el informe (si no existe) y la versión
   N con la foto fija de sus datos.
2. **Revisión del coordinador:** el coordinador (y planner) de palas ve los informes enviados de sus proyectos, abre el PDF y
   lo aprueba (pasa a Calidad) o lo devuelve al técnico con motivo (le llega aviso).
3. **Aceptación de Calidad = liberación:** Calidad ve los informes aprobados por el coordinador, abre el PDF y lo acepta o
   lo devuelve al coordinador con motivo. Aceptar libera el daño: el cliente ve el daño y su informe.
4. **Corrección tras una devolución:** quien lo recibe (técnico o coordinador) ve el motivo, corrige el borrador del informe
   en el portal (valores, materiales por paso, lista de consumibles, herramientas, quitar una foto) y lo vuelve a enviar;
   el coordinador también puede devolverlo al técnico. Cada envío congela una versión nueva (N+1) con su foto fija, y se ve
   qué cambió respecto a la anterior.
5. **Cliente:** en «Reparaciones publicadas» abre el informe aceptado y lo firma; desde entonces el PDF muestra su firma.
6. **El PDF sigue el formato PRO-002** (abajo), con la tabla de consumibles.

## El documento (formato PRO-002)
Encabezado en cada página: «SISTEMA DE GESTIÓN INTEGRAL», «Reporte de Reparación de Pala», `VND-F01-COP-OPE-PRO-002`,
Código `A-<número de reparación>`, Versión `000N` (la del informe), Actualización (fecha de generación de la versión),
Página X de N; pie «Vindgroup © <año>».

**Parte fija (hasta antes de las imágenes):**
1. Portada: parque eólico, aerogenerador, pala, número de reporte.
2. Índice con las secciones que de verdad lleva este informe y su página.
3. Limitación de responsabilidades (texto fijo del formato).
4. Tabla de información: cliente, empresa que realiza el servicio (Vind Group), nombre del proyecto, número de aerogenerador,
   altura, modelo de aerogenerador, componente (Pala), número de serie, longitud, fabricante del componente, modelo de pala,
   tipo de servicio (Reparación de palas), fecha de inspección, responsable del informe (técnico) y su firma («Electrónica»).
5. Información general del daño: número de reparación, serie, tipo de reparación, humedad relativa, temperatura ambiente,
   categorización 1–5 (X en la que corresponde), profundidad, concha succión/presión, borde de ataque/salida, radio de inicio
   y fin, dimensiones SW × CW.
6. Herramientas y útiles implementados: las 39 herramientas activas de `public.tools` (por categoría, en su `sort_order`)
   con X en las que marcó el técnico.

**Parte variable:** una sección por proceso realizado (sin NO_REALIZADO), en el orden del catálogo (`repair_processes.
sort_order`): título del proceso, fecha, tabla con sus valores (etiquetas cortas, unidad), **lista de materiales y
consumibles cargados en ese paso** (material, cantidad y unidad, lote si lo hay), y «Evidencia fotográfica y descripción de
la actividad» con las fotos del proceso en cuadrícula, cada una con su tipo como pie («Estado inicial del daño», «Desarrollo
de la preparación», «Estado final»…), en ese orden. **Todo campo, valor, lista o foto sin dato se omite** (no se imprime el
renglón ni el título vacío).

**Cierre:** «Lista de los consumibles utilizados en la reparación» (consumible, número de serie, número de lote, fecha de
caducidad, cantidad utilizada con unidad), de los consumos de campo no anulados del daño; y «Firmas del reporte»: responsable
de la reparación (técnico), responsable de la revisión del informe (coordinador que aprobó), responsable de la validación por
parte del cliente (quien firmó), con nombre, puesto y «Firma: Electrónica» (o «Pendiente»).

**Materiales por paso — lo que dice el equipo de la app** (`C:\Users\Usuario\Downloads\ENTREGA_MATERIALES_POR_PASO.md`,
24-dic): la app ya guarda en el teléfono en qué paso se usó cada material (o «General»: guantes, cinta, lo capturado antes del
cambio, lo que venga del Excel de Almacén). La base necesita la columna `repair_material_consumptions.process_id smallint
NULL REFERENCES repair_processes(id)` (su script `app_06_paso_del_consumo.sql` vive en el repo de la app y solo está aplicado
en el Docker de Enrique). **La app todavía no envía consumos al servidor** (parte 2 de la conexión). Consecuencias:
- Este proyecto agrega la misma columna con una propuesta idempotente propia (`ADD COLUMN IF NOT EXISTS`, mismo tipo y FK) para
  que ambos scripts convivan, y el seed ficticio carga consumos con paso.
- En el informe, los consumos con paso salen en la sección de su paso; los «General» (paso nulo) salen solo en la lista final.
- La lista final «Lista de los consumibles utilizados en la reparación» lleva todos los consumos no anulados del daño.
- El cliente no lee `repair_processes`; no importa porque el informe del cliente sale de la foto fija de la versión.
- Hasta que la app envíe consumos, los informes reales salen sin materiales por paso ni lista final (se omiten).

## Quién ve qué
- Técnico: los informes de sus daños (todas las versiones y sus motivos de rechazo).
- Coordinador/planner de palas: los de sus proyectos (`visible_damage_ids`). Calidad y TI: todos.
- Cliente: solo versiones ACEPTADAS de sus proyectos, sin observaciones (ya así en `cal_01`).

## No-metas
- Subir el PDF como archivo a la versión (se puede agregar al pasar a la nube).
- Que la app de campo capture herramientas, número de serie o caducidad.
- Informes de inspección y mantenimiento; encuesta de calificación.
- Que las correcciones del informe cambien los datos de campo (valores, consumos, fotos) o el Excel de Almacén.
- Herramientas por paso o por kit; que la app capture herramientas.
- Agregar fotos nuevas desde el portal (solo se pueden quitar del informe).
- Reportes diarios y semanales (proyecto 3).

## Anti-metas
- Que el cliente vea un daño o un informe antes de que Calidad acepte.
- Que una versión aceptada cambie (datos, fotos o consumibles) por algo que pase después en la base.
- Que el cliente vea motivos de rechazo u observaciones.
- Generar un informe de un daño con procesos pendientes, rechazados o sin finalizar.

## Enfoques
1. **Foto fija de datos por versión + PDF dibujado en el navegador con jsPDF (elegido).** Funciona en Docker y en la nube,
   la versión aceptada siempre se ve igual; si cambia el diseño del PDF, las versiones viejas se dibujan con el nuevo.
2. PDF generado una vez y subido como archivo: congelado tal cual, pero Docker no guarda archivos y armar y subir 59 páginas
   con fotos desde el navegador es pesado.
3. PDF en el servidor: lo más robusto, pero el proyecto no tiene funciones de servidor y no se puede probar en Docker.

## Decisiones del controlador (corregibles)
- La foto fija vive en una columna nueva `service_report_versions.snapshot jsonb` (obligatoria para informes de
  reparación), escrita al crear la versión por una función de la base que valida las condiciones (daño finalizado, procesos
  aprobados, quien la crea es el técnico del daño o su equipo) y arma el contenido desde las tablas; el front solo manda las
  herramientas marcadas. Las fotos se guardan como referencias (id, tipo, ruta); el PDF pide la URL firmada al dibujarlo (en
  Docker no hay archivos: recuadro gris con el pie).
- Aceptar el informe también escribe la firma `calidad` del daño en la misma transacción, para que el Archivo, la cola y la
  vista del cliente sigan coherentes con la parte 1. El botón «Liberar daño» desaparece; en la cola de Calidad, los daños
  listos dejan de decir «Listo para liberar» y dicen «Esperando informe del técnico».
- La firma del cliente es electrónica: un clic con su cuenta («Firmar informe») que sella quién y cuándo; sin imagen
  (en el ejemplo dice «Firma: Electrónica»). `sign_service_report` se adapta para no exigir archivo.
- Los pasos intermedios del circuito (tomar en revisión) los da la misma acción del coordinador o de Calidad: aprobar o
  rechazar mueve la versión por los dos estados de una vez.
- Avisos en la campana: al coordinador cuando el técnico envía; a Calidad cuando el coordinador aprueba; al técnico cuando se
  rechaza (con el motivo); al cliente cuando se acepta.
- Lote = `lot_serial` del consumo (o «NA»); número de serie y caducidad = «NA» mientras la app no los capture. Consumos del
  mismo material, lote y unidad se suman en un renglón.
- El texto de limitación de responsabilidades vive en código; las herramientas salen del catálogo `public.tools` (lo
  mantiene Almacén). Lo que se muestra en pantalla va con `tx()`; el PDF va en español.
- Revisores: el paso del coordinador lo hacen solo coordinador y planner de palas; Calidad solo acepta o devuelve; no puede
  ser la misma persona. `release_repair_damage` deja de ser ejecutable por `authenticated` (lo usa solo la aceptación).
- El cliente ve las fotos del informe aceptado: permiso de lectura en el bucket `field-photos` limitado a las fotos que
  lista la foto fija de una versión ACEPTADA de sus proyectos.
- Daños ya liberados sin informe (solo datos de prueba en Docker): quedan como están.
- Puestos en las firmas: técnico «Técnico en reparación de palas»; coordinador según su rol; cliente «Validación del
  cliente» si no hay puesto en su contacto.

## Lo que queda al constructor
- Propuestas SQL (siguiente número de prueba **86**; la 85 es `cal_06`), solo Docker: columna del paso en consumos; borrador
  editable del informe y columna `snapshot` de la versión; estados de devolución (coordinador → técnico, Calidad →
  coordinador) sobre el circuito de `cal_01`; aceptación que escribe la firma `calidad`; firma electrónica del cliente;
  lectura de fotos del cliente; avisos; prueba con suplantación (técnico, coordinador, Calidad, cliente, otro técnico).
- La forma exacta del `snapshot` (versionada con un campo `format_version`).
- Componentes de pantalla y su ubicación: «Mis informes de reparación» del técnico; pestaña «Informes» en Calidad →
  Reportes de reparación para coordinador y Calidad; «Ver informe» y «Firmar» en la pantalla del cliente.
- Módulos del PDF siguiendo `src/pages/reportViewer/pdf/` (una función por sección).
- Seed ficticio: un daño finalizado con procesos aprobados, fotos y consumibles (con paso y «General»), listo para generar;
  un informe devuelto por el coordinador; uno devuelto por Calidad; uno aceptado y sin firmar. Verificación en navegador como repairer@, coord/planner, quality@ y client@.
