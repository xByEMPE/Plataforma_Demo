# Migración a Supabase de pruebas (29-dic)
- Respaldo: docker/local-db/backups/nube_pruebas_antes_migracion_20261229.dump (17.8 MB, completo).
- Orden: docs/MIGRACION_NUBE_PRUEBAS.md (a72ddd0): 109 archivos + 3 pasos.
- Decisión usuario: limpiezas (per_02, rh_13, alm_05, rh_05) igual que en Docker.
- Ensayo general en curso (contenedor avances-ensayo-db; reporte docs/ENSAYO_MIGRACION_NUBE.md).
- Pendiente decidir: rol de cada cuenta real; Edge Functions admin-create-staff-user/admin-delete-user (no están en el repo).
- Edge Functions (usuario: se pasan también): nube tiene solo admin-change-user-email (v5). Repo: admin-change-user-email, notify-inspection-complete, send-notification-emails. Escribiendo admin-create-staff-user y admin-delete-user (subagente). Desplegar las 5 tras la migración; secretos de correo los pone el usuario.
- Edge Functions alta/baja escritas (8e0f5e4) + fn_01 (aplicada en Docker, prueba 99). Revisión en curso. Prueba 57 (rol_04) falla en T4 en Docker (ajena; revisar).
- Ensayo 1 (b36fd58): 109 pasos, 6 fallas (80_verificar, base_02, per_09, rol_04, per_10, per_12) por diferencias de la nube vieja. Datos: collaborators 259→75, project_technicians 2388→1162, repair_material_usage 19340→8433, job_positions 57→37, user_profiles 5→2; 98 códigos renumerados; 73 daños con aerogenerador de otro parque.
- Decisiones usuario: collaborators legible por todo el personal (como Docker); certificates privada como Docker.
- Segunda corrida en curso con pasos previos nube_00_* y variantes de verificación.
- Revisión de seguridad de las Edge Functions: Approved; ronda de mejoras (try/catch, errores de Auth, IP, rollback auditado, reglas en finalize, 401) en curso antes de desplegar. Observación para el usuario: ti_dev puede crear hr_admin (que sí borra usuarios) — ya era así en Docker.
- Decisión usuario (29-dic): en la nube conservar solo colaboradores, materiales, catálogo de herramientas, daños registrados (+sus proyectos) y catálogos de daño, puestos, parques y máquinas, servicios, componentes, clientes, inspección con drones; borrar lo demás y las 5 cuentas. Paso final nube_99_limpieza_de_datos.sql (en ensayo).
- Corrección usuario: se CONSERVAN fotos de reparación, procesos y consumos (detalle de los daños).

## 29-dic 18:17 UTC — APLICADO en la nube
Cadena completa sin errores (bitácora backups/cadena_nube_20261229_1800.log, respaldo nube_pruebas_antes_cadena_20261229_1800.dump). Esquema = ensayo. Siguen: Edge Functions (5), secretos, cuentas nuevas, quitar contenedor avances-ensayo-db.
29-dic 19:08 UTC: Edge Functions publicadas; cuenta Master Dev creada y verificada (ti_lead). Pendiente: secretos del panel, quitar avances-ensayo-db.
29-dic: contenedor avances-ensayo-db y su volumen borrados (aprobado por el usuario). Respaldos de la nube siguen en docker/local-db/backups/.
29-dic 20:34 UTC: ALLOWED_ORIGINS=localhost:5175 verificado (CORS ok en 4 funciones); SMTP verificado: notify-inspection-complete v3 envió 1 correo (200). send-notification-emails con el arreglo de service_role aún sin publicar.
