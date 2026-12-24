import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import '@/i18n/i18n';
import RepairReportDamagePage from './RepairReportDamagePage';

const mocks = vi.hoisted(() => ({ repo: {} }));
vi.mock('@/data/repositories/repairReportRepository', () => ({ getRepairReportRepository: () => mocks.repo }));
vi.mock('./RepairReportEditor', () => ({ default: ({ reportId, role }) => <p>{`editor ${reportId} ${role}`}</p> }));

const setup = () =>
  render(
    <MemoryRouter initialEntries={['/campo/reparaciones/d1']}>
      <Routes>
        <Route path="/campo/reparaciones" element={<p>lista</p>} />
        <Route path="/campo/reparaciones/:damageId" element={<RepairReportDamagePage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  mocks.repo.listMyDamages = vi.fn();
});

describe('RepairReportDamagePage', () => {
  it('abre el editor del informe del daño como técnico', async () => {
    mocks.repo.listMyDamages.mockResolvedValue([{ damageId: 'd1', reportId: 'r9', step: 'borrador' }]);
    setup();
    expect(await screen.findByText('editor r9 tecnico')).toBeInTheDocument();
  });

  it('un daño sin informe avisa y ofrece volver a la lista', async () => {
    mocks.repo.listMyDamages.mockResolvedValue([{ damageId: 'd1', reportId: null, step: 'listo' }]);
    setup();
    expect(await screen.findByText('Este daño todavía no tiene informe.')).toBeInTheDocument();
  });

  it('un daño que no es del técnico se trata como sin informe', async () => {
    mocks.repo.listMyDamages.mockResolvedValue([]);
    setup();
    await waitFor(() => expect(screen.getByText('Este daño todavía no tiene informe.')).toBeInTheDocument());
  });

  it('si la lista falla muestra el error', async () => {
    mocks.repo.listMyDamages.mockRejectedValue(new Error('sin red'));
    setup();
    expect(await screen.findByText('sin red')).toBeInTheDocument();
  });
});
