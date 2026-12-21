// Validação do formulário de evento (R01). Pura: recebe `now`, não lê relógio.
import type { EventInput } from './model.js';

export const EVENT_MESSAGES = {
  name: 'Informe o nome do evento',
  startsAt: 'Informe a data e hora de início',
  startsAtPast: 'A data de início precisa estar no futuro',
  venue: 'Informe o local',
  capacity: 'A lotação precisa ser um número inteiro maior ou igual a 1',
  price: 'Informe um preço maior que zero, em reais (ex.: 150,00)',
} as const;

export const EVENT_FIELDS = ['name', 'startsAt', 'venue', 'capacity', 'price'] as const;
export type EventField = (typeof EVENT_FIELDS)[number];
export type EventFormValues = Record<EventField, string>;

export const MAX_NAME = 120;
export const MAX_VENUE = 200;
export const MAX_CAPACITY = 100_000;
export const MAX_PRICE_CENTS = 100_000_000;

/** Offset fixo de Brasília (sem horário de verão desde 2019; fuso fora de escopo no PRD). */
const BRT_OFFSET_HOURS = 3;

const PLAIN_PRICE = /^(\d{1,12})(?:[.,](\d{1,2}))?$/;
const THOUSANDS_PRICE = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/;

/** Reais em texto (`150`, `150,5`, `150.50`, `1.234,56`) → centavos inteiros; null se inválido, ≤ 0 ou > R$ 1.000.000,00. */
export function parsePriceToCents(raw: string): number | null {
  const text = raw.trim();
  const match = PLAIN_PRICE.exec(text) ?? THOUSANDS_PRICE.exec(text);
  if (!match) return null;
  const reais = Number(match[1]!.replace(/\./g, ''));
  const cents = Number((match[2] ?? '').padEnd(2, '0'));
  const total = reais * 100 + cents;
  if (!Number.isSafeInteger(total) || total < 1 || total > MAX_PRICE_CENTS) return null;
  return total;
}

const STARTS_AT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** `AAAA-MM-DDTHH:MM` (input datetime-local) em horário de Brasília → Date; null se fora do formato ou inexistente. */
export function parseStartsAt(raw: string): Date | null {
  const match = STARTS_AT.exec(raw.trim());
  if (!match) return null;
  const [y, mo, d, h, mi, s] = match.slice(1).map((v) => Number(v ?? '0')) as [number, number, number, number, number, number];
  const local = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  const sameParts =
    local.getUTCFullYear() === y && local.getUTCMonth() === mo - 1 && local.getUTCDate() === d &&
    local.getUTCHours() === h && local.getUTCMinutes() === mi && local.getUTCSeconds() === s;
  if (!sameParts) return null;
  return new Date(local.getTime() + BRT_OFFSET_HOURS * 60 * 60 * 1000);
}

function parseCapacity(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d{1,7}$/.test(text)) return null;
  const value = Number(text);
  return value >= 1 && value <= MAX_CAPACITY ? value : null;
}

function text(body: unknown, key: string): string {
  const value = body && typeof body === 'object' ? (body as Record<string, unknown>)[key] : undefined;
  return typeof value === 'string' ? value : '';
}

/** Valores digitados, como vieram (para devolver no formulário). Campos fora da lista são ignorados. */
export function formValues(body: unknown): EventFormValues {
  return {
    name: text(body, 'name'),
    startsAt: text(body, 'startsAt'),
    venue: text(body, 'venue'),
    capacity: text(body, 'capacity'),
    price: text(body, 'price'),
  };
}

export type EventFormResult =
  | { ok: true; value: EventInput }
  | { ok: false; errors: Partial<Record<EventField, string>>; values: EventFormValues };

export function validateEventForm(body: unknown, now: Date): EventFormResult {
  const values = formValues(body);
  const errors: Partial<Record<EventField, string>> = {};

  const name = values.name.trim();
  if (name.length < 1 || name.length > MAX_NAME) errors.name = EVENT_MESSAGES.name;

  const startsAt = parseStartsAt(values.startsAt);
  if (!startsAt) errors.startsAt = EVENT_MESSAGES.startsAt;
  else if (startsAt.getTime() <= now.getTime()) errors.startsAt = EVENT_MESSAGES.startsAtPast;

  const venue = values.venue.trim();
  if (venue.length < 1 || venue.length > MAX_VENUE) errors.venue = EVENT_MESSAGES.venue;

  const capacity = parseCapacity(values.capacity);
  if (capacity === null) errors.capacity = EVENT_MESSAGES.capacity;

  const priceCents = parsePriceToCents(values.price);
  if (priceCents === null) errors.price = EVENT_MESSAGES.price;

  if (Object.keys(errors).length > 0 || !startsAt || capacity === null || priceCents === null) {
    return { ok: false, errors, values };
  }
  return { ok: true, value: { name, startsAt, venue, capacity, priceCents } };
}
