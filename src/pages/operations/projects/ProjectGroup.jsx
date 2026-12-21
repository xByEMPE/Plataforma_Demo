import React, { useEffect, useId } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import Pill from '@/components/ui/Pill';
import StatusPill from '@/components/ui/StatusPill';
import ServiceLineBadge from '@/components/ui/ServiceLineBadge';
import AvatarStack from '@/components/ui/AvatarStack';
import Skeleton from '@/components/feedback/Skeleton';
import PageState from '@/components/feedback/PageState';
import { TH } from '@/pages/admin/adminStyles';
import { FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { useProjectList } from './useProjectList';
import { useProjectsProgress } from './useProjectsProgress';
import ProgressCell from './ProgressCell';
import { InspectionRow } from './InspectionRows';
import { noteFor } from './projectView';

const EMPTY_TEXT = Object.freeze({
  activos: 'No hay proyectos activos.',
  planeados: 'No hay proyectos planeados.',
  concluidos: 'No hay proyectos concluidos.',
});
const TITLE = Object.freeze({ activos: 'Activos', planeados: 'Planeados', concluidos: 'Concluidos' });
const COLUMNS = Object.freeze([
  { id: 'code', label: 'Código' },
  { id: 'project', label: 'Proyecto' },
  { id: 'client', label: 'Cliente' },
  { id: 'line', label: 'Línea' },
  { id: 'status', label: 'Estado' },
  { id: 'progress', label: 'Avance' },
  { id: 'technicians', label: 'Técnicos' },
  { id: 'hours', label: 'Horas ayer · semana' },
]);
const NO_INSPECTIONS = Object.freeze([]);

const ProjectRow = ({ row, progress, progressLoading, showTechnicians }) => {
  const note = noteFor(row);
  const navigate = useNavigate();
  const to = `/operaciones/proyectos/${row.id}`;
  // Toda la fila abre el proyecto (el enlace del nombre sigue siendo el acceso para teclado y lectores de pantalla)
  return (
    <tr
      onClick={(e) => {
        if (!e.target.closest('a,button')) navigate(to);
      }}
      className="group cursor-pointer border-b border-line-subtle transition-colors duration-150 last:border-0 hover:bg-info/10"
    >
      <td className="whitespace-nowrap px-4 py-3 text-xs">
        <span className="font-mono font-semibold text-ink">{row.code}</span>
        {row.isLegacy ? (
          <Pill bordered className="ml-2 border-line-medium text-ink-muted">
            {tx('LEGADO')}
          </Pill>
        ) : null}
      </td>
      <td className="min-w-[14rem] px-4 py-3">
        <Link to={to} className={cn('text-sm font-medium text-ink group-hover:text-info', FOCUS_RING)}>
          {row.name}
        </Link>
        <p className="text-xs text-ink-muted">
          {row.parkName}
          {row.wtg != null ? ` · ${row.wtg} WTG` : ''}
        </p>
      </td>
      <td className="px-4 py-3 text-sm text-ink">{row.clientName}</td>
      <td className="px-4 py-3">
        <ServiceLineBadge line={row.line} short />
      </td>
      <td className="px-4 py-3">
        <StatusPill status={row.lifecycle.pill} label={tx(row.lifecycle.label)} />
        {note ? <p className="mt-1 text-xs text-ink-muted">{note}</p> : null}
      </td>
      <td className="px-4 py-3">
        <ProgressCell value={progress} loading={progressLoading} />
      </td>
      {showTechnicians ? (
        <td className="px-4 py-3">
          <AvatarStack people={row.technicians} />
        </td>
      ) : null}
      <td className="whitespace-nowrap px-4 py-3 text-sm text-ink-muted" title={tx('Sin datos todavía')}>
        —
      </td>
      <td className="w-8 px-3 py-3" aria-hidden="true">
        <ChevronRight size={18} className="text-ink-muted transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-info" />
      </td>
    </tr>
  );
};

/**
 * Grupo colapsable de la lista de Proyectos (Activos | Planeados | Concluidos) con sus 5 estados. Cada grupo
 * consulta por su cuenta; Concluidos se pagina.
 * @param {{
 *   group: 'activos'|'planeados'|'concluidos', line?: string, search?: string, clientId?: string, year?: number, ownerEmail?: string, enabled?: boolean,
 *   collapsed: boolean, onToggle: () => void, own?: boolean, showTechnicians?: boolean,
 *   page?: number, pageSize?: number, onPage?: (p: number) => void, onPageSize?: (n: number) => void
 * }} props
 * `showTechnicians=false` (vista del cliente) quita la columna Técnicos y sus nombres.
 * `inspections`: inspecciones de la plataforma anterior ya filtradas para este grupo; van después de los proyectos
 * del backoffice (en la última página de Concluidos) y piden su avance por fila (`approvedOnly` para el cliente).
 */
const ProjectGroup = ({
  group, line, search, clientId, year, ownerEmail, enabled = true, collapsed, onToggle, own = false, showTechnicians = true,
  page = 1, pageSize = 100, onPage, onPageSize, inspections = NO_INSPECTIONS, approvedOnly = false,
}) => {
  useTranslation();
  const headingId = useId();
  const paged = group === 'concluidos';
  const { status, rows, total, error, reload } = useProjectList(
    { group, line, search: search || undefined, clientId: clientId || undefined, year: year || undefined, ownerEmail, page: paged ? page : 1, pageSize },
    enabled,
  );
  // Una consulta de avance por grupo con los ids de la página visible (se repite solo si cambian los ids)
  const { progress, loading: progressLoading } = useProjectsProgress(rows.map((r) => r.id));
  const columns = showTechnicians ? COLUMNS : COLUMNS.filter((c) => c.id !== 'technicians');
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // Las inspecciones no se paginan todavía: van tras la última página de proyectos del backoffice.
  const legacy = !paged || page >= totalPages ? inspections : NO_INSPECTIONS;

  // Página fuera de rango (p. ej. tras filtrar): vuelve a la última que existe.
  useEffect(() => {
    if (paged && status === 'ready' && total > 0 && page > totalPages) onPage?.(totalPages);
  }, [paged, status, total, page, totalPages, onPage]);

  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  // El esqueleto solo si no hay nada que mostrar: con filas (también solo de inspecciones) se recarga en sitio, sin
  // remontar las filas de inspección (se cerraría su mapa y repetirían sus consultas).
  const shown = rows.length + legacy.length;
  const state = status === 'loading' && shown === 0 ? 'loading' : status === 'error' ? 'error' : shown === 0 ? 'empty' : 'ready';
  const emptyText = own ? 'No tienes proyectos asignados en este grupo.' : clientId || year ? 'Ningún proyecto coincide con los filtros.' : search ? 'Ningún proyecto coincide con la búsqueda.' : EMPTY_TEXT[group];

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="mb-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className={cn('flex items-center gap-2 rounded-md px-1 py-1 text-sm font-semibold uppercase tracking-wider text-ink', FOCUS_RING)}
        >
          <ChevronDown size={16} aria-hidden="true" className={cn('transition-transform', collapsed && '-rotate-90')} />
          {tx(TITLE[group])}
          <span className="rounded-full bg-line-subtle px-2 text-xs font-bold text-ink-muted">{status === 'ready' || rows.length ? total + inspections.length : '…'}</span>
        </button>
      </h2>
      {collapsed ? null : (
        <BentoCard flat className="overflow-hidden p-0">
          <PageState
            status={state}
            error={error}
            onRetry={reload}
            keepPrevious
            skeleton={<Skeleton lines={5} className="p-5" />}
            empty={<EmptyState>{tx(emptyText)}</EmptyState>}
          >
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead>
                  <tr className="border-b border-line-subtle">
                    {columns.map((c) => (
                      <th key={c.id} scope="col" className={TH}>
                        {tx(c.label)}
                      </th>
                    ))}
                    <th scope="col" className={TH}><span className="sr-only">{tx('Abrir')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <ProjectRow
                      key={row.id}
                      row={row}
                      progress={progress[row.id]}
                      progressLoading={progressLoading}
                      showTechnicians={showTechnicians}
                    />
                  ))}
                  {legacy.map((project) => (
                    <InspectionRow
                      key={`inspeccion-${project.id}`}
                      project={project}
                      showTechnicians={showTechnicians}
                      approvedOnly={approvedOnly}
                      colSpan={columns.length + 1}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {paged && total > 0 ? (
              <Pagination
                rangeText={tx('{{from}}–{{to}} de {{total}}', { from, to, total })}
                perPageLabel={tx('Por página')}
                pageSize={pageSize}
                pageSizes={[25, 50, 100]}
                onPageSizeChange={(n) => onPageSize?.(n)}
                page={page}
                totalPages={totalPages}
                onPageChange={(p) => onPage?.(Math.min(Math.max(1, p), totalPages))}
                pageText={tx('{{page}} / {{pages}}', { page, pages: totalPages })}
                prevLabel={tx('Página anterior')}
                nextLabel={tx('Página siguiente')}
              />
            ) : null}
          </PageState>
        </BentoCard>
      )}
    </section>
  );
};

export default ProjectGroup;
