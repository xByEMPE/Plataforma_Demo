import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FolderKanban, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getProjectsRepository } from '@/data/repositories/projectsRepository';
import { getProjectDamagesRepository } from '@/data/repositories/projectDamagesRepository';
import { isProjectLocked } from '@/data/repositories/projectLifecycle';
import { usePermissions } from '@/contexts/PermissionsContext';
import DetailTemplate from '@/components/templates/DetailTemplate';
import PageHeader from '@/components/layout/PageHeader';
import LifecycleStepper from '@/components/ui/LifecycleStepper';
import ServiceLineBadge from '@/components/ui/ServiceLineBadge';
import StatusPill from '@/components/ui/StatusPill';
import Pill from '@/components/ui/Pill';
import EmptyState from '@/components/ui/EmptyState';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ALERT_DESTRUCTIVE, BTN_SECONDARY } from '@/lib/classes';
import { BackLink, ProjectAside, ProjectInfoTab, ProjectPendingTab } from './ProjectDetailParts';
import ClientProjectDetail from './ClientProjectDetail';
import { shortDate } from './projectView';
import ProjectDamagesTab from './damages/ProjectDamagesTab';
import ProjectDailyReportsTab from './ProjectDailyReportsTab';
import ProjectWeeklyTab from './ProjectWeeklyTab';

const TABS = Object.freeze([
  { id: 'info', label: 'Información' },
  { id: 'diarios', label: 'Reportes diarios' },
  { id: 'semanal', label: 'Reporte semanal' },
  { id: 'docs', label: 'Documentación' },
  { id: 'plan', label: 'Planeación' },
  { id: 'danos', label: 'Daños', onlyPalas: true, hideForFieldRoles: true },
]);

// Cuentas que no ven la pestaña «Daños»: técnicos (repairer, auxiliar) y cliente. Del resto, solo quien la base marca con
// `canRead` (my_damage_permissions); si el permiso no se pudo leer, la pestaña se muestra y da su estado de error.
const FIELD_ROLES = new Set(['repairer', 'auxiliar']);

/**
 * Detalle de proyecto del personal: encabezado con código, línea y estado · ciclo de vida · pestañas por URL · panel
 * lateral con avance y equipo. Información, equipo y Diarios (solo lectura) salen de la base; Semanal, Documentación y
 * Planeación quedan en «En desarrollo» hasta que existan sus datos.
 */
const StaffProjectDetail = ({ id, tab, reportId, weekStart }) => {
  useTranslation();
  const navigate = useNavigate();
  const { can, realRoleKey, isClient } = usePermissions();
  const [state, setState] = useState({ status: 'loading', project: null, error: '' });
  const [progress, setProgress] = useState(null);
  const [damageAccess, setDamageAccess] = useState('loading'); // 'loading' | 'read' | 'none' | 'error'
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [discardError, setDiscardError] = useState('');

  // Descarta el borrador completo (la base se niega si ya tiene trabajo de campo) y vuelve a la lista.
  const discard = async () => {
    setDiscarding(true);
    setDiscardError('');
    try {
      await getProjectsRepository().discardDraft(id);
      navigate('/operaciones/proyectos');
    } catch (e) {
      setDiscardError(e?.message || tx('No se pudo descartar el borrador.'));
      setDiscarding(false);
    }
  };

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const repo = getProjectsRepository();
    repo
      .getProject(id)
      .then((project) => {
        if (cancelled) return;
        setState({ status: project ? 'ready' : 'missing', project, error: '' });
        if (project) repo.getProjectProgress([project.id]).then((p) => !cancelled && setProgress(p[project.id] ?? null)).catch(() => {});
      })
      .catch((e) => !cancelled && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
    return () => {
      cancelled = true;
    };
  }, [id]);
  useEffect(() => load(), [load]);

  const { status, project, error } = state;
  const hideField = Boolean(isClient) || FIELD_ROLES.has(realRoleKey);
  const damagesProjectId = project && project.line === 'Palas' && !hideField ? project.id : null;

  useEffect(() => {
    if (!damagesProjectId) return undefined;
    let cancelled = false;
    setDamageAccess('loading');
    getProjectDamagesRepository()
      .getPermissions(damagesProjectId)
      .then((perm) => !cancelled && setDamageAccess(perm?.canRead ? 'read' : 'none'))
      .catch(() => !cancelled && setDamageAccess('error'));
    return () => {
      cancelled = true;
    };
  }, [damagesProjectId]);

  if (status === 'missing') {
    return (
      <div className="flex flex-col items-center gap-4 p-8">
        <EmptyState>{tx('No encontramos este proyecto.')}</EmptyState>
        <BackLink />
      </div>
    );
  }

  const showDamages = damageAccess === 'read' || damageAccess === 'error';
  const tabs = !project ? [] : TABS.filter((t) => (!t.onlyPalas || project.line === 'Palas')
    && !(t.hideForFieldRoles && (hideField || !showDamages)));
  const active = tabs.some((t) => t.id === tab) ? tab : 'info';
  const life = project?.lifecycle;

  return (
    <PageState
      status={status === 'ready' ? 'ready' : status}
      error={error}
      onRetry={load}
      skeleton={<Skeleton lines={8} className="p-8" />}
    >
      {project ? (
        <DetailTemplate
          header={
            <div className="flex flex-col gap-3">
              <OfflineBanner />
              <BackLink />
              <PageHeader
                overline={project.code}
                icon={<FolderKanban />}
                title={project.name}
                subtitle={`${project.clientName} · ${project.parkName}`}
                actions={
                  <>
                    <ServiceLineBadge line={project.line} />
                    <StatusPill status={life.pill} label={tx(life.label)} />
                    {project.isLegacy ? (
                      <Pill bordered className="border-line-medium text-ink-muted">
                        {tx('LEGADO')}
                      </Pill>
                    ) : null}
                    {can('projects:write') && project.workflowState === 'BORRADOR' ? (
                      <button type="button" onClick={() => setConfirmDiscard(true)} disabled={discarding} className={BTN_SECONDARY}>
                        <Trash2 size={16} aria-hidden="true" />
                        {tx('Descartar borrador')}
                      </button>
                    ) : null}
                    {can('projects:write') && !isProjectLocked(project.status) ? (
                      <Link to={`/operaciones/proyectos/${project.id}/editar`} className={BTN_SECONDARY}>
                        <Pencil size={16} aria-hidden="true" />
                        {tx('Editar')}
                      </Link>
                    ) : null}
                  </>
                }
              />
              {discardError ? (
                <div role="alert" className="rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error-text">
                  {discardError}
                </div>
              ) : null}
              <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{tx('¿Descartar este borrador?')}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {tx('Se borrará el proyecto con sus equipos, técnicos y daños capturados. No se puede deshacer.')}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{tx('Cancelar')}</AlertDialogCancel>
                    <AlertDialogAction onClick={discard} className={ALERT_DESTRUCTIVE}>
                      {tx('Descartar borrador')}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          }
          stepper={
            <LifecycleStepper
              current={life.id}
              draft={life.draft}
              aside={life.aside}
              dates={{
                planeacion: shortDate(project.planningApprovedAt),
                aprobado: shortDate(project.commercialApprovedAt),
                ejecucion: shortDate(project.actualStartDate),
                concluido: shortDate(project.actualEndDate),
              }}
            />
          }
          tabs={tabs.map((t) => ({ id: t.id, label: tx(t.label) }))}
          activeTab={active}
          onTab={(next) => navigate(`/operaciones/proyectos/${project.id}/${next}`)}
          aside={<ProjectAside project={project} progress={progress} />}
        >
          {active === 'info' ? <ProjectInfoTab project={project} /> : null}
          {active === 'danos' ? <ProjectDamagesTab project={project} readOnly={realRoleKey !== 'coord_palas'} /> : null}
          {active === 'diarios' ? <ProjectDailyReportsTab project={project} reportId={reportId} /> : null}
          {active === 'semanal' ? <ProjectWeeklyTab project={project} weekStart={weekStart} /> : null}
          {!['info', 'danos', 'diarios', 'semanal'].includes(active) ? <ProjectPendingTab tab={active} /> : null}
        </DetailTemplate>
      ) : null}
    </PageState>
  );
};

/**
 * Detalle de proyecto. El cliente ve su propio detalle (solo sus vistas: sin ciclo de vida, estado, pestañas ni
 * equipo) y nunca dispara la consulta del personal.
 */
const ProjectDetailPage = ({ tab: tabProp }) => {
  const { id, tab: tabParam, reportId, weekStart } = useParams();
  const { isClient } = usePermissions();
  // La prop `tab` (rutas fijas como /diarios/:reportId) gana al parámetro de la URL.
  return isClient ? <ClientProjectDetail id={id} /> : <StaffProjectDetail id={id} tab={tabProp ?? tabParam} reportId={reportId} weekStart={weekStart} />;
};

export default ProjectDetailPage;
