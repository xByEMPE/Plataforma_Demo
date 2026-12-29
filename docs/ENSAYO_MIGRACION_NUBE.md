# Ensayo de la migración a Supabase de pruebas (29-dic-2026)

Ensayo **solo local** del plan `docs/MIGRACION_NUBE_PRUEBAS.md` sobre una copia de la nube de pruebas. No se tocó la nube,
ni `avances-norm-db` (solo lecturas, en transacción de solo lectura), ni `avances-local-db`. Ningún archivo del repo se
editó: donde hizo falta seguir, se corrió una **copia de ensayo** del archivo (sección 7).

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
- 10 políticas de escritura de la plataforma vieja (`blades`, `captures`, `findings`, `turbines` insert/update/delete y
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

- El contenedor `avances-ensayo-db` sigue encendido con el resultado final (contiene datos reales de la empresa: no
  compartirlo). Dentro está `/tmp/ensayo_base.dump`, la foto tras restaurar y correr el stub; para repetir en otra base del
  mismo contenedor: `docker exec avances-ensayo-db createdb -U postgres ensayo2` y
  `docker exec avances-ensayo-db pg_restore -U postgres -d ensayo2 /tmp/ensayo_base.dump`, y correr la lista contra `-d ensayo2`.
- Para borrarlo del todo (incluye su volumen anónimo con la copia de los datos; no afecta a otros contenedores):
  `docker rm -f -v avances-ensayo-db`.
