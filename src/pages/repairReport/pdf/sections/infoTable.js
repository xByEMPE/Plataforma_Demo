import { sectionTitle, drawLabelGrid } from '../layout';

/** Tabla de información (cliente, proyecto, aerogenerador, pala, servicio, responsable). Empieza página. */
export const drawInfoTable = (cursor, section) => {
  cursor.newPage();
  cursor.mark(section.id);
  sectionTitle(cursor, section.title);
  drawLabelGrid(cursor, section.rows, { columns: 2 });
};
