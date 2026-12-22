import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx, dateLocale } from '@/i18n/tx';
import { getWarehouseRepository } from '@/data/repositories/warehouseRepository';
import { isoWeekStart, shiftWeek, isoWeekLabel } from '@/lib/isoWeek';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';

const NAV_BTN =
  'rounded border border-line-subtle px-2 py-1 text-sm text-ink hover:bg-surface-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand';

const num = (n) => Number(n ?? 0).toLocaleString(dateLocale(), { maximumFractionDigits: 2 });

/**
 * Almacén: control semanal de material por proyecto activo (recibido, enviado y consumido por equipo), con los avisos
 * de consumo mayor al saldo de la semana arriba y un selector de semana (la actual por defecto).
 */
const WarehouseWeekSection = () => {
  useTranslation();
  const [weekStart, setWeekStart] = useState(() => isoWeekStart(new Date()));
  const [state, setState] = useState({ status: 'loading', projects: [], overuse: [], error: '' });
  const alive = useRef(true);
  const requestId = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(() => {
    const id = ++requestId.current;
    const current = () => alive.current && id === requestId.current;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const repo = getWarehouseRepository();
    Promise.all([repo.listWeek(weekStart), repo.listOveruse(weekStart)])
      .then(([projects, overuse]) => current() && setState({ status: 'ready', projects, overuse, error: '' }))
      .catch((e) => current() && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, [weekStart]);
  useEffect(() => load(), [load]);

  const { status, projects, overuse, error } = state;
  const view = status === 'loading' && projects.length === 0 ? 'loading' : status === 'error' ? 'error' : projects.length === 0 ? 'empty' : 'ready';

  return (
    <BentoCard flat className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">{tx('Control semanal de material')}</h3>
        <div className="flex items-center gap-2">
          <button type="button" className={NAV_BTN} aria-label={tx('Semana anterior')} onClick={() => setWeekStart((w) => shiftWeek(w, -1))}>
            ‹
          </button>
          <span className="text-sm text-ink" aria-live="polite">
            {isoWeekLabel(weekStart)}
          </span>
          <button type="button" className={NAV_BTN} aria-label={tx('Semana siguiente')} onClick={() => setWeekStart((w) => shiftWeek(w, 1))}>
            ›
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-4 p-4">
        {status !== 'error' && overuse.length > 0 ? (
          <section aria-label={tx('Avisos de sobreconsumo')} className="flex flex-col gap-1 rounded border border-line-subtle p-3">
            <h4 className="text-sm font-semibold text-ink">{tx('Consumo mayor al saldo del equipo')}</h4>
            <ul className="flex flex-col gap-1 text-sm text-ink-muted">
              {overuse.map((o) => (
                <li key={o.id}>{o.body}</li>
              ))}
            </ul>
          </section>
        ) : null}
        <PageState
          status={view}
          error={error}
          onRetry={load}
          keepPrevious
          skeleton={<Skeleton lines={4} />}
          empty={<EmptyState>{tx('Sin movimientos esta semana')}</EmptyState>}
        >
          <div className="flex flex-col gap-5">
            {projects.map((p) => (
              <section key={p.projectId} aria-label={`${p.projectCode} · ${p.projectName}`} className="flex flex-col gap-2">
                <h4 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
                  <span className="font-mono text-xs text-ink-muted">{p.projectCode}</span>
                  <span>{p.projectName}</span>
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs text-ink-muted">
                      <tr>
                        <th scope="col" className="py-1 pr-3 font-medium">{tx('Equipo')}</th>
                        <th scope="col" className="py-1 pr-3 font-medium">{tx('Material')}</th>
                        <th scope="col" className="py-1 pr-3 text-right font-medium">{tx('Recibido')}</th>
                        <th scope="col" className="py-1 pr-3 text-right font-medium">{tx('Enviado')}</th>
                        <th scope="col" className="py-1 text-right font-medium">{tx('Consumido')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle">
                      {p.rows.map((r, i) => (
                        <tr key={`${r.teamName}-${r.materialName}-${i}`}>
                          <td className="py-1.5 pr-3 text-ink-muted">{r.teamName}</td>
                          <td className="py-1.5 pr-3 text-ink">
                            {r.materialName}
                            {r.unit ? <span className="ml-1 text-xs text-ink-muted">({r.unit})</span> : null}
                          </td>
                          <td className="py-1.5 pr-3 text-right tabular-nums text-ink">{num(r.received)}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums text-ink">{num(r.sent)}</td>
                          <td className="py-1.5 text-right tabular-nums text-ink">{num(r.consumed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        </PageState>
      </div>
    </BentoCard>
  );
};

export default WarehouseWeekSection;
