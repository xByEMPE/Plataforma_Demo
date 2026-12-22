import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import DocEvidenceSection from './DocEvidenceSection';

const mocks = vi.hoisted(() => ({
  today: new Date('2026-12-22T12:00:00'), toast: vi.fn(),
  repo: { listPending: vi.fn(), setStatus: vi.fn() },
}));
vi.mock('@/pages/panel/useToday', () => ({ useToday: () => mocks.today }));
vi.mock('@/components/ui/use-toast', () => ({ toast: mocks.toast }));
vi.mock('@/data/repositories/accessRepository', () => ({ getAccessRepository: () => mocks.repo }));

const P1 = 'p1';
const P2 = 'p2';
const row = (over = {}) => ({
  projectId: P1, projectCode: 'PE-162-26', projectName: 'Supervisión P.E. PER I', collaboratorId: 'c1', fullName: 'Daniel Cruz',
  status: 'PENDIENTE_DOCUMENTOS', note: null, dueOn: null, fit: true, ...over,
});
const ROWS = [
  row(),
  row({ collaboratorId: 'c2', fullName: 'Ana López', status: 'ENVIADO_CLIENTE', fit: false, dueOn: '2026-12-24' }),
  row({ projectId: P2, projectCode: 'PE-170-26', projectName: 'Reparación de borde', collaboratorId: 'c3', fullName: 'Beto Ruiz', status: 'RECHAZADO', note: 'Falta DC-3', fit: null, dueOn: '2026-12-20' }),
  row({ projectId: P2, projectCode: 'PE-170-26', projectName: 'Reparación de borde', collaboratorId: 'c4', fullName: 'Carla Soto', dueOn: '2027-01-15' }),
];

const rowOf = (name) => screen.getByRole('listitem', { name });

beforeEach(() => {
  mocks.toast.mockReset();
  mocks.repo.listPending.mockReset().mockResolvedValue(ROWS);
  mocks.repo.setStatus.mockReset().mockResolvedValue(undefined);
});

describe('DocEvidenceSection', () => {
  it('agrupa por proyecto con su título', async () => {
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    expect(await screen.findByText('Daniel Cruz')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Evidencia documental por confirmar' })).toBeInTheDocument();
    const first = screen.getByRole('region', { name: /PE-162-26/ });
    const second = screen.getByRole('region', { name: /PE-170-26/ });
    expect(within(first).getByText('Supervisión P.E. PER I')).toBeInTheDocument();
    expect(within(first).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual(['Daniel Cruz', 'Ana López']);
    expect(within(second).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual(['Beto Ruiz', 'Carla Soto']);
  });

  it('muestra estatus y aptitud: Apto, No apto o —', async () => {
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    await screen.findByText('Daniel Cruz');
    expect(within(rowOf('Daniel Cruz')).getByText('Pendiente de documentos')).toBeInTheDocument();
    expect(within(rowOf('Daniel Cruz')).getByText('Apto')).toBeInTheDocument();
    expect(within(rowOf('Ana López')).getByText('Enviado al cliente')).toBeInTheDocument();
    expect(within(rowOf('Ana López')).getByText('No apto')).toBeInTheDocument();
    expect(within(rowOf('Beto Ruiz')).getByText('Rechazado')).toBeInTheDocument();
    expect(within(rowOf('Beto Ruiz')).getByText('—')).toBeInTheDocument();
    expect(within(rowOf('Beto Ruiz')).getByText(/Falta DC-3/)).toBeInTheDocument();
  });

  it('fecha límite: en 2 días = Vence pronto, pasada = Vencido, lejana o sin fecha = sin marca', async () => {
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    await screen.findByText('Daniel Cruz');
    expect(within(rowOf('Ana López')).getByText('Vence pronto')).toBeInTheDocument();
    expect(within(rowOf('Beto Ruiz')).getByText('Vencido')).toBeInTheDocument();
    for (const name of ['Carla Soto', 'Daniel Cruz']) {
      expect(within(rowOf(name)).queryByText('Vence pronto')).toBeNull();
      expect(within(rowOf(name)).queryByText('Vencido')).toBeNull();
    }
  });

  it('botones según estatus: Pendiente/Rechazado → Enviar al cliente; Enviado → Liberar y Rechazar', async () => {
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    await screen.findByText('Daniel Cruz');
    const names = (name) => within(rowOf(name)).getAllByRole('button').map((b) => b.textContent);
    expect(names('Daniel Cruz')).toEqual(['Enviar al cliente']);
    expect(names('Beto Ruiz')).toEqual(['Enviar al cliente']);
    expect(names('Ana López')).toEqual(['Liberar', 'Rechazar']);
  });

  it('Enviar al cliente guarda, avisa y recarga la lista', async () => {
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    await screen.findByText('Daniel Cruz');
    mocks.repo.listPending.mockResolvedValue(ROWS.map((r) => (r.collaboratorId === 'c1' ? { ...r, status: 'ENVIADO_CLIENTE' } : r)));
    fireEvent.click(within(rowOf('Daniel Cruz')).getByRole('button', { name: 'Enviar al cliente' }));
    await waitFor(() => expect(mocks.repo.setStatus).toHaveBeenCalledWith({ projectId: P1, collaboratorId: 'c1', status: 'ENVIADO_CLIENTE' }));
    await waitFor(() => expect(within(rowOf('Daniel Cruz')).getByText('Enviado al cliente')).toBeInTheDocument());
    expect(mocks.repo.listPending).toHaveBeenCalledTimes(2);
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Estatus de acceso actualizado' }));
  });

  it('Liberar guarda LIBERADO y la fila sale tras recargar', async () => {
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    await screen.findByText('Ana López');
    mocks.repo.listPending.mockResolvedValue(ROWS.filter((r) => r.collaboratorId !== 'c2'));
    fireEvent.click(within(rowOf('Ana López')).getByRole('button', { name: 'Liberar' }));
    await waitFor(() => expect(mocks.repo.setStatus).toHaveBeenCalledWith({ projectId: P1, collaboratorId: 'c2', status: 'LIBERADO' }));
    await waitFor(() => expect(screen.queryByText('Ana López')).toBeNull());
  });

  it('Rechazar exige nota y la envía con el estatus RECHAZADO', async () => {
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    await screen.findByText('Ana López');
    fireEvent.click(within(rowOf('Ana López')).getByRole('button', { name: 'Rechazar' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    expect(within(dialog).getByRole('alert')).toBeInTheDocument();
    expect(mocks.repo.setStatus).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Constancia DC-3 vencida' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    await waitFor(() =>
      expect(mocks.repo.setStatus).toHaveBeenCalledWith({ projectId: P1, collaboratorId: 'c2', status: 'RECHAZADO', note: 'Constancia DC-3 vencida' }));
    expect(mocks.repo.setStatus).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mocks.repo.listPending).toHaveBeenCalledTimes(2));
  });

  it('un error al guardar avisa y no recarga', async () => {
    mocks.repo.setStatus.mockRejectedValue(new Error('No se pudo cambiar el estatus de acceso'));
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    await screen.findByText('Daniel Cruz');
    fireEvent.click(within(rowOf('Daniel Cruz')).getByRole('button', { name: 'Enviar al cliente' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', title: 'No se pudo cambiar el estatus de acceso' })));
    expect(mocks.repo.listPending).toHaveBeenCalledTimes(1);
  });

  it('mientras se guarda, doble clic = una sola llamada', async () => {
    let finish;
    mocks.repo.setStatus.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    await screen.findByText('Daniel Cruz');
    const send = within(rowOf('Daniel Cruz')).getByRole('button', { name: 'Enviar al cliente' });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(send).toBeDisabled();
    expect(mocks.repo.setStatus).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(mocks.repo.listPending).toHaveBeenCalledTimes(2));
  });

  it('lista vacía → Sin técnicos pendientes de acceso', async () => {
    mocks.repo.listPending.mockResolvedValue([]);
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    expect(await screen.findByText('Sin técnicos pendientes de acceso')).toBeInTheDocument();
  });

  it('error al cargar: banner con Reintentar', async () => {
    mocks.repo.listPending.mockRejectedValueOnce(new Error('permission denied'));
    render(<DocEvidenceSection roleKey="gestor_doc" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Daniel Cruz')).toBeInTheDocument();
  });
});
