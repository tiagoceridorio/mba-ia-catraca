// F05: SQL explícito. A única escrita é o UPDATE condicional de checked_in_at (spec §2).
import type { Db, Tx } from '../../db/pool.js';
import type { EventStatus } from '../f02-events/index.js';

/**
 * Trava compartilhada da linha do evento (D3): conflita com o FOR UPDATE do cancelamento e da compra, mas não com
 * outro check-in. Devolve null se o evento não existe.
 */
export async function lockEventStatusForCheckIn(tx: Tx, eventId: string): Promise<EventStatus | null> {
  const { rows } = await tx.query<{ status: EventStatus }>('SELECT status FROM events WHERE id = $1 FOR SHARE', [eventId]);
  return rows[0]?.status ?? null;
}

/** Marca o check-in só se o ingresso é do evento, está confirmado e ainda não passou pela porta. */
export async function markCheckedIn(tx: Tx, ticketId: string, eventId: string): Promise<boolean> {
  const { rows } = await tx.query<{ id: string }>(
    `UPDATE tickets SET checked_in_at = now(), updated_at = now()
      WHERE id = $1 AND event_id = $2 AND status = 'confirmed' AND checked_in_at IS NULL
      RETURNING id`,
    [ticketId, eventId],
  );
  return rows.length === 1;
}

/** «Check-ins» de R12: confirmados que já passaram pelo check-in (estornados saem da contagem). */
export async function countCheckIns(db: Db | Tx, eventId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status = 'confirmed' AND checked_in_at IS NOT NULL",
    [eventId],
  );
  return rows[0]?.n ?? 0;
}
