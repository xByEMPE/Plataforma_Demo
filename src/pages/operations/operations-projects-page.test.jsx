import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@/i18n/i18n';
import OperationsProjectsPage from './OperationsProjectsPage';

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { from: mocks.from } }));

describe('Operaciones › Proyectos (solo visual)', () => {
  it('muestra el encabezado «Proyectos» y el estado vacío', () => {
    render(<OperationsProjectsPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Proyectos' })).toBeInTheDocument();
    expect(screen.getByText('Aún no hay proyectos para mostrar.')).toBeInTheDocument();
  });

  it('no consulta la base: la sección aún no lee datos', () => {
    render(<OperationsProjectsPage />);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
