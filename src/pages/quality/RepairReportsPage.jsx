import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck } from 'lucide-react';
import { tx } from '@/i18n/tx';
import DetailTemplate from '@/components/templates/DetailTemplate';
import PageHeader from '@/components/layout/PageHeader';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import RepairReviewPage from '@/pages/operations/review/RepairReviewPage';
import RepairArchive from './RepairArchive';

const BASE = '/calidad/reportes';
const TABS = Object.freeze([
  { id: 'por-revisar', label: 'Por revisar' },
  { id: 'archivo', label: 'Archivo' },
]);

/**
 * Calidad › Reportes de reparación: junta la cola de revisión («Por revisar») y el archivo de reparaciones liberadas
 * («Archivo») en una sola pantalla. La pestaña va en la URL: /calidad/reportes/:tab; una desconocida cae en «Por revisar».
 */
const RepairReportsPage = () => {
  useTranslation();
  const { tab } = useParams();
  const navigate = useNavigate();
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
      onTab={(next) => navigate(`${BASE}/${next}`)}
    >
      {active === 'archivo' ? <RepairArchive /> : <RepairReviewPage embedded />}
    </DetailTemplate>
  );
};

export default RepairReportsPage;
