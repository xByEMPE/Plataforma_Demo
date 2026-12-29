import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';
import { tx } from '@/i18n/tx';
import { FOCUS_RING } from '@/lib/classes';
import { hoursMinutes, zonedDateTime } from '@/lib/workHours';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { getDailyReportsRepository } from '@/data/repositories/dailyReportsRepository';
import { DASH, KIND_LABEL, MILESTONE_LABEL, REASON_LABEL, ROLE_LABEL, SIGNER_LABEL, STATUS_LABEL, bucketLabel, labelOf } from './reportLabels';
import { Pill, ScrollTable, TD, TH } from './reportParts';
import { useLatestQuery } from './useLatestQuery';

const noTotalsText = (status) => {
  if (status === 'OPEN') return tx('Totales pendientes: el reporte sigue abierto');
  if (status === 'INCOMPLETE') return tx('El reporte se cerró incompleto y no tiene totales');
  return tx('El reporte no tiene totales');
};

const Totals = ({ totals, status }) => {
  if (!totals) return <p className="text-sm text-ink-muted">{noTotalsText(status)}</p>;
  const rows = [
    [tx('Traslado'), totals.travel],
    [tx('Trabajo'), totals.work],
    [tx('Standby'), totals.standby],
    [tx('Ordinarias'), totals.ordinary],
    [tx('Horas extras'), totals.overtime],
    [tx('Standby fuera de jornada'), totals.offworkdayStandby],
    [tx('No computable (comida)'), totals.nonComputable],
  ];
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
      {rows.map(([label, minutes]) => (
        <React.Fragment key={label}><dt>{label}</dt><dd className="text-right tabular-nums">{hoursMinutes(minutes)}</dd></React.Fragment>
      ))}
      <dt className="font-bold">{tx('Total')}</dt><dd className="text-right font-bold tabular-nums">{hoursMinutes(totals.total)}</dd>
    </dl>
  );
};

/** Imagen con enlace firmado; sin enlace, o si no carga (enlace vencido, sin red), muestra `fallback`. */
const RemoteImage = ({ src, alt, fallback, onFail, ...props }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return fallback;
  return <img src={src} alt={alt} onError={() => { setFailed(true); onFail?.(); }} {...props} />;
};

const PhotoMissing = ({ className = '' }) => (
  <div className={`flex w-full items-center justify-center rounded-md border border-line-subtle p-2 text-center text-ink-muted ${className}`}>{tx('Foto no disponible')}</div>
);

const Thumbnail = ({ photo, alt, onOpen }) => {
  const [failed, setFailed] = useState(!photo.url);
  if (failed) return <PhotoMissing className="aspect-square" />; // sin imagen tampoco hay nada que ampliar
  return (
    <button type="button" className={`block w-full rounded-md ${FOCUS_RING}`} onClick={onOpen} aria-label={tx('Ampliar foto: {{foto}}', { foto: alt })}>
      <RemoteImage src={photo.url} alt={alt} fallback={null} onFail={() => setFailed(true)} loading="lazy" className="aspect-square w-full rounded-md object-cover" />
    </button>
  );
};

const Photos = ({ photos, timeOf }) => {
  const [open, setOpen] = useState(null);
  const thumbnail = useRef(null); // miniatura que abrió el diálogo: al cerrarlo recupera el foco
  if (photos.length === 0) return <p className="text-sm text-ink-muted">{tx('Sin fotos')}</p>;
  const altOf = (p) => `${p.milestone ? labelOf(MILESTONE_LABEL, p.milestone) : tx('Foto')}, ${timeOf(p.at)}`;
  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2">
        {photos.map((p) => (
          <li key={p.id} className="min-w-0 text-xs">
            <Thumbnail photo={p} alt={altOf(p)} onOpen={(e) => { thumbnail.current = e.currentTarget; setOpen(p); }} />
            <p className="mt-1 break-words text-ink-muted">{altOf(p)}</p>
          </li>
        ))}
      </ul>
      <Dialog open={Boolean(open)} onOpenChange={(next) => !next && setOpen(null)}>
        {open && (
          <DialogContent
            className="max-h-[95vh] w-[calc(100%-1rem)] max-w-4xl overflow-y-auto"
            onCloseAutoFocus={(e) => { e.preventDefault(); thumbnail.current?.focus(); }}
          >
            <DialogTitle className="pr-6">{altOf(open)}</DialogTitle>
            <DialogDescription className="whitespace-pre-line break-words">{open.watermark || altOf(open)}</DialogDescription>
            <RemoteImage src={open.url} alt={altOf(open)} fallback={<PhotoMissing className="min-h-40" />} className="mx-auto max-h-[75vh] w-auto max-w-full rounded-md object-contain" />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
};

const Signature = ({ signature, timeZone }) => {
  if (!signature) return <p className="text-sm text-ink-muted">{tx('Sin firma')}</p>;
  const at = zonedDateTime(signature.at, timeZone);
  return (
    <div className="space-y-2 text-sm">
      <p>{signature.name} · {labelOf(SIGNER_LABEL, signature.role)} · {at.date} {at.time}</p>
      {signature.unsyncedItems > 0 && (
        <p>{signature.unsyncedItems === 1 ? tx('Al firmar quedaba 1 elemento por enviar') : tx('Al firmar quedaban {{n}} elementos por enviar', { n: signature.unsyncedItems })}</p>
      )}
      {/* Fondo blanco: el trazo de la firma es oscuro y no se vería en el tema oscuro */}
      <RemoteImage
        src={signature.url}
        alt={tx('Firma de {{nombre}}', { nombre: signature.name })}
        fallback={<p className="text-ink-muted">{tx('Imagen de la firma no disponible')}</p>}
        className="max-h-32 max-w-full rounded-md bg-white object-contain p-2"
      />
    </div>
  );
};

const Segments = ({ segments, timeOf }) => (
  <ScrollTable label={tx('Tramos')}>
    <thead><tr>
      <th scope="col" className={TH}>{tx('Tipo')}</th>
      <th scope="col" className={TH}>{tx('Actividad')}</th>
      <th scope="col" className={TH}>{tx('Inicio')}</th>
      <th scope="col" className={TH}>{tx('Fin')}</th>
      <th scope="col" className={`${TH} text-right`}>{tx('Duración')}</th>
      <th scope="col" className={TH}>{tx('Bolsa')}</th>
    </tr></thead>
    <tbody>
      {segments.map((s) => (
        <tr key={s.seq}>
          <td className={TD}>{labelOf(KIND_LABEL, s.kind)}</td>
          <td className={TD}>{s.standbyReason ? labelOf(REASON_LABEL, s.standbyReason) : (s.activity ?? DASH)}</td>
          <td className={`${TD} tabular-nums`}>{timeOf(s.startedAt)}</td>
          <td className={`${TD} tabular-nums`}>{timeOf(s.endedAt)}</td>
          <td className={`${TD} text-right tabular-nums`}>{hoursMinutes(s.minutes)}</td>
          <td className={TD}>{bucketLabel(s)}</td>
        </tr>
      ))}
    </tbody>
  </ScrollTable>
);

const Content = ({ report }) => {
  const timeOf = (iso) => zonedDateTime(iso, report.timeZone).time;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="min-w-0 space-y-4 lg:col-span-2">
        <BentoCard flat className="p-4">
          <h3 className="mb-2 font-bold">{tx('Cuadrilla del día')}</h3>
          <ul className="space-y-1 text-sm">
            {report.crew.map((c) => (
              <li key={c.id}>
                {c.name} · {c.position} · <Pill>{labelOf(ROLE_LABEL, c.role)}</Pill>
                {c.isLeader && <> <Pill>{tx('Líder')}</Pill></>}
              </li>
            ))}
          </ul>
        </BentoCard>
        <BentoCard flat className="p-4">
          <h3 id="hitos-reporte" className="mb-2 font-bold">{tx('Hitos del día')}</h3>
          {report.milestones.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin hitos registrados')}</p> : (
            <ol aria-labelledby="hitos-reporte" className="space-y-1 border-l border-line-subtle pl-4 text-sm">
              {report.milestones.map((m) => (
                <li key={m.id}>
                  <span className="tabular-nums">{timeOf(m.at)}</span> · {labelOf(MILESTONE_LABEL, m.code)}
                  {m.turbine && ` · ${m.turbine}`}
                  {m.standbyReason && ` (${labelOf(REASON_LABEL, m.standbyReason)})`}
                </li>
              ))}
            </ol>
          )}
        </BentoCard>
        <BentoCard flat className="p-4">
          <h3 className="mb-2 font-bold">{tx('Tramos')}</h3>
          <Segments segments={report.segments} timeOf={timeOf} />
        </BentoCard>
      </div>
      <div className="min-w-0 space-y-4">
        <BentoCard flat className="p-4">
          <h3 className="mb-2 font-bold">{tx('Totales de horas')}</h3>
          <Totals totals={report.totals} status={report.status} />
        </BentoCard>
        <BentoCard flat className="p-4">
          <h3 className="mb-2 font-bold">{tx('Fotos')}</h3>
          <Photos photos={report.photos} timeOf={timeOf} />
        </BentoCard>
        <BentoCard flat className="p-4">
          <h3 className="mb-2 font-bold">{tx('Firma')}</h3>
          <Signature signature={report.signature} timeZone={report.timeZone} />
        </BentoCard>
      </div>
    </div>
  );
};

/** Detalle de un reporte diario; `summary` es su renglón de la lista (encabezado mientras carga). */
const ReportDetail = ({ summary, onClose }) => {
  useTranslation();
  const { status, data, retry } = useLatestQuery(summary.id, () => getDailyReportsRepository().getDailyReport(summary.id));
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <section aria-labelledby="detalle-reporte" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 id="detalle-reporte" ref={heading} tabIndex={-1} className="break-words text-lg font-bold outline-none">
            {tx('Reporte del {{fecha}}', { fecha: summary.date })} · {summary.teamName ?? DASH}
          </h2>
          <p className="break-words text-sm text-ink-muted">
            {[summary.projectCode, summary.projectName].filter(Boolean).join(' · ') || DASH} <Pill>{labelOf(STATUS_LABEL, data?.status ?? summary.status)}</Pill>
          </p>
        </div>
        <Button type="button" variant="outline" onClick={onClose}>{tx('Volver a la lista')}</Button>
      </div>
      <PageState
        status={status === 'ready' && !data ? 'empty' : status}
        skeleton={<Skeleton lines={6} />}
        error={tx('No se pudo cargar el reporte')}
        onRetry={retry}
        empty={<EmptyState icon={FileText}>{tx('El reporte no existe o no tienes acceso.')}</EmptyState>}
      >
        {data && <Content report={data} />}
      </PageState>
    </section>
  );
};

export default ReportDetail;
