// Serviço de compra (D1, D2, D4, D5, D8), usado pela vitrine (F03) e pela API de parceiros (F04).
// Único arquivo da F03 que lê config.
import { randomInt } from 'node:crypto';
import { config } from '../../config.js';
import { withTransaction } from '../../db/pool.js';
import { normalizeEmail } from '../f01-accounts/index.js';
import { isOnSale, lockEvent } from '../f02-events/index.js';
import { drawGatewayResponse } from './gateway.js';
import { cardLast4, generateTicketCode, isValidCardNumber, type PurchaseResult, type TicketChannel } from './model.js';
import { insertTicket, occupiedSeats } from './repo.js';

const CODE_ATTEMPTS = 5;

export interface PurchaseInput {
  eventId: string;
  buyer: { userId: string | null; email: string };
  cardNumber: string;
  channel: TicketChannel;
}

/**
 * Cartão (sem transação) → trava a linha do evento → à venda → ocupadas (pendentes + confirmados) → vaga →
 * ingresso pendente com o preço da linha travada e a resposta do gateway já sorteada. Dentro da transação, só o tx.
 */
export async function purchaseTicket(input: PurchaseInput): Promise<PurchaseResult> {
  if (!isValidCardNumber(input.cardNumber)) return { ok: false, error: 'invalid_card' };
  const last4 = cardLast4(input.cardNumber);
  const email = normalizeEmail(input.buyer.email);
  return withTransaction<PurchaseResult>(async (tx) => {
    const event = await lockEvent(tx, input.eventId);
    if (!event || !isOnSale(event)) return { ok: false, error: 'event_not_available' };
    if ((await occupiedSeats(tx, event.id)) >= event.capacity) return { ok: false, error: 'sold_out' };
    const gateway = drawGatewayResponse(last4, Math.random, config.gatewayDelayScale);
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
      const ticket = await insertTicket(tx, {
        eventId: event.id,
        code: generateTicketCode(randomInt),
        channel: input.channel,
        buyerUserId: input.buyer.userId,
        buyerEmail: email,
        priceCents: event.priceCents,
        cardLast4: last4,
        gatewayOutcome: gateway.outcome,
        delaySeconds: gateway.delaySeconds,
      });
      if (ticket) return { ok: true, ticket };
    }
    throw new Error(`não foi possível gerar código único de ingresso em ${CODE_ATTEMPTS} tentativas`);
  });
}
