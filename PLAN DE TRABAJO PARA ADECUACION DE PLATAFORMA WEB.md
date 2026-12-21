# **PLAN DE TRABAJO PARA ADECUACION DE PLATAFORMA WEB.** 

**Giro de la empresa:** Control operativo de servicios de proyectos eólicos, mantenimiento de aerogenerador, inspecciones y reparación de palas. 

# **Objetivo de la empresa** 

Optimizar la disponibilidad técnica la vida útil de los activos eólicos de sus clientes, reduciendo costos operativos y garantizando el cumplimiento normativo de las instalaciones. 

# **Misión** 

Transformar la gestión de energía renovable mediante un ecosistema integrador que combina monitorización 24/7, inteligencia artificial propietaria y ejecución técnica experta, garantizando certidumbre operativa y rentabilidad. 

# **Visión** 

Ser el integrador tecnológico líder que transforma el mantenimiento en una ventaja estratégica mediante un ecosistema de inteligencia operativa. 

# **Ubicación** 

Carretera Panamericana S/N, C.P. 70102, La Ventosa, Heroica Ciudad de Juchitán de Zaragoza, Oaxaca, México 

# **Datos básicos de la empresa** 

- **Año de fundación:** 2 de marzo de 2016 

- **Tipo de empresa:** Empresa privada 

- **Número de empleados:** Aproximadamente entre 50 y 100 colaboradores. 

- **Productos (y servicios) principales:** 

- Inspección avanzada de aerogeneradores mediante drones, robótica interna e inteligencia artificial propietaria ( **ADA IA** ). 

- Reparación, limpieza integral y balanceo de palas de aerogeneradores. 

- Mantenimiento preventivo y correctivo (grandes correctivos, reemplazo de componentes, service) 

- Instalación, inspección y certificación de elevadores de acceso, escaleras, líneas de vida (sistemas anticaídas) y sistemas de protección contra rayos (LPS / _Shock Tape_ ). 

- Plataformas tecnológicas en la nube para monitoreo 24/7 y trazabilidad de proyectos ( **VND Blade Platform** ). 

**1.** 

# **PROPÓSITO, ALCANCE Y ESTADO DEL SISTEMA** 

# **Propósito y Propuesta de Valor** 

**Blade Platform** tiene como propósito constituirse como un **Centro de Gestión de Operaciones Eólicas Asistidas por Inteligencia Artificial** . El sistema está diseñado para erradicar la dispersión de información operativa, mitigar los tiempos de respuesta prolongados ante contingencias y garantizar la visibilidad transversal entre las distintas áreas de la organización. 

Su propuesta de valor radica en la convergencia entre la supervisión operativa tradicional y la asistencia mediante agentes de inteligencia artificial, lo cual permite estandarizar la administración por proyecto, optimizar el análisis de datos en tiempo real y asegurar la trazabilidad integral en la toma de decisiones. 

# **Alcance Funcional del Sistema** 

El alcance operativo y funcional de la plataforma comprende los siguientes ejes rectores: 

- **Supervisión y control:** Monitoreo continuo de las actividades operativas para verificar el grado de avance, el cumplimiento normativo y el estado general de los activos. 

- **Planificación y programación:** Estructuración, asignación y calendarización de tareas y mantenimientos operativos. 

- **Coordinación interdepartamental:** Articulación y flujo de comunicación estandarizado entre las diversas áreas técnicas y administrativas involucradas. 

- **Gestión de indicadores clave de desempeño (KPI):** Medición, seguimiento y evaluación de métricas críticas segmentadas por proyecto. 

- **Gestión de incidencias y escalamiento:** Registro sistematizado, atención oportuna y protocolos de escalamiento jerárquico ante desviaciones o fallas operativas. 

- **Mejora continua y generación de reportes:** Emisión de informes ejecutivos y técnicos orientados a la retroalimentación y optimización constante de los procesos. 

- **Integración de agentes multimodales:** Incorporación de capacidades de inteligencia artificial aptas para procesar e interactuar mediante múltiples formatos de datos (texto, documentos, registros estructurados, entre otros). 

- **Gestión documental:** Repositorio centralizado que habilita la carga, consulta estructurada y descarga controlada de documentación técnica y operativa. 

# **Estado Actual y Hoja de Ruta del Proyecto** 

**Estado Operativo Vigente:** En su versión productiva actual, **Blade Platform** opera como un portal especializado de gestión y entrega técnica orientado exclusivamente a los servicios de inspección de palas eólicas. Su cobertura funcional comprende el ciclo esencial del servicio técnico: alta y estructuración de proyectos de inspección, procesamiento, análisis y visualización de hallazgos, así como la liberación controlada de informes finales a través de un portal de acceso exclusivo para el cliente. 

**Evolución Estratégica:** El sistema se encuentra en proceso de transición arquitectónica y funcional para evolucionar de una herramienta departamental especializada hacia un ecosistema integral de gestión operativa (ERP interno) asistido por inteligencia artificial. Esta expansión tiene como objetivo centralizar la totalidad de la operación corporativa en un entorno unificado, ampliando sus capacidades hacia la administración multiproyecto, el seguimiento continuo de avances operativos (mediante reportería diaria y semanal) y el control administrativo transversal de departamentos estratégicos como Recursos Humanos (RH), Calidad y Seguridad, Salud y Medio Ambiente (HSE). 

Departamentos y roles: 

TI: Líder de desarrollo y desarrollador HSE: Seguridad Calidad: calidad 

Operativo: Planner Palas, Planners Mantenimiento, Supervisor, Coordinador de palas, Gestor documental Técnico Operativo: Reparador, auxiliar. 

El objetivo es un portal web que muestre únicamente el contenido de interés dependiendo del departamento y rol asignado. 

Otros roles no pueden ver el contenido de otros. 

Descripción de que debe tener cada departamento y rol: 

TI: Líder de desarrollo acceso a todo el sistema y edición. Desarrollador, acceso a todo el sistema, pero bajo aprobación de Líder de desarrollo. A estos dos únicamente les debe aparecer una sección de Tickets, que es donde cada usuario reporta algún problema en el sistema y poder dar solución y cerrar los tickets. 

Mantener el módulo de auditoría y registros para ambos roles. 

Operativo: 

# **PLANNER PALAS Y MANTENIMIENTO, SUPERVISOR Y COORDINADOR DE PALAS:** 

**Panel principal (planner de palas y mantenimiento):** donde muestre avances de los proyectos, reportes diarios pendientes de cada proyecto con su o sus equipos asignados y si es inicio de semana (Lunes) mostrar reportes semanales pendientes de revisión para su posterior compartido con el equipo correspondiente dependiendo de que planner es: mantenimiento solo debe ver la info de aquellos servicios catalogados como mantenimiento, palas solo debe ver su info de proyectos catalogados como palas. 

**Sección Proyectos (planners, supervisor)** donde se puedan crear nuevos proyectos de palas, reparación, inspecciones externas, internas, LPS, u otro servicio que este ligado a palas (Existe un catálogo de servicios). Aquí se debe unificar el apartado de Inspecciones de palas, para que dentro de Proyectos, aquí se muestre todos aquellos activos, planeados y concluidos. 

Primero deben aparecer los activos, luego los planeados y al final los concluidos. Para la creación de un nuevo proyecto, se debe incluir un código para cada proyecto nuevo aleatorio, una fecha de inicio, fecha fin, Parque eólico, Ubicación, Cliente, Modelo de máquina, Encargado del parque, Supervisor interno, Planner, coordinador, técnicos asignados al proyecto, que servicio es (Mantenimiento o Palas), Cuantas wtg asignadas. Cuando ya exista un proyecto, se debe enlistar debajo, al crear nuevo proyecto debe ser por medio de un botón, se debe cuidar que mientras se esté editando o guardando, no se pierda la información capturada en el momento por si se va la luz o internet. 

Cuando ya se cree el proyecto se debe agregar a la lista que debe aparecer en esa sección, con información previa como el nombre del proyecto, cliente, parque eólico, técnicos asignados, sumatoria de horas trabajadas por día anterior, y luego sumatoria de horas por semana. Cuando se entre al proyecto se debe poder visualizar lo siguiente: la información del proyecto, información de los reportes diarios que el técnico encargado o líder de equipo carga por medio de la app (aún bajo desarrollo), una sección de reporte semanal, donde se haga la sumatoria de horas de acuerdo a cada concepto y multiplicarlo por la cantidad de técnicos asignados. Poder descargar los reportes diarios y semanales correspondientes. Poder agregar comentarios y que se plasmen en el reporte diario o semanal dependiendo cual se quiera editar y se muestre correctamente lo capturado y enviado por la app al portal, incluyendo las fotos de evidencias. 

Los nuevos proyectos deben solicitar confirmación y evidencia al gestor documental que la documentación de personal técnico, documentación de vehículos, certificaciones, etc. haya sigo cargada y compartida con el cliente para poder llevar un control de cada proyecto. Básicamente el flujo será, planeación, si se confirma por comercial se debe cambiar el estado a aprobado para dar paso a carga documental, luego movilización en base a las fechas posterior a aprobación (15 días como máximo) al confirmar los técnicos estar en sitio ahora el proyecto pasa a ejecución o En progreso. Esto aplica para lo nuevo que se cree, información vieja no debe alterarse. 

**Planeación:** sección donde las planner puedan crear planeaciones de tiempo en base a la información compartida con el cliente, y plasmarlo en el Gantt, así sea  de mantenimiento o palas. 

Poder descargar esas planeaciones en PDF 

**Inspecciones de palas (exclusivo para planner palas, supervisor, coordinador de** 

**palas** ): es una sección que ya está trabajada y funcional, aquí únicamente se muestra la info de las inspecciones realizadas por drone y el análisis de las inspecciones, aquí se genera los reportes de inspección de cada máquina. 

Ellos pueden editar la información, esta sección igual lo ve el cliente, pero solo es modo 

lectura y descarga de reportes. 

**Portal de reportes diarios y semanales (planner de palas y mantenimiento):** aquí se descarga de manera directa cada reporte diario o semanal de cada proyecto en ejecución en formato pdf. Debe permitir filtrar si es mantenimiento o palas el servicio. 

# **Portal de reportes de inspecciones y reparaciones (coordinador de palas y planner** 

**palas):** aquí se muestra un acceso directo para revisar los procesos de inspecciones y reparaciones que ya estén cargados con info completa y enviada por los técnicos pilotos o reparadores. Coordinador y planner validan y aprueban reportes para que cliente los pueda ver y descargar. 

**Parque eólicos (ambas planners, supervisor, coordinador de palas):** sección donde se ve el listado de parque eólicos de la base de datos y permitir editar uno existente o cargar uno nuevo, manual o por medio de un Excel. 

**Fabricantes (ambas planners, supervisor, coordinador de palas):** sección donde se da de alta fabricantes de aerogeneradores, ya se tiene una lista, poder crear nuevo o editar existentes. 

**Componentes (ambas planners, supervisor, coordinador de palas):** sección donde se da de alta, edite los componentes que existen o agregar nuevos. 

**Clientes ( planners, supervisor)** : registro de clientes nuestros, donde se muestra la lista actual, creación de nuevos o edición de existentes. 

**Materiales (coordinador de palas y planner palas):** registro de materiales con los que se cuentan, edición de existentes y creación de nuevos. 

**Servicios (planners, supervisor):** lugar donde se define el subtipo de servicio, (tipo es Palas y Mantenimiento) filtrarlos a cada tipo en relación al nombre. 

# **COORDINADOR DE PALAS:** 

**Panel principal:** se debe mostrar que reportes de reparación de palas tiene pendiente de revisión y aprobación de su parte. 

Debe status de avance de los proyectos activos y KPI de avances y rendimiento de cada uno de los equipos en cada proyecto, a que se debe el atraso, si van a tiempo de acuerdo a lo planeado, o con retrasos y sus motivos. 

Así como mostrar también el avance de los proyectos de reparaciones de palas e 

inspecciones. 

# **DOCUMENTACION OPERACIONAL:** 

# **Gestor documental:** 

**Panel principal:** mostrar qué proyectos tiene pendiente por confirmar y cargar la evidencia de la carga documental con el cliente, para que el proyecto pueda pasar al siguiente estado. 

Buscar la manera de que el mismo sistema le dé recordatorios de cuando tiene que actualizar cierto documentos para evitar paralizaciones por incumplimiento documental. Acceso a pestanas vehículos, colaboradores, y que desde el sistema pueda trabajar las carpetas que tiene en un drive y que comparte con el cliente. 

# **CALIDAD:** 

# **Responsable de calidad:** 

Panel principal: se debe mostrar aquellos reportes que el reparador cargue desde su perfil, se debe mostrar en base a lo siguiente: 

Cliente  año  mes  wtg. 

Buscar una manera de poder generar y mostrar KPI considerándolo por semana, a que se debió que x semana hubo más productividad o reparaciones realizadas en comparación con la anterior y detallar el motivo y considerar los siguientes: Medimos y damos seguimiento a cinco indicadores principales de Calidad y SGI, desglosados por cliente, parque eólico y tipo de servicio: Cumplimiento de Plazos (%) Cumplimiento del Sistema de Gestión Integral (SGI) (%) Tasa de Retrabajos (%) Promedio de Evaluación / Calificación del Cliente Cumplimiento en la entrega de informes (%) Estos indicadores se consolidan y se reportan de manera mensual mediante un tablero de control presentado ante Dirección para la toma de decisiones. 

Mostrar estatus actual del proyecto, avances según lo planeado, si se va a tiempo, con retardos, o incluso adelantados. Y se debe de poder incluir el estado en progreso, concluido, pausado (indicando motivo de pausa) finalizado o cancelado. 

incluir el Excel resumen de reparaciones act.xlsx, plasmarlo en el portal bajo una sección llamada Control de calidad por reparaciones, replicar el formato pero que a la vez se actualice en su Excel del drive. 

Trabajar una sección donde se lleve el control de versiones de documentos trabajados y su consulta y descarga. 

# **HSE:** 

# **Responsable de HSE:** 

**Panel principal:** mostrar información de que debe recabar y cargar de los proyectos activos en el mes en curso o crear el del mes nuevo siguiente y registrar los conceptos RS, PT, JSA, SV, marcarlos con una palomita, una tacha o en su defecto NA, o si fue por motivo de STAND BY, esto es del archivo 2025. GS-F05-PLN-SST-02 CALENDARIO SST. 

Se debe crear secciones o pestanas en base a un Excel compartido llamado 2025. GS-F05PLN-SST-02 CALENDARIO SST. 

Cada hoja va a representar una pestana donde se actualiza, agrega o quita la información, por lo que de ese documento serán 6 secciones o pestanas disponibles para HSE. Además de otra sección o pestana bajo el nombre de Control documental HSE. Esto se debe vincular a un link de un drive de su propiedad, cada carpeta representara una subsección dentro de Control Documental HSE y al seleccionarla, mostrar el contenido para que pueda descargar la info requerida. 

# **RH:** 

**Administradora de recursos humanos:** Panel principal, listado de personal con certificaciones, cursos, etc., próximos a vencer. 

Debe tener acceso a colaboradores para gestionar quien sigue activo/contratado en la empresa, quien causo baja, registrar datos personales así como el puesto a cubrir dentro de la empresa, si no existe el puesto debe poder crearlo. 

Debe tener acceso a vehículos. Proyectos, en modo solo lectura. 

Debe poder cargar la documentación de cada personal desde el sistema y guardarse para que quien deba consultar la documentación lo pueda hacer como el caso del gestor documental. 

Una sección donde lleve el control para agendar cursos, exámenes médicos y que personal lo tomara para capturar la información del mismo, enlace, ubicación, fecha y nombre de la actividad y también esa info debe poder verla en el panel principal, que personal tiene curso o exámenes en la semana actual. 

# **TECNICO OPERATIVO** 

# **Reparador de palas y auxiliar:** 

# Informes de reparación: 

Panel de control: donde el reparador o auxiliar ve la información del proyecto ligada y donde realizara la carga del reporte correspondiente del daño trabajado. El portal debe mostrarle el proyecto, poder seleccionarlo, desplegar el listado de máquinas que tiene asignado, y de ahí cada una de las 3 palas, cada pala tiene 

información precargada de que danos se tienen, el técnico busca cual trabajar y empieza a rellenar la información y fotos correspondientes, aquí esta sección se trabaja en complemento con lo que capturo en sitio, pues se tienen pasos a realizar, en el portal solo corrobora o hace modificaciones necesarias, cuando el técnico envíe el reporte, se envía una notificación a Coordinador de palas que el técnico (agregar quien mando el reporte) concluyo y envió para revisión. Esto debe ser prioridad que se debe mostrar en el panel principal del coordinador de palas si tiene reportes pendientes de revisar. 

# **TODO LO ANTERIOR ES EL NUEVO ALCANCE A INTEGRAR A LA PLATAFORMA EXISTENTE.** 

Por lo que se requiere poder analizar la estructura del proyecto, realizar las adecuaciones al portal y cada información que se muestre cambie en base al rol existentes. Analizar la base de datos actual, y ver cómo aplicar las diferentes formas de normalización. 

Buscar que la información actual que se tiene de una base de datos migrada de otro proveedor no se pierda. 

Trabajar la aplicación nativa de Android programada en Kotlin donde se registren las actividades dependiendo si el técnico es mantenimiento o Palas. Así también la sincronización de notificaciones cuando un técnico ha sido asignado a un curso o examen tiene y se vea la información del mismo, enlace, ubicación, fecha y nombre de la actividad 

