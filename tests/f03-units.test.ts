// F03: módulos puros (não importam config nem pool).
import { randomInt } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { drawGatewayResponse } from '../src/features/f03-purchase/gateway.js';
import {
  cardLast4,
  generateTicketCode,
  isValidCardNumber,
  normalizeTicketCode,
  TICKET_CODE_RE,
  ticketStatusLabel,
} from '../src/features/f03-purchase/model.js';

describe('F03 isValidCardNumber', () => {
  it.each(['4000000000000001', ' 4000000000000001 ', '0000000000000000'])('aceita %j', (raw) => {
    expect(isValidCardNumber(raw)).toBe(true);
  });

  it.each([
    '400000000000001',
    '40000000000000011',
    '4000 0000 0000 0001',
    '4000-0000-0000-0001',
    '400000000000000A',
    '４０００００００００００００01',
    '',
    '   ',
    undefined,
    null,
    4000000000000001,
    ['4000000000000001'],
  ])('recusa %j', (raw) => {
    expect(isValidCardNumber(raw)).toBe(false);
  });

  it('cardLast4 devolve os 4 últimos dígitos sem espaços das pontas', () => {
    expect(cardLast4(' 4000000000000003 ')).toBe('0003');
  });
});

describe('F03 drawGatewayResponse', () => {
  const almostOne = () => 0.9999999;
  const zero = () => 0;
  it.each([
    ['0001', 'approved', 2, 4.5],
    ['0002', 'declined', 2, 4.5],
    ['0003', 'approved', 30, 39.5],
    ['0004', 'declined', 30, 39.5],
    ['0009', 'declined', 2, 4.5],
    ['1234', 'declined', 2, 4.5],
  ])('final %s → %s em [%d; %d]', (last4, outcome, min, max) => {
    const low = drawGatewayResponse(last4, zero, 1);
    const high = drawGatewayResponse(last4, almostOne, 1);
    expect(low).toEqual({ outcome, delaySeconds: min });
    expect(high.outcome).toBe(outcome);
    expect(high.delaySeconds).toBeGreaterThan(min);
    expect(high.delaySeconds).toBeLessThanOrEqual(max);
    for (let i = 0; i < 1000; i++) {
      const r = drawGatewayResponse(last4, Math.random, 1);
      expect(r.delaySeconds).toBeGreaterThanOrEqual(min);
      expect(r.delaySeconds).toBeLessThanOrEqual(max);
    }
  });

  it('a escala multiplica o atraso', () => {
    expect(drawGatewayResponse('0003', zero, 0.1).delaySeconds).toBeCloseTo(3, 10);
    expect(drawGatewayResponse('0001', almostOne, 0.1).delaySeconds).toBeLessThanOrEqual(0.45);
    expect(drawGatewayResponse('0001', zero, 0.1).delaySeconds).toBeCloseTo(0.2, 10);
  });
});

describe('F03 generateTicketCode', () => {
  it('10 000 códigos de 8 caracteres no alfabeto sem ambíguos', () => {
    for (let i = 0; i < 10_000; i++) expect(generateTicketCode(randomInt)).toMatch(TICKET_CODE_RE);
  });

  it('random fixo dá código fixo', () => {
    expect(generateTicketCode(() => 0)).toBe('AAAAAAAA');
    expect(generateTicketCode((max) => max - 1)).toBe('99999999');
    expect(TICKET_CODE_RE.test('K7Q2M9XA')).toBe(true);
    expect(TICKET_CODE_RE.test('K7Q2M9XI')).toBe(false);
    expect(TICKET_CODE_RE.test('K7Q2M9X0')).toBe(false);
  });

  it('normalizeTicketCode tira espaços e põe em maiúsculas', () => {
    expect(normalizeTicketCode(' k7q2m9xa ')).toBe('K7Q2M9XA');
  });
});

describe('F03 ticketStatusLabel', () => {
  it.each([
    ['pending', 'pendente'],
    ['confirmed', 'confirmado'],
    ['declined', 'recusado'],
    ['cancelled', 'cancelado'],
    ['refunded', 'estornado'],
  ] as const)('%s → %s', (status, label) => {
    expect(ticketStatusLabel(status)).toBe(label);
  });
});
