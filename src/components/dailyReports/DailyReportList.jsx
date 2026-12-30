import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { dayHeading, hours } from './dailyReportLabels';
import StatusTag from './StatusTag';

/** Agrupa por fecha conservando el orden: más reciente primero. */
const groupByDate = (rows) => {
  const groups = new Map();
  [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).forEach((r) => {
    if (!groups.has(r.date)) groups.set(r.date, []);
    groups.get(r.date).push(r);
  });
  return [...groups.entries()];
};

/**
 * Lista de reportes diarios agrupada por fecha, una tarjeta-enlace por reporte (una columna, sin tabla).
 * @param {{ rows: Array<object>, showProject?: boolean, hrefFor: (row: object) => string }} props
 */
const DailyReportList = ({ rows, showProject = false, hrefFor }) => {
  useTranslation();
  return (
    <div className="flex flex-col gap-4">
      {groupByDate(rows).map(([date, items]) => (
        <section key={date} className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold capitalize text-ink">{dayHeading(date)}</h3>
          <ul className="flex flex-col gap-2">
            {items.map((r) => (
              <li key={r.id}>
                <Link
                  to={hrefFor(r)}
                  className={cn('flex min-h-11 flex-col gap-1 rounded-lg border border-line-subtle bg-surface-card p-3 hover:border-info', FOCUS_RING)}
                >
                  {showProject && (
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-xs text-ink-muted">{r.projectCode}</span>
                      <span className="min-w-0 break-words text-sm text-ink-muted">{r.projectName}</span>
                    </span>
                  )}
                  <span className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words text-sm font-semibold text-ink">{r.teamName}</span>
                    <StatusTag status={r.status} />
                  </span>
                  <span className="flex flex-wrap gap-x-3 text-sm text-ink-muted">
                    <span>{r.technicianCount === 1 ? tx('1 técnico') : tx('{{n}} técnicos', { n: r.technicianCount })}</span>
                    <span className="tabular-nums">{hours(r.totalMinutes)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

export default DailyReportList;
