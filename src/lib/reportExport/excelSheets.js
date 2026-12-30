// Hojas de Excel (puro): convierte el modelo de exportación de un diario o de una semana en filas de celdas simples
// (texto, número o null), sin tocar ninguna librería de Excel. `bold` lista las filas (índice desde 0) que van en negritas.
// Las horas van como texto `HH:MM` (no como fracción de día) para coincidir con el PDF. Todo rótulo pasa por el traductor `t`.
import { tx } from '@/i18n/tx';
import { hhmm, hhmmss, sheetName } from './exportModel';
import { EXPORT_TEXTS as T } from './exportTexts';
import { hourColumns, dayMonth, projectRows, pendingDaysText } from './weeklyColumns';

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

/** Minutos → 'HH:MM'; null → '—'. */
const hm = (min) => hhmm(min);

// ---------- diario ----------

const CHRONOLOGY_COLUMNS = [T.COL_START, T.COL_END, T.COL_ACTIVITY, T.COL_WTG, T.COL_TRAVEL, T.COL_WORK, T.COL_OVERTIME];

/**
 * DailyExport → una hoja con el nombre del equipo: título y ficha, cronología, «Total» (equipo) y «Total Gral.» (× técnicos del día)
 * y, con 2 o más integrantes, el bloque «Horas por técnico». Las horas van en HH:MM:SS, calculadas en segundos igual que el PDF
 * diario (cada integrante: los segundos del equipo); una columna que no aplica a un renglón queda vacía.
 */
export const dailySheets = (model, t = tx) => {
  const s = newSheet(sheetName(model.team.name, new Set()));
  const count = model.technicians.count;

  s.add([t(T.DAILY_HEADER)], true);
  s.add([t(T.DAILY_TITLE), model.date], true);
  model.sheetRows.forEach((row) => s.add(row));
  s.add([t(T.TEAM_LABEL), model.team.name]);
  s.add([t(T.TECHNICIANS_COUNT), count]);
  if (model.flags.open) s.add([t(T.FLAG_OPEN)], true);
  if (model.flags.incomplete) s.add([t(T.FLAG_INCOMPLETE)], true);
  if (model.flags.noTotals) s.add([t(T.FLAG_NO_TOTALS)], true);

  s.blank();
  s.add([t(T.SECTION_CHRONOLOGY)], true);
  s.add(CHRONOLOGY_COLUMNS.map((c) => t(c)), true);
  const cell = (sec) => (isNum(sec) ? hhmmss(sec) : null);
  model.chronology.forEach((r) => s.add([r.start, r.end, r.activity, r.wtg, cell(r.travelSec), cell(r.workSec), cell(r.overtimeSec)]));
  const keys = ['travelSec', 'workSec', 'overtimeSec'];
  // Dos renglones de pie, en las mismas columnas que la cronología (y que el PDF): «Técnicos» ocupa «Hora fin» + «Actividades».
  const names = model.technicians.names.length ? model.technicians.names.join(', ') : DASH;
  s.add([t(T.TECHNICIANS_COUNT), t(T.FOOTER_TECHNICIANS, { nombres: names }), null, t(T.FOOTER_TOTAL), ...keys.map((k) => hhmmss(model.totals[k]))], true);
  s.add([count, null, null, t(T.FOOTER_GRAND_TOTAL), ...keys.map((k) => hhmmss(model.grandTotals[k]))], true);

  if (model.members.length >= 2) {
    s.blank();
    s.add([t(T.SECTION_TECHNICIANS)], true);
    s.add([t(T.TECHNICIAN_NAME), t(T.CONCEPT_TRAVEL), t(T.CONCEPT_WORK), t(T.CONCEPT_OVERTIME), t(T.TECHNICIAN_TOTAL)], true);
    model.members.forEach((m) => s.add([m.name, ...keys.map((k) => hhmmss(m[k])), isNum(m.totalSec) ? hhmmss(m.totalSec) : DASH]));
  }
  return [s.done()];
};

// ---------- semanal ----------

const summaryHeader = (columns, t) => [T.WEEKLY_COL_DATE, T.WEEKLY_COL_WTGS, T.WEEKLY_COL_TECHNICIANS].map((c) => t(c)).concat(columns.map(([, label]) => t(label)));

const pendingNote = (n, t) => [pendingDaysText(n, t)];

/** Encabezado común de cada hoja: títulos, ficha de la semana y la firma del cliente (o su ausencia). */
const addHeading = (s, model, t) => {
  s.add([t(T.WEEKLY_HEADER)], true);
  s.add([t(T.WEEKLY_TITLE, { range: model.rangeLabel })], true);
  model.sheetRows.forEach((row) => s.add(row));
  if (model.signed) s.add([t(T.WEEK_SIGNATURE), `${model.signed.signer} · ${model.signed.date}`]);
  else s.add([t(T.WEEK_UNSIGNED)], true);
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

/**
 * WeeklyExport → con 2+ equipos, la hoja «Concentrado» (total del proyecto por día) y luego una hoja por equipo con su
 * concentrado, «Totales semanales» y, con 2+ integrantes, «Horas por técnico» con sus días. Sin reportes, solo «Concentrado».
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
      s.add([t(T.SECTION_TECHNICIANS)], true);
      s.add([t(T.TECHNICIAN_NAME), t(T.TECHNICIAN_DAYS), ...columns.map(([, label]) => t(label)), t(T.TECHNICIAN_TOTAL)], true);
      team.members.forEach((m) => s.add([m.name, m.days.map(dayMonth).join(', '), ...columns.map(([key]) => hm(m[key])), hm(m.totalMin)]));
    }
    sheets.push(s.done());
  }
  return sheets;
};
