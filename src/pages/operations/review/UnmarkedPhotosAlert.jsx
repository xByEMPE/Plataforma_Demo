import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { BTN_SECONDARY } from '@/lib/classes';
import { pendingText } from './markMessages';

/**
 * Aviso fijo de un rechazo cuyas fotos quedaron sin marcar. Con `takeFocus` recibe el foco al salir, porque el botón «Rechazar» ya no está.
 * @param {{ pending: { damage: string, process: string, photoIds: string[], unconfirmed?: boolean }, takeFocus?: boolean, busy?: boolean, onRetry: () => void, onDiscard: () => void }} props
 */
const UnmarkedPhotosAlert = ({ pending, takeFocus = false, busy = false, onRetry, onDiscard }) => {
  useTranslation();
  const box = useRef(null);
  const focusOnMount = useRef(takeFocus);
  useEffect(() => {
    if (!focusOnMount.current) return;
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'center' });
  }, []);
  const { what, hint } = pendingText(pending);
  return (
    <div ref={box} role="alert" tabIndex={-1} className="space-y-2 rounded-lg border border-error-border bg-error-bg p-4 text-sm text-error-text focus:outline-none">
      <p className="break-words font-semibold">{pending.damage} · {pending.process}</p>
      <p>{what} {hint}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={onRetry} className={BTN_SECONDARY}>{tx('Reintentar')}</button>
        <button type="button" disabled={busy} onClick={onDiscard} className={BTN_SECONDARY}>{tx('Descartar')}</button>
      </div>
    </div>
  );
};

export default UnmarkedPhotosAlert;
