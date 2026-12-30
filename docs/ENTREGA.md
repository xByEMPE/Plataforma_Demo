# Entrega del trabajo — portal web y app de campo (21-dic-2026)

Guía para continuar donde se quedó el trabajo. Léela completa antes de tocar nada.

## 1. Dónde está todo

| Pieza | Dónde | Notas |
|---|---|---|
| Portal web | Rama **`feat/portal-etapa1`** de este repo | Contiene todo lo hecho desde `main` (8-dic): HSE base, operaciones y proyectos, etapa 1 y el diseño de la 1b. **No unir a `main`** (ver §7). |
| App de campo (Android) | Repo aparte `vind-campo-android`, rama `main` | Incluye el Control HSE mensual y el reemplazo de EPP. |
| Base local | Docker `avances-norm-db` | Se restaura desde la copia de entrega (§3). Las propuestas SQL y sus pruebas sí están en el repo. |
| Diseños y planes | `docs/superpowers/specs/` y `docs/superpowers/plans/` | Ver §5. |

```
git fetch origin
git switch feat/portal-etapa1
npm ci
```

## 2. Archivos que NO están en git (se pasan por canal privado)

- `.env.norm` y `.env.norm.local`: URL del gateway local (`http://127.0.0.1:54351`) y su clave anon **local**, firmada con el `JWT_SECRET` de `docker/local-db/docker-compose.norm.yml`. No son claves de la nube.
- La copia de la base: `entrega_avances-norm-db_20261221.dump` (19 MB). **Trae datos de negocio migrados de la plataforma vieja** (proyectos, colaboradores, daños, parques) además de los ficticios: compártela solo dentro de la empresa y no la subas a git ni a sitios públicos.
- Nunca se crea ni se sube un `.env` de la nube.

## 3. Levantar el portal con la base local

Requisitos: Docker Desktop, Node 22, Git Bash.

```
bash docker/local-db/entrega/restaurar.sh <ruta>/entrega_avances-norm-db_20261221.dump
npx vite --mode norm --port 5175 --strictPort
```

`restaurar.sh` levanta los contenedores (`avances-norm-db` en 127.0.0.1:54350, PostgREST y el gateway en 127.0.0.1:54351), crea los roles (`entrega/roles.sql`) y restaura la copia. Si la base ya tiene datos, se detiene; para empezar de cero: `docker compose -f docker/local-db/docker-compose.norm.yml down -v` (borra la base local).

### Cuentas de prueba (contraseña local: `local-dev`)
`<rol>@vindgroup.test` para: almacen, auxiliar, client, comercial, coord_palas, direccion, gestor_doc, hr_admin, hse, hse_aux, planner_mtto, planner_palas, quality, repairer, supervisor, ti_dev. El cliente (`client@`) es contacto de ACCIONA y tiene acceso a 2 inspecciones de DOLORES. Los datos del portal salen de `docker/local-db/seed_ficticio_portal.sql`.

### Datos ficticios en una base limpia (orden de los seeds)
Todos se corren como postgres solo en `avances-norm-db` (nunca en la nube), son idempotentes y van en este orden:

```
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_base_limpia.sql
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -v seccion=1 -f - < docker/local-db/seed_ficticio_portal.sql
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -v seccion=3 -f - < docker/local-db/seed_ficticio_portal.sql
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -v seccion=4 -f - < docker/local-db/seed_ficticio_portal.sql
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_etapa1b.sql
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_etapa2.sql
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_etapa3_revision.sql
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/seed_ficticio_etapa3_informe.sql
docker exec avances-norm-db psql -U postgres -d postgres -c "notify pgrst, 'reload schema'"
```

1. `seed_ficticio_base_limpia.sql`: 4 colaboradores ficticios (supervisor, coordinador de palas, 2 técnicos) y 6 proyectos de ACCIONA en DOLORES (`PE-0001-26`…`PE-0006-26`).
2. `seed_ficticio_portal.sql` secciones 1, 3 y 4 (la 2 no aplica): cuentas, contactos de cliente, equipos demo con los técnicos ficticios, inspecciones de la plataforma anterior y una cuenta `<rol>@vindgroup.test` por rol.
3. `seed_ficticio_etapa1b.sql`: datos para los paneles de la etapa 1b. HSE: partes con trabajo en los 3 días laborables anteriores a hoy en `PE-0004-26` (pendientes del mes). Gestor documental: técnicos de `PE-0001-26` y `PE-0002-26` sin estatus, enviados al cliente y rechazados, con fecha límite del cliente. Almacén: una asignación de esta semana al equipo demo de `PE-0001-26`. Cliente: en `PE-0001-26` un daño liberado y otro en proceso. Las fechas son relativas al día en que se corre.
4. `seed_ficticio_etapa2.sql`: datos de Almacén de la etapa 2. Una asignación inicial de 3 materiales (hace 10 días) al equipo demo de `PE-0001-26` y 5 consumos de campo en sus daños, repartidos en la semana actual y la anterior, uno que excede lo asignado. Requiere la propuesta alm_06 aplicada.
5. `seed_ficticio_etapa3_revision.sql`: datos para revisar reparaciones (etapa 3, parte 1), en `PE-0001-26` sobre el aerogenerador 12 de DOLORES, con el técnico `repairer@`. Daño `3a000000-…-04d1` en proceso (EPDR y LFV enviados a Calidad, AR no realizado, 2 fotos ficticias) y daño `3a000000-…-04d2` finalizado con todos sus procesos aprobados (listo para liberar). Requiere la propuesta cal_05. Volver a correrlo borra y recrea solo esos ids, así que regresa ambos daños a su estado inicial (deshace aprobaciones, rechazos y liberaciones hechas sobre ellos).
6. `seed_ficticio_etapa3_informe.sql`: datos del informe de reparación PRO-002 (etapa 3, parte 2), en `PE-0001-26` con el técnico `repairer@`; ids `3b000000-…`, folios `PE-0001-26/A-E3-001`…`004`. **E3-001** (`…-04d1`): finalizado con EPDR, EGCL, LFV y AP aprobados, valores, 10 fotos de los 4 tipos de reparación, consumos por paso, «General» y uno anulado; sin informe (listo para generar). **E3-002** (`…-04d2`): versión 1 devuelta por el coordinador (borrador en el técnico con el motivo). **E3-003** (`…-04d3`): versión 1 aprobada por el coordinador y devuelta por Calidad (borrador en el coordinador). **E3-004** (`…-04d4`): versión 1 aceptada por Calidad (liberado), sin firma del cliente. Los informes se arman con las funciones de cal_07 suplantando a repairer@, coord_palas@ y quality@. Las fotos son rutas ficticias (no hay imagen). Requiere cal_05, cal_06, app_06 y cal_07. Volver a correrlo regresa E3-001…004 a su estado inicial (borra el informe, versiones, borrador, observaciones, firmas y avisos de esos folios).

## 4. Pruebas

```
npx vitest run          # 132 archivos, 2066 pruebas en verde al 28-dic
npm run lint            # 0 errores
npx vite build          # en Windows, `npm run build` no llega a vite (falla el `|| true` en cmd): correr vite build aparte
```

Pruebas de la base (cada archivo hace BEGIN…ROLLBACK, salvo la 16, que escribe: no la corras suelta):

```
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/77_ops_04_acceso_y_marca_segun_modelo.sql
```

De la 18 a la 81 (corridas el 22-dic, ya aplicadas) pasan **45**, y la 82 (alm_06), la 83 y la 84 (cal_05, 23-dic) también pasan (78, 81, 82 y 83 siguen pasando tras cal_05). El 24-dic pasan la 84 (ajustada: libera como postgres), la 85 (cal_06), la 86 (app_06) y la 87 (cal_07); la 29 (ajustada: recorre el circuito con un informe de inspección) pasa sin los informes del seed del informe, pero con `seed_ficticio_etapa3_informe.sql` corrido falla en T6 («el cliente ve informes de otros»: cuenta todos los informes aceptados de la empresa y E3-004 es de ACCIONA). El 28-dic pasa la 88 (base_04) y, ya aplicada, siguen pasando 29, 78, 81, 82, 84, 85, 86 y 87; ese mismo día pasa la 89 (base_05) y, ya aplicada, siguen pasando 88, 29, 78, 81, 82, 84, 85, 86 y 87. Las otras 19 fallan por datos que ya no están, no por regresiones (agrupadas por la causa de su primer error):

- **Datos borrados o sustituidos el 21-dic** (respaldos de `legacy_archive` vacíos, 3 inspecciones, 2 daños, `wtgmFile` vacía, seed ficticio): 18, 21, 22, 23, 39, 45, 52, 53, 57, 58, 60, 61, 62, 73, 74, 75, 77 (22, 39 y 61 también usan cuentas borradas). La 22 aprueba con UPDATE directo en `process_runs`, que cal_05 ya bloquea para los revisores: al revivirla debe usar `review_process_run`.
- **Cuentan cuentas de prueba**: 19, 20.
- **Dependen de la fecha**: 38 falla los lunes.

Las cuentas reales se borraron de Docker el 22-dic (respaldo `norm_antes_borrar_usuarios_20261222.dump`). Las pruebas 24–72 que las usaban ya usan las cuentas ficticias del mismo rol (`<rol>@vindgroup.test`, `cliente0N@cliente.test`) o crean dentro de su transacción las personas extra que necesitan (`7e570000-…`, `@prueba.test`). La Master Dev ficticia no existe: 55, 56, 59, 64 y 70 siguen usando `enrique.hernandez@bo.vindgroup.com.mx`.

La 76 omite T3–T4b con un aviso (no hay segunda empresa cliente en el seed).

Propuesta nueva = `supabase/proposals/<area>_NN_<tema>.sql` + `docker/local-db/tests/NN_<tema>.sql` (siguiente número: **90**). Se prueba en seco antes de aplicar:

```
(sed 's/^COMMIT;$/-- (en seco)/' supabase/proposals/X.sql; sed '' docker/local-db/tests/NN_X.sql) | docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f -
```

## 5. Etapas de correcciones del portal

Origen: la solicitud de correcciones del usuario (Etapa 1 → 5).

| Etapa | Qué | Estado | Documentos |
|---|---|---|---|
| 1 | Menús y permisos por rol, avance dentro de Proyectos, coordenadas en el asistente, lista de parques, Calidad unificada, edición de proyecto | **Hecha**, revisada y probada rol por rol en Docker | `specs/2026-12-19-portal-correcciones-etapa1-design.md`, `plans/2026-12-20-portal-correcciones-etapa1.md` |
| 1b | Paneles de Mi panel por rol, cliente sin estados internos, datos de inspección, aprobación comercial real, edición de técnicos y equipos | **Hecha** (rama `feat/portal-etapa1b`, 22-dic) | `specs/2026-12-21-portal-correcciones-etapa1b-design.md`, `plans/2026-12-22-portal-correcciones-etapa1b.md` |
| 2 | Almacén (Excel y lo demás) | **Hecha** (rama `feat/portal-etapa1b`, 22-dic) | `specs/2026-12-22-almacen-consumo-design.md`, `plans/2026-12-22-almacen-etapa2.md` |
| 3 | Reportes y Revisión con datos reales, informe de reparación automático (uno por daño, sin procesos NA, herramientas editables, firmas técnico/coordinador/cliente). Propuesta: sumar aquí la cuadrícula de Cumplimiento mensual HSE | Parte 1 (revisión de reparaciones) **hecha** (rama `feat/portal-etapa1b`, 23-dic). Parte 2 (informe VND-F01-COP-OPE-PRO-002) **hecha** (misma rama, 24-dic). Pendiente: parte 3 (reportes diarios/semanales) | `specs/2026-12-22-revision-reparaciones-design.md`, `plans/2026-12-22-revision-reparaciones.md`, `specs/2026-12-23-informe-reparacion-pro002-design.md`, `plans/2026-12-24-informe-reparacion-pro002.md` |
| 4 | Gantt automático | Pendiente | — |
| 5 | Mi panel del cliente | Pendiente (la 1b adelanta parte) | — |

La etapa 1b entrega:
- Cliente: lee solo las columnas permitidas de sus proyectos mediante vistas (propuesta per_11, prueba 78); sin estados ni datos internos.
- Cliente, inspecciones de la plataforma anterior: lee la vista `client_inspections` sin nombres ni correos del personal y solo aerogeneradores aprobados con sus palas, capturas y hallazgos (propuesta per_12, prueba 81).
- Palas: mapa con datos de inspección y visor LPS nuevo.
- Comercial aprueba y rechaza proyectos de verdad (propuesta ops_05, prueba 79), con aviso al planner.
- Paneles en Mi panel para gestor documental, HSE y hse_aux (pendientes del mes, propuesta hse_08, prueba 80), almacén (control semanal) y un panel neutro para los roles sin panel propio.
- Editar un proyecto cambia técnicos y su equipo, también en ejecución.
- El asistente de proyecto guarda la línea de servicio (`service_line`).

La etapa 2 entrega (Mi panel de Almacén; propuesta **alm_06**, prueba 82):
- Material por equipo con asignado, consumido y restante (un consumo de material no asignado sale como Excedido).
- Asignación inicial de material por equipo desde el portal, en una sola operación atómica.
- Control semanal con lo asignado y lo consumido en la semana (semana ISO, lunes a domingo, hora de Ciudad de México).
- Excel de consumo con el formato de la hoja CONSUMO_REPARACION (vista `repair_material_consumption_v`).
- Las entradas y las existencias de almacén siguen en ODOO.

La etapa 3, parte 1 entrega (revisión de reparaciones con datos reales; propuesta **cal_05** = `supabase/proposals/cal_05_revision_de_procesos.sql`, prueba `docker/local-db/tests/84_cal_05_revision_de_procesos.sql`; aplicada solo en Docker):
- Base: funciones `review_process_run`, `correct_process_run_value` y `release_repair_damage`; tabla `process_run_corrections`; `signed_by` y `signed_at` en `repair_damage_signoffs`. La firma `calidad` solo la escribe `release_repair_damage`. En `process_runs` los revisores solo aprueban, rechazan o corrigen por las funciones; insert y update directos son solo del equipo del daño. REVOKE TRUNCATE en las firmas.
- **Advertencia:** volver a correr app_02, per_06 o per_07 después de cal_05 regresa las reglas viejas; correr cal_05 otra vez.
- Repositorio `src/data/repositories/repairReviewRepository.js`. Calidad → Reportes de reparación → «Por revisar»: cola real con «Listo para liberar»; detalle con los procesos en el orden del catálogo (`repair_processes.sort_order`), aprobar, rechazar (motivo de al menos 10 caracteres), corregir valor y liberar (con confirmación «¿Liberar el daño?»); «Archivo» por cliente → año → mes.
- Ola final (23-dic): rechazar un proceso de un daño ya finalizado lo devuelve a `en_proceso` (el técnico puede reenviar; el aviso lo dice); en un daño liberado el rechazo responde «El daño ya está liberado». Corregir valor valida el tipo de `repair_parameters.value_type` en la pantalla (acepta «38,5») y en la base. Un daño archivado no se libera («El daño está archivado»). «antes: X» es el valor original de la app y la marca «Corregido por Calidad» solo sale mientras el valor siga siendo el corregido. `quality_reviewed_by` queda NULL si el revisor no está en `staff_members`.
- Para llevar cal_05 a la nube (cuando se apruebe):
  - [ ] Rellenar `repair_damage_signoffs.signed_at` de las firmas existentes con `COALESCE(d.finalized_at, d.updated_at)` del daño (si no, todas las liberaciones viejas caen en el mes de la migración).
  - [ ] Confirmar que toda cuenta de la nube con `repair_reviews:approve` existe en `staff_members`.
  - [ ] Confirmar que existen en la nube: `private.notify_user`, `private.has_permission`, `private.has_role`, `private.visible_damage_ids`, `private.is_damage_member`, `private.audit_row_change`, `private.repair_released`, el kind 'sistema' de notifications, `repair_processes.sort_order` y `repair_parameters.value_type`.
  - [ ] Aplicar después de app_02, per_06 y per_07, y no volver a correr esas tres después.
  - [ ] Primero la base y después el front; luego `NOTIFY pgrst, 'reload schema'`.
  - [ ] Conservar el bloque de seguros (ASSERT) al final de cal_05.
- Pendiente (no hecho): los mensajes de error de la base salen solo en español aunque la pantalla esté en inglés; la cola es una lista plana (no agrupada proyecto → aerogenerador); la fecha de liberación que ve el cliente (`finalized_at`) y la del Archivo (`signed_at`) pueden no coincidir; `listQueue` usa `.in()` con los ids de daños pendientes (límite de URL arriba de ~200); la consulta de «listos para liberar» debe pasar a un anti-join o una vista antes del volumen de producción.
- Etiquetas cortas de parámetros en `src/pages/operations/review/parameterLabels.js`. `DetailTemplate` ya no reserva la columna lateral si no hay aside; las colas anchas y el árbol dividen en xl (a 1024 px la revisión apila a todo el ancho; a 1440 divide lista y detalle).
- Verificado en navegador el 23-dic (Docker): quality@ vio la cola, aprobó EPDR, corrigió la temp. media del curado de 40 a 38.5 (queda «Corregido por Calidad (antes: 40)»), el motivo de 5 letras se bloqueó, rechazó LFV con motivo y liberó el daño listo («Liberado el 23 dic 2026»), que apareció en Archivo ACCIONA → 2026 → Diciembre. repairer@ recibió en la campana «Proceso rechazado por Calidad» con el motivo. client@ ve el daño liberado en «Reparaciones publicadas».

La etapa 3, parte 2 entrega (informe de reparación VND-F01-COP-OPE-PRO-002; spec `docs/superpowers/specs/2026-12-23-informe-reparacion-pro002-design.md`, plan `docs/superpowers/plans/2026-12-24-informe-reparacion-pro002.md`; aplicada solo en Docker):
- Base:
  - **app_06** = `supabase/proposals/app_06_paso_del_consumo.sql` (prueba 86): `repair_material_consumptions.process_id` (el paso del consumo; nulo = «General»), la misma columna que manda la app, idempotente.
  - **cal_06** = `supabase/proposals/cal_06_catalogo_de_herramientas.sql` (prueba 85): catálogo `public.tools` con las 39 herramientas del formato.
  - **cal_07** = `supabase/proposals/cal_07_informe_pro002.sql` (prueba 87): borrador editable por informe (`service_report_drafts`, en manos del técnico o del coordinador), foto fija (`snapshot`) inmutable en cada versión, revisión del coordinador (aprobar o devolver con motivo), devolución al técnico, aceptación de Calidad = liberación del daño con la firma `calidad`, firma electrónica del cliente (`sign_repair_report`), fotos del informe aceptado visibles para el cliente en `field-photos`, y escritura directa cerrada (informes, versiones y observaciones de reparación solo por sus funciones; `release_repair_damage` ya no la ejecuta `authenticated`).
  - Ajustes: la prueba 29 recorre el circuito de cal_01 con un informe de inspección; la 84 libera como postgres.
- Front:
  - Técnico: «Mis informes de reparación» con el editor del borrador (valores, materiales, fotos, herramientas), la vista previa y el envío.
  - Calidad → Reportes de reparación: pestaña «Informes» para el coordinador/planner y para Calidad (aprobar, devolver, aceptar; el coordinador corrige el borrador que Calidad le devolvió o lo regresa al técnico).
  - Se quitó «Liberar daño»: liberar es aceptar el informe.
  - Cliente: «Reparaciones publicadas» con «Ver informe» y «Firmar informe».
  - PDF con jsPDF en `src/pages/repairReport/pdf/` (una función por sección, armado desde la foto fija de la versión).
- **Advertencia:** volver a correr cal_01, app_02, per_06 o per_07 después de cal_05/cal_07 regresa reglas viejas; correr cal_05 y cal_07 otra vez.
- La app de campo todavía no envía consumos: los informes reales saldrán sin materiales hasta la parte 2 de su conexión.
- **Regla cambiada el 28-dic — equipo del daño.** Decisión del usuario: «solo debe de verlo el equipo que lo reparó». El lado del técnico del informe (iniciarlo, tenerlo en sus manos, guardar, enviar, ver la vista previa, leer el informe, sus versiones y su borrador, y recibir los avisos del técnico) ya no es «cualquier técnico activo del proyecto»: es `private.is_repair_team_member(daño)`, técnico activo del proyecto cuyo `project_technicians.team_id` es el `repair_damages.team_id` del daño (prueba 87, T25). `private.is_damage_member` **no cambia**: la app de campo (procesos, fotos, consumos) sigue con la regla del proyecto. «Mis informes de reparación» lista solo los daños de los equipos del técnico. Un daño sin equipo no tiene técnico del informe: `start_repair_report` responde «El daño no tiene equipo asignado».
- Los daños pueden existir sin equipo y se les asigna después en el portal; un daño sin equipo no puede generar su informe (cal_07: "El daño no tiene equipo asignado").
- Para llevar la parte 2 a la nube (cuando se apruebe). **Nunca se ensaya en producción**: primero en una rama o un clon de la base de la nube, y solo con el visto bueno se repite en producción.
  - [ ] **Requisitos ya aplicados en la nube** (si falta uno, cal_07 falla o deja reglas a medias): cal_01, cal_05, per_06, per_07, per_08, per_11, app_02 y notifications_01. Funciones que usan las propuestas: `private.has_role`, `private.has_permission`, `private.can_access_registry`, `private.visible_damage_ids`, `private.is_project_team_member`, `private.is_damage_member`, `private.client_project_ids`, `private.client_contact_id`, `private.is_project_client`, `private.report_project_id`, `private.damage_project_id`, `private.can_author_report`, `private.can_read_report`, `private.notify_user` (con el kind `sistema`), `private.audit_row_change`, `private.try_uuid`. Columnas: `projects_backoffice.time_zone`, `coordinator_id`, `planner_id`; `repair_damages.repair_number`, `team_id`, `finalized_by`, `depth_mm`; `company_contacts.user_id`; `photos.storage_path`; `repair_processes.sort_order`; `repair_parameters.value_type`; la tabla `repair_damage_signoffs` con `signed_by`/`signed_at` (cal_05).
  - [ ] **Orden:** cal_06 → app_06 → cal_07. app_06 se coordina con el script del equipo de la app (agregan la misma columna `repair_material_consumptions.process_id`): si ya la crearon, revisar que su índice no duplique `repair_material_consumptions_process_id_idx` con otro nombre (o que no choque el nombre). **Después de cal_07 no se vuelven a correr** cal_01, cal_05, per_06, per_07 ni per_08 (regresan reglas viejas); si se corre alguno, correr cal_07 otra vez.
  - [ ] **Consultas previas** (antes de cal_07, en la base destino):
    - Versiones de reparación sin foto fija (no se podrán revisar con las pantallas nuevas): `SELECT v.report_id, v.version_no, v.status FROM service_report_versions v JOIN service_reports r ON r.id = v.report_id WHERE r.report_type = 'reparacion' AND v.snapshot IS NULL;` (la columna `snapshot` la crea cal_07: antes de aplicarla, son todas las versiones de reparación).
    - Nombre y definición real del CHECK de firma de cal_01: `SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.service_report_versions'::regclass AND contype = 'c';` cal_07 lo borra por su definición (cualquier nombre) y su bloque de seguros falla si queda otro CHECK sobre `client_signature_file_id`.
    - Folios de reparación existentes contra el formato `<código del proyecto>/A-<número>` y su unicidad: `SELECT r.folio, p.code, d.repair_number FROM service_reports r JOIN repair_damages d ON d.id = r.repair_damage_id JOIN projects_backoffice p ON p.id = d.project_id WHERE r.report_type = 'reparacion' AND r.folio IS DISTINCT FROM p.code || '/A-' || btrim(d.repair_number);` y `SELECT folio, count(*) FROM service_reports GROUP BY folio HAVING count(*) > 1;`
    - Números de reparación repetidos en un proyecto (start_repair_report dará «Otro daño ya usa el folio…»): `SELECT project_id, btrim(repair_number), count(*) FROM repair_damages WHERE nullif(btrim(repair_number), '') IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1;`
    - Daños finalizados sin número de reparación (el técnico verá «Falta el número de reparación»): `SELECT id, project_id FROM repair_damages WHERE status = 'finalizado' AND nullif(btrim(repair_number), '') IS NULL;`
  - [ ] **Cuentas:** coord_palas y planner_palas necesitan su fila en `staff_members` (las FKs `coordinator_approved_by` y `released_by` apuntan ahí); los clientes que firman, ligados en `company_contacts.user_id` y con rol `client`; los técnicos, activos en `project_technicians` con el `team_id` del daño.
  - [ ] **Storage:** comprobar que en Supabase hospedado se puede crear la política `field_photos_client_report_select` sobre `storage.objects` (si el SQL Editor no deja, crearla desde Storage → Policies con la misma condición); `photos.storage_path` tiene que ser el nombre del objeto en el bucket `field-photos` (si guarda una URL o lleva el bucket delante, el cliente no verá las fotos); el PDF baja las fotos con URL firmada: revisar el CORS del bucket para el dominio del portal.
  - [ ] **PostgREST:** las listas paginan de a 1000 (`max_rows = 1000`; si la nube tiene otro valor, ajustar `PAGE_SIZE` en `repairReportRepository.js`); tras aplicar, `NOTIFY pgrst, 'reload schema'`. Primero la base y después el front.
  - [ ] **Reversa** (en orden inverso): front primero (el informe llama a estas funciones); luego cal_07 parte 2 y parte 1 (bloques comentados al final del archivo), app_06 y cal_06 solo si nadie más los usa.
- Verificado en navegador el 24-dic (Docker, seed `seed_ficticio_etapa3_informe.sql`): repairer@ generó y envió E3-001 (3 herramientas marcadas, 1 foto quitada; la versión 1 quedó con 3 herramientas, 9 de 10 fotos, 4 pasos y código A-E3-001); coord_palas@ lo aprobó y abrió en su editor el devuelto por Calidad (E3-003); quality@ lo aceptó y el daño quedó liberado; client@ lo vio y lo firmó («Firmado el 24 dic»); llegaron los avisos. No se probó la descarga del PDF en el navegador (sí la muestra generada en las pruebas).
- Vitest: 131 archivos, 2028 pruebas (28-dic, tras la ola de correcciones de la revisión final); lint 0 errores.
- Correcciones de la revisión final (28-dic): «Falta el número de reparación» en vez de «Listo para generar informe» cuando el daño no tiene número; las filas se distinguen (técnico: `A-<número>`; colas de revisión: el folio; cliente: el código del informe); las colas traen solo informes de reparación; el técnico puede «Ver» lo que envió (solo lectura); el cliente ve la fecha en que se liberó el informe; cal_07 borra el CHECK de firma de cal_01 por su definición (en la nube puede tener otro nombre).

Seguridad (28-dic; aplicada solo en Docker): **base_04** = `supabase/proposals/base_04_sin_truncate_para_usuarios.sql` (prueba 88). Los privilegios por omisión del esquema public (`GRANT ALL ON TABLES TO anon, authenticated`) daban TRUNCATE, REFERENCES, TRIGGER y MAINTAIN a los usuarios: 50 tablas y 22 vistas con TRUNCATE para authenticated, 11 tablas para anon y 146 tablas con MAINTAIN para authenticated. TRUNCATE salta la RLS (un cliente podía vaciar `repair_damages`, `collaborators`…). base_04 los quita de toda relación de public a PUBLIC, anon y authenticated, y de los privilegios por omisión de postgres (y de supabase_admin si existe y se puede), con bloque de seguros que además verifica que ningún otro permiso cambió. service_role y postgres conservan todo. En propuestas nuevas dar solo SELECT/INSERT/UPDATE/DELETE: un `GRANT ALL ... TO authenticated` (o volver a correr `20261019150000_esquema.sql`) los devuelve.
- Para llevar base_04 a la nube (cuando se apruebe; se puede aplicar antes o después de las demás propuestas, es idempotente):
  - [ ] Revisar en la nube los privilegios por omisión de public: `SELECT pg_get_userbyid(defaclrole), defaclnamespace::regnamespace, defaclobjtype, defaclacl FROM pg_default_acl;` (en Supabase hospedado suelen existir los de `postgres` y los de `supabase_admin`).
  - [ ] Contar antes: `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f') AND (has_table_privilege('authenticated', c.oid, 'TRUNCATE') OR has_table_privilege('anon', c.oid, 'TRUNCATE'));`
  - [ ] Antes de aplicar en la nube, correr `SELECT pg_get_userbyid(relowner), relkind, count(*) FROM pg_class WHERE relnamespace='public'::regnamespace GROUP BY 1,2;`. Si alguna relación de public es de `supabase_admin`, la propuesta aborta (falla cerrada: el bloque de seguros no la deja pasar) y hay que adaptarla con visto bueno. Que el WARNING sobre los privilegios por omisión de `supabase_admin` no bloquee: solo afecta tablas que cree ese rol.
  - [ ] Conservar el bloque de seguros (ASSERT) al final. Tras aplicar, `NOTIFY pgrst, 'reload schema'`. No hay cambio de front.

Seguridad (28-dic; aplicada solo en Docker): **base_05** = `supabase/proposals/base_05_anon_secuencias_y_rls_automatico.sql` (prueba 89). Tres huecos: (1) `public.rls_auto_enable()` existía pero ningún event trigger la llamaba, y los privilegios por omisión de public daban arwd a anon: una tabla nueva sin `ENABLE ROW LEVEL SECURITY` quedaba abierta a anon; (2) anon tenía arwd en 11 tablas (collaborators, company_contacts, components, job_positions, manufacturer_models, manufacturers, materials, projects_backoffice, services, vehicles, wind_farm_clients); (3) anon y authenticated tenían SELECT/UPDATE/USAGE en las 3 secuencias de public (`tickets_folio_seq`, `app-releases_version_code_seq`, `tools_id_seq`): `setval()` podía repetir o saltar folios. base_05 deja a anon solo lo que pide una política para anon (hoy SELECT en `app-releases`); quita a anon todo en las secuencias y a authenticated SELECT/UPDATE (y USAGE, porque las 3 son identity y no lo necesitan); en los privilegios por omisión de public quita a anon tablas y secuencias y deja a authenticated arwd en tablas y solo USAGE en secuencias; y crea `private.habilitar_rls_en_tablas_nuevas()` (SECURITY INVOKER, `search_path = ''`, sin atrapar errores: si no puede activar la RLS el CREATE TABLE falla) con el event trigger `rls_automatico_en_public` (CREATE TABLE / CREATE TABLE AS / SELECT INTO). La vieja `public.rls_auto_enable()` no se toca (falla abierta). Con bloque de seguros que verifica que ningún otro permiso cambió. PostgREST: anon sigue leyendo `/rest/v1/app-releases`; las demás tablas le responden 42501 en vez de `[]`.
- Para llevar base_05 a la nube (cuando se apruebe; después de base_04, es idempotente):
  - [ ] **Event trigger:** en Supabase hospedado crear event triggers pide privilegios especiales (el rol postgres lo logra vía supautils; no se disparan para roles reservados como `supabase_admin`). Si `CREATE EVENT TRIGGER` se rechaza, la propuesta entera se revierte (falla cerrada, nada a medias). Antes, mirar `SELECT evtname, evtfoid::regproc, evtenabled FROM pg_event_trigger;`: si ya hay uno del panel (p. ej. `ensure_rls` con `public.rls_auto_enable`), conviven sin problema. Aplicar sin la RLS automática solo con visto bueno, quitando a conciencia el paso 5 y sus seguros.
  - [ ] Contar antes: tablas con permisos de anon `SELECT c.relname, c.relacl FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m','f') AND EXISTS (SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee = 'anon'::regrole);`, secuencias `SELECT relname, relacl FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'S';` y políticas para anon `SELECT tablename, policyname, roles, cmd FROM pg_policies WHERE roles && '{anon,public}';`. Si la nube tiene una secuencia que respalda un DEFAULT nextval (serial) de una tabla de authenticated, conserva USAGE (la propuesta lo detecta sola).
  - [ ] Confirmar que la app móvil y el portal no leen como anon nada más que `app-releases` (en Docker ninguna de las 11 tablas tenía política para anon, así que anon ya recibía 0 filas).
  - [ ] Conservar el bloque de seguros. Tras aplicar, `NOTIFY pgrst, 'reload schema'` y probar `curl <url>/rest/v1/app-releases?select=*&limit=1 -H "apikey: <anon>"` (200). No hay cambio de front.

Equipos del proyecto en el asistente (28-dic; parte A de asignar daños a equipos; spec `docs/superpowers/specs/2026-12-28-equipos-del-proyecto-design.md`, plan `docs/superpowers/plans/2026-12-28-equipos-del-proyecto.md`; rama `feat/portal-etapa1b`). **Sin cambios de base de datos**: la política `project_teams_admin_write` ya deja escribir con `projects:write`.
- Commits: `7ea24ac` y `769c67d` (repositorio: equipos `project_teams` crear, renombrar y desactivar; los equipos nuevos van al final por `sort_order`; roles de cada persona), `ff31205` (validación del paso 4; borrador versión 2) y `848143d` (paso 4 del asistente).
- Paso 4: los menús de supervisor, planner y coordinador se filtran por el rol del puesto (`supervisor`; `planner_palas` o `planner_mtto` según la línea; `coord_palas`); si la persona guardada ya no tiene el rol sale «(sin el rol)». Sección «Equipos» con «Agregar equipo», nombre editable y «Quitar»; cada técnico con su equipo.
- Para guardar: al menos un equipo, todos los técnicos con equipo, ningún equipo vacío y nombres sin repetir.
- Verificado en navegador el 28-dic (Docker, `planner_palas@`, `PE-0001-26`): menús filtrados; agregar, renombrar, asignar equipo y guardar (el nuevo quedó con `sort_order` 100, después del 99 existente); quitar un equipo deja a su técnico sin equipo y bloquea guardar hasta reasignarlo; al guardar, el equipo quitado queda `is_active = false`.
- **Aviso de datos:** el 28-dic el usuario dio de alta «planner prueba» con el puesto «PLANNER DE PALAS Y VERTICALES» (`planner_palas`); nadie tiene todavía «PLANNER DE CERTIFICACION Y MANTENIMIENTO» (`planner_mtto`), así que en la línea Mantenimiento el menú Planner sale vacío con su aviso.
- Vitest: 132 archivos, 2066 pruebas; lint 0 errores.
- **Paso 4 con arrastre (28-dic; spec `docs/superpowers/specs/2026-12-28-paso4-arrastrar-tecnicos-design.md`, plan `docs/superpowers/plans/2026-12-28-paso4-arrastrar-tecnicos.md`).** Commits `51a0d0c` (tablero: `TeamBoard`, `TeamCard`, `TechnicianPool`, `teamColors`), `80ea952` y `ca53c79` (correcciones de revisión y navegador). Dos paneles: «Equipos» (tarjetas con color, fichas con «✕», «Editar», «Quitar» bloqueado si el equipo tiene daños) y «Técnicos» (buscador, filtros «Todos»/«Disponibles»/«En el proyecto», renglón en dos líneas con el nombre completo, estado y «Mover a» como lista nativa para tableta y teclado). Se arrastra el nombre a la tarjeta (arrastre nativo, solo con el tipo propio `application/x-tecnico`); estar en el proyecto = estar en un equipo; sin fotos. Verificado en navegador (Docker, `planner_palas@`, `PE-0001-26`): soltar en «Equipo 1» asigna y anuncia, soltar en otro equipo mueve, un arrastre ajeno no se acepta, «Mover a» mueve y se reinicia, quitar al último técnico bloquea guardar, guardar escribe `project_teams`/`project_technicians` y al revertir el equipo y el técnico quedan `is_active = false`. Vitest 133 archivos / 2099 pruebas; lint 0 errores.
  - Después de la revisión final (`df5edce`) el usuario pidió quitar «Mover a» (`0b16f7b`): se asigna **solo arrastrando** el nombre a la tarjeta y se quita con la «✕» de la ficha; consecuencia aceptada: en tableta o solo con teclado no hay forma de asignar, y un técnico viejo sin equipo primero se arrastra a un equipo y luego se quita. Se anuncian «… agregado a …» y «… quitado del proyecto».
- **Tarjetas de pasos del asistente (28-dic; spec `docs/superpowers/specs/2026-12-28-tarjetas-de-pasos-design.md`).** Commits `d8f1cc9` y `a3ea6c2`. Los pasos son tarjetas («Completado» / «Paso activo» / «Pendiente», título numerado, una línea con lo capturado, lápiz en las completadas) y se quitó el panel «Resumen»: el contenido usa todo el ancho. Proyecto nuevo: nota «El código definitivo se asigna al enviar.». Verificado en navegador (escritorio 4 en fila, teléfono sin desborde, lápiz y tarjetas navegan). Vitest 133 archivos / 2116 pruebas; lint 0 errores.
- **Crear proyecto fallaba con RLS (28-dic, reportado por el usuario):** «new row violates row-level security policy for table projects_backoffice» con cualquier cuenta. Causa: el portal pide el id de vuelta (INSERT … RETURNING) y las políticas de lectura usaban `visible_project_ids()`, que relee la tabla y no ve la fila nueva. Propuesta **per_13** (`supabase/proposals/per_13_crear_proyecto_con_returning.sql`, prueba 90; commits `60c747f`, `7d1582a`), **aplicada en Docker**: las políticas revisan las columnas de la fila (ayudantes `project_scope_all`, `my_project_lines`, `my_team_project_ids`, `my_client_company_ids`) y conservan `visible_project_ids()` para que el UPDATE quede como antes. Auditoría: misma visibilidad en los 31 usuarios, ayudantes cerrados, una sola evaluación por sentencia. Pendiente nube: aplicarla junto con per_06–per_12 cuando se apruebe. Latente (no lo usa el portal hoy): `repair_damages`, `daily_reports` y `service_reports` tienen el mismo patrón; antes de crear filas en ellas con `.select()` hay que hacer lo mismo o usar una función.
- **Daños del proyecto, parte B (28-dic; spec `docs/superpowers/specs/2026-12-28-danos-del-proyecto-design.md`, plan `docs/superpowers/plans/2026-12-28-danos-del-proyecto.md`).** Commits `d75f70c`…`c914bb5`.
  - Base: propuesta **ops_07** (`supabase/proposals/ops_07_danos_del_proyecto.sql`, prueba 91), **aplicada en Docker**: `repair_damages.blade_id` opcional (los daños nuevos no tocan el registro de palas), `source_finding_id` con índice único por proyecto, número de reparación consecutivo por proyecto con candado e índice único, `project_team_turbines`, `project_damage_photos` + bucket `damage-photos`, funciones `create_project_damages`, `update_project_damage`, `assign_damages_team`, `archive_project_damage`, `register_damage_photo`, `my_damage_permissions`. Solo planner y coordinador de palas crean y cambian daños (ya no hay alta directa en la tabla); el supervisor lee los daños nuevos y sus fotos (decisión del usuario 28-dic); el técnico ve las fotos solo del daño de su equipo. La prueba 50 se ajustó a la regla nueva del supervisor; per_06 y per_07 ya no se pueden volver a correr después de ops_07 (en la nube, aplicarlas antes).
  - Docker: el gateway local guarda archivos (`/storage/v1`, volumen `storage_norm`, RPC locales en `docker/local-db/api/02_storage_local.sql`, prueba `docker/local-db/api/storage-smoke.sh`). Solo local; la nube usa Supabase Storage.
  - Portal: paso 4 con aerogeneradores por equipo; pestaña «Daños» (lista, filtros, «Sin equipo», asignar equipo por renglón y en lote, corregir, quitar); «Capturar daño» con fotos; «Importar de la inspección» (equivalencias de tipo, aerogenerador por número, zona por radio en m o mm, pala y zona por elegir si faltan); «Fotos del daño» en «Mis informes de reparación».
  - Datos: se restauró la inspección con dron de SEDENA del respaldo del 21-dic (51 hallazgos) para probar; sus imágenes están en la nube, así que en Docker se importa sin foto.
  - Verificado en navegador (28-dic, `planner_palas@`): proyecto **PE-0005-26** «Reparación de palas · SEDENA» con Equipo 1 (WTG 01–03) y Equipo 2 (WTG 04–05); importados 3 hallazgos (uno sin equivalencia elegido a mano) → A-1…A-3 con equipo y zona propuestos; capturado A-4 con foto (equipo propuesto por el aerogenerador); asignar en lote, quitar A-3, corregir A-4; en la base `blade_id` vacío y `source_finding_id` en los importados; como `auxiliar@` (técnico del Equipo 2) se ve la foto de A-4. Vitest 139 archivos / 2234 pruebas; lint 0 errores.
  - No se hizo la pasada en navegador con `coord_palas@` (sus permisos los cubre la prueba 91: crea, corrige, quita, asigna y lee).
  - Ronda final de correcciones (28-dic): `my_damage_permissions` devuelve también `can_read` (planner, coordinador, Calidad, TI y supervisor con el proyecto visible; nunca cliente) y la pestaña «Daños» se oculta sin él (dirección, comercial, HSE) en vez de decir «Sin daños en este proyecto»; si el permiso no se puede leer, la pestaña muestra su error. Importar: fecha de la inspección con año («13 abr 2026»), «Tipos sin equivalencia» solo de los hallazgos elegidos, la zona elegida se ve en el renglón, categoría fuera de 1–5 se elige en el renglón. «Capturar daño» rechaza lo que no es imagen y las fotos de más de 15 MB antes de guardar. Guardar el asistente borra los aerogeneradores de cualquier equipo que ya no esté activo. Un equipo inactivo sale deshabilitado en el menú del renglón.
  - Pendiente nube (lista para cuando se apruebe):
    - [ ] ops_07 (después de per_06–per_13), bucket `damage-photos` y sus políticas; tras aplicar, `NOTIFY pgrst, 'reload schema'`.
    - [ ] Límites del bucket `damage-photos`: ops_07 pone `file_size_limit = 15728640` (15 MB) y `allowed_mime_types` (JPEG, PNG, WebP, HEIC) solo si `storage.buckets` tiene esas columnas (Supabase nube sí; el storage local de Docker no, y su gateway no los aplica: en Docker solo los revisa el portal). Confirmar en la nube que quedaron puestos.
    - [ ] Planner y coordinador de palas necesitan leer el bucket `images` de la nube (fotos y miniaturas de las capturas al importar); revisar sus políticas de lectura antes de aplicar, o la importación entra sin foto.
    - [ ] `repair_damages_admin_update` (repair_reviews:approve) sigue dejando a Calidad y TI corregir otros campos de un daño directamente en la tabla, sin las reglas de las funciones (finalizado, número); revisar si se conserva antes de llevarlo a la nube. Ya no borran ni quitan daños: ops_09 eliminó `repair_damages_admin_delete`, quitó DELETE a authenticated y su disparador `repair_damages_archive_guard` impide cambiar `is_archived` con un UPDATE directo (solo «Quitar daño»).
- **Paso 5 «Daños» y fotos con vista previa (28-dic; spec `docs/superpowers/specs/2026-12-28-paso5-danos-y-fotos-design.md`).** Commits `57dae67` (propuesta **ops_08** aplicada en Docker, prueba 92: `remove_damage_photo` y tope de 10 fotos por daño), `a74f345`, `f603929` (miniaturas antes de guardar, fotos existentes al corregir con «Quitar», «{{n}} de 10 fotos») y `27e1a13` (paso 5 en el asistente para la línea Palas: «Guardar y seguir con daños» crea o guarda y abre el paso 5 con la misma pantalla de daños; «Terminar» lleva al detalle; con cambios sin guardar avisa «Guarda los cambios para capturar daños»). Nota: `27e1a13` lo hizo una herramienta del usuario («sello real antes de nueva incursión») e incluye también el borrado de los `.md` de la raíz y archivos `.nocodequest`.
  - Verificado en navegador (28-dic, `planner_palas@`): proyecto **PE-0007-26** en SEDENA → «Guardar y seguir con daños» abre `/editar?paso=danos`; capturado A-1 con 3 fotos (3 miniaturas, «3 de 10 fotos»); al corregir se ven las 3 y quitar una deja 2 (en la base la fila queda inactiva y el archivo se borra); «Terminar» va al detalle. Vitest 139 archivos / 2291 pruebas; lint 0 errores.
- **Lo que pide la app, vista del planner (parte C, 29-dic; spec `docs/superpowers/specs/2026-12-28-lo-que-pide-la-app-design.md`).** Rama **`planner`** (desde el 29-dic se trabaja por departamento; se sube a `xByEMPE/Plataforma_Demo` solo al terminar el apartado).
  - Base: **ops_09** (prueba 93) — código de proyecto lo asigna la base (único, por año, con candado; no se puede cambiar a mano); se renumeraron duplicados: ARRIAGA PE-0004→**PE-0008-26**, SEDENA PE-0005→**PE-0009-26**, DOMINICA II PE-0006→**PE-0010-26**; `project_turbines` con reglas (del parque; no se quita uno con daños o capturas: «No se puede quitar: tiene daños o capturas»); el reparto por equipo solo con aerogeneradores del proyecto; tipo de foto 11 quitado (y del seed 21); `photos.quality_rejected` y `daily_reports.missing_evidence_count`; técnicos leen `vehicle_models`; quitar daños: planner, coordinador y técnico de su equipo, nadie borra filas. **ops_10** (prueba 94): un daño solo en aerogeneradores del proyecto cuando el proyecto los tiene. **ops_11** (prueba 95): RPC `project_locked_turbines` (aerogeneradores del parque con daños no quitados o capturas, estén o no en `project_turbines`); un proyecto con aerogeneradores no puede dejar fuera ninguno con daños o capturas («Hay daños o capturas en aerogeneradores fuera del proyecto»); relleno de los que faltaban (0 en Docker); quitar un aerogenerador o un daño también se rechaza con herramientas marcadas, kit confirmado o zonas agregadas de la app. Scripts de la app **app_07, app_08, app_09** aplicados en Docker (herramientas, kits y zonas; sus pruebas son las **96, 97 y 98**, renumeradas desde las 90–92 del equipo de la app, con las cuentas ficticias `repairer@` y `auxiliar@`).
  - Portal: paso 3 con «Aerogeneradores del proyecto» (casillas, «Todos»; aviso si el parque no tiene aerogeneradores; bloqueados y elegidos los que tienen daños o capturas, también en proyectos viejos sin aerogeneradores guardados; con bloqueados no se cambia el parque), «Jornada» (576 min, lunes a viernes por defecto; horas por semana calculadas), zona horaria por estado del parque, casilla «Usar en la app de campo» (apagada = nulo, encendida = NUEVA); el código lo pone la base; paso 4 solo reparte aerogeneradores del proyecto; «Capturar daño» e «Importar» solo con aerogeneradores del proyecto.
  - Verificado en navegador (29-dic, `planner_palas@`): PE-0013-26 en SEDENA con WTG 01–03, sábado (6 días, 57.6 h), casilla de la app → en la base `field_app = NUEVA`, 576 min, `{1,2,3,4,5,6}`; Equipo 1 con WTG 01–02; «Capturar daño» lista solo WTG 01–03. Vitest 139 archivos / 2351 pruebas; lint 0 errores; pruebas de base 49–94 verdes.
  - Ronda final de correcciones (29-dic): ops_11 y prueba 95 (ver arriba); el asistente lee los bloqueados con `project_locked_turbines` (en bases sin ops_11, solo los daños no quitados de todo el proyecto); la prueba 78 da de alta en `project_turbines` también los aerogeneradores con daños de PE-0001-26. Pruebas de base 49, 50, 76, 78, 87, 90–98 verdes.
  - Pendiente nube (lista para cuando se apruebe; nunca en producción sin ensayar en una rama o clon):
    - [ ] **Orden:** per_13 → ops_07 → ops_08 → ops_09 → ops_10 → ops_11. Antes de confiar en la guardia de capturas de ops_09 (y en ops_11, que la exige) deben estar app_06, cal_06, app_07, app_08 y app_09. Tras aplicar, `NOTIFY pgrst, 'reload schema'`; primero la base y después el front.
    - [ ] **No volver a correr ops_07 después de ops_09**: vuelve a crear `repair_damages_admin_delete` (y su verificación previa espera 5 políticas). Si se corre, correr ops_09 y ops_11 otra vez.
    - [ ] **Códigos:** ops_09 renumera los códigos repetidos y puede cambiar códigos de la nube. Ensayar primero y revisar el NOTICE (cada cambio sale con proyecto, nombre y fecha) antes de aplicar en producción.
    - [ ] ops_09 §2b completa `project_turbines` desde `project_team_turbines` sin filtrar por parque: si en la nube hay un reparto con un aerogenerador de otro parque, ops_09 aborta entera (no deja nada a medias); revisar antes. ops_11 sí filtra por parque y avisa en NOTICE los que no agrega.
    - [ ] Los encabezados de app_07–09 citan sus pruebas como 90–92 del equipo de la app; en este repo son las **96–98** (las 90–92 de aquí son per_13, ops_07 y ops_08).
  - Pospuesto para otras ramas (no es vista del planner): informe que se crea al finalizar el daño, rutas de fotos de la app con prefijo `field-photos/` en informe/revisión/cliente, «Quitar daño» del técnico, informe y revisión por zona.

Base: la propuesta **ops_04** (21-dic) dejó Docker igual al diagrama relacional V7 (`access_method_code`, `brand_id`); las 190 tablas del diagrama existen.

**Correcciones del planner (30-dic-2026).** Documentos: diseño `docs/superpowers/specs/2026-12-29-correcciones-planner-design.md`, plan `docs/superpowers/plans/2026-12-29-correcciones-planner.md`.
- Qué cambió (para el usuario):
  - Asistente: búsqueda de servicio y de parque, sin distinguir acentos ni mayúsculas.
  - Un técnico no puede estar en dos proyectos con fechas cruzadas. En el paso 4 sale «En PE-… · fechas» y no se puede arrastrar; la base lo rechaza con 23P01. Los choques que ya existían solo se reportan.
  - Los proyectos de Palas quedan «Borrador» hasta «Terminar» o «Enviar a planeación» y no llegan a la cola de Comercial.
  - Botón «Descartar borrador» en el detalle. Se niega si ya hay trabajo de campo. Los archivos de las fotos del paso 5 se quedan en Storage (ya nadie puede leerlos, porque su fila se borró); limpiarlos queda pendiente del lado del servidor (Edge Function o cola), porque el navegador no tiene permiso para borrarlos una vez descartado el borrador.
- Cambio de comportamiento a saber: el reemplazo de personal también respeta la regla. Si el reemplazo está ocupado en esas fechas, no se autoriza.
- Base de datos: `supabase/proposals/ops_12_tecnicos_sin_choque_de_fechas.sql` (prueba 101) y `supabase/proposals/ops_13_borrador_del_asistente.sql` (prueba 102), aplicadas en Docker `avances-norm-db` y **en la nube de pruebas el 30-dic** (con aprobación del usuario; ensayo sin guardar antes de cada una). En Docker, ops_12 reportó 19 choques previos de datos de prueba; en la nube, 1 (JESUS ENRIQUE GARCIA HERNANDEZ en PE-0001-26 y PE-0003-26), que no se corrigió. En la nube, `technicians_busy` como planner de palas devolvió 8 técnicos ocupados en enero de 2027.
- Prueba en el navegador (30-dic, Docker): búsqueda de servicio y parque; técnicos ocupados marcados y no arrastrables; alta como borrador PE-0014-26 y descarte con auditoría. Lista, cola de Comercial y «Terminar» quedan cubiertos por pruebas automáticas.

## 6. Decisiones que esperan al usuario

1. Lo que tenía Progreso General y no pasó a Proyectos: borrar reportes desde el mapa. ¿Se usaba? (La lista por aerogenerador de LPS ya la cubre el visor LPS de la 1b.)
2. (Resuelta el 28-dic) «Equipo del daño» del informe PRO-002: antes era cualquier técnico activo del proyecto; ahora es solo el equipo del daño (`repair_damages.team_id`) y los daños pueden existir sin equipo (se asigna después). Ver la sección 5, etapa 3 parte 2.

## 7. Reglas del proyecto (no negociables)

- **Nada a la nube sin aprobación explícita.** El proyecto Supabase `tddtfhmkjlpbcqtahcgf` no se toca; todo se ensaya en Docker.
- **`main` se publica solo a producción.** La rama no va a `main` hasta que la base de producción tenga los permisos `menu:*` (propuesta `per_10_menus_por_rol.sql`).
- Nada de push, merge ni borrados sin el sí del usuario. Nunca subir `.env` ni secretos.
- Teléfono de pruebas: solo el Xiaomi `PB7DVONJB6EQHANZ` (`adb -s PB7DVONJB6EQHANZ`), instalar con `install -r`. No usar los Samsung.
- Respuestas y documentos en español.
- Pendiente de seguridad (de noviembre): borrar el repo viejo y **rotar las claves** de Supabase (service_role de 2 proyectos, anon) y DeepL.

## 8. Decisiones tomadas en la etapa 1 (por si hay que revisarlas)

- La vista del cliente se decide por el rol real, no por «Ver como rol».
- Al quitar un técnico del proyecto se guarda su fecha de fin; se limpia si vuelve.
- El cliente lee nombre de su empresa, parques y servicios solo de sus proyectos (políticas `*_select_client`).
- Se aceptaron 19 pruebas viejas que fallan en la base reconstruida (01–15 y 17 son de esquema viejo; 19, 20, 38 y 80_verificar por datos o fecha).

### Pendientes menores conocidos (ninguno bloquea)
- Edición: se guarda en dos pasos; un proyecto viejo con WTG solo en texto lo pierde al editar; un parque inactivo rompe la edición.
- Inspecciones heredadas: las concluidas salen solo en la última página; el filtro de año las oculta hasta elegir «Todos»; muchas consultas por fila; un error de avance se ve como «Sin avance registrado».
- Cliente: en el mapa recibe turbinas no aprobadas (no las ve); ve la ciudad sin el estado.
- Base: los permisos de menú están copiados a mano en per_10 y su prueba; la prueba 16 escribe si se corre sola.

## 9. App de campo

Repo local sin remoto. Para subirlo: crear un repo **privado** en GitHub (Vindgroup) y `git remote add origin <url>` + `git push -u origin main`. `.gitignore` ya excluye `local.properties`, llaves (`*.jks`, `*.keystore`) y compilados. La app corre en modo demo (`DEMO_MODE=true`) con cuentas de `DemoAccounts.kt`.
