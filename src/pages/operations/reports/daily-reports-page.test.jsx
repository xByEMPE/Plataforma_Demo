import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import DailyReportsPage from './DailyReportsPage';
import { REAL_WEEK, report, totals } from './testData';

const repo = vi.hoisted(() => ({ listDailyReports: vi.fn(), getDailyReport: vi.fn() }));
vi.mock('@/data/repositories/dailyReportsRepository', () => ({ getDailyReportsRepository: () => repo }));

const WEEK_READY = { projectId: 'p1', weekStart: '2026-12-14', signed: false, readyToSign: true, openDailies: 0, missingSignatures: 0, signerName: null };

const detail = (over = {}) => ({
  ...report('mar', '2026-12-15', { totals: totals({ work: 365, standby: 120, overtime: 30, offworkdayStandby: 45, nonComputable: 60 }) }),
  crew: [{ id: 'c1', name: 'Luis Gómez', position: 'Técnico', role: 'AYUDANTE', isLeader: true }],
  milestones: [
    { id: 'm1', code: 'LLEGADA_PARQUE', at: '2026-12-15T13:00:00+00:00', standbyReason: null, turbine: null },
    { id: 'm2', code: 'INICIO_STANDBY', at: '2026-12-15T16:00:00+00:00', standbyReason: 'CLIMA', turbine: null },
    { id: 'm3', code: 'HITO_NUEVO', at: '2026-12-15T17:00:00+00:00', standbyReason: 'MOTIVO_NUEVO', turbine: null },
  ],
  segments: [
    { seq: 1, kind: 'TRABAJO', activity: 'Trabajo 2', standbyReason: null, startedAt: '2026-12-15T13:45:00+00:00', endedAt: '2026-12-15T16:00:00+00:00', minutes: 135, bucket: 'ORDINARIA' },
    { seq: 2, kind: 'STANDBY', activity: 'Standby (CLIMA)', standbyReason: 'CLIMA', startedAt: '2026-12-15T16:00:00+00:00', endedAt: '2026-12-15T18:00:00+00:00', minutes: 120, bucket: 'STANDBY_FUERA_JORNADA' },
    { seq: 3, kind: 'TIPO_NUEVO', activity: null, standbyReason: null, startedAt: '2026-12-15T18:00:00+00:00', endedAt: '2026-12-15T19:00:00+00:00', minutes: 60, bucket: 'BOLSA_NUEVA' },
    { seq: 4, kind: 'TRABAJO', activity: 'Trabajo 4', standbyReason: null, startedAt: '2026-12-15T22:00:00+00:00', endedAt: '2026-12-15T23:00:00+00:00', minutes: 60, bucket: null },
  ],
  photos: [
    { id: 'f1', url: 'https://x/f1', watermark: 'Marca uno', milestone: 'LLEGADA_PARQUE', at: '2026-12-15T13:00:00+00:00' },
    { id: 'f2', url: null, watermark: null, milestone: 'INICIO_STANDBY', at: '2026-12-15T16:00:00+00:00' },
  ],
  signature: { name: 'Carlos Díaz', role: 'TECNICO_LIDER', at: '2026-12-15T22:36:00+00:00', unsyncedItems: 2, url: 'https://x/firma' },
  ...over,
});

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const bodyRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const cells = (row) => within(row).getAllByRole('cell').map((c) => c.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 29, 12));
  repo.listDailyReports.mockReset().mockResolvedValue({ reports: REAL_WEEK, weeks: [WEEK_READY] });
  repo.getDailyReport.mockReset().mockResolvedValue(detail());
});
afterEach(() => vi.useRealTimers());

describe('lista de reportes diarios', () => {
  it('consulta los últimos 30 días y muestra proyecto, equipo, técnicos, estado, horas y extras en h:mm', async () => {
    render(<DailyReportsPage />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    await screen.findByRole('table');
    expect(repo.listDailyReports.mock.calls).toEqual([[{ from: '2026-11-30', to: '2026-12-29' }]]);
    expect(bodyRows()).toHaveLength(7);
    expect(cells(bodyRows()[2])).toEqual(['2026-12-16', 'PE-64-29 · Salitrillos', 'Equipo demo', '2', 'Cerrado', '11:36', '2:00']);
    expect(screen.queryByText(/Datos de muestra/)).not.toBeInTheDocument();
  });

  it('un abierto sin totales lleva guion, y un estado desconocido se muestra tal cual', async () => {
    repo.listDailyReports.mockResolvedValue({ reports: [report('a', '2026-12-16', { status: 'OPEN', totals: null }), report('b', '2026-12-15', { status: 'RARO' })], weeks: [] });
    render(<DailyReportsPage />);
    await screen.findByRole('table');
    expect(cells(bodyRows()[0]).slice(4)).toEqual(['Abierto', '—', '—']);
    expect(cells(bodyRows()[1])[4]).toBe('RARO');
  });

  it('filtra por proyecto, equipo y estado sin volver a consultar', async () => {
    repo.listDailyReports.mockResolvedValue({
      reports: [report('a', '2026-12-16'), report('b', '2026-12-16', { teamId: 't2', teamName: 'Dos', status: 'OPEN' }), report('c', '2026-12-16', { projectId: 'p2', projectCode: 'PE-70-29', teamId: 't3', teamName: 'Tres' })],
      weeks: [],
    });
    render(<DailyReportsPage />);
    await screen.findByRole('table');
    change('Equipo', 't2');
    expect(bodyRows()).toHaveLength(1);
    change('Equipo', '');
    change('Estado', 'OPEN');
    expect(bodyRows()).toHaveLength(1);
    change('Proyecto', 'p2');
    expect(screen.getByText('Sin reportes con estos filtros')).toBeInTheDocument();
    expect(repo.listDailyReports).toHaveBeenCalledTimes(1);
  });

  it('Desde y Hasta consultan a la base; un rango incompleto o invertido no', async () => {
    render(<DailyReportsPage />);
    await screen.findByRole('table');
    change('Desde', '2026-12-16');
    await screen.findByRole('table');
    expect(repo.listDailyReports).toHaveBeenLastCalledWith({ from: '2026-12-16', to: '2026-12-29' });
    change('Hasta', '2026-12-01');
    expect(screen.getByText('Elige un rango válido: «Desde» no puede ser posterior a «Hasta».')).toBeInTheDocument();
    change('Hasta', '');
    expect(repo.listDailyReports).toHaveBeenCalledTimes(2);
  });

  it('una respuesta vieja no pisa a la nueva', async () => {
    const old = deferred();
    const fresh = deferred();
    repo.listDailyReports.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    render(<DailyReportsPage />);
    await act(async () => {}); // sale la primera consulta
    change('Desde', '2026-12-16');
    await act(async () => fresh.resolve({ reports: [report('nuevo', '2026-12-18')], weeks: [] }));
    expect(bodyRows()).toHaveLength(1);
    await act(async () => old.resolve({ reports: REAL_WEEK, weeks: [] }));
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText('2026-12-18')).toBeInTheDocument();
  });

  it('error con Reintentar, y vacío', async () => {
    repo.listDailyReports.mockRejectedValueOnce(new Error('red'));
    render(<DailyReportsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los reportes');
    repo.listDailyReports.mockResolvedValue({ reports: [], weeks: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Sin reportes con estos filtros')).toBeInTheDocument();
    expect(repo.listDailyReports).toHaveBeenCalledTimes(2);
  });
});

describe('detalle', () => {
  const open = async () => {
    render(<DailyReportsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir reporte del 2026-12-15 de Equipo demo' }));
    await screen.findByRole('heading', { name: /Reporte del 2026-12-15/ });
  };

  it('muestra cuadrilla, hitos en la hora del proyecto y totales en h:mm', async () => {
    await open();
    expect(repo.getDailyReport).toHaveBeenCalledWith('mar');
    expect(screen.getByText(/Luis Gómez/)).toBeInTheDocument();
    expect(screen.getByText('Ayudante')).toBeInTheDocument();
    const hitos = within(screen.getByRole('list', { name: 'Hitos del día' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(hitos).toEqual(['07:00 · Llegada al parque', '10:00 · Inicio de standby (Clima)', '11:00 · HITO_NUEVO (MOTIVO_NUEVO)']);
    const value = (term) => screen.getByText(term, { selector: 'dt' }).nextSibling.textContent;
    expect(value('Ordinarias')).toBe('9:36');
    expect(value('Horas extras')).toBe('0:30');
    expect(value('Standby fuera de jornada')).toBe('0:45');
    expect(value('No computable (comida)')).toBe('1:00');
    expect(value('Total')).toBe('10:51');
    expect(screen.getByText(/Carlos Díaz/)).toHaveTextContent('Técnico líder · 2026-12-15 16:36');
    const pendientes = screen.getByText('Al firmar quedaban 2 elementos por enviar');
    expect(pendientes).not.toHaveClass('text-status-alert');
  });

  it('usa la zona horaria del proyecto', async () => {
    repo.getDailyReport.mockResolvedValue(detail({ timeZone: 'America/Tijuana' }));
    await open();
    expect(screen.getByText('05:00')).toBeInTheDocument();
  });

  it('traduce tipo, bolsa y motivo de cada tramo; lo desconocido sale tal cual', async () => {
    await open();
    expect(bodyRows().map(cells)).toEqual([
      ['Trabajo', 'Trabajo 2', '07:45', '10:00', '2:15', 'Ordinaria'],
      ['Standby', 'Clima', '10:00', '12:00', '2:00', 'Standby fuera de jornada'],
      ['TIPO_NUEVO', '—', '12:00', '13:00', '1:00', 'BOLSA_NUEVA'],
      ['Trabajo', 'Trabajo 4', '16:00', '17:00', '1:00', 'Ordinaria y extra'], // tramo ajustado que cruza el fin de la jornada
    ]);
  });

  it('las fotos se abren en grande y una sin enlace no rompe', async () => {
    await open();
    expect(screen.getByText('Foto no disponible')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ampliar foto: Llegada al parque, 07:00' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('img', { name: 'Llegada al parque, 07:00' })).toHaveAttribute('src', 'https://x/f1');
    expect(within(dialog).getByText('Marca uno')).toBeInTheDocument();
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(document.activeElement, { key: 'Escape' })],
    ['la X', () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button'))],
  ])('al cerrar la foto con %s, el foco vuelve a su miniatura', async (_, close) => {
    await open();
    const thumb = screen.getByRole('button', { name: 'Ampliar foto: Llegada al parque, 07:00' });
    fireEvent.click(thumb);
    await screen.findByRole('dialog');
    close();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(thumb).toHaveFocus());
  });

  it('si una foto no carga, en grande o en miniatura, dice «Foto no disponible»', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Ampliar foto: Llegada al parque, 07:00' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.error(within(dialog).getByRole('img'));
    expect(within(dialog).getByText('Foto no disponible')).toBeInTheDocument();
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.error(screen.getByRole('img', { name: 'Llegada al parque, 07:00' }));
    expect(screen.getAllByText('Foto no disponible')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Ampliar foto/ })).not.toBeInTheDocument();
  });

  it('la imagen de la firma que no carga se avisa y los datos de la firma siguen', async () => {
    await open();
    fireEvent.error(screen.getByRole('img', { name: 'Firma de Carlos Díaz' }));
    expect(screen.getByText('Imagen de la firma no disponible')).toBeInTheDocument();
    expect(screen.getByText(/Carlos Díaz/)).toBeInTheDocument();
  });

  it('la firma sin enlace avisa que su imagen no está disponible', async () => {
    repo.getDailyReport.mockResolvedValue(detail({ signature: { name: 'Ana', role: 'TECNICO_LIDER', at: '2026-12-15T22:36:00Z', unsyncedItems: 0, url: null } }));
    await open();
    expect(screen.getByText('Imagen de la firma no disponible')).toBeInTheDocument();
    expect(screen.queryByText(/Al firmar quedaba/)).not.toBeInTheDocument();
  });

  it.each([
    ['INCOMPLETE', 'El reporte se cerró incompleto y no tiene totales'],
    ['CLOSED', 'El reporte no tiene totales'],
  ])('%s sin totales no dice que sigue abierto', async (status, text) => {
    repo.getDailyReport.mockResolvedValue(detail({ status, totals: null }));
    await open();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/sigue abierto/)).not.toBeInTheDocument();
  });

  it('vuelve a la lista con el foco en el reporte que estaba abierto', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Volver a la lista' }));
    expect(screen.getByLabelText('Proyecto')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir reporte del 2026-12-15 de Equipo demo' })).toHaveFocus();
    expect(repo.listDailyReports).toHaveBeenCalledTimes(1);
  });

  it('error con Reintentar; un reporte que ya no se puede ver lo dice', async () => {
    repo.getDailyReport.mockRejectedValueOnce(new Error('red')).mockResolvedValueOnce(null);
    render(<DailyReportsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir reporte del 2026-12-15 de Equipo demo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el reporte');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('El reporte no existe o no tienes acceso.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volver a la lista' })).toBeInTheDocument();
  });

  it('abierto: sin totales, fotos ni firma', async () => {
    repo.getDailyReport.mockResolvedValue(detail({ status: 'OPEN', totals: null, photos: [], signature: null, milestones: [] }));
    await open();
    expect(screen.getByText('Totales pendientes: el reporte sigue abierto')).toBeInTheDocument();
    expect(screen.getByText('Sin fotos')).toBeInTheDocument();
    expect(screen.getByText('Sin firma')).toBeInTheDocument();
    expect(screen.getByText('Sin hitos registrados')).toBeInTheDocument();
  });
});

describe('vista semanal', () => {
  const openWeekly = async () => {
    render(<DailyReportsPage />);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Semanal' }));
    await screen.findByRole('article');
  };

  it('la semana real cuadra: un renglón por día y el total de la semana', async () => {
    await openWeekly();
    const rows = bodyRows();
    // Solo día y número: el resto del formato («lun, 14 dic», «lun 14 de dic») cambia con la versión de ICU
    const dayOf = (r) => within(r).getByRole('rowheader').textContent.match(/^(\p{L}{3})\D*(\d+)/u).slice(1).join(' ');
    expect(rows.slice(0, 7).map(dayOf)).toEqual(['lun 14', 'mar 15', 'mié 16', 'jue 17', 'vie 18', 'sáb 19', 'dom 20']);
    expect(rows.slice(0, 7).map((r) => within(r).getByRole('button').getAttribute('aria-label')))
      .toEqual(REAL_WEEK.map((r) => `Abrir reporte del ${r.date} de Equipo demo`));
    expect(within(rows[7]).getByRole('rowheader')).toHaveTextContent('Total de la semana');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Día', 'Ordinarias', 'Extras', 'Standby', 'Standby fuera', 'No computable', 'Total',
    ]);
    expect(screen.getByTitle('Standby fuera de jornada')).toHaveTextContent('Standby fuera');
    expect(rows.map((r) => cells(r))).toEqual([
      ['9:36', '0:00', '0:00', '0:00', '0:00', '9:36'],
      ['9:36', '0:00', '2:00', '0:00', '0:00', '9:36'],
      ['9:36', '2:00', '0:00', '0:00', '0:00', '11:36'],
      ['8:36', '0:00', '0:00', '0:00', '1:00', '8:36'],
      ['9:36', '0:00', '0:00', '0:00', '0:00', '9:36'],
      ['0:00', '6:00', '0:00', '0:00', '0:00', '6:00'],
      ['0:00', '5:00', '0:00', '1:00', '0:00', '6:00'],
      ['47:00', '13:00', '2:00', '1:00', '1:00', '61:00'],
    ]);
    expect(screen.getByText('Ordinarias 47:00 de 48:00')).toBeInTheDocument();
  });

  it('pide semanas completas aunque el rango corte una', async () => {
    await openWeekly();
    expect(repo.listDailyReports).toHaveBeenLastCalledWith({ from: '2026-11-30', to: '2027-01-03' });
    change('Desde', '2026-12-17');
    await screen.findByRole('article');
    expect(repo.listDailyReports).toHaveBeenLastCalledWith({ from: '2026-12-14', to: '2027-01-03' });
  });

  it('muestra la firma del cliente por proyecto y semana, sin acción para firmar', async () => {
    await openWeekly();
    expect(screen.getByText('Lista para la firma del cliente')).toBeInTheDocument();
    expect(screen.getByText('La firma del cliente es una sola por proyecto y semana: cubre a todos los equipos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /revisado|firmar/i })).not.toBeInTheDocument();
  });

  it('día sin reporte con guiones; reporte abierto avisa que faltan sus horas', async () => {
    repo.listDailyReports.mockResolvedValue({ reports: [report('a', '2026-12-14'), report('b', '2026-12-15', { status: 'OPEN', totals: null })], weeks: [] });
    await openWeekly();
    expect(cells(bodyRows()[2])).toEqual(['—', '—', '—', '—', '—', '—']);
    expect(bodyRows()[1]).toHaveTextContent('Abierto');
    expect(screen.getByText('Falta sumar 1 reporte sin totales.')).toBeInTheDocument();
  });

  it('no ofrece el filtro de estado, que dejaría semanas incompletas', async () => {
    render(<DailyReportsPage />);
    await screen.findByRole('table');
    change('Estado', 'OPEN');
    fireEvent.click(screen.getByRole('button', { name: 'Semanal' }));
    await screen.findByRole('article');
    expect(screen.queryByLabelText('Estado')).not.toBeInTheDocument();
    expect(screen.getByText('Ordinarias 47:00 de 48:00')).toBeInTheDocument();
  });
});
