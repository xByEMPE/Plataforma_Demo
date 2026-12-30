import { describe, it, expect, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useMenuCollapsed, isNarrowScreen } from './useMenuCollapsed';

const original = window.matchMedia;
const mockScreen = (narrow) => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({ matches: narrow, media: query }));
};

afterEach(() => {
  window.matchMedia = original;
});

describe('isNarrowScreen', () => {
  it('consulta el breakpoint md', () => {
    mockScreen(true);
    expect(isNarrowScreen()).toBe(true);
    expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 767px)');
  });
  it('sin matchMedia no es pantalla angosta', () => {
    window.matchMedia = undefined;
    expect(isNarrowScreen()).toBe(false);
  });
});

describe('useMenuCollapsed', () => {
  it('en teléfono arranca cerrado', () => {
    mockScreen(true);
    const { result } = renderHook(() => useMenuCollapsed('/'));
    expect(result.current.collapsed).toBe(true);
  });

  it('en pantalla ancha arranca abierto', () => {
    mockScreen(false);
    const { result } = renderHook(() => useMenuCollapsed('/'));
    expect(result.current.collapsed).toBe(false);
  });

  it('sin matchMedia arranca abierto', () => {
    window.matchMedia = undefined;
    const { result } = renderHook(() => useMenuCollapsed('/'));
    expect(result.current.collapsed).toBe(false);
  });

  it('en teléfono se cierra al cambiar de ruta tras abrirlo', () => {
    mockScreen(true);
    const { result, rerender } = renderHook(({ path }) => useMenuCollapsed(path), { initialProps: { path: '/' } });
    act(() => result.current.toggle());
    expect(result.current.collapsed).toBe(false);
    rerender({ path: '/proyectos' });
    expect(result.current.collapsed).toBe(true);
  });

  it('en pantalla ancha sigue abierto al cambiar de ruta', () => {
    mockScreen(false);
    const { result, rerender } = renderHook(({ path }) => useMenuCollapsed(path), { initialProps: { path: '/' } });
    rerender({ path: '/proyectos' });
    expect(result.current.collapsed).toBe(false);
  });

  it('close cierra y toggle alterna', () => {
    mockScreen(false);
    const { result } = renderHook(() => useMenuCollapsed('/'));
    act(() => result.current.close());
    expect(result.current.collapsed).toBe(true);
    act(() => result.current.toggle());
    expect(result.current.collapsed).toBe(false);
  });

  it('reset deja cerrado en teléfono', () => {
    mockScreen(true);
    const { result } = renderHook(() => useMenuCollapsed('/'));
    act(() => result.current.toggle());
    act(() => result.current.reset());
    expect(result.current.collapsed).toBe(true);
  });

  it('reset deja abierto en pantalla ancha', () => {
    mockScreen(false);
    const { result } = renderHook(() => useMenuCollapsed('/'));
    act(() => result.current.close());
    act(() => result.current.reset());
    expect(result.current.collapsed).toBe(false);
  });
});
