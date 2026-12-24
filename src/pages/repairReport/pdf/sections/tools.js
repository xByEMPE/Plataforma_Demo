import { PAGE, CONTENT_WIDTH, COLORS, setFont, sectionTitle, drawMarkBox, wrap, lineHeight, MULTILINE } from '../layout';

const COLUMNS = 2;
const ROW_H = 6;

/** Herramientas y útiles implementados: todas las del catálogo por categoría, con X en las usadas. */
export const drawTools = (cursor, section) => {
  const { pdf } = cursor;
  cursor.ensure(30);
  cursor.y += 2;
  cursor.mark(section.id);
  sectionTitle(cursor, section.title);
  const colW = CONTENT_WIDTH / COLUMNS;
  section.groups.forEach((group) => {
    cursor.ensure(ROW_H * 2);
    pdf.setFillColor(...COLORS.band);
    pdf.rect(PAGE.margin, cursor.y, CONTENT_WIDTH, ROW_H, 'F');
    setFont(pdf, 8.5, 'bold', COLORS.title);
    pdf.text(group.category.toLocaleUpperCase('es-MX'), PAGE.margin + 1.5, cursor.y + 4.2);
    cursor.y += ROW_H + 1;
    for (let i = 0; i < group.tools.length; i += COLUMNS) {
      setFont(pdf, 8, 'normal');
      const cells = group.tools.slice(i, i + COLUMNS).map((tool) => ({ tool, lines: wrap(pdf, tool.name, colW - 12) }));
      const h = Math.max(ROW_H, ...cells.map((c) => c.lines.length * lineHeight(8) + 2.5));
      cursor.ensure(h);
      cells.forEach(({ tool, lines }, k) => {
        const x = PAGE.margin + k * colW;
        setFont(pdf, 8, 'normal');
        pdf.text(lines, x + 1.5, cursor.y + 3.6, MULTILINE);
        drawMarkBox(pdf, x + colW - 8, cursor.y, tool.mark);
      });
      cursor.y += h;
    }
    cursor.y += 1.5;
  });
  cursor.y += 3;
};
