import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import ProjectDamagesTab from './ProjectDamagesTab';

const mocks = vi.hoisted(() => ({
  repo: { getPermissions: vi.fn(), listDamages: vi.fn(), getCatalogs: vi.fn(), listPhotos: vi.fn(), assignTeam: vi.fn(), archiveDamage: vi.fn() },
}));
vi.mock('@/data/repositories/projectDamagesRepository', () => ({ getProjectDamagesRepository: () => mocks.repo }));

const damage = (over = {}) => ({
  id: 'd1', repairNumber: 1, turbineId: 't1', turbineName: 'WTG 01', bladePosition: 'A', locationId: 'l1', locationCode: 'Root-LE',
  damageTypeId: 'ty1', damageTypeName: 'Erosión', familyCode: 'ER', severity: 3, lengthMm: 120, widthMm: 40, radiusStartMm: null, radiusEndMm: null,
  teamId: 'tm1', teamName: 'Equipo 1', status: 'pendiente', hasFieldWork: false, photoCount: 0, sourceFindingId: null, createdAt: '2026-12-01', ...over,
});
const DAMAGES = [
  damage(),
  damage({ id: 'd2', repairNumber: 2, turbineId: 't2', turbineName: 'WTG 02', teamId: null, teamName: null, photoCount: 2 }),
  damage({ id: 'd3', repairNumber: 3, teamId: 'tm2', teamName: 'Equipo 2', hasFieldWork: true, status: 'finalizado' }),
];
const TEAMS = [{ id: 'tm1', name: 'Equipo 1', turbineIds: [] }, { id: 'tm2', name: 'Equipo 2', turbineIds: [] }];

const renderTab = (props = {}) => render(<ProjectDamagesTab project={{ id: 'p1' }} {...props} />);

beforeEach(() => {
  Object.values(mocks.repo).forEach((f) => f.mockReset());
  mocks.repo.getPermissions.mockResolvedValue({ canManage: true });
  mocks.repo.listDamages.mockResolvedValue(DAMAGES);
  mocks.repo.getCatalogs.mockResolvedValue({ teams: TEAMS, turbines: [], locations: [], families: [], types: [], aliases: [] });
  mocks.repo.listPhotos.mockResolvedValue({ d2: [{ id: 'f1', url: 'http://x/1.jpg', source: 'captura' }, { id: 'f2', url: 'http://x/2.jpg', source: 'captura' }] });
  mocks.repo.assignTeam.mockResolvedValue(1);
  mocks.repo.archiveDamage.mockResolvedValue();
});
afterEach(() => vi.restoreAllMocks());

describe('lista', () => {
  it('muestra número, aerogenerador, pala, ubicación, tipo, categoría, medidas, miniatura y equipo', async () => {
    renderTab();
    const row = (await screen.findByRole('rowheader', { name: 'A-2' })).closest('tr');
    expect(within(row).getByText('WTG 02')).toBeInTheDocument();
    expect(within(row).getByText('Root-LE')).toBeInTheDocument();
    expect(within(row).getByText('Erosión')).toBeInTheDocument();
    expect(within(row).getByText('Cat 3')).toBeInTheDocument();
    expect(within(row).getByText('120 × 40 mm')).toBeInTheDocument();
    expect(within(row).getByAltText('Foto del daño A-2')).toHaveAttribute('src', 'http://x/1.jpg');
    expect(within(row).getByText('2 fotos')).toBeInTheDocument();
    expect(screen.getByText('3 daños')).toBeInTheDocument();
  });

  it('«Importar de la inspección» abre el diálogo solo con permiso de gestión', async () => {
    mocks.repo.listInspections = vi.fn().mockResolvedValue([]);
    const { unmount } = renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Importar de la inspección' }));
    expect(await screen.findByText('Este parque no tiene inspecciones con dron. Captura los daños a mano.')).toBeInTheDocument();
    unmount();
    mocks.repo.getPermissions.mockResolvedValue({ canManage: false });
    renderTab();
    await screen.findByText('3 daños');
    expect(screen.queryByRole('button', { name: 'Importar de la inspección' })).toBeNull();
  });

  it('readOnly oculta toda escritura aunque canManage sea true', async () => {
    renderTab({ readOnly: true });
    await screen.findByText('3 daños');
    expect(screen.queryByRole('button', { name: 'Capturar daño' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Importar de la inspección' })).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Corregir|Quitar/ })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /Asignar|Equipo para/ })).toBeNull();
    expect(screen.getByText('Los daños se capturan en el paso 5 del asistente (Editar).')).toBeInTheDocument();
  });

  it('sin readOnly (asistente) conserva captura y selección', async () => {
    renderTab();
    expect(await screen.findByRole('button', { name: 'Capturar daño' })).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
  });

  it('avisa en los daños sin equipo', async () => {
    renderTab();
    await screen.findByText('3 daños');
    expect(screen.getAllByText('Sin equipo: no se puede armar su informe')).toHaveLength(1);
  });

  it('onCountChange recibe el total de daños tras cada carga (sin filtros)', async () => {
    const onCountChange = vi.fn();
    renderTab({ onCountChange });
    await screen.findByText('3 daños');
    expect(onCountChange).toHaveBeenLastCalledWith(3);
    fireEvent.change(screen.getByLabelText('Filtrar por equipo'), { target: { value: '__none__' } });
    expect(screen.getByText('1 daños')).toBeInTheDocument();
    expect(onCountChange).toHaveBeenLastCalledWith(3);
  });

  it('vacío: «Sin daños en este proyecto»', async () => {
    mocks.repo.listDamages.mockResolvedValue([]);
    renderTab();
    expect(await screen.findByText('Sin daños en este proyecto')).toBeInTheDocument();
  });

  it('error de carga con Reintentar', async () => {
    mocks.repo.listDamages.mockRejectedValueOnce(new Error('permission denied'));
    renderTab();
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('3 daños')).toBeInTheDocument();
  });
});

describe('filtros', () => {
  it('por equipo, por «Sin equipo» y por aerogenerador', async () => {
    renderTab();
    await screen.findByText('3 daños');
    fireEvent.change(screen.getByLabelText('Filtrar por equipo'), { target: { value: 'tm1' } });
    expect(screen.getByText('1 daños')).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'A-1' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filtrar por equipo'), { target: { value: '__none__' } });
    expect(screen.getByRole('rowheader', { name: 'A-2' })).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: 'A-1' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Filtrar por equipo'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Filtrar por aerogenerador'), { target: { value: 't2' } });
    expect(screen.getByText('1 daños')).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'A-2' })).toBeInTheDocument();
  });
});

describe('equipo y quitar (canManage)', () => {
  it('el menú del renglón asigna el equipo y recarga', async () => {
    renderTab();
    await screen.findByText('3 daños');
    fireEvent.change(screen.getByLabelText('Asignar equipo a A-2'), { target: { value: 'tm2' } });
    await waitFor(() => expect(mocks.repo.assignTeam).toHaveBeenCalledWith(['d2'], 'tm2'));
    await waitFor(() => expect(mocks.repo.listDamages).toHaveBeenCalledTimes(2));
  });

  it('un equipo ya inactivo sale como opción deshabilitada elegida, igual que la etiqueta', async () => {
    mocks.repo.listDamages.mockResolvedValue([damage({ teamId: 'tm9', teamName: 'Equipo viejo' })]);
    renderTab();
    await screen.findByText('1 daños');
    const select = screen.getByLabelText('Asignar equipo a A-1');
    expect(select).toHaveValue('tm9');
    const option = within(select).getByRole('option', { name: 'Equipo viejo' });
    expect(option).toBeDisabled();
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Sin equipo', 'Equipo viejo', 'Equipo 1', 'Equipo 2']);
  });

  it('sin canRead la pestaña muestra un error, no «Sin daños en este proyecto»', async () => {
    mocks.repo.getPermissions.mockResolvedValue({ canManage: false, canRead: false });
    mocks.repo.listDamages.mockResolvedValue([]);
    renderTab();
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes acceso a los daños de este proyecto.');
    expect(screen.queryByText('Sin daños en este proyecto')).toBeNull();
  });

  it('«Sin equipo» en el menú desasigna (null)', async () => {
    renderTab();
    await screen.findByText('3 daños');
    fireEvent.change(screen.getByLabelText('Asignar equipo a A-1'), { target: { value: '' } });
    await waitFor(() => expect(mocks.repo.assignTeam).toHaveBeenCalledWith(['d1'], null));
  });

  it('en lote: casillas + «Seleccionar todo» omite los finalizados', async () => {
    renderTab();
    await screen.findByText('3 daños');
    expect(screen.getByLabelText('Seleccionar A-3')).toBeDisabled();
    expect(screen.getByLabelText('Seleccionar A-3')).toHaveAttribute('title', 'Finalizado');
    expect(screen.getByLabelText('Asignar equipo a A-3')).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Seleccionar todo'));
    expect(screen.getByText('2 seleccionados')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Equipo para la selección'), { target: { value: 'tm2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Asignar equipo' }));
    await waitFor(() => expect(mocks.repo.assignTeam).toHaveBeenCalledWith(['d1', 'd2'], 'tm2'));
  });

  it('«Quitar» con trabajo de campo está deshabilitado con título', async () => {
    renderTab();
    await screen.findByText('3 daños');
    const btn = screen.getByRole('button', { name: 'Quitar A-3' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('title', 'Ya tiene trabajo de campo');
  });

  it('«Quitar» pide confirmación y archiva; si se cancela no hace nada', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderTab();
    await screen.findByText('3 daños');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar A-1' }));
    expect(mocks.repo.archiveDamage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar A-1' }));
    await waitFor(() => expect(mocks.repo.archiveDamage).toHaveBeenCalledWith('d1'));
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('el error de la base al quitar sale en una alerta', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mocks.repo.archiveDamage.mockRejectedValue(new Error('El daño ya tiene trabajo de campo'));
    renderTab();
    await screen.findByText('3 daños');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar A-1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El daño ya tiene trabajo de campo');
  });

  it('muestra el área toolbar solo con canManage', async () => {
    const { unmount } = renderTab({ toolbar: <button type="button">Extra</button> });
    expect(await screen.findByRole('button', { name: 'Extra' })).toBeInTheDocument();
    unmount();
    mocks.repo.getPermissions.mockResolvedValue({ canManage: false });
    renderTab({ toolbar: <button type="button">Extra</button> });
    await screen.findByText('3 daños');
    expect(screen.queryByRole('button', { name: 'Extra' })).toBeNull();
  });
});

describe('minors de la revisión', () => {
  it('al cambiar un filtro se limpia la selección', async () => {
    renderTab();
    await screen.findByText('3 daños');
    fireEvent.click(screen.getByLabelText('Seleccionar A-1'));
    expect(screen.getByText('1 seleccionados')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filtrar por equipo'), { target: { value: 'tm1' } });
    expect(screen.queryByText('1 seleccionados')).toBeNull();
  });

  it('sin renglones por los filtros: «Ningún daño coincide con los filtros»', async () => {
    renderTab();
    await screen.findByText('3 daños');
    fireEvent.change(screen.getByLabelText('Filtrar por equipo'), { target: { value: 'tm2' } });
    fireEvent.change(screen.getByLabelText('Filtrar por aerogenerador'), { target: { value: 't2' } });
    expect(screen.getByText('Ningún daño coincide con los filtros')).toBeInTheDocument();
    expect(screen.queryByText('Sin daños en este proyecto')).toBeNull();
  });
});

describe('capturar y corregir', () => {
  it('«Capturar daño» abre el diálogo; «Corregir» no se ofrece con trabajo de campo ni finalizado', async () => {
    renderTab();
    await screen.findByText('3 daños');
    expect(screen.getByRole('button', { name: 'Corregir A-1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Corregir A-3' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Capturar daño' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('«Corregir» pasa las fotos ya subidas del daño al diálogo', async () => {
    renderTab();
    await screen.findByText('3 daños');
    fireEvent.click(screen.getByRole('button', { name: 'Corregir A-2' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByAltText('Foto del daño 2')).toHaveAttribute('src', 'http://x/2.jpg');
    expect(within(dialog).getByText('2 de 10 fotos')).toBeInTheDocument();
  });

  it('sin canManage no hay «Capturar daño» ni «Corregir»', async () => {
    mocks.repo.getPermissions.mockResolvedValue({ canManage: false });
    renderTab();
    await screen.findByText('3 daños');
    expect(screen.queryByRole('button', { name: 'Capturar daño' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Corregir/ })).toBeNull();
  });
});

describe('solo lectura', () => {
  it('sin canManage no hay casillas, menús ni botones', async () => {
    mocks.repo.getPermissions.mockResolvedValue({ canManage: false });
    renderTab();
    await screen.findByText('3 daños');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Quitar/ })).toBeNull();
    expect(screen.queryByLabelText(/Asignar equipo a/)).toBeNull();
  });
});
