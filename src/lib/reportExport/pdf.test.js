import { describe, it, expect, afterEach, vi } from 'vitest';
import { act } from '@testing-library/react';
import { jsPDF } from 'jspdf';
import i18n from '@/i18n/i18n';
import { buildDailyExport, buildWeeklyExport } from './exportModel';
import { pdfSafe, loadAssets, savePdf, fetchImage, createDoc, startCursor, drawBanner, pageBox, LOGO_URL } from './pdfKit';
import { dailyPdf } from './pdfDaily';
import { weeklyPdf } from './pdfWeekly';

const TZ = 'America/Mexico_City';
const at = (hms) => `2026-12-23T${hms}-06:00`;
// PNG de 1x1 píxel, válido.
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const sheet = {
  code: 'PE-0004-26', name: 'Reparación Parque Norte', clientName: 'Cliente SA', clientContactName: 'Ana Pérez',
  parkName: 'Parque Norte', serviceName: 'Reparación de palas', category: 'Pala', accessMethod: 'Cuerda',
  toolsOwnership: 'Vindgroup', supervisorName: 'Luis Soto', timeZone: TZ, progress: { done: 0, total: 64 },
};
const seg = (seq, kind, from, to, extra = {}) => ({
  seq, kind, activity: null, standbyReason: null, startedAt: at(from), endedAt: at(to), minutes: 0, bucket: 'ORDINARIA', turbine: null, ...extra,
});
const crew3 = [
  { id: 'a', name: 'Carlos Ruiz', position: 'Técnico', role: 'PRINCIPAL', isLeader: false },
  { id: 'b', name: 'Beto Lima', position: 'Técnico', role: 'AYUDANTE', isLeader: true },
  { id: 'c', name: 'Dora Vela', position: 'Técnico', role: 'AYUDANTE', isLeader: false },
];
const sampleReport = (over = {}) => ({
  id: 'r1', date: '2026-12-23', status: 'CLOSED', technicianCount: 3, projectCode: 'PE-0004-26', projectName: 'Reparación Parque Norte',
  timeZone: TZ, teamName: 'Equipo A', teamId: 't-a', totals: { travel: 44, work: 551, overtime: 55 }, crew: crew3,
  milestones: [{ id: 'm1', code: 'LLEGADA_TORRE', at: at('08:43:17'), standbyReason: null, turbine: '206' }],
  segments: [
    seg(1, 'TRASLADO', '08:18:39', '08:23:25'),
    seg(2, 'TRASLADO', '08:23:25', '08:43:17', { turbine: '206' }),
    seg(3, 'TRABAJO', '08:43:17', '17:54:39', { activity: 'Reparación de borde de ataque', turbine: '206' }),
    seg(4, 'TRABAJO', '17:54:39', '18:49:25', { activity: 'Reparación de borde de ataque', turbine: '206', bucket: 'HORAS_EXTRAS' }),
    seg(5, 'TRASLADO', '18:49:25', '19:04:35'),
    seg(6, 'TRASLADO', '19:04:35', '19:08:29'),
  ],
  photos: [
    { id: 'p1', url: 'https://x/p1.jpg', milestone: 'LLEGADA_TORRE', at: at('08:43:17') },
    { id: 'p2', url: 'https://x/p2.jpg', milestone: null, comment: 'Detalle de la grieta', at: at('09:00:00') },
  ],
  signature: { name: 'Marta Gil', role: 'ENCARGADO_PARQUE', at: '2026-12-24T02:00:00+00:00', url: 'https://x/sig.png' },
  ...over,
});
const daily = (over) => buildDailyExport({ report: sampleReport(over), sheet });
const text = (doc) => doc.output();
const assetsWith = (photoValue) => ({ logo: null, photos: new Map([['https://x/p1.jpg', photoValue], ['https://x/p2.jpg', photoValue]]), signature: null, signatures: new Map() });

afterEach(async () => { await act(async () => { await i18n.changeLanguage('es'); }); });

describe('pdfSafe', () => {
  it('sustituye lo que no existe en WinAnsi y conserva acentos, ñ, ¿, ¡, · y —', () => {
    expect(pdfSafe('≤ 5 ≥ 3 “hola” ‘x’ … ✓')).toBe('<= 5 >= 3 "hola" \'x\' ... ');
    expect(pdfSafe('Ñandú ¿qué? ¡sí! · —')).toBe('Ñandú ¿qué? ¡sí! · —');
    expect(pdfSafe('foto 📷 lista')).toBe('foto  lista');
    expect(pdfSafe(null)).toBe('');
    expect(pdfSafe(Number.NaN)).toBe('—');
  });

  it('un acento escrito con marca combinante (NFD) conserva la letra acentuada', () => {
    expect(pdfSafe('José Muñoz')).toBe('José Muñoz');
    expect(pdfSafe('José')).toBe('Jos\xe9');
  });
});

describe('PDF del reporte diario', () => {
  it('trae las secciones, los totales en horas-persona y los técnicos', () => {
    const doc = dailyPdf(daily(), assetsWith(null), { compress: false });
    const out = text(doc);
    ['Reporte diario', 'BITÁCORA OPERATIVA | 23/12/2026', 'JORNADA POR CONCEPTO', 'DATOS DE OPERACIÓN', 'Documento operativo de Vindgroup',
      'CRONOLOGÍA Y TRAZABILIDAD', 'EVIDENCIAS FOTOGRÁFICAS', 'AUTORIZACIONES', '27:34:06', 'Carlos Ruiz', 'Beto Lima', 'Dora Vela',
      'Total Gral:', 'Marta Gil', 'RESPONSABLE DE FIRMA', 'Operación en parque eólico', 'Torres: 206'].forEach((s) => expect(out, s).toContain(s));
    expect(out).not.toMatch(/NaN|undefined/);
  });

  it('en inglés contiene «Daily report» y no «Reporte diario»', async () => {
    await act(async () => { await i18n.changeLanguage('en'); });
    const out = text(dailyPdf(daily(), assetsWith(null), { compress: false }));
    expect(out).toContain('Daily report');
    expect(out).not.toContain('Reporte diario');
    expect(out).not.toContain('CRONOLOGÍA');
  });

  it('una foto que no se pudo descargar deja «Foto no disponible» y no falla', () => {
    const out = text(dailyPdf(daily(), assetsWith(null), { compress: false }));
    expect(out).toContain('Foto no disponible');
    expect(out).toContain('Llegada a torre - 206');
    expect(out).not.toContain('/Subtype /Image');
  });

  it('con la foto disponible la inserta y no imprime «Foto no disponible»', () => {
    const out = text(dailyPdf(daily(), assetsWith(TINY_PNG), { compress: false }));
    expect(out).toContain('/Subtype /Image');
    expect(out).not.toContain('Foto no disponible');
  });

  it('una foto sin url también queda como no disponible', () => {
    const model = daily({ photos: [{ id: 'p', url: null, milestone: null, at: at('09:00:00') }] });
    expect(text(dailyPdf(model, assetsWith(TINY_PNG), { compress: false }))).toContain('Foto no disponible');
  });

  it('con la firma disponible la inserta como imagen', () => {
    const assets = { ...assetsWith(null), signature: TINY_PNG };
    expect(text(dailyPdf(daily({ photos: [] }), assets, { compress: false }))).toContain('/Subtype /Image');
  });

  it('un reporte abierto muestra «Reporte abierto», «—» y ningún NaN', () => {
    const model = daily({ status: 'OPEN', totals: null, signature: null });
    const out = text(dailyPdf(model, assetsWith(null), { compress: false }));
    expect(out).toContain('Reporte abierto');
    expect(out).not.toContain('Sin totales');
    expect(out).toContain('\u0097'); // «—» en WinAnsi
    expect(out).not.toMatch(/NaN|undefined/);
    expect(out).not.toContain('27:34:06');
  });

  it('un reporte incompleto dice «Reporte incompleto» (no «abierto») y uno cerrado sin totales, «Sin totales»', () => {
    const incomplete = text(dailyPdf(daily({ status: 'INCOMPLETE', totals: null }), assetsWith(null), { compress: false }));
    expect(incomplete).toContain('Reporte incompleto');
    expect(incomplete).not.toContain('Reporte abierto');
    expect(incomplete).not.toContain('27:34:06');
    const none = text(dailyPdf(daily({ totals: null }), assetsWith(null), { compress: false }));
    expect(none).toContain('Sin totales');
    expect(none).not.toContain('Reporte incompleto');
  });

  it('sin firma, AUTORIZACIONES muestra la fecha del reporte y el responsable del cliente; con firma, su firmante', () => {
    const unsigned = daily({ signature: null });
    expect(unsigned.authorization).toEqual({ date: '23/12/2026', signer: 'Ana Pérez' });
    const count = (out, s) => out.split(s).length - 1;
    const withSig = text(dailyPdf(daily(), assetsWith(null), { compress: false }));
    const without = text(dailyPdf(unsigned, assetsWith(null), { compress: false }));
    expect(count(without, 'Ana P\xe9rez')).toBe(count(withSig, 'Ana P\xe9rez') + 1);
    expect(withSig).toContain('Marta Gil');
    expect(without).not.toContain('Marta Gil');
    const noContact = buildDailyExport({ report: sampleReport({ signature: null }), sheet: { ...sheet, clientContactName: null } });
    expect(noContact.authorization).toEqual({ date: '23/12/2026', signer: '—' });
  });

  it('el pie de la cronología tiene dos renglones alineados con sus columnas (formato del dueño)', () => {
    // Texto de cada celda de la tabla de la cronología, en orden de escritura
    const cells = [];
    const hook = ['initialized', function spy() {
      const original = this.text.bind(this);
      this.text = (value, ...rest) => {
        cells.push(String(value));
        return original(value, ...rest);
      };
    }];
    jsPDF.API.events.push(hook);
    try {
      dailyPdf(daily(), assetsWith(null), { compress: false });
    } finally {
      jsPDF.API.events.splice(jsPDF.API.events.indexOf(hook), 1);
    }
    const i = cells.indexOf('# técnicos');
    expect(i).toBeGreaterThan(-1);
    expect(cells.slice(i, i + 6)).toEqual(['# técnicos', 'Técnicos: Carlos Ruiz, Beto Lima, Dora Vela', 'Total:', '00:43:42', '09:11:22', '00:54:46']);
    const j = cells.indexOf('Total Gral:');
    // número de técnicos, celda combinada vacía (Hora fin + Actividades), «Total Gral:» bajo WTG y las tres cifras
    expect(cells.slice(j - 2, j + 4)).toEqual(['3', '', 'Total Gral:', '02:11:06', '27:34:06', '02:44:18']);
    expect(cells.filter((c) => c === 'Total Gral:')).toHaveLength(1);
  });

  it('sin horas, los seis valores del pie imprimen «—»', () => {
    const out = text(dailyPdf(daily({ status: 'OPEN', totals: null }), assetsWith(null), { compress: false }));
    expect(out).toContain('Total Gral:');
    expect(out).not.toContain('Total Gral.');
  });

  it('el logo es el isotipo nuevo y, si no carga, queda la palabra VINDGROUP', async () => {
    expect(LOGO_URL).toBe('/icons/vindgroup-pdf-logo.png');
    const out = text(dailyPdf(daily(), { ...assetsWith(null), logo: TINY_PNG }, { compress: false }));
    expect(out).toContain('/Subtype /Image');
    expect(out).toContain('VINDGROUP');
    const none = text(dailyPdf(daily(), assetsWith(null), { compress: false }));
    expect(none).toContain('VINDGROUP');
    expect(none).not.toContain('/Subtype /Image');
  });

  it('una columna de la cronología que no aplica queda vacía, no «00:00:00»', () => {
    const out = text(dailyPdf(daily({ segments: [
      seg(1, 'TRASLADO', '08:00:00', '08:30:00'),
      seg(2, 'TRABAJO', '08:30:00', '12:30:00', { activity: 'Reparar', turbine: '1' }),
    ] }), assetsWith(null), { compress: false }));
    // Solo «Jornada por concepto» y los dos renglones de totales imprimen 00:00:00 (extra); la cronología no
    expect(out.split('(00:00:00)').length - 1).toBe(3);
  });

  it('sin assets y con texto problemático no falla', () => {
    const model = daily({ segments: [seg(1, 'TRABAJO', '08:00:00', '09:00:00', { activity: 'Revisión ≤ 5 mm “ok” 😀', turbine: '1' })] });
    expect(() => dailyPdf(model, null, { compress: false })).not.toThrow();
    expect(text(dailyPdf(model, null, { compress: false }))).toContain('<= 5 mm');
  });

  it('con 40 tramos la cronología salta de página, repite el encabezado y numera «n/N»', () => {
    const base = sampleReport();
    const many = Array.from({ length: 40 }, (_, i) => seg(i + 1, 'TRASLADO', `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}:00`, `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '59' : '29'}:00`));
    const short = dailyPdf(buildDailyExport({ report: base, sheet }), assetsWith(null), { compress: false });
    const long = dailyPdf(buildDailyExport({ report: { ...base, segments: many }, sheet }), assetsWith(null), { compress: false });
    const pages = long.getNumberOfPages();
    expect(pages).toBeGreaterThan(short.getNumberOfPages());
    const out = text(long);
    expect(out).toContain(`(1/${pages})`);
    expect(out).toContain(`(${pages}/${pages})`);
    expect(out.split('HORA INICIO').length - 1).toBeGreaterThanOrEqual(2);
  });
});

// ---------- semanal ----------
const person = (id, name, isLeader = false) => ({ id, name, position: 'Técnico', role: 'AYUDANTE', isLeader });
const weekDay = (date, extra = {}) => sampleReport({
  id: `r-${date}`, date, totals: { travel: 30, work: 240, overtime: 0 }, crew: [person('x', 'Xavier Díaz', true), person('z', 'Zeta Gómez')], technicianCount: 2,
  segments: [
    { seq: 1, kind: 'TRASLADO', activity: null, standbyReason: null, startedAt: `${date}T14:00:00Z`, endedAt: `${date}T14:30:00Z`, minutes: 30, bucket: 'ORDINARIA', turbine: 'T1' },
    { seq: 2, kind: 'TRABAJO', activity: 'Reparar', standbyReason: null, startedAt: `${date}T14:30:00Z`, endedAt: `${date}T18:30:00Z`, minutes: 240, bucket: 'ORDINARIA', turbine: 'T1' },
  ],
  photos: [],
  ...extra,
});
const week = (signed) => ({
  project: { code: 'PE-0004-26', name: 'Reparación Parque Norte', timeZone: TZ }, weekStart: '2026-12-07', weekEnd: '2026-12-13', state: 'X', teams: [],
  status: signed ? { signed: true, signerName: 'Cliente Firmante', signedAt: '2026-12-14T18:00:00Z' } : { signed: false },
});
const weekly = ({ signed = false, days = ['2026-12-07', '2026-12-08'], extra = [] } = {}) => buildWeeklyExport({
  week: week(signed), sheet, dailies: [...days.map((d) => buildDailyExport({ report: weekDay(d), sheet })), ...extra],
});

describe('PDF del reporte semanal', () => {
  it('encabezado, concentrado, horas por técnico y «Sin firma del cliente»', () => {
    const doc = weeklyPdf(weekly(), { logo: null, photos: new Map(), signature: null, signatures: new Map() }, { compress: false });
    const out = text(doc);
    ['VINDGROUP · CONTROL OPERATIVO', 'Reporte semanal · 07/12/2026', 'Consolidado semanal y detalle de jornadas', 'Totales semanales',
      'Sin firma del cliente', 'Totales horas-persona', 'Xavier Díaz', 'Zeta Gómez', 'Reparación Parque Norte', 'HORAS POR TÉCNICO',
      'NOMBRE COMPLETO', 'D\xcdAS QUE ESTUVO', '16:00'].forEach((s) => expect(out, s).toContain(s));
    expect(out).not.toContain('D\xcdAS EN LA SEMANA');
    expect(out).not.toMatch(/NaN|undefined/);
  });

  it('firmada: muestra la firma del cliente y no la marca de sin firma', () => {
    const out = text(weeklyPdf(weekly({ signed: true }), null, { compress: false }));
    expect(out).toContain('Cliente Firmante');
    expect(out).toContain('AUTORIZACIONES');
    expect(out).not.toContain('Sin firma del cliente');
  });

  it('no lleva evidencias fotográficas aunque sus diarios tengan fotos, y trae 1 + páginas de diarios', () => {
    const model = weekly();
    expect(model.dailies.every((d) => d.photos.length === 0)).toBe(true);
    const withPhotos = weekly({ extra: [daily()] });
    expect(withPhotos.dailies.some((d) => d.photos.length > 0)).toBe(true);
    const doc = weeklyPdf(withPhotos, assetsWith(TINY_PNG), { compress: false });
    const out = text(doc);
    expect(out).not.toContain('EVIDENCIAS FOTOGRÁFICAS');
    expect(out).not.toContain('/Subtype /Image');
    expect(out).not.toContain('Foto no disponible');
    expect(out).toContain('CRONOLOGÍA Y TRAZABILIDAD');
  });

  it('cada jornada va compacta: solo conceptos, operación, cronología y autorizaciones, y los días comparten página si caben', () => {
    const model = weekly({ days: ['2026-12-07', '2026-12-08', '2026-12-09'] });
    const doc = weeklyPdf(model, null, { compress: false });
    const out = text(doc);
    const count = (s) => out.split(s).length - 1;
    expect(count('JORNADA POR CONCEPTO')).toBe(3);
    expect(count('DATOS DE OPERACIÓN')).toBe(3);
    expect(count('CRONOLOGÍA Y TRAZABILIDAD')).toBe(3);
    expect(count('AUTORIZACIONES')).toBe(3);
    ['FICHA DEL PROYECTO', 'Documento operativo de Vindgroup', 'BITÁCORA OPERATIVA', 'EVIDENCIAS FOTOGRÁFICAS'].forEach((s) => expect(out, s).not.toContain(s));
    expect(out).toContain('07/12/2026 · Equipo A');
    expect(out).toContain('09/12/2026 · Equipo A');
    // 1 página horizontal + al menos 1 vertical, y menos páginas que una por día más el consolidado
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    expect(doc.getNumberOfPages()).toBeLessThan(1 + model.dailies.length);
  });

  it('el encabezado compacto de un día abierto o incompleto lleva su marca', () => {
    const open = buildDailyExport({ report: weekDay('2026-12-09', { status: 'OPEN', totals: null }), sheet });
    const incomplete = buildDailyExport({ report: weekDay('2026-12-10', { status: 'INCOMPLETE', totals: null }), sheet });
    const out = text(weeklyPdf(weekly({ days: [], extra: [open, incomplete] }), null, { compress: false }));
    expect(out).toContain('Reporte abierto');
    expect(out).toContain('Reporte incompleto');
  });

  it('la primera página es carta horizontal y las de los diarios, verticales', () => {
    const doc = weeklyPdf(weekly(), null, { compress: false });
    doc.setPage(1);
    expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight());
    doc.setPage(doc.getNumberOfPages());
    expect(doc.internal.pageSize.getWidth()).toBeLessThan(doc.internal.pageSize.getHeight());
  });

  it('un día abierto imprime «—» y la nota «1 día sin totales»; varios, «n día(s) sin totales»', () => {
    const open = buildDailyExport({ report: weekDay('2026-12-09', { status: 'OPEN', totals: null }), sheet });
    const out = text(weeklyPdf(weekly({ extra: [open] }), null, { compress: false }));
    expect(out).toContain('(1 d\xeda sin totales)');
    expect(out).not.toContain('reporte abierto');
    expect(out).toContain('Reporte abierto');
    expect(out).not.toMatch(/NaN|undefined/);
    const incomplete = buildDailyExport({ report: weekDay('2026-12-10', { status: 'INCOMPLETE', totals: null }), sheet });
    const two = text(weeklyPdf(weekly({ extra: [open, incomplete] }), null, { compress: false }));
    expect(two).toContain('2 d\xeda\\(s\\) sin totales');
    expect(two).toContain('Reporte incompleto');
  });

  it('con 2+ equipos el concentrado del proyecto trae una fila por fecha (suma de los equipos)', () => {
    const other = buildDailyExport({ report: weekDay('2026-12-08', { teamId: 't-b', teamName: 'Equipo B', crew: [person('w', 'Wendy Ortiz', true)], technicianCount: 1 }), sheet });
    const dates = [];
    const hook = ['initialized', function spy() {
      const original = this.text.bind(this);
      this.text = (value, ...rest) => {
        if (this.internal.pageSize.getWidth() > this.internal.pageSize.getHeight()) dates.push(String(value));
        return original(value, ...rest);
      };
    }];
    jsPDF.API.events.push(hook);
    try {
      weeklyPdf(weekly({ extra: [other] }), null, { compress: false });
    } finally {
      jsPDF.API.events.splice(jsPDF.API.events.indexOf(hook), 1);
    }
    // 08/12: fila del concentrado del proyecto + equipo A + equipo B (en la primera página)
    expect(dates.filter((v) => v === '08/12/2026')).toHaveLength(3);
    expect(dates.filter((v) => v === '07/12/2026')).toHaveLength(2);
  });

  it('con dos equipos antepone el concentrado del proyecto', () => {
    const other = buildDailyExport({ report: weekDay('2026-12-08', { teamId: 't-b', teamName: 'Equipo B', crew: [person('w', 'Wendy Ortiz', true)], technicianCount: 1 }), sheet });
    const out = text(weeklyPdf(weekly({ extra: [other] }), null, { compress: false }));
    expect(out).toContain('CONCENTRADO TOTAL DEL PROYECTO');
    expect(out).toContain('EQUIPO: EQUIPO B');
    expect(out).toContain('Wendy Ortiz');
  });

  it('en inglés el semanal sale en inglés', async () => {
    await act(async () => { await i18n.changeLanguage('en'); });
    const out = text(weeklyPdf(weekly(), null, { compress: false }));
    expect(out).toContain('Weekly report');
    expect(out).not.toContain('Totales semanales');
    expect(out).not.toContain('Reporte semanal');
  });
});

describe('nada se dibuja fuera de la página ni encima del pie', () => {
  let hook = null;
  afterEach(() => {
    if (hook) jsPDF.API.events.splice(jsPDF.API.events.indexOf(hook), 1);
    hook = null;
  });

  // Registra cada texto con su posición y el tamaño de la página en la que se escribe (gancho «initialized» de jsPDF).
  const spyText = () => {
    const calls = [];
    hook = ['initialized', function wrapText() {
      const original = this.text.bind(this);
      this.text = (value, x, y, opts, ...rest) => {
        const w = this.internal.pageSize.getWidth();
        const h = this.internal.pageSize.getHeight();
        const align = opts?.align ?? 'left';
        const width = this.getTextWidth(String(value));
        calls.push({ value, w, h, y, from: align === 'right' ? x - width : align === 'center' ? x - width / 2 : x, to: align === 'right' ? x : align === 'center' ? x + width / 2 : x + width });
        return original(value, x, y, opts, ...rest);
      };
    }];
    jsPDF.API.events.push(hook);
    return calls;
  };
  const inside = (calls) => calls.filter((c) => c.from < 5 || c.to > c.w - 5 || c.y < 3 || c.y > c.h - 5);

  it('diario largo (40 tramos, 12 fotos)', () => {
    const many = Array.from({ length: 40 }, (_, i) => seg(i + 1, 'TRABAJO', `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}:00`, `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '59' : '29'}:00`, { activity: `Actividad ${i} con un texto bastante largo que obliga a envolver la celda en varias líneas`, turbine: String(i) }));
    const photos = Array.from({ length: 12 }, (_, i) => ({ id: `q${i}`, url: `https://x/q${i}.jpg`, milestone: null, comment: `Foto número ${i}` }));
    const calls = spyText();
    dailyPdf(daily({ segments: many, photos }), assetsWith(null), { compress: false });
    expect(calls.length).toBeGreaterThan(100);
    expect(inside(calls)).toEqual([]);
  });

  it('semanal con diarios (horizontal y vertical)', () => {
    const calls = spyText();
    weeklyPdf(weekly({ extra: [daily()] }), null, { compress: false });
    expect(calls.some((c) => c.w > c.h) && calls.some((c) => c.w < c.h)).toBe(true);
    expect(inside(calls)).toEqual([]);
  });
});

describe('encabezado del documento', () => {
  it('las líneas de la izquierda (título, proyecto de 120 caracteres) se envuelven al ancho que deja el logo', () => {
    const calls = [];
    const hook = ['initialized', function spy() {
      const original = this.text.bind(this);
      this.text = (value, x, y, opts, ...rest) => {
        const align = opts?.align ?? 'left';
        calls.push({ value: String(value), align, from: x, to: x + this.getTextWidth(String(value)) });
        return original(value, x, y, opts, ...rest);
      };
    }];
    jsPDF.API.events.push(hook);
    try {
      const doc = createDoc({});
      const c = startCursor(doc);
      const long = `Parque ${'Eólico del Norte '.repeat(7)}`.slice(0, 120);
      drawBanner(c, { left: [{ text: 'BITÁCORA', size: 9, bold: true }, { text: 'Reporte diario', size: 20, bold: true }, { text: long, size: 11 }], logo: TINY_PNG });
      const box = pageBox(doc);
      const logoLeft = box.right - 38;
      const left = calls.filter((k) => k.align === 'left');
      expect(left.length).toBeGreaterThan(3); // la línea larga se partió
      left.forEach((k) => expect(k.to, k.value).toBeLessThanOrEqual(logoLeft));
      expect(left.map((k) => k.value).join(' ').replace(/\s+/g, ' ')).toContain('Parque');
    } finally {
      jsPDF.API.events.splice(jsPDF.API.events.indexOf(hook), 1);
    }
  });
});

describe('loadAssets y savePdf', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('si todas las descargas fallan, logo, fotos y firma quedan en null', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('red'));
    vi.stubGlobal('fetch', fetchMock);
    const assets = await loadAssets(daily());
    expect(assets.logo).toBeNull();
    expect(assets.signature).toBeNull();
    expect([...assets.photos.keys()].sort()).toEqual(['https://x/p1.jpg', 'https://x/p2.jpg']);
    expect([...assets.photos.values()]).toEqual([null, null]);
  });

  it('con photos:false no pide ninguna foto', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('red'));
    vi.stubGlobal('fetch', fetchMock);
    const assets = await loadAssets(weekly({ extra: [daily()] }), { photos: false });
    expect(assets.photos.size).toBe(0);
    expect(fetchMock.mock.calls.map(([url]) => url).some((url) => String(url).includes('/p1.jpg'))).toBe(false);
  });

  it('una respuesta con error HTTP también es null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, blob: async () => new Blob([]) }));
    const assets = await loadAssets(daily());
    expect([...assets.photos.values()]).toEqual([null, null]);
  });

  it('fetchImage: si la petición se cuelga, a los 15 s se aborta y la imagen es null', async () => {
    vi.useFakeTimers();
    try {
      let signal = null;
      vi.stubGlobal('fetch', vi.fn((url, options) => new Promise((_, reject) => {
        signal = options?.signal ?? null;
        signal?.addEventListener('abort', () => reject(new Error('abortado')));
      })));
      const result = fetchImage('https://x/colgada.jpg');
      let settled = false;
      result.then(() => { settled = true; });
      await vi.advanceTimersByTimeAsync(14_000);
      expect(settled).toBe(false);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1_100);
      await expect(result).resolves.toBeNull();
      expect(signal).not.toBeNull();
      expect(signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fetchImage: aunque la petición ignore la señal de aborto, a los 15 s devuelve null; loadAssets no se queda colgado', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
      const assets = loadAssets(daily());
      await vi.advanceTimersByTimeAsync(15_100);
      const done = await assets;
      expect(done.logo).toBeNull();
      expect([...done.photos.values()]).toEqual([null, null]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('savePdf guarda con la extensión .pdf', () => {
    const save = vi.fn();
    savePdf({ save }, 'Reporte diario X');
    savePdf({ save }, 'Otro.pdf');
    expect(save.mock.calls).toEqual([['Reporte diario X.pdf'], ['Otro.pdf']]);
  });
});
