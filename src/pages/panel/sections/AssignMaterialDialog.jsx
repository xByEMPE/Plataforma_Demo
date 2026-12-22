import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { tx } from '@/i18n/tx';
import { getWarehouseRepository } from '@/data/repositories/warehouseRepository';
import { toast } from '@/components/ui/use-toast';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import { BTN_ICON_DANGER, BTN_PRIMARY, BTN_SECONDARY, INPUT } from '@/lib/classes';
import { useToday } from '@/pages/panel/useToday';

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const newRow = (key) => ({ key, materialId: '', quantity: '' });

/**
 * Revisa lo capturado antes de llamar a la base (que valida lo mismo). `problems` son los mensajes a mostrar;
 * `ready` indica que no falta nada (renglones sin material o sin cantidad deshabilitan Guardar sin mensaje).
 */
const check = ({ members, receivedBy, movedOn, rows, today }) => {
  const seen = new Map();
  rows.forEach((r) => r.materialId && seen.set(r.materialId, (seen.get(r.materialId) ?? 0) + 1));
  const repeated = [...seen.values()].some((n) => n > 1);
  const badQuantity = rows.some((r) => r.quantity !== '' && !(Number(r.quantity) > 0));
  const futureDate = Boolean(movedOn) && movedOn > today;
  const noMembers = members.length === 0;
  const problems = [
    noMembers && tx('Este equipo no tiene técnicos activos'),
    futureDate && tx('La fecha no puede ser futura'),
    repeated && tx('No repitas un material: suma las cantidades en un solo renglón'),
    badQuantity && tx('La cantidad debe ser mayor a 0'),
  ].filter(Boolean);
  const complete =
    members.some((m) => m.collaboratorId === receivedBy) && Boolean(movedOn) && rows.length > 0 && rows.every((r) => r.materialId && r.quantity !== '');
  return { problems, ready: problems.length === 0 && complete, repeatedIds: seen };
};

/**
 * Almacén entrega material a un equipo (asignación inicial o adicional; la base decide el tipo): quién recibe (técnico
 * activo del equipo), fecha (hoy por defecto, nunca futura) y renglones material + cantidad. Se guarda en una sola
 * llamada; si la base rechaza, avisa con su mensaje y el diálogo conserva lo capturado.
 * @param {{ open: boolean, team: { teamId: string, teamName: string } | null, onOpenChange: (open: boolean) => void, onSaved?: () => void }} props
 */
const AssignMaterialDialog = ({ open, team, onOpenChange, onSaved }) => {
  useTranslation();
  const today = isoDay(useToday());
  const teamId = team?.teamId;
  const [options, setOptions] = useState({ status: 'loading', members: [], catalog: [], error: '' });
  const [receivedBy, setReceivedBy] = useState('');
  const [movedOn, setMovedOn] = useState(today);
  const nextKey = useRef(2);
  const [rows, setRows] = useState(() => [newRow(1)]);
  const [saving, setSaving] = useState(false);
  // Candado síncrono: un doble clic no alcanza a ver el `saving` del primer clic.
  const busy = useRef(false);
  const alive = useRef(true);
  const requestId = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(() => {
    if (!teamId) return;
    const id = ++requestId.current;
    const current = () => alive.current && id === requestId.current;
    setOptions((s) => ({ ...s, status: 'loading', error: '' }));
    const repo = getWarehouseRepository();
    Promise.all([repo.listTeamMembers(teamId), repo.listCatalog()])
      .then(([members, catalog]) => {
        if (!current()) return;
        setOptions({ status: 'ready', members, catalog, error: '' });
        if (members.length === 1) setReceivedBy((prev) => prev || members[0].collaboratorId);
      })
      .catch((e) => current() && setOptions((s) => ({ ...s, status: 'error', error: e?.message || '' })));
  }, [teamId]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const { members, catalog } = options;
  const { problems, ready, repeatedIds } = check({ members, receivedBy, movedOn, rows, today });
  const canSave = options.status === 'ready' && ready && !saving;

  const setRow = (key, patch) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addRow = () => setRows((list) => [...list, newRow(nextKey.current++)]);
  const removeRow = (key) => setRows((list) => (list.length > 1 ? list.filter((r) => r.key !== key) : list));

  const close = (next) => {
    if (!next && busy.current) return;
    onOpenChange(next);
  };

  const save = async () => {
    if (busy.current || !canSave) return;
    busy.current = true;
    setSaving(true);
    try {
      await getWarehouseRepository().assignMaterial({
        teamId,
        receivedBy,
        movedOn,
        items: rows.map((r) => ({ materialId: r.materialId, quantity: Number(r.quantity) })),
      });
      toast({ title: tx('Material asignado') });
      onSaved?.();
    } catch (e) {
      toast({ variant: 'destructive', title: tx('No se pudo asignar el material'), description: e?.message || undefined });
    } finally {
      busy.current = false;
      if (alive.current) setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{tx('Asignar material a {{equipo}}', { equipo: team?.teamName ?? '' })}</DialogTitle>
          <DialogDescription>{tx('Material que Almacén entrega al equipo. Recibe un técnico activo del equipo.')}</DialogDescription>
        </DialogHeader>
        <PageState
          status={options.status === 'loading' ? 'loading' : options.status === 'error' ? 'error' : 'ready'}
          error={options.error}
          onRetry={load}
          skeleton={<Skeleton lines={3} />}
          empty={null}
        >
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="assign-received-by" className="text-xs font-medium text-ink-muted">
                  {tx('Recibe')}
                </label>
                {members.length > 0 ? (
                  <select id="assign-received-by" className={INPUT} value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)}>
                    <option value="">{tx('Elige quién recibe')}</option>
                    {members.map((m) => (
                      <option key={m.collaboratorId} value={m.collaboratorId}>
                        {m.fullName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-sm text-ink-muted">—</p>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="assign-moved-on" className="text-xs font-medium text-ink-muted">
                  {tx('Fecha de entrega')}
                </label>
                <input
                  id="assign-moved-on"
                  type="date"
                  className={INPUT}
                  value={movedOn}
                  max={today}
                  aria-invalid={movedOn > today ? 'true' : undefined}
                  onChange={(e) => setMovedOn(e.target.value)}
                />
              </div>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-xs font-medium text-ink-muted">{tx('Material y cantidad')}</legend>
              {rows.map((r, i) => {
                const n = i + 1;
                const qtyInvalid = r.quantity !== '' && !(Number(r.quantity) > 0);
                return (
                  <div key={r.key} className="flex items-center gap-2">
                    <select
                      aria-label={tx('Material del renglón {{n}}', { n })}
                      className={`${INPUT} min-w-0 flex-1`}
                      value={r.materialId}
                      aria-invalid={r.materialId && repeatedIds.get(r.materialId) > 1 ? 'true' : undefined}
                      onChange={(e) => setRow(r.key, { materialId: e.target.value })}
                    >
                      <option value="">{tx('Elige un material')}</option>
                      {catalog.map((m) => (
                        <option key={m.id} value={m.id}>
                          {`${m.code} · ${m.name} (${m.unit})`}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      aria-label={tx('Cantidad del renglón {{n}}', { n })}
                      placeholder={tx('Cantidad')}
                      className={`${INPUT} w-28 shrink-0 text-right`}
                      value={r.quantity}
                      aria-invalid={qtyInvalid ? 'true' : undefined}
                      onChange={(e) => setRow(r.key, { quantity: e.target.value })}
                    />
                    <button
                      type="button"
                      className={BTN_ICON_DANGER}
                      aria-label={tx('Quitar el renglón {{n}}', { n })}
                      disabled={rows.length === 1}
                      onClick={() => removeRow(r.key)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
              <button type="button" className={`${BTN_SECONDARY} self-start`} onClick={addRow}>
                <Plus size={16} aria-hidden="true" />
                {tx('Agregar renglón')}
              </button>
            </fieldset>

            {problems.length > 0 ? (
              <ul aria-live="polite" className="flex flex-col gap-1 text-sm text-error-text">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </PageState>
        <DialogFooter className="gap-2">
          <button type="button" className={BTN_SECONDARY} disabled={saving} onClick={() => close(false)}>
            {tx('Cancelar')}
          </button>
          <button type="button" className={BTN_PRIMARY} disabled={!canSave} aria-busy={saving || undefined} onClick={save}>
            {tx('Guardar asignación')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AssignMaterialDialog;
