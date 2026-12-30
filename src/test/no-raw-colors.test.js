import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

/**
 * Guardián del Design System: las pantallas y componentes ya migrados no deben usar
 * clases de color crudas de Tailwind (slate-*, amber-*, white/10…); solo tokens.
 * Al migrar una página nueva, añádela a MIGRATED.
 */
const SRC = path.resolve(__dirname, '..');

const MIGRATED_FILES = [
  'pages/DashboardPage.jsx',
  'pages/ReportsPortalPage.jsx',
  'pages/ProjectsPage.jsx',
  'pages/WindFarmsPage.jsx',
  'pages/DataCapturePage.jsx',
  'pages/WtgGeneratorPage.jsx',
  'pages/AdminPage.jsx',
  'pages/LoginPage.jsx',
  'pages/InvitePage.jsx',
  'pages/PasswordResetPage.jsx',
  'pages/ImageViewerPage.jsx',
  'components/EditableImageViewer.jsx',
  'pages/DamageEditorPage.jsx',
  'pages/damageEditor/components/ImageStage.jsx',
  'pages/damageEditor/components/DamageInfoPanel.jsx',
  'pages/damageEditor/components/ComparePanel.jsx',
  'pages/damageEditor/components/EditorHeader.jsx',
  'pages/damageEditor/components/EditorToolbar.jsx',
  'pages/damageEditor/components/SectionsPanel.jsx',
  'pages/damageEditor/components/DetectionsPanel.jsx',
  'pages/damageEditor/components/BladeViewerPanel.jsx',
  'components/damageEditor/panels.jsx',
  'components/wtgm/SavedCalibrations.jsx',
  'components/wtgm/EditCalibrationDialog.jsx',
  'pages/ReportViewerPage.jsx',
  'components/Header.jsx',
  'components/ui/SearchableSelect.jsx',
  'components/DeleteProjectDialog.jsx',
  'pages/operations/projects/ProgressCell.jsx',
  'pages/operations/projects/TeamBoard.jsx',
  'pages/operations/projects/TeamCard.jsx',
  'pages/operations/projects/TechnicianPool.jsx',
  'pages/operations/projects/teamColors.js',
  'pages/operations/projects/ProjectGroup.jsx',
  'pages/operations/projects/InspectionRows.jsx',
  'pages/operations/projects/damages/ProjectDamagesTab.jsx',
  'pages/operations/projects/damages/DamagesTable.jsx',
  'pages/operations/projects/damages/DamageFormDialog.jsx',
  'pages/operations/projects/damages/ImportFindingsDialog.jsx',
  'pages/operations/projects/ClientProjectsList.jsx',
  'components/inspections/InspectionDataPanel.jsx',
  'pages/LpsViewerPage.jsx',
  'lib/lpsData.js',
  'pages/operations/projects/ClientProjectDetail.jsx',
  'pages/operations/review/ClientPublishedRepairsPage.jsx',
  'pages/operations/review/RepairReviewPage.jsx',
  'pages/operations/review/DamageReviewDetail.jsx',
  'pages/operations/review/DamageMaterials.jsx',
  'pages/operations/review/PhotosToRepeat.jsx',
  'pages/operations/review/UnmarkedPhotosAlert.jsx',
  'pages/operations/review/DamageTools.jsx',
  'components/photos/ZoomablePhoto.jsx',
  'pages/repairReport/MyRepairReportsPage.jsx',
  'pages/repairReport/RepairReportDamagePage.jsx',
  'pages/repairReport/RepairReportEditor.jsx',
  'pages/repairReport/editor/ProcessCard.jsx',
  'pages/repairReport/editor/ConsumablesSection.jsx',
  'pages/repairReport/editor/ToolsSection.jsx',
  'pages/repairReport/editor/QuantityRow.jsx',
  'pages/quality/RepairReportsPage.jsx',
  'pages/quality/RepairArchive.jsx',
  'pages/quality/RepairReportsReview.jsx',
  'pages/quality/RepairReportReviewDetail.jsx',
  'pages/panel/sections/DocEvidenceSection.jsx',
  'pages/panel/sections/HsePendingSection.jsx',
  'pages/panel/sections/PlannerDailySection.jsx',
  'pages/panel/sections/PlannerWeeklySection.jsx',
  'components/dailyReports/PendingProjectCard.jsx',
  'components/dailyReports/DailyReportList.jsx',
  'components/dailyReports/DailyReportDetail.jsx',
  'components/dailyReports/StatusTag.jsx',
  'components/reportExport/DownloadButtons.jsx',
  'components/weeklyReports/WeekStateTag.jsx',
  'components/weeklyReports/WeekRow.jsx',
  'components/weeklyReports/WeekGaps.jsx',
  'components/weeklyReports/WeekHours.jsx',
  'components/weeklyReports/TechnicianBreakdown.jsx',
  'components/weeklyReports/TeamNoteCard.jsx',
  'components/weeklyReports/ReopenWeekButton.jsx',
  'pages/operations/projects/ProjectDailyReportsTab.jsx',
  'pages/operations/projects/ProjectWeeklyTab.jsx',
  'pages/panel/sections/RepairReviewsSection.jsx',
  'pages/panel/sections/WarehouseWeekSection.jsx',
  'pages/panel/sections/WarehouseTeamsSection.jsx',
  'pages/panel/sections/AssignMaterialDialog.jsx',
  'pages/panel/sections/NeutralPanel.jsx',
  'components/projects/formKit.jsx',
  'components/reportViewer/viewerKit.jsx',
  'components/reportViewer/ImageCarousel.jsx',
  'App.jsx',
  'components/DetectionEditModal.jsx',
  'components/HeightNavigation.jsx',
  'components/ImagePlaceholder.jsx',
  'components/LanguagePdfDialog.jsx',
  'components/LanguageSwitcher.jsx',
  'components/LoadingSpinner.jsx',
  'components/TurbineIdImageViewer.jsx',
  'pages/ReportEditorPage.jsx',
  'lib/classes.js',
  'lib/status.js',
  'lib/severity.js',
];
const MIGRATED_DIRS = [
  'components/maps',
  'components/ui',
  'components/layout',
  'components/dashboard',
  'components/auth',
  'pages/reportViewer/components',
  'pages/imageViewer/components',
];

// Pendientes conocidos: archivos que aún usan colores crudos y se migran en su propia fase.
// Al migrar uno, quítalo de aquí. (Vacío: dialog, alert-dialog y toast ya están migrados.)
const PENDING = new Set([]);

// Literales permitidos a propósito: indicadores de selección neutros de alto contraste sobre la foto
// (blanco), que NO deben seguir la paleta. Se declara archivo → fragmentos exactos que detecta RAW
// (p. ej. `bg-white/50` se detecta como `bg-white`), para que la excepción sea explícita y acotada.
const ALLOWED_LITERALS = {
  // punto de la poligonal de medición: `bg-white/50 ... border-white`
  'pages/damageEditor/components/ImageStage.jsx': ['bg-white', 'border-white'],
  // velo (scrim) detrás del modal: negro translúcido en ambos temas
  'components/DetectionEditModal.jsx': ['bg-black'],
};

// Clases crudas de color (no hex dentro de canvas/PDF, que son lógica de imagen)
const RAW =
  /(?<![\w-])(?:bg|text|border|ring|divide|fill|stroke|from|to|via|accent)-(?:slate|gray|zinc|neutral|stone|amber|yellow|orange|red|rose|pink|purple|violet|indigo|blue|sky|cyan|teal|emerald|green|lime)-\d{2,3}\b|(?<![\w-])(?:bg|border|ring|divide)-(?:white|black)\b|(?<![\w-])(?:bg|border|ring|divide)-(?:white|black)\/|bg-\[#[0-9a-fA-F]{3,8}\]/g;

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.(jsx?|js)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });

const rel = (f) => path.relative(SRC, f).replace(/\\/g, '/');

const files = [
  ...MIGRATED_FILES.map((f) => path.join(SRC, f)),
  ...MIGRATED_DIRS.flatMap((d) => walk(path.join(SRC, d))),
].filter((f) => !PENDING.has(rel(f)));

describe('guardián de colores crudos (páginas y componentes migrados)', () => {
  it('hay archivos que vigilar', () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it('los pendientes declarados existen (si se migran o borran, hay que quitarlos de PENDING)', () => {
    [...PENDING].forEach((f) => expect(fs.existsSync(path.join(SRC, f))).toBe(true));
  });

  it('los primitivos dialog, alert-dialog y toast están bajo vigilancia (no están en PENDING)', () => {
    const watched = files.map(rel);
    ['components/ui/dialog.jsx', 'components/ui/alert-dialog.jsx', 'components/ui/toast.jsx'].forEach((f) =>
      expect(watched).toContain(f),
    );
  });

  it.each(files.map((f) => [rel(f), f]))('%s usa solo tokens', (_name, file) => {
    const allowed = ALLOWED_LITERALS[rel(file)] || [];
    // Las líneas marcadas `guard-allow-raw` son excepciones de diseño deliberadas (ver el comentario de cada una)
    const source = fs.readFileSync(file, 'utf8').split('\n').filter((l) => !l.includes('guard-allow-raw')).join('\n');
    const found = (source.match(RAW) || []).filter((c) => !allowed.includes(c));
    expect(found).toEqual([]);
  });
});
