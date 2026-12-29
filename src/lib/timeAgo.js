import { tx } from '@/i18n/tx';

/** Antigüedad corta de una fecha ISO: «hace un momento», «hace 12 min», «hace 5 h», «hace 3 d». Fecha inválida → ''. */
export const ageLabel = (iso, now = new Date()) => {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const minutes = Math.floor((now.getTime() - then) / 60_000);
  if (minutes < 1) return tx('hace un momento');
  if (minutes < 60) return tx('hace {{n}} min', { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tx('hace {{n}} h', { n: hours });
  return tx('hace {{n}} d', { n: Math.floor(hours / 24) });
};
