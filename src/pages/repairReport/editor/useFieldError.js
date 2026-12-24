import { useEffect, useId, useRef } from 'react';

/**
 * Cada campo editable avisa con `report(mensaje|null)` si su texto es inválido (el editor bloquea Guardar/Enviar mientras
 * quede alguno). Al desmontarse (renglón quitado) el campo retira su aviso: así no queda un error de algo que ya no existe.
 * @returns {{ id: string, report: (message: string|null) => void }}
 */
export const useFieldError = (onError) => {
  const id = useId();
  const latest = useRef(onError);
  latest.current = onError;
  useEffect(() => () => latest.current(id, null), [id]);
  return { id, report: (message) => onError(id, message) };
};
