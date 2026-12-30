// Escritor de Excel (delgado): hojas de `excelSheets.js` → archivo .xlsx descargado en el navegador.
// Único lugar que toca la librería (`write-excel-file`, ya usada en materialConsumption); se importa al pulsar el botón
// para que quede en un trozo aparte del paquete.

const MIN_WIDTH = 10;
const MAX_WIDTH = 60;

const toCell = (value, isBold) => {
  if (value == null) return null;
  if (typeof value === 'number') return { value, type: Number, ...(isBold && { fontWeight: 'bold' }) };
  return { value: String(value), type: String, ...(isBold && { fontWeight: 'bold' }) };
};

/** Ancho de cada columna según su contenido; las filas de una sola celda (títulos) no la ensanchan. */
const columnWidths = (rows) => {
  const count = Math.max(1, ...rows.map((r) => r.length));
  return Array.from({ length: count }, (_, i) => {
    const longest = rows.reduce((max, r) => (r.length > 1 && r[i] != null ? Math.max(max, String(r[i]).length) : max), 0);
    return { width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, longest + 2)) };
  });
};

/**
 * Genera y descarga el libro.
 * @param {{ name: string, rows: (string|number|null)[][], bold?: number[] }[]} sheets
 * @param {string} fileName con o sin «.xlsx»
 */
export async function writeExcel(sheets, fileName) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const book = sheets.map(({ name, rows, bold = [] }) => ({
    sheet: name,
    data: rows.map((row, i) => row.map((value) => toCell(value, bold.includes(i)))),
    columns: columnWidths(rows),
  }));
  await writeXlsxFile(book).toFile(/\.xlsx$/i.test(fileName) ? fileName : `${fileName}.xlsx`);
}
