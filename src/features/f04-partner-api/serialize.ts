// Corpos de resposta com exatamente os campos do brief, nessa ordem (D7). Puro: importa só arquivos puros (D8).
import { toApiStartsAt } from '../f02-events/format.js';
import type { EventRecord } from '../f02-events/model.js';
import type { TicketRecord, TicketStatus } from '../f03-purchase/model.js';

export interface PartnerEvent {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
}

export interface PartnerPurchase {
  ticketId: string;
  code: string;
  status: TicketStatus;
}

export interface PartnerTicket {
  ticketId: string;
  code: string;
  eventId: string;
  status: TicketStatus;
  checkedIn: boolean;
}

/** Objeto novo com as chaves do brief; nunca espalha o registro (venue, capacity, status, dono não vazam). */
export function toPartnerEvent(event: Pick<EventRecord, 'id' | 'name' | 'startsAt' | 'priceCents'>, available: number): PartnerEvent {
  return {
    id: event.id,
    name: event.name,
    startsAt: toApiStartsAt(event.startsAt),
    priceCents: event.priceCents,
    availableSeats: available,
  };
}

export function toPartnerPurchase(ticket: Pick<TicketRecord, 'id' | 'code' | 'status'>): PartnerPurchase {
  return { ticketId: ticket.id, code: ticket.code, status: ticket.status };
}

export function toPartnerTicket(ticket: Pick<TicketRecord, 'id' | 'code' | 'eventId' | 'status' | 'checkedInAt'>): PartnerTicket {
  return {
    ticketId: ticket.id,
    code: ticket.code,
    eventId: ticket.eventId,
    status: ticket.status,
    checkedIn: ticket.checkedInAt !== null,
  };
}
