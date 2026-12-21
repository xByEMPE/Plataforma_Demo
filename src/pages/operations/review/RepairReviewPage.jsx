import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck, Lock } from 'lucide-react';
import { tx } from '@/i18n/tx';
import PageHeader from '@/components/layout/PageHeader';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import { Button } from '@/components/ui/button';
import { useOptionalPermissions } from '@/contexts/PermissionsContext';
import * as F from '@/data/fixtures/repairReview.fixture';

// MOCKUP: aprobar/rechazar cambian solo el estado local. Al conectar la base, esto será el RPC de revisión de calidad.
const STATUS_LABEL = { ENVIADO_A_CALIDAD: 'Pendiente de revisión', APROBADO: 'Aprobado', RECHAZADO: 'Rechazado' };
const PROCESS_PHOTO_TYPES = [1, 2, 3, 4]; // evidencia de proceso; los tipos 5–10 (llegada/evaluación previa) nunca se mezclan
const MIN_REASON = 10;

/** Fotos de un proceso: activas, mismo daño, mismo proceso y tipo de evidencia de proceso (1–4). */
export const photosForRun = (photos, run, photoTypeIds = PROCESS_PHOTO_TYPES) =>
  photos.filter((p) => p.is_active && p.damage_id === run.damage_id && p.process_id === run.process_id && photoTypeIds.includes(p.photo_type_id));

const Pill = ({ children }) => (
  <span className="inline-block rounded-full border border-line-subtle px-2 py-0.5 text-xs font-semibold">{children}</span>
);

const RunCard = ({ run, canReview, onApprove, onReject }) => {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const locked = run.status === 'APROBADO'; // D6: lo aprobado queda bloqueado
  const progress = F.DAMAGE_DAY_PROGRESS.filter((p) => p.damage_id === run.damage_id).sort((a, b) => b.report_date.localeCompare(a.report_date))[0];
  const pct = progress ? Math.round((progress.done_count_at_close / 12) * 100) : 0;
  const photos = photosForRun(F.REPAIR_PHOTOS, run);
  const materials = F.REPAIR_MATERIAL_CONSUMPTIONS.filter((m) => m.damage_id === run.damage_id && !m.voided);
  const reasonId = `motivo-${run.id}`;
  return (
    <BentoCard flat>
      <article aria-label={`${run.damage_code} · ${run.process_name}`} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">
            {run.damage_code} · {run.turbine_name} · {tx('Pala')} {run.blade_position} · {run.process_name}
          </h2>
          <Pill>{locked && <Lock size={12} aria-hidden="true" className="mr-1 inline" />}{tx(STATUS_LABEL[run.status])}</Pill>
        </div>
        <p className="text-sm">
          {run.technician_name} · {run.submitted_at?.slice(0, 10)} · {tx('Intento {{n}}', { n: run.attempt })}
        </p>
        <div>
          <p className="text-sm">{tx('Avance del día')}: <span className="tabular-nums">{pct}%</span></p>
          <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={tx('Avance del día')}
            className="mt-1 h-2 w-full rounded bg-line-subtle">
            <div className="h-2 rounded bg-primary" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div>
          <h3 className="text-sm font-bold">{tx('Fotos del proceso')}</h3>
          {photos.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin fotos')}</p> : (
            <ul aria-label={tx('Fotos del proceso')} className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              {photos.map((p) => <li key={p.id} className="rounded border border-line-subtle p-2">{p.watermark_text}</li>)}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-sm font-bold">{tx('Materiales del daño')}</h3>
          <ul className="text-sm">
            {materials.map((m) => <li key={m.id}>{m.material_code} · {m.material_name} · {m.quantity} {m.unit}</li>)}
          </ul>
        </div>
        {run.status === 'RECHAZADO' && <p className="text-sm text-danger">{tx('Motivo')}: {run.quality_comment}</p>}
        {canReview && run.status === 'ENVIADO_A_CALIDAD' && !rejecting && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => onApprove(run.id)}>{tx('Aprobar')}</Button>
            <Button type="button" variant="outline" onClick={() => setRejecting(true)}>{tx('Rechazar')}</Button>
          </div>
        )}
        {rejecting && run.status === 'ENVIADO_A_CALIDAD' && (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); onReject(run.id, reason.trim()); setRejecting(false); }}>
            <label htmlFor={reasonId} className="text-xs font-bold text-ink-muted">{tx('Motivo del rechazo')}</label>
            <textarea id={reasonId} value={reason} onChange={(e) => setReason(e.target.value)}
              className="block w-full rounded-md border border-line-subtle bg-transparent p-2 text-sm" rows={3} />
            <div className="flex gap-2">
              <Button type="submit" disabled={reason.trim().length < MIN_REASON}>{tx('Confirmar rechazo')}</Button>
              <Button type="button" variant="outline" onClick={() => setRejecting(false)}>{tx('Cancelar')}</Button>
            </div>
          </form>
        )}
      </article>
    </BentoCard>
  );
};

/** Operaciones › Revisión de reparaciones (MOCKUP con datos de muestra y acciones locales). */
const RepairReviewPage = ({ state = 'ready', runs: initialRuns = F.PROCESS_RUNS, canReview: canReviewProp, embedded = false }) => {
  useTranslation();
  const perms = useOptionalPermissions();
  // Solo quien tiene repair_reviews:approve ve las acciones (el cliente solo lee lo publicado).
  const canReview = canReviewProp ?? (perms ? perms.can('repair_reviews:approve') : true);
  const [runs, setRuns] = useState(initialRuns);
  const update = (id, patch) => setRuns((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch, quality_reviewed_at: new Date().toISOString() } : r)));

  let body;
  if (state === 'loading') body = <p role="status" className="py-12 text-center text-sm text-ink-muted">{tx('Cargando...')}</p>;
  else if (state === 'error') body = <p role="alert" className="py-12 text-center text-sm">{tx('No se pudo cargar la cola de revisión')}</p>;
  else if (runs.length === 0) body = <EmptyState icon={ClipboardCheck}>{tx('No hay procesos pendientes de revisión')}</EmptyState>;
  else body = runs.map((run) => (
    <RunCard key={run.id} run={run} canReview={canReview}
      onApprove={(id) => update(id, { status: 'APROBADO' })}
      onReject={(id, reason) => update(id, { status: 'RECHAZADO', quality_comment: reason })} />
  ));

  return (
    <div className={embedded ? 'space-y-6 text-ink' : 'mx-auto max-w-5xl space-y-6 p-4 text-ink sm:p-8'}>
      {embedded ? (
        // Dentro de «Reportes de reparación» (Calidad): la página ya tiene su h1, aquí solo el título de la cola
        <div>
          <h2 className="text-lg font-semibold">{tx('Revisión de reparaciones')}</h2>
          <p className="text-sm text-ink-muted">{tx('Datos de muestra: aprobar y rechazar no se guardan todavía.')}</p>
        </div>
      ) : (
        <>
          <OfflineBanner />
          <PageHeader
            icon={<ClipboardCheck size={24} />}
            overline={tx('Operaciones')}
            title={tx('Revisión de reparaciones')}
            description={tx('Datos de muestra: aprobar y rechazar no se guardan todavía.')}
          />
        </>
      )}
      <div className="space-y-4">{body}</div>
    </div>
  );
};

export default RepairReviewPage;
