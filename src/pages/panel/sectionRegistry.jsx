import React from 'react';
import ProjectsProgressSection from './sections/ProjectsProgressSection';
import CommercialQueueSection from './sections/CommercialQueueSection';
import TiTicketsSection from './sections/TiTicketsSection';
import DocEvidenceSection from './sections/DocEvidenceSection';
import HsePendingSection from './sections/HsePendingSection';
import PlannerDailySection from './sections/PlannerDailySection';
import PlannerWeeklySection from './sections/PlannerWeeklySection';
import RepairReviewsSection from './sections/RepairReviewsSection';
import WarehouseTeamsSection from './sections/WarehouseTeamsSection';
import WarehouseWeekSection from './sections/WarehouseWeekSection';
import { ClientPublishedSection, PlaceholderSection, QualityTreeSection } from './sections/PlaceholderSections';

// id de sección → componente. Todos reciben { roleKey, line }.
const placeholder = (id) => () => <PlaceholderSection id={id} />;

export const SECTIONS = Object.freeze({
  planner_daily: PlannerDailySection,
  planner_weekly_monday: PlannerWeeklySection,
  projects_progress: ProjectsProgressSection,
  team_performance: placeholder('team_performance'),
  repair_reviews: RepairReviewsSection,
  commercial_queue: CommercialQueueSection,
  doc_evidence: DocEvidenceSection,
  doc_reminders: placeholder('doc_reminders'),
  hse_month: HsePendingSection,
  rh_expiring: placeholder('rh_expiring'),
  rh_week: placeholder('rh_week'),
  quality_tree: QualityTreeSection,
  repairer_wtg: placeholder('repairer_wtg'),
  client_published: ClientPublishedSection,
  ti_tickets: TiTicketsSection,
  warehouse_teams: WarehouseTeamsSection,
  warehouse_week: WarehouseWeekSection,
});
