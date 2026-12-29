// Datos para las pruebas de reportes: la semana real del 14 al 20 de diciembre de 2026 (PE-64-29), en minutos.

export const totals = (over = {}) => {
  const t = { travel: 91, work: 485, standby: 0, overtime: 0, offworkdayStandby: 0, nonComputable: 0, ...over };
  const ordinary = t.travel + t.work + t.standby;
  return { ...t, ordinary, total: ordinary + t.overtime + t.offworkdayStandby };
};

export const report = (id, date, over = {}) => ({
  id, date, status: 'CLOSED', plannedMinutes: 576, technicianCount: 2,
  projectId: 'p1', projectCode: 'PE-64-29', projectName: 'Salitrillos', timeZone: 'America/Mexico_City',
  teamId: 't1', teamName: 'Equipo demo', totals: totals(), ...over,
});

export const REAL_WEEK = [
  report('lun', '2026-12-14'),
  report('mar', '2026-12-15', { totals: totals({ work: 365, standby: 120 }) }),
  report('mie', '2026-12-16', { totals: totals({ travel: 45, work: 531, overtime: 120 }) }),
  report('jue', '2026-12-17', { totals: totals({ work: 425, nonComputable: 60 }) }),
  report('vie', '2026-12-18', { totals: totals({ travel: 111, work: 465 }) }),
  report('sab', '2026-12-19', { plannedMinutes: 0, totals: totals({ travel: 0, work: 0, overtime: 360 }) }),
  report('dom', '2026-12-20', { plannedMinutes: 0, totals: totals({ travel: 0, work: 0, overtime: 300, offworkdayStandby: 60 }) }),
];
