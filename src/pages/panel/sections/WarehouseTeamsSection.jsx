import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx, dateLocale } from '@/i18n/tx';
import { getWarehouseRepository } from '@/data/repositories/warehouseRepository';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import StatusPill from '@/components/ui/StatusPill';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { BTN_PRIMARY } from '@/lib/classes';
import AssignMaterialDialog from './AssignMaterialDialog';
import { notifyWarehouseChanged } from './warehouseEvents';

const num = (n) => Number(n ?? 0).toLocaleString(dateLocale(), { maximumFractionDigits: 2 });
const TH = 'py-1 pr-3 font-medium';
const TH_NUM = `${TH} text-right`;
const TD_NUM = 'py-1.5 pr-3 text-right tabular-nums text-ink';

const TeamCard = ({ team, onAssign }) => (
  <section aria-label={team.teamName} className="flex flex-col gap-2 rounded-lg border border-line-subtle bg-surface-card p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h5 className="text-sm font-semibold text-ink">{team.teamName}</h5>
      <button type="button" className={`${BTN_PRIMARY} h-9 px-3 text-xs sm:h-9`} onClick={onAssign}>
        {tx('Asignar material')}
      </button>
    </div>
    {team.rows.length === 0 ? (
      <p className="text-sm text-ink-muted">{tx('Sin material asignado')}</p>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-ink-muted">
            <tr>
              <th scope="col" className={TH}>{tx('Material')}</th>
              <th scope="col" className={TH}>{tx('Unidad')}</th>
              <th scope="col" className={TH_NUM}>{tx('Asignado')}</th>
              <th scope="col" className={TH_NUM}>{tx('Consumido')}</th>
              <th scope="col" className={`${TH_NUM} pr-0`}>{tx('Restante')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {team.rows.map((r) => {
              const exceeded = r.exceeded || r.remaining < 0;
              return (
                <tr key={r.materialId}>
                  <td className="py-1.5 pr-3 text-ink">
                    {r.name}
                    {r.code && r.code !== r.name ? <span className="ml-1 font-mono text-xs text-ink-muted">{r.code}</span> : null}
                  </td>
                  <td className="py-1.5 pr-3 text-ink-muted">{r.unit ?? '—'}</td>
                  <td className={TD_NUM}>{num(r.assigned)}</td>
                  <td className={TD_NUM}>{num(r.consumed)}</td>
                  <td className={`${TD_NUM} pr-0`}>
                    <span className="inline-flex items-center justify-end gap-2">
                      <span className={exceeded ? 'text-error-text' : undefined}>{num(r.remaining)}</span>
                      {exceeded ? <StatusPill status="cancelled" label={tx('Excedido')} /> : null}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    )}
  </section>
);

/**
 * Almacén: material por equipo de cada proyecto programado, en ejecución o pausado (asignado, consumido y restante por
 * material; consumido de más o sin asignar sale como «Excedido»), con el diálogo para asignar material a un equipo.
 */
const WarehouseTeamsSection = () => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', projects: [], error: '' });
  const [assigning, setAssigning] = useState(null);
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
    getWarehouseRepository()
      .listTeamBalances()
      .then((projects) => current() && setState({ status: 'ready', projects, error: '' }))
      .catch((e) => current() && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, []);
  useEffect(() => load(), [load]);

  const { status, projects, error } = state;
  const view = status === 'loading' && projects.length === 0 ? 'loading' : status === 'error' ? 'error' : projects.length === 0 ? 'empty' : 'ready';

  return (
    <BentoCard flat className="p-0">
      <h3 className="border-b border-line-subtle px-4 py-3 text-sm font-semibold text-ink">{tx('Material por equipo')}</h3>
      <div className="p-4">
        <PageState
          status={view}
          error={error}
          onRetry={load}
          keepPrevious
          skeleton={<Skeleton lines={4} />}
          empty={<EmptyState>{tx('No hay proyectos activos')}</EmptyState>}
        >
          <div className="flex flex-col gap-6">
            {projects.map((p) => (
              <section key={p.projectId} aria-label={`${p.projectCode} · ${p.projectName}`} className="flex flex-col gap-3">
                <h4 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
                  <span className="font-mono text-xs text-ink-muted">{p.projectCode}</span>
                  <span>{p.projectName}</span>
                </h4>
                {p.teams.length === 0 ? (
                  <p className="text-sm text-ink-muted">{tx('Sin equipos activos')}</p>
                ) : (
                  <div className="grid gap-3 xl:grid-cols-2">
                    {p.teams.map((t) => (
                      <TeamCard key={t.teamId} team={t} onAssign={() => setAssigning(t)} />
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        </PageState>
      </div>
      {assigning ? (
        <AssignMaterialDialog
          key={assigning.teamId}
          open
          team={assigning}
          onOpenChange={(open) => !open && setAssigning(null)}
          onSaved={() => {
            setAssigning(null);
            load();
            notifyWarehouseChanged();
          }}
        />
      ) : null}
    </BentoCard>
  );
};

export default WarehouseTeamsSection;
