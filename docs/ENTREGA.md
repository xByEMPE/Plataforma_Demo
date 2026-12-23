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
```

1. `seed_ficticio_base_limpia.sql`: 4 colaboradores ficticios (supervisor, coordinador de palas, 2 técnicos) y 6 proyectos de ACCIONA en DOLORES (`PE-0001-26`…`PE-0006-26`).
2. `seed_ficticio_portal.sql` secciones 1, 3 y 4 (la 2 no aplica): cuentas, contactos de cliente, equipos demo con los técnicos ficticios, inspecciones de la plataforma anterior y una cuenta `<rol>@vindgroup.test` por rol.
3. `seed_ficticio_etapa1b.sql`: datos para los paneles de la etapa 1b. HSE: partes con trabajo en los 3 días laborables anteriores a hoy en `PE-0004-26` (pendientes del mes). Gestor documental: técnicos de `PE-0001-26` y `PE-0002-26` sin estatus, enviados al cliente y rechazados, con fecha límite del cliente. Almacén: una asignación de esta semana al equipo demo de `PE-0001-26`. Cliente: en `PE-0001-26` un daño liberado y otro en proceso. Las fechas son relativas al día en que se corre.
4. `seed_ficticio_etapa2.sql`: datos de Almacén de la etapa 2. Una asignación inicial de 3 materiales (hace 10 días) al equipo demo de `PE-0001-26` y 5 consumos de campo en sus daños, repartidos en la semana actual y la anterior, uno que excede lo asignado. Requiere la propuesta alm_06 aplicada.
5. `seed_ficticio_etapa3_revision.sql`: datos para revisar reparaciones (etapa 3, parte 1), en `PE-0001-26` sobre el aerogenerador 12 de DOLORES, con el técnico `repairer@`. Daño `3a000000-…-04d1` en proceso (EPDR y LFV enviados a Calidad, AR no realizado, 2 fotos ficticias) y daño `3a000000-…-04d2` finalizado con todos sus procesos aprobados (listo para liberar). Requiere la propuesta cal_05. Volver a correrlo borra y recrea solo esos ids, así que regresa ambos daños a su estado inicial (deshace aprobaciones, rechazos y liberaciones hechas sobre ellos).

## 4. Pruebas

```
npx vitest run          # 124 archivos, 1880 pruebas en verde al 23-dic
npm run lint            # 0 errores
npx vite build          # en Windows, `npm run build` no llega a vite (falla el `|| true` en cmd): correr vite build aparte
```

Pruebas de la base (cada archivo hace BEGIN…ROLLBACK, salvo la 16, que escribe: no la corras suelta):

```
docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/tests/77_ops_04_acceso_y_marca_segun_modelo.sql
```

De la 18 a la 81 (corridas el 22-dic, ya aplicadas) pasan **45**, y la 82 (alm_06), la 83 y la 84 (cal_05, 23-dic) también pasan (78, 81, 82 y 83 siguen pasando tras cal_05); las otras 19 fallan por datos que ya no están, no por regresiones (agrupadas por la causa de su primer error):

- **Datos borrados o sustituidos el 21-dic** (respaldos de `legacy_archive` vacíos, 3 inspecciones, 2 daños, `wtgmFile` vacía, seed ficticio): 18, 21, 22, 23, 39, 45, 52, 53, 57, 58, 60, 61, 62, 73, 74, 75, 77 (22, 39 y 61 también usan cuentas borradas). La 22 aprueba con UPDATE directo en `process_runs`, que cal_05 ya bloquea para los revisores: al revivirla debe usar `review_process_run`.
- **Cuentan cuentas de prueba**: 19, 20.
- **Dependen de la fecha**: 38 falla los lunes.

Las cuentas reales se borraron de Docker el 22-dic (respaldo `norm_antes_borrar_usuarios_20261222.dump`). Las pruebas 24–72 que las usaban ya usan las cuentas ficticias del mismo rol (`<rol>@vindgroup.test`, `cliente0N@cliente.test`) o crean dentro de su transacción las personas extra que necesitan (`7e570000-…`, `@prueba.test`). La Master Dev ficticia no existe: 55, 56, 59, 64 y 70 siguen usando `enrique.hernandez@bo.vindgroup.com.mx`.

La 76 omite T3–T4b con un aviso (no hay segunda empresa cliente en el seed).

Propuesta nueva = `supabase/proposals/<area>_NN_<tema>.sql` + `docker/local-db/tests/NN_<tema>.sql` (siguiente número: **85**). Se prueba en seco antes de aplicar:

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
| 3 | Reportes y Revisión con datos reales, informe de reparación automático (uno por daño, sin procesos NA, herramientas editables, firmas técnico/coordinador/cliente). Propuesta: sumar aquí la cuadrícula de Cumplimiento mensual HSE | Parte 1 (revisión de reparaciones) **hecha** (rama `feat/portal-etapa1b`, 23-dic). Pendiente: parte 2 (informe VND-F01-COP-OPE-PRO-002; el formato en PDF ya lo entregó el usuario el 23-dic) y parte 3 (reportes diarios/semanales) | `specs/2026-12-22-revision-reparaciones-design.md`, `plans/2026-12-22-revision-reparaciones.md` |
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

Base: la propuesta **ops_04** (21-dic) dejó Docker igual al diagrama relacional V7 (`access_method_code`, `brand_id`); las 190 tablas del diagrama existen.

## 6. Decisiones que esperan al usuario

1. Lo que tenía Progreso General y no pasó a Proyectos: borrar reportes desde el mapa. ¿Se usaba? (La lista por aerogenerador de LPS ya la cubre el visor LPS de la 1b.)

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
