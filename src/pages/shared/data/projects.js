import { supabase } from "@/lib/supabase";

// Envoltorios finos sobre la tabla `projects`: devuelven el mismo builder/resultado
// ({ data, error }) que Supabase. Los payloads los construye cada página.

// El cliente no lee la tabla `projects` (tiene columnas del personal): lee la vista `client_inspections`, que solo
// expone estas columnas y solo los proyectos de su project_access.
export const CLIENT_INSPECTION_COLUMNS =
  "id, name, client, wind_farm, wind_farm_id, project_type, status, turbine_count, turbine_model, start_date, end_date, created_at, lat, lon";

/** Fuente de las inspecciones viejas: la vista permitida para el cliente, la tabla para el personal. */
export const projectsSource = (isClient) => (isClient ? "client_inspections" : "projects");

export const getProjectById = (id, { client = false } = {}) =>
  supabase.from(projectsSource(client)).select(client ? CLIENT_INSPECTION_COLUMNS : "*").eq("id", id).single();

// Cabecera mínima del proyecto (visor LPS, también para el cliente): nunca select("*"), que traería columnas
// internas del legado (staff_list, review_personnel, technical_lead, park_manager, contractor, created_by…).
export const getProjectHeaderById = (id, { client = false } = {}) =>
  supabase.from(projectsSource(client)).select("id, name, wind_farm").eq("id", id).single();

export const getProjectByName = (name, { client = false } = {}) =>
  supabase.from(projectsSource(client)).select(client ? CLIENT_INSPECTION_COLUMNS : "*").eq("name", name).single();

export const updateProject = (id, payload) =>
  supabase.from("projects").update(payload).eq("id", id);

export const insertProjectReturning = (rows) =>
  supabase.from("projects").insert(rows).select().single();
