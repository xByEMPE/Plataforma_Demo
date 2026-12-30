import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import '@/i18n/i18n';
import ProjectWizardPage from './ProjectWizardPage';
import { INITIAL_DRAFT, validateStep, avanceUnit, draftFingerprint } from './projectWizardLogic';

import { nextProjectCode } from '@/data/repositories/projectCode';

const mocks = vi.hoisted(() => ({
  repo: {
    listServices: vi.fn(), listParks: vi.fn(), listCollaborators: vi.fn(), listCodesForYear: vi.fn(), createProject: vi.fn(),
    finishDraft: vi.fn(), getProjectDraft: vi.fn(), updateProject: vi.fn(), listParkTurbines: vi.fn(), listBusyTechnicians: vi.fn(),
  },
  // Pantalla de daños del paso 5 (la misma de la pestaña «Daños»).
  damages: { getPermissions: vi.fn(), listDamages: vi.fn(), getCatalogs: vi.fn(), listPhotos: vi.fn() },
  // Rol fino de quien edita (el paso 5 solo es de planner_palas y coord_palas).
  perm: { realRoleKey: 'planner_palas' },
}));
vi.mock('@/data/repositories/projectsRepository', () => ({ getProjectsRepository: () => mocks.repo }));
vi.mock('@/data/repositories/projectDamagesRepository', () => ({ getProjectDamagesRepository: () => mocks.damages }));
vi.mock('@/contexts/PermissionsContext', () => ({ useOptionalPermissions: () => mocks.perm }));
// nextProjectCode real, espiado: en edición nunca se recalcula el código.
vi.mock('@/data/repositories/projectCode', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, nextProjectCode: vi.fn(actual.nextProjectCode) };
});

const YY = String(new Date().getFullYear() % 100).padStart(2, '0'); // el código usa el año en curso
const SERVICES = [
  { id: 's-rep', name: 'Reparación de palas', category: 'Servicios de palas', line: 'Palas' },
  { id: 's-mtto', name: 'Mantenimiento correctivo', category: 'Mantenimiento', line: 'Mantenimiento' },
];
const PARKS = [
  { id: 'f1', name: 'P.E. Sierra Norte', location: 'San Fernando, Tamaulipas', turbineCount: 32, model: 'Vestas V136', clientId: 'cl1', clientName: 'Eólica del Golfo' },
  { id: 'f2', name: 'P.E. Altiplano', location: 'Villa de Cos, Zacatecas', turbineCount: 18, model: 'Siemens Gamesa', clientId: 'cl2', clientName: 'Energía Altiplano' },
];
const PEOPLE = [
  { id: 'c1', name: 'Ricardo Méndez', isTechnician: false, roles: ['supervisor'] },
  { id: 'c2', name: 'Ana Vega', isTechnician: false, roles: ['planner_palas', 'planner_mtto'] },
  { id: 'c3', name: 'Daniel Cruz', isTechnician: true, roles: ['repairer'] },
  { id: 'c4', name: 'Sofía Ramos', isTechnician: true, roles: ['repairer'] },
  { id: 'c5', name: 'Laura Soto', isTechnician: false, roles: ['coord_palas'] },
  { id: 'c6', name: 'Pedro Lara', isTechnician: false, roles: ['planner_mtto'] },
];
// Aerogeneradores cargados de cada parque: f1 con 32 (w1…w32, «WTG 01»…), f2 con 18 (v1…v18).
const turbinesOf = (prefix, n) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + 1}`, name: `WTG ${String(i + 1).padStart(2, '0')}` }));
const PARK_TURBINES = { f1: turbinesOf('w', 32), f2: turbinesOf('v', 18) };
const WORKDAY = { dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5], fieldApp: false };

const renderWizard = () =>
  render(
    <MemoryRouter initialEntries={['/operaciones/proyectos/nuevo']}>
      <Routes>
        <Route path="/operaciones/proyectos/nuevo" element={<ProjectWizardPage />} />
        <Route path="/operaciones/proyectos/:id" element={<p>detalle creado</p>} />
      </Routes>
    </MemoryRouter>,
  );

const choose = (label, value) => {
  const field = screen.getByLabelText(label);
  if (field.getAttribute('role') !== 'combobox') return fireEvent.change(field, { target: { value } });
  fireEvent.focus(field);
  return fireEvent.click(document.querySelector(`[role=option][data-value="${value}"]`));
};
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
const waitReady = () => screen.findByLabelText('Servicio');
// Paso 3: marca aerogeneradores del parque (esperan a que carguen).
const pickTurbines = async (...names) => {
  for (const name of names) fireEvent.click(await screen.findByRole('checkbox', { name }));
};
const turbinesBox = () => screen.getByRole('group', { name: 'Aerogeneradores del proyecto' });

const addTeam = () => fireEvent.click(screen.getByRole('button', { name: '+ Nuevo equipo' }));
const card = (name) => screen.getByRole('group', { name });
const pool = () => screen.getByRole('region', { name: /^Técnicos \(/ });
// Asigna al técnico arrastrando su nombre de la lista a la tarjeta del equipo.
const assignTo = (person, team) => {
  const store = {};
  const dataTransfer = { setData: (t, v) => { store[t] = v; }, getData: (t) => store[t] ?? '', get types() { return Object.keys(store); } };
  const source = within(pool()).getByText(person).closest('li');
  fireEvent.dragStart(source, { dataTransfer });
  fireEvent.dragOver(screen.getByRole('group', { name: team }), { dataTransfer });
  fireEvent.drop(screen.getByRole('group', { name: team }), { dataTransfer });
};
const rename = (label, n, value) => {
  fireEvent.click(screen.getByRole('button', { name: `Editar ${label}` }));
  fireEvent.change(screen.getByRole('textbox', { name: `Nombre del equipo ${n}` }), { target: { value } });
};
const optionsOf = (label) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent);
// Lista de errores del paso 4: región de estado (aria-live polite), no una alerta.
const teamErrors = () => {
  const list = screen.getAllByRole('status').find((el) => el.tagName === 'UL');
  expect(list).toHaveAttribute('aria-live', 'polite');
  expect(screen.queryAllByRole('alert').filter((el) => el.tagName === 'UL')).toHaveLength(0);
  return list;
};

// Llena los pasos 1-3 y el supervisor y planner, y deja el asistente en el paso 4 (sin equipos)
const fillToTeam = async () => {
  await waitReady();
  choose('Servicio', 's-rep');
  next();
  choose('Parque', 'f1');
  next();
  choose('Fecha de inicio', '2026-12-01');
  choose('Fecha de fin', '2027-01-15');
  await pickTurbines('WTG 01', 'WTG 02');
  next();
  choose('Supervisor', 'c1');
  choose('Planner de palas', 'c2');
};

// Paso 4 válido: un equipo con un técnico
const fillAll = async () => {
  await fillToTeam();
  addTeam();
  assignTo('Daniel Cruz', 'Equipo 1');
};

beforeEach(() => {
  localStorage.clear();
  Object.values(mocks.repo).forEach((f) => f.mockReset());
  mocks.repo.listServices.mockResolvedValue(SERVICES);
  mocks.repo.listParks.mockResolvedValue(PARKS);
  mocks.repo.listCollaborators.mockResolvedValue(PEOPLE);
  mocks.repo.listCodesForYear.mockResolvedValue([`PE-162-${YY}`, `PE-160-${YY}`]);
  mocks.repo.createProject.mockResolvedValue({ id: 'new-id', code: `PE-0163-${YY}` });
  mocks.repo.listParkTurbines.mockImplementation(async (parkId) => PARK_TURBINES[parkId] ?? []);
  mocks.repo.listBusyTechnicians.mockResolvedValue({});
  Object.values(mocks.damages).forEach((f) => f.mockReset());
  mocks.damages.getPermissions.mockResolvedValue({ canManage: true, canRead: true });
  mocks.damages.listDamages.mockResolvedValue([]);
  mocks.damages.getCatalogs.mockResolvedValue({ teams: [], turbines: [], locations: [], families: [], types: [], aliases: [] });
  mocks.damages.listPhotos.mockResolvedValue({});
  mocks.perm.realRoleKey = 'planner_palas';
  vi.mocked(nextProjectCode).mockClear();
});
afterEach(() => localStorage.clear());

describe('lógica del asistente', () => {
  const draft = (over) => ({ ...INITIAL_DRAFT, ...over });
  const ctx = { service: SERVICES[0], park: PARKS[0] };

  it('paso 1 exige servicio; paso 2 exige parque', () => {
    expect(validateStep('service', draft(), {})).not.toEqual([]);
    expect(validateStep('service', draft({ serviceId: 's-rep' }), ctx)).toEqual([]);
    expect(validateStep('location', draft(), ctx)).not.toEqual([]);
    expect(validateStep('location', draft({ parkId: 'f1' }), ctx)).toEqual([]);
  });

  it('paso 3: fin anterior al inicio y sin aerogeneradores elegidos son errores', () => {
    const ok = draft({ startDate: '2026-12-01', endDate: '2027-01-15', turbineIds: ['w1'] });
    expect(validateStep('dates', ok, ctx)).toEqual([]);
    expect(validateStep('dates', { ...ok, endDate: '2026-11-01' }, ctx)).toContain('La fecha de fin no puede ser anterior a la de inicio.');
    expect(validateStep('dates', { ...ok, turbineIds: [] }, ctx)).toEqual(['Elige los aerogeneradores del proyecto.']);
  });

  it('paso 4 exige supervisor y planner', () => {
    const withTeam = { teams: [{ key: 'new-1', name: 'Equipo 1' }], technicianIds: ['c3'], technicianTeams: { c3: 'new-1' } };
    expect(validateStep('team', draft(withTeam), ctx)).toHaveLength(2);
    expect(validateStep('team', draft({ ...withTeam, supervisorId: 'c1', plannerId: 'c2' }), ctx)).toEqual([]);
  });

  it('la huella del borrador de edición cambia si en la base cambian nombre, cliente o el texto de WTG', () => {
    const base = draft({ serviceId: 's-rep', parkId: 'f1', name: 'Supervisión Salvacon', clientId: 'cl1', turbinesPlanned: '12' });
    expect(draftFingerprint({ ...base })).toBe(draftFingerprint(base));
    ['name', 'clientId', 'turbinesPlanned'].forEach((k) => expect(draftFingerprint({ ...base, [k]: 'otro' })).not.toBe(draftFingerprint(base)));
  });

  it('la huella cambia si en la base cambia el equipo de un técnico (sin importar el orden)', () => {
    const base = draft({ technicianIds: ['c3', 'c4'], technicianTeams: { c3: 't-1', c4: null } });
    expect(draftFingerprint({ ...base, technicianTeams: { c4: null, c3: 't-1' } })).toBe(draftFingerprint(base));
    expect(draftFingerprint({ ...base, technicianTeams: { c3: 't-2', c4: null } })).not.toBe(draftFingerprint(base));
  });

  it('avanceUnit: reparación de palas se mide por reparación; lo demás por máquina', () => {
    expect(avanceUnit(SERVICES[0])).toBe('reparación');
    expect(avanceUnit(SERVICES[1])).toBe('máquina (WTG)');
    expect(avanceUnit(null)).toBe('máquina (WTG)');
  });
});

describe('ProjectWizardPage', () => {
  it('servicio de una línea fuerza esa línea y la otra queda deshabilitada', async () => {
    renderWizard();
    await waitReady();
    choose('Servicio', 's-mtto');
    expect(screen.getByRole('radio', { name: /Mantenimiento/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Palas/ })).toBeDisabled();
    expect(screen.getByText(/solo existe en la línea Mantenimiento/)).toBeInTheDocument();
  });

  it('sin servicio no se puede avanzar', async () => {
    renderWizard();
    await waitReady();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('elegir parque autollena ubicación, cliente, modelo y encargado', async () => {
    renderWizard();
    await waitReady();
    choose('Servicio', 's-rep');
    next();
    choose('Parque', 'f1');
    const info = screen.getByRole('group', { name: 'Datos del parque' });
    expect(within(info).getByText('San Fernando, Tamaulipas')).toBeInTheDocument();
    expect(within(info).getByText('Eólica del Golfo')).toBeInTheDocument();
    expect(within(info).getByText('Vestas V136')).toBeInTheDocument();
    expect(within(info).getByText('Encargado del parque').nextSibling).toHaveTextContent('—');
  });

  it('al elegir el parque muestra ciudad, estado y coordenadas', async () => {
    mocks.repo.listParks.mockResolvedValue([{ ...PARKS[0], lat: 19.43, lon: -99.13 }, PARKS[1]]);
    renderWizard();
    await waitReady();
    choose('Servicio', 's-rep');
    next();
    choose('Parque', 'f1');
    const info = screen.getByRole('group', { name: 'Datos del parque' });
    expect(within(info).getByText('San Fernando, Tamaulipas')).toBeInTheDocument();
    expect(within(info).getByText('Coordenadas').nextSibling).toHaveTextContent('19.43000, -99.13000');
  });

  it('parque sin coordenadas', async () => {
    mocks.repo.listParks.mockResolvedValue([{ ...PARKS[0], lat: null, lon: null }, PARKS[1]]);
    renderWizard();
    await waitReady();
    choose('Servicio', 's-rep');
    next();
    choose('Parque', 'f1');
    const info = screen.getByRole('group', { name: 'Datos del parque' });
    expect(within(info).getByText('Sin coordenadas en el catálogo')).toBeInTheDocument();
  });

  // Lleva el alta al paso 3 con el parque dado (sin fechas).
  const toDates = async (parkId = 'f1') => {
    renderWizard();
    await waitReady();
    choose('Servicio', 's-rep');
    next();
    choose('Parque', parkId);
    next();
  };
  const fillDates = () => {
    choose('Fecha de inicio', '2026-12-01');
    choose('Fecha de fin', '2027-01-15');
  };

  it('el paso 3 lista los aerogeneradores del parque con casillas y «Todos»; el número sale de los elegidos', async () => {
    await toDates('f2');
    fillDates();
    expect(screen.queryByLabelText('Aerogeneradores asignados')).toBeNull();
    const box = await screen.findByRole('group', { name: 'Aerogeneradores del proyecto' });
    expect(within(box).getAllByRole('checkbox')).toHaveLength(18);
    expect(mocks.repo.listParkTurbines).toHaveBeenCalledWith('f2');
    // Sin elegir ninguno no avanza.
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
    await pickTurbines('WTG 03');
    expect(within(box).getByText('1 de 18 elegidos')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Pasos' })).getAllByRole('listitem')[2]).toHaveTextContent('1 / 18 WTG');
    fireEvent.click(within(box).getByRole('button', { name: 'Todos' }));
    expect(within(box).getAllByRole('checkbox').every((c) => c.checked)).toBe(true);
    expect(within(box).getByText('18 de 18 elegidos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'WTG 18' }));
    expect(within(box).getByText('17 de 18 elegidos')).toBeInTheDocument();
  });

  it('cambiar de parque vacía los aerogeneradores elegidos', async () => {
    await toDates('f1');
    await pickTurbines('WTG 01');
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    choose('Parque', 'f2');
    next();
    const box = await screen.findByRole('group', { name: 'Aerogeneradores del proyecto' });
    await waitFor(() => expect(within(box).getAllByRole('checkbox')).toHaveLength(18));
    expect(within(box).getAllByRole('checkbox').some((c) => c.checked)).toBe(false);
  });

  it('el paso 3 dice qué falta: elegir aerogeneradores y al menos un día de trabajo', async () => {
    await toDates('f1');
    fillDates();
    expect(await screen.findByText('Elige los aerogeneradores del proyecto.')).toBeInTheDocument();
    await pickTurbines('WTG 01');
    expect(screen.queryByText('Elige los aerogeneradores del proyecto.')).toBeNull();
    expect(screen.queryByText('Elige al menos un día de trabajo.')).toBeNull();
    ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'].forEach((d) => fireEvent.click(screen.getByRole('checkbox', { name: d })));
    expect(screen.getByText('Elige al menos un día de trabajo.')).toBeInTheDocument();
    choose('Minutos por día', '');
    expect(screen.getByText('Indica los minutos por día.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('si fallan los aerogeneradores del parque, «Reintentar» los vuelve a pedir', async () => {
    mocks.repo.listParkTurbines.mockRejectedValueOnce(new Error('sin red'));
    await toDates('f1');
    expect(await screen.findByText('No se pudieron cargar los aerogeneradores del parque.')).toBeInTheDocument();
    fireEvent.click(within(turbinesBox()).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('checkbox', { name: 'WTG 01' })).toBeInTheDocument();
    expect(mocks.repo.listParkTurbines).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('No se pudieron cargar los aerogeneradores del parque.')).toBeNull();
  });

  it('parque sin aerogeneradores cargados: aviso exacto y no deja avanzar', async () => {
    mocks.repo.listParkTurbines.mockResolvedValue([]);
    await toDates('f1');
    fillDates();
    expect(await screen.findByText('Este parque no tiene aerogeneradores cargados. Dalos de alta en Parques Eólicos.')).toBeInTheDocument();
    expect(within(turbinesBox()).queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('jornada: inicia en 576 minutos de lunes a viernes; con sábado guarda {1..6}, 6 días y 57.6 h', async () => {
    await toDates('f1');
    fillDates();
    expect(screen.getByRole('group', { name: 'Jornada' })).toBeInTheDocument();
    expect(screen.getByLabelText('Minutos por día')).toHaveValue(576);
    expect(screen.getByLabelText('Minutos por día')).toHaveAccessibleDescription('9 h 36 min');
    const days = within(screen.getByRole('group', { name: 'Días de trabajo' })).getAllByRole('checkbox');
    expect(days.map((d) => d.checked)).toEqual([true, true, true, true, true, false, false]);
    expect(screen.getByText('5 días · 48 h por semana')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sábado' }));
    expect(screen.getByText('6 días · 57.6 h por semana')).toBeInTheDocument();
    await pickTurbines('WTG 01');
    next();
    choose('Supervisor', 'c1');
    choose('Planner de palas', 'c2');
    addTeam();
    assignTo('Daniel Cruz', 'Equipo 1');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
    await screen.findByText('detalle creado');
    expect(mocks.repo.createProject.mock.calls[0][0]).toMatchObject({
      dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5, 6], workDaysPerWeek: 6, workHoursPerWeek: 57.6,
    });
  });

  it('jornada: minutos fuera de rango o sin días de trabajo bloquean Siguiente', async () => {
    await toDates('f1');
    fillDates();
    await pickTurbines('WTG 01');
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeEnabled();
    choose('Minutos por día', '1500');
    expect(screen.getByRole('alert')).toHaveTextContent('Los minutos por día deben ser un número entero de 1 a 1440.');
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
    choose('Minutos por día', '480');
    ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'].forEach((d) => fireEvent.click(screen.getByRole('checkbox', { name: d })));
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('zona horaria por el estado del parque: Quintana Roo → America/Cancun (se guarda)', async () => {
    mocks.repo.listParks.mockResolvedValue([{ ...PARKS[0], state: 'Quintana Roo' }, PARKS[1]]);
    renderWizard();
    await fillAll();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Fechas y alcance' }));
    expect(screen.getByText('Zona horaria: America/Cancun')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '4. Equipo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
    await screen.findByText('detalle creado');
    expect(mocks.repo.createProject.mock.calls[0][0].timeZone).toBe('America/Cancun');
  });

  it('casilla «Usar en la app de campo»: apagada al inicio → field_app nulo; encendida → «NUEVA»', async () => {
    renderWizard();
    await fillAll();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Fechas y alcance' }));
    const app = screen.getByRole('checkbox', { name: 'Usar en la app de campo' });
    expect(app).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '4. Equipo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
    await screen.findByText('detalle creado');
    expect(mocks.repo.createProject.mock.calls[0][0].fieldApp).toBeNull();
  });

  it('casilla «Usar en la app de campo» encendida guarda «NUEVA»', async () => {
    renderWizard();
    await fillAll();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Fechas y alcance' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Usar en la app de campo' }));
    fireEvent.click(screen.getByRole('button', { name: '4. Equipo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
    await screen.findByText('detalle creado');
    expect(mocks.repo.createProject.mock.calls[0][0].fieldApp).toBe('NUEVA');
  });

  it('el paso 4 solo ofrece los aerogeneradores del proyecto', async () => {
    renderWizard();
    await fillAll();
    fireEvent.click(screen.getByRole('button', { name: 'Elegir aerogeneradores de Equipo 1' }));
    const picker = screen.getByRole('group', { name: 'Aerogeneradores de Equipo 1' });
    expect(within(picker).getAllByRole('checkbox').map((c) => c.closest('label').textContent)).toEqual(['WTG 01', 'WTG 02']);
  });

  it('quitar un aerogenerador del proyecto lo saca del reparto de los equipos', async () => {
    renderWizard();
    await fillAll();
    fireEvent.click(screen.getByRole('button', { name: 'Elegir aerogeneradores de Equipo 1' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Aerogeneradores de Equipo 1' })).getByRole('checkbox', { name: 'WTG 02' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar Fechas y alcance' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'WTG 02' }));
    fireEvent.click(screen.getByRole('button', { name: '4. Equipo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
    await screen.findByText('detalle creado');
    const sent = mocks.repo.createProject.mock.calls[0][0];
    expect(sent.turbineIds).toEqual(['w1']);
    expect(sent.teams).toEqual([{ key: 'new-1', name: 'Equipo 1', turbineIds: [] }]);
  });

  it('al entrar al paso 4 consulta los técnicos ocupados con las fechas; si cambian y vuelve, consulta de nuevo', async () => {
    mocks.repo.listBusyTechnicians.mockResolvedValue({ c4: { code: 'PE-0001-26', start: '2027-03-01', end: '2027-03-31' } });
    renderWizard();
    await fillToTeam();
    await waitFor(() => expect(mocks.repo.listBusyTechnicians).toHaveBeenCalledWith(null, '2026-12-01', '2027-01-15'));
    expect(await within(pool()).findByText('En PE-0001-26 · 1 mar – 31 mar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Fechas y alcance' }));
    choose('Fecha de fin', '2027-02-01');
    fireEvent.click(screen.getByRole('button', { name: '4. Equipo' }));
    await waitFor(() => expect(mocks.repo.listBusyTechnicians).toHaveBeenCalledWith(null, '2026-12-01', '2027-02-01'));
  });

  it('error de choque (23P01) al guardar muestra el mensaje de la base y sigue en el paso 4', async () => {
    mocks.repo.createProject.mockRejectedValue(
      Object.assign(new Error('Daniel Cruz ya está en PE-0001-26 del 01/03/2027 al 31/03/2027'), { code: '23P01' }),
    );
    renderWizard();
    await fillAll();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Daniel Cruz ya está en PE-0001-26 del 01/03/2027 al 31/03/2027');
    expect(screen.getByRole('region', { name: /^Técnicos \(/ })).toBeInTheDocument();
  });

  it('fin anterior al inicio bloquea Siguiente con un error visible', async () => {
    await toDates('f1');
    choose('Fecha de inicio', '2026-12-10');
    choose('Fecha de fin', '2026-12-01');
    await pickTurbines('WTG 01');
    expect(screen.getByRole('alert')).toHaveTextContent(/fecha de fin no puede ser anterior/);
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('el paso 3 muestra la unidad de avance del servicio', async () => {
    renderWizard();
    await waitReady();
    choose('Servicio', 's-rep');
    next();
    choose('Parque', 'f1');
    next();
    expect(screen.getByText(/El avance se mide por reparación/)).toBeInTheDocument();
  });

  describe('tarjetas de pasos', () => {
    const cards = () => within(screen.getByRole('list', { name: 'Pasos' })).getAllByRole('listitem');

    it('no hay panel «Resumen»; el alta muestra la nota del código bajo las tarjetas', async () => {
      renderWizard();
      await waitReady();
      expect(screen.queryByRole('heading', { name: 'Resumen' })).toBeNull();
      expect(screen.queryByRole('complementary')).toBeNull();
      expect(screen.queryByText('Estado al enviar')).toBeNull();
      expect(screen.getByText('El código definitivo se asigna al enviar.')).toBeInTheDocument();
    });

    it('sin nada capturado: el código sugerido (siguiente al máximo del año) y «Sin capturar»', async () => {
      renderWizard();
      await waitReady();
      await waitFor(() => expect(cards()[0]).toHaveTextContent(`PE-0163-${YY}`));
      expect(within(cards()[0]).getByText('Paso activo')).toBeInTheDocument();
      [1, 2, 3].forEach((i) => {
        expect(within(cards()[i]).getByText('Pendiente')).toBeInTheDocument();
        expect(within(cards()[i]).getByText('Sin capturar')).toBeInTheDocument();
      });
      expect(cards()[3]).toHaveTextContent('4. Equipo');
    });

    it('con el borrador lleno cada tarjeta muestra lo capturado, con su estado y lápiz', async () => {
      mocks.repo.listParks.mockResolvedValue([{ ...PARKS[0], name: 'ARRIAGA', clientName: '' }, PARKS[1]]);
      renderWizard();
      await fillToTeam();
      const [one, two, three, four] = cards();
      expect(one).toHaveTextContent(`PE-0163-${YY} • Reparación de palas • Palas • por reparación`);
      expect(within(one).getByText('Completado')).toBeInTheDocument();
      expect(two).toHaveTextContent('Parque ARRIAGA • Cliente: —');
      expect(three).toHaveTextContent('2026-12-01 → 2027-01-15 • 2 / 32 WTG • Vestas V136');
      expect(four).toHaveTextContent('4. Equipo');
      expect(four).toHaveTextContent('Paso activo');
      expect(four).toHaveTextContent('Asignando personal y equipos • ');
      expect(screen.getAllByRole('button', { name: /^Editar (Servicio y línea|Ubicación|Fechas y alcance)$/ })).toHaveLength(3);
      expect(screen.queryByRole('button', { name: 'Editar Equipo' })).toBeNull();
    });

    it('el cliente del parque aparece cuando existe y el lápiz regresa a ese paso', async () => {
      renderWizard();
      await fillToTeam();
      expect(cards()[1]).toHaveTextContent('Parque P.E. Sierra Norte • Cliente: Eólica del Golfo');
      fireEvent.click(screen.getByRole('button', { name: 'Editar Ubicación' }));
      expect(screen.getByLabelText('Parque')).toHaveValue('P.E. Sierra Norte');
      expect(within(cards()[1]).getByText('Paso activo')).toBeInTheDocument();
    });

    it('un paso futuro no se abre si los anteriores no son válidos', async () => {
      renderWizard();
      await waitReady();
      fireEvent.click(screen.getByRole('button', { name: '3. Fechas y alcance' }));
      expect(screen.getByLabelText('Servicio')).toBeInTheDocument();
      expect(within(cards()[0]).getByText('Paso activo')).toBeInTheDocument();
      expect(within(cards()[2]).getByText('Pendiente')).toBeInTheDocument();
    });

    it('paso 3 sin fechas: «n / total WTG» de los elegidos, sin « • » sueltos', async () => {
      mocks.repo.listParks.mockResolvedValue([{ ...PARKS[0], turbineCount: null, model: '' }, PARKS[1]]);
      renderWizard();
      await waitReady();
      choose('Servicio', 's-rep');
      next();
      choose('Parque', 'f1');
      next();
      await pickTurbines('WTG 01', 'WTG 02', 'WTG 03');
      expect(cards()[2].querySelector('p').textContent).toMatch(/^3 \/ 32 WTG( • .*)?$/);
      fireEvent.click(screen.getByRole('button', { name: 'Editar Ubicación' }));
      expect(cards()[2].querySelector('p').textContent).toBe('3 / 32 WTG');
    });

    it('paso 3 sin el total del parque (no cargaron y el catálogo no lo tiene): «n WTG»', async () => {
      mocks.repo.listParks.mockResolvedValue([{ ...PARKS[0], turbineCount: null, model: '' }, PARKS[1]]);
      mocks.repo.listParkTurbines.mockRejectedValue(new Error('sin red'));
      mocks.repo.getProjectDraft.mockResolvedValue({
        step: 'service', serviceId: 's-rep', parkId: 'f1', startDate: '', endDate: '', turbineIds: ['w1', 'w2'], ...WORKDAY,
        supervisorId: 'c1', plannerId: 'c2', coordinatorId: '', technicianIds: [], teams: [], technicianTeams: {},
      });
      render(
        <MemoryRouter initialEntries={['/operaciones/proyectos/p1/editar']}>
          <Routes><Route path="/operaciones/proyectos/:id/editar" element={<ProjectWizardPage mode="edit" />} /></Routes>
        </MemoryRouter>,
      );
      await screen.findByLabelText('Servicio');
      await waitFor(() => expect(mocks.repo.listParkTurbines).toHaveBeenCalled());
      expect(cards()[2].querySelector('p').textContent).toBe('2 WTG');
      next();
      next();
      expect(await screen.findByText('No se pudieron cargar los aerogeneradores del parque.')).toBeInTheDocument();
    });

    it('paso 4: los técnicos con un equipo que ya no existe no se cuentan', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({
        step: 'service', serviceId: 's-rep', parkId: 'f1', startDate: '2026-12-01', endDate: '2027-01-15', turbineIds: ['w1'], ...WORKDAY,
        supervisorId: 'c1', plannerId: 'c2', coordinatorId: '', technicianIds: ['c3', 'c4'],
        teams: [{ key: 't-1', id: 't-1', name: 'Equipo demo' }], technicianTeams: { c3: 't-1', c4: 't-viejo' },
      });
      render(
        <MemoryRouter initialEntries={['/operaciones/proyectos/p1/editar']}>
          <Routes><Route path="/operaciones/proyectos/:id/editar" element={<ProjectWizardPage mode="edit" />} /></Routes>
        </MemoryRouter>,
      );
      await screen.findByLabelText('Servicio');
      expect(cards()[3]).toHaveTextContent('1 equipo • 1 técnico');
    });

    it('paso 4 inactivo: «{n} equipos • {n} técnicos» con técnicos que tienen equipo (y singulares)', async () => {
      renderWizard();
      await fillToTeam();
      addTeam();
      assignTo('Daniel Cruz', 'Equipo 1');
      fireEvent.click(screen.getByRole('button', { name: 'Editar Fechas y alcance' }));
      expect(cards()[3]).toHaveTextContent('1 equipo • 1 técnico');
      next();
      addTeam();
      assignTo('Sofía Ramos', 'Equipo 2');
      fireEvent.click(screen.getByRole('button', { name: 'Editar Fechas y alcance' }));
      expect(cards()[3]).toHaveTextContent('2 equipos • 2 técnicos');
    });
  });

  describe('autoguardado', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    it('recargar a mitad conserva los datos y el paso', async () => {
      const first = renderWizard();
      await waitReady();
      choose('Servicio', 's-rep');
      next();
      choose('Parque', 'f2');
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(screen.getByText(/Guardado en este navegador/)).toBeInTheDocument();
      first.unmount();

      renderWizard();
      expect(await screen.findByLabelText('Parque')).toHaveValue('P.E. Altiplano');
    });

    it('borrador corrupto arranca limpio en el paso 1', async () => {
      localStorage.setItem('vnd-draft:project-wizard', '{ no es json');
      renderWizard();
      expect(await screen.findByLabelText('Servicio')).toHaveValue('');
    });

    it('borrador de otra versión se descarta', async () => {
      localStorage.setItem('vnd-draft:project-wizard', JSON.stringify({ version: 99, value: { ...INITIAL_DRAFT, serviceId: 's-rep' } }));
      renderWizard();
      expect(await screen.findByLabelText('Servicio')).toHaveValue('');
    });
  });

  describe('paso 4: menús por rol y equipos', () => {
    it('cada menú lista solo a quien tiene el rol (planner según la línea)', async () => {
      renderWizard();
      await fillToTeam();
      expect(optionsOf('Supervisor')).toEqual(['Elige una persona', 'Ricardo Méndez']);
      expect(optionsOf('Planner de palas')).toEqual(['Elige una persona', 'Ana Vega']);
      expect(optionsOf('Coordinador')).toEqual(['Elige una persona', 'Laura Soto']);
    });

    it('con línea Mantenimiento el planner es del rol de mantenimiento', async () => {
      renderWizard();
      await waitReady();
      choose('Servicio', 's-mtto');
      next();
      choose('Parque', 'f1');
      next();
      choose('Fecha de inicio', '2026-12-01');
      choose('Fecha de fin', '2027-01-15');
      await pickTurbines('WTG 01');
      next();
      expect(optionsOf('Planner de mantenimiento')).toEqual(['Elige una persona', 'Ana Vega', 'Pedro Lara']);
    });

    it('sin equipos avisa «Agregar al menos un equipo» y bloquea', async () => {
      renderWizard();
      await fillToTeam();
      expect(teamErrors()).toHaveTextContent('Agrega al menos un equipo');
      expect(screen.getByRole('button', { name: 'Enviar a planeación' })).toBeDisabled();
    });

    it('«+ Nuevo equipo» crea «Equipo 1», «Equipo 2» (también con clics seguidos) y el nombre se edita', async () => {
      renderWizard();
      await fillToTeam();
      const add = screen.getByRole('button', { name: '+ Nuevo equipo' });
      fireEvent.click(add);
      fireEvent.click(add);
      expect(card('Equipo 1')).toBeInTheDocument();
      expect(card('Equipo 2')).toBeInTheDocument();
      rename('Equipo 2', 2, 'Cuadrilla norte');
      expect(card('Cuadrilla norte')).toBeInTheDocument();
    });

    it('equipos con el mismo nombre o sin nombre bloquean con mensaje', async () => {
      renderWizard();
      await fillToTeam();
      addTeam();
      addTeam();
      rename('Equipo 2', 2, ' equipo 1 ');
      expect(teamErrors()).toHaveTextContent('Hay equipos con el mismo nombre');
      fireEvent.change(screen.getByRole('textbox', { name: 'Nombre del equipo 2' }), { target: { value: '' } });
      expect(teamErrors()).toHaveTextContent('Ponle nombre a cada equipo');
      expect(screen.getByRole('button', { name: 'Enviar a planeación' })).toBeDisabled();
    });

    it('un técnico en el proyecto sin equipo bloquea hasta darle uno; un equipo sin técnicos también', async () => {
      renderWizard();
      await fillToTeam();
      addTeam();
      addTeam();
      assignTo('Daniel Cruz', 'Equipo 1');
      expect(within(card('Equipo 1')).getByText('Daniel Cruz')).toBeInTheDocument();
      expect(teamErrors()).toHaveTextContent('El equipo Equipo 2 no tiene técnicos');
      expect(screen.getByRole('button', { name: 'Enviar a planeación' })).toBeDisabled();
      assignTo('Sofía Ramos', 'Equipo 2');
      expect(screen.getByRole('button', { name: 'Enviar a planeación' })).toBeEnabled();
    });

    it('«Quitar» elimina el equipo y deja a sus técnicos «Sin equipo» con su aviso', async () => {
      renderWizard();
      await fillToTeam();
      addTeam();
      addTeam();
      assignTo('Daniel Cruz', 'Equipo 2');
      fireEvent.click(screen.getByRole('button', { name: 'Quitar Equipo 2' }));
      expect(screen.queryByRole('group', { name: 'Equipo 2' })).toBeNull();
      expect(within(within(pool()).getByText('Daniel Cruz').closest('li')).getByText('Sin equipo')).toBeInTheDocument();
      expect(screen.getByText('1 técnico del proyecto sin equipo · Arrastra cada nombre a su equipo')).toBeInTheDocument();
      expect(teamErrors()).toHaveTextContent('Asigna un equipo a cada técnico');
      // El foco no se pierde: pasa a «+ Nuevo equipo».
      expect(screen.getByRole('button', { name: '+ Nuevo equipo' })).toHaveFocus();
    });

    it('«Quitar» de un equipo sin nombre usa «Nombre del equipo N» como etiqueta', async () => {
      renderWizard();
      await fillToTeam();
      addTeam();
      addTeam();
      rename('Equipo 2', 2, '   ');
      expect(screen.getByRole('button', { name: 'Quitar Nombre del equipo 2' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Quitar Equipo 1' })).toBeInTheDocument();
    });

    describe('menús sin nadie con el puesto', () => {
      const without = (...roles) => PEOPLE.map((p) => ({ ...p, roles: p.roles.filter((r) => !roles.includes(r)) }));

      it('sin planner de palas: pista bajo el menú y el aviso de elegir planner', async () => {
        mocks.repo.listCollaborators.mockResolvedValue(without('planner_palas'));
        renderWizard();
        await fillToTeam();
        const plan = screen.getByLabelText('Planner de palas');
        expect(optionsOf('Planner de palas')).toEqual(['Elige una persona']);
        expect(plan).toHaveAccessibleDescription('Nadie tiene el puesto de planner de palas. Asígnalo en Colaboradores.');
        expect(teamErrors()).toHaveTextContent('Elige un planner.');
        // Los demás menús sí tienen a alguien: sin pista (el coordinador solo dice «Opcional»).
        expect(screen.getByLabelText('Supervisor')).not.toHaveAccessibleDescription();
        expect(screen.getByLabelText('Coordinador')).toHaveAccessibleDescription('Opcional');
      });

      it('sin planner de mantenimiento ni supervisor: una pista en cada menú', async () => {
        mocks.repo.listCollaborators.mockResolvedValue(without('planner_mtto', 'supervisor'));
        renderWizard();
        await waitReady();
        choose('Servicio', 's-mtto');
        next();
        choose('Parque', 'f1');
        next();
        choose('Fecha de inicio', '2026-12-01');
        choose('Fecha de fin', '2027-01-15');
        await pickTurbines('WTG 01');
        next();
        expect(screen.getByText('Nadie tiene el puesto de planner de mantenimiento. Asígnalo en Colaboradores.')).toBeInTheDocument();
        expect(screen.getByLabelText('Supervisor')).toHaveAccessibleDescription('Nadie tiene el puesto de supervisor. Asígnalo en Colaboradores.');
      });

      it('sin coordinador: pista pero no bloquea (es opcional)', async () => {
        mocks.repo.listCollaborators.mockResolvedValue(without('coord_palas'));
        renderWizard();
        await fillAll();
        expect(screen.getByLabelText('Coordinador')).toHaveAccessibleDescription(
          'Opcional · Nadie tiene el puesto de coordinador. Asígnalo en Colaboradores.',
        );
        expect(screen.getByRole('button', { name: 'Enviar a planeación' })).toBeEnabled();
      });
    });
  });

  describe('enviar', () => {
    it('llama createProject con los datos del asistente (sin código), limpia el borrador y abre el detalle del devuelto', async () => {
      mocks.repo.createProject.mockResolvedValue({ id: 'otro-id', code: `PE-0170-${YY}` });
      render(
        <MemoryRouter initialEntries={['/operaciones/proyectos/nuevo']}>
          <Routes>
            <Route path="/operaciones/proyectos/nuevo" element={<ProjectWizardPage />} />
            <Route path="/operaciones/proyectos/otro-id" element={<p>detalle del devuelto</p>} />
          </Routes>
        </MemoryRouter>,
      );
      await fillAll();
      fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
      expect(await screen.findByText('detalle del devuelto')).toBeInTheDocument();
      expect(mocks.repo.createProject).toHaveBeenCalledWith({
        name: 'Reparación de palas · P.E. Sierra Norte', clientId: 'cl1', windFarmId: 'f1', serviceId: 's-rep',
        supervisorId: 'c1', plannerId: 'c2', coordinatorId: null, startDate: '2026-12-01', endDate: '2027-01-15', turbines: 2,
        turbineIds: ['w1', 'w2'], dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5], workDaysPerWeek: 5, workHoursPerWeek: 48,
        fieldApp: null, timeZone: 'America/Mexico_City',
        serviceLine: 'Palas', technicianIds: ['c3'], teams: [{ key: 'new-1', name: 'Equipo 1' }], technicianTeams: { c3: 'new-1' },
      }, { asDraft: false });
      // El código lo asigna la base: ya no se piden los códigos del año para mandarlo.
      expect(mocks.repo.listCodesForYear).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('vnd-draft:project-wizard')).toBeNull();
    });

    it('error de createProject muestra el banner con Reintentar y conserva el borrador', async () => {
      mocks.repo.createProject.mockRejectedValueOnce(new Error('permission denied')).mockResolvedValueOnce({ id: 'new-id', code: 'PE-0163-26' });
      renderWizard();
      await fillAll();
      fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
      expect(screen.getByLabelText('Supervisor')).toHaveValue('c1');
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      expect(await screen.findByText('detalle creado')).toBeInTheDocument();
    });

    it('no envía dos veces con doble clic', async () => {
      let resolve;
      mocks.repo.createProject.mockImplementation(() => new Promise((r) => { resolve = r; }));
      renderWizard();
      await fillAll();
      const btn = screen.getByRole('button', { name: 'Enviar a planeación' });
      fireEvent.click(btn);
      fireEvent.click(btn);
      await waitFor(() => expect(mocks.repo.createProject).toHaveBeenCalledTimes(1));
      await act(async () => resolve({ id: 'new-id', code: 'PE-0163-26' }));
      expect(mocks.repo.createProject).toHaveBeenCalledTimes(1);
    });
  });

  describe('modo edición', () => {
    const PID = '11111111-1111-4111-8111-111111111111';
    const EDIT_KEY = `vnd-draft:project-wizard-edit:${PID}`;
    const EDIT_DRAFT = {
      step: 'service', serviceId: 's-rep', parkId: 'f1', startDate: '2026-12-01', endDate: '2027-01-15', turbineIds: ['w1', 'w2'], ...WORKDAY,
      supervisorId: 'c1', plannerId: 'c2', coordinatorId: '', technicianIds: ['c3'], status: 'programado', code: 'PE-0150-26',
      // Nombre propio y cliente distinto al dueño del parque (proyecto legado): editar otra cosa no debe tocarlos.
      name: 'Supervisión Salvacon 2021', clientId: 'cl-legado', turbinesPlanned: '12',
      teams: [{ key: 't-1', id: 't-1', name: 'Equipo demo' }], technicianTeams: { c3: 't-1' },
    };
    const TWO_TEAMS = [{ key: 't-1', id: 't-1', name: 'Equipo demo' }, { key: 't-2', id: 't-2', name: 'Equipo norte' }];
    const goToTeamFromLocation = () => {
      next();
      next();
    };
    const goToTeam = () => {
      next();
      goToTeamFromLocation();
    };
    const renderEdit = () =>
      render(
        <MemoryRouter initialEntries={[`/operaciones/proyectos/${PID}/editar`]}>
          <Routes>
            <Route path="/operaciones/proyectos/:id/editar" element={<ProjectWizardPage mode="edit" />} />
            <Route path="/operaciones/proyectos/:id" element={<p>detalle del proyecto</p>} />
          </Routes>
        </MemoryRouter>,
      );

    beforeEach(() => {
      mocks.repo.getProjectDraft.mockResolvedValue(EDIT_DRAFT);
      mocks.repo.updateProject.mockResolvedValue(undefined);
    });

    it('modo edición llega lleno y guarda con updateProject', async () => {
      renderEdit();
      expect(await screen.findByLabelText('Servicio')).toHaveValue('Reparación de palas');
      expect(screen.getByRole('heading', { level: 1, name: 'Editar proyecto' })).toBeInTheDocument();
      expect(within(screen.getByRole('list', { name: 'Pasos' })).getAllByRole('listitem')[0]).toHaveTextContent('PE-0150-26');
      expect(screen.queryByText('El código definitivo se asigna al enviar.')).toBeNull();
      expect(mocks.repo.getProjectDraft).toHaveBeenCalledWith(PID);
      next();
      expect(screen.getByLabelText('Parque')).toHaveValue('P.E. Sierra Norte');
      next();
      expect(screen.getByLabelText('Fecha de inicio')).toHaveValue('2026-12-01');
      expect(await screen.findByRole('checkbox', { name: 'WTG 01' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'WTG 02' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'WTG 03' })).not.toBeChecked();
      next();
      expect(screen.getByLabelText('Supervisor')).toHaveValue('c1');
      expect(within(card('Equipo demo')).getByText('Daniel Cruz')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Quitar a Daniel Cruz del proyecto' }));
      assignTo('Sofía Ramos', 'Equipo demo');
      expect(screen.queryByRole('button', { name: 'Enviar a planeación' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
      // Sin cambio de servicio, parque ni aerogeneradores: nombre, cliente y WTG no se mandan (la base conserva los suyos).
      expect(mocks.repo.updateProject).toHaveBeenCalledWith(PID, {
        windFarmId: 'f1', serviceId: 's-rep', serviceLine: 'Palas', supervisorId: 'c1',
        plannerId: 'c2', coordinatorId: null, startDate: '2026-12-01', endDate: '2027-01-15', technicianIds: ['c4'],
        turbineIds: ['w1', 'w2'], dailyWorkMinutes: 576, workWeekdays: [1, 2, 3, 4, 5], workDaysPerWeek: 5, workHoursPerWeek: 48,
        fieldApp: null, timeZone: 'America/Mexico_City',
        teams: [{ key: 't-1', id: 't-1', name: 'Equipo demo' }], technicianTeams: { c4: 't-1' },
      });
      expect(mocks.repo.createProject).not.toHaveBeenCalled();
      expect(mocks.repo.listCodesForYear).not.toHaveBeenCalled();
      expect(nextProjectCode).not.toHaveBeenCalled();
      expect(localStorage.getItem(EDIT_KEY)).toBeNull();
    });

    it('con equipos: cada técnico está en su tarjeta, arrastrar cambia de equipo y se guarda', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, teams: TWO_TEAMS });
      renderEdit();
      await screen.findByLabelText('Servicio');
      goToTeam();
      expect(within(card('Equipo demo')).getByText('Daniel Cruz')).toBeInTheDocument();
      expect(card('Equipo norte')).toBeInTheDocument();
      assignTo('Sofía Ramos', 'Equipo demo');
      // Equipo norte sin técnicos bloquea; Daniel pasa a Equipo norte y Sofía se queda en Equipo demo.
      assignTo('Daniel Cruz', 'Equipo norte');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText('detalle del proyecto');
      expect(mocks.repo.updateProject).toHaveBeenCalledWith(
        PID,
        expect.objectContaining({ technicianIds: ['c3', 'c4'], technicianTeams: { c3: 't-2', c4: 't-1' }, teams: TWO_TEAMS }),
      );
    });

    it('guardar sin cambios manda los equipos y la asignación tal como estaban', async () => {
      renderEdit();
      await screen.findByLabelText('Servicio');
      goToTeam();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText('detalle del proyecto');
      expect(mocks.repo.updateProject.mock.calls[0][1]).toMatchObject({
        teams: [{ key: 't-1', id: 't-1', name: 'Equipo demo' }], technicianTeams: { c3: 't-1' },
      });
    });

    it('un técnico sin equipo bloquea Guardar con el aviso visible', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, teams: TWO_TEAMS });
      renderEdit();
      await screen.findByLabelText('Servicio');
      goToTeam();
      fireEvent.click(screen.getByRole('button', { name: 'Quitar Equipo demo' }));
      expect(teamErrors()).toHaveTextContent('Asigna un equipo a cada técnico');
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    });

    it('proyecto sin equipos: pide agregar uno y avisa de los técnicos sin equipo', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, teams: [], technicianTeams: {} });
      renderEdit();
      await screen.findByLabelText('Servicio');
      goToTeam();
      expect(screen.getByText('1 técnico del proyecto sin equipo · Arrastra cada nombre a su equipo')).toBeInTheDocument();
      expect(teamErrors()).toHaveTextContent('Agrega al menos un equipo');
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    });

    it('la persona guardada que ya no tiene el rol sigue seleccionada con «(sin el rol)»', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, supervisorId: 'c3', coordinatorId: 'c1' });
      renderEdit();
      await screen.findByLabelText('Servicio');
      goToTeam();
      expect(screen.getByLabelText('Supervisor')).toHaveValue('c3');
      expect(optionsOf('Supervisor')).toEqual(['Elige una persona', 'Ricardo Méndez', 'Daniel Cruz (sin el rol)']);
      expect(screen.getByLabelText('Coordinador')).toHaveValue('c1');
      expect(optionsOf('Coordinador')).toEqual(['Elige una persona', 'Ricardo Méndez (sin el rol)', 'Laura Soto']);
    });

    it('la persona guardada sin el rol sigue elegible aunque nadie tenga el puesto (con la pista)', async () => {
      mocks.repo.listCollaborators.mockResolvedValue(PEOPLE.map((p) => ({ ...p, roles: p.roles.filter((r) => r !== 'supervisor') })));
      renderEdit();
      await screen.findByLabelText('Servicio');
      goToTeam();
      expect(optionsOf('Supervisor')).toEqual(['Elige una persona', 'Ricardo Méndez (sin el rol)']);
      expect(screen.getByLabelText('Supervisor')).toHaveValue('c1');
      expect(screen.getByLabelText('Supervisor')).toHaveAccessibleDescription('Nadie tiene el puesto de supervisor. Asígnalo en Colaboradores.');
    });

    it('un equipo con daños asignados no se puede quitar y lo dice (singular y plural)', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({
        ...EDIT_DRAFT,
        teams: [{ ...TWO_TEAMS[0], damageCount: 1 }, { ...TWO_TEAMS[1], damageCount: 3 }, { key: 't-3', id: 't-3', name: 'Equipo sur', damageCount: 0 }],
      });
      renderEdit();
      await screen.findByLabelText('Servicio');
      goToTeam();
      const demo = screen.getByRole('button', { name: 'Quitar Equipo demo' });
      const norte = screen.getByRole('button', { name: 'Quitar Equipo norte' });
      expect(demo).toBeDisabled();
      expect(norte).toBeDisabled();
      expect(demo).toHaveAccessibleDescription('Tiene 1 daño asignado; no se puede quitar todavía.');
      expect(norte).toHaveAccessibleDescription('Tiene 3 daños asignados; no se puede quitar todavía.');
      expect(screen.getByRole('button', { name: 'Quitar Equipo sur' })).toBeEnabled();
    });

    it('los daños por equipo salen de la base, no del borrador local (que puede ser viejo)', async () => {
      const teams = [{ ...TWO_TEAMS[0], damageCount: 2 }];
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, teams });
      // Borrador local vigente (misma huella) guardado cuando el equipo aún no tenía daños.
      const local = { ...EDIT_DRAFT, teams: [{ ...TWO_TEAMS[0], damageCount: 0 }], step: 'team' };
      const { status: _s, code: _c, ...localDraft } = local;
      const { status: _s2, code: _c2, ...baseDraft } = { ...EDIT_DRAFT, teams };
      localStorage.setItem(
        EDIT_KEY,
        JSON.stringify({ version: 3, value: localDraft, savedAt: new Date().toISOString(), fingerprint: draftFingerprint(baseDraft) }),
      );
      renderEdit();
      expect(await screen.findByRole('button', { name: 'Quitar Equipo demo' })).toBeDisabled();
    });

    it('un seleccionado que no es técnico (o está inactivo) sigue en su equipo y se puede quitar', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({
        ...EDIT_DRAFT, teams: TWO_TEAMS, technicianIds: ['c3', 'c1', 'c-baja'], technicianTeams: { c3: 't-1', c1: 't-2', 'c-baja': 't-1' },
      });
      renderEdit();
      await screen.findByLabelText('Servicio');
      goToTeam();
      expect(within(card('Equipo norte')).getByText('Ricardo Méndez (no es técnico)')).toBeInTheDocument();
      expect(within(card('Equipo demo')).getByText('Colaborador inactivo')).toBeInTheDocument();
      // Un no técnico sin seleccionar no aparece en la lista.
      expect(within(pool()).queryByText(/Laura Soto/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Quitar a Ricardo Méndez del proyecto' }));
      expect(within(pool()).queryByText(/Ricardo Méndez/)).toBeNull();
      // La búsqueda filtra la lista, no las tarjetas.
      fireEvent.change(screen.getByPlaceholderText('Buscar técnico por nombre…'), { target: { value: 'Sofía' } });
      expect(within(pool()).getByText('Sofía Ramos')).toBeInTheDocument();
      expect(within(pool()).queryByText('Daniel Cruz')).toBeNull();
      expect(within(card('Equipo demo')).getByText('Daniel Cruz')).toBeInTheDocument();
    });

    it('editar solo fechas no renombra, no cambia el cliente ni reescribe el texto de WTG', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, turbinesPlanned: 'WTG 03, 07 y 12' });
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      next();
      choose('Fecha de fin', '2027-02-28');
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText('detalle del proyecto');
      const fields = mocks.repo.updateProject.mock.calls[0][1];
      expect(fields).toMatchObject({ endDate: '2027-02-28', windFarmId: 'f1', serviceId: 's-rep', turbineIds: ['w1', 'w2'] });
      ['name', 'clientId', 'turbines'].forEach((k) => expect(fields).not.toHaveProperty(k));
    });

    it('cambiar los aerogeneradores elegidos sí manda el número', async () => {
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      next();
      await pickTurbines('WTG 02', 'WTG 05', 'WTG 06');
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText('detalle del proyecto');
      const fields = mocks.repo.updateProject.mock.calls[0][1];
      expect(fields).toMatchObject({ turbines: 3, turbineIds: ['w1', 'w5', 'w6'] });
      ['name', 'clientId'].forEach((k) => expect(fields).not.toHaveProperty(k));
    });

    it('un aerogenerador con daños aparece bloqueado con su aviso; el error de la base al quitar se muestra', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, lockedTurbineIds: ['w2'] });
      mocks.repo.updateProject.mockRejectedValueOnce(new Error('No se puede quitar: tiene daños o capturas'));
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      next();
      const locked = await screen.findByRole('checkbox', { name: 'WTG 02' });
      expect(locked).toBeChecked();
      expect(locked).toBeDisabled();
      expect(locked).toHaveAccessibleDescription('No se puede quitar: tiene daños o capturas');
      expect(screen.getByRole('checkbox', { name: 'WTG 01' })).toBeEnabled();
      // La base sigue siendo la que impide quitarlo: su mensaje llega a la alerta.
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('No se puede quitar: tiene daños o capturas');
      // lockedTurbineIds solo se muestra: no se guarda.
      expect(mocks.repo.updateProject.mock.calls[0][1]).not.toHaveProperty('lockedTurbineIds');
    });

    it('con aerogeneradores bloqueados el parque no se puede cambiar (y lo dice)', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, lockedTurbineIds: ['w2'] });
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      const parkSelect = screen.getByLabelText('Parque');
      expect(parkSelect).toBeDisabled();
      expect(parkSelect).toHaveAccessibleDescription('No se puede cambiar el parque: hay aerogeneradores con daños o capturas');
    });

    it('sin aerogeneradores bloqueados el parque se puede cambiar', async () => {
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      expect(screen.getByLabelText('Parque')).toBeEnabled();
      expect(screen.queryByText('No se puede cambiar el parque: hay aerogeneradores con daños o capturas')).toBeNull();
    });

    it('un bloqueado que faltara en los elegidos se marca según los elegidos y al guardar se agrega igual', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, turbineIds: ['w1'], lockedTurbineIds: ['w2'] });
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      next();
      const locked = await screen.findByRole('checkbox', { name: 'WTG 02' });
      expect(locked).not.toBeChecked();
      expect(locked).toBeDisabled();
      expect(screen.getByText('1 de 32 elegidos')).toBeInTheDocument();
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText('detalle del proyecto');
      expect(mocks.repo.updateProject.mock.calls[0][1].turbineIds).toEqual(['w1', 'w2']);
    });

    it('proyecto sin aerogeneradores del proyecto (legado): no preselecciona y pide elegirlos', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, turbineIds: [] });
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      next();
      const box = await screen.findByRole('group', { name: 'Aerogeneradores del proyecto' });
      await waitFor(() => expect(within(box).getAllByRole('checkbox')).toHaveLength(32));
      expect(within(box).getAllByRole('checkbox').some((c) => c.checked)).toBe(false);
      expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
    });

    it('cambiar el parque genera nombre nuevo y toma el cliente del parque', async () => {
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      choose('Parque', 'f2');
      next();
      await pickTurbines('WTG 01');
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText('detalle del proyecto');
      expect(mocks.repo.updateProject.mock.calls[0][1]).toMatchObject({
        name: 'Reparación de palas · P.E. Altiplano', clientId: 'cl2', windFarmId: 'f2',
      });
    });

    it('cambiar solo el servicio genera nombre nuevo y conserva el cliente', async () => {
      renderEdit();
      await screen.findByLabelText('Servicio');
      choose('Servicio', 's-mtto');
      goToTeam();
      choose('Planner de mantenimiento', 'c2');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText('detalle del proyecto');
      const fields = mocks.repo.updateProject.mock.calls[0][1];
      expect(fields).toMatchObject({ name: 'Mantenimiento correctivo · P.E. Sierra Norte', serviceId: 's-mtto' });
      expect(fields).not.toHaveProperty('clientId');
    });

    it('un proyecto devuelto por comercial muestra el motivo y no lo manda al guardar', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, returnReason: 'Falta firma', workflowState: 'EN_PLANEACION' });
      renderEdit();
      expect(await screen.findByText('Devuelto por comercial: Falta firma')).toBeInTheDocument();
      next();
      next();
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await screen.findByText('detalle del proyecto');
      const fields = mocks.repo.updateProject.mock.calls[0][1];
      ['returnReason', 'workflowState'].forEach((k) => expect(fields).not.toHaveProperty(k));
    });

    it('un motivo que no es devolución comercial (p. ej. pausa, flujo APROBADO) no muestra el aviso', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, returnReason: 'clima', workflowState: 'APROBADO' });
      renderEdit();
      await screen.findByLabelText('Servicio');
      expect(screen.queryByText(/Devuelto por comercial/)).toBeNull();
    });

    it('sin motivo de devolución no muestra el aviso', async () => {
      renderEdit();
      await screen.findByLabelText('Servicio');
      expect(screen.queryByText(/Devuelto por comercial/)).toBeNull();
    });

    it('proyecto concluido por URL directa', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, status: 'finalizado' });
      renderEdit();
      expect(await screen.findByText('Este proyecto está concluido y no se puede editar.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
      expect(screen.queryByLabelText('Servicio')).toBeNull();
      expect(screen.getByRole('link', { name: /Volver al proyecto/ })).toHaveAttribute('href', `/operaciones/proyectos/${PID}`);
    });

    it('proyecto inexistente: "no encontrado", nunca un asistente vacío', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue(null);
      renderEdit();
      expect(await screen.findByText('No encontramos este proyecto.')).toBeInTheDocument();
      expect(screen.queryByLabelText('Servicio')).toBeNull();
    });

    it('error al leer el proyecto: banner con Reintentar, sin asistente vacío', async () => {
      mocks.repo.getProjectDraft.mockRejectedValueOnce(new Error('permission denied')).mockResolvedValueOnce(EDIT_DRAFT);
      renderEdit();
      expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
      expect(screen.queryByLabelText('Servicio')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      expect(await screen.findByLabelText('Servicio')).toHaveValue('Reparación de palas');
    });

    it('error de updateProject muestra el banner y no navega', async () => {
      mocks.repo.updateProject.mockRejectedValueOnce(new Error('Proyecto concluido: no se puede editar'));
      renderEdit();
      await screen.findByLabelText('Servicio');
      next();
      next();
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/Proyecto concluido/);
      expect(screen.queryByText('detalle del proyecto')).toBeNull();
    });

    describe('autoguardado en edición', () => {
      beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
      afterEach(() => vi.useRealTimers());

      it('usa su propia clave y no mezcla con el borrador de alta', async () => {
        localStorage.setItem('vnd-draft:project-wizard', JSON.stringify({ version: 1, value: { ...INITIAL_DRAFT, serviceId: 's-mtto' } }));
        renderEdit();
        expect(await screen.findByLabelText('Servicio')).toHaveValue('Reparación de palas');
        next();
        choose('Parque', 'f2');
        await act(async () => { await vi.advanceTimersByTimeAsync(600); });
        expect(JSON.parse(localStorage.getItem(EDIT_KEY)).value.parkId).toBe('f2');
        expect(JSON.parse(localStorage.getItem('vnd-draft:project-wizard')).value.serviceId).toBe('s-mtto');
      });

      // Deja guardado un borrador de edición con el parque cambiado a f2 (huella del EDIT_DRAFT actual).
      const leaveLocalEdit = async () => {
        const first = renderEdit();
        await screen.findByLabelText('Servicio');
        next();
        choose('Parque', 'f2');
        await act(async () => { await vi.advanceTimersByTimeAsync(600); });
        expect(JSON.parse(localStorage.getItem(EDIT_KEY)).value.parkId).toBe('f2');
        first.unmount();
      };

      it('borrador local viejo y el proyecto cambió en la base: carga los datos actuales y avisa', async () => {
        await leaveLocalEdit();
        mocks.repo.getProjectDraft.mockResolvedValue({ ...EDIT_DRAFT, endDate: '2027-02-01' });
        renderEdit();
        expect(await screen.findByText('El proyecto cambió desde tu última edición; se cargaron los datos actuales.')).toBeInTheDocument();
        expect(localStorage.getItem(EDIT_KEY)).toBeNull(); // el borrador viejo se descarta
        next();
        expect(screen.getByLabelText('Parque')).toHaveValue('P.E. Sierra Norte');
        next();
        expect(screen.getByLabelText('Fecha de fin')).toHaveValue('2027-02-01');
        fireEvent.click(screen.getByRole('checkbox', { name: 'Sábado' }));
        await act(async () => { await vi.advanceTimersByTimeAsync(600); });
        const stored = JSON.parse(localStorage.getItem(EDIT_KEY)); // se reemplaza con la huella nueva
        expect(stored.value).toMatchObject({ parkId: 'f1', endDate: '2027-02-01', workWeekdays: [1, 2, 3, 4, 5, 6] });
        expect(screen.queryByText('Se recuperaron tus cambios sin guardar.')).toBeNull();
      });

      it('borrador local vigente: recupera los cambios y Descartar vuelve a los datos de la base', async () => {
        await leaveLocalEdit();
        renderEdit();
        expect(await screen.findByText('Se recuperaron tus cambios sin guardar.')).toBeInTheDocument();
        expect(screen.getByLabelText('Parque')).toHaveValue('P.E. Altiplano');
        fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
        expect(screen.queryByText('Se recuperaron tus cambios sin guardar.')).toBeNull();
        expect(localStorage.getItem(EDIT_KEY)).toBeNull();
        expect(screen.getByLabelText('Servicio')).toHaveValue('Reparación de palas');
        next();
        expect(screen.getByLabelText('Parque')).toHaveValue('P.E. Sierra Norte');
      });

      it('Cancelar vuelve al proyecto y borra el borrador de edición', async () => {
        await leaveLocalEdit();
        renderEdit();
        await screen.findByText('Se recuperaron tus cambios sin guardar.');
        fireEvent.click(screen.getByRole('link', { name: 'Cancelar' }));
        expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
        expect(localStorage.getItem(EDIT_KEY)).toBeNull();
        expect(mocks.repo.updateProject).not.toHaveBeenCalled();
      });

      it('el alta no muestra Cancelar ni avisos de recuperación', async () => {
        renderWizard();
        await waitReady();
        expect(screen.queryByRole('link', { name: 'Cancelar' })).toBeNull();
        expect(screen.queryByText('Se recuperaron tus cambios sin guardar.')).toBeNull();
      });
    });
  });

  describe('paso 5 «Daños» (línea Palas)', () => {
    const PID = '22222222-2222-4222-8222-222222222222';
    const EDIT_KEY = `vnd-draft:project-wizard-edit:${PID}`;
    const SAVED = {
      step: 'service', serviceId: 's-rep', parkId: 'f1', startDate: '2026-12-01', endDate: '2027-01-15', turbineIds: ['w1', 'w2'], ...WORKDAY,
      supervisorId: 'c1', plannerId: 'c2', coordinatorId: '', technicianIds: ['c3'], status: 'programado', code: 'PE-0170-26',
      name: 'Reparación de palas · P.E. Sierra Norte', clientId: 'cl1', turbinesPlanned: '12',
      teams: [{ key: 't-1', id: 't-1', name: 'Equipo demo' }], technicianTeams: { c3: 't-1' },
    };
    const DAMAGE = {
      id: 'd1', repairNumber: 1, turbineId: 't1', turbineName: 'WTG 01', bladePosition: 'A', locationId: 'l1', locationCode: 'Root-LE',
      damageTypeId: 'ty1', damageTypeName: 'Erosión', familyCode: 'ER', severity: 3, lengthMm: 120, widthMm: 40, radiusStartMm: null,
      radiusEndMm: null, teamId: 't-1', teamName: 'Equipo demo', status: 'pendiente', hasFieldWork: false, photoCount: 0,
      sourceFindingId: null, createdAt: '2026-12-01',
    };
    const cards = () => within(screen.getByRole('list', { name: 'Pasos' })).getAllByRole('listitem');
    // Muestra la URL actual para comprobar a dónde lleva cada botón.
    const Where = () => {
      const { pathname, search } = useLocation();
      return <output data-testid="where">{`${pathname}${search}`}</output>;
    };
    const renderAt = (url) =>
      render(
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/operaciones/proyectos/nuevo" element={<ProjectWizardPage />} />
            <Route path="/operaciones/proyectos/:id/editar" element={<ProjectWizardPage mode="edit" />} />
            <Route path="/operaciones/proyectos/:id" element={<p>detalle del proyecto</p>} />
          </Routes>
          <Where />
        </MemoryRouter>,
      );
    const where = () => screen.getByTestId('where').textContent;
    const damagesStep = () => screen.findByText('Sin daños en este proyecto');

    beforeEach(() => {
      mocks.repo.getProjectDraft.mockResolvedValue(SAVED);
      mocks.repo.updateProject.mockResolvedValue(undefined);
    });

    it('Palas tiene 5 tarjetas con «5. Daños»; Mantenimiento se queda con 4', async () => {
      renderAt('/operaciones/proyectos/nuevo');
      await waitReady();
      expect(cards()).toHaveLength(4);
      choose('Servicio', 's-rep');
      expect(cards()).toHaveLength(5);
      expect(cards()[4]).toHaveTextContent('5. Daños');
      expect(cards()[4]).toHaveTextContent('Sin capturar');
      choose('Servicio', 's-mtto');
      expect(cards()).toHaveLength(4);
      expect(screen.queryByRole('button', { name: '5. Daños' })).toBeNull();
    });

    it('Mantenimiento: el paso 4 conserva «Enviar a planeación» sin botón secundario', async () => {
      renderAt('/operaciones/proyectos/nuevo');
      await waitReady();
      choose('Servicio', 's-mtto');
      next();
      choose('Parque', 'f1');
      next();
      choose('Fecha de inicio', '2026-12-01');
      choose('Fecha de fin', '2027-01-15');
      await pickTurbines('WTG 01');
      next();
      expect(screen.getByRole('button', { name: 'Enviar a planeación' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Guardar y seguir con daños' })).toBeNull();
    });

    it('alta: la tarjeta 5 no abre (aún no hay proyecto) y lo avisa', async () => {
      renderAt('/operaciones/proyectos/nuevo');
      await fillAll();
      fireEvent.click(screen.getByRole('button', { name: '5. Daños' }));
      expect(screen.getByText('Guarda los cambios para capturar daños')).toHaveAttribute('role', 'status');
      expect(screen.getByLabelText('Supervisor')).toBeInTheDocument();
      expect(mocks.damages.listDamages).not.toHaveBeenCalled();
    });

    it('alta: «Guardar y seguir con daños» crea una vez, limpia el borrador y abre el paso 5 del proyecto creado', async () => {
      mocks.repo.createProject.mockResolvedValue({ id: PID, code: 'PE-0170-26' });
      renderAt('/operaciones/proyectos/nuevo');
      await fillAll();
      const secondary = screen.getByRole('button', { name: 'Enviar a planeación' });
      expect(secondary).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir con daños' }));
      expect(await damagesStep()).toBeInTheDocument();
      expect(mocks.repo.createProject).toHaveBeenCalledTimes(1);
      expect(mocks.repo.createProject).toHaveBeenCalledWith(expect.objectContaining({ serviceLine: 'Palas' }), { asDraft: true });
      expect(mocks.repo.createProject.mock.calls[0][0]).not.toHaveProperty('code');
      expect(where()).toBe(`/operaciones/proyectos/${PID}/editar?paso=danos`);
      expect(localStorage.getItem('vnd-draft:project-wizard')).toBeNull();
      expect(mocks.repo.getProjectDraft).toHaveBeenCalledWith(PID);
      expect(mocks.damages.listDamages).toHaveBeenCalledWith(PID);
      expect(within(cards()[4]).getByText('Paso activo')).toBeInTheDocument();
      expect(cards()[4]).toHaveTextContent('Capturando daños');
    });

    it('alta: error al crear muestra la alerta, conserva el borrador y «Reintentar» crea una sola vez y sigue al paso 5', async () => {
      mocks.repo.createProject.mockRejectedValueOnce(new Error('permission denied')).mockResolvedValueOnce({ id: PID, code: 'PE-0170-26' });
      renderAt('/operaciones/proyectos/nuevo');
      await fillAll();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir con daños' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/);
      expect(screen.getByLabelText('Supervisor')).toHaveValue('c1');
      expect(where()).toBe('/operaciones/proyectos/nuevo');
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      // Mientras se reintenta, ni la alerta ni el botón principal permiten otro envío.
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
      expect(await damagesStep()).toBeInTheDocument();
      expect(mocks.repo.createProject).toHaveBeenCalledTimes(2);
      expect(where()).toBe(`/operaciones/proyectos/${PID}/editar?paso=danos`);
    });

    it('alta: doble clic en «Guardar y seguir con daños» no crea dos proyectos', async () => {
      let resolve;
      mocks.repo.createProject.mockImplementation(() => new Promise((r) => { resolve = r; }));
      renderAt('/operaciones/proyectos/nuevo');
      await fillAll();
      const btn = screen.getByRole('button', { name: 'Guardar y seguir con daños' });
      fireEvent.click(btn);
      fireEvent.click(btn);
      await waitFor(() => expect(mocks.repo.createProject).toHaveBeenCalledTimes(1));
      await act(async () => resolve({ id: PID, code: 'PE-0170-26' }));
      expect(await damagesStep()).toBeInTheDocument();
      expect(mocks.repo.createProject).toHaveBeenCalledTimes(1);
    });

    it('alta: «Enviar a planeación» (secundario) sigue creando y yendo al detalle', async () => {
      mocks.repo.createProject.mockResolvedValue({ id: PID, code: 'PE-0170-26' });
      renderAt('/operaciones/proyectos/nuevo');
      await fillAll();
      fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
      expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
      expect(where()).toBe(`/operaciones/proyectos/${PID}`);
      expect(mocks.repo.createProject).toHaveBeenCalledTimes(1);
    });

    it('edición: «Guardar y seguir con daños» guarda, relee el proyecto y muestra el paso 5', async () => {
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      next();
      next();
      choose('Fecha de fin', '2027-02-28');
      next();
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
      // Lo guardado es la nueva base del borrador.
      mocks.repo.getProjectDraft.mockResolvedValue({ ...SAVED, endDate: '2027-02-28' });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir con daños' }));
      expect(await damagesStep()).toBeInTheDocument();
      expect(mocks.repo.updateProject).toHaveBeenCalledTimes(1);
      expect(mocks.repo.updateProject.mock.calls[0][1]).toMatchObject({ endDate: '2027-02-28' });
      expect(mocks.repo.getProjectDraft).toHaveBeenCalledTimes(2);
      // El router aplica el cambio de URL como transición: puede llegar después del paso 5.
      await waitFor(() => expect(where()).toBe(`/operaciones/proyectos/${PID}/editar?paso=danos`));
      expect(localStorage.getItem(EDIT_KEY)).toBeNull();
      // Sin cambios pendientes: volver al paso 4 y regresar a la tarjeta 5 sí se puede.
      fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
      expect(await screen.findByLabelText('Supervisor')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '5. Daños' }));
      expect(await damagesStep()).toBeInTheDocument();
    });

    it('alta Palas: «Guardar y seguir con daños» crea como borrador (asDraft: true) y no lo termina todavía', async () => {
      mocks.repo.createProject.mockResolvedValue({ id: PID, code: 'PE-0170-26' });
      renderAt('/operaciones/proyectos/nuevo');
      await fillAll();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir con daños' }));
      expect(await damagesStep()).toBeInTheDocument();
      expect(mocks.repo.createProject).toHaveBeenCalledWith(expect.objectContaining({ serviceLine: 'Palas' }), { asDraft: true });
      expect(mocks.repo.finishDraft).not.toHaveBeenCalled();
    });

    it('alta Palas: el secundario «Enviar a planeación» crea sin borrador (asDraft: false), sin finishDraft, y va al detalle', async () => {
      mocks.repo.createProject.mockResolvedValue({ id: PID, code: 'PE-0170-26' });
      renderAt('/operaciones/proyectos/nuevo');
      await fillAll();
      fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
      expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
      expect(mocks.repo.createProject).toHaveBeenCalledWith(expect.anything(), { asDraft: false });
      expect(mocks.repo.finishDraft).not.toHaveBeenCalled();
    });

    it('alta Mantenimiento: crea con asDraft: false y no llama finishDraft', async () => {
      mocks.repo.createProject.mockResolvedValue({ id: PID, code: 'PE-0170-26' });
      renderAt('/operaciones/proyectos/nuevo');
      await waitReady();
      choose('Servicio', 's-mtto');
      next();
      choose('Parque', 'f1');
      next();
      choose('Fecha de inicio', '2026-12-01');
      choose('Fecha de fin', '2027-01-15');
      await pickTurbines('WTG 01');
      next();
      choose('Supervisor', 'c1');
      choose('Planner de mantenimiento', 'c2');
      addTeam();
      assignTo('Daniel Cruz', 'Equipo 1');
      fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
      expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
      expect(mocks.repo.createProject).toHaveBeenCalledWith(expect.anything(), { asDraft: false });
      expect(mocks.repo.finishDraft).not.toHaveBeenCalled();
    });

    describe('edición de un borrador', () => {
      const DRAFT = { ...SAVED, status: 'planificacion', workflowState: 'BORRADOR' };
      beforeEach(() => {
        mocks.repo.getProjectDraft.mockResolvedValue(DRAFT);
        mocks.repo.finishDraft.mockResolvedValue(undefined);
      });

      it('el secundario del paso 4 dice «Enviar a planeación»: guarda y termina el borrador', async () => {
        renderAt(`/operaciones/proyectos/${PID}/editar`);
        await screen.findByLabelText('Servicio');
        next();
        next();
        next();
        expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Enviar a planeación' }));
        expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
        expect(mocks.repo.updateProject).toHaveBeenCalledTimes(1);
        expect(mocks.repo.finishDraft).toHaveBeenCalledWith(PID);
      });

      it('«Guardar y seguir con daños» guarda sin terminar el borrador', async () => {
        renderAt(`/operaciones/proyectos/${PID}/editar`);
        await screen.findByLabelText('Servicio');
        next();
        next();
        choose('Fecha de fin', '2027-02-28');
        next();
        mocks.repo.getProjectDraft.mockResolvedValue({ ...DRAFT, endDate: '2027-02-28' });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir con daños' }));
        expect(await damagesStep()).toBeInTheDocument();
        expect(mocks.repo.updateProject).toHaveBeenCalledTimes(1);
        expect(mocks.repo.finishDraft).not.toHaveBeenCalled();
      });

      it('«Terminar» en el paso 5 llama finishDraft(id) y va al detalle', async () => {
        renderAt(`/operaciones/proyectos/${PID}/editar?paso=danos`);
        await damagesStep();
        fireEvent.click(screen.getByRole('button', { name: 'Terminar' }));
        expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
        expect(mocks.repo.finishDraft).toHaveBeenCalledWith(PID);
        expect(where()).toBe(`/operaciones/proyectos/${PID}`);
      });

      it('si finishDraft falla, «Terminar» muestra el error y se queda en el paso 5', async () => {
        mocks.repo.finishDraft.mockRejectedValue(new Error('sin permiso'));
        renderAt(`/operaciones/proyectos/${PID}/editar?paso=danos`);
        await damagesStep();
        fireEvent.click(screen.getByRole('button', { name: 'Terminar' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(/sin permiso/);
        expect(where()).toBe(`/operaciones/proyectos/${PID}/editar?paso=danos`);
      });
    });

    it('edición de un proyecto en planeación: el secundario sigue «Guardar cambios» y no llama finishDraft', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...SAVED, status: 'planificacion', workflowState: 'EN_PLANEACION' });
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      next();
      next();
      next();
      expect(screen.queryByRole('button', { name: 'Enviar a planeación' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
      expect(mocks.repo.finishDraft).not.toHaveBeenCalled();
    });

    it('edición: «Guardar cambios» (secundario) guarda y va al detalle como siempre', async () => {
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      next();
      next();
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
      expect(mocks.repo.updateProject).toHaveBeenCalledTimes(1);
    });

    it('edición: error al guardar y seguir muestra la alerta, no abre el paso 5 y conserva los cambios', async () => {
      mocks.repo.updateProject.mockRejectedValueOnce(new Error('Proyecto concluido: no se puede editar'));
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      next();
      next();
      choose('Fecha de fin', '2027-02-28');
      next();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir con daños' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/Proyecto concluido/);
      expect(screen.queryByText('Sin daños en este proyecto')).toBeNull();
      expect(mocks.repo.getProjectDraft).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Editar Fechas y alcance' }));
      expect(screen.getByLabelText('Fecha de fin')).toHaveValue('2027-02-28');
    });

    it('edición sin cambios: la tarjeta 5 se abre directo', async () => {
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      fireEvent.click(screen.getByRole('button', { name: '5. Daños' }));
      expect(await damagesStep()).toBeInTheDocument();
      expect(mocks.repo.updateProject).not.toHaveBeenCalled();
    });

    it('edición con cambios sin guardar: la tarjeta 5 no abre y avisa', async () => {
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      next();
      choose('Parque', 'f2');
      fireEvent.click(screen.getByRole('button', { name: '5. Daños' }));
      expect(screen.getByText('Guarda los cambios para capturar daños')).toHaveAttribute('role', 'status');
      expect(screen.getByLabelText('Parque')).toHaveValue('P.E. Altiplano');
      expect(screen.queryByText('Sin daños en este proyecto')).toBeNull();
      // Al moverse a otro paso el aviso se va.
      next();
      expect(screen.queryByText('Guarda los cambios para capturar daños')).toBeNull();
    });

    it('abrir /editar?paso=danos muestra el paso 5 y «Terminar» lleva al detalle sin dejar borrador', async () => {
      renderAt(`/operaciones/proyectos/${PID}/editar?paso=danos`);
      expect(await damagesStep()).toBeInTheDocument();
      expect(screen.queryByLabelText('Servicio')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
      expect(await screen.findByLabelText('Supervisor')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '5. Daños' }));
      await damagesStep();
      fireEvent.click(screen.getByRole('button', { name: 'Terminar' }));
      expect(await screen.findByText('detalle del proyecto')).toBeInTheDocument();
      expect(where()).toBe(`/operaciones/proyectos/${PID}`);
      expect(localStorage.getItem(EDIT_KEY)).toBeNull();
    });

    it('tarjeta 5: «Capturando daños» activa; «{{n}} daños» o «Sin daños» al salir', async () => {
      mocks.damages.listDamages.mockResolvedValue([DAMAGE, { ...DAMAGE, id: 'd2', repairNumber: 2 }]);
      const first = renderAt(`/operaciones/proyectos/${PID}/editar?paso=danos`);
      expect(await screen.findByText('2 daños')).toBeInTheDocument();
      expect(cards()[4]).toHaveTextContent('Capturando daños');
      fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
      await screen.findByLabelText('Supervisor');
      expect(cards()[4].querySelector('p').textContent).toBe('2 daños');
      first.unmount();
      localStorage.clear();

      mocks.damages.listDamages.mockResolvedValue([]);
      renderAt(`/operaciones/proyectos/${PID}/editar?paso=danos`);
      await damagesStep();
      fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
      await screen.findByLabelText('Supervisor');
      expect(cards()[4].querySelector('p').textContent).toBe('Sin daños');
    });

    it('?paso=danos en un proyecto de Mantenimiento abre el paso 1 con 4 tarjetas', async () => {
      mocks.repo.getProjectDraft.mockResolvedValue({ ...SAVED, serviceId: 's-mtto' });
      renderAt(`/operaciones/proyectos/${PID}/editar?paso=danos`);
      expect(await screen.findByLabelText('Servicio')).toHaveValue('Mantenimiento correctivo');
      expect(cards()).toHaveLength(4);
      expect(mocks.damages.listDamages).not.toHaveBeenCalled();
    });

    it('comercial en un proyecto de Palas: 4 tarjetas, «Enviar a planeación» principal y sin botón secundario', async () => {
      mocks.perm.realRoleKey = 'commercial';
      renderAt('/operaciones/proyectos/nuevo');
      await fillAll();
      expect(cards()).toHaveLength(4);
      expect(screen.queryByRole('button', { name: '5. Daños' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Enviar a planeación' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Guardar y seguir con daños' })).toBeNull();
    });

    it('comercial en edición no consulta daños ni ofrece el paso 5', async () => {
      mocks.perm.realRoleKey = 'planner_mtto';
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      expect(cards()).toHaveLength(4);
      expect(mocks.damages.listDamages).not.toHaveBeenCalled();
      expect(mocks.damages.getPermissions).not.toHaveBeenCalled();
    });

    it('coord_palas y planner_palas conservan los 5 pasos', async () => {
      mocks.perm.realRoleKey = 'coord_palas';
      renderAt('/operaciones/proyectos/nuevo');
      await waitReady();
      choose('Servicio', 's-rep');
      expect(cards()).toHaveLength(5);
    });

    it('edición: si la base dice que no gestiona los daños del proyecto, se quita el paso 5', async () => {
      mocks.damages.getPermissions.mockResolvedValue({ canManage: false, canRead: true });
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      await waitFor(() => expect(cards()).toHaveLength(4));
      expect(mocks.damages.getPermissions).toHaveBeenCalledWith(PID);
    });

    it('edición: la tarjeta 5 muestra «{n} daños» antes de abrir el paso (una sola lectura)', async () => {
      mocks.damages.listDamages.mockResolvedValue([DAMAGE, { ...DAMAGE, id: 'd2', repairNumber: 2 }]);
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      await waitFor(() => expect(cards()[4]).toHaveTextContent('2 daños'));
      expect(mocks.damages.listDamages).toHaveBeenCalledTimes(1);
      expect(mocks.damages.listDamages).toHaveBeenCalledWith(PID);
    });

    it('edición: sin daños la tarjeta 5 dice «Sin daños»; si la lectura falla queda «Sin capturar»', async () => {
      const first = renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      await waitFor(() => expect(cards()[4]).toHaveTextContent('Sin daños'));
      first.unmount();
      localStorage.clear();
      mocks.damages.listDamages.mockRejectedValue(new Error('sin red'));
      renderAt(`/operaciones/proyectos/${PID}/editar`);
      await screen.findByLabelText('Servicio');
      await waitFor(() => expect(mocks.damages.listDamages).toHaveBeenCalledTimes(2));
      expect(cards()[4]).toHaveTextContent('Sin capturar');
    });

    it('recargar con cambios sin guardar recuperados no abre el paso 5 con datos viejos (queda en el paso 4)', async () => {
      const { status: _s, code: _c, ...base } = SAVED;
      localStorage.setItem(
        EDIT_KEY,
        JSON.stringify({ version: 3, value: { ...base, endDate: '2027-03-01', step: 'damages' }, savedAt: new Date().toISOString(), fingerprint: draftFingerprint(base) }),
      );
      renderAt(`/operaciones/proyectos/${PID}/editar?paso=danos`);
      expect(await screen.findByLabelText('Supervisor')).toBeInTheDocument();
      expect(screen.getByText('Se recuperaron tus cambios sin guardar.')).toBeInTheDocument();
      expect(screen.queryByText('Sin daños en este proyecto')).toBeNull();
    });
  });

  it('error al cargar los catálogos muestra el banner con Reintentar', async () => {
    mocks.repo.listParks.mockRejectedValueOnce(new Error('sin conexión con la base'));
    renderWizard();
    expect(await screen.findByRole('alert')).toHaveTextContent(/sin conexión con la base/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByLabelText('Servicio')).toBeInTheDocument();
  });
});
