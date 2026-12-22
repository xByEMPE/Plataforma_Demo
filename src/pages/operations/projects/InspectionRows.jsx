import React, { useEffect, useId, useState } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import Pill from '@/components/ui/Pill';
import StatusPill from '@/components/ui/StatusPill';
import ServiceLineBadge from '@/components/ui/ServiceLineBadge';
import InspectionDataPanel from '@/components/inspections/InspectionDataPanel';
import { BTN_INFO } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { getInspectionProgress, listInspectionProjects } from '@/data/repositories/inspectionProjectsRepository';
import ProgressCell from './ProgressCell';

const DASH = '—';
const GROUP_PILL = Object.freeze({ activos: 'progress', planeados: 'planning', concluidos: 'done' });

/**
 * Inspecciones de la plataforma anterior (una sola consulta por pantalla). Un fallo se registra y deja la lista vacía:
 * la lista de proyectos del backoffice sigue funcionando. `client`: lee la vista permitida para el cliente.
 * @param {{ client?: boolean }} [options]
 */
export const useInspectionProjects = ({ client = false } = {}) => {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let cancelled = false;
    listInspectionProjects({ client })
      .then((rows) => !cancelled && setItems(rows ?? []))
      .catch((error) => {
        console.error('Inspecciones de la plataforma anterior:', error);
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [client]);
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

/**
 * Fila de una inspección de la plataforma anterior dentro de la tabla de un grupo de Proyectos. No abre el detalle
 * del backoffice; «Ver mapa» despliega debajo sus datos de inspección (dron y LPS).
 * @param {{ project: object, showTechnicians: boolean, approvedOnly: boolean, colSpan: number }} props
 */
export const InspectionRow = ({ project, showTechnicians, approvedOnly, colSpan }) => {
  useTranslation();
  const mapId = useId();
  const [open, setOpen] = useState(false);
  const progress = useInspectionRowProgress(project, approvedOnly);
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
        </td>
      </tr>
      {open ? (
        <tr id={mapId} className="border-b border-line-subtle bg-surface-card/40">
          <td colSpan={colSpan} className="p-0">
            <InspectionDataPanel project={project} approvedOnly={approvedOnly} />
          </td>
        </tr>
      ) : null}
    </>
  );
};
