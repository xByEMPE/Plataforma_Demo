import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import { dateLocale, tx } from '@/i18n/tx';
import PageHeader from '@/components/layout/PageHeader';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import InDevelopment from '@/components/feedback/InDevelopment';
import EmptyState from '@/components/ui/EmptyState';
import SearchableSelect from '@/components/ui/SearchableSelect';
import PendingProjectCard from '@/components/dailyReports/PendingProjectCard';
import DailyReportList from '@/components/dailyReports/DailyReportList';
import { usePermissions } from '@/contexts/PermissionsContext';
import { getDailyReportsRepository } from '@/data/repositories/dailyReportsRepository';
import { getProjectsRepository } from '@/data/repositories/projectsRepository';
import { addDays, todayIn } from '@/data/repositories/dailyPending';
import { DEFAULT_TIME_ZONE } from '@/data/repositories/projectWorkday';
import { PANEL_BY_ROLE } from '@/pages/panel/panelSections';
import { BTN_SECONDARY } from '@/lib/classes';
import { cn } from '@/lib/utils';

/** Lunes (YYYY-MM-DD) de la semana de una fecha. */
export const weekStart = (date) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

/** 'YYYY-MM-DD' → '28 dic' (día y mes abreviado en el idioma activo, calculado en UTC). */
const dayMonth = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(dateLocale(), { month: 'short', timeZone: 'UTC' });
  return `${d} ${month.replace('.', '')}`;
};

const WEEK_BTN = cn(BTN_SECONDARY, 'min-h-11 min-w-11 justify-center');

const SectionTitle = ({ id, children }) => (
  <h2 id={id} className="text-sm font-semibold text-ink">{children}</h2>
);

/** Proyectos activos de la línea: base del filtro y del alcance de la lista cuando se eligen «Todos». */
const useFieldProjects = (line) => {
  const [state, setState] = useState({ status: 'loading', projects: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getProjectsRepository()
      .listActiveFieldProjects({ line })
      .then((projects) => !cancelled && setState({ status: 'ready', projects: projects ?? [], error: '' }))
      .catch((e) => !cancelled && setState({ status: 'error', projects: [], error: e?.message || '' }));
    return () => {
      cancelled = true;
    };
  }, [line, attempt]);
  return [state, () => setAttempt((n) => n + 1)];
};

/** Pendientes de la línea (o del proyecto elegido). No dependen de la semana. */
const usePending = (line, projectId) => {
  const [state, setState] = useState({ status: 'loading', projects: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getDailyReportsRepository()
      .listPending(projectId ? { line, projectId } : { line })
      .then((list) => !cancelled && setState({ status: 'ready', projects: list ?? [], error: '' }))
      .catch((e) => !cancelled && setState({ status: 'error', projects: [], error: e?.message || '' }));
    return () => {
      cancelled = true;
    };
  }, [line, projectId, attempt]);
  return [state, () => setAttempt((n) => n + 1)];
};

/**
 * Reportes de la semana; sin proyectos en la línea no consulta nada. Las filas pertenecen a una consulta (`key`): al
 * cambiar semana, proyecto o alcance se descartan; solo un reintento de la misma consulta conserva las anteriores.
 */
const useWeekReports = ({ scope, projectId, from, to }) => {
  const [state, setState] = useState({ status: 'loading', rows: [], error: '', key: '' });
  const [attempt, setAttempt] = useState(0);
  const ids = scope.status === 'ready' ? scope.projects.map((p) => p.id) : null;
  const idsKey = ids ? ids.join(',') : null;
  const key = `${projectId}|${idsKey}|${from}|${to}`;
  useEffect(() => {
    if (scope.status === 'loading') {
      setState((s) => ({ ...s, status: 'loading', error: '' }));
      return undefined;
    }
    if (scope.status === 'error') {
      setState({ status: 'error', rows: [], error: scope.error, key });
      return undefined;
    }
    if (!projectId && idsKey === '') {
      setState({ status: 'ready', rows: [], error: '', key });
      return undefined;
    }
    let cancelled = false;
    setState((s) => ({ status: 'loading', rows: s.key === key ? s.rows : [], error: '', key }));
    const query = projectId ? { projectId, from, to } : { projectIds: idsKey.split(','), from, to };
    getDailyReportsRepository()
      .listReports(query)
      .then((rows) => !cancelled && setState({ status: 'ready', rows: rows ?? [], error: '', key }))
      .catch((e) => !cancelled && setState({ status: 'error', rows: [], error: e?.message || '', key }));
    return () => {
      cancelled = true;
    };
    // `scope` se resume en su estado y en `idsKey`: un objeto nuevo con los mismos proyectos no repite la consulta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope.status, scope.error, idsKey, projectId, from, to, attempt]);
  // En el render que sigue al cambio de consulta (antes de que corra el efecto) tampoco se ven filas ajenas.
  const view = state.key === key ? state : { status: 'loading', rows: [], error: '', key };
  return [view, () => setAttempt((n) => n + 1)];
};

/**
 * Operaciones › Reportes: pendientes de la línea, reportes de la semana elegida y (próximamente) el reporte semanal.
 * Filtros: proyecto y semana (lunes a domingo).
 */
const DailyReportsPage = () => {
  useTranslation();
  const { effectiveRoleKey } = usePermissions();
  const line = PANEL_BY_ROLE[effectiveRoleKey]?.line;

  const today = useMemo(() => todayIn(DEFAULT_TIME_ZONE, new Date()), []);
  const currentWeek = weekStart(today);
  const [from, setFrom] = useState(currentWeek);
  const to = addDays(from, 6);
  const [projectId, setProjectId] = useState('');

  const [scope, retryScope] = useFieldProjects(line);
  const [pending, retryPending] = usePending(line, projectId);
  const [reports, retryReports] = useWeekReports({ scope, projectId, from, to });

  const options = useMemo(
    () => [
      { value: '', label: tx('Todos los proyectos') },
      ...scope.projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })),
    ],
    [scope.projects],
  );

  // Aunque el repositorio ya filtra por proyecto, una respuesta rezagada no debe mostrar otro proyecto.
  const pendingProjects = projectId ? pending.projects.filter((p) => p.projectId === projectId) : pending.projects;
  const pendingView = pending.status === 'loading' && pendingProjects.length === 0 ? 'loading'
    : pending.status === 'error' ? 'error' : pendingProjects.length === 0 ? 'empty' : 'ready';
  const reportsView = reports.status === 'loading' && reports.rows.length === 0 ? 'loading'
    : reports.status === 'error' ? 'error' : reports.rows.length === 0 ? 'empty' : 'ready';

  const range = `${dayMonth(from)} – ${dayMonth(to)}`;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-4 text-ink sm:p-8">
      <OfflineBanner />
      <PageHeader icon={<FileText size={24} />} overline={tx('Operaciones')} title={tx('Reportes diarios y semanales')} />

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor="rep-proyecto" className="text-xs font-bold text-ink-muted">{tx('Proyecto')}</label>
          <SearchableSelect id="rep-proyecto" value={projectId} options={options} onChange={setProjectId} />
        </div>
        <div role="group" aria-label={tx('Semana')} className="flex flex-col gap-1">
          <span className="text-xs font-bold text-ink-muted">{tx('Semana')}</span>
          <div className="flex items-center gap-2">
            <button type="button" aria-label={tx('Semana anterior')} className={WEEK_BTN} onClick={() => setFrom((f) => addDays(f, -7))}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <span className="min-w-[8.5rem] text-center text-sm font-medium tabular-nums" aria-live="polite">{range}</span>
            <button
              type="button"
              aria-label={tx('Semana siguiente')}
              className={WEEK_BTN}
              disabled={from >= currentWeek}
              onClick={() => setFrom((f) => addDays(f, 7))}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <section aria-labelledby="rep-pendientes" className="flex flex-col gap-3">
        <SectionTitle id="rep-pendientes">{tx('Pendientes')}</SectionTitle>
        <PageState
          status={pendingView}
          error={pending.error}
          onRetry={retryPending}
          keepPrevious
          skeleton={<Skeleton lines={3} />}
          empty={<EmptyState>{tx('Todo al día.')}</EmptyState>}
        >
          <div className="flex flex-col gap-3">
            {pendingProjects.map((p) => <PendingProjectCard key={p.projectId} project={p} />)}
          </div>
        </PageState>
      </section>

      <section aria-labelledby="rep-semana" className="flex flex-col gap-3">
        <SectionTitle id="rep-semana">{tx('Reportes de la semana')}</SectionTitle>
        <PageState
          status={reportsView}
          error={reports.error}
          onRetry={scope.status === 'error' ? retryScope : retryReports}
          keepPrevious
          skeleton={<Skeleton lines={5} />}
          empty={<EmptyState>{tx('No hay reportes en esta semana.')}</EmptyState>}
        >
          <DailyReportList rows={reports.rows} showProject hrefFor={(r) => `/operaciones/proyectos/${r.projectId}/diarios/${r.id}`} />
        </PageState>
      </section>

      <InDevelopment compact title={tx('Reporte semanal')} />
    </div>
  );
};

export default DailyReportsPage;
