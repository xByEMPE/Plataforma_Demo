import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import '@/i18n/i18n';
import RepairReportsReview from './RepairReportsReview';

const mocks = vi.hoisted(() => ({ repo: {}, toast: vi.fn(), download: vi.fn(), perms: null }));
vi.mock('@/data/repositories/repairReportRepository', () => ({ getRepairReportRepository: () => mocks.repo }));
vi.mock('@/components/ui/use-toast', () => ({ toast: (...a) => mocks.toast(...a) }));
vi.mock('@/contexts/PermissionsContext', () => ({ useOptionalPermissions: () => mocks.perms }));
vi.mock('@/pages/repairReport/pdf/drawRepairReportPdf', () => ({ downloadRepairReportPdf: (...a) => mocks.download(...a) }));
vi.mock('@/pages/repairReport/RepairReportEditor', () => ({
  default: ({ reportId, role, extraActions, onSent, onDirtyChange }) => (
    <section aria-label="Editor del informe" data-role={role} data-report={reportId}>
      {extraActions}
      <button type="button" onClick={() => onDirtyChange?.(true)}>Simular cambio</button>
      <button type="button" onClick={() => onSent?.()}>Enviar a Calidad</button>
    </section>
  ),
}));

const perms = (roleKey, allowed = []) => ({ effectiveRoleKey: roleKey, can: (p) => allowed.includes(p) });
const COORD = () => perms('coord_palas');
const QUALITY = () => perms('quality', ['quality:write']);

const snap = (over = {}) => ({
  technician: { name: 'Ana Pérez' },
  processes: [{ process_id: 1, name: 'Laminación', date: '2026-12-18', values: [], materials: [], photos: [] }],
  consumables: [],
  tools: [],
  ...over,
});
const snap2 = () => snap({ processes: [{ process_id: 1, name: 'Laminación', date: '2026-12-20', values: [], materials: [], photos: [] }] });

const COORD_ITEM = { reportId: 'r1', versionNo: 2, step: 'coordinador', folio: 'PRJ-1/A-61', projectCode: 'PRJ-1', turbine: 'WTG-01', damageType: 'Erosión', technician: 'Ana Pérez', submittedAt: '2026-12-20T10:00:00Z' };
const BACK_ITEM = { reportId: 'r2', versionNo: 1, step: 'devuelto_a_coordinador', folio: 'PRJ-2/A-7', projectCode: 'PRJ-2', turbine: 'WTG-02', damageType: 'Grieta', technician: 'Luis Soto', submittedAt: '2026-12-21T10:00:00Z' };
const QUALITY_ITEM = { reportId: 'r3', versionNo: 1, step: 'calidad', projectCode: 'PRJ-3', turbine: 'WTG-03', damageType: 'Abertura', technician: 'Eva Ríos', submittedAt: '2026-12-22T10:00:00Z' };

const version = (n, over = {}) => ({ versionNo: n, status: 'ENVIADO_A_REVISION', snapshot: n === 1 ? snap() : snap2(), coordinatorName: 'Coord Uno', clientSignerName: null, clientSignedAt: null, createdAt: '2026-12-20T10:00:00Z', releasedAt: null, ...over });
const reportData = (versions, observations = []) => ({
  report: { id: 'r1', projectId: 'p', damageId: 'd1', reportType: 'reparacion', folio: 'PE-1/A-61' },
  draft: { holder: 'tecnico', content: {}, returnReason: null, updatedAt: '2026-12-20T10:00:00Z' },
  versions,
  observations,
});

const setup = (role, items = { coordinador: [COORD_ITEM, BACK_ITEM], calidad: [QUALITY_ITEM] }, data = reportData([version(1), version(2)], [{ versionNo: 1, comment: 'Falta la foto del lijado', raisedAt: '2026-12-19T10:00:00Z' }])) => {
  mocks.perms = role;
  mocks.repo.listForReview = vi.fn(async (scope) => items[scope] ?? []);
  mocks.repo.getReport = vi.fn().mockResolvedValue(data);
  return render(<RepairReportsReview />);
};

const open = async (title) => {
  const row = (await screen.findByText(title)).closest('li');
  fireEvent.click(within(row).getByRole('button', { name: 'Revisar' }));
};

const reasonDialog = async (text) => {
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Motivo del rechazo'), { target: { value: text } });
  return dialog;
};

beforeEach(() => {
  mocks.toast.mockReset();
  mocks.download.mockReset().mockResolvedValue(undefined);
  mocks.repo.review = vi.fn().mockResolvedValue(undefined);
  mocks.repo.returnToTechnician = vi.fn().mockResolvedValue(undefined);
  mocks.repo.photoUrl = vi.fn().mockResolvedValue('https://x/p.jpg');
});

describe('Informes PRO-002: lista por rol', () => {
  it('cada fila lleva el folio del informe para distinguir daños con la misma turbina y tipo', async () => {
    const twin = { ...COORD_ITEM, reportId: 'r9', folio: 'PRJ-1/A-62' };
    setup(COORD(), { coordinador: [COORD_ITEM, twin] });
    expect(await screen.findByText('PRJ-1/A-61 · PRJ-1 · WTG-01 · Erosión')).toBeInTheDocument();
    expect(screen.getByText('PRJ-1/A-62 · PRJ-1 · WTG-01 · Erosión')).toBeInTheDocument();
  });

  it('coordinador: ve lo por revisar y lo que Calidad le devolvió, y solo pide su ámbito', async () => {
    setup(COORD());
    expect(await screen.findByText(/PRJ-1/)).toHaveTextContent('WTG-01');
    expect(screen.getByRole('heading', { name: /Por revisar/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Devueltos por Calidad/ })).toBeInTheDocument();
    expect(screen.getByText(/PRJ-2/)).toBeInTheDocument();
    expect(screen.queryByText(/PRJ-3/)).not.toBeInTheDocument();
    expect(mocks.repo.listForReview).toHaveBeenCalledTimes(1);
    expect(mocks.repo.listForReview).toHaveBeenCalledWith('coordinador');
    const row = screen.getByText(/PRJ-1/).closest('li');
    expect(row).toHaveTextContent('Versión 2');
    expect(row).toHaveTextContent('Ana Pérez');
  });

  it('planner_palas también entra como coordinador', async () => {
    setup(perms('planner_palas'));
    expect(await screen.findByText(/PRJ-1/)).toBeInTheDocument();
    expect(mocks.repo.listForReview).toHaveBeenCalledWith('coordinador');
  });

  it('Calidad: ve lo por aceptar y no pide el ámbito del coordinador', async () => {
    setup(QUALITY());
    expect(await screen.findByText(/PRJ-3/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Por aceptar/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Devueltos por Calidad/ })).not.toBeInTheDocument();
    expect(mocks.repo.listForReview).toHaveBeenCalledTimes(1);
    expect(mocks.repo.listForReview).toHaveBeenCalledWith('calidad');
  });

  it('quien tiene los dos permisos ve los dos grupos', async () => {
    setup(perms('coord_palas', ['quality:write']));
    expect(await screen.findByText(/PRJ-1/)).toBeInTheDocument();
    expect(screen.getByText(/PRJ-3/)).toBeInTheDocument();
    expect(mocks.repo.listForReview.mock.calls.map((c) => c[0]).sort()).toEqual(['calidad', 'coordinador']);
  });

  it('sin nada pendiente: «No hay informes por revisar»', async () => {
    setup(QUALITY(), { calidad: [] });
    expect(await screen.findByText('No hay informes por revisar')).toBeInTheDocument();
  });

  it('error al cargar: mensaje y Reintentar', async () => {
    mocks.perms = QUALITY();
    mocks.repo.listForReview = vi.fn().mockRejectedValueOnce(new Error('sin red')).mockResolvedValue([QUALITY_ITEM]);
    render(<RepairReportsReview />);
    expect(await screen.findByRole('alert')).toHaveTextContent('sin red');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/PRJ-3/)).toBeInTheDocument();
  });
});

describe('Informes PRO-002: detalle de la revisión', () => {
  it('muestra versión, técnico, historial de motivos y los cambios respecto a la versión anterior', async () => {
    setup(COORD());
    await open(/PRJ-1/);
    const detail = await screen.findByRole('region', { name: 'Revisión del informe' });
    expect(mocks.repo.getReport).toHaveBeenCalledWith('r1');
    expect(within(detail).getByRole('heading', { name: /Versión 2/ })).toBeInTheDocument();
    expect(within(detail).getByText(/Ana Pérez/)).toBeInTheDocument();
    expect(within(detail).getByRole('heading', { name: 'Historial de motivos' })).toBeInTheDocument();
    expect(within(detail).getByText(/Falta la foto del lijado/)).toBeInTheDocument();
    expect(within(detail).getByRole('heading', { name: 'Cambios respecto a la versión anterior' })).toBeInTheDocument();
    expect(within(detail).getByText(/Laminación · Fecha/)).toBeInTheDocument();
  });

  it('la versión 1 no muestra «Cambios respecto a la versión anterior» ni historial vacío', async () => {
    setup(QUALITY(), undefined, reportData([version(1, { status: 'ENVIADO_A_CALIDAD' })]));
    await open(/PRJ-3/);
    const detail = await screen.findByRole('region', { name: 'Revisión del informe' });
    expect(within(detail).getByRole('heading', { name: /Versión 1/ })).toBeInTheDocument();
    expect(within(detail).queryByText('Cambios respecto a la versión anterior')).not.toBeInTheDocument();
    expect(within(detail).queryByText('Historial de motivos')).not.toBeInTheDocument();
  });

  it('«Ver PDF» dibuja la foto fija de esa versión con los nombres congelados', async () => {
    setup(COORD());
    await open(/PRJ-1/);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver PDF' }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1));
    const [snapshot, opts] = mocks.download.mock.calls[0];
    expect(snapshot).toEqual(snap2());
    expect(opts).toMatchObject({ coordinatorName: 'Coord Uno', clientSignerName: null, photoUrl: mocks.repo.photoUrl });
  });

  it('un fallo al generar el PDF avisa con el mensaje', async () => {
    setup(COORD());
    mocks.download.mockRejectedValue(new Error('sin foto'));
    await open(/PRJ-1/);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver PDF' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'sin foto' })));
  });
});

describe('Informes PRO-002: coordinador', () => {
  it('Aprobar llama review una sola vez aunque haya doble clic, recarga la lista y cierra el detalle', async () => {
    setup(COORD());
    let resolve;
    mocks.repo.review = vi.fn(() => new Promise((r) => { resolve = r; }));
    await open(/PRJ-1/);
    const btn = await screen.findByRole('button', { name: 'Aprobar' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(mocks.repo.review).toHaveBeenCalledTimes(1);
    expect(mocks.repo.review).toHaveBeenCalledWith('r1', 2, true, null);
    resolve();
    await waitFor(() => expect(mocks.repo.listForReview).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Revisión del informe' })).not.toBeInTheDocument());
  });

  it('Devolver al técnico exige un motivo de 10 caracteres (sin espacios a los lados) y manda review(false)', async () => {
    setup(COORD());
    await open(/PRJ-1/);
    fireEvent.click(await screen.findByRole('button', { name: 'Devolver al técnico' }));
    let dialog = await reasonDialog('  corto    ');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    expect(mocks.repo.review).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('mínimo 10');
    dialog = await reasonDialog('  Falta la foto del lijado  ');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    await waitFor(() => expect(mocks.repo.review).toHaveBeenCalledWith('r1', 2, false, 'Falta la foto del lijado'));
    expect(mocks.repo.review).toHaveBeenCalledTimes(1);
  });

  it('un error de la base se muestra en un toast con su mensaje y el detalle sigue abierto', async () => {
    setup(COORD());
    mocks.repo.review = vi.fn().mockRejectedValue(new Error('La versión ya no está en revisión'));
    await open(/PRJ-1/);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'La versión ya no está en revisión' })));
    expect(screen.getByRole('region', { name: 'Revisión del informe' })).toBeInTheDocument();
    expect(mocks.repo.listForReview).toHaveBeenCalledTimes(1);
  });

  it('el coordinador no ve «Aceptar y liberar»', async () => {
    setup(COORD());
    await open(/PRJ-1/);
    await screen.findByRole('button', { name: 'Aprobar' });
    expect(screen.queryByRole('button', { name: 'Aceptar y liberar' })).not.toBeInTheDocument();
  });

  it('un informe devuelto por Calidad abre el editor con rol coordinador y «Devolver al técnico»', async () => {
    setup(COORD(), undefined, reportData([version(1, { status: 'RECHAZADO' })], [{ versionNo: 1, comment: 'Corrige el consumo de resina', raisedAt: '2026-12-21T10:00:00Z' }]));
    await open(/PRJ-2/);
    const editor = await screen.findByRole('region', { name: 'Editor del informe' });
    expect(editor).toHaveAttribute('data-role', 'coordinador');
    expect(editor).toHaveAttribute('data-report', 'r2');
    expect(screen.getByText(/Corrige el consumo de resina/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
    fireEvent.click(within(editor).getByRole('button', { name: 'Devolver al técnico' }));
    const dialog = await reasonDialog('Falta el lote de la fibra');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    await waitFor(() => expect(mocks.repo.returnToTechnician).toHaveBeenCalledWith('r2', 'Falta el lote de la fibra'));
    expect(mocks.repo.returnToTechnician).toHaveBeenCalledTimes(1);
    expect(mocks.repo.review).not.toHaveBeenCalled();
  });

  it('al enviar a Calidad desde el editor se recarga la lista y se cierra el detalle', async () => {
    setup(COORD());
    await open(/PRJ-2/);
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar a Calidad' }));
    await waitFor(() => expect(mocks.repo.listForReview).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Editor del informe' })).not.toBeInTheDocument());
  });
});

describe('Informes PRO-002: Calidad', () => {
  const quality = () => setup(QUALITY(), undefined, reportData([version(1, { status: 'ENVIADO_A_CALIDAD' })]));

  it('«Aceptar y liberar» pide confirmación: Cancelar no llama a la base', async () => {
    quality();
    await open(/PRJ-3/);
    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar y liberar' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('El cliente verá el daño y su informe')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(mocks.repo.review).not.toHaveBeenCalled();
  });

  it('al confirmar llama review(true) una sola vez aunque haya doble clic', async () => {
    quality();
    let resolve;
    mocks.repo.review = vi.fn(() => new Promise((r) => { resolve = r; }));
    await open(/PRJ-3/);
    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar y liberar' }));
    const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Aceptar y liberar' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(mocks.repo.review).toHaveBeenCalledTimes(1);
    expect(mocks.repo.review).toHaveBeenCalledWith('r3', 1, true, null);
    resolve();
    await waitFor(() => expect(mocks.repo.listForReview).toHaveBeenCalledTimes(2));
    expect(mocks.toast).toHaveBeenCalledWith({ title: 'Informe aceptado y daño liberado' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Revisión del informe' })).not.toBeInTheDocument());
  });

  it('«Devolver al coordinador» exige motivo de 10 caracteres y manda review(false)', async () => {
    quality();
    await open(/PRJ-3/);
    fireEvent.click(await screen.findByRole('button', { name: 'Devolver al coordinador' }));
    let dialog = await reasonDialog('corto');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    expect(mocks.repo.review).not.toHaveBeenCalled();
    dialog = await reasonDialog('Revisa los consumos');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rechazar' }));
    await waitFor(() => expect(mocks.repo.review).toHaveBeenCalledWith('r3', 1, false, 'Revisa los consumos'));
    expect(mocks.repo.review).toHaveBeenCalledTimes(1);
  });

  it('Calidad no ve «Aprobar» ni «Devolver al técnico»', async () => {
    quality();
    await open(/PRJ-3/);
    await screen.findByRole('button', { name: 'Aceptar y liberar' });
    expect(screen.queryByRole('button', { name: 'Aprobar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Devolver al técnico' })).not.toBeInTheDocument();
  });

  it('un error de la base al aceptar se muestra en un toast con su mensaje', async () => {
    quality();
    mocks.repo.review = vi.fn().mockRejectedValue(new Error('Quien acepta no puede ser quien aprobó como coordinador'));
    await open(/PRJ-3/);
    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar y liberar' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Aceptar y liberar' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'Quien acepta no puede ser quien aprobó como coordinador' })));
    expect(screen.getByRole('region', { name: 'Revisión del informe' })).toBeInTheDocument();
  });
});

describe('Informes PRO-002: cambios sin guardar del coordinador', () => {
  const CONFIRM = 'Tienes cambios sin guardar. ¿Salir sin guardarlos?';
  const editDirty = async () => {
    setup(COORD());
    await open(/PRJ-2/);
    fireEvent.click(await screen.findByRole('button', { name: 'Simular cambio' }));
  };

  afterEach(() => vi.restoreAllMocks());

  it('al abrir otra fila con cambios sin guardar pide confirmar; Cancelar se queda en el editor', async () => {
    await editDirty();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await open(/PRJ-1/);
    expect(confirm).toHaveBeenCalledWith(CONFIRM);
    expect(screen.getByRole('region', { name: 'Editor del informe' })).toHaveAttribute('data-report', 'r2');
    expect(mocks.repo.getReport).toHaveBeenCalledTimes(1);
  });

  it('si confirma salir, abre la otra fila y ya no pregunta', async () => {
    await editDirty();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await open(/PRJ-1/);
    expect(await screen.findByRole('heading', { name: /Versión 2/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Editor del informe' })).not.toBeInTheDocument();
    await open(/PRJ-2/);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('sin cambios no pregunta al cambiar de fila', async () => {
    setup(COORD());
    const confirm = vi.spyOn(window, 'confirm');
    await open(/PRJ-2/);
    await screen.findByRole('region', { name: 'Editor del informe' });
    await open(/PRJ-1/);
    expect(await screen.findByRole('heading', { name: /Versión 2/ })).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('con cambios sin guardar «Devolver al técnico» queda deshabilitado con un aviso: no se pierden en silencio', async () => {
    await editDirty();
    const btn = screen.getByRole('button', { name: 'Devolver al técnico' });
    expect(btn).toBeDisabled();
    expect(screen.getByText('Guarda el borrador antes de devolverlo al técnico.')).toBeInTheDocument();
    fireEvent.click(btn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.repo.returnToTechnician).not.toHaveBeenCalled();
  });

  it('avisa hacia arriba con onDirtyChange para que la página confirme al cambiar de pestaña', async () => {
    const onDirtyChange = vi.fn();
    mocks.perms = COORD();
    mocks.repo.listForReview = vi.fn(async (scope) => (scope === 'coordinador' ? [BACK_ITEM] : []));
    mocks.repo.getReport = vi.fn().mockResolvedValue(reportData([version(1, { status: 'RECHAZADO' })]));
    render(<RepairReportsReview onDirtyChange={onDirtyChange} />);
    await open(/PRJ-2/);
    fireEvent.click(await screen.findByRole('button', { name: 'Simular cambio' }));
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));
  });
});
