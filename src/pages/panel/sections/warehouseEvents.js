// Mi panel de Almacén: cada sección guarda su propio estado. Tras un cambio de material (p. ej. una asignación guardada)
// se avisa por la ventana para que las demás secciones recarguen (mismo patrón que vind:project-updated).
export const WAREHOUSE_CHANGED = 'vind:warehouse-changed';

export const notifyWarehouseChanged = () => window.dispatchEvent(new CustomEvent(WAREHOUSE_CHANGED));
