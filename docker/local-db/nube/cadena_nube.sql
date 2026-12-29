-- Cadena completa para Supabase de pruebas (tddtfhmkjlpbcqtahcgf), en el orden de docs/MIGRACION_NUBE_PRUEBAS.md.
-- Generada del documento el 29-dic. La corre docker/local-db/nube/aplicar_en_nube.sh (psql, una sola sesión).
-- Cada archivo trae su BEGIN … COMMIT; ON_ERROR_STOP detiene la cadena en el primer error (lo anterior queda aplicado).
-- Variable: -v nube=1 en la nube (activa el paso 111, pg_cron); -v nube=0 en el ensayo local.
\set ON_ERROR_STOP 1
SET statement_timeout = 0;
SET lock_timeout = '30s';

\echo '== 0a · supabase/proposals/nube_00_storage_buckets_del_plan.sql'
\i supabase/proposals/nube_00_storage_buckets_del_plan.sql
\echo '== 0b · supabase/proposals/nube_01_wtgmfile_sin_is_admin.sql'
\i supabase/proposals/nube_01_wtgmfile_sin_is_admin.sql
\echo '== 0c · supabase/proposals/nube_02_collaborators_select.sql'
\i supabase/proposals/nube_02_collaborators_select.sql
\echo '== 1 · supabase/proposals/staff_01_split_staff_members.sql'
\i supabase/proposals/staff_01_split_staff_members.sql
\echo '== 2 · supabase/proposals/staff_02_fix_single_identity.sql'
\i supabase/proposals/staff_02_fix_single_identity.sql
\echo '== 3 · supabase/proposals/staff_04_delete_user_account.sql'
\i supabase/proposals/staff_04_delete_user_account.sql
\echo '== 3a · supabase/proposals/nube_03_politicas_plataforma_vieja.sql'
\i supabase/proposals/nube_03_politicas_plataforma_vieja.sql
\echo '== 4 · docker/local-db/normalizacion/10_legacy_archive.sql'
\i docker/local-db/normalizacion/10_legacy_archive.sql
\echo '== 5 · docker/local-db/normalizacion/20_catalogos.sql'
\i docker/local-db/normalizacion/20_catalogos.sql
\echo '== 6 · docker/local-db/normalizacion/21_seed_catalogos.sql'
\i docker/local-db/normalizacion/21_seed_catalogos.sql
\echo '== 7 · docker/local-db/normalizacion/30_tablas_nuevas.sql'
\i docker/local-db/normalizacion/30_tablas_nuevas.sql
\echo '== 8 · docker/local-db/normalizacion/35_funciones_migracion.sql'
\i docker/local-db/normalizacion/35_funciones_migracion.sql
\echo '== 9 · docker/local-db/normalizacion/40_backfill_reparaciones.sql'
\i docker/local-db/normalizacion/40_backfill_reparaciones.sql
\echo '== 10 · docker/local-db/normalizacion/41_backfill_activos_rrhh.sql'
\i docker/local-db/normalizacion/41_backfill_activos_rrhh.sql
\echo '== 11 · docker/local-db/normalizacion/42_backfill_proyectos_app.sql'
\i docker/local-db/normalizacion/42_backfill_proyectos_app.sql
\echo '== 12 · docker/local-db/normalizacion/50_sync_triggers.sql'
\i docker/local-db/normalizacion/50_sync_triggers.sql
\echo '== 13 · docker/local-db/normalizacion/60_funciones.sql'
\i docker/local-db/normalizacion/60_funciones.sql
\echo '== 14 · docker/local-db/normalizacion/80_verificar_nube.sql'
\i docker/local-db/normalizacion/80_verificar_nube.sql
\echo '== 15 · docker/local-db/normalizacion/81_prueba_sync.sql'
\i docker/local-db/normalizacion/81_prueba_sync.sql
\echo '== 16 · supabase/proposals/tickets_01_tickets_y_comentarios.sql'
\i supabase/proposals/tickets_01_tickets_y_comentarios.sql
\echo '== 17 · supabase/proposals/rh_01_simplificar_colaboradores.sql'
\i supabase/proposals/rh_01_simplificar_colaboradores.sql
\echo '== 18 · supabase/proposals/notifications_01_notificaciones.sql'
\i supabase/proposals/notifications_01_notificaciones.sql
\echo '== 19 · supabase/proposals/roles_01_puesto_rol.sql'
\i supabase/proposals/roles_01_puesto_rol.sql
\echo '== 20 · supabase/proposals/roles_02_role_key.sql'
\i supabase/proposals/roles_02_role_key.sql
\echo '== 21 · supabase/proposals/roles_03_alta_rh_y_dev.sql'
\i supabase/proposals/roles_03_alta_rh_y_dev.sql
\echo '== 22 · supabase/proposals/rh_02_quitar_is_technician.sql'
\i supabase/proposals/rh_02_quitar_is_technician.sql
\echo '== 23 · supabase/proposals/rh_03_quitar_employee_number.sql'
\i supabase/proposals/rh_03_quitar_employee_number.sql
\echo '== 24 · supabase/proposals/rh_04_quitar_shift_type.sql'
\i supabase/proposals/rh_04_quitar_shift_type.sql
\echo '== 25 · supabase/proposals/soporte_01_portal_de_soporte.sql'
\i supabase/proposals/soporte_01_portal_de_soporte.sql
\echo '== 26 · supabase/proposals/soporte_02_asignar_solo_master.sql'
\i supabase/proposals/soporte_02_asignar_solo_master.sql
\echo '== 27 · supabase/proposals/soporte_03_visibilidad_de_tickets.sql'
\i supabase/proposals/soporte_03_visibilidad_de_tickets.sql
\echo '== 28 · supabase/proposals/rh_05_limpiar_columnas_legadas_colaboradores.sql'
\i supabase/proposals/rh_05_limpiar_columnas_legadas_colaboradores.sql
\echo '== 29 · supabase/proposals/rh_06_roles_tecnicos.sql'
\i supabase/proposals/rh_06_roles_tecnicos.sql
\echo '== 30 · supabase/proposals/base_01_roles_permisos_archivos.sql'
\i supabase/proposals/base_01_roles_permisos_archivos.sql
\echo '== 31 · supabase/proposals/base_02_liga_colaborador_y_buckets_nube.sql'
\i supabase/proposals/base_02_liga_colaborador_y_buckets_nube.sql
\echo '== 32 · supabase/proposals/app_01_tablas_existentes_y_configuracion.sql'
\i supabase/proposals/app_01_tablas_existentes_y_configuracion.sql
\echo '== 33 · supabase/proposals/app_02_tablas_que_escribe_la_app.sql'
\i supabase/proposals/app_02_tablas_que_escribe_la_app.sql
\echo '== 34 · supabase/proposals/rh_07_expediente.sql'
\i supabase/proposals/rh_07_expediente.sql
\echo '== 35 · supabase/proposals/rh_08_alta_requisicion.sql'
\i supabase/proposals/rh_08_alta_requisicion.sql
\echo '== 36 · supabase/proposals/base_03_roles_nuevos.sql'
\i supabase/proposals/base_03_roles_nuevos.sql
\echo '== 37 · supabase/proposals/rh_09_capacitaciones.sql'
\i supabase/proposals/rh_09_capacitaciones.sql
\echo '== 38 · supabase/proposals/rh_10_vacaciones.sql'
\i supabase/proposals/rh_10_vacaciones.sql
\echo '== 39 · supabase/proposals/rh_11_equipo_y_uniforme.sql'
\i supabase/proposals/rh_11_equipo_y_uniforme.sql
\echo '== 40 · supabase/proposals/cal_01_informes.sql'
\i supabase/proposals/cal_01_informes.sql
\echo '== 41 · supabase/proposals/cal_02_sgi.sql'
\i supabase/proposals/cal_02_sgi.sql
\echo '== 42 · supabase/proposals/cal_03_indicadores.sql'
\i supabase/proposals/cal_03_indicadores.sql
\echo '== 43 · supabase/proposals/cal_04_no_conformidades.sql'
\i supabase/proposals/cal_04_no_conformidades.sql
\echo '== 44 · supabase/proposals/hse_01_accesos.sql'
\i supabase/proposals/hse_01_accesos.sql
\echo '== 45 · supabase/proposals/hse_02_calendario_sst.sql'
\i supabase/proposals/hse_02_calendario_sst.sql
\echo '== 46 · supabase/proposals/hse_03_equipo_e_incidentes.sql'
\i supabase/proposals/hse_03_equipo_e_incidentes.sql
\echo '== 47 · supabase/proposals/alm_01_catalogo_entradas_y_ajustes.sql'
\i supabase/proposals/alm_01_catalogo_entradas_y_ajustes.sql
\echo '== 48 · supabase/proposals/alm_02_movimientos_a_equipos.sql'
\i supabase/proposals/alm_02_movimientos_a_equipos.sql
\echo '== 49 · supabase/proposals/veh_01_vehiculos.sql'
\i supabase/proposals/veh_01_vehiculos.sql
\echo '== 50 · supabase/proposals/ops_01_semanal_tablero_y_activacion.sql'
\i supabase/proposals/ops_01_semanal_tablero_y_activacion.sql
\echo '== 51 · supabase/proposals/ops_02_planificacion.sql'
\i supabase/proposals/ops_02_planificacion.sql
\echo '== 52 · supabase/proposals/veh_02_quitar_columnas_de_texto.sql'
\i supabase/proposals/veh_02_quitar_columnas_de_texto.sql
\echo '== 53 · supabase/proposals/hse_04_quitar_estado_texto_de_parques.sql'
\i supabase/proposals/hse_04_quitar_estado_texto_de_parques.sql
\echo '== 54 · supabase/proposals/rol_01_quitar_role_key_y_modulos.sql'
\i supabase/proposals/rol_01_quitar_role_key_y_modulos.sql
\echo '== 55 · supabase/proposals/per_01_permisos_validados.sql'
\i supabase/proposals/per_01_permisos_validados.sql
\echo '== 56 · supabase/proposals/per_02_borrar_puestos_e_inactivos.sql'
\i supabase/proposals/per_02_borrar_puestos_e_inactivos.sql
\echo '== 57 · supabase/proposals/per_03_mis_permisos.sql'
\i supabase/proposals/per_03_mis_permisos.sql
\echo '== 58 · supabase/proposals/per_04_registros_por_permiso.sql'
\i supabase/proposals/per_04_registros_por_permiso.sql
\echo '== 59 · supabase/proposals/per_05_usuarios_por_permiso.sql'
\i supabase/proposals/per_05_usuarios_por_permiso.sql
\echo '== 60 · supabase/proposals/per_06_proyectos_por_permiso.sql'
\i supabase/proposals/per_06_proyectos_por_permiso.sql
\echo '== 61 · supabase/proposals/per_07_lecturas_proyectos_y_reparaciones.sql'
\i supabase/proposals/per_07_lecturas_proyectos_y_reparaciones.sql
\echo '== 62 · supabase/proposals/per_08_lecturas_resto_y_cuentas.sql'
\i supabase/proposals/per_08_lecturas_resto_y_cuentas.sql
\echo '== 63 · supabase/proposals/alm_03_catalogo_de_almacen.sql'
\i supabase/proposals/alm_03_catalogo_de_almacen.sql
\echo '== 64 · supabase/proposals/app_03_catalogo_de_danos.sql'
\i supabase/proposals/app_03_catalogo_de_danos.sql
\echo '== 65 · supabase/proposals/per_09_plataforma_de_dron.sql'
\i supabase/proposals/per_09_plataforma_de_dron.sql
\echo '== 66 · supabase/proposals/rol_02_is_dev_a_permisos.sql'
\i supabase/proposals/rol_02_is_dev_a_permisos.sql
\echo '== 67 · supabase/proposals/rol_03_cuentas_por_rol_fino.sql'
\i supabase/proposals/rol_03_cuentas_por_rol_fino.sql
\echo '== 68 · supabase/proposals/rol_04_contraer_rol_grueso.sql'
\i supabase/proposals/rol_04_contraer_rol_grueso.sql
\echo '== 69 · supabase/proposals/hse_05_zonas_norte_y_sin_hospital.sql'
\i supabase/proposals/hse_05_zonas_norte_y_sin_hospital.sql
\echo '== 70 · supabase/proposals/avi_01_avisos_de_vencimiento_y_purga.sql'
\i supabase/proposals/avi_01_avisos_de_vencimiento_y_purga.sql
\echo '== 71 · supabase/proposals/alm_04_parejas_y_grupo_herramientas.sql'
\i supabase/proposals/alm_04_parejas_y_grupo_herramientas.sql
\echo '== 72 · supabase/proposals/app_04_avance_diario_de_danos.sql'
\i supabase/proposals/app_04_avance_diario_de_danos.sql
\echo '== 73 · supabase/proposals/kpi_01_columnas_para_indicadores.sql'
\i supabase/proposals/kpi_01_columnas_para_indicadores.sql
\echo '== 74 · supabase/proposals/hrs_01_ajustes_de_horas.sql'
\i supabase/proposals/hrs_01_ajustes_de_horas.sql
\echo '== 75 · supabase/proposals/hse_06_registros_hse_de_la_app.sql'
\i supabase/proposals/hse_06_registros_hse_de_la_app.sql
\echo '== 76 · supabase/proposals/rh_12_constancias_sin_matriz.sql'
\i supabase/proposals/rh_12_constancias_sin_matriz.sql
\echo '== 77 · supabase/proposals/kpi_02_funciones_calidad.sql'
\i supabase/proposals/kpi_02_funciones_calidad.sql
\echo '== 78 · supabase/proposals/app_05_rol_del_dia_y_campos_de_proceso.sql'
\i supabase/proposals/app_05_rol_del_dia_y_campos_de_proceso.sql
\echo '== 79 · supabase/proposals/kpi_03_funciones_hse.sql'
\i supabase/proposals/kpi_03_funciones_hse.sql
\echo '== 80 · supabase/proposals/kpi_04_checklists_y_evidencias.sql'
\i supabase/proposals/kpi_04_checklists_y_evidencias.sql
\echo '== 81 · supabase/proposals/kpi_05_cierre_mensual.sql'
\i supabase/proposals/kpi_05_cierre_mensual.sql
\echo '== 82 · supabase/proposals/avi_02_aviso_constancias_7_dias.sql'
\i supabase/proposals/avi_02_aviso_constancias_7_dias.sql
\echo '== 83 · supabase/proposals/hse_07_articulos_hse_en_el_inventario.sql'
\i supabase/proposals/hse_07_articulos_hse_en_el_inventario.sql
\echo '== 84 · supabase/proposals/rh_13_borrar_colaboradores_sin_puesto.sql'
\i supabase/proposals/rh_13_borrar_colaboradores_sin_puesto.sql
\echo '== 85 · supabase/proposals/alm_05_materiales_solo_catalogo.sql'
\i supabase/proposals/alm_05_materiales_solo_catalogo.sql
\echo '== 86 · supabase/proposals/ops_03_metodo_de_acceso_catalogo.sql'
\i supabase/proposals/ops_03_metodo_de_acceso_catalogo.sql
\echo '== 87 · supabase/proposals/per_10_menus_por_rol.sql'
\i supabase/proposals/per_10_menus_por_rol.sql
\echo '== 88 · supabase/proposals/ops_04_acceso_y_marca_segun_modelo.sql'
\i supabase/proposals/ops_04_acceso_y_marca_segun_modelo.sql
\echo '== 89 · supabase/proposals/per_11_cliente_columnas_permitidas.sql'
\i supabase/proposals/per_11_cliente_columnas_permitidas.sql
\echo '== 90 · supabase/proposals/ops_05_aprobacion_comercial.sql'
\i supabase/proposals/ops_05_aprobacion_comercial.sql
\echo '== 91 · supabase/proposals/hse_08_pendientes_del_mes.sql'
\i supabase/proposals/hse_08_pendientes_del_mes.sql
\echo '== 92 · supabase/proposals/per_12_cliente_inspecciones_viejas.sql'
\i supabase/proposals/per_12_cliente_inspecciones_viejas.sql
\echo '== 93 · supabase/proposals/alm_06_vista_consumo_de_campo.sql'
\i supabase/proposals/alm_06_vista_consumo_de_campo.sql
\echo '== 94 · supabase/proposals/alm_07_aviso_sobreconsumo_por_sentencia.sql'
\i supabase/proposals/alm_07_aviso_sobreconsumo_por_sentencia.sql
\echo '== 95 · supabase/proposals/cal_05_revision_de_procesos.sql'
\i supabase/proposals/cal_05_revision_de_procesos.sql
\echo '== 96 · supabase/proposals/cal_06_catalogo_de_herramientas.sql'
\i supabase/proposals/cal_06_catalogo_de_herramientas.sql
\echo '== 97 · supabase/proposals/app_06_paso_del_consumo.sql'
\i supabase/proposals/app_06_paso_del_consumo.sql
\echo '== 98 · supabase/proposals/cal_07_informe_pro002.sql'
\i supabase/proposals/cal_07_informe_pro002.sql
\echo '== 99 · supabase/proposals/app_07_herramientas_usadas.sql'
\i supabase/proposals/app_07_herramientas_usadas.sql
\echo '== 100 · supabase/proposals/base_04_sin_truncate_para_usuarios.sql'
\i supabase/proposals/base_04_sin_truncate_para_usuarios.sql
\echo '== 101 · supabase/proposals/base_05_anon_secuencias_y_rls_automatico.sql'
\i supabase/proposals/base_05_anon_secuencias_y_rls_automatico.sql
\echo '== 102 · supabase/proposals/per_13_crear_proyecto_con_returning.sql'
\i supabase/proposals/per_13_crear_proyecto_con_returning.sql
\echo '== 103 · supabase/proposals/ops_07_danos_del_proyecto.sql'
\i supabase/proposals/ops_07_danos_del_proyecto.sql
\echo '== 104 · supabase/proposals/ops_08_fotos_de_danos.sql'
\i supabase/proposals/ops_08_fotos_de_danos.sql
\echo '== 105 · supabase/proposals/ops_09_proyecto_para_la_app.sql'
\i supabase/proposals/ops_09_proyecto_para_la_app.sql
\echo '== 106 · supabase/proposals/ops_10_danos_en_aerogeneradores_del_proyecto.sql'
\i supabase/proposals/ops_10_danos_en_aerogeneradores_del_proyecto.sql
\echo '== 107 · supabase/proposals/app_08_kits_de_herramientas.sql'
\i supabase/proposals/app_08_kits_de_herramientas.sql
\echo '== 108 · supabase/proposals/app_09_zonas_de_un_dano.sql'
\i supabase/proposals/app_09_zonas_de_un_dano.sql
\echo '== 109 · supabase/proposals/ops_11_aerogeneradores_con_daños_en_el_proyecto.sql'
\i supabase/proposals/ops_11_aerogeneradores_con_daños_en_el_proyecto.sql
\echo '== 109b · supabase/proposals/fn_01_alta_y_baja_de_cuentas.sql'
\i supabase/proposals/fn_01_alta_y_baja_de_cuentas.sql
\echo '== 110-112 · pasos puntuales'
\i docker/local-db/nube/pasos_110_112.sql
\if :nube
\echo '== 111 · pg_cron'
\i docker/local-db/nube/paso_111_pg_cron.sql
\endif
\echo '== 113 · supabase/proposals/nube_99_limpieza_de_datos.sql'
\i supabase/proposals/nube_99_limpieza_de_datos.sql
NOTIFY pgrst, 'reload schema';
\echo '== CADENA COMPLETA'
