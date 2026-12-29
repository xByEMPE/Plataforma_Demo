import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getProjectDamagesRepository } from '@/data/repositories/projectDamagesRepository';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { BTN_PRIMARY, BTN_SECONDARY, INPUT } from '@/lib/classes';

const BLADES = ['A', 'B', 'C'];
const CATEGORIES = [1, 2, 3, 4, 5];
const ZONES = [
  { value: 'root', label: () => tx('Raíz') },
  { value: 'mid', label: () => tx('Medio') },
  { value: 'tip', label: () => tx('Punta') },
];
const SIDES = [
  { value: 'LE', label: () => tx('Borde de ataque (LE)') },
  { value: 'TE', label: () => tx('Borde de salida (TE)') },
  { value: 'LW', label: () => tx('Concha LW (succión)') },
  { value: 'WW', label: () => tx('Concha WW (presión)') },
];
const MEASURES = ['lengthMm', 'widthMm', 'radiusStartMm', 'radiusEndMm'];
// Mismos límites que el bucket damage-photos (ops_07): JPEG, PNG, WebP o HEIC de hasta 15 MB.
const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic']);
const MAX_PHOTOS = 10;
const PHOTO_EXT = /\.(jpe?g|png|webp|heic)$/i;
const acceptablePhoto = (file) => {
  const type = String(file?.type ?? '').toLowerCase();
  const isImage = type ? PHOTO_TYPES.has(type) : PHOTO_EXT.test(file?.name ?? '');
  return isImage && Number(file?.size ?? 0) <= PHOTO_MAX_BYTES;
};

const EMPTY = {
  turbineId: '', bladePosition: '', zone: '', side: '', familyCode: '', damageTypeId: '', severity: '',
  lengthMm: '', widthMm: '', radiusStartMm: '', radiusEndMm: '', teamId: '',
};

const text = (v) => (v == null ? '' : String(v));

const teamFor = (teams, turbineId) => teams.find((t) => (t.turbineIds ?? []).includes(turbineId))?.id ?? '';

const initialForm = (damage, catalogs) => {
  if (!damage) return { ...EMPTY };
  const loc = catalogs.locations.find((l) => l.id === damage.locationId);
  const type = catalogs.types.find((t) => t.id === damage.damageTypeId);
  return {
    turbineId: damage.turbineId ?? '',
    bladePosition: damage.bladePosition ?? '',
    zone: loc?.zone ?? '',
    side: loc?.side ?? '',
    familyCode: type?.familyCode ?? damage.familyCode ?? '',
    damageTypeId: damage.damageTypeId ?? '',
    severity: text(damage.severity),
    lengthMm: text(damage.lengthMm),
    widthMm: text(damage.widthMm),
    radiusStartMm: text(damage.radiusStartMm),
    radiusEndMm: text(damage.radiusEndMm),
    // Un equipo inactivo ya no está en el catálogo: se parte sin equipo para no mostrar una opción inexistente.
    teamId: catalogs.teams.some((t) => t.id === damage.teamId) ? damage.teamId : '',
  };
};

const positive = (raw) => {
  const s = String(raw).trim();
  if (s === '') return true;
  const n = Number(s);
  return Number.isFinite(n) && n > 0;
};

const validate = (form) => {
  const errors = {};
  MEASURES.forEach((k) => {
    if (!positive(form[k])) errors[k] = tx('Debe ser mayor que 0');
  });
  const start = String(form.radiusStartMm).trim();
  const end = String(form.radiusEndMm).trim();
  if (!errors.radiusStartMm && !errors.radiusEndMm && start !== '' && end !== '' && Number(end) < Number(start)) {
    errors.radiusEndMm = tx('El radio final debe ser mayor o igual al inicial');
  }
  return errors;
};

const numOrNull = (raw) => (String(raw).trim() === '' ? null : Number(raw));

const Field = ({ id, label, required = false, error, children }) => (
  <div className="flex flex-col gap-1">
    <label htmlFor={id} className="text-sm font-medium text-ink">
      {label}
      {required ? <span aria-hidden="true"> *</span> : null}
    </label>
    {children}
    {error ? <p id={`${id}-error`} className="text-xs text-error-text">{error}</p> : null}
  </div>
);

/**
 * Diálogo para capturar un daño a mano (con fotos) o corregir uno existente (`damage`).
 * Solo se monta abierto: su estado nace limpio cada vez. `onSaved` avisa a la pestaña para recargar la lista.
 * Si una foto falla el daño queda guardado: el diálogo lista los archivos que no subieron y se cierra con «Cerrar».
 */
const DamageFormDialog = ({ projectId, catalogs, damage = null, photos = [], onClose, onSaved }) => {
  useTranslation();
  const uid = useId();
  const isEdit = Boolean(damage);
  const [form, setForm] = useState(() => initialForm(damage, catalogs));
  const [files, setFiles] = useState([]); // [{ file, url }]: url es la vista previa (object URL)
  const [existing, setExisting] = useState(photos); // fotos ya subidas del daño (solo al corregir)
  const [capNotice, setCapNotice] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [removingId, setRemovingId] = useState(null);
  const [brokenUrls, setBrokenUrls] = useState(() => new Set()); // vistas previas que el navegador no pudo mostrar (p. ej. HEIC)
  const filesRef = useRef(files);
  filesRef.current = files;
  const [rejected, setRejected] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const teamTouched = useRef(isEdit);
  const fileInput = useRef(null);

  // Libera las vistas previas que quedan al cerrar el diálogo.
  useEffect(() => () => { filesRef.current.forEach((f) => URL.revokeObjectURL(f.url)); }, []);

  const id = (name) => `${uid}-${name}`;
  const clearFiles = () => {
    filesRef.current.forEach((f) => URL.revokeObjectURL(f.url));
    setFiles([]);
  };
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  const locationId = catalogs.locations.find((l) => l.zone === form.zone && l.side === form.side)?.id ?? '';
  const typesOfFamily = useMemo(
    () => catalogs.types.filter((t) => t.familyCode === form.familyCode),
    [catalogs.types, form.familyCode],
  );
  // Al corregir: si el aerogenerador del daño ya no es del proyecto, se muestra deshabilitado para no perder el valor.
  const outsideTurbine = isEdit && damage.turbineId && !catalogs.turbines.some((t) => t.id === damage.turbineId)
    ? { id: damage.turbineId, name: damage.turbineName || damage.turbineId }
    : null;
  const errors = validate(form);
  const complete = Boolean(form.turbineId && catalogs.turbines.some((t) => t.id === form.turbineId) && form.bladePosition && locationId && form.damageTypeId && form.severity);
  const canSave = complete && Object.keys(errors).length === 0 && !saving && removingId === null && failed === null;

  const changeTurbine = (turbineId) => {
    const patch = { turbineId };
    if (!teamTouched.current) patch.teamId = teamFor(catalogs.teams, turbineId);
    set(patch);
  };

  const addFiles = (e) => {
    const picked = Array.from(e.target.files ?? []);
    // Se rechazan antes de guardar: el bucket no los aceptaría.
    setRejected(picked.filter((f) => !acceptablePhoto(f)).map((f) => f.name));
    const accepted = picked.filter(acceptablePhoto);
    const room = Math.max(0, MAX_PHOTOS - existing.length - files.length);
    setCapNotice(accepted.length > room);
    setPhotoError('');
    const added = accepted.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }));
    setFiles((prev) => [...prev, ...added]);
    if (fileInput.current) fileInput.current.value = '';
  };

  const removeExisting = async (photo) => {
    if (!window.confirm(tx('¿Quitar esta foto del daño?'))) return;
    if (removingId) return;
    setPhotoError('');
    setRemovingId(photo.id);
    try {
      await getProjectDamagesRepository().removePhoto(photo.id);
    } catch (e) {
      setPhotoError(e?.message || tx('No se pudo quitar la foto.'));
      return;
    } finally {
      setRemovingId(null);
    }
    setExisting((prev) => prev.filter((p) => p.id !== photo.id));
    setCapNotice(false);
    onSaved?.(); // la lista de la pestaña refleja el cambio sin esperar a cerrar
  };

  const submit = async (another) => {
    if (!canSave) return;
    setSaving(true);
    setError('');
    setSavedNotice(false);
    const repo = getProjectDamagesRepository();
    const payload = {
      turbineId: form.turbineId,
      bladePosition: form.bladePosition,
      locationId,
      damageTypeId: form.damageTypeId,
      severity: Number(form.severity),
      lengthMm: numOrNull(form.lengthMm),
      widthMm: numOrNull(form.widthMm),
      radiusStartMm: numOrNull(form.radiusStartMm),
      radiusEndMm: numOrNull(form.radiusEndMm),
      teamId: form.teamId || null,
    };
    let damageId;
    try {
      if (isEdit) {
        await repo.updateDamage(damage.id, payload);
        damageId = damage.id;
      } else {
        [damageId] = await repo.createDamages(projectId, [payload]);
      }
    } catch (e) {
      setError(e?.message || tx('No se pudo guardar el daño.'));
      setSaving(false);
      return;
    }
    const names = [];
    for (const { file } of files) {
      try {
        // Secuencial: cada subida registra su fila y limpia su archivo si falla.
        await repo.uploadPhoto(projectId, damageId, file, { source: 'captura' });
      } catch {
        names.push(file.name);
      }
    }
    setSaving(false);
    onSaved?.();
    if (names.length > 0) {
      setFailed(names);
      clearFiles();
      return;
    }
    if (another) {
      teamTouched.current = false;
      setForm((prev) => ({
        ...EMPTY,
        turbineId: prev.turbineId,
        bladePosition: prev.bladePosition,
        teamId: teamFor(catalogs.teams, prev.turbineId),
      }));
      clearFiles();
      setRejected([]);
      setCapNotice(false);
      setSavedNotice(true);
      return;
    }
    onClose();
  };

  const title = isEdit ? tx('Corregir daño') : tx('Capturar daño');

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{tx('Los campos marcados con * son obligatorios.')}</DialogDescription>
        </DialogHeader>

        <form
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          onSubmit={(e) => { e.preventDefault(); submit(false); }}
        >
          <Field id={id('turbine')} label={tx('Aerogenerador')} required>
            <select id={id('turbine')} className={INPUT} value={form.turbineId} onChange={(e) => changeTurbine(e.target.value)}>
              <option value="">{tx('Elegir…')}</option>
              {catalogs.turbines.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              {outsideTurbine ? <option value={outsideTurbine.id} disabled>{tx('{{nombre}} (fuera del proyecto)', { nombre: outsideTurbine.name })}</option> : null}
            </select>
          </Field>

          <Field id={id('blade')} label={tx('Pala')} required>
            <select id={id('blade')} className={INPUT} value={form.bladePosition} onChange={(e) => set({ bladePosition: e.target.value })}>
              <option value="">{tx('Elegir…')}</option>
              {BLADES.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </Field>

          <Field id={id('zone')} label={tx('Zona')} required>
            <select id={id('zone')} className={INPUT} value={form.zone} onChange={(e) => set({ zone: e.target.value })}>
              <option value="">{tx('Elegir…')}</option>
              {ZONES.map((z) => <option key={z.value} value={z.value}>{z.label()}</option>)}
            </select>
          </Field>

          <Field id={id('side')} label={tx('Lado')} required>
            <select id={id('side')} className={INPUT} value={form.side} onChange={(e) => set({ side: e.target.value })}>
              <option value="">{tx('Elegir…')}</option>
              {SIDES.map((s) => <option key={s.value} value={s.value}>{s.label()}</option>)}
            </select>
          </Field>

          <Field id={id('family')} label={tx('Familia')} required>
            <select
              id={id('family')}
              className={INPUT}
              value={form.familyCode}
              onChange={(e) => set({ familyCode: e.target.value, damageTypeId: '' })}
            >
              <option value="">{tx('Elegir…')}</option>
              {catalogs.families.map((f) => <option key={f.code} value={f.code}>{f.name}</option>)}
            </select>
          </Field>

          <Field id={id('type')} label={tx('Tipo')} required>
            <select
              id={id('type')}
              className={INPUT}
              value={form.damageTypeId}
              disabled={!form.familyCode}
              onChange={(e) => set({ damageTypeId: e.target.value })}
            >
              <option value="">{tx('Elegir…')}</option>
              {typesOfFamily.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>

          <Field id={id('severity')} label={tx('Categoría')} required>
            <select id={id('severity')} className={INPUT} value={form.severity} onChange={(e) => set({ severity: e.target.value })}>
              <option value="">{tx('Elegir…')}</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{tx('Cat {{n}}', { n: c })}</option>)}
            </select>
          </Field>

          <Field id={id('team')} label={tx('Equipo')}>
            <select
              id={id('team')}
              className={INPUT}
              value={form.teamId}
              onChange={(e) => { teamTouched.current = true; set({ teamId: e.target.value }); }}
            >
              <option value="">{tx('Sin equipo')}</option>
              {catalogs.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>

          {[
            ['lengthMm', tx('Longitudinal (mm)')],
            ['widthMm', tx('Transversal (mm)')],
            ['radiusStartMm', tx('Radio inicial (mm)')],
            ['radiusEndMm', tx('Radio final (mm)')],
          ].map(([key, label]) => (
            <Field key={key} id={id(key)} label={label} error={errors[key]}>
              <input
                id={id(key)}
                type="number"
                inputMode="decimal"
                step="any"
                className={INPUT}
                value={form[key]}
                aria-invalid={errors[key] ? 'true' : undefined}
                aria-describedby={errors[key] ? `${id(key)}-error` : undefined}
                onChange={(e) => set({ [key]: e.target.value })}
              />
            </Field>
          ))}

          <div className="flex flex-col gap-2 sm:col-span-2">
            <label htmlFor={id('photos')} className="text-sm font-medium text-ink">{tx('Fotos')}</label>
            <input
              id={id('photos')}
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              disabled={saving}
              className="text-sm text-ink"
              onChange={addFiles}
            />
            {rejected.length > 0 ? (
              <div role="alert" className="flex flex-col gap-1 rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">
                {rejected.map((name) => <p key={name}>{tx('{{archivo}}: solo imágenes de hasta 15 MB', { archivo: name })}</p>)}
              </div>
            ) : null}
            <p className="text-sm text-ink-muted" aria-live="polite">{tx('{{n}} de 10 fotos', { n: existing.length + files.length })}</p>
            {capNotice ? (
              <p role="alert" className="rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">{tx('Máximo 10 fotos por daño')}</p>
            ) : null}
            {photoError ? (
              <p role="alert" className="rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">{photoError}</p>
            ) : null}
            {existing.length > 0 ? (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {existing.map((p, i) => (
                  <li key={p.id} className="flex flex-col gap-1">
                    <img src={p.url} alt={tx('Foto del daño {{n}}', { n: i + 1 })} className="h-20 w-full rounded-md border border-line-subtle object-cover" />
                    <button
                      type="button"
                      className={BTN_SECONDARY}
                      aria-label={tx('Quitar la foto {{n}} del daño', { n: i + 1 })}
                      disabled={removingId !== null || saving}
                      onClick={() => removeExisting(p)}
                    >
                      {tx('Quitar')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {files.length > 0 ? (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {files.map((f, i) => (
                  <li key={f.url} className="flex flex-col gap-1 text-sm text-ink">
                    {brokenUrls.has(f.url) ? null : (
                      <img
                        src={f.url}
                        alt={tx('Vista previa de {{archivo}}', { archivo: f.file.name })}
                        className="h-20 w-full rounded-md border border-line-subtle object-cover"
                        onError={() => setBrokenUrls((prev) => new Set(prev).add(f.url))}
                      />
                    )}
                    <span className="truncate">{f.file.name}</span>
                    <button
                      type="button"
                      className={BTN_SECONDARY}
                      aria-label={tx('Quitar foto {{archivo}}', { archivo: f.file.name })}
                      onClick={() => {
                        URL.revokeObjectURL(f.url);
                        setFiles((prev) => prev.filter((_, j) => j !== i));
                        setCapNotice(false);
                      }}
                    >
                      {tx('Quitar')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text sm:col-span-2">{error}</p>
          ) : null}
          {failed ? (
            <div role="alert" className="flex flex-col gap-1 rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text sm:col-span-2">
              <p>{tx('El daño quedó guardado, pero algunas fotos no se subieron.')}</p>
              {failed.map((name) => <p key={name}>{tx('No se pudo subir {{archivo}}', { archivo: name })}</p>)}
            </div>
          ) : null}
          {savedNotice ? (
            <p role="status" className="text-sm text-status-done sm:col-span-2">{tx('Daño guardado. Puedes capturar otro.')}</p>
          ) : null}

          <DialogFooter className="gap-2 sm:col-span-2">
            {failed ? (
              <button type="button" className={BTN_PRIMARY} onClick={onClose}>{tx('Cerrar')}</button>
            ) : (
              <>
                <button type="button" className={BTN_SECONDARY} disabled={saving} onClick={onClose}>{tx('Cancelar')}</button>
                {isEdit ? null : (
                  <button type="button" className={BTN_SECONDARY} disabled={!canSave} onClick={() => submit(true)}>
                    {tx('Guardar y capturar otro')}
                  </button>
                )}
                <button type="submit" className={BTN_PRIMARY} disabled={!canSave}>
                  {saving ? tx('Guardando…') : tx('Guardar')}
                </button>
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default DamageFormDialog;
