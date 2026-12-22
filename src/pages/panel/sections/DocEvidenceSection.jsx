import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getAccessRepository } from '@/data/repositories/accessRepository';
import { toast } from '@/components/ui/use-toast';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import StatusPill from '@/components/ui/StatusPill';
import RejectReasonDialog from '@/components/ui/RejectReasonDialog';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { BTN_DANGER, BTN_INFO, BTN_SUCCESS } from '@/lib/classes';
import { shortDate } from '@/pages/operations/projects/projectView';
import { useToday } from '@/pages/panel/useToday';

const STATUS = Object.freeze({
  PENDIENTE_DOCUMENTOS: { label: 'Pendiente de documentos', pill: 'pending' },
  ENVIADO_CLIENTE: { label: 'Enviado al cliente', pill: 'progress' },
  RECHAZADO: { label: 'Rechazado', pill: 'cancelled' },
});
/** La fecha límite se resalta si vence en estos días o menos. */
const SOON_DAYS = 3;
const DAY_MS = 86_400_000;

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Días de `today` a `dueOn` (ambas 'AAAA-MM-DD' locales); negativo = ya venció. */
const daysUntil = (dueOn, today) => Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);

const groupByProject = (rows) => {
  const groups = new Map();
  rows.forEach((r) => {
    if (!groups.has(r.projectId)) groups.set(r.projectId, { id: r.projectId, code: r.projectCode, name: r.projectName, rows: [] });
    groups.get(r.projectId).rows.push(r);
  });
  return [...groups.values()];
};

const Fitness = ({ fit }) => {
  if (fit === true) return <StatusPill status="done" label={tx('Apto')} />;
  if (fit === false) return <StatusPill status="cancelled" label={tx('No apto')} />;
  return (
    <span className="text-xs text-ink-muted" title={tx('Sin dato de aptitud')}>
      —
    </span>
  );
};

const DueDate = ({ dueOn, today }) => {
  if (!dueOn) return null;
  const days = daysUntil(dueOn, today);
  return (
    <>
      <span className="text-xs text-ink-muted">{tx('Fecha límite {{fecha}}', { fecha: shortDate(dueOn) })}</span>
      {days < 0 ? (
        <StatusPill status="cancelled" label={tx('Vencido')} />
      ) : days <= SOON_DAYS ? (
        <StatusPill status="alert" label={tx('Vence pronto')} />
      ) : null}
    </>
  );
};

/**
 * Gestor documental: técnicos activos de proyectos programados o en ejecución cuyo acceso aún no está liberado,
 * agrupados por proyecto, con aptitud, fecha límite del cliente y la acción que permite la base:
 * Pendiente/Rechazado → Enviar al cliente; Enviado al cliente → Liberar o Rechazar (con nota).
 */
const DocEvidenceSection = () => {
  useTranslation();
  const today = isoDay(useToday());
  const [state, setState] = useState({ status: 'loading', rows: [], error: '' });
  const [rejecting, setRejecting] = useState(null);
  const [saving, setSaving] = useState(false);
  // Candado síncrono: un doble clic no alcanza a ver el `saving` del primer clic.
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(() => {
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getAccessRepository()
      .listPending()
      .then((rows) => alive.current && setState({ status: 'ready', rows, error: '' }))
      .catch((e) => alive.current && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, []);
  useEffect(() => load(), [load]);

  const change = async (row, status, note) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      await getAccessRepository().setStatus({
        projectId: row.projectId, collaboratorId: row.collaboratorId, status, ...(note !== undefined && { note }),
      });
      toast({ title: tx('Estatus de acceso actualizado') });
      load();
    } catch {
      toast({ variant: 'destructive', title: tx('No se pudo cambiar el estatus de acceso') });
    } finally {
      busy.current = false;
      if (alive.current) setSaving(false);
    }
  };

  const { status, rows, error } = state;
  const view = status === 'loading' && rows.length === 0 ? 'loading' : status === 'error' ? 'error' : rows.length === 0 ? 'empty' : 'ready';

  return (
    <BentoCard flat className="p-0">
      <h3 className="border-b border-line-subtle px-4 py-3 text-sm font-semibold text-ink">{tx('Evidencia documental por confirmar')}</h3>
      <div className="p-4">
        <PageState
          status={view}
          error={error}
          onRetry={load}
          keepPrevious
          skeleton={<Skeleton lines={4} />}
          empty={<EmptyState>{tx('Sin técnicos pendientes de acceso')}</EmptyState>}
        >
          <div className="flex flex-col gap-5">
            {groupByProject(rows).map((g) => (
              <section key={g.id} aria-label={`${g.code} · ${g.name}`} className="flex flex-col gap-2">
                <h4 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
                  <span className="font-mono text-xs text-ink-muted">{g.code}</span>
                  <span>{g.name}</span>
                </h4>
                <ul className="flex flex-col divide-y divide-line-subtle">
                  {g.rows.map((r) => {
                    const st = STATUS[r.status] ?? STATUS.PENDIENTE_DOCUMENTOS;
                    return (
                      <li
                        key={r.collaboratorId}
                        aria-label={r.fullName}
                        className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">{r.fullName}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <StatusPill status={st.pill} label={tx(st.label)} />
                            <Fitness fit={r.fit} />
                            <DueDate dueOn={r.dueOn} today={today} />
                          </div>
                          {r.status === 'RECHAZADO' && r.note ? (
                            <p className="mt-1 text-xs text-ink-muted">{tx('Motivo: {{nota}}', { nota: r.note })}</p>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {r.status === 'ENVIADO_CLIENTE' ? (
                            <>
                              <button type="button" className={BTN_SUCCESS} disabled={saving} onClick={() => change(r, 'LIBERADO')}>
                                {tx('Liberar')}
                              </button>
                              <button type="button" className={BTN_DANGER} disabled={saving} onClick={() => setRejecting(r)}>
                                {tx('Rechazar')}
                              </button>
                            </>
                          ) : (
                            <button type="button" className={BTN_INFO} disabled={saving} onClick={() => change(r, 'ENVIADO_CLIENTE')}>
                              {tx('Enviar al cliente')}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </PageState>
      </div>
      <RejectReasonDialog
        open={rejecting != null}
        onOpenChange={(open) => !open && setRejecting(null)}
        onConfirm={(note) => rejecting && change(rejecting, 'RECHAZADO', note)}
        title={rejecting ? tx('Rechazar el acceso de {{nombre}}', { nombre: rejecting.fullName }) : undefined}
      />
    </BentoCard>
  );
};

export default DocEvidenceSection;
