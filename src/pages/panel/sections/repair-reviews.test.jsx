import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import '@/i18n/i18n';
import RepairReportsPage from '@/pages/quality/RepairReportsPage';
import RepairReviewsSection from './RepairReviewsSection';

const mocks = vi.hoisted(() => ({ repo: {}, can: vi.fn() }));
vi.mock('@/data/repositories/repairReviewRepository', () => ({ getRepairReviewRepository: () => mocks.repo }));
vi.mock('@/data/repositories/repairReportRepository', () => ({ getRepairReportRepository: () => ({ listForReview: vi.fn().mockResolvedValue([]) }) }));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => ({ can: mocks.can }), useOptionalPermissions: () => ({ can: mocks.can }) }));
vi.mock('@/components/ui/use-toast', () => ({ toast: vi.fn() }));

const LIST = '/calidad/reportes/por-revisar';
const item = (over = {}) => ({
  damageId: 'd1', projectCode: 'PE-1-26', projectName: 'Parque Norte', turbine: 'T-07', blade: 'A', location: 'Mid-LE', damageType: 'Erosión',
  technician: 'Ana Pérez', lastSubmittedAt: '2026-12-22T21:20:00Z', pendingSince: '2026-12-21T21:20:00Z', timeZone: null, pending: 2, readyToRelease: false, ...over,
});
const many = (n) => Array.from({ length: n }, (_, i) => item({ damageId: `d${i}`, turbine: `T-${i}`, pendingSince: `2026-12-${10 + i}T12:00:00Z` }));

const Where = () => {
  const l = useLocation();
  return <output data-testid="url">{l.pathname}{l.search}</output>;
};
const setup = (path = '/') => render(
  <MemoryRouter initialEntries={[path]}>
    <Where />
    <Link to="/">Volver al panel</Link>
    <Routes>
      <Route path="/" element={<RepairReviewsSection />} />
      <Route path="/calidad/reportes/:tab" element={<RepairReportsPage />} />
    </Routes>
  </MemoryRouter>,
);
const heading = () => screen.getByRole('heading', { name: /Reparaciones por revisar/ });

beforeEach(() => {
  mocks.can.mockReset().mockImplementation((p) => p === 'repair_reviews:approve');
  mocks.repo.listQueue = vi.fn().mockResolvedValue([item()]);
  mocks.repo.approve = vi.fn().mockResolvedValue(undefined);
  mocks.repo.getDamageReview = vi.fn().mockImplementation(async (id) => ({
    damage: { id, projectCode: 'PE-1-26', turbine: 'T-07', blade: 'A', location: 'Mid-LE', damageType: 'Erosión', timeZone: null, status: 'finalizado', released: false, releasedAt: null, hasZones: false },
    processes: [{ runId: 'r1', processId: 1, processName: 'Laminación', zone: null, status: 'ENVIADO_A_CALIDAD', attempt: 1, submittedAt: null, technician: 'Ana', qualityComment: null, reviewedAt: null, values: [], photos: [] }],
    materials: [], materialTotals: [], tools: { failed: false, kit: null, used: [], unused: [] },
  }));
});

describe('Mi panel › Reparaciones por revisar', () => {
  it('una fila por daño con sus datos, los procesos por revisar y desde cuándo espera (hora de México sin zona)', async () => {
    setup();
    const row = await screen.findByRole('listitem');
    ['PE-1-26', 'Parque Norte', 'Torre T-07', 'Pala A', 'Mid-LE', 'Erosión', 'Ana Pérez', '2 procesos por revisar'].forEach((t) => expect(row).toHaveTextContent(t));
    expect(row).toHaveTextContent(/Espera desde 21 dic 2026, 15:20/);
    expect(heading()).toHaveTextContent(/1$/);
  });

  it('usa la zona horaria del proyecto y no deja huecos con datos faltantes', async () => {
    mocks.repo.listQueue.mockResolvedValue([item({ timeZone: 'America/Tijuana', pending: 1, turbine: null, blade: null, location: null, technician: null })]);
    setup();
    const row = await screen.findByRole('listitem');
    expect(row).toHaveTextContent(/13:20/);
    expect(row).toHaveTextContent('1 proceso por revisar');
    expect(row).not.toHaveTextContent(/null|undefined|Torre|Pala|· ·/);
  });

  it('lo más antiguo primero, según el primer envío de cada daño', async () => {
    mocks.repo.listQueue.mockResolvedValue([
      item({ damageId: 'a', turbine: 'T-A', pendingSince: '2026-12-22T10:00:00Z', lastSubmittedAt: '2026-12-22T10:00:00Z' }),
      item({ damageId: 'b', turbine: 'T-B', pendingSince: '2026-12-20T10:00:00Z', lastSubmittedAt: '2026-12-25T10:00:00Z' }),
    ]);
    setup();
    const rows = await screen.findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('T-B');
    expect(rows[1]).toHaveTextContent('T-A');
  });

  it('no cuenta los daños que solo esperan el informe del técnico', async () => {
    mocks.repo.listQueue.mockResolvedValue([item(), item({ damageId: 'd2', pending: 0, pendingSince: null, readyToRelease: true })]);
    setup();
    expect(await screen.findAllByRole('listitem')).toHaveLength(1);
    expect(heading()).toHaveTextContent(/1$/);
  });

  it('con más de 5 muestra 5, el total y «Ver los N»; con 5 no hay «Ver los»', async () => {
    mocks.repo.listQueue.mockResolvedValue(many(7));
    const { unmount } = setup();
    expect(await screen.findAllByRole('listitem')).toHaveLength(5);
    expect(heading()).toHaveTextContent(/7$/);
    expect(screen.getByRole('link', { name: 'Ver los 7' })).toHaveAttribute('href', LIST);
    unmount();
    mocks.repo.listQueue.mockResolvedValue(many(5));
    setup();
    expect(await screen.findAllByRole('listitem')).toHaveLength(5);
    expect(screen.queryByRole('link', { name: /Ver los/ })).not.toBeInTheDocument();
  });

  it('vacío: lo dice y conserva el enlace a la lista', async () => {
    mocks.repo.listQueue.mockResolvedValue([]);
    setup();
    expect(await screen.findByText('No tienes reparaciones por revisar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir a Reportes de reparación' })).toHaveAttribute('href', LIST);
  });

  it('cargando y luego error con Reintentar', async () => {
    mocks.repo.listQueue.mockRejectedValueOnce(new Error('sin red'));
    setup();
    expect(screen.getByRole('status', { name: 'Cargando' })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('sin red');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('listitem')).toHaveTextContent('T-07');
  });

  it('sin repair_reviews:approve no consulta ni muestra reparaciones', () => {
    mocks.can.mockReturnValue(false);
    setup();
    expect(screen.getByText('No tienes permiso para ver esta sección')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Reportes de reparación/ })).not.toBeInTheDocument();
    expect(mocks.repo.listQueue).not.toHaveBeenCalled();
  });

  it('«Revisar» se distingue por daño, abre ese daño y al volver tras aprobar el panel sale actualizado', async () => {
    mocks.repo.listQueue.mockResolvedValue([item(), item({ damageId: 'd2', turbine: 'T-08', pendingSince: '2026-12-22T10:00:00Z' })]);
    setup();
    const second = (await screen.findAllByRole('listitem'))[1];
    fireEvent.click(within(second).getByRole('link', { name: /^Revisar: .*T-08/ }));
    expect(screen.getByTestId('url')).toHaveTextContent(`${LIST}?dano=d2`);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    expect(mocks.repo.getDamageReview).toHaveBeenCalledWith('d2');
    await waitFor(() => expect(mocks.repo.approve).toHaveBeenCalledWith('r1'));
    mocks.repo.listQueue.mockResolvedValue([item()]);
    fireEvent.click(screen.getByRole('link', { name: 'Volver al panel' }));
    expect(await screen.findAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText(/T-08/)).not.toBeInTheDocument();
  });

  it('enlace a un daño ya no pendiente: la página lo dice con la lista; al elegir otro se limpia la dirección', async () => {
    setup(`${LIST}?dano=viejo`);
    expect(await screen.findByText('La reparación que abriste ya no está pendiente de revisión.')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('listitem')).getByRole('button', { name: 'Revisar' }));
    await waitFor(() => expect(screen.getByTestId('url').textContent).toBe(LIST));
    expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
  });
});
