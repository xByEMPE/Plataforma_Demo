import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getProjectDamagesRepository } from '@/data/repositories/projectDamagesRepository';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { BTN_PRIMARY, BTN_SECONDARY, INPUT } from '@/lib/classes';
import { findingToDraft, normalizeName, sideFromSection } from './damageImport';

const BLADES = ['A', 'B', 'C'];
const CATEGORIES = [1, 2, 3, 4, 5];
const SELECT = `${INPUT} min-w-[9rem]`;
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

const typeNameOf = (finding) => String(finding.attributes?.damage_type ?? '').trim();

// Fecha de la inspección (start_date es timestamptz): «13 abr 2026». Se toma el día y se fija a mediodía para no cambiar de día
// por la zona horaria.
const inspectionDate = (date, locale) => {
  const day = String(date ?? '').slice(0, 10);
  const d = new Date(`${day}T12:00:00`);
  return Number.isNaN(d.getTime()) ? String(date) : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
};

/**
 * Diálogo para importar hallazgos de daño de una inspección con dron del parque del proyecto.
 * Solo se monta abierto. Lo que no se pudo equiparar (tipo, aerogenerador, zona, pala, categoría) se elige aquí antes de importar.
 * La importación es todo o nada (una sola llamada); después se copian las fotos una por una y, si alguna falla, se avisa.
 */
const ImportFindingsDialog = ({ projectId, catalogs, onClose, onImported }) => {
  const { i18n } = useTranslation();
  const locale = i18n?.language?.startsWith('en') ? 'en-US' : 'es-MX';
  const [inspections, setInspections] = useState(null);
  const [inspectionId, setInspectionId] = useState('');
  const [findings, setFindings] = useState(null);
  const [inspectionsError, setInspectionsError] = useState('');
  const [findingsError, setFindingsError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [thumbs, setThumbs] = useState({});
  const [bladeChoice, setBladeChoice] = useState({});
  const [selected, setSelected] = useState(() => new Set());
  const [typeChoice, setTypeChoice] = useState({});
  const [turbineChoice, setTurbineChoice] = useState({});
  const [locationChoice, setLocationChoice] = useState({});
  const [categoryChoice, setCategoryChoice] = useState({});
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getProjectDamagesRepository().listInspections(catalogs.parkId)
      .then((list) => {
        if (cancelled) return;
        setInspections(list);
        setInspectionId(list[0]?.id ?? '');
      })
      .catch((e) => !cancelled && setInspectionsError(e?.message || tx('No se pudieron cargar las inspecciones.')));
    return () => { cancelled = true; };
  }, [catalogs.parkId]);

  useEffect(() => {
    if (!inspectionId) return undefined;
    let cancelled = false;
    setFindings(null);
    setFindingsError('');
    setThumbs({});
    getProjectDamagesRepository().listFindings(inspectionId, projectId)
      .then((list) => {
        if (cancelled) return;
        setFindings(list);
        const paths = list.filter((f) => !f.alreadyImported).map((f) => f.capturePath).filter(Boolean);
        if (paths.length === 0) return;
        // Miniaturas: mejor esfuerzo, sin URL no se muestra nada.
        Promise.resolve(getProjectDamagesRepository().signCapturePaths(paths))
          .then((urls) => !cancelled && setThumbs(urls ?? {}))
          .catch(() => {});
      })
      .catch((e) => !cancelled && setFindingsError(e?.message || tx('No se pudieron cargar los hallazgos.')));
    return () => { cancelled = true; };
  }, [inspectionId, projectId, reloadKey]);

  // Elecciones por inspección: al cambiar de inspección empiezan limpias.
  const changeInspection = (id) => {
    setInspectionId(id);
    setSelected(new Set());
    setTypeChoice({});
    setTurbineChoice({});
    setLocationChoice({});
    setBladeChoice({});
    setCategoryChoice({});
    setError('');
  };

  const offered = useMemo(() => (findings ?? []).filter((f) => !f.alreadyImported), [findings]);
  const importedCount = (findings ?? []).length - offered.length;

  const drafts = useMemo(() => {
    const map = new Map();
    offered.forEach((f) => map.set(f.id, findingToDraft(f, catalogs, catalogs.turbines, catalogs.teams)));
    return map;
  }, [offered, catalogs]);

  // Borrador con las elecciones de la persona aplicadas. `missing` lo que aún falta.
  const resolved = (finding) => {
    const { item, missing } = drafts.get(finding.id);
    const out = { ...item };
    const stillMissing = [];
    if (missing.includes('tipo')) {
      out.damageTypeId = typeChoice[normalizeName(typeNameOf(finding))]?.typeId || null;
      if (!out.damageTypeId) stillMissing.push('tipo');
    }
    if (missing.includes('aerogenerador')) {
      out.turbineId = turbineChoice[finding.id] || null;
      out.teamId = out.turbineId ? (catalogs.teams.find((t) => (t.turbineIds ?? []).includes(out.turbineId))?.id ?? null) : null;
      if (!out.turbineId) stillMissing.push('aerogenerador');
    }
    if (missing.includes('zona')) {
      const choice = locationChoice[finding.id];
      out.locationId = choice ? (catalogs.locations.find((l) => String(l.id) === String(choice))?.id ?? null) : null;
      if (!out.locationId) stillMissing.push('zona');
    }
    if (missing.includes('pala')) {
      out.bladePosition = bladeChoice[finding.id] || null;
      if (!out.bladePosition) stillMissing.push('pala');
    }
    if (missing.includes('categoria')) {
      out.severity = Number(categoryChoice[finding.id]) || null;
      if (!out.severity) stillMissing.push('categoria');
    }
    return { item: out, missing: stillMissing };
  };

  // Solo los nombres de los hallazgos elegidos; lo ya elegido (por nombre) se conserva si se vuelven a marcar.
  const unmatchedTypes = useMemo(() => {
    const names = new Map();
    offered.forEach((f) => {
      if (!selected.has(f.id) || !drafts.get(f.id).missing.includes('tipo')) return;
      const key = normalizeName(typeNameOf(f));
      if (!names.has(key)) names.set(key, typeNameOf(f));
    });
    return [...names].map(([key, name]) => ({ key, name }));
  }, [offered, drafts, selected]);

  const groups = useMemo(() => {
    const byTurbine = new Map();
    offered.forEach((f) => {
      const key = f.inspectionTurbine?.id ?? f.inspectionTurbine?.name ?? '';
      if (!byTurbine.has(key)) byTurbine.set(key, { key, name: f.inspectionTurbine?.name ?? '—', blades: new Map() });
      const g = byTurbine.get(key);
      const blade = BLADES.includes(f.bladePosition) ? f.bladePosition : '';
      if (!g.blades.has(blade)) g.blades.set(blade, []);
      g.blades.get(blade).push(f);
    });
    return [...byTurbine.values()]
      .sort((a, b) => natural(a.name, b.name))
      .map((g) => ({
        ...g,
        blades: [...g.blades].sort(([a], [b]) => (BLADES.indexOf(a) - BLADES.indexOf(b))).map(([blade, rows]) => ({ blade, rows })),
      }));
  }, [offered]);

  const selectedFindings = offered.filter((f) => selected.has(f.id));
  const incomplete = selectedFindings.some((f) => resolved(f).missing.length > 0);
  const canImport = selectedFindings.length > 0 && !incomplete && !importing && !result;

  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const toggleMany = (rows, on) => setSelected((prev) => {
    const next = new Set(prev);
    rows.forEach((f) => (on ? next.add(f.id) : next.delete(f.id)));
    return next;
  });

  const setType = (key, patch) => setTypeChoice((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));

  const submit = async () => {
    if (!canImport) return;
    setImporting(true);
    setError('');
    const repo = getProjectDamagesRepository();
    let ids;
    try {
      ids = await repo.createDamages(projectId, selectedFindings.map((f) => resolved(f).item));
    } catch (e) {
      setError(e?.message || tx('No se pudo importar.'));
      // Puede que otra persona ya los haya importado: se recarga y se quitan de la selección los que ya no se ofrecen.
      try {
        const fresh = await repo.listFindings(inspectionId, projectId);
        setFindings(fresh);
        const taken = new Set(fresh.filter((f) => f.alreadyImported).map((f) => f.id));
        setSelected((prev) => new Set([...prev].filter((id) => !taken.has(id))));
      } catch {
        // se conserva la lista anterior
      }
      setImporting(false);
      return;
    }
    let withoutPhoto = 0;
    for (let i = 0; i < selectedFindings.length; i += 1) {
      const f = selectedFindings[i];
      // Secuencial; copyInspectionPhoto nunca lanza y devuelve false si no pudo.
      const ok = await repo.copyInspectionPhoto(projectId, ids[i], f.capturePath, f.captureId).catch(() => false);
      if (!ok) withoutPhoto += 1;
    }
    setImporting(false);
    onImported?.();
    if (withoutPhoto > 0) {
      setResult({ total: selectedFindings.length, withoutPhoto });
      return;
    }
    onClose();
  };

  const locationsFor = (finding) => {
    const side = sideFromSection(finding.section);
    return catalogs.locations.filter((l) => !side || l.side === side);
  };

  const noInspections = inspections !== null && inspections.length === 0;

  const rowLabel = (f) => tx('{{tipo}} · {{aerogenerador}} pala {{pala}} · {{seccion}} · Cat {{n}}', {
    tipo: typeNameOf(f) || tx('Sin nombre'),
    aerogenerador: f.inspectionTurbine?.name ?? '—',
    pala: f.bladePosition || '—',
    seccion: f.section ?? '—',
    n: f.severity ?? '—',
  });

  const renderRow = (f) => {
    const { item, missing } = drafts.get(f.id);
    const isSelected = selected.has(f.id);
    const location = catalogs.locations.find((l) => String(l.id) === String(locationChoice[f.id] || item.locationId));
    const typeName = typeNameOf(f);
    const hallazgo = rowLabel(f);
    return (
      <li key={f.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:flex-wrap sm:items-center">
        <label className="flex flex-wrap items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={isSelected}
            aria-label={tx('Importar hallazgo {{hallazgo}}', { hallazgo })}
            onChange={() => toggle(f.id)}
          />
          <span className="font-medium">{typeName || tx('Sin nombre')}</span>
          <span>{tx('Cat {{n}}', { n: f.severity ?? '—' })}</span>
          <span className="text-ink-muted">{f.section ?? '—'}</span>
          {location ? <span className="text-ink-muted">{location.code}</span> : null}
        </label>
        {thumbs[f.capturePath] ? (
          <img src={thumbs[f.capturePath]} alt={tx('Captura del hallazgo')} loading="lazy" className="h-12 w-12 rounded-md border border-line-subtle object-cover" />
        ) : null}
        {isSelected && missing.includes('pala') ? (
          <select
            className={SELECT}
            aria-label={tx('Pala del hallazgo {{hallazgo}}', { hallazgo })}
            value={bladeChoice[f.id] ?? ''}
            onChange={(e) => setBladeChoice((prev) => ({ ...prev, [f.id]: e.target.value }))}
          >
            <option value="">{tx('Pala…')}</option>
            {BLADES.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        ) : null}
        {isSelected && missing.includes('aerogenerador') ? (
          <select
            className={SELECT}
            aria-label={tx('Aerogenerador del hallazgo {{hallazgo}}', { hallazgo })}
            value={turbineChoice[f.id] ?? ''}
            onChange={(e) => setTurbineChoice((prev) => ({ ...prev, [f.id]: e.target.value }))}
          >
            <option value="">{tx('Aerogenerador…')}</option>
            {catalogs.turbines.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        ) : null}
        {isSelected && missing.includes('zona') ? (
          <select
            className={SELECT}
            aria-label={tx('Zona del hallazgo {{hallazgo}}', { hallazgo })}
            value={locationChoice[f.id] ?? ''}
            onChange={(e) => setLocationChoice((prev) => ({ ...prev, [f.id]: e.target.value }))}
          >
            <option value="">{tx('Zona…')}</option>
            {locationsFor(f).map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
          </select>
        ) : null}
        {isSelected && missing.includes('categoria') ? (
          <select
            className={SELECT}
            aria-label={tx('Categoría del hallazgo {{hallazgo}}', { hallazgo })}
            value={categoryChoice[f.id] ?? ''}
            onChange={(e) => setCategoryChoice((prev) => ({ ...prev, [f.id]: e.target.value }))}
          >
            <option value="">{tx('Categoría…')}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{tx('Cat {{n}}', { n: c })}</option>)}
          </select>
        ) : null}
      </li>
    );
  };

  const body = () => {
    if (inspectionsError) return <p role="alert" className="rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">{inspectionsError}</p>;
    if (result) return null;
    if (inspections === null) return <p className="text-sm text-ink-muted">{tx('Cargando…')}</p>;
    if (noInspections) return <p className="text-sm text-ink">{tx('Este parque no tiene inspecciones con dron. Captura los daños a mano.')}</p>;
    return (
      <>
        <label className="flex flex-col gap-1 text-sm font-medium text-ink">
          {tx('Inspección')}
          <select className={INPUT} value={inspectionId} disabled={importing || Boolean(result)} onChange={(e) => changeInspection(e.target.value)}>
            {inspections.map((i) => <option key={i.id} value={i.id}>{i.date ? `${i.name} · ${inspectionDate(i.date, locale)}` : i.name}</option>)}
          </select>
        </label>

        {findingsError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">
            <span className="mr-auto">{findingsError}</span>
            <button type="button" className={BTN_SECONDARY} onClick={() => setReloadKey((k) => k + 1)}>{tx('Reintentar')}</button>
          </div>
        ) : null}
        {findings === null && !findingsError ? <p className="text-sm text-ink-muted">{tx('Cargando…')}</p> : null}
        {findings !== null && findings.length === 0 ? (
          <p className="text-sm text-ink">{tx('La inspección no tiene hallazgos de daño.')}</p>
        ) : null}
        {importedCount > 0 ? <p className="text-sm text-ink-muted">{tx('{{n}} hallazgos ya importados', { n: importedCount })}</p> : null}

        {offered.length > 0 ? (
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={selected.size === offered.length}
              onChange={(e) => toggleMany(offered, e.target.checked)}
            />
            {tx('Seleccionar todo')}
          </label>
        ) : null}

        {unmatchedTypes.length > 0 ? (
          <section className="flex flex-col gap-2 rounded-lg border border-line-subtle bg-surface-card p-3" aria-label={tx('Tipos sin equivalencia')}>
            <h3 className="text-sm font-semibold text-ink">{tx('Tipos sin equivalencia')}</h3>
            {unmatchedTypes.map(({ key, name }) => {
              const choice = typeChoice[key] ?? {};
              const label = name || tx('Sin nombre');
              return (
                <div key={key} className="flex flex-wrap items-center gap-2 text-sm text-ink">
                  <span className="mr-auto font-medium">{label}</span>
                  <select
                    className={SELECT}
                    aria-label={tx('Familia para {{tipo}}', { tipo: label })}
                    value={choice.family ?? ''}
                    onChange={(e) => setType(key, { family: e.target.value, typeId: '' })}
                  >
                    <option value="">{tx('Familia…')}</option>
                    {catalogs.families.map((fam) => <option key={fam.code} value={fam.code}>{fam.name}</option>)}
                  </select>
                  <select
                    className={SELECT}
                    aria-label={tx('Tipo para {{tipo}}', { tipo: label })}
                    value={choice.typeId ?? ''}
                    disabled={!choice.family}
                    onChange={(e) => setType(key, { typeId: e.target.value })}
                  >
                    <option value="">{tx('Tipo…')}</option>
                    {catalogs.types.filter((t) => t.familyCode === choice.family).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
              );
            })}
          </section>
        ) : null}

        {groups.map((g) => (
          <section key={g.key} className="flex flex-col gap-1" aria-label={tx('Aerogenerador {{nombre}}', { nombre: g.name })}>
            <h3 className="text-sm font-semibold text-ink">{tx('Aerogenerador {{nombre}}', { nombre: g.name })}</h3>
            {g.blades.map(({ blade, rows }) => (
              <div key={blade} className="rounded-md border border-line-subtle px-3">
                <label className="flex items-center gap-2 pt-2 text-sm font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={rows.every((f) => selected.has(f.id))}
                    aria-label={tx('Seleccionar pala {{pala}} de {{nombre}}', { pala: blade || '—', nombre: g.name })}
                    onChange={(e) => toggleMany(rows, e.target.checked)}
                  />
                  {tx('Pala {{pala}}', { pala: blade || '—' })}
                </label>
                <ul className="divide-y divide-line-subtle">{rows.map(renderRow)}</ul>
              </div>
            ))}
          </section>
        ))}
      </>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !importing) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tx('Importar de la inspección')}</DialogTitle>
          <DialogDescription>{tx('Elige los hallazgos de la inspección con dron que serán daños del proyecto.')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {body()}
          {error ? <p role="alert" className="rounded-md border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">{error}</p> : null}
          {result ? (
            <p role="status" className="text-sm text-ink">{tx('{{n}} daños importados sin foto de la inspección', { n: result.withoutPhoto })}</p>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          {result ? (
            <button type="button" className={BTN_PRIMARY} onClick={onClose}>{tx('Cerrar')}</button>
          ) : (
            <>
              <button type="button" className={BTN_SECONDARY} disabled={importing} onClick={onClose}>{tx('Cancelar')}</button>
              {noInspections ? null : (
                <button type="button" className={BTN_PRIMARY} disabled={!canImport} onClick={submit}>
                  {importing ? tx('Importando…') : tx('Importar ({{n}})', { n: selectedFindings.length })}
                </button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ImportFindingsDialog;
