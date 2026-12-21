import { useEffect, useState } from 'react';
import { getProjectsRepository } from '@/data/repositories/projectsRepository';

/**
 * Avance de los proyectos de una página: una sola consulta por lista de ids, repetida solo cuando los ids cambian
 * (página o filtros), no en cada render. Ante un error registra el fallo y deja el mapa vacío: cada celda queda en
 * «Sin avance registrado» sin romper la lista.
 * @param {string[]} ids
 * @returns {{ progress: Record<string, {done: number, total: number, unit: string, pct: number}|null>, loading: boolean }}
 */
export const useProjectsProgress = (ids) => {
  const key = (ids ?? []).join(',');
  const [state, setState] = useState({ key: '', progress: {} });

  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    getProjectsRepository()
      .getProjectProgress(key.split(','))
      .then((progress) => {
        if (!cancelled) setState({ key, progress: progress ?? {} });
      })
      .catch((error) => {
        console.error('Avance de proyectos:', error);
        if (!cancelled) setState({ key, progress: {} });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const current = state.key === key;
  return { progress: current ? state.progress : {}, loading: Boolean(key) && !current };
};
