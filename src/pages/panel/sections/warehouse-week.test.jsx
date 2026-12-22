import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import WarehouseWeekSection from './WarehouseWeekSection';

const mocks = vi.hoisted(() => ({ repo: { listWeek: vi.fn(), listOveruse: vi.fn(), listProjects: vi.fn() }, exportExcel: vi.fn() }));
vi.mock('@/data/repositories/warehouseRepository', () => ({ getWarehouseRepository: () => mocks.repo }));
vi.mock('@/lib/materialConsumption', () => ({ exportConsumptionExcel: mocks.exportExcel }));

const DATA = [
  {
    projectId: 'p1', projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I',
    rows: [
      { teamName: 'Equipo demo', materialName: 'Resina', unit: 'kg', received: 10, sent: 2, consumed: 3.5 },
      { teamName: 'Equipo demo', materialName: 'Fibra', unit: 'm', received: 0, sent: 0, consumed: 1 },
    ],
  },
  { projectId: 'p2', projectCode: 'PE-170-26', projectName: 'Reparación de borde', rows: [{ teamName: 'Equipo B', materialName: 'Gelcoat', unit: null, received: 1, sent: 1, consumed: 1 }] },
];
const PROJECTS = [
  { id: 'p1', code: 'PE-162-26', name: 'Supervisión P.E. PER I' },
  { id: 'p2', code: 'PE-170-26', name: 'Reparación de borde' },
];
const ALERTS = [{ id: 'n1', body: 'RES: saldo -2 en Equipo demo', createdAt: '2026-12-22T10:00:00Z' }];

beforeEach(() => {
  // Miércoles 23 dic 2026: la semana actual es la del lunes 21
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 23, 10));
  mocks.repo.listWeek.mockReset().mockResolvedValue(DATA);
  mocks.repo.listOveruse.mockReset().mockResolvedValue(ALERTS);
  mocks.repo.listProjects.mockReset().mockResolvedValue(PROJECTS);
  mocks.exportExcel.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('WarehouseWeekSection', () => {
  it('consulta la semana actual por defecto y la muestra en el selector', async () => {
    render(<WarehouseWeekSection />);
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(mocks.repo.listWeek).toHaveBeenCalledWith('2026-12-21');
    expect(mocks.repo.listOveruse).toHaveBeenCalledWith('2026-12-21');
    expect(screen.getByText('Semana 52 · 21–27 dic 2026', { selector: 'span' })).toBeInTheDocument();
  });

  it('tabla equipo, material, asignado en la semana y consumido por proyecto (sin recibido ni enviado)', async () => {
    render(<WarehouseWeekSection />);
    const first = await screen.findByRole('region', { name: /PE-162-26/ });
    const headers = within(first).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Equipo', 'Material', 'Asignado en la semana', 'Consumido']);
    expect(within(first).queryByRole('columnheader', { name: 'Recibido' })).toBeNull();
    expect(within(first).queryByRole('columnheader', { name: 'Enviado' })).toBeNull();
    const rows = within(first).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Resina');
    expect(rows[0]).toHaveTextContent('Equipo demo');
    // Asignado en la semana = recibido − enviado (10 − 2)
    expect(rows[0].textContent).toMatch(/8.*3\.5/);
    expect(screen.getByRole('region', { name: /PE-170-26/ })).toBeInTheDocument();
  });

  it('«Descargar Excel» exporta el consumo de lunes a domingo de la semana seleccionada', async () => {
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(mocks.exportExcel).toHaveBeenCalledWith({ from: '2026-12-21', to: '2026-12-27', projectId: undefined }));
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenLastCalledWith('2026-12-28'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(mocks.exportExcel).toHaveBeenLastCalledWith({ from: '2026-12-28', to: '2027-01-03', projectId: undefined }));
  });

  it('filtro de proyecto: «Todos los proyectos» y los activos; el elegido llega a la descarga', async () => {
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    const select = screen.getByRole('combobox', { name: 'Proyecto' });
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(3));
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Todos los proyectos', 'PE-162-26 · Supervisión P.E. PER I', 'PE-170-26 · Reparación de borde',
    ]);
    expect(select).toHaveValue('');
    fireEvent.change(select, { target: { value: 'p2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(mocks.exportExcel).toHaveBeenCalledWith({ from: '2026-12-21', to: '2026-12-27', projectId: 'p2' }));
  });

  it('si no se pueden leer los proyectos queda «Todos los proyectos» y la descarga sigue', async () => {
    mocks.repo.listProjects.mockRejectedValueOnce(new Error('boom'));
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    const select = screen.getByRole('combobox', { name: 'Proyecto' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Todos los proyectos']);
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(mocks.exportExcel).toHaveBeenCalledWith({ from: '2026-12-21', to: '2026-12-27', projectId: undefined }));
  });

  it('«Hasta»: por defecto la misma semana, no ofrece semanas antes de «Desde» y la descarga cubre el rango', async () => {
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    const until = screen.getByRole('combobox', { name: 'Hasta' });
    expect(until).toHaveValue('2026-12-21');
    const values = within(until).getAllByRole('option').map((o) => o.value);
    expect(values[0]).toBe('2026-12-21');
    expect(values.every((v) => v >= '2026-12-21')).toBe(true);
    expect(within(until).getAllByRole('option')[1]).toHaveTextContent('Semana 53 · 28 dic – 3 ene 2027');
    fireEvent.change(until, { target: { value: '2027-01-04' } });
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(mocks.exportExcel).toHaveBeenCalledWith({ from: '2026-12-21', to: '2027-01-10', projectId: undefined }));
  });

  it('si «Desde» pasa a «Hasta», «Hasta» se ajusta a «Desde»', async () => {
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    fireEvent.change(screen.getByRole('combobox', { name: 'Hasta' }), { target: { value: '2026-12-28' } });
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenLastCalledWith('2027-01-04'));
    expect(screen.getByRole('combobox', { name: 'Hasta' })).toHaveValue('2027-01-04');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(mocks.exportExcel).toHaveBeenCalledWith({ from: '2027-01-04', to: '2027-01-10', projectId: undefined }));
  });

  it('mientras descarga el botón se deshabilita: doble clic = una sola descarga', async () => {
    let finish;
    mocks.exportExcel.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    const button = screen.getByRole('button', { name: 'Descargar Excel' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    // La librería de Excel se carga de forma diferida: la llamada llega tras resolver el import.
    await waitFor(() => expect(mocks.exportExcel).toHaveBeenCalled());
    fireEvent.click(button);
    expect(mocks.exportExcel).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(button).toBeEnabled());
  });

  it('se puede descargar aunque la semana no tenga movimientos', async () => {
    mocks.repo.listWeek.mockResolvedValue([]);
    render(<WarehouseWeekSection />);
    await screen.findByText('Sin movimientos esta semana');
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(mocks.exportExcel).toHaveBeenCalledTimes(1));
  });

  it('error al descargar: mensaje con el motivo y el botón vuelve a habilitarse', async () => {
    mocks.exportExcel.mockRejectedValueOnce(new Error('permission denied for view repair_material_consumption_v'));
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudo descargar el Excel');
    expect(alert).toHaveTextContent(/permission denied for view/);
    expect(screen.getByRole('button', { name: 'Descargar Excel' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('cambiar de semana borra el error de una descarga anterior', async () => {
    mocks.exportExcel.mockRejectedValueOnce(new Error('boom'));
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    fireEvent.click(screen.getByRole('button', { name: 'Descargar Excel' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo descargar el Excel');
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenLastCalledWith('2026-12-28'));
    expect(screen.queryByText(/No se pudo descargar el Excel/)).toBeNull();
  });

  it('lista arriba los avisos de sobreconsumo de la semana', async () => {
    render(<WarehouseWeekSection />);
    const alerts = await screen.findByRole('region', { name: 'Avisos de sobreconsumo' });
    expect(alerts).toHaveTextContent('RES: saldo -2 en Equipo demo');
  });

  it('semana anterior y siguiente recargan con la semana nueva', async () => {
    render(<WarehouseWeekSection />);
    await screen.findByRole('region', { name: /PE-162-26/ });
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenLastCalledWith('2026-12-14'));
    expect(mocks.repo.listOveruse).toHaveBeenLastCalledWith('2026-12-14');
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    await waitFor(() => expect(mocks.repo.listWeek).toHaveBeenLastCalledWith('2026-12-28'));
    expect(await screen.findByText('Semana 53 · 28 dic – 3 ene 2027', { selector: 'span' })).toBeInTheDocument();
  });

  it('sin filas: «Sin movimientos esta semana» con el selector visible y funcionando', async () => {
    mocks.repo.listWeek.mockResolvedValue([]);
    mocks.repo.listOveruse.mockResolvedValue([]);
    render(<WarehouseWeekSection />);
    expect(await screen.findByText('Sin movimientos esta semana')).toBeInTheDocument();
    expect(screen.getByText('Semana 52 · 21–27 dic 2026', { selector: 'span' })).toBeInTheDocument();
    mocks.repo.listWeek.mockResolvedValue(DATA);
    fireEvent.click(screen.getByRole('button', { name: 'Semana anterior' }));
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(screen.queryByText('Sin movimientos esta semana')).not.toBeInTheDocument();
  });

  it('error: mensaje y Reintentar que vuelve a consultar, con el selector visible', async () => {
    mocks.repo.listWeek.mockRejectedValueOnce(new Error('permission denied'));
    render(<WarehouseWeekSection />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    expect(screen.getByRole('button', { name: 'Semana anterior' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('region', { name: /PE-162-26/ })).toBeInTheDocument();
    expect(mocks.repo.listWeek).toHaveBeenCalledTimes(2);
  });
});
