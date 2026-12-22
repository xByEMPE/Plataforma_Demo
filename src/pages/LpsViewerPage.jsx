import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx, dateLocale } from '@/i18n/tx';
import { usePermissions } from '@/contexts/PermissionsContext';
import { getProjectHeaderById, getLpsTurbine } from '@/pages/shared/data';
import { signImageUrl } from '@/lib/storageUrls';
import { lpsEntries } from '@/lib/lpsData';
import PageHeader from '@/components/layout/PageHeader';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import BentoCard from '@/components/ui/BentoCard';
import { TH } from '@/pages/admin/adminStyles';

const DASH = '—';
const APPROVED = 'Aprobado';

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const formatDate = (value) => {
  if (!value) return DASH;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
};

const unwrap = ({ data, error }) => {
  if (error) throw new Error(error.message || 'Error al consultar la base de datos');
  return data;
};

/**
 * Visor LPS de un aerogenerador (/lps-viewer/:projectId/:turbineName): mediciones de `turbines.lps_data` y la foto de
 * identificación. El cliente solo lo ve con la turbina Aprobado (mismo criterio que el visor de reportes).
 */
const LpsViewerPage = () => {
  useTranslation();
  const { projectId, turbineName } = useParams();
  const { isClient } = usePermissions();
  const [state, setState] = useState({ status: 'loading', project: null, turbine: null, photoUrl: null });

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading' }));
    (async () => {
      const project = unwrap(await getProjectHeaderById(projectId, { client: isClient }));
      const turbine = unwrap(await getLpsTurbine(projectId, safeDecode(turbineName), { approvedOnly: isClient }));
      // Defensa en profundidad: además del filtro en la consulta, el cliente nunca ve una turbina no Aprobado.
      if (isClient && turbine?.status !== APPROVED) return { status: 'restricted', project, turbine: null, photoUrl: null };
      if (!turbine) throw new Error('Aerogenerador no encontrado');
      const photoUrl = turbine?.id_image_path ? await signImageUrl(turbine.id_image_path).catch(() => null) : null;
      return { status: 'ready', project, turbine, photoUrl };
    })()
      .then((next) => !cancelled && setState(next))
      .catch((error) => {
        console.error('Visor LPS:', error);
        if (!cancelled) setState({ status: 'error', project: null, turbine: null, photoUrl: null });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, turbineName, isClient]);
  useEffect(() => load(), [load]);

  const { status, project, turbine, photoUrl } = state;
  const name = turbine?.turbine_name ?? safeDecode(turbineName ?? '');
  const entries = lpsEntries(turbine?.lps_data);

  return (
    <div className="min-h-[calc(100vh-4rem)] w-full p-4 text-ink sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <PageHeader icon={<Zap />} overline={tx('Visor LPS')} title={name} subtitle={project?.name} />
        <PageState
          status={status === 'error' ? 'error' : status === 'loading' ? 'loading' : 'ready'}
          error={tx('No se pudieron cargar los datos LPS.')}
          onRetry={load}
          skeleton={<Skeleton lines={5} className="p-5" />}
        >
          {status === 'restricted' ? (
            <BentoCard flat className="px-5 py-6 text-sm text-ink-muted">
              {tx('Las mediciones de este aerogenerador aún se encuentran en revisión y no han sido aprobadas.')}
            </BentoCard>
          ) : (
            <>
              <BentoCard flat className="px-5 py-4">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-ink-muted">{tx('Parque')}</dt>
                    <dd className="text-ink">{project?.wind_farm || DASH}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">{tx('Estado')}</dt>
                    <dd className="text-ink">{turbine?.status || DASH}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">{tx('Fecha de inspección')}</dt>
                    <dd className="tabular-nums text-ink">{formatDate(turbine?.inspection_date)}</dd>
                  </div>
                </dl>
              </BentoCard>

              <BentoCard flat className="overflow-hidden p-0">
                {entries.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-ink-muted">{tx('Sin mediciones registradas')}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full" aria-label={tx('Mediciones LPS')}>
                      <thead>
                        <tr className="border-b border-line-subtle">
                          <th scope="col" className={TH}>{tx('Medición')}</th>
                          <th scope="col" className={TH}>{tx('Valor')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((entry) => (
                          <tr key={entry.key} className="border-b border-line-subtle last:border-0">
                            <th scope="row" className="px-4 py-3 text-left text-sm font-medium text-ink">{entry.label}</th>
                            <td className="whitespace-pre-wrap break-words px-4 py-3 font-mono text-sm tabular-nums text-ink">{entry.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </BentoCard>

              <BentoCard flat className="px-5 py-4">
                <h2 className="mb-3 text-sm font-semibold text-ink">{tx('Foto de identificación')}</h2>
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={tx('Foto de identificación de {{name}}', { name })}
                    className="max-h-[28rem] w-auto rounded-md border border-line-subtle object-contain"
                  />
                ) : (
                  <p className="text-sm text-ink-muted">{tx('Sin fotos')}</p>
                )}
              </BentoCard>
            </>
          )}
        </PageState>
      </div>
    </div>
  );
};

export default LpsViewerPage;
