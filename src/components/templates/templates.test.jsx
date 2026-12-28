import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@/i18n/i18n';
import ListTemplate from './ListTemplate';
import DetailTemplate from './DetailTemplate';
import WizardTemplate from './WizardTemplate';
import DashboardTemplate from './DashboardTemplate';
import ReviewQueueTemplate from './ReviewQueueTemplate';
import TreeBrowserTemplate from './TreeBrowserTemplate';

describe('ListTemplate', () => {
  it('renderiza encabezado, banner, filtros y contenido', () => {
    render(
      <ListTemplate header={{ title: 'Proyectos', actions: <button>Nuevo</button> }} banner={<p>aviso</p>} filters={<p>filtros</p>}>
        <p>tabla</p>
      </ListTemplate>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Proyectos' })).toBeInTheDocument();
    ['Nuevo', 'aviso', 'filtros', 'tabla'].forEach((t) => expect(screen.getByText(t)).toBeInTheDocument());
  });
});

describe('DetailTemplate', () => {
  const tabs = [{ id: 'info', label: 'Información' }, { id: 'diarios', label: 'Reportes diarios', badge: '2' }];
  const setup = (onTab = () => {}) =>
    render(
      <DetailTemplate header={<h1>PE-0821-26</h1>} stepper={<p>stepper</p>} tabs={tabs} activeTab="info" onTab={onTab} aside={<p>lateral</p>}>
        <p>contenido de info</p>
      </DetailTemplate>,
    );

  it('sin panel lateral no reserva la columna de 320px; con panel sí', () => {
    const { container, unmount } = render(
      <DetailTemplate header={<h1>x</h1>} tabs={tabs} activeTab="info" onTab={() => {}}><p>c</p></DetailTemplate>,
    );
    expect(container.querySelector('aside')).toBeNull();
    expect(container.innerHTML).not.toContain('320px');
    unmount();
    const r = setup();
    expect(r.container.innerHTML).toContain('320px');
  });

  it('renderiza encabezado, stepper, panel lateral y el contenido de la pestaña activa', () => {
    setup();
    ['PE-0821-26', 'stepper', 'lateral', 'contenido de info'].forEach((t) => expect(screen.getByText(t)).toBeInTheDocument());
  });

  it('las pestañas son un tablist con la activa seleccionada y badge', () => {
    setup();
    expect(screen.getByRole('tab', { name: /Información/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Reportes diarios/ })).toHaveTextContent('2');
  });

  it('cambiar de pestaña llama onTab (clic y flecha derecha)', () => {
    const onTab = vi.fn();
    setup(onTab);
    const info = screen.getByRole('tab', { name: /Información/ });
    info.focus();
    fireEvent.keyDown(info, { key: 'ArrowRight' });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Reportes diarios/ }));
    expect(onTab).toHaveBeenCalledWith('diarios');
  });
});

describe('WizardTemplate', () => {
  const steps = [
    { id: 's1', label: 'Servicio y línea', detail: 'PE-0163-26 • Reparación de palas' },
    { id: 's2', label: 'Ubicación', detail: 'Parque ARRIAGA • Cliente: —' },
    { id: 's3', label: 'Fechas', detail: '' },
    { id: 's4', label: 'Equipo', detail: '2 equipos • 3 técnicos', activeDetail: 'Asignando personal y equipos' },
  ];
  const setup = (over = {}) =>
    render(
      <WizardTemplate
        steps={steps} current="s2" onStep={() => {}} onBack={() => {}} onNext={() => {}}
        autosave={<span>guardado</span>} {...over}
      >
        <p>paso dos</p>
      </WizardTemplate>,
    );
  const items = () => within(screen.getByRole('list', { name: 'Pasos' })).getAllByRole('listitem');

  it('marca el paso actual con aria-current y muestra el contenido; sin panel «Resumen»', () => {
    setup();
    const list = screen.getByRole('list', { name: 'Pasos' });
    expect(within(list).getByRole('button', { name: /2\. Ubicación/ })).toHaveAttribute('aria-current', 'step');
    expect(within(list).getByRole('button', { name: /3\. Fechas/ })).not.toHaveAttribute('aria-current');
    expect(screen.getByText('paso dos')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Resumen' })).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('cada tarjeta lleva su etiqueta de estado: Completado, Paso activo o Pendiente', () => {
    setup();
    const [one, two, three, four] = items();
    expect(within(one).getByText('Completado')).toBeInTheDocument();
    expect(within(two).getByText('Paso activo')).toBeInTheDocument();
    expect(within(three).getByText('Pendiente')).toBeInTheDocument();
    expect(within(four).getByText('Pendiente')).toBeInTheDocument();
    expect(within(two).queryByText('Completado')).toBeNull();
  });

  it('los títulos van numerados y la línea de datos es la del paso (o «Sin capturar»)', () => {
    setup();
    const [one, two, three, four] = items();
    expect(within(one).getByText('1. Servicio y línea')).toBeInTheDocument();
    expect(within(one).getByText('PE-0163-26 • Reparación de palas')).toBeInTheDocument();
    expect(within(two).getByText(/Parque ARRIAGA • Cliente: —/)).toBeInTheDocument();
    expect(within(three).getByText('3. Fechas')).toBeInTheDocument();
    expect(within(three).getByText('Sin capturar')).toBeInTheDocument();
    expect(within(four).getByText('2 equipos • 3 técnicos')).toBeInTheDocument();
  });

  it('el paso activo usa activeDetail y agrega « • » y el autoguardado en una región aria-live', () => {
    setup({ current: 's4' });
    const four = items()[3];
    expect(four).toHaveTextContent(/Asignando personal y equipos • guardado/);
    expect(within(four).getByText(/Asignando personal y equipos/).textContent).toBe('Asignando personal y equipos • guardado');
    expect(within(four).queryByText('2 equipos • 3 técnicos')).toBeNull();
    const live = within(four).getByText('guardado').closest('[aria-live]');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live.closest('button')).toBeNull();
    expect(within(four).getByRole('button', { name: '4. Equipo' })).toBeInTheDocument();
    expect(items()[0]).not.toHaveTextContent('guardado');
  });

  it('el lápiz solo está en las completadas y lleva a ese paso', () => {
    const onStep = vi.fn();
    setup({ current: 's3', onStep });
    expect(screen.getAllByRole('button', { name: /^Editar / })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Editar Fechas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar Equipo' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Editar Servicio y línea' }));
    expect(onStep).toHaveBeenLastCalledWith('s1');
  });

  it('toda la tarjeta lleva al paso y ningún botón queda dentro de otro', () => {
    const onStep = vi.fn();
    const { container } = setup({ onStep });
    fireEvent.click(screen.getByRole('button', { name: /4\. Equipo/ }));
    expect(onStep).toHaveBeenLastCalledWith('s4');
    expect(container.querySelectorAll('button button')).toHaveLength(0);
  });

  it('muestra «Sin capturar» también en el paso activo sin datos', () => {
    setup({ current: 's3' });
    expect(items()[2]).toHaveTextContent('Sin capturar • guardado');
  });

  it('el texto bajo las tarjetas (stepsNote) aparece solo si se pasa', () => {
    const { unmount } = setup({ stepsNote: 'El código definitivo se asigna al enviar.' });
    expect(screen.getByText('El código definitivo se asigna al enviar.')).toBeInTheDocument();
    unmount();
    setup();
    expect(screen.queryByText('El código definitivo se asigna al enviar.')).toBeNull();
  });

  it('Atrás está deshabilitado en el primer paso y Siguiente llama onNext', () => {
    const onNext = vi.fn();
    setup({ current: 's1', onNext });
    expect(screen.getByRole('button', { name: 'Atrás' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('en el último paso el botón usa nextLabel y Atrás se habilita', () => {
    setup({ current: 's4', nextLabel: 'Enviar' });
    expect(screen.getByRole('button', { name: 'Atrás' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeInTheDocument();
  });

  it('secondaryAction agrega un botón secundario junto a Siguiente (con su propio deshabilitado)', () => {
    const onClick = vi.fn();
    const { unmount } = setup({ current: 's4', nextLabel: 'Guardar y seguir', secondaryAction: { label: 'Enviar', onClick } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Guardar y seguir' })).toBeInTheDocument();
    unmount();
    setup({ current: 's4', secondaryAction: { label: 'Enviar', onClick, disabled: true } });
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeEnabled();
  });

  it('sin secondaryAction solo están Atrás y Siguiente', () => {
    setup();
    const nav = screen.getByRole('button', { name: 'Siguiente' }).closest('div').parentElement;
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Atrás', 'Siguiente']);
  });

  it('con 5 pasos la quinta tarjeta va numerada «5.»', () => {
    setup({ steps: [...steps, { id: 's5', label: 'Daños', detail: 'Sin daños' }] });
    expect(items()).toHaveLength(5);
    expect(within(items()[4]).getByText('5. Daños')).toBeInTheDocument();
    expect(within(items()[4]).getByText('Sin daños')).toBeInTheDocument();
  });
});

describe('DashboardTemplate', () => {
  it('"Requiere tu atención" precede al seguimiento en el DOM', () => {
    render(
      <DashboardTemplate header={{ title: 'Mi panel' }} attention={<p>cola</p>}>
        <p>seguimiento</p>
      </DashboardTemplate>,
    );
    const region = screen.getByRole('region', { name: /Requiere tu atención/ });
    expect(region).toHaveTextContent('cola');
    expect(region.compareDocumentPosition(screen.getByText('seguimiento')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('sin atención no pinta la región', () => {
    render(<DashboardTemplate header={{ title: 'Mi panel' }}><p>seguimiento</p></DashboardTemplate>);
    expect(screen.queryByRole('region', { name: /Requiere tu atención/ })).toBeNull();
  });
});

describe('ReviewQueueTemplate', () => {
  it('lista a la izquierda, vista previa y acciones a la derecha', () => {
    render(<ReviewQueueTemplate queue={<p>cola</p>} preview={<p>vista previa</p>} actions={<button>Aprobar</button>} />);
    ['cola', 'vista previa', 'Aprobar'].forEach((t) => expect(screen.getByText(t)).toBeInTheDocument());
  });

  it('sin selección muestra el aviso vacío de la vista previa', () => {
    render(<ReviewQueueTemplate queue={<p>cola</p>} preview={null} empty="Elige un elemento" />);
    expect(screen.getByText('Elige un elemento')).toBeInTheDocument();
  });

  it('queueWidth="wide" ensancha la cola a 520px; por omisión queda en 360px', () => {
    const { container, rerender } = render(<ReviewQueueTemplate queue={<p>cola</p>} queueWidth="wide" />);
    expect(container.firstChild).toHaveClass('xl:grid-cols-[minmax(0,520px)_minmax(0,1fr)]');
    expect(container.firstChild).not.toHaveClass('lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]');
    rerender(<ReviewQueueTemplate queue={<p>cola</p>} />);
    expect(container.firstChild).toHaveClass('lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]');
  });
});

describe('TreeBrowserTemplate', () => {
  it('muestra árbol, migas con aria-current y contenido', () => {
    render(
      <TreeBrowserTemplate tree={<p>arbol</p>} breadcrumbs={['Cliente', '2026', 'WTG-07']}>
        <p>nodo</p>
      </TreeBrowserTemplate>,
    );
    expect(screen.getByText('arbol')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /Ruta/ })).toHaveTextContent('Cliente');
    expect(screen.getByText('WTG-07')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('nodo')).toBeInTheDocument();
  });
});
