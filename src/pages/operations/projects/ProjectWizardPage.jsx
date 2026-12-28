import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FolderKanban } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getProjectsRepository } from '@/data/repositories/projectsRepository';
import { isProjectLocked } from '@/data/repositories/projectLifecycle';
import { nextProjectCode } from '@/data/repositories/projectCode';
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft';
import PageHeader from '@/components/layout/PageHeader';
import WizardTemplate from '@/components/templates/WizardTemplate';
import AutosaveIndicator from '@/components/ui/AutosaveIndicator';
import PageState from '@/components/feedback/PageState';
import Skeleton from '@/components/feedback/Skeleton';
import OfflineBanner from '@/components/feedback/OfflineBanner';
import EmptyState from '@/components/ui/EmptyState';
import { BTN_DANGER, BTN_SECONDARY, FOCUS_RING } from '@/lib/classes';
import { cn } from '@/lib/utils';
import { INITIAL_DRAFT, WIZARD_STEPS, WIZARD_VERSION, avanceUnit, draftFingerprint, projectFields, stepErrors, validateStep } from './projectWizardLogic';
import { DatesStep, LocationStep, ServiceStep, TeamStep } from './ProjectWizardSteps';

const STEP_LABELS = Object.freeze({ service: 'Servicio y línea', location: 'Ubicación', dates: 'Fechas y alcance', team: 'Equipo' });

const WizardHeader = ({ title, subtitle, actions }) => (
  <div className="p-4 pb-0 sm:p-6 sm:pb-0 lg:p-8 lg:pb-0">
    <PageHeader overline={tx('Operaciones')} icon={<FolderKanban />} title={title} subtitle={subtitle} actions={actions} />
    <div className="mt-4">
      <OfflineBanner />
    </div>
  </div>
);

const NOTICE = 'flex flex-wrap items-center gap-3 rounded-lg border border-line-subtle bg-surface-card px-4 py-3 text-sm text-ink';

const BackLink = ({ to, children }) => (
  <Link to={to} className={cn('inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink', FOCUS_RING)}>
    <ArrowLeft size={14} aria-hidden="true" />
    {children}
  </Link>
);

/**
 * Asistente de 4 pasos con autoguardado local (alta o edición). Los catálogos (servicios, parques, personal) salen de
 * la base. Sin `project` crea el proyecto en Planeación; con `project` ({ id, code }) guarda los cambios de ese
 * proyecto sin tocar su código ni sus aprobaciones. Recargar a mitad no pierde lo capturado.
 */
const WizardScreen = ({ storageKey, initialDraft, project }) => {
  useTranslation();
  const navigate = useNavigate();
  const repo = getProjectsRepository();
  const editing = Boolean(project);
  // En edición el borrador local lleva la huella del proyecto del que partió: si el proyecto cambió en la base, se
  // descarta en vez de pisar los datos nuevos.
  const { value: draft, setValue, savedAt, status: saveStatus, recovery, clear } = useAutosaveDraft(storageKey, initialDraft, {
    version: WIZARD_VERSION,
    fingerprint: editing ? draftFingerprint(initialDraft) : undefined,
  });
  const [catalog, setCatalog] = useState({ status: 'loading', services: [], parks: [], people: [], codes: [], error: '' });
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const busy = useRef(false);
  const year = new Date().getFullYear();

  const load = useCallback(() => {
    setCatalog((c) => ({ ...c, status: 'loading', error: '' }));
    // En edición el código ya existe: no se piden los códigos del año. Los equipos vienen en el borrador.
    Promise.all([
      repo.listServices(),
      repo.listParks(),
      repo.listCollaborators(),
      editing ? [] : repo.listCodesForYear(year),
    ])
      .then(([services, parks, people, codes]) => setCatalog({ status: 'ready', services, parks, people, codes, error: '' }))
      .catch((e) => setCatalog((c) => ({ ...c, status: 'error', error: e?.message || '' })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, editing]);
  useEffect(() => load(), [load]);

  // `patch` puede ser una función del borrador más reciente (evita pisar cambios en clics seguidos).
  const set = (patch) => setValue((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  const service = catalog.services.find((s) => s.id === draft.serviceId);
  const park = catalog.parks.find((p) => p.id === draft.parkId);
  const ctx = { service, park };
  // Aerogeneradores del parque elegido, para repartirlos entre los equipos (paso 4).
  const [turbines, setTurbines] = useState({ parkId: '', list: [] });
  useEffect(() => {
    if (!draft.parkId) return undefined;
    let cancelled = false;
    Promise.resolve(repo.listParkTurbines?.(draft.parkId))
      .then((list) => !cancelled && setTurbines({ parkId: draft.parkId, list: list ?? [] }))
      .catch(() => !cancelled && setTurbines({ parkId: draft.parkId, list: [], failed: true }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.parkId]);
  const parkTurbines = turbines.parkId === draft.parkId ? turbines.list : [];
  const turbinesFailed = turbines.parkId === draft.parkId && Boolean(turbines.failed);
  const stepIndex = Math.max(0, WIZARD_STEPS.indexOf(draft.step));
  const step = WIZARD_STEPS[stepIndex];
  const errors = useMemo(() => stepErrors(step, draft, ctx), [step, draft, service, park]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocked = errors.missing.length + errors.invalid.length > 0;
  const code = editing ? project.code : nextProjectCode(catalog.codes, year);
  // Daños por equipo tal como se leyeron de la base (no del borrador local, que puede ser viejo): bloquean «Quitar».
  const damageCounts = useMemo(
    () => Object.fromEntries((initialDraft.teams ?? []).filter((t) => t.id).map((t) => [t.id, t.damageCount ?? 0])),
    [initialDraft],
  );

  const canGoTo = (id) => {
    const target = WIZARD_STEPS.indexOf(id);
    return target <= stepIndex || WIZARD_STEPS.slice(0, target).every((s) => validateStep(s, draft, ctx).length === 0);
  };

  const submit = async () => {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    setSubmitError('');
    try {
      // En edición `initialDraft` es el proyecto como se cargó de la base (un borrador local solo se restaura si su
      // huella coincide con él): lo que no cambió no se reescribe.
      const fields = projectFields(draft, { service, park }, editing ? initialDraft : undefined);
      let id = project?.id;
      if (editing) {
        await repo.updateProject(id, fields);
      } else {
        const freshCodes = await repo.listCodesForYear(year);
        id = await repo.createProject({ code: nextProjectCode(freshCodes, year), ...fields });
      }
      clear();
      navigate(`/operaciones/proyectos/${id}`);
    } catch (e) {
      setSubmitError(e?.message || (editing ? tx('No se pudo guardar el proyecto.') : tx('No se pudo crear el proyecto.')));
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  const onNext = () => (stepIndex === WIZARD_STEPS.length - 1 ? submit() : set({ step: WIZARD_STEPS[stepIndex + 1] }));
  const onBack = () => set({ step: WIZARD_STEPS[Math.max(0, stepIndex - 1)] });

  // Lo capturado en cada paso, solo con las partes que tienen dato.
  const joinParts = (parts) => parts.filter(Boolean).join(' • ');
  const teamKeys = new Set((draft.teams ?? []).map((t) => t.key));
  const teamCount = teamKeys.size;
  const techCount = (draft.technicianIds ?? []).filter((id) => teamKeys.has((draft.technicianTeams ?? {})[id])).length;
  const stepDetails = {
    service: joinParts([
      code,
      service?.name,
      service ? tx(service.line) : '',
      service ? tx('por {{unidad}}', { unidad: tx(avanceUnit(service)) }) : '',
    ]),
    location: park ? joinParts([tx('Parque {{parque}}', { parque: park.name }), tx('Cliente: {{cliente}}', { cliente: park.clientName || '—' })]) : '',
    dates: joinParts([
      draft.startDate && draft.endDate ? `${draft.startDate} → ${draft.endDate}` : '',
      draft.turbines ? tx('{{n}} WTG', { n: `${draft.turbines}${park?.turbineCount ? ` / ${park.turbineCount}` : ''}` }) : '',
      park?.model,
    ]),
    team:
      teamCount || techCount
        ? joinParts([
            teamCount === 1 ? tx('1 equipo') : tx('{{n}} equipos', { n: teamCount }),
            techCount === 1 ? tx('1 técnico') : tx('{{n}} técnicos', { n: techCount }),
          ])
        : '',
  };

  const body = {
    service: <ServiceStep draft={draft} set={set} services={catalog.services} service={service} />,
    location: <LocationStep draft={draft} set={set} parks={catalog.parks} park={park} />,
    dates: <DatesStep draft={draft} set={set} park={park} service={service} invalid={errors.invalid} />,
    team: (
      <>
        <TeamStep draft={draft} set={set} people={catalog.people} line={service?.line} damageCounts={damageCounts} turbines={parkTurbines} />
        {turbinesFailed ? <p role="status" className="mt-3 text-xs text-ink-muted">{tx('No se pudieron cargar los aerogeneradores del parque.')}</p> : null}
      </>
    ),
  }[step];

  return (
    <div>
      <WizardHeader
        title={editing ? tx('Editar proyecto') : tx('Nuevo proyecto')}
        subtitle={tx(STEP_LABELS[step])}
        actions={
          editing ? (
            // Salir sin guardar: el borrador de edición se borra (no queda uno abandonado).
            <Link to={`/operaciones/proyectos/${project.id}`} onClick={clear} className={BTN_SECONDARY}>
              {tx('Cancelar')}
            </Link>
          ) : null
        }
      />
      <PageState
        status={catalog.status === 'ready' ? 'ready' : catalog.status}
        error={catalog.error}
        onRetry={load}
        skeleton={<Skeleton lines={8} className="p-8" />}
      >
        <WizardTemplate
          steps={WIZARD_STEPS.map((id) => ({
            id,
            label: tx(STEP_LABELS[id]),
            detail: stepDetails[id],
            activeDetail: id === 'team' ? tx('Asignando personal y equipos') : undefined,
          }))}
          current={step}
          onStep={(id) => canGoTo(id) && set({ step: id })}
          onBack={onBack}
          onNext={onNext}
          nextLabel={stepIndex === WIZARD_STEPS.length - 1 ? (editing ? tx('Guardar cambios') : tx('Enviar a planeación')) : undefined}
          nextDisabled={blocked || submitting}
          stepsNote={editing ? null : tx('El código definitivo se asigna al enviar.')}
          autosave={<AutosaveIndicator savedAt={savedAt} status={saveStatus} />}
        >
          {editing && project.commercialReturn ? (
            <div role="status" className={NOTICE}>
              {tx('Devuelto por comercial: {{motivo}}', { motivo: project.commercialReturn })}
            </div>
          ) : null}
          {editing && recovery === 'stale' ? (
            <div role="status" className={NOTICE}>
              {tx('El proyecto cambió desde tu última edición; se cargaron los datos actuales.')}
            </div>
          ) : null}
          {editing && recovery === 'restored' ? (
            <div role="status" className={NOTICE}>
              <span className="min-w-0 flex-1">{tx('Se recuperaron tus cambios sin guardar.')}</span>
              <button type="button" onClick={clear} className={`${BTN_SECONDARY} h-9 px-3 text-xs sm:h-9`}>
                {tx('Descartar')}
              </button>
            </div>
          ) : null}
          {body}
          {submitError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error-text">
              <span className="min-w-0 flex-1">{submitError}</span>
              <button type="button" onClick={submit} className={`${BTN_DANGER} h-9 px-3 text-xs sm:h-9`}>
                {tx('Reintentar')}
              </button>
            </div>
          ) : null}
        </WizardTemplate>
      </PageState>
    </div>
  );
};

/**
 * Editar proyecto: carga el proyecto como borrador y abre el asistente lleno. Si no existe o falla la lectura no se
 * muestra un asistente vacío (crearía un duplicado); un proyecto concluido solo muestra el aviso.
 */
const EditProjectWizard = () => {
  useTranslation();
  const { id } = useParams();
  const [state, setState] = useState({ status: 'loading', project: null, error: '' });

  const load = useCallback(() => {
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    getProjectsRepository()
      .getProjectDraft(id)
      .then((project) => !cancelled && setState({ status: project ? 'ready' : 'missing', project, error: '' }))
      .catch((e) => !cancelled && setState((s) => ({ ...s, status: 'error', error: e?.message || '' })));
    return () => {
      cancelled = true;
    };
  }, [id]);
  useEffect(() => load(), [load]);

  const { status, project, error } = state;
  if (status === 'ready') {
    // El motivo de devolución y el flujo no son parte del borrador (no se guardan ni cuentan en su huella).
    const { status: projectStatus, code, returnReason, workflowState, ...draft } = project;
    // `return_reason` también guarda motivos de pausa, cancelación o rechazo: solo es devolución comercial en
    // EN_PLANEACION (la misma condición con la que updateProject lo limpia).
    const commercialReturn = workflowState === 'EN_PLANEACION' && returnReason ? returnReason : null;
    if (!isProjectLocked(projectStatus)) {
      return (
        <WizardScreen
          key={id}
          storageKey={`project-wizard-edit:${id}`}
          initialDraft={draft}
          project={{ id, code, commercialReturn }}
        />
      );
    }
  }

  return (
    <div>
      <WizardHeader title={tx('Editar proyecto')} subtitle={project?.code} />
      {status === 'missing' || status === 'ready' ? (
        <div className="flex flex-col items-center gap-4 p-8">
          <EmptyState>
            {status === 'missing' ? tx('No encontramos este proyecto.') : tx('Este proyecto está concluido y no se puede editar.')}
          </EmptyState>
          {status === 'missing' ? (
            <BackLink to="/operaciones/proyectos">{tx('Volver a Proyectos')}</BackLink>
          ) : (
            <BackLink to={`/operaciones/proyectos/${id}`}>{tx('Volver al proyecto')}</BackLink>
          )}
        </div>
      ) : (
        <PageState status={status} error={error} onRetry={load} skeleton={<Skeleton lines={8} className="p-8" />}>
          {null}
        </PageState>
      )}
    </div>
  );
};

/** Nuevo proyecto (`mode="create"`) o editar uno existente (`mode="edit"`, id de la URL). */
const ProjectWizardPage = ({ mode = 'create' }) =>
  mode === 'edit' ? <EditProjectWizard /> : <WizardScreen storageKey="project-wizard" initialDraft={INITIAL_DRAFT} />;

export default ProjectWizardPage;
