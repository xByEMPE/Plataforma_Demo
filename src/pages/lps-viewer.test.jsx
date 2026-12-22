import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@/i18n/i18n';
import LpsViewerPage from './LpsViewerPage';

const mocks = vi.hoisted(() => ({
  ctx: {},
  getProjectById: vi.fn(),
  getTurbineByProjectAndName: vi.fn(),
  signImageUrl: vi.fn(),
}));
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));
vi.mock('@/pages/shared/data', () => ({
  getProjectById: mocks.getProjectById,
  getTurbineByProjectAndName: mocks.getTurbineByProjectAndName,
}));
vi.mock('@/lib/storageUrls', () => ({ signImageUrl: mocks.signImageUrl }));

const TURBINE = { id: 't1', turbine_name: 'WTG 01', status: 'Completado', inspection_date: '2026-11-03', lps_data: { resistencia_ohm: 2.3, punto_medicion: 'Raíz', ficticio: true }, id_image_path: null };

const setup = ({ isClient = false, turbine = TURBINE } = {}) => {
  mocks.ctx = { loading: false, isClient, can: () => true };
  mocks.getProjectById.mockResolvedValue({ data: { id: 'p1', name: 'LPS Sierra Norte', wind_farm: 'P.E. Sierra' }, error: null });
  mocks.getTurbineByProjectAndName.mockResolvedValue({ data: turbine, error: null });
  return render(
    <MemoryRouter initialEntries={['/lps-viewer/p1/WTG%2001']}>
      <Routes>
        <Route path="/lps-viewer/:projectId/:turbineName" element={<LpsViewerPage />} />
      </Routes>
    </MemoryRouter>,
  );
};

beforeEach(() => {
  mocks.getProjectById.mockReset();
  mocks.getTurbineByProjectAndName.mockReset();
  mocks.signImageUrl.mockReset().mockResolvedValue('https://img.example.test/id.jpg');
});

describe('Visor LPS', () => {
  it('muestra proyecto, aerogenerador y una fila por medición (sin «ficticio»)', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'WTG 01' })).toBeInTheDocument();
    expect(screen.getByText('LPS Sierra Norte')).toBeInTheDocument();
    expect(mocks.getTurbineByProjectAndName).toHaveBeenCalledWith('p1', 'WTG 01');
    const table = screen.getByRole('table', { name: 'Mediciones LPS' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Resistencia ohm');
    expect(rows[0]).toHaveTextContent('2.3');
    expect(rows[1]).toHaveTextContent('Punto medicion');
    expect(screen.queryByText(/ficticio/i)).toBeNull();
  });

  it('lps_data vacío → «Sin mediciones registradas»', async () => {
    setup({ turbine: { ...TURBINE, lps_data: {} } });
    expect(await screen.findByText('Sin mediciones registradas')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('el cliente con una turbina no Aprobado ve que aún no está disponible', async () => {
    setup({ isClient: true });
    expect(await screen.findByText(/aún se encuentran en revisión/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('Resistencia ohm')).toBeNull();
  });

  it('el cliente con una turbina Aprobado sí ve las mediciones', async () => {
    setup({ isClient: true, turbine: { ...TURBINE, status: 'Aprobado' } });
    expect(await screen.findByRole('table', { name: 'Mediciones LPS' })).toBeInTheDocument();
  });

  it('con id_image_path muestra la foto; sin ella, «Sin fotos»', async () => {
    const { unmount } = setup({ turbine: { ...TURBINE, id_image_path: 'p1/WTG01/id.jpg' } });
    const img = await screen.findByRole('img', { name: /WTG 01/ });
    expect(img).toHaveAttribute('src', 'https://img.example.test/id.jpg');
    expect(mocks.signImageUrl).toHaveBeenCalledWith('p1/WTG01/id.jpg');
    unmount();

    setup();
    expect(await screen.findByText('Sin fotos')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('si la consulta falla, muestra el error', async () => {
    mocks.ctx = { loading: false, isClient: false, can: () => true };
    mocks.getProjectById.mockResolvedValue({ data: null, error: { message: 'x' } });
    render(
      <MemoryRouter initialEntries={['/lps-viewer/p1/WTG-01']}>
        <Routes>
          <Route path="/lps-viewer/:projectId/:turbineName" element={<LpsViewerPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los datos LPS.');
  });
});
