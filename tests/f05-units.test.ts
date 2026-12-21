// F05: regra pura de R10 (model.ts não importa config, pool nem outra feature em tempo de execução).
import { describe, expect, it } from 'vitest';
import {
  CHECKIN_MESSAGES,
  CHECKIN_SECTION_ID,
  checkInPath,
  classifyCheckIn,
  isCheckedIn,
  normalizeCodeInput,
  type CheckInOutcome,
} from '../src/features/f05-checkin/model.js';

type EventStatus = 'draft' | 'published' | 'cancelled';
type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';

const EVENT = 'evt_aaaaaaaaaaaa';
const OTHER = 'evt_bbbbbbbbbbbb';
const WHEN = new Date('2030-03-10T23:00:00Z');

describe('F05 CHECKIN_MESSAGES', () => {
  it('traz as cinco mensagens exatas de R10', () => {
    expect(CHECKIN_MESSAGES).toEqual({
      invalid_ticket: 'Ingresso inválido para este evento',
      event_cancelled: 'Evento cancelado',
      not_confirmed: 'Ingresso não confirmado',
      already_used: 'Ingresso já utilizado',
      admitted: 'Entrada liberada',
    });
  });
});

/**
 * Oráculo escrito como a lista de R10 do brief: percorre as situações na ordem e devolve a primeira verdadeira.
 * Não reaproveita a implementação.
 */
function oracle(eventStatus: EventStatus | null, ticket: { eventId: string; status: TicketStatus; checkedInAt: Date | null } | null): CheckInOutcome {
  const situations: Array<[boolean, CheckInOutcome]> = [
    [ticket === null || ticket.eventId !== EVENT || eventStatus === null, 'invalid_ticket'],
    [eventStatus === 'cancelled', 'event_cancelled'],
    [ticket?.status !== 'confirmed', 'not_confirmed'],
    [ticket?.checkedInAt != null, 'already_used'],
    [true, 'admitted'],
  ];
  return situations.find(([holds]) => holds)![1];
}

describe('F05 classifyCheckIn', () => {
  const eventStatuses: Array<EventStatus | null> = ['draft', 'published', 'cancelled', null];
  const ticketStatuses: TicketStatus[] = ['pending', 'confirmed', 'declined', 'cancelled', 'refunded'];
  const cases: Array<{ label: string; eventStatus: EventStatus | null; ticket: { eventId: string; status: TicketStatus; checkedInAt: Date | null } | null }> = [];
  for (const eventStatus of eventStatuses) {
    cases.push({ label: `${eventStatus} + nenhum ingresso`, eventStatus, ticket: null });
    for (const owner of [EVENT, OTHER]) {
      for (const status of ticketStatuses) {
        // O CHECK do banco só permite check-in em confirmado ou estornado.
        const checkins = status === 'confirmed' || status === 'refunded' ? [null, WHEN] : [null];
        for (const checkedInAt of checkins) {
          cases.push({
            label: `${eventStatus} + ${owner === EVENT ? 'do evento' : 'de outro evento'} ${status}${checkedInAt ? ' com check-in' : ''}`,
            eventStatus,
            ticket: { eventId: owner, status, checkedInAt },
          });
        }
      }
    }
  }

  it('cobre a varredura inteira', () => {
    expect(cases.length).toBe(4 * (1 + 2 * 7));
  });

  it.each(cases)('$label', ({ eventStatus, ticket }) => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus, ticket })).toBe(oracle(eventStatus, ticket));
  });

  it('outro evento, confirmado → inválido', () => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus: 'published', ticket: { eventId: OTHER, status: 'confirmed', checkedInAt: null } })).toBe(
      'invalid_ticket',
    );
  });

  it('evento cancelado + estornado com check-in → Evento cancelado', () => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus: 'cancelled', ticket: { eventId: EVENT, status: 'refunded', checkedInAt: WHEN } })).toBe(
      'event_cancelled',
    );
  });

  it('evento cancelado + pendente → Evento cancelado', () => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus: 'cancelled', ticket: { eventId: EVENT, status: 'pending', checkedInAt: null } })).toBe(
      'event_cancelled',
    );
  });

  it('evento cancelado + código de outro evento → inválido (situação 1 antes da 2)', () => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus: 'cancelled', ticket: { eventId: OTHER, status: 'confirmed', checkedInAt: null } })).toBe(
      'invalid_ticket',
    );
  });

  it('publicado + recusado → não confirmado', () => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus: 'published', ticket: { eventId: EVENT, status: 'declined', checkedInAt: null } })).toBe(
      'not_confirmed',
    );
  });

  it('publicado + confirmado com check-in → já utilizado', () => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus: 'published', ticket: { eventId: EVENT, status: 'confirmed', checkedInAt: WHEN } })).toBe(
      'already_used',
    );
  });

  it('publicado + confirmado sem check-in → liberada', () => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus: 'published', ticket: { eventId: EVENT, status: 'confirmed', checkedInAt: null } })).toBe(
      'admitted',
    );
  });

  it('evento inexistente → inválido', () => {
    expect(classifyCheckIn({ eventId: EVENT, eventStatus: null, ticket: { eventId: EVENT, status: 'confirmed', checkedInAt: null } })).toBe(
      'invalid_ticket',
    );
  });
});

describe('F05 normalizeCodeInput', () => {
  it('tira espaços das pontas e mantém a caixa (a F03 normaliza)', () => {
    expect(normalizeCodeInput(' k7q2m9xa ')).toBe('k7q2m9xa');
    expect(normalizeCodeInput('   ')).toBe('');
  });

  it.each([undefined, null, ['A', 'B'], 42, {}])('não-string %j → vazio', (raw) => {
    expect(normalizeCodeInput(raw)).toBe('');
  });
});

describe('F05 isCheckedIn, checkInPath e id da seção', () => {
  it('isCheckedIn é checkedInAt não nulo', () => {
    expect(isCheckedIn({ checkedInAt: null })).toBe(false);
    expect(isCheckedIn({ checkedInAt: WHEN })).toBe(true);
  });

  it('checkInPath', () => {
    expect(checkInPath('evt_x')).toBe('/organizer/events/evt_x/checkin');
  });

  it('id da seção', () => {
    expect(CHECKIN_SECTION_ID).toBe('checkin');
  });
});
