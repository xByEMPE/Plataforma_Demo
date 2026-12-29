import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getProjectDamagesRepository } from '@/data/repositories/projectDamagesRepository';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { BTN_PRIMARY, BTN_SECONDARY, INPUT } from '@/lib/classes';
import DamagesTable, { repairLabel } from './DamagesTable';
import DamageFormDialog from './DamageFormDialog';
import ImportFindingsDialog from './ImportFindingsDialog';

const NO_TEAM = '__none__';
const PICK = '__pick__';
const FINALIZED = 'finalizado';
const SELECT = `${INPUT} min-w-[10rem]`;

/**
 * Pestaña «Daños» del proyecto: lista, filtros (equipo, aerogenerador, «Sin equipo»), asignación de equipo (por renglón y
 * en lote) y «Quitar». Escribe solo quien `getPermissions` marca con `canManage`; el resto la ve en solo lectura
 * (`canRead`; la página oculta la pestaña sin él y, si aun así se monta, muestra un error en vez de la lista vacía).
 * `toolbar` es el área donde las tareas de captura e importación añaden sus botones (solo con `canManage`).
 * `readOnly` (el detalle del proyecto, salvo el coordinador de palas) oculta toda escritura aunque `canManage` sea true.
 * `onCountChange(n)` (opcional) recibe cuántos daños tiene el proyecto tras cada carga (sin contar los filtros).
 */
const ProjectDamagesTab = ({ project, toolbar = null, onCountChange, readOnly = false }) => {
  useTranslation();
  const projectId = project.id;
  // En una ref para que un callback nuevo en cada render del padre no vuelva a cargar la lista.
  const countChange = useRef(onCountChange);
  countChange.current = onCountChange;
  const [state, setState] = useState({ status: 'loading', error: '' });
  const [data, setData] = useState({ canManage: false, damages: [], teams: [], photos: {}, catalogs: null });
  const [dialog, setDialog] = useState(null);
  const [importing, setImporting] = useState(false);
  const [teamFilter, setTeamFilter] = useState('');
  const [turbineFilter, setTurbineFilter] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [batchTeam, setBatchTeam] = useState(PICK);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    const repo = getProjectDamagesRepository();
    const [perm, damages, catalogs] = await Promise.all([
      repo.getPermissions(projectId),
      repo.listDamages(projectId),
      repo.getCatalogs(projectId),
    ]);
    // Sin lectura la base devuelve una lista vacía: se muestra un error, nunca «Sin daños en este proyecto».
    if (perm.canRead === false) throw new Error(tx('No tienes acceso a los daños de este proyecto.'));
    const photos = damages.some((d) => d.photoCount > 0)
      ? await repo.listPhotos(damages.filter((d) => d.photoCount > 0).map((d) => d.id)).catch(() => ({}))
      : {};
    setData({ canManage: perm.canManage, damages, teams: catalogs.teams, photos, catalogs });
    setSelected(new Set());
    countChange.current?.(damages.length);
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', error: '' });
    load()
      .then(() => !cancelled && setState({ status: 'ready', error: '' }))
      .catch((e) => !cancelled && setState({ status: 'error', error: e?.message || '' }));
    return () => {
      cancelled = true;
    };
  }, [load]);

  const retry = () => {
    setState({ status: 'loading', error: '' });
    load().then(() => setState({ status: 'ready', error: '' })).catch((e) => setState({ status: 'error', error: e?.message || '' }));
  };

  const { damages, teams, photos, catalogs } = data;
  const canManage = data.canManage && !readOnly;

  const changeTeamFilter = (value) => {
    setTeamFilter(value);
    setSelected(new Set());
  };
  const changeTurbineFilter = (value) => {
    setTurbineFilter(value);
    setSelected(new Set());
  };
  const refresh = () => load().catch((e) => setActionError(e?.message || tx('No se pudo completar la acción.')));

  const turbines = useMemo(() => {
    const seen = new Map();
    damages.forEach((d) => d.turbineId && seen.set(d.turbineId, d.turbineName ?? '—'));
    return [...seen].map(([id, name]) => ({ id, name }));
  }, [damages]);

  const visible = useMemo(() => damages.filter((d) => {
    if (teamFilter === NO_TEAM && d.teamId) return false;
    if (teamFilter && teamFilter !== NO_TEAM && d.teamId !== teamFilter) return false;
    if (turbineFilter && d.turbineId !== turbineFilter) return false;
    return true;
  }), [damages, teamFilter, turbineFilter]);

  const run = async (action) => {
    setBusy(true);
    setActionError('');
    try {
      await action();
      await load();
    } catch (e) {
      setActionError(e?.message || tx('No se pudo completar la acción.'));
    } finally {
      setBusy(false);
    }
  };

  const assign = (ids, teamId) => run(() => getProjectDamagesRepository().assignTeam(ids, teamId));

  const remove = (damage) => {
    if (!window.confirm(tx('¿Quitar el daño {{n}} del proyecto?', { n: repairLabel(damage.repairNumber) }))) return;
    run(() => getProjectDamagesRepository().archiveDamage(damage.id));
  };

  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const toggleAll = (on) => setSelected(on ? new Set(visible.filter((d) => d.status !== FINALIZED).map((d) => d.id)) : new Set());

  const applyBatch = () => {
    const ids = [...selected];
    assign(ids, batchTeam === '' ? null : batchTeam).then(() => setBatchTeam(PICK));
  };

  return (
    <PageState status={state.status} error={state.error} onRetry={retry} skeleton={<Skeleton lines={6} />}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3" data-testid="damages-toolbar">
          <p className="mr-auto text-sm font-semibold text-ink" aria-live="polite">{visible.length === 1 ? tx('1 daño') : tx('{{n}} daños', { n: visible.length })}</p>
          <select className={SELECT} aria-label={tx('Filtrar por equipo')} value={teamFilter} onChange={(e) => changeTeamFilter(e.target.value)}>
            <option value="">{tx('Todos los equipos')}</option>
            <option value={NO_TEAM}>{tx('Sin equipo')}</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select className={SELECT} aria-label={tx('Filtrar por aerogenerador')} value={turbineFilter} onChange={(e) => changeTurbineFilter(e.target.value)}>
            <option value="">{tx('Todos los aerogeneradores')}</option>
            {turbines.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {canManage ? (
            <button type="button" className={BTN_PRIMARY} onClick={() => setDialog({ damage: null })}>{tx('Capturar daño')}</button>
          ) : null}
          {canManage ? (
            <button type="button" className={BTN_SECONDARY} onClick={() => setImporting(true)}>{tx('Importar de la inspección')}</button>
          ) : null}
          {canManage ? toolbar : null}
        </div>

        {readOnly && data.canManage ? (
          <p className="text-sm text-ink-muted">{tx('Los daños se capturan en el paso 5 del asistente (Editar).')}</p>
        ) : null}

        {canManage && selected.size > 0 ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line-subtle bg-surface-card p-3">
            <span className="text-sm text-ink">{tx('{{n}} seleccionados', { n: selected.size })}</span>
            <select className={SELECT} aria-label={tx('Equipo para la selección')} value={batchTeam} onChange={(e) => setBatchTeam(e.target.value)}>
              <option value={PICK} disabled>{tx('Elegir equipo…')}</option>
              <option value="">{tx('Sin equipo')}</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button type="button" className={BTN_SECONDARY} disabled={busy || batchTeam === PICK} onClick={applyBatch}>
              {tx('Asignar equipo')}
            </button>
          </div>
        ) : null}

        {actionError ? (
          <p role="alert" className="rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">{actionError}</p>
        ) : null}

        {damages.length === 0 ? (
          <EmptyState>{tx('Sin daños en este proyecto')}</EmptyState>
        ) : visible.length === 0 ? (
          <EmptyState>{tx('Ningún daño coincide con los filtros')}</EmptyState>
        ) : (
          <DamagesTable
            damages={visible}
            photos={photos}
            teams={teams}
            canManage={canManage}
            selected={selected}
            onToggle={toggle}
            onToggleAll={toggleAll}
            onAssign={assign}
            onRemove={remove}
            onEdit={(damage) => setDialog({ damage })}
            busy={busy}
          />
        )}

        {canManage && dialog && catalogs ? (
          <DamageFormDialog
            projectId={projectId}
            catalogs={catalogs}
            damage={dialog.damage}
            photos={dialog.damage ? photos[dialog.damage.id] ?? [] : []}
            onClose={() => setDialog(null)}
            onSaved={refresh}
          />
        ) : null}

        {canManage && importing && catalogs ? (
          <ImportFindingsDialog
            projectId={projectId}
            catalogs={catalogs}
            onClose={() => setImporting(false)}
            onImported={refresh}
          />
        ) : null}
      </div>
    </PageState>
  );
};

export default ProjectDamagesTab;
