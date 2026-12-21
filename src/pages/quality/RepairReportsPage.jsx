import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClipboardCheck } from 'lucide-react';
import { tx } from '@/i18n/tx';
import DetailTemplate from '@/components/templates/DetailTemplate';
import TreeBrowserTemplate from '@/components/templates/TreeBrowserTemplate';
import PageHeader from '@/components/layout/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import RepairReviewPage from '@/pages/operations/review/RepairReviewPage';

const BASE = '/calidad/reportes';
const TABS = Object.freeze([
  { id: 'por-revisar', label: 'Por revisar' },
  { id: 'archivo', label: 'Archivo' },
]);

/** Archivo de informes aprobados: árbol Cliente → Año → Mes → aerogenerador (MOCKUP: aún sin informes aprobados). */
const ArchiveTab = () => (
  <TreeBrowserTemplate tree={<p className="rounded-md border border-line-subtle p-3 text-sm text-ink-muted">{tx('Cliente → Año → Mes → aerogenerador')}</p>}>
    <EmptyState icon={ClipboardCheck}>{tx('Aún no hay informes aprobados')}</EmptyState>
  </TreeBrowserTemplate>
);

/**
 * Calidad › Reportes de reparación: junta la cola de revisión («Por revisar») y el archivo de informes aprobados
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
            description={tx('Revisa los procesos enviados a Calidad y consulta los informes aprobados.')}
          />
        </div>
      }
      tabs={TABS.map((t) => ({ id: t.id, label: tx(t.label) }))}
      activeTab={active}
      onTab={(next) => navigate(`${BASE}/${next}`)}
    >
      {active === 'archivo' ? <ArchiveTab /> : <RepairReviewPage embedded />}
    </DetailTemplate>
  );
};

export default RepairReportsPage;
