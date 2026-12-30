import React, { useEffect } from 'react';
import { tx } from '@/i18n/tx';
import SideNav from './SideNav';
import { isNarrowScreen } from './useMenuCollapsed';

/**
 * Split View: menú lateral fijo a la izquierda y contenido a la derecha, en todas las páginas autenticadas.
 * El botón para ocultar/mostrar el menú vive en el header (App lo controla con `collapsed`).
 * En teléfono el menú es un cajón sobre el contenido: el fondo y Escape lo cierran (`onClose`).
 * Con `enabled=false` solo muestra el contenido.
 */
const AppShell = ({ children, enabled = true, collapsed = false, onClose }) => {
  useEffect(() => {
    if (!enabled || collapsed) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && isNarrowScreen()) onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [enabled, collapsed, onClose]);

  if (!enabled) return <>{children}</>;

  return (
    <div className="flex w-full">
      <SideNav collapsed={collapsed} />
      {!collapsed && (
        <button
          type="button"
          aria-label={tx('Cerrar menú')}
          onClick={onClose}
          className="fixed inset-x-0 bottom-0 top-16 z-30 bg-surface-base/70 md:hidden"
        />
      )}
      <div className="relative min-w-0 flex-1">
        {children}
      </div>
    </div>
  );
};

export default AppShell;
