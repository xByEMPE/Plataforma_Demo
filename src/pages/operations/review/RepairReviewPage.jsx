import React, { useCallback, useEffect, useState } from 'react';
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
import DamageReviewDetail from './DamageReviewDetail';

const toItem = (q, onOpen) => ({
  id: q.damageId,
  title: [q.projectCode, q.turbine, q.blade ? `${tx('Pala')} ${q.blade}` : null, q.location, q.damageType].filter(Boolean).join(' · '),
  subtitle: [q.projectName, q.technician, q.readyToRelease ? tx('Esperando informe del técnico') : q.pending === 1 ? tx('1 proceso por revisar') : tx('{{n}} procesos por revisar', { n: q.pending })].filter(Boolean).join(' · '),
  action: { label: tx('Revisar'), onClick: () => onOpen(q.damageId) },
});

/** Operaciones › Revisión de reparaciones: cola de daños con procesos enviados a Calidad y su detalle (datos reales). */
const RepairReviewPage = ({ canReview: canReviewProp, embedded = false }) => {
  useTranslation();
  const perms = useOptionalPermissions();
  // Solo quien tiene repair_reviews:approve ve las acciones (el cliente solo lee lo publicado); sin contexto, solo lectura.
  const canReview = canReviewProp ?? (perms ? perms.can('repair_reviews:approve') : false);
  const [list, setList] = useState({ status: 'loading', rows: [], error: '' });
  const [selected, setSelected] = useState(null);

  const load = useCallback((quiet = false) => {
    if (!quiet) setList((l) => ({ ...l, status: 'loading', error: '' }));
    return getRepairReviewRepository()
      .listQueue()
      .then((rows) => setList({ status: 'ready', rows, error: '' }))
      .catch((e) => setList((l) => ({ ...l, status: 'error', error: e?.message || '' })));
  }, []);
  useEffect(() => { load(); }, [load]);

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
          queue={<AttentionQueue title={tx('Por revisar')} items={list.rows.map((q) => toItem(q, setSelected))} empty={tx('No hay reparaciones por revisar')} wrap />}
          preview={selected ? <DamageReviewDetail key={selected} damageId={selected} canReview={canReview} onChanged={() => load(true)} /> : null}
          empty={tx('Elige un daño para revisarlo.')}
        />
      </PageState>
    </div>
  );
};

export default RepairReviewPage;
