// Rotas da API de parceiros (spec §5). Único arquivo da F04 que lê config. Tudo aqui vale só no escopo encapsulado
// da F04 (o src/app.ts registra cada feature num escopo próprio): hook da chave, parser e tratador de erro.
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../../config.js';
import { pool } from '../../db/pool.js';
import { availableSeats, listOnSaleEvents } from '../f02-events/index.js';
import { getTicket, occupiedSeats } from '../f03-purchase/index.js';
import { errorBody, type PartnerErrorCode } from './errors.js';
import { PARTNER_KEY_HEADER, isPartnerKey } from './key.js';
import { toPartnerEvent, toPartnerTicket } from './serialize.js';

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

  // D9: busca só pelo id; qualquer outra coisa → 404.
  scope.get<{ Params: { ticketId: string } }>('/api/partner/tickets/:ticketId', async (request, reply) => {
    const ticket = await getTicket(request.params.ticketId);
    if (!ticket) return fail(reply, 404, 'ticket_not_found');
    return reply.code(200).send(toPartnerTicket(ticket));
  });
}
