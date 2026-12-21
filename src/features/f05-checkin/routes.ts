// F05: POST /organizer/events/:id/checkin. Guarda da F01 → dono (R13) antes do corpo → R10 → página de gestão.
import type { FastifyInstance } from 'fastify';
import { requireOrganizer, sessionUser } from '../f01-accounts/index.js';
import { loadOwnedEvent, renderManagementPage } from '../f02-events/index.js';
import { checkIn } from './checkin.js';
import { CHECKIN_SECTION_ID } from './model.js';
import { html, notFoundPage } from './views.js';

type CheckInRequest = { Params: { id: string }; Body: unknown };

export function registerRoutes(app: FastifyInstance): void {
  app.post<CheckInRequest>('/organizer/events/:id/checkin', { onRequest: requireOrganizer }, async (request, reply) => {
    const user = sessionUser(request);
    // D4: dono primeiro, sem olhar o corpo; evento alheio ou inexistente → o mesmo 404 da F02.
    const owned = await loadOwnedEvent(user.id, request.params.id);
    if (!owned) return html(reply, 404, notFoundPage(user));
    const body = request.body;
    const code = body && typeof body === 'object' ? (body as Record<string, unknown>).code : undefined;
    const result = await checkIn(owned.id, code);
    // Relê para desenhar a página com o status atual (ex.: cancelado no meio).
    const event = (await loadOwnedEvent(user.id, owned.id)) ?? owned;
    // D5: toda resposta de R10 é 200, com a mensagem na própria seção.
    return renderManagementPage(request, reply, event, { status: 200, flash: { section: CHECKIN_SECTION_ID, message: result.message } });
  });
}
