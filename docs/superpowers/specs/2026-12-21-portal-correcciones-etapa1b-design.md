# Etapa 1b de correcciones del portal — paneles por rol, cliente e inspecciones

**Fecha:** 2026-12-21 · **Rama:** `feat/portal-etapa1` (se suma a la etapa 1, aún sin unir) · **Base:** Docker local (`avances-norm-db`), nunca la nube.

## Por qué

El usuario probó la etapa 1 con cada rol en el portal local y encontró que varios paneles no sirven para el trabajo de ese rol: el cliente ve estados internos, los roles de Palas ya no ven lo capturado en las inspecciones, y la mayoría de los recuadros de «Mi panel» son «En desarrollo». El objetivo sigue siendo probar el flujo de la plataforma en Docker antes de llevarlo a la base de pruebas en la nube y luego a producción.

## Lo que se encontró (estado actual)

- `Mi panel` toma su contenido de `PANEL_BY_ROLE` (`src/pages/panel/panelSections.js`). Un rol sin entrada (hse_aux, almacen) cae en `MapDashboard`, el panel del cliente. Casi todos los recuadros son `placeholder(id)` (`sectionRegistry.jsx`).
- Comercial: la cola «Esperando aprobación» (`CommercialQueueSection.jsx`) lista `projects_backoffice` en `planificacion/programado` con `workflow_state IN (POR_APROBAR_COMERCIAL, EN_PLANEACION)` y `commercial_approved_at IS NULL`. Llegan ahí los proyectos que alguien crea en el asistente (queda `EN_PLANEACION`) y los heredados en `POR_APROBAR_COMERCIAL`. No hay aviso. Aprobar y Rechazar llaman a `notDeveloped()`: no guardan. El permiso `projects:approve_commercial` existe y lo tiene comercial; ninguna función lo usa.
- «Pendientes de carga» (`/documentacion/pendientes`) y el recuadro «Evidencia documental por confirmar» son el mismo placeholder. RH ve el menú porque `SECTION_PERMISSIONS.docpend = 'documents:read'`, permiso que tiene para Colaboradores y Drive.
- El dato real del gestor documental ya existe (hse_01): `project_technicians.access_status` (`PENDIENTE_DOCUMENTOS → ENVIADO_CLIENTE → LIBERADO | RECHAZADO`), `access_status_note`, `client_docs_due_on` (fecha límite del cliente), y `technician_access_fitness(project)` (apto por requisito). Solo el gestor documental mueve el estatus (trigger `guard_technician_access`).
- HSE: «pendientes de recabar del mes» y «Cumplimiento mensual» son placeholders del mismo dato. Los registros de la app están en `hse_submissions` (project_id, team_id, template_id, report_date, period, voided). Las plantillas (`hse_form_templates`) tienen frecuencia: DAILY (PLATICA, PT, JSA_AST, SIGNOS_VITALES), PER_TOWER (CABECERA solo en cuerdas, LOTO), MONTHLY con `due_day` 6 (BOTIQUIN, CUERDA, EPP, EXTINTOR, VEHICULO), ON_DEMAND (REEMPLAZO_EPP). `private.kpi_seg_06` ya calcula lo esperado contra lo entregado por equipo y día.
- Almacén: `material_weekly_control` (vista) da por equipo, material y semana ISO lo recibido, enviado y consumido. El equipo se liga al proyecto por `project_technicians.team_id`.
- Inspecciones: lo capturado (mapa, fotos, daños) vive en las tablas viejas (`projects`, `turbines`, `blades`, `captures`, `findings`) y se ve en `/report-viewer/:projectId/:turbineName`. Hoy solo se llega por «Ver mapa» de las filas de dron en Proyectos. Los menús «Inspecciones de Palas» (`/projects`, CRUD de proyectos viejos) e «Inspecciones LPS» (`/capture`, solo captura) no muestran datos. **No existe visor LPS**: la página vieja enlazaba a `/lps-viewer`, ruta que nunca existió. Los datos LPS están en `turbines.lps_data` (jsonb).
- Cliente: ve grupos y estados internos (`lifecycleOf`, `StatusPill`). Lo que puede ver de reparaciones ya lo limita la base: `private.visible_damage_ids()` le da los daños de sus proyectos que están liberados (`private.repair_released`: daño `finalizado` con firma de `calidad`, o informe ACEPTADO).

## Decisiones

Del usuario (21-dic): lo pedido por rol en su mensaje. Por omisión, aceptadas con «Yes, go ahead»:

1. «Aprobado por Calidad» = daño liberado según `private.repair_released` (finalizado con firma de Calidad).
2. Visor LPS: se hace nuevo y sencillo, porque nunca existió.
3. Gestor documental: el recuadro usa el estatus de acceso de los técnicos (decisión mía tras encontrar el dato de hse_01).
4. Comercial, Rechazar = devolver a planeación con motivo (el proyecto no se cancela); el planner del proyecto recibe aviso en la campana. Aprobar = `workflow_state = 'APROBADO'` y `commercial_approved_at = now()`.
5. Un rol sin panel propio ve un panel neutro, nunca el del cliente.

Del usuario (22-dic), sobre las preguntas abiertas de la guía de entrega:

6. Al editar un proyecto (también en ejecución) se pueden cambiar los técnicos (sección H).
7. Se arranca desde cero: los datos de la plataforma anterior no se muestran y un proyecto no lleva el nombre del técnico ni del
   equipo. La base de Docker ya se vació (21-dic); no hay nombres heredados que limpiar.
8. El cliente no ve comentarios, motivos de rechazo ni ninguna actividad interna (supervisor, planners, calidad, HSE…). Se limita
   en la base, no solo en pantalla (sección A, último punto).
9. Se corrige en esta etapa que el asistente no llene la línea de servicio (sección I).
10. (22-dic, tras la revisión final) La decisión 8 también cubre las tablas de inspección de la plataforma anterior (`projects`,
    `turbines`, `blades`, `captures`, `findings`): el cliente no recibe nombres ni correos del personal ni aerogeneradores sin
    aprobar, y se limita en la base (propuesta per_12, plan `plans/2026-12-22-per-12-inspecciones-cliente.md`).

## Alcance

### A. Cliente en Proyectos
- Lista única «Mis proyectos», sin grupos, contadores por estado, columnas Estado/Línea/Horas ni filtros internos. Columnas: Código, Proyecto, Parque, Avance. Incluye las inspecciones heredadas de su empresa, sin pill de estado.
- Detalle del proyecto para el cliente: sin stepper ni etiqueta de estado. Secciones: Avance; Reparaciones (daños del proyecto que la base le deja ver: total y liberados); Informes aprobados por Calidad (lista de daños liberados con fecha y aerogenerador).
- Portal de Reportes: sin `StatusTag` para el cliente.
- «Reparaciones publicadas» deja de usar la maqueta para el cliente: lista los daños liberados de sus proyectos, agrupados por proyecto.
- **Solo columnas permitidas (decisión 8).** El cliente deja de leer `projects_backoffice` y los daños completos: se le quitan sus
  políticas SELECT directas y lee vistas con columnas permitidas. Proyecto: código, nombre, empresa, parque, servicio, fechas
  plan/real y avance. Daño liberado: aerogenerador, pala, ubicación, tipo, fecha de liberación y fotos. Nunca: `comments`,
  `return_reason`, `rejection_*`, `workflow_state`, responsables, notas de firmas o de revisión, ni bitácoras. La prueba SQL
  comprueba, como el cliente, que esas columnas no le llegan por ningún camino (tabla, vista, embebido o RPC).

### B. Datos de inspección para Planner Palas, Coordinador Palas y Supervisor
- Componente único de datos de inspección: mapa de aerogeneradores con su estado, y por aerogenerador el enlace al visor de daños y fotos (`/report-viewer`) en dron, o a la vista LPS nueva en LPS.
- Vista LPS nueva (`/lps-viewer/:projectId/:turbineName`): datos de `turbines.lps_data` del aerogenerador (mediciones como `resistencia_ohm` y lo que traiga el jsonb, mostrado como pares etiqueta–valor) y sus fotos si las hay. Mismo control de acceso que `/report-viewer`.
- Se muestra en tres lugares: la fila de inspección en Proyectos (dron y LPS), y al elegir un proyecto en «Inspecciones de Palas» y en «Inspecciones LPS».
- Verificar que esos tres roles tengan `inspections:read` y `menu:projects`; si falta, se agrega en la propuesta SQL.

### C. Comercial
- Cola más ancha con el nombre completo del proyecto (sin truncar), cliente y parque; el código como dato secundario.
- RPC `public.decide_commercial_approval(p_project uuid, p_approve boolean, p_reason text)`, SECURITY DEFINER, exige `projects:approve_commercial` y que el proyecto esté en la cola. Aprobar: `APROBADO` + `commercial_approved_at`. Rechazar: motivo obligatorio, `workflow_state = 'EN_PLANEACION'`, `return_reason = p_reason`, aviso al `planner_id`. El proyecto sale de la cola.

### D. Gestor documental (y RH)
- Se quita el menú y la ruta «Pendientes de carga» y `SECTION_PERMISSIONS.docpend`. RH deja de verlo.
- El recuadro «Evidencia documental por confirmar» de Mi panel lista, por proyecto programado o en ejecución, los técnicos activos cuyo acceso no está liberado (sin estatus = pendiente de documentos): nombre, estatus, apto o no apto (`technician_access_fitness`), fecha límite del cliente (resaltada si vence en 3 días o menos o ya venció). Acción para mover el estatus (enviar al cliente, liberar, rechazar con nota) con el flujo que ya permite la base.

### E. HSE y hse_aux
- hse_aux usa el mismo panel que hse.
- «Pendientes de recabar» muestra, por proyecto en ejecución, qué formatos faltan y de qué fechas, del día 1 del mes a ayer: diarios por equipo y día laborable, por torre según la lógica de `kpi_seg_06`, y mensuales vencidos tras su `due_day`. Ordenado por proyecto con más faltantes. Se calcula con una RPC nueva que reutiliza la lógica de `kpi_seg_06`.
- «Cumplimiento mensual» queda como está (fuera de alcance).

### F. Almacén
- Panel propio: por proyecto activo (equipo ligado por `project_technicians`), la semana ISO actual por defecto con selector de semana: material, recibido, enviado, consumido; y los avisos de sobreconsumo de esa semana.

### G. Panel neutro
- `MyPanelPage` sin entrada para el rol muestra un panel neutro («Sin pendientes para tu rol») en lugar de `MapDashboard`.

### H. Técnicos al editar un proyecto (decisión 6)
- La edición permite agregar y quitar técnicos y moverlos de equipo, también con el proyecto en ejecución. Quitar guarda la fecha
  de fin (como en la etapa 1); volver a agregar la limpia. Un proyecto concluido sigue en solo lectura.
- El flujo de reemplazo de personal sigue existiendo para quien lo use; editar no lo exige.

### I. Línea de servicio en el asistente (decisión 9)
- El asistente guarda `service_line` (PALAS o MANTENIMIENTO) según la categoría del servicio elegido, para que el proyecto nuevo
  aparezca a planners y supervisores de esa línea. La edición la recalcula si cambia el servicio.
- El asistente no agrega el nombre del técnico ni del equipo al nombre del proyecto (decisión 7).

### Datos de prueba
- Ampliar el seed ficticio para que cada panel tenga qué mostrar: registros HSE con huecos, estatus de acceso variados con fechas límite, movimientos de material en la semana, daños liberados para el cliente, y una inspección LPS con `lps_data`.

## Respuestas a la revisión del constructor (decisiones mías, marcadas para que el usuario las revise)
1. **Ida y vuelta del rechazo comercial (mi decisión):** la cola excluye los proyectos con `return_reason` no vacío. Al rechazar queda `EN_PLANEACION` con el motivo; la página de edición muestra «Devuelto por comercial: <motivo>», y al guardar la edición se limpia `return_reason` y el proyecto vuelve a la cola. No hay botón «Reenviar» aparte.
2. **Proyecto ↔ inspección (mi decisión):** no se crea enlace. Las inspecciones siguen siendo filas propias en Proyectos, como se aprobó en la etapa 1. Para el cliente salen como filas de «Mis proyectos» con su mapa e informes. El detalle de un proyecto del backoffice no lleva sección de inspecciones; sí lleva Avance, Reparaciones e Informes aprobados.
3. **Sobreconsumo (ya resuelto en la base):** son los avisos que crea el trigger `notify_material_overuse` sobre `repair_material_consumptions`. El panel muestra los de la semana elegida.
4. **Inspecciones del cliente (ya resuelto en la base):** la RLS de las tablas viejas (`private.readable_project_ids`) solo le da al cliente los proyectos que tiene en `project_access`. El filtro por nombre del front es adicional, no la protección. Al abrir una fila ve el mapa con los aerogeneradores aprobados y su informe, como hoy.
5. **Qué inspecciones ven los roles de Palas (mi decisión):** todas las que la base les deja leer (personal con `inspections:read`), como hoy.
6. **Quién ve la evidencia documental (mi decisión):** solo el gestor documental, en su Mi panel, y es quien mueve el estatus.

## Fuera de alcance
- Cuadrícula de Cumplimiento mensual, Excel de almacén (etapa 2), informe PDF de reparación (etapa 3), Gantt (etapa 4).

## Restricciones
- Cambios de base solo como propuesta en `supabase/proposals/` con prueba en `docker/local-db/tests/` (siguiente número: 78), aplicada en Docker; nunca en la nube.
- Front: React + Vite, Vitest + RTL; cada cambio con su prueba; lint y build sin errores.
- No se une ni se sube la rama sin el sí del usuario.

## Para el constructor
- Diseño visual de cada recuadro: seguir los componentes existentes de `DashboardTemplate` y `ReviewQueueTemplate`.
- Forma exacta de la RPC de pendientes HSE (columnas de salida) y si se hace vista o función.
