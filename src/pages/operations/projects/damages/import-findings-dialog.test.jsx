import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@/i18n/i18n';
import ImportFindingsDialog from './ImportFindingsDialog';

const mocks = vi.hoisted(() => ({
  repo: { listInspections: vi.fn(), listFindings: vi.fn(), createDamages: vi.fn(), copyInspectionPhoto: vi.fn() },
}));
vi.mock('@/data/repositories/projectDamagesRepository', () => ({ getProjectDamagesRepository: () => mocks.repo }));

const CATALOGS = {
  parkId: 'park1',
  turbines: [{ id: 't1', name: 'WTG 01' }, { id: 't2', name: 'WTG 02' }],
  teams: [{ id: 'tm1', name: 'Equipo 1', turbineIds: ['t1'] }],
  locations: [
    { id: 'l-root-le', code: 'Root-LE', zone: 'root', side: 'LE' },
    { id: 'l-tip-le', code: 'Tip-LE', zone: 'tip', side: 'LE' },
    { id: 'l-root-ww', code: 'Root-WW', zone: 'root', side: 'WW' },
  ],
  families: [{ code: 'ER', name: 'Erosión' }, { code: 'GR', name: 'Grietas' }],
  types: [{ id: 'ty1', name: 'Erosión leve', familyCode: 'ER' }, { id: 'ty2', name: 'Grieta longitudinal', familyCode: 'GR' }],
  aliases: [],
};

const finding = (id, over = {}) => ({
  id,
  captureId: `c-${id}`,
  capturePath: `path/${id}.jpg`,
  section: 'LE',
  bladePosition: 'A',
  inspectionTurbine: { id: 'i1', name: '01', windTurbineId: null, bladeLengthM: 45 },
  severity: 2,
  attributes: { damage_type: 'Erosión leve', radius_mm: 1000, length_mm: 100 },
  alreadyImported: false,
  ...over,
});
const FINDINGS = [
  finding('f1'),
  finding('f2', { attributes: { damage_type: 'Cosa rara', radius_mm: 1000 } }),
  finding('f3', { attributes: { damage_type: 'Cosa rara', radius_mm: 1000 }, bladePosition: 'C' }),
  finding('f4', {
    inspectionTurbine: { id: 'i7', name: '07', windTurbineId: null, bladeLengthM: 45 },
    bladePosition: 'B', section: 'PS', attributes: { damage_type: 'Erosión leve' },
  }),
  finding('f5', { alreadyImported: true }),
];

const onClose = vi.fn();
const onImported = vi.fn();
const renderDialog = () => render(<ImportFindingsDialog projectId="p1" catalogs={CATALOGS} onClose={onClose} onImported={onImported} />);
const importBtn = () => screen.getByRole('button', { name: /^Importar \(/ });

beforeEach(() => {
  Object.values(mocks.repo).forEach((f) => f.mockReset());
  onClose.mockReset();
  onImported.mockReset();
  mocks.repo.listInspections.mockResolvedValue([
    { id: 'in2', name: 'Inspección nueva', date: '2026-12-01' },
    { id: 'in1', name: 'Inspección vieja', date: '2026-06-01' },
  ]);
  mocks.repo.listFindings.mockResolvedValue(FINDINGS);
  mocks.repo.createDamages.mockResolvedValue(['d1', 'd2', 'd3', 'd4']);
  mocks.repo.copyInspectionPhoto.mockResolvedValue(true);
});

describe('lista', () => {
  it('lista las inspecciones del parque con la más reciente elegida y carga sus hallazgos', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    expect(mocks.repo.listInspections).toHaveBeenCalledWith('park1');
    expect(mocks.repo.listFindings).toHaveBeenCalledWith('in2', 'p1');
    expect(screen.getByLabelText('Inspección')).toHaveValue('in2');
    expect(screen.getByRole('option', { name: 'Inspección vieja · 2026-06-01' })).toBeInTheDocument();
  });

  it('agrupa por aerogenerador y pala, con tipo, Cat y sección; oculta los ya importados', async () => {
    renderDialog();
    const g1 = (await screen.findByText('Aerogenerador 01')).closest('section');
    expect(within(g1).getByText('Pala A')).toBeInTheDocument();
    expect(within(g1).getByText('Pala C')).toBeInTheDocument();
    expect(within(g1).getAllByText('Cat 2').length).toBeGreaterThan(0);
    expect(within(g1).getAllByText('LE').length).toBeGreaterThan(0);
    expect(within(g1).getAllByText('Root-LE').length).toBeGreaterThan(0);
    expect(screen.getByText('Aerogenerador 07')).toBeInTheDocument();
    // f5 ya importado: solo f1 es «Erosión leve» con casilla en el aerogenerador 01
    expect(within(g1).getAllByRole('checkbox', { name: 'Importar hallazgo Erosión leve' })).toHaveLength(1);
    expect(screen.getByText('1 hallazgos ya importados')).toBeInTheDocument();
  });

  it('cambiar de inspección vuelve a cargar los hallazgos', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    fireEvent.change(screen.getByLabelText('Inspección'), { target: { value: 'in1' } });
    await waitFor(() => expect(mocks.repo.listFindings).toHaveBeenCalledWith('in1', 'p1'));
  });
});

describe('vacíos y errores', () => {
  it('sin inspecciones', async () => {
    mocks.repo.listInspections.mockResolvedValue([]);
    renderDialog();
    expect(await screen.findByText('Este parque no tiene inspecciones con dron. Captura los daños a mano.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Importar \(/ })).toBeNull();
  });

  it('sin hallazgos de daño', async () => {
    mocks.repo.listFindings.mockResolvedValue([]);
    renderDialog();
    expect(await screen.findByText('La inspección no tiene hallazgos de daño.')).toBeInTheDocument();
  });

  it('error al cargar', async () => {
    mocks.repo.listInspections.mockRejectedValue(new Error('boom'));
    renderDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
  });
});

describe('equivalencias faltantes', () => {
  it('«Importar (0)» está deshabilitado sin selección y un hallazgo completo lo habilita', async () => {
    renderDialog();
    const g1 = (await screen.findByText('Aerogenerador 01')).closest('section');
    expect(importBtn()).toBeDisabled();
    fireEvent.click(within(g1).getByRole('checkbox', { name: 'Importar hallazgo Erosión leve' }));
    expect(importBtn()).toBeEnabled();
    expect(importBtn()).toHaveTextContent('Importar (1)');
  });

  it('el tipo sin equivalencia se elige una vez por nombre y vale para todos sus hallazgos', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    const section = screen.getByRole('region', { name: 'Tipos sin equivalencia' });
    expect(within(section).getAllByText('Cosa rara')).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Importar hallazgo Cosa rara' })[0]);
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Importar hallazgo Cosa rara' })[1]);
    expect(importBtn()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Familia para Cosa rara'), { target: { value: 'GR' } });
    fireEvent.change(screen.getByLabelText('Tipo para Cosa rara'), { target: { value: 'ty2' } });
    expect(importBtn()).toBeEnabled();
    expect(importBtn()).toHaveTextContent('Importar (2)');
  });

  it('aerogenerador y zona faltantes se eligen en el renglón', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 07');
    const g7 = screen.getByText('Aerogenerador 07').closest('section');
    fireEvent.click(within(g7).getByRole('checkbox', { name: 'Importar hallazgo Erosión leve' }));
    expect(importBtn()).toBeDisabled();
    fireEvent.change(within(g7).getByLabelText('Aerogenerador del hallazgo Erosión leve'), { target: { value: 't2' } });
    expect(importBtn()).toBeDisabled();
    // sección PS → solo ubicaciones del lado WW
    const zone = within(g7).getByLabelText('Zona del hallazgo Erosión leve');
    expect(within(zone).queryByRole('option', { name: 'Root-LE' })).toBeNull();
    fireEvent.change(zone, { target: { value: 'l-root-ww' } });
    expect(importBtn()).toBeEnabled();
  });
});

describe('importar', () => {
  const selectAndResolve = async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar todo' }));
    fireEvent.change(screen.getByLabelText('Familia para Cosa rara'), { target: { value: 'GR' } });
    fireEvent.change(screen.getByLabelText('Tipo para Cosa rara'), { target: { value: 'ty2' } });
    const g7 = screen.getByText('Aerogenerador 07').closest('section');
    fireEvent.change(within(g7).getByLabelText('Aerogenerador del hallazgo Erosión leve'), { target: { value: 't2' } });
    fireEvent.change(within(g7).getByLabelText('Zona del hallazgo Erosión leve'), { target: { value: 'l-root-ww' } });
  };

  it('llama createDamages una vez con source_finding_id y equipo propuesto, y copia las fotos en orden', async () => {
    await selectAndResolve();
    expect(importBtn()).toHaveTextContent('Importar (4)');
    fireEvent.click(importBtn());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.repo.createDamages).toHaveBeenCalledTimes(1);
    const [projectId, items] = mocks.repo.createDamages.mock.calls[0];
    expect(projectId).toBe('p1');
    expect(items.map((i) => i.sourceFindingId)).toEqual(['f1', 'f2', 'f3', 'f4']);
    expect(items[0]).toMatchObject({ turbineId: 't1', bladePosition: 'A', damageTypeId: 'ty1', locationId: 'l-root-le', teamId: 'tm1' });
    expect(items[1]).toMatchObject({ damageTypeId: 'ty2' });
    expect(items[3]).toMatchObject({ turbineId: 't2', locationId: 'l-root-ww', damageTypeId: 'ty1', teamId: null });
    expect(mocks.repo.copyInspectionPhoto.mock.calls.map((c) => c.slice(0, 2))).toEqual([['p1', 'd1'], ['p1', 'd2'], ['p1', 'd3'], ['p1', 'd4']]);
    expect(mocks.repo.copyInspectionPhoto).toHaveBeenCalledWith('p1', 'd1', 'path/f1.jpg', 'c-f1');
    expect(onImported).toHaveBeenCalled();
  });

  it('si alguna foto no se copia avisa y se cierra con «Cerrar»', async () => {
    mocks.repo.copyInspectionPhoto.mockResolvedValueOnce(true).mockResolvedValue(false);
    await selectAndResolve();
    fireEvent.click(importBtn());
    expect(await screen.findByText('3 daños importados sin foto de la inspección')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onImported).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('un error de la base se muestra y no copia nada', async () => {
    mocks.repo.createDamages.mockRejectedValue(new Error('Ya importado'));
    await selectAndResolve();
    fireEvent.click(importBtn());
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya importado');
    expect(mocks.repo.copyInspectionPhoto).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(onImported).not.toHaveBeenCalled();
    expect(importBtn()).toBeEnabled();
  });
});
