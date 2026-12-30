import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import DailyReportList from './DailyReportList';
import DailyReportDetail from './DailyReportDetail';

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
    const headings = screen.getAllByRole('heading', { level: 4 });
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
  report: { ...row(), closedOffline: false, openedAt: '2026-12-29T07:00:00-07:00', closedAt: '2026-12-29T17:00:00-07:00' },
  totals: { travel: 60, work: 360, standby: 90, overtime: 30, total: 576 },
  crew: [
    { name: 'Ana Pérez', position: 'Técnico líder', dayRole: 'PRINCIPAL', isLeader: true },
    { name: 'Luis Gómez', position: 'Técnico', dayRole: 'AYUDANTE', isLeader: false },
  ],
  milestones: [
    { seq: 1, milestone: 'LLEGADA_PARQUE', occurredAt: '2026-12-29T07:45:00-07:00', turbineName: null, standbyReason: null, photoUrl: null },
    { seq: 2, milestone: 'INICIO_STANDBY', occurredAt: '2026-12-29T10:05:00-07:00', turbineName: 'WTG-12', standbyReason: 'CLIMA', photoUrl: null },
  ],
  photos: [
    { id: 'f1', url: 'https://x/f1.jpg', capturedAt: '2026-12-29T08:30:00-07:00', comment: null },
    { id: 'f2', url: 'https://x/f2.jpg', capturedAt: '2026-12-29T09:10:00-07:00', comment: 'Borde' },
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

  it('cuadrilla con rol del día y líder', () => {
    renderDetail();
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument();
    expect(screen.getByText('Técnico líder · Principal')).toBeInTheDocument();
    expect(screen.getByText('Técnico · Ayudante')).toBeInTheDocument();
  });

  it('fotos: cuadrícula con enlaces a pestaña nueva y alt con la hora', () => {
    renderDetail();
    const img = screen.getByAltText('Foto de las 08:30');
    const link = img.closest('a');
    expect(link).toHaveAttribute('href', 'https://x/f1.jpg');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link.parentElement.parentElement.className).toContain('grid-cols-2');
    expect(link.parentElement.parentElement.className).toContain('sm:grid-cols-3');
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
