// La app de campo guarda `photos.storage_path` (y las firmas) con el nombre del bucket al inicio:
// «field-photos/<proyecto>/…» o «signatures/…». Storage firma la ruta DENTRO del bucket, sin ese nombre.
const BUCKET_PREFIX = /^(?:field-photos|signatures)\//;

/** Ruta del archivo dentro de su bucket (sin prefijo queda igual; nulo da nulo). */
export const objectName = (path) => (path == null ? null : String(path).replace(BUCKET_PREFIX, ''));
