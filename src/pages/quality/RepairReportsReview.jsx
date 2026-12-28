import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';
import { tx, dateLocale } from '@/i18n/tx';
import EmptyState from '@/components/ui/EmptyState';
import AttentionQueue from '@/components/ui/AttentionQueue';
import ReviewQueueTemplate from '@/components/templates/ReviewQueueTemplate';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { useOptionalPermissions } from '@/contexts/PermissionsContext';
import { getRepairReportRepository } from '@/data/repositories/repairReportRepository';
import RepairReportReviewDetail from './RepairReportReviewDetail';

const COORD_ROLES = ['coord_palas', 'planner_palas'];

// Qué colas le tocan a quien entra: coordinador/planner de palas (su cola y lo que Calidad le devolvió) y/o Calidad.
// La base es la autoridad (RLS y las funciones del informe); esto solo decide qué se pide y se muestra.
const scopesOf = (perms) => [
  ...(perms && COORD_ROLES.includes(perms.effectiveRoleKey) ? ['coordinador'] : []),
  ...(perms?.can('quality:write') ? ['calidad'] : []),
];

const GROUPS = [
  { step: 'coordinador', title: () => tx('Por revisar') },
  { step: 'devuelto_a_coordinador', title: () => tx('Devueltos por Calidad') },
  { step: 'calidad', title: () => tx('Por aceptar') },
];

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : null);
const keyOf = (r) => `${r.reportId}|${r.versionNo}|${r.step}`;

const toItem = (r, onOpen) => ({
  id: keyOf(r),
  title: [r.folio, r.projectCode, r.turbine, r.damageType].filter(Boolean).join(' · '), // el folio distingue daños iguales
  subtitle: [tx('Versión {{n}}', { n: r.versionNo }), r.technician, fmtDate(r.submittedAt)].filter(Boolean).join(' · '),
  action: { label: tx('Revisar'), onClick: () => onOpen(r) },
});

/**
 * Calidad › Reportes de reparación › Informes: informes PRO-002 que le tocan a quien entra (coordinador: por revisar y devueltos
 * por Calidad; Calidad: por aceptar). Abre el detalle con las acciones de su paso. `scopes` fuerza las colas (pruebas).
 * Si el editor del coordinador tiene cambios sin guardar, se confirma antes de abrir otra fila y se avisa con `onDirtyChange`
 * para que la página confirme al cambiar de pestaña.
 * @param {{ scopes?: Array<'coordinador'|'calidad'>, onDirtyChange?: (dirty: boolean) => void }} props
 */
const RepairReportsReview = ({ scopes: scopesProp, onDirtyChange }) => {
  useTranslation();
  const perms = useOptionalPermissions();
  const scopes = useMemo(() => scopesProp ?? scopesOf(perms), [scopesProp, perms]);
  const scopeKey = scopes.join(',');
  const [list, setList] = useState({ status: 'loading', rows: [], error: '' });
  const [selected, setSelected] = useState(null);
  const [dirty, setDirty] = useState(false);

  const load = useCallback((quiet = false) => {
    if (!quiet) setList((l) => ({ ...l, status: 'loading', error: '' }));
    const repo = getRepairReportRepository();
    return Promise.all(scopeKey ? scopeKey.split(',').map((s) => repo.listForReview(s)) : [])
      .then((parts) => setList({ status: 'ready', rows: parts.flat(), error: '' }))
      .catch((e) => setList((l) => ({ ...l, status: 'error', error: e?.message || '' })));
  }, [scopeKey]);
  useEffect(() => { load(); }, [load]);

  const markDirty = useCallback((value) => { setDirty(value); onDirtyChange?.(value); }, [onDirtyChange]);
  // BrowserRouter no ofrece useBlocker: con cambios sin guardar se confirma aquí (la pestaña la confirma la página)
  const select = (row) => {
    if (dirty && !window.confirm(tx('Tienes cambios sin guardar. ¿Salir sin guardarlos?'))) return;
    markDirty(false);
    setSelected(row);
  };
  const changed = () => { markDirty(false); setSelected(null); load(true); };
  const view = list.status === 'loading' && list.rows.length === 0 ? 'loading' : list.status === 'error' ? 'error' : list.rows.length === 0 ? 'empty' : 'ready';
  const shown = GROUPS.filter((g) => list.rows.some((r) => r.step === g.step) || scopes.includes(g.step === 'calidad' ? 'calidad' : 'coordinador'));

  return (
    <div className="space-y-6 text-ink">
      <div>
        <h2 className="text-lg font-semibold">{tx('Informes de reparación')}</h2>
        <p className="text-sm text-ink-muted">{tx('Revisa el informe de cada daño: apruébalo, acéptalo y libéralo, o devuélvelo con motivo.')}</p>
      </div>
      <PageState status={view} error={list.error} onRetry={() => load()} keepPrevious skeleton={<Skeleton lines={5} />}
        empty={<EmptyState icon={FileText}>{tx('No hay informes por revisar')}</EmptyState>}>
        <ReviewQueueTemplate
          queueWidth="wide"
          queue={(
            <div className="space-y-4">
              {shown.map((g) => (
                <AttentionQueue key={g.step} title={g.title()} wrap empty={tx('No hay informes en esta lista')}
                  items={list.rows.filter((r) => r.step === g.step).map((r) => toItem(r, select))} />
              ))}
            </div>
          )}
          preview={selected ? <RepairReportReviewDetail key={keyOf(selected)} item={selected} onChanged={changed} onDirtyChange={markDirty} /> : null}
          empty={tx('Elige un informe para revisarlo.')}
        />
      </PageState>
    </div>
  );
};

export default RepairReportsReview;
