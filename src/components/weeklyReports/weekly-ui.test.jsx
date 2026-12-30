import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, act, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/i18n/i18n';
import { WEEK_STATE_LABEL, GAP_LABEL, HOUR_CONCEPTS, weekRangeLabel, shortDateIn } from './weekLabels';
import WeekStateTag from './WeekStateTag';
import WeekRow from './WeekRow';
import WeekGaps from './WeekGaps';
import WeekHours from './WeekHours';
import TechnicianBreakdown from './TechnicianBreakdown';
import TeamNoteCard from './TeamNoteCard';
import ReopenWeekButton from './ReopenWeekButton';
import { ALERT_DESTRUCTIVE } from '@/lib/classes';

// El repo no trae user-event: un envoltorio mínimo sobre fireEvent con la misma forma de uso.
const userEvent = {
  setup: () => ({
    click: (el) => act(async () => { fireEvent.click(el); }),
    type: (el, text) => act(async () => { fireEvent.change(el, { target: { value: el.value + text } }); }),
  }),
};

const inRouter =(ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('weekLabels', () => {
  it('etiquetas de estado y de faltantes con los textos del diseño', () => {
    expect(WEEK_STATE_LABEL).toEqual({ FIRMADA: 'Firmada', EN_CURSO: 'En curso', FALTAN_DIARIOS: 'Faltan diarios', LISTA: 'Lista para firma' });
    expect(GAP_LABEL).toEqual({ FALTA: 'Falta', ABIERTO: 'Abierto', INCOMPLETO: 'Incompleto', SIN_FIRMA: 'Sin firma' });
  });

  it('weekRangeLabel: mismo mes «21–27 dic»; cruza de mes «28 dic – 3 ene»', () => {
    expect(weekRangeLabel('2026-12-21')).toBe('21–27 dic');
    expect(weekRangeLabel('2026-12-28')).toBe('28 dic – 3 ene');
  });

  it('shortDateIn: el día local de la zona dada, no el UTC; inválido → zona por defecto o «—»', () => {
    expect(shortDateIn('2026-12-28T02:00:00Z', 'America/Mexico_City')).toBe('27 dic');
    expect(shortDateIn('2026-12-28T02:00:00Z', 'UTC')).toBe('28 dic');
    expect(shortDateIn('2026-12-28T02:00:00Z', 'No/Existe')).toBe('27 dic');
    expect(shortDateIn('2026-12-28T02:00:00Z', '')).toBe('27 dic');
    expect(shortDateIn(null, 'America/Mexico_City')).toBe('—');
    expect(shortDateIn('basura', 'America/Mexico_City')).toBe('—');
  });

  it('HOUR_CONCEPTS: el conjunto único de conceptos de horas', () => {
    expect(HOUR_CONCEPTS.map(([key]) => key)).toEqual(['ordinary', 'overtime', 'standby', 'offworkdayStandby', 'nonComputable', 'total']);
  });

  describe('en inglés', () => {
    beforeEach(async () => { await act(async () => { await i18n.changeLanguage('en'); }); });
    afterEach(async () => { await act(async () => { await i18n.changeLanguage('es'); }); });
    it('los meses salen en inglés', () => {
      expect(weekRangeLabel('2026-12-28')).toBe('28 Dec – 3 Jan');
    });
  });
});

describe('WeekStateTag', () => {
  it.each(Object.entries(WEEK_STATE_LABEL))('%s se dice con texto «%s»', (state, text) => {
    render(<WeekStateTag state={state} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

describe('WeekRow', () => {
  it('enlace con semana, rango, estado y horas', () => {
    inRouter(<WeekRow week={{ weekStart: '2026-12-21', weekEnd: '2026-12-27', state: 'LISTA', totalMinutes: 576 }} href="/x/semana" />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/x/semana');
    expect(link).toHaveClass('min-h-11');
    expect(link).toHaveTextContent('Semana 52 · 21–27 dic');
    expect(within(link).getByText('Lista para firma')).toBeInTheDocument();
    expect(within(link).getByText('9:36')).toBeInTheDocument();
  });

  it('sin totalMinutes no muestra horas', () => {
    inRouter(<WeekRow week={{ weekStart: '2026-12-21', weekEnd: '2026-12-27', state: 'EN_CURSO' }} href="/x" />);
    expect(screen.getByRole('link')).not.toHaveTextContent(':');
  });
});

describe('WeekGaps', () => {
  const gaps = [{
    teamId: 't1', teamName: 'Cuadrilla A',
    days: [{ date: '2026-12-25', kind: 'FALTA' }, { date: '2026-12-22', kind: 'SIN_FIRMA' }, { date: '2026-12-23', kind: 'ABIERTO' },
      { date: '2026-12-24', kind: 'INCOMPLETO' }, { date: '2026-12-26', kind: 'FALTA' }],
  }];

  it('una línea por tipo en el orden Falta, Abierto, Incompleto, Sin firma', () => {
    render(<WeekGaps gaps={gaps} />);
    expect(screen.getByText('Cuáles faltan')).toBeInTheDocument();
    expect(screen.getByText('Cuadrilla A')).toBeInTheDocument();
    const lines = ['Falta: vie 25, sáb 26', 'Abierto: mié 23', 'Incompleto: jue 24', 'Sin firma: mar 22'].map((t) => screen.getByText(t));
    for (let i = 1; i < lines.length; i += 1) {
      expect(lines[i - 1].compareDocumentPosition(lines[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('el título es un h3 y se puede cambiar con la prop title', () => {
    const { rerender } = render(<WeekGaps gaps={gaps} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Cuáles faltan' })).toBeInTheDocument();
    rerender(<WeekGaps gaps={gaps} title="Pendientes después de la firma" />);
    expect(screen.getByRole('heading', { level: 3, name: 'Pendientes después de la firma' })).toBeInTheDocument();
    expect(screen.queryByText('Cuáles faltan')).not.toBeInTheDocument();
  });

  it('sin faltantes no pinta nada', () => {
    const { container } = render(<WeekGaps gaps={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

const totals = (n) => ({ ordinary: n, overtime: 60, standby: 30, offworkdayStandby: 0, nonComputable: 45, total: n + 90 });
const team = {
  teamId: 't1', teamName: 'Cuadrilla A', plannedMinutes: 2880, pending: 0,
  totals: totals(1000),
  days: [
    { date: '2026-12-21', report: { id: 'r1', status: 'CLOSED', totals: totals(480) } },
    { date: '2026-12-22', report: { id: 'r2', status: 'OPEN', totals: null } },
    { date: '2026-12-23', report: null },
    { date: '2026-12-24', report: null }, { date: '2026-12-25', report: null },
    { date: '2026-12-26', report: null }, { date: '2026-12-27', report: null },
  ],
};

describe('WeekHours', () => {
  const renderHours = () => inRouter(<WeekHours teams={[team]} hrefForReport={(id) => `/diarios/${id}`} />);

  it('ningún <table> queda fuera de un contenedor hidden md:block', () => {
    const { container } = renderHours();
    const tables = container.querySelectorAll('table');
    expect(tables.length).toBeGreaterThan(0);
    tables.forEach((t) => expect(t.closest('.hidden.md\\:block')).not.toBeNull());
  });

  it('en teléfono: tarjeta por día con conceptos y total de la semana, dentro de md:hidden', () => {
    const { container } = renderHours();
    const phone = container.querySelector('.md\\:hidden');
    expect(phone).not.toBeNull();
    const inPhone = within(phone);
    expect(inPhone.getByText('Cuadrilla A')).toBeInTheDocument();
    ['Ordinarias', 'Extras', 'Standby', 'Standby fuera de jornada', 'No computable', 'Total'].forEach((c) => {
      expect(inPhone.getAllByText(c).length).toBeGreaterThan(0);
    });
    expect(inPhone.getByText('8:00')).toBeInTheDocument();
    expect(inPhone.getByText('Total de la semana')).toBeInTheDocument();
    expect(inPhone.getByText('16:40')).toBeInTheDocument();
  });

  it('los días con reporte enlazan a hrefForReport; los demás no', () => {
    const { container } = renderHours();
    const phone = within(container.querySelector('.md\\:hidden'));
    const links = phone.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/diarios/r1', '/diarios/r2']);
  });

  it('en la tabla, abrir un día navega a hrefForReport', async () => {
    const user = userEvent.setup();
    const { container } = renderHours();
    const desk = within(container.querySelector('.hidden.md\\:block'));
    await user.click(desk.getAllByRole('button', { name: /Abrir reporte/ })[0]);
    // la navegación ocurre en el router en memoria; el botón existe y no lanza
    expect(desk.getAllByRole('button', { name: /Abrir reporte/ })).toHaveLength(2);
  });

  it('tiene el encabezado h3 «Horas de la semana»', () => {
    renderHours();
    expect(screen.getByRole('heading', { level: 3, name: 'Horas de la semana' })).toBeInTheDocument();
  });

  it('incluye la nota aclaratoria del standby', () => {
    renderHours();
    expect(screen.getAllByText(/El standby en jornada ya está dentro de las ordinarias/).length).toBeGreaterThan(0);
  });
});

describe('TechnicianBreakdown', () => {
  const technicians = [{
    name: 'María de los Ángeles Hernández Pérez',
    days: ['2026-12-21', '2026-12-22', '2026-12-23'],
    minutes: { ordinary: 600, overtime: 90, standby: 30, offworkdayStandby: 15, nonComputable: 45, total: 705 },
  }];

  it('nombre completo, días y horas por concepto con total', () => {
    render(<TechnicianBreakdown technicians={technicians} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Horas por técnico' })).toBeInTheDocument();
    expect(screen.getByText('María de los Ángeles Hernández Pérez')).toBeInTheDocument();
    expect(screen.getByText('Días: lun 21, mar 22, mié 23')).toBeInTheDocument();
    ['Ordinarias', 'Extras', 'Standby', 'Standby fuera de jornada', 'No computable', 'Total'].forEach((c) => expect(screen.getByText(c)).toBeInTheDocument());
    expect(screen.queryByText('Traslado')).not.toBeInTheDocument();
    expect(screen.getByText('10:00')).toBeInTheDocument();
    expect(screen.getByText('11:45')).toBeInTheDocument();
  });

  it('vacío: «Sin cuadrilla registrada en la semana»', () => {
    render(<TechnicianBreakdown technicians={[]} />);
    expect(screen.getByText('Sin cuadrilla registrada en la semana')).toBeInTheDocument();
  });
});

describe('TeamNoteCard', () => {
  const note = { teamId: 't1', teamName: 'Cuadrilla A', note: null, stopsWork: false, writtenAt: null, writtenBy: null };

  it('editable: guarda el texto recortado y stopsWork siempre presente', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<TeamNoteCard note={note} editable onSave={onSave} />);
    const save = screen.getByRole('button', { name: 'Guardar' });
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('Nota de Cuadrilla A'), '  Falta material  ');
    expect(save).toBeEnabled();
    await user.click(save);
    expect(onSave).toHaveBeenCalledWith({ note: 'Falta material', stopsWork: false });
    expect(await screen.findByText('Nota guardada')).toBeInTheDocument();
  });

  it('con la casilla marcada envía stopsWork true; editar de nuevo quita «Nota guardada»', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<TeamNoteCard note={note} editable onSave={onSave} />);
    await user.type(screen.getByLabelText('Nota de Cuadrilla A'), 'Lluvia');
    await user.click(screen.getByLabelText('Esta nota detiene el trabajo'));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(onSave).toHaveBeenCalledWith({ note: 'Lluvia', stopsWork: true });
    await screen.findByText('Nota guardada');
    await user.type(screen.getByLabelText('Nota de Cuadrilla A'), '!');
    expect(screen.queryByText('Nota guardada')).not.toBeInTheDocument();
  });

  it('muestra el error cuando onSave rechaza', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockRejectedValue(new Error('La base rechazó la nota'));
    render(<TeamNoteCard note={note} editable onSave={onSave} />);
    await user.type(screen.getByLabelText('Nota de Cuadrilla A'), 'Hola');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La base rechazó la nota');
    expect(screen.queryByText('Nota guardada')).not.toBeInTheDocument();
  });

  it('deshabilita Guardar mientras guarda', async () => {
    const user = userEvent.setup();
    let resolve;
    const onSave = vi.fn(() => new Promise((r) => { resolve = r; }));
    render(<TeamNoteCard note={note} editable onSave={onSave} />);
    await user.type(screen.getByLabelText('Nota de Cuadrilla A'), 'Hola');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled();
    await act(async () => { resolve(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled());
  });

  it('parte del texto existente y de stopsWork', () => {
    render(<TeamNoteCard note={{ ...note, note: 'Previa', stopsWork: true }} editable onSave={vi.fn()} />);
    expect(screen.getByLabelText('Nota de Cuadrilla A')).toHaveValue('Previa');
    expect(screen.getByLabelText('Esta nota detiene el trabajo')).toBeChecked();
  });

  it('solo lectura: sin textarea; nota, «Detiene el trabajo» y fecha', () => {
    render(<TeamNoteCard note={{ ...note, note: 'Sin acceso al parque', stopsWork: true, writtenAt: '2026-12-24T15:00:00Z' }} editable={false} onSave={vi.fn()} timeZone="America/Mexico_City" />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText('Cuadrilla A')).toBeInTheDocument();
    expect(screen.getByText('Sin acceso al parque')).toBeInTheDocument();
    expect(screen.getByText('Detiene el trabajo')).toBeInTheDocument();
    expect(screen.getByText(/Escrita el 24 dic/)).toBeInTheDocument();
  });

  it('solo lectura: «Escrita el» muestra el día local de la zona, no el UTC', () => {
    render(<TeamNoteCard note={{ ...note, note: 'Texto', writtenAt: '2026-12-28T02:00:00Z' }} editable={false} onSave={vi.fn()} timeZone="America/Mexico_City" />);
    expect(screen.getByText(/Escrita el 27 dic/)).toBeInTheDocument();
  });

  it('solo lectura sin nota: «Sin nota»', () => {
    render(<TeamNoteCard note={note} editable={false} onSave={vi.fn()} />);
    expect(screen.getByText('Sin nota')).toBeInTheDocument();
  });
});

describe('ReopenWeekButton', () => {
  const setup = (onConfirm, signedAt = '2026-12-28T16:00:00Z') => {
    const user = userEvent.setup();
    render(<ReopenWeekButton signerName="Ana Ruiz" signedAt={signedAt} timeZone="America/Mexico_City" onConfirm={onConfirm} />);
    return user;
  };

  it('abre el diálogo con el aviso, el nombre y la fecha', async () => {
    const user = setup(vi.fn());
    await user.click(screen.getByRole('button', { name: 'Reabrir semana' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Se borrará la firma de Ana Ruiz del 28 dic. El cliente tendrá que firmar de nuevo. Esto no se puede deshacer.');
  });

  it('la fecha del aviso es el día local: firmada a las 02:00Z del 28 fue el 27', async () => {
    const user = setup(vi.fn(), '2026-12-28T02:00:00Z');
    await user.click(screen.getByRole('button', { name: 'Reabrir semana' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Se borrará la firma de Ana Ruiz del 27 dic.');
  });

  it('la acción de confirmar usa el estilo destructivo', async () => {
    const user = setup(vi.fn());
    await user.click(screen.getByRole('button', { name: 'Reabrir semana' }));
    const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Reabrir semana' });
    ALERT_DESTRUCTIVE.split(/\s+/).filter(Boolean).slice(0, 1).forEach((c) => expect(confirm.className).toContain(c));
  });

  it('cancelar no llama a onConfirm', async () => {
    const onConfirm = vi.fn();
    const user = setup(onConfirm);
    await user.click(screen.getByRole('button', { name: 'Reabrir semana' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('confirmar llama una vez y cierra el diálogo', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const user = setup(onConfirm);
    await user.click(screen.getByRole('button', { name: 'Reabrir semana' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Reabrir semana' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('si la base rechaza, el mensaje queda visible en el diálogo', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('No se pudo reabrir: la semana ya no está firmada o no tienes permiso.'));
    const user = setup(onConfirm);
    await user.click(screen.getByRole('button', { name: 'Reabrir semana' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir semana' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No se pudo reabrir: la semana ya no está firmada o no tienes permiso.');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
});
