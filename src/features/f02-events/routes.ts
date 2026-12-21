// Rotas HTTP da F02. Toda rota /organizer/... passa por requireOrganizer (F01) antes do handler.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool, withTransaction } from '../../db/pool.js';
import { getSessionUser, requireOrganizer, sessionUser } from '../f01-accounts/index.js';
import { managementPath, renderManagementPage } from './management.js';
import { availableSeats, capacityError, EVENT_CANCELLED_MESSAGE, type EventRecord } from './model.js';
import {
  insertEvent,
  listEventsByOrganizer,
  listOnSaleEvents,
  loadOwnedEvent,
  lockOwnedEvent,
  publishEvent,
  updateEvent,
} from './repo.js';
import { countOccupiedSeats } from './seats.js';
import { formValues, validateEventForm, type EventFormValues } from './validation.js';
import { myEventsPage, newEventPage, notFoundPage, showcasePage } from './views.js';

export const HTML = 'text/html; charset=utf-8';

/** Toda página termina em quebra de linha: ferramentas de linha (cat, sort, uniq) leem a última linha inteira. */
export function html(reply: FastifyReply, status: number, body: string): FastifyReply {
  return reply.code(status).type(HTML).send(body.endsWith('\n') ? body : `${body}\n`);
}

type IdParams = { Params: { id: string } };

type EditOutcome =
  | { kind: 'not-found' }
  | { kind: 'cancelled'; event: EventRecord }
  | { kind: 'invalid'; event: EventRecord; status: 409 | 422; errors: Record<string, string>; values: EventFormValues }
  | { kind: 'ok' };

type PublishOutcome = { kind: 'not-found' } | { kind: 'cancelled'; event: EventRecord } | { kind: 'ok' };

function notFound(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return html(reply, 404, notFoundPage(sessionUser(request)));
}

export function registerRoutes(app: FastifyInstance): void {
  const organizer = { onRequest: requireOrganizer };

  // Vitrine pública (D2): só publicados (R02), com vagas pelo gancho da lotação (D3).
  app.get('/', async (request, reply) => {
    const events = await listOnSaleEvents();
    const items = await Promise.all(
      events.map(async (event) => ({ event, available: availableSeats(event, await countOccupiedSeats(pool, event.id)) })),
    );
    return html(reply, 200, showcasePage(await getSessionUser(request), items));
  });

  app.get('/organizer/events', organizer, async (request, reply) => {
    const user = sessionUser(request);
    return html(reply, 200, myEventsPage(user, await listEventsByOrganizer(user.id)));
  });

  app.get('/organizer/events/new', organizer, async (request, reply) => html(reply, 200, newEventPage(sessionUser(request))));

  app.post('/organizer/events', organizer, async (request, reply) => {
    const user = sessionUser(request);
    // status, organizer_id e organizerId do corpo são ignorados: o evento é sempre rascunho de quem está logado (D8).
    const result = validateEventForm(request.body, new Date());
    if (!result.ok) return html(reply, 422, newEventPage(user, { values: result.values, errors: result.errors }));
    const id = await insertEvent(user.id, result.value);
    return reply.redirect(managementPath(id), 303);
  });

  app.get<IdParams>('/organizer/events/:id', organizer, async (request, reply) => {
    const event = await loadOwnedEvent(sessionUser(request).id, request.params.id);
    if (!event) return notFound(request, reply);
    return renderManagementPage(request, reply, event);
  });

  // D4: trava o evento do dono → 404 → 409 cancelado → 422 → contagem → 409 lotação → UPDATE, numa transação.
  app.post<IdParams>('/organizer/events/:id/edit', organizer, async (request, reply) => {
    const organizerId = sessionUser(request).id;
    const outcome = await withTransaction<EditOutcome>(async (tx) => {
      const event = await lockOwnedEvent(tx, organizerId, request.params.id);
      if (!event) return { kind: 'not-found' };
      if (event.status === 'cancelled') return { kind: 'cancelled', event };
      const result = validateEventForm(request.body, new Date());
      if (!result.ok) {
        return { kind: 'invalid', event, status: 422, errors: result.errors as Record<string, string>, values: result.values };
      }
      const occupied = await countOccupiedSeats(tx, event.id);
      const error = capacityError(result.value.capacity, occupied);
      if (error) {
        return { kind: 'invalid', event, status: 409, errors: { capacity: error }, values: formValues(request.body) };
      }
      await updateEvent(tx, event.id, result.value);
      return { kind: 'ok' };
    });
    switch (outcome.kind) {
      case 'not-found':
        return notFound(request, reply);
      case 'cancelled':
        return renderManagementPage(request, reply, outcome.event, { status: 409, message: EVENT_CANCELLED_MESSAGE });
      case 'invalid':
        return renderManagementPage(request, reply, outcome.event, {
          status: outcome.status,
          formErrors: outcome.errors,
          formValues: outcome.values,
        });
      case 'ok':
        return reply.redirect(managementPath(request.params.id), 303);
    }
  });

  // Corpo ignorado (vazio, com ou sem Content-Type). Já publicado → no-op, 303.
  app.post<IdParams>('/organizer/events/:id/publish', organizer, async (request, reply) => {
    const organizerId = sessionUser(request).id;
    const outcome = await withTransaction<PublishOutcome>(async (tx) => {
      const event = await lockOwnedEvent(tx, organizerId, request.params.id);
      if (!event) return { kind: 'not-found' };
      if (event.status === 'cancelled') return { kind: 'cancelled', event };
      await publishEvent(tx, event.id);
      return { kind: 'ok' };
    });
    if (outcome.kind === 'not-found') return notFound(request, reply);
    if (outcome.kind === 'cancelled') {
      return renderManagementPage(request, reply, outcome.event, { status: 409, message: EVENT_CANCELLED_MESSAGE });
    }
    return reply.redirect(managementPath(request.params.id), 303);
  });
}
