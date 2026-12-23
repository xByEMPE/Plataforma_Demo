import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck } from 'lucide-react';
import { tx, dateLocale } from '@/i18n/tx';
import TreeBrowserTemplate from '@/components/templates/TreeBrowserTemplate';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { getRepairReviewRepository } from '@/data/repositories/repairReviewRepository';
import DamageReviewDetail from '@/pages/operations/review/DamageReviewDetail';
import { cn } from '@/lib/utils';

const monthName = (year, month) => new Date(year, month - 1, 1).toLocaleDateString(dateLocale(), { month: 'long' });
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const label = (d) =>
  [d.projectCode, d.turbine, d.blade ? `${tx('Pala')} ${d.blade}` : null, d.location, d.damageType, d.releasedAt ? tx('Liberado {{fecha}}', { fecha: fmtDate(d.releasedAt) }) : null]
    .filter(Boolean).join(' · ');

/** Agrupa la lista plana (cliente, año, mes) en cliente → año → mes. */
const buildTree = (groups) => {
  const clients = new Map();
  groups.forEach((g) => {
    const years = clients.get(g.client) ?? new Map();
    const months = years.get(g.year) ?? [];
    months.push(g);
    years.set(g.year, months);
    clients.set(g.client, years);
  });
  return clients;
};

/** Archivo de reparaciones liberadas: árbol Cliente → Año → Mes → daños; el clic abre el detalle en solo lectura. */
const RepairArchive = () => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', groups: [], error: '' });
  const [selected, setSelected] = useState(null);

  const load = useCallback(() => {
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getRepairReviewRepository()
      .listArchive()
      .then((groups) => setState({ status: groups.length ? 'ready' : 'empty', groups, error: '' }))
      .catch((e) => setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, []);
  useEffect(() => { load(); }, [load]);

  const tree = (
    <nav aria-label={tx('Archivo de reparaciones')} className="space-y-3 text-sm">
      {[...buildTree(state.groups)].map(([client, years]) => (
        <div key={client}>
          <p className="font-semibold">{client || tx('Sin cliente')}</p>
          {[...years].map(([year, months]) => (
            <div key={year} className="ml-3">
              <p className="font-medium text-ink-muted">{year}</p>
              {months.map((g) => (
                <div key={g.month} className="ml-3">
                  <p className="capitalize text-ink-muted">{monthName(g.year, g.month)}</p>
                  <ul className="ml-3">
                    {g.damages.map((d) => (
                      <li key={d.damageId}>
                        <button type="button" onClick={() => setSelected(d.damageId)}
                          className={cn('text-left underline-offset-2 hover:underline', selected === d.damageId && 'font-semibold text-brand')}>
                          {label(d)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </nav>
  );

  return (
    <PageState status={state.status} error={state.error} onRetry={load} skeleton={<Skeleton lines={5} />}
      empty={<EmptyState icon={ClipboardCheck}>{tx('Aún no hay reparaciones liberadas')}</EmptyState>}>
      <TreeBrowserTemplate tree={tree}>
        {selected ? <DamageReviewDetail key={selected} damageId={selected} readOnly /> : (
          <p className="rounded-lg border border-dashed border-line-subtle p-6 text-center text-sm text-ink-muted">{tx('Elige un daño del archivo para verlo.')}</p>
        )}
      </TreeBrowserTemplate>
    </PageState>
  );
};

export default RepairArchive;
