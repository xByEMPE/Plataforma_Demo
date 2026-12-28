import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import '@/i18n/i18n';
import RepairReportDamagePage from './RepairReportDamagePage';

const mocks = vi.hoisted(() => ({ repo: {} }));
vi.mock('@/data/repositories/repairReportRepository', () => ({ getRepairReportRepository: () => mocks.repo }));
vi.mock('./RepairReportEditor', () => ({
  default: ({ reportId, role, onDirtyChange }) => (
    <div>
      <p>{`editor ${reportId} ${role}`}</p>
      <button type="button" onClick={() => onDirtyChange(true)}>ensuciar</button>
    </div>
  ),
}));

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
  mocks.repo.listDamagePhotos = vi.fn().mockResolvedValue([]);
});

describe('RepairReportDamagePage', () => {
  it('con 2 fotos muestra la sección «Fotos del daño» con sus imágenes', async () => {
    mocks.repo.listMyDamages.mockResolvedValue([{ damageId: 'd1', reportId: 'r9', step: 'borrador' }]);
    mocks.repo.listDamagePhotos.mockResolvedValue([{ id: 'p1', url: 'https://x/1.jpg' }, { id: 'p2', url: 'https://x/2.jpg' }]);
    setup();
    expect(await screen.findByRole('heading', { name: 'Fotos del daño' })).toBeInTheDocument();
    expect(screen.getByAltText('Foto del daño 1')).toHaveAttribute('src', 'https://x/1.jpg');
    expect(screen.getByAltText('Foto del daño 2')).toHaveAttribute('src', 'https://x/2.jpg');
    expect(mocks.repo.listDamagePhotos).toHaveBeenCalledWith('d1');
    expect(screen.getByText('editor r9 tecnico')).toBeInTheDocument();
  });

  it('sin fotos o si fallan no aparece la sección', async () => {
    mocks.repo.listMyDamages.mockResolvedValue([{ damageId: 'd1', reportId: 'r9', step: 'borrador' }]);
    setup();
    await screen.findByText('editor r9 tecnico');
    expect(screen.queryByRole('heading', { name: 'Fotos del daño' })).not.toBeInTheDocument();
    mocks.repo.listDamagePhotos.mockRejectedValue(new Error('x'));
    setup();
    await waitFor(() => expect(mocks.repo.listDamagePhotos).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('heading', { name: 'Fotos del daño' })).not.toBeInTheDocument();
  });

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

  it('sin cambios «Volver» navega directo a la lista', async () => {
    mocks.repo.listMyDamages.mockResolvedValue([{ damageId: 'd1', reportId: 'r9', step: 'borrador' }]);
    setup();
    await screen.findByText('editor r9 tecnico');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('link', { name: 'Volver a Mis informes de reparación' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(await screen.findByText('lista')).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('con cambios sin guardar cancelar la confirmación evita salir y aceptarla sale', async () => {
    mocks.repo.listMyDamages.mockResolvedValue([{ damageId: 'd1', reportId: 'r9', step: 'borrador' }]);
    setup();
    await screen.findByText('editor r9 tecnico');
    fireEvent.click(screen.getByRole('button', { name: 'ensuciar' }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('link', { name: 'Volver a Mis informes de reparación' }));
    expect(screen.getByText('editor r9 tecnico')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Volver a Mis informes de reparación' }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('lista')).toBeInTheDocument();
    confirm.mockRestore();
  });
});
