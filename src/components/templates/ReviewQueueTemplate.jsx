import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Plantilla de cola de revisión: lista priorizada (izquierda) · vista previa y barra de acciones (derecha).
 * Sin selección (`preview` nulo) muestra `empty`. `queueWidth="wide"` ensancha la cola (títulos largos completos).
 * @param {{ queue: React.ReactNode, preview?: React.ReactNode, actions?: React.ReactNode, empty?: React.ReactNode,
 *           queueWidth?: 'normal'|'wide', className?: string }} props
 */
const QUEUE_COLUMNS = {
  normal: 'lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]',
  wide: 'xl:grid-cols-[minmax(0,520px)_minmax(0,1fr)]', // apilada hasta que haya sitio para lista y detalle
};

const ReviewQueueTemplate = ({ queue, preview, actions, empty, queueWidth = 'normal', className }) => (
  <div className={cn('grid gap-5', QUEUE_COLUMNS[queueWidth] ?? QUEUE_COLUMNS.normal, className)}>
    <div className="min-w-0">{queue}</div>
    <div className="flex min-w-0 flex-col gap-4">
      {preview ? (
        <>
          {preview}
          {actions}
        </>
      ) : (
        <p className="rounded-lg border border-dashed border-line-subtle p-6 text-center text-sm text-ink-muted">{empty}</p>
      )}
    </div>
  </div>
);

export default ReviewQueueTemplate;
