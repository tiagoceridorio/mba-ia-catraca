// F06: regra pura do cancelamento (sem banco, sem config). Só imports de tipo de outras features.
import type { EventRecord, EventStatus } from '../f02-events/index.js';
import type { TicketStatus } from '../f03-purchase/index.js';

export type CancelResult =
  | { kind: 'not_found' }
  | { kind: 'not_published'; event: EventRecord }
  | { kind: 'cancelled'; eventId: string; refunded: number; cancelled: number };

export const CANCEL_NOT_PUBLISHED_MESSAGE = 'Só evento publicado pode ser cancelado';

export const CANCEL_SECTION_ID = 'cancelamento';

export function cancelPath(eventId: string): string {
  return `/organizer/events/${eventId}/cancel`;
}

/** Só evento publicado é cancelado (D4): rascunho e já cancelado, não. */
export function canCancel(status: EventStatus): boolean {
  return status === 'published';
}

/** R11: confirmado → estornado, pendente → cancelado, os outros iguais. A instrução SQL do repo.ts faz o mesmo. */
export function ticketStatusOnCancel(status: TicketStatus): TicketStatus {
  if (status === 'confirmed') return 'refunded';
  if (status === 'pending') return 'cancelled';
  return status;
}
