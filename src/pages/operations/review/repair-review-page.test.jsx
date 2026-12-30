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
  materialTotals: [],
  tools: { failed: false, kit: null, used: [], unused: [] },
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

  it('aprobar el último proceso de la última cola no desmonta el detalle y ya no ofrece liberar', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValueOnce([item({ pending: 1 })]).mockResolvedValue([]);
    mocks.repo.getDamageReview = vi.fn().mockResolvedValueOnce(detail).mockResolvedValue({
      ...detail, processes: [{ ...detail.processes[0], status: 'APROBADO' }],
    });
    render(<RepairReviewPage canReview />);
    fireEvent.click(within((await screen.findAllByRole('listitem'))[0]).getByRole('button', { name: 'Revisar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Aprobado')).toBeInTheDocument(); // el detalle sigue ahí
    expect(screen.queryByRole('button', { name: /Liberar/ })).not.toBeInTheDocument();
  });

  it('un daño con todo aprobado sigue en la cola con «Esperando informe del técnico», sin acción de liberar', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValue([item({ pending: 0, readyToRelease: true })]);
    mocks.repo.getDamageReview = vi.fn().mockResolvedValue({ ...detail, processes: [{ ...detail.processes[0], status: 'APROBADO' }] });
    render(<RepairReviewPage canReview />);
    const row = (await screen.findAllByRole('listitem'))[0];
    expect(row).toHaveTextContent('Esperando informe del técnico');
    expect(row).not.toHaveTextContent('Listo para liberar');
    expect(row).not.toHaveTextContent('por revisar');
    fireEvent.click(within(row).getByRole('button', { name: 'Revisar' }));
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button', { name: /Liberar/ })).not.toBeInTheDocument();
  });

  it('el número de la cola cuenta solo los daños con procesos por revisar (el mismo de «Mi panel»)', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValue([item(), item({ damageId: 'd2', pending: 0, readyToRelease: true })]);
    render(<RepairReviewPage canReview />);
    expect(await screen.findByRole('heading', { name: /Por revisar/ })).toHaveTextContent(/^Por revisar1$/);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  describe('daño pedido por enlace', () => {
    const GONE = 'La reparación que abriste ya no está pendiente de revisión.';

    it('abre ese daño ya seleccionado y lleva el foco a su título', async () => {
      render(<RepairReviewPage canReview requestedId="d2" />);
      await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: /WTG-01/ })).toHaveFocus());
      expect(mocks.repo.getDamageReview.mock.calls).toEqual([['d2']]);
      expect(screen.queryByText(GONE)).not.toBeInTheDocument();
    });

    it.each([
      ['no está en la cola', [item()]],
      ['ya tiene todo aprobado', [item(), item({ damageId: 'd9', pending: 0, readyToRelease: true })]],
    ])('si %s, lo dice, muestra la lista y no abre nada', async (_name, rows) => {
      mocks.repo.listQueue = vi.fn().mockResolvedValue(rows);
      render(<RepairReviewPage canReview requestedId="d9" />);
      expect(await screen.findByText(GONE)).toBeInTheDocument();
      expect(screen.getAllByRole('listitem')).toHaveLength(rows.length);
      expect(mocks.repo.getDamageReview).not.toHaveBeenCalled();
    });

    it('ya no pendiente y con la cola vacía: el aviso y el estado vacío', async () => {
      mocks.repo.listQueue = vi.fn().mockResolvedValue([]);
      render(<RepairReviewPage canReview requestedId="d9" />);
      expect(await screen.findByText(GONE)).toBeInTheDocument();
      expect(screen.getByText('No hay reparaciones por revisar')).toBeInTheDocument();
    });

    it('al elegir otro daño se quita el aviso y se avisa a la página', async () => {
      const onSelect = vi.fn();
      render(<RepairReviewPage canReview requestedId="d9" onSelect={onSelect} />);
      await screen.findByText(GONE);
      fireEvent.click(screen.getAllByRole('button', { name: 'Revisar' })[0]);
      expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
      expect(screen.queryByText(GONE)).not.toBeInTheDocument();
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('heading', { level: 2, name: /WTG-01/ })).not.toHaveFocus();
    });

    it('aprobar el último proceso no cierra el detalle ni dice que ya no está pendiente', async () => {
      mocks.repo.listQueue = vi.fn().mockResolvedValueOnce([item({ pending: 1 })]).mockResolvedValue([]);
      render(<RepairReviewPage canReview requestedId="d1" />);
      fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
      await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
      expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
      expect(screen.queryByText(GONE)).not.toBeInTheDocument();
    });
  });

  it('sin permiso de aprobar el detalle no tiene botones de acción', async () => {
    render(<RepairReviewPage canReview={false} />);
    fireEvent.click(within((await screen.findAllByRole('listitem'))[0]).getByRole('button', { name: 'Revisar' }));
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
  });
});
