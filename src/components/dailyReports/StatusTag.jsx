import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { cn } from '@/lib/utils';
import { STATUS_LABEL } from './dailyReportLabels';

const TONE = {
  CLOSED: 'border-status-done text-status-done',
  OPEN: 'border-status-progress text-status-progress',
  INCOMPLETE: 'border-status-alert text-status-alert',
};

/** Etiqueta del estado de un reporte: el estado va en texto; el color solo lo refuerza. */
const StatusTag = ({ status }) => {
  useTranslation();
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium', TONE[status] ?? 'border-line-medium text-ink-muted')}>
      {tx(STATUS_LABEL[status] ?? status)}
    </span>
  );
};

export default StatusTag;
