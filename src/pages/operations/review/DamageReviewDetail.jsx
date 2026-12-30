import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Lock, RotateCcw } from 'lucide-react';
import { tx } from '@/i18n/tx';
import { toast } from '@/components/ui/use-toast';
import BentoCard from '@/components/ui/BentoCard';
import ApprovalBar from '@/components/ui/ApprovalBar';
import RejectReasonDialog from '@/components/ui/RejectReasonDialog';
import ZoomablePhoto from '@/components/photos/ZoomablePhoto';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { getRepairReviewRepository } from '@/data/repositories/repairReviewRepository';
import DamageMaterials from './DamageMaterials';
import DamageTools from './DamageTools';
import PhotosToRepeat from './PhotosToRepeat';
import { rejectNote } from './markMessages';
import { fmtDate, fmtDateTime, joinParts, photoLabels, show } from './reviewFormat';
import { paramLabel } from './parameterLabels';
import { parseCorrection } from './parseCorrection';
import { BTN_INFO, BTN_SECONDARY, INPUT } from '@/lib/classes';

const MIN_REASON = 10; // la base exige al menos 10 caracteres en el motivo del rechazo

const STATUS = {
  ENVIADO_A_CALIDAD: () => tx('Pendiente de revisión'),
  APROBADO: () => tx('Aprobado'),
  RECHAZADO: () => tx('Rechazado'),
  BORRADOR: () => tx('Borrador'),
};

const Photos = ({ photos, showRepeat }) => {
  if (photos.length === 0) return <p className="text-sm text-ink-muted">{tx('Sin fotos')}</p>;
  const labels = photoLabels(photos);
  return (
    <ul aria-label={tx('Fotos del proceso')} className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {photos.map((p, i) => (
        <li key={p.id} className="min-w-0">
          <ZoomablePhoto src={p.url} alt={labels[i]} />
          {showRepeat && p.qualityRejected ? (
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-error-text"><RotateCcw size={12} aria-hidden="true" className="shrink-0" />{tx('Repetir')}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
};

/** Zona de la tarjeta; solo se dice cuando el daño tiene zonas (el mismo proceso puede repetirse en cada una). */
const zoneLabel = (run, hasZones) => {
  if (run.zone) return run.zone.code ? tx('Zona {{zona}}', { zona: run.zone.code }) : tx('Zona sin nombre');
  return hasZones ? tx('Daño principal') : null;
};

const ValueRow = ({ run, value: rawValue, canEdit, editing, busy, onEdit, onSave, onCancel }) => {
  const value = { ...rawValue, label: paramLabel(rawValue.key, rawValue.label) };
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const inputId = `valor-${run.runId}-${value.key}`;
  const submit = (e) => {
    e.preventDefault();
    const parsed = parseCorrection(text, value.value, value.valueType, value.unit);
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
          <input id={inputId} value={text} aria-invalid={error ? 'true' : undefined} aria-describedby={value.unit ? `${inputId}-unidad` : undefined}
            onChange={(e) => { setText(e.target.value); setError(''); }} className={`${INPUT} h-9 w-40`} />
          {value.unit ? <span id={`${inputId}-unidad`}>{value.unit}</span> : null}
          <button type="submit" disabled={busy} className={`${BTN_INFO} h-9 px-3 text-xs sm:h-9`}>{tx('Guardar')}</button>
          <button type="button" onClick={onCancel} className={`${BTN_SECONDARY} h-9 px-3 text-xs sm:h-9`}>{tx('Cancelar')}</button>
          {error ? <p role="alert" className="w-full text-xs text-error-text">{error}</p> : null}
        </form>
      ) : null}
    </li>
  );
};

const ProcessCard = ({ run, hasZones, timeZone, actionable, busy, onApprove, onReject, onCorrect }) => {
  const [editingKey, setEditingKey] = useState(null);
  const zone = zoneLabel(run, hasZones);
  return (
    <BentoCard flat>
      <article aria-label={joinParts(run.processName, zone)} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-bold">{run.processName}</h3>
            {zone ? <p className="text-sm font-medium">{zone}</p> : null}
          </div>
          <span className="inline-flex items-center rounded-full border border-line-subtle px-2 py-0.5 text-xs font-semibold">
            {run.status === 'APROBADO' ? <Lock size={12} aria-hidden="true" className="mr-1" /> : null}
            {(STATUS[run.status] ?? (() => run.status))()}
          </span>
        </div>
        <p className="text-sm">{run.technician} · {tx('Intento {{n}}', { n: run.attempt })}{run.submittedAt ? ` · ${fmtDateTime(run.submittedAt, timeZone)}` : ''}</p>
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
          <Photos photos={run.photos} showRepeat={run.status === 'RECHAZADO'} />
        </div>
        {run.status === 'RECHAZADO' && run.qualityComment ? <p className="text-sm text-error-text">{tx('Motivo')}: {run.qualityComment}</p> : null}
        {actionable ? <ApprovalBar onApprove={() => onApprove(run.runId)} onReject={() => onReject(run.runId)} disabled={busy} /> : null}
      </article>
    </BentoCard>
  );
};

/**
 * Detalle de un daño para revisión: procesos (valores, fotos, correcciones), materiales y herramientas. Liberar el daño ya no se hace aquí: lo libera Calidad al aceptar el informe.
 * Las acciones solo salen con `canReview` y sin `readOnly`; tras cada una se recarga el detalle y se avisa con `onChanged`.
 * Con `focusTitle` (se llegó por un enlace) el foco va al título al abrir: en pantallas chicas el detalle queda debajo de la lista.
 * `onPhotoMark(runId, pending)` avisa cómo quedó la marca de las fotos de un rechazo guardado: `pending` es nulo si terminó, o lo que hace falta para
 * reintentarla. Lo guarda la página, porque este detalle se desmonta al abrir otro daño. Por `ref`: `reload()` y `focusTitle()`.
 * @param {{ damageId: string, canReview?: boolean, readOnly?: boolean, focusTitle?: boolean, onChanged?: () => void, onPhotoMark?: (runId: string, pending: object|null) => void }} props
 */
const DamageReviewDetail = forwardRef(({ damageId, canReview = false, readOnly = false, focusTitle = false, onChanged, onPhotoMark }, ref) => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [rejecting, setRejecting] = useState(null); // { run, photoIds }: el proceso que se rechaza y las fotos elegidas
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

  const title = useRef(null);
  const ready = state.status === 'ready';
  useEffect(() => {
    if (!focusTitle || !ready) return;
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView?.({ block: 'center' });
  }, [focusTitle, ready]);

  useImperativeHandle(ref, () => ({ reload: () => load(true), focusTitle: () => title.current?.focus({ preventScroll: true }) }), [load]);

  // `fn` puede devolver el toast que toca; con `null` no se dice nada (algo quedó pendiente y se avisa aparte)
  const act = async (fn, okMessage, { reloadOnError = false } = {}) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      const { note = { title: okMessage } } = (await fn(getRepairReviewRepository())) ?? {};
      if (note) toast(note);
      await load(true);
      onChanged?.();
      return true;
    } catch (e) {
      toast({ variant: 'destructive', title: tx('No se pudo guardar.'), description: e?.message || '' });
      if (reloadOnError) {
        await load(true);
        onChanged?.();
      }
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const { data } = state;
  const enabled = canReview && !readOnly && data && !data.damage.released;
  const d = data?.damage;
  const damageTitle = d ? joinParts(d.projectCode, d.turbine, d.blade ? `${tx('Pala')} ${d.blade}` : null, d.location, d.damageType) : '';

  const reject = ({ run, photoIds }, reason) => act(async (r) => {
    try {
      const result = await r.reject(run.runId, reason, photoIds, { attempt: run.attempt, submittedAt: run.submittedAt });
      onPhotoMark?.(run.runId, null);
      return { note: rejectNote(result) };
    } catch (e) {
      if (!e?.rejected) throw e;
      onPhotoMark?.(run.runId, {
        runId: run.runId, damageId, damage: damageTitle, process: joinParts(run.processName, zoneLabel(run, d.hasZones)), photoIds, review: e.review, unconfirmed: e.unconfirmed === true,
      });
      return { note: null };
    }
  }, tx('Proceso rechazado'), { reloadOnError: true }); // con error, el proceso pudo cambiar: se vuelve a leer

  return (
    <PageState status={state.status} error={state.error} onRetry={() => load()} skeleton={<Skeleton lines={5} className="p-4" />} empty={null}>
      {data ? (
        <section aria-label={tx('Detalle del daño')} className="space-y-4">
          <div>
            <h2 ref={title} tabIndex={-1} className="text-lg font-semibold focus:outline-none">{damageTitle}</h2>
            {d.released ? <p className="text-sm font-semibold text-status-done">{tx('Liberado el {{fecha}}', { fecha: fmtDate(d.releasedAt) })}</p> : null}
          </div>
          {data.processes.map((run) => (
            <ProcessCard key={run.runId} run={run} hasZones={d.hasZones} timeZone={d.timeZone} busy={busy} actionable={Boolean(enabled) && run.status === 'ENVIADO_A_CALIDAD'}
              onApprove={(id) => act((r) => r.approve(id), tx('Proceso aprobado'))}
              onReject={() => setRejecting({ run, photoIds: [] })}
              onCorrect={(id, key, value) => act((r) => r.correctValue(id, key, value), tx('Valor corregido'))} />
          ))}
          <DamageMaterials materials={data.materials} totals={data.materialTotals} timeZone={d.timeZone} />
          <DamageTools tools={data.tools} timeZone={d.timeZone} />
          <RejectReasonDialog open={rejecting !== null} minLength={MIN_REASON} onOpenChange={(o) => !o && setRejecting(null)} onConfirm={(reason) => reject(rejecting, reason)}>
            {rejecting?.run.photos.length ? (
              <PhotosToRepeat photos={rejecting.run.photos} selected={rejecting.photoIds} onChange={(photoIds) => setRejecting({ ...rejecting, photoIds })} />
            ) : null}
          </RejectReasonDialog>
        </section>
      ) : null}
    </PageState>
  );
});
DamageReviewDetail.displayName = 'DamageReviewDetail';

export default DamageReviewDetail;
