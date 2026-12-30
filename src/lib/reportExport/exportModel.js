// Modelo de exportación (puro): convierte un reporte diario o una semana en el modelo normalizado que imprimen
// los escritores de PDF y de Excel. Sin base de datos, sin librerías de documento y sin interfaz.
// Horas-persona = tiempo del reporte × integrantes de la cuadrilla de ese día. Todo texto pasa por el traductor `t`.
import { tx } from '@/i18n/tx';
import { DEFAULT_TIME_ZONE } from '@/data/repositories/projectWorkday';
import { KIND_LABEL, MILESTONE_LABEL, REASON_LABEL } from '@/pages/operations/reports/reportLabels';
import { EXPORT_TEXTS as T } from './exportTexts';

const DASH = '—';
const FORBIDDEN_FILE = /[\\/:*?"<>|]/g;
const FORBIDDEN_SHEET = /[[\]:*?/\\]/g;
const SHEET_MAX = 31;

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const pad2 = (n) => String(n).padStart(2, '0');

/** Minutos → 'HH:MM' (las horas pueden pasar de 24: '110:01'); sin dato → '—'. */
export const hhmm = (minutes) => {
  if (!isNum(minutes)) return DASH;
  const total = Math.round(minutes);
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
};

/** Segundos → 'HH:MM:SS' ('27:34:06'); sin dato → '—'. */
export const hhmmss = (seconds) => {
  if (!isNum(seconds)) return DASH;
  const total = Math.round(seconds);
  return `${pad2(Math.floor(total / 3600))}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`;
};

/** Texto → nombre de archivo sin `/ \ : * ? " < > |` (sin extensión). */
export const safeFileName = (text) => {
  const clean = String(text ?? '').replace(FORBIDDEN_FILE, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return clean || 'Reporte';
};

/** Nombre de hoja de Excel: ≤ 31 caracteres, sin `[]:*?/\`, único en el libro (sin distinguir mayúsculas) con « (2)», « (3)»…; lo registra en `used`. */
export const sheetName = (text, used) => {
  const base = String(text ?? '').replace(FORBIDDEN_SHEET, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').trim() || 'Hoja';
  const taken = new Set([...used].map((n) => String(n).toLowerCase()));
  let name = base.slice(0, SHEET_MAX).trim();
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) {
    const suffix = ` (${n})`;
    name = `${base.slice(0, SHEET_MAX - suffix.length).trim()}${suffix}`;
  }
  used.add(name);
  return name;
};

const validZone = (timeZone) => {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone }).format(0);
    return timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
};
const zoneOf = (timeZone) => validZone(timeZone || DEFAULT_TIME_ZONE);

const toDate = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** Instante → 'HH:MM:SS' en la zona del reporte; sin dato → '—'. */
const clockIn = (iso, timeZone) => {
  const d = toDate(iso);
  if (!d) return DASH;
  return new Intl.DateTimeFormat('en-GB', { timeZone: zoneOf(timeZone), hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(d);
};

/** 'YYYY-MM-DD' → 'DD/MM/YYYY'. */
const dmy = (key) => {
  const [y, m, d] = String(key ?? '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : DASH;
};

/** Instante → 'DD/MM/YYYY' en la zona indicada; sin dato → '—'. */
const dateIn = (iso, timeZone) => {
  const d = toDate(iso);
  return d ? new Intl.DateTimeFormat('en-GB', { timeZone: zoneOf(timeZone), day: '2-digit', month: '2-digit', year: 'numeric' }).format(d) : DASH;
};

/** Segundos de un tramo: de sus instantes (el ejemplo necesita segundos); si faltan, de `minutes`. */
const secondsOf = (s) => {
  const a = toDate(s.startedAt)?.getTime();
  const b = toDate(s.endedAt)?.getTime();
  if (a != null && b != null && b >= a) return Math.round((b - a) / 1000);
  return isNum(s.minutes) ? s.minutes * 60 : 0;
};

const text = (value) => (value == null || String(value).trim() === '' ? DASH : String(value));
const times = (sec, n) => (isNum(sec) ? sec * n : null);

const standbyKey = (reason) => (reason === 'CLIENTE' ? 'clientSec' : reason === 'CLIMA' ? 'weatherSec' : 'otherSec');

/** Columna de horas a la que va un tramo: la misma regla que private.hour_component de la base (hrs_01_ajustes_de_horas.sql). */
const hourComponent = (kind, bucket) => {
  if (kind === 'COMIDA' || bucket === 'NO_COMPUTABLE') return 'nonComputable';
  if (bucket === 'HORAS_EXTRAS') return 'overtime';
  if (bucket === 'STANDBY_FUERA_JORNADA') return 'offworkdayStandby';
  return { TRASLADO: 'travel', TRABAJO: 'work', STANDBY: 'standby' }[kind] ?? 'nonComputable';
};

/** Cronología (una fila por tramo; TRABAJO consecutivo con igual actividad y torre se funde) y totales del equipo en segundos. */
const readSegments = (segments, timeZone, t) => {
  const rows = [];
  const sums = { travelSec: 0, workSec: 0, overtimeSec: 0 };
  const standby = { clientSec: 0, weatherSec: 0, otherSec: 0 };
  let workKey = null; // clave de la última fila si fue TRABAJO
  for (const s of segments) {
    const sec = secondsOf(s);
    const part = hourComponent(s.kind, s.bucket);
    const wtg = text(s.turbine ?? null);
    const start = clockIn(s.startedAt, timeZone);
    const end = clockIn(s.endedAt, timeZone);
    const travel = part === 'travel' ? sec : 0;
    const work = part === 'work' ? sec : 0;
    const overtime = part === 'overtime' ? sec : 0;
    sums.travelSec += travel;
    sums.workSec += work;
    sums.overtimeSec += overtime;
    if (part === 'standby' || part === 'offworkdayStandby') standby[standbyKey(s.standbyReason)] += sec;

    if (s.kind === 'TRABAJO') {
      const key = `${s.activity ?? ''}|${s.turbine ?? ''}`;
      if (workKey === key) {
        const last = rows[rows.length - 1];
        last.end = end;
        last.workSec += work;
        last.overtimeSec += overtime;
      } else {
        rows.push({ start, end, activity: s.activity ?? t(KIND_LABEL.TRABAJO), wtg, travelSec: null, workSec: work, overtimeSec: overtime });
      }
      workKey = key;
      continue;
    }
    workKey = null;
    if (s.kind === 'TRASLADO') {
      rows.push({ start, end, activity: s.activity ?? t(KIND_LABEL.TRASLADO), wtg, travelSec: part === 'travel' ? travel : null, workSec: null, overtimeSec: part === 'overtime' ? overtime : null });
      continue;
    }
    const reason = s.kind === 'STANDBY' && s.standbyReason ? ` - ${t(REASON_LABEL[s.standbyReason] ?? s.standbyReason)}` : '';
    rows.push({ start, end, activity: s.activity ?? `${t(KIND_LABEL[s.kind] ?? String(s.kind ?? ''))}${reason}`, wtg, travelSec: null, workSec: null, overtimeSec: null });
  }
  return { rows, sums, standby };
};

const distinct = (list) => [...new Set(list.filter(Boolean))];

const photoCaption = (photo, milestones, t) => {
  if (photo.milestone) {
    const found = milestones.find((m) => m.code === photo.milestone && m.at === photo.at) ?? milestones.find((m) => m.code === photo.milestone);
    const label = t(MILESTONE_LABEL[photo.milestone] ?? photo.milestone);
    return found?.turbine ? `${label} - ${found.turbine}` : label;
  }
  return photo.comment ? String(photo.comment) : t(T.PHOTO);
};

const progressText = (progress, t) => {
  const num = (n) => (isNum(Number(n)) ? Number(n) : 0);
  const [done, total, worked] = [num(progress.done), num(progress.total), num(progress.worked)];
  const pct = total > 0 ? (done / total) * 100 : 0;
  return t(T.SHEET_PROGRESS_VALUE, { pct: pct.toFixed(2), done, total, worked });
};

/**
 * Reporte diario (forma de `getDailyReport`) + ficha del proyecto → modelo del PDF/Excel diario.
 * `concepts` y `grandTotals` son horas-persona (× técnicos del día); `totals` es del equipo; cada miembro recibe los segundos del equipo.
 * Extras respecto al contrato mínimo: `isoDate`, `team.id`, `standbySec` (horas-persona por motivo) y `technicians.count` para el semanal.
 */
export const buildDailyExport = ({ report, sheet, t = tx }) => {
  const timeZone = report.timeZone ?? sheet?.timeZone ?? null;
  const segments = report.segments ?? [];
  const crew = report.crew ?? [];
  const milestones = report.milestones ?? [];
  const count = crew.length || Math.max(1, Number(report.technicianCount) || 0);

  const read = readSegments(segments, timeZone, t);
  // Solo un reporte CERRADO con totales muestra horas; abierto o sin totales deja las horas nulas («—»), la cronología sí se muestra.
  const hasHours = report.status === 'CLOSED' && Boolean(report.totals);
  let totals = { travelSec: null, workSec: null, overtimeSec: null };
  if (hasHours) {
    totals = segments.length > 0
      ? read.sums
      : { travelSec: times(report.totals.travel, 60), workSec: times(report.totals.work, 60), overtimeSec: times(report.totals.overtime, 60) };
  }
  const grandTotals = { travelSec: times(totals.travelSec, count), workSec: times(totals.workSec, count), overtimeSec: times(totals.overtimeSec, count) };
  const standbySec = hasHours
    ? { clientSec: read.standby.clientSec * count, weatherSec: read.standby.weatherSec * count, otherSec: read.standby.otherSec * count }
    : { clientSec: null, weatherSec: null, otherSec: null };

  const leader = (crew.find((c) => c.isLeader) ?? crew[0])?.name ?? DASH;
  const towers = distinct([...segments.map((s) => s.turbine), ...milestones.map((m) => m.turbine)]).join(', ') || DASH;
  const teamName = report.teamName ?? null;
  const date = dmy(report.date);

  const rows = [
    [T.SHEET_PROJECT, text(sheet?.name ?? report.projectName)],
    [T.SHEET_CLIENT, text(sheet?.clientName)],
    [T.SHEET_CLIENT_CONTACT, text(sheet?.clientContactName)],
    [T.SHEET_DATE, date],
    [T.SHEET_PARK, text(sheet?.parkName)],
    [T.SHEET_SERVICE, text(sheet?.serviceName)],
    [T.SHEET_TOWERS, towers],
    [T.SHEET_CATEGORY, text(sheet?.category)],
    [T.SHEET_ACCESS, text(sheet?.accessMethod)],
    ...(sheet?.progress ? [[T.SHEET_PROGRESS, progressText(sheet.progress, t)]] : []),
    [T.SHEET_TOOLS, text(sheet?.toolsOwnership)],
    [T.SHEET_LEADER, leader],
    [T.SHEET_SUPERVISOR, text(sheet?.supervisorName)],
  ].map(([label, value]) => [t(label), value]);

  const signature = report.signature
    ? { date: dateIn(report.signature.at, timeZone), signer: text(report.signature.name), url: report.signature.url ?? null }
    : null;

  return {
    fileBase: safeFileName(`${t(T.DAILY_TITLE)} ${report.projectCode ?? sheet?.code ?? ''} ${String(report.date ?? '').slice(0, 10)} ${teamName ?? ''}`),
    date,
    isoDate: String(report.date ?? '').slice(0, 10),
    projectName: text(report.projectName ?? sheet?.name),
    team: { id: report.teamId ?? null, name: text(teamName), leader },
    concepts: grandTotals,
    operation: { park: text(sheet?.parkName), service: text(sheet?.serviceName), leader, towers },
    sheetRows: rows,
    chronology: read.rows,
    technicians: { count, names: crew.map((c) => c.name) },
    totals,
    grandTotals,
    standbySec,
    photos: (report.photos ?? []).map((p) => ({ url: p.url ?? null, caption: photoCaption(p, milestones, t) })),
    signature,
    flags: { open: report.status === 'OPEN', noTotals: !report.totals },
    members: crew.map((c) => ({ id: c.id ?? null, name: c.name, ...totals, totalSec: hasHours ? totals.travelSec + totals.workSec + totals.overtimeSec : null })),
  };
};

const MINUTE_KEYS = ['travelMin', 'workMin', 'overtimeMin', 'standbyClientMin', 'standbyWeatherMin', 'standbyOtherMin'];
const zeroMinutes = () => Object.fromEntries([...MINUTE_KEYS, 'totalMin'].map((k) => [k, 0]));
const addMinutes = (target, source) => {
  for (const k of MINUTE_KEYS) target[k] += source[k] ?? 0;
  target.totalMin = target.travelMin + target.workMin + target.overtimeMin;
  return target;
};
const sec2min = (sec) => (isNum(sec) ? Math.round(sec / 60) : null);

/**
 * Minutos de un día. `team` son los del equipo (segundos redondeados a minuto una sola vez); `person` = team × integrantes.
 * Un día sin horas (abierto o sin totales) devuelve null: su fila muestra «—» y no suma.
 */
const dayMinutes = (d) => {
  if (!isNum(d.totals.workSec)) return null;
  const count = d.technicians.count;
  const team = {
    travelMin: sec2min(d.totals.travelSec),
    workMin: sec2min(d.totals.workSec),
    overtimeMin: sec2min(d.totals.overtimeSec),
    standbyClientMin: sec2min(d.standbySec.clientSec / count),
    standbyWeatherMin: sec2min(d.standbySec.weatherSec / count),
    standbyOtherMin: sec2min(d.standbySec.otherSec / count),
  };
  const person = Object.fromEntries(MINUTE_KEYS.map((k) => [k, team[k] * count]));
  return { team, person };
};

const EMPTY_CELLS = Object.fromEntries(MINUTE_KEYS.map((k) => [k, null]));

const bySort = (a, b) => a.isoDate.localeCompare(b.isoDate) || a.team.name.localeCompare(b.team.name);

/**
 * Semana (forma de `getWeek`) + `DailyExport` de cada reporte → modelo del PDF/Excel semanal, en horas-persona (minutos enteros).
 * Cada celda del día = minutos del equipo (redondeados) × integrantes; cada integrante recibe los minutos del equipo de ese día;
 * todos los totales son sumas de esas celdas enteras. Equipos separados por id (o por nombre si falta); integrantes por id (o nombre).
 */
export const buildWeeklyExport = ({ week, dailies, sheet, t = tx }) => {
  const sorted = [...dailies].sort(bySort);
  const teamsMap = new Map();
  for (const d of sorted) {
    const key = d.team.id ?? `name:${d.team.name}`;
    if (!teamsMap.has(key)) teamsMap.set(key, { name: d.team.name, dailies: [] });
    teamsMap.get(key).dailies.push(d);
  }

  const teams = [...teamsMap.values()].sort((a, b) => a.name.localeCompare(b.name)).map(({ name, dailies: days }) => {
    const totals = zeroMinutes();
    const members = new Map();
    let pendingDays = 0;
    const rows = days.map((d) => {
      const minutes = dayMinutes(d);
      if (!minutes) pendingDays += 1;
      else addMinutes(totals, minutes.person);
      for (const person of d.members) {
        const key = person.id ?? `name:${person.name}`;
        const entry = members.get(key) ?? { name: person.name, days: [], ...zeroMinutes() };
        members.set(key, entry);
        entry.days.push(d.date);
        if (minutes) addMinutes(entry, minutes.team);
      }
      return { date: d.date, wtgs: d.operation.towers, technicians: d.technicians.count, ...(minutes?.person ?? EMPTY_CELLS) };
    });
    const leaders = distinct(days.map((d) => d.team.leader).filter((l) => l !== DASH));
    return {
      name, leader: leaders[0] ?? DASH, rows, totals, pendingDays,
      members: [...members.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  });

  const projectTotals = teams.length > 1 ? teams.reduce((acc, team) => addMinutes(acc, team.totals), zeroMinutes()) : null;
  const leaders = distinct(teams.map((team) => team.leader).filter((l) => l !== DASH));
  const project = week.project ?? {};
  const rows = [
    [T.WEEKLY_SHEET_PROJECT, text(sheet?.name ?? project.name)],
    [T.SHEET_CLIENT, text(sheet?.clientName)],
    [T.SHEET_SUPERVISOR, text(sheet?.supervisorName)],
    [T.OPERATION_PARK, text(sheet?.parkName)],
    [T.OPERATION_SERVICE, text(sheet?.serviceName)],
    [T.SHEET_LEADER, leaders.join(', ') || DASH],
  ].map(([label, value]) => [t(label), value]);
  const timeZone = project.timeZone ?? sheet?.timeZone ?? null;

  return {
    fileBase: safeFileName(`${t('Reporte semanal')} ${project.code ?? sheet?.code ?? ''} ${week.weekStart}`),
    rangeLabel: `${dmy(week.weekStart)} — ${dmy(week.weekEnd)}`,
    sheetRows: rows,
    signed: week.status?.signed ? { signer: text(week.status.signerName), date: dateIn(week.status.signedAt, timeZone) } : null,
    teams,
    projectTotals,
    hasStandbyOther: teams.some((team) => team.totals.standbyOtherMin > 0),
    dailies: sorted,
  };
};
