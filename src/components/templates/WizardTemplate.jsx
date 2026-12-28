import React from 'react';
import { Check, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { BTN_PRIMARY, BTN_SECONDARY, FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';

const PILL = 'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide';

/**
 * Plantilla de asistente: pasos como tarjetas (estado · título numerado · lo capturado) · contenido · Atrás/Siguiente.
 * La tarjeta es un botón y el lápiz de las completadas es otro botón hermano (nunca un botón dentro de otro).
 * @param {{
 *   steps: {id:string,label:string,detail?:string,activeDetail?:string}[], current: string, onStep?: (id:string)=>void,
 *   onBack: () => void, onNext: () => void, nextLabel?: string, nextDisabled?: boolean,
 *   secondaryAction?: {label:string,onClick:()=>void,disabled?:boolean},
 *   stepsNote?: React.ReactNode, autosave?: React.ReactNode, className?: string, children?: React.ReactNode
 * }} props
 * `secondaryAction` es un segundo botón (secundario) junto a Siguiente, p. ej. terminar sin el paso opcional.
 */
const WizardTemplate = ({
  steps, current, onStep, onBack, onNext, nextLabel, nextDisabled = false, secondaryAction, stepsNote, autosave, className, children,
}) => {
  useTranslation();
  const index = Math.max(0, steps.findIndex((s) => s.id === current));
  return (
    <div className={cn('flex flex-col gap-6 p-4 sm:p-6 lg:p-8', className)}>
      <div className="flex flex-col gap-2">
        <ol className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2', steps.length > 4 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')} aria-label={tx('Pasos')}>
          {steps.map((step, i) => {
            const done = i < index;
            const isCurrent = i === index;
            const text = (isCurrent ? step.activeDetail ?? step.detail : step.detail) || tx('Sin capturar');
            return (
              <li
                key={step.id}
                className={cn(
                  'relative flex h-full flex-col items-start gap-1.5 rounded-lg border bg-surface-card p-4 text-left focus-within:border-brand',
                  isCurrent ? 'border-brand/50' : 'border-line-subtle hover:border-line-medium',
                  done && 'pr-12',
                )}
              >
                {/* El botón cubre toda la tarjeta (after:inset-0); el texto de abajo queda fuera de su nombre accesible. */}
                <span
                  className={cn(
                    PILL,
                    done ? 'bg-status-done/15 text-status-done' : isCurrent ? 'bg-brand/15 text-brand' : 'bg-line-subtle text-ink-muted',
                  )}
                >
                  {done ? <Check size={12} aria-hidden="true" /> : null}
                  {done ? tx('Completado') : isCurrent ? tx('Paso activo') : tx('Pendiente')}
                </span>
                <button
                  type="button"
                  onClick={() => onStep?.(step.id)}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={cn("rounded text-left text-sm font-semibold text-ink after:absolute after:inset-0 after:content-['']", FOCUS_RING)}
                >
                  {tx('{{n}}. {{paso}}', { n: i + 1, paso: step.label })}
                </button>
                <p className="text-xs text-ink-muted">
                  {text}
                  {isCurrent && autosave ? (
                    <span aria-live="polite">
                      {' • '}
                      {autosave}
                    </span>
                  ) : null}
                </p>
                {done ? (
                  <button
                    type="button"
                    onClick={() => onStep?.(step.id)}
                    aria-label={tx('Editar {{paso}}', { paso: step.label })}
                    className={cn('absolute right-2 top-2 inline-flex z-10 h-9 w-9 items-center justify-center rounded-md text-ink-muted hover:text-ink', FOCUS_RING)}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
        {stepsNote ? <p className="text-xs text-ink-muted">{stepsNote}</p> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        {children}
        <div className="flex items-center justify-between gap-3 border-t border-line-subtle pt-4">
          <button type="button" onClick={onBack} disabled={index === 0} className={BTN_SECONDARY}>
            {tx('Atrás')}
          </button>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {secondaryAction ? (
              <button type="button" onClick={secondaryAction.onClick} disabled={Boolean(secondaryAction.disabled)} className={BTN_SECONDARY}>
                {secondaryAction.label}
              </button>
            ) : null}
            <button type="button" onClick={onNext} disabled={nextDisabled} className={BTN_PRIMARY}>
              {nextLabel ?? tx('Siguiente')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WizardTemplate;
