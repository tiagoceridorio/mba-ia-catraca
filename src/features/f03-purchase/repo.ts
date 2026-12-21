// SQL explícito da tabela tickets.
import { pool, type Db, type Tx } from '../../db/pool.js';
import type { GatewayOutcome } from './gateway.js';
import { normalizeTicketCode, type TicketChannel, type TicketRecord, type TicketStatus } from './model.js';

interface TicketRow {
  id: string;
  event_id: string;
  code: string;
  status: TicketStatus;
  channel: TicketChannel;
  buyer_user_id: string | null;
  buyer_email: string;
  price_cents: number;
  checked_in_at: Date | null;
  created_at: Date;
  resolved_at: Date | null;
}

const COLUMNS = 'id, event_id, code, status, channel, buyer_user_id, buyer_email, price_cents, checked_in_at, created_at, resolved_at';

export function toRecord(row: TicketRow): TicketRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    code: row.code,
    status: row.status,
    channel: row.channel,
    buyerUserId: row.buyer_user_id,
    buyerEmail: row.buyer_email,
    priceCents: row.price_cents,
    checkedInAt: row.checked_in_at,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

/** Vagas ocupadas (R05): pendentes + confirmados. É o contador registrado no gancho da F02. */
export async function occupiedSeats(db: Db | Tx, eventId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')",
    [eventId],
  );
  return rows[0]?.n ?? 0;
}

export interface NewTicket {
  eventId: string;
  code: string;
  channel: TicketChannel;
  buyerUserId: string | null;
  buyerEmail: string;
  priceCents: number;
  cardLast4: string;
  gatewayOutcome: GatewayOutcome;
  delaySeconds: number;
}

/** null quando o código já existe (ON CONFLICT DO NOTHING não aborta a transação; quem chama tenta outro código). */
export async function insertTicket(tx: Tx, t: NewTicket): Promise<TicketRecord | null> {
  const { rows } = await tx.query<TicketRow>(
    `INSERT INTO tickets (event_id, code, channel, buyer_user_id, buyer_email, price_cents, card_last4, gateway_outcome, payment_due_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(secs => $9))
     ON CONFLICT (code) DO NOTHING
     RETURNING ${COLUMNS}`,
    [t.eventId, t.code, t.channel, t.buyerUserId, t.buyerEmail, t.priceCents, t.cardLast4, t.gatewayOutcome, t.delaySeconds],
  );
  return rows[0] ? toRecord(rows[0]) : null;
}

export async function getTicket(ticketId: string, db: Db | Tx = pool): Promise<TicketRecord | null> {
  const { rows } = await db.query<TicketRow>(`SELECT ${COLUMNS} FROM tickets WHERE id = $1`, [ticketId]);
  return rows[0] ? toRecord(rows[0]) : null;
}

/** Código normalizado (trim + maiúsculas) antes da busca. */
export async function findTicketByCode(code: string, db: Db | Tx = pool): Promise<TicketRecord | null> {
  const { rows } = await db.query<TicketRow>(`SELECT ${COLUMNS} FROM tickets WHERE code = $1`, [normalizeTicketCode(code)]);
  return rows[0] ? toRecord(rows[0]) : null;
}

export interface BuyerTicket extends TicketRecord {
  eventName: string;
  eventStartsAt: Date;
}

/** «Meus ingressos»: só os do comprador, mais recente primeiro. */
export async function listTicketsByBuyer(userId: string, db: Db | Tx = pool): Promise<BuyerTicket[]> {
  const { rows } = await db.query<TicketRow & { event_name: string; event_starts_at: Date }>(
    `SELECT t.id, t.event_id, t.code, t.status, t.channel, t.buyer_user_id, t.buyer_email, t.price_cents, t.checked_in_at,
            t.created_at, t.resolved_at, e.name AS event_name, e.starts_at AS event_starts_at
       FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE t.buyer_user_id = $1
      ORDER BY t.created_at DESC, t.id`,
    [userId],
  );
  return rows.map((row) => ({ ...toRecord(row), eventName: row.event_name, eventStartsAt: row.event_starts_at }));
}

/**
 * Passo do worker (D6): aplica as respostas vencidas só a ingressos pendentes, numa instrução. SKIP LOCKED pula
 * ingressos travados (ex.: cancelamento da F06); o worker não trava o evento. Devolve quantos ingressos mudaram.
 */
export async function applyDueGatewayResponses(db: Db, limit = 200): Promise<number> {
  const result = await db.query(
    `UPDATE tickets t
        SET status = CASE t.gateway_outcome WHEN 'approved' THEN 'confirmed' ELSE 'declined' END,
            resolved_at = now(), updated_at = now()
      WHERE t.id IN (SELECT id FROM tickets
                      WHERE status = 'pending' AND payment_due_at <= now()
                      ORDER BY payment_due_at LIMIT $1
                      FOR UPDATE SKIP LOCKED)
        AND t.status = 'pending'`,
    [limit],
  );
  return result.rowCount ?? 0;
}
