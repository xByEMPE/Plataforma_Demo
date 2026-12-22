import React, { useCallback, useEffect, useId, useState } from 'react';
import { FolderKanban } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getClientProjectsRepository } from '@/data/repositories/clientProjectsRepository';
import { getProjectsRepository } from '@/data/repositories/projectsRepository';
import PageHeader from '@/components/layout/PageHeader';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import { BackLink, ProgressSummary, Row } from './ProjectDetailParts';
import { shortDate } from './projectView';

const DASH = '—';

const range = (from, to) => (from || to ? `${shortDate(from) || DASH} → ${shortDate(to) || DASH}` : DASH);

/** Tarjeta con título que los lectores de pantalla anuncian como región. */
const Section = ({ title, children, className }) => {
  const id = useId();
  return (
    <BentoCard as="section" flat aria-labelledby={id} className={className ?? 'p-5'}>
      <h2 id={id} className="mb-3 text-xs font-bold uppercase tracking-wider text-ink-muted">
        {title}
      </h2>
      {children}
    </BentoCard>
  );
};

const Loading = () => (
  <span className="text-sm text-ink-muted">
    <span aria-hidden="true">…</span>
    <span className="sr-only">{tx('Cargando')}</span>
  </span>
);

const damageMeta = (d) =>
  [d.bladePosition ? tx('Pala: {{value}}', { value: d.bladePosition }) : null, d.damageType, d.locationCode].filter(Boolean).join(' · ');

/**
 * Detalle de un proyecto para el cliente: sin ciclo de vida, estado, pestañas ni equipo. Datos del proyecto, Avance,
 * Reparaciones (total y liberadas) e Informes aprobados por Calidad (daños liberados). Lee solo las vistas del cliente
 * y el conteo de avance (`project_repair_progress`).
 * @param {{ id: string }} props
 */
const ClientProjectDetail = ({ id }) => {
  useTranslation();
  const [state, setState] = useState({ status: 'loading', project: null, error: '' });
  // undefined = consultando
  const [progress, setProgress] = useState(undefined);
  const [damages, setDamages] = useState({ status: 'loading', rows: [] });

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    setProgress(undefined);
    setDamages({ status: 'loading', rows: [] });
    getClientProjectsRepository()
      .getProject(id)
      .then((project) => {
        if (cancelled) return;
        setState({ status: project ? 'ready' : 'missing', project, error: '' });
        if (!project) return;
        getProjectsRepository()
          .getProjectProgress([project.id])
          .then((p) => !cancelled && setProgress(p?.[project.id] ?? null))
          .catch((e) => {
            console.error('Avance del proyecto:', e);
            if (!cancelled) setProgress(null);
          });
        getClientProjectsRepository()
          .listReleasedDamages({ projectId: project.id })
          .then((rows) => !cancelled && setDamages({ status: 'ready', rows: rows ?? [] }))
          .catch((e) => {
            console.error('Informes aprobados:', e);
            if (!cancelled) setDamages({ status: 'error', rows: [] });
          });
      })
      .catch((e) => !cancelled && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
    return () => {
      cancelled = true;
    };
  }, [id]);
  useEffect(() => load(), [load]);

  const { status, project, error } = state;

  if (status === 'missing') {
    return (
      <div className="flex flex-col items-center gap-4 p-8">
        <EmptyState>{tx('No encontramos este proyecto.')}</EmptyState>
        <BackLink />
      </div>
    );
  }

  const total = progress?.total ?? 0;
  const released = damages.rows.length;

  return (
    <PageState status={status} error={error} onRetry={load} skeleton={<Skeleton lines={8} className="p-8" />}>
      {project ? (
        <div className="flex flex-col gap-5 p-4 sm:p-6 lg:p-8">
          <div className="flex flex-col gap-3">
            <OfflineBanner />
            <BackLink />
            <PageHeader overline={project.code} icon={<FolderKanban />} title={project.name} subtitle={`${project.clientName} · ${project.parkName}`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-5">
              <BentoCard flat className="p-5">
                <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Row k="Parque" v={project.parkName} />
                  <Row k="Ubicación" v={project.parkLocation} />
                  <Row k="Servicio" v={project.serviceName} />
                  <Row k="Fechas" v={range(project.startDate, project.endDate)} />
                  <Row k="Fechas reales" v={range(project.actualStartDate, project.actualEndDate)} />
                  <Row k="WTG asignados" v={project.wtg != null ? String(project.wtg) : null} />
                </dl>
              </BentoCard>
              <Section title={tx('Reparaciones')}>
                {progress === undefined || damages.status === 'loading' ? (
                  <Loading />
                ) : total === 0 && released === 0 ? (
                  <p className="text-sm text-ink-muted">{tx('Sin reparaciones registradas')}</p>
                ) : (
                  <p className="text-sm text-ink">{tx('{{total}} en total · {{released}} liberadas', { total: Math.max(total, released), released })}</p>
                )}
              </Section>
              <Section title={tx('Informes aprobados por Calidad')}>
                {damages.status === 'loading' ? (
                  <Loading />
                ) : damages.status === 'error' ? (
                  <p className="text-sm text-ink-muted">{tx('No se pudieron cargar los informes.')}</p>
                ) : released === 0 ? (
                  <p className="text-sm text-ink-muted">{tx('Aún no hay informes aprobados')}</p>
                ) : (
                  <ul className="flex flex-col">
                    {damages.rows.map((d) => (
                      <li key={d.id} className="flex items-baseline justify-between gap-3 border-b border-line-subtle py-2 last:border-0">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">{d.turbineName || DASH}</p>
                          {damageMeta(d) ? <p className="text-xs text-ink-muted">{damageMeta(d)}</p> : null}
                        </div>
                        <span className="shrink-0 text-xs text-ink-muted">{shortDate(d.releasedAt) || DASH}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>
            <aside className="min-w-0">
              <Section title={tx('Avance')} className="p-4">
                {progress === undefined ? <Loading /> : <ProgressSummary progress={progress} />}
              </Section>
            </aside>
          </div>
        </div>
      ) : null}
    </PageState>
  );
};

export default ClientProjectDetail;
