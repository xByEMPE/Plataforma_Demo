import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { toast } from '@/components/ui/use-toast';
import { getClientProjectsRepository } from '@/data/repositories/clientProjectsRepository';
import { getRepairReportRepository } from '@/data/repositories/repairReportRepository';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { BTN_SECONDARY } from '@/lib/classes';
import ListTemplate from '@/components/templates/ListTemplate';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import { shortDate } from '@/pages/operations/projects/projectView';

const DASH = '—';

// Con informe, su código (A-<número de reparación>) va primero: distingue daños con la misma turbina, pala y tipo
const damageMeta = (d, code) =>
  [code, d.bladePosition ? tx('Pala: {{value}}', { value: d.bladePosition }) : null, d.locationCode, d.damageType].filter(Boolean).join(' · ');

/** Daños liberados de un proyecto, bajo el nombre del proyecto. */
const ProjectGroup = ({ name, damages, reports, busy, onView, onSign }) => {
  const id = useId();
  return (
    <BentoCard as="section" flat aria-labelledby={id} className="p-5">
      <h2 id={id} className="mb-3 text-sm font-bold text-ink">
        {name}
      </h2>
      <ul className="flex flex-col">
        {damages.map((d) => {
          const report = reports.get(d.id);
          const meta = damageMeta(d, report?.snapshot?.report?.code ?? null);
          return (
            <li key={d.id} className="flex items-baseline justify-between gap-3 border-b border-line-subtle py-2 last:border-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{d.turbineName || DASH}</p>
                {meta ? <p className="text-xs text-ink-muted">{meta}</p> : null}
                {report?.clientSignedAt ? (
                  <p className="text-xs text-ink-muted">{tx('Firmado el {{fecha}}', { fecha: shortDate(report.clientSignedAt) || DASH })}</p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {/* con informe, la fecha en que Calidad liberó el informe; sin él (datos viejos), la del daño */}
                <span className="text-xs text-ink-muted">{shortDate(report?.releasedAt ?? d.releasedAt) || DASH}</span>
                {report ? (
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} className={BTN_SECONDARY} onClick={() => onView(report)}>{tx('Ver informe')}</button>
                    {report.clientSignedAt ? null : (
                      <button type="button" disabled={busy} className={BTN_SECONDARY} onClick={() => onSign(report)}>{tx('Firmar informe')}</button>
                    )}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </BentoCard>
  );
};

/**
 * Reparaciones publicadas (cliente): los daños que Calidad ya liberó, agrupados por proyecto. Solo lectura: sin
 * aprobar, rechazar ni estados internos. Lee únicamente las vistas del cliente.
 */
const ClientPublishedRepairsPage = () => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', groups: [], error: '', reports: new Map() });
  const [signing, setSigning] = useState(null); // informe pendiente de confirmar
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // candado síncrono: el segundo clic no alcanza a ver `busy`

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const repo = getClientProjectsRepository();
    Promise.all([repo.listProjects(), repo.listReleasedDamages()])
      .then(([projects, damages]) => {
        if (cancelled) return;
        // Sin informe (o si falla su lectura) la lista sigue igual, sin botones.
        return getRepairReportRepository().listClientReports((damages ?? []).map((d) => d.id))
          .catch(() => new Map())
          .then((reports) => !cancelled && setState({ status: 'ready', groups: group(projects ?? [], damages ?? []), error: '', reports }));
      })
      .catch((e) => !cancelled && setState({ status: 'error', groups: [], error: e?.message || '', reports: new Map() }));
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => load(), [load]);

  // Una sola acción a la vez; el toast lleva el mensaje de la base tal cual.
  const act = async (fn, failTitle) => {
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

  const view = (report) => act(async (repo) => {
    const { downloadRepairReportPdf } = await import('@/pages/repairReport/pdf/drawRepairReportPdf');
    await downloadRepairReportPdf(report.snapshot, {
      coordinatorName: report.coordinatorName, clientSignerName: report.clientSignerName, photoUrl: repo.photoUrl,
    });
  }, tx('No se pudo generar el PDF.'));

  const sign = async () => {
    const report = signing;
    setSigning(null);
    if (!report) return;
    const ok = await act((repo) => repo.sign(report.reportId, report.versionNo), tx('No se pudo firmar el informe.'));
    if (ok) {
      toast({ title: tx('Informe firmado') });
    }
    load();
  };

  const { status, groups, error, reports } = state;
  const pageStatus = status === 'ready' && groups.length === 0 ? 'empty' : status;
  const content = groups.map((g) => (
    <ProjectGroup key={g.projectId} name={g.name} damages={g.damages} reports={reports} busy={busy} onView={view} onSign={setSigning} />
  ));

  return (
    <ListTemplate
      header={{ overline: tx('Operaciones'), icon: <CheckCircle2 />, title: tx('Reparaciones publicadas') }}
      banner={<OfflineBanner />}
    >
      <PageState
        status={pageStatus}
        error={error}
        onRetry={load}
        skeleton={<Skeleton lines={5} className="p-5" />}
        empty={<EmptyState>{tx('Aún no hay reparaciones publicadas')}</EmptyState>}
      >
        <div className="flex flex-col gap-4">{content}</div>
      </PageState>
      <AlertDialog open={Boolean(signing)} onOpenChange={(open) => !open && setSigning(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx('¿Firmar el informe?')}</AlertDialogTitle>
            <AlertDialogDescription>{tx('Tu firma electrónica queda registrada con tu nombre y la fecha.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx('Cancelar')}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={sign}>{tx('Firmar informe')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ListTemplate>
  );
};

/** Agrupa por proyecto en el orden de la lista de proyectos; los daños sin proyecto conocido van al final. */
function group(projects, damages) {
  const byProject = new Map();
  for (const d of damages) {
    if (!byProject.has(d.projectId)) byProject.set(d.projectId, []);
    byProject.get(d.projectId).push(d);
  }
  const groups = [];
  for (const p of projects) {
    const rows = byProject.get(p.id);
    if (!rows) continue;
    groups.push({ projectId: p.id, name: p.name, damages: rows });
    byProject.delete(p.id);
  }
  for (const [projectId, rows] of byProject) groups.push({ projectId, name: tx('Proyecto'), damages: rows });
  return groups;
}

export default ClientPublishedRepairsPage;
