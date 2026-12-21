// Rotas HTTP da F03. Compra e «Meus ingressos» passam por requireParticipant (F01) antes do handler.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { pool } from '../../db/pool.js';
import { getSessionUser, requireParticipant, sessionUser, type SessionUser } from '../f01-accounts/index.js';
import { availableSeats, getEvent, isOnSale, type EventRecord } from '../f02-events/index.js';
import { CARD_INVALID_MESSAGE, SOLD_OUT_MESSAGE } from './model.js';
import { purchaseTicket } from './purchase.js';
import { listTicketsByBuyer, occupiedSeats } from './repo.js';
import { eventPage, eventUnavailablePage, myTicketsPage } from './views.js';

const HTML = 'text/html; charset=utf-8';

/** Toda página termina em quebra de linha (ferramentas de linha leem a última linha inteira). */
function html(reply: FastifyReply, status: number, body: string): FastifyReply {
  return reply.code(status).type(HTML).send(body.endsWith('\n') ? body : `${body}\n`);
}

type IdParams = { Params: { id: string } };

/** Evento à venda (publicado) ou null: rascunho, cancelado e inexistente são o mesmo caso (R02, D11). */
async function loadOnSale(id: string): Promise<EventRecord | null> {
  const event = await getEvent(id);
  return event && isOnSale(event) ? event : null;
}

async function renderEvent(
  reply: FastifyReply,
  status: number,
  event: EventRecord,
  user: SessionUser | null,
  message?: string,
): Promise<FastifyReply> {
  const available = availableSeats(event, await occupiedSeats(pool, event.id));
  return html(reply, status, eventPage(event, user, { available, message }));
}

function cardField(body: unknown): string {
  const value = body && typeof body === 'object' ? (body as Record<string, unknown>).cardNumber : undefined;
  return typeof value === 'string' ? value : '';
}

export function registerRoutes(app: FastifyInstance): void {
  const participant = { onRequest: requireParticipant };

  app.get<IdParams>('/events/:id', async (request, reply) => {
    const user = await getSessionUser(request);
    const event = await loadOnSale(request.params.id);
    if (!event) return html(reply, 404, eventUnavailablePage(user));
    return renderEvent(reply, 200, event, user);
  });

  // O evento vem da URL, o preço da linha travada e o comprador da sessão; outros campos do corpo são ignorados.
  app.post<IdParams>('/events/:id/purchase', participant, async (request, reply) => {
    const user = sessionUser(request);
    const result = await purchaseTicket({
      eventId: request.params.id,
      buyer: { userId: user.id, email: user.email },
      cardNumber: cardField(request.body),
      channel: 'showcase',
    });
    if (result.ok) return reply.redirect('/me/tickets', 303);
    // Cartão inválido num evento fora de venda responde o 404 do evento: não há formulário para corrigir (D2).
    const event = await loadOnSale(request.params.id);
    if (!event || result.error === 'event_not_available') return html(reply, 404, eventUnavailablePage(user));
    if (result.error === 'invalid_card') return renderEvent(reply, 422, event, user, CARD_INVALID_MESSAGE);
    return html(reply, 409, eventPage(event, user, { available: 0, message: SOLD_OUT_MESSAGE }));
  });

  // R09: só os ingressos do participante logado.
  app.get('/me/tickets', participant, async (request, reply) => {
    const user = sessionUser(request);
    return html(reply, 200, myTicketsPage(user, await listTicketsByBuyer(user.id)));
  });
}
