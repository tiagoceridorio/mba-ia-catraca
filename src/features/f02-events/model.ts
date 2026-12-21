// Modelo do evento e regras puras (sem banco, sem config).
export type EventStatus = 'draft' | 'published' | 'cancelled';

export interface EventRecord {
  id: string;
  organizerId: string;
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  createdAt: Date;
  publishedAt: Date | null;
  cancelledAt: Date | null;
}

/** Dados editáveis do evento, já validados (preço em centavos). */
export interface EventInput {
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
}

export const EVENT_CANCELLED_MESSAGE = 'Evento cancelado não pode ser alterado';

/** À venda = publicado (cancelado e rascunho ficam fora, R02). */
export function isOnSale(event: Pick<EventRecord, 'status'>): boolean {
  return event.status === 'published';
}

/** Vagas disponíveis (R05): cancelado → 0; senão lotação − ocupadas, nunca negativo. */
export function availableSeats(event: Pick<EventRecord, 'capacity' | 'status'>, occupied: number): number {
  if (event.status === 'cancelled') return 0;
  return Math.max(event.capacity - occupied, 0);
}

export function canEdit(status: EventStatus): boolean {
  return status !== 'cancelled';
}

export function canPublish(status: EventStatus): boolean {
  return status === 'draft';
}

/** Lotação nova abaixo das vagas ocupadas é recusada (R07 ao editar). */
export function capacityError(capacity: number, occupied: number): string | null {
  return capacity < occupied ? `A lotação não pode ser menor que as vagas ocupadas (${occupied})` : null;
}
