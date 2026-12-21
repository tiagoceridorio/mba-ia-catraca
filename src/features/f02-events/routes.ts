// Rotas HTTP da F02. Toda rota /organizer/... passa por requireOrganizer (F01) antes do handler.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireOrganizer, sessionUser } from '../f01-accounts/index.js';
import { insertEvent, listEventsByOrganizer } from './repo.js';
import { validateEventForm } from './validation.js';
import { myEventsPage, newEventPage } from './views.js';

export const HTML = 'text/html; charset=utf-8';

export function html(reply: FastifyReply, status: number, body: string): FastifyReply {
  return reply.code(status).type(HTML).send(body);
}

export function registerRoutes(app: FastifyInstance): void {
  const organizer = { onRequest: requireOrganizer };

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
    return reply.redirect(`/organizer/events/${id}`, 303);
  });
}
