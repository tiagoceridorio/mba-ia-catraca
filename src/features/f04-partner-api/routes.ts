// Rotas da API de parceiros (spec §5). Único arquivo da F04 que lê config. Tudo aqui vale só no escopo encapsulado
// da F04 (o src/app.ts registra cada feature num escopo próprio): hook da chave, parser e tratador de erro.
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../../config.js';
import { pool } from '../../db/pool.js';
import { availableSeats, listOnSaleEvents } from '../f02-events/index.js';
import { getTicket, occupiedSeats, purchaseTicket } from '../f03-purchase/index.js';
import { errorBody, type PartnerErrorCode } from './errors.js';
import { PARTNER_KEY_HEADER, isPartnerKey } from './key.js';
import { toPartnerEvent, toPartnerPurchase, toPartnerTicket } from './serialize.js';
import { parsePurchaseBody } from './validation.js';

export const BODY_LIMIT = 8 * 1024;

function fail(reply: FastifyReply, status: number, code: PartnerErrorCode): FastifyReply {
  return reply.code(status).send(errorBody(code));
}

/** D1: roda no onRequest, antes do parser; sem chave válida nada mais é conferido. */
async function requirePartnerKey(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!isPartnerKey(request.headers[PARTNER_KEY_HEADER], config.partnerApiKey)) {
    await fail(reply, 401, 'unauthorized');
  }
}

export function registerRoutes(scope: FastifyInstance): void {
  scope.addHook('onRequest', requirePartnerKey);

  // D3: o corpo chega como texto, qualquer Content-Type; a validação (inclusive JSON.parse) é da F04 → 422 único.
  scope.removeAllContentTypeParsers();
  scope.addContentTypeParser('*', { parseAs: 'string', bodyLimit: BODY_LIMIT }, (_request, body, done) => done(null, body));

  scope.setErrorHandler((error: FastifyError, request, reply) => {
    if (typeof error.code === 'string' && error.code.startsWith('FST_ERR_CTP_')) return fail(reply, 422, 'invalid_request');
    request.log.error({ err: error }, 'erro inesperado na API de parceiros');
    return fail(reply, 500, 'internal_error');
  });

  // D6: publicados (F02), vagas pelo mesmo contador da F03; esgotado continua listado com 0.
  scope.get('/api/partner/events', async (_request, reply) => {
    const events = await listOnSaleEvents();
    const body = await Promise.all(events.map(async (event) => toPartnerEvent(event, availableSeats(event, await occupiedSeats(pool, event.id)))));
    return reply.code(200).send(body);
  });

  // D4, D5: corpo (422) → evento (404) → vaga (409), tudo pelo purchaseTicket da F03 (trava a linha do evento).
  // O evento vem da URL, o preço da linha travada e o canal é sempre partner; campos extras do corpo são ignorados.
  scope.post<{ Params: { eventId: string } }>('/api/partner/events/:eventId/purchases', { bodyLimit: BODY_LIMIT }, async (request, reply) => {
    const parsed = parsePurchaseBody(request.body);
    if (!parsed.ok) return fail(reply, 422, 'invalid_request');
    const result = await purchaseTicket({
      eventId: request.params.eventId,
      buyer: { userId: null, email: parsed.value.buyerEmail },
      cardNumber: parsed.value.cardNumber,
      channel: 'partner',
    });
    if (result.ok) return reply.code(202).send(toPartnerPurchase(result.ticket));
    switch (result.error) {
      case 'event_not_available':
        return fail(reply, 404, 'event_not_available');
      case 'sold_out':
        return fail(reply, 409, 'sold_out');
      case 'invalid_card':
        return fail(reply, 422, 'invalid_request');
    }
  });

  // D9: busca só pelo id; qualquer outra coisa → 404.
  scope.get<{ Params: { ticketId: string } }>('/api/partner/tickets/:ticketId', async (request, reply) => {
    const ticket = await getTicket(request.params.ticketId);
    if (!ticket) return fail(reply, 404, 'ticket_not_found');
    return reply.code(200).send(toPartnerTicket(ticket));
  });
}
