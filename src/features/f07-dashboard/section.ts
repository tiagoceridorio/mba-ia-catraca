// F07: seção «Painel» da página de gestão (R04, R12), a primeira. Disponível em qualquer status do evento (D6).
import { pool } from '../../db/pool.js';
import type { ManagementSection } from '../types.js';
import { DASHBOARD_SECTION_ID } from './model.js';
import { loadDashboard } from './repo.js';
import { dashboardSectionHtml } from './views.js';

export const dashboardSection: ManagementSection = {
  id: DASHBOARD_SECTION_ID,
  order: 10,
  render: async ({ eventId, organizerId }) => {
    const numbers = await loadDashboard(pool, organizerId, eventId);
    return numbers ? dashboardSectionHtml(numbers) : '';
  },
};
