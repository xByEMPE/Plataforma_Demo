import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@/i18n/i18n';
import RepairReportEditor from './RepairReportEditor';

const mocks = vi.hoisted(() => ({ repo: {}, toast: vi.fn(), download: vi.fn() }));
vi.mock('@/data/repositories/repairReportRepository', () => ({ getRepairReportRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: (...a) => mocks.toast(...a) }));
vi.mock('./pdf/drawRepairReportPdf', () => ({ downloadRepairReportPdf: (...a) => mocks.download(...a) }));

const content = () => ({
  format_version: 1,
  processes: [
    {
      process_id: 1, code: 'EPDR', name: 'Evaluación previa', sort_order: 1, date: '2026-12-18',
      values: [
        { key: 'numero_capas', unit: 'capas', value: 3 },
        { key: 'descripcion_capas', unit: null, value: 'TX-BX' },
      ],
      materials: [{ material_id: 'm1', name: 'Resina epóxica', quantity: 3.5, unit: 'kg', lot: 'L-1' }],
      photos: [
        { photo_id: 'p1', photo_type_id: 7, type_name: 'Estado inicial', type_sort: 7, storage_path: 'd/1/p1.jpg', excluded: false },
        { photo_id: 'p2', photo_type_id: 9, type_name: 'Estado final', type_sort: 9, storage_path: 'd/1/p2.jpg' },
      ],
    },
  ],
  consumables: [
    { material_id: 'm1', name: 'Resina epóxica', serial: null, lot: 'L-1', expiry: null, quantity: 4, unit: 'kg' },
    { material_id: 'm2', name: 'Fibra de vidrio', serial: null, lot: null, expiry: null, quantity: 10, unit: 'm' },
  ],
  tool_ids: [2],
});

const reportData = (over = {}) => ({
  report: { id: 'r1', projectId: 'p', damageId: 'd1', reportType: 'reparacion', folio: 'PE-1/A-61' },
  draft: { holder: 'tecnico', content: content(), returnReason: null, updatedAt: '2026-12-24T10:00:00Z' },
  versions: [],
  observations: [],
  ...over,
});

const TOOLS = [
  { id: 1, category: 'Vacío', name: 'Bomba de vacío' },
  { id: 2, category: 'Vacío', name: 'Manguera' },
  { id: 3, category: 'Medición', name: 'Flexómetro' },
];

const setup = async (data = reportData(), props = {}) => {
  mocks.repo.getReport = vi.fn().mockResolvedValue(data);
  const onSent = vi.fn();
  render(<RepairReportEditor reportId="r1" role="tecnico" onSent={onSent} {...props} />);
  await screen.findByRole('heading', { name: 'Evaluación previa' });
  return { onSent };
};

const savedContent = () => mocks.repo.saveDraft.mock.calls.at(-1)[1];

beforeEach(() => {
  mocks.toast.mockReset();
  mocks.download.mockReset().mockResolvedValue(undefined);
  mocks.repo.listTools = vi.fn().mockResolvedValue(TOOLS);
  mocks.repo.saveDraft = vi.fn().mockResolvedValue(undefined);
  mocks.repo.submit = vi.fn().mockResolvedValue(2);
  mocks.repo.preview = vi.fn().mockResolvedValue({ report: { code: 'A-61' } });
  mocks.repo.photoUrl = vi.fn().mockImplementation(async (p) => (p.includes('p1') ? 'https://x/p1.jpg' : null));
});

describe('RepairReportEditor', () => {
  it('muestra procesos con valores editables, materiales por paso y fotos con miniatura o recuadro neutro', async () => {
    await setup();
    const card = screen.getByRole('article', { name: 'Evaluación previa' });
    expect(within(card).getByLabelText('Número de capas')).toHaveValue('3');
    expect(within(card).getByLabelText('Secuencia de capas')).toHaveValue('TX-BX');
    expect(within(card).getByText(/Resina epóxica · 3\.5 kg · L-1/)).toBeInTheDocument();
    await waitFor(() => expect(card.querySelectorAll('img')).toHaveLength(1));
    expect(within(card).getAllByRole('button', { name: 'Quitar del informe' })).toHaveLength(2);
  });

  it('valida el tipo de un valor numérico y bloquea Guardar mientras haya error', async () => {
    await setup();
    const card = screen.getByRole('article', { name: 'Evaluación previa' });
    fireEvent.change(within(card).getByLabelText('Número de capas'), { target: { value: 'abc' } });
    expect(within(card).getByText('El valor debe ser numérico.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(mocks.repo.saveDraft).not.toHaveBeenCalled();
    fireEvent.change(within(card).getByLabelText('Número de capas'), { target: { value: '4,5' } });
    expect(within(card).queryByText('El valor debe ser numérico.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.saveDraft).toHaveBeenCalledTimes(1));
    expect(savedContent().processes[0].values[0]).toEqual({ key: 'numero_capas', unit: 'capas', value: 4.5 });
  });

  it('Guardar envía el mismo contenido con las ediciones (solo campos permitidos) y avisa', async () => {
    await setup();
    const card = screen.getByRole('article', { name: 'Evaluación previa' });
    fireEvent.change(within(card).getByLabelText('Secuencia de capas'), { target: { value: 'TX-BX-BX' } });
    fireEvent.change(within(card).getByLabelText('Fecha del proceso'), { target: { value: '2026-12-19' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.saveDraft).toHaveBeenCalledWith('r1', expect.any(Object)));
    const saved = savedContent();
    expect(saved.format_version).toBe(1);
    expect(saved.processes[0].values[1].value).toBe('TX-BX-BX');
    expect(saved.processes[0].date).toBe('2026-12-19');
    expect(saved.processes[0].materials).toEqual(content().processes[0].materials);
    expect(saved.tool_ids).toEqual([2]);
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Borrador guardado' })));
  });

  it('consumibles: cantidad mayor que cero y quitar renglón', async () => {
    await setup();
    const list = screen.getByRole('list', { name: 'Consumibles' });
    fireEvent.change(within(list).getByLabelText('Cantidad de Resina epóxica'), { target: { value: '0' } });
    expect(within(list).getByText('La cantidad debe ser mayor que cero.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(mocks.repo.saveDraft).not.toHaveBeenCalled();
    fireEvent.change(within(list).getByLabelText('Cantidad de Resina epóxica'), { target: { value: '5,5' } });
    fireEvent.click(within(list).getByRole('button', { name: 'Quitar Fibra de vidrio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.saveDraft).toHaveBeenCalled());
    expect(savedContent().consumables).toEqual([{ ...content().consumables[0], quantity: 5.5 }]);
  });

  it('«Quitar del informe» marca la foto como excluida y se puede volver a incluir', async () => {
    await setup();
    const card = screen.getByRole('article', { name: 'Evaluación previa' });
    fireEvent.click(within(card).getAllByRole('button', { name: 'Quitar del informe' })[0]);
    expect(within(card).getByRole('button', { name: 'Volver a incluir' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.saveDraft).toHaveBeenCalled());
    expect(savedContent().processes[0].photos.map((p) => p.excluded)).toEqual([true, undefined]);
    fireEvent.click(within(card).getByRole('button', { name: 'Volver a incluir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.saveDraft).toHaveBeenCalledTimes(2));
    expect(savedContent().processes[0].photos[0].excluded).toBe(false);
  });

  it('herramientas por categoría con casillas', async () => {
    await setup();
    const tools = screen.getByRole('region', { name: 'Herramientas' });
    await within(tools).findByText('Vacío');
    expect(within(tools).getByText('Medición')).toBeInTheDocument();
    expect(within(tools).getByRole('checkbox', { name: 'Manguera' })).toBeChecked();
    fireEvent.click(within(tools).getByRole('checkbox', { name: 'Flexómetro' }));
    fireEvent.click(within(tools).getByRole('checkbox', { name: 'Manguera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.saveDraft).toHaveBeenCalled());
    expect(savedContent().tool_ids).toEqual([3]);
  });

  it('«Vista previa» guarda las ediciones y descarga el PDF de la vista previa de la base', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1));
    expect(mocks.repo.saveDraft).toHaveBeenCalledBefore(mocks.repo.preview);
    expect(mocks.repo.preview).toHaveBeenCalledWith('r1');
    expect(mocks.download).toHaveBeenCalledWith({ report: { code: 'A-61' } }, { photoUrl: mocks.repo.photoUrl });
  });

  it('«Enviar a revisión» pide confirmación, guarda, envía una sola vez con doble clic y avisa con onSent', async () => {
    const { onSent } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    expect(mocks.repo.submit).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Enviar' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    expect(mocks.repo.saveDraft).toHaveBeenCalledTimes(1);
    expect(mocks.repo.submit).toHaveBeenCalledTimes(1);
    expect(mocks.repo.saveDraft).toHaveBeenCalledBefore(mocks.repo.submit);
  });

  it('si el envío falla muestra el mensaje en un toast y no avisa con onSent', async () => {
    mocks.repo.submit = vi.fn().mockRejectedValue(new Error('El informe no está en tus manos'));
    const { onSent } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'El informe no está en tus manos' })));
    expect(onSent).not.toHaveBeenCalled();
  });

  it('error al guardar: toast con el mensaje y no envía', async () => {
    mocks.repo.saveDraft = vi.fn().mockRejectedValue(new Error('Hay valores repetidos'));
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a revisión' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Hay valores repetidos' })));
    expect(mocks.repo.submit).not.toHaveBeenCalled();
  });

  it('muestra arriba el motivo de devolución', async () => {
    await setup(reportData({ draft: { holder: 'tecnico', content: content(), returnReason: 'Faltan fotos del núcleo', updatedAt: null } }));
    expect(screen.getByText('Devuelto: Faltan fotos del núcleo')).toBeInTheDocument();
  });

  it('el coordinador envía a Calidad y puede sumar acciones propias', async () => {
    const { onSent } = await setup(reportData({ draft: { holder: 'coordinador', content: content(), returnReason: null, updatedAt: null } }), {
      role: 'coordinador', extraActions: <button type="button">Devolver al técnico</button>,
    });
    expect(screen.getByRole('button', { name: 'Devolver al técnico' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a Calidad' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
  });

  it('si el borrador lo tiene otro rol queda de solo lectura, sin Guardar ni Enviar', async () => {
    await setup(reportData({ draft: { holder: 'coordinador', content: content(), returnReason: null, updatedAt: null } }));
    expect(screen.getByText('El informe está en manos de otra persona; solo puedes verlo.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar a revisión' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Número de capas')).toBeDisabled();
  });

  it('si no carga muestra el error', async () => {
    mocks.repo.getReport = vi.fn().mockRejectedValue(new Error('No se encontró el informe'));
    render(<RepairReportEditor reportId="r1" role="tecnico" />);
    expect(await screen.findByText('No se encontró el informe')).toBeInTheDocument();
  });
});
