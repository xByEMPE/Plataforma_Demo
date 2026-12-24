import { describe, it, expect, vi } from 'vitest';
import { buildRepairReportModel, diffRepairReportSnapshots } from './buildRepairReportModel';
import { drawRepairReportPdf, downloadRepairReportPdf } from './drawRepairReportPdf';
import { paramLabel, paramLabelEs } from '@/pages/operations/review/parameterLabels';

// PDF de 1×1 px en PNG (válido para jsPDF) para la foto que sí carga.
const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

const CATEGORIES = ['Esmeriladoras, taladro y pistola de calor', 'Vacío', 'Medición', 'Varios'];
const tools = (usedIds = []) =>
  Array.from({ length: 39 }, (_, i) => ({
    id: i + 1,
    category: CATEGORIES[Math.floor(i / 10)],
    name: `Herramienta ${i + 1}`,
    used: usedIds.includes(i + 1),
  }));

const photo = (id, typeName, typeSort, processId) => ({
  photo_id: `ph-${id}`,
  photo_type_id: typeSort,
  type_name: typeName,
  type_sort: typeSort,
  storage_path: `dmg/${processId}/${id}.jpg`,
});

const fullSnapshot = () => ({
  format_version: 1,
  report: { folio: 'PE-0001-26/A-61', code: 'A-61', version_no: 2, generated_at: '2026-12-24T17:27:24.176371+00:00' },
  damage: {
    repair_number: '61', blade_serial: '600501', repair_type: 'ESTRUCTURAL', damage_type: 'IMPACTO DE RAYO',
    relative_humidity: 70, ambient_temperature: 36, severity: 3, depth: '2.5', shell_side: 'LW', edge_side: 'LE',
    radius_start_mm: 29000, radius_end_mm: 29070, length_mm: 260, width_mm: 90, inspection_date: '2026-12-10',
  },
  turbine: { name: 'WTG 301', model: 'V-100', manufacturer: 'VESTAS', tower_height_m: 80 },
  blade: { position: 'A', serial_number: '600501', length_m: 49, manufacturer: 'VESTAS', model: 'V100-49' },
  project: { code: 'PE-0001-26', name: 'Reparación de palas El Porvenir', client_name: 'GEMEX', wind_farm_name: 'El Porvenir' },
  technician: { name: 'Técnico Demo Uno' },
  tools: tools([2, 5]),
  tool_ids: [2, 5],
  processes: [
    // a propósito fuera de orden: el modelo los ordena por sort_order
    {
      process_id: 6, code: 'LFV', name: 'Laminación De Fibra De Vidrio', sort_order: 6, date: '2026-12-20',
      values: [{ key: 'numero_capas', unit: 'capas', value: 3 }, { key: 'descripcion_capas', unit: null, value: 'TX-BX-BX' }],
      materials: [{ material_id: 'm-1', name: 'RESINA EPOXI', quantity: 3.5, unit: 'kg', lot: 'L-1' }],
      photos: [photo(3, 'Estado final', 9, 6), photo(2, 'Estado inicial del daño', 7, 6)],
    },
    {
      process_id: 1, code: 'EPDR', name: 'Evaluación Previa De La Reparación', sort_order: 1, date: '2026-12-18',
      values: [{ key: 'extraccion_max_cw', unit: 'mm', value: 90 }, { key: 'profundidad', unit: 'mm', value: 3 }],
      materials: [], photos: [photo(1, 'Estado inicial del daño', 7, 1)],
    },
    {
      // sin valores, materiales ni fotos: se omite
      process_id: 3, code: 'ELG', name: 'Eliminación Del Gel Coat', sort_order: 3, date: '2026-12-19',
      values: [{ key: 'profundidad', unit: 'mm', value: null }], materials: [], photos: [],
    },
    {
      // solo un material: conserva su título
      process_id: 4, code: 'LIJ', name: 'Lijado', sort_order: 4, date: null,
      values: [], materials: [{ material_id: 'm-2', name: 'LIJA 60', quantity: 15, unit: 'pza', lot: null }], photos: [],
    },
  ],
  consumables: [
    { material_id: 'm-1', name: 'RESINA EPOXI', serial: 'NA', lot: 'L-1', expiry: 'NA', quantity: 3.5, unit: 'kg' },
    { material_id: 'm-3', name: 'GUANTES NITRILO', serial: 'NA', lot: 'NA', expiry: 'NA', quantity: 20, unit: 'par' },
  ],
});

const bareSnapshot = () => ({
  ...fullSnapshot(),
  report: { folio: 'PE-0001-26/A-7', code: 'A-7', version_no: 1, generated_at: '2026-12-24T17:00:00+00:00' },
  damage: { repair_number: '7', severity: null },
  project: { code: 'PE-0001-26', name: 'Reparación de palas El Porvenir', client_name: null, wind_farm_name: null },
  turbine: { name: null, model: null, manufacturer: null, tower_height_m: null },
  blade: { position: null, serial_number: null, length_m: null, manufacturer: null, model: null },
  technician: { name: null },
  tools: tools([]),
  tool_ids: [],
  processes: [
    { process_id: 1, code: 'EPDR', name: 'Evaluación Previa De La Reparación', sort_order: 1, date: '2026-12-18',
      values: [{ key: 'profundidad', unit: 'mm', value: 3 }], materials: [], photos: [] },
  ],
  consumables: [],
});

const ids = (model) => model.sections.map((s) => s.id);
const pdfText = (pdf) => pdf.output();

describe('buildRepairReportModel', () => {
  it('encabezado con código, versión de 4 dígitos, fecha y pie', () => {
    const { header } = buildRepairReportModel(fullSnapshot(), {});
    expect(header.system).toBe('SISTEMA DE GESTIÓN INTEGRAL');
    expect(header.title).toBe('Reporte de Reparación de Pala');
    expect(header.formatCode).toBe('VND-F01-COP-OPE-PRO-002');
    expect(header.codeLabel).toBe('Código: A-61');
    expect(header.versionLabel).toBe('Versión: 0002');
    expect(header.updatedLabel).toBe('Actualización: 24/12/2026');
    expect(header.footer).toBe('Vindgroup © 2026');
    expect(header.fileName).toBe('Informe_A-61_v2.pdf');
  });

  it('procesos en sort_order; omite el que no tiene valores, materiales ni fotos; conserva el que tiene alguno', () => {
    const model = buildRepairReportModel(fullSnapshot(), {});
    const processes = model.sections.filter((s) => s.id.startsWith('process-'));
    expect(processes.map((p) => p.title)).toEqual([
      'EVALUACIÓN PREVIA DE LA REPARACIÓN',
      'LIJADO',
      'LAMINACIÓN DE FIBRA DE VIDRIO',
    ]);
    const lij = processes[1];
    expect(lij.values).toEqual([]);
    expect(lij.photos).toEqual([]);
    expect(lij.date).toBeNull();
    expect(lij.materials).toEqual([{ name: 'LIJA 60', quantity: '15 pza', lot: null }]);
    expect(lij.showLot).toBe(false);
    const lfv = processes[2];
    expect(lfv.date).toBe('20/12/2026');
    expect(lfv.values).toEqual([
      { label: paramLabelEs('numero_capas'), value: '3 capas' },
      { label: paramLabelEs('descripcion_capas'), value: 'TX-BX-BX' },
    ]);
    // las fotos van por tipo (type_sort)
    expect(lfv.photos.map((p) => p.caption)).toEqual(['Estado inicial del daño', 'Estado final']);
    expect(lfv.photos[0].storagePath).toBe('dmg/6/2.jpg');
    expect(lfv.photosTitle).toBe('EVIDENCIA FOTOGRÁFICA Y DESCRIPCIÓN DE LA ACTIVIDAD');
  });

  it('orden de secciones y lista final de consumibles', () => {
    const model = buildRepairReportModel(fullSnapshot(), {});
    expect(ids(model)).toEqual([
      'cover', 'contents', 'disclaimer', 'infoTable', 'damageInfo', 'tools',
      'process-1', 'process-4', 'process-6', 'consumables', 'signatures',
    ]);
    const cons = model.sections.find((s) => s.id === 'consumables');
    expect(cons.title).toBe('LISTA DE LOS CONSUMIBLES UTILIZADOS EN LA REPARACIÓN');
    expect(cons.columns).toEqual(['CONSUMIBLES', 'NUMERO DE SERIE', 'NUMERO DE LOTE', 'FECHA DE CADUCIDAD', 'CANTIDAD UTILIZADA']);
    expect(cons.rows).toEqual([
      ['RESINA EPOXI', 'NA', 'L-1', 'NA', '3.5 kg'],
      ['GUANTES NITRILO', 'NA', 'NA', 'NA', '20 par'],
    ]);
  });

  it('omite la lista final sin consumibles y los datos vacíos', () => {
    const model = buildRepairReportModel(bareSnapshot(), {});
    expect(ids(model)).toEqual(['cover', 'contents', 'disclaimer', 'infoTable', 'damageInfo', 'tools', 'process-1', 'signatures']);
    const info = model.sections.find((s) => s.id === 'infoTable');
    const labels = info.rows.map((r) => r.label);
    expect(labels).not.toContain('Altura:');
    expect(labels).not.toContain('Número de serie:');
    expect(labels).toContain('Empresa que realiza el servicio:');
    info.rows.forEach((r) => expect(String(r.value || '').trim()).not.toBe(''));
    const damage = model.sections.find((s) => s.id === 'damageInfo');
    expect(damage.severity).toBeNull();
    expect(damage.position).toBeNull();
    expect(damage.rows).toEqual([{ label: 'No. de reparación:', value: '7' }]);
    const cover = model.sections.find((s) => s.id === 'cover');
    expect(cover.rows).toEqual([{ label: 'NÚMERO DE REPORTE:', value: '7' }]);
  });

  it('las 39 herramientas con X solo en las usadas, agrupadas por categoría', () => {
    const model = buildRepairReportModel(fullSnapshot(), {});
    const sec = model.sections.find((s) => s.id === 'tools');
    expect(sec.title).toBe('HERRAMIENTAS Y ÚTILES IMPLEMENTADOS');
    const all = sec.groups.flatMap((g) => g.tools);
    expect(all).toHaveLength(39);
    expect(all.filter((t) => t.mark === 'X').map((t) => t.name)).toEqual(['Herramienta 2', 'Herramienta 5']);
    expect(sec.groups.map((g) => g.category)).toEqual(CATEGORIES);
  });

  it('firmas: «Pendiente» sin coordinador ni cliente; «Electrónica» con nombre', () => {
    const pending = buildRepairReportModel(fullSnapshot(), {}).sections.find((s) => s.id === 'signatures');
    expect(pending.title).toBe('FIRMAS DEL REPORTE');
    expect(pending.signers).toEqual([
      { role: 'Responsable de la reparación:', signature: 'Electrónica', name: 'Técnico Demo Uno', position: 'Técnico en reparación de palas' },
      { role: 'Responsable de la revisión del informe:', signature: 'Pendiente', name: null, position: 'Coordinador de palas' },
      { role: 'Responsable de la validación por parte del cliente:', signature: 'Pendiente', name: null, position: 'Validación del cliente' },
    ]);
    const signed = buildRepairReportModel(fullSnapshot(), { coordinatorName: 'Ana Coord', clientSignerName: 'Omar Cliente' })
      .sections.find((s) => s.id === 'signatures');
    expect(signed.signers.map((s) => [s.signature, s.name])).toEqual([
      ['Electrónica', 'Técnico Demo Uno'], ['Electrónica', 'Ana Coord'], ['Electrónica', 'Omar Cliente'],
    ]);
  });

  it('información del daño: categorización, posición y dimensiones', () => {
    const damage = buildRepairReportModel(fullSnapshot(), {}).sections.find((s) => s.id === 'damageInfo');
    expect(damage.severity).toBe(3);
    expect(damage.rows).toContainEqual({ label: 'Humedad relativa (%):', value: '70' });
    expect(damage.rows).toContainEqual({ label: 'Profundidad:', value: '2.5 mm' });
    const legacy = fullSnapshot();
    legacy.damage.depth = '0.3 MM.';
    expect(buildRepairReportModel(legacy, {}).sections.find((s) => s.id === 'damageInfo').rows)
      .toContainEqual({ label: 'Profundidad:', value: '0.3 MM.' });
    expect(damage.position.shell).toEqual({ suction: 'X', pressure: '' });
    expect(damage.position.edge).toEqual({ leading: 'X', trailing: '' });
    expect(damage.position.rows).toContainEqual({ label: 'Dimensiones del daño (SW-largo x CW-ancho):', value: '260 x 90 mm' });
  });

  it('el índice lista solo lo que lleva el informe', () => {
    const contents = buildRepairReportModel(bareSnapshot(), {}).sections.find((s) => s.id === 'contents');
    const titles = contents.entries.map((e) => e.title);
    expect(titles).toEqual([
      'LIMITACIÓN DE RESPONSABILIDADES', 'TABLA DE INFORMACIÓN', 'INFORMACIÓN GENERAL DE LA REPARACIÓN',
      'HERRAMIENTAS Y ÚTILES IMPLEMENTADOS', 'EVALUACIÓN PREVIA DE LA REPARACIÓN', 'FIRMAS DEL REPORTE',
    ]);
    const full = buildRepairReportModel(fullSnapshot(), {}).sections.find((s) => s.id === 'contents');
    expect(full.entries.map((e) => e.title)).toContain('EVIDENCIA FOTOGRÁFICA Y DESCRIPCIÓN DE LA ACTIVIDAD');
    expect(full.entries.map((e) => e.title)).toContain('POSICIÓN DEL DAÑO');
    expect(full.entries.map((e) => e.title)).not.toContain('SUSTANCIAS QUÍMICAS UTILIZADAS');
  });

  it('el texto de limitación de responsabilidades es el del formato', () => {
    const sec = buildRepairReportModel(fullSnapshot(), {}).sections.find((s) => s.id === 'disclaimer');
    expect(sec.paragraphs).toHaveLength(3);
    expect(sec.paragraphs[1]).toBe(
      'La metodología empleada para la realización del trabajo de reparación es mediante técnicas de Rope Access o a través de canastilla.',
    );
  });

  it('las etiquetas de parámetros salen en español aunque la pantalla esté en otro idioma', () => {
    expect(paramLabelEs('extraccion_max_cw')).toBe('Extracción máx. en cuerda');
    expect(paramLabelEs('zz_libre')).toBe('Zz libre');
    expect(paramLabel('extraccion_max_cw')).toBe('Extracción máx. en cuerda');
  });
});

describe('diffRepairReportSnapshots', () => {
  it('[] entre versiones iguales (y sin versión anterior)', () => {
    expect(diffRepairReportSnapshots(fullSnapshot(), fullSnapshot())).toEqual([]);
    expect(diffRepairReportSnapshots(null, fullSnapshot())).toEqual([]);
  });

  it('detecta un valor cambiado, un consumible quitado, una herramienta marcada y una foto quitada', () => {
    const prev = fullSnapshot();
    const next = fullSnapshot();
    next.processes[1].values[0].value = 95; // EPDR extraccion_max_cw 90 → 95
    next.consumables = next.consumables.slice(0, 1); // sin guantes
    next.tools[9].used = true; // Herramienta 10
    next.processes[0].photos = next.processes[0].photos.filter((p) => p.photo_id !== 'ph-3');
    const diff = diffRepairReportSnapshots(prev, next);
    expect(diff).toEqual(expect.arrayContaining([
      { section: 'valores', label: `Evaluación Previa De La Reparación · ${paramLabelEs('extraccion_max_cw')}`, before: '90 mm', after: '95 mm' },
      { section: 'consumibles', label: 'GUANTES NITRILO', before: '20 par', after: null },
      { section: 'herramientas', label: 'Herramienta 10', before: 'Sin marcar', after: 'Marcada' },
      { section: 'fotos', label: 'Laminación De Fibra De Vidrio · Estado final', before: 'Incluida', after: null },
    ]));
    expect(diff).toHaveLength(4);
  });

  it('detecta un material cambiado en un proceso', () => {
    const prev = fullSnapshot();
    const next = fullSnapshot();
    next.processes[0].materials[0].quantity = 4;
    expect(diffRepairReportSnapshots(prev, next)).toEqual([
      { section: 'materiales', label: 'Laminación De Fibra De Vidrio · RESINA EPOXI (lote L-1)', before: '3.5 kg', after: '4 kg' },
    ]);
  });
});

describe('drawRepairReportPdf', () => {
  it('genera el PDF de un snapshot completo con encabezado «Página: 1 de N», N > 3 y fotos (cargada, sin URL y con error)', async () => {
    const model = buildRepairReportModel(fullSnapshot(), { coordinatorName: 'Ana Coord' });
    const photoUrl = vi.fn(async (path) => {
      if (path.endsWith('/1.jpg')) return 'https://example.test/1.jpg';
      if (path.endsWith('/2.jpg')) return null;
      throw new Error('sin red');
    });
    const loadImage = vi.fn(async () => PNG_1PX);
    const pdf = await drawRepairReportPdf(model, { photoUrl, loadImage });
    const n = pdf.getNumberOfPages();
    expect(n).toBeGreaterThan(3);
    const text = pdfText(pdf);
    expect(text).toContain(`Página: 1 de ${n}`);
    expect(text).toContain(`Página: ${n} de ${n}`);
    expect(text).toContain(`Pagina ${n} de ${n}`);
    expect(text).toContain('Código: A-61');
    expect(text).toContain('Versión: 0002');
    expect(text).toContain('Vindgroup © 2026');
    expect(text).toContain('LIMITACIÓN DE RESPONSABILIDADES');
    expect(text).toContain('EVIDENCIA FOTOGRÁFICA Y DESCRIPCIÓN DE LA ACTIVIDAD');
    expect(text).toContain('LISTA DE LOS CONSUMIBLES UTILIZADOS EN LA REPARACIÓN');
    expect(text).toContain('Firma: Electrónica');
    expect(text).toContain('Firma: Pendiente');
    expect(text).not.toContain('SUSTANCIAS QUÍMICAS UTILIZADAS');
    expect(text).not.toContain('ELIMINACIÓN DEL GEL COAT');
    expect(photoUrl).toHaveBeenCalledTimes(3);
    expect(loadImage).toHaveBeenCalledTimes(1);
    expect(loadImage).toHaveBeenCalledWith('https://example.test/1.jpg');
  });

  it('el índice muestra la página real de cada sección', async () => {
    const model = buildRepairReportModel(fullSnapshot(), {});
    const pdf = await drawRepairReportPdf(model, { photoUrl: async () => null });
    const { pages } = pdf.repairReportToc;
    // portada 1, índice 2, limitación 3, tabla de información 4
    expect(pages.disclaimer).toBe(3);
    expect(pages.infoTable).toBe(4);
    expect(pages['process-1']).toBeGreaterThan(pages.tools - 1);
    expect(pages['process-6']).toBeGreaterThan(pages['process-4']);
    expect(pages.signatures).toBeLessThanOrEqual(pdf.getNumberOfPages());
  });

  it('un snapshot sin fotos ni materiales también se genera, sin títulos vacíos', async () => {
    const model = buildRepairReportModel(bareSnapshot(), {});
    const photoUrl = vi.fn(async () => null);
    const pdf = await drawRepairReportPdf(model, { photoUrl });
    const n = pdf.getNumberOfPages();
    const text = pdfText(pdf);
    expect(text).toContain(`Página: 1 de ${n}`);
    expect(text).not.toContain('EVIDENCIA FOTOGRÁFICA');
    expect(text).not.toContain('LISTA DE LOS CONSUMIBLES');
    expect(text).not.toContain('MATERIALES Y CONSUMIBLES');
    expect(photoUrl).not.toHaveBeenCalled();
  });

  it('downloadRepairReportPdf guarda Informe_<code>_v<version>.pdf', async () => {
    const save = vi.fn();
    const pdf = await downloadRepairReportPdf(bareSnapshot(), { photoUrl: async () => null, save });
    expect(save).toHaveBeenCalledWith(pdf, 'Informe_A-7_v1.pdf');
  });
});
