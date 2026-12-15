import React from 'react';
import { useTranslation } from 'react-i18next';
import { FolderKanban } from 'lucide-react';
import { tx } from '@/i18n/tx';
import PageHeader from '@/components/layout/PageHeader';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import Reveal from '@/components/ui/Reveal';

/**
 * Centro de Operaciones › Proyectos: mantenimiento, reparación de palas y demás servicios que se trabajan con la app
 * de campo. Por ahora solo es la estructura visual: no lee datos (ver docs/superpowers/specs/2026-12-09-operaciones-proyectos-design.md).
 * El acceso lo decide la ruta (RegistryGuard con el permiso `proyectos`).
 */
const OperationsProjectsPage = () => {
  useTranslation(); // re-renderiza al cambiar de idioma (tx lee el idioma activo)

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 text-ink sm:p-8">
      <Reveal>
        <PageHeader
          icon={<FolderKanban size={24} />}
          overline={tx('Centro de Operaciones')}
          title={tx('Proyectos')}
          description={tx('Mantenimiento, reparación de palas y demás servicios en campo.')}
        />
      </Reveal>
      <Reveal>
        <BentoCard flat>
          <EmptyState icon={FolderKanban}>{tx('Aún no hay proyectos para mostrar.')}</EmptyState>
        </BentoCard>
      </Reveal>
    </div>
  );
};

export default OperationsProjectsPage;
