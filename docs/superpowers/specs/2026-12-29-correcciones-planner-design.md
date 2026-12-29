# Correcciones del planner (29-dic-2026) — diseño

Rama: `planner` (solo vista del planner). Origen: nota a mano «Correcciones de planner» del usuario, 29-dic. Aprobado el
29-dic con la regla de «fechas que se cruzan» y el diseño de abajo («Fechas que se cruzan, hazlo así»).

## Intención

Tres correcciones al asistente de proyecto que el planner encontró al usarlo:

1. **Servicio con búsqueda.** Hoy el servicio se elige de un `<select>` de ~110 opciones. El planner quiere escribir parte
   del nombre, ver lo que escribe y que la lista se reduzca.
2. **Un técnico no puede estar en 2 proyectos al mismo tiempo.** Hoy nada lo impide (ni la pantalla ni la base): el paso 4
   solo distingue si el técnico está en *este* proyecto.
3. **«Borrador» si no se da clic en «Terminar».** En Palas el proyecto se guarda al pasar del paso 4 al 5 y ya queda en
   Planeación (y en la cola de Comercial) aunque el planner no haya terminado. Debe quedar como Borrador hasta «Terminar».

## Decisiones del usuario

- «Al mismo tiempo» = **las fechas de los proyectos se cruzan** (un técnico puede estar en uno de enero y otro de marzo).
- El diseño propuesto se aprobó completo, incluidas estas llamadas mías:
  - El **Parque** del paso 2 también lleva búsqueda (83 opciones).
  - Los proyectos **concluidos o cancelados no cuentan** para el choque; los **borradores sí cuentan**.
  - En el paso 4 el técnico ocupado se ve como «En PE-0001-26 · 4–8 ene» y **no se puede arrastrar** a un equipo.
  - **La base también lo rechaza**, por si se intenta por otro camino.
  - Borrador: al guardar en el paso 4 (Palas) queda «Borrador»; «Terminar» lo pasa a «Planeación» y entonces le llega a
    Comercial. En la lista se ve con etiqueta «Borrador» y **no entra a la cola de Comercial**. Un proyecto ya terminado
    **no regresa** a borrador al editarlo. **Mantenimiento no cambia** («Enviar a planeación» ya lo termina en el paso 4).

## Metas / no metas / anti-metas

- Metas: las tres correcciones, con la base como autoridad de las reglas 2 y 3, y pruebas (vitest + prueba SQL).
- No metas: varios roles por cuenta; reglas de vacaciones/permisos de RH contra proyectos; la app de campo; otras vistas.
- Anti-metas: bloquear proyectos que ya existen con técnicos repetidos (solo se reportan); dejar ver datos de proyectos de
  otra línea al planner más allá del código y las fechas del choque.

## Enfoques considerados

- **Borrador.** (a) nuevo valor `workflow_state = 'BORRADOR'` — elegido: la columna es texto libre, la cola de Comercial
  (ops_05: `POR_APROBAR_COMERCIAL` o `EN_PLANEACION` sin motivo) ya lo deja fuera sin tocarla, y `decide_commercial_approval`
  lo rechaza por estado. (b) columna nueva `is_draft` — descartada: duplica el estado y obliga a tocar la cola y el guard.
- **Choque de técnicos.** (a) solo en pantalla — descartado: la regla se rompe por otro camino. (b) restricción EXCLUDE —
  imposible: las fechas están en `projects_backoffice` y los técnicos en `project_technicians`. (c) disparadores en ambas
  tablas + RPC de consulta para el paso 4 — elegido.
- **Búsqueda.** Componente reutilizable de combobox accesible (no hay ninguno en `src/components`); sin dependencias nuevas.

## Diseño

### 1. Servicio y Parque con búsqueda (front)

- Componente nuevo `src/components/ui/SearchableSelect.jsx`: campo de texto con lista filtrada debajo (coincidencia sin
  distinguir mayúsculas ni acentos, por subcadena), ARIA de combobox (`role="combobox"`, `aria-expanded`,
  `aria-activedescendant`, lista `role="listbox"`), teclado (↑ ↓ Enter Esc), al elegir muestra el nombre elegido; mensaje
  «Sin coincidencias». Textos con `tx()`; colores con tokens (entra a MIGRATED_FILES de `no-raw-colors`).
- Reemplaza el `<select>` de **Servicio** (paso 1) y de **Parque** (paso 2) del asistente; mismo valor (id) y mismas
  validaciones que hoy.

### 2. Un técnico no puede estar en dos proyectos con fechas cruzadas

- **Regla (base):** un colaborador no puede estar activo (`project_technicians.is_active`) en dos proyectos *vigentes* cuyos
  rangos `[start_date, end_date]` (inclusivos) se crucen. Vigente = `is_active` y `status` no en (`finalizado`,
  `cancelado`, `rechazado`) y sin `archived_type`. Los borradores cuentan. Si a cualquiera de los dos le falta una fecha, no
  hay choque (mi llamada: no se puede saber).
- **Disparadores:** (a) en `project_technicians` al insertar o activar/cambiar de proyecto; (b) en `projects_backoffice` al
  cambiar `start_date`, `end_date`, `status`, `is_active` o `archived_type` (comprueba sus técnicos activos). Error
  `23P01` con mensaje que nombra al técnico y el código y fechas del otro proyecto. Candado por colaborador
  (`pg_advisory_xact_lock`) para dos altas simultáneas.
- **Consulta para el paso 4:** RPC `SECURITY DEFINER` `public.technicians_busy(p_project uuid, p_start date, p_end date)` →
  `collaborator_id, project_code, start_date, end_date` de los choques, excluyendo `p_project`. Solo para quien puede crear
  o editar proyectos (mismo permiso que el asistente); devuelve solo código y fechas, no otros datos del proyecto.
- **Pantalla (paso 4):** la bolsa de técnicos marca al ocupado con «En PE-XXXX-AA · 4–8 ene», no se puede arrastrar y el
  filtro «Disponibles» no lo cuenta. Si cambian las fechas en el paso 3, se vuelve a consultar. Si al guardar la base
  rechaza (otra persona lo asignó antes), se muestra su mensaje.
- **Datos que ya existen:** la propuesta reporta en NOTICE los choques actuales y no los corrige.

### 3. Borrador hasta «Terminar» (Palas)

- Alta desde el asistente en línea **Palas**: `workflow_state = 'BORRADOR'` (Mantenimiento sigue en `EN_PLANEACION`).
- «Terminar» (paso 5): si el proyecto está en `BORRADOR`, pasa a `EN_PLANEACION`; si no, no cambia nada.
- Editar un proyecto que ya no es borrador no lo regresa a borrador. Editar un borrador lo deja en borrador hasta
  «Terminar».
- Lista de proyectos y detalle: etiqueta/estado «Borrador» cuando `workflow_state = 'BORRADOR'` (en el detalle, el primer
  paso de la línea de tiempo dice «Borrador»). Sigue apareciendo en la sección de planeados.
- Base: el guard de ops_05 ya impide saltar a `APROBADO`; se agrega que de `BORRADOR` solo se pase a `EN_PLANEACION`.

### 4. Descartar borrador (respuesta del usuario tras la revisión, 29-dic)

- Un borrador olvidado aparta a sus técnicos. Mientras el proyecto está en `BORRADOR`, quien puede editarlo ve el botón
  **«Descartar borrador»** en el detalle (con confirmación). Lo borra por completo: proyecto, aerogeneradores, equipos,
  técnicos y los daños capturados en el paso 5 (nadie los trabajó). Lo hace un RPC `SECURITY DEFINER` que solo actúa si el
  proyecto sigue en `BORRADOR` y no tiene trabajo de campo (avances, procesos, fotos de reparación); si lo tiene, se niega.

### 5. Llamadas mías tras la revisión del constructor (29-dic)

- **Botón secundario del paso 4 en Palas** («Enviar a planeación» en el alta): **termina** el proyecto (`EN_PLANEACION`),
  igual que «Terminar» del paso 5; es la forma de terminar sin capturar daños. «Guardar y seguir con daños» lo deja en
  `BORRADOR`.
- **Editar un borrador:** el botón secundario del paso 4 dice «Enviar a planeación» (no «Guardar cambios») y termina; el
  paso 5 siempre se puede abrir y «Terminar» termina. Salir sin terminar lo deja en borrador.
- **Quién termina o descarta:** cualquiera que pueda editar ese proyecto (las mismas reglas que el asistente hoy).
- **Salidas de `BORRADOR`:** solo a `EN_PLANEACION` (terminar) o desaparecer (descartar). No se pausa ni se cancela un
  borrador.
- **Vigente para el choque:** `is_active`, `status` en (`planificacion`, `programado`, `en_ejecucion`, `pausado`) y
  `archived_type` nulo. Un proyecto pausado cuenta (sus técnicos siguen apartados en esas fechas).
- **El disparador de `projects_backoffice` solo actúa si cambian** fechas, `status`, `is_active` o `archived_type`, y solo
  rechaza choques **nuevos** (los que ya existían antes del cambio no bloquean ediciones que no los empeoran).
- **Orden en `updateProject`:** primero se quitan los técnicos que salen, después se actualiza el proyecto y al final se
  agregan los nuevos; antes de guardar, el asistente consulta `technicians_busy` con las fechas nuevas para avisar sin
  llegar al error de la base.
- **`technicians_busy`:** acepta `p_project` nulo (alta); la llama quien tenga el permiso con el que hoy se crean y editan
  proyectos (el mismo que revisan las políticas de `projects_backoffice`).

## Restricciones

- Propuestas SQL en `supabase/proposals/` con prueba `docker/local-db/tests/NN_*.sql` (BEGIN…ROLLBACK); primero en Docker,
  la nube de pruebas solo con aprobación del usuario.
- Front: `tx()` + `literals.en.json`, archivos en `FILES` del i18n test, sin colores crudos.
- Solo vista del planner; nada se sube a la repo hasta cerrar el apartado.

## Lo que queda al constructor

Nombres internos de funciones y disparadores, la forma exacta del componente y el texto de los mensajes (en el tono del
portal).
