import React, { useCallback, useEffect, useState } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import Skeleton from '@/components/feedback/Skeleton';
import TurbineMapSection from '@/components/maps/TurbineMapSection';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useProjectMapData } from '@/hooks/useProjectMapData';
import { buildMapItems } from '@/lib/mapItems';
import { signImageUrl } from '@/lib/storageUrls';
import { inspectionTurbineState, lpsTurbineDone } from '@/lib/inspectionProgress';
import { BTN_DANGER, BTN_INFO } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { getInspectionTurbines } from '@/data/repositories/inspectionProjectsRepository';

const stateLabel = (key) => (key === 'done' ? tx('Completado') : key === 'progress' ? tx('En progreso') : tx('Pendiente'));

/** Visor de un aerogenerador según el tipo de inspección: Dron → reporte, LPS → mediciones. */
const viewerPath = (project, name) =>
  `/${project.type === 'LPS' ? 'lps-viewer' : 'report-viewer'}/${project.id}/${encodeURIComponent(name)}`;

const openViewer = (project, item) => {
  window.open(viewerPath(project, item.name), '_blank', 'noopener,noreferrer');
};

/** Estado de una turbina en el mapa: dron por secciones capturadas o aprobación; LPS hecha o pendiente. */
const turbineState = (type, turbine, row) => {
  if (type === 'LPS') return lpsTurbineDone(turbine) ? 'done' : 'pending';
  return inspectionTurbineState(turbine, row);
};

/**
 * Datos de inspección de un proyecto de la plataforma anterior: mapa de aerogeneradores con su estado. Abrir uno hecho
 * lleva a su visor en una pestaña nueva (Dron → /report-viewer, LPS → /lps-viewer).
 * @param {{ project: { id: string, type: 'Dron'|'LPS' }, approvedOnly?: boolean }} props
 */
const InspectionDataPanel = ({ project, approvedOnly = false }) => {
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
  const stateOf = (turbine) => turbineState(project.type, turbine, rowById.get(turbine.id));
  const items = buildMapItems({
    turbines: state.turbines,
    mapRows: mapData.rows,
    resolveStatus: (turbine) => {
      const key = stateOf(turbine);
      return { key, label: stateLabel(key) };
    },
    canOpenReport: (turbine) => stateOf(turbine) === 'done',
  });
  return (
    <TurbineMapSection
      items={items}
      loading={mapData.loading && mapData.rows === null}
      error={mapData.error}
      onRetry={mapData.reload}
      onOpenReport={(item) => openViewer(project, item)}
      getPhotoUrl={signImageUrl}
    />
  );
};

/**
 * Botón «Ver datos» que abre un diálogo con los datos de inspección del proyecto (tarjetas de Inspecciones y Captura LPS).
 * @param {{ project: { id: string, type: 'Dron'|'LPS', name: string }, className?: string }} props
 */
export const InspectionDataButton = ({ project, className }) => {
  useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(BTN_INFO, className)}>
        <MapIcon size={15} aria-hidden="true" />
        {tx('Ver datos')}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto p-0">
          <DialogHeader className="border-b border-line-subtle px-6 py-4 pr-12">
            <DialogTitle>{project.name}</DialogTitle>
            <DialogDescription>{tx('Aerogeneradores del proyecto y su estado de inspección.')}</DialogDescription>
          </DialogHeader>
          {open ? <InspectionDataPanel project={{ id: project.id, type: project.type }} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
};

export { InspectionDataPanel };
export default InspectionDataPanel;
