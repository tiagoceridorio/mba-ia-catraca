// F05: check-in (R10) numa transação: trava compartilhada do evento → ingresso → regra → marcação condicional (D3).
import { withTransaction } from '../../db/pool.js';
import { findTicketByCode } from '../f03-purchase/index.js';
import { CHECKIN_MESSAGES, classifyCheckIn, normalizeCodeInput, type CheckInOutcome } from './model.js';
import { lockEventStatusForCheckIn, markCheckedIn } from './repo.js';

export interface CheckInResult {
  outcome: CheckInOutcome;
  message: string;
  ticketId: string | null;
}

function result(outcome: CheckInOutcome, ticketId: string | null): CheckInResult {
  return { outcome, message: CHECKIN_MESSAGES[outcome], ticketId };
}

/** R10 na ordem; só `admitted` grava. Não confere dono: quem chama já passou por loadOwnedEvent. */
export async function checkIn(eventId: string, code: unknown): Promise<CheckInResult> {
  const typed = normalizeCodeInput(code);
  if (typed === '') return result('invalid_ticket', null);
  return withTransaction(async (tx) => {
    const eventStatus = await lockEventStatusForCheckIn(tx, eventId);
    if (eventStatus === null) return result('invalid_ticket', null);
    const ticket = await findTicketByCode(typed, tx);
    const outcome = classifyCheckIn({ eventId, eventStatus, ticket });
    if (outcome !== 'admitted' || !ticket) return result(outcome, ticket && ticket.eventId === eventId ? ticket.id : null);
    if (await markCheckedIn(tx, ticket.id, eventId)) return result('admitted', ticket.id);
    // Outro check-in ganhou a corrida: em READ COMMITTED a releitura vê o último commit; reclassifica.
    const again = await findTicketByCode(typed, tx);
    const retry = classifyCheckIn({ eventId, eventStatus, ticket: again });
    // A releitura nunca libera: o UPDATE condicional acabou de dizer que não havia o que marcar.
    return result(retry === 'admitted' ? 'already_used' : retry, ticket.id);
  });
}
