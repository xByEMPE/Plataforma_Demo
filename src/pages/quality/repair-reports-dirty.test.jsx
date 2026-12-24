import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import '@/i18n/i18n';
import RepairReportsPage from './RepairReportsPage';

vi.mock('@/data/repositories/repairReviewRepository', () => ({ getRepairReviewRepository: () => ({ listQueue: vi.fn().mockResolvedValue([]), listArchive: vi.fn().mockResolvedValue([]) }) }));
vi.mock('./RepairReportsReview', () => ({
  default: ({ onDirtyChange }) => <button type="button" onClick={() => onDirtyChange?.(true)}>Simular cambio</button>,
}));

const Where = () => <output data-testid="path">{useLocation().pathname}</output>;
const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Where />
    <Routes><Route path="/calidad/reportes/:tab" element={<RepairReportsPage />} /></Routes>
  </MemoryRouter>,
);
const go = (name) => { fireEvent.mouseDown(screen.getByRole('tab', { name })); fireEvent.click(screen.getByRole('tab', { name })); };

afterEach(() => vi.restoreAllMocks());

describe('Reportes de reparación: cambios sin guardar del informe', () => {
  it('cambiar de pestaña con cambios sin guardar pide confirmar y, si cancela, se queda', async () => {
    renderAt('/calidad/reportes/informes');
    fireEvent.click(await screen.findByRole('button', { name: 'Simular cambio' }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    go('Archivo');
    expect(confirm).toHaveBeenCalledWith('Tienes cambios sin guardar. ¿Salir sin guardarlos?');
    expect(screen.getByTestId('path')).toHaveTextContent('/calidad/reportes/informes');
  });

  it('si confirma, cambia de pestaña', async () => {
    renderAt('/calidad/reportes/informes');
    fireEvent.click(await screen.findByRole('button', { name: 'Simular cambio' }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    go('Archivo');
    expect(screen.getByTestId('path')).toHaveTextContent('/calidad/reportes/archivo');
  });

  it('sin cambios no pregunta', async () => {
    renderAt('/calidad/reportes/informes');
    await screen.findByRole('button', { name: 'Simular cambio' });
    const confirm = vi.spyOn(window, 'confirm');
    go('Archivo');
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByTestId('path')).toHaveTextContent('/calidad/reportes/archivo');
  });
});
