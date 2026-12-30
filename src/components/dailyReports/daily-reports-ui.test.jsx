import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/i18n/i18n';
import DailyReportList from './DailyReportList';
import DailyReportDetail from './DailyReportDetail';
import { timeIn, shortDay, dayHeading } from './dailyReportLabels';

describe('shortDay y dayHeading', () => {
  it('en español: «lun 28» y «lun 28 diciembre» (minúsculas, sin punto ni coma)', () => {
    expect(shortDay('2026-12-28')).toBe('lun 28');
    expect(shortDay('2026-12-30')).toBe('mié 30');
    expect(dayHeading('2026-12-28')).toBe('lun 28 diciembre');
  });

  describe('en inglés', () => {
    beforeEach(async () => { await act(async () => { await i18n.changeLanguage('en'); }); });
    afterEach(async () => { await act(async () => { await i18n.changeLanguage('es'); }); });

    it('«Mon 28» y «Mon 28 December»', () => {
      expect(shortDay('2026-12-28')).toBe('Mon 28');
      expect(dayHeading('2026-12-28')).toBe('Mon 28 December');
    });
  });
});

describe('timeIn', () => {
  it('convierte un instante UTC a la hora local de la zona del proyecto', () => {
    expect(timeIn('2026-12-29T14:05:00+00:00', 'America/Mexico_City')).toBe('08:05');
    expect(timeIn('2026-12-29T14:05:00+00:00', 'America/Hermosillo')).toBe('07:05');
  });
  it('sin dato → «—»; zona inválida o vacía → México', () => {
    expect(timeIn(null, 'America/Mexico_City')).toBe('—');
    expect(timeIn('no-es-fecha', 'America/Mexico_City')).toBe('—');
    expect(timeIn('2026-12-29T14:05:00+00:00', 'Nada/Zona')).toBe('08:05');
    expect(timeIn('2026-12-29T14:05:00+00:00', null)).toBe('08:05');
  });
});

const row = (over = {}) => ({
  id: 'r1', projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I', teamId: 't1',
  teamName: 'Cuadrilla A', date: '2026-12-29', status: 'CLOSED', technicianCount: 3, isNonWorkingDay: false,
  totalMinutes: 576, ...over,
});

const renderList = (rows, props = {}) => render(
  <MemoryRouter><DailyReportList rows={rows} showProject={false} hrefFor={(r) => `/x/${r.id}`} {...props} /></MemoryRouter>,
);

describe('DailyReportList', () => {
  it('agrupa por fecha (la más reciente primero) y cada fila es un enlace con el href de hrefFor', () => {
    renderList([
      row({ id: 'a', date: '2026-12-29' }),
      row({ id: 'b', date: '2026-12-29', teamId: 't2', teamName: 'Cuadrilla B' }),
      row({ id: 'c', date: '2026-12-28', teamName: 'Cuadrilla C' }),
    ]);
    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings).toHaveLength(2);
    expect(headings[0]).toHaveTextContent('mar 29');
    expect(headings[1]).toHaveTextContent('lun 28');
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/x/a', '/x/b', '/x/c']);
    expect(links[0]).toHaveTextContent('Cuadrilla A');
    expect(links[0]).toHaveTextContent('Cerrado');
    expect(links[0]).toHaveTextContent('3 técnicos');
    expect(links[0]).toHaveTextContent('9.6 h');
  });

  it('el conteo de técnicos va en singular con 1 y en plural con 0 o más de 1', () => {
    const { unmount } = renderList([row({ technicianCount: 1 })]);
    expect(screen.getByRole('link')).toHaveTextContent(/1 técnico(?!s)/);
    unmount();
    const { unmount: u2 } = renderList([row({ technicianCount: 0 })]);
    expect(screen.getByRole('link')).toHaveTextContent('0 técnicos');
    u2();
    renderList([row({ technicianCount: 2 })]);
    expect(screen.getByRole('link')).toHaveTextContent('2 técnicos');
  });

  it('sin totales muestra «—» y sin tabla', () => {
    renderList([row({ totalMinutes: null })]);
    expect(screen.getByRole('link')).toHaveTextContent('—');
    expect(document.querySelector('table')).toBeNull();
  });

  it('con showProject muestra código y nombre del proyecto; sin él, no', () => {
    const { unmount } = renderList([row()], { showProject: true });
    expect(screen.getByRole('link')).toHaveTextContent('PE-162-26');
    expect(screen.getByRole('link')).toHaveTextContent('Supervisión P.E. PER I');
    unmount();
    renderList([row()]);
    expect(screen.getByRole('link')).not.toHaveTextContent('PE-162-26');
  });
});

const DATA = (over = {}) => ({
  report: { ...row(), timeZone: 'America/Hermosillo', closedOffline: false, openedAt: '2026-12-29T07:00:00-07:00', closedAt: '2026-12-29T17:00:00-07:00' },
  totals: { travel: 60, work: 360, standby: 90, overtime: 30, total: 576 },
  crew: [
    { name: 'Ana Pérez', position: 'Técnico líder', dayRole: 'PRINCIPAL', isLeader: true },
    { name: 'Luis Gómez', position: 'Técnico', dayRole: 'AYUDANTE', isLeader: false },
  ],
  milestones: [
    { seq: 1, milestone: 'LLEGADA_PARQUE', occurredAt: '2026-12-29T14:45:00+00:00', turbineName: null, standbyReason: null, photoUrl: null },
    { seq: 2, milestone: 'INICIO_STANDBY', occurredAt: '2026-12-29T17:05:00+00:00', turbineName: 'WTG-12', standbyReason: 'CLIMA', photoUrl: null },
  ],
  photos: [
    { id: 'f1', url: 'https://x/f1.jpg', capturedAt: '2026-12-29T15:30:00+00:00', comment: null, milestone: 'LLEGADA_PARQUE', turbineName: null, standbyReason: null },
    { id: 'f2', url: 'https://x/f2.jpg', capturedAt: '2026-12-29T16:10:00+00:00', comment: 'Borde', milestone: null, turbineName: null, standbyReason: null },
    { id: 'f3', url: 'https://x/f3.jpg', capturedAt: '2026-12-29T17:05:00+00:00', comment: 'Nublado', milestone: 'INICIO_STANDBY', turbineName: 'WTG-12', standbyReason: 'CLIMA' },
    { id: 'f4', url: 'https://x/f4.jpg', capturedAt: '2026-12-29T17:20:00+00:00', comment: null, milestone: null, turbineName: null, standbyReason: null },
  ],
  ...over,
});

const renderDetail = (data = DATA(), props = {}) => render(
  <MemoryRouter><DailyReportDetail data={data} backTo="/operaciones/proyectos/p1/diarios" {...props} /></MemoryRouter>,
);

describe('DailyReportDetail', () => {
  it('muestra las cinco secciones en el orden indicado', () => {
    renderDetail();
    const names = ['Horas por concepto', 'Cuadrilla', 'Línea del día', 'Fotos'];
    const pos = names.map((n) => screen.getByRole('heading', { name: n }));
    const all = [...document.querySelectorAll('h1,h2,h3,h4')];
    const idx = pos.map((h) => all.indexOf(h));
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    // el encabezado del reporte va antes de todas
    const header = screen.getByRole('heading', { level: 2 });
    expect(header).toHaveTextContent('Cuadrilla A');
    expect(all.indexOf(header)).toBeLessThan(idx[0]);
  });

  it('horas por concepto como lista de definiciones con las cinco etiquetas', () => {
    renderDetail();
    const dl = document.querySelector('dl');
    expect(dl).not.toBeNull();
    const terms = [...dl.querySelectorAll('dt')].map((t) => t.textContent);
    expect(terms).toEqual(['Traslado', 'Trabajo', 'Standby', 'Horas extra', 'Total']);
    expect(dl.querySelectorAll('dd')[0]).toHaveTextContent('1.0 h');
    expect(dl.querySelectorAll('dd')[4]).toHaveTextContent('9.6 h');
  });

  it('línea del día con hora local HH:mm, hito, aerogenerador y motivo de standby', () => {
    renderDetail();
    const items = screen.getAllByRole('listitem');
    const text = items.map((i) => i.textContent).join('|');
    expect(text).toContain('07:45');
    expect(text).toContain('Llegada al parque');
    expect(text).toContain('10:05');
    expect(text).toContain('WTG-12');
    expect(text).toContain('Clima');
  });

  it('con horas en UTC muestra la hora local de la zona del reporte (línea del día y alt de fotos)', () => {
    renderDetail();
    expect(screen.getByText('07:45')).toBeInTheDocument(); // 14:45Z en Hermosillo
    expect(screen.queryByText('14:45')).toBeNull();
    expect(screen.getByAltText('Foto de las 08:30: Llegada al parque')).toBeInTheDocument(); // 15:30Z
  });

  it('tolera crew, hitos y fotos ausentes, y omite fotos sin url; sin llaves repetidas con técnicos homónimos', () => {
    const { report } = DATA();
    renderDetail({ report, totals: null, crew: undefined, milestones: undefined, photos: undefined });
    expect(screen.getByText('Sin cuadrilla registrada')).toBeInTheDocument();
    expect(screen.getByText('Sin fotos')).toBeInTheDocument();
  });

  it('una foto sin url no se lista y los técnicos homónimos no repiten llave', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const twin = { name: 'Luis', position: 'Técnico', dayRole: 'AYUDANTE', isLeader: false };
    renderDetail(DATA({ crew: [twin, twin], photos: [{ id: 'x', url: null, capturedAt: null, comment: null }] }));
    expect(screen.getAllByText('Luis')).toHaveLength(2);
    expect(screen.getByText('Sin fotos')).toBeInTheDocument();
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it('cuadrilla con rol del día y líder', () => {
    renderDetail();
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument();
    expect(screen.getByText('Técnico líder · Principal')).toBeInTheDocument();
    expect(screen.getByText('Técnico · Ayudante')).toBeInTheDocument();
  });

  it('fotos: lista en orden, enlaces a pestaña nueva, hora local y descripción de cada caso', () => {
    renderDetail(DATA({ photos: [...DATA().photos].reverse() }));
    const img = screen.getByAltText('Foto de las 08:30: Llegada al parque');
    const link = img.closest('a');
    expect(link).toHaveAttribute('href', 'https://x/f1.jpg');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const list = link.closest('ul');
    expect(list.className).toContain('sm:grid-cols-2');
    expect(list.className).toContain('lg:grid-cols-3');
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('img').getAttribute('src'))).toEqual([
      'https://x/f1.jpg', 'https://x/f2.jpg', 'https://x/f3.jpg', 'https://x/f4.jpg',
    ]);
    expect(within(items[0]).getByText('08:30')).toBeInTheDocument();
    expect(within(items[0]).getByText('Llegada al parque')).toBeInTheDocument(); // hito sin comentario
    expect(within(items[1]).getByText('Borde')).toBeInTheDocument(); // solo comentario
    expect(within(items[2]).getByText('10:05')).toBeInTheDocument();
    expect(within(items[2]).getByText(/Inicio de standby · WTG-12 · /)).toBeInTheDocument();
    expect(within(items[2]).getByText('Nublado')).toBeInTheDocument(); // comentario en segunda línea
    expect(within(items[3]).getByText('Sin descripción')).toBeInTheDocument();
    expect(items[3].querySelector('img')).toHaveAttribute('alt', 'Foto de las 10:20');
  });

  it('estados vacíos: sin totales, fotos ni cuadrilla', () => {
    renderDetail(DATA({ totals: null, photos: [], crew: [] }));
    expect(screen.getByText('Sin horas registradas')).toBeInTheDocument();
    expect(screen.getByText('Sin fotos')).toBeInTheDocument();
    expect(screen.getByText('Sin cuadrilla registrada')).toBeInTheDocument();
    expect(document.querySelector('dl')).toBeNull();
  });

  it('«Cerrado sin conexión» solo si closedOffline', () => {
    const { unmount } = renderDetail();
    expect(screen.queryByText('Cerrado sin conexión')).toBeNull();
    unmount();
    renderDetail(DATA({ report: { ...DATA().report, closedOffline: true } }));
    expect(screen.getByText('Cerrado sin conexión')).toBeInTheDocument();
  });

  it('el enlace de regreso apunta a backTo', () => {
    renderDetail();
    const back = screen.getByRole('link', { name: /Volver a los reportes/ });
    expect(back).toHaveAttribute('href', '/operaciones/proyectos/p1/diarios');
    expect(within(document.body).queryByRole('table')).toBeNull();
  });
});
