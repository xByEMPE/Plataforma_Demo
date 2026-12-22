import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@/i18n/i18n';
import LpsViewerPage from './LpsViewerPage';

// Cliente falso encadenable: registra cada llamada (tabla + operaciones) y responde según la tabla consultada.
const mocks = vi.hoisted(() => ({ ctx: {}, calls: [], responses: {}, signImageUrl: vi.fn() }));
vi.mock('@/lib/supabase', () => {
  const builder = (table) => {
    const call = { table, ops: [] };
    mocks.calls.push(call);
    const chain = new Proxy({}, {
      get: (_, prop) => {
        if (prop === 'then') {
          return (resolve, reject) => {
            const r = mocks.responses[table];
            const out = typeof r === 'function' ? r(call) : r;
            return Promise.resolve(out ?? { data: null, error: null }).then(resolve, reject);
          };
        }
        return (...args) => {
          call.ops.push([prop, ...args]);
          return chain;
        };
      },
    });
    return chain;
  };
  return { supabase: { from: builder } };
});
vi.mock('@/contexts/PermissionsContext', () => ({ usePermissions: () => mocks.ctx }));
vi.mock('@/lib/storageUrls', () => ({ signImageUrl: mocks.signImageUrl }));

const callOf = (table) => mocks.calls.find((c) => c.table === table);
const opsOf = (call, name) => call.ops.filter((o) => o[0] === name);
const columnsOf = (call) => opsOf(call, 'select')[0][1].split(',').map((c) => c.trim()).sort();

const TURBINE = { id: 't1', turbine_name: 'WTG 01', status: 'Completado', inspection_date: '2026-11-03', lps_data: { resistencia_ohm: 2.3, punto_medicion: 'Raíz', ficticio: true }, id_image_path: null };
const PROJECT = { id: 'p1', name: 'LPS Sierra Norte', wind_farm: 'P.E. Sierra' };

const renderPage = (path = '/lps-viewer/p1/WTG%2001') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/lps-viewer/:projectId/:turbineName" element={<LpsViewerPage />} />
      </Routes>
    </MemoryRouter>,
  );

// `turbine` simula lo que devuelve la base: con el filtro de estado del cliente, una turbina no Aprobado no llega (null).
const setup = ({ isClient = false, turbine = TURBINE } = {}) => {
  mocks.ctx = { loading: false, isClient, can: () => true };
  mocks.responses.projects = { data: PROJECT, error: null };
  mocks.responses.client_inspections = { data: PROJECT, error: null };
  mocks.responses.turbines = (call) => {
    const statusEq = opsOf(call, 'eq').find((o) => o[1] === 'status');
    const row = statusEq && turbine && turbine.status !== statusEq[2] ? null : turbine;
    return { data: row, error: null };
  };
  return renderPage();
};

beforeEach(() => {
  mocks.calls.length = 0;
  mocks.responses = {};
  mocks.signImageUrl.mockReset().mockResolvedValue('https://img.example.test/id.jpg');
});

describe('Visor LPS', () => {
  it('muestra proyecto, aerogenerador y una fila por medición (sin «ficticio»)', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'WTG 01' })).toBeInTheDocument();
    expect(screen.getByText('LPS Sierra Norte')).toBeInTheDocument();
    const turbines = callOf('turbines');
    expect(opsOf(turbines, 'eq')).toEqual(expect.arrayContaining([['eq', 'project_id', 'p1'], ['eq', 'turbine_name', 'WTG 01']]));
    const table = screen.getByRole('table', { name: 'Mediciones LPS' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Resistencia ohm');
    expect(rows[0]).toHaveTextContent('2.3');
    expect(rows[1]).toHaveTextContent('Punto medicion');
    expect(screen.queryByText(/ficticio/i)).toBeNull();
  });

  it('pide solo las columnas que muestra (nunca select("*") del proyecto ni de la turbina)', async () => {
    setup();
    await screen.findByRole('table', { name: 'Mediciones LPS' });
    expect(columnsOf(callOf('projects'))).toEqual(['id', 'name', 'wind_farm']);
    expect(columnsOf(callOf('turbines'))).toEqual(['id', 'id_image_path', 'inspection_date', 'lps_data', 'status', 'turbine_name']);
    // El personal no cliente no filtra por estado.
    expect(opsOf(callOf('turbines'), 'eq').some((o) => o[1] === 'status')).toBe(false);
  });

  it('para el cliente, la cabecera del proyecto sale de la vista `client_inspections` (nunca de `projects`)', async () => {
    mocks.ctx = { loading: false, isClient: true, can: () => true };
    mocks.responses.client_inspections = { data: PROJECT, error: null };
    mocks.responses.turbines = { data: { ...TURBINE, status: 'Aprobado' }, error: null };
    renderPage();
    expect(await screen.findByText('LPS Sierra Norte')).toBeInTheDocument();
    expect(callOf('projects')).toBeUndefined();
    const header = callOf('client_inspections');
    expect(columnsOf(header)).toEqual(['id', 'name', 'wind_farm']);
    expect(opsOf(header, 'eq')).toContainEqual(['eq', 'id', 'p1']);
  });

  it('para el cliente, la consulta de la turbina filtra status = Aprobado en la base', async () => {
    setup({ isClient: true, turbine: { ...TURBINE, status: 'Aprobado' } });
    await screen.findByRole('table', { name: 'Mediciones LPS' });
    expect(opsOf(callOf('turbines'), 'eq')).toContainEqual(['eq', 'status', 'Aprobado']);
    expect(columnsOf(callOf('turbines'))).not.toContain('*');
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

  it('defensa en profundidad: si la base devolviera una turbina no Aprobado al cliente, igual se restringe', async () => {
    mocks.ctx = { loading: false, isClient: true, can: () => true };
    mocks.responses.client_inspections = { data: PROJECT, error: null };
    mocks.responses.turbines = { data: TURBINE, error: null };
    renderPage();
    expect(await screen.findByText(/aún se encuentran en revisión/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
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
    mocks.responses.projects = { data: null, error: { message: 'x' } };
    renderPage('/lps-viewer/p1/WTG-01');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los datos LPS.');
  });

  it('si la turbina no existe para el personal, muestra el error', async () => {
    setup({ turbine: null });
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los datos LPS.');
  });
});
