// F06: seção «Cancelamento» da página de gestão (R04), a última: a ação é destrutiva.
import { pool } from '../../db/pool.js';
import { loadOwnedEvent } from '../f02-events/index.js';
import type { ManagementSection } from '../types.js';
import { CANCEL_SECTION_ID } from './model.js';
import { countCancelledTickets, countRefunded } from './repo.js';
import { cancelSectionHtml } from './views.js';

export const cancelSection: ManagementSection = {
  id: CANCEL_SECTION_ID,
  order: 90,
  render: async ({ eventId, organizerId, flash }) => {
    const event = await loadOwnedEvent(organizerId, eventId);
    if (!event) return '';
    const [refunded, cancelled] =
      event.status === 'cancelled'
        ? await Promise.all([countRefunded(pool, event.id), countCancelledTickets(pool, event.id)])
        : [0, 0];
    return cancelSectionHtml(event, { refunded, cancelled }, flash);
  },
};
