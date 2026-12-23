import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageOff, Lock } from 'lucide-react';
import { tx, dateLocale } from '@/i18n/tx';
import { toast } from '@/components/ui/use-toast';
import BentoCard from '@/components/ui/BentoCard';
import ApprovalBar from '@/components/ui/ApprovalBar';
import RejectReasonDialog from '@/components/ui/RejectReasonDialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { getRepairReviewRepository } from '@/data/repositories/repairReviewRepository';
import { paramLabel } from './parameterLabels';
import { BTN_INFO, BTN_PRIMARY, BTN_SECONDARY, INPUT } from '@/lib/classes';

const MIN_REASON = 10; // la base exige al menos 10 caracteres en el motivo del rechazo

const STATUS = {
  ENVIADO_A_CALIDAD: () => tx('Pendiente de revisión'),
  APROBADO: () => tx('Aprobado'),
  RECHAZADO: () => tx('Rechazado'),
  BORRADOR: () => tx('Borrador'),
};

// Se redondea para mostrar (evita 0.30000000000000004); los textos pasan tal cual.
const show = (v) => (typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v ?? '—'));
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

// Número con punto o coma decimal («38,5»); nada de unidades ni separadores de miles (la base valida igual, cal_05).
const NUMBER_RE = /^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/;

/**
 * Valida la corrección según el tipo del catálogo (`valueType` de repair_parameters) o, si el parámetro no está en el catálogo,
 * según el valor original (número → número). Devuelve `{ value }` o `{ error }`.
 */
const parseCorrection = (raw, original, valueType) => {
  const text = raw.trim();
  if (!text) return { error: tx('Escribe el nuevo valor.') };
  const numeric = valueType ? valueType === 'numeric' || valueType === 'integer' : typeof original === 'number';
  if (!numeric) return { value: text };
  if (!NUMBER_RE.test(text)) return { error: tx('El valor debe ser numérico.') };
  const n = Number(text.replace(',', '.'));
  if (valueType === 'integer' && !Number.isInteger(n)) return { error: tx('El valor debe ser un número entero.') };
  return { value: n };
};

const Photos = ({ photos }) =>
  photos.length === 0 ? (
    <p className="text-sm text-ink-muted">{tx('Sin fotos')}</p>
  ) : (
    <ul aria-label={tx('Fotos del proceso')} className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {photos.map((p) => (
        <li key={p.id} className="flex aspect-square items-center justify-center overflow-hidden rounded border border-line-subtle bg-surface-card">
          {p.url ? <img src={p.url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageOff size={20} aria-hidden="true" className="text-ink-muted" />}
        </li>
      ))}
    </ul>
  );

const ValueRow = ({ run, value: rawValue, canEdit, editing, busy, onEdit, onSave, onCancel }) => {
  const value = { ...rawValue, label: paramLabel(rawValue.key, rawValue.label) };
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const inputId = `valor-${run.runId}-${value.key}`;
  const submit = (e) => {
    e.preventDefault();
    const parsed = parseCorrection(text, value.value, value.valueType);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    onSave(parsed.value);
  };
  return (
    <li className="text-sm">
      <span className="font-medium">{value.label}</span>: <span className="tabular-nums">{show(value.value)}{value.unit ? ` ${value.unit}` : ''}</span>
      {value.correction ? (
        <span className="ml-2 text-xs text-ink-muted">
          {tx('Corregido por Calidad (antes: {{antes}})', { antes: show(value.correction.oldValue) })}
        </span>
      ) : null}
      {canEdit && !editing ? (
        <button type="button" aria-label={`${tx('Corregir')} ${value.label}`} onClick={() => { setText(''); setError(''); onEdit(); }} className="ml-2 text-xs font-semibold text-info underline">
          {tx('Corregir')}
        </button>
      ) : null}
      {editing ? (
        <form onSubmit={submit} className="mt-1 flex flex-wrap items-center gap-2">
          <label htmlFor={inputId} className="sr-only">{`${tx('Nuevo valor de')} ${value.label}`}</label>
          <input id={inputId} value={text} aria-invalid={error ? 'true' : undefined} onChange={(e) => { setText(e.target.value); setError(''); }} className={`${INPUT} h-9 w-40`} />
          <button type="submit" disabled={busy} className={`${BTN_INFO} h-9 px-3 text-xs sm:h-9`}>{tx('Guardar')}</button>
          <button type="button" onClick={onCancel} className={`${BTN_SECONDARY} h-9 px-3 text-xs sm:h-9`}>{tx('Cancelar')}</button>
          {error ? <p role="alert" className="w-full text-xs text-error-text">{error}</p> : null}
        </form>
      ) : null}
    </li>
  );
};

const ProcessCard = ({ run, actionable, busy, onApprove, onReject, onCorrect }) => {
  const [editingKey, setEditingKey] = useState(null);
  return (
    <BentoCard flat>
      <article aria-label={run.processName ?? ''} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">{run.processName}</h3>
          <span className="inline-flex items-center rounded-full border border-line-subtle px-2 py-0.5 text-xs font-semibold">
            {run.status === 'APROBADO' ? <Lock size={12} aria-hidden="true" className="mr-1" /> : null}
            {(STATUS[run.status] ?? (() => run.status))()}
          </span>
        </div>
        <p className="text-sm">{run.technician} · {tx('Intento {{n}}', { n: run.attempt })}{run.submittedAt ? ` · ${fmtDate(run.submittedAt)}` : ''}</p>
        <div>
          <h4 className="text-sm font-bold">{tx('Valores capturados')}</h4>
          {run.values.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin valores capturados')}</p> : (
            <ul className="space-y-1">
              {run.values.map((v) => (
                <ValueRow key={v.key} run={run} value={v} canEdit={actionable} editing={editingKey === v.key} busy={busy}
                  onEdit={() => setEditingKey(v.key)} onCancel={() => setEditingKey(null)}
                  onSave={async (parsed) => { if (await onCorrect(run.runId, v.key, parsed)) setEditingKey(null); }} />
              ))}
            </ul>
          )}
        </div>
        <div>
          <h4 className="text-sm font-bold">{tx('Fotos del proceso')}</h4>
          <Photos photos={run.photos} />
        </div>
        {run.status === 'RECHAZADO' && run.qualityComment ? <p className="text-sm text-error-text">{tx('Motivo')}: {run.qualityComment}</p> : null}
        {actionable ? <ApprovalBar onApprove={() => onApprove(run.runId)} onReject={() => onReject(run.runId)} disabled={busy} /> : null}
      </article>
    </BentoCard>
  );
};

/**
 * Detalle de un daño para revisión: procesos (valores, fotos, correcciones), materiales y «Liberar daño».
 * Las acciones solo salen con `canReview` y sin `readOnly`; tras cada una se recarga el detalle y se avisa con `onChanged`.
 * @param {{ damageId: string, canReview?: boolean, readOnly?: boolean, onChanged?: () => void }} props
 */
const DamageReviewDetail = ({ damageId, canReview = false, readOnly = false, onChanged }) => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [rejectingRun, setRejectingRun] = useState(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // candado síncrono: el segundo clic no alcanza a ver `busy`

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState({ status: 'loading', data: null, error: '' });
    try {
      const data = await getRepairReviewRepository().getDamageReview(damageId);
      setState({ status: data ? 'ready' : 'error', data, error: data ? '' : tx('No se encontró el daño.') });
    } catch (e) {
      setState({ status: 'error', data: null, error: e?.message || '' });
    }
  }, [damageId]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn, okMessage) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      await fn(getRepairReviewRepository());
      toast({ title: okMessage });
      await load(true);
      onChanged?.();
      return true;
    } catch (e) {
      toast({ variant: 'destructive', title: tx('No se pudo guardar.'), description: e?.message || '' });
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const { data } = state;
  const enabled = canReview && !readOnly && data && !data.damage.released;
  const d = data?.damage;

  return (
    <PageState status={state.status} error={state.error} onRetry={() => load()} skeleton={<Skeleton lines={5} className="p-4" />} empty={null}>
      {data ? (
        <section aria-label={tx('Detalle del daño')} className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold">{[d.projectCode, d.turbine, d.blade ? `${tx('Pala')} ${d.blade}` : null, d.location, d.damageType].filter(Boolean).join(' · ')}</h2>
            {d.released ? <p className="text-sm font-semibold text-status-done">{tx('Liberado el {{fecha}}', { fecha: fmtDate(d.releasedAt) })}</p> : null}
          </div>
          {data.processes.map((run) => (
            <ProcessCard key={run.runId} run={run} busy={busy} actionable={Boolean(enabled) && run.status === 'ENVIADO_A_CALIDAD'}
              onApprove={(id) => act((r) => r.approve(id), tx('Proceso aprobado'))}
              onReject={(id) => setRejectingRun(id)}
              onCorrect={(id, key, value) => act((r) => r.correctValue(id, key, value), tx('Valor corregido'))} />
          ))}
          <div>
            <h3 className="text-sm font-bold">{tx('Materiales del daño')}</h3>
            {data.materials.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin materiales registrados')}</p> : (
              <ul className="text-sm">
                {data.materials.map((m) => <li key={`${m.code}|${m.unit}`}>{m.code} · {m.name} · {show(m.quantity)} {m.unit}</li>)}
              </ul>
            )}
          </div>
          {enabled && data.releasable ? (
            <button type="button" disabled={busy} className={BTN_PRIMARY} onClick={() => setConfirmRelease(true)}>
              {tx('Liberar daño')}
            </button>
          ) : null}
          {/* Liberar publica el daño al cliente: se confirma antes (el candado de `act` sigue cubriendo el doble clic) */}
          <AlertDialog open={confirmRelease} onOpenChange={setConfirmRelease}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{tx('¿Liberar el daño?')}</AlertDialogTitle>
                <AlertDialogDescription>{tx('El cliente lo verá en Reparaciones publicadas.')}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tx('Cancelar')}</AlertDialogCancel>
                <AlertDialogAction disabled={busy} onClick={() => act((r) => r.release(damageId), tx('Daño liberado'))}>
                  {tx('Liberar')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <RejectReasonDialog open={rejectingRun !== null} minLength={MIN_REASON} onOpenChange={(o) => !o && setRejectingRun(null)}
            onConfirm={(reason) => act((r) => r.reject(rejectingRun, reason), tx('Proceso rechazado'))} />
        </section>
      ) : null}
    </PageState>
  );
};

export default DamageReviewDetail;
