import { useCallback, useEffect, useRef, useState } from 'react';

// «Angosta» = debajo del breakpoint `md` de Tailwind (768px): el menú es un cajón sobre el contenido.
const NARROW_QUERY = '(max-width: 767px)';

export const isNarrowScreen = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches;

/**
 * Estado del menú lateral. En teléfono arranca cerrado y se cierra al cambiar de ruta (la persona eligió una opción);
 * en pantalla ancha arranca abierto y navegar no lo cierra.
 */
export const useMenuCollapsed = (pathname) => {
  const [collapsed, setCollapsed] = useState(isNarrowScreen);
  const lastPathRef = useRef(pathname);

  useEffect(() => {
    if (lastPathRef.current === pathname) return;
    lastPathRef.current = pathname;
    if (isNarrowScreen()) setCollapsed(true);
  }, [pathname]);

  const toggle = useCallback(() => setCollapsed((value) => !value), []);
  const close = useCallback(() => setCollapsed(true), []);
  const reset = useCallback(() => setCollapsed(isNarrowScreen()), []);

  return { collapsed, toggle, close, reset };
};
