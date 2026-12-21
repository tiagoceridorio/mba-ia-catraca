// F06: cancelamento (R11) numa transação só: trava do evento do dono → evento → ingressos (D1, D2).
import { withTransaction } from '../../db/pool.js';
import { lockOwnedEvent } from '../f02-events/index.js';
import { canCancel, type CancelResult } from './model.js';
import { markEventCancelled, transitionTicketsOnCancel } from './repo.js';

/** Evento alheio ou inexistente → not_found; rascunho ou já cancelado → not_published; nada gravado nos dois casos. */
export async function cancelEvent(organizerId: string, eventId: string): Promise<CancelResult> {
  return withTransaction<CancelResult>(async (tx) => {
    const event = await lockOwnedEvent(tx, organizerId, eventId);
    if (!event) return { kind: 'not_found' };
    if (!canCancel(event.status)) return { kind: 'not_published', event };
    // Com a linha travada e publicada, o UPDATE condicional sempre acha a linha; se não achar, desfaz tudo.
    if (!(await markEventCancelled(tx, event.id))) throw new Error(`evento ${event.id} travado não pôde ser cancelado`);
    const counts = await transitionTicketsOnCancel(tx, event.id);
    return { kind: 'cancelled', eventId: event.id, ...counts };
  });
}
