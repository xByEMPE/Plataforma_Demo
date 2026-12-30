// Hojas de Excel (puro): convierte el modelo de exportación de un diario o de una semana en filas de celdas simples
// (texto, número o null), sin tocar ninguna librería de Excel. `bold` lista las filas (índice desde 0) que van en negritas.
// Las horas van como texto `HH:MM` (no como fracción de día) para coincidir con el PDF. Todo rótulo pasa por el traductor `t`.
import { tx } from '@/i18n/tx';
import { hhmm, sheetName } from './exportModel';
import { EXPORT_TEXTS as T } from './exportTexts';

const DASH = '—';
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

const newSheet = (name) => {
  const rows = [];
  const bold = [];
  return {
    name,
    rows,
    bold,
    add: (row, isBold = false) => {
      if (isBold) bold.push(rows.length);
      rows.push(row);
    },
    blank: () => rows.push([]),
    done: () => ({ name, rows, bold }),
  };
};

/** Segundos → minutos enteros (una sola vez); sin dato → null. */
const toMin = (sec) => (isNum(sec) ? Math.round(sec / 60) : null);
/** Minutos → 'HH:MM'; null → '—'. */
const hm = (min) => hhmm(min);

// ---------- diario ----------

const CHRONOLOGY_COLUMNS = [T.COL_START, T.COL_END, T.COL_ACTIVITY, T.COL_WTG, T.COL_TRAVEL, T.COL_WORK, T.COL_OVERTIME];

/**
 * DailyExport → una hoja con el nombre del equipo: título y ficha, cronología, «Total» (equipo) y «Total Gral.» (× técnicos del día)
 * y, con 2 o más integrantes, el bloque «Horas por integrante». Horas-persona en minutos enteros: Total Gral. = Total × técnicos
 * = suma de los integrantes.
 */
export const dailySheets = (model, t = tx) => {
  const s = newSheet(sheetName(model.team.name, new Set()));
  const count = model.technicians.count;
  const team = { travel: toMin(model.totals.travelSec), work: toMin(model.totals.workSec), overtime: toMin(model.totals.overtimeSec) };
  const times = (min) => (isNum(min) ? min * count : null);

  s.add([t(T.DAILY_HEADER)], true);
  s.add([t(T.DAILY_TITLE), model.date], true);
  model.sheetRows.forEach((row) => s.add(row));
  s.add([t(T.TEAM_LABEL), model.team.name]);
  s.add([t(T.TECHNICIANS_COUNT), count]);
  if (model.flags.open) s.add([t(T.FLAG_OPEN)], true);
  if (model.flags.noTotals) s.add([t(T.FLAG_NO_TOTALS)], true);

  s.blank();
  s.add([t(T.SECTION_CHRONOLOGY)], true);
  s.add(CHRONOLOGY_COLUMNS.map((c) => t(c)), true);
  const cell = (sec) => (isNum(sec) ? hm(toMin(sec)) : null);
  model.chronology.forEach((r) => s.add([r.start, r.end, r.activity, r.wtg, cell(r.travelSec), cell(r.workSec), cell(r.overtimeSec)]));
  s.add([t(T.TOTAL), null, null, null, hm(team.travel), hm(team.work), hm(team.overtime)], true);
  s.add([t(T.GRAND_TOTAL), null, null, null, hm(times(team.travel)), hm(times(team.work)), hm(times(team.overtime))], true);

  if (model.members.length >= 2) {
    s.blank();
    s.add([t(T.EXCEL_BY_MEMBER)], true);
    s.add([t(T.EXCEL_FULL_NAME), t(T.CONCEPT_TRAVEL), t(T.CONCEPT_WORK), t(T.CONCEPT_OVERTIME), t(T.TOTAL)], true);
    model.members.forEach((m) => {
      const [travel, work, overtime] = [toMin(m.travelSec), toMin(m.workSec), toMin(m.overtimeSec)];
      s.add([m.name, hm(travel), hm(work), hm(overtime), isNum(m.totalSec) ? hm(travel + work + overtime) : DASH]);
    });
  }
  return [s.done()];
};

// ---------- semanal ----------

/** Columnas de horas del concentrado semanal: [clave en el modelo, texto del encabezado]. «Standby otros» solo si hay minutos. */
const hourColumns = (hasStandbyOther) => [
  ['travelMin', T.WEEKLY_COL_TRAVEL],
  ['workMin', T.WEEKLY_COL_WORK],
  ['overtimeMin', T.WEEKLY_COL_OVERTIME],
  ['standbyClientMin', T.WEEKLY_COL_STANDBY_CLIENT],
  ['standbyWeatherMin', T.WEEKLY_COL_STANDBY_WEATHER],
  ...(hasStandbyOther ? [['standbyOtherMin', T.WEEKLY_COL_STANDBY_OTHER]] : []),
];

const summaryHeader = (columns, t) => [T.WEEKLY_COL_DATE, T.WEEKLY_COL_WTGS, T.WEEKLY_COL_TECHNICIANS].map((c) => t(c)).concat(columns.map(([, label]) => t(label)));

const pendingNote = (n, t) => [t(T.EXCEL_PENDING_DAYS, { n })];

/** Encabezado común de cada hoja: títulos, ficha de la semana y marca de semana sin firmar. */
const addHeading = (s, model, t) => {
  s.add([t(T.WEEKLY_HEADER)], true);
  s.add([t(T.WEEKLY_TITLE, { range: model.rangeLabel })], true);
  model.sheetRows.forEach((row) => s.add(row));
  if (!model.signed) s.add([t(T.WEEK_UNSIGNED)], true);
};

/** Concentrado por día: una fila por fecha, el bloque de totales y la nota de días pendientes. */
const addSummary = (s, { title, rows, totals, pendingDays }, columns, t) => {
  s.blank();
  s.add([title], true);
  s.add(summaryHeader(columns, t), true);
  rows.forEach((r) => s.add([r.date, r.wtgs, r.technicians, ...columns.map(([key]) => hm(r[key]))]));
  if (totals) {
    s.add([t(T.WEEKLY_TOTALS), null, null, ...columns.map(([key]) => hm(totals[key]))], true);
    if (pendingDays > 0) s.add(pendingNote(pendingDays, t));
  }
};

/** Suma de las celdas de los equipos por fecha (un día sin horas en un equipo no suma; sin horas en ninguno queda null). */
const projectRows = (teams, columns) => {
  const byDate = new Map();
  for (const team of teams) {
    for (const r of team.rows) {
      const acc = byDate.get(r.date) ?? { date: r.date, wtgs: [], technicians: 0, ...Object.fromEntries(columns.map(([key]) => [key, null])) };
      byDate.set(r.date, acc);
      if (r.wtgs !== DASH) acc.wtgs.push(...String(r.wtgs).split(', '));
      acc.technicians += r.technicians;
      for (const [key] of columns) if (isNum(r[key])) acc[key] = (acc[key] ?? 0) + r[key];
    }
  }
  return [...byDate.values()]
    .sort((a, b) => a.date.split('/').reverse().join('').localeCompare(b.date.split('/').reverse().join('')))
    .map((r) => ({ ...r, wtgs: [...new Set(r.wtgs)].join(', ') || DASH }));
};

/** 'DD/MM/YYYY' → 'DD/MM'. */
const dayMonth = (date) => String(date).slice(0, 5);

/**
 * WeeklyExport → con 2+ equipos, la hoja «Concentrado» (total del proyecto por día) y luego una hoja por equipo con su
 * concentrado, «Totales semanales» y, con 2+ integrantes, «Horas por integrante» con sus días. Sin reportes, solo «Concentrado».
 */
export const weeklySheets = (model, t = tx) => {
  const used = new Set();
  const columns = hourColumns(model.hasStandbyOther);
  const sheets = [];

  if (model.teams.length !== 1) {
    const s = newSheet(sheetName(t(T.SECTION_SUMMARY), used));
    addHeading(s, model, t);
    if (model.teams.length > 0) {
      addSummary(s, {
        title: t(T.SECTION_PROJECT_SUMMARY),
        rows: projectRows(model.teams, columns),
        totals: model.projectTotals,
        pendingDays: model.teams.reduce((sum, team) => sum + team.pendingDays, 0),
      }, columns, t);
    }
    sheets.push(s.done());
  }

  for (const team of model.teams) {
    const s = newSheet(sheetName(team.name, used));
    addHeading(s, model, t);
    s.add([t(T.TEAM_LABEL), team.name]);
    addSummary(s, { title: t(T.SECTION_SUMMARY), rows: team.rows, totals: team.totals, pendingDays: team.pendingDays }, columns, t);

    if (team.members.length >= 2) {
      s.blank();
      s.add([t(T.EXCEL_BY_MEMBER)], true);
      s.add([t(T.EXCEL_FULL_NAME), t(T.EXCEL_DAYS_PRESENT), ...columns.map(([, label]) => t(label)), t(T.TECHNICIAN_TOTAL)], true);
      team.members.forEach((m) => s.add([m.name, m.days.map(dayMonth).join(', '), ...columns.map(([key]) => hm(m[key])), hm(m.totalMin)]));
    }
    sheets.push(s.done());
  }
  return sheets;
};
