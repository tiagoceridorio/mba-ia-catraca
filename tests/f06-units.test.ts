// F06: regra pura do cancelamento (model.ts não importa config, pool nem outra feature em tempo de execução).
import { describe, expect, it } from 'vitest';
import {
  CANCEL_NOT_PUBLISHED_MESSAGE,
  CANCEL_SECTION_ID,
  canCancel,
  cancelPath,
  ticketStatusOnCancel,
} from '../src/features/f06-cancellation/model.js';

describe('F06 canCancel', () => {
  it.each([
    ['draft', false],
    ['published', true],
    ['cancelled', false],
  ] as const)('%s → %s', (status, expected) => {
    expect(canCancel(status)).toBe(expected);
  });
});

describe('F06 ticketStatusOnCancel (R11)', () => {
  it.each([
    ['confirmed', 'refunded'],
    ['pending', 'cancelled'],
    ['declined', 'declined'],
    ['cancelled', 'cancelled'],
    ['refunded', 'refunded'],
  ] as const)('%s → %s', (status, expected) => {
    expect(ticketStatusOnCancel(status)).toBe(expected);
  });
});

describe('F06 textos e caminho', () => {
  it('mensagem exata, id da seção e caminho', () => {
    expect(CANCEL_NOT_PUBLISHED_MESSAGE).toBe('Só evento publicado pode ser cancelado');
    expect(CANCEL_SECTION_ID).toBe('cancelamento');
    expect(cancelPath('evt_x')).toBe('/organizer/events/evt_x/cancel');
  });
});
