import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { ALERT_DESTRUCTIVE, BTN_SECONDARY } from '@/lib/classes';
import { shortDateIn } from './weekLabels';

/**
 * «Reabrir semana»: pide confirmar (borra la firma del cliente) y muestra el rechazo de la base dentro del diálogo.
 * @param {{ signerName: string, signedAt: string, timeZone?: string|null, onConfirm: () => Promise<void> }} props
 */
const ReopenWeekButton = ({ signerName, signedAt, timeZone, onConfirm }) => {
  useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const change = (next) => {
    if (busy) return;
    setOpen(next);
    setError('');
  };
  // El diálogo se queda abierto hasta que la base responde; si rechaza, el mensaje se ve ahí mismo.
  const confirm = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      setOpen(false);
    } catch (e) {
      setError(e?.message || tx('No se pudo reabrir la semana.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={change}>
      <AlertDialogTrigger asChild>
        <button type="button" className={BTN_SECONDARY}>{tx('Reabrir semana')}</button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tx('¿Reabrir la semana?')}</AlertDialogTitle>
          <AlertDialogDescription>
            {tx('Se borrará la firma de {{nombre}} del {{fecha}}. El cliente tendrá que firmar de nuevo. Esto no se puede deshacer.', {
              nombre: signerName, fecha: shortDateIn(signedAt, timeZone),
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-sm text-error-text">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{tx('Cancelar')}</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={confirm} className={ALERT_DESTRUCTIVE}>{tx('Reabrir semana')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default ReopenWeekButton;
