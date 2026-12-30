import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { hoursMinutes } from '@/lib/workHours';
import { TeamWeek } from '@/pages/operations/reports/WeeklyView';
import { shortDay } from '@/components/dailyReports/dailyReportLabels';
import StatusTag from '@/components/dailyReports/StatusTag';

const DASH = '—';
const CONCEPTS = [
  ['ordinary', 'Ordinarias'], ['overtime', 'Extras'], ['standby', 'Standby'],
  ['offworkdayStandby', 'Standby fuera de jornada'], ['nonComputable', 'No computable'], ['total', 'Total'],
];

const Concepts = ({ totals }) => (
  <dl className="grid grid-cols-1 gap-y-0.5 text-sm">
    {CONCEPTS.map(([key, label]) => (
      <div key={key} className="flex items-baseline justify-between gap-3">
        <dt className="text-ink-muted">{tx(label)}</dt>
        <dd className="tabular-nums text-ink">{hoursMinutes(totals?.[key])}</dd>
      </div>
    ))}
  </dl>
);

/** Una tarjeta por día de un equipo (teléfono): conceptos de horas y, si hay reporte, enlace a él. */
const DayCard = ({ date, report, hrefForReport }) => {
  const day = shortDay(date);
  return (
    <li className="space-y-2 rounded-lg border border-line-subtle bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {report ? (
          <Link to={hrefForReport(report.id)} className={cn('inline-flex min-h-11 items-center text-sm font-semibold text-info underline', FOCUS_RING)}>
            {day}
          </Link>
        ) : (
          <span className="text-sm font-semibold text-ink">{day}</span>
        )}
        {report ? (report.status !== 'CLOSED' && <StatusTag status={report.status} />) : <span className="text-xs text-ink-muted">{tx('Sin reporte')}</span>}
      </div>
      {report ? <Concepts totals={report.totals} /> : null}
    </li>
  );
};

const TeamCards = ({ team, hrefForReport }) => {
  const name = team.teamName ?? DASH;
  return (
    <section aria-label={name} className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="break-words font-semibold">{name}</h4>
        <p className="text-sm tabular-nums">
          {tx('Ordinarias {{x}} de {{y}}', { x: hoursMinutes(team.totals.ordinary), y: hoursMinutes(team.plannedMinutes) })}
        </p>
      </div>
      <ul className="space-y-2">
        {team.days.map(({ date, report }) => <DayCard key={date} date={date} report={report} hrefForReport={hrefForReport} />)}
      </ul>
      <div className="space-y-2 rounded-lg border border-line-medium bg-surface p-3">
        <p className="text-sm font-bold">{tx('Total de la semana')}</p>
        <Concepts totals={team.totals} />
      </div>
      {team.pending > 0 && (
        <p className="text-sm text-status-alert">
          {team.pending === 1 ? tx('Falta sumar 1 reporte sin totales.') : tx('Falta sumar {{n}} reportes sin totales.', { n: team.pending })}
        </p>
      )}
    </section>
  );
};

/**
 * Horas de la semana por equipo y día. Teléfono: una tarjeta por día; de `md` hacia arriba: la tabla de Operaciones.
 * @param {{ teams: Array<object>, hrefForReport: (reportId: string) => string }} props
 */
const WeekHours = ({ teams, hrefForReport }) => {
  useTranslation();
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">
        {tx('El standby en jornada ya está dentro de las ordinarias. El standby fuera de jornada solo suma al total y lo no computable (comida) no suma.')}
      </p>
      <div className="space-y-4 md:hidden">
        {teams.map((team) => <TeamCards key={team.teamId} team={team} hrefForReport={hrefForReport} />)}
      </div>
      <div className="hidden space-y-4 md:block">
        {teams.map((team) => <TeamWeek key={team.teamId} team={team} onOpen={(reportId) => navigate(hrefForReport(reportId))} />)}
      </div>
    </div>
  );
};

export default WeekHours;
