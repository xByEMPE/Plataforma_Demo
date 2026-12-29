import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Consulta que se repite al cambiar `key` (o con `retry`). Solo vale la respuesta de la petición vigente: una vieja nunca
 * pisa a una nueva. Con `key` nula no consulta.
 * @returns {{ status: 'idle'|'loading'|'error'|'ready', data: any, previous: any, retry: () => void }} `previous` es lo
 * último que llegó, útil para no vaciar los filtros mientras carga.
 */
export const useLatestQuery = (key, load) => {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ token: null, status: 'idle', data: null });
  const loadRef = useRef(load);
  loadRef.current = load;
  const token = key === null ? null : `${key}#${attempt}`;

  useEffect(() => {
    if (token === null) return undefined;
    let current = true;
    const settle = (next) => current && setResult((prev) => ({ token, data: prev.data, ...next }));
    loadRef.current().then(
      (data) => settle({ status: 'ready', data }),
      () => settle({ status: 'error' }),
    );
    return () => { current = false; };
  }, [token]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const status = token === null ? 'idle' : result.token === token ? result.status : 'loading';
  return { status, data: status === 'ready' ? result.data : null, previous: result.data, retry };
};
