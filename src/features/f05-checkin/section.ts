// F05: seção «Check-in» da página de gestão (R04). Disponível em qualquer status do evento (D7).
import type { ManagementSection } from '../types.js';
import { CHECKIN_SECTION_ID } from './model.js';
import { checkInSectionHtml } from './views.js';

export const checkInSection: ManagementSection = {
  id: CHECKIN_SECTION_ID,
  order: 20,
  render: async ({ eventId, flash }) => checkInSectionHtml(eventId, flash),
};
