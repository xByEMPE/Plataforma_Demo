import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/i18n/i18n';
import ClientPublishedRepairsPage from './ClientPublishedRepairsPage';

const mocks = vi.hoisted(() => ({
  listProjects: vi.fn(), listReleasedDamages: vi.fn(), listClientReports: vi.fn(), sign: vi.fn(), photoUrl: vi.fn(), download: vi.fn(), toast: vi.fn(),
}));

vi.mock('@/data/repositories/clientProjectsRepository', () => ({
  getClientProjectsRepository: () => ({ listProjects: mocks.listProjects, listReleasedDamages: mocks.listReleasedDamages }),
}));
vi.mock('@/data/repositories/repairReportRepository', () => ({
  getRepairReportRepository: () => ({ listClientReports: mocks.listClientReports, sign: mocks.sign, photoUrl: mocks.photoUrl }),
}));
vi.mock('@/pages/repairReport/pdf/drawRepairReportPdf', () => ({ downloadRepairReportPdf: (...a) => mocks.download(...a) }));
vi.mock('@/components/ui/use-toast', () => ({ toast: (...a) => mocks.toast(...a) }));

const projects = [
  { id: 'p1', code: 'PR-1', name: 'Parque Norte' },
  { id: 'p2', code: 'PR-2', name: 'Parque Sur' },
];
const damages = [
  { id: 'd1', projectId: 'p1', turbineName: 'WTG-01', bladePosition: 'A', locationCode: 'LE-2', damageType: 'Erosión', releasedAt: '2026-03-05' },
  { id: 'd2', projectId: 'p1', turbineName: 'WTG-02', bladePosition: 'B', locationCode: 'TE-4', damageType: 'Grieta', releasedAt: '2026-03-04' },
  { id: 'd3', projectId: 'p2', turbineName: 'WTG-77', bladePosition: 'C', locationCode: 'PS-1', damageType: 'Delaminación', releasedAt: '2026-02-10' },
];

const renderPage = () =>
  render(
    <MemoryRouter>
      <ClientPublishedRepairsPage />
    </MemoryRouter>,
  );

describe('Reparaciones publicadas (cliente)', () => {
  beforeEach(() => {
    mocks.listProjects.mockReset().mockResolvedValue(projects);
    mocks.listReleasedDamages.mockReset().mockResolvedValue(damages);
    mocks.listClientReports.mockReset().mockResolvedValue(new Map());
    mocks.sign.mockReset().mockResolvedValue(undefined);
    mocks.download.mockReset().mockResolvedValue(undefined);
    mocks.toast.mockReset();
  });

  it('agrupa los daños liberados por proyecto con su nombre como encabezado', async () => {
    renderPage();
    const norte = await screen.findByRole('heading', { name: /Parque Norte/ });
    const sur = screen.getByRole('heading', { name: /Parque Sur/ });
    const groupNorte = norte.closest('section');
    const groupSur = sur.closest('section');
    expect(within(groupNorte).getByText('WTG-01')).toBeInTheDocument();
    expect(within(groupNorte).getByText('WTG-02')).toBeInTheDocument();
    expect(within(groupNorte).queryByText('WTG-77')).toBeNull();
    expect(within(groupSur).getByText('WTG-77')).toBeInTheDocument();
    expect(within(groupNorte).getByText(/Erosión/)).toBeInTheDocument();
    expect(within(groupNorte).getByText(/LE-2/)).toBeInTheDocument();
    expect(within(groupNorte).getByText(/Pala: A/)).toBeInTheDocument();
    expect(within(groupNorte).getByText('5 mar')).toBeInTheDocument();
  });

  it('sin daños liberados muestra «Aún no hay reparaciones publicadas»', async () => {
    mocks.listReleasedDamages.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('Aún no hay reparaciones publicadas')).toBeInTheDocument();
  });

  it('no ofrece Aprobar ni Rechazar ni muestra textos de la maqueta', async () => {
    renderPage();
    await screen.findByRole('heading', { name: /Parque Norte/ });
    expect(screen.queryByRole('button', { name: /Aprobar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Rechazar/ })).toBeNull();
    expect(screen.queryByText('WTG-12')).toBeNull();
    expect(screen.queryByText('WTG-14')).toBeNull();
  });

  it('si falla la consulta ofrece Reintentar', async () => {
    mocks.listReleasedDamages.mockRejectedValueOnce(new Error('boom'));
    renderPage();
    const retry = await screen.findByRole('button', { name: /Reintentar/ });
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: /Parque Norte/ })).toBeInTheDocument();
  });
});

describe('Informe PRO-002 (cliente)', () => {
  const report = (extra = {}) => ({
    reportId: 'r1', versionNo: 2, snapshot: { code: 'A-1' }, coordinatorName: 'Coord', clientSignerName: null, clientSignedAt: null, ...extra,
  });
  const rowOf = (name) => screen.getByText(name).closest('li');

  beforeEach(() => {
    mocks.listProjects.mockReset().mockResolvedValue(projects);
    mocks.listReleasedDamages.mockReset().mockResolvedValue(damages);
    mocks.listClientReports.mockReset().mockResolvedValue(new Map([['d1', report()], ['d2', report({ reportId: 'r2', clientSignedAt: '2026-03-06T10:00:00Z' })]]));
    mocks.sign.mockReset().mockResolvedValue(undefined);
    mocks.download.mockReset().mockResolvedValue(undefined);
    mocks.toast.mockReset();
  });

  it('con informe muestra su código (A-<número>) y la fecha en que se liberó el informe; sin informe, la del daño', async () => {
    mocks.listClientReports.mockResolvedValue(new Map([
      ['d1', report({ snapshot: { report: { code: 'A-61' } }, releasedAt: '2026-03-09T18:00:00Z' })],
      ['d2', report({ reportId: 'r2', snapshot: { report: { code: 'A-62' } }, releasedAt: '2026-03-10T18:00:00Z' })],
    ]));
    renderPage();
    await screen.findByText('WTG-01');
    expect(within(rowOf('WTG-01')).getByText(/A-61/)).toBeInTheDocument();
    expect(within(rowOf('WTG-02')).getByText(/A-62/)).toBeInTheDocument();
    expect(within(rowOf('WTG-01')).getByText('9 mar')).toBeInTheDocument();
    expect(within(rowOf('WTG-01')).queryByText('5 mar')).toBeNull();
    expect(within(rowOf('WTG-77')).getByText('10 feb')).toBeInTheDocument();
  });

  it('busca los informes por los ids de los daños liberados', async () => {
    renderPage();
    await screen.findByText('WTG-01');
    expect(mocks.listClientReports).toHaveBeenCalledWith(['d1', 'd2', 'd3']);
  });

  it('con informe muestra Ver informe y Firmar informe; sin informe (datos viejos) no muestra botones', async () => {
    renderPage();
    await screen.findByText('WTG-01');
    expect(within(rowOf('WTG-01')).getByRole('button', { name: 'Ver informe' })).toBeInTheDocument();
    expect(within(rowOf('WTG-01')).getByRole('button', { name: 'Firmar informe' })).toBeInTheDocument();
    expect(within(rowOf('WTG-77')).queryByRole('button')).toBeNull();
  });

  it('Ver informe genera el PDF de la versión aceptada con los nombres y las fotos del repositorio', async () => {
    renderPage();
    await screen.findByText('WTG-01');
    fireEvent.click(within(rowOf('WTG-01')).getByRole('button', { name: 'Ver informe' }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1));
    expect(mocks.download).toHaveBeenCalledWith({ code: 'A-1' }, { coordinatorName: 'Coord', clientSignerName: null, photoUrl: mocks.photoUrl });
  });

  it('firmado muestra «Firmado el <fecha>» y no ofrece Firmar', async () => {
    renderPage();
    await screen.findByText('WTG-02');
    const row = rowOf('WTG-02');
    expect(within(row).getByText('Firmado el 6 mar')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Firmar informe' })).toBeNull();
    expect(within(row).getByRole('button', { name: 'Ver informe' })).toBeInTheDocument();
  });

  it('Firmar pide confirmación y, con doble clic, firma una sola vez y recarga', async () => {
    let release;
    mocks.sign.mockReturnValue(new Promise((r) => { release = r; }));
    renderPage();
    await screen.findByText('WTG-01');
    fireEvent.click(within(rowOf('WTG-01')).getByRole('button', { name: 'Firmar informe' }));
    expect(mocks.sign).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Firmar informe' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(mocks.sign).toHaveBeenCalledTimes(1);
    expect(mocks.sign).toHaveBeenCalledWith('r1', 2);
    mocks.listClientReports.mockResolvedValue(new Map([['d1', report({ clientSignedAt: '2026-03-07T09:00:00Z' })]]));
    release();
    expect(await screen.findByText('Firmado el 7 mar')).toBeInTheDocument();
    expect(mocks.listClientReports).toHaveBeenCalledTimes(2);
  });

  it('si la base rechaza la firma avisa con su mensaje', async () => {
    mocks.sign.mockRejectedValue(new Error('Esta versión ya está firmada'));
    renderPage();
    await screen.findByText('WTG-01');
    fireEvent.click(within(rowOf('WTG-01')).getByRole('button', { name: 'Firmar informe' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Firmar informe' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'Esta versión ya está firmada' })));
  });

  it('si falla la lectura de informes la lista de daños sigue visible sin botones', async () => {
    mocks.listClientReports.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByText('WTG-01')).toBeInTheDocument();
    expect(within(rowOf('WTG-01')).queryByRole('button')).toBeNull();
  });
});
