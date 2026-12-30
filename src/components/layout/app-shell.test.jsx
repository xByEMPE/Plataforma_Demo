import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/i18n/i18n';
import AppShell from './AppShell';

vi.mock('./SideNav', () => ({ default: () => <aside data-testid="sidenav" /> }));

const original = window.matchMedia;
const mockScreen = (narrow) => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({ matches: narrow, media: query }));
};
afterEach(() => {
  window.matchMedia = original;
});

const renderShell = (props = {}) =>
  render(
    <AppShell {...props}>
      <p>contenido</p>
    </AppShell>,
  );

describe('AppShell: cajón del menú', () => {
  it('con el menú abierto muestra el fondo «Cerrar menú» que llama a onClose', () => {
    mockScreen(true);
    const onClose = vi.fn();
    renderShell({ collapsed: false, onClose });
    const backdrop = screen.getByRole('button', { name: 'Cerrar menú' });
    expect(backdrop).toHaveAttribute('type', 'button');
    expect(backdrop.className).toContain('md:hidden');
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('con el menú cerrado no hay fondo', () => {
    mockScreen(true);
    renderShell({ collapsed: true, onClose: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Cerrar menú' })).toBeNull();
  });

  it('Escape cierra el menú abierto en teléfono', () => {
    mockScreen(true);
    const onClose = vi.fn();
    renderShell({ collapsed: false, onClose });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape no hace nada en pantalla ancha', () => {
    mockScreen(false);
    const onClose = vi.fn();
    renderShell({ collapsed: false, onClose });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Escape no hace nada con el menú cerrado', () => {
    mockScreen(true);
    const onClose = vi.fn();
    renderShell({ collapsed: true, onClose });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('otras teclas no cierran', () => {
    mockScreen(true);
    const onClose = vi.fn();
    renderShell({ collapsed: false, onClose });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('con enabled=false solo muestra el contenido', () => {
    mockScreen(true);
    renderShell({ enabled: false, collapsed: false, onClose: vi.fn() });
    expect(screen.getByText('contenido')).toBeInTheDocument();
    expect(screen.queryByTestId('sidenav')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cerrar menú' })).toBeNull();
  });
});
