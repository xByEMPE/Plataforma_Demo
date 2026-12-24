import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { toast } from '@/components/ui/use-toast';
import BentoCard from '@/components/ui/BentoCard';
import ApprovalBar from '@/components/ui/ApprovalBar';
import RejectReasonDialog from '@/components/ui/RejectReasonDialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { getRepairReportRepository } from '@/data/repositories/repairReportRepository';
import RepairReportEditor from '@/pages/repairReport/RepairReportEditor';
import { diffRepairReportSnapshots } from '@/pages/repairReport/pdf/buildRepairReportModel';
import { BTN_DANGER, BTN_SECONDARY } from '@/lib/classes';

const MIN_REASON = 10; // la base exige al menos 10 caracteres en el motivo de la devolución

const History = ({ observations }) =>
  observations.length === 0 ? null : (
    <div>
      <h4 className="text-sm font-bold">{tx('Historial de motivos')}</h4>
      <ul className="space-y-1 text-sm">
        {observations.map((o) => <li key={`${o.versionNo}|${o.raisedAt}`}>{tx('Versión {{n}}', { n: o.versionNo })}: {o.comment}</li>)}
      </ul>
    </div>
  );

const Changes = ({ changes }) => (
  <div>
    <h4 className="text-sm font-bold">{tx('Cambios respecto a la versión anterior')}</h4>
    {changes.length === 0 ? (
      <p className="text-sm text-ink-muted">{tx('Sin cambios en los datos del informe.')}</p>
    ) : (
      <ul className="space-y-1 text-sm">
        {changes.map((c, i) => (
          <li key={`${i}|${c.section}|${c.label}`}>
            <span className="font-medium">{c.label}</span>: <span className="tabular-nums">{c.before ?? '—'} → {c.after ?? '—'}</span>
          </li>
        ))}
      </ul>
    )}
  </div>
);

/**
 * Detalle de un informe PRO-002 en revisión. `item` es la fila de `listForReview` (reportId, versionNo, step).
 * - step `coordinador`: ver la versión enviada, «Aprobar» o «Devolver al técnico» (con motivo).
 * - step `calidad`: «Aceptar y liberar» (con confirmación) o «Devolver al coordinador» (con motivo).
 * - step `devuelto_a_coordinador`: el borrador lo tiene el coordinador; se edita con `RepairReportEditor` y puede devolverlo al técnico.
 * Tras cada paso se avisa con `onChanged` (la lista se recarga y el detalle se cierra).
 * `onDirtyChange(bool)` avisa si el editor del coordinador tiene cambios sin guardar; mientras los haya, «Devolver al técnico» queda
 * deshabilitado (devolver solo cambia de manos el borrador y no guarda lo editado).
 * @param {{ item: { reportId: string, versionNo: number, step: string, technician?: string|null }, onChanged?: () => void, onDirtyChange?: (dirty: boolean) => void }} props
 */
const RepairReportReviewDetail = ({ item, onChanged, onDirtyChange }) => {
  useTranslation();
  const { reportId, versionNo, step } = item;
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [reasonOpen, setReasonOpen] = useState(false);
  const [confirmAccept, setConfirmAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const lock = useRef(false); // candado síncrono: el segundo clic no alcanza a ver `busy`

  const load = useCallback(async () => {
    setState({ status: 'loading', data: null, error: '' });
    try {
      setState({ status: 'ready', data: await getRepairReportRepository().getReport(reportId), error: '' });
    } catch (e) {
      setState({ status: 'error', data: null, error: e?.message || '' });
    }
  }, [reportId]);
  useEffect(() => { load(); }, [load]);

  // Una sola acción a la vez; el toast lleva el mensaje de la base tal cual.
  const act = async (fn, okMessage, failTitle = tx('No se pudo guardar.')) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await fn(getRepairReportRepository());
      if (okMessage) {
        toast({ title: okMessage });
        onChanged?.();
      }
    } catch (e) {
      toast({ variant: 'destructive', title: failTitle, description: e?.message || '' });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const trackDirty = useCallback((value) => { setDirty(value); onDirtyChange?.(value); }, [onDirtyChange]);

  const { data } = state;
  const current = data?.versions.find((v) => v.versionNo === versionNo) ?? null;
  const previous = data ? [...data.versions].filter((v) => v.versionNo < versionNo).sort((a, b) => b.versionNo - a.versionNo)[0] ?? null : null;
  const changes = current && previous ? diffRepairReportSnapshots(previous.snapshot, current.snapshot) : [];
  const technician = current?.snapshot?.technician?.name ?? item.technician;

  const viewPdf = () => act(async (repo) => {
    const { downloadRepairReportPdf } = await import('@/pages/repairReport/pdf/drawRepairReportPdf');
    await downloadRepairReportPdf(current.snapshot, {
      coordinatorName: current.coordinatorName, clientSignerName: current.clientSignerName, photoUrl: repo.photoUrl,
    });
  }, null, tx('No se pudo generar el PDF.'));

  const returnToTechnician = (reason) => act((r) => r.returnToTechnician(reportId, reason), tx('Informe devuelto'));
  const rejectVersion = (reason) => act((r) => r.review(reportId, versionNo, false, reason), tx('Informe devuelto'));

  const returnButton = (
    <>
      <button type="button" disabled={busy || dirty} className={BTN_DANGER} onClick={() => setReasonOpen(true)}>{tx('Devolver al técnico')}</button>
      {dirty ? <p className="w-full text-xs text-ink-muted">{tx('Guarda el borrador antes de devolverlo al técnico.')}</p> : null}
    </>
  );

  return (
    <PageState status={state.status} error={state.error} onRetry={load} skeleton={<Skeleton lines={5} className="p-4" />} empty={null}>
      {data && step === 'devuelto_a_coordinador' ? (
        <section aria-label={tx('Revisión del informe')} className="space-y-4">
          <History observations={data.observations} />
          <RepairReportEditor reportId={reportId} role="coordinador" onSent={onChanged} onDirtyChange={trackDirty} extraActions={returnButton} />
          <RejectReasonDialog open={reasonOpen} minLength={MIN_REASON} title={tx('Devolver con motivo')} onOpenChange={setReasonOpen} onConfirm={returnToTechnician} />
        </section>
      ) : null}
      {data && step !== 'devuelto_a_coordinador' ? (
        <section aria-label={tx('Revisión del informe')} className="space-y-4">
          {current ? (
            <BentoCard flat>
              <div className="space-y-3">
                <h3 className="text-lg font-semibold">{tx('Versión {{n}}', { n: versionNo })}</h3>
                {data.report.folio ? <p className="text-sm">{data.report.folio}</p> : null}
                {technician ? <p className="text-sm">{tx('Técnico')}: {technician}</p> : null}
                <History observations={data.observations} />
                {versionNo > 1 ? <Changes changes={changes} /> : null}
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy || !current.snapshot} className={BTN_SECONDARY} onClick={viewPdf}>{tx('Ver PDF')}</button>
                </div>
                {step === 'coordinador' ? (
                  <ApprovalBar disabled={busy} rejectLabel={tx('Devolver al técnico')}
                    onApprove={() => act((r) => r.review(reportId, versionNo, true, null), tx('Informe aprobado'))}
                    onReject={() => setReasonOpen(true)} />
                ) : (
                  <ApprovalBar disabled={busy} approveLabel={tx('Aceptar y liberar')} rejectLabel={tx('Devolver al coordinador')}
                    onApprove={() => setConfirmAccept(true)} onReject={() => setReasonOpen(true)} />
                )}
              </div>
            </BentoCard>
          ) : (
            <p className="text-sm text-ink-muted">{tx('No se encontró la versión del informe.')}</p>
          )}
          <RejectReasonDialog open={reasonOpen} minLength={MIN_REASON} title={tx('Devolver con motivo')} onOpenChange={setReasonOpen} onConfirm={rejectVersion} />
          {/* Aceptar libera el daño al cliente: se confirma antes (el candado de `act` cubre el doble clic) */}
          <AlertDialog open={confirmAccept} onOpenChange={setConfirmAccept}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{tx('¿Aceptar el informe?')}</AlertDialogTitle>
                <AlertDialogDescription>{tx('El cliente verá el daño y su informe')}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tx('Cancelar')}</AlertDialogCancel>
                <AlertDialogAction disabled={busy} onClick={() => act((r) => r.review(reportId, versionNo, true, null), tx('Informe aceptado y daño liberado'))}>
                  {tx('Aceptar y liberar')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </section>
      ) : null}
    </PageState>
  );
};

export default RepairReportReviewDetail;
