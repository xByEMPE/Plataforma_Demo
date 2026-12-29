# Llevar la estructura de `avances-norm-db` a Supabase de pruebas (29-dic-2026)

Destino: proyecto de pruebas **`tddtfhmkjlpbcqtahcgf`**. Origen de la estructura: Docker **`avances-norm-db`** (compose `avances-norm`).
Objetivo: que la nube quede con las mismas tablas, columnas, funciones, disparadores, políticas RLS, permisos, buckets y
event triggers que Docker, **conservando los datos que ya tiene la nube** (823 proyectos, 1,208 daños, 46,907 fotos de
reparación…). Los datos de Docker (seeds ficticios, proyectos de prueba, inspección de SEDENA restaurada, cuentas
`@vindgroup.test`) **no se llevan**.

> **APLICADO el 29-dic-2026, 18:00–18:17 UTC** con `docker/local-db/nube/aplicar_en_nube.sh` (aprobado por el usuario):
> respaldo `docker/local-db/backups/nube_pruebas_antes_cadena_20261229_1800.dump` (17.8 MB, fuera de git), los 115 archivos
> + pasos 110–112 + 111 (`pg_cron`, trabajo `avisos-diarios`) + limpieza 113, **0 errores** (bitácora
> `cadena_nube_20261229_1800.log`). Verificado después: columnas, políticas, disparadores y funciones idénticos al ensayo
> local (que se comparó con Docker, `docs/ENSAYO_MIGRACION_NUBE.md` §5 y §12); 0 proyectos y daños de reparación, 0 cuentas,
> 0 bitácora; catálogos, colaboradores (75), clientes y la inspección con drones (DEMO, 212 capturas) intactos. Pendiente:
> secretos y crear cuentas nuevas.
> **Edge Functions publicadas el 29-dic** (todas con `verify_jwt`): `admin-create-staff-user` v1, `admin-delete-user` v1,
> `notify-inspection-complete` v1, `send-notification-emails` v1; `admin-change-user-email` se deja en su v5 (mismo
> código que el repo). Las cinco arrancan y rechazan a quien no es una cuenta válida (401 con la llave pública).
> Faltan los secretos del panel: `ALLOWED_ORIGINS`, `SMTP_USERNAME`, `SMTP_PASSWORD` (y opcionales `SMTP_FROM`,
> `PORTAL_URL`). Primera cuenta: sin cuentas nadie puede usar el alta; se arranca con una invitación `ti_lead` en
> `staff_invitations` para el correo del Master Dev y la cuenta creada en Auth (el disparador `handle_new_user` la toma).
> **Hecho el 29-dic** (`supabase/proposals/nube_04_invitacion_master_dev.sql`): cuenta del Master Dev creada en Auth a las
> 19:08 UTC; quedó confirmada, con ficha activa en `staff_members`, rol `ti_lead`, invitación aceptada, sin perfil de cliente
> y reconocida por `actor_is_master`. Es la única cuenta; las demás se dan de alta desde el portal.
> **Secretos y correo (29-dic):** `ALLOWED_ORIGINS` = `http://localhost:5175` (verificado: las 4 funciones del navegador
> responden CORS a ese origen); SMTP del buzón `noreply@` de Hostinger verificado (dominio con SPF, DKIM y DMARC; un aviso
> de inspección llegó a Gmail). `notify-inspection-complete` y `send-notification-emails` aceptan la service_role por el rol
> del JWT ya verificado por la puerta (la llave legacy no coincide como texto con la que inyecta Supabase). Correo de avisos
> programado cada 10 min (`supabase/proposals/nube_05_correo_de_avisos_programado.sql`, llave en Vault): un aviso nuevo
> salió por correo (`sent: 1`).
>
> **Regla vigente (docs/ENTREGA.md §7):** «El proyecto `tddtfhmkjlpbcqtahcgf` no se toca; todo se ensaya en Docker».
> Este documento es el plan para cuando el usuario lo apruebe. Nada de esto se ha aplicado en la nube.
> Casi todas las propuestas dicen en su encabezado «SOLO Docker… nunca en la nube»: significa «no sin aprobación». Este plan
> es el camino para pedirla; no la sustituye.

---

## 1. Cómo se hace (resumen)

1. **La nube ya tiene la base de partida.** Docker nació como copia de la nube: `apply_cloud_replica.sh` (migraciones
   del repo + `cloud_replica/` + `prod_baseline/`) y el Paso 0 de la normalización (`00_paridad_f5.sql` +
   `01_cargar_supabase_test.mjs`, que copió los datos de reparación de la nube). Nada de eso se vuelve a aplicar: es lo que la
   nube ya es. El conteo de `80_verificar.sql` (1,208 daños, 46,907 fotos de reparación) coincide con lo que tiene hoy la nube,
   así que los datos de reparación no han cambiado desde la copia del 8-dic.
2. **Encima se corre, en orden, lo mismo que se corrió en Docker:**
   - Separación de personal (`staff_01`, `staff_02`, `staff_04`), que en Docker se aplicó **antes** de la normalización
     (la normalización ya usa `staff_members`).
   - La **normalización** (Fases A y B, scripts 10 a 60). Es aditiva: copia las tablas que cambian a `legacy_archive`,
     agrega catálogos y tablas nuevas y rellena desde los datos existentes. **Los datos de la nube se quedan y se reacomodan**.
   - Las **propuestas** de `supabase/proposals/`, en el orden de sus pruebas (`docker/local-db/tests/NN_*.sql`), que es el
     orden en que se aplicaron en Docker, con el único ajuste de que app_07 va tras cal_07 y app_08/app_09 antes de ops_11
     (así se aplicaron en Docker, aunque sus pruebas lleven los números 96–98).
3. **Lo que es solo de Docker no va** (gateway local, storage local, cuentas y seeds ficticios, pruebas). En la nube su
   equivalente son las Edge Functions y Supabase Storage (sección 3).
4. **Se ensaya primero en un clon de la nube**, nunca directo: `pg_dump` de la nube → restaurar en un Postgres de prueba
   (imagen `supabase/postgres` o una rama de Supabase) → correr toda la lista → comparar el esquema con `avances-norm-db`
   (sección 2, paso 0.3). Solo con el visto bueno se repite en la nube de pruebas.

**En la nube se corre todo con el corredor** `docker/local-db/nube/aplicar_en_nube.sh` (respaldo + `cadena_nube.sql`, que
es esta lista con `\i` en una sola sesión; se detiene en el primer error y se retoma con el número de paso). Lo lanza el
usuario en su terminal porque pide la contraseña de la base (ver `docs/ENSAYO_MIGRACION_NUBE.md` §12):

```
docker run --rm -it -v "${PWD}:/work" -w /work postgres:17 bash docker/local-db/nube/aplicar_en_nube.sh
```

Cómo se corre cada archivo (en el clon y luego en la nube), con `psql` y la cadena de conexión directa o del *session
pooler* como `postgres` (nunca en el chat ni en el repo):

```
psql "$DB_URL" -v ON_ERROR_STOP=1 -c "set statement_timeout = 0" -f <archivo.sql>
```

- Cada propuesta trae su propio `BEGIN … COMMIT` y su bloque de seguros (ASSERT): si algo no cuadra, se revierte entera.
  No usar `-1` (doble transacción). No quitar los bloques de seguros.
- Los scripts de la normalización empiezan con `\set ON_ERROR_STOP 1` (comando de `psql`): en el SQL Editor de Supabase esa
  línea falla. Correrlos con `psql`.
- Tras cada bloque: `NOTIFY pgrst, 'reload schema';`.

---

## 2. Lista ordenada

### Paso 0 · Antes de tocar nada (solo lectura en la nube)

| Paso | Qué | Para qué |
|---|---|---|
| 0.1 | Respaldo de la nube de pruebas (`pg_dump -Fc`, o PITR) y anotar la hora | rol_04, rh_05, per_02, rh_13, alm_05 borran columnas, tipos y filas sin reversa directa |
| 0.2 | Consultas previas de la sección 4 (versión de Postgres, migraciones registradas, tablas que ya existan con nombres del modelo nuevo, políticas de `storage.objects`, buckets, dueños de las tablas, event triggers, conteos que asumen las propuestas) | Detectar choques antes de empezar |
| 0.3 | Ensayo completo en un clon de la nube y comparación con Docker: tablas y columnas (`information_schema.columns`), `pg_policies`, `md5(pg_get_functiondef(oid))` de `public`/`private`, `pg_trigger`, `pg_event_trigger`, privilegios (`relacl`, `pg_default_acl`) y `storage.buckets` | Aceptar solo si las diferencias son las esperadas (objetos que la nube tiene y Docker no, sección 4) |

### Paso 1 en adelante · Lo que se aplica

«¿En Docker?» se comprobó el 29-dic consultando `avances-norm-db` en solo lectura (una sonda por archivo: el objeto que
crea o la columna que quita). «Prueba» = archivo de `docker/local-db/tests/`. «Depende de» = lo que dice el encabezado
del archivo o lo que usa; en todo caso, basta respetar el orden de la lista.

| # | Archivo | Qué hace | Depende de | ¿En Docker? (evidencia) | Notas y riesgos para la nube |
|---|---|---|---|---|---|
| **0** | **Pasos previos solo de la nube** (ensayo del 29-dic, `docs/ENSAYO_MIGRACION_NUBE.md`): la nube de pruebas no es igual a la capa de producción con la que se reconstruyó Docker (`prod_baseline`); sin estos pasos abortan per_09, rol_04, per_10 y per_12. No cambian lo que hacen los archivos de Docker | | | | |
| 0a | `supabase/proposals/nube_00_storage_buckets_del_plan.sql` | Bucket `certificates` privado; `storage_staff_all` solo para los buckets que únicamente tiene la nube (`images`, `lps`, `pc-releases`, `pc_releases`, `app-releases`); borra `storage_client_read_certs`; crea las 4 políticas `wtgmFile admin *` de `storage.objects` que Docker tiene | — | No aplica (en Docker ya está así) | Decisión del 29-dic: certificates cerrado como en Docker. Sin esto rol_04 aborta (`ALTER POLICY` sobre políticas que no existen) y las constancias de rh_09 quedarían en un bucket público abierto a todo el personal |
| 0b | `supabase/proposals/nube_01_wtgmfile_sin_is_admin.sql` | Borra la política vieja `wtgm_admin_all` (`is_admin`) de `wtgmFile` | — | No aplica (Docker nunca la tuvo) | Sin esto per_09 aborta («quedó una política con is_admin») |
| 0c | `supabase/proposals/nube_02_collaborators_select.sql` | Crea `collaborators_select` (`USING private.is_staff()`), como en Docker | — | No aplica | Decisión del 29-dic: el personal lee colaboradores como en Docker. Sin esto per_10 aborta en su seguro |
| **A** | **Separación de personal** (en Docker, sobre `avances-local-db`, 2/3-dic) | | | | |
| 1 | `supabase/proposals/staff_01_split_staff_members.sql` | `staff_members` y `staff_invitations`; `user_profiles` queda solo para clientes; RLS y funciones leen `staff_members` | migraciones del repo (ya en la nube) | Sí (`staff_members` existe) | **Mueve datos:** copia al personal de `user_profiles` y lo borra de ahí. Aborta si hay perfiles `admin`/`service_ai`. Revisar antes `projects.staff_list` (PENDIENTES_BACKEND §6: un `user_id` inexistente en «DEMO» y un cliente en «OAXACA 4» bloquean editar esos equipos). `CREATE TABLE` sin `IF NOT EXISTS`: una sola vez |
| 2 | `supabase/proposals/staff_02_fix_single_identity.sql` | Corrige `private.guard_single_identity` (sin esto toda cuenta nueva queda sin perfil) | staff_01 | Sí (función vigente; sin prueba propia) | Aplicar justo después de staff_01 |
| 3 | `supabase/proposals/staff_04_delete_user_account.sql` | `admin_delete_user_precheck` (la usará la Edge Function `admin-delete-user`) y `delete_user_account` | staff_01 | Sí (`admin_delete_user_precheck`, `delete_user_account`) | `delete_user_account` borra en `auth.users` por SQL: es la RPC del gateway local. En la nube se revoca al final (paso 110) |
| 3a | `supabase/proposals/nube_03_politicas_plataforma_vieja.sql` | Reescribe las 18 políticas de lectura y escritura de la plataforma vieja (`projects`, `turbines`, `blades`, `captures`, `findings`) con el texto de Docker (`IN (SELECT private.readable/writable_project_ids())`) | staff_01 (crea esas dos funciones) | No aplica (Docker ya las tiene así) | Solo nube. Deciden lo mismo que las de la nube (`can_read_project`/`can_write_project`); sin esto la verificación previa de per_12 aborta |
| **B** | **Normalización** (`docker/local-db/normalizacion/`, Fases A y B, 8-dic) | | | | |
| 4 | `normalizacion/10_legacy_archive.sql` | Esquema `legacy_archive` con copia íntegra de las 22 tablas que cambian | Paso 0 (ya en la nube) | Sí (`legacy_archive.*`) | Crea un esquema nuevo con datos reales (respaldo); queda sin permisos para anon/authenticated |
| 5 | `normalizacion/20_catalogos.sql` | Catálogos de la Hoja 5 y mapas «valor capturado → canónico» | 10 | Sí (`access_methods`, `brands`, `departments`…) | Aditivo |
| 6 | `normalizacion/21_seed_catalogos.sql` | Valores de esos catálogos | 20 | Sí | Datos de catálogo (reglas), no ficticios |
| 7 | `normalizacion/30_tablas_nuevas.sql` | 27 tablas nuevas y columnas nuevas con RLS, auditoría e índices | 21, staff_01 | Sí (`wind_turbine_blades`, `project_members`…) | Aditivo |
| 8 | `normalizacion/35_funciones_migracion.sql` | Funciones de limpieza (números, medidas, lotes, fechas, domicilios) | 30 | Sí | — |
| 9 | `normalizacion/40_backfill_reparaciones.sql` | Rellena la estructura nueva de reparaciones | 35 | Sí | Escribe sobre los datos reales (fusiona 604 renglones de telas en `repair_material_usage`: 19,340 → 18,736). Largo con 46,907 fotos |
| 10 | `normalizacion/41_backfill_activos_rrhh.sql` | Rellena activos y RRHH | 35 | Sí | Escribe sobre datos reales |
| 11 | `normalizacion/42_backfill_proyectos_app.sql` | Rellena proyectos y app | 35 | Sí | Escribe sobre datos reales |
| 12 | `normalizacion/50_sync_triggers.sql` | Disparadores que mantienen la estructura nueva mientras se escriban columnas viejas | 40–42 | Sí (disparadores `norm_*`) | Afecta a cualquier cliente que hoy escriba en la nube |
| 13 | `normalizacion/60_funciones.sql` | Las 7 funciones de H24 (3 pasan a `project_members` / `wind_farm_id`) | 50 | Sí | — |
| 14 | `normalizacion/80_verificar_nube.sql` (variante de `80_verificar.sql`) | Conciliación, solo lectura; aborta si hay FALLA | 60 | Sí (`80_verificar.sql`, corrida 8-dic) | En la nube se usa la variante: igual salvo 6 conteos de la plataforma vieja de inspección, que en la nube son otros (35→4, 16→0, 4,180→12, 375→0, 90→25, 9→0; medidos el 29-dic). Los demás (1,208 daños, 46,907 fotos, 4,988 corridas, 636 palas…) deben salir iguales; si no, parar |
| 15 | `normalizacion/81_prueba_sync.sql` | Prueba de que los disparadores dan lo mismo que el relleno (solo lectura) | 60 | Sí | — |
| **C** | **Propuestas** (`supabase/proposals/`, orden de Docker) | | | | |
| 16 | `tickets_01_tickets_y_comentarios.sql` | Tickets de TI y comentarios, `ticket_stats()` | staff_01 | Sí (prueba 05; `tickets`) | Aditivo |
| 17 | `rh_01_simplificar_colaboradores.sql` | Quita 10 columnas planas de `collaborators` (ya viven en tablas hijas) | normalización | Sí (prueba 06; sin `personal_phone`) | **Quita columnas**; aborta si alguna tiene datos que no estén en su tabla hija |
| 18 | `notifications_01_notificaciones.sql` | Campana: `notifications`, `private.notify_user`, avisos de tickets | tickets_01 | Sí (prueba 07) | Aditivo |
| 19 | `roles_01_puesto_rol.sql` | `job_position_roles` (rol por puesto) | normalización | Sí (prueba 08) | Datos de reglas por nombre de puesto |
| 20 | `roles_02_role_key.sql` | Rol fino `staff_members.role_key`, `set_user_role_key`, `register_staff_with_key`, `get_current_role_key` | roles_01 | Sí (prueba 09) | Crea `register_staff_with_key`, que **inserta en `auth.users`** (solo vale para el gateway local; ver paso 110) |
| 21 | `roles_03_alta_rh_y_dev.sql` | Solo RH y TI dan de alta accesos | roles_02 | Sí (prueba 10) | Igual que 20 |
| 22 | `rh_02_quitar_is_technician.sql` | Quita `collaborators.is_technician` | roles_01 | Sí (prueba 11) | Quita columna (respaldo en `legacy_archive`) |
| 23 | `rh_03_quitar_employee_number.sql` | Quita `employee_number` | — | Sí (prueba 12) | Quita columna (70 de 259 la tenían) |
| 24 | `rh_04_quitar_shift_type.sql` | Quita `shift_type` | — | Sí (prueba 13) | Quita columna |
| 25 | `soporte_01_portal_de_soporte.sql` | Folio, estado «esperando usuario», notas internas, adjuntos (base64 en la tabla) | tickets_01, notifications_01 | Sí (prueba 14) | Adjuntos en la base (≤ 2 MB); pendiente moverlos a un bucket |
| 26 | `soporte_02_asignar_solo_master.sql` | Solo el Master Dev asigna tickets | soporte_01, roles_02 | Sí (prueba 15) | — |
| 27 | `soporte_03_visibilidad_de_tickets.sql` | Quién ve qué ticket; `private.is_master_dev` | soporte_02 | Sí (prueba 16) | La prueba 16 escribe: no correrla en la nube |
| 28 | `rh_05_limpiar_columnas_legadas_colaboradores.sql` | `collaborators` queda con 14 columnas; borra 28 columnas, 6 tablas hijas y 7 catálogos | rh_01–04 | Sí (prueba 17; sin `curp`) | **Borra datos personales reales** (CURP, NSS, RFC, domicilio…); respaldo en `legacy_archive.collaborators_pre_rh05`, del que rh_07 rescata solo lo válido |
| 29 | `rh_06_roles_tecnicos.sql` | Catálogo de roles técnicos y roles por persona; quita `technician_role` | rh_05 | Sí (prueba 18) | Convierte texto libre a catálogo |
| 30 | `base_01_roles_permisos_archivos.sql` | Roles, permisos, `stored_files`, módulos, parámetros de negocio | roles_02 | Sí (prueba 19) | ASSERT de 14 roles y 177 permisos (catálogo, no datos de la nube) |
| 31 | `base_02_liga_colaborador_y_buckets_nube.sql` (variante de `base_02_liga_colaborador_y_buckets.sql`; igual salvo el seguro «8 ligas» → 0 ligas, lo que hay en la nube el 29-dic) | Liga cuenta ↔ persona en `collaborators.user_id`; buckets `field-photos` y `signatures` | base_01 | Sí (prueba 20; buckets) | Liga por correo (única coincidencia). Crea buckets por SQL en `storage.buckets` |
| 32 | `app_01_tablas_existentes_y_configuracion.sql` | Unidades, perfiles de servicio, días no laborables; columnas nuevas en proyectos, materiales y daños | base_02 | Sí (prueba 21) | Rellena `service_line`, `time_zone`… desde datos reales |
| 33 | `app_02_tablas_que_escribe_la_app.sql` | Las 9 tablas que escribe la app de campo y sus permisos; reglas de los buckets | app_01 | Sí (prueba 22) | Choca si el equipo de la app ya creó alguna de esas tablas en la nube (consulta 4.2) |
| 34 | `rh_07_expediente.sql` | Expediente (identidad, salud, consentimientos, documentos); bucket `hr-documents` | rh_05, base_01 | Sí (prueba 23) | Rescata CURP/RFC/NSS válidos del respaldo de rh_05 |
| 35 | `rh_08_alta_requisicion.sql` | Requisiciones de personal | base_01 | Sí (prueba 24) | Aditivo |
| 36 | `base_03_roles_nuevos.sql` | Roles `direccion`, `almacen`, `hse_aux` | base_01 | Sí (prueba 25) | — |
| 37 | `rh_09_capacitaciones.sql` | Cursos, constancias, plan anual; bucket `certificates` | base_03 | Sí (prueba 26) | **Choque de bucket:** la nube ya tiene un bucket `certificates` (público en producción; revisar en pruebas). `ON CONFLICT DO NOTHING` lo deja como está; ver 4.5. **Resuelto por el paso 0a** (privado y sin `storage_staff_all`) |
| 38 | `rh_10_vacaciones.sql` | Vacaciones y permisos; extensión `btree_gist` en `extensions` | base_03 | Sí (prueba 27; `btree_gist`) | `CREATE EXTENSION` en Supabase: normalmente permitido |
| 39 | `rh_11_equipo_y_uniforme.sql` | Equipo de trabajo y uniforme | base_03 | Sí (prueba 28) | Aditivo |
| 40 | `cal_01_informes.sql` | Informes, versiones, observaciones, calificaciones; `company_contacts.user_id`; bucket `service-reports` | base_03 | Sí (prueba 29) | No volver a correr tras cal_05/cal_07 |
| 41 | `cal_02_sgi.sql` | Control documental SGI/HSE; bucket `sgi-documents` | cal_01 | Sí (prueba 30) | — |
| 42 | `cal_03_indicadores.sql` | 21 indicadores, fotos mensuales; bucket `kpi-reports` | cal_02 | Sí (prueba 31) | — |
| 43 | `cal_04_no_conformidades.sql` | NC, acciones correctivas, quejas; bucket `nc-evidence` | cal_03 | Sí (prueba 32) | — |
| 44 | `hse_01_accesos.sql` | Requisitos de acceso del cliente, reemplazos | base_03 | Sí (prueba 33) | — |
| 45 | `hse_02_calendario_sst.sql` | Zonas, estados, Calendario SST | hse_01 | Sí (prueba 34) | Liga parques a `state_code` por el texto actual |
| 46 | `hse_03_equipo_e_incidentes.sql` | Revisiones de equipo, incidentes; bucket `equipment-checks` | hse_02 | Sí (prueba 35) | — |
| 47 | `alm_01_catalogo_entradas_y_ajustes.sql` | Grupos, existencias, entradas, ajustes; bucket `odoo-requisitions` | base_03 | Sí (prueba 36) | — |
| 48 | `alm_02_movimientos_a_equipos.sql` | Movimientos de material a equipos | alm_01 | Sí (prueba 37) | — |
| 49 | `veh_01_vehiculos.sql` | Vehículos (modelos, documentos, pólizas, servicios); bucket `vehicle-files` | base_03 | Sí (prueba 38) | — |
| 50 | `ops_01_semanal_tablero_y_activacion.sql` | Reporte semanal, tablero, listas de activación y cierre | app_02 | Sí (prueba 39) | — |
| 51 | `ops_02_planificacion.sql` | Borrador y versiones de planificación | ops_01 | Sí (prueba 40) | — |
| 52 | `veh_02_quitar_columnas_de_texto.sql` | Quita 5 columnas de texto de `vehicles` | veh_01 | Sí (prueba 41) | Aborta si tienen datos |
| 53 | `hse_04_quitar_estado_texto_de_parques.sql` | Quita `wind_farms.state` (queda `state_code`) | hse_02 | Sí (prueba 42; sin `state`) | **Quita columna**; aborta si un parque queda sin estado. Rompe a quien lea `wind_farms.state` |
| 54 | `rol_01_quitar_role_key_y_modulos.sql` | El rol sale de `user_roles`; quita `role_key` y `allowed_modules` de `staff_members` | base_01 | Sí (prueba 43) | Quita columnas |
| 55 | `per_01_permisos_validados.sql` | Permisos validados por Operaciones | rol_01 | Sí (prueba 44) | — |
| 56 | `per_02_borrar_puestos_e_inactivos.sql` | Borra 144 colaboradores inactivos con su historia, 24 puestos y VISUS como contratista | — | Sí (prueba 45) | **Borra datos reales sin vuelta atrás** (solo con el respaldo del paso 0.1). ASSERT con los conteos del 16-dic (144, 24, 25): si la nube cambió, aborta. Reconfirmar la decisión (4.3) |
| 57 | `per_03_mis_permisos.sql` | `my_permissions()` | per_01 | Sí (prueba 46) | — |
| 58 | `per_04_registros_por_permiso.sql` | Catálogos, vehículos y RH escriben por permiso | per_03 | Sí (prueba 47) | — |
| 59 | `per_05_usuarios_por_permiso.sql` | Usuarios por permiso | per_04 | Sí (prueba 48) | Redefine `register_staff_member` / `register_staff_with_key` (insertan en `auth.users`): ver paso 110 |
| 60 | `per_06_proyectos_por_permiso.sql` | Las 54 políticas de proyectos por permiso | per_05 | Sí (prueba 49) | No volver a correr tras cal_05, ops_07 |
| 61 | `per_07_lecturas_proyectos_y_reparaciones.sql` | Lectura por alcance y reparaciones por afinidad | per_06 | Sí (prueba 50) | No volver a correr tras cal_05, ops_07 |
| 62 | `per_08_lecturas_resto_y_cuentas.sql` | Lecturas restantes y cuentas | per_07 | Sí (prueba 51) | No volver a correr tras cal_07 |
| 63 | `alm_03_catalogo_de_almacen.sql` | Catálogo del Excel de Almacén (71 materiales) | alm_01 | Sí (prueba 52) | Toca materiales reales por nombre; ASSERT 71 y 31 |
| 64 | `app_03_catalogo_de_danos.sql` | Familias y tipos de daño del Excel | normalización | Sí (prueba 53) | Renombra y desactiva tipos reales; ASSERT de 1,056 daños con tipo (dato del 17-dic) |
| 65 | `per_09_plataforma_de_dron.sql` | Plataforma de dron por permiso `inspections:*` | per_08 | Sí (prueba 54; 0 políticas con `is_admin`) | Cambia las políticas de las tablas de la plataforma vieja (`projects`, `turbines`, `captures`…) |
| 66 | `rol_02_is_dev_a_permisos.sql` | `is_dev` → permisos; `system:configure` | per_09 | Sí (prueba 55) | — |
| 67 | `rol_03_cuentas_por_rol_fino.sql` | El rol fino manda en asignar, alta, invitar y eliminar | rol_02 | Sí (prueba 56) | Igual que 59 (funciones de alta local) |
| 68 | `rol_04_contraer_rol_grueso.sql` | Borra `role`/`sub_role`, `project_access.role`, tipos `access_role_enum` y `management_sub_role_enum`, API viejas | rol_03 | Sí (prueba 57; sin `access_role_enum`) | **Sin reversa directa.** Rompe cualquier front o Edge Function que lea `user_profiles.role` (p. ej. el portal de `main`) |
| 69 | `hse_05_zonas_norte_y_sin_hospital.sql` | 3 estados a zona Norte; borra `hospitals` | hse_02 | Sí (prueba 58) | Borra tabla |
| 70 | `avi_01_avisos_de_vencimiento_y_purga.sql` | `private.run_daily_alerts()` y bitácora de avisos | notifications_01 | Sí (prueba 59) | En la nube hay que programarlo con `pg_cron` (paso 111) |
| 71 | `alm_04_parejas_y_grupo_herramientas.sql` | Parejas de materiales y grupo herramientas | alm_03 | Sí (prueba 60) | — |
| 72 | `app_04_avance_diario_de_danos.sql` | `damage_day_progress` | app_02 | Sí (prueba 61) | — |
| 73 | `kpi_01_columnas_para_indicadores.sql` | Columnas que piden los indicadores | app_02, hse_01 | Sí (prueba 62) | — |
| 74 | `hrs_01_ajustes_de_horas.sql` | Ajustes de horas y vistas efectivas | app_02 | Sí (prueba 63) | — |
| 75 | `hse_06_registros_hse_de_la_app.sql` | Las 15 tablas del Control HSE de la app | app_02 | Sí (prueba 64) | Choca si las migraciones `20261217100000/101000/102000` de la rama `feat/hse-base` se aplicaron en la nube (consulta 4.2) |
| 76 | `rh_12_constancias_sin_matriz.sql` | Constancias sin matriz (`no_expiry`) | rh_09 | Sí (prueba 65) | `UNIQUE NULLS NOT DISTINCT`: Postgres 15 o mayor |
| 77 | `kpi_02_funciones_calidad.sql` | `kpi_value`, `kpi_month_results` | kpi_01 | Sí (prueba 66) | — |
| 78 | `app_05_rol_del_dia_y_campos_de_proceso.sql` | `role_assignments`, `process_form_fields` | app_02 | Sí (prueba 67) | — |
| 79 | `kpi_03_funciones_hse.sql` | Indicadores HSE (parte B) | kpi_02 | Sí (prueba 68) | — |
| 80 | `kpi_04_checklists_y_evidencias.sql` | SEG-01 y SEG-06 | kpi_03 | Sí (prueba 69) | — |
| 81 | `kpi_05_cierre_mensual.sql` | `kpi_close_month` | kpi_04 | Sí (prueba 70) | — |
| 82 | `avi_02_aviso_constancias_7_dias.sql` | Parámetro de aviso a 7 días | avi_01 | Sí (prueba 71; valor 7) | — |
| 83 | `hse_07_articulos_hse_en_el_inventario.sql` | Artículos HSE en el inventario | hse_06, rh_11 | Sí (prueba 72) | — |
| 84 | `rh_13_borrar_colaboradores_sin_puesto.sql` | Borra los 40 colaboradores activos sin puesto con todo lo suyo | per_02 | Sí (prueba 73) | **Borra datos reales**; 144 proyectos pierden supervisor/planner/coordinador. ASSERT 40. Reconfirmar (4.3) |
| 85 | `alm_05_materiales_solo_catalogo.sql` | Solo los 71 materiales del Excel; borra 40 con 10,217 consumos | alm_04 | Sí (prueba 74) | **Borra consumos históricos reales**; ASSERT 73 / 18,736 / 71. Reconfirmar (4.3) |
| 86 | `ops_03_metodo_de_acceso_catalogo.sql` | `access_method` → catálogo | normalización | Sí (prueba 75) | ASSERT 40 y 49 proyectos |
| 87 | `per_10_menus_por_rol.sql` | Permisos `menu:*` por rol | per_09 | Sí (prueba 76) | — |
| 88 | `ops_04_acceso_y_marca_segun_modelo.sql` | `access_method_code` y `brand_id` (modelo V7) | ops_03 | Sí (prueba 77) | ASSERT 844 / 625 / 25 daños |
| 89 | `per_11_cliente_columnas_permitidas.sql` | El cliente lee solo columnas permitidas (vistas) | per_10 | Sí (prueba 78) | Compara las políticas vigentes con las esperadas y aborta si difieren |
| 90 | `ops_05_aprobacion_comercial.sql` | `decide_commercial_approval` con aviso al planner | notifications_01 | Sí (prueba 79) | — |
| 91 | `hse_08_pendientes_del_mes.sql` | `hse_pending_month` | hse_06 | Sí (prueba 80) | — |
| 92 | `per_12_cliente_inspecciones_viejas.sql` | Vista `client_inspections` sin datos internos | per_11 | Sí (prueba 81) | Igual que 89 |
| 93 | `alm_06_vista_consumo_de_campo.sql` | Vista de consumo y `assign_team_material` | alm_02, app_02 | Sí (prueba 82) | — |
| 94 | `alm_07_aviso_sobreconsumo_por_sentencia.sql` | Aviso de sobreconsumo por sentencia | alm_06 | Sí (prueba 83) | — |
| 95 | `cal_05_revision_de_procesos.sql` | Revisión, corrección con rastro y liberación del daño | app_02, per_06, per_07 | Sí (prueba 84) | Lista de ENTREGA §5: rellenar `repair_damage_signoffs.signed_at` de las firmas viejas; revisores con fila en `staff_members` |
| 96 | `cal_06_catalogo_de_herramientas.sql` | Catálogo plano `tools` (39 herramientas) | — | Sí (prueba 85; sin `tool_kits`) | **Hace `DROP TABLE IF EXISTS public.tool_kits`**: si la nube tiene una tabla con ese nombre, la borra (consulta 4.2) |
| 97 | `app_06_paso_del_consumo.sql` | `repair_material_consumptions.process_id` | app_02 | Sí (prueba 86) | El equipo de la app tiene un script con la misma columna; revisar índice duplicado |
| 98 | `cal_07_informe_pro002.sql` | Informe PRO-002: borrador, foto fija, revisión, aceptación, firma del cliente; política en `field-photos` | cal_05, cal_06, app_06, per_08, per_11, notifications_01 | Sí (prueba 87) | Consultas previas de ENTREGA §5 (versiones sin foto fija, CHECK de firma, folios, números repetidos). Crea política sobre `storage.objects` |
| 99 | `app_07_herramientas_usadas.sql` | `repair_damage_tools` | cal_06 | Sí (prueba 96) | En Docker se aplicó el 24-dic, tras cal_07 |
| 100 | `base_04_sin_truncate_para_usuarios.sql` | Quita TRUNCATE/REFERENCES/TRIGGER/MAINTAIN a anon y authenticated | todo lo anterior | Sí (prueba 88; 0 tablas con TRUNCATE) | Aborta si alguna relación de public es de `supabase_admin`. Idempotente: se puede volver a correr al final |
| 101 | `base_05_anon_secuencias_y_rls_automatico.sql` | anon sin tablas (salvo `app-releases`), secuencias sin `setval`, RLS automática | base_04 | Sí (prueba 89; event trigger `rls_automatico_en_public`) | **`CREATE EVENT TRIGGER`** en Supabase hospedado depende de supautils; si se rechaza, se revierte entera |
| 102 | `per_13_crear_proyecto_con_returning.sql` | Políticas de proyectos que permiten INSERT … RETURNING | per_06–per_12 | Sí (prueba 90) | — |
| 103 | `ops_07_danos_del_proyecto.sql` | Daños del proyecto, reparto por equipo, fotos de referencia, bucket `damage-photos` con límites | per_13 | Sí (prueba 91) | **No volver a correr tras ops_09** (recrea `repair_damages_admin_delete`). Revisar lectura del bucket `images` para planner/coordinador |
| 104 | `ops_08_fotos_de_danos.sql` | `remove_damage_photo` y tope de 10 fotos | ops_07 | Sí (prueba 92) | — |
| 105 | `ops_09_proyecto_para_la_app.sql` | Código de proyecto único por la base, reglas de `project_turbines`, columnas para la app | ops_07, ops_08, per_13 | Sí (prueba 93; `photos.quality_rejected`) | **Renumera códigos repetidos de proyectos reales** (revisar el NOTICE). Aborta si el tipo de foto 11 está en uso o si un reparto tiene un aerogenerador de otro parque |
| 106 | `ops_10_danos_en_aerogeneradores_del_proyecto.sql` | Un daño solo en aerogeneradores del proyecto | ops_07, ops_09 | Sí (prueba 94) | — |
| 107 | `app_08_kits_de_herramientas.sql` | Kits A/B/C (`field_tool_kits`) y kit por daño | cal_06, app_07 | Sí (prueba 97) | — |
| 108 | `app_09_zonas_de_un_dano.sql` | `repair_damage_zones` | app_08 | Sí (prueba 98) | Postgres 15 o mayor |
| 109 | `ops_11_aerogeneradores_con_daños_en_el_proyecto.sql` | `project_locked_turbines`; aerogeneradores con daños o capturas siempre en el proyecto; relleno | ops_09, ops_10, app_07–09 | Sí (prueba 95) | Relleno con datos reales (en Docker 0 filas); avisa en NOTICE los de otro parque |
| **D** | **Después de la lista** | | | | |
| 109b | `fn_01_alta_y_baja_de_cuentas.sql` | Funciones de apoyo de las Edge Functions `admin-create-staff-user` y `admin-delete-user` (alta, cierre, reversión y baja; solo `service_role`) | 109 | Sí (prueba 99) | Probado sobre la copia del ensayo ya limpia (29-dic): aplica sin errores. Va antes del 110 y antes de publicar las funciones |
| 110 | SQL puntual (no existe archivo) | `REVOKE EXECUTE` (o `DROP`) de `public.register_staff_with_key(text,text,text,text)` y `public.delete_user_account(uuid)` para `authenticated` | 109 | — (en Docker se quedan: los usa el gateway) | En la nube las altas y bajas van por Edge Functions (sección 3); estas RPC escriben `auth.users` sin GoTrue |
| 111 | SQL puntual | Activar `pg_cron` y `SELECT cron.schedule('avisos-diarios', '0 13 * * *', $$SELECT private.run_daily_alerts()$$);` | 70 | — (Docker no tiene `pg_cron`) | Ver PLAN_PRODUCCION §8 (también el correo de avisos con `pg_net` y Vault) |
| 112 | SQL puntual | `NOTIFY pgrst, 'reload schema';` y repetir la comparación del paso 0.3 contra Docker | todo | — | Primero la base, después el front |
| **E** | **Limpieza final** (decisión del usuario, 29-dic) | | | | |
| 113 | `supabase/proposals/nube_99_limpieza_de_datos.sql` | Deja en la nube solo colaboradores, puestos, materiales, herramientas, daños con todo su detalle (fotos, procesos, consumos) y los proyectos a los que pertenecen, catálogos de daños, parques y máquinas, servicios, componentes, clientes, inspección con drones y la configuración. Borra la bitácora, personal y roles de proyecto, registros de reportes/HSE/tickets/avisos, las 5 cuentas de `auth.users` y las copias de `legacy_archive` | 112 | No aplica (solo nube) | **Borra datos reales** (vuelta atrás: respaldo `nube_pruebas_antes_migracion_20261229.dump`). Una transacción; aborta si hay una tabla sin clasificar o si una tabla conservada pierde filas. Después: `NOTIFY pgrst, 'reload schema';` |

**Total: 109 archivos SQL en orden (dos en su variante de nube) + 4 pasos previos de la nube + 3 pasos puntuales + la
limpieza final.** No se ha corrido ninguno en la nube; la cadena completa pasó sin fallas en el ensayo local del 29-dic
(`docs/ENSAYO_MIGRACION_NUBE.md`, «Segunda corrida» y «Limpieza final»).

---

## 3. Lo que NO se aplica en la nube

### 3.1 Ya está en la nube (es el punto de partida)

| Archivos | Por qué no |
|---|---|
| `supabase/migrations/*.sql` (27, de `20261019150000_esquema` a `20261130120000_management_roles_no_deactivation`) | Ya aplicadas en pruebas (`rbac_04` midió en pruebas `update_user_role` y el guard idénticos a `20261127181000` y `20261125220000`, y producción se niveló con pruebas incluyendo `20261130120000`). Confirmar con `SELECT version, name FROM supabase_migrations.schema_migrations` (4.1). Volver a correr `20261019150000_esquema.sql` devolvería `GRANT ALL … TO authenticated` (lo que quita base_04) |
| `supabase/proposals/prod_01_role_enum.sql` … `prod_05_existing_tables_and_functions.sql`, `prod_06_load_salvacon_data.sh` | Llevaron pruebas → producción el 2-dic: su fuente es la nube de pruebas |
| `supabase/proposals/rbac_04_management_roles_no_deactivation.sql` | Es la migración `20261130120000` |
| `docker/local-db/cloud_replica/*.sql`, `docker/local-db/prod_baseline/10_prod_layer.sql` | Reconstrucciones de la nube para Docker |
| `docker/local-db/normalizacion/00_paridad_f5.sql`, `01_cargar_supabase_test.mjs` | Paso 0: igualaron Docker con la nube y copiaron sus datos |

### 3.2 Solo Docker (nunca en la nube)

| Archivos | Por qué | Equivalente en la nube |
|---|---|---|
| `docker/local-db/api/01_api_roles_and_user.sql` | Crea el rol `authenticator` con contraseña `postgres` y la cuenta `dev.local@vindgroup.test` en `auth.users` | Supabase ya trae `authenticator`; las cuentas las crea Auth |
| `docker/local-db/api/02_storage_local.sql` (`storage_local_put`, `storage_local_can_read`, `storage_local_delete`, índice `objects_bucket_name_local_key`) | Storage local del gateway | Supabase Storage (la RLS de `storage.objects` que crean las propuestas es la misma) |
| `docker/local-db/api/gateway.mjs`, `apply_api.sh`, `storage-smoke.sh` | Gateway local (Auth, `/functions/v1`, `/storage/v1`) | Auth, Edge Functions y Storage de Supabase |
| `supabase/proposals/staff_03_register_staff_member_docker.sql` | Alta con contraseña insertando en `auth.users` (bcrypt). rol_04 la borra de todos modos | Edge Function **`admin-create-staff-user`** (no existe en el repo: hay que escribirla). Llama `auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { role_key }, user_metadata: { full_name } })` y valida a quien llama con las reglas de `register_staff_with_key`; `handle_new_user` crea la fila de `staff_members` |
| RPC `register_staff_with_key` y `delete_user_account` (las crean roles_02/03, per_05, rol_01/03/04 y staff_04) | Detrás de `/functions/v1/admin-create-staff-user` y `/functions/v1/admin-delete-user` del gateway | `admin-create-staff-user` y **`admin-delete-user`** (tampoco existe: `admin_delete_user_precheck` con el JWT de quien elimina y luego `auth.admin.deleteUser`). En la nube se revocan (paso 110) |
| `docker/local-db/bootstrap/00_supabase_stub.sql` | Stub mínimo de `auth` y roles para un Postgres vacío | Supabase real |
| `docker/local-db/entrega/roles.sql`, `entrega/restaurar.sh`, `backups/*.dump` | Restaurar Docker. Los `.dump` traen datos de negocio y ficticios | — |
| `docker/local-db/seed_ficticio_base_limpia.sql`, `seed_ficticio_portal.sql`, `seed_ficticio_etapa1b.sql`, `seed_ficticio_etapa2.sql`, `seed_ficticio_etapa3_revision.sql`, `seed_ficticio_etapa3_informe.sql` | Datos y cuentas ficticias (`<rol>@vindgroup.test`, PE-0001-26…, ids `3a000000-…`/`3b000000-…`) | — |
| `docker/local-db/dev_seed.sql`, `data_synthetic_prod_scale.sql`, `data_existing_farms.sql` | Seeds del ensayo de noviembre (insertan en `auth.users`) | — |
| `docker/local-db/tests/*.sql` | Usan cuentas y datos ficticios (insertan en `auth.users` dentro de su transacción); la 16 escribe | Se corren en el clon del paso 0.3 solo las que no dependen del seed, o se adaptan |
| `docker/local-db/normalizacion/99_revertir_todo.sql` | Reversa de la normalización | Solo si hay que deshacer en el clon |
| `docker/local-db/apply.sh`, `apply_cloud_replica.sh`, `apply_normalizacion.sh`, `clone_to_norm.sh`, `rehearsal.sh`, `rbac_rehearsal.sh`, `modelo/*.mjs` | Scripts y generadores locales (`apply_normalizacion.sh` solo acepta contenedores locales) | `psql` archivo por archivo (sección 1) |
| Limpieza de datos de Docker del 21 y 22-dic (respaldos de `legacy_archive` vaciados, cuentas reales borradas, inspecciones quitadas) | Fue sobre los datos de Docker, no es estructura | — |
| Migraciones borradas `20261215100000_repair_material_consumptions`, `20261217100000/101000/102000` (hse) y la propuesta `ops_06_dano_con_equipo` (revertida el 28-dic) | Sustituidas por app_02 y hse_06; ops_06 se quitó (en Docker `repair_damages.team_id` es nulable) | — |

### 3.3 Propuestas fuera de este plan (decisión aparte)

| Archivo | Por qué |
|---|---|
| `supabase/proposals/rls_01_policies.sql`, `rls_02_enable.sql` | Modelo viejo (`public.is_admin()` con rol `admin`); no aplicadas en Docker (no existe `public.is_admin`); las sustituyen las funciones `private.*` y las propuestas `per_*` |
| `supabase/proposals/06_private_buckets.sql` | Pone privado el bucket `images` de la nube; no aplicada (Docker no tiene ese bucket). Pide confirmar que la app Android y el pipeline de IA no leen URLs públicas |
| `supabase/proposals/backfill_stitched_y_fecha.sql` | Relleno de datos de la plataforma vieja desde el bucket `images`; no aplicado |
| `supabase/proposals/parks_catalog_load.sql` | Carga de catálogo de parques; no aplicado en pruebas |
| `supabase/proposals/RESUMEN_nivelacion_produccion.md`, `job_title_equivalences.md` | Documentos |

### 3.4 Lo que la nube necesita además (no es SQL de este repo)

- **Edge Functions:** escribir y desplegar `admin-create-staff-user` y `admin-delete-user`; desplegar `send-notification-emails`
  (secretos SMTP en el panel) y volver a probar `notify-inspection-complete` (cambió con rol_04) y `admin-change-user-email`.
- **Storage:** los buckets privados se crean por SQL en `storage.buckets` dentro de las propuestas (`field-photos`,
  `signatures`, `hr-documents`, `certificates`, `service-reports`, `sgi-documents`, `kpi-reports`, `nc-evidence`,
  `equipment-checks`, `odoo-requisitions`, `vehicle-files`, `damage-photos`). Después, poner en el panel los límites de tamaño
  y tipos de `field-photos` y `signatures` (base_02 lo dejó para la nube), confirmar los de `damage-photos` (15 MB, imágenes),
  y el CORS para el dominio del portal (el PDF baja fotos con URL firmada).
- **PostgREST:** `max_rows` (las listas paginan de a 1000).
- **Front:** la rama del portal apuntando a la nube; nunca un `.env` de la nube en el repo.

---

## 4. Preguntas y riesgos que hay que decidir antes de aplicar

**4.1 Permiso y ventana.** ENTREGA §7 dice que `tddtfhmkjlpbcqtahcgf` no se toca. Hace falta el sí explícito del usuario,
quién aplica y cuándo. Confirmar también qué usa hoy esa nube: si el portal de `main`, la app de campo o el pipeline de IA
la leen o escriben, se rompen con staff_01 (personal fuera de `user_profiles`), rh_01–rh_05 (columnas de colaboradores),
hse_04 (`wind_farms.state`), veh_02 y rol_04 (`role`/`sub_role`). El front de esta rama y las Edge Functions de 3.4 tienen
que salir a la vez.

Consultas previas (solo lectura, en la nube):
- `SELECT version();` (rh_12 y app_09 piden Postgres 15 o mayor; base_04 trata MAINTAIN solo si existe, PG 17).
- `SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY 1;` (que estén las 27 del repo y las de la nube
  que replica `cloud_replica/`: `salvacon_modules_schema`, `f1_…`, `f2_…`, `f3_…`, `f5_salvacon_reparaciones_esquema`).

**4.2 Tablas que ya existan en la nube con nombres del modelo nuevo.** Casi todas las propuestas usan `CREATE TABLE` sin
`IF NOT EXISTS`. Antes, listar en la nube cuáles de las 199 tablas y 27 vistas de `public` de Docker ya existen (en especial
`staff_members`, `tickets`, `notifications`, `daily_reports`, `photos`, `process_runs`, `repair_material_consumptions`,
`hse_*`, `tools`, `tool_kits`, `repair_damage_tools`). Si el equipo de la app corrió en la nube sus scripts (app_02, app_06,
hse de `feat/hse-base`, app_07–09), hay que adaptar el orden. cal_06 borra `tool_kits` si existe.

**4.3 Decisiones que borran datos reales.** En Docker se tomaron sobre la copia del 8-dic; en la nube borran lo de verdad:
per_02 (144 colaboradores inactivos con 1,098 asignaciones, 24 puestos, VISUS de 25 proyectos; 715 proyectos sin supervisor),
rh_13 (40 colaboradores activos sin puesto; 144 proyectos pierden responsable), alm_05 (40 materiales y 10,217 consumos),
rh_05 (28 columnas de datos personales; solo vuelven los CURP/RFC/NSS válidos y no repetidos), app_03 (catálogo de daños),
ops_09 (renumera códigos de proyecto repetidos). ¿Se reconfirman tal cual para la nube? Sus ASSERT tienen los conteos del
16/17-dic (144, 24, 25, 40, 73, 18,736, 71, 1,056, 844, 625, 25, 40, 49): si la nube cambió, abortan y hay que volver a medir.
`legacy_archive.*_pre_*` guarda lo borrado, pero la vuelta atrás real es el respaldo del paso 0.1.

**4.4 Cuentas reales.** Tras rol_03/rol_04, cada cuenta de la nube recibe un rol fino por omisión (dev → `ti_dev`, técnico →
`repairer`, gerencia/RH → `hr_admin`, gerencia/calidad → `quality`, gerencia/administrativo → `supervisor`; `ti_lead` solo para
`enrique.hernandez@bo.vindgroup.com.mx`, que está fijo en varias funciones). ¿Qué rol fino lleva cada persona real? Además:
coordinador y planner de palas necesitan fila en `staff_members` (FKs del informe); los clientes que firman, `company_contacts.user_id`;
los técnicos, `collaborators.user_id` y `project_technicians.team_id`. Docker tenía todo esto con cuentas ficticias: no se copia.

**4.5 Storage.**
- El bucket `certificates` ya existe en la nube (en producción es público y es de la plataforma vieja). rh_09 lo reutiliza
  con `ON CONFLICT DO NOTHING`: las constancias de RH quedarían en un bucket público. **Decidido el 29-dic:** se cierra como
  en Docker con el paso 0a (`nube_00_storage_buckets_del_plan.sql`: privado y fuera de `storage_staff_all`). En pruebas el
  bucket no tenía archivos el 29-dic.
- Si la nube tiene una política amplia en `storage.objects` (en producción hay «permitir acceso S3 … SELECT true»), los
  buckets privados nuevos quedarían legibles. Revisar `SELECT policyname, cmd, roles, qual FROM pg_policies WHERE schemaname = 'storage';`.
- Las propuestas crean unas 30 políticas en `storage.objects` (Docker tiene 34; 4 son de `wtgmFile`, que ya están en la
  nube), varias sin `DROP POLICY IF EXISTS`: un nombre repetido aborta la
  propuesta. Comprobar que el rol `postgres` puede crear políticas en `storage.objects` en ese proyecto (si no, crearlas desde
  Storage → Policies con la misma condición, como ya prevé ENTREGA para cal_07).
- Planner y coordinador de palas deben poder leer `images` para importar fotos de capturas (ops_07).

**4.6 Privilegios de Supabase hospedado.**
- base_05 crea un event trigger: si `CREATE EVENT TRIGGER` se rechaza, decidir si se aplica sin la RLS automática (quitando
  a conciencia su paso 5 y sus seguros). Mirar antes `SELECT evtname, evtfoid::regproc FROM pg_event_trigger;`.
- base_04 aborta si alguna relación de `public` es de `supabase_admin`:
  `SELECT pg_get_userbyid(relowner), relkind, count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace GROUP BY 1, 2;`.
- `pg_cron` (avi_01) y `pg_net` + Vault (correo de avisos) hay que activarlos.

**4.7 Datos que hacen abortar.** ops_09: tipo de foto 11 en uso (`SELECT count(*) FROM repair_photos WHERE photo_type_id = 11;`
y lo mismo en `photos` y `repair_damage_photos`) o repartos con aerogeneradores de otro parque. cal_07: las cinco consultas de
ENTREGA §5 (versiones sin foto fija, CHECK de firma, folios, números de reparación repetidos, finalizados sin número). staff_01:
perfiles `admin`/`service_ai` y el `staff_list` de «DEMO» y «OAXACA 4».

**4.8 Diferencias que quedarán aunque todo salga bien.** La nube conserva lo que Docker no tiene: buckets `images`, `lps`,
`app-releases`, `pc_releases` y sus políticas; los disparadores de auditoría en `captures` y `findings` (PLAN_PRODUCCION:
decisión de quitarlos, pendiente en pruebas); un posible event trigger `ensure_rls` del panel; y cualquier diferencia entre
la capa real de la nube y su reconstrucción `prod_baseline`/`cloud_replica` en objetos que ninguna propuesta toca. ¿Se igualan
(quitar los disparadores de `captures`/`findings`) o se aceptan? Lo dirá la comparación del paso 0.3.

**4.9 Pendientes ya anotados en ENTREGA que conviene cerrar antes.** `repair_damages_admin_update` sigue dejando a Calidad y TI
cambiar campos de un daño sin las funciones (¿se conserva?); `repair_damages`, `daily_reports` y `service_reports` tienen el mismo
patrón que arregló per_13 (latente).

**4.10 Cómo ensayar.** ¿Rama de Supabase (cuesta) o un `pg_dump` de la nube restaurado en Docker con la imagen
`supabase/postgres` (trae `auth` y `storage` reales)? La copia de la nube trae datos personales: tratarla como la de entrega
(solo dentro de la empresa, fuera de git).
