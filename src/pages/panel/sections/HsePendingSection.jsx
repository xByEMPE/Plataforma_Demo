import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getHseRepository } from '@/data/repositories/hseRepository';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { shortDate } from '@/pages/operations/projects/projectView';

const KIND_LABEL = Object.freeze({ diario: 'Diario', torre: 'Torre', mensual: 'Mensual' });

/** Fecha del faltante: el mensual no tiene día. */
const whenOf = (item) => (item.kind === 'mensual' || !item.reportDate ? tx('Mensual') : shortDate(item.reportDate));

/**
 * HSE y auxiliar de seguridad: formatos del mes en curso que faltan por recabar, agrupados por proyecto
 * (el que más debe primero), con fecha o «Mensual», equipo y, en los de torre, el aerogenerador.
 */
const HsePendingSection = () => {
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
    getHseRepository()
      .listPendingMonth()
      .then((projects) => alive.current && setState({ status: 'ready', projects, error: '' }))
      .catch((e) => alive.current && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, []);
  useEffect(() => load(), [load]);

  const { status, projects, error } = state;
  const view = status === 'loading' && projects.length === 0 ? 'loading' : status === 'error' ? 'error' : projects.length === 0 ? 'empty' : 'ready';

  return (
    <BentoCard flat className="p-0">
      <h3 className="border-b border-line-subtle px-4 py-3 text-sm font-semibold text-ink">{tx('Pendientes de recabar del mes')}</h3>
      <div className="p-4">
        <PageState
          status={view}
          error={error}
          onRetry={load}
          keepPrevious
          skeleton={<Skeleton lines={4} />}
          empty={<EmptyState>{tx('Sin pendientes este mes')}</EmptyState>}
        >
          <div className="flex flex-col gap-5">
            {projects.map((p) => (
              <section key={p.projectId} aria-label={`${p.projectCode} · ${p.projectName}`} className="flex flex-col gap-2">
                <h4 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
                  <span className="font-mono text-xs text-ink-muted">{p.projectCode}</span>
                  <span>{p.projectName}</span>
                  <span className="text-xs font-normal text-ink-muted">
                    {p.total === 1 ? tx('1 pendiente') : tx('{{n}} pendientes', { n: p.total })}
                  </span>
                </h4>
                <ul className="flex flex-col divide-y divide-line-subtle">
                  {p.items.map((it, i) => (
                    <li
                      key={`${it.templateCode}-${it.reportDate ?? 'm'}-${it.teamName}-${it.turbineName ?? ''}-${i}`}
                      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm first:pt-0 last:pb-0"
                    >
                      <span className="font-mono text-xs font-semibold text-ink">{it.templateCode}</span>
                      <span className="text-xs text-ink-muted">{tx(KIND_LABEL[it.kind] ?? 'Diario')}</span>
                      <span className="text-ink">{whenOf(it)}</span>
                      <span className="text-ink-muted">{it.teamName}</span>
                      {it.turbineName ? <span className="text-ink-muted">{tx('Torre {{nombre}}', { nombre: it.turbineName })}</span> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </PageState>
      </div>
    </BentoCard>
  );
};

export default HsePendingSection;
