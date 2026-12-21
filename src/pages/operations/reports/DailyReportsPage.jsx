import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';
import { tx } from '@/i18n/tx';
import PageHeader from '@/components/layout/PageHeader';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import * as F from '@/data/fixtures/dailyReports.fixture';

// MOCKUP: lee de src/data/fixtures; al conectar la base se cambian los fixtures por consultas (mismas columnas).
const STATUS_LABEL = { OPEN: 'Abierto', CLOSED: 'Cerrado', INCOMPLETE: 'Incompleto' };
const ROLE_LABEL = { PRINCIPAL: 'Principal', AYUDANTE: 'Ayudante', INTEGRANTE: 'Integrante' };
const MILESTONE_LABEL = {
  LLEGADA_PARQUE: 'Llegada al parque', LLEGADA_SUBESTACION: 'Llegada a subestación', LLEGADA_TORRE: 'Llegada a torre',
  FIN_TRABAJO_WTG: 'Fin de trabajo en WTG', REGRESO_SUBESTACION: 'Regreso a subestación', SALIDA_PARQUE: 'Salida del parque',
  INICIO_STANDBY: 'Inicio de standby', FIN_STANDBY: 'Fin de standby', INICIO_COMIDA: 'Inicio de comida', FIN_COMIDA: 'Fin de comida',
};
const KIND_LABEL = { TRASLADO: 'Traslado', TRABAJO: 'Trabajo', STANDBY: 'Standby', COMIDA: 'Comida' };
const SIGNOFF_LABEL = { PENDIENTE: 'Pendiente', REVISADO: 'Revisado', COMPARTIDO: 'Compartido' };

const TH = 'whitespace-nowrap border-b border-line-subtle px-3 py-2 text-left text-xs font-bold uppercase tracking-wider text-ink-muted';
const TD = 'border-b border-line-subtle px-3 py-2 text-sm';

const hhmm = (iso) => (iso ? iso.slice(11, 16) : '—');
const hours = (min) => `${(min / 60).toFixed(1)} h`;

/** Lunes (YYYY-MM-DD) de la semana de una fecha. */
export const weekStart = (date) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

const Pill = ({ children }) => (
  <span className="inline-block rounded-full border border-line-subtle px-2 py-0.5 text-xs font-semibold">{children}</span>
);

const Field = ({ id, label, children }) => (
  <div className="flex min-w-[9rem] flex-1 flex-col gap-1">
    <label htmlFor={id} className="text-xs font-bold text-ink-muted">{label}</label>
    {children}
  </div>
);

const SELECT = 'h-10 rounded-md border border-line-subtle bg-transparent px-2 text-sm';

const ReportDetail = ({ report, data, onClose }) => {
  const crew = data.crew.filter((c) => c.report_id === report.id);
  const milestones = data.milestones.filter((m) => m.report_id === report.id).sort((a, b) => a.seq - b.seq);
  const segments = data.segments.filter((s) => s.report_id === report.id).sort((a, b) => a.seq - b.seq);
  const totals = data.totals.find((t) => t.report_id === report.id);
  const photos = data.photos.filter((p) => p.report_id === report.id && p.is_active);
  const signature = data.signatures.find((s) => s.report_id === report.id);
  return (
    <section aria-labelledby="detalle-reporte" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="detalle-reporte" className="text-lg font-bold">
          {tx('Reporte del {{fecha}}', { fecha: report.report_date })} · {report.team_name}
        </h2>
        <Button type="button" variant="outline" onClick={onClose}>{tx('Volver a la lista')}</Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <BentoCard flat>
            <h3 className="mb-2 font-bold">{tx('Cuadrilla del día')}</h3>
            <ul className="space-y-1 text-sm">
              {crew.map((c) => (
                <li key={c.collaborator_id}>
                  {c.name_snapshot} · {c.position_snapshot} · <Pill>{tx(ROLE_LABEL[c.day_role])}</Pill>
                  {c.is_leader && <> <Pill>{tx('Líder')}</Pill></>}
                </li>
              ))}
            </ul>
          </BentoCard>
          <BentoCard flat>
            <h3 className="mb-2 font-bold">{tx('Hitos del día')}</h3>
            {milestones.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin hitos registrados')}</p> : (
              <ol className="space-y-1 border-l border-line-subtle pl-4 text-sm">
                {milestones.map((m) => (
                  <li key={m.id}>
                    <span className="tabular-nums">{hhmm(m.occurred_at)}</span> · {tx(MILESTONE_LABEL[m.milestone])}
                    {m.standby_reason && ` (${m.standby_reason})`}
                  </li>
                ))}
              </ol>
            )}
          </BentoCard>
          <BentoCard flat>
            <h3 className="mb-2 font-bold">{tx('Tramos')}</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <caption className="sr-only">{tx('Tramos')}</caption>
                <thead><tr>
                  {['Tipo', 'Actividad', 'Inicio', 'Fin', 'Minutos', 'Bolsa'].map((h) => <th key={h} scope="col" className={TH}>{tx(h)}</th>)}
                </tr></thead>
                <tbody>
                  {segments.map((s) => (
                    <tr key={s.seq}>
                      <td className={TD}>{tx(KIND_LABEL[s.kind])}</td>
                      <td className={TD}>{s.activity_label ?? s.standby_reason ?? '—'}</td>
                      <td className={TD}>{hhmm(s.started_at)}</td>
                      <td className={TD}>{hhmm(s.ended_at)}</td>
                      <td className={`${TD} text-right tabular-nums`}>{s.minutes}</td>
                      <td className={TD}>{s.bucket}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </BentoCard>
        </div>
        <div className="space-y-4">
          <BentoCard flat>
            <h3 className="mb-2 font-bold">{tx('Totales de horas')}</h3>
            {totals ? (
              <dl className="grid grid-cols-2 gap-1 text-sm">
                <dt>{tx('Traslado')}</dt><dd className="text-right">{hours(totals.travel_minutes)}</dd>
                <dt>{tx('Trabajo')}</dt><dd className="text-right">{hours(totals.work_minutes)}</dd>
                <dt>{tx('Standby')}</dt><dd className="text-right">{hours(totals.standby_minutes)}</dd>
                <dt>{tx('Horas extras')}</dt><dd className="text-right">{hours(totals.overtime_minutes)}</dd>
                <dt className="font-bold">{tx('Total')}</dt><dd className="text-right font-bold">{hours(totals.total_minutes)}</dd>
              </dl>
            ) : <p className="text-sm text-ink-muted">{tx('Totales pendientes: el reporte sigue abierto')}</p>}
          </BentoCard>
          <BentoCard flat>
            <h3 className="mb-2 font-bold">{tx('Fotos')}</h3>
            {photos.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin fotos')}</p> : (
              <ul className="space-y-1 text-sm">{photos.map((p) => <li key={p.id}>{p.watermark_text}</li>)}</ul>
            )}
          </BentoCard>
          <BentoCard flat>
            <h3 className="mb-2 font-bold">{tx('Firma')}</h3>
            {signature ? (
              <p className="text-sm">
                {signature.signer_name} · {signature.signer_role} · {hhmm(signature.signed_at)}
                {signature.unsynced_items_count > 0 && (
                  <span className="block text-status-alert">{tx('Firmado con {{n}} elementos sin sincronizar', { n: signature.unsynced_items_count })}</span>
                )}
              </p>
            ) : <p className="text-sm text-ink-muted">{tx('Sin firma')}</p>}
          </BentoCard>
        </div>
      </div>
    </section>
  );
};

const WeeklyView = ({ reports, data }) => {
  const groups = useMemo(() => {
    const map = new Map();
    reports.forEach((r) => {
      const key = `${r.team_id}|${weekStart(r.report_date)}`;
      if (!map.has(key)) map.set(key, { team_id: r.team_id, team_name: r.team_name, week_start: weekStart(r.report_date), days: [] });
      map.get(key).days.push(r);
    });
    return [...map.values()];
  }, [reports]);
  return (
    <div className="space-y-4">
      {groups.map((g) => {
        const total = g.days.reduce((acc, r) => acc + (data.totals.find((t) => t.report_id === r.id)?.total_minutes ?? 0), 0);
        const signoff = data.signoffs.find((s) => s.team_id === g.team_id && s.week_start === g.week_start)?.status ?? 'PENDIENTE';
        return (
          <BentoCard flat key={`${g.team_id}-${g.week_start}`}>
            <article aria-label={`${g.team_name} ${g.week_start}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold">{g.team_name} · {tx('Semana del {{fecha}}', { fecha: g.week_start })}</h3>
                <Pill>{tx(SIGNOFF_LABEL[signoff])}</Pill>
              </div>
              <p className="mt-1 text-sm">{tx('{{n}} días reportados', { n: g.days.length })} · {tx('Total')}: {hours(total)}</p>
              <Button type="button" variant="outline" className="mt-2" disabled title={tx('Disponible al conectar la base de datos')}>
                {tx('Marcar como revisado')}
              </Button>
            </article>
          </BentoCard>
        );
      })}
    </div>
  );
};

/**
 * Operaciones › Reportes diarios y semanales (MOCKUP con datos de muestra).
 * `state` permite ver los estados de carga/error/vacío mientras no hay consulta real.
 */
const DailyReportsPage = ({ state = 'ready', reports = F.DAILY_REPORTS }) => {
  useTranslation();
  const data = {
    crew: F.DAILY_REPORT_CREW, milestones: F.DAILY_REPORT_MILESTONES, segments: F.DAILY_REPORT_SEGMENTS,
    totals: F.DAILY_REPORT_TIME_TOTALS, photos: F.REPORT_PHOTOS, signatures: F.REPORT_SIGNATURES, signoffs: F.WEEKLY_REPORT_SIGNOFFS,
  };
  const [filters, setFilters] = useState({ project: '', team: '', from: '', to: '', status: '' });
  const [view, setView] = useState('daily');
  const [openId, setOpenId] = useState(null);

  const projects = [...new Map(reports.map((r) => [r.project_id, r.project_name])).entries()];
  const teams = [...new Map(reports.map((r) => [r.team_id, r.team_name])).entries()];
  const filtered = reports.filter((r) =>
    (!filters.project || r.project_id === filters.project)
    && (!filters.team || r.team_id === filters.team)
    && (!filters.status || r.status === filters.status)
    && (!filters.from || r.report_date >= filters.from)
    && (!filters.to || r.report_date <= filters.to));
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const open = reports.find((r) => r.id === openId);

  let body;
  if (state === 'loading') body = <p role="status" className="py-12 text-center text-sm text-ink-muted">{tx('Cargando...')}</p>;
  else if (state === 'error') body = <p role="alert" className="py-12 text-center text-sm">{tx('No se pudieron cargar los reportes')}</p>;
  else if (open) body = <ReportDetail report={open} data={data} onClose={() => setOpenId(null)} />;
  else if (filtered.length === 0) body = <EmptyState icon={FileText}>{tx('Sin reportes con estos filtros')}</EmptyState>;
  else if (view === 'weekly') body = <WeeklyView reports={filtered} data={data} />;
  else body = (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <caption className="sr-only">{tx('Reportes diarios')}</caption>
        <thead><tr>
          {['Fecha', 'Proyecto', 'Equipo', 'Técnicos', 'Estado', 'Horas'].map((h) => <th key={h} scope="col" className={TH}>{tx(h)}</th>)}
        </tr></thead>
        <tbody>
          {filtered.map((r) => {
            const t = data.totals.find((x) => x.report_id === r.id);
            return (
              <tr key={r.id}>
                <td className={TD}>
                  <button type="button" className="font-semibold underline" onClick={() => setOpenId(r.id)}
                    aria-label={tx('Abrir reporte del {{fecha}} de {{equipo}}', { fecha: r.report_date, equipo: r.team_name })}>
                    {r.report_date}
                  </button>
                </td>
                <td className={TD}>{r.project_name}</td>
                <td className={TD}>{r.team_name}</td>
                <td className={`${TD} tabular-nums`}>{r.technician_count}</td>
                <td className={TD}><Pill>{tx(STATUS_LABEL[r.status])}</Pill></td>
                <td className={`${TD} tabular-nums`}>{t ? hours(t.total_minutes) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 text-ink sm:p-8">
      <OfflineBanner />
      <PageHeader
        icon={<FileText size={24} />}
        overline={tx('Operaciones')}
        title={tx('Reportes diarios y semanales')}
        description={tx('Datos de muestra: la pantalla se conectará a la base cuando terminen las pruebas de la app.')}
      />
      {!open && (
        <BentoCard flat>
          <div className="flex flex-wrap items-end gap-3">
            <Field id="rep-proyecto" label={tx('Proyecto')}>
              <select id="rep-proyecto" className={SELECT} value={filters.project} onChange={set('project')}>
                <option value="">{tx('Todos')}</option>
                {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </Field>
            <Field id="rep-equipo" label={tx('Equipo')}>
              <select id="rep-equipo" className={SELECT} value={filters.team} onChange={set('team')}>
                <option value="">{tx('Todos')}</option>
                {teams.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </Field>
            <Field id="rep-desde" label={tx('Desde')}><Input id="rep-desde" type="date" value={filters.from} onChange={set('from')} /></Field>
            <Field id="rep-hasta" label={tx('Hasta')}><Input id="rep-hasta" type="date" value={filters.to} onChange={set('to')} /></Field>
            <Field id="rep-estado" label={tx('Estado')}>
              <select id="rep-estado" className={SELECT} value={filters.status} onChange={set('status')}>
                <option value="">{tx('Todos')}</option>
                {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{tx(v)}</option>)}
              </select>
            </Field>
          </div>
          <div role="group" aria-label={tx('Vista')} className="mt-3 flex gap-2">
            <Button type="button" variant={view === 'daily' ? 'default' : 'outline'} aria-pressed={view === 'daily'} onClick={() => setView('daily')}>{tx('Diarios')}</Button>
            <Button type="button" variant={view === 'weekly' ? 'default' : 'outline'} aria-pressed={view === 'weekly'} onClick={() => setView('weekly')}>{tx('Semanal')}</Button>
          </div>
        </BentoCard>
      )}
      <BentoCard flat>{body}</BentoCard>
    </div>
  );
};

export default DailyReportsPage;
