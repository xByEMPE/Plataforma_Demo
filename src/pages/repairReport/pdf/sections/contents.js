import { PAGE, COLORS, setFont } from '../layout';

const ROW = 7;
const FIRST_ROW = PAGE.top + 14;
const PER_PAGE = Math.floor((PAGE.bottom - FIRST_ROW) / ROW) + 1;

/** Páginas que ocupa el índice (se reservan antes de dibujar las secciones). */
export const contentsPageCount = (section) => Math.max(1, Math.ceil(section.entries.length / PER_PAGE));

const isSubEntry = (entry) => entry.key.includes(':');

/**
 * Índice con la página real de cada sección. Se dibuja al final sobre las páginas reservadas
 * (`firstPage`…), cuando ya se sabe dónde empezó cada una (`pages`). Una entrada sin página no se lista.
 */
export const drawContents = (pdf, section, { firstPage, pages }) => {
  const entries = section.entries.filter((e) => pages[e.key]);
  const right = PAGE.width - PAGE.margin;
  entries.forEach((entry, i) => {
    const slot = i % PER_PAGE;
    if (slot === 0) {
      pdf.setPage(firstPage + Math.floor(i / PER_PAGE));
      setFont(pdf, 12, 'bold', COLORS.title);
      pdf.text(section.title, PAGE.margin, PAGE.top + 4);
    }
    const y = FIRST_ROW + slot * ROW;
    const sub = isSubEntry(entry);
    const x = sub ? PAGE.margin + 5 : PAGE.margin;
    const page = String(pages[entry.key]);
    const size = sub ? 8.5 : 9.5;
    const style = sub ? 'normal' : 'bold';
    setFont(pdf, size, style);
    pdf.text(entry.title, x, y);
    const dotsFrom = x + pdf.getTextWidth(entry.title) + 2;
    const dotsTo = right - pdf.getTextWidth(page) - 2;
    setFont(pdf, size, 'normal', COLORS.line); // los puntos se miden con la misma letra con la que se dibujan
    const dotW = pdf.getTextWidth('.');
    if (dotsTo - dotsFrom > dotW * 3) {
      pdf.text('.'.repeat(Math.floor((dotsTo - dotsFrom) / dotW)), dotsFrom, y);
    }
    setFont(pdf, size, style);
    pdf.text(page, right, y, { align: 'right' });
  });
};
