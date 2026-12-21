// F06: SQL explícito. As duas escritas rodam na mesma transação, depois de lockOwnedEvent (spec §2).
import type { Db, Tx } from '../../db/pool.js';

/** Publicado → cancelado. Devolve false se o evento não estava publicado. */
export async function markEventCancelled(tx: Tx, eventId: string): Promise<boolean> {
  const result = await tx.query(
    "UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1 AND status = 'published'",
    [eventId],
  );
  return result.rowCount === 1;
}

/**
 * Todos os ingressos vivos numa instrução (D1): confirmado → estornado, pendente → cancelado. Se o worker está
 * aplicando uma resposta no mesmo instante, o UPDATE espera e reavalia a versão nova da linha (D3).
 */
export async function transitionTicketsOnCancel(tx: Tx, eventId: string): Promise<{ refunded: number; cancelled: number }> {
  const { rows } = await tx.query<{ status: 'refunded' | 'cancelled' }>(
    `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END, updated_at = now()
      WHERE event_id = $1 AND status IN ('pending', 'confirmed')
      RETURNING status`,
    [eventId],
  );
  const refunded = rows.filter((row) => row.status === 'refunded').length;
  return { refunded, cancelled: rows.length - refunded };
}

async function countByStatus(db: Db | Tx, eventId: string, status: 'refunded' | 'cancelled'): Promise<number> {
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status = $2', [
    eventId,
    status,
  ]);
  return rows[0]?.n ?? 0;
}

/** «Estornados» de R12. */
export function countRefunded(db: Db | Tx, eventId: string): Promise<number> {
  return countByStatus(db, eventId, 'refunded');
}

/** Ingressos que estavam pendentes quando o evento foi cancelado. */
export function countCancelledTickets(db: Db | Tx, eventId: string): Promise<number> {
  return countByStatus(db, eventId, 'cancelled');
}
