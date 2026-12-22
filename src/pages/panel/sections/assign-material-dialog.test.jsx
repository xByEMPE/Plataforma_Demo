import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import AssignMaterialDialog from './AssignMaterialDialog';

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  repo: { listTeamMembers: vi.fn(), listCatalog: vi.fn(), assignMaterial: vi.fn() },
}));
vi.mock('@/data/repositories/warehouseRepository', () => ({ getWarehouseRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: mocks.toast }));

const MEMBERS = [
  { collaboratorId: 'c1', fullName: 'Ana López' },
  { collaboratorId: 'c2', fullName: 'Daniel Cruz' },
];
const CATALOG = [
  { id: 'm1', code: 'RES', name: 'Resina', unit: 'kg' },
  { id: 'm2', code: 'FIB', name: 'Fibra', unit: 'm' },
];
const TEAM = { teamId: 't1', teamName: 'Equipo demo' };

const setup = () => {
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  render(<AssignMaterialDialog open team={TEAM} onOpenChange={onOpenChange} onSaved={onSaved} />);
  return { onSaved, onOpenChange };
};
const dialog = () => screen.getByRole('dialog');
const recibe = () => within(dialog()).findByRole('combobox', { name: 'Recibe' });
const material = (n) => within(dialog()).getByRole('combobox', { name: `Material del renglón ${n}` });
const quantity = (n) => within(dialog()).getByRole('spinbutton', { name: `Cantidad del renglón ${n}` });
const save = () => within(dialog()).getByRole('button', { name: 'Guardar asignación' });
const fillValid = async () => {
  fireEvent.change(await recibe(), { target: { value: 'c2' } });
  fireEvent.change(material(1), { target: { value: 'm1' } });
  fireEvent.change(quantity(1), { target: { value: '2.5' } });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 23, 10));
  mocks.toast.mockReset();
  mocks.repo.listTeamMembers.mockReset().mockResolvedValue(MEMBERS);
  mocks.repo.listCatalog.mockReset().mockResolvedValue(CATALOG);
  mocks.repo.assignMaterial.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('AssignMaterialDialog', () => {
  it('«Recibe» lista los técnicos activos del equipo y el material sale del catálogo', async () => {
    setup();
    const select = await recibe();
    expect(mocks.repo.listTeamMembers).toHaveBeenCalledWith('t1');
    const names = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(expect.arrayContaining(['Ana López', 'Daniel Cruz']));
    const materials = within(material(1)).getAllByRole('option').map((o) => o.textContent);
    expect(materials).toEqual(expect.arrayContaining(['RES · Resina (kg)', 'FIB · Fibra (m)']));
  });

  it('«Agregar renglón» añade un renglón y «Quitar» lo retira', async () => {
    setup();
    await recibe();
    expect(within(dialog()).queryByRole('combobox', { name: 'Material del renglón 2' })).toBeNull();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Agregar renglón' }));
    expect(material(2)).toBeInTheDocument();
    expect(quantity(2)).toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Quitar el renglón 2' }));
    expect(within(dialog()).queryByRole('combobox', { name: 'Material del renglón 2' })).toBeNull();
  });

  it('con todo capturado, Guardar se habilita', async () => {
    setup();
    expect(save()).toBeDisabled();
    await fillValid();
    expect(save()).toBeEnabled();
  });

  it('material repetido deshabilita Guardar con su mensaje', async () => {
    setup();
    await fillValid();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Agregar renglón' }));
    fireEvent.change(material(2), { target: { value: 'm1' } });
    fireEvent.change(quantity(2), { target: { value: '1' } });
    expect(within(dialog()).getByText('No repitas un material: suma las cantidades en un solo renglón')).toBeInTheDocument();
    expect(save()).toBeDisabled();
    fireEvent.change(material(2), { target: { value: 'm2' } });
    expect(within(dialog()).queryByText('No repitas un material: suma las cantidades en un solo renglón')).toBeNull();
    expect(save()).toBeEnabled();
  });

  it('cantidad ≤ 0 deshabilita Guardar con su mensaje', async () => {
    setup();
    await fillValid();
    for (const value of ['0', '-3']) {
      fireEvent.change(quantity(1), { target: { value } });
      expect(within(dialog()).getByText('La cantidad debe ser mayor a 0')).toBeInTheDocument();
      expect(save()).toBeDisabled();
    }
    fireEvent.change(quantity(1), { target: { value: '1' } });
    expect(within(dialog()).queryByText('La cantidad debe ser mayor a 0')).toBeNull();
  });

  it('equipo sin técnicos activos: mensaje y Guardar deshabilitado, sin llamar a la base', async () => {
    mocks.repo.listTeamMembers.mockResolvedValue([]);
    setup();
    expect(await within(dialog()).findByText('Este equipo no tiene técnicos activos')).toBeInTheDocument();
    fireEvent.change(material(1), { target: { value: 'm1' } });
    fireEvent.change(quantity(1), { target: { value: '1' } });
    expect(save()).toBeDisabled();
    fireEvent.click(save());
    expect(mocks.repo.assignMaterial).not.toHaveBeenCalled();
  });

  it('la fecha es hoy por defecto y no admite una futura', async () => {
    setup();
    await fillValid();
    const date = within(dialog()).getByLabelText('Fecha de entrega');
    expect(date).toHaveValue('2026-12-23');
    expect(date).toHaveAttribute('max', '2026-12-23');
    fireEvent.change(date, { target: { value: '2026-12-24' } });
    expect(within(dialog()).getByText('La fecha no puede ser futura')).toBeInTheDocument();
    expect(save()).toBeDisabled();
    fireEvent.change(date, { target: { value: '2026-12-20' } });
    expect(save()).toBeEnabled();
  });

  it('doble clic en Guardar: una sola llamada a assignMaterial con lo capturado', async () => {
    let finish;
    mocks.repo.assignMaterial.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { onSaved } = setup();
    await fillValid();
    fireEvent.click(save());
    fireEvent.click(save());
    expect(save()).toBeDisabled();
    expect(mocks.repo.assignMaterial).toHaveBeenCalledTimes(1);
    expect(mocks.repo.assignMaterial).toHaveBeenCalledWith({
      teamId: 't1', receivedBy: 'c2', movedOn: '2026-12-23', items: [{ materialId: 'm1', quantity: 2.5 }],
    });
    finish();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Material asignado' }));
  });

  it('error de la base: toast con el mensaje y el diálogo sigue abierto con lo capturado', async () => {
    mocks.repo.assignMaterial.mockRejectedValue(new Error('Solo Almacén entrega material a los equipos'));
    const { onSaved, onOpenChange } = setup();
    await fillValid();
    fireEvent.click(save());
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
      variant: 'destructive', description: 'Solo Almacén entrega material a los equipos',
    })));
    expect(onSaved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(dialog()).toBeInTheDocument();
    expect(await recibe()).toHaveValue('c2');
    expect(material(1)).toHaveValue('m1');
    expect(quantity(1)).toHaveValue(2.5);
    await waitFor(() => expect(save()).toBeEnabled());
  });

  it('si no carga los técnicos o el catálogo: mensaje y Reintentar', async () => {
    mocks.repo.listCatalog.mockRejectedValueOnce(new Error('permission denied'));
    setup();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Reintentar' }));
    expect(await recibe()).toBeInTheDocument();
    expect(mocks.repo.listCatalog).toHaveBeenCalledTimes(2);
  });
});
