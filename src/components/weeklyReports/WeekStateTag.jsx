import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { cn } from '@/lib/utils';
import { WEEK_STATE_LABEL } from './weekLabels';

const TONE = {
  FIRMADA: 'border-status-done text-status-done',
  LISTA: 'border-info text-info',
  EN_CURSO: 'border-status-progress text-status-progress',
  FALTAN_DIARIOS: 'border-status-alert text-status-alert',
};

/** Etiqueta del estado de una semana: el estado va en texto; el color solo lo refuerza. */
const WeekStateTag = ({ state }) => {
  useTranslation();
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium', TONE[state] ?? 'border-line-medium text-ink-muted')}>
      {tx(WEEK_STATE_LABEL[state] ?? state)}
    </span>
  );
};

export default WeekStateTag;
