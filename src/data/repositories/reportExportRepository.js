import { supabase } from '@/lib/supabase';
import { buildDailyExport, buildWeeklyExport } from '@/lib/reportExport/exportModel';
import { getProjectsRepository } from './projectsRepository';
import { getDailyReportsRepository } from './appDailyReportsRepository';
import { getWeeklyReportsRepository } from './weeklyReportsRepository';

// Datos para las descargas en PDF y Excel de los reportes diario y semanal. Solo lectura.
// Seguridad de datos: de las personas solo se piden nombres (supervisor: full_name; contacto del cliente: name),
// nunca CURP, NSS, RFC, correo ni teléfono.

const MAX_CONCURRENT = 6;

// Se nombra la llave de cada relación, como en projectsRepository, para que PostgREST no rechace las ambiguas.
const SHEET_SELECT = `
  code, name, time_zone, tools_ownership, service_category,
  client:companies!projects_backoffice_client_id_fkey(name),
  contact:company_contacts!projects_backoffice_client_contact_id_fkey(name),
  farm:wind_farms!projects_backoffice_wind_farm_id_fkey(name),
  service:services!projects_backoffice_service_id_fkey(name),
  access:access_methods!projects_backoffice_access_method_code_fkey(name),
  supervisor:collaborators!projects_backoffice_supervisor_id_fkey(full_name)`;

/** Avance de reparaciones del proyecto, o nulo si no hay fila (no es de palas) o la consulta falla: la ficha no depende de él. */
const readProgress = async (projectId) => {
  try {
    const entry = (await getProjectsRepository().getProjectProgress([projectId]))?.[projectId];
    if (!entry) return null;
    return { done: Number(entry.done) || 0, total: Number(entry.total) || 0 };
  } catch {
    return null;
  }
};

/** Ejecuta `task` sobre cada elemento con a lo sumo `limit` en vuelo; conserva el orden y rechaza con el primer error. */
const mapLimited = async (items, limit, task) => {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

const repository = {
  /**
   * Ficha del proyecto para el encabezado de los documentos; nulo si no existe o RLS no lo deja ver.
   * @returns {Promise<{ code, name, clientName, clientContactName, parkName, serviceName, category, accessMethod,
   *   toolsOwnership, supervisorName, timeZone, progress: { done: number, total: number }|null }|null>}
   */
  async getProjectSheet(projectId) {
    const { data, error } = await supabase.from('projects_backoffice').select(SHEET_SELECT).eq('id', projectId).maybeSingle();
    if (error) throw new Error(error.message || 'Error al consultar la base de datos');
    if (!data) return null;
    return {
      code: data.code ?? null,
      name: data.name ?? null,
      clientName: data.client?.name ?? null,
      clientContactName: data.contact?.name ?? null,
      parkName: data.farm?.name ?? null,
      serviceName: data.service?.name ?? null,
      category: data.service_category ?? null,
      accessMethod: data.access?.name ?? null,
      toolsOwnership: data.tools_ownership ?? null,
      supervisorName: data.supervisor?.full_name ?? null,
      timeZone: data.time_zone ?? null,
      progress: await readProgress(projectId),
    };
  },

  /** Modelo de exportación de un reporte diario (idioma activo); nulo si no existe o RLS lo oculta. */
  async getDailyExport(reportId) {
    const report = await getDailyReportsRepository().getDailyReport(reportId);
    if (!report) return null;
    const sheet = await repository.getProjectSheet(report.projectId);
    return buildDailyExport({ report, sheet });
  },

  /**
   * Modelo de exportación de una semana: la semana, el detalle de cada diario (máximo 6 a la vez) y la ficha una sola vez.
   * Si un diario no se puede leer rechaza todo: no se exporta una semana incompleta en silencio.
   */
  async getWeeklyExport(projectId, weekStart) {
    const week = await getWeeklyReportsRepository().getWeek(projectId, weekStart);
    if (!week) return null;
    const ids = week.teams.flatMap((team) => team.days.map((day) => day.report?.id)).filter(Boolean);
    const [sheet, reports] = await Promise.all([
      repository.getProjectSheet(projectId),
      mapLimited(ids, MAX_CONCURRENT, async (id) => {
        // El semanal no imprime fotos: no se consultan ni se firman sus URLs
        const report = await getDailyReportsRepository().getDailyReport(id, { photos: false });
        if (!report) throw new Error('No se pudo leer un reporte diario de la semana');
        return report;
      }),
    ]);
    const dailies = reports.map((report) => buildDailyExport({ report, sheet }));
    return buildWeeklyExport({ week, dailies, sheet });
  },
};

export const getReportExportRepository = () => repository;
