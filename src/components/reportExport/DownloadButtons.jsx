import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { tx } from '@/i18n/tx';
import { BTN_SECONDARY } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { downloadReport } from './downloadReport';

const FORMATS = [
  { key: 'pdf', label: () => tx('Descargar PDF'), Icon: FileText },
  { key: 'excel', label: () => tx('Descargar Excel'), Icon: FileSpreadsheet },
];

/**
 * Botones «Descargar PDF» / «Descargar Excel» de un reporte. Al pulsar uno se deshabilitan ambos (y no se dispara una
 * segunda descarga aunque el clic se repita antes de que React repinte), el pulsado dice «Generando…», y al terminar avisa
 * con `role="status"`; un fallo se avisa con `role="alert"` y deja los botones listos para reintentar.
 * @param {{ loadModel: () => Promise<{ fileBase: string }|null>, kind: 'daily'|'weekly' }} props
 */
const DownloadButtons = ({ loadModel, kind }) => {
  useTranslation();
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  // `working` corta el doble disparo en el mismo instante del clic; `mounted` evita pintar tras desmontar.
  const working = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = async (format) => {
    if (working.current) return;
    working.current = true;
    setBusy(format);
    setResult(null);
    let outcome;
    try {
      const model = await loadModel();
      if (!model) {
        outcome = { ok: false, text: tx('No encontramos el reporte para descargar.') };
      } else {
        await downloadReport(kind, format, model);
        outcome = { ok: true, text: tx('Archivo descargado') };
      }
    } catch (e) {
      outcome = { ok: false, text: tx('No se pudo generar el archivo: {{error}}', { error: e?.message || tx('error desconocido') }) };
    } finally {
      working.current = false;
    }
    if (!mounted.current) return;
    setBusy(null);
    setResult(outcome);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {FORMATS.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => run(key)}
            disabled={busy !== null}
            className={cn(BTN_SECONDARY, 'min-h-11')}
          >
            <Icon aria-hidden="true" className="h-4 w-4" />
            {busy === key ? tx('Generando…') : label()}
          </button>
        ))}
      </div>
      {result ? (
        <p
          role={result.ok ? 'status' : 'alert'}
          className={cn('break-words text-sm', result.ok ? 'text-status-done' : 'text-error-text')}
        >
          {result.text}
        </p>
      ) : null}
    </div>
  );
};

export default DownloadButtons;
