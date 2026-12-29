import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import DamageFormDialog from './DamageFormDialog';

const mocks = vi.hoisted(() => ({ repo: { createDamages: vi.fn(), updateDamage: vi.fn(), uploadPhoto: vi.fn(), removePhoto: vi.fn() } }));
vi.mock('@/data/repositories/projectDamagesRepository', () => ({ getProjectDamagesRepository: () => mocks.repo }));

const CATALOGS = {
  turbines: [{ id: 't1', name: 'WTG 01' }, { id: 't2', name: 'WTG 02' }],
  teams: [{ id: 'tm1', name: 'Equipo 1', turbineIds: ['t1'] }, { id: 'tm2', name: 'Equipo 2', turbineIds: ['t2'] }],
  locations: [
    { id: 'l-root-le', code: 'Root-LE', zone: 'root', side: 'LE' },
    { id: 'l-tip-ww', code: 'Tip-WW', zone: 'tip', side: 'WW' },
  ],
  families: [{ code: 'ER', name: 'Erosión' }, { code: 'GR', name: 'Grietas' }],
  types: [{ id: 'ty1', name: 'Erosión leve', familyCode: 'ER' }, { id: 'ty2', name: 'Grieta longitudinal', familyCode: 'GR' }],
  aliases: [],
};

const onClose = vi.fn();
const onSaved = vi.fn();
const renderDialog = (props = {}) => render(
  <DamageFormDialog projectId="p1" catalogs={CATALOGS} onClose={onClose} onSaved={onSaved} {...props} />,
);
const pick = (label, value) => fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
const fillRequired = () => {
  pick('Aerogenerador', 't1');
  pick('Pala', 'B');
  pick('Zona', 'root');
  pick('Lado', 'LE');
  pick('Familia', 'ER');
  pick('Tipo', 'ty1');
  pick('Categoría', '3');
};
const save = () => screen.getByRole('button', { name: 'Guardar' });

const blob = { create: vi.fn(), revoke: vi.fn() };
beforeEach(() => {
  blob.create.mockReset();
  blob.revoke.mockReset();
  let n = 0;
  blob.create.mockImplementation(() => `blob:x${n++}`);
  URL.createObjectURL = blob.create;
  URL.revokeObjectURL = blob.revoke;
  Object.values(mocks.repo).forEach((f) => f.mockReset());
  onClose.mockReset();
  onSaved.mockReset();
  mocks.repo.createDamages.mockResolvedValue(['new1']);
  mocks.repo.updateDamage.mockResolvedValue();
  mocks.repo.uploadPhoto.mockResolvedValue({ id: 'f', path: 'x' });
});

describe('corrección', () => {
  const DAMAGE = {
    id: 'd9', turbineId: 't1', bladePosition: 'A', locationId: 'l-root-le', damageTypeId: 'ty1', severity: 2,
    lengthMm: null, widthMm: null, radiusStartMm: null, radiusEndMm: null, teamId: 'tm1',
  };

  it('conserva el equipo del daño si está en el catálogo', () => {
    renderDialog({ damage: DAMAGE });
    expect(screen.getByLabelText('Equipo')).toHaveValue('tm1');
  });

  it('un equipo inactivo (fuera del catálogo) arranca sin equipo', () => {
    renderDialog({ damage: { ...DAMAGE, teamId: 'inactivo' } });
    expect(screen.getByLabelText('Equipo')).toHaveValue('');
  });
});

describe('aerogeneradores del proyecto', () => {
  it('la lista solo trae los aerogeneradores del catálogo', () => {
    renderDialog();
    const opts = Array.from(screen.getByLabelText(/^Aerogenerador/).querySelectorAll('option')).map((o) => o.textContent);
    expect(opts).toEqual(['Elegir…', 'WTG 01', 'WTG 02']);
  });

  it('al corregir un daño de un aerogenerador que ya no es del proyecto lo muestra deshabilitado y no deja guardar', () => {
    renderDialog({
      damage: {
        id: 'd9', turbineId: 'fuera', turbineName: 'WTG 09', bladePosition: 'A', locationId: 'l-root-le', damageTypeId: 'ty1', severity: 2,
        lengthMm: null, widthMm: null, radiusStartMm: null, radiusEndMm: null, teamId: null,
      },
    });
    const option = screen.getByRole('option', { name: 'WTG 09 (fuera del proyecto)' });
    expect(option).toBeDisabled();
    expect(screen.getByLabelText(/^Aerogenerador/)).toHaveValue('fuera');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Aerogenerador/), { target: { value: 't2' } });
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });
});

describe('captura', () => {
  it('muestra los campos y el input de fotos acepta imágenes múltiples', () => {
    renderDialog();
    ['Aerogenerador', 'Pala', 'Zona', 'Lado', 'Familia', 'Tipo', 'Categoría', 'Equipo', 'Longitudinal \\(mm\\)', 'Transversal \\(mm\\)',
      'Radio inicial \\(mm\\)', 'Radio final \\(mm\\)', 'Fotos'].forEach((l) => expect(screen.getByLabelText(new RegExp(`^${l}`))).toBeInTheDocument());
    const photos = screen.getByLabelText('Fotos');
    expect(photos).toHaveAttribute('accept', 'image/*');
    expect(photos).toHaveAttribute('multiple');
    expect(screen.getByRole('option', { name: 'Borde de ataque (LE)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Concha WW (presión)' })).toBeInTheDocument();
  });

  it('«Guardar» está deshabilitado hasta completar los obligatorios', () => {
    renderDialog();
    expect(save()).toBeDisabled();
    fillRequired();
    expect(save()).toBeEnabled();
  });

  it('el tipo depende de la familia', () => {
    renderDialog();
    pick('Familia', 'GR');
    expect(screen.getByRole('option', { name: 'Grieta longitudinal' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Erosión leve' })).toBeNull();
  });

  it('la zona y el lado dan la ubicación; sin ubicación en catálogo no se guarda', () => {
    renderDialog();
    fillRequired();
    pick('Lado', 'TE');
    expect(save()).toBeDisabled();
  });

  it('el equipo se propone por el aerogenerador y es editable', () => {
    renderDialog();
    pick('Aerogenerador', 't2');
    expect(screen.getByLabelText('Equipo')).toHaveValue('tm2');
    pick('Equipo', '');
    pick('Aerogenerador', 't1');
    expect(screen.getByLabelText('Equipo')).toHaveValue('');
  });

  it('medidas > 0 y radio final ≥ inicial', () => {
    renderDialog();
    fillRequired();
    pick('Longitudinal \\(mm\\)', '0');
    expect(screen.getByText('Debe ser mayor que 0')).toBeInTheDocument();
    expect(save()).toBeDisabled();
    pick('Longitudinal \\(mm\\)', '120');
    pick('Radio inicial \\(mm\\)', '500');
    pick('Radio final \\(mm\\)', '400');
    expect(screen.getByText('El radio final debe ser mayor o igual al inicial')).toBeInTheDocument();
    expect(save()).toBeDisabled();
    pick('Radio final \\(mm\\)', '500');
    expect(save()).toBeEnabled();
  });

  it('guarda con el payload en camelCase, sube las fotos y cierra', async () => {
    renderDialog();
    fillRequired();
    pick('Longitudinal \\(mm\\)', '120');
    const a = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
    const b = new File(['b'], 'b.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Fotos'), { target: { files: [a, b] } });
    expect(screen.getByText('a.jpg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar foto b.jpg' }));
    expect(screen.queryByText('b.jpg')).toBeNull();
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.repo.createDamages).toHaveBeenCalledWith('p1', [{
      turbineId: 't1', bladePosition: 'B', locationId: 'l-root-le', damageTypeId: 'ty1', severity: 3,
      lengthMm: 120, widthMm: null, radiusStartMm: null, radiusEndMm: null, teamId: 'tm1',
    }]);
    expect(mocks.repo.uploadPhoto).toHaveBeenCalledTimes(1);
    expect(mocks.repo.uploadPhoto).toHaveBeenCalledWith('p1', 'new1', a, { source: 'captura' });
    expect(onSaved).toHaveBeenCalled();
  });

  it('rechaza antes de guardar lo que no es imagen y las fotos de más de 15 MB', async () => {
    renderDialog();
    fillRequired();
    const ok = new File(['a'], 'ok.jpg', { type: 'image/jpeg' });
    const heic = new File(['h'], 'sin-tipo.HEIC', { type: '' });
    const pdf = new File(['p'], 'plano.pdf', { type: 'application/pdf' });
    const big = new File(['b'], 'enorme.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 15 * 1024 * 1024 + 1 });
    fireEvent.change(screen.getByLabelText('Fotos'), { target: { files: [ok, heic, pdf, big] } });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('plano.pdf: solo imágenes de hasta 15 MB');
    expect(alert).toHaveTextContent('enorme.png: solo imágenes de hasta 15 MB');
    expect(alert).not.toHaveTextContent('ok.jpg');
    expect(screen.getByText('ok.jpg')).toBeInTheDocument();
    expect(screen.getByText('sin-tipo.HEIC')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quitar foto plano.pdf' })).toBeNull();
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.repo.uploadPhoto).toHaveBeenCalledTimes(2);
    expect(mocks.repo.uploadPhoto.mock.calls.map((c) => c[2].name)).toEqual(['ok.jpg', 'sin-tipo.HEIC']);
  });

  it('«Guardar y capturar otro» conserva aerogenerador y pala y limpia lo demás', async () => {
    renderDialog();
    fillRequired();
    pick('Longitudinal \\(mm\\)', '120');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y capturar otro' }));
    await waitFor(() => expect(mocks.repo.createDamages).toHaveBeenCalled());
    await screen.findByRole('status');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Aerogenerador/)).toHaveValue('t1');
    expect(screen.getByLabelText(/^Pala/)).toHaveValue('B');
    expect(screen.getByLabelText(/^Zona/)).toHaveValue('');
    expect(screen.getByLabelText(/^Familia/)).toHaveValue('');
    expect(screen.getByLabelText(/^Categoría/)).toHaveValue('');
    expect(screen.getByLabelText(/^Longitudinal/)).toHaveValue(null);
  });

  it('una foto que falla deja el daño guardado y avisa cuál', async () => {
    mocks.repo.uploadPhoto.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ id: 'f2', path: 'y' });
    renderDialog();
    fillRequired();
    const a = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
    const b = new File(['b'], 'b.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Fotos'), { target: { files: [a, b] } });
    fireEvent.click(save());
    expect(await screen.findByText('No se pudo subir a.jpg')).toBeInTheDocument();
    expect(screen.queryByText('No se pudo subir b.jpg')).toBeNull();
    expect(mocks.repo.createDamages).toHaveBeenCalledTimes(1);
    expect(mocks.repo.uploadPhoto).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('el error de la base sale en una alerta y el diálogo sigue abierto', async () => {
    mocks.repo.createDamages.mockRejectedValue(new Error('Ya importado'));
    renderDialog();
    fillRequired();
    fireEvent.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya importado');
    expect(onClose).not.toHaveBeenCalled();
    expect(save()).toBeEnabled();
  });
});

describe('corrección', () => {
  const DAMAGE = {
    id: 'd1', turbineId: 't2', bladePosition: 'C', locationId: 'l-tip-ww', damageTypeId: 'ty2', familyCode: 'GR', severity: 4,
    lengthMm: 200, widthMm: null, radiusStartMm: 100, radiusEndMm: 300, teamId: 'tm1',
  };

  it('abre lleno y guarda con updateDamage', async () => {
    renderDialog({ damage: DAMAGE });
    expect(screen.getByRole('heading', { name: 'Corregir daño' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Aerogenerador/)).toHaveValue('t2');
    expect(screen.getByLabelText(/^Pala/)).toHaveValue('C');
    expect(screen.getByLabelText(/^Zona/)).toHaveValue('tip');
    expect(screen.getByLabelText(/^Lado/)).toHaveValue('WW');
    expect(screen.getByLabelText(/^Familia/)).toHaveValue('GR');
    expect(screen.getByLabelText(/^Tipo/)).toHaveValue('ty2');
    expect(screen.getByLabelText(/^Categoría/)).toHaveValue('4');
    expect(screen.getByLabelText(/^Longitudinal/)).toHaveValue(200);
    expect(screen.getByLabelText('Equipo')).toHaveValue('tm1');
    expect(screen.queryByRole('button', { name: 'Guardar y capturar otro' })).toBeNull();
    pick('Categoría', '5');
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.repo.updateDamage).toHaveBeenCalledWith('d1', expect.objectContaining({ severity: 5, turbineId: 't2', locationId: 'l-tip-ww', teamId: 'tm1' }));
    expect(mocks.repo.createDamages).not.toHaveBeenCalled();
  });
});

describe('fotos con vista previa', () => {
  const jpg = (name) => new File(['x'], name, { type: 'image/jpeg' });
  const choose = (files) => fireEvent.change(screen.getByLabelText('Fotos'), { target: { files } });

  it('elegir fotos muestra miniaturas, elegir otra vez agrega y «Quitar» libera la URL', () => {
    renderDialog();
    choose([jpg('a.jpg'), jpg('b.jpg')]);
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(screen.getByAltText('Vista previa de a.jpg')).toHaveAttribute('src', 'blob:x0');
    choose([jpg('c.jpg')]);
    expect(screen.getAllByRole('img')).toHaveLength(3);
    expect(screen.getByText('3 de 10 fotos')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar foto b.jpg' }));
    expect(blob.revoke).toHaveBeenCalledWith('blob:x1');
    expect(screen.getAllByRole('img')).toHaveLength(2);
  });

  it('crea una sola URL por foto aceptada', () => {
    renderDialog();
    choose([jpg('a.jpg'), jpg('b.jpg'), new File(['p'], 'x.pdf', { type: 'application/pdf' })]);
    expect(blob.create).toHaveBeenCalledTimes(2);
  });

  it('si la vista previa no carga muestra el nombre del archivo', () => {
    renderDialog();
    choose([jpg('a.jpg')]);
    fireEvent.error(screen.getByAltText('Vista previa de a.jpg'));
    expect(screen.queryByAltText('Vista previa de a.jpg')).toBeNull();
    expect(screen.getByText('a.jpg')).toBeInTheDocument();
  });

  it('libera las vistas previas al cerrar el diálogo', () => {
    const { unmount } = renderDialog();
    choose([jpg('a.jpg'), jpg('b.jpg')]);
    unmount();
    expect(blob.revoke).toHaveBeenCalledWith('blob:x0');
    expect(blob.revoke).toHaveBeenCalledWith('blob:x1');
  });

  it('elegir 12 de golpe agrega 10 y avisa del máximo', () => {
    renderDialog();
    choose(Array.from({ length: 12 }, (_, i) => jpg(`f${i}.jpg`)));
    expect(screen.getAllByRole('img')).toHaveLength(10);
    expect(screen.getByRole('alert')).toHaveTextContent('Máximo 10 fotos por daño');
    expect(screen.getByText('10 de 10 fotos')).toBeInTheDocument();
  });

  const DAMAGE = {
    id: 'd1', turbineId: 't2', bladePosition: 'C', locationId: 'l-tip-ww', damageTypeId: 'ty2', familyCode: 'GR', severity: 4,
    lengthMm: null, widthMm: null, radiusStartMm: null, radiusEndMm: null, teamId: 'tm1',
  };
  const PHOTOS = [{ id: 'p1', url: 'https://x/1', source: 'captura' }, { id: 'p2', url: 'https://x/2', source: 'captura' }];

  it('al corregir cuenta las fotos subidas dentro del tope', () => {
    renderDialog({ damage: DAMAGE, photos: PHOTOS });
    expect(screen.getByAltText('Foto del daño 1')).toHaveAttribute('src', 'https://x/1');
    expect(screen.getByText('2 de 10 fotos')).toBeInTheDocument();
    choose(Array.from({ length: 9 }, (_, i) => jpg(`f${i}.jpg`)));
    expect(screen.getByText('10 de 10 fotos')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Máximo 10 fotos por daño');
  });

  it('quitar una foto subida confirma, llama removePhoto y la saca', async () => {
    mocks.repo.removePhoto.mockResolvedValue();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderDialog({ damage: DAMAGE, photos: PHOTOS });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar la foto 1 del daño' }));
    await waitFor(() => expect(screen.queryByAltText('Foto del daño 2')).toBeNull());
    expect(mocks.repo.removePhoto).toHaveBeenCalledWith('p1');
    expect(screen.getByText('1 de 10 fotos')).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('si no se confirma no se quita', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderDialog({ damage: DAMAGE, photos: PHOTOS });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar la foto 1 del daño' }));
    expect(mocks.repo.removePhoto).not.toHaveBeenCalled();
    expect(screen.getAllByAltText(/^Foto del daño/)).toHaveLength(2);
    confirm.mockRestore();
  });

  it('«Guardar» queda deshabilitado mientras se quita una foto', async () => {
    let resolve;
    mocks.repo.removePhoto.mockImplementation(() => new Promise((r) => { resolve = r; }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderDialog({ damage: DAMAGE, photos: PHOTOS });
    expect(save()).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar la foto 1 del daño' }));
    await waitFor(() => expect(save()).toBeDisabled());
    resolve();
    await waitFor(() => expect(save()).toBeEnabled());
    confirm.mockRestore();
  });

  it('«Quitar» de una foto subida se deshabilita mientras se guarda', async () => {
    let resolve;
    mocks.repo.updateDamage.mockImplementation(() => new Promise((r) => { resolve = r; }));
    renderDialog({ damage: DAMAGE, photos: PHOTOS });
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quitar la foto 1 del daño' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Quitar la foto 2 del daño' })).toBeDisabled();
    resolve();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('si removePhoto falla muestra el error y la foto sigue', async () => {
    mocks.repo.removePhoto.mockRejectedValue(new Error('Sin permiso'));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderDialog({ damage: DAMAGE, photos: PHOTOS });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar la foto 1 del daño' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin permiso');
    expect(screen.getAllByAltText(/^Foto del daño/)).toHaveLength(2);
    confirm.mockRestore();
  });
});
