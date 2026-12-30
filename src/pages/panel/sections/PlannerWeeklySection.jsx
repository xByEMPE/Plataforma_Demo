import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getWeeklyReportsRepository } from '@/data/repositories/weeklyReportsRepository';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import WeekRow from '@/components/weeklyReports/WeekRow';
import { FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';

const MAX_CARDS = 8;
const DASH = '—';

/**
 * Planner (lunes): proyectos de su línea con semanas terminadas que aún no se firman (faltan diarios o lista para firma).
 * @param {{ roleKey: string, line?: 'Palas'|'Mantenimiento' }} props
 */
const PlannerWeeklySection = ({ line }) => {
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
    getWeeklyReportsRepository()
      .listOpenWeeks({ line })
      .then((projects) => alive.current && setState({ status: 'ready', projects: projects ?? [], error: '' }))
      .catch((e) => alive.current && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, [line]);
  useEffect(() => load(), [load]);

  const { status, projects, error } = state;
  const view = status === 'loading' && projects.length === 0 ? 'loading' : status === 'error' ? 'error' : projects.length === 0 ? 'empty' : 'ready';

  return (
    <BentoCard flat className="p-0">
      <h3 className="border-b border-line-subtle px-4 py-3 text-sm font-semibold text-ink">{tx('Semanas por cerrar')}</h3>
      <div className="p-4">
        <PageState
          status={view}
          error={error}
          onRetry={load}
          keepPrevious
          skeleton={<Skeleton lines={4} />}
          empty={<EmptyState>{tx('Todas las semanas están firmadas.')}</EmptyState>}
        >
          <div className="flex flex-col gap-3">
            {projects.slice(0, MAX_CARDS).map((p) => (
              <section key={p.projectId} aria-label={`${p.code} · ${p.name}`} className="flex flex-col gap-2 rounded-lg border border-line-subtle p-3">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-semibold text-ink">{p.name}</span>
                  <span className="font-mono text-xs text-ink-muted">{p.parkName && p.parkName !== DASH ? `${p.code} · ${p.parkName}` : p.code}</span>
                </div>
                {p.weeks.map((w) => (
                  <WeekRow key={w.weekStart} week={w} href={`/operaciones/proyectos/${p.projectId}/semanal/${w.weekStart}`} />
                ))}
              </section>
            ))}
          </div>
          {projects.length > MAX_CARDS ? (
            <Link to="/operaciones/reportes" className={cn('mt-3 inline-flex min-h-11 items-center text-sm text-info hover:underline', FOCUS_RING)}>
              {tx('Ver los {{n}} proyectos con semanas por cerrar', { n: projects.length })}
            </Link>
          ) : null}
        </PageState>
      </div>
    </BentoCard>
  );
};

export default PlannerWeeklySection;
