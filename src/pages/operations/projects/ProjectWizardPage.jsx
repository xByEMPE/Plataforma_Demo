import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FolderKanban } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tx } from '@/i18n/tx';
import { getProjectsRepository } from '@/data/repositories/projectsRepository';
import { getProjectDamagesRepository } from '@/data/repositories/projectDamagesRepository';
import { useOptionalPermissions } from '@/contexts/PermissionsContext';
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
import {
  INITIAL_DRAFT, LOCKED_TURBINE, WIZARD_VERSION, avanceUnit, draftFingerprint, droppedLockedTurbines, projectFields, stepErrors, validateStep,
  wizardSteps,
} from './projectWizardLogic';
import { DatesStep, LocationStep, ServiceStep, TeamStep } from './ProjectWizardSteps';
import ProjectDamagesTab from './damages/ProjectDamagesTab';

const STEP_LABELS = Object.freeze({ service: 'Servicio y línea', location: 'Ubicación', dates: 'Fechas y alcance', team: 'Equipo', damages: 'Daños' });
// Valor de `?paso=` que abre el asistente de edición directo en el paso 5.
const DAMAGES_PARAM = 'danos';
// Roles que gestionan los daños del proyecto (el resto con projects:write no ve el paso 5).
const DAMAGE_ROLES = Object.freeze(['planner_palas', 'coord_palas']);
const NO_IDS = Object.freeze([]);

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
 * la base. Sin `project` crea el proyecto en Planeación (el código lo asigna la base); con `project`
 * ({ id, code, lockedTurbineIds }) guarda los cambios de ese proyecto sin tocar su código ni sus aprobaciones (los
 * aerogeneradores de `lockedTurbineIds` tienen daños no quitados o capturas de campo: vienen elegidos y no se pueden
 * quitar). Recargar a mitad no pierde lo capturado.
 * En la línea Palas hay un paso 5 «Daños» que trabaja sobre el proyecto ya guardado: el paso 4 ofrece «Guardar y seguir
 * con daños» (en alta crea el proyecto y abre su edición en el paso 5; en edición guarda y `onSavedToDamages` recarga
 * el proyecto ya en el paso 5). Solo se abre en edición y sin cambios sin guardar.
 */
const WizardScreen = ({ storageKey, initialDraft, project, onSavedToDamages }) => {
  useTranslation();
  const navigate = useNavigate();
  const repo = getProjectsRepository();
  const editing = Boolean(project);
  // Un borrador (proyecto de Palas aún sin «Terminar»): enviarlo a planeación lo termina.
  const isDraft = Boolean(project?.isDraft);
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
  // A dónde ir tras guardar ('damages' = paso 5, 'finish' = detalle): «Reintentar» repite la misma intención.
  const intent = useRef('finish');
  // Daños del proyecto según la última carga del paso 5 (null = aún no se sabe) y el aviso de la tarjeta 5 bloqueada.
  const [damageCount, setDamageCount] = useState(null);
  const [damagesNotice, setDamagesNotice] = useState(false);
  // false = la base dice que esta cuenta no gestiona los daños del proyecto (null = no se ha preguntado).
  const [damagesAllowed, setDamagesAllowed] = useState(null);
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
  // Aerogeneradores del parque elegido: el paso 3 elige los del proyecto y el paso 4 los reparte entre los equipos.
  const [turbines, setTurbines] = useState({ parkId: '', list: [] });
  // Sube con «Reintentar» si no se pudieron cargar: vuelve a pedirlos.
  const [turbinesTry, setTurbinesTry] = useState(0);
  const retryTurbines = () => {
    setTurbines({ parkId: '', list: [] });
    setTurbinesTry((n) => n + 1);
  };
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
  }, [draft.parkId, turbinesTry]);
  const turbinesLoaded = turbines.parkId === draft.parkId;
  const parkTurbines = turbinesLoaded ? turbines.list : [];
  const turbinesFailed = turbinesLoaded && Boolean(turbines.failed);
  const turbinesStatus = !turbinesLoaded ? 'loading' : turbinesFailed ? 'failed' : 'ready';
  const ctx = { service, park, turbines: { status: turbinesStatus, list: parkTurbines } };
  // El paso 5 solo se ofrece a quien gestiona daños (planner y coordinador de palas); en edición la base lo confirma.
  const roleKey = useOptionalPermissions()?.realRoleKey;
  const mayCaptureDamages = DAMAGE_ROLES.includes(roleKey) && damagesAllowed !== false;
  const steps = wizardSteps(service?.line, { damages: mayCaptureDamages });
  const offersDamages = steps.includes('damages');
  const projectId = project?.id;
  const lockedTurbineIds = project?.lockedTurbineIds ?? NO_IDS;
  useEffect(() => {
    if (!editing || !mayCaptureDamages || service?.line !== 'Palas') return undefined;
    let cancelled = false;
    const damagesRepo = getProjectDamagesRepository();
    Promise.resolve(damagesRepo.getPermissions(projectId))
      .then((p) => !cancelled && p?.canManage === false && setDamagesAllowed(false))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editing, mayCaptureDamages, service?.line, projectId]);
  // Antes de abrir el paso 5 la tarjeta ya dice cuántos daños hay (una lectura; si falla queda «Sin capturar»).
  useEffect(() => {
    if (!editing || !offersDamages) return undefined;
    let cancelled = false;
    Promise.resolve(getProjectDamagesRepository().listDamages(projectId))
      .then((rows) => !cancelled && Array.isArray(rows) && setDamageCount((n) => n ?? rows.length))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editing, offersDamages, projectId]);
  // El paso 5 trabaja sobre el proyecto guardado: solo en edición y si el borrador es igual al proyecto de la base.
  const baselineFingerprint = useMemo(() => draftFingerprint(initialDraft), [initialDraft]);
  const canOpenDamages = editing && offersDamages && draftFingerprint(draft) === baselineFingerprint;
  const requestedIndex = Math.max(0, steps.indexOf(draft.step));
  const stepIndex = steps[requestedIndex] === 'damages' && !canOpenDamages ? steps.indexOf('team') : requestedIndex;
  const step = steps[stepIndex];
  const errors = useMemo(() => stepErrors(step, draft, ctx), [step, draft, service, park, turbinesStatus, parkTurbines]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocked = errors.missing.length + errors.invalid.length > 0;
  // Técnicos ocupados en otro proyecto con fechas cruzadas con las de este: se piden al entrar al paso 4 y cada vez que
  // cambian las fechas. Si la consulta falla no se marca a nadie (la base sigue rechazando el choque al guardar).
  const [busyTechs, setBusyTechs] = useState({});
  useEffect(() => {
    if (step !== 'team') return undefined;
    let cancelled = false;
    setBusyTechs({});
    Promise.resolve(repo.listBusyTechnicians?.(projectId ?? null, draft.startDate, draft.endDate))
      .then((map) => !cancelled && setBusyTechs(map ?? {}))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, projectId, draft.startDate, draft.endDate]);
  const code = editing ? project.code : nextProjectCode(catalog.codes, year);
  // Daños por equipo tal como se leyeron de la base (no del borrador local, que puede ser viejo): bloquean «Quitar».
  const damageCounts = useMemo(
    () => Object.fromEntries((initialDraft.teams ?? []).filter((t) => t.id).map((t) => [t.id, t.damageCount ?? 0])),
    [initialDraft],
  );

  const canGoTo = (id) => {
    const target = steps.indexOf(id);
    if (target < 0) return false;
    if (id === 'damages') return canOpenDamages;
    return target <= stepIndex || steps.slice(0, target).every((s) => validateStep(s, draft, ctx).length === 0);
  };
  const goTo = (id) => {
    setDamagesNotice(false);
    set({ step: id });
  };
  const onStep = (id) => {
    if (canGoTo(id)) goTo(id);
    // La tarjeta 5 no abre con datos viejos (ni en alta, donde aún no hay proyecto): avisa por qué.
    else if (id === 'damages') setDamagesNotice(true);
  };

  /** Guarda (alta o edición) y sigue a `next`: 'damages' abre el paso 5 del proyecto guardado; 'finish', su detalle. */
  const submit = async (next = intent.current) => {
    if (busy.current) return;
    busy.current = true;
    intent.current = next;
    setSubmitting(true);
    setSubmitError('');
    try {
      // En edición `initialDraft` es el proyecto como se cargó de la base (un borrador local solo se restaura si su
      // huella coincide con él): lo que no cambió no se reescribe.
      const fields = projectFields(draft, { service, park, lockedTurbineIds }, editing ? initialDraft : undefined);
      // Antes de escribir nada: uno con daños o capturas no se quita (la base también lo rechaza).
      if (droppedLockedTurbines(fields.turbineIds, lockedTurbineIds).length > 0) throw new Error(tx(LOCKED_TURBINE));
      let id = project?.id;
      if (editing) {
        await repo.updateProject(id, fields);
      } else {
        // El código lo asigna la base al insertar (no se manda): el de la tarjeta 1 solo es una vista previa.
        // Seguir con daños lo crea como borrador; enviar a planeación, directo (una sola escritura).
        ({ id } = await repo.createProject(fields, { asDraft: next === 'damages' }));
      }
      if (editing && isDraft && next !== 'damages') await repo.finishDraft(id);
      clear();
      if (next !== 'damages') navigate(`/operaciones/proyectos/${id}`);
      // En edición se recarga el proyecto guardado (equipos nuevos ya con id) y se abre en el paso 5.
      else if (editing) onSavedToDamages?.();
      // En alta el proyecto ya existe: se sigue en su edición (recargar ahí vuelve al paso 5, no a un alta vacía).
      else navigate(`/operaciones/proyectos/${id}/editar?paso=${DAMAGES_PARAM}`, { replace: true });
    } catch (e) {
      setSubmitError(e?.message || (editing ? tx('No se pudo guardar el proyecto.') : tx('No se pudo crear el proyecto.')));
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  // Terminar el paso 5: los daños ya se guardaron al capturarlos; el proyecto sale de borrador (si lo era) y el borrador
  // local (igual al proyecto) se descarta.
  const finish = async () => {
    if (busy.current) return;
    busy.current = true;
    intent.current = 'finish';
    setSubmitting(true);
    setSubmitError('');
    try {
      await repo.finishDraft(project.id);
      clear();
      navigate(`/operaciones/proyectos/${project.id}`);
    } catch (e) {
      setSubmitError(e?.message || tx('No se pudo guardar el proyecto.'));
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  const onNext = () => {
    if (step === 'damages') return finish();
    if (step === 'team') return submit(offersDamages ? 'damages' : 'finish');
    return goTo(steps[stepIndex + 1]);
  };
  const onBack = () => goTo(steps[Math.max(0, stepIndex - 1)]);
  const finishLabel = editing && !isDraft ? tx('Guardar cambios') : tx('Enviar a planeación');
  const nextLabel = { team: offersDamages ? tx('Guardar y seguir con daños') : finishLabel, damages: tx('Terminar') }[step];
  // En Palas el paso 4 conserva el cierre de siempre como botón secundario (terminar sin capturar daños).
  const secondaryAction =
    step === 'team' && offersDamages ? { label: finishLabel, onClick: () => submit('finish'), disabled: blocked || submitting } : undefined;

  // Lo capturado en cada paso, solo con las partes que tienen dato.
  const joinParts = (parts) => parts.filter(Boolean).join(' • ');
  const teamKeys = new Set((draft.teams ?? []).map((t) => t.key));
  const teamCount = teamKeys.size;
  const techCount = (draft.technicianIds ?? []).filter((id) => teamKeys.has((draft.technicianTeams ?? {})[id])).length;
  // WTG elegidos y, si se sabe, el total del parque (los cargados; mientras no cargan, el número del catálogo).
  const chosenTurbines = (draft.turbineIds ?? []).length;
  const parkTotal = turbinesStatus === 'ready' && parkTurbines.length > 0 ? parkTurbines.length : park?.turbineCount;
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
      chosenTurbines ? tx('{{n}} WTG', { n: `${chosenTurbines}${parkTotal ? ` / ${parkTotal}` : ''}` }) : '',
      park?.model,
    ]),
    team:
      teamCount || techCount
        ? joinParts([
            teamCount === 1 ? tx('1 equipo') : tx('{{n}} equipos', { n: teamCount }),
            techCount === 1 ? tx('1 técnico') : tx('{{n}} técnicos', { n: techCount }),
          ])
        : '',
    // Antes de abrir el paso 5 no se sabe cuántos hay: queda «Sin capturar».
    damages: damageCount == null ? '' : damageCount === 0 ? tx('Sin daños') : damageCount === 1 ? tx('1 daño') : tx('{{n}} daños', { n: damageCount }),
  };

  const body = {
    service: <ServiceStep draft={draft} set={set} services={catalog.services} service={service} />,
    location: <LocationStep draft={draft} set={set} parks={catalog.parks} park={park} lockedTurbineIds={lockedTurbineIds} />,
    dates: (
      <DatesStep
        draft={draft}
        set={set}
        park={park}
        service={service}
        invalid={errors.invalid}
        turbines={parkTurbines}
        turbinesStatus={turbinesStatus}
        lockedTurbineIds={lockedTurbineIds}
        onRetryTurbines={retryTurbines}
      />
    ),
    team: (
      <>
        <TeamStep draft={draft} set={set} people={catalog.people} line={service?.line} damageCounts={damageCounts} turbines={parkTurbines} busy={busyTechs} />
        {turbinesFailed ? <p role="status" className="mt-3 text-xs text-ink-muted">{tx('No se pudieron cargar los aerogeneradores del parque.')}</p> : null}
      </>
    ),
    // Solo se llega en edición (`canOpenDamages`): la misma pantalla que la pestaña «Daños» del detalle.
    damages: editing ? <ProjectDamagesTab project={{ id: project.id }} onCountChange={setDamageCount} /> : null,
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
          steps={steps.map((id) => ({
            id,
            label: tx(STEP_LABELS[id]),
            detail: stepDetails[id],
            activeDetail: { team: tx('Asignando personal y equipos'), damages: tx('Capturando daños') }[id],
          }))}
          current={step}
          onStep={onStep}
          onBack={onBack}
          onNext={onNext}
          nextLabel={nextLabel}
          nextDisabled={step !== 'damages' && (blocked || submitting)}
          secondaryAction={secondaryAction}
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
          {damagesNotice ? (
            <div role="status" className={NOTICE}>
              {tx('Guarda los cambios para capturar daños')}
            </div>
          ) : null}
          {body}
          {submitError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error-text">
              <span className="min-w-0 flex-1">{submitError}</span>
              <button type="button" onClick={() => submit()} className={`${BTN_DANGER} h-9 px-3 text-xs sm:h-9`}>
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
  const [searchParams, setSearchParams] = useSearchParams();
  // Se lee de la URL al entrar y pasa a true al guardar y seguir con daños. Es estado propio (no la URL) porque el
  // router aplica la navegación como transición y el proyecto releído podría llegar antes que la URL nueva.
  const [startOnDamages, setStartOnDamages] = useState(() => searchParams.get('paso') === DAMAGES_PARAM);
  const [state, setState] = useState({ status: 'loading', project: null, error: '' });
  // Sube al guardar y seguir con daños: vuelve a leer el proyecto guardado (nueva base del borrador).
  const [revision, setRevision] = useState(0);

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
  }, [id, revision]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => load(), [load]);

  const savedToDamages = useCallback(() => {
    // En la URL para que recargar la página vuelva al paso 5.
    setSearchParams({ paso: DAMAGES_PARAM }, { replace: true });
    setStartOnDamages(true);
    // A «cargando» de inmediato: el asistente no se vuelve a montar con el proyecto de antes de guardar.
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    setRevision((r) => r + 1);
  }, [setSearchParams]);

  const { status, project, error } = state;
  // El borrador se arma una vez por lectura: `?paso=danos` abre el paso 5 (el asistente lo ignora si la línea no es
  // Palas o hay cambios sin guardar). El paso no cuenta en la huella.
  const wizard = useMemo(() => {
    if (status !== 'ready') return null;
    // El motivo de devolución y el flujo no son parte del borrador (no se guardan ni cuentan en su huella).
    // Los aerogeneradores con daños o capturas tampoco: solo bloquean su casilla en el paso 3.
    const { status: projectStatus, code, returnReason, workflowState, lockedTurbineIds = [], ...draft } = project;
    // `return_reason` también guarda motivos de pausa, cancelación o rechazo: solo es devolución comercial en
    // EN_PLANEACION (la misma condición con la que updateProject lo limpia).
    const commercialReturn = workflowState === 'EN_PLANEACION' && returnReason ? returnReason : null;
    return {
      locked: isProjectLocked(projectStatus),
      draft: startOnDamages ? { ...draft, step: 'damages' } : draft,
      code,
      commercialReturn,
      isDraft: workflowState === 'BORRADOR',
      lockedTurbineIds,
    };
  }, [status, project, startOnDamages]);

  if (wizard && !wizard.locked) {
    return (
      <WizardScreen
        key={`${id}:${revision}`}
        storageKey={`project-wizard-edit:${id}`}
        initialDraft={wizard.draft}
        project={{ id, code: wizard.code, commercialReturn: wizard.commercialReturn, lockedTurbineIds: wizard.lockedTurbineIds, isDraft: wizard.isDraft }}
        onSavedToDamages={savedToDamages}
      />
    );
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
