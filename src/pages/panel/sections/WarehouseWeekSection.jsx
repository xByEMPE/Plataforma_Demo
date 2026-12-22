import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx, dateLocale } from '@/i18n/tx';
import { getWarehouseRepository } from '@/data/repositories/warehouseRepository';
import { Download } from 'lucide-react';
import { isoWeekStart, shiftWeek, isoWeekLabel } from '@/lib/isoWeek';
import { BTN_BRAND_OUTLINE, INPUT } from '@/lib/classes';
import BentoCard from '@/components/ui/BentoCard';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { WAREHOUSE_CHANGED } from './warehouseEvents';

const NAV_BTN =
  'rounded border border-line-subtle px-2 py-1 text-sm text-ink hover:bg-surface-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand';

const num = (n) => Number(n ?? 0).toLocaleString(dateLocale(), { maximumFractionDigits: 2 });
const pad = (n) => String(n).padStart(2, '0');
/** Domingo 'YYYY-MM-DD' de la semana que empieza el lunes `weekStart` (hora local, a mediodía). */
const weekEnd = (weekStart) => {
  const [y, m, d] = weekStart.split('-').map(Number);
  const sunday = new Date(y, m - 1, d + 6, 12);
  return `${sunday.getFullYear()}-${pad(sunday.getMonth() + 1)}-${pad(sunday.getDate())}`;
};

// «Hasta» ofrece la semana de «Desde» y las siguientes (medio año).
const UNTIL_WEEKS = 26;
/** `until` dentro de [start, start + UNTIL_WEEKS semanas]; sin valor, la misma semana. */
const clampUntil = (until, start) => {
  const last = shiftWeek(start, UNTIL_WEEKS);
  if (!until || until < start) return start;
  return until > last ? last : until;
};

/**
 * Almacén: control semanal de material por proyecto activo (asignado en la semana y consumido por equipo), con los
 * avisos de consumo mayor al saldo de la semana arriba, un selector de semana (la actual por defecto) y la descarga del
 * consumo de campo en Excel (formato CONSUMO_REPARACION) desde la semana seleccionada hasta «Hasta», de todos los proyectos
 * o de uno.
 */
const WarehouseWeekSection = () => {
  useTranslation();
  const [weekStart, setWeekStart] = useState(() => isoWeekStart(new Date()));
  const [untilWeek, setUntilWeek] = useState(null);
  const [projectId, setProjectId] = useState('');
  const [projectOptions, setProjectOptions] = useState([]);
  const [state, setState] = useState({ status: 'loading', projects: [], overuse: [], error: '' });
  const [download, setDownload] = useState({ busy: false, failed: false, error: '' });
  const until = clampUntil(untilWeek, weekStart);
  // Candado síncrono: un doble clic no alcanza a ver el `busy` del primer clic.
  const downloading = useRef(false);
  const alive = useRef(true);
  const requestId = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(() => {
    const id = ++requestId.current;
    const current = () => alive.current && id === requestId.current;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const repo = getWarehouseRepository();
    Promise.all([repo.listWeek(weekStart), repo.listOveruse(weekStart)])
      .then(([projects, overuse]) => current() && setState({ status: 'ready', projects, overuse, error: '' }))
      .catch((e) => current() && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, [weekStart]);
  useEffect(() => load(), [load]);
  // Una asignación guardada en otra sección del panel cambia lo asignado en la semana: se recarga.
  useEffect(() => {
    window.addEventListener(WAREHOUSE_CHANGED, load);
    return () => window.removeEventListener(WAREHOUSE_CHANGED, load);
  }, [load]);

  // Proyectos para el filtro del Excel; si no se pueden leer, queda «Todos los proyectos».
  useEffect(() => {
    getWarehouseRepository()
      .listProjects()
      .then((list) => alive.current && setProjectOptions(list))
      .catch(() => {});
  }, []);

  const changeWeek = (delta) => {
    const next = shiftWeek(weekStart, delta);
    setWeekStart(next);
    // «Hasta» nunca queda antes de «Desde» (ni más allá de lo que ofrece la lista).
    setUntilWeek((u) => (u === null ? u : clampUntil(u, next)));
    // El error de una descarga anterior era de otra semana.
    setDownload((d) => (d.failed ? { ...d, failed: false, error: '' } : d));
  };

  const downloadExcel = async () => {
    if (downloading.current) return;
    downloading.current = true;
    setDownload({ busy: true, failed: false, error: '' });
    try {
      // Carga diferida: la librería de Excel solo se baja al descargar.
      const { exportConsumptionExcel } = await import('@/lib/materialConsumption');
      await exportConsumptionExcel({ from: weekStart, to: weekEnd(until), projectId: projectId || undefined });
      if (alive.current) setDownload({ busy: false, failed: false, error: '' });
    } catch (e) {
      if (alive.current) setDownload({ busy: false, failed: true, error: e?.message || '' });
    } finally {
      downloading.current = false;
    }
  };

  const { status, projects, overuse, error } = state;
  const view = status === 'loading' && projects.length === 0 ? 'loading' : status === 'error' ? 'error' : projects.length === 0 ? 'empty' : 'ready';

  return (
    <BentoCard flat className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">{tx('Control semanal de material')}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={NAV_BTN} aria-label={tx('Semana anterior')} onClick={() => changeWeek(-1)}>
            ‹
          </button>
          <span className="text-sm text-ink" aria-live="polite">
            {isoWeekLabel(weekStart)}
          </span>
          <button type="button" className={NAV_BTN} aria-label={tx('Semana siguiente')} onClick={() => changeWeek(1)}>
            ›
          </button>
        </div>
      </div>
      {/* Descarga del consumo de campo: desde la semana de arriba hasta «Hasta», de todos los proyectos o de uno. */}
      <div className="flex flex-wrap items-end gap-2 border-b border-line-subtle px-4 py-3">
        <div className="flex min-w-[12rem] flex-1 flex-col gap-1 sm:flex-none">
          <label htmlFor="warehouse-week-project" className="text-xs font-medium text-ink-muted">
            {tx('Proyecto')}
          </label>
          <select id="warehouse-week-project" className={`${INPUT} h-8 text-xs`} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">{tx('Todos los proyectos')}</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>{`${p.code} · ${p.name}`}</option>
            ))}
          </select>
        </div>
        <div className="flex min-w-[12rem] flex-1 flex-col gap-1 sm:flex-none">
          <label htmlFor="warehouse-week-until" className="text-xs font-medium text-ink-muted">
            {tx('Hasta')}
          </label>
          <select id="warehouse-week-until" className={`${INPUT} h-8 text-xs`} value={until} onChange={(e) => setUntilWeek(e.target.value)}>
            {Array.from({ length: UNTIL_WEEKS + 1 }, (_, i) => shiftWeek(weekStart, i)).map((w) => (
              <option key={w} value={w}>{isoWeekLabel(w)}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className={`${BTN_BRAND_OUTLINE} h-8 px-3 text-xs`}
          disabled={download.busy}
          aria-busy={download.busy || undefined}
          onClick={downloadExcel}
        >
          <Download size={14} aria-hidden="true" />
          {tx('Descargar Excel')}
        </button>
      </div>
      <div className="flex flex-col gap-4 p-4">
        {download.failed ? (
          <p role="alert" className="rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error-text">
            {tx('No se pudo descargar el Excel')}
            {download.error ? ` · ${download.error}` : ''}
          </p>
        ) : null}
        {status !== 'error' && overuse.length > 0 ? (
          <section aria-label={tx('Avisos de sobreconsumo')} className="flex flex-col gap-1 rounded border border-line-subtle p-3">
            <h4 className="text-sm font-semibold text-ink">{tx('Consumo mayor al saldo del equipo')}</h4>
            <ul className="flex flex-col gap-1 text-sm text-ink-muted">
              {overuse.map((o) => (
                <li key={o.id}>{o.body}</li>
              ))}
            </ul>
          </section>
        ) : null}
        <PageState
          status={view}
          error={error}
          onRetry={load}
          keepPrevious
          skeleton={<Skeleton lines={4} />}
          empty={<EmptyState>{tx('Sin movimientos esta semana')}</EmptyState>}
        >
          <div className="flex flex-col gap-5">
            {projects.map((p) => (
              <section key={p.projectId} aria-label={`${p.projectCode} · ${p.projectName}`} className="flex flex-col gap-2">
                <h4 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-ink">
                  <span className="font-mono text-xs text-ink-muted">{p.projectCode}</span>
                  <span>{p.projectName}</span>
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs text-ink-muted">
                      <tr>
                        <th scope="col" className="py-1 pr-3 font-medium">{tx('Equipo')}</th>
                        <th scope="col" className="py-1 pr-3 font-medium">{tx('Material')}</th>
                        <th scope="col" className="py-1 pr-3 text-right font-medium">{tx('Asignado en la semana')}</th>
                        <th scope="col" className="py-1 text-right font-medium">{tx('Consumido')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle">
                      {p.rows.map((r, i) => (
                        <tr key={`${r.teamName}-${r.materialName}-${i}`}>
                          <td className="py-1.5 pr-3 text-ink-muted">{r.teamName}</td>
                          <td className="py-1.5 pr-3 text-ink">
                            {r.materialName}
                            {r.unit ? <span className="ml-1 text-xs text-ink-muted">({r.unit})</span> : null}
                          </td>
                          {/* Asignado neto de la semana: lo entregado al equipo menos lo que el equipo devolvió o envió. */}
                          <td className="py-1.5 pr-3 text-right tabular-nums text-ink">{num(Number(r.received ?? 0) - Number(r.sent ?? 0))}</td>
                          <td className="py-1.5 text-right tabular-nums text-ink">{num(r.consumed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        </PageState>
      </div>
    </BentoCard>
  );
};

export default WarehouseWeekSection;
