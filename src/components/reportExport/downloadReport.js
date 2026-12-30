// Descarga de un reporte ya armado (modelo de exportación) en PDF o Excel.
// Las librerías pesadas (jsPDF, escritor de Excel) se importan aquí con `import()` al pulsar el botón, nunca de forma
// estática, para que queden en trozos aparte y no engorden el paquete principal.

const PDF = {
  daily: async (model) => {
    const { dailyPdf, loadAssets, savePdf } = await import('@/lib/reportExport/pdfDaily');
    savePdf(dailyPdf(model, await loadAssets(model, { photos: true })), model.fileBase);
  },
  // El semanal incluye el detalle de cada jornada sin evidencias fotográficas: ni siquiera las pide.
  weekly: async (model) => {
    const { weeklyPdf, loadAssets, savePdf } = await import('@/lib/reportExport/pdfWeekly');
    savePdf(weeklyPdf(model, await loadAssets(model, { photos: false })), model.fileBase);
  },
};

const EXCEL = {
  daily: async (model) => {
    const [{ dailySheets }, { writeExcel }] = await Promise.all([
      import('@/lib/reportExport/excelSheets'),
      import('@/lib/reportExport/writeExcel'),
    ]);
    await writeExcel(dailySheets(model), model.fileBase);
  },
  weekly: async (model) => {
    const [{ weeklySheets }, { writeExcel }] = await Promise.all([
      import('@/lib/reportExport/excelSheets'),
      import('@/lib/reportExport/writeExcel'),
    ]);
    await writeExcel(weeklySheets(model), model.fileBase);
  },
};

/**
 * Genera y descarga el archivo.
 * @param {'daily'|'weekly'} kind
 * @param {'pdf'|'excel'} format
 * @param {{ fileBase: string }} model modelo de exportación (`getDailyExport` / `getWeeklyExport`)
 */
export const downloadReport = (kind, format, model) => (format === 'pdf' ? PDF : EXCEL)[kind](model);
