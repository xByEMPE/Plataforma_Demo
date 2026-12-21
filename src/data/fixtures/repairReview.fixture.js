// Datos de muestra (mockup) para Operaciones › Revisión de reparaciones.
// process_runs, photos y repair_material_consumptions replican app_02; damage_day_progress replica app_04.
// damage_code / turbine_name / process_name / technician_name / material_* son lo que traerán los joins.
// process_id y photo_type_id usan los ids reales de repair_processes (docker/local-db/normalizacion/21_seed_catalogos.sql)
// y repair_photo_types (catálogo de la app: vind-campo-android RepairCatalog.photoTypes).

/** repair_photo_types: 1–4 son evidencia de proceso; 5–10 son de llegada/evaluación previa (solo proceso 1). */
export const REPAIR_PHOTO_TYPES = [
  { id: 1, name: 'Estado inicial del daño' },
  { id: 2, name: 'Preparación de la superficie' },
  { id: 3, name: 'Desarrollo de la preparación' },
  { id: 4, name: 'Estado final' },
  { id: 5, name: 'Foto Identificación de WTG a nivel de suelo' },
  { id: 6, name: 'Foto pantalla Identificación WTG' },
  { id: 7, name: 'Foto pantalla Producción' },
  { id: 8, name: 'Foto pantalla Contador horas' },
  { id: 9, name: 'Foto placa de pala' },
  { id: 10, name: 'Foto Daño antes de intervención' },
];

export const PROCESS_RUNS = [
  {
    id: 'pr-1', damage_id: 'dm-1', process_id: 6, collaborator_id: 'c-1', status: 'ENVIADO_A_CALIDAD', params: {},
    submitted_at: '2026-12-15T16:20:00-06:00', attempt: 1, quality_reviewed_by: null, quality_reviewed_at: null,
    quality_comment: null, damage_code: 'D-001', turbine_name: 'WTG-12', blade_position: 'A',
    process_name: 'Laminación De Fibra De Vidrio', technician_name: 'Juan Pérez',
  },
  {
    id: 'pr-2', damage_id: 'dm-2', process_id: 2, collaborator_id: 'c-2', status: 'ENVIADO_A_CALIDAD', params: {},
    submitted_at: '2026-12-16T12:10:00-06:00', attempt: 2, quality_reviewed_by: null, quality_reviewed_at: null,
    quality_comment: null, damage_code: 'D-002', turbine_name: 'WTG-14', blade_position: 'C',
    process_name: 'Eliminación Del Gel Coat', technician_name: 'Luis Gómez',
  },
];

export const DAMAGE_DAY_PROGRESS = [
  { id: 'dp-1', damage_id: 'dm-1', report_date: '2026-12-15', done_count_at_close: 6, state: 'ESPERANDO_CURADO' },
  { id: 'dp-2', damage_id: 'dm-2', report_date: '2026-12-16', done_count_at_close: 9, state: 'EN_CURSO' },
];

export const REPAIR_PHOTOS = [
  { id: 'rp-1', context: 'REPAIR', damage_id: 'dm-1', process_id: 6, photo_type_id: 1, storage_path: 'photos/dm-1/p6-inicial.jpg', watermark_text: 'D-001 Laminación inicial', is_active: true },
  { id: 'rp-2', context: 'REPAIR', damage_id: 'dm-1', process_id: 6, photo_type_id: 4, storage_path: 'photos/dm-1/p6-final.jpg', watermark_text: 'D-001 Laminación final', is_active: true },
  { id: 'rp-3', context: 'REPAIR', damage_id: 'dm-1', process_id: 1, photo_type_id: 10, storage_path: 'photos/dm-1/llegada.jpg', watermark_text: 'D-001 Llegada', is_active: true },
  { id: 'rp-4', context: 'REPAIR', damage_id: 'dm-2', process_id: 2, photo_type_id: 2, storage_path: 'photos/dm-2/p2-prep.jpg', watermark_text: 'D-002 Gel coat', is_active: true },
  { id: 'rp-5', context: 'REPAIR', damage_id: 'dm-1', process_id: 6, photo_type_id: 4, storage_path: 'photos/dm-1/old.jpg', watermark_text: 'D-001 Reemplazada', is_active: false },
  { id: 'rp-6', context: 'REPAIR', damage_id: 'dm-2', process_id: 6, photo_type_id: 1, storage_path: 'photos/dm-2/otro.jpg', watermark_text: 'D-002 Otro proceso', is_active: true },
];

export const REPAIR_MATERIAL_CONSUMPTIONS = [
  { id: 'mc-1', damage_id: 'dm-1', material_code: 'MAT-027', material_name: 'Resina epóxica', quantity: 0.4, unit: 'kg', lot_serial: 'L-1', voided: false },
  { id: 'mc-2', damage_id: 'dm-1', material_code: 'MAT-031', material_name: 'Fibra de vidrio', quantity: 2, unit: 'm', lot_serial: null, voided: false },
  { id: 'mc-3', damage_id: 'dm-1', material_code: 'MAT-040', material_name: 'Lija 80', quantity: 3, unit: 'pza', lot_serial: null, voided: true },
  { id: 'mc-4', damage_id: 'dm-2', material_code: 'MAT-040', material_name: 'Lija 80', quantity: 5, unit: 'pza', lot_serial: null, voided: false },
];
