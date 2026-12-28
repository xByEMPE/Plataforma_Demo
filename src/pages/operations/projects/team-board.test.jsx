import React, { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@/i18n/i18n';
import TeamBoard from './TeamBoard';

const PEOPLE = [
  { id: 'p1', name: 'Arath Soto', isTechnician: true, roles: [] },
  { id: 'p2', name: 'Beto Luna', isTechnician: true, roles: [] },
  { id: 'p3', name: 'Carla Ruiz', isTechnician: true, roles: [] },
  { id: 'p4', name: 'Dora Paz', isTechnician: false, roles: ['supervisor'] },
];
const TEAMS = [
  { key: 't-1', id: 't-1', name: 'Equipo 1' },
  { key: 't-2', id: 't-2', name: 'Equipo 2' },
  { key: 't-3', id: 't-3', name: 'Equipo 3' },
];
const BASE = { teams: TEAMS, technicianIds: [], technicianTeams: {} };

// Réplica del `set` de la página: acepta un parche o una función `prev => parche`.
const latest = { draft: null };
const Harness = ({ initial = BASE, damageCounts }) => {
  const [draft, setDraft] = useState(initial);
  latest.draft = draft;
  const set = (patch) => setDraft((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  return <TeamBoard draft={draft} set={set} people={PEOPLE} damageCounts={damageCounts} />;
};
const setup = (initial, damageCounts) => render(<Harness initial={initial} damageCounts={damageCounts} />);

const dataTransfer = () => {
  const store = {};
  return {
    setData: (t, v) => { store[t] = v; },
    getData: (t) => store[t] ?? '',
    get types() { return Object.keys(store); },
    effectAllowed: '',
    dropEffect: '',
  };
};
const pool = () => screen.getByRole('region', { name: /^Técnicos \(/ });
const row = (name) => within(pool()).getByText(name).closest('li');
const card = (name) => screen.getByRole('group', { name });
const dropOn = (source, target) => {
  const dt = dataTransfer();
  fireEvent.dragStart(source, { dataTransfer: dt });
  fireEvent.dragOver(target, { dataTransfer: dt });
  fireEvent.drop(target, { dataTransfer: dt });
};
// «Mover a»: lista desplegable nativa por técnico; se elige por el texto de la opción.
const moveTo = (name, option) => {
  const select = screen.getByRole('combobox', { name: `Mover a ${name}` });
  fireEvent.change(select, { target: { value: within(select).getByRole('option', { name: option }).value } });
  fireEvent.click(screen.getByRole('button', { name: `Mover ${name}` }));
};
const choose = (name, option) => {
  const select = screen.getByRole('combobox', { name: `Mover a ${name}` });
  fireEvent.change(select, { target: { value: within(select).getByRole('option', { name: option }).value } });
};

describe('TeamBoard', () => {
  it('soltar un nombre en la tarjeta lo agrega al proyecto con ese equipo y lo anuncia', () => {
    setup();
    dropOn(row('Arath Soto'), card('Equipo 2'));
    expect(latest.draft.technicianIds).toEqual(['p1']);
    expect(latest.draft.technicianTeams).toEqual({ p1: 't-2' });
    expect(within(card('Equipo 2')).getByText('Arath Soto')).toBeInTheDocument();
    expect(within(card('Equipo 2')).getByText('1 técnico')).toBeInTheDocument();
    expect(within(screen.getByRole('status')).getByText('Arath Soto agregado a Equipo 2')).toBeInTheDocument();
  });

  it('soltarlo en otro equipo lo mueve: una sola ficha y sin duplicar', () => {
    setup();
    dropOn(row('Arath Soto'), card('Equipo 2'));
    dropOn(row('Arath Soto'), card('Equipo 3'));
    expect(latest.draft.technicianIds).toEqual(['p1']);
    expect(latest.draft.technicianTeams).toEqual({ p1: 't-3' });
    expect(within(card('Equipo 3')).getByText('Arath Soto')).toBeInTheDocument();
    expect(within(card('Equipo 2')).queryByText('Arath Soto')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Quitar a Arath Soto del proyecto' })).toHaveLength(1);
  });

  it('una ficha de una tarjeta también se arrastra a otra', () => {
    setup({ ...BASE, technicianIds: ['p1'], technicianTeams: { p1: 't-1' } });
    dropOn(within(card('Equipo 1')).getByText('Arath Soto').closest('li'), card('Equipo 3'));
    expect(latest.draft.technicianTeams).toEqual({ p1: 't-3' });
  });

  it('soltar fuera de una tarjeta, sobre la misma tarjeta o un dato ajeno no cambia nada', () => {
    setup({ ...BASE, technicianIds: ['p1'], technicianTeams: { p1: 't-1' } });
    const before = JSON.stringify(latest.draft);
    dropOn(row('Beto Luna'), pool());
    dropOn(row('Arath Soto'), card('Equipo 1'));
    const dt = dataTransfer();
    dt.setData('text/plain', 'p1');
    fireEvent.drop(card('Equipo 2'), { dataTransfer: dt });
    expect(JSON.stringify(latest.draft)).toBe(before);
  });

  it('la tarjeta se resalta solo con un técnico arrastrado; archivos o texto ajeno no se aceptan', () => {
    setup();
    const target = card('Equipo 2');
    const foreign = dataTransfer();
    foreign.setData('text/plain', 'texto');
    expect(fireEvent.dragOver(target, { dataTransfer: foreign })).toBe(true); // sin preventDefault: no se acepta
    expect(target).not.toHaveAttribute('data-over');
    const dt = dataTransfer();
    fireEvent.dragStart(row('Arath Soto'), { dataTransfer: dt });
    expect(dt.types).toEqual(['application/x-tecnico']); // no viaja el id como texto (no se escribe en el buscador)
    expect(fireEvent.dragOver(target, { dataTransfer: dt })).toBe(false);
    expect(target).toHaveAttribute('data-over', 'true');
    fireEvent.dragLeave(target, { dataTransfer: dt });
    expect(target).not.toHaveAttribute('data-over', 'true');
  });

  it('«Quitar a … del proyecto» lo saca de los técnicos y de los equipos', () => {
    setup({ ...BASE, technicianIds: ['p1', 'p2'], technicianTeams: { p1: 't-2', p2: 't-1' } });
    fireEvent.click(within(card('Equipo 2')).getByRole('button', { name: 'Quitar a Arath Soto del proyecto' }));
    expect(latest.draft.technicianIds).toEqual(['p2']);
    expect(latest.draft.technicianTeams).toEqual({ p2: 't-1' });
  });

  it('«Mover a» asigna, cambia de equipo y quita del proyecto', () => {
    setup();
    moveTo('Beto Luna', 'Equipo 2');
    expect(latest.draft.technicianTeams).toEqual({ p2: 't-2' });
    expect(within(card('Equipo 2')).getByText('Beto Luna')).toBeInTheDocument();
    moveTo('Beto Luna', 'Equipo 3');
    expect(latest.draft.technicianIds).toEqual(['p2']);
    expect(latest.draft.technicianTeams).toEqual({ p2: 't-3' });
    expect(within(card('Equipo 2')).queryByText('Beto Luna')).toBeNull();
    moveTo('Beto Luna', 'Quitar del proyecto');
    expect(latest.draft.technicianIds).toEqual([]);
    expect(latest.draft.technicianTeams).toEqual({});
  });

  it('elegir en «Mover a» no mueve a nadie hasta pulsar «Mover», que luego vuelve a «Mover a»', () => {
    setup({ ...BASE, technicianIds: ['p1'], technicianTeams: { p1: 't-1' } });
    expect(screen.getByRole('button', { name: 'Mover Beto Luna' })).toBeDisabled();
    choose('Beto Luna', 'Equipo 2');
    expect(latest.draft.technicianIds).toEqual(['p1']);
    expect(screen.getByRole('button', { name: 'Mover Beto Luna' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Mover Beto Luna' }));
    expect(latest.draft.technicianTeams).toEqual({ p1: 't-1', p2: 't-2' });
    expect(screen.getByRole('combobox', { name: 'Mover a Beto Luna' })).toHaveValue('');
    choose('Beto Luna', 'Quitar del proyecto');
    expect(latest.draft.technicianIds).toEqual(['p1', 'p2']);
    fireEvent.click(screen.getByRole('button', { name: 'Mover Beto Luna' }));
    expect(latest.draft.technicianIds).toEqual(['p1']);
    expect(within(screen.getByRole('status')).getByText('Beto Luna quitado del proyecto')).toBeInTheDocument();
  });

  it('al quitar una ficha el foco pasa a la siguiente ficha o, si era la última, a «Editar»', () => {
    setup({ ...BASE, technicianIds: ['p1', 'p2'], technicianTeams: { p1: 't-1', p2: 't-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar a Arath Soto del proyecto' }));
    expect(screen.getByRole('button', { name: 'Quitar a Beto Luna del proyecto' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar a Beto Luna del proyecto' }));
    expect(screen.getByRole('button', { name: 'Editar Equipo 1' })).toHaveFocus();
  });

  it('si el movimiento saca la fila del filtro activo, el foco pasa al buscador', () => {
    setup({ ...BASE, technicianIds: ['p1'], technicianTeams: { p1: 't-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disponibles (2)' }));
    moveTo('Beto Luna', 'Equipo 2');
    expect(screen.getByPlaceholderText('Buscar técnico por nombre…')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'En el proyecto (2)' }));
    moveTo('Beto Luna', 'Quitar del proyecto');
    expect(screen.getByPlaceholderText('Buscar técnico por nombre…')).toHaveFocus();
  });

  it('Enter confirma el nombre, Escape lo descarta y ambos devuelven el foco a «Editar»; el aviso se repite', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Equipo 2' }));
    const input = screen.getByRole('textbox', { name: 'Nombre del equipo 2' });
    fireEvent.change(input, { target: { value: 'Norte' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(card('Norte')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar Norte' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Norte' }));
    const again = screen.getByRole('textbox', { name: 'Nombre del equipo 2' });
    fireEvent.change(again, { target: { value: 'Otro' } });
    fireEvent.keyDown(again, { key: 'Escape' });
    expect(card('Norte')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar Norte' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Norte' }));
    fireEvent.blur(screen.getByRole('textbox', { name: 'Nombre del equipo 2' }));
    expect(screen.queryByRole('textbox', { name: 'Nombre del equipo 2' })).toBeNull();
  });

  it('un aviso idéntico seguido se vuelve a anunciar (el contenido cambia de nodo)', () => {
    setup();
    dropOn(row('Arath Soto'), card('Equipo 2'));
    const first = within(screen.getByRole('status')).getByText('Arath Soto agregado a Equipo 2');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar a Arath Soto del proyecto' }));
    dropOn(row('Arath Soto'), card('Equipo 2'));
    const second = within(screen.getByRole('status')).getByText('Arath Soto agregado a Equipo 2');
    expect(second).not.toBe(first);
  });

  it('«Quitar del proyecto» solo se ofrece a quien ya está en el proyecto y el equipo actual no se repite', () => {
    setup({ ...BASE, technicianIds: ['p1'], technicianTeams: { p1: 't-1' } });
    const options = (name) => within(screen.getByRole('combobox', { name: `Mover a ${name}` })).getAllByRole('option');
    expect(options('Beto Luna').map((o) => o.textContent)).toEqual(['Mover a', 'Equipo 1', 'Equipo 2', 'Equipo 3']);
    expect(options('Arath Soto').map((o) => o.textContent)).toEqual(['Mover a', 'Equipo 1', 'Equipo 2', 'Equipo 3', 'Quitar del proyecto']);
    expect(options('Arath Soto')[1]).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Mover a Beto Luna' })).toHaveValue('');
  });

  it('contadores, filtros y buscador', () => {
    setup({ ...BASE, technicianIds: ['p1'], technicianTeams: { p1: 't-1' } });
    expect(screen.getByRole('heading', { name: 'Equipos (3)' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Técnicos (3)' })).toBeInTheDocument();
    expect(screen.getByText('1 técnico asignado')).toBeInTheDocument();
    expect(within(row('Arath Soto')).getByText('Equipo 1', { selector: 'span' })).toBeInTheDocument();
    expect(within(row('Beto Luna')).getByText('Disponible')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Disponibles (2)' }));
    expect(within(pool()).queryByText('Arath Soto')).toBeNull();
    expect(within(pool()).getByText('Beto Luna')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'En el proyecto (1)' }));
    expect(within(pool()).getByText('Arath Soto')).toBeInTheDocument();
    expect(within(pool()).queryByText('Beto Luna')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    fireEvent.change(screen.getByPlaceholderText('Buscar técnico por nombre…'), { target: { value: 'carl' } });
    expect(within(pool()).getByText('Carla Ruiz')).toBeInTheDocument();
    expect(within(pool()).queryByText('Beto Luna')).toBeNull();
    expect(screen.queryByText('Dora Paz')).toBeNull(); // no es técnico
  });

  it('«+ Nuevo equipo» crea «Equipo N» y «Editar» renombra en tarjeta, estado y menú', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: '+ Nuevo equipo' }));
    expect(card('Equipo 4')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Equipos (4)' })).toBeInTheDocument();
    moveTo('Arath Soto', 'Equipo 2');
    fireEvent.click(screen.getByRole('button', { name: 'Editar Equipo 2' }));
    fireEvent.change(screen.getByLabelText('Nombre del equipo 2'), { target: { value: 'Cuadrilla norte' } });
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(card('Cuadrilla norte')).toBeInTheDocument();
    expect(within(row('Arath Soto')).getByText('Cuadrilla norte', { selector: 'span' })).toBeInTheDocument();
    expect(within(screen.getByRole('combobox', { name: 'Mover a Beto Luna' })).getByRole('option', { name: 'Cuadrilla norte' })).toBeInTheDocument();
  });

  it('el primer equipo recibe a los técnicos del proyecto que no tenían uno (aunque su clave sea obsoleta)', () => {
    setup({ teams: [], technicianIds: ['p1', 'p2'], technicianTeams: { p2: 'viejo' } });
    expect(screen.getByText('2 técnicos del proyecto sin equipo · Arrastra cada nombre a su equipo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Nuevo equipo' }));
    expect(latest.draft.technicianTeams).toEqual({ p1: 'new-1', p2: 'new-1' });
    expect(within(card('Equipo 1')).getByText('2 técnicos')).toBeInTheDocument();
    expect(screen.queryByText(/sin equipo · Arrastra/)).toBeNull();
  });

  it('«Quitar» elimina el equipo, deja a sus técnicos sin equipo y devuelve el foco a «+ Nuevo equipo»', () => {
    setup({ ...BASE, technicianIds: ['p1'], technicianTeams: { p1: 't-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Equipo 2' }));
    expect(screen.queryByRole('group', { name: 'Equipo 2' })).toBeNull();
    expect(latest.draft.technicianIds).toEqual(['p1']);
    expect(latest.draft.technicianTeams).toEqual({ p1: null });
    expect(screen.getByRole('button', { name: '+ Nuevo equipo' })).toHaveFocus();
  });

  it('«Quitar» de un equipo con daños está deshabilitado y lo explica (singular y plural)', () => {
    setup(undefined, { 't-1': 1, 't-2': 3 });
    const one = screen.getByRole('button', { name: 'Quitar Equipo 1' });
    const many = screen.getByRole('button', { name: 'Quitar Equipo 2' });
    expect(one).toBeDisabled();
    expect(many).toBeDisabled();
    expect(one).toHaveAccessibleDescription('Tiene 1 daño asignado; no se puede quitar todavía.');
    expect(many).toHaveAccessibleDescription('Tiene 3 daños asignados; no se puede quitar todavía.');
    expect(screen.getByRole('button', { name: 'Quitar Equipo 3' })).toBeEnabled();
  });

  it('técnicos viejos sin equipo: aviso con su número y se pueden arrastrar o quitar', () => {
    setup({ ...BASE, technicianIds: ['p1', 'p2', 'p3'], technicianTeams: { p1: 't-1', p2: null } });
    const warning = screen.getByText('2 técnicos del proyecto sin equipo · Arrastra cada nombre a su equipo');
    expect(warning).toBeInTheDocument();
    expect(within(row('Beto Luna')).getByText('Sin equipo', { selector: 'span' })).toBeInTheDocument();
    dropOn(row('Beto Luna'), card('Equipo 3'));
    expect(screen.getByText('1 técnico del proyecto sin equipo · Arrastra cada nombre a su equipo')).toBeInTheDocument();
    moveTo('Carla Ruiz', 'Quitar del proyecto');
    expect(latest.draft.technicianIds).toEqual(['p1', 'p2']);
    expect(screen.queryByText(/sin equipo · Arrastra/)).toBeNull();
  });

  it('un seleccionado que ya no es técnico o está inactivo sigue en su tarjeta y se puede quitar', () => {
    setup({ ...BASE, technicianIds: ['p4', 'baja'], technicianTeams: { p4: 't-1', baja: 't-2' } });
    expect(within(card('Equipo 1')).getByText('Dora Paz (no es técnico)')).toBeInTheDocument();
    expect(within(card('Equipo 2')).getByText('Colaborador inactivo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar a Colaborador inactivo del proyecto' }));
    expect(latest.draft.technicianIds).toEqual(['p4']);
  });

  it('no usa fotos ni avatares', () => {
    const { container } = setup({ ...BASE, technicianIds: ['p1'], technicianTeams: { p1: 't-1' } });
    expect(container.querySelectorAll('img')).toHaveLength(0);
  });
});
