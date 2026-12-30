import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { hoursMinutes } from '@/lib/workHours';
import WeekStateTag from './WeekStateTag';
import { weekTitle } from './weekLabels';

/**
 * Fila de una semana en la lista: enlace con «Semana 52 · 21–27 dic», su estado y las horas totales cuando vienen.
 * @param {{ week: { weekStart: string, state: string, totalMinutes?: number|null }, href: string }} props
 */
const WeekRow = ({ week, href }) => {
  useTranslation();
  const { weekStart, state, totalMinutes } = week;
  return (
    <Link
      to={href}
      className={cn('flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-line-subtle bg-surface p-3 hover:border-info', FOCUS_RING)}
    >
      <span className="min-w-0 break-words text-sm font-semibold text-ink">{weekTitle(weekStart)}</span>
      <span className="flex items-center gap-3">
        <WeekStateTag state={state} />
        {totalMinutes != null && <span className="text-sm tabular-nums text-ink-muted">{hoursMinutes(totalMinutes)}</span>}
      </span>
    </Link>
  );
};

export default WeekRow;
