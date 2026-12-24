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
const valueKeys = (content) => [...new Set(content.processes.flatMap((p) => p.values.map((v) => v.key)))];

/**
 * Editor del borrador del informe PRO-002. Solo cambia lo que la base acepta (valores, fecha, fotos excluidas, cantidades de
 * materiales y consumibles, herramientas) y devuelve la misma estructura. Lo usa el técnico y, con `role="coordinador"`, quien revisa.
 * `extraActions` es el punto de extensión de la barra de acciones (p. ej. «Devolver al técnico» del coordinador);
 * `onDirtyChange(bool)` avisa si hay cambios sin guardar (para confirmar antes de salir).
 * @param {{ reportId: string, role: 'tecnico'|'coordinador', onSent?: () => void, extraActions?: React.ReactNode, onDirtyChange?: (dirty: boolean) => void }} props
 */
const RepairReportEditor = ({ reportId, role, onSent, extraActions = null, onDirtyChange }) => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', error: '' });
  const [holder, setHolder] = useState(null);
  const [lastVersion, setLastVersion] = useState(null);
  const [returnReason, setReturnReason] = useState(null);
  const [folio, setFolio] = useState(null);
  const [content, setContent] = useState(null);
  const [baseline, setBaseline] = useState('');
  const [tools, setTools] = useState([]);
  const [valueTypes, setValueTypes] = useState({});
  const [typesOk, setTypesOk] = useState(true); // sin los tipos del catálogo no se valida: no se guarda ni se envía
  const [errors, setErrors] = useState({});
  const [confirmSend, setConfirmSend] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // candado síncrono: el segundo clic no alcanza a ver `busy`

  // `quiet`: recarga tras guardar (sin esqueleto, para no perder el foco); un fallo ahí avisa con un toast. Devuelve si cargó.
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState({ status: 'loading', error: '' });
    try {
      const repo = getRepairReportRepository();
      const [data, toolList] = await Promise.all([repo.getReport(reportId), repo.listTools()]);
      if (!data.draft) throw new Error(tx('Este informe no tiene borrador.'));
      const next = clone(data.draft.content);
      const active = new Set(toolList.map((t) => t.id));
      next.tool_ids = (next.tool_ids ?? []).filter((id) => active.has(id)); // una herramienta dada de baja ya no se manda
      let types = {};
      let typesLoaded = true;
      try {
        types = await repo.listParameterTypes(valueKeys(next));
      } catch (e) {
        typesLoaded = false;
        toast({ variant: 'destructive', title: tx('No se pudo leer el catálogo de parámetros.'), description: e?.message || '' });
      }
      setTypesOk(typesLoaded);
      setContent(next);
      setBaseline(JSON.stringify(next));
      setHolder(data.draft.holder);
      setLastVersion(data.versions.at(-1) ?? null);
      setReturnReason(data.draft.returnReason ?? null);
      setFolio(data.report.folio ?? null);
      setTools(toolList);
      setValueTypes(types);
      setErrors({});
      setState({ status: 'ready', error: '' });
      return true;
    } catch (e) {
      if (quiet) toast({ variant: 'destructive', title: tx('No se pudo actualizar el informe.'), description: e?.message || '' });
      else setState({ status: 'error', error: e?.message || '' });
      return false;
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

  // Como `private.holds_repair_report`: con una versión enviada (la última no rechazada) el informe ya no se edita,
  // aunque el borrador siga marcado con quien lo envió.
  const open = Boolean(lastVersion) && lastVersion.status !== 'RECHAZADO';
  const readOnly = holder !== role || open;
  const locked = readOnly || busy; // mientras guarda o recarga no se escribe: lo tecleado se perdería con la recarga
  const invalid = Object.keys(errors).length > 0 || !typesOk;
  const dirty = Boolean(content) && JSON.stringify(content) !== baseline;
  const update = (patch) => setContent((c) => ({ ...c, ...patch }));

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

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

  // La base pudo sumar procesos aprobados desde que se abrió: tras guardar se recarga para que lo siguiente parta de lo guardado.
  // Si la recarga falla, lo guardado es lo que se ve: se conserva el contenido y no queda «sucio». Devuelve si recargó.
  const saveAndReload = async (repo) => {
    const saved = content;
    await repo.saveDraft(reportId, saved);
    const reloaded = await load(true);
    if (!reloaded) setBaseline(JSON.stringify(saved));
    return reloaded;
  };

  const save = () => run(async (repo) => {
    if (await saveAndReload(repo)) toast({ title: tx('Borrador guardado') });
  }, tx('No se pudo guardar.'));

  const preview = () => run(async (repo) => {
    let snapshot = lastVersion?.snapshot;
    if (!readOnly) {
      await saveAndReload(repo);
      snapshot = await repo.preview(reportId);
    }
    const { downloadRepairReportPdf } = await import('./pdf/drawRepairReportPdf');
    const names = readOnly ? { coordinatorName: lastVersion.coordinatorName, clientSignerName: lastVersion.clientSignerName } : {};
    await downloadRepairReportPdf(snapshot, { ...names, photoUrl: repo.photoUrl });
  }, tx('No se pudo generar la vista previa.'));

  const send = async () => {
    const ok = await run(async (repo) => {
      await repo.saveDraft(reportId, content);
      await repo.submit(reportId);
      setBaseline(JSON.stringify(content));
      toast({ title: tx('Informe enviado') });
    }, tx('No se pudo enviar.'));
    if (!ok) return;
    if (role === 'coordinador') await load(true); // sin navegación: el informe pasa a solo lectura
    onSent?.();
  };

  const sendLabel = role === 'coordinador' ? tx('Enviar a Calidad') : tx('Enviar a revisión');
  const sendHint = role === 'coordinador'
    ? tx('El informe pasa a Calidad y ya no podrás editarlo.')
    : tx('El informe pasa al coordinador y ya no podrás editarlo.');
  const canPreview = !readOnly || Boolean(lastVersion?.snapshot);

  return (
    <PageState status={state.status} error={state.error} onRetry={() => load()} skeleton={<Skeleton lines={6} className="p-4" />} empty={null}>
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
            <ProcessCard key={p.process_id} process={p} valueTypes={valueTypes} readOnly={locked} photoUrl={getRepairReportRepository().photoUrl} onError={setFieldError}
              onChange={(np) => update({ processes: content.processes.map((x, j) => (j === i ? np : x)) })} />
          ))}
          <ConsumablesSection consumables={content.consumables} readOnly={locked} onError={setFieldError} onChange={(consumables) => update({ consumables })} />
          <ToolsSection tools={tools} selected={content.tool_ids} readOnly={locked} onChange={(tool_ids) => update({ tool_ids })} />
          {invalid ? <p role="alert" className="text-sm text-error-text">{tx('Corrige los campos marcados antes de continuar.')}</p> : null}
          <div className="flex flex-wrap gap-2">
            {readOnly ? null : (
              <button type="button" disabled={busy || invalid} className={BTN_SECONDARY} onClick={save}>{tx('Guardar')}</button>
            )}
            {canPreview ? (
              <button type="button" disabled={busy || (!readOnly && invalid)} className={BTN_SECONDARY} onClick={preview}>{tx('Vista previa')}</button>
            ) : null}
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
