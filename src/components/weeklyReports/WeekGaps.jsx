import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { shortDay } from '@/components/dailyReports/dailyReportLabels';
import { GAP_LABEL } from './weekLabels';

const KIND_ORDER = ['FALTA', 'ABIERTO', 'INCOMPLETO', 'SIN_FIRMA'];

/**
 * «Cuáles faltan»: por equipo, una línea por tipo («Falta: vie 25»). El tipo se dice con texto; nada si no falta nada.
 * @param {{ gaps: Array<{ teamId: string, teamName: string, days: Array<{ date: string, kind: string }> }>, title?: string }} props
 */
const WeekGaps = ({ gaps, title = 'Cuáles faltan' }) => {
  useTranslation();
  if (!gaps?.length) return null;
  return (
    <section aria-label={tx(title)} className="space-y-2">
      <h3 className="text-sm font-semibold text-ink">{tx(title)}</h3>
      {gaps.map((team) => (
        <div key={team.teamId} className="flex flex-col gap-0.5 text-sm">
          <span className="break-words font-medium text-ink">{team.teamName}</span>
          {KIND_ORDER.map((kind) => {
            const days = team.days.filter((d) => d.kind === kind);
            return days.length === 0 ? null : (
              <span key={kind} className="text-ink-muted">
                {`${tx(GAP_LABEL[kind])}: ${days.map((d) => shortDay(d.date)).join(', ')}`}
              </span>
            );
          })}
        </div>
      ))}
    </section>
  );
};

export default WeekGaps;
