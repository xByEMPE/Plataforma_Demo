import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';
import { tx } from '@/i18n/tx';
import { toast } from '@/components/ui/use-toast';
import PageHeader from '@/components/layout/PageHeader';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import { getRepairReportRepository } from '@/data/repositories/repairReportRepository';
import { BTN_PRIMARY, BTN_SECONDARY } from '@/lib/classes';

const STEP_TEXT = {
  procesos: () => tx('Procesos en revisión'),
  listo: () => tx('Listo para generar informe'),
  sin_numero: () => tx('Falta el número de reparación'),
  borrador: () => tx('Borrador'),
  en_revision: () => tx('En revisión del coordinador'),
  en_calidad: () => tx('En revisión de Calidad'),
  aceptado: () => tx('Aceptado'),
};
const stepText = (it) => (it.step === 'devuelto' ? tx('Devuelto: {{motivo}}', { motivo: it.returnReason ?? '—' }) : (STEP_TEXT[it.step] ?? (() => it.step))());
// A-<número de reparación> primero: varios daños pueden tener la misma turbina, pala y tipo
const title = (it) => [it.repairNumber ? `A-${it.repairNumber}` : null, it.projectCode, it.turbine, it.blade ? `${tx('Pala')} ${it.blade}` : null, it.damageType]
  .filter(Boolean).join(' · ');
const EDITABLE = ['borrador', 'devuelto'];
const SENT = ['en_revision', 'en_calidad', 'aceptado']; // ya enviado: el editor lo abre solo para leer (con la vista previa de la última versión)

/** Campo › Mis informes de reparación: cada daño del técnico con el paso del informe PRO-002 y la acción que toca. */
const MyRepairReportsPage = () => {
  useTranslation();
  const navigate = useNavigate();
  const [list, setList] = useState({ status: 'loading', rows: [], error: '' });
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // candado síncrono: un doble clic en «Generar informe» no crea dos veces

  const load = useCallback(() => {
    setList((l) => ({ ...l, status: 'loading', error: '' }));
    return getRepairReportRepository()
      .listMyDamages()
      .then((rows) => setList({ status: rows.length ? 'ready' : 'empty', rows, error: '' }))
      .catch((e) => setList({ status: 'error', rows: [], error: e?.message || '' }));
  }, []);
  useEffect(() => { load(); }, [load]);

  const open = (damageId) => navigate(`/campo/reparaciones/${damageId}`);
  const generate = async (damageId) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await getRepairReportRepository().start(damageId);
      open(damageId);
    } catch (e) {
      toast({ variant: 'destructive', title: tx('No se pudo generar el informe.'), description: e?.message || '' });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 text-ink sm:p-8">
      <OfflineBanner />
      <PageHeader icon={<FileText size={24} />} overline={tx('Campo')} title={tx('Mis informes de reparación')}
        description={tx('Arma el informe de cada daño terminado y envíalo a revisión.')} />
      <PageState status={list.status} error={list.error} onRetry={load} skeleton={<Skeleton lines={5} />}
        empty={<EmptyState icon={FileText}>{tx('No tienes daños asignados.')}</EmptyState>}>
        <ul className="space-y-3">
          {list.rows.map((it) => (
            <li key={it.damageId}>
              <BentoCard flat>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{title(it)}</p>
                    <p className={`text-sm ${it.step === 'devuelto' ? 'text-error-text' : 'text-ink-muted'}`}>{stepText(it)}</p>
                  </div>
                  {it.step === 'listo' ? (
                    <button type="button" disabled={busy} className={BTN_PRIMARY} onClick={() => generate(it.damageId)}>{tx('Generar informe')}</button>
                  ) : null}
                  {EDITABLE.includes(it.step) ? (
                    <button type="button" className={BTN_SECONDARY} onClick={() => open(it.damageId)}>{tx('Abrir')}</button>
                  ) : null}
                  {SENT.includes(it.step) ? (
                    <button type="button" className={BTN_SECONDARY} onClick={() => open(it.damageId)}>{tx('Ver')}</button>
                  ) : null}
                </div>
              </BentoCard>
            </li>
          ))}
        </ul>
      </PageState>
    </div>
  );
};

export default MyRepairReportsPage;
