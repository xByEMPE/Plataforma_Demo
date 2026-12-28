import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import Pill from '@/components/ui/Pill';
import { BTN_DANGER, BTN_SECONDARY, INPUT } from '@/lib/classes';

const SELECT = `${INPUT} min-w-[9rem]`;
const FINALIZED = 'finalizado';

/** `A-{{n}}` si el número es numérico; si no, el valor tal cual o «—». */
export const repairLabel = (n) => {
  const raw = String(n ?? '').trim();
  if (!raw) return '—';
  return /^\d+$/.test(raw) ? `A-${raw}` : raw;
};

const measures = (d) => {
  const l = d.lengthMm;
  const w = d.widthMm;
  if (l == null && w == null) return '—';
  return tx('{{l}} × {{w}} mm', { l: l ?? '—', w: w ?? '—' });
};

const Thumb = ({ damage, photos }) => {
  const first = photos?.[0];
  if (!first) return null;
  const label = repairLabel(damage.repairNumber);
  return (
    <span className="inline-flex items-center gap-2">
      <img src={first.url} alt={tx('Foto del daño {{n}}', { n: label })} className="h-10 w-10 rounded-md border border-line-subtle object-cover" />
      {photos.length > 1 ? <span className="text-xs text-ink-muted">{tx('{{n}} fotos', { n: photos.length })}</span> : null}
    </span>
  );
};

/**
 * Tabla de daños del proyecto. Solo presenta: la selección, la asignación y el borrado los decide la pestaña.
 * Sin `canManage` no hay casillas, menús ni «Quitar» (solo lectura).
 */
const DamagesTable = ({ damages, photos, teams, canManage, selected, onToggle, onToggleAll, onAssign, onRemove, onEdit, busy }) => {
  useTranslation();
  const selectable = damages.filter((d) => d.status !== FINALIZED);
  const allSelected = selectable.length > 0 && selectable.every((d) => selected.has(d.id));
  return (
    <div className="overflow-x-auto rounded-lg border border-line-subtle bg-surface-panel">
      <table className="w-full text-left text-sm text-ink">
        <thead className="border-b border-line-subtle text-xs uppercase tracking-wider text-ink-muted">
          <tr>
            {canManage ? (
              <th scope="col" className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label={tx('Seleccionar todo')}
                  checked={allSelected}
                  disabled={selectable.length === 0}
                  onChange={() => onToggleAll(!allSelected)}
                />
              </th>
            ) : null}
            <th scope="col" className="px-3 py-2">{tx('Número')}</th>
            <th scope="col" className="px-3 py-2">{tx('Aerogenerador')}</th>
            <th scope="col" className="px-3 py-2">{tx('Pala')}</th>
            <th scope="col" className="px-3 py-2">{tx('Ubicación')}</th>
            <th scope="col" className="px-3 py-2">{tx('Tipo')}</th>
            <th scope="col" className="px-3 py-2">{tx('Categoría')}</th>
            <th scope="col" className="px-3 py-2">{tx('Medidas')}</th>
            <th scope="col" className="px-3 py-2">{tx('Foto')}</th>
            <th scope="col" className="px-3 py-2">{tx('Equipo')}</th>
            {canManage ? <th scope="col" className="px-3 py-2">{tx('Acciones')}</th> : null}
          </tr>
        </thead>
        <tbody>
          {damages.map((d) => {
            const label = repairLabel(d.repairNumber);
            const finalized = d.status === FINALIZED;
            return (
              <tr key={d.id} className="border-b border-line-subtle last:border-0">
                {canManage ? (
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={tx('Seleccionar {{n}}', { n: label })}
                      checked={selected.has(d.id)}
                      disabled={finalized}
                      title={finalized ? tx('Finalizado') : undefined}
                      onChange={() => onToggle(d.id)}
                    />
                  </td>
                ) : null}
                <th scope="row" className="px-3 py-2 font-semibold">{label}</th>
                <td className="px-3 py-2">{d.turbineName ?? '—'}</td>
                <td className="px-3 py-2">{d.bladePosition ?? '—'}</td>
                <td className="px-3 py-2">{d.locationCode ?? '—'}</td>
                <td className="px-3 py-2">{d.damageTypeName ?? '—'}</td>
                <td className="px-3 py-2">{d.severity == null ? '—' : tx('Cat {{n}}', { n: d.severity })}</td>
                <td className="px-3 py-2">{measures(d)}</td>
                <td className="px-3 py-2"><Thumb damage={d} photos={photos[d.id]} /></td>
                <td className="px-3 py-2">
                  {d.teamName ? (
                    <Pill bordered className="border-line-medium text-ink">{d.teamName}</Pill>
                  ) : (
                    <span className="text-xs text-status-alert">{tx('Sin equipo: no se puede armar su informe')}</span>
                  )}
                </td>
                {canManage ? (
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        className={SELECT}
                        aria-label={tx('Asignar equipo a {{n}}', { n: label })}
                        title={finalized ? tx('Finalizado') : undefined}
                        value={d.teamId ?? ''}
                        disabled={finalized || busy}
                        onChange={(e) => onAssign([d.id], e.target.value || null)}
                      >
                        <option value="">{tx('Sin equipo')}</option>
                        {/* Equipo ya inactivo: opción deshabilitada para que el selector coincida con la etiqueta. */}
                        {d.teamId && !teams.some((t) => t.id === d.teamId) ? (
                          <option value={d.teamId} disabled>{d.teamName ?? '—'}</option>
                        ) : null}
                        {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                      {!d.hasFieldWork && !finalized ? (
                        <button
                          type="button"
                          className={BTN_SECONDARY}
                          disabled={busy}
                          aria-label={tx('Corregir {{n}}', { n: label })}
                          onClick={() => onEdit?.(d)}
                        >
                          {tx('Corregir')}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={BTN_DANGER}
                        disabled={d.hasFieldWork || busy}
                        title={d.hasFieldWork ? tx('Ya tiene trabajo de campo') : undefined}
                        aria-label={tx('Quitar {{n}}', { n: label })}
                        onClick={() => onRemove(d)}
                      >
                        {tx('Quitar')}
                      </button>
                    </div>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default DamagesTable;
