import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck } from 'lucide-react';
import { tx } from '@/i18n/tx';
import DetailTemplate from '@/components/templates/DetailTemplate';
import PageHeader from '@/components/layout/PageHeader';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import RepairReviewPage from '@/pages/operations/review/RepairReviewPage';
import RepairArchive from './RepairArchive';
import RepairReportsReview from './RepairReportsReview';

const BASE = '/calidad/reportes';
const TABS = Object.freeze([
  { id: 'por-revisar', label: 'Por revisar' },
  { id: 'informes', label: 'Informes' },
  { id: 'archivo', label: 'Archivo' },
]);

/**
 * Calidad › Reportes de reparación: junta la cola de revisión de procesos («Por revisar»), la revisión de informes PRO-002 («Informes») y el archivo de reparaciones liberadas
 * («Archivo») en una sola pantalla. La pestaña va en la URL: /calidad/reportes/:tab; una desconocida cae en «Por revisar».
 * `?dano=<id>` («Revisar» de Mi panel) abre ese daño en «Por revisar»; al elegir otro se quita de la dirección.
 */
const RepairReportsPage = () => {
  useTranslation();
  const { tab } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [dirty, setDirty] = useState(false); // cambios sin guardar del informe abierto en «Informes»
  const active = TABS.some((t) => t.id === tab) ? tab : TABS[0].id;

  return (
    <DetailTemplate
      header={
        <div className="flex flex-col gap-3">
          <OfflineBanner />
          <PageHeader
            icon={<ClipboardCheck size={24} />}
            overline={tx('Calidad')}
            title={tx('Reportes de reparación')}
            description={tx('Revisa los procesos enviados a Calidad y consulta las reparaciones liberadas.')}
          />
        </div>
      }
      tabs={TABS.map((t) => ({ id: t.id, label: tx(t.label) }))}
      activeTab={active}
      onTab={(next) => {
        if (dirty && !window.confirm(tx('Tienes cambios sin guardar. ¿Salir sin guardarlos?'))) return;
        setDirty(false);
        navigate(`${BASE}/${next}`);
      }}
    >
      {active === 'archivo' ? <RepairArchive /> : active === 'informes' ? <RepairReportsReview onDirtyChange={setDirty} /> : (
        <RepairReviewPage embedded requestedId={searchParams.get('dano')} onSelect={() => setSearchParams({}, { replace: true })} />
      )}
    </DetailTemplate>
  );
};

export default RepairReportsPage;
