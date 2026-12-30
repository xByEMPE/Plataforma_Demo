import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { usePermissions } from '@/contexts/PermissionsContext';
import { getRepairReviewRepository } from '@/data/repositories/repairReviewRepository';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { fmtDateTime, joinParts } from '@/pages/operations/review/reviewFormat';
import { BTN_INFO, FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';

const LIST_PATH = '/calidad/reportes/por-revisar';
const MAX_ROWS = 5;
const LINK = cn('inline-block rounded text-sm text-info hover:underline', FOCUS_RING);

const byWaiting = (a, b) => String(a.pendingSince).localeCompare(String(b.pendingSince));

const ReviewRow = ({ item: q }) => {
  const project = joinParts(q.projectCode, q.projectName);
  const damage = joinParts(q.turbine && tx('Torre {{nombre}}', { nombre: q.turbine }), q.blade && `${tx('Pala')} ${q.blade}`, q.location, q.damageType);
  const pending = q.pending === 1 ? tx('1 proceso por revisar') : tx('{{n}} procesos por revisar', { n: q.pending });
  return (
    <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-56 space-y-0.5 break-words">
        <p className="text-xs text-ink-muted">{project}</p>
        <p className="text-sm font-medium text-ink">{damage}</p>
        <p className="text-xs text-ink-muted">{joinParts(q.technician, pending)}</p>
        <p className="text-xs text-ink-muted">{tx('Espera desde {{fecha}}', { fecha: fmtDateTime(q.pendingSince, q.timeZone) })}</p>
      </div>
      <Link to={`${LIST_PATH}?dano=${encodeURIComponent(q.damageId)}`} aria-label={`${tx('Revisar')}: ${joinParts(project, damage)}`} className={`${BTN_INFO} h-9 shrink-0 px-3 text-xs sm:h-9`}>
        {tx('Revisar')}
      </Link>
    </li>
  );
};

/**
 * Coordinador de palas: daños con procesos enviados a Calidad que esperan su revisión, lo más antiguo primero. Sale de la misma
 * cola que «Por revisar» en Reportes de reparación, sin los que ya solo esperan el informe del técnico (ahí tampoco se cuentan).
 */
const RepairReviewsSection = () => {
  useTranslation();
  const allowed = usePermissions().can('repair_reviews:approve');
  const [state, setState] = useState({ status: 'loading', rows: [], error: '' });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(() => {
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getRepairReviewRepository()
      .listQueue()
      .then((queue) => alive.current && setState({ status: 'ready', rows: queue.filter((q) => q.pending > 0).sort(byWaiting), error: '' }))
      .catch((e) => alive.current && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, []);
  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  const { status, rows, error } = state;
  const view = status === 'loading' && rows.length === 0 ? 'loading' : status === 'error' ? 'error' : rows.length === 0 ? 'empty' : 'ready';

  return (
    <BentoCard flat className="p-0">
      <h3 className="flex items-center gap-2 border-b border-line-subtle px-4 py-3 text-sm font-semibold text-ink">
        {tx('Reparaciones por revisar')}
        {allowed && view === 'ready' ? <span className="rounded-full bg-brand/15 px-2 text-xs font-bold text-brand">{rows.length}</span> : null}
      </h3>
      {allowed ? (
        <div className="space-y-3 p-4">
          <PageState
            status={view}
            error={error}
            onRetry={load}
            keepPrevious
            skeleton={<Skeleton lines={4} />}
            empty={<EmptyState>{tx('No tienes reparaciones por revisar')}</EmptyState>}
          >
            <ul className="divide-y divide-line-subtle">
              {rows.slice(0, MAX_ROWS).map((q) => <ReviewRow key={q.damageId} item={q} />)}
            </ul>
          </PageState>
          <p className="flex flex-wrap gap-x-4 gap-y-2">
            {view === 'ready' && rows.length > MAX_ROWS ? <Link to={LIST_PATH} className={LINK}>{tx('Ver los {{n}}', { n: rows.length })}</Link> : null}
            <Link to={LIST_PATH} className={LINK}>{tx('Ir a Reportes de reparación')}</Link>
          </p>
        </div>
      ) : (
        <p className="p-4 text-sm text-ink-muted">{tx('No tienes permiso para ver esta sección')}</p>
      )}
    </BentoCard>
  );
};

export default RepairReviewsSection;
