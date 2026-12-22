import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';

/** Panel de los roles sin panel propio (p. ej. dirección): nada pendiente, sin mapa ni datos de proyectos. */
const NeutralPanel = () => {
  useTranslation();
  return (
    <BentoCard flat className="p-4">
      <EmptyState>{tx('Sin pendientes para tu rol')}</EmptyState>
    </BentoCard>
  );
};

export default NeutralPanel;
