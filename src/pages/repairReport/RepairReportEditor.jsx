import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { toast } from '@/components/ui/use-toast';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { getRepairReportRepository } from '@/data/repositories/repairReportRepository';
import { BTN_PRIMARY, BTN_SECONDARY } from '@/lib/classes';
import ProcessCard from './editor/ProcessCard';
import ConsumablesSection from './editor/ConsumablesSection';
import ToolsSection from './editor/ToolsSection';

const clone = (value) => JSON.parse(JSON.stringify(value));

/**
 * Editor del borrador del informe PRO-002. Solo cambia lo que la base acepta (valores, fecha, fotos excluidas, cantidades de
 * consumibles, herramientas) y devuelve la misma estructura. Lo usa el técnico y, con `role="coordinador"`, quien revisa.
 * `extraActions` es el punto de extensión de la barra de acciones (p. ej. «Devolver al técnico» del coordinador).
 * @param {{ reportId: string, role: 'tecnico'|'coordinador', onSent?: () => void, extraActions?: React.ReactNode }} props
 */
const RepairReportEditor = ({ reportId, role, onSent, extraActions = null }) => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', error: '' });
  const [holder, setHolder] = useState(null);
  const [returnReason, setReturnReason] = useState(null);
  const [folio, setFolio] = useState(null);
  const [content, setContent] = useState(null);
  const [tools, setTools] = useState([]);
  const [errors, setErrors] = useState({});
  const [confirmSend, setConfirmSend] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // candado síncrono: el segundo clic no alcanza a ver `busy`

  const load = useCallback(async () => {
    setState({ status: 'loading', error: '' });
    try {
      const repo = getRepairReportRepository();
      const [data, toolList] = await Promise.all([repo.getReport(reportId), repo.listTools()]);
      if (!data.draft) throw new Error(tx('Este informe no tiene borrador.'));
      setContent(clone(data.draft.content));
      setHolder(data.draft.holder);
      setReturnReason(data.draft.returnReason ?? null);
      setFolio(data.report.folio ?? null);
      setTools(toolList);
      setErrors({});
      setState({ status: 'ready', error: '' });
    } catch (e) {
      setState({ status: 'error', error: e?.message || '' });
    }
  }, [reportId]);
  useEffect(() => { load(); }, [load]);

  const setFieldError = useCallback((id, message) => {
    setErrors((prev) => {
      if (!message && !(id in prev)) return prev;
      const { [id]: _drop, ...rest } = prev;
      return message ? { ...rest, [id]: message } : rest;
    });
  }, []);

  const readOnly = holder !== role;
  const invalid = Object.keys(errors).length > 0;
  const update = (patch) => setContent((c) => ({ ...c, ...patch }));

  // Una sola acción a la vez; el toast lleva el mensaje de la base tal cual.
  const run = async (fn, failTitle) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      await fn(getRepairReportRepository());
      return true;
    } catch (e) {
      toast({ variant: 'destructive', title: failTitle, description: e?.message || '' });
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const save = () => run(async (repo) => {
    await repo.saveDraft(reportId, content);
    toast({ title: tx('Borrador guardado') });
  }, tx('No se pudo guardar.'));

  const preview = () => run(async (repo) => {
    if (!readOnly) await repo.saveDraft(reportId, content);
    const { downloadRepairReportPdf } = await import('./pdf/drawRepairReportPdf');
    await downloadRepairReportPdf(await repo.preview(reportId), { photoUrl: repo.photoUrl });
  }, tx('No se pudo generar la vista previa.'));

  const send = async () => {
    const ok = await run(async (repo) => {
      await repo.saveDraft(reportId, content);
      await repo.submit(reportId);
      toast({ title: tx('Informe enviado') });
    }, tx('No se pudo enviar.'));
    if (ok) onSent?.();
  };

  const sendLabel = role === 'coordinador' ? tx('Enviar a Calidad') : tx('Enviar a revisión');
  const sendHint = role === 'coordinador'
    ? tx('El informe pasa a Calidad y ya no podrás editarlo.')
    : tx('El informe pasa al coordinador y ya no podrás editarlo.');

  return (
    <PageState status={state.status} error={state.error} onRetry={load} skeleton={<Skeleton lines={6} className="p-4" />} empty={null}>
      {content ? (
        <section aria-label={tx('Informe de reparación')} className="space-y-4">
          {folio ? <h2 className="text-lg font-semibold">{folio}</h2> : null}
          {returnReason ? (
            <p role="status" className="rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error-text">
              {tx('Devuelto: {{motivo}}', { motivo: returnReason })}
            </p>
          ) : null}
          {readOnly ? <p className="text-sm text-ink-muted">{tx('El informe está en manos de otra persona; solo puedes verlo.')}</p> : null}
          {content.processes.map((p, i) => (
            <ProcessCard key={p.process_id} process={p} readOnly={readOnly} photoUrl={getRepairReportRepository().photoUrl} onError={setFieldError}
              onChange={(np) => update({ processes: content.processes.map((x, j) => (j === i ? np : x)) })} />
          ))}
          <ConsumablesSection consumables={content.consumables} readOnly={readOnly} onError={setFieldError} onChange={(consumables) => update({ consumables })} />
          <ToolsSection tools={tools} selected={content.tool_ids} readOnly={readOnly} onChange={(tool_ids) => update({ tool_ids })} />
          {invalid ? <p role="alert" className="text-sm text-error-text">{tx('Corrige los campos marcados antes de continuar.')}</p> : null}
          <div className="flex flex-wrap gap-2">
            {readOnly ? null : (
              <button type="button" disabled={busy || invalid} className={BTN_SECONDARY} onClick={save}>{tx('Guardar')}</button>
            )}
            <button type="button" disabled={busy || invalid} className={BTN_SECONDARY} onClick={preview}>{tx('Vista previa')}</button>
            {readOnly ? null : (
              <button type="button" disabled={busy || invalid} className={BTN_PRIMARY} onClick={() => setConfirmSend(true)}>{sendLabel}</button>
            )}
            {readOnly ? null : extraActions}
          </div>
          <AlertDialog open={confirmSend} onOpenChange={setConfirmSend}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{tx('¿Enviar el informe?')}</AlertDialogTitle>
                <AlertDialogDescription>{sendHint}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tx('Cancelar')}</AlertDialogCancel>
                <AlertDialogAction disabled={busy} onClick={send}>{tx('Enviar')}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </section>
      ) : null}
    </PageState>
  );
};

export default RepairReportEditor;
