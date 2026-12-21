// Modelo do ingresso e regras puras (sem banco, sem config).
export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
export type TicketChannel = 'showcase' | 'partner';

export interface TicketRecord {
  id: string;
  eventId: string;
  code: string;
  status: TicketStatus;
  channel: TicketChannel;
  buyerUserId: string | null;
  buyerEmail: string;
  priceCents: number;
  checkedInAt: Date | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export type PurchaseError = 'invalid_card' | 'event_not_available' | 'sold_out';

/** Erros verificados nessa ordem: cartão → evento → vaga (a ordem do brief para a API). */
export type PurchaseResult = { ok: true; ticket: TicketRecord } | { ok: false; error: PurchaseError };

export const CARD_INVALID_MESSAGE = 'Número do cartão precisa ter 16 dígitos';
export const SOLD_OUT_MESSAGE = 'Ingressos esgotados';
export const EVENT_UNAVAILABLE_MESSAGE = 'Evento indisponível para venda';

const STATUS_LABELS: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

/** Rótulos do brief: pendente, confirmado, recusado, cancelado, estornado. */
export function ticketStatusLabel(status: TicketStatus): string {
  return STATUS_LABELS[status];
}

const CARD_RE = /^[0-9]{16}$/;

/** String com exatamente 16 dígitos ASCII, depois de tirar espaços só das pontas (D3). */
export function isValidCardNumber(raw: unknown): boolean {
  return typeof raw === 'string' && CARD_RE.test(raw.trim());
}

/** Últimos 4 dígitos de um cartão já validado (o número completo nunca é persistido). */
export function cardLast4(card: string): string {
  return card.trim().slice(-4);
}

/** A–Z sem I e O, mais 2–9: 32 símbolos sem ambíguos (D5). */
export const TICKET_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const TICKET_CODE_LENGTH = 8;
export const TICKET_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

/** Código de 8 caracteres; `randomInt(max)` devolve inteiro em [0, max) (ex.: `crypto.randomInt`). */
export function generateTicketCode(randomInt: (max: number) => number): string {
  let code = '';
  for (let i = 0; i < TICKET_CODE_LENGTH; i++) code += TICKET_CODE_ALPHABET[randomInt(TICKET_CODE_ALPHABET.length)];
  return code;
}

/** Código digitado → forma guardada (trim + maiúsculas). */
export function normalizeTicketCode(raw: string): string {
  return raw.trim().toUpperCase();
}
