// PDF del reporte semanal: primera página carta horizontal con el consolidado (ficha, leyenda, concentrado por equipo,
// horas por técnico y firma) y, después, una página vertical por cada jornada (el reporte diario completo, sin fotos).
import { tx } from '@/i18n/tx';
import { hhmm } from './exportModel';
import { EXPORT_TEXTS as T } from './exportTexts';
import { renderDaily } from './pdfDaily';
import { hourColumns, dayMonth, projectRows, pendingDaysText } from './weeklyColumns';
import {
  COLORS, createDoc, startCursor, ensureSpace, drawBanner, drawSectionTitle, drawParagraph, drawColumns, drawTable, kvBlock, stampPages, readOptions,
} from './pdfKit';

export { loadAssets, savePdf } from './pdfKit';

const DASH = '—';
const DAY_GAP = 4;
const MIN_DAY_BLOCK = 60; // alto mínimo (mm) para empezar otro día en la misma página

const summaryColumns = (hours, t) => [
  { label: t(T.WEEKLY_COL_DATE), w: 13, align: 'center' },
  { label: t(T.WEEKLY_COL_WTGS), w: 22 },
  { label: t(T.WEEKLY_COL_TECHNICIANS), w: 9, align: 'center' },
  ...hours.map(([, label]) => ({ label: t(label), w: 13, align: 'center' })),
];

const totalsRow = (label, totals, hours, t) => ({
  cells: [{ text: t(label), span: 3, bold: true }, ...hours.map(([key]) => ({ text: hhmm(totals[key]), align: 'center' }))],
  bold: true,
  fill: COLORS.band,
});

const drawHeader = (c, model, assets, t) => {
  drawBanner(c, {
    left: [
      { text: t(T.WEEKLY_HEADER), size: 9, bold: true, color: COLORS.gold },
      { text: t(T.WEEKLY_TITLE, { range: model.rangeLabel }), size: 20, bold: true },
      { text: t(T.WEEKLY_SUBTITLE), size: 10 },
    ],
    rightNote: model.signed ? null : [{ text: t(T.WEEK_UNSIGNED), bold: true, color: COLORS.alert }],
    logo: assets?.logo ?? null,
  });
};

const drawSheet = (c, model) => {
  const third = Math.ceil(model.sheetRows.length / 3);
  const parts = [0, 1, 2].map((i) => model.sheetRows.slice(i * third, (i + 1) * third)).filter((p) => p.length);
  drawColumns(c, parts.map((pairs) => (w) => kvBlock(c.doc, pairs, w, { labelRatio: 0.4 })));
};

const drawProject = (c, model, hours, t) => {
  drawSectionTitle(c, t(T.SECTION_PROJECT_SUMMARY), { keepWith: 20 });
  // Una fila por fecha (suma de los equipos), como la hoja «Concentrado» del Excel, y su renglón de totales
  const rows = projectRows(model.teams, hours).map((r) => [r.date, r.wtgs, String(r.technicians), ...hours.map(([key]) => hhmm(r[key]))]);
  drawTable(c, { columns: summaryColumns(hours, t), rows: [...rows, totalsRow(T.WEEKLY_TOTALS, model.projectTotals, hours, t)] });
  const pending = model.teams.reduce((sum, team) => sum + team.pendingDays, 0);
  if (pending > 0) drawParagraph(c, pendingDaysText(pending, t), { size: 7.5, italic: true, color: COLORS.alert });
};

const drawTeam = (c, team, hours, multiple, t) => {
  const title = `${t(T.TEAM_LABEL)}: ${team.name} · ${t(T.SHEET_LEADER)}: ${team.leader}`;
  drawSectionTitle(c, multiple ? title : `${t(T.SECTION_SUMMARY)} · ${title}`, { keepWith: 20 });
  const rows = team.rows.map((r) => [r.date, r.wtgs, String(r.technicians), ...hours.map(([key]) => hhmm(r[key]))]);
  drawTable(c, { columns: summaryColumns(hours, t), rows: [...rows, totalsRow(T.WEEKLY_TOTALS, team.totals, hours, t)] });
  if (team.pendingDays > 0) drawParagraph(c, pendingDaysText(team.pendingDays, t), { size: 7.5, italic: true, color: COLORS.alert });

  if (team.members.length === 0) return;
  drawSectionTitle(c, t(T.SECTION_TECHNICIANS), { keepWith: 14 });
  const columns = [
    { label: t(T.TECHNICIAN_NAME), w: 25 },
    { label: t(T.TECHNICIAN_DAYS), w: 20 },
    ...hours.map(([, label]) => ({ label: t(label), w: 11, align: 'center' })),
    { label: t(T.TECHNICIAN_TOTAL), w: 10, align: 'center' },
  ];
  const body = team.members.map((m) => [m.name, m.days.map(dayMonth).join(', '), ...hours.map(([key]) => hhmm(m[key])), hhmm(m.totalMin)]);
  drawTable(c, { columns, rows: body });
};

const drawSignature = (c, model, t) => {
  if (!model.signed) return;
  drawSectionTitle(c, t(T.SECTION_AUTHORIZATIONS), { keepWith: 14 });
  drawTable(c, {
    columns: [
      { label: t(T.AUTH_DATE), w: 20, align: 'center' },
      { label: t(T.AUTH_SIGNER), w: 50 },
    ],
    rows: [[model.signed.date, model.signed.signer]],
  });
};

/** Documento PDF: consolidado semanal (carta horizontal) + una página vertical por cada diario (sin fotos), con «n/N» en cada página. */
export const weeklyPdf = (model, assets, options) => {
  const { t = tx, compress = true } = readOptions(options);
  const doc = createDoc({ orientation: 'landscape', compress });
  const c = startCursor(doc);
  const hours = hourColumns(model.hasStandbyOther);

  drawHeader(c, model, assets, t);
  drawSheet(c, model);
  drawParagraph(c, t(T.WEEKLY_LEGEND), { size: 7, italic: true });
  if (model.projectTotals) drawProject(c, model, hours, t);
  model.teams.forEach((team) => drawTeam(c, team, hours, model.teams.length > 1, t));
  drawSignature(c, model, t);
  if (model.teams.length === 0) drawParagraph(c, DASH, { size: 8, color: COLORS.ink });

  // Los días van compactos y comparten página mientras quepan (el salto lo decide ensureSpace)
  if (model.dailies.length > 0) {
    doc.addPage('letter', 'portrait');
    const days = startCursor(doc);
    model.dailies.forEach((daily, i) => {
      if (i > 0) {
        days.y += DAY_GAP;
        ensureSpace(days, MIN_DAY_BLOCK);
      }
      renderDaily(doc, daily, assets, { compact: true, cursor: days, t });
    });
  }
  stampPages(doc, t(T.WEEKLY_TITLE, { range: model.rangeLabel }));
  return doc;
};
