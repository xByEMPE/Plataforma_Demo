import { PAGE, CONTENT_WIDTH, setFont, sectionTitle, lineHeight, wrap, MULTILINE } from '../layout';

/** Limitación de responsabilidades (texto fijo del formato), en su propia página. */
export const drawDisclaimer = (cursor, section) => {
  const { pdf } = cursor;
  cursor.newPage();
  cursor.mark(section.id);
  sectionTitle(cursor, section.title);
  cursor.y += 4;
  const size = 10;
  section.paragraphs.forEach((paragraph) => {
    setFont(pdf, size, 'normal');
    const lines = wrap(pdf, paragraph, CONTENT_WIDTH);
    cursor.ensure(lines.length * lineHeight(size));
    pdf.text(lines, PAGE.margin, cursor.y, MULTILINE);
    cursor.y += lines.length * lineHeight(size) + 5;
  });
};
