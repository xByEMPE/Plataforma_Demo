import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@/i18n/i18n';
import RepairReviewPage, { photosForRun } from './RepairReviewPage';
import { PROCESS_RUNS, REPAIR_PHOTOS } from '@/data/fixtures/repairReview.fixture';

const card = (name) => screen.getByRole('article', { name });

describe('Revisión de reparaciones (mockup)', () => {
  it('muestra la cola con avance, fotos del proceso y materiales', () => {
    render(<RepairReviewPage />);
    const c = card('D-001 · Laminación De Fibra De Vidrio');
    expect(within(c).getByText('50%')).toBeInTheDocument();
    expect(within(c).getByText('D-001 Laminación inicial')).toBeInTheDocument();
    expect(within(c).getByText('D-001 Laminación final')).toBeInTheDocument();
    expect(within(c).queryByText('D-001 Llegada')).not.toBeInTheDocument();
    expect(within(c).queryByText('D-001 Reemplazada')).not.toBeInTheDocument();
    expect(within(c).getByText(/Resina epóxica/)).toBeInTheDocument();
    expect(within(c).queryByText(/Lija 80/)).not.toBeInTheDocument(); // consumo anulado
  });

  it('las fotos se filtran por daño, proceso y tipo de evidencia de proceso (1–4), solo activas', () => {
    const ids = photosForRun(REPAIR_PHOTOS, PROCESS_RUNS[0]).map((p) => p.id);
    expect(ids).toEqual(['rp-1', 'rp-2']);
    expect(photosForRun(REPAIR_PHOTOS, PROCESS_RUNS[1]).map((p) => p.id)).toEqual(['rp-4']);
  });

  it('aprobar bloquea el proceso (D6)', () => {
    render(<RepairReviewPage />);
    const c = card('D-001 · Laminación De Fibra De Vidrio');
    fireEvent.click(within(c).getByRole('button', { name: 'Aprobar' }));
    expect(within(c).getByText('Aprobado')).toBeInTheDocument();
    expect(within(c).queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
    expect(within(c).queryByRole('button', { name: 'Rechazar' })).not.toBeInTheDocument();
  });

  it('rechazar exige motivo y lo muestra', () => {
    render(<RepairReviewPage />);
    const c = card('D-002 · Eliminación Del Gel Coat');
    fireEvent.click(within(c).getByRole('button', { name: 'Rechazar' }));
    const confirm = within(c).getByRole('button', { name: 'Confirmar rechazo' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(c).getByLabelText('Motivo del rechazo'), { target: { value: 'Falta foto del lijado final' } });
    fireEvent.click(confirm);
    expect(within(c).getByText('Rechazado')).toBeInTheDocument();
    expect(within(c).getByText(/Falta foto del lijado final/)).toBeInTheDocument();
  });

  it('sin permiso de aprobar no hay acciones', () => {
    render(<RepairReviewPage canReview={false} />);
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
  });

  it('estados de carga, error y vacío', () => {
    const { unmount } = render(<RepairReviewPage state="loading" />);
    expect(screen.getByRole('status')).toHaveTextContent('Cargando...');
    unmount();
    const r2 = render(<RepairReviewPage state="error" />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    r2.unmount();
    render(<RepairReviewPage runs={[]} />);
    expect(screen.getByText('No hay procesos pendientes de revisión')).toBeInTheDocument();
  });
});
