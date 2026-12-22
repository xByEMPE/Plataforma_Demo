import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getClientProjectsRepository } from '@/data/repositories/clientProjectsRepository';
import ListTemplate from '@/components/templates/ListTemplate';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import { shortDate } from '@/pages/operations/projects/projectView';

const DASH = '—';

const damageMeta = (d) =>
  [d.bladePosition ? tx('Pala: {{value}}', { value: d.bladePosition }) : null, d.locationCode, d.damageType].filter(Boolean).join(' · ');

/** Daños liberados de un proyecto, bajo el nombre del proyecto. */
const ProjectGroup = ({ name, damages }) => {
  const id = useId();
  return (
    <BentoCard as="section" flat aria-labelledby={id} className="p-5">
      <h2 id={id} className="mb-3 text-sm font-bold text-ink">
        {name}
      </h2>
      <ul className="flex flex-col">
        {damages.map((d) => (
          <li key={d.id} className="flex items-baseline justify-between gap-3 border-b border-line-subtle py-2 last:border-0">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">{d.turbineName || DASH}</p>
              {damageMeta(d) ? <p className="text-xs text-ink-muted">{damageMeta(d)}</p> : null}
            </div>
            <span className="shrink-0 text-xs text-ink-muted">{shortDate(d.releasedAt) || DASH}</span>
          </li>
        ))}
      </ul>
    </BentoCard>
  );
};

/**
 * Reparaciones publicadas (cliente): los daños que Calidad ya liberó, agrupados por proyecto. Solo lectura: sin
 * aprobar, rechazar ni estados internos. Lee únicamente las vistas del cliente.
 */
const ClientPublishedRepairsPage = () => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', groups: [], error: '' });

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const repo = getClientProjectsRepository();
    Promise.all([repo.listProjects(), repo.listReleasedDamages()])
      .then(([projects, damages]) => {
        if (cancelled) return;
        setState({ status: 'ready', groups: group(projects ?? [], damages ?? []), error: '' });
      })
      .catch((e) => !cancelled && setState({ status: 'error', groups: [], error: e?.message || '' }));
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => load(), [load]);

  const { status, groups, error } = state;
  const view = status === 'ready' && groups.length === 0 ? 'empty' : status;
  const content = useMemo(
    () => groups.map((g) => <ProjectGroup key={g.projectId} name={g.name} damages={g.damages} />),
    [groups],
  );

  return (
    <ListTemplate
      header={{ overline: tx('Operaciones'), icon: <CheckCircle2 />, title: tx('Reparaciones publicadas') }}
      banner={<OfflineBanner />}
    >
      <PageState
        status={view}
        error={error}
        onRetry={load}
        skeleton={<Skeleton lines={5} className="p-5" />}
        empty={<EmptyState>{tx('Aún no hay reparaciones publicadas')}</EmptyState>}
      >
        <div className="flex flex-col gap-4">{content}</div>
      </PageState>
    </ListTemplate>
  );
};

/** Agrupa por proyecto en el orden de la lista de proyectos; los daños sin proyecto conocido van al final. */
function group(projects, damages) {
  const byProject = new Map();
  for (const d of damages) {
    if (!byProject.has(d.projectId)) byProject.set(d.projectId, []);
    byProject.get(d.projectId).push(d);
  }
  const groups = [];
  for (const p of projects) {
    const rows = byProject.get(p.id);
    if (!rows) continue;
    groups.push({ projectId: p.id, name: p.name, damages: rows });
    byProject.delete(p.id);
  }
  for (const [projectId, rows] of byProject) groups.push({ projectId, name: tx('Proyecto'), damages: rows });
  return groups;
}

export default ClientPublishedRepairsPage;
