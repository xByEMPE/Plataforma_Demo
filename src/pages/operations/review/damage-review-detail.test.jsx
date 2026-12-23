import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import DamageReviewDetail from './DamageReviewDetail';

const mocks = vi.hoisted(() => ({ repo: {}, toast: vi.fn() }));
vi.mock('@/data/repositories/repairReviewRepository', () => ({ getRepairReviewRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: (...a) => mocks.toast(...a) }));

const run = (over = {}) => ({
  runId: 'r1', processId: 1, processName: 'Laminación', status: 'ENVIADO_A_CALIDAD', attempt: 2,
  submittedAt: '2026-12-20T10:00:00Z', technician: 'Ana Pérez', qualityComment: null, reviewedAt: null,
  values: [
    { key: 'espesor', label: 'Espesor', unit: 'mm', value: 4.5, correction: null },
    { key: 'resina', label: 'Resina', unit: 'kg', value: 0.30000000000000004, correction: { oldValue: 3, by: 'Luis Calidad', at: '2026-12-21T09:00:00Z' } },
    { key: 'nota', label: 'Nota', unit: null, value: 'ok', correction: null },
  ],
  photos: [{ id: 'p1', photoTypeId: 1, url: 'https://x/p1.jpg' }, { id: 'p2', photoTypeId: 2, url: null }],
  ...over,
});
const review = (over = {}) => ({
  damage: { id: 'd1', projectCode: 'PRJ-1', turbine: 'WTG-01', blade: 'A', location: 'LE', damageType: 'Erosión', status: 'finalizado', released: false, releasedAt: null },
  processes: [run()],
  materials: [{ code: 'M1', name: 'Resina epóxica', unit: 'kg', quantity: 2.5 }],
  releasable: false,
  ...over,
});

const setup = (data, props = {}) => {
  mocks.repo.getDamageReview = vi.fn().mockResolvedValue(data);
  const onChanged = vi.fn();
  render(<DamageReviewDetail damageId="d1" canReview onChanged={onChanged} {...props} />);
  return { onChanged };
};

beforeEach(() => {
  mocks.toast.mockReset();
  ['approve', 'reject', 'correctValue', 'release'].forEach((k) => { mocks.repo[k] = vi.fn().mockResolvedValue(undefined); });
});

describe('DamageReviewDetail', () => {
  it('muestra procesos con estado, intento, técnico, valores con unidad y la corrección', async () => {
    setup(review());
    const card = await screen.findByRole('article', { name: /Laminación/ });
    expect(within(card).getByText('Pendiente de revisión')).toBeInTheDocument();
    expect(within(card).getByText(/Intento 2/)).toBeInTheDocument();
    expect(within(card).getByText(/Ana Pérez/)).toBeInTheDocument();
    expect(within(card).getByText(/4\.5 mm/)).toBeInTheDocument();
    expect(within(card).getByText(/0\.3 kg/)).toBeInTheDocument(); // sin 0.30000000000000004
    expect(within(card).getByText(/Corregido por Calidad \(antes: 3\)/)).toBeInTheDocument();
    expect(within(card).getByRole('list', { name: 'Fotos del proceso' }).querySelectorAll('li')).toHaveLength(2);
    expect(card.querySelectorAll('img')).toHaveLength(1); // la de url null es un recuadro neutro
    expect(screen.getByText(/Resina epóxica/)).toBeInTheDocument();
    expect(screen.getByText(/2\.5 kg/)).toBeInTheDocument();
  });

  it('usa la etiqueta corta por código (y la descripción si no está mapeado) también en Corregir', async () => {
    setup(review({ processes: [run({ values: [
      { key: 'cw_max', label: 'Extensión máxima de la reparación en dirección de la cuerda (chordwise).', unit: 'mm', value: 12, correction: null },
      { key: 'raro', label: 'Descripción de respaldo', unit: null, value: 1, correction: null },
    ] })] }));
    const card = await screen.findByRole('article', { name: /Laminación/ });
    expect(within(card).getByText('Extensión máx. en cuerda (CW)')).toBeInTheDocument();
    expect(within(card).queryByText(/chordwise/)).not.toBeInTheDocument();
    expect(within(card).getByText('Descripción de respaldo')).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Corregir Extensión máx. en cuerda (CW)' }));
    expect(within(card).getByLabelText('Nuevo valor de Extensión máx. en cuerda (CW)')).toBeInTheDocument();
  });

  it('sin materiales muestra «Sin materiales registrados»', async () => {
    setup(review({ materials: [] }));
    expect(await screen.findByText('Sin materiales registrados')).toBeInTheDocument();
  });

  it('sin fotos ni valores muestra los avisos, nunca error', async () => {
    setup(review({ processes: [run({ values: [], photos: [] })] }));
    expect(await screen.findByText('Sin fotos')).toBeInTheDocument();
    expect(screen.getByText('Sin valores capturados')).toBeInTheDocument();
  });

  it('Aprobar llama approve una sola vez aunque se haga doble clic, y recarga', async () => {
    let resolve;
    const { onChanged } = setup(review());
    mocks.repo.approve = vi.fn(() => new Promise((r) => { resolve = r; }));
    const btn = await screen.findByRole('button', { name: 'Aprobar' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(mocks.repo.approve).toHaveBeenCalledTimes(1);
    expect(mocks.repo.approve).toHaveBeenCalledWith('r1');
    resolve();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mocks.repo.getDamageReview).toHaveBeenCalledTimes(2);
  });

  it('Rechazar pide motivo de al menos 10 caracteres y llama reject', async () => {
    setup(review());
    fireEvent.click(await screen.findByRole('button', { name: 'Rechazar' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Motivo del rechazo'), { target: { value: 'corto' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    expect(mocks.repo.reject).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('mínimo 10');
    fireEvent.change(within(dialog).getByLabelText('Motivo del rechazo'), { target: { value: 'Falta foto del lijado' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    await waitFor(() => expect(mocks.repo.reject).toHaveBeenCalledWith('r1', 'Falta foto del lijado'));
    expect(mocks.repo.reject).toHaveBeenCalledTimes(1);
  });

  it('un error de la base se muestra en un toast con su mensaje', async () => {
    setup(review());
    mocks.repo.approve = vi.fn().mockRejectedValue(new Error('Sin permiso para revisar este proceso'));
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'Sin permiso para revisar este proceso' })));
  });

  it('Corregir: guarda un número cuando el valor original es numérico y recarga', async () => {
    setup(review());
    const card = await screen.findByRole('article', { name: /Laminación/ });
    fireEvent.click(within(card).getByRole('button', { name: 'Corregir Espesor' }));
    fireEvent.change(within(card).getByLabelText('Nuevo valor de Espesor'), { target: { value: '5.2' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.correctValue).toHaveBeenCalledWith('r1', 'espesor', 5.2));
    await waitFor(() => expect(mocks.repo.getDamageReview).toHaveBeenCalledTimes(2));
  });

  it('Corregir: un valor de texto se envía recortado; vacío no llama y avisa', async () => {
    setup(review());
    const card = await screen.findByRole('article', { name: /Laminación/ });
    fireEvent.click(within(card).getByRole('button', { name: 'Corregir Nota' }));
    fireEvent.change(within(card).getByLabelText('Nuevo valor de Nota'), { target: { value: '   ' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Guardar' }));
    expect(mocks.repo.correctValue).not.toHaveBeenCalled();
    expect(within(card).getByRole('alert')).toHaveTextContent('Escribe el nuevo valor');
    fireEvent.change(within(card).getByLabelText('Nuevo valor de Nota'), { target: { value: '  bien  ' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.correctValue).toHaveBeenCalledWith('r1', 'nota', 'bien'));
  });

  const correct = async (label, typed, values) => {
    setup(review({ processes: [run({ values })] }));
    const card = await screen.findByRole('article', { name: /Laminación/ });
    fireEvent.click(within(card).getByRole('button', { name: `Corregir ${label}` }));
    fireEvent.change(within(card).getByLabelText(`Nuevo valor de ${label}`), { target: { value: typed } });
    fireEvent.click(within(card).getByRole('button', { name: 'Guardar' }));
    return card;
  };

  it('Corregir numérico: acepta coma decimal («38,5» → 38.5)', async () => {
    await correct('Temp. de curado', '38,5', [{ key: 'temp_curado', label: 'Temp', unit: '°C', valueType: 'numeric', value: 38, correction: null }]);
    await waitFor(() => expect(mocks.repo.correctValue).toHaveBeenCalledWith('r1', 'temp_curado', 38.5));
  });

  it('Corregir numérico: rechaza texto con unidad y no llama a la base', async () => {
    const card = await correct('Temp. de curado', '40 °C', [{ key: 'temp_curado', label: 'Temp', unit: '°C', valueType: 'numeric', value: 38, correction: null }]);
    expect(within(card).getByRole('alert')).toHaveTextContent('El valor debe ser numérico.');
    expect(mocks.repo.correctValue).not.toHaveBeenCalled();
  });

  it('Corregir numérico sin tipo de catálogo: manda el valor original (número) y rechaza texto', async () => {
    const card = await correct('Espesor', 'cuatro', run().values);
    expect(within(card).getByRole('alert')).toHaveTextContent('El valor debe ser numérico.');
    expect(mocks.repo.correctValue).not.toHaveBeenCalled();
  });

  it('Corregir entero: rechaza decimales y guarda enteros', async () => {
    const values = [{ key: 'numero_capas', label: 'Capas', unit: 'capas', valueType: 'integer', value: 3, correction: null }];
    const card = await correct('Número de capas', '3,5', values);
    expect(within(card).getByRole('alert')).toHaveTextContent('El valor debe ser un número entero.');
    expect(mocks.repo.correctValue).not.toHaveBeenCalled();
    fireEvent.change(within(card).getByLabelText('Nuevo valor de Número de capas'), { target: { value: ' 4 ' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(mocks.repo.correctValue).toHaveBeenCalledWith('r1', 'numero_capas', 4));
  });

  it('Corregir texto de catálogo: manda texto aunque parezca número', async () => {
    await correct('Secuencia de capas', '7', [{ key: 'descripcion_capas', label: 'Capas', unit: null, valueType: 'text', value: 'dos', correction: null }]);
    await waitFor(() => expect(mocks.repo.correctValue).toHaveBeenCalledWith('r1', 'descripcion_capas', '7'));
  });

  it('un proceso aprobado no muestra acciones ni Corregir', async () => {
    setup(review({ processes: [run({ status: 'APROBADO' })] }));
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Corregir/ })).not.toBeInTheDocument();
  });

  it('Liberar daño pide confirmación: Cancelar no libera', async () => {
    setup(review({ processes: [run({ status: 'APROBADO' })], releasable: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Liberar daño' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('¿Liberar el daño?')).toBeInTheDocument();
    expect(within(dialog).getByText('El cliente lo verá en Reparaciones publicadas.')).toBeInTheDocument();
    expect(mocks.repo.release).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(mocks.repo.release).not.toHaveBeenCalled();
  });

  it('Liberar daño solo aparece si es liberable; al confirmar llama release una vez (aunque haya doble clic) y recarga', async () => {
    let resolve;
    const { onChanged } = setup(review({ processes: [run({ status: 'APROBADO' })], releasable: true }));
    mocks.repo.release = vi.fn(() => new Promise((r) => { resolve = r; }));
    const btn = await screen.findByRole('button', { name: 'Liberar daño' });
    fireEvent.click(btn);
    const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Liberar' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(mocks.repo.release).toHaveBeenCalledTimes(1);
    expect(mocks.repo.release).toHaveBeenCalledWith('d1');
    // mientras se guarda, el botón no deja volver a abrir la confirmación
    await waitFor(() => expect(screen.getByRole('button', { name: 'Liberar daño' })).toBeDisabled());
    resolve();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('no liberable: sin botón Liberar', async () => {
    setup(review());
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button', { name: 'Liberar daño' })).not.toBeInTheDocument();
  });

  it('un daño liberado muestra «Liberado el» y ninguna acción', async () => {
    setup(review({ damage: { ...review().damage, released: true, releasedAt: '2026-12-22T15:00:00Z' }, processes: [run({ status: 'APROBADO' })] }));
    expect(await screen.findByText(/Liberado el/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Aprobar|Rechazar|Liberar|Corregir/ })).not.toBeInTheDocument();
  });

  it('sin permiso o en solo lectura no hay botones', async () => {
    setup(review({ releasable: true }), { canReview: false });
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('modo solo lectura (archivo) no muestra acciones aunque haya permiso', async () => {
    setup(review({ releasable: true }), { readOnly: true });
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('error al cargar: mensaje y Reintentar', async () => {
    mocks.repo.getDamageReview = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(review());
    render(<DamageReviewDetail damageId="d1" canReview />);
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
  });
});
