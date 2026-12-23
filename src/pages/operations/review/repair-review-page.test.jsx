import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import RepairReviewPage from './RepairReviewPage';

const mocks = vi.hoisted(() => ({ repo: {}, toast: vi.fn() }));
vi.mock('@/data/repositories/repairReviewRepository', () => ({ getRepairReviewRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: (...a) => mocks.toast(...a) }));

const item = (over = {}) => ({
  damageId: 'd1', projectCode: 'PRJ-1', projectName: 'Parque Norte', turbine: 'WTG-01', blade: 'A', location: 'LE',
  damageType: 'Erosión', technician: 'Ana Pérez', lastSubmittedAt: '2026-12-20T10:00:00Z', pending: 2, ...over,
});
const detail = {
  damage: { id: 'd1', projectCode: 'PRJ-1', turbine: 'WTG-01', blade: 'A', location: 'LE', damageType: 'Erosión', status: 'finalizado', released: false, releasedAt: null },
  processes: [{
    runId: 'r1', processId: 1, processName: 'Laminación', status: 'ENVIADO_A_CALIDAD', attempt: 1, submittedAt: '2026-12-20T10:00:00Z',
    technician: 'Ana Pérez', qualityComment: null, reviewedAt: null, values: [], photos: [],
  }],
  materials: [],
  releasable: false,
};

beforeEach(() => {
  mocks.toast.mockReset();
  mocks.repo.listQueue = vi.fn().mockResolvedValue([item(), item({ damageId: 'd2', turbine: 'WTG-02', pending: 1 })]);
  mocks.repo.getDamageReview = vi.fn().mockResolvedValue(detail);
  mocks.repo.approve = vi.fn().mockResolvedValue(undefined);
});

describe('Revisión de reparaciones (datos reales)', () => {
  it('lista un renglón por daño con sus datos y «N procesos por revisar»', async () => {
    render(<RepairReviewPage canReview />);
    expect(await screen.findByText(/WTG-01/)).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('PRJ-1');
    expect(rows[0]).toHaveTextContent('Parque Norte');
    expect(rows[0]).toHaveTextContent('Pala A');
    expect(rows[0]).toHaveTextContent('LE');
    expect(rows[0]).toHaveTextContent('Erosión');
    expect(rows[0]).toHaveTextContent('Ana Pérez');
    expect(rows[0]).toHaveTextContent('2 procesos por revisar');
    expect(rows[1]).toHaveTextContent('1 proceso por revisar');
  });

  it('vacío: «No hay reparaciones por revisar»', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValue([]);
    render(<RepairReviewPage canReview />);
    expect(await screen.findByText('No hay reparaciones por revisar')).toBeInTheDocument();
  });

  it('error: mensaje y Reintentar que vuelve a cargar', async () => {
    mocks.repo.listQueue = vi.fn().mockRejectedValueOnce(new Error('sin red')).mockResolvedValue([item()]);
    render(<RepairReviewPage canReview />);
    expect(await screen.findByRole('alert')).toHaveTextContent('sin red');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/WTG-01/)).toBeInTheDocument();
  });

  it('clic en Revisar abre el detalle del daño', async () => {
    render(<RepairReviewPage canReview />);
    const row = (await screen.findAllByRole('listitem'))[0];
    fireEvent.click(within(row).getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
    expect(mocks.repo.getDamageReview).toHaveBeenCalledWith('d1');
  });

  it('tras aprobar se recarga la cola', async () => {
    render(<RepairReviewPage canReview />);
    fireEvent.click(within((await screen.findAllByRole('listitem'))[0]).getByRole('button', { name: 'Revisar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
  });

  it('aprobar el último proceso de la última cola no desmonta el detalle: «Liberar daño» sigue al alcance', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValueOnce([item({ pending: 1 })]).mockResolvedValue([]);
    mocks.repo.getDamageReview = vi.fn().mockResolvedValueOnce(detail).mockResolvedValue({
      ...detail, releasable: true, processes: [{ ...detail.processes[0], status: 'APROBADO' }],
    });
    render(<RepairReviewPage canReview />);
    fireEvent.click(within((await screen.findAllByRole('listitem'))[0]).getByRole('button', { name: 'Revisar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    expect(await screen.findByRole('button', { name: 'Liberar daño' })).toBeInTheDocument();
    await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Liberar daño' })).toBeInTheDocument();
  });

  it('un daño listo para liberar aparece en la cola con «Listo para liberar» y se puede liberar', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValue([item({ pending: 0, readyToRelease: true })]);
    mocks.repo.getDamageReview = vi.fn().mockResolvedValue({ ...detail, releasable: true, processes: [{ ...detail.processes[0], status: 'APROBADO' }] });
    mocks.repo.release = vi.fn().mockResolvedValue(undefined);
    render(<RepairReviewPage canReview />);
    const row = (await screen.findAllByRole('listitem'))[0];
    expect(row).toHaveTextContent('Listo para liberar');
    expect(row).not.toHaveTextContent('por revisar');
    fireEvent.click(within(row).getByRole('button', { name: 'Revisar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar daño' }));
    expect(mocks.repo.release).not.toHaveBeenCalled(); // primero la confirmación
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Liberar' }));
    await waitFor(() => expect(mocks.repo.release).toHaveBeenCalledWith('d1'));
  });

  it('sin permiso de aprobar el detalle no tiene botones de acción', async () => {
    render(<RepairReviewPage canReview={false} />);
    fireEvent.click(within((await screen.findAllByRole('listitem'))[0]).getByRole('button', { name: 'Revisar' }));
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
  });
});
