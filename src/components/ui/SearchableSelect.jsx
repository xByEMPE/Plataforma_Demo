import React, { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { INPUT } from '@/lib/classes';
import { cn } from '@/lib/utils';

/** Minúsculas, sin acentos y recortado: base de la búsqueda por subcadena. */
export const normalize = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Lista desplegable con búsqueda (combobox con lista). Sustituye a un `<select>` nativo cuando hay muchas opciones.
 * El `id` queda en el campo, así que una `<label htmlFor>` sigue funcionando.
 * @param {{
 *   id: string, value: string, options: Array<{ value: string, label: string }>, onChange: (value: string) => void,
 *   placeholder?: string, disabled?: boolean, describedBy?: string,
 * }} props
 */
const SearchableSelect = ({ id, value, options, onChange, placeholder, disabled = false, describedBy }) => {
  useTranslation();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(false); // el usuario escribió: solo entonces se filtra
  const [active, setActive] = useState(-1);

  const selectedLabel = options.find((o) => o.value === value)?.label ?? '';
  const shown = useMemo(() => {
    if (!dirty) return options;
    const q = normalize(query);
    return options.filter((o) => normalize(o.label).includes(q));
  }, [options, dirty, query]);

  const close = () => {
    setOpen(false);
    setDirty(false);
    setQuery('');
    setActive(-1);
  };
  const pick = (option) => {
    onChange(option.value);
    close();
  };
  const optionId = (i) => `${listId}-opt-${i}`;

  // La opción resaltada con el teclado debe verse aunque la lista tenga scroll.
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-opt-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open, listId]);

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(0);
      } else setActive((a) => Math.min(a + 1, shown.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        if (shown[active]) pick(shown[active]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        close();
      }
    }
  };

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 && shown[active] ? optionId(active) : undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        placeholder={placeholder}
        value={dirty ? query : selectedLabel}
        className={INPUT}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onChange={(e) => {
          setQuery(e.target.value);
          setDirty(true);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul
        id={listId}
        role="listbox"
        hidden={!open}
        // mousedown (no click) en toda la lista: el campo no pierde el foco al elegir ni al arrastrar la barra de scroll
        onMouseDown={(e) => e.preventDefault()}
        className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border border-line-subtle bg-surface-card py-1 shadow-lg"
      >
        {open && shown.length === 0 ? (
          <li role="presentation" className="px-3 py-2 text-sm text-ink-muted">
            {tx('Sin coincidencias')}
          </li>
        ) : null}
        {open &&
          shown.map((o, i) => (
            <li
              key={o.value}
              id={optionId(i)}
              role="option"
              aria-selected={o.value === value}
              data-value={o.value}
              onClick={() => pick(o)}
              className={cn(
                'cursor-pointer px-3 py-2 text-sm text-ink',
                i === active && 'bg-brand/10',
                o.value === value && 'font-semibold',
              )}
            >
              {o.label}
            </li>
          ))}
      </ul>
    </div>
  );
};

export default SearchableSelect;
