// F06: POST /organizer/events/:id/cancel. Guarda da F01 → dono (R13) → só publicado → 303. O corpo é ignorado (D6).
import type { FastifyInstance } from 'fastify';
import { requireOrganizer, sessionUser } from '../f01-accounts/index.js';
import { managementPath, renderManagementPage } from '../f02-events/index.js';
import { cancelEvent } from './cancel.js';
import { CANCEL_NOT_PUBLISHED_MESSAGE, CANCEL_SECTION_ID } from './model.js';
import { html, notFoundPage } from './views.js';

export function registerRoutes(app: FastifyInstance): void {
  app.post<{ Params: { id: string } }>('/organizer/events/:id/cancel', { onRequest: requireOrganizer }, async (request, reply) => {
    const user = sessionUser(request);
    const result = await cancelEvent(user.id, request.params.id);
    switch (result.kind) {
      case 'not_found':
        return html(reply, 404, notFoundPage(user));
      case 'not_published':
        return renderManagementPage(request, reply, result.event, {
          status: 409,
          flash: { section: CANCEL_SECTION_ID, message: CANCEL_NOT_PUBLISHED_MESSAGE },
        });
      case 'cancelled':
        return reply.redirect(managementPath(result.eventId), 303);
    }
  });
}
