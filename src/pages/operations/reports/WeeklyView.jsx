import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { tx, dateLocale } from '@/i18n/tx';
import { isoWeekLabel } from '@/lib/isoWeek';
import { cn } from '@/lib/utils';
import { hoursMinutes } from '@/lib/workHours';
import BentoCard from '@/components/ui/BentoCard';
import { DASH, STATUS_LABEL, labelOf } from './reportLabels';
import { Pill, ScrollTable, TD, TH } from './reportParts';
import { buildWeeks, signoffLabel } from './weeklyReports';

const COLUMNS = ['ordinary', 'overtime', 'standby', 'offworkdayStandby', 'nonComputable', 'total'];
const NUM = `${TD} whitespace-nowrap text-right tabular-nums`;

// Los títulos de columna parten en dos líneas para que la tabla quepa en pantallas medianas.
const TH_WRAP = cn(TH, 'whitespace-normal text-right align-bottom');

const dayLabel = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export const TeamWeek = ({ team, onOpen }) => {
  const name = team.teamName ?? DASH;
  return (
    <section aria-label={name} className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-semibold">{name}</h4>
        <p className="text-sm tabular-nums">
          {tx('Ordinarias {{x}} de {{y}}', { x: hoursMinutes(team.totals.ordinary), y: hoursMinutes(team.plannedMinutes) })}
        </p>
      </div>
      <ScrollTable label={tx('Horas por día de {{equipo}}', { equipo: name })}>
        <thead><tr>
          <th scope="col" className={cn(TH, 'align-bottom')}>{tx('Día')}</th>
          <th scope="col" className={TH_WRAP}>{tx('Ordinarias')}</th>
          <th scope="col" className={TH_WRAP}>{tx('Extras')}</th>
          <th scope="col" className={TH_WRAP}>{tx('Standby')}</th>
          <th scope="col" className={TH_WRAP}><abbr title={tx('Standby fuera de jornada')} className="no-underline">{tx('Standby fuera')}</abbr></th>
          <th scope="col" className={TH_WRAP}>{tx('No computable')}</th>
          <th scope="col" className={TH_WRAP}>{tx('Total')}</th>
        </tr></thead>
        <tbody>
          {team.days.map(({ date, report }) => (
            <tr key={date}>
              <th scope="row" className={`${TD} whitespace-nowrap text-left font-normal`}>
                {report ? (
                  <button type="button" data-report-id={report.id} className="font-semibold underline" onClick={() => onOpen(report.id)}
                    aria-label={tx('Abrir reporte del {{fecha}} de {{equipo}}', { fecha: date, equipo: name })}>
                    {dayLabel(date)}
                  </button>
                ) : dayLabel(date)}
                {report && report.status !== 'CLOSED' && <> <Pill>{labelOf(STATUS_LABEL, report.status)}</Pill></>}
              </th>
              {COLUMNS.map((key) => <td key={key} className={NUM}>{hoursMinutes(report?.totals?.[key])}</td>)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-bold">
            <th scope="row" className={`${TD} whitespace-nowrap text-left`}>{tx('Total de la semana')}</th>
            {COLUMNS.map((key) => <td key={key} className={NUM}>{hoursMinutes(team.totals[key])}</td>)}
          </tr>
        </tfoot>
      </ScrollTable>
      {team.pending > 0 && (
        <p className="text-sm text-status-alert">
          {team.pending === 1 ? tx('Falta sumar 1 reporte sin totales.') : tx('Falta sumar {{n}} reportes sin totales.', { n: team.pending })}
        </p>
      )}
    </section>
  );
};

/** Semanal: una tarjeta por proyecto y semana (así firma el cliente), con la tabla de horas de cada equipo. */
const WeeklyView = ({ reports, weeks, onOpen }) => {
  useTranslation();
  const groups = useMemo(() => buildWeeks(reports, weeks), [reports, weeks]);
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">
        {tx('El standby en jornada ya está dentro de las ordinarias. El standby fuera de jornada solo suma al total y lo no computable (comida) no suma.')}
      </p>
      {groups.map((g) => {
        const title = [g.projectCode, g.projectName].filter(Boolean).join(' · ') || DASH;
        return (
          <BentoCard flat className="p-4" key={g.key}>
            <article aria-label={`${title} · ${isoWeekLabel(g.weekStart)}`} className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-words font-bold">{title}</h3>
                  <p className="text-sm text-ink-muted">{isoWeekLabel(g.weekStart)}</p>
                </div>
                <div className="space-y-1 text-sm">
                  <p>{tx('Firma del cliente')}: <Pill>{signoffLabel(g.status)}</Pill></p>
                </div>
              </div>
              <p className="text-xs text-ink-muted">{tx('La firma del cliente es una sola por proyecto y semana: cubre a todos los equipos.')}</p>
              {g.teams.map((team) => <TeamWeek key={team.teamId} team={team} onOpen={onOpen} />)}
            </article>
          </BentoCard>
        );
      })}
    </div>
  );
};

export default WeeklyView;
