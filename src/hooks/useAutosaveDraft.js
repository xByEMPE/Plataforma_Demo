import { useCallback, useEffect, useRef, useState } from 'react';

const PREFIX = 'vnd-draft:';

// Mismo tipo general que el valor inicial (objeto/arreglo/primitivo): evita restaurar un borrador de otra forma.
const sameShape = (a, b) => (Array.isArray(a) ? Array.isArray(b) : typeof a === typeof b && (a === null) === (b === null));

const removeDraft = (key) => {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* sin storage: no hay nada que borrar */
  }
};

// `fingerprint` (opcional): huella de los datos de origen; un borrador con otra huella (o sin ella) es «stale».
const readDraft = (key, initial, version, fingerprint) => {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.version !== version || !('value' in parsed)) return null;
    if (!sameShape(initial, parsed.value)) return null;
    if (fingerprint !== undefined && parsed.fingerprint !== fingerprint) return { stale: true };
    return { value: parsed.value, savedAt: parsed.savedAt ? new Date(parsed.savedAt) : null };
  } catch {
    return null;
  }
};

/**
 * Autoguardado local de un borrador (p. ej. el asistente de Nuevo proyecto). Guarda en localStorage con debounce
 * y recupera al volver a montar. Nunca lanza: sin localStorage, JSON corrupto, otra versión o forma distinta →
 * usa `initial` (y `status` pasa a 'unavailable' si no se puede escribir).
 * Con `fingerprint` (huella de los datos de los que parte el borrador, p. ej. el proyecto en la base) solo se
 * restaura un borrador guardado con esa misma huella; si no coincide se descarta y `recovery` es 'stale'.
 * `recovery`: 'restored' si se recuperó un borrador, 'stale' si se descartó por huella distinta, 'none' si no.
 * @template T
 * @param {string} key
 * @param {T} initial
 * @param {{ version?: number, debounceMs?: number, fingerprint?: string }} [options]
 * @returns {{ value: T, setValue: (next: T | ((prev: T) => T)) => void, savedAt: Date|null, status: 'idle'|'saved'|'unavailable', recovery: 'none'|'restored'|'stale', clear: () => void }}
 */
export const useAutosaveDraft = (key, initial, { version = 1, debounceMs = 400, fingerprint } = {}) => {
  const [state, setState] = useState(() => {
    const draft = readDraft(key, initial, version, fingerprint);
    if (draft?.stale) return { value: initial, savedAt: null, status: 'idle', recovery: 'stale' };
    return draft
      ? { value: draft.value, savedAt: draft.savedAt, status: 'saved', recovery: 'restored' }
      : { value: initial, savedAt: null, status: 'idle', recovery: 'none' };
  });
  const timer = useRef(null);
  const latest = useRef(state.value);
  latest.current = state.value;

  useEffect(() => () => clearTimeout(timer.current), []);
  // Un borrador desactualizado no se conserva: el siguiente guardado lo reemplaza con la huella vigente.
  useEffect(() => {
    if (state.recovery === 'stale') removeDraft(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = useCallback(
    (value) => {
      try {
        const savedAt = new Date();
        localStorage.setItem(PREFIX + key, JSON.stringify({ version, value, savedAt: savedAt.toISOString(), fingerprint }));
        setState((s) => ({ ...s, savedAt, status: 'saved' }));
      } catch {
        setState((s) => ({ ...s, status: 'unavailable' }));
      }
    },
    [key, version, fingerprint],
  );

  const setValue = useCallback(
    (next) => {
      const value = typeof next === 'function' ? next(latest.current) : next;
      latest.current = value;
      setState((s) => ({ ...s, value }));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => persist(value), debounceMs);
    },
    [persist, debounceMs],
  );

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    removeDraft(key);
    latest.current = initial;
    setState({ value: initial, savedAt: null, status: 'idle', recovery: 'none' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { value: state.value, setValue, savedAt: state.savedAt, status: state.status, recovery: state.recovery, clear };
};
