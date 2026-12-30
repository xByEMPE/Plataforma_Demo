// Utilidades de dibujo con jsPDF para los PDF de reportes (diario y semanal): texto seguro para WinAnsi, cursor de página con
// salto automático, tablas con encabezado que se repite, imágenes y descarga de recursos. Se carga siempre con import() diferido.
// Las tablas se dibujan a mano (sin jspdf-autotable) para no sumar dependencias. Medidas en milímetros, página carta.
import { jsPDF } from 'jspdf';

export const MARGIN = { left: 12, right: 12, top: 18, bottom: 14 };
export const COLORS = { ink: [31, 35, 40], gold: [176, 138, 30], line: [170, 170, 170], band: [232, 232, 232], muted: [110, 110, 110], alert: [180, 40, 40] };
const PAD = 1.2;
const DASH = '—';
export const LOGO_URL = '/icons/vindgroup-pdf-logo.png';
const LOGO_BOX_W = 38; // ancho que se reserva a la derecha del encabezado (logo + palabra VINDGROUP + nota)
const LOGO_SIZE = 18; // el isotipo es cuadrado: se ajusta por alto dentro de este cuadro
export const IMAGE_TIMEOUT_MS = 15000;

/** Texto → cadena que la fuente estándar de jsPDF (WinAnsi) puede escribir: sustituye símbolos comunes y quita el resto. */
export const pdfSafe = (value) => {
  if (typeof value === 'number' && !Number.isFinite(value)) return DASH;
  return String(value ?? '')
    .normalize('NFC')
    .replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/≠/g, '!=').replace(/→/g, '->').replace(/←/g, '<-')
    .replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/…/g, '...').replace(/[‐‑‒―−]/g, '-')
    .replace(/[    ]/g, ' ')
    .replace(/[^\x20-\x7E\xA1-\xFF–—•]/g, '');
};

export const createDoc = ({ orientation = 'portrait', compress = true } = {}) =>
  new jsPDF({ unit: 'mm', format: 'letter', orientation, compress });

export const pageBox = (doc) => {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  return { w, h, left: MARGIN.left, right: w - MARGIN.right, width: w - MARGIN.left - MARGIN.right, top: MARGIN.top, bottom: h - MARGIN.bottom };
};

/** Cursor vertical sobre la página actual del documento. */
export const startCursor = (doc) => ({ doc, y: MARGIN.top });

/** Nueva página con la misma orientación que la actual. */
export const newPage = (c) => {
  const { w, h } = pageBox(c.doc);
  c.doc.addPage('letter', w > h ? 'landscape' : 'portrait');
  c.y = MARGIN.top;
};

/** Si no caben `height` mm antes del margen inferior, abre página nueva (devuelve true). */
export const ensureSpace = (c, height) => {
  if (c.y + height <= pageBox(c.doc).bottom) return false;
  newPage(c);
  return true;
};

const setFont = (doc, { size = 8, bold = false, italic = false } = {}) => {
  doc.setFont('helvetica', bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'normal');
  doc.setFontSize(size);
};
const lineHeight = (size) => size * 0.42;

/** Líneas que caben en `width` mm; parte también las palabras más largas que el ancho. */
export const wrapText = (doc, value, width, style = {}) => {
  setFont(doc, style);
  const out = [];
  for (const raw of pdfSafe(value).split('\n')) {
    for (const line of doc.splitTextToSize(raw, Math.max(width, 1))) {
      if (doc.getTextWidth(line) <= width || line.length < 2) {
        out.push(line);
        continue;
      }
      let chunk = '';
      for (const ch of line) {
        if (chunk && doc.getTextWidth(chunk + ch) > width) {
          out.push(chunk);
          chunk = '';
        }
        chunk += ch;
      }
      out.push(chunk);
    }
  }
  return out.length ? out : [''];
};

/** Escribe una línea (ya envuelta) con `baseline: top`; el texto siempre pasa por pdfSafe. */
export const put = (doc, value, x, y, { align = 'left', size = 8, bold = false, italic = false, color = COLORS.ink } = {}) => {
  setFont(doc, { size, bold, italic });
  doc.setTextColor(...color);
  doc.text(pdfSafe(value), x, y, { align, baseline: 'top' });
};

const strokeRect = (doc, x, y, w, h, fill = null) => {
  doc.setDrawColor(...COLORS.line);
  doc.setLineWidth(0.2);
  if (fill) {
    doc.setFillColor(...fill);
    doc.rect(x, y, w, h, 'FD');
  } else {
    doc.rect(x, y, w, h, 'S');
  }
};

/** Párrafo envuelto de ancho completo; devuelve su alto. */
export const drawParagraph = (c, value, { size = 7, italic = false, bold = false, color = COLORS.muted, x, width } = {}) => {
  const box = pageBox(c.doc);
  const left = x ?? box.left;
  const lines = wrapText(c.doc, value, width ?? box.width, { size, italic, bold });
  const h = lines.length * lineHeight(size);
  ensureSpace(c, h);
  lines.forEach((line, i) => put(c.doc, line, left, c.y + i * lineHeight(size), { size, italic, bold, color }));
  c.y += h + 1.5;
  return h;
};

/** Barra de título de sección (texto en mayúsculas, ya traducido). Mantiene la barra junto con lo que sigue. */
export const drawSectionTitle = (c, title, { keepWith = 14, x, width } = {}) => {
  const box = pageBox(c.doc);
  ensureSpace(c, 6 + keepWith);
  const left = x ?? box.left;
  const w = width ?? box.width;
  c.doc.setFillColor(...COLORS.ink);
  c.doc.rect(left, c.y, w, 6, 'F');
  put(c.doc, String(title).toUpperCase(), left + 2, c.y + 1.6, { size: 8, bold: true, color: [255, 255, 255] });
  c.y += 6;
};

/**
 * Pares «rótulo / valor» en una columna de ancho `w`. Devuelve `{ height, draw(x, y) }` para poder medir antes de pintar
 * (así dos columnas lado a lado caben en la misma página).
 */
export const kvBlock = (doc, pairs, w, { labelRatio = 0.42, size = 7.5 } = {}) => {
  const labelW = w * labelRatio;
  // Un par con rótulo nulo es una sola celda de ancho completo (p. ej. «Torres: 206»).
  const rows = pairs.map(([label, value]) => {
    const full = label == null;
    const l = full ? [] : wrapText(doc, label, labelW - 2 * PAD, { size, bold: true });
    const v = wrapText(doc, value, (full ? w : w - labelW) - 2 * PAD, { size });
    return { full, l, v, h: Math.max(l.length, v.length) * lineHeight(size) + 2 * PAD };
  });
  return {
    height: rows.reduce((sum, r) => sum + r.h, 0),
    draw: (x, y) => {
      const lines = (list, left, top, style) => list.forEach((line, i) => put(doc, line, left, top + PAD + i * lineHeight(size), style));
      let top = y;
      for (const r of rows) {
        if (r.full) {
          strokeRect(doc, x, top, w, r.h);
          lines(r.v, x + PAD, top, { size });
        } else {
          strokeRect(doc, x, top, labelW, r.h, COLORS.band);
          strokeRect(doc, x + labelW, top, w - labelW, r.h);
          lines(r.l, x + PAD, top, { size, bold: true });
          lines(r.v, x + labelW + PAD, top, { size });
        }
        top += r.h;
      }
    },
  };
};

/** Pinta varios bloques lado a lado (misma `y`), cuidando que quepan en la página; avanza el cursor al más alto. */
export const drawColumns = (c, blocks, gap = 4) => {
  const box = pageBox(c.doc);
  const w = (box.width - gap * (blocks.length - 1)) / blocks.length;
  const built = blocks.map((b) => b(w));
  const height = Math.max(...built.map((b) => b.height));
  ensureSpace(c, height);
  built.forEach((b, i) => b.draw(box.left + i * (w + gap), c.y));
  c.y += height + 2;
};

/**
 * Tabla con borde, encabezado y salto de página automático (el encabezado se repite).
 * columns: [{ label, w (peso), align }]; rows: [{ cells, bold, fill }] o arreglos de celdas; celda = texto | número | null | { text, span, align, bold }.
 */
export const drawTable = (c, { columns, rows, size = 7.5, header = true }) => {
  const { doc } = c;
  const box = pageBox(doc);
  const total = columns.reduce((sum, col) => sum + col.w, 0);
  const xs = [];
  let acc = box.left;
  for (const col of columns) {
    xs.push(acc);
    acc += (col.w / total) * box.width;
  }
  xs.push(box.right);

  const layout = (cells, bold) => {
    const out = [];
    let i = 0;
    for (const raw of cells) {
      const cell = raw != null && typeof raw === 'object' ? raw : { text: raw };
      const span = Math.max(1, cell.span ?? 1);
      const x = xs[i];
      const w = xs[Math.min(i + span, columns.length)] - x;
      const isBold = cell.bold ?? bold;
      const lines = wrapText(doc, cell.text == null ? '' : cell.text, w - 2 * PAD, { size, bold: isBold });
      out.push({ x, w, lines, bold: isBold, align: cell.align ?? columns[i]?.align ?? 'left' });
      i += span;
    }
    return { cells: out, h: Math.max(...out.map((o) => o.lines.length)) * lineHeight(size) + 2 * PAD };
  };

  const paint = ({ cells, h }, fill, color = COLORS.ink) => {
    for (const cell of cells) {
      strokeRect(doc, cell.x, c.y, cell.w, h, fill);
      const tx = cell.align === 'center' ? cell.x + cell.w / 2 : cell.align === 'right' ? cell.x + cell.w - PAD : cell.x + PAD;
      cell.lines.forEach((line, i) => put(doc, line, tx, c.y + PAD + i * lineHeight(size), { size, bold: cell.bold, align: cell.align, color }));
    }
    c.y += h;
  };

  const head = header ? layout(columns.map((col) => ({ text: String(col.label ?? '').toUpperCase(), align: 'center', bold: true })), true) : null;
  const drawHead = () => { if (head) paint(head, COLORS.band); };

  const first = rows.length ? layout(Array.isArray(rows[0]) ? rows[0] : rows[0].cells, !Array.isArray(rows[0]) && rows[0].bold) : null;
  ensureSpace(c, (head?.h ?? 0) + (first?.h ?? 0));
  drawHead();
  for (const row of rows) {
    const cells = Array.isArray(row) ? row : row.cells;
    const laid = layout(cells, !Array.isArray(row) && Boolean(row.bold));
    if (ensureSpace(c, laid.h)) drawHead();
    paint(laid, Array.isArray(row) ? null : row.fill ?? null);
  }
  c.y += 2;
};

/** Inserta una imagen (data-URL) ajustada y centrada en la caja; devuelve false si no se pudo. */
export const drawImageFit = (doc, dataUrl, x, y, w, h) => {
  if (!dataUrl) return false;
  try {
    const props = doc.getImageProperties(dataUrl);
    const scale = Math.min(w / props.width, h / props.height);
    const iw = props.width * scale;
    const ih = props.height * scale;
    doc.addImage(dataUrl, props.fileType, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
    return true;
  } catch {
    return false;
  }
};

/**
 * Encabezado de documento: líneas de texto a la izquierda, logo (o la palabra VINDGROUP) a la derecha. Devuelve el alto usado.
 * left: [{ text, size, bold, color }]
 */
export const drawBanner = (c, { left, rightNote, logo }) => {
  const { doc } = c;
  const box = pageBox(doc);
  const leftWidth = box.width - LOGO_BOX_W - 4; // las líneas de la izquierda no pasan por debajo del logo
  let y = c.y;
  for (const line of left) {
    const size = line.size ?? 8;
    for (const piece of wrapText(doc, line.text, leftWidth, line)) {
      put(doc, piece, box.left, y, { ...line, size });
      y += lineHeight(size) + 1.2;
    }
  }
  const rightX = box.right;
  let ry = c.y;
  if (drawImageFit(doc, logo, rightX - LOGO_SIZE, ry, LOGO_SIZE, LOGO_SIZE)) {
    ry += LOGO_SIZE + 1;
    put(doc, 'VINDGROUP', rightX, ry, { size: 11, bold: true, align: 'right' });
    ry += 6;
  } else {
    put(doc, 'VINDGROUP', rightX, ry, { size: 15, bold: true, align: 'right' });
    ry += 8;
  }
  if (rightNote) {
    const lines = Array.isArray(rightNote) ? rightNote : [rightNote];
    for (const note of lines) {
      put(doc, note.text, rightX, ry, { size: 7.5, align: 'right', ...note });
      ry += 4;
    }
  }
  const bottom = Math.max(y, ry) + 1;
  doc.setDrawColor(...COLORS.gold);
  doc.setLineWidth(0.7);
  doc.line(box.left, bottom, box.right, bottom);
  c.y = bottom + 3;
  return c.y;
};

/** Pone en cada página el título arriba y «n/N» abajo a la derecha. Se llama una vez, al final. */
export const stampPages = (doc, title) => {
  const total = doc.getNumberOfPages();
  for (let n = 1; n <= total; n += 1) {
    doc.setPage(n);
    const box = pageBox(doc);
    const [line] = wrapText(doc, title, box.width, { size: 7 });
    put(doc, line, box.left, 7.5, { size: 7, color: COLORS.muted });
    put(doc, `${n}/${total}`, box.right, box.h - 9, { size: 8, align: 'right', color: COLORS.muted });
  }
};

// ---------- recursos (logo, fotos, firma) ----------

const decodeImage = async (blob) => {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('imagen no válida'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
};

const loadImage = async (url, { maxSide, png }, signal) => {
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const bitmap = await decodeImage(await response.blob());
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!png) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.85) || null;
  } catch {
    return null;
  }
};

/**
 * URL → data-URL reducida a `maxSide` px (JPEG, o PNG si hace falta transparencia); cualquier fallo → null.
 * A los 15 s se aborta la petición y devuelve null (una descarga colgada no deja el botón en «Generando…»).
 */
export const fetchImage = async (url, { maxSide = 600, png = false } = {}) => {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, IMAGE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([loadImage(url, { maxSide, png }, controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const inBatches = async (items, size, fn) => {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
};

/**
 * Descarga logo, fotos y firma(s) del modelo (diario o semanal) como data-URL; lo que falle queda en null.
 * Con `photos: false` (semanal) no pide ninguna foto. Devuelve `{ logo, photos: Map<url, dataUrl|null>, signature, signatures: Map }`.
 */
export const loadAssets = async (model, { photos = true } = {}) => {
  const dailies = model?.dailies ?? [model].filter(Boolean);
  const photoUrls = photos ? [...new Set(dailies.flatMap((d) => d.photos ?? []).map((p) => p.url).filter(Boolean))] : [];
  const signatureUrls = [...new Set(dailies.map((d) => d.signature?.url).filter(Boolean))];
  const photoMap = new Map();
  const signatures = new Map();
  const [logo] = await Promise.all([
    fetchImage(LOGO_URL, { maxSide: 500 }),
    inBatches(photoUrls, 4, async (url) => photoMap.set(url, await fetchImage(url, { maxSide: 600 }))),
    inBatches(signatureUrls, 4, async (url) => signatures.set(url, await fetchImage(url, { maxSide: 400, png: true }))),
  ]);
  return { logo, photos: photoMap, signature: model?.signature?.url ? signatures.get(model.signature.url) ?? null : null, signatures };
};

/** Descarga el documento con la extensión .pdf. */
export const savePdf = (doc, fileName) => {
  doc.save(/\.pdf$/i.test(fileName) ? fileName : `${fileName}.pdf`);
};

/** Opciones: acepta un traductor suelto o `{ t, compress }`. */
export const readOptions = (options) => (typeof options === 'function' ? { t: options } : options ?? {});
