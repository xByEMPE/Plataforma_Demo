import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import literalsEn from './literals.en.json';
import { ROLE_LABELS } from '../lib/permissions/catalog';
import { HUBS } from '../config/navigation';
import { APP_ROUTES } from '../config/appRoutes';
import { ROLE_BANNERS } from '../pages/operations/projects/projectView';
import { PLACEHOLDER_TEXTS } from '../pages/panel/sections/PlaceholderSections';
import { SEVERITY_LABEL, STATUS_LABEL } from '../pages/ti/ticketView';
import { PENDING_LABEL, STATUS_LABEL as STATUS_LABEL_DAILY, STANDBY_LABEL, MILESTONE_LABEL, ROLE_LABEL } from '../components/dailyReports/dailyReportLabels';
import { WEEK_STATE_LABEL, GAP_LABEL, HOUR_CONCEPTS } from '../components/weeklyReports/weekLabels';
import * as REPORT_LABELS from '../pages/operations/reports/reportLabels';
import { EXPORT_TEXTS } from '../lib/reportExport/exportTexts';

// Front-end por rol: todo texto fijo que pasa por tx() (literal en el archivo o dato de una constante)
// debe tener su traducción al inglés en literals.en.json.
const FILES = [
  'src/components/ui/SearchableSelect.jsx',
  'src/components/auth/ForbiddenPage.jsx',
  'src/components/support/AttachmentPicker.jsx',
  'src/components/support/AttachmentList.jsx',
  'src/components/support/SupportProgress.jsx',
  'src/components/support/TicketThread.jsx',
  'src/pages/soporte/SupportPortalPage.jsx',
  'src/pages/soporte/SupportNewTicketPage.jsx',
  'src/pages/soporte/SupportTicketPage.jsx',
  'src/components/feedback/PageState.jsx',
  'src/components/feedback/OfflineBanner.jsx',
  'src/components/feedback/InDevelopment.jsx',
  'src/components/layout/SideNav.jsx',
  'src/components/templates/DashboardTemplate.jsx',
  'src/components/templates/WizardTemplate.jsx',
  'src/components/templates/TreeBrowserTemplate.jsx',
  'src/pages/SectionPlaceholderPage.jsx',
  'src/components/ui/ServiceLineBadge.jsx',
  'src/components/ui/AvatarStack.jsx',
  'src/components/ui/LifecycleStepper.jsx',
  'src/components/ui/AttentionQueue.jsx',
  'src/components/ui/ApprovalBar.jsx',
  'src/components/ui/RejectReasonDialog.jsx',
  'src/components/ui/AutosaveIndicator.jsx',
  'src/pages/operations/projects/ProjectsListPage.jsx',
  'src/pages/operations/projects/ProjectGroup.jsx',
  'src/pages/operations/projects/projectView.js',
  'src/pages/operations/projects/ProjectWizardPage.jsx',
  'src/pages/operations/projects/ProjectWizardSteps.jsx',
  'src/pages/operations/projects/TeamBoard.jsx',
  'src/pages/operations/projects/TeamCard.jsx',
  'src/pages/operations/projects/TechnicianPool.jsx',
  'src/pages/operations/projects/projectWizardLogic.js',
  'src/pages/operations/projects/ProjectDetailPage.jsx',
  'src/pages/operations/projects/ProjectDetailParts.jsx',
  'src/pages/operations/projects/damages/ProjectDamagesTab.jsx',
  'src/pages/operations/projects/damages/DamagesTable.jsx',
  'src/pages/operations/projects/damages/DamageFormDialog.jsx',
  'src/pages/operations/projects/damages/ImportFindingsDialog.jsx',
  'src/pages/operations/projects/ProgressCell.jsx',
  'src/pages/operations/projects/InspectionRows.jsx',
  'src/pages/operations/projects/ClientProjectsList.jsx',
  'src/components/inspections/InspectionDataPanel.jsx',
  'src/pages/LpsViewerPage.jsx',
  'src/pages/operations/projects/ClientProjectDetail.jsx',
  'src/pages/operations/review/ClientPublishedRepairsPage.jsx',
  'src/pages/panel/MyPanelPage.jsx',
  'src/pages/panel/sections/ProjectsProgressSection.jsx',
  'src/pages/panel/sections/CommercialQueueSection.jsx',
  'src/pages/panel/sections/PlaceholderSections.jsx',
  'src/pages/panel/sections/TiTicketsSection.jsx',
  'src/pages/panel/sections/DocEvidenceSection.jsx',
  'src/pages/panel/sections/HsePendingSection.jsx',
  'src/pages/panel/sections/PlannerDailySection.jsx',
  'src/pages/panel/sections/PlannerWeeklySection.jsx',
  'src/components/dailyReports/PendingProjectCard.jsx',
  'src/components/dailyReports/DailyReportList.jsx',
  'src/components/dailyReports/DailyReportDetail.jsx',
  'src/components/dailyReports/StatusTag.jsx',
  'src/components/reportExport/DownloadButtons.jsx',
  'src/components/weeklyReports/weekLabels.js',
  'src/components/weeklyReports/WeekStateTag.jsx',
  'src/components/weeklyReports/WeekRow.jsx',
  'src/components/weeklyReports/WeekGaps.jsx',
  'src/components/weeklyReports/WeekHours.jsx',
  'src/components/weeklyReports/TechnicianBreakdown.jsx',
  'src/components/weeklyReports/TeamNoteCard.jsx',
  'src/components/weeklyReports/ReopenWeekButton.jsx',
  'src/pages/operations/projects/ProjectDailyReportsTab.jsx',
  'src/pages/operations/projects/ProjectWeeklyTab.jsx',
  'src/pages/panel/sections/RepairReviewsSection.jsx',
  'src/pages/panel/sections/WarehouseWeekSection.jsx',
  'src/pages/panel/sections/WarehouseTeamsSection.jsx',
  'src/pages/panel/sections/AssignMaterialDialog.jsx',
  'src/pages/operations/MaterialConsumptionPage.jsx',
  'src/pages/panel/sections/NeutralPanel.jsx',
  'src/lib/isoWeek.js',
  'src/pages/ti/TicketsPage.jsx',
  'src/pages/ti/TicketDetailPage.jsx',
  'src/lib/timeAgo.js',
  'src/components/NotificationBell.jsx',
  'src/components/admin/AccessOptions.jsx',
  'src/components/admin/TempPasswordDialog.jsx',
  'src/pages/admin/CollaboratorsByPositionSection.jsx',
  'src/pages/operations/reports/DailyReportsPage.jsx',
  'src/pages/operations/reports/ReportDetail.jsx',
  'src/pages/operations/reports/WeeklyView.jsx',
  'src/pages/operations/reports/weeklyReports.js',
  'src/pages/operations/reports/reportLabels.js',
  'src/pages/operations/review/RepairReviewPage.jsx',
  'src/pages/quality/RepairReportsPage.jsx',
  'src/pages/operations/review/DamageReviewDetail.jsx',
  'src/pages/operations/review/DamageMaterials.jsx',
  'src/pages/operations/review/PhotosToRepeat.jsx',
  'src/pages/operations/review/UnmarkedPhotosAlert.jsx',
  'src/pages/operations/review/markMessages.js',
  'src/data/repositories/repairReviewRepository.js',
  'src/pages/operations/review/DamageTools.jsx',
  'src/components/photos/ZoomablePhoto.jsx',
  'src/pages/quality/RepairArchive.jsx',
  'src/pages/quality/RepairReportsReview.jsx',
  'src/pages/quality/RepairReportReviewDetail.jsx',
  'src/pages/operations/review/parameterLabels.js',
  'src/pages/operations/review/parseCorrection.js',
  'src/pages/repairReport/MyRepairReportsPage.jsx',
  'src/pages/repairReport/RepairReportDamagePage.jsx',
  'src/pages/repairReport/RepairReportEditor.jsx',
  'src/pages/repairReport/editor/ProcessCard.jsx',
  'src/pages/repairReport/editor/ConsumablesSection.jsx',
  'src/pages/repairReport/editor/ToolsSection.jsx',
  'src/pages/repairReport/editor/QuantityRow.jsx',
];

// Textos que llegan a tx() desde constantes (no como literal directo en la llamada).
const FROM_CONSTANTS = [
  ...Object.values(ROLE_BANNERS),
  ...Object.values(PLACEHOLDER_TEXTS).flat(),
  ...Object.values(PENDING_LABEL), ...Object.values(STATUS_LABEL_DAILY), ...Object.values(STANDBY_LABEL),
  ...Object.values(MILESTONE_LABEL), ...Object.values(ROLE_LABEL),
  ...Object.values(WEEK_STATE_LABEL), ...Object.values(GAP_LABEL),
  // PDF y Excel de los reportes: textos fijos de los documentos (exportTexts.js) y 'Reporte semanal' del nombre de archivo
  ...Object.values(EXPORT_TEXTS), 'Reporte semanal',
  // WeekHours / TechnicianBreakdown: conceptos que llegan a tx() como variable
  ...HOUR_CONCEPTS.map(([, label]) => label), 'Pendientes después de la firma', 'Horas extra',
  // DailyReportDetail: títulos de sección, conceptos y vacíos que llegan a tx() como variable
  'Horas por concepto', 'Cuadrilla', 'Línea del día', 'Fotos', 'Traslado', 'Trabajo', 'Standby', 'Horas extra', 'Total',
  'Sin horas registradas', 'Sin cuadrilla registrada', 'Sin hitos registrados', 'Sin fotos',
  ...Object.values(SEVERITY_LABEL), ...Object.values(STATUS_LABEL),
  ...Object.entries(REPORT_LABELS).filter(([name]) => name.endsWith('_LABEL')).flatMap(([, labels]) => Object.values(labels)),
  'Severidad', 'Ticket', 'Módulo', 'Reportó', 'Estado', 'Creado', 'Pantalla', 'Rol al reportar', 'Todos',
  'Aún no hay tickets.', 'Ningún ticket coincide con los filtros.',
  'Incidencias abiertas', 'Urgentes', 'Resueltas este mes',
  'Proyectos activos · % de avance', 'Avance de proyectos de reparación e inspección',
  'Palas', 'Mantenimiento', 'Mtto', 'Todas', 'Inspección y reparación', 'Preventivo y correctivo',
  'Activos', 'Planeados', 'Concluidos',
  'No hay proyectos activos.', 'No hay proyectos planeados.', 'No hay proyectos concluidos.',
  'Código', 'Proyecto', 'Cliente', 'Línea', 'Estado', 'Técnicos', 'Horas ayer · semana',
  'Planeación', 'Aprobado comercial', 'Carga documental', 'Movilización ≤15 días', 'En ejecución', 'Concluido', 'Completado', 'Actual', 'Pendiente',
  'Pausado', 'Rechazado', 'Cancelado', 'Programado', 'Cerrado',
  'Servicio y línea', 'Ubicación', 'Fechas y alcance', 'Equipo',
  'Modelo de máquina', 'Encargado del parque', 'reparación', 'máquina (WTG)',
  'Resumen', 'Servicio', 'Parque', 'Modelo', 'Fechas', 'Aerogeneradores',
  'Información', 'Reportes diarios', 'Reporte semanal', 'Documentación', 'Inspecciones',
  'Encargado', 'WTG asignados', 'Avance', 'Supervisor', 'Planner', 'Coordinador',
  'Lista por fecha y el reporte con horas por concepto y técnico, fotos y comentarios para el PDF.',
  'Horas por concepto y día, total por técnico y estado Pendiente, Revisado o Compartido.',
  'Checklist por requisito con evidencia y confirmación de entrega al cliente.',
  'Barras por actividad y aerogenerador, planeado contra real.',
  // MaterialConsumptionPage: columnas del Excel (DETAIL_COLUMNS, TOTAL_COLUMNS) y filtros (FILTER_FIELDS) pasan por tx()
  'Fecha', 'Semana', 'Año', 'Reparador', 'Parque Eólico', 'Turbina', 'Tipo de Daño', 'N° Informe', 'ID',
  'Consumo Reparacion', 'Unidad', 'Descripcion', 'Comentarios', 'Lote/Serie', 'Total consumido', 'Reparaciones',
  'Fecha desde', 'Fecha hasta', 'Parque', 'Clave de material', 'Categoría de pala',
];

const TX_CALL = /\btx\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g;

const hubTexts = HUBS.flatMap((hub) => [
  hub.label,
  ...hub.items.flatMap((item) => [item.label, ...Object.values(item.labelByRole ?? {})]),
]);
const routeTexts = APP_ROUTES.flatMap((r) => [r.title, r.description]);

const used = () => {
  const set = new Set([...Object.values(ROLE_LABELS), ...hubTexts, ...routeTexts, ...FROM_CONSTANTS]);
  for (const file of FILES) {
    const src = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
    for (const m of src.matchAll(TX_CALL)) set.add(m[1] ?? m[2]);
  }
  return [...set].filter(Boolean);
};

describe('i18n del front-end por rol', () => {
  it('cada texto fijo tiene traducción al inglés', () => {
    expect(used().filter((k) => literalsEn[k] === undefined).sort()).toEqual([]);
  });
});
