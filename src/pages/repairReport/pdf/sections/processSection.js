import { PAGE, CONTENT_WIDTH, COLORS, setFont, sectionTitle, drawLabelGrid, drawTable, wrap, lineHeight, MULTILINE } from '../layout';

const GAP = 6;
const COL_W = (CONTENT_WIDTH - GAP) / 2;
const IMG_H = 62;
const CAPTION_H = 9;
const CELL_H = IMG_H + CAPTION_H + 3;

const subTitle = (cursor, text, keepWith) => {
  const { pdf } = cursor;
  cursor.ensure(10 + keepWith);
  setFont(pdf, 9.5, 'bold', COLORS.title);
  cursor.y += 3;
  pdf.text(text, PAGE.width / 2, cursor.y, { align: 'center' });
  cursor.y += 4;
};

/** Recuadro gris (foto sin URL, que no cargó o que jsPDF no pudo leer). */
const drawMissingPhoto = (pdf, x, y) => {
  pdf.setFillColor(...COLORS.photo);
  pdf.rect(x, y, COL_W, IMG_H, 'F');
  setFont(pdf, 8, 'normal', COLORS.muted);
  pdf.text('Foto no disponible', x + COL_W / 2, y + IMG_H / 2, { align: 'center' });
};

/** La foto ajustada y centrada en su celda; si falla, el recuadro gris. */
const drawPhoto = (pdf, data, x, y) => {
  if (!data) {
    drawMissingPhoto(pdf, x, y);
    return;
  }
  try {
    const props = pdf.getImageProperties(data);
    const scale = Math.min(COL_W / props.width, IMG_H / props.height);
    const w = props.width * scale;
    const h = props.height * scale;
    pdf.addImage(data, props.fileType, x + (COL_W - w) / 2, y + (IMG_H - h) / 2, w, h, undefined, 'FAST');
  } catch (err) {
    console.warn('[PDF informe] No se pudo dibujar una foto:', err);
    drawMissingPhoto(pdf, x, y);
  }
};

const drawCaption = (pdf, caption, x, y) => {
  setFont(pdf, 8, 'normal');
  const lines = wrap(pdf, caption, COL_W).slice(0, 2);
  pdf.text(lines, x + COL_W / 2, y + IMG_H + 4, { ...MULTILINE, align: 'center' });
};

/**
 * Un proceso: título, fecha, valores, materiales del paso y evidencia fotográfica en cuadrícula de 2 columnas
 * (cada foto con su tipo como pie). `images[i]` es el data URL de `section.photos[i]` o null.
 * Lo que no tiene dato no se dibuja (ni su título).
 */
export const drawProcessSection = (cursor, section, images = []) => {
  const { pdf } = cursor;
  cursor.newPage();
  cursor.mark(section.id);
  sectionTitle(cursor, section.title, { keepWith: 10 });
  if (section.date) {
    setFont(pdf, 9, 'bold');
    pdf.text('Fecha:', PAGE.margin, cursor.y + 3);
    setFont(pdf, 9, 'normal');
    pdf.text(section.date, PAGE.margin + pdf.getTextWidth('Fecha: ') + 1, cursor.y + 3);
    cursor.y += 3 + lineHeight(9) + 1;
  }
  drawLabelGrid(cursor, section.values, { columns: 2 });

  if (section.materials.length) {
    subTitle(cursor, section.materialsTitle, 14);
    const columns = section.showLot ? ['MATERIAL', 'CANTIDAD', 'LOTE'] : ['MATERIAL', 'CANTIDAD'];
    const widths = section.showLot ? [100, 40, 40] : [130, 50];
    drawTable(cursor, {
      columns,
      widths,
      rows: section.materials.map((m) => (section.showLot ? [m.name, m.quantity, m.lot || ''] : [m.name, m.quantity])),
      align: ['left', 'center', 'center'],
    });
  }

  if (!section.photos.length) return;
  subTitle(cursor, section.photosTitle, CELL_H);
  cursor.mark(`${section.id}:photos`);
  section.photos.forEach((ph, i) => {
    const col = i % 2;
    if (col === 0) cursor.ensure(CELL_H);
    const x = PAGE.margin + col * (COL_W + GAP);
    drawPhoto(pdf, images[i] ?? null, x, cursor.y);
    drawCaption(pdf, ph.caption, x, cursor.y);
    if (col === 1 || i === section.photos.length - 1) cursor.y += CELL_H;
  });
};
