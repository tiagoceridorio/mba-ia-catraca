// F04: módulos puros (não importam config nem pool).
import { describe, expect, it } from 'vitest';
import { PARTNER_ERRORS, errorBody } from '../src/features/f04-partner-api/errors.js';
import { PARTNER_KEY_HEADER, isPartnerKey } from '../src/features/f04-partner-api/key.js';
import { toPartnerEvent, toPartnerPurchase, toPartnerTicket } from '../src/features/f04-partner-api/serialize.js';
import { parsePurchaseBody } from '../src/features/f04-partner-api/validation.js';

const KEY = 'catraca-parceiro-dev';
const CARD = '4000000000000001';

describe('F04 errors', () => {
  it('códigos exatos do brief', () => {
    expect(PARTNER_ERRORS).toEqual({
      unauthorized: 'unauthorized',
      invalid_request: 'invalid_request',
      event_not_available: 'event_not_available',
      sold_out: 'sold_out',
      ticket_not_found: 'ticket_not_found',
      internal_error: 'internal_error',
    });
    expect(JSON.stringify(errorBody('sold_out'))).toBe('{"error":"sold_out"}');
  });
});

describe('F04 isPartnerKey (D2)', () => {
  it('cabeçalho minúsculo, como o Node entrega', () => {
    expect(PARTNER_KEY_HEADER).toBe('x-api-key');
  });

  it('aceita a chave exata', () => {
    expect(isPartnerKey(KEY, KEY)).toBe(true);
  });

  it.each([
    ['undefined', undefined],
    ['vazia', ''],
    ['maiúsculas', KEY.toUpperCase()],
    ['espaço no fim', `${KEY} `],
    ['espaço no início', ` ${KEY}`],
    ['prefixo', KEY.slice(0, -1)],
    ['um caractere a mais', `${KEY}x`],
    ['lista repetida', [KEY, KEY]],
    ['número', 123],
    ['null', null],
  ])('recusa %s', (_label, header) => {
    expect(isPartnerKey(header, KEY)).toBe(false);
  });

  it('chave esperada vazia nunca casa', () => {
    expect(isPartnerKey('', '')).toBe(false);
  });
});

describe('F04 parsePurchaseBody (D3, D4)', () => {
  it('aceita e normaliza o e-mail', () => {
    expect(parsePurchaseBody(JSON.stringify({ buyerEmail: ' Ana@Example.COM ', cardNumber: CARD }))).toEqual({
      ok: true,
      value: { buyerEmail: 'ana@example.com', cardNumber: CARD },
    });
  });

  it('ignora campos extras e aceita espaços nas pontas do cartão', () => {
    const raw = JSON.stringify({ buyerEmail: 'ana@example.com', cardNumber: ` ${CARD} `, priceCents: 1, status: 'confirmed', channel: 'showcase', eventId: 'x' });
    const parsed = parsePurchaseBody(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(Object.keys(parsed.value)).toEqual(['buyerEmail', 'cardNumber']);
  });

  it.each([undefined, null, 123, '', '{', 'null', '[]', '1', '"x"', 'true', '{}'])('recusa corpo %j', (raw) => {
    expect(parsePurchaseBody(raw)).toEqual({ ok: false });
  });

  it.each([
    ['ausente', undefined],
    ['vazio', ''],
    ['sem arroba', 'ana-sem-arroba'],
    ['sem domínio', 'ana@'],
    ['sem ponto', 'ana@exemplo'],
    ['número', 123],
    ['longo demais', `${'a'.repeat(250)}@example.com`],
  ])('recusa e-mail %s', (_label, buyerEmail) => {
    expect(parsePurchaseBody(JSON.stringify({ buyerEmail, cardNumber: CARD }))).toEqual({ ok: false });
  });

  it.each([
    ['ausente', undefined],
    ['15 dígitos', '400000000000001'],
    ['17 dígitos', '40000000000000011'],
    ['com espaços', '4000 0000 0000 0001'],
    ['com hífens', '4000-0000-0000-0001'],
    ['com letra', '400000000000000A'],
    ['número JSON', 4000000000000001],
    ['vazio', ''],
  ])('recusa cartão %s', (_label, cardNumber) => {
    expect(parsePurchaseBody(JSON.stringify({ buyerEmail: 'ana@example.com', cardNumber }))).toEqual({ ok: false });
  });
});

describe('F04 serializadores (D7)', () => {
  const event = {
    id: 'evt_3f9a1c2b7d4e',
    organizerId: 'u1',
    name: 'Jazz no Porão',
    startsAt: new Date('2030-03-11T00:00:00Z'),
    venue: 'Porão',
    capacity: 10,
    priceCents: 10000,
    status: 'published' as const,
    createdAt: new Date(),
    publishedAt: new Date(),
    cancelledAt: null,
  };
  const ticket = {
    id: 'tkt_51a0b2c3d4e5',
    eventId: 'evt_3f9a1c2b7d4e',
    code: 'K7Q2M9XA',
    status: 'confirmed' as const,
    channel: 'partner' as const,
    buyerUserId: null,
    buyerEmail: 'ana@example.com',
    priceCents: 10000,
    checkedInAt: null,
    createdAt: new Date(),
    resolvedAt: new Date(),
  };

  it('evento: chaves e formato exatos', () => {
    const out = toPartnerEvent(event, 2);
    expect(Object.keys(out)).toEqual(['id', 'name', 'startsAt', 'priceCents', 'availableSeats']);
    expect(JSON.stringify(out)).toBe(
      '{"id":"evt_3f9a1c2b7d4e","name":"Jazz no Porão","startsAt":"2030-03-10T21:00:00-03:00","priceCents":10000,"availableSeats":2}',
    );
  });

  it('compra: chaves exatas', () => {
    const out = toPartnerPurchase({ ...ticket, status: 'pending' });
    expect(Object.keys(out)).toEqual(['ticketId', 'code', 'status']);
    expect(JSON.stringify(out)).toBe('{"ticketId":"tkt_51a0b2c3d4e5","code":"K7Q2M9XA","status":"pending"}');
  });

  it('ingresso: chaves exatas e checkedIn por checkedInAt', () => {
    const out = toPartnerTicket(ticket);
    expect(Object.keys(out)).toEqual(['ticketId', 'code', 'eventId', 'status', 'checkedIn']);
    expect(JSON.stringify(out)).toBe(
      '{"ticketId":"tkt_51a0b2c3d4e5","code":"K7Q2M9XA","eventId":"evt_3f9a1c2b7d4e","status":"confirmed","checkedIn":false}',
    );
    expect(toPartnerTicket({ ...ticket, checkedInAt: new Date() }).checkedIn).toBe(true);
  });
});
