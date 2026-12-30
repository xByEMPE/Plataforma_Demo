import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getWeeklyReportsRepository } from '@/data/repositories/weeklyReportsRepository';
import { getReportExportRepository } from '@/data/repositories/reportExportRepository';
import { todayIn } from '@/data/repositories/dailyPending';
import { WEEK_STATE } from '@/data/repositories/weeklyState';
import { usePermissions } from '@/contexts/PermissionsContext';
import { isoWeekStart, shiftWeek } from '@/lib/isoWeek';
import WeekRow from '@/components/weeklyReports/WeekRow';
import WeekStateTag from '@/components/weeklyReports/WeekStateTag';
import WeekGaps from '@/components/weeklyReports/WeekGaps';
import WeekHours from '@/components/weeklyReports/WeekHours';
import TechnicianBreakdown from '@/components/weeklyReports/TechnicianBreakdown';
import TeamNoteCard from '@/components/weeklyReports/TeamNoteCard';
import ReopenWeekButton from '@/components/weeklyReports/ReopenWeekButton';
import { shortDateIn, weekTitle } from '@/components/weeklyReports/weekLabels';
import DownloadButtons from '@/components/reportExport/DownloadButtons';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { BTN_SECONDARY, FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';

const WINDOW_WEEKS = 8;
const PLANNER_ROLES = new Set(['planner_palas', 'planner_mtto']);

const listHref = (project) => `/operaciones/proyectos/${project.id}/semanal`;
const reportHref = (project) => (id) => `/operaciones/proyectos/${project.id}/diarios/${id}`;
/** Lunes de la semana de una fecha 'YYYY-MM-DD'. */
const mondayOf = (key) => isoWeekStart(new Date(`${String(key).slice(0, 10)}T12:00:00`));

const BackToList = ({ project }) => (
  <Link to={listHref(project)} className={cn('inline-flex min-h-11 items-center text-sm text-ink-muted hover:text-ink', FOCUS_RING)}>
    {tx('Volver a las semanas')}
  </Link>
);

/** Últimas 8 semanas del proyecto; «Ver semanas anteriores» agrega 8 más hasta la semana de inicio. */
const WeeksList = ({ project }) => {
  const now = new Date();
  const today = todayIn(project.timeZone, now);
  const [from, setFrom] = useState(() => shiftWeek(mondayOf(today), -(WINDOW_WEEKS - 1)));
  const [state, setState] = useState({ status: 'loading', rows: [], error: '' });
  // Sin fecha de inicio no se sabe dónde acaba la historia: se agotó cuando un clic no trae semanas nuevas.
  const sizeBeforeMore = useRef(null);
  const [exhausted, setExhausted] = useState(false);

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getWeeklyReportsRepository()
      .listWeeks({ projectId: project.id, from, to: today, now: new Date() })
      .then((rows) => {
        if (cancelled) return;
        if (sizeBeforeMore.current != null && rows.length <= sizeBeforeMore.current) setExhausted(true);
        sizeBeforeMore.current = null;
        setState({ status: 'ready', rows, error: '' });
      })
      .catch((e) => !cancelled && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
    return () => {
      cancelled = true;
    };
  }, [project.id, from, today]);
  useEffect(() => load(), [load]);

  const { status, rows, error } = state;
  const view = status === 'loading' && rows.length === 0 ? 'loading' : status === 'error' ? 'error' : rows.length === 0 ? 'empty' : 'ready';
  const canGoBack = project.startDate ? from > mondayOf(project.startDate) : !exhausted;

  return (
    <div className="flex flex-col gap-4">
      <PageState
        status={view}
        error={error}
        onRetry={load}
        keepPrevious
        skeleton={<Skeleton lines={5} />}
        empty={<EmptyState>{tx('Este proyecto aún no tiene semanas con reportes.')}</EmptyState>}
      >
        <ul className="flex flex-col gap-2">
          {rows.map((w) => (
            <li key={w.weekStart}>
              <WeekRow week={w} href={`${listHref(project)}/${w.weekStart}`} />
            </li>
          ))}
        </ul>
      </PageState>
      {canGoBack && view !== 'loading' && view !== 'error' ? (
        <button
          type="button"
          onClick={() => {
            sizeBeforeMore.current = rows.length;
            setFrom((f) => shiftWeek(f, -WINDOW_WEEKS));
          }}
          disabled={status === 'loading'}
          className={cn(BTN_SECONDARY, 'min-h-11 self-center')}
        >
          {tx('Ver semanas anteriores')}
        </button>
      ) : null}
    </div>
  );
};

const NotFound = ({ project }) => (
  <div className="flex flex-col items-center gap-4 p-4">
    <EmptyState>{tx('No encontramos esta semana.')}</EmptyState>
    <BackToList project={project} />
  </div>
);

/** Detalle de una semana; una que no existe (o sin estado) dice «No encontramos esta semana.». */
const WeekDetail = ({ project, weekStart }) => {
  const { effectiveRoleKey } = usePermissions();
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const request = useRef(0);

  // Cada lectura invalida las anteriores (`request`); al desmontar también, para no pintar respuestas viejas.
  const read = useCallback(async ({ keepOnError = false } = {}) => {
    request.current += 1;
    const mine = request.current;
    try {
      const data = await getWeeklyReportsRepository().getWeek(project.id, weekStart, { now: new Date() });
      if (mine === request.current) setState({ status: 'ready', data, error: '' });
    } catch (e) {
      if (mine !== request.current) return;
      // Releer tras guardar no debe tirar la pantalla: se conserva lo que ya se veía.
      setState((s) => (keepOnError && s.data ? s : { status: 'error', data: null, error: e?.message || '' }));
    }
  }, [project.id, weekStart]);
  const load = useCallback(() => {
    setState({ status: 'loading', data: null, error: '' });
    read();
  }, [read]);
  useEffect(() => {
    load();
    return () => {
      request.current += 1;
    };
  }, [load]);

  const { status, data, error } = state;
  const found = data && data.state;
  const isPlanner = PLANNER_ROLES.has(effectiveRoleKey);

  // Guardar y reabrir releen la semana pase lo que pase; si la base rechaza, el error se vuelve a lanzar para que la pieza lo muestre.
  // El resultado de la última escritura vive aquí (no en las piezas): al releer, la pieza puede desmontarse y llevarse su error.
  const [outcome, setOutcome] = useState(null);
  const write = async (action, okText, failText) => {
    setOutcome(null);
    try {
      await action();
      setOutcome({ ok: true, text: okText });
    } catch (e) {
      setOutcome({ ok: false, text: failText(e?.message || tx('error desconocido')) });
      throw e;
    } finally {
      await read({ keepOnError: true });
    }
  };
  const saveNote = (teamId, teamName, { note, stopsWork }) => write(
    () => getWeeklyReportsRepository().saveTeamNote({ teamId, weekStart, note, stopsWork: Boolean(stopsWork) }),
    tx('Nota de {{equipo}} guardada', { equipo: teamName }),
    (error) => tx('No se guardó la nota de {{equipo}}: {{error}}', { equipo: teamName, error }),
  );
  const reopen = () => write(
    () => getWeeklyReportsRepository().reopenWeek(project.id, weekStart),
    tx('Semana reabierta: vuelve a firma del cliente'),
    (error) => tx('No se reabrió la semana: {{error}}', { error }),
  );

  return (
    <PageState status={status} error={error} onRetry={load} skeleton={<Skeleton lines={8} />}>
      {found ? (
        <div className="flex flex-col gap-5">
          <BackToList project={project} />
          <header className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="break-words text-lg font-semibold text-ink">{weekTitle(weekStart)}</h2>
              <WeekStateTag state={data.state} />
            </div>
            {data.status?.signed ? (
              <p className="text-sm text-ink-muted">
                {tx('Firmada por {{nombre}} el {{fecha}}', { nombre: data.status.signerName, fecha: shortDateIn(data.status.signedAt, data.project.timeZone) })}
              </p>
            ) : null}
          </header>
          {outcome ? (
            <p
              role={outcome.ok ? 'status' : 'alert'}
              className={cn('break-words rounded-lg border px-4 py-3 text-sm', outcome.ok ? 'border-line-subtle text-status-done' : 'border-error-border bg-error-bg text-error-text')}
            >
              {outcome.text}
            </p>
          ) : null}
          <DownloadButtons kind="weekly" loadModel={() => getReportExportRepository().getWeeklyExport(project.id, weekStart)} />
          <WeekGaps gaps={data.gaps} title={data.state === WEEK_STATE.SIGNED ? 'Pendientes después de la firma' : undefined} />
          <WeekHours teams={data.teams} hrefForReport={reportHref(project)} />
          <TechnicianBreakdown technicians={data.technicians} />
          <section aria-label={tx('Notas por equipo')} className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-ink">{tx('Notas por equipo')}</h3>
            {data.notes.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin equipos en esta semana.')}</p> : null}
            {data.notes.map((n) => (
              <TeamNoteCard
                // Al releer la semana la tarjeta se vuelve a montar con la nota de la base (guarda su formulario por dentro).
                key={`${n.teamId}/${n.writtenAt ?? ''}`}
                note={n}
                editable={isPlanner && data.state === WEEK_STATE.RUNNING}
                timeZone={data.project.timeZone}
                onSave={(values) => saveNote(n.teamId, n.teamName, values)}
              />
            ))}
          </section>
          {isPlanner && data.state === WEEK_STATE.SIGNED ? (
            <div>
              <ReopenWeekButton signerName={data.status?.signerName} signedAt={data.status?.signedAt} timeZone={data.project.timeZone} onConfirm={reopen} />
            </div>
          ) : null}
        </div>
      ) : (
        <NotFound project={project} />
      )}
    </PageState>
  );
};

/**
 * Pestaña «Reporte semanal» del proyecto: sin `weekStart`, las últimas 8 semanas; con `weekStart`, el detalle de esa
 * semana con la nota por equipo y «Reabrir semana» (solo planner). Sin permiso `field_reports:read` no consulta nada.
 * @param {{ project: { id: string, startDate?: string|null, timeZone?: string|null }, weekStart?: string }} props
 */
const ProjectWeeklyTab = ({ project, weekStart }) => {
  useTranslation();
  const { can } = usePermissions();
  if (!can('field_reports:read')) return <EmptyState>{tx('No tienes permiso para ver los reportes semanales.')}</EmptyState>;
  // `key`: al cambiar de proyecto o de semana el estado interno (ventana, respuesta previa) empieza de cero.
  return weekStart
    ? <WeekDetail key={`${project.id}/${weekStart}`} project={project} weekStart={weekStart} />
    : <WeeksList key={project.id} project={project} />;
};

export default ProjectWeeklyTab;
