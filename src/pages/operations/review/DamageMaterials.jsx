import React from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import ZoomablePhoto from '@/components/photos/ZoomablePhoto';
import { fmtDateTime, joinParts, show } from './reviewFormat';

const MaterialEntry = ({ material: m, timeZone }) => {
  const name = joinParts(m.code, m.name) || tx('Material sin nombre');
  const where = joinParts(
    m.process && tx('Proceso {{n}}', { n: m.process.number }),
    m.process?.name,
    m.zone && tx('Zona {{zona}}', { zona: m.zone }),
  );
  return (
    <li className="flex gap-3 text-sm">
      <div className="w-24 shrink-0">
        {m.photo ? (
          <ZoomablePhoto src={m.photo.url} alt={name} description={m.photo.capturedAt ? tx('Foto tomada: {{fecha}}', { fecha: fmtDateTime(m.photo.capturedAt, timeZone) }) : undefined} />
        ) : (
          <p className="flex aspect-square items-center justify-center rounded-md border border-dashed border-line-subtle p-2 text-center text-xs text-ink-muted">{tx('Sin foto')}</p>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-0.5 break-words">
        <p className="font-medium">{name}</p>
        <p className="tabular-nums">{show(m.quantity)} {m.unit}</p>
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
  return (
    <section aria-labelledby="materiales-dano" className="space-y-3">
      <h3 id="materiales-dano" className="text-sm font-bold">{tx('Materiales del daño')}</h3>
      {materials.length === 0 ? <p className="text-sm text-ink-muted">{tx('Sin materiales registrados')}</p> : (
        <ul aria-labelledby="materiales-dano" className="space-y-3">
          {materials.map((m) => <MaterialEntry key={m.id} material={m} timeZone={timeZone} />)}
        </ul>
      )}
      {totals.length > 0 ? (
        <div className="text-sm">
          <h4 id="total-material" className="font-bold">{tx('Total por material')}</h4>
          <ul aria-labelledby="total-material">
            {totals.map((t, i) => <li key={i} className="break-words">{joinParts(t.code, t.name) || tx('Material sin nombre')}: <span className="tabular-nums">{show(t.quantity)} {t.unit}</span></li>)}
          </ul>
        </div>
      ) : null}
    </section>
  );
};

export default DamageMaterials;
