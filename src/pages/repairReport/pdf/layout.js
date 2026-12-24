// Página, encabezado, pie y piezas comunes del PDF del informe PRO-002 (A4 vertical, mm).
// Los colores son RGB del documento (no tokens de la interfaz), como en src/pages/reportViewer/pdf/.

export const PAGE = { width: 210, height: 297, margin: 15, top: 42, bottom: 280 };
export const CONTENT_WIDTH = PAGE.width - 2 * PAGE.margin;

export const COLORS = {
  text: [30, 30, 30],
  muted: [100, 100, 100],
  line: [150, 150, 150],
  band: [228, 234, 242],
  photo: [215, 215, 215],
  title: [25, 55, 100],
};

const FONT = 'helvetica';
const MM_PER_PT = 0.3528;
const LINE_FACTOR = 1.25;

/** Opciones de pdf.text para textos de varias líneas (mismo interlineado que lineHeight). */
export const MULTILINE = { lineHeightFactor: LINE_FACTOR };

/** Alto de una línea de texto (mm) para un tamaño de letra (pt). */
export const lineHeight = (size) => size * MM_PER_PT * LINE_FACTOR;

export const setFont = (pdf, size, style = 'normal', color = COLORS.text) => {
  pdf.setFont(FONT, style);
  pdf.setFontSize(size);
  pdf.setTextColor(...color);
};

export const wrap = (pdf, text, width) => pdf.splitTextToSize(String(text ?? ''), width);

/**
 * Cursor de escritura: posición vertical, salto de página y registro de la página donde empieza cada sección (índice).
 */
export const createCursor = (pdf) => {
  const cursor = {
    pdf,
    y: PAGE.top,
    pages: {},
    newPage() {
      pdf.addPage();
      cursor.y = PAGE.top;
    },
    /** Salta de página si no caben `height` mm. */
    ensure(height) {
      if (cursor.y + height > PAGE.bottom) cursor.newPage();
    },
    mark(key) {
      cursor.pages[key] = pdf.getNumberOfPages();
    },
  };
  return cursor;
};

/** Título de sección centrado (en mayúsculas, como el formato). */
export const sectionTitle = (cursor, text, { size = 11, keepWith = 20 } = {}) => {
  const { pdf } = cursor;
  cursor.ensure(lineHeight(size) + 4 + keepWith);
  setFont(pdf, size, 'bold', COLORS.title);
  cursor.y += lineHeight(size);
  pdf.text(text, PAGE.width / 2, cursor.y, { align: 'center' });
  cursor.y += 4;
};

/**
 * Renglones etiqueta/valor en una cuadrícula de `columns` columnas con bordes. Sin renglones no dibuja nada.
 */
export const drawLabelGrid = (cursor, rows, { columns = 2, size = 8.5, labelRatio = 0.45 } = {}) => {
  if (!rows.length) return;
  const { pdf } = cursor;
  const cellW = CONTENT_WIDTH / columns;
  const labelW = cellW * labelRatio;
  const valueW = cellW - labelW;
  const lh = lineHeight(size);
  for (let i = 0; i < rows.length; i += columns) {
    const chunk = rows.slice(i, i + columns);
    const cells = chunk.map((r) => {
      setFont(pdf, size, 'bold');
      const label = wrap(pdf, r.label, labelW - 3);
      setFont(pdf, size, 'normal');
      const value = wrap(pdf, r.value, valueW - 3);
      return { label, value };
    });
    const h = Math.max(...cells.map((c) => Math.max(c.label.length, c.value.length))) * lh + 3;
    cursor.ensure(h);
    cells.forEach((c, k) => {
      const x = PAGE.margin + k * cellW;
      pdf.setDrawColor(...COLORS.line);
      pdf.setLineWidth(0.2);
      pdf.setFillColor(...COLORS.band);
      pdf.rect(x, cursor.y, labelW, h, 'FD');
      pdf.rect(x + labelW, cursor.y, valueW, h, 'S');
      setFont(pdf, size, 'bold');
      pdf.text(c.label, x + 1.5, cursor.y + lh + 0.3, MULTILINE);
      setFont(pdf, size, 'normal');
      pdf.text(c.value, x + labelW + 1.5, cursor.y + lh + 0.3, MULTILINE);
    });
    cursor.y += h;
  }
  cursor.y += 4;
};

/**
 * Tabla con encabezado (se repite al saltar de página). `widths` en mm, suman CONTENT_WIDTH.
 */
export const drawTable = (cursor, { columns, widths, rows, size = 8, align = [] }) => {
  if (!rows.length) return;
  const { pdf } = cursor;
  const lh = lineHeight(size);
  const xs = widths.reduce((acc, w, i) => [...acc, acc[i] + w], [PAGE.margin]);
  const measure = (cells, style) => {
    setFont(pdf, size, style);
    const lines = cells.map((cell, i) => wrap(pdf, cell, widths[i] - 3));
    return { lines, h: Math.max(...lines.map((l) => l.length)) * lh + 3 };
  };
  const drawRow = ({ lines, h }, style, fill) => {
    lines.forEach((l, i) => {
      pdf.setDrawColor(...COLORS.line);
      pdf.setLineWidth(0.2);
      if (fill) pdf.setFillColor(...COLORS.band);
      pdf.rect(xs[i], cursor.y, widths[i], h, fill ? 'FD' : 'S');
      setFont(pdf, size, style);
      const centered = (align[i] || 'left') === 'center';
      pdf.text(l, centered ? xs[i] + widths[i] / 2 : xs[i] + 1.5, cursor.y + lh + 0.3,
        centered ? { ...MULTILINE, align: 'center' } : MULTILINE);
    });
    cursor.y += h;
  };
  const head = measure(columns, 'bold');
  cursor.ensure(head.h + lh + 3);
  drawRow(head, 'bold', true);
  rows.forEach((r) => {
    const body = measure(r, 'normal');
    if (cursor.y + body.h > PAGE.bottom) {
      cursor.newPage();
      drawRow(head, 'bold', true);
    }
    drawRow(body, 'normal', false);
  });
  cursor.y += 4;
};

/** Casilla con su marca («X» o vacía). */
export const drawMarkBox = (pdf, x, y, markText, size = 4.5) => {
  pdf.setDrawColor(...COLORS.line);
  pdf.setLineWidth(0.2);
  pdf.rect(x, y, size, size, 'S');
  if (markText) {
    setFont(pdf, 8, 'bold');
    pdf.text(markText, x + size / 2, y + size - 1, { align: 'center' });
  }
};

// --- encabezado y pie de cada página ---------------------------------------------------------------------------------

const drawHeader = (pdf, header, page, total) => {
  const x = PAGE.margin;
  const y = 8;
  const h = 27;
  const leftW = CONTENT_WIDTH * 0.62;
  pdf.setDrawColor(...COLORS.line);
  pdf.setLineWidth(0.3);
  pdf.rect(x, y, CONTENT_WIDTH, h, 'S');
  pdf.line(x + leftW, y, x + leftW, y + h);
  const cx = x + leftW / 2;
  setFont(pdf, 10, 'bold', COLORS.title);
  pdf.text(header.system, cx, y + 8, { align: 'center' });
  setFont(pdf, 9.5, 'normal');
  pdf.text(header.title, cx, y + 15, { align: 'center' });
  setFont(pdf, 9, 'bold');
  pdf.text(header.formatCode, cx, y + 22, { align: 'center' });
  const rx = x + leftW + 3;
  setFont(pdf, 8, 'normal');
  [header.codeLabel, header.versionLabel, header.updatedLabel, `Página: ${page} de ${total}`].forEach((line, i) => {
    pdf.text(line, rx, y + 6 + i * 6);
  });
};

const drawFooter = (pdf, header, page, total) => {
  const y = PAGE.height - 10;
  pdf.setDrawColor(...COLORS.line);
  pdf.setLineWidth(0.3);
  pdf.line(PAGE.margin, y - 4, PAGE.width - PAGE.margin, y - 4);
  setFont(pdf, 8, 'normal', COLORS.muted);
  pdf.text(header.footer, PAGE.margin, y);
  pdf.text(`Pagina ${page} de ${total}`, PAGE.width - PAGE.margin, y, { align: 'right' });
};

/** Encabezado y pie en todas las páginas, ya con el total. */
export const stampPages = (pdf, header) => {
  const total = pdf.getNumberOfPages();
  for (let page = 1; page <= total; page += 1) {
    pdf.setPage(page);
    drawHeader(pdf, header, page, total);
    drawFooter(pdf, header, page, total);
  }
};
