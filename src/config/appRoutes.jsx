import React, { Suspense, lazy } from 'react';
import { Navigate } from 'react-router-dom';
import { SECTION_PERMISSIONS } from '@/lib/permissions/catalog';
import Skeleton from '@/components/feedback/Skeleton';
import { usePermissions } from '@/contexts/PermissionsContext';

// Pantalla con carga diferida: no se evalúa (ni su cliente de datos) hasta que se visita la ruta.
const page = (factory, props) => {
  const Page = lazy(factory);
  return (
    <Suspense fallback={<Skeleton lines={6} className="p-8" />}>
      <Page {...props} />
    </Suspense>
  );
};

// Rutas nuevas del spec de front-end por rol. Cada una declara su permiso `modulo:accion` y, mientras su pantalla
// no exista, muestra «En desarrollo» con lo que mostrará. Una pantalla terminada se conecta con `element`.
// (Las rutas existentes —/projects, /reports-portal, /capture, /wtg-generator, /centro-admin/:id,
// /dev/auditoria— conservan su guard en App.jsx.) Una sección del menú y su ruta piden el mismo permiso
// (SECTION_PERMISSIONS): nada de «menú oculto, ruta abierta».
const route = (path, permission, title, description, element) => ({ path, permission, title, description, element });

// «Revisión de reparaciones»: el cliente conserva la vista de solo lectura de lo publicado; quien aprueba trabaja en
// Calidad › Reportes de reparación; el resto del personal (solo lee lo publicado: HSE, reparadores) va al inicio, que
// elige una pantalla que sí puede ver (nunca un 403).
const REVIEW_PAGE = page(() => import('@/pages/operations/review/ClientPublishedRepairsPage'));
const ReviewRoute = () => {
  const { isClient, can } = usePermissions();
  if (isClient) return REVIEW_PAGE;
  return <Navigate to={can(SECTION_PERMISSIONS.calrep) ? '/calidad/reportes/por-revisar' : '/'} replace />;
};

export const APP_ROUTES = Object.freeze([
  // Operaciones
  route('/operaciones/proyectos', SECTION_PERMISSIONS.proyectos, 'Proyectos', 'Lista de proyectos agrupada en Activos, Planeados y Concluidos.',
    page(() => import('@/pages/operations/projects/ProjectsListPage'))),
  route('/operaciones/proyectos/nuevo', 'projects:write', 'Nuevo proyecto', 'Asistente de 4 pasos con autoguardado.',
    page(() => import('@/pages/operations/projects/ProjectWizardPage'))),
  route('/operaciones/proyectos/:id', SECTION_PERMISSIONS.proyectos, 'Detalle de proyecto', 'Información, reportes, documentación y planeación del proyecto.',
    page(() => import('@/pages/operations/projects/ProjectDetailPage'))),
  // Ruta estática: React Router la prefiere sobre /:id/:tab.
  route('/operaciones/proyectos/:id/editar', 'projects:write', 'Editar proyecto', 'Asistente lleno con los datos del proyecto; conserva código y aprobaciones.',
    page(() => import('@/pages/operations/projects/ProjectWizardPage'), { mode: 'edit' })),
  // Declarada antes de /:id/:tab; la prop `tab` gana al parámetro de la URL para mantener resaltada la pestaña.
  route('/operaciones/proyectos/:id/diarios/:reportId', SECTION_PERMISSIONS.proyectos, 'Reporte diario', 'Horas, cuadrilla, hitos y fotos de un reporte diario.',
    page(() => import('@/pages/operations/projects/ProjectDetailPage'), { tab: 'diarios' })),
  route('/operaciones/proyectos/:id/semanal/:weekStart', SECTION_PERMISSIONS.proyectos, 'Reporte semanal', 'Estado, faltantes, horas y nota por equipo de una semana del proyecto.',
    page(() => import('@/pages/operations/projects/ProjectDetailPage'), { tab: 'semanal' })),
  route('/operaciones/proyectos/:id/:tab', SECTION_PERMISSIONS.proyectos, 'Detalle de proyecto', 'Información, reportes, documentación y planeación del proyecto.',
    page(() => import('@/pages/operations/projects/ProjectDetailPage'))),
  route('/operaciones/planeacion', 'planning:read', 'Planeación (Gantt)', 'Barras por actividad y aerogenerador, con exportación a PDF.'),
  route('/operaciones/reportes', 'field_reports:read', 'Reportes diarios y semanales', 'Reportes diarios por semana y proyecto, con los pendientes de cada equipo.',
    page(() => import('@/pages/operations/reports/DailyReportsPage'))),
  // Basta uno de los dos: el cliente lee lo publicado; quien aprueba (Calidad) llega y se redirige a su pantalla
  route('/operaciones/revision', [SECTION_PERMISSIONS.revision, SECTION_PERMISSIONS.calrep], 'Revisión de reparaciones', 'Cola de revisión con vista previa, aprobación y rechazo con motivo.',
    <ReviewRoute />),
  // Comercial
  route('/comercial/aprobaciones', 'projects:approve_commercial', 'Aprobaciones', 'Proyectos en planeación esperando aprobación comercial.'),
  // Documentación
  route('/documentacion/vehiculos', SECTION_PERMISSIONS.docveh, 'Vehículos', 'Documentos y vigencias de los vehículos.'),
  route('/documentacion/colaboradores', 'documents:read', 'Colaboradores', 'Documentos por persona.'),
  route('/documentacion/drive', 'documents:read', 'Drive', 'Carpetas compartidas de documentación.'),
  // Calidad
  route('/calidad/reportes', SECTION_PERMISSIONS.calrep, 'Reportes de reparación', 'Árbol Cliente, Año, Mes y aerogenerador.',
    page(() => import('@/pages/quality/RepairReportsPage'))),
  route('/calidad/reportes/:tab', SECTION_PERMISSIONS.calrep, 'Reportes de reparación', 'Árbol Cliente, Año, Mes y aerogenerador.',
    page(() => import('@/pages/quality/RepairReportsPage'))),
  route('/calidad/kpi', 'quality:read', 'KPI de calidad', 'Indicadores por cliente, parque y tipo de servicio.'),
  route('/calidad/control-reparaciones', 'quality:read', 'Control de reparaciones', 'Tabla de control de calidad por reparación.'),
  route('/calidad/documentos', 'quality:read', 'Documentos controlados', 'Versión vigente, historial y descarga.'),
  route('/calidad/encuestas', 'quality:read', 'Encuestas', 'Resultados de satisfacción por proyecto.'),
  // HSE
  route('/hse/cumplimiento', 'hse:read', 'Cumplimiento mensual', 'Cuadrícula mensual de RS, PT, JSA y SV por proyecto.'),
  route('/hse/calendario', 'hse:read', 'Calendario SST', 'Calendario de actividades de seguridad y salud.'),
  route('/hse/vehiculos', 'hse:read', 'Vehículos e inspección', 'Inspección vehicular por semana.'),
  route('/hse/extintores', 'hse:read', 'Extintores', 'Control y vigencia de extintores.'),
  route('/hse/kits', 'hse:read', 'Kits de salud y botiquines', 'Control y vigencia de kits y botiquines.'),
  route('/hse/canastillas', 'hse:read', 'Canastillas y accesorios', 'Control de canastillas y accesorios.'),
  route('/hse/control-documental', 'hse:read', 'Control documental HSE', 'Documentos de HSE.'),
  // Recursos Humanos
  // Colaboradores y Puestos ya existen como registro de Recursos Humanos: esta ruta del spec lleva a esa pantalla.
  route('/rh/colaboradores', 'hr:read', 'Colaboradores', 'Altas, bajas, datos y documentos del personal.',
    <Navigate to="/centro-admin/rh" replace />),
  route('/rh/capacitaciones', 'courses:read', 'Capacitaciones y exámenes', 'Calendario de cursos y exámenes médicos con asistentes.'),
  route('/rh/vehiculos', 'hr:read', 'Vehículos (lectura)', 'Consulta de vehículos.'),
  // Campo
  route('/campo/reparaciones', SECTION_PERMISSIONS.campo, 'Mis informes de reparación', 'Proyecto, aerogenerador, pala y daño con captura por proceso.',
    page(() => import('@/pages/repairReport/MyRepairReportsPage'))),
  route('/campo/reparaciones/:damageId', SECTION_PERMISSIONS.campo, 'Detalle de daño', 'Captura del daño por proceso, con fotos y materiales.',
    page(() => import('@/pages/repairReport/RepairReportDamagePage'))),
  // Portal de soporte (todo el personal): reportar, «Mis tickets» y seguimiento
  route('/soporte', 'tickets:report', 'Portal de soporte', 'Reporta un problema y da seguimiento a tus tickets.',
    page(() => import('@/pages/soporte/SupportPortalPage'))),
  route('/soporte/nuevo', 'tickets:report', 'Reportar un problema', 'Título, qué pasó, parte del sistema y archivos adjuntos.',
    page(() => import('@/pages/soporte/SupportNewTicketPage'))),
  route('/soporte/:id', 'tickets:report', 'Detalle de ticket', 'Reporte original, progreso y respuestas de TI.',
    page(() => import('@/pages/soporte/SupportTicketPage'))),
  // TI
  route('/ti/tickets','tickets:manage', 'Tickets', 'Bandeja de incidencias con severidad, módulo y reportante.',
    page(() => import('@/pages/ti/TicketsPage'))),
  route('/ti/tickets/:id', 'tickets:manage', 'Detalle de ticket', 'Contexto, conversación y atención de un ticket.',
    page(() => import('@/pages/ti/TicketDetailPage'))),
  route('/ti/aprobaciones', 'changes:approve', 'Aprobación de cambios', 'Cambios propuestos por desarrollo con comparación antes y después.'),
]);
