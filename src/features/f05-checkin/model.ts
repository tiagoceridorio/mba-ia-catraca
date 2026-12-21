// F05: regra de R10 pura (sem banco, sem config). Só imports de tipo de outras features.
import type { EventStatus } from '../f02-events/index.js';
import type { TicketRecord } from '../f03-purchase/index.js';

export type CheckInOutcome = 'invalid_ticket' | 'event_cancelled' | 'not_confirmed' | 'already_used' | 'admitted';

/** As cinco mensagens exatas de R10, na ordem da lista do brief. */
export const CHECKIN_MESSAGES: Record<CheckInOutcome, string> = {
  invalid_ticket: 'Ingresso inválido para este evento',
  event_cancelled: 'Evento cancelado',
  not_confirmed: 'Ingresso não confirmado',
  already_used: 'Ingresso já utilizado',
  admitted: 'Entrada liberada',
};

export const CHECKIN_SECTION_ID = 'checkin';

export function checkInPath(eventId: string): string {
  return `/organizer/events/${eventId}/checkin`;
}

export interface CheckInState {
  eventId: string;
  eventStatus: EventStatus | null;
  ticket: Pick<TicketRecord, 'eventId' | 'status' | 'checkedInAt'> | null;
}

/** R10 (D1): a primeira situação verdadeira, nesta ordem. */
export function classifyCheckIn({ eventId, eventStatus, ticket }: CheckInState): CheckInOutcome {
  if (ticket === null || ticket.eventId !== eventId || eventStatus === null) return 'invalid_ticket';
  if (eventStatus === 'cancelled') return 'event_cancelled';
  if (ticket.status !== 'confirmed') return 'not_confirmed';
  if (ticket.checkedInAt !== null) return 'already_used';
  return 'admitted';
}

/** Ter passado pelo check-in não é status: é a coluna checked_in_at preenchida (é o `checkedIn` da API). */
export function isCheckedIn(ticket: Pick<TicketRecord, 'checkedInAt'>): boolean {
  return ticket.checkedInAt !== null;
}

/** Campo do formulário (D2): não-string (ausente, repetido) → ''; tira espaços das pontas. A caixa fica com a F03. */
export function normalizeCodeInput(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}
