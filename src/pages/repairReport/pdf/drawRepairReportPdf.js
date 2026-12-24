import { imageToBase64 } from '@/pages/reportViewer/pdf/imageToBase64';
import { buildRepairReportModel, FORMAT_CODE } from './buildRepairReportModel';
import { createCursor, stampPages } from './layout';
import { drawCover } from './sections/cover';
import { contentsPageCount, drawContents } from './sections/contents';
import { drawDisclaimer } from './sections/disclaimer';
import { drawInfoTable } from './sections/infoTable';
import { drawDamageInfo } from './sections/damageInfo';
import { drawTools } from './sections/tools';
import { drawProcessSection } from './sections/processSection';
import { drawConsumables } from './sections/consumables';
import { drawSignatures } from './sections/signatures';

const DRAWERS = {
  cover: drawCover,
  disclaimer: drawDisclaimer,
  infoTable: drawInfoTable,
  damageInfo: drawDamageInfo,
  tools: drawTools,
  consumables: drawConsumables,
  signatures: drawSignatures,
};

/** Data URL de cada foto (o null: sin ruta, sin URL firmada, o no cargó). Nunca lanza. */
const loadPhotos = (photos, { photoUrl, loadImage }) =>
  Promise.all(
    photos.map(async (ph) => {
      if (!ph.storagePath || typeof photoUrl !== 'function') return null;
      try {
        const url = await photoUrl(ph.storagePath);
        if (!url) return null;
        return (await loadImage(url)) || null;
      } catch (err) {
        console.warn('[PDF informe] No se pudo cargar una foto:', err);
        return null;
      }
    }),
  );

/**
 * Dibuja el informe PRO-002 a partir del modelo (A4 vertical, mm).
 * @param {{ header: object, sections: Array<object> }} model  de buildRepairReportModel
 * @param {{ photoUrl?: (storagePath: string) => Promise<string|null>, loadImage?: (url: string) => Promise<string|null> }} opts
 *   `loadImage` (por omisión imageToBase64 del visor) convierte la URL en data URL; se puede cambiar en pruebas.
 * @returns {Promise<import('jspdf').jsPDF>}  con `repairReportToc.pages` (página donde empieza cada sección)
 */
export const drawRepairReportPdf = async (model, { photoUrl, loadImage = imageToBase64 } = {}) => {
  const jspdfModule = await import('jspdf');
  const JsPDF = jspdfModule.jsPDF || jspdfModule.default;
  const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pdf.setProperties({ title: `Informe de reparación ${model.header.code} v${model.header.versionNo}`, subject: FORMAT_CODE });

  const cursor = createCursor(pdf);
  let contents = null;
  for (const section of model.sections) {
    if (section.id === 'contents') {
      // se reservan sus páginas; se llena al final con la página real de cada sección
      contents = { section, firstPage: pdf.getNumberOfPages() + 1 };
      for (let i = 0; i < contentsPageCount(section); i += 1) cursor.newPage();
    } else if (section.kind === 'process') {
      const images = await loadPhotos(section.photos, { photoUrl, loadImage });
      drawProcessSection(cursor, section, images);
    } else if (DRAWERS[section.id]) {
      DRAWERS[section.id](cursor, section);
    }
  }
  if (contents) drawContents(pdf, contents.section, { firstPage: contents.firstPage, pages: cursor.pages });
  stampPages(pdf, model.header);
  pdf.repairReportToc = { pages: { ...cursor.pages } };
  return pdf;
};

/**
 * Arma el modelo, dibuja y descarga `Informe_<code>_v<version>.pdf`.
 * @returns {Promise<import('jspdf').jsPDF>}
 */
export const downloadRepairReportPdf = async (
  snapshot,
  { coordinatorName = null, clientSignerName = null, photoUrl, loadImage, save = (pdf, name) => pdf.save(name) } = {},
) => {
  const model = buildRepairReportModel(snapshot, { coordinatorName, clientSignerName });
  const pdf = await drawRepairReportPdf(model, { photoUrl, ...(loadImage ? { loadImage } : {}) });
  save(pdf, model.header.fileName);
  return pdf;
};
