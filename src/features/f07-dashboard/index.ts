import type { FeatureModule } from '../types.js';
import { dashboardSection } from './section.js';

// F07 Painel: ver docs/features/F07-painel/. Só a feature F07 edita esta pasta.
export const feature: FeatureModule = { id: 'F07', managementSections: [dashboardSection] };

// API pública da F07 (spec §2).
export type { DashboardNumbers } from './model.js';
export { DASHBOARD_SECTION_ID } from './model.js';
export { loadDashboard } from './repo.js';
