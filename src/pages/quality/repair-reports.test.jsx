import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import '@/i18n/i18n';
import RepairReportsPage from './RepairReportsPage';

const mocks = vi.hoisted(() => ({ repo: {} }));
vi.mock('@/data/repositories/repairReviewRepository', () => ({ getRepairReviewRepository: () => mocks.repo }));
vi.mock('@/data/repositories/repairReportRepository', () => ({ getRepairReportRepository: () => ({ listForReview: vi.fn().mockResolvedValue([]) }) }));
vi.mock('@/contexts/PermissionsContext', () => ({ useOptionalPermissions: () => ({ effectiveRoleKey: 'quality', can: (p) => p === 'quality:write' || p === 'repair_reviews:approve' }) }));
vi.mock('@/components/ui/use-toast', () => ({ toast: vi.fn() }));

const Where = () => <output data-testid="path">{useLocation().pathname}</output>;

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/calidad/reportes" element={<RepairReportsPage />} />
        <Route path="/calidad/reportes/:tab" element={<RepairReportsPage />} />
      </Routes>
    </MemoryRouter>,
  );

const tab = (name) => screen.getByRole('tab', { name });

const ARCHIVE = [
  { client: 'Cliente Uno', year: 2026, month: 12, damages: [{ damageId: 'd1', projectCode: 'PRJ-1', turbine: 'WTG-01', damageType: 'Erosión', releasedAt: '2026-12-22T15:00:00Z' }] },
  { client: 'Cliente Uno', year: 2026, month: 11, damages: [{ damageId: 'd2', projectCode: 'PRJ-1', turbine: 'WTG-09', damageType: 'Grieta', releasedAt: '2026-11-10T15:00:00Z' }] },
];
const REVIEW = {
  damage: { id: 'd1', projectCode: 'PRJ-1', turbine: 'WTG-01', blade: 'A', location: 'LE', damageType: 'Erosión', status: 'finalizado', released: true, releasedAt: '2026-12-22T15:00:00Z' },
  processes: [{ runId: 'r1', processId: 1, processName: 'Laminación', status: 'APROBADO', attempt: 1, submittedAt: null, technician: 'Ana', qualityComment: null, reviewedAt: null, values: [], photos: [] }],
  materials: [],
  materialTotals: [],
  tools: { failed: false, kit: null, used: [], unused: [] },
};

beforeEach(() => {
  mocks.repo.listQueue = vi.fn().mockResolvedValue([]);
  mocks.repo.listArchive = vi.fn().mockResolvedValue(ARCHIVE);
  mocks.repo.getDamageReview = vi.fn().mockResolvedValue(REVIEW);
});

describe('Reportes de reparación (Calidad)', () => {
  it('abre en «Por revisar» y muestra la cola de revisión', async () => {
    renderAt('/calidad/reportes');
    expect(screen.getByRole('heading', { level: 1, name: 'Reportes de reparación' })).toBeInTheDocument();
    expect(tab('Por revisar')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Archivo')).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('Revisión de reparaciones')).toBeInTheDocument();
    expect(await screen.findByText('No hay reparaciones por revisar')).toBeInTheDocument();
  });

  it('«Archivo» muestra el árbol cliente → año → mes y cambia la URL', async () => {
    renderAt('/calidad/reportes');
    fireEvent.mouseDown(tab('Archivo'));
    fireEvent.click(tab('Archivo'));
    expect(screen.getByTestId('path')).toHaveTextContent('/calidad/reportes/archivo');
    expect(tab('Archivo')).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('Cliente Uno')).toBeInTheDocument();
    expect(screen.getByText('2026')).toBeInTheDocument();
  });

  it('«Informes» muestra la revisión del informe PRO-002 y cambia la URL', async () => {
    renderAt('/calidad/reportes');
    fireEvent.mouseDown(tab('Informes'));
    fireEvent.click(tab('Informes'));
    expect(screen.getByTestId('path')).toHaveTextContent('/calidad/reportes/informes');
    expect(tab('Informes')).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('No hay informes por revisar')).toBeInTheDocument();
  });

  it('cada fila del archivo distingue pala, ubicación y fecha de liberación', async () => {
    mocks.repo.listArchive = vi.fn().mockResolvedValue([{ client: 'C', year: 2026, month: 12, damages: [
      { damageId: 'a', projectCode: 'PRJ-1', turbine: '12', blade: 'A', location: 'LE', damageType: 'Abertura', releasedAt: '2026-12-22T15:00:00Z' },
      { damageId: 'b', projectCode: 'PRJ-1', turbine: '12', blade: 'B', location: 'TE', damageType: 'Abertura', releasedAt: '2026-12-20T15:00:00Z' },
    ] }]);
    renderAt('/calidad/reportes/archivo');
    const a = await screen.findByRole('button', { name: /Pala A/ });
    expect(a).toHaveTextContent('LE');
    expect(a).toHaveTextContent('Liberado');
    expect(screen.getByRole('button', { name: /Pala B/ })).toHaveTextContent('TE');
  });

  it('la página no reserva la columna lateral vacía', async () => {
    const { container } = renderAt('/calidad/reportes');
    await screen.findByText('No hay reparaciones por revisar');
    expect(container.querySelector('aside')).toBeNull();
    expect(container.innerHTML).not.toContain('320px');
  });

  it('clic en un daño del archivo abre el detalle en solo lectura', async () => {
    renderAt('/calidad/reportes/archivo');
    fireEvent.click(await screen.findByRole('button', { name: /WTG-01/ }));
    expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
    expect(mocks.repo.getDamageReview).toHaveBeenCalledWith('d1');
    expect(screen.getByText(/Liberado el/)).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: /Laminación/ })).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Liberar daño' })).not.toBeInTheDocument();
  });

  it('archivo vacío: «Aún no hay reparaciones liberadas»', async () => {
    mocks.repo.listArchive = vi.fn().mockResolvedValue([]);
    renderAt('/calidad/reportes/archivo');
    expect(await screen.findByText('Aún no hay reparaciones liberadas')).toBeInTheDocument();
  });

  it('archivo con error: mensaje y Reintentar', async () => {
    mocks.repo.listArchive = vi.fn().mockRejectedValueOnce(new Error('falló')).mockResolvedValue(ARCHIVE);
    renderAt('/calidad/reportes/archivo');
    expect(await screen.findByRole('alert')).toHaveTextContent('falló');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Cliente Uno')).toBeInTheDocument();
  });

  it('una pestaña desconocida cae en «Por revisar»', async () => {
    renderAt('/calidad/reportes/xyz');
    expect(tab('Por revisar')).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('No hay reparaciones por revisar')).toBeInTheDocument();
  });
});
