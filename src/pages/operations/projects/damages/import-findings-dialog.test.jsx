import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@/i18n/i18n';
import ImportFindingsDialog from './ImportFindingsDialog';

const mocks = vi.hoisted(() => ({
  repo: { listInspections: vi.fn(), listFindings: vi.fn(), signCapturePaths: vi.fn(), createDamages: vi.fn(), copyInspectionPhoto: vi.fn() },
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
const L1 = 'Erosión leve · 01 pala A · LE · Cat 2';
const L2 = 'Cosa rara · 01 pala A · LE · Cat 2';
const L3 = 'Cosa rara · 01 pala C · LE · Cat 2';
const L4 = 'Erosión leve · 07 pala B · PS · Cat 2';
const importBtn = () => screen.getByRole('button', { name: /^Importar \(/ });

beforeEach(() => {
  Object.values(mocks.repo).forEach((f) => f.mockReset());
  onClose.mockReset();
  onImported.mockReset();
  mocks.repo.listInspections.mockResolvedValue([
    { id: 'in2', name: 'Inspección nueva', date: '2026-12-01T00:00:00+00:00' },
    { id: 'in1', name: 'Inspección vieja', date: '2026-04-13T00:00:00+00:00' },
  ]);
  mocks.repo.listFindings.mockResolvedValue(FINDINGS);
  mocks.repo.createDamages.mockResolvedValue(['d1', 'd2', 'd3', 'd4']);
  mocks.repo.copyInspectionPhoto.mockResolvedValue(true);
  mocks.repo.signCapturePaths.mockResolvedValue({});
});

describe('lista', () => {
  it('lista las inspecciones del parque con la más reciente elegida y carga sus hallazgos', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    expect(mocks.repo.listInspections).toHaveBeenCalledWith('park1');
    expect(mocks.repo.listFindings).toHaveBeenCalledWith('in2', 'p1');
    expect(screen.getByLabelText('Inspección')).toHaveValue('in2');
    // start_date es timestamptz: se muestra el día con año («13 abr 2026»), sin la hora
    expect(screen.getByRole('option', { name: 'Inspección vieja · 13 abr 2026' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Inspección nueva · 1 dic 2026' })).toBeInTheDocument();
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
    expect(within(g1).getByRole('checkbox', { name: `Importar hallazgo ${L1}` })).toBeInTheDocument();
    expect(screen.queryAllByRole('checkbox', { name: /^Importar hallazgo Erosión leve · 01 pala A/ })).toHaveLength(1);
    expect(screen.getByText('1 hallazgos ya importados')).toBeInTheDocument();
  });

  it('cambiar de inspección vuelve a cargar los hallazgos', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    fireEvent.change(screen.getByLabelText('Inspección'), { target: { value: 'in1' } });
    await waitFor(() => expect(mocks.repo.listFindings).toHaveBeenCalledWith('in1', 'p1'));
  });

  it('cambiar de inspección limpia la selección', async () => {
    renderDialog();
    const g1 = (await screen.findByText('Aerogenerador 01')).closest('section');
    fireEvent.click(within(g1).getByRole('checkbox', { name: `Importar hallazgo ${L1}` }));
    expect(importBtn()).toHaveTextContent('Importar (1)');
    fireEvent.change(screen.getByLabelText('Inspección'), { target: { value: 'in1' } });
    await waitFor(() => expect(importBtn()).toHaveTextContent('Importar (0)'));
    expect(importBtn()).toBeDisabled();
  });

  it('muestra la miniatura solo cuando hay URL', async () => {
    mocks.repo.signCapturePaths.mockResolvedValue({ 'path/f1.jpg': 'https://s/f1.jpg' });
    renderDialog();
    const img = await screen.findByAltText('Captura del hallazgo');
    expect(img).toHaveAttribute('src', 'https://s/f1.jpg');
    expect(screen.getAllByAltText('Captura del hallazgo')).toHaveLength(1);
    expect(mocks.repo.signCapturePaths).toHaveBeenCalledTimes(1);
    expect(mocks.repo.signCapturePaths.mock.calls[0][0]).toEqual(['path/f1.jpg', 'path/f2.jpg', 'path/f3.jpg', 'path/f4.jpg']);
  });

  it('sin URLs no hay imágenes ni errores', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    expect(screen.queryByAltText('Captura del hallazgo')).toBeNull();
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

  it('error al cargar hallazgos: alerta con Reintentar y la inspección sigue elegible', async () => {
    mocks.repo.listFindings.mockRejectedValueOnce(new Error('fallo hallazgos'));
    renderDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent('fallo hallazgos');
    expect(screen.getByLabelText('Inspección')).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Aerogenerador 01')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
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
    fireEvent.click(within(g1).getByRole('checkbox', { name: `Importar hallazgo ${L1}` }));
    expect(importBtn()).toBeEnabled();
    expect(importBtn()).toHaveTextContent('Importar (1)');
  });

  it('el tipo sin equivalencia se elige una vez por nombre y vale para todos sus hallazgos', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    // sin selección no hay tipos que elegir
    expect(screen.queryByRole('region', { name: 'Tipos sin equivalencia' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${L2}` }));
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${L3}` }));
    const section = screen.getByRole('region', { name: 'Tipos sin equivalencia' });
    expect(within(section).getAllByText('Cosa rara')).toHaveLength(1);
    expect(importBtn()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Familia para Cosa rara'), { target: { value: 'GR' } });
    fireEvent.change(screen.getByLabelText('Tipo para Cosa rara'), { target: { value: 'ty2' } });
    expect(importBtn()).toBeEnabled();
    expect(importBtn()).toHaveTextContent('Importar (2)');
  });

  it('el tipo elegido llega a todos los hallazgos de ese nombre', async () => {
    mocks.repo.createDamages.mockResolvedValue(['d2', 'd3']);
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${L2}` }));
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${L3}` }));
    fireEvent.change(screen.getByLabelText('Familia para Cosa rara'), { target: { value: 'GR' } });
    fireEvent.change(screen.getByLabelText('Tipo para Cosa rara'), { target: { value: 'ty2' } });
    fireEvent.click(importBtn());
    await waitFor(() => expect(mocks.repo.createDamages).toHaveBeenCalled());
    const items = mocks.repo.createDamages.mock.calls[0][1];
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ sourceFindingId: 'f2', damageTypeId: 'ty2' });
    expect(items[1]).toMatchObject({ sourceFindingId: 'f3', damageTypeId: 'ty2' });
  });

  it('al elegir un aerogenerador con equipo se propone ese equipo', async () => {
    mocks.repo.createDamages.mockResolvedValue(['d4']);
    renderDialog();
    await screen.findByText('Aerogenerador 07');
    const g7 = screen.getByText('Aerogenerador 07').closest('section');
    fireEvent.click(within(g7).getByRole('checkbox', { name: `Importar hallazgo ${L4}` }));
    fireEvent.change(within(g7).getByLabelText(`Aerogenerador del hallazgo ${L4}`), { target: { value: 't1' } });
    fireEvent.change(within(g7).getByLabelText(`Zona del hallazgo ${L4}`), { target: { value: 'l-root-ww' } });
    fireEvent.click(importBtn());
    await waitFor(() => expect(mocks.repo.createDamages).toHaveBeenCalled());
    expect(mocks.repo.createDamages.mock.calls[0][1][0]).toMatchObject({ turbineId: 't1', teamId: 'tm1' });
  });

  it('una pala inválida se elige en el renglón y bloquea «Importar» hasta entonces', async () => {
    mocks.repo.listFindings.mockResolvedValue([finding('f6', { bladePosition: null })]);
    mocks.repo.createDamages.mockResolvedValue(['d6']);
    renderDialog();
    const label = 'Erosión leve · 01 pala — · LE · Cat 2';
    await screen.findByText('Aerogenerador 01');
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${label}` }));
    expect(importBtn()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(`Pala del hallazgo ${label}`), { target: { value: 'C' } });
    expect(importBtn()).toBeEnabled();
    fireEvent.click(importBtn());
    await waitFor(() => expect(mocks.repo.createDamages).toHaveBeenCalled());
    expect(mocks.repo.createDamages.mock.calls[0][1][0]).toMatchObject({ bladePosition: 'C' });
  });

  it('«Tipos sin equivalencia» lista solo los de la selección y conserva lo elegido al volver a marcar', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 01');
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${L1}` }));
    expect(screen.queryByRole('region', { name: 'Tipos sin equivalencia' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${L2}` }));
    fireEvent.change(screen.getByLabelText('Familia para Cosa rara'), { target: { value: 'GR' } });
    fireEvent.change(screen.getByLabelText('Tipo para Cosa rara'), { target: { value: 'ty2' } });
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${L2}` }));
    expect(screen.queryByRole('region', { name: 'Tipos sin equivalencia' })).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${L3}` }));
    expect(screen.getByLabelText('Tipo para Cosa rara')).toHaveValue('ty2');
    expect(importBtn()).toBeEnabled();
  });

  it('la zona elegida aparece en el renglón (ids numéricos del catálogo)', async () => {
    const catalogs = { ...CATALOGS, locations: [{ id: 7, code: 'Root-WW', zone: 'root', side: 'WW' }, { id: 8, code: 'Tip-WW', zone: 'tip', side: 'WW' }] };
    mocks.repo.createDamages.mockResolvedValue(['d4']);
    mocks.repo.listFindings.mockResolvedValue([FINDINGS[3]]);
    render(<ImportFindingsDialog projectId="p1" catalogs={catalogs} onClose={onClose} onImported={onImported} />);
    const g7 = (await screen.findByText('Aerogenerador 07')).closest('section');
    fireEvent.click(within(g7).getByRole('checkbox', { name: `Importar hallazgo ${L4}` }));
    expect(within(g7).queryByText('Tip-WW', { selector: 'span' })).toBeNull();
    fireEvent.change(within(g7).getByLabelText(`Zona del hallazgo ${L4}`), { target: { value: '8' } });
    expect(within(g7).getByText('Tip-WW', { selector: 'span' })).toBeInTheDocument();
    fireEvent.change(within(g7).getByLabelText(`Aerogenerador del hallazgo ${L4}`), { target: { value: 't1' } });
    fireEvent.click(importBtn());
    await waitFor(() => expect(mocks.repo.createDamages).toHaveBeenCalled());
    expect(mocks.repo.createDamages.mock.calls[0][1][0]).toMatchObject({ locationId: 8 });
  });

  it('una categoría fuera de 1–5 se elige en el renglón y bloquea «Importar» hasta entonces', async () => {
    mocks.repo.listFindings.mockResolvedValue([finding('f7', { severity: 7 })]);
    mocks.repo.createDamages.mockResolvedValue(['d7']);
    renderDialog();
    const label = 'Erosión leve · 01 pala A · LE · Cat 7';
    await screen.findByText('Aerogenerador 01');
    fireEvent.click(screen.getByRole('checkbox', { name: `Importar hallazgo ${label}` }));
    expect(importBtn()).toBeDisabled();
    const select = screen.getByLabelText(`Categoría del hallazgo ${label}`);
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Categoría…', 'Cat 1', 'Cat 2', 'Cat 3', 'Cat 4', 'Cat 5']);
    fireEvent.change(select, { target: { value: '4' } });
    expect(importBtn()).toBeEnabled();
    fireEvent.click(importBtn());
    await waitFor(() => expect(mocks.repo.createDamages).toHaveBeenCalled());
    expect(mocks.repo.createDamages.mock.calls[0][1][0]).toMatchObject({ severity: 4 });
  });

  it('aerogenerador y zona faltantes se eligen en el renglón', async () => {
    renderDialog();
    await screen.findByText('Aerogenerador 07');
    const g7 = screen.getByText('Aerogenerador 07').closest('section');
    fireEvent.click(within(g7).getByRole('checkbox', { name: `Importar hallazgo ${L4}` }));
    expect(importBtn()).toBeDisabled();
    fireEvent.change(within(g7).getByLabelText(`Aerogenerador del hallazgo ${L4}`), { target: { value: 't2' } });
    expect(importBtn()).toBeDisabled();
    // sección PS → solo ubicaciones del lado WW
    const zone = within(g7).getByLabelText(`Zona del hallazgo ${L4}`);
    expect(within(zone).queryByRole('option', { name: 'Root-LE' })).toBeNull();
    fireEvent.change(zone, { target: { value: 'l-root-ww' } });
    expect(importBtn()).toBeEnabled();
  });
});

describe('aerogeneradores del proyecto', () => {
  it('un hallazgo de un aerogenerador fuera del proyecto pide elegir uno del proyecto y no se importa hasta entonces', async () => {
    const OUT = finding('f9', { inspectionTurbine: { id: 'i9', name: '09', windTurbineId: 'fuera', bladeLengthM: 45 } });
    mocks.repo.listFindings.mockResolvedValue([OUT]);
    renderDialog();
    const label = 'Erosión leve · 09 pala A · LE · Cat 2';
    fireEvent.click(await screen.findByRole('checkbox', { name: `Importar hallazgo ${label}` }));
    expect(importBtn()).toBeDisabled();
    const select = screen.getByLabelText(`Aerogenerador del hallazgo ${label}`);
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Aerogenerador…', 'WTG 01', 'WTG 02']);
    fireEvent.change(select, { target: { value: 't2' } });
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
    fireEvent.change(within(g7).getByLabelText(`Aerogenerador del hallazgo ${L4}`), { target: { value: 't2' } });
    fireEvent.change(within(g7).getByLabelText(`Zona del hallazgo ${L4}`), { target: { value: 'l-root-ww' } });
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
    expect(items[2]).toMatchObject({ sourceFindingId: 'f3', bladePosition: 'C', damageTypeId: 'ty2' });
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

  it('tras «Ya importado» recarga los hallazgos y quita de la selección los ya importados', async () => {
    mocks.repo.createDamages.mockRejectedValue(new Error('Ya importado'));
    await selectAndResolve();
    mocks.repo.listFindings.mockResolvedValue(FINDINGS.map((f) => (f.id === 'f1' ? { ...f, alreadyImported: true } : f)));
    fireEvent.click(importBtn());
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya importado');
    await waitFor(() => expect(screen.getByText('2 hallazgos ya importados')).toBeInTheDocument());
    expect(importBtn()).toHaveTextContent('Importar (3)');
  });

  it('tras importar con fotos fallidas solo queda el resumen y «Cerrar»', async () => {
    mocks.repo.copyInspectionPhoto.mockResolvedValue(false);
    await selectAndResolve();
    fireEvent.click(importBtn());
    expect(await screen.findByText('4 daños importados sin foto de la inspección')).toBeInTheDocument();
    expect(screen.queryByText('Aerogenerador 01')).toBeNull();
    expect(screen.queryByLabelText('Inspección')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Importar \(/ })).toBeNull();
  });
});
