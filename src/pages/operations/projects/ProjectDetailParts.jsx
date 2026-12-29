import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import BentoCard from '@/components/ui/BentoCard';
import ProgressBar from '@/components/ui/ProgressBar';
import InDevelopment from '@/components/feedback/InDevelopment';
import { BTN_INFO, FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { shortDate } from './projectView';
import { hasProgress } from './ProgressCell';

const DASH = '—';

/** Enlace «Volver a Proyectos» del detalle (personal y cliente). */
export const BackLink = () => (
  <Link to="/operaciones/proyectos" className={cn('inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink', FOCUS_RING)}>
    <ArrowLeft size={14} aria-hidden="true" />
    {tx('Volver a Proyectos')}
  </Link>
);

/** Avance del proyecto (reparaciones concluidas): el mismo texto que la lista cuando no hay datos. */
export const ProgressSummary = ({ progress }) =>
  hasProgress(progress) ? (
    <>
      <p className="mb-2 text-sm text-ink">
        {tx('{{done}} de {{total}} reparaciones', { done: progress.done, total: progress.total })} · {progress.pct}%
      </p>
      <ProgressBar value={progress.pct} status="progress" label={tx('Avance')} />
    </>
  ) : (
    <p className="text-sm text-ink-muted">{tx('Sin avance registrado')}</p>
  );

export const Row = ({ k, v }) => (
  <div>
    <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{tx(k)}</dt>
    <dd className="text-sm text-ink">{v || DASH}</dd>
  </div>
);

/** Pestaña Información con los datos reales del proyecto. */
export const ProjectInfoTab = ({ project }) => {
  useTranslation();
  const dates = project.startDate || project.endDate ? `${shortDate(project.startDate) || DASH} → ${shortDate(project.endDate) || DASH}` : DASH;
  return (
    <BentoCard flat className="p-5">
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <Row k="Cliente" v={project.clientName} />
        <Row k="Parque" v={project.parkName} />
        <Row k="Ubicación" v={project.parkLocation} />
        <Row k="Modelo" v={project.model} />
        <Row k="Encargado" v={null} />
        <Row k="Servicio" v={project.serviceName} />
        <Row k="Línea" v={tx(project.line)} />
        <Row k="Fechas" v={dates} />
        <Row k="WTG asignados" v={project.wtg != null ? String(project.wtg) : null} />
      </dl>
    </BentoCard>
  );
};

// Pestañas que aún no tienen datos: qué mostrarán.
const PENDING = Object.freeze({
  diarios: ['Reportes diarios', 'Lista por fecha y el reporte con horas por concepto y técnico, fotos y comentarios para el PDF.'],
  semanal: ['Reporte semanal', 'Horas por concepto y día, total por técnico y estado Pendiente, Revisado o Compartido.'],
  docs: ['Documentación', 'Checklist por requisito con evidencia y confirmación de entrega al cliente.'],
  plan: ['Planeación', 'Barras por actividad y aerogenerador, planeado contra real.'],
});

/** Contenido de las pestañas que no son Información: «En desarrollo», o el enlace a Inspecciones. */
export const ProjectPendingTab = ({ tab }) => {
  useTranslation();
  if (tab === 'insp') {
    return (
      <BentoCard flat className="flex flex-col items-start gap-3 p-5">
        <p className="text-sm text-ink-muted">{tx('Las inspecciones de palas de este proyecto se gestionan en el módulo de inspecciones.')}</p>
        <Link to="/projects" className={BTN_INFO}>
          {tx('Abrir inspecciones de palas')}
        </Link>
      </BentoCard>
    );
  }
  const [title, description] = PENDING[tab] ?? PENDING.diarios;
  return <InDevelopment title={tx(title)} description={tx(description)} />;
};

const Person = ({ role, person }) => (
  <div className="flex items-center justify-between gap-3 border-b border-line-subtle py-2 text-sm last:border-0">
    <span className="text-ink-muted">{tx(role)}</span>
    <span className="text-right font-medium text-ink">{person ? person.name : tx('Sin asignar')}</span>
  </div>
);

/** Técnicos agrupados por equipo (orden `sortOrder`); los que no tienen equipo (legado) van al final en «Sin equipo». */
const groupByTeam = (technicians) => {
  const groups = new Map();
  for (const t of technicians ?? []) {
    const key = t.team?.id ?? '__none';
    if (!groups.has(key)) groups.set(key, { key, name: t.team?.name ?? tx('Sin equipo'), order: t.team ? t.team.sortOrder ?? 0 : Infinity, people: [] });
    groups.get(key).people.push(t);
  }
  return [...groups.values()].sort((a, b) => (a.order === b.order ? 0 : a.order < b.order ? -1 : 1));
};

/**
 * Panel lateral: avance (real solo para reparaciones) y equipo. `showTeam=false` (vista del cliente) quita la tarjeta
 * Equipo: ni supervisor, planner, coordinador ni técnicos.
 */
export const ProjectAside = ({ project, progress, showTeam = true }) => {
  useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <BentoCard flat className="p-4">
        <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">{tx('Avance')}</h2>
        {/* Sin datos (también mantenimiento, que aún no mide avance): el mismo texto que la lista */}
        <ProgressSummary progress={progress} />
      </BentoCard>
      {showTeam ? (
        <BentoCard flat className="p-4">
          <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-muted">{tx('Equipo')}</h2>
          <Person role="Supervisor" person={project.team.supervisor} />
          <Person role="Planner" person={project.team.planner} />
          <Person role="Coordinador" person={project.team.coordinator} />
          <div className="pt-3">
            <p className="mb-2 text-sm text-ink-muted">{tx('Técnicos')}</p>
            <div className="flex flex-col gap-3">
              {groupByTeam(project.technicians).map((g) => (
                <section key={g.key} aria-label={g.name}>
                  <h3 className="flex items-baseline justify-between gap-2 text-sm font-semibold text-ink">
                    <span>{g.name}</span>
                    <span className="text-xs font-normal text-ink-muted">{g.people.length === 1 ? tx('1 técnico') : tx('{{n}} técnicos', { n: g.people.length })}</span>
                  </h3>
                  <ul className="mt-1 flex flex-col gap-0.5 text-sm text-ink">
                    {g.people.map((t) => (
                      <li key={t.id}>{t.name}</li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </BentoCard>
      ) : null}
    </div>
  );
};
