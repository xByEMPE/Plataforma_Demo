# Ensayo de la migración a Supabase de pruebas (29-dic-2026)

Ensayo **solo local** del plan `docs/MIGRACION_NUBE_PRUEBAS.md` sobre una copia de la nube de pruebas. No se tocó la nube,
ni `avances-norm-db` (solo lecturas, en transacción de solo lectura), ni `avances-local-db`. Ningún archivo del repo se
editó: donde hizo falta seguir, se corrió una **copia de ensayo** del archivo (sección 7).

> **Estado final (mismo día):** con las decisiones del usuario se agregaron 4 pasos previos de nube y 2 variantes de
> verificación, y la **segunda corrida pasó completa con 0 fallas** (sección 10). La **limpieza final** de datos también se
> ensayó (sección 11). Las secciones 1 a 9 describen la primera corrida.

## 1. Resumen

- **Llegó hasta el final:** los 109 archivos en orden y los pasos puntuales 110 y 112. El 111 (`pg_cron`) no se puede en la
  imagen `postgres:17`.
- **6 fallas**, todas reales (también pasarían en la nube), ninguna por el entorno de ensayo:
  1. `80_verificar.sql` (paso 14): 6 conteos fijos de la plataforma vieja de inspección no cuadran. Solo lectura.
  2. `base_02` (paso 31): ASSERT «deben pasar las 8 ligas»; en la nube hay 0.
  3. `per_09` (paso 65): la nube tiene la política vieja `wtgm_admin_all` (con `is_admin`) que Docker no tiene.
  4. `rol_04` (paso 68): `ALTER POLICY` sobre 4 políticas `wtgmFile admin *` de `storage.objects` que la nube de pruebas no tiene.
  5. `per_10` (paso 87): su seguro exige la política `collaborators_select`, que la nube no tiene.
  6. `per_12` (paso 92): su verificación previa compara 5 políticas con la foto de Docker y en la nube están escritas de otra forma.
- **Causa común de 3 a 6:** Docker se reconstruyó con la capa de **producción** (`prod_baseline/10_prod_layer.sql`), y la
  nube de pruebas no es igual a esa capa en la plataforma vieja (proyectos de inspección, `wtgmFile`, `collaborators`).
- **Riesgo de seguridad a decidir antes de aplicar (F7):** en la nube de pruebas el bucket `certificates` es **público** y la
  política `storage_staff_all` deja a **todo el personal** leer, subir y borrar en él. rh_09 guarda ahí las constancias de RH.
- Todos los ASSERT de conteos de las propuestas que borran datos (per_02, rh_13, alm_05, app_03, alm_03, ops_03, ops_04)
  **cuadraron** con la nube: los datos de negocio no han cambiado desde la copia de Docker.
- Resultado final: **199 tablas y 27 vistas en `public`, igual que Docker**; privilegios de tablas para anon, authenticated
  y service_role idénticos; las diferencias que quedan están en la sección 6.

## 2. Entorno del ensayo

| Qué | Cómo |
|---|---|
| Contenedor | `avances-ensayo-db`, imagen `postgres:17` (17.12), `127.0.0.1:54360`, contraseña `postgres`. Sigue encendido |
| Respaldo de origen | `docker/local-db/backups/nube_pruebas_antes_migracion_20261229.dump` (pg_dump de la nube, PG 17.11), copiado a `/tmp/nube.dump` dentro del contenedor |
| Roles | Se crearon antes de restaurar, sin login: `anon`, `authenticated`, `service_role` (BYPASSRLS), como el stub, más los dueños que nombra el respaldo: `supabase_admin` (superusuario), `supabase_auth_admin`, `supabase_storage_admin`, `supabase_realtime_admin`, `dashboard_user`, `supabase_functions_admin`, `pgbouncer`, `authenticator`, `supabase_replication_admin`, `supabase_read_only_user` |
| Qué se restauró | Con `pg_restore -l` / `-L`: esquemas `auth`, `storage`, `public`, `private`, `legacy`, `supabase_migrations`, `extensions` (estructura completa: tablas, funciones, tipos, disparadores, políticas, permisos, privilegios por omisión), los 6 event triggers de Supabase, y las extensiones `pgcrypto`, `uuid-ossp`, `pg_stat_statements`. **Datos:** todo `public` (40 tablas), `private` (3), `legacy` (1), `supabase_migrations`, y de `auth` solo `users` e `identities`; de `storage` solo `buckets` y `objects` (filas, no archivos). **0 errores** de restauración |
| Qué no se restauró | `realtime`, `vault` (extensión `supabase_vault` no existe en la imagen), `graphql`, `pgbouncer`, publicaciones, y los datos de `auth` que no son cuentas (sesiones, tokens, bitácora) |
| Stub | Después se corrió `docker/local-db/bootstrap/00_supabase_stub.sql` tal cual: como las tablas reales de `auth` y `storage` ya existían, solo agregó los `GRANT`, reescribió `auth.uid()`/`auth.role()`/`auth.jwt()` (misma lógica que Supabase) y el índice `users_email_key`. Se usaron las tablas reales y no las del stub porque son más fieles a la nube (p. ej. `storage.buckets` con `file_size_limit` y sus disparadores) |
| Foto base | `/tmp/ensayo_base.dump` dentro del contenedor = estado tras restaurar + stub, para repetir el ensayo |
| Cómo se corrió cada archivo | `docker exec -i avances-ensayo-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "set statement_timeout = 0" -f - < archivo.sql`, en el orden de la sección 2 del plan (normalización: 10, 20, 21, 30, 35, 40, 41, 42, 50, 60, 80, 81, como el README). Antes y después de cada paso se contaron las filas de todas las tablas de `public`, `private`, `legacy`, `legacy_archive`, `auth` y `storage` |
| Datos de partida | 823 proyectos (`projects_backoffice`), 1,208 daños, 46,907 fotos de reparación, 4,988 corridas, 19,340 consumos, 259 colaboradores, 5 cuentas en `auth.users`, 6 buckets y 866 filas en `storage.objects` |

Duración: unos 60 s en total; el paso más largo, `hse_06` (9 s). En la nube será más lento (red y disco).

## 3. Resultado por paso

OK = pasó sin novedad. AVISO = pasó, pero cambia datos reales o hay algo que revisar. FALLA = abortó (la transacción se
revirtió entera y no dejó nada a medias).

| Paso | Archivo | Resultado | Nota |
|---|---|---|---|
| 1 | `staff_01_split_staff_members.sql` | AVISO | Pasa. Mueve 3 cuentas de personal de `user_profiles` a `staff_members` (`user_profiles` 5 → 2). Sin perfiles `admin`/`service_ai`. |
| 2 | `staff_02_fix_single_identity.sql` | OK |  |
| 3 | `staff_04_delete_user_account.sql` | OK |  |
| 4 | `10_legacy_archive.sql` | OK | Copia 74,150 filas a `legacy_archive`. |
| 5 | `20_catalogos.sql` | OK |  |
| 6 | `21_seed_catalogos.sql` | OK | Catálogos; `companies` 40 → 43 (3 empresas del grupo), `repair_damage_types` 27 → 36. |
| 7 | `30_tablas_nuevas.sql` | OK |  |
| 8 | `35_funciones_migracion.sql` | OK |  |
| 9 | `40_backfill_reparaciones.sql` | AVISO | Escribe datos reales: `repair_material_usage` 19,340 → 18,736 (fusiona 604 telas, igual que en Docker). 5 s. |
| 10 | `41_backfill_activos_rrhh.sql` | OK | Rellena RRHH (396 correos, 245 teléfonos, 145 contactos de emergencia…). |
| 11 | `42_backfill_proyectos_app.sql` | AVISO | Borra el proyecto vacío «prueba» de la plataforma vieja (`projects` 2 → 1, decisión D3; copia en `legacy_archive`) y su prefijo de storage (`private.storage_prefixes` 2 → 1). |
| 12 | `50_sync_triggers.sql` | OK |  |
| 13 | `60_funciones.sql` | OK |  |
| 14 | `80_verificar.sql` | FALLA | 6 chequeos en FALLA (área «proyectos»): esperaba los datos de Docker de la plataforma vieja. Solo lectura: no cambia nada. Ver F1. Se siguió. |
| 15 | `81_prueba_sync.sql` | OK | Las 21 estructuras dan IGUAL (disparadores = relleno). |
| 16 | `tickets_01_tickets_y_comentarios.sql` | OK |  |
| 17 | `rh_01_simplificar_colaboradores.sql` | OK | Ninguna de las 10 columnas tenía datos fuera de sus tablas hijas. |
| 18 | `notifications_01_notificaciones.sql` | OK |  |
| 19 | `roles_01_puesto_rol.sql` | OK |  |
| 20 | `roles_02_role_key.sql` | OK |  |
| 21 | `roles_03_alta_rh_y_dev.sql` | OK |  |
| 22 | `rh_02_quitar_is_technician.sql` | OK |  |
| 23 | `rh_03_quitar_employee_number.sql` | OK |  |
| 24 | `rh_04_quitar_shift_type.sql` | OK |  |
| 25 | `soporte_01_portal_de_soporte.sql` | OK |  |
| 26 | `soporte_02_asignar_solo_master.sql` | OK |  |
| 27 | `soporte_03_visibilidad_de_tickets.sql` | OK |  |
| 28 | `rh_05_limpiar_columnas_legadas_colaboradores.sql` | AVISO | Borra 28 columnas de datos personales y 13 tablas (6 hijas con 1,157 filas y 7 catálogos). Respaldo en `legacy_archive` (+1,491 filas). |
| 29 | `rh_06_roles_tecnicos.sql` | OK |  |
| 30 | `base_01_roles_permisos_archivos.sql` | OK |  |
| 31 | `base_02_liga_colaborador_y_buckets.sql` | FALLA | ASSERT «deben pasar las 8 ligas»: en la nube hay 0. Ver F2. Seguido con copia de ensayo. |
| 32 | `app_01_tablas_existentes_y_configuracion.sql` | OK |  |
| 33 | `app_02_tablas_que_escribe_la_app.sql` | OK |  |
| 34 | `rh_07_expediente.sql` | OK |  |
| 35 | `rh_08_alta_requisicion.sql` | OK |  |
| 36 | `base_03_roles_nuevos.sql` | OK |  |
| 37 | `rh_09_capacitaciones.sql` | AVISO | Pasa, pero el bucket `certificates` de la nube de pruebas es **público** y queda así (ver F7). |
| 38 | `rh_10_vacaciones.sql` | OK |  |
| 39 | `rh_11_equipo_y_uniforme.sql` | OK |  |
| 40 | `cal_01_informes.sql` | OK |  |
| 41 | `cal_02_sgi.sql` | OK |  |
| 42 | `cal_03_indicadores.sql` | OK |  |
| 43 | `cal_04_no_conformidades.sql` | OK |  |
| 44 | `hse_01_accesos.sql` | OK |  |
| 45 | `hse_02_calendario_sst.sql` | OK |  |
| 46 | `hse_03_equipo_e_incidentes.sql` | OK |  |
| 47 | `alm_01_catalogo_entradas_y_ajustes.sql` | OK |  |
| 48 | `alm_02_movimientos_a_equipos.sql` | OK |  |
| 49 | `veh_01_vehiculos.sql` | OK |  |
| 50 | `ops_01_semanal_tablero_y_activacion.sql` | OK |  |
| 51 | `ops_02_planificacion.sql` | OK |  |
| 52 | `veh_02_quitar_columnas_de_texto.sql` | OK |  |
| 53 | `hse_04_quitar_estado_texto_de_parques.sql` | OK |  |
| 54 | `rol_01_quitar_role_key_y_modulos.sql` | OK |  |
| 55 | `per_01_permisos_validados.sql` | OK |  |
| 56 | `per_02_borrar_puestos_e_inactivos.sql` | AVISO | Borra datos reales; sus ASSERT (144, 24, 25) cuadran con la nube: `collaborators` 259 → 115, `project_technicians` 2,388 → 1,290, `job_positions` 61 → 37. |
| 57 | `per_03_mis_permisos.sql` | OK |  |
| 58 | `per_04_registros_por_permiso.sql` | OK |  |
| 59 | `per_05_usuarios_por_permiso.sql` | OK |  |
| 60 | `per_06_proyectos_por_permiso.sql` | OK |  |
| 61 | `per_07_lecturas_proyectos_y_reparaciones.sql` | OK |  |
| 62 | `per_08_lecturas_resto_y_cuentas.sql` | OK |  |
| 63 | `alm_03_catalogo_de_almacen.sql` | OK | ASSERT 71 y 31 cuadran. `materials` 73 → 144 (agrega los 71 del Excel). |
| 64 | `app_03_catalogo_de_danos.sql` | OK | ASSERT de 1,056 daños con tipo cuadra. `repair_damage_types` 36 → 55. |
| 65 | `per_09_plataforma_de_dron.sql` | FALLA | «quedó una política con is_admin»: `wtgmFile.wtgm_admin_all` existe en la nube y no en Docker. Ver F3. Seguido con copia de ensayo. |
| 66 | `rol_02_is_dev_a_permisos.sql` | OK |  |
| 67 | `rol_03_cuentas_por_rol_fino.sql` | OK |  |
| 68 | `rol_04_contraer_rol_grueso.sql` | FALLA | `ALTER POLICY "wtgmFile admin select" ON storage.objects`: esas 4 políticas no existen en la nube de pruebas. Ver F4. Seguido con copia de ensayo. |
| 69 | `hse_05_zonas_norte_y_sin_hospital.sql` | OK |  |
| 70 | `avi_01_avisos_de_vencimiento_y_purga.sql` | OK |  |
| 71 | `alm_04_parejas_y_grupo_herramientas.sql` | OK |  |
| 72 | `app_04_avance_diario_de_danos.sql` | OK |  |
| 73 | `kpi_01_columnas_para_indicadores.sql` | OK |  |
| 74 | `hrs_01_ajustes_de_horas.sql` | OK |  |
| 75 | `hse_06_registros_hse_de_la_app.sql` | OK |  |
| 76 | `rh_12_constancias_sin_matriz.sql` | OK |  |
| 77 | `kpi_02_funciones_calidad.sql` | OK |  |
| 78 | `app_05_rol_del_dia_y_campos_de_proceso.sql` | OK |  |
| 79 | `kpi_03_funciones_hse.sql` | OK |  |
| 80 | `kpi_04_checklists_y_evidencias.sql` | OK |  |
| 81 | `kpi_05_cierre_mensual.sql` | OK |  |
| 82 | `avi_02_aviso_constancias_7_dias.sql` | OK |  |
| 83 | `hse_07_articulos_hse_en_el_inventario.sql` | OK |  |
| 84 | `rh_13_borrar_colaboradores_sin_puesto.sql` | AVISO | Borra datos reales; ASSERT 40 cuadra: `collaborators` 115 → 75, `project_technicians` 1,290 → 1,162. |
| 85 | `alm_05_materiales_solo_catalogo.sql` | AVISO | Borra datos reales; ASSERT 73 / 18,736 / 71 cuadran: `repair_material_usage` 18,736 → 8,433 (10,217 borrados + 86 juntados), `materials` 144 → 71. 6 s. |
| 86 | `ops_03_metodo_de_acceso_catalogo.sql` | OK | ASSERT 40 y 49 cuadran; actualiza 51 filas. |
| 87 | `per_10_menus_por_rol.sql` | FALLA | Seguro «collaborators ya no se lee solo con is_staff»: la nube no tiene la política `collaborators_select`. Ver F5. Seguido con copia de ensayo. |
| 88 | `ops_04_acceso_y_marca_segun_modelo.sql` | OK | ASSERT 844 / 625 / 25 cuadran; actualiza 844 daños. |
| 89 | `per_11_cliente_columnas_permitidas.sql` | OK | Verificación previa en verde (13 políticas como en la foto). |
| 90 | `ops_05_aprobacion_comercial.sql` | OK |  |
| 91 | `hse_08_pendientes_del_mes.sql` | OK |  |
| 92 | `per_12_cliente_inspecciones_viejas.sql` | FALLA | Verificación previa: las 5 políticas SELECT de la plataforma vieja tienen otra forma en la nube. Ver F6. Seguido con copia de ensayo. |
| 93 | `alm_06_vista_consumo_de_campo.sql` | OK |  |
| 94 | `alm_07_aviso_sobreconsumo_por_sentencia.sql` | OK |  |
| 95 | `cal_05_revision_de_procesos.sql` | OK |  |
| 96 | `cal_06_catalogo_de_herramientas.sql` | OK |  |
| 97 | `app_06_paso_del_consumo.sql` | OK |  |
| 98 | `cal_07_informe_pro002.sql` | OK |  |
| 99 | `app_07_herramientas_usadas.sql` | OK |  |
| 100 | `base_04_sin_truncate_para_usuarios.sql` | OK | Ninguna relación de `public` es de `supabase_admin` (en el respaldo todas son de `postgres`). |
| 101 | `base_05_anon_secuencias_y_rls_automatico.sql` | AVISO | Pasa, pero aquí `postgres` es superusuario: en la nube `CREATE EVENT TRIGGER` puede rechazarse (no se pudo probar). |
| 102 | `per_13_crear_proyecto_con_returning.sql` | OK |  |
| 103 | `ops_07_danos_del_proyecto.sql` | OK | Con la tabla real de `storage.buckets`, el bucket `damage-photos` sí quedó con 15 MB e imágenes (en Docker se omite). |
| 104 | `ops_08_fotos_de_danos.sql` | OK |  |
| 105 | `ops_09_proyecto_para_la_app.sql` | AVISO | Renumera **98** códigos de proyecto repetidos de proyectos reales (`projects_backoffice`). El tipo de foto 11 ya no existía. 0 aerogeneradores agregados. |
| 106 | `ops_10_danos_en_aerogeneradores_del_proyecto.sql` | OK |  |
| 107 | `app_08_kits_de_herramientas.sql` | OK |  |
| 108 | `app_09_zonas_de_un_dano.sql` | OK |  |
| 109 | `ops_11_aerogeneradores_con_daños_en_el_proyecto.sql` | AVISO | 0 aerogeneradores agregados; 73 avisos de daños/capturas en un aerogenerador de otro parque (25 proyectos): no se agregan. |
| 110 | SQL puntual: `REVOKE EXECUTE` de `register_staff_with_key(text,text,text,text)` y `delete_user_account(uuid)` | OK | Se quitó a `authenticated`, `anon` y PUBLIC. Queda `service_role` (decidir si también se le quita) |
| 111 | SQL puntual: `pg_cron` | NO SE PUDO | La imagen `postgres:17` no trae `pg_cron` (solo del entorno). En la nube: activar la extensión y programar `private.run_daily_alerts()` |
| 112 | `NOTIFY pgrst, 'reload schema'` y comparación con Docker | OK | Comparación en la sección 5 |

## 4. Fallas: causa y arreglo propuesto

Ningún archivo del repo se cambió. Lo que sigue es la propuesta para decidir antes de la corrida real.

| # | Paso · archivo | Qué pasó | Causa | Arreglo propuesto |
|---|---|---|---|---|
| F1 | 14 · `normalizacion/80_verificar.sql` | `ERROR: 80_verificar: 6 chequeo(s) en FALLA`. Área «proyectos»: miembros de proyecto 35 esperados / 4 obtenidos; alias de sección 16 / 0; imágenes stitched 4,180 / 12; turbinas con lat/lon 375 / 0; módulos de usuario 90 / 25; campos de wtgm 9 / 0 | Los esperados son los datos de la plataforma vieja de inspección que tenía Docker; en la nube de pruebas esa plataforma casi no tiene datos (`projects` 2, `turbines` 1, `user_profiles` 5, `wtgmFile` 0). Todos los conteos de reparaciones y RRHH sí cuadran, y `81_prueba_sync` da IGUAL en las 21 estructuras | En `80_verificar.sql` (líneas 101–106) poner los valores de la nube (4, 0, 12, 0, 25, 0) o dejar esas 6 filas como informativas (sin esperado). Corregir la nota del paso 14 en el plan («si no, parar»). Es solo lectura: no deja nada a medias |
| F2 | 31 · `base_02_liga_colaborador_y_buckets.sql` | `ASSERT … = 8, 'V1 deben pasar las 8 ligas de base_01'` | Conteo fijo de Docker. En la nube, tras staff_01 hay 3 cuentas de personal y base_01 no ligó ninguna a un colaborador por correo: hay 0 ligas | Línea 97: comparar con las ligas que había antes del `UPDATE` (guardar `count(*) FROM staff_members WHERE collaborator_id IS NOT NULL` en una tabla temporal antes del paso 2 y exigir el mismo número). Ojo: con 0 ligas, ningún técnico de la nube queda ligado a su colaborador (`collaborators.user_id`); hay que hacerlo a mano (plan 4.4) |
| F3 | 65 · `per_09_plataforma_de_dron.sql` | `per_09: quedó una política con is_admin` | La nube tiene en `public."wtgmFile"` la política `wtgm_admin_all` (`USING private.is_admin()`), que Docker nunca tuvo. per_09 solo reescribe las 10 que conoce | En la sección 2 de per_09 agregar `DROP POLICY IF EXISTS "wtgm_admin_all" ON public."wtgmFile";` (la escritura ya la cubre `"wtgmFile admin all"`, que rol_04 pasa a `inspections:write`) |
| F4 | 68 · `rol_04_contraer_rol_grueso.sql` | `policy "wtgmFile admin select" for table "objects" does not exist` | Las 4 políticas `wtgmFile admin select/insert/update/delete` de `storage.objects` vienen de producción (`prod_baseline`); la nube de pruebas no las tiene. Ahí el bucket `wtgmFile` lo cubre `storage_staff_all` (todo el personal) | Líneas 205–213: o envolver cada `ALTER POLICY` en un `IF EXISTS (SELECT 1 FROM pg_policies …)`, o cambiarlas por `DROP POLICY IF EXISTS` + `CREATE POLICY` con la misma condición (así la nube queda como Docker). Si se quiere la regla de Docker (solo `inspections:write`), quitar además `'wtgmFile'` de `storage_staff_all` |
| F5 | 87 · `per_10_menus_por_rol.sql` | `per_10: collaborators ya no se lee solo con is_staff` | El seguro lee `pg_policies.qual` de `collaborators_select`; en la nube esa política no existe: hoy `collaborators` solo lo lee RH (`collaborators_admin_write`, FOR ALL con `can_access_registry('rh')`) | Decidir. Si el personal debe leer colaboradores como en Docker (tras rh_05 la tabla solo tiene datos laborales y el portal embebe nombres de supervisor/planner/coordinador), agregar antes del seguro de per_10 (o como paso previo en la nube) `DROP POLICY IF EXISTS collaborators_select ON public.collaborators; CREATE POLICY collaborators_select ON public.collaborators FOR SELECT TO authenticated USING (private.is_staff());`. Si no, cambiar el seguro para que acepte que no exista |
| F6 | 92 · `per_12_cliente_inspecciones_viejas.sql` | `per_12 (verificación previa): la política projects.projects_select cambió desde la foto del 2026-12-22` (y lo mismo en `turbines`, `blades`, `captures`, `findings`) | La foto es de Docker (forma de `prod_baseline`: `id IN (SELECT private.readable_project_ids())`). En la nube están como `private.can_read_project(…)`. Hacen lo mismo (ambas funciones las reescribe per_09); el conteo de políticas permisivas (1 por tabla) sí cuadra | En la verificación previa aceptar también la forma de la nube para las 5 (p. ej. `private.can_read_project(id) OR (created_by = auth.uid())`, `private.can_read_project(project_id)`, `private.can_read_project(private.project_id_of_turbine(turbine_id))`, `…project_id_of_blade(blade_id)`, `…project_id_of_capture(capture_id)`), o un paso previo en la nube que reescriba esas 5 a la forma de Docker. per_12 las sustituye de todos modos |

### F7 · Riesgo de seguridad que no aborta (decidir antes de aplicar)

- El bucket **`certificates` es público** en la nube de pruebas (`public = true`), y la política de la nube
  **`storage_staff_all`** da `ALL` a cualquier personal (`private.is_staff()`) sobre `images`, `certificates`, `lps`,
  `pc-releases`, `pc_releases`, `app-releases` y `wtgmFile`. rh_09 reutiliza `certificates` con `ON CONFLICT DO NOTHING` y
  agrega sus políticas, pero como las permisivas se suman con OR, **las constancias de RH quedarían legibles por URL pública y
  editables/borrables por todo el personal**. Es el riesgo 4.5 del plan, ya confirmado en pruebas. Arreglo: o cambiar el nombre
  del bucket de RH en rh_09 y en el front, o poner `certificates` privado y quitarlo de `storage_staff_all` (revisar antes quién
  usa hoy ese bucket en la plataforma vieja).
- Mismo patrón para `wtgmFile` (F4) y para el bucket público `images` (propuesta `06_private_buckets.sql`, fuera de este plan).

## 5. Cambios de datos

Conteos antes del paso 1 y después del paso 109 (tablas que ya existían en la nube). Todo lo borrado queda copiado en
`legacy_archive` (al final: 67 tablas, 97,224 filas), pero la vuelta atrás real es el respaldo del paso 0.1.

| Tabla | Antes | Después | Por qué (paso) |
|---|---|---|---|
| `user_profiles` | 5 | 2 | 3 cuentas de personal pasan a `staff_members` (staff_01) |
| `projects` (plataforma vieja) | 2 | 1 | Se borra el proyecto vacío «prueba» (normalización 42, D3) |
| `private.storage_prefixes` | 2 | 1 | Prefijo de storage del proyecto «prueba» (cascada) |
| `companies` | 40 | 43 | 3 empresas del grupo (normalización 21) |
| `repair_damage_types` | 27 | 55 | Catálogo de la Hoja 5 (21: +9) y del Excel (app_03: +19; renombra y desactiva tipos reales) |
| `repair_material_usage` | 19,340 | 8,433 | Fusiona 604 telas (40) y borra 10,217 consumos de 40 materiales fuera del catálogo + junta 86 (alm_05) |
| `materials` | 73 | 71 | alm_03 agrega 71 del Excel (144); alm_05 borra los 73 viejos (33 pasan sus consumos a su pareja) |
| `job_positions` | 57 | 37 | per_01 agrega 4; per_02 borra 24 puestos |
| `collaborators` | 259 | 75 | per_02 borra 144 inactivos; rh_13 borra 40 activos sin puesto |
| `project_technicians` | 2,388 | 1,162 | per_02 −1,098; rh_13 −128 |
| `private.sub_role_registry_access` | 13 | (tabla borrada) | rol_04 |
| `storage.buckets` | 6 | 17 | 11 buckets privados nuevos (base_02, rh_07, cal_01–04, hse_03, alm_01, veh_01, ops_07) |
| `audit_logs` | 116,522 | 142,365 | +25,843 renglones de auditoría que escriben los disparadores por los cambios de arriba |

Tablas que crea la migración y que luego otra propuesta recorta: `collaborator_health` 178 → 60 y `collaborator_identity`
191 → 72 (rh_07 rescata; per_02 y rh_13 borran), `collaborator_technician_roles` 29 → 5, `project_role_event_members`
244 → 217, `job_position_roles` 37 → 17 (per_01), `material_brands` 13 → 0, `material_fabric_weights` 8 → 3,
`repair_material_usage_lots` 1,951 → 385 (alm_05); y rh_05 borra 6 tablas hijas con 1,157 filas (correos, teléfonos,
contactos de emergencia, salud, especialidades) además de sus 7 catálogos.

Reescrituras sin cambio de conteo (contadas por los renglones de auditoría y los NOTICE):

| Paso | Tabla | Filas | Qué |
|---|---|---|---|
| 32 app_01 | `projects_backoffice` | 823 | `service_line`, `time_zone` y demás columnas nuevas desde los datos |
| 45 hse_02 | `wind_farms` | 79 | `state_code` desde el texto del estado (después hse_04 borra `wind_farms.state`) |
| 86 ops_03 | proyectos y daños | 51 | `access_method` a catálogo |
| 88 ops_04 | `repair_damages` | 844 | `access_method_code` y `brand_id` según el modelo |
| 105 ops_09 | `projects_backoffice` | **98** | **Renumera códigos de proyecto repetidos** (de `ACROM-…`/`undefined-22`… a `PE-0135-22` en adelante). Revisar la lista del NOTICE antes de la corrida real |
| 109 ops_11 | `project_turbines` | 0 | No agrega nada; avisa 73 casos (25 proyectos) con daños o capturas en un aerogenerador de otro parque |

Columnas que se borran con datos reales: 10 de `collaborators` (rh_01), `is_technician` (rh_02), `employee_number` (rh_03),
`shift_type` (rh_04), 28 de datos personales (rh_05), `technician_role` (rh_06), `wind_farms.state` (hse_04),
`staff_members.role_key`/`allowed_modules` (rol_01), `role`/`sub_role` de `staff_members`, `user_profiles`,
`staff_invitations` y `project_access.role` (rol_04). `vehicles` estaba vacía (veh_02 no pierde nada).

## 6. Diferencias de esquema contra `avances-norm-db`

Comparación de `public` y `private` (y `storage` en políticas y disparadores) entre el ensayo y Docker, leyendo Docker en
transacción de solo lectura.

| Qué | Docker | Ensayo | Diferencias |
|---|---|---|---|
| Tablas y vistas de `public` | 199 + 27 | 199 + 27 | Ninguna |
| Columnas de `public` | — | — | Ninguna de fondo: `companies.roles` tiene el mismo valor por omisión escrito distinto (`ARRAY['client']` / `'{client}'`) |
| Privilegios de tablas (anon, authenticated, service_role, PUBLIC) | 452 | 452 | Ninguna |
| RLS activada | 203 | 204 | Solo la tabla de la nube `private.storage_prefixes` |
| Event triggers | 1 | 7 | El ensayo tiene `rls_automatico_en_public` (base_05) y los 6 de Supabase (`pgrst_ddl_watch`, `pgrst_drop_watch`, `issue_*`). No hay `ensure_rls` |
| Extensiones | 3 | 5 | La nube trae además `pg_stat_statements` y `uuid-ossp` |

**Objetos que solo tiene la nube** (ninguna propuesta los toca; plan 4.8):
- `private.storage_prefixes` con sus funciones `private.can_read_storage_path(text)`, `private.is_active_user()`,
  `private.register_project_storage_prefix()`, `private.set_project_storage_prefix()` y los disparadores
  `trg_projects_register_prefix` y `trg_projects_storage_prefix` en `projects`; `legacy.id_map` (vacía).
- Disparadores `audit_capture_row_changes` en `captures` y `findings` (decisión pendiente del plan) y
  `update_companies_modtime` en `companies`.
- Buckets públicos `app-releases`, `images`, `lps`, `pc-releases`.
- Políticas de `storage.objects`: `storage_staff_all`, `storage_client_read_certs`, `storage_client_read_images`,
  `storage_client_read_open`; en `wtgmFile`: `wtgm_staff_select` (`is_staff()`).

**Objetos que solo tiene Docker:**
- `public.storage_local_put/can_read/delete` (storage del gateway; esperado).
- Políticas `"wtgmFile admin select/insert/update/delete"` en `storage.objects` (F4) y `"wtgmFile read authenticated"`
  (`SELECT true`) en `wtgmFile`.
- `EXECUTE` para `authenticated` en `register_staff_with_key` y `delete_user_account` (esperado: paso 110).

**Diferencias en objetos que existen en ambos:**
- Bucket `certificates`: privado en Docker, **público** en la nube (F7). `damage-photos` tiene en la nube el límite de 15 MB
  e imágenes (en Docker no hay columnas para eso).
- 13 políticas de escritura de la plataforma vieja (`blades`, `captures`, `findings`, `turbines` insert/update/delete y
  `projects_update`): misma regla escrita distinto (nube `private.can_write_project(…)` por renglón; Docker
  `IN (SELECT private.writable_project_ids())`, más rápida). Las SELECT quedaron iguales porque per_12 las reescribe.
- 8 políticas de `project_role_events`, `project_teams`, `project_technicians`, `project_wind_farms`: misma condición, pero
  Docker las tiene `TO public` y la nube `TO authenticated` (la nube es más estricta; está bien).
- Funciones: 33 con texto distinto. 29 solo por saltos de línea (CR/LF); 3 por un comentario o formato
  (`get_project_map_data`, `private.sync_staff_list_user`, `update_updated_at_column`); `get_project_progress` en la nube
  tiene además `SET search_path TO 'public'`. Ninguna cambia lo que hace.
- `EXECUTE` de funciones: la nube ya tiene quitado a PUBLIC/anon/authenticated `handle_new_user`, `rls_auto_enable`,
  `sync_project_relations` y `get_project_progress` (Docker no); `private.readable_project_ids()` y
  `private.writable_project_ids()` en Docker son solo de `authenticated` y en la nube de PUBLIC.

## 7. Arreglos usados solo en el ensayo

No están en el repo. Son copias de los archivos con el cambio mínimo para poder seguir; no deben aplicarse así en la nube
(los arreglos de verdad son los de la sección 4).

| Paso | Archivo | Cambio en la copia de ensayo |
|---|---|---|
| 14 | `80_verificar.sql` | Ninguno: se registró la FALLA y se siguió (solo lectura, se revierte solo) |
| 31 | `base_02` | `ASSERT … = 8` → `= 0` |
| 65 | `per_09` | Antes del seguro: `DROP POLICY IF EXISTS "wtgm_admin_all" ON public."wtgmFile";` |
| 68 | `rol_04` | Líneas 205–213 (los 4 `ALTER POLICY "wtgmFile admin *" ON storage.objects`) comentadas |
| 87 | `per_10` | Antes del seguro: crear `collaborators_select` (`FOR SELECT TO authenticated USING (private.is_staff())`) si no existe |
| 92 | `per_12` | El `RAISE EXCEPTION` de «la política cambió desde la foto» pasa a `RAISE NOTICE` (el conteo de políticas permisivas se dejó igual y pasó) |
| Entorno | — | Roles de Supabase creados a mano; `supabase_admin` superusuario; tablas reales de `auth`/`storage` restauradas en lugar de las del stub; sin `pg_cron`, `vault`, `realtime` |

## 8. Lo que este ensayo no puede probar

- **Privilegios de Supabase hospedado.** Aquí `postgres` es superusuario. En la nube no: queda por ver si acepta
  `CREATE EVENT TRIGGER` (base_05; si no, se revierte entera y hay que decidir según el plan 4.6) y `CREATE/ALTER POLICY` sobre
  `storage.objects` (dueño `supabase_storage_admin`; unas 30 políticas en app_02, rh_07, rh_09, cal_01–04, hse_03, alm_01,
  veh_01, ops_01, ops_07, cal_07). Los `INSERT`/`UPDATE` en `storage.buckets` sí pasaron los disparadores reales de Supabase.
- `pg_cron`, `pg_net` y Vault (paso 111 y correo de avisos).
- PostgREST, Auth y Edge Functions: no se probaron (el plan las cubre en 3.4).
- Las pruebas de `docker/local-db/tests/` no se corrieron: dependen de cuentas y datos ficticios.
- Los saltos de línea: si se aplica desde un checkout de Windows, el texto de las funciones puede llevar CR (no cambia nada).

## 9. Cómo repetir o borrar el ensayo

- El contenedor `avances-ensayo-db` sigue encendido con el resultado final de la segunda corrida y la limpieza (contiene
  datos reales de la empresa: no compartirlo). Dentro hay dos fotos: `/tmp/ensayo_base.dump` (tras restaurar y correr el
  stub) y `/tmp/ensayo_tras_cadena.dump` (tras la segunda corrida y los pasos 110 y 112, antes de la limpieza). Para
  repetir en otra base del mismo contenedor: `docker exec avances-ensayo-db createdb -U postgres ensayo2` y
  `docker exec avances-ensayo-db pg_restore -U postgres -d ensayo2 /tmp/ensayo_base.dump`, y correr la lista contra `-d ensayo2`.
- Para borrarlo del todo (incluye su volumen anónimo con la copia de los datos; no afecta a otros contenedores):
  `docker rm -f -v avances-ensayo-db`.

## 10. Segunda corrida (con los pasos previos de nube)

### 10.1 Qué cambió

Decisiones del usuario (29-dic): las limpiezas (per_02, rh_13, alm_05, rh_05…) se aplican como en Docker; el personal lee
`collaborators` como en Docker; el bucket `certificates` se cierra como en Docker. Para que la cadena corra en la nube sin
fallas **sin cambiar lo que hacen los archivos ya aplicados en Docker**:

| Nuevo | Dónde va en el plan | Qué resuelve |
|---|---|---|
| `supabase/proposals/nube_00_storage_buckets_del_plan.sql` | 0a, antes de staff_01 | F4 y F7: `certificates` privado; `storage_staff_all` angostado a `images`, `lps`, `pc-releases`, `pc_releases`, `app-releases` (los buckets que solo tiene la nube; salen `certificates` y `wtgmFile`); borra `storage_client_read_certs`; crea las 4 políticas `wtgmFile admin *` con la condición que hoy tiene la nube (gerencia o dev), que rol_04 pasa a `inspections:write` como en Docker |
| `supabase/proposals/nube_01_wtgmfile_sin_is_admin.sql` | 0b | F3: borra `wtgm_admin_all` |
| `supabase/proposals/nube_02_collaborators_select.sql` | 0c | F5: crea `collaborators_select` igual que en Docker |
| `supabase/proposals/nube_03_politicas_plataforma_vieja.sql` | 3a, tras staff_04 (necesita las funciones que crea staff_01) | F6: las 18 políticas de la plataforma vieja con el texto de Docker (`prod_baseline`) |
| `docker/local-db/normalizacion/80_verificar_nube.sql` | 14, en lugar de `80_verificar.sql` | F1: igual salvo 6 conteos de la plataforma vieja (35→4, 16→0, 4,180→12, 375→0, 90→25, 9→0) |
| `supabase/proposals/base_02_liga_colaborador_y_buckets_nube.sql` | 31, en lugar de `base_02_…sql` | F2: igual salvo el seguro «8 ligas» → 0 |

Los 6 archivos llevan el encabezado «Solo para la migración de Supabase de pruebas; en Docker no se aplica». Los pasos
previos son idempotentes y traen sus seguros. `docs/MIGRACION_NUBE_PRUEBAS.md` ya los lista en su lugar.

Si la nube cambia antes de la corrida real (nuevas cuentas de personal, nuevos datos de la plataforma vieja), hay que volver a
medir los valores de las dos variantes (las consultas están en sus encabezados).

### 10.2 Resultado

Base restaurada desde `/tmp/ensayo_base.dump` (la misma foto de la primera corrida) y la lista del plan corrida completa,
archivo por archivo, con `psql -v ON_ERROR_STOP=1`. **113 archivos, 0 fallas** (62 s). Paso 110 OK, paso 112 OK; el 111
(`pg_cron`) sigue sin poderse en la imagen local. Los conteos finales de todas las tablas son **idénticos** a los de la primera
corrida: los pasos previos no cambian datos (salvo la marca `public` del bucket `certificates`).

| Paso | Archivo | Resultado | Nota (tiempo) |
|---|---|---|---|
| 0a | `nube_00_storage_buckets_del_plan.sql` | OK | Pre-paso nube: certificates privado, storage_staff_all angostado, 4 políticas wtgmFile (0s) |
| 0b | `nube_01_wtgmfile_sin_is_admin.sql` | OK | Pre-paso nube: sin wtgm_admin_all (0s) |
| 0c | `nube_02_collaborators_select.sql` | OK | Pre-paso nube: collaborators_select (1s) |
| 1–3 | 3 archivo(s), de `staff_01_split_staff_members.sql` a `staff_04_delete_user_account.sql` | OK | |
| 3a | `nube_03_politicas_plataforma_vieja.sql` | OK | Pre-paso nube: 18 políticas de la plataforma vieja con el texto de Docker (0s) |
| 4–13 | 10 archivo(s), de `10_legacy_archive.sql` a `60_funciones.sql` | OK | |
| 14 | `80_verificar_nube.sql` | OK | Variante de nube: 62 chequeos, 0 FALLA (1s) |
| 15–30 | 16 archivo(s), de `81_prueba_sync.sql` a `base_01_roles_permisos_archivos.sql` | OK | |
| 31 | `base_02_liga_colaborador_y_buckets_nube.sql` | OK | Variante de nube: 0 ligas (0s) |
| 32–64 | 33 archivo(s), de `app_01_tablas_existentes_y_configuracion.sql` a `app_03_catalogo_de_danos.sql` | OK | |
| 65 | `per_09_plataforma_de_dron.sql` | OK | Ya sin wtgm_admin_all (1s) |
| 66–67 | 2 archivo(s), de `rol_02_is_dev_a_permisos.sql` a `rol_03_cuentas_por_rol_fino.sql` | OK | |
| 68 | `rol_04_contraer_rol_grueso.sql` | OK | Las 4 políticas wtgmFile ya existen (0s) |
| 69–86 | 18 archivo(s), de `hse_05_zonas_norte_y_sin_hospital.sql` a `ops_03_metodo_de_acceso_catalogo.sql` | OK | |
| 87 | `per_10_menus_por_rol.sql` | OK | collaborators_select ya existe (1s) |
| 88–91 | 4 archivo(s), de `ops_04_acceso_y_marca_segun_modelo.sql` a `hse_08_pendientes_del_mes.sql` | OK | |
| 92 | `per_12_cliente_inspecciones_viejas.sql` | OK | Verificación previa en verde (5 políticas como en la foto) (0s) |
| 93–104 | 12 archivo(s), de `alm_06_vista_consumo_de_campo.sql` a `ops_08_fotos_de_danos.sql` | OK | |
| 105 | `ops_09_proyecto_para_la_app.sql` | OK | Renumera 98 códigos (lista abajo) (2s) |
| 106–108 | 3 archivo(s), de `ops_10_danos_en_aerogeneradores_del_proyecto.sql` a `app_09_zonas_de_un_dano.sql` | OK | |
| 109 | `ops_11_aerogeneradores_con_daños_en_el_proyecto.sql` | OK | 0 agregados; 73 avisos de otro parque (lista abajo) (3s) |

### 10.3 Diferencias de esquema que quedan contra `avances-norm-db`

Misma comparación de la sección 6, tras la segunda corrida y antes de la limpieza. Desaparecieron todas las diferencias que
venían de la plataforma vieja y de los buckets del plan: las 13 + 5 políticas de `projects`/`turbines`/`blades`/`captures`/
`findings`, las 4 `wtgmFile admin *` de `storage.objects`, `storage_client_read_certs`, el bucket `certificates` público y el
acceso de `storage_staff_all` a `certificates` y `wtgmFile`. Tablas, columnas y privilegios de tablas siguen idénticos
(199 tablas + 27 vistas; 452 privilegios). Quedan solo estas:

| Diferencia | Tipo | Comentario |
|---|---|---|
| `private.storage_prefixes` (tabla, 4 funciones, 2 disparadores en `projects`), `legacy.id_map`, disparadores `audit_capture_row_changes` (`captures`, `findings`) y `update_companies_modtime` (`companies`), buckets públicos `app-releases`/`images`/`lps`/`pc-releases`, políticas `storage_staff_all` (ya solo para esos buckets), `storage_client_read_images`, `storage_client_read_open` | Solo nube | Esperado (plan 4.8): ninguna propuesta los toca |
| 6 event triggers de Supabase y extensiones `pg_stat_statements`, `uuid-ossp`; tablas internas de `auth` y `storage` | Solo nube | Esperado (Supabase real) |
| `wtgmFile`: la nube lee con `wtgm_staff_select` (solo personal); Docker con `"wtgmFile read authenticated"` (`USING true`) | Distinto | Se dejó la de la nube a propósito (más estricta; ninguna propuesta depende de ella). Si se quiere idéntico a Docker, agregarlo a `nube_01` |
| 8 políticas de `project_role_events`, `project_teams`, `project_technicians`, `project_wind_farms`: Docker `TO public`, nube `TO authenticated` | Distinto | Misma condición; la nube es más estricta |
| `EXECUTE` de funciones: la nube ya tiene quitado a PUBLIC/anon `handle_new_user`, `rls_auto_enable`, `sync_project_relations`, `get_project_progress`; `readable/writable_project_ids()` en la nube de PUBLIC y en Docker solo de `authenticated`; `register_staff_with_key` y `delete_user_account` sin `authenticated` en la nube (paso 110) | Distinto | Esperado o más estricto en la nube |
| `public.storage_local_put/can_read/delete` | Solo Docker | Gateway local (esperado) |
| `private.actor_can`, `private.actor_is_master`, `public.admin_create_staff_precheck/finalize/rollback`, `public.admin_delete_user_audit` | Solo Docker | **Nuevas en Docker durante el día** (propuesta `fn_01_alta_y_baja_de_cuentas.sql`, para las Edge Functions de alta y baja). No están en la lista del plan: si se van a usar en la nube, agregar `fn_01` al plan (antes del paso 110) |
| `companies.roles` (valor por omisión escrito distinto) y 33 funciones con texto distinto (CR/LF, comentarios, `SET search_path` en `get_project_progress`) | Cosmético | No cambia nada |

### 10.4 Los 98 códigos de proyecto que renumera ops_09 (paso 105)

ops_09 hace único el código de proyecto: a los repetidos les da el siguiente `PE-NNNN-AA` libre de su año. Lista para
revisión (código anterior → nuevo, fecha de creación del proyecto):

| # | Código anterior | Código nuevo | Creado |
|---|---|---|---|
| 1 | `ACROM-30-ACROM-21-22` | `PE-0135-22` | 2022-02-02 |
| 2 | `ACROM-13-ACROM-25-22` | `PE-0136-22` | 2022-02-14 |
| 3 | `ACROM-30-ACROM-5-22` | `PE-0137-22` | 2022-02-18 |
| 4 | `ACROM-32--22` | `PE-0138-22` | 2022-02-21 |
| 5 | `ACROM-32--22` | `PE-0139-22` | 2022-02-22 |
| 6 | `ACROM-13-ACROM-25-22` | `PE-0140-22` | 2022-03-01 |
| 7 | `ACROM-3-ACROM-25-22` | `PE-0141-22` | 2022-03-02 |
| 8 | `undefined-22` | `PE-0142-22` | 2022-04-06 |
| 9 | `ACROM-28-22` | `PE-0143-22` | 2022-04-25 |
| 10 | `undefined-22` | `PE-0144-22` | 2022-05-13 |
| 11 | `undefined-22` | `PE-0145-22` | 2022-05-13 |
| 12 | `undefined-22` | `PE-0146-22` | 2022-05-14 |
| 13 | `ACROM-5-22` | `PE-0147-22` | 2022-05-17 |
| 14 | `undefined-22` | `PE-0148-22` | 2022-05-24 |
| 15 | `PE-23-22-ACROM-20` | `PE-0149-22` | 2022-10-14 |
| 16 | `PE-23-22-ACROM-20` | `PE-0150-22` | 2022-10-14 |
| 17 | `-23-ACROM-20` | `PE-0140-23` | 2023-02-13 |
| 18 | `-23-ACROM-20` | `PE-0141-23` | 2023-04-06 |
| 19 | `-23-ACROM-20` | `PE-0142-23` | 2023-04-17 |
| 20 | `-23-ACROM-20` | `PE-0143-23` | 2023-05-08 |
| 21 | `PE-119-23-ACROM-11` | `PE-0144-23` | 2023-06-07 |
| 22 | `-23-ACROM-20` | `PE-0145-23` | 2023-06-20 |
| 23 | `-23-ACROM-20` | `PE-0146-23` | 2023-06-21 |
| 24 | `-23-ACROM-20` | `PE-0147-23` | 2023-06-21 |
| 25 | `-23-ACROM-20` | `PE-0148-23` | 2023-07-25 |
| 26 | `ACROM-10-23-ACROM-20` | `PE-0149-23` | 2023-09-04 |
| 27 | `-23-ACROM-20` | `PE-0150-23` | 2023-09-18 |
| 28 | `-23-ACROM-20` | `PE-0151-23` | 2023-09-18 |
| 29 | `-23-ACROM-20` | `PE-0152-23` | 2023-09-20 |
| 30 | `-23-ACROM-20` | `PE-0153-23` | 2023-09-20 |
| 31 | `-23-ACROM-20` | `PE-0154-23` | 2023-09-28 |
| 32 | `-23-ACROM-20` | `PE-0155-23` | 2023-09-29 |
| 33 | `-23-ACROM-20` | `PE-0156-23` | 2023-09-30 |
| 34 | `-23-ACROM-20` | `PE-0157-23` | 2023-10-03 |
| 35 | `-23-ACROM-20` | `PE-0158-23` | 2023-10-09 |
| 36 | `-23-ACROM-20` | `PE-0159-23` | 2023-10-13 |
| 37 | `-23-ACROM-20` | `PE-0160-23` | 2023-10-16 |
| 38 | `-23-ACROM-20` | `PE-0161-23` | 2023-10-16 |
| 39 | `-23-ACROM-20` | `PE-0162-23` | 2023-10-16 |
| 40 | `-23-ACROM-20` | `PE-0163-23` | 2023-10-23 |
| 41 | `-23-ACROM-20` | `PE-0164-23` | 2023-11-14 |
| 42 | `PE-44-24-ACROM-11` | `PE-0158-24` | 2024-04-15 |
| 43 | `-24-ACROM-20` | `PE-0159-24` | 2024-05-16 |
| 44 | `-24-ACROM-20` | `PE-0160-24` | 2024-05-29 |
| 45 | `-24-ACROM-20` | `PE-0161-24` | 2024-06-03 |
| 46 | `-24-ACROM-20` | `PE-0162-24` | 2024-07-12 |
| 47 | `-24-ACROM-20` | `PE-0163-24` | 2024-07-17 |
| 48 | `PE-56-24-ACROM-22` | `PE-0164-24` | 2024-08-08 |
| 49 | `PE-55-24-ACROM-20` | `PE-0165-24` | 2024-08-19 |
| 50 | `-24-ACROM-20` | `PE-0166-24` | 2024-09-02 |
| 51 | `PE-120-24-ACROM-20` | `PE-0167-24` | 2024-09-02 |
| 52 | `-24-ACROM-22` | `PE-0168-24` | 2024-09-03 |
| 53 | `PE-120-24-ACROM-22` | `PE-0169-24` | 2024-09-03 |
| 54 | `-24-ACROM-20` | `PE-0170-24` | 2024-09-09 |
| 55 | `-24-ACROM-22` | `PE-0171-24` | 2024-09-24 |
| 56 | `PE-56-24-ACROM-27` | `PE-0172-24` | 2024-09-30 |
| 57 | `-24-ACROM-20` | `PE-0173-24` | 2024-10-04 |
| 58 | `PE-65-24-ACROM-20` | `PE-0174-24` | 2024-10-04 |
| 59 | `PE-40-24-ACROM-20` | `PE-0175-24` | 2024-10-07 |
| 60 | `-24-ACROM-22` | `PE-0176-24` | 2024-10-15 |
| 61 | `-24-ACROM-20` | `PE-0177-24` | 2024-11-14 |
| 62 | `PE-120-24-ACROM-20` | `PE-0178-24` | 2024-11-29 |
| 63 | `-24-ACROM-22` | `PE-0179-24` | 2024-11-29 |
| 64 | `PE-26-25-ACROM-20` | `PE-0160-25` | 2025-03-15 |
| 65 | `-25-ACROM-20` | `PE-0161-25` | 2025-03-21 |
| 66 | `-25-ACROM-20` | `PE-0162-25` | 2025-03-29 |
| 67 | `-25-ACROM-20` | `PE-0163-25` | 2025-04-18 |
| 68 | `-25-ACROM-20` | `PE-0164-25` | 2025-05-30 |
| 69 | `-25-ACROM-20` | `PE-0165-25` | 2025-08-13 |
| 70 | `-25-ACROM-20` | `PE-0166-25` | 2025-08-14 |
| 71 | `-25-ACROM-20` | `PE-0167-25` | 2025-09-02 |
| 72 | `-25-ACROM-20` | `PE-0168-25` | 2025-09-15 |
| 73 | `PE-26-25-ACROM-20` | `PE-0169-25` | 2025-10-05 |
| 74 | `PE-67-25-ACROM-20` | `PE-0170-25` | 2025-11-21 |
| 75 | `-25-ACROM-20` | `PE-0171-25` | 2025-11-24 |
| 76 | `-25-ACROM-20` | `PE-0172-25` | 2025-12-19 |
| 77 | `PE-04-26-ACROM-20` | `PE-0163-26` | 2026-01-08 |
| 78 | `PE-120-26` | `PE-0164-26` | 2026-04-14 |
| 79 | `PE-16-26` | `PE-0165-26` | 2026-04-20 |
| 80 | `PE-32-26` | `PE-0166-26` | 2026-04-23 |
| 81 | `PE-24-26` | `PE-0167-26` | 2026-04-29 |
| 82 | `PE-56-26` | `PE-0168-26` | 2026-05-16 |
| 83 | `ACROM-4-26` | `PE-0169-26` | 2026-06-19 |
| 84 | `PE-52-26` | `PE-0170-26` | 2026-07-03 |
| 85 | `ACROM-4-26` | `PE-0171-26` | 2026-07-03 |
| 86 | `PE-69-26` | `PE-0172-26` | 2026-07-16 |
| 87 | `PE-64-26` | `PE-0173-26` | 2026-07-24 |
| 88 | `PE-38-26` | `PE-0174-26` | 2026-07-28 |
| 89 | `PE-49-26` | `PE-0175-26` | 2026-07-31 |
| 90 | `PE-45-26` | `PE-0176-26` | 2026-08-04 |
| 91 | `PE-21-26` | `PE-0177-26` | 2026-08-05 |
| 92 | `PE-26-26` | `PE-0178-26` | 2026-08-06 |
| 93 | `PE-66-26` | `PE-0179-26` | 2026-08-07 |
| 94 | `PE-21-26` | `PE-0180-26` | 2026-08-12 |
| 95 | `PE-49-26` | `PE-0181-26` | 2026-08-13 |
| 96 | `PE-49-26` | `PE-0182-26` | 2026-08-13 |
| 97 | `PE-126-26` | `PE-0183-26` | 2026-09-09 |
| 98 | `PE-49-26` | `PE-0184-26` | 2026-09-24 |

### 10.5 Daños o capturas en un aerogenerador de otro parque (ops_11, paso 109)

ops_11 no agrega esos aerogeneradores al proyecto y avisa. 73 aerogeneradores en 25 proyectos; «Daños en ellos» cuenta los
daños registrados de ese proyecto en esos aerogeneradores (0 = solo capturas o fotos). Revisar si el daño está en el parque
equivocado o si el proyecto abarca otro parque.

| Proyecto | Aerogeneradores de otro parque | Daños en ellos |
|---|---|---|
| `PE-155-26` | 13 | 87 |
| `PE-38-27` | 9 | 32 |
| `PE-153-26-2` | 10 | 17 |
| `PE-0164-26` | 1 | 14 |
| `PE-157-26-3` | 4 | 12 |
| `PE-16-26` | 1 | 12 |
| `PE-59-26` | 8 | 10 |
| `PE-68-26` | 4 | 6 |
| `PE-153-26` | 4 | 4 |
| `PE-0174-26` | 1 | 3 |
| `PE-157-26-4` | 2 | 3 |
| `PE-34-26` | 1 | 3 |
| `PE-60-26` | 1 | 3 |
| `PE-0184-26` | 1 | 2 |
| `PE-05-26` | 1 | 2 |
| `PE-133-26-1` | 2 | 2 |
| `PE-133-26-2` | 1 | 2 |
| `PE-133-26-3` | 2 | 2 |
| `PE-57-26` | 1 | 2 |
| `PE-0164-25` | 1 | 1 |
| `PE-0171-26` | 1 | 1 |
| `PE-133-26` | 1 | 1 |
| `PE-38-26` | 1 | 1 |
| `PE-127-26` | 1 | 0 |
| `PE-66-26` | 1 | 0 |
| **Total (25 proyectos)** | **73** | **222** |

## 11. Limpieza final (`nube_99_limpieza_de_datos.sql`, paso 113)

Decisión del usuario (29-dic): la nube de pruebas se queda solo con colaboradores, puestos, materiales, herramientas, daños
**con todo su detalle** (fotos, procesos y consumos; corrección del mismo día) y los proyectos a los que pertenecen,
catálogos de daños, parques y máquinas, servicios, componentes, clientes, inspección con drones y la configuración; lo demás
se borra, incluidas las 5 cuentas. El archivo trae al principio la lista completa de lo que se conserva, se conserva en parte
y se borra; corre en una transacción, avisa con NOTICE las filas borradas por tabla y aborta si hay una tabla de `public` sin
clasificar, si una tabla conservada pierde una sola fila, si una tabla clave queda vacía o si queda algo en lo que se borra.

Ensayo: sobre el resultado de la segunda corrida (pasos 110 y 112 incluidos). **Pasó a la primera** (40 s) y una segunda
corrida sobre la base ya limpia también pasa (es repetible).

### 11.1 Antes y después

| Tabla | Antes | Después | Por qué |
|---|---|---|---|
| `audit_logs` | 142,365 | 0 | Bitácora (al final borra también los 38,832 renglones que escribe la propia limpieza: 181,197 en total) |
| `auth.users` / `auth.identities` | 5 / 5 | 0 / 0 | Las 5 cuentas |
| `staff_members`, `user_roles`, `user_profiles`, `user_modules` | 3, 5, 2, 25 | 0 | En cascada de las cuentas |
| `projects_backoffice` | 823 | 79 | Se quedan los proyectos de los daños y su detalle (744 borrados) |
| `project_teams` | 110 | 31 | Se quedan los equipos a los que apunta un daño (`repair_damages.team_id`) |
| `project_turbines` | 35,561 | 115 | Se quedan solo los aerogeneradores bloqueados por tener daños o capturas (2,822 borrados de proyectos conservados; el resto en cascada de los proyectos borrados) |
| `project_wind_farms` | 871 | 0 | Detalle del proyecto |
| `project_technicians` | 1,162 | 0 | Personal en proyectos |
| `project_role_events` / `project_role_event_members` | 274 / 217 | 0 / 0 | Roles de proyecto |
| `project_members` | 4 | 0 | Miembros de la plataforma vieja |
| `legacy_archive` (56 tablas con datos) | 97,224 | 147 | Copias de respaldo; se conserva `value_map` (147), que usan los disparadores de la normalización |
| Las otras 72 tablas de registros (reportes, HSE, tickets, avisos, KPI, vacaciones, almacén, informes…) | 0 | 0 | Ya estaban vacías en la nube |

Al final quedan 81 tablas de `public` con datos; las conservadas no pierden ninguna fila, entre ellas: `collaborators` 75, `collaborator_identity` 72,
`collaborator_health` 60, `job_positions` 37, `job_position_roles` 17, `materials` 71, `tools` 39, `field_tool_kits` 3,
`field_tool_kit_items` 79, `repair_damages` 1,208, `repair_photos` 46,907, `repair_damage_photos` 33,638,
`repair_blade_photos` 13,269, `repair_process_runs` 4,988 (y sus 3,092 materiales, 2,417 lotes, 11,346 mediciones, 260
lados), `repair_material_usage` 8,433, `repair_material_usage_lots` 385, `repair_damage_sections` 6,040,
`repair_damage_signoffs` 1,011, `repair_damage_types` 55, `wind_farms` 79, `wind_turbines` 3,445, `wind_turbine_blades` 636,
`services` 117, `service_profiles` 117, `components` 16, `companies` 43, `wind_farm_clients` 113, `company_contacts` 184,
`projects` 1 (DEMO, tipo DRONE), `captures` 212, `blades` 3, `turbine_stitched_images` 12, `role_permissions` 306, y
`storage.objects` (866) y `storage.buckets` (17) sin tocar. `collaborators.user_id` y `company_contacts.user_id` quedan en
NULL.

### 11.2 Lo que obliga a conservar algo más

- **Daños → proyectos:** `repair_damages`, `repair_photos` y `repair_blade_photos` apuntan a `projects_backoffice`
  (79 proyectos). Se conserva solo la fila del proyecto.
- **Daños → equipos:** `repair_damages.team_id` apunta a `project_teams` (31 equipos). Sin ellos el daño perdería el equipo.
- **Regla de ops_11:** un aerogenerador con daños o capturas no se puede quitar de su proyecto (el disparador
  `project_turbines_guard` lo impide). Por eso quedan 115 filas de `project_turbines`.
- **Fotos y avances → reportes diarios:** `photos.report_id` y `damage_day_progress.report_id` apuntan a `daily_reports`.
  Hoy no hay ninguno en la nube; si la app escribe antes de la corrida, la limpieza conserva esos reportes (sin su
  tripulación, segmentos ni hitos).
- **Expediente → archivos:** `collaborator_consents/documents/trainings.file_id` y `equipment.certificate_file_id` apuntan a
  `stored_files`; esos archivos se conservan (hoy 0).

### 11.3 Dudas para el usuario (conservar o borrar)

| Tabla | Qué se hizo | Por qué hay duda |
|---|---|---|
| `company_contacts` (184) | Se conserva (**decidido 29-dic**) | Es parte del listado de clientes, pero son nombres y correos de personas de los clientes |
| `collaborator_health` (60) | **Se borra (decidido 29-dic)** | Es el expediente de salud de los colaboradores (datos sensibles); probado en la copia del ensayo: 60 → 0, colaboradores 75 intactos |
| `material_usage_merge_log` (604) | Se conserva | Es la bitácora de las telas fusionadas por la normalización (detalle de consumos, pero es una bitácora) |
| `wind_turbine_blade_legacy_refs` (650) | Se conserva | Liga de los IDs de pala del sistema anterior con las palas; no es dato de negocio nuevo |
| `legacy_archive.value_map` (147) | Se conserva | Lo usan los disparadores de la normalización; en Docker está vacío |
| `project_wind_farms` (871) | Se borra (**decidido 29-dic**: la lista de parques se conserva solo en la inspección con drones, `project_farms` 1) | Los proyectos de reparación conservados se quedan con su `wind_farm_id`, pero sin la lista de parques del proyecto |
| `project_members` (4) | Se borra | Personas asignadas al proyecto DEMO de la plataforma vieja |
| Datos maestros vacíos: `vehicles`, `equipment`, `facilities`, `hse_assets`, `courses`, `uniform_items`, `client_access_requirements` | Se conservan (0 filas) | Son catálogos o inventario, no registros; hoy vacíos |
| `vacation_entitlements` (11), `client_platforms` (3) | Se conservan | Son tablas de reglas (días por antigüedad, plataformas de cliente) |

Consecuencias que conviene saber: sin cuentas nadie entra a la nube de pruebas hasta que se creen de nuevo (Edge Function de
alta); `process_runs.quality_reviewed_by` y `repair_damage_signoffs.signed_by` quedarían en NULL (hoy ya lo están).


## 12. Tercera corrida (29-dic, tarde): se borra toda la reparación y se usa el corredor de la nube

**Decisión del usuario (29-dic):** los datos de reparación de la nube de pruebas (823 proyectos del portal 2022–oct 2026,
1,208 daños de reparación con 46,907 fotos, 4,988 procesos y 19,340 consumos) **se borran todos**. Se conservan los
catálogos (también los de daños de reparación) y la inspección con drones (proyecto DEMO, 212 capturas). Los proyectos de
inspección de palas con daños localizados que usa el equipo están en **producción**, no en pruebas. Con esto las listas de
10.4 (códigos renumerados) y 10.5 (aerogeneradores de otro parque) dejan de importar: todo eso se borra en el paso 113.

- `nube_99_limpieza_de_datos.sql` reescrito: reparación completa en «borrar» (hijos antes que padres), `collaborator_health`
  borrado, solo `stored_files` queda «en parte». Ensayado sobre `/tmp/ensayo_tras_cadena.dump` (base `ensayo2`): pasa, y una
  segunda pasada también.
- Corredor nuevo `docker/local-db/nube/`: `cadena_nube.sql` (los 115 archivos del plan con `\i`, en una sola sesión de
  `psql`, + `pasos_110_112.sql` + `paso_111_pg_cron.sql` solo con `-v nube=1`) y `aplicar_en_nube.sh` (pide la contraseña sin
  mostrarla, respaldo `pg_dump -Fc`, cadena con bitácora, retomar desde el paso N).
- **Corrida completa con el corredor** sobre `/tmp/ensayo_base.dump` (base `ensayo3`, `-v nube=0`): **0 errores, 97 s**.
  Resultado: `projects_backoffice` 0, `repair_damages` 0, `collaborators` 75, `collaborator_health` 0, `company_contacts` 184,
  `wind_turbines` 3,445, `projects` 1 (DEMO; «prueba» lo borra la normalización 42, decisión D3), `captures` 212, cuentas 0,
  `audit_logs` 0.
- Paso 110 ahora también quita `EXECUTE` a `service_role` (las Edge Functions no usan esas RPC).
- **Sonda de permisos en la nube** (29-dic, dentro de una transacción revertida, como `postgres`): crear y cambiar políticas
  de `storage.objects`, `GRANT` sobre `storage.objects`, cambiar `storage.buckets`, crear un event trigger, `btree_gist`,
  apagar/encender el disparador de `audit_logs`, crear esquema y borrar en `auth.users`: **todo permitido**; se comprobó
  después que no quedó nada.
- En la nube hubo un inicio de sesión hoy a las 17:39 UTC (6 filas nuevas de `audit_logs` desde el respaldo de la mañana);
  los datos de negocio no cambiaron. El corredor saca un respaldo nuevo antes de aplicar.
