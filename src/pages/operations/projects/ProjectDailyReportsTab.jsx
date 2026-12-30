import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getDailyReportsRepository } from '@/data/repositories/dailyReportsRepository';
import { getReportExportRepository } from '@/data/repositories/reportExportRepository';
import { addDays, todayIn } from '@/data/repositories/dailyPending';
import { usePermissions } from '@/contexts/PermissionsContext';
import DailyReportList from '@/components/dailyReports/DailyReportList';
import DailyReportDetail from '@/components/dailyReports/DailyReportDetail';
import { shortDay } from '@/components/dailyReports/dailyReportLabels';
import DownloadButtons from '@/components/reportExport/DownloadButtons';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { BTN_SECONDARY, FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';

const WINDOW_DAYS = 14;

const backHref = (project) => `/operaciones/proyectos/${project.id}/diarios`;

/** Aviso «n reportes pendientes: lun 28, mar 29» a partir de los pendientes del proyecto; nada si no falta ninguno. */
const PendingNotice = ({ project }) => {
  const [info, setInfo] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    getDailyReportsRepository()
      .listPending({ projectId: project.id })
      .then((list) => {
        if (cancelled) return;
        const mine = (list ?? []).find((p) => p.projectId === project.id);
        const dates = [...new Set((mine?.teams ?? []).flatMap((t) => t.days.map((d) => d.date)))].sort();
        setInfo(mine && mine.total > 0 && dates.length > 0 ? { n: mine.total, dias: dates.map(shortDay).join(', ') } : null);
      })
      // Un fallo de esta consulta no rompe la lista: simplemente no hay aviso.
      .catch(() => !cancelled && setInfo(null));
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  if (!info) return null;
  return (
    <p role="status" className="rounded-lg border border-line-medium px-4 py-3 text-sm font-medium text-ink">
      {info.n === 1 ? tx('1 reporte pendiente: {{dias}}', { dias: info.dias }) : tx('{{n}} reportes pendientes: {{dias}}', info)}
    </p>
  );
};

/** Lista de los últimos 14 días del proyecto; «Ver días anteriores» agrega 14 más. */
const ReportsList = ({ project }) => {
  const today = todayIn(project.timeZone, new Date());
  const [from, setFrom] = useState(() => addDays(today, -(WINDOW_DAYS - 1)));
  const [state, setState] = useState({ status: 'loading', rows: [], error: '' });

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getDailyReportsRepository()
      .listReports({ projectId: project.id, from, to: today })
      .then((rows) => !cancelled && setState({ status: 'ready', rows, error: '' }))
      .catch((e) => !cancelled && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
    return () => {
      cancelled = true;
    };
  }, [project.id, from, today]);
  useEffect(() => load(), [load]);

  const { status, rows, error } = state;
  const view = status === 'loading' && rows.length === 0 ? 'loading' : status === 'error' ? 'error' : rows.length === 0 ? 'empty' : 'ready';
  const canGoBack = !project.startDate || from > project.startDate;

  return (
    <div className="flex flex-col gap-4">
      <PendingNotice project={project} />
      <PageState
        status={view}
        error={error}
        onRetry={load}
        keepPrevious
        skeleton={<Skeleton lines={5} />}
        empty={<EmptyState>{tx('Este proyecto aún no tiene reportes diarios.')}</EmptyState>}
      >
        <DailyReportList rows={rows} showProject={false} hrefFor={(r) => `/operaciones/proyectos/${project.id}/diarios/${r.id}`} />
      </PageState>
      {canGoBack && view !== 'loading' && view !== 'error' ? (
        <button
          type="button"
          onClick={() => setFrom((f) => addDays(f, -WINDOW_DAYS))}
          disabled={status === 'loading'}
          className={cn(BTN_SECONDARY, 'min-h-11 self-center')}
        >
          {tx('Ver días anteriores')}
        </button>
      ) : null}
    </div>
  );
};

const NotFound = ({ project }) => (
  <div className="flex flex-col items-center gap-4 p-4">
    <EmptyState>{tx('No encontramos este reporte.')}</EmptyState>
    <Link to={backHref(project)} className={cn('inline-flex min-h-11 items-center text-sm text-ink-muted hover:text-ink', FOCUS_RING)}>
      {tx('Volver a los reportes')}
    </Link>
  </div>
);

/** Detalle de un reporte; uno que no existe o es de otro proyecto dice «No encontramos este reporte.». */
const ReportDetail = ({ project, reportId }) => {
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });

  const load = useCallback(() => {
    let cancelled = false;
    setState({ status: 'loading', data: null, error: '' });
    getDailyReportsRepository()
      .getReport(reportId)
      .then((data) => !cancelled && setState({ status: 'ready', data, error: '' }))
      .catch((e) => !cancelled && setState({ status: 'error', data: null, error: e?.message || '' }));
    return () => {
      cancelled = true;
    };
  }, [reportId]);
  useEffect(() => load(), [load]);

  const { status, data, error } = state;
  const found = data && data.report?.projectId === project.id;
  return (
    <PageState status={status} error={error} onRetry={load} skeleton={<Skeleton lines={8} />}>
      {found ? (
        <div className="flex flex-col gap-4">
          <DownloadButtons kind="daily" loadModel={() => getReportExportRepository().getDailyExport(reportId)} />
          <DailyReportDetail data={data} backTo={backHref(project)} />
        </div>
      ) : <NotFound project={project} />}
    </PageState>
  );
};

/**
 * Pestaña «Reportes diarios» del proyecto: sin `reportId`, aviso de pendientes y lista de los últimos 14 días; con
 * `reportId`, el detalle de solo lectura. Sin permiso `field_reports:read` no consulta nada.
 * @param {{ project: { id: string, line: string, startDate?: string|null, timeZone?: string|null }, reportId?: string }} props
 */
const ProjectDailyReportsTab = ({ project, reportId }) => {
  useTranslation();
  const { can } = usePermissions();
  if (!can('field_reports:read')) return <EmptyState>{tx('No tienes permiso para ver los reportes diarios.')}</EmptyState>;
  // `key`: al cambiar de proyecto o de reporte el estado interno (ventana de fechas, respuesta previa) empieza de cero.
  return reportId
    ? <ReportDetail key={`${project.id}/${reportId}`} project={project} reportId={reportId} />
    : <ReportsList key={project.id} project={project} />;
};

export default ProjectDailyReportsTab;
