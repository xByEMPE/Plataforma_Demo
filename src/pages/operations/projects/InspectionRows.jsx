import React, { useCallback, useEffect, useId, useState } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import Pill from '@/components/ui/Pill';
import StatusPill from '@/components/ui/StatusPill';
import ServiceLineBadge from '@/components/ui/ServiceLineBadge';
import Skeleton from '@/components/feedback/Skeleton';
import TurbineMapSection from '@/components/maps/TurbineMapSection';
import { useProjectMapData } from '@/hooks/useProjectMapData';
import { buildMapItems } from '@/lib/mapItems';
import { signImageUrl } from '@/lib/storageUrls';
import { inspectionTurbineState } from '@/lib/inspectionProgress';
import { BTN_DANGER, BTN_INFO } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { getInspectionProgress, getInspectionTurbines, listInspectionProjects } from '@/data/repositories/inspectionProjectsRepository';
import ProgressCell from './ProgressCell';

const DASH = '—';
const GROUP_PILL = Object.freeze({ activos: 'progress', planeados: 'planning', concluidos: 'done' });

/**
 * Inspecciones de la plataforma anterior (una sola consulta por pantalla). Un fallo se registra y deja la lista vacía:
 * la lista de proyectos del backoffice sigue funcionando.
 */
export const useInspectionProjects = () => {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let cancelled = false;
    listInspectionProjects()
      .then((rows) => !cancelled && setItems(rows ?? []))
      .catch((error) => {
        console.error('Inspecciones de la plataforma anterior:', error);
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return items;
};

/**
 * Filtros de la lista aplicados a las inspecciones: nombre, línea (son de palas: fuera con Mantenimiento), año de
 * creación y cliente (por nombre, porque la tabla anterior guarda el cliente como texto).
 * @param {Array} items
 * @param {{ line?: string, search?: string, clientId?: string, clientName?: string|null, year?: string|number }} filters
 */
export const filterInspections = (items, { line, search, clientId, clientName, year }) => {
  if (line === 'Mantenimiento') return [];
  const q = (search ?? '').trim().toLowerCase();
  const client = (clientName ?? '').trim().toLowerCase();
  return (items ?? []).filter(
    (p) =>
      (!q || (p.name ?? '').toLowerCase().includes(q)) &&
      (!year || p.createdYear === Number(year)) &&
      (!clientId || (client !== '' && (p.clientName ?? '').trim().toLowerCase() === client)),
  );
};

/** Avance de una fila, pedido al mostrarse (no bloquea la lista). */
export const useInspectionRowProgress =(project, approvedOnly) => {
  const [state, setState] = useState({ loading: true, value: null });
  const { id, type, wtg } = project;
  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, value: null });
    getInspectionProgress({ id, type, wtg }, { approvedOnly })
      .then((value) => !cancelled && setState({ loading: false, value }))
      .catch((error) => {
        console.error('Avance de la inspección:', error);
        if (!cancelled) setState({ loading: false, value: null });
      });
    return () => {
      cancelled = true;
    };
  }, [id, type, wtg, approvedOnly]);
  return state;
};

const stateLabel = (key) => (key === 'done' ? tx('Completado') : key === 'progress' ? tx('En progreso') : tx('Pendiente'));

const openReport = (projectId, item) => {
  window.open(`/report-viewer/${projectId}/${encodeURIComponent(item.name)}`, '_blank', 'noopener,noreferrer');
};

/** Mapa de turbinas de una inspección con dron (lo que antes mostraba Progreso General). */
export const InspectionMap =({ project, approvedOnly }) => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', turbines: [], progressRows: [], error: null });
  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: null }));
    getInspectionTurbines({ id: project.id, type: project.type }, { approvedOnly })
      .then(({ turbines, progressRows }) => !cancelled && setState({ status: 'ready', turbines, progressRows, error: null }))
      .catch((error) => !cancelled && setState({ status: 'error', turbines: [], progressRows: [], error }));
    return () => {
      cancelled = true;
    };
  }, [project.id, project.type, approvedOnly]);
  useEffect(() => load(), [load]);

  const mapData = useProjectMapData(project.id, state.status === 'ready', state.turbines.length);

  if (state.status === 'loading') {
    return (
      <div role="status" aria-label={tx('Cargando mapa')}>
        <Skeleton lines={4} className="p-5" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">
        <span>{tx('No se pudieron cargar las turbinas.')}</span>
        <button type="button" onClick={load} className={cn(BTN_DANGER, '!h-8 !px-3')}>
          {tx('Reintentar')}
        </button>
      </div>
    );
  }
  if (state.turbines.length === 0) {
    return <p className="px-5 py-6 text-sm text-ink-muted">{tx('Sin turbinas registradas.')}</p>;
  }
  const rowById = new Map(state.progressRows.map((r) => [r.turbine_id, r]));
  const items = buildMapItems({
    turbines: state.turbines,
    mapRows: mapData.rows,
    resolveStatus: (turbine) => {
      const key = inspectionTurbineState(turbine, rowById.get(turbine.id));
      return { key, label: stateLabel(key) };
    },
    canOpenReport: (turbine) => inspectionTurbineState(turbine, rowById.get(turbine.id)) === 'done',
  });
  return (
    <TurbineMapSection
      items={items}
      loading={mapData.loading && mapData.rows === null}
      error={mapData.error}
      onRetry={mapData.reload}
      onOpenReport={(item) => openReport(project.id, item)}
      getPhotoUrl={signImageUrl}
    />
  );
};

/**
 * Fila de una inspección de la plataforma anterior dentro de la tabla de un grupo de Proyectos. No abre el detalle
 * del backoffice; las de dron despliegan su mapa debajo con «Ver mapa».
 * @param {{ project: object, showTechnicians: boolean, approvedOnly: boolean, colSpan: number }} props
 */
export const InspectionRow = ({ project, showTechnicians, approvedOnly, colSpan }) => {
  useTranslation();
  const mapId = useId();
  const [open, setOpen] = useState(false);
  const progress = useInspectionRowProgress(project, approvedOnly);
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
          <p className="text-xs text-ink-muted">
            {project.parkName}
            {project.wtg != null ? ` · ${project.wtg} WTG` : ''}
          </p>
        </td>
        <td className="px-4 py-3 text-sm text-ink">{project.clientName}</td>
        <td className="px-4 py-3">
          <ServiceLineBadge line="Palas" short />
        </td>
        <td className="px-4 py-3">
          <StatusPill status={GROUP_PILL[project.group] ?? 'pending'} label={project.status || DASH} />
        </td>
        <td className="px-4 py-3">
          <ProgressCell value={progress.value} loading={progress.loading} />
        </td>
        {showTechnicians ? <td className="px-4 py-3 text-sm text-ink-muted">{DASH}</td> : null}
        <td className="whitespace-nowrap px-4 py-3 text-sm text-ink-muted" title={tx('Sin datos todavía')}>
          {DASH}
        </td>
        <td className="whitespace-nowrap px-3 py-3">
          {isDron ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={mapId}
              onClick={() => setOpen((o) => !o)}
              className={cn(BTN_INFO, '!h-8 !px-3 text-xs')}
            >
              <MapIcon size={14} aria-hidden="true" />
              {tx('Ver mapa')}
            </button>
          ) : null}
        </td>
      </tr>
      {isDron && open ? (
        <tr id={mapId} className="border-b border-line-subtle bg-surface-card/40">
          <td colSpan={colSpan} className="p-0">
            <InspectionMap project={project} approvedOnly={approvedOnly} />
          </td>
        </tr>
      ) : null}
    </>
  );
};
