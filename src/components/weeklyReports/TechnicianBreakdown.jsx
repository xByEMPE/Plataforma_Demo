import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { hoursMinutes } from '@/lib/workHours';
import { shortDay } from '@/components/dailyReports/dailyReportLabels';

const CONCEPTS = [['travel', 'Traslado'], ['work', 'Trabajo'], ['standby', 'Standby'], ['overtime', 'Horas extra'], ['total', 'Total']];

/**
 * «Horas por técnico»: por persona, nombre completo, días trabajados y horas por concepto con total.
 * @param {{ technicians: Array<{ name: string, days: string[], minutes: Record<string, number> }> }} props
 */
const TechnicianBreakdown = ({ technicians }) => {
  useTranslation();
  return (
    <section aria-label={tx('Horas por técnico')} className="space-y-2">
      <h4 className="text-sm font-semibold text-ink">{tx('Horas por técnico')}</h4>
      {technicians?.length ? (
        <ul className="space-y-2">
          {technicians.map((t) => (
            <li key={t.name} className="space-y-1 rounded-lg border border-line-subtle bg-surface p-3">
              <p className="break-words text-sm font-medium text-ink">{t.name}</p>
              <p className="text-xs text-ink-muted">{tx('Días: {{dias}}', { dias: t.days.map(shortDay).join(', ') })}</p>
              <dl className="grid grid-cols-1 gap-y-0.5 text-sm">
                {CONCEPTS.map(([key, label]) => (
                  <div key={key} className="flex items-baseline justify-between gap-3">
                    <dt className="text-ink-muted">{tx(label)}</dt>
                    <dd className="tabular-nums text-ink">{hoursMinutes(t.minutes?.[key])}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">{tx('Sin cuadrilla registrada en la semana')}</p>
      )}
    </section>
  );
};

export default TechnicianBreakdown;
