import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';
import { tx } from '@/i18n/tx';
import { hoursMinutes } from '@/lib/workHours';
import PageHeader from '@/components/layout/PageHeader';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getDailyReportsRepository } from '@/data/repositories/dailyReportsRepository';
import ReportDetail from './ReportDetail';
import WeeklyView from './WeeklyView';
import { DASH, STATUS_LABEL, labelOf } from './reportLabels';
import { Pill, ScrollTable, TD, TH } from './reportParts';
import { useLatestQuery } from './useLatestQuery';
import { defaultRange, fullWeeks, isValidRange } from './weeklyReports';

const Field = ({ id, label, children }) => (
  <div className="flex min-w-[9rem] flex-1 flex-col gap-1">
    <label htmlFor={id} className="text-xs font-bold text-ink-muted">{label}</label>
    {children}
  </div>
);

const SELECT = 'h-10 w-full min-w-0 rounded-md border border-line-subtle bg-transparent px-2 text-sm';

const projectLabel = (r) => [r.projectCode, r.projectName].filter(Boolean).join(' · ') || DASH;
const optionsOf = (reports, id, label) =>
  [...new Map(reports.map((r) => [r[id], label(r)])).entries()].sort((a, b) => a[1].localeCompare(b[1]));

const DailyTable = ({ reports, onOpen }) => (
  <ScrollTable label={tx('Reportes diarios')}>
    <thead><tr>
      <th scope="col" className={TH}>{tx('Fecha')}</th>
      <th scope="col" className={TH}>{tx('Proyecto')}</th>
      <th scope="col" className={TH}>{tx('Equipo')}</th>
      <th scope="col" className={TH}>{tx('Técnicos')}</th>
      <th scope="col" className={TH}>{tx('Estado')}</th>
      <th scope="col" className={`${TH} text-right`}>{tx('Horas')}</th>
      <th scope="col" className={`${TH} text-right`}>{tx('Extras')}</th>
    </tr></thead>
    <tbody>
      {reports.map((r) => (
        <tr key={r.id}>
          <td className={`${TD} whitespace-nowrap`}>
            <button type="button" data-report-id={r.id} className="font-semibold underline" onClick={() => onOpen(r.id)}
              aria-label={tx('Abrir reporte del {{fecha}} de {{equipo}}', { fecha: r.date, equipo: r.teamName ?? DASH })}>
              {r.date}
            </button>
          </td>
          <td className={TD}>{projectLabel(r)}</td>
          <td className={TD}>{r.teamName ?? DASH}</td>
          <td className={`${TD} tabular-nums`}>{r.technicianCount}</td>
          <td className={TD}><Pill>{labelOf(STATUS_LABEL, r.status)}</Pill></td>
          <td className={`${TD} text-right tabular-nums`}>{hoursMinutes(r.totals?.total)}</td>
          <td className={`${TD} text-right tabular-nums`}>{hoursMinutes(r.totals?.overtime)}</td>
        </tr>
      ))}
    </tbody>
  </ScrollTable>
);

/** Operaciones › Reportes diarios y semanales: lo que envía la app de campo (solo lectura; RLS decide qué proyectos se ven). */
const DailyReportsPage = () => {
  useTranslation();
  const [filters, setFilters] = useState(() => ({ project: '', team: '', status: '', ...defaultRange() }));
  const [view, setView] = useState('daily');
  const [opened, setOpened] = useState(null); // renglón del reporte abierto
  const weekly = view === 'weekly';

  // El semanal pide semanas completas aunque el rango corte una: si no, sus totales saldrían incompletos.
  const valid = isValidRange(filters);
  const range = valid && weekly ? fullWeeks(filters) : { from: filters.from, to: filters.to };
  const query = useLatestQuery(valid ? `${range.from}|${range.to}` : null, () => getDailyReportsRepository().listDailyReports(range));

  // Las opciones salen de lo cargado; un proyecto o equipo que no está en el rango nuevo deja de filtrar (y se ve «Todos»).
  const known = (query.data ?? query.previous)?.reports ?? [];
  const projects = optionsOf(known, 'projectId', projectLabel);
  const teams = optionsOf(known, 'teamId', (r) => r.teamName ?? DASH);
  const project = projects.some(([id]) => id === filters.project) ? filters.project : '';
  const team = teams.some(([id]) => id === filters.team) ? filters.team : '';
  const reports = (query.data?.reports ?? []).filter((r) =>
    (!project || r.projectId === project)
    && (!team || r.teamId === team)
    && (weekly || !filters.status || r.status === filters.status)); // en el semanal, filtrar por estado dejaría semanas incompletas

  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const open = (id) => setOpened(reports.find((r) => r.id === id) ?? null);

  // Al volver del detalle, el foco regresa al reporte que estaba abierto.
  const content = useRef(null);
  const lastOpened = useRef(null);
  useEffect(() => {
    if (opened) lastOpened.current = opened.id;
    else if (lastOpened.current) {
      content.current?.querySelector(`[data-report-id="${lastOpened.current}"]`)?.focus();
      lastOpened.current = null;
    }
  }, [opened]);

  let body;
  if (opened) body = <ReportDetail key={opened.id} summary={opened} onClose={() => setOpened(null)} />;
  else if (!valid) body = <EmptyState icon={FileText}>{tx('Elige un rango válido: «Desde» no puede ser posterior a «Hasta».')}</EmptyState>;
  else {
    body = (
      <PageState
        status={query.status === 'ready' && reports.length === 0 ? 'empty' : query.status}
        skeleton={<Skeleton lines={6} />}
        error={tx('No se pudieron cargar los reportes')}
        onRetry={query.retry}
        empty={<EmptyState icon={FileText}>{tx('Sin reportes con estos filtros')}</EmptyState>}
      >
        {weekly ? <WeeklyView reports={reports} weeks={query.data?.weeks ?? []} onOpen={open} /> : <DailyTable reports={reports} onOpen={open} />}
      </PageState>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 text-ink sm:p-8">
      <OfflineBanner />
      <PageHeader
        icon={<FileText size={24} />}
        overline={tx('Operaciones')}
        title={tx('Reportes diarios y semanales')}
        description={tx('Lo que envía la app de campo: horas, hitos, fotos y firmas de cada equipo.')}
      />
      {!opened && (
        <BentoCard flat className="p-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field id="rep-proyecto" label={tx('Proyecto')}>
              <select id="rep-proyecto" className={SELECT} value={project} onChange={set('project')}>
                <option value="">{tx('Todos')}</option>
                {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </Field>
            <Field id="rep-equipo" label={tx('Equipo')}>
              <select id="rep-equipo" className={SELECT} value={team} onChange={set('team')}>
                <option value="">{tx('Todos')}</option>
                {teams.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </Field>
            <Field id="rep-desde" label={tx('Desde')}><Input id="rep-desde" type="date" value={filters.from} onChange={set('from')} /></Field>
            <Field id="rep-hasta" label={tx('Hasta')}><Input id="rep-hasta" type="date" value={filters.to} onChange={set('to')} /></Field>
            {!weekly && (
              <Field id="rep-estado" label={tx('Estado')}>
                <select id="rep-estado" className={SELECT} value={filters.status} onChange={set('status')}>
                  <option value="">{tx('Todos')}</option>
                  {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{tx(v)}</option>)}
                </select>
              </Field>
            )}
          </div>
          <div role="group" aria-label={tx('Vista')} className="mt-3 flex gap-2">
            <Button type="button" variant={weekly ? 'outline' : 'default'} aria-pressed={!weekly} onClick={() => setView('daily')}>{tx('Diarios')}</Button>
            <Button type="button" variant={weekly ? 'default' : 'outline'} aria-pressed={weekly} onClick={() => setView('weekly')}>{tx('Semanal')}</Button>
          </div>
        </BentoCard>
      )}
      <BentoCard flat className="p-4"><div ref={content}>{body}</div></BentoCard>
    </div>
  );
};

export default DailyReportsPage;
