import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { PENDING_LABEL, shortDay } from './dailyReportLabels';

const KIND_ORDER = ['FALTA', 'ABIERTO', 'INCOMPLETO'];
const DASH = '—';

/**
 * Tarjeta de un proyecto con reportes diarios pendientes: por equipo, una línea por tipo («Falta: lun 28, mar 29»).
 * Toda la tarjeta es un enlace a los reportes del proyecto; el tipo se dice con texto, no solo con color.
 * @param {{ project: { projectId: string, code: string, name: string, parkName?: string, teams: Array<{ teamId: string, teamName: string, days: Array<{ date: string, kind: string }> }> } }} props
 */
const PendingProjectCard = ({ project }) => {
  useTranslation();
  const { projectId, code, name, parkName, teams } = project;
  return (
    <section aria-label={`${code} · ${name}`}>
      <Link
        to={`/operaciones/proyectos/${projectId}/diarios`}
        className={cn('flex min-h-11 flex-col gap-2 rounded-lg border border-line-subtle bg-surface p-3 hover:border-info', FOCUS_RING)}
      >
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-semibold text-ink">{name}</span>
          <span className="font-mono text-xs text-ink-muted">{parkName && parkName !== DASH ? `${code} · ${parkName}` : code}</span>
        </span>
        {teams.map((team) => (
          <span key={team.teamId} className="flex flex-col gap-0.5 text-sm">
            <span className="font-medium text-ink">{team.teamName}</span>
            {KIND_ORDER.map((kind) => {
              const days = team.days.filter((d) => d.kind === kind);
              return days.length === 0 ? null : (
                <span key={kind} className="text-ink-muted">
                  {`${tx(PENDING_LABEL[kind])}: ${days.map((d) => shortDay(d.date)).join(', ')}`}
                </span>
              );
            })}
          </span>
        ))}
        <span className="text-sm font-medium text-info">{tx('Ver reportes')}</span>
      </Link>
    </section>
  );
};

export default PendingProjectCard;
