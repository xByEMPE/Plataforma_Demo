import { PAGE, COLORS, setFont } from '../layout';

/** Portada: título y parque, aerogenerador, pala y número de reporte (lo que haya). Página 1. */
export const drawCover = (cursor, section) => {
  const { pdf } = cursor;
  const cx = PAGE.width / 2;
  setFont(pdf, 20, 'bold', COLORS.title);
  pdf.text(section.title, cx, 110, { align: 'center' });
  pdf.setDrawColor(...COLORS.title);
  pdf.setLineWidth(0.6);
  pdf.line(PAGE.margin + 25, 116, PAGE.width - PAGE.margin - 25, 116);
  let y = 132;
  section.rows.forEach((r) => {
    setFont(pdf, 13, 'bold');
    pdf.text(r.label, cx - 2, y, { align: 'right' });
    setFont(pdf, 13, 'normal');
    pdf.text(r.value, cx + 2, y);
    y += 11;
  });
  cursor.y = PAGE.bottom;
};
