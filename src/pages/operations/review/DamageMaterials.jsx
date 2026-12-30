import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import ZoomablePhoto from '@/components/photos/ZoomablePhoto';
import { fmtDateTime, joinParts, numberRepeats, showQuantity } from './reviewFormat';

const nameOf = (m) => joinParts(m.code, m.name) || tx('Material sin nombre');

/** Texto de cada foto: el material y, si se registró más de una vez, también su lote y su hora. */
const photoLabels = (materials, timeZone) => {
  const names = materials.map(nameOf);
  return numberRepeats(materials.map((m, i) => (
    names.filter((n) => n === names[i]).length > 1
      ? joinParts(names[i], m.lot && `${tx('Lote')}: ${m.lot}`, fmtDateTime(m.at, timeZone))
      : names[i])));
};

const MaterialEntry = ({ material: m, photoLabel, timeZone }) => {
  const name = nameOf(m);
  const where = joinParts(
    !m.process && tx('General'),
    m.process?.number != null && tx('Proceso {{n}}', { n: m.process.number }),
    m.process?.name,
    m.zone && tx('Zona {{zona}}', { zona: m.zone }),
  );
  return (
    <li className="flex gap-3 text-sm">
      <div className="w-24 shrink-0">
        {m.photo ? (
          <ZoomablePhoto src={m.photo.url} alt={photoLabel} description={m.photo.capturedAt ? tx('Foto tomada: {{fecha}}', { fecha: fmtDateTime(m.photo.capturedAt, timeZone) }) : undefined} />
        ) : (
          <p className="flex aspect-square items-center justify-center rounded-md border border-dashed border-line-subtle p-2 text-center text-xs text-ink-muted">{tx('Sin foto')}</p>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-0.5 break-words">
        <p className="font-medium">{name}</p>
        <p className="tabular-nums">{showQuantity(m.quantity)} {m.unit}</p>
        {m.lot ? <p>{tx('Lote')}: {m.lot}</p> : null}
        {m.comment ? <p className="whitespace-pre-line">{tx('Comentario')}: {m.comment}</p> : null}
        {where ? <p className="text-ink-muted">{where}</p> : null}
        <p className="text-ink-muted">{joinParts(m.technician, fmtDateTime(m.at, timeZone))}</p>
      </div>
    </li>
  );
};

/** Materiales del daño: una entrada por consumo, y el total de los que se registraron más de una vez en la misma unidad. */
const DamageMaterials = ({ materials, totals, timeZone }) => {
  useTranslation();
  const labels = photoLabels(materials, timeZone);
  return (
    <section aria-labelledby="materiales-dano" className="space-y-3">
      <h3 id="materiales-dano" className="text-sm font-bold">{tx('Materiales del daño')}</h3>
      {materials.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin materiales registrados')}</p> : (
        <ul aria-labelledby="materiales-dano" className="space-y-3">
          {materials.map((m, i) => <MaterialEntry key={m.id} material={m} photoLabel={labels[i]} timeZone={timeZone} />)}
        </ul>
      )}
      {totals.length > 0 ? (
        <div className="text-sm">
          <h4 id="total-material" className="font-bold">{tx('Total por material')}</h4>
          <ul aria-labelledby="total-material">
            {totals.map((t, i) => <li key={i} className="break-words">{nameOf(t)}: <span className="tabular-nums">{showQuantity(t.quantity)} {t.unit}</span></li>)}
          </ul>
        </div>
      ) : null}
    </section>
  );
};

export default DamageMaterials;
