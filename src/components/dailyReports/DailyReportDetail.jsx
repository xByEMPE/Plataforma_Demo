import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { dayHeading, hours, timeIn, MILESTONE_LABEL, ROLE_LABEL, STANDBY_LABEL } from './dailyReportLabels';
import StatusTag from './StatusTag';

const TOTAL_ROWS = [
  ['Traslado', 'travel'], ['Trabajo', 'work'], ['Standby', 'standby'], ['Horas extra', 'overtime'], ['Total', 'total'],
];

const Section = ({ title, children }) => (
  <section className="flex flex-col gap-2">
    <h3 className="text-sm font-semibold text-ink">{tx(title)}</h3>
    {children}
  </section>
);

const byTime = (a, b) => String(a.capturedAt).localeCompare(String(b.capturedAt)) || String(a.id).localeCompare(String(b.id));

const Empty = ({ children }) => <p className="text-sm text-ink-muted">{tx(children)}</p>;

/**
 * Detalle de solo lectura de un reporte diario (forma de `getReport`).
 * @param {{ data: { report: object, totals: object|null, crew: object[], milestones: object[], photos: object[] }, backTo: string }} props
 */
const DailyReportDetail = ({ data, backTo }) => {
  useTranslation();
  const { report, totals, crew = [], milestones = [] } = data;
  const photos = (data.photos ?? []).filter((p) => p.url);
  const hhmm = (iso) => timeIn(iso, report.timeZone); // hora local del parque, no la UTC de la base
  return (
    <article className="flex flex-col gap-5">
      <Link to={backTo} className={cn('inline-flex min-h-11 items-center text-sm font-medium text-info', FOCUS_RING)}>
        {`← ${tx('Volver a los reportes')}`}
      </Link>

      <header className="flex flex-col gap-1">
        <p className="text-sm capitalize text-ink-muted">{dayHeading(report.date)}</p>
        <h2 className="min-w-0 break-words text-lg font-semibold text-ink">{report.teamName}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <StatusTag status={report.status} />
          {report.closedOffline && <span className="text-xs text-ink-muted">{tx('Cerrado sin conexión')}</span>}
        </div>
      </header>

      <Section title="Horas por concepto">
        {totals ? (
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            {TOTAL_ROWS.map(([label, key]) => (
              <React.Fragment key={key}>
                <dt className={cn('text-ink-muted', key === 'total' && 'font-semibold text-ink')}>{tx(label)}</dt>
                <dd className={cn('text-right tabular-nums text-ink', key === 'total' && 'font-semibold')}>{hours(totals[key])}</dd>
              </React.Fragment>
            ))}
          </dl>
        ) : <Empty>Sin horas registradas</Empty>}
      </Section>

      <Section title="Cuadrilla">
        {crew.length === 0 ? <Empty>Sin cuadrilla registrada</Empty> : (
          <ul className="flex flex-col gap-1.5">
            {crew.map((c, i) => (
              <li key={`${i}-${c.name}-${c.position}`} className="flex min-w-0 flex-col text-sm">
                <span className="break-words font-medium text-ink">{c.name}</span>
                <span className="text-ink-muted">
                  {[c.position, ROLE_LABEL[c.dayRole] ? tx(ROLE_LABEL[c.dayRole]) : null].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Línea del día">
        {milestones.length === 0 ? <Empty>Sin hitos registrados</Empty> : (
          <ol className="flex flex-col gap-1.5">
            {milestones.map((m) => (
              <li key={m.seq} className="flex gap-3 text-sm">
                <span className="tabular-nums text-ink-muted">{hhmm(m.occurredAt)}</span>
                <span className="min-w-0 break-words text-ink">
                  {tx(MILESTONE_LABEL[m.milestone] ?? m.milestone)}
                  {m.turbineName && ` · ${m.turbineName}`}
                  {m.standbyReason && ` · ${tx(STANDBY_LABEL[m.standbyReason] ?? m.standbyReason)}`}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section title="Fotos">
        {photos.length === 0 ? <Empty>Sin fotos</Empty> : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[...photos].sort(byTime).map((p) => {
              const time = hhmm(p.capturedAt);
              const label = p.milestone
                ? `${tx(MILESTONE_LABEL[p.milestone] ?? p.milestone)}${p.turbineName ? ` · ${p.turbineName}` : ''}${p.standbyReason ? ` · ${tx(STANDBY_LABEL[p.standbyReason] ?? p.standbyReason)}` : ''}`
                : null;
              const description = label ?? p.comment ?? null;
              return (
                <li key={p.id} className="flex min-w-0 gap-3 overflow-hidden rounded-lg border border-line-subtle p-2 sm:flex-col sm:p-0">
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className={cn('block size-24 shrink-0 overflow-hidden rounded-md sm:aspect-square sm:size-auto sm:w-full sm:rounded-none', FOCUS_RING)}>
                    <img
                      src={p.url}
                      alt={description ? tx('Foto de las {{hora}}: {{descripcion}}', { hora: time, descripcion: description }) : tx('Foto de las {{hora}}', { hora: time })}
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  </a>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 break-words text-sm sm:px-3 sm:pb-3">
                    <span className="font-medium tabular-nums text-ink">{time}</span>
                    {label ? (
                      <>
                        <span className="min-w-0 break-words text-ink">{label}</span>
                        {p.comment && <span className="min-w-0 break-words text-ink-muted">{p.comment}</span>}
                      </>
                    ) : (
                      <span className={cn('min-w-0 break-words', p.comment ? 'text-ink' : 'text-ink-muted')}>{p.comment || tx('Sin descripción')}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </article>
  );
};

export default DailyReportDetail;
