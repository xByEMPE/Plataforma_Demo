import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import '@/i18n/i18n';
import RepairReportsPage from './RepairReportsPage';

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

describe('Reportes de reparación (Calidad)', () => {
  it('abre en «Por revisar» y muestra la cola de revisión', () => {
    renderAt('/calidad/reportes');
    expect(screen.getByRole('heading', { level: 1, name: 'Reportes de reparación' })).toBeInTheDocument();
    expect(tab('Por revisar')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Archivo')).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('Revisión de reparaciones')).toBeInTheDocument();
    expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
  });

  it('«Archivo» muestra el árbol vacío y cambia la URL', () => {
    renderAt('/calidad/reportes');
    fireEvent.mouseDown(tab('Archivo'));
    fireEvent.click(tab('Archivo'));
    expect(screen.getByTestId('path')).toHaveTextContent('/calidad/reportes/archivo');
    expect(tab('Archivo')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Cliente → Año → Mes → aerogenerador')).toBeInTheDocument();
    expect(screen.getByText('Aún no hay informes aprobados')).toBeInTheDocument();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  });

  it('abre directo en «Archivo» por URL', () => {
    renderAt('/calidad/reportes/archivo');
    expect(tab('Archivo')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Aún no hay informes aprobados')).toBeInTheDocument();
  });

  it('una pestaña desconocida cae en «Por revisar»', () => {
    renderAt('/calidad/reportes/xyz');
    expect(tab('Por revisar')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
  });
});
