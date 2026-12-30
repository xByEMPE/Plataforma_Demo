// PDF del reporte diario («bitácora operativa»): pinta un DailyExport con jsPDF en el orden del formato entregado.
// Todo texto pasa por el traductor `t` (por omisión `tx`). Se carga con import() diferido desde el botón de descarga.
import { tx } from '@/i18n/tx';
import { hhmmss } from './exportModel';
import { EXPORT_TEXTS as T } from './exportTexts';
import {
  COLORS, createDoc, startCursor, pageBox, ensureSpace, drawBanner, drawSectionTitle, drawParagraph, drawColumns, drawTable,
  drawImageFit, kvBlock, put, wrapText, stampPages, readOptions,
} from './pdfKit';

export { loadAssets, savePdf } from './pdfKit';

const DASH = '—';
const PHOTOS_PER_ROW = 5;
const PHOTO_GAP = 2.5;

const timeCell = (sec) => (typeof sec === 'number' && Number.isFinite(sec) ? hhmmss(sec) : '');

const conceptPairs = (model, t) => [
  [t(T.CONCEPT_TRAVEL), hhmmss(model.concepts.travelSec)],
  [t(T.CONCEPT_WORK), hhmmss(model.concepts.workSec)],
  [t(T.CONCEPT_OVERTIME), hhmmss(model.concepts.overtimeSec)],
];

const operationPairs = (model, t) => [
  [t(T.OPERATION_PARK), model.operation.park],
  [t(T.OPERATION_SERVICE), model.operation.service],
  [t(T.OPERATION_TECHNICIAN), model.operation.leader],
  [null, `${t(T.OPERATION_TOWERS)}: ${model.operation.towers}`],
];

const flagText = (model, t) => [
  model.flags.open ? t(T.FLAG_OPEN) : null,
  model.flags.incomplete ? t(T.FLAG_INCOMPLETE) : null,
  model.flags.noTotals ? t(T.FLAG_NO_TOTALS) : null,
].filter(Boolean).join(' · ');

/** Encabezado de una línea de un día en el semanal: «{fecha} · {equipo}» y, a la derecha, la marca del reporte si la hay. */
const drawDayHeading = (c, model, t) => {
  const box = pageBox(c.doc);
  ensureSpace(c, 40);
  const flags = flagText(model, t);
  put(c.doc, `${model.date} · ${model.team.name}`, box.left, c.y, { size: 10, bold: true });
  if (flags) put(c.doc, flags, box.right, c.y + 0.6, { size: 8, bold: true, align: 'right', color: COLORS.alert });
  c.y += 5;
  c.doc.setDrawColor(...COLORS.gold);
  c.doc.setLineWidth(0.5);
  c.doc.line(box.left, c.y, box.right, c.y);
  c.y += 2;
};

const drawHeader = (c, model, assets, t) => {
  const flags = flagText(model, t);
  const left = [
    { text: `${t(T.DAILY_HEADER).toUpperCase()} | ${model.date}`, size: 9, bold: true, color: COLORS.gold },
    { text: t(T.DAILY_TITLE), size: 20, bold: true },
    { text: model.projectName, size: 11 },
    ...(flags ? [{ text: flags, size: 9, bold: true, color: COLORS.alert }] : []),
  ];
  drawBanner(c, { left, rightNote: [{ text: t(T.DAILY_TAGLINE), color: COLORS.muted }], logo: assets?.logo ?? null });
};

const drawSummary = (c, model, t) => {
  const left = (w) => ({ title: t(T.SECTION_CONCEPTS), ...kvBlock(c.doc, conceptPairs(model, t), w) });
  const right = (w) => ({ title: t(T.SECTION_OPERATION), ...kvBlock(c.doc, operationPairs(model, t), w) });
  // El título de cada columna va dentro del mismo bloque para que no se separen de su tabla.
  drawColumns(c, [left, right].map((make) => (w) => {
    const block = make(w);
    return {
      height: block.height + 7,
      draw: (x, y) => {
        c.doc.setFillColor(...COLORS.ink);
        c.doc.rect(x, y, w, 6, 'F');
        put(c.doc, String(block.title).toUpperCase(), x + 2, y + 1.6, { size: 8, bold: true, color: [255, 255, 255] });
        block.draw(x, y + 6);
      },
    };
  }));
};

const drawSheet = (c, model, t) => {
  drawSectionTitle(c, t(T.SECTION_SHEET), { keepWith: 12 });
  const half = Math.ceil(model.sheetRows.length / 2);
  const halves = [model.sheetRows.slice(0, half), model.sheetRows.slice(half)];
  drawColumns(c, halves.map((pairs) => (w) => kvBlock(c.doc, pairs, w, { labelRatio: 0.45 })));
};

const drawChronology = (c, model, t) => {
  drawSectionTitle(c, t(T.SECTION_CHRONOLOGY), { keepWith: 16 });
  const columns = [
    { label: t(T.COL_START), w: 11, align: 'center' },
    { label: t(T.COL_END), w: 11, align: 'center' },
    { label: t(T.COL_ACTIVITY), w: 35 },
    { label: t(T.COL_WTG), w: 11, align: 'center' },
    { label: t(T.COL_TRAVEL), w: 12, align: 'center' },
    { label: t(T.COL_WORK), w: 14, align: 'center' },
    { label: t(T.COL_OVERTIME), w: 11, align: 'center' },
  ];
  const body = model.chronology.map((r) => [r.start, r.end, r.activity, r.wtg, timeCell(r.travelSec), timeCell(r.workSec), timeCell(r.overtimeSec)]);
  const names = model.technicians.names.length ? model.technicians.names.join(', ') : DASH;
  const keys = ['travelSec', 'workSec', 'overtimeSec'];
  const figures = (totals) => keys.map((k) => ({ text: hhmmss(totals[k]), align: 'center' }));
  // Dos renglones de pie alineados con las columnas de la cronología, como el formato entregado.
  const footer = [
    {
      cells: [
        { text: t(T.TECHNICIANS_COUNT), align: 'center' }, { text: t(T.FOOTER_TECHNICIANS, { nombres: names }), span: 2, align: 'left' },
        { text: t(T.FOOTER_TOTAL), align: 'center' }, ...figures(model.totals),
      ],
      bold: true,
      fill: COLORS.band,
    },
    {
      cells: [
        { text: String(model.technicians.count), align: 'center' }, { text: '', span: 2 },
        { text: t(T.FOOTER_GRAND_TOTAL), align: 'center' }, ...figures(model.grandTotals),
      ],
      bold: true,
      fill: COLORS.band,
    },
  ];
  drawTable(c, { columns, rows: [...body, ...footer] });
};

const drawPhotos = (c, model, assets, t) => {
  drawSectionTitle(c, t(T.SECTION_PHOTOS), { keepWith: 40 });
  if (model.photos.length === 0) {
    drawParagraph(c, DASH, { size: 8, color: COLORS.ink });
    return;
  }
  const box = pageBox(c.doc);
  const w = (box.width - PHOTO_GAP * (PHOTOS_PER_ROW - 1)) / PHOTOS_PER_ROW;
  const h = w * 0.75;
  for (let i = 0; i < model.photos.length; i += PHOTOS_PER_ROW) {
    const row = model.photos.slice(i, i + PHOTOS_PER_ROW).map((p) => ({ ...p, lines: wrapText(c.doc, p.caption, w, { size: 6.5 }).slice(0, 3) }));
    const rowH = h + 1 + Math.max(...row.map((p) => p.lines.length)) * 2.8 + 2;
    ensureSpace(c, rowH);
    row.forEach((p, k) => {
      const x = box.left + k * (w + PHOTO_GAP);
      const ok = p.url ? drawImageFit(c.doc, assets?.photos?.get(p.url) ?? null, x, c.y, w, h) : false;
      c.doc.setDrawColor(...COLORS.line);
      c.doc.setLineWidth(0.2);
      c.doc.rect(x, c.y, w, h, 'S');
      if (!ok) {
        const lines = wrapText(c.doc, t(T.PHOTO_UNAVAILABLE), w - 2, { size: 6.5, italic: true });
        lines.forEach((line, n) => put(c.doc, line, x + w / 2, c.y + h / 2 - (lines.length * 2.8) / 2 + n * 2.8, { size: 6.5, italic: true, align: 'center', color: COLORS.muted }));
      }
      p.lines.forEach((line, n) => put(c.doc, line, x, c.y + h + 1 + n * 2.8, { size: 6.5 }));
    });
    c.y += rowH;
  }
};

const drawAuthorizations = (c, model, assets, t) => {
  drawSectionTitle(c, t(T.SECTION_AUTHORIZATIONS), { keepWith: 26 });
  const box = pageBox(c.doc);
  const sig = model.signature;
  const image = sig?.url ? assets?.signatures?.get(sig.url) ?? assets?.signature ?? null : null;
  const heights = { head: 6, body: 22 };
  ensureSpace(c, heights.head + heights.body);
  const cols = [0.2, 0.4, 0.4].map((r) => r * box.width);
  const xs = [box.left, box.left + cols[0], box.left + cols[0] + cols[1]];
  const labels = [t(T.AUTH_DATE), t(T.AUTH_SIGNER), t(T.AUTH_SIGNATURE)];
  // Sin firma: fecha del reporte y responsable del cliente, con la caja de firma en blanco.
  const values = [model.authorization?.date ?? DASH, model.authorization?.signer ?? DASH];
  c.doc.setDrawColor(...COLORS.line);
  c.doc.setLineWidth(0.2);
  labels.forEach((label, i) => {
    c.doc.setFillColor(...COLORS.band);
    c.doc.rect(xs[i], c.y, cols[i], heights.head, 'FD');
    put(c.doc, label.toUpperCase(), xs[i] + cols[i] / 2, c.y + 1.7, { size: 7.5, bold: true, align: 'center' });
    c.doc.rect(xs[i], c.y + heights.head, cols[i], heights.body, 'S');
  });
  values.forEach((value, i) => {
    wrapText(c.doc, value, cols[i] - 3, { size: 8 }).forEach((line, n) => put(c.doc, line, xs[i] + 1.5, c.y + heights.head + 2 + n * 3.6, { size: 8 }));
  });
  drawImageFit(c.doc, image, xs[2] + 2, c.y + heights.head + 1.5, cols[2] - 4, heights.body - 3);
  c.y += heights.head + heights.body + 2;
};

/**
 * Pinta un reporte diario desde el inicio de la página actual del documento (quien llama abre la página si hace falta).
 * assets: `{ logo, photos: Map<url, dataUrl|null>, signature, signatures }` de `loadAssets`; `photos: false` omite las evidencias
 * fotográficas. `compact` (el semanal) pinta solo conceptos y operación, cronología y autorizaciones bajo un encabezado de una
 * línea, sin foto ni ficha; con `cursor` continúa en la página actual (varios días pueden compartirla). No numera páginas.
 */
export const renderDaily = (doc, model, assets, options = {}) => {
  const { photos = true, t = tx, compact = false, cursor = null } = readOptions(options);
  const c = cursor ?? startCursor(doc);
  if (compact) {
    drawDayHeading(c, model, t);
    drawSummary(c, model, t);
    drawChronology(c, model, t);
    drawAuthorizations(c, model, assets, t);
    return;
  }
  drawHeader(c, model, assets, t);
  drawSummary(c, model, t);
  drawParagraph(c, t(T.DAILY_LEGEND), { size: 7, italic: true });
  drawSheet(c, model, t);
  drawChronology(c, model, t);
  if (photos) drawPhotos(c, model, assets, t);
  drawAuthorizations(c, model, assets, t);
};

/** Documento PDF (carta vertical) con el reporte diario y «n/N» en cada página. */
export const dailyPdf = (model, assets, options) => {
  const { t = tx, compress = true } = readOptions(options);
  const doc = createDoc({ orientation: 'portrait', compress });
  renderDaily(doc, model, assets, { t });
  stampPages(doc, model.fileBase);
  return doc;
};
