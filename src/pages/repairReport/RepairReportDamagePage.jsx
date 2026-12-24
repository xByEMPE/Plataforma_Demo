import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';
import { tx } from '@/i18n/tx';
import PageHeader from '@/components/layout/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { getRepairReportRepository } from '@/data/repositories/repairReportRepository';
import RepairReportEditor from './RepairReportEditor';

/** Campo › Mis informes › un daño: busca el informe del daño entre los del técnico y abre su editor. Al enviar vuelve a la lista. */
const RepairReportDamagePage = () => {
  useTranslation();
  const { damageId } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ status: 'loading', reportId: null, error: '' });
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let live = true;
    setState({ status: 'loading', reportId: null, error: '' });
    getRepairReportRepository()
      .listMyDamages()
      .then((rows) => {
        const reportId = rows.find((r) => r.damageId === damageId)?.reportId ?? null;
        if (live) setState({ status: reportId ? 'ready' : 'empty', reportId, error: '' });
      })
      .catch((e) => { if (live) setState({ status: 'error', reportId: null, error: e?.message || '' }); });
    return () => { live = false; };
  }, [damageId]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 text-ink sm:p-8">
      <PageHeader icon={<FileText size={24} />} overline={tx('Campo')} title={tx('Informe de reparación')}
        description={tx('Revisa los datos del informe, corrige lo que haga falta y envíalo.')} />
      {/* BrowserRouter no ofrece useBlocker: con cambios sin guardar se confirma aquí y, al cerrar la pestaña, con beforeunload del editor */}
      <Link to="/campo/reparaciones" onClick={(e) => { if (dirty && !window.confirm(tx('Tienes cambios sin guardar. ¿Salir sin guardarlos?'))) e.preventDefault(); }}
        className="text-sm font-semibold text-info underline">{tx('Volver a Mis informes de reparación')}</Link>
      <PageState status={state.status} error={state.error} skeleton={<Skeleton lines={6} />}
        empty={<EmptyState icon={FileText}>{tx('Este daño todavía no tiene informe.')}</EmptyState>}>
        {state.reportId ? <RepairReportEditor reportId={state.reportId} role="tecnico" onSent={() => navigate('/campo/reparaciones', { replace: true })} onDirtyChange={setDirty} /> : null}
      </PageState>
    </div>
  );
};

export default RepairReportDamagePage;
