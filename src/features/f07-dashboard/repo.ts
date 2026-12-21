// F07: SQL explícito, só leitura e sem travas (D6).
import type { Db, Tx } from '../../db/pool.js';
import { availableSeats, type EventStatus } from '../f02-events/index.js';
import type { DashboardNumbers } from './model.js';

interface DashboardRow {
  capacity: number;
  status: EventStatus;
  confirmed: number;
  pending: number;
  check_ins: number;
  refunded: number;
  revenue_cents: number;
}

/**
 * Evento e ingressos numa instrução só: os seis números saem do mesmo retrato do banco (D1). Devolve null se o evento
 * não existe ou é de outro organizador (D5, R13). A receita fica em bigint: int estouraria em R$ 21.474.836,47 (D3).
 */
export async function loadDashboard(db: Db | Tx, organizerId: string, eventId: string): Promise<DashboardNumbers | null> {
  const { rows } = await db.query<DashboardRow>(
    `SELECT e.capacity, e.status,
            count(t.id) FILTER (WHERE t.status = 'confirmed')::int AS confirmed,
            count(t.id) FILTER (WHERE t.status = 'pending')::int AS pending,
            count(t.id) FILTER (WHERE t.status = 'confirmed' AND t.checked_in_at IS NOT NULL)::int AS check_ins,
            count(t.id) FILTER (WHERE t.status = 'refunded')::int AS refunded,
            coalesce(sum(t.price_cents) FILTER (WHERE t.status = 'confirmed'), 0)::bigint AS revenue_cents
       FROM events e LEFT JOIN tickets t ON t.event_id = e.id
      WHERE e.id = $1 AND e.organizer_id = $2
      GROUP BY e.id`,
    [eventId, organizerId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    confirmed: row.confirmed,
    pending: row.pending,
    checkIns: row.check_ins,
    availableSeats: availableSeats(row, row.pending + row.confirmed),
    revenueCents: row.revenue_cents,
    refunded: row.refunded,
  };
}
