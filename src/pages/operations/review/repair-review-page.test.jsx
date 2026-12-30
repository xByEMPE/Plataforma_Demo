import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import RepairReviewPage from './RepairReviewPage';

const mocks = vi.hoisted(() => ({ repo: {}, toast: vi.fn() }));
vi.mock('@/data/repositories/repairReviewRepository', () => ({ getRepairReviewRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: (...a) => mocks.toast(...a) }));

const item = (over = {}) => ({
  damageId: 'd1', projectCode: 'PRJ-1', projectName: 'Parque Norte', turbine: 'WTG-01', blade: 'A', location: 'LE',
  damageType: 'Erosión', technician: 'Ana Pérez', lastSubmittedAt: '2026-12-20T10:00:00Z', pending: 2, ...over,
});
const detail = {
  damage: { id: 'd1', projectCode: 'PRJ-1', turbine: 'WTG-01', blade: 'A', location: 'LE', damageType: 'Erosión', status: 'finalizado', released: false, releasedAt: null },
  processes: [{
    runId: 'r1', processId: 1, processName: 'Laminación', status: 'ENVIADO_A_CALIDAD', attempt: 1, submittedAt: '2026-12-20T10:00:00Z',
    technician: 'Ana Pérez', qualityComment: null, reviewedAt: null, values: [], photos: [],
  }],
  materials: [],
  materialTotals: [],
  tools: { failed: false, kit: null, used: [], unused: [] },
};

beforeEach(() => {
  mocks.toast.mockReset();
  mocks.repo.listQueue = vi.fn().mockResolvedValue([item(), item({ damageId: 'd2', turbine: 'WTG-02', pending: 1 })]);
  mocks.repo.getDamageReview = vi.fn().mockResolvedValue(detail);
  mocks.repo.approve = vi.fn().mockResolvedValue(undefined);
});

describe('Revisión de reparaciones (datos reales)', () => {
  it('lista un renglón por daño con sus datos y «N procesos por revisar»', async () => {
    render(<RepairReviewPage canReview />);
    expect(await screen.findByText(/WTG-01/)).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('PRJ-1');
    expect(rows[0]).toHaveTextContent('Parque Norte');
    expect(rows[0]).toHaveTextContent('Pala A');
    expect(rows[0]).toHaveTextContent('LE');
    expect(rows[0]).toHaveTextContent('Erosión');
    expect(rows[0]).toHaveTextContent('Ana Pérez');
    expect(rows[0]).toHaveTextContent('2 procesos por revisar');
    expect(rows[1]).toHaveTextContent('1 proceso por revisar');
  });

  it('vacío: «No hay reparaciones por revisar»', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValue([]);
    render(<RepairReviewPage canReview />);
    expect(await screen.findByText('No hay reparaciones por revisar')).toBeInTheDocument();
  });

  it('error: mensaje y Reintentar que vuelve a cargar', async () => {
    mocks.repo.listQueue = vi.fn().mockRejectedValueOnce(new Error('sin red')).mockResolvedValue([item()]);
    render(<RepairReviewPage canReview />);
    expect(await screen.findByRole('alert')).toHaveTextContent('sin red');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/WTG-01/)).toBeInTheDocument();
  });

  it('clic en Revisar abre el detalle del daño', async () => {
    render(<RepairReviewPage canReview />);
    const row = (await screen.findAllByRole('listitem'))[0];
    fireEvent.click(within(row).getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
    expect(mocks.repo.getDamageReview).toHaveBeenCalledWith('d1');
  });

  it('tras aprobar se recarga la cola', async () => {
    render(<RepairReviewPage canReview />);
    fireEvent.click(within((await screen.findAllByRole('listitem'))[0]).getByRole('button', { name: 'Revisar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
  });

  it('aprobar el último proceso de la última cola no desmonta el detalle y ya no ofrece liberar', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValueOnce([item({ pending: 1 })]).mockResolvedValue([]);
    mocks.repo.getDamageReview = vi.fn().mockResolvedValueOnce(detail).mockResolvedValue({
      ...detail, processes: [{ ...detail.processes[0], status: 'APROBADO' }],
    });
    render(<RepairReviewPage canReview />);
    fireEvent.click(within((await screen.findAllByRole('listitem'))[0]).getByRole('button', { name: 'Revisar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Aprobado')).toBeInTheDocument(); // el detalle sigue ahí
    expect(screen.queryByRole('button', { name: /Liberar/ })).not.toBeInTheDocument();
  });

  it('un daño con todo aprobado sigue en la cola con «Esperando informe del técnico», sin acción de liberar', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValue([item({ pending: 0, readyToRelease: true })]);
    mocks.repo.getDamageReview = vi.fn().mockResolvedValue({ ...detail, processes: [{ ...detail.processes[0], status: 'APROBADO' }] });
    render(<RepairReviewPage canReview />);
    const row = (await screen.findAllByRole('listitem'))[0];
    expect(row).toHaveTextContent('Esperando informe del técnico');
    expect(row).not.toHaveTextContent('Listo para liberar');
    expect(row).not.toHaveTextContent('por revisar');
    fireEvent.click(within(row).getByRole('button', { name: 'Revisar' }));
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button', { name: /Liberar/ })).not.toBeInTheDocument();
  });

  it('el número de la cola cuenta solo los daños con procesos por revisar (el mismo de «Mi panel»)', async () => {
    mocks.repo.listQueue = vi.fn().mockResolvedValue([item(), item({ damageId: 'd2', pending: 0, readyToRelease: true })]);
    render(<RepairReviewPage canReview />);
    expect(await screen.findByRole('heading', { name: /Por revisar/ })).toHaveTextContent(/^Por revisar1$/);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  describe('daño pedido por enlace', () => {
    const GONE = 'La reparación que abriste ya no está pendiente de revisión.';

    it('abre ese daño ya seleccionado y lleva el foco a su título', async () => {
      render(<RepairReviewPage canReview requestedId="d2" />);
      await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: /WTG-01/ })).toHaveFocus());
      expect(mocks.repo.getDamageReview.mock.calls).toEqual([['d2']]);
      expect(screen.queryByText(GONE)).not.toBeInTheDocument();
    });

    it.each([
      ['no está en la cola', [item()]],
      ['ya tiene todo aprobado', [item(), item({ damageId: 'd9', pending: 0, readyToRelease: true })]],
    ])('si %s, lo dice, muestra la lista y no abre nada', async (_name, rows) => {
      mocks.repo.listQueue = vi.fn().mockResolvedValue(rows);
      render(<RepairReviewPage canReview requestedId="d9" />);
      expect(await screen.findByText(GONE)).toBeInTheDocument();
      expect(screen.getAllByRole('listitem')).toHaveLength(rows.length);
      expect(mocks.repo.getDamageReview).not.toHaveBeenCalled();
    });

    it('ya no pendiente y con la cola vacía: el aviso y el estado vacío', async () => {
      mocks.repo.listQueue = vi.fn().mockResolvedValue([]);
      render(<RepairReviewPage canReview requestedId="d9" />);
      expect(await screen.findByText(GONE)).toBeInTheDocument();
      expect(screen.getByText('No hay reparaciones por revisar')).toBeInTheDocument();
    });

    it('al elegir otro daño se quita el aviso y se avisa a la página', async () => {
      const onSelect = vi.fn();
      render(<RepairReviewPage canReview requestedId="d9" onSelect={onSelect} />);
      await screen.findByText(GONE);
      fireEvent.click(screen.getAllByRole('button', { name: 'Revisar' })[0]);
      expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
      expect(screen.queryByText(GONE)).not.toBeInTheDocument();
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('heading', { level: 2, name: /WTG-01/ })).not.toHaveFocus();
    });

    it('aprobar el último proceso no cierra el detalle ni dice que ya no está pendiente', async () => {
      mocks.repo.listQueue = vi.fn().mockResolvedValueOnce([item({ pending: 1 })]).mockResolvedValue([]);
      render(<RepairReviewPage canReview requestedId="d1" />);
      fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
      await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
      expect(await screen.findByRole('article', { name: /Laminación/ })).toBeInTheDocument();
      expect(screen.queryByText(GONE)).not.toBeInTheDocument();
    });
  });

  describe('rechazo guardado con la marca de las fotos fallida', () => {
    const REVIEW = { comment: 'Falta foto del lijado', attempt: 1, submittedAt: '2026-12-20T10:00:00Z', reviewedAt: 'v1' };
    const NOT_MARKED = /El proceso se rechazó, pero no se marcaron las fotos/;
    const damage = (id) => ({
      ...detail,
      damage: { ...detail.damage, id, turbine: id === 'd1' ? 'WTG-01' : 'WTG-02' },
      processes: [{ ...detail.processes[0], runId: `run-${id}`, photos: [{ id: `${id}-a`, typeName: 'Lijado', url: null, qualityRejected: false }, { id: `${id}-b`, typeName: 'Final', url: null, qualityRejected: false }] }],
    });
    const markError = (over = {}) => Object.assign(new Error('red'), { rejected: true, unconfirmed: false, review: REVIEW, ...over });
    const open = (i) => fireEvent.click(screen.getAllByRole('button', { name: 'Revisar' })[i]);
    const rejectOpen = async (turbine, choose = true) => {
      await screen.findByRole('heading', { level: 2, name: new RegExp(turbine) });
      fireEvent.click(screen.getByRole('button', { name: 'Rechazar' }));
      const dialog = within(await screen.findByRole('dialog'));
      if (choose) fireEvent.click(dialog.getByRole('checkbox', { name: 'Final' }));
      fireEvent.change(dialog.getByLabelText('Motivo del rechazo'), { target: { value: 'Falta foto del lijado' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Rechazar' }));
    };
    const notices = () => screen.queryAllByRole('alert').filter((a) => within(a).queryByRole('button', { name: 'Descartar' }));
    const notice = async () => { await waitFor(() => expect(notices()).toHaveLength(1)); return notices()[0]; };
    const retry = async () => fireEvent.click(within(await notice()).getByRole('button', { name: 'Reintentar' }));
    const start = async () => {
      const view = render(<RepairReviewPage canReview />);
      await screen.findByText(/WTG-01/);
      open(0);
      return view;
    };

    beforeEach(() => {
      mocks.repo.getDamageReview = vi.fn(async (id) => damage(id));
      mocks.repo.reject = vi.fn().mockRejectedValue(markError());
      mocks.repo.markPhotos = vi.fn().mockResolvedValue({ outcome: 'done', marked: 1, missing: 0 });
    });

    it('dice daño y proceso, recibe el foco, no dice que quedó, y Reintentar solo marca', async () => {
      await start();
      await rejectOpen('WTG-01');
      const alert = await notice();
      expect(alert).toHaveTextContent(NOT_MARKED);
      expect(alert).toHaveTextContent(/WTG-01.*Laminación/);
      expect(alert).toHaveFocus();
      expect(mocks.toast).not.toHaveBeenCalled();
      await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
      const before = mocks.repo.getDamageReview.mock.calls.length;
      const button = within(alert).getByRole('button', { name: 'Reintentar' });
      act(() => { button.click(); button.click(); });
      await waitFor(() => expect(notices()).toHaveLength(0));
      expect(mocks.repo.markPhotos.mock.calls).toEqual([['run-d1', ['d1-b'], REVIEW]]);
      expect(mocks.toast).toHaveBeenCalledWith({ title: 'Fotos marcadas para repetir' });
      expect(mocks.repo.reject).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(mocks.repo.getDamageReview.mock.calls.length).toBe(before + 1)); // para ver «Repetir»
      expect(screen.getByRole('heading', { level: 2, name: /WTG-01/ })).toHaveFocus();
    });

    it('si también falla la cola, el aviso sigue y el detalle no se vuelve a montar', async () => {
      mocks.repo.listQueue = vi.fn().mockResolvedValueOnce([item()]).mockRejectedValue(new Error('sin cola'));
      await start();
      const title = await screen.findByRole('heading', { level: 2, name: /WTG-01/ });
      await rejectOpen('WTG-01');
      expect(await screen.findByText('sin cola')).toBeInTheDocument();
      expect(await notice()).toHaveTextContent(NOT_MARKED);
      expect(title).toBeInTheDocument();
    });

    it('si se abre otro daño antes de que termine, el aviso sale igual y no quita el foco', async () => {
      let fail;
      mocks.repo.reject = vi.fn(() => new Promise((_, no) => { fail = no; }));
      await start();
      await rejectOpen('WTG-01');
      open(1);
      await screen.findByRole('heading', { level: 2, name: /WTG-02/ });
      await act(async () => fail(markError()));
      const alert = await notice();
      expect(alert).toHaveTextContent(/WTG-01.*Laminación/);
      expect(alert).not.toHaveFocus();
    });

    it('admite varios pendientes; Descartar quita solo el suyo', async () => {
      await start();
      await rejectOpen('WTG-01');
      await notice();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Rechazar' })).toBeEnabled());
      open(1);
      await rejectOpen('WTG-02', false);
      await waitFor(() => expect(notices()).toHaveLength(2));
      expect(notices()[1]).toHaveTextContent('puede que queden fotos marcadas de un rechazo anterior');
      fireEvent.click(within(notices()[0]).getByRole('button', { name: 'Descartar' }));
      expect(await notice()).toHaveTextContent(/WTG-02/);
      expect(mocks.repo.markPhotos).not.toHaveBeenCalled();
    });

    it('si ya se salió de la página, avisa con un toast de error', async () => {
      let fail;
      mocks.repo.reject = vi.fn(() => new Promise((_, no) => { fail = no; }));
      const { unmount } = await start();
      await rejectOpen('WTG-01');
      unmount();
      await act(async () => fail(markError()));
      expect(mocks.toast).toHaveBeenCalledWith({ variant: 'destructive', title: expect.stringMatching(/WTG-01.*Laminación/), description: 'El proceso se rechazó, pero no se marcaron las fotos.' });
    });

    it.each([
      ['otro rechazo o reenvío', { outcome: 'superseded' }, { title: 'No se marcó ninguna foto', description: 'El proceso cambió después de ese rechazo: se reenvió o se volvió a revisar.' }],
      ['una ya reemplazada', { outcome: 'done', marked: 1, missing: 1 }, { title: 'Fotos marcadas para repetir', description: 'Se marcaron 1 de 2 fotos; las demás ya no están activas en este proceso.' }],
      ['todas reemplazadas', { outcome: 'done', marked: 0, missing: 1 }, { title: 'No se marcó ninguna foto', description: 'Las que elegiste ya no están activas en este proceso.' }],
    ])('Reintentar con %s: lo explica y quita el aviso', async (_name, result, message) => {
      mocks.repo.markPhotos = vi.fn().mockResolvedValue(result);
      await start();
      await rejectOpen('WTG-01');
      await retry();
      await waitFor(() => expect(notices()).toHaveLength(0));
      expect(mocks.toast).toHaveBeenCalledWith(message);
    });

    it('si Reintentar falla, el aviso sigue y el siguiente intento usa el rechazo ya identificado', async () => {
      const partial = { comment: REVIEW.comment, attempt: 1, submittedAt: REVIEW.submittedAt };
      mocks.repo.reject = vi.fn().mockRejectedValue(markError({ review: partial }));
      mocks.repo.markPhotos = vi.fn().mockRejectedValueOnce(Object.assign(new Error('red otra vez'), { review: REVIEW })).mockResolvedValue({ outcome: 'done', marked: 1, missing: 0 });
      await start();
      await rejectOpen('WTG-01');
      await retry();
      await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'red otra vez' })));
      await waitFor(() => expect(within(notices()[0]).getByRole('button', { name: 'Reintentar' })).toBeEnabled());
      await retry();
      await waitFor(() => expect(notices()).toHaveLength(0));
      expect(mocks.repo.markPhotos.mock.calls.map((c) => c[2])).toEqual([partial, REVIEW]);
    });

    it('respuesta perdida sin poder comprobar: lo dice; si no se guardó, pide volver a rechazar', async () => {
      mocks.repo.reject = vi.fn().mockRejectedValue(markError({ unconfirmed: true }));
      mocks.repo.markPhotos = vi.fn().mockResolvedValue({ outcome: 'notSaved' });
      await start();
      await rejectOpen('WTG-01');
      expect(await notice()).toHaveTextContent('No se pudo confirmar si el rechazo se guardó');
      await retry();
      await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ variant: 'destructive', title: 'El rechazo no se guardó', description: 'El proceso sigue por revisar: vuelve a rechazarlo.' }));
      await waitFor(() => expect(notices()).toHaveLength(0));
    });

    it('un rechazo que no se guardó: error, sin aviso de fotos, y recarga detalle y cola', async () => {
      mocks.repo.reject = vi.fn().mockRejectedValue(new Error('El proceso no está enviado a Calidad'));
      await start();
      await rejectOpen('WTG-01');
      await waitFor(() => expect(mocks.repo.listQueue).toHaveBeenCalledTimes(2));
      expect(mocks.repo.getDamageReview).toHaveBeenCalledTimes(2);
      expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'El proceso no está enviado a Calidad' }));
      expect(notices()).toHaveLength(0);
    });

    it('un rechazo posterior del mismo proceso que sale bien quita el aviso viejo', async () => {
      mocks.repo.reject = vi.fn().mockRejectedValueOnce(markError()).mockResolvedValue({ outcome: 'done', marked: 1, missing: 0 });
      await start();
      await rejectOpen('WTG-01');
      await notice();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Rechazar' })).toBeEnabled());
      await rejectOpen('WTG-01');
      await waitFor(() => expect(notices()).toHaveLength(0));
    });
  });

  it('sin permiso de aprobar el detalle no tiene botones de acción', async () => {
    render(<RepairReviewPage canReview={false} />);
    fireEvent.click(within((await screen.findAllByRole('listitem'))[0]).getByRole('button', { name: 'Revisar' }));
    await screen.findByRole('article', { name: /Laminación/ });
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
  });
});
