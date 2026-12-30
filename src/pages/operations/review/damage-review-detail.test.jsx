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
const material = (over = {}) => ({
  id: 'k1', code: 'M1', name: 'Resina epóxica', unit: 'kg', quantity: 2.5, lot: null, comment: null, process: { number: 1, name: 'Evaluación' }, zone: null,
  technician: 'Beto Ruiz', at: '2026-12-30T14:00:00Z', photo: null, ...over,
});
const tool = (id, over = {}) => ({ id, category: 'Varios', name: `Herramienta-${id}`, brandModel: null, serialNumber: null, isActive: true, ...over });
const tools = (over = {}) => ({ failed: false, kit: null, used: [], unused: [], ...over });
const review = (over = {}) => ({
  damage: { id: 'd1', projectCode: 'PRJ-1', turbine: 'WTG-01', blade: 'A', location: 'LE', damageType: 'Erosión', status: 'finalizado', released: false, releasedAt: null },
  processes: [run()],
  materials: [material()],
  materialTotals: [],
  tools: tools(),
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
  ['approve', 'reject', 'correctValue'].forEach((k) => { mocks.repo[k] = vi.fn().mockResolvedValue(undefined); });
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

  describe('materiales', () => {
    const entries = async () => within(await screen.findByRole('list', { name: 'Materiales del daño' })).getAllByRole('listitem');

    it('cada consumo con cantidad, lote, comentario, proceso, zona, técnico y hora del proyecto', async () => {
      setup(review({
        damage: { ...review().damage, timeZone: 'America/Tijuana' },
        materials: [material({ lot: 'NA', comment: 'Tela sin número', zone: 'Tip-LE' }), material({ id: 'k2' })],
      }));
      const [first, second] = await entries();
      expect(first).toHaveTextContent('M1 · Resina epóxica');
      expect(first).toHaveTextContent('2.5 kg');
      expect(first).toHaveTextContent('Lote: NA');
      expect(first).toHaveTextContent('Comentario: Tela sin número');
      expect(first).toHaveTextContent('Proceso 1 · Evaluación · Zona Tip-LE');
      expect(first).toHaveTextContent(/Beto Ruiz · 30 .*2026, 06:00/);
      expect(first).toHaveTextContent('Sin foto');
      expect(second).not.toHaveTextContent(/Lote|Comentario|Zona/);
    });

    it('sin zona horaria usa la Ciudad de México; sin proceso, técnico ni código no deja huecos', async () => {
      setup(review({ materials: [material({ code: null, process: null, technician: null })] }));
      const [entry] = await entries();
      expect(entry).toHaveTextContent(/08:00/);
      expect(entry).not.toHaveTextContent(/null|undefined|Proceso|· ·/);
    });

    it('la foto se amplía y al cerrarla el foco vuelve a la miniatura', async () => {
      setup(review({ materials: [material({ photo: { url: 'https://x/k1.jpg', capturedAt: '2026-12-30T14:00:07Z' } })] }), { readOnly: true });
      const thumb = await screen.findByRole('button', { name: 'Ampliar foto: M1 · Resina epóxica' });
      fireEvent.click(thumb);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('img', { name: 'M1 · Resina epóxica' })).toHaveAttribute('src', 'https://x/k1.jpg');
      fireEvent.keyDown(document.activeElement, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await waitFor(() => expect(thumb).toHaveFocus());
    });

    it('foto que no se puede firmar o no carga: «Foto no disponible»', async () => {
      setup(review({ materials: [
        material({ photo: { url: null, capturedAt: null } }),
        material({ id: 'k2', photo: { url: 'https://x/k2.jpg', capturedAt: null } }),
      ] }));
      const [first, second] = await entries();
      expect(first).toHaveTextContent('Foto no disponible');
      fireEvent.error(within(second).getByRole('img'));
      expect(second).toHaveTextContent('Foto no disponible');
    });

    it('muestra los totales que manda el repositorio, y nada si no hay', async () => {
      setup(review({ materialTotals: [{ code: 'M1', name: 'Resina epóxica', unit: 'kg', quantity: 0.30000000000000004 }] }));
      const totals = await screen.findByRole('list', { name: 'Total por material' });
      expect(totals).toHaveTextContent('M1 · Resina epóxica: 0.3 kg');
    });

    it('sin totales no hay encabezado vacío', async () => {
      setup(review());
      await entries();
      expect(screen.queryByText('Total por material')).not.toBeInTheDocument();
    });
  });

  describe('herramientas usadas', () => {
    const section = () => screen.findByRole('region', { name: 'Herramientas usadas' });
    const kit = { code: 'C', includesOptional: true, confirmedBy: 'Beto Ruiz', confirmedAt: '2026-12-30T14:02:00Z' };

    it('kit, quién y cuándo; la lista empieza cerrada con el conteo a la vista y se abre por categoría', async () => {
      setup(review({ tools: tools({ kit, used: [
        tool(1, { category: 'Mantas', brandModel: 'Bosch', serialNumber: 'S-1' }), tool(2), tool(3, { category: 'Mantas', isActive: false }), tool(9, { name: null, category: null }),
      ] }) }));
      const s = await section();
      expect(s).toHaveTextContent('Kit C · incluye opcionales');
      expect(s).toHaveTextContent(/Confirmado por Beto Ruiz · 30 .*2026, 08:02/);
      const summary = within(s).getByText('4 herramientas');
      expect(summary).toBeVisible();
      expect(within(s).getByText(/Herramienta-1/)).not.toBeVisible();
      summary.closest('details').open = true;
      expect(within(s).getByText(/Herramienta-1/)).toBeVisible();
      const groups = within(s).getAllByRole('list').map((l) => [l.getAttribute('aria-label'), within(l).getAllByRole('listitem').map((li) => li.textContent)]);
      expect(groups).toEqual([
        ['Mantas', ['Herramienta-1 · Bosch · Serie: S-1', 'Herramienta-3 · Dada de baja']],
        ['Varios', ['Herramienta-2']],
        ['Fuera del catálogo', ['Herramienta 9']],
      ]);
      expect(within(s).queryByText(/No usadas/)).not.toBeInTheDocument();
    });

    it('las no usadas van aparte y no cuentan', async () => {
      setup(review({ tools: tools({ kit: { ...kit, includesOptional: false }, used: [tool(1)], unused: [tool(2)] }) }));
      const s = await section();
      expect(within(s).getByText('1 herramienta')).toBeInTheDocument();
      expect(within(within(s).getByText('No usadas (1)').closest('details')).getByText('Herramienta-2')).toBeInTheDocument();
      expect(s).not.toHaveTextContent('incluye opcionales');
    });

    it('sin kit ni marcas, y kit sin herramientas marcadas', async () => {
      setup(review());
      expect(await section()).toHaveTextContent('Sin herramientas registradas');
    });

    it('kit confirmado sin herramientas marcadas lo dice', async () => {
      setup(review({ tools: tools({ kit }) }));
      expect(await section()).toHaveTextContent('Ninguna herramienta marcada como usada');
    });

    it('marcas sin kit confirmado', async () => {
      setup(review({ tools: tools({ used: [tool(1)] }) }));
      expect(await section()).toHaveTextContent('Sin kit confirmado');
    });

    it('si falla la lectura avisa solo ahí y se puede aprobar', async () => {
      setup(review({ tools: tools({ failed: true }) }));
      const s = await section();
      expect(within(s).getByRole('alert')).toHaveTextContent('No se pudieron cargar las herramientas.');
      expect(s).not.toHaveTextContent('Sin herramientas registradas');
      fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
      await waitFor(() => expect(mocks.repo.approve).toHaveBeenCalledWith('r1'));
    });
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

  it('ya no existe «Liberar daño»: ni con todos los procesos aprobados (la libera Calidad al aceptar el informe)', async () => {
    setup(review({ processes: [run({ status: 'APROBADO' })] }));
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button', { name: /Liberar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('un daño liberado muestra «Liberado el» y ninguna acción', async () => {
    setup(review({ damage: { ...review().damage, released: true, releasedAt: '2026-12-22T15:00:00Z' }, processes: [run({ status: 'APROBADO' })] }));
    expect(await screen.findByText(/Liberado el/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Aprobar|Rechazar|Liberar|Corregir/ })).not.toBeInTheDocument();
  });

  it('sin permiso o en solo lectura no hay botones', async () => {
    setup(review(), { canReview: false });
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('modo solo lectura (archivo) no muestra acciones aunque haya permiso', async () => {
    setup(review(), { readOnly: true });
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
