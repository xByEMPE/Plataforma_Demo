import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import ProgressBar from '@/components/ui/ProgressBar';

/** Hay avance que mostrar: porcentaje numérico y un total mayor que cero (sin daños o mantenimiento → no). */
export const hasProgress = (value) => Boolean(value) && Number.isFinite(value.pct) && Number(value.total) > 0;

/**
 * Celda «Avance» de la lista de Proyectos: barra con porcentaje y «hechos de total». Mientras llega muestra un
 * marcador neutro (nunca 0%); sin datos, «Sin avance registrado».
 * @param {{ value?: {done: number, total: number, unit?: string, pct: number|null}|null, loading?: boolean }} props
 */
const ProgressCell = ({ value, loading = false }) => {
  useTranslation();
  if (loading) {
    return (
      <span className="text-sm text-ink-muted">
        <span aria-hidden="true">…</span>
        <span className="sr-only">{tx('Cargando avance')}</span>
      </span>
    );
  }
  if (!hasProgress(value)) return <span className="text-xs text-ink-muted">{tx('Sin avance registrado')}</span>;
  return (
    <div className="min-w-[8rem]">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-ink">{`${value.pct}%`}</span>
        <span className="text-ink-muted">{tx('{{done}} de {{total}}', { done: value.done, total: value.total })}</span>
      </div>
      <ProgressBar value={value.pct} status="progress" label={tx('Avance')} />
    </div>
  );
};

export default ProgressCell;
