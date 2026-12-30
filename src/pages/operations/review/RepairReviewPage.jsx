import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck } from 'lucide-react';
import { tx } from '@/i18n/tx';
import PageHeader from '@/components/layout/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import AttentionQueue from '@/components/ui/AttentionQueue';
import ReviewQueueTemplate from '@/components/templates/ReviewQueueTemplate';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import { useOptionalPermissions } from '@/contexts/PermissionsContext';
import { getRepairReviewRepository } from '@/data/repositories/repairReviewRepository';
import { toast } from '@/components/ui/use-toast';
import DamageReviewDetail from './DamageReviewDetail';
import UnmarkedPhotosAlert from './UnmarkedPhotosAlert';
import { pendingText, retryNote } from './markMessages';
import { joinParts } from './reviewFormat';

const toItem = (q, onOpen) => ({
  id: q.damageId,
  title: [q.projectCode, q.turbine, q.blade ? `${tx('Pala')} ${q.blade}` : null, q.location, q.damageType].filter(Boolean).join(' · '),
  subtitle: [q.projectName, q.technician, q.readyToRelease ? tx('Esperando informe del técnico') : q.pending === 1 ? tx('1 proceso por revisar') : tx('{{n}} procesos por revisar', { n: q.pending })].filter(Boolean).join(' · '),
  action: { label: tx('Revisar'), onClick: () => onOpen(q.damageId) },
});

/**
 * Operaciones › Revisión de reparaciones: cola de daños con procesos enviados a Calidad y su detalle (datos reales).
 * `requestedId` es el daño pedido por un enlace: se abre al cargar la cola o, si ya no está pendiente, se avisa. `onSelect` avisa
 * que la persona eligió otro daño de la lista.
 * Los rechazos cuyas fotos no se pudieron marcar se guardan aquí: el aviso sigue aunque se abra otro daño o falle la cola.
 */
const RepairReviewPage = ({ canReview: canReviewProp, embedded = false, requestedId = null, onSelect }) => {
  useTranslation();
  const perms = useOptionalPermissions();
  // Solo quien tiene repair_reviews:approve ve las acciones (el cliente solo lee lo publicado); sin contexto, solo lectura.
  const canReview = canReviewProp ?? (perms ? perms.can('repair_reviews:approve') : false);
  const [list, setList] = useState({ status: 'loading', rows: [], error: '' });
  const [selected, setSelected] = useState(null);
  const [gone, setGone] = useState(false);
  const resolved = useRef(null); // el enlace se atiende una vez: aprobar el último proceso no debe cerrar el detalle

  const [unmarked, setUnmarked] = useState([]);
  const [retrying, setRetrying] = useState(false);
  const retryLock = useRef(false); // candado síncrono: el segundo clic no alcanza a ver `retrying`
  const notices = useRef(null);
  const detail = useRef(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = useCallback((quiet = false) => {
    if (!quiet) setList((l) => ({ ...l, status: 'loading', error: '' }));
    return getRepairReviewRepository()
      .listQueue()
      .then((rows) => setList({ status: 'ready', rows, error: '' }))
      .catch((e) => setList((l) => ({ ...l, status: 'error', error: e?.message || '' })));
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!requestedId || list.status !== 'ready' || resolved.current === requestedId) return;
    resolved.current = requestedId;
    const pending = list.rows.some((q) => q.damageId === requestedId && q.pending > 0);
    setGone(!pending);
    setSelected(pending ? requestedId : null);
  }, [requestedId, list]);
  const open = (id) => {
    setGone(false);
    setSelected(id);
    onSelect?.(id);
  };

  const onPhotoMark = (runId, pending) => {
    if (pending && !mounted.current) { // ya se salió de la página: no hay dónde dejar el aviso
      toast({ variant: 'destructive', title: joinParts(pending.damage, pending.process), description: pendingText(pending).what });
      return;
    }
    setUnmarked((all) => [...all.filter((u) => u.runId !== runId), ...(pending ? [pending] : [])]);
  };
  const discard = (item) => {
    const focused = document.activeElement;
    if (!focused || focused === document.body || notices.current?.contains(focused)) detail.current?.focusTitle(); // el foco no se pierde con el aviso
    setUnmarked((all) => all.filter((u) => u !== item));
  };
  const retry = async (item) => {
    if (retryLock.current) return;
    retryLock.current = true;
    setRetrying(true);
    try {
      const result = await getRepairReviewRepository().markPhotos(item.runId, item.photoIds, item.review);
      toast(retryNote(result, item.photoIds.length));
      discard(item);
      detail.current?.reload();
      load(true);
    } catch (e) {
      toast({ variant: 'destructive', title: tx('No se pudo guardar.'), description: e?.message || '' });
      // si ya se leyó el proceso, el siguiente intento sabe exactamente qué rechazo es
      if (e?.review) setUnmarked((all) => all.map((u) => (u === item ? { ...item, review: e.review, unconfirmed: false } : u)));
    } finally {
      retryLock.current = false;
      setRetrying(false);
    }
  };

  const view = list.status === 'loading' && list.rows.length === 0 ? 'loading' : list.status === 'error' ? 'error' : list.rows.length === 0 && !selected ? 'empty' : 'ready'; // con un daño abierto no se desmonta el detalle aunque ya no queden procesos por revisar
  const description = tx('Procesos enviados a Calidad: apruébalos, recházalos con motivo o corrige un valor.');

  return (
    <div className={embedded ? 'space-y-6 text-ink' : 'mx-auto max-w-5xl space-y-6 p-4 text-ink sm:p-8'}>
      {embedded ? (
        // Dentro de «Reportes de reparación» (Calidad): la página ya tiene su h1, aquí solo el título de la cola
        <div>
          <h2 className="text-lg font-semibold">{tx('Revisión de reparaciones')}</h2>
          <p className="text-sm text-ink-muted">{description}</p>
        </div>
      ) : (
        <>
          <OfflineBanner />
          <PageHeader icon={<ClipboardCheck size={24} />} overline={tx('Operaciones')} title={tx('Revisión de reparaciones')} description={description} />
        </>
      )}
      {gone ? <p role="status" className="rounded-lg border border-line-subtle bg-surface-card p-4 text-sm">{tx('La reparación que abriste ya no está pendiente de revisión.')}</p> : null}
      {unmarked.length ? (
        <div ref={notices} className="space-y-3">
          {unmarked.map((u) => (
            <UnmarkedPhotosAlert key={u.runId} pending={u} takeFocus={u.damageId === selected} busy={retrying} onRetry={() => retry(u)} onDiscard={() => discard(u)} />
          ))}
        </div>
      ) : null}
      <PageState
        status={view}
        error={list.error}
        onRetry={() => load()}
        keepPrevious
        skeleton={<Skeleton lines={5} />}
        empty={<EmptyState icon={ClipboardCheck}>{tx('No hay reparaciones por revisar')}</EmptyState>}
      >
        <ReviewQueueTemplate
          queueWidth="wide"
          queue={<AttentionQueue title={tx('Por revisar')} count={list.rows.filter((q) => q.pending > 0).length} items={list.rows.map((q) => toItem(q, open))} empty={tx('No hay reparaciones por revisar')} wrap />}
          preview={selected ? <DamageReviewDetail ref={detail} key={selected} damageId={selected} canReview={canReview} focusTitle={selected === requestedId} onChanged={() => load(true)} onPhotoMark={onPhotoMark} /> : null}
          empty={tx('Elige un daño para revisarlo.')}
        />
      </PageState>
    </div>
  );
};

export default RepairReviewPage;
