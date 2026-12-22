import React, { useCallback, useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, FolderKanban, Map as MapIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getClientProjectsRepository } from '@/data/repositories/clientProjectsRepository';
import ListTemplate from '@/components/templates/ListTemplate';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import Pill from '@/components/ui/Pill';
import Skeleton from '@/components/feedback/Skeleton';
import PageState from '@/components/feedback/PageState';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import { TH } from '@/pages/admin/adminStyles';
import { BTN_INFO, FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { useProjectsProgress } from './useProjectsProgress';
import ProgressCell from './ProgressCell';
import { InspectionMap, useInspectionProjects, useInspectionRowProgress } from './InspectionRows';

const COLUMNS = Object.freeze(['Código', 'Proyecto', 'Parque', 'Avance']);

const ParkCell = ({ name, location }) => (
  <td className="px-4 py-3">
    <span className="text-sm text-ink">{name}</span>
    {location && location !== '—' ? <p className="text-xs text-ink-muted">{location}</p> : null}
  </td>
);

const ClientProjectRow = ({ row, progress, progressLoading }) => {
  const navigate = useNavigate();
  const to = `/operaciones/proyectos/${row.id}`;
  return (
    <tr
      onClick={(e) => {
        if (!e.target.closest('a,button')) navigate(to);
      }}
      className="group cursor-pointer border-b border-line-subtle transition-colors duration-150 last:border-0 hover:bg-info/10"
    >
      <td className="whitespace-nowrap px-4 py-3 text-xs">
        <span className="font-mono font-semibold text-ink">{row.code}</span>
      </td>
      <td className="min-w-[14rem] px-4 py-3">
        <Link to={to} className={cn('text-sm font-medium text-ink group-hover:text-info', FOCUS_RING)}>
          {row.name}
        </Link>
        <p className="text-xs text-ink-muted">
          {row.serviceName}
          {row.wtg != null ? ` · ${row.wtg} WTG` : ''}
        </p>
      </td>
      <ParkCell name={row.parkName} location={row.parkLocation} />
      <td className="px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <ProgressCell value={progress} loading={progressLoading} />
          <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink-muted transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-info" />
        </div>
      </td>
    </tr>
  );
};

/** Inspección de la plataforma anterior: avance de turbinas aprobadas, sin estado; las de dron abren su mapa debajo. */
const ClientInspectionRow = ({ project }) => {
  useTranslation();
  const mapId = useId();
  const [open, setOpen] = useState(false);
  const progress = useInspectionRowProgress(project, true);
  const isDron = project.type === 'Dron';
  return (
    <>
      <tr className="border-b border-line-subtle last:border-0">
        <td className="whitespace-nowrap px-4 py-3 text-xs">
          <Pill bordered className="border-line-medium text-ink-muted">
            {project.type === 'LPS' ? tx('Inspección · LPS') : tx('Inspección · Dron')}
          </Pill>
        </td>
        <td className="min-w-[14rem] px-4 py-3">
          <span className="text-sm font-medium text-ink">{project.name}</span>
          {project.wtg != null ? <p className="text-xs text-ink-muted">{`${project.wtg} WTG`}</p> : null}
          {isDron ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={mapId}
              onClick={() => setOpen((o) => !o)}
              className={cn(BTN_INFO, 'mt-2 !h-8 !px-3 text-xs')}
            >
              <MapIcon size={14} aria-hidden="true" />
              {tx('Ver mapa')}
            </button>
          ) : null}
        </td>
        <ParkCell name={project.parkName} />
        <td className="px-4 py-3">
          <ProgressCell value={progress.value} loading={progress.loading} />
        </td>
      </tr>
      {isDron && open ? (
        <tr id={mapId} className="border-b border-line-subtle bg-surface-card/40">
          <td colSpan={COLUMNS.length} className="p-0">
            <InspectionMap project={project} approvedOnly />
          </td>
        </tr>
      ) : null}
    </>
  );
};

/**
 * Proyectos del cliente: una sola lista «Mis proyectos» (sin grupos, estados, línea, horas ni filtros internos) con
 * Código, Proyecto, Parque y Avance. Lee solo `client_projects` y suma las inspecciones de su empresa (la base ya las
 * limita) con su avance de turbinas aprobadas.
 */
const ClientProjectsList = () => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', rows: [], error: '' });
  const inspections = useInspectionProjects();

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getClientProjectsRepository()
      .listProjects()
      .then((rows) => !cancelled && setState({ status: 'ready', rows: rows ?? [], error: '' }))
      .catch((e) => !cancelled && setState({ status: 'error', rows: [], error: e?.message || '' }));
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => load(), [load]);

  const { rows, status, error } = state;
  const { progress, loading: progressLoading } = useProjectsProgress(rows.map((r) => r.id));
  const shown = rows.length + inspections.length;
  const view = status === 'error' ? 'error' : status === 'loading' && shown === 0 ? 'loading' : shown === 0 ? 'empty' : 'ready';

  return (
    <ListTemplate
      header={{ overline: tx('Operaciones'), icon: <FolderKanban />, title: tx('Mis proyectos') }}
      banner={<OfflineBanner />}
    >
      <BentoCard flat className="overflow-hidden p-0">
        <PageState
          status={view}
          error={error}
          onRetry={load}
          keepPrevious={shown > 0}
          skeleton={<Skeleton lines={5} className="p-5" />}
          empty={<EmptyState>{tx('Aún no tienes proyectos.')}</EmptyState>}
        >
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead>
                <tr className="border-b border-line-subtle">
                  {COLUMNS.map((label) => (
                    <th key={label} scope="col" className={TH}>
                      {tx(label)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <ClientProjectRow key={row.id} row={row} progress={progress[row.id]} progressLoading={progressLoading} />
                ))}
                {inspections.map((project) => (
                  <ClientInspectionRow key={`inspeccion-${project.id}`} project={project} />
                ))}
              </tbody>
            </table>
          </div>
        </PageState>
      </BentoCard>
    </ListTemplate>
  );
};

export default ClientProjectsList;
