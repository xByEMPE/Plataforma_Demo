import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getDailyReportsRepository } from '@/data/repositories/dailyReportsRepository';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import PendingProjectCard from '@/components/dailyReports/PendingProjectCard';
import { FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';

const MAX_CARDS = 8;

/**
 * Planner: proyectos de su línea con reportes diarios pendientes (falta, abierto o incompleto), por equipo y día.
 * @param {{ roleKey: string, line?: 'Palas'|'Mantenimiento' }} props
 */
const PlannerDailySection = ({ line }) => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', projects: [], error: '' });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(() => {
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getDailyReportsRepository()
      .listPending({ line })
      .then((projects) => alive.current && setState({ status: 'ready', projects, error: '' }))
      .catch((e) => alive.current && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, [line]);
  useEffect(() => load(), [load]);

  const { status, projects, error } = state;
  const view = status === 'loading' && projects.length === 0 ? 'loading' : status === 'error' ? 'error' : projects.length === 0 ? 'empty' : 'ready';

  return (
    <BentoCard flat className="p-0">
      <h3 className="border-b border-line-subtle px-4 py-3 text-sm font-semibold text-ink">{tx('Reportes diarios pendientes')}</h3>
      <div className="p-4">
        <PageState
          status={view}
          error={error}
          onRetry={load}
          keepPrevious
          skeleton={<Skeleton lines={4} />}
          empty={<EmptyState>{tx('Todo al día. No hay reportes diarios pendientes.')}</EmptyState>}
        >
          <div className="flex flex-col gap-3">
            {projects.slice(0, MAX_CARDS).map((p) => (
              <PendingProjectCard key={p.projectId} project={p} />
            ))}
          </div>
          {projects.length > MAX_CARDS ? (
            <Link to="/operaciones/reportes" className={cn('mt-3 inline-flex min-h-11 items-center text-sm text-info hover:underline', FOCUS_RING)}>
              {tx('Ver los {{n}} proyectos con pendientes', { n: projects.length })}
            </Link>
          ) : null}
        </PageState>
      </div>
    </BentoCard>
  );
};

export default PlannerDailySection;
