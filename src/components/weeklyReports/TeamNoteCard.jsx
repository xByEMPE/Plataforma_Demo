import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { BTN_PRIMARY, FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { shortDateIn } from './weekLabels';

const TEXTAREA = cn(
  'min-h-24 w-full rounded-md border border-line-subtle bg-surface-card p-3 text-base text-ink placeholder:text-ink-muted sm:text-sm',
  'disabled:cursor-not-allowed disabled:opacity-60', FOCUS_RING,
);

/** Nota semanal de un equipo en solo lectura: la nota, si detiene el trabajo y cuándo se escribió. */
const ReadOnlyNote = ({ note, timeZone }) => (
  <>
    {note.note ? (
      <>
        <p className="whitespace-pre-wrap break-words text-sm text-ink">{note.note}</p>
        {note.stopsWork && <p className="text-sm font-medium text-status-alert">{tx('Detiene el trabajo')}</p>}
        {note.writtenAt && <p className="text-xs text-ink-muted">{tx('Escrita el {{fecha}}', { fecha: shortDateIn(note.writtenAt, timeZone) })}</p>}
      </>
    ) : (
      <p className="text-sm text-ink-muted">{tx('Sin nota')}</p>
    )}
  </>
);

/** Formulario de la nota de un equipo: texto, casilla «detiene el trabajo» y guardar. */
const NoteForm = ({ note, onSave }) => {
  const id = useId();
  const [text, setText] = useState(note.note ?? '');
  const [stopsWork, setStopsWork] = useState(Boolean(note.stopsWork));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const edit = (setter) => (value) => { setter(value); setSaved(false); setError(''); };
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave({ note: text.trim(), stopsWork });
      setSaved(true);
    } catch (e) {
      setError(e?.message || tx('No se pudo guardar la nota.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <label htmlFor={`${id}-nota`} className="sr-only">{tx('Nota de {{equipo}}', { equipo: note.teamName })}</label>
      <textarea id={`${id}-nota`} className={TEXTAREA} value={text} disabled={saving} onChange={(e) => edit(setText)(e.target.value)} />
      <label htmlFor={`${id}-detiene`} className="flex min-h-11 items-center gap-2 text-sm text-ink">
        <input
          id={`${id}-detiene`} type="checkbox" className="h-5 w-5 shrink-0 accent-brand" checked={stopsWork} disabled={saving}
          onChange={(e) => edit(setStopsWork)(e.target.checked)}
        />
        {tx('Esta nota detiene el trabajo')}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BTN_PRIMARY} disabled={saving || !text.trim()} onClick={save}>
          {saving ? tx('Guardando…') : tx('Guardar')}
        </button>
        {saved && <p role="status" className="text-sm text-status-done">{tx('Nota guardada')}</p>}
      </div>
      {error && <p role="alert" className="text-sm text-error-text">{error}</p>}
    </div>
  );
};

/**
 * Nota semanal de un equipo.
 * @param {{ note: { teamName: string, note: string|null, stopsWork: boolean, writtenAt: string|null }, editable: boolean, onSave: (v: { note: string, stopsWork: boolean }) => Promise<void>, timeZone?: string|null }} props
 */
const TeamNoteCard = ({ note, editable, onSave, timeZone }) => {
  useTranslation();
  return (
    <section aria-label={note.teamName} className="space-y-2 rounded-lg border border-line-subtle bg-surface p-3">
      <h4 className="break-words text-sm font-semibold text-ink">{note.teamName}</h4>
      {editable ? <NoteForm note={note} onSave={onSave} /> : <ReadOnlyNote note={note} timeZone={timeZone} />}
    </section>
  );
};

export default TeamNoteCard;
