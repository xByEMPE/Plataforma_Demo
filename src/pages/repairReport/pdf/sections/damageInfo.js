import { PAGE, COLORS, setFont, sectionTitle, drawLabelGrid, drawMarkBox } from '../layout';

const subTitle = (cursor, text) => {
  const { pdf } = cursor;
  cursor.ensure(18);
  setFont(pdf, 9.5, 'bold', COLORS.title);
  cursor.y += 4;
  pdf.text(text, PAGE.width / 2, cursor.y, { align: 'center' });
  cursor.y += 4;
};

/** Renglón «Etiqueta  [op1] [op2] …» con la X en la que corresponde. */
const drawChoiceRow = (cursor, label, options) => {
  const { pdf } = cursor;
  cursor.ensure(9);
  setFont(pdf, 8.5, 'bold');
  pdf.text(label, PAGE.margin, cursor.y + 3.6);
  let x = PAGE.margin + 45;
  options.forEach((o) => {
    setFont(pdf, 8.5, 'normal');
    pdf.text(o.label, x, cursor.y + 3.6);
    const w = pdf.getTextWidth(o.label);
    drawMarkBox(pdf, x + w + 1.5, cursor.y, o.mark);
    x += w + 14;
  });
  cursor.y += 8;
};

/** Información general de la reparación / del daño, categorización y posición del daño. */
export const drawDamageInfo = (cursor, section) => {
  cursor.ensure(40);
  cursor.y += 2;
  cursor.mark(section.id);
  sectionTitle(cursor, section.title);
  subTitle(cursor, section.subtitle);
  drawLabelGrid(cursor, section.rows, { columns: 2 });
  if (section.severity) {
    drawChoiceRow(cursor, 'Categorización:', [1, 2, 3, 4, 5].map((n) => ({
      label: String(n), mark: n === section.severity ? 'X' : '',
    })));
  }
  const pos = section.position;
  if (!pos) return;
  cursor.ensure(30);
  cursor.mark(`${section.id}:position`);
  subTitle(cursor, pos.title);
  if (pos.shell) {
    drawChoiceRow(cursor, 'Concha:', [
      { label: 'Concha succión', mark: pos.shell.suction },
      { label: 'Concha presión', mark: pos.shell.pressure },
    ]);
  }
  if (pos.edge) {
    drawChoiceRow(cursor, 'Borde:', [
      { label: 'Borde de ataque', mark: pos.edge.leading },
      { label: 'Borde de salida', mark: pos.edge.trailing },
    ]);
  }
  drawLabelGrid(cursor, pos.rows, { columns: 2 });
};
