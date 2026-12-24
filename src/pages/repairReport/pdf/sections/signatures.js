import { PAGE, CONTENT_WIDTH, COLORS, setFont, sectionTitle, wrap, lineHeight, MULTILINE } from '../layout';

const HEIGHT = 48;

/** Firmas del reporte: técnico, coordinador que revisó y cliente («Electrónica» o «Pendiente»). */
export const drawSignatures = (cursor, section) => {
  const { pdf } = cursor;
  cursor.ensure(HEIGHT + 14);
  cursor.y += 2;
  cursor.mark(section.id);
  sectionTitle(cursor, section.title, { keepWith: HEIGHT });
  const colW = CONTENT_WIDTH / section.signers.length;
  const top = cursor.y + 2;
  section.signers.forEach((s, i) => {
    const x = PAGE.margin + i * colW;
    pdf.setDrawColor(...COLORS.line);
    pdf.setLineWidth(0.2);
    pdf.rect(x, top, colW, HEIGHT, 'S');
    let y = top + 5;
    setFont(pdf, 8.5, 'bold');
    const role = wrap(pdf, s.role, colW - 4);
    pdf.text(role, x + 2, y, MULTILINE);
    y += role.length * lineHeight(8.5) + 6;
    const lines = [`Firma: ${s.signature}`, s.name ? `Nombre: ${s.name}` : null, `Puesto: ${s.position}`].filter(Boolean);
    lines.forEach((line) => {
      setFont(pdf, 8.5, 'normal');
      const wrapped = wrap(pdf, line, colW - 4);
      pdf.text(wrapped, x + 2, y, MULTILINE);
      y += wrapped.length * lineHeight(8.5) + 1.5;
    });
  });
  cursor.y = top + HEIGHT + 4;
};
