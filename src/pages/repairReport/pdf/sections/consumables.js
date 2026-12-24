import { sectionTitle, drawTable } from '../layout';

const WIDTHS = [58, 28, 36, 30, 28];

/** Lista de los consumibles utilizados en la reparación (todos los consumos no anulados). Empieza página. */
export const drawConsumables = (cursor, section) => {
  cursor.newPage();
  cursor.mark(section.id);
  sectionTitle(cursor, section.title);
  drawTable(cursor, {
    columns: section.columns,
    widths: WIDTHS,
    rows: section.rows,
    size: 7.5,
    align: ['left', 'center', 'center', 'center', 'center'],
  });
};
