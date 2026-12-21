// SQL explícito da tabela events.
import { pool, type Db, type Tx } from '../../db/pool.js';
import type { EventInput, EventRecord, EventStatus } from './model.js';

interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  venue: string;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  created_at: Date;
  published_at: Date | null;
  cancelled_at: Date | null;
}

const COLUMNS = 'id, organizer_id, name, starts_at, venue, capacity, price_cents, status, created_at, published_at, cancelled_at';

export function toRecord(row: EventRow): EventRecord {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    startsAt: row.starts_at,
    venue: row.venue,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    cancelledAt: row.cancelled_at,
  };
}

async function one(db: Db | Tx, sql: string, params: unknown[]): Promise<EventRecord | null> {
  const { rows } = await db.query<EventRow>(sql, params);
  return rows[0] ? toRecord(rows[0]) : null;
}

async function many(db: Db | Tx, sql: string, params: unknown[]): Promise<EventRecord[]> {
  const { rows } = await db.query<EventRow>(sql, params);
  return rows.map(toRecord);
}

/** Sempre rascunho: o INSERT não tem a coluna status (D8). */
export async function insertEvent(organizerId: string, input: EventInput, db: Db | Tx = pool): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO events (organizer_id, name, starts_at, venue, capacity, price_cents) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [organizerId, input.name, input.startsAt, input.venue, input.capacity, input.priceCents],
  );
  return rows[0]!.id;
}

export function listEventsByOrganizer(organizerId: string, db: Db | Tx = pool): Promise<EventRecord[]> {
  return many(db, `SELECT ${COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY starts_at, id`, [organizerId]);
}

/** null se não existe ou é de outro dono (R13). */
export function loadOwnedEvent(organizerId: string, eventId: string, db: Db | Tx = pool): Promise<EventRecord | null> {
  return one(db, `SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2`, [eventId, organizerId]);
}

/** Igual a loadOwnedEvent, travando a linha do evento (ordem evento → ingressos). */
export function lockOwnedEvent(tx: Tx, organizerId: string, eventId: string): Promise<EventRecord | null> {
  return one(tx, `SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`, [eventId, organizerId]);
}

/** Sem filtro de dono. */
export function getEvent(eventId: string, db: Db | Tx = pool): Promise<EventRecord | null> {
  return one(db, `SELECT ${COLUMNS} FROM events WHERE id = $1`, [eventId]);
}

/** SELECT ... FOR UPDATE da linha do evento (compra, R07; cancelamento). */
export function lockEvent(tx: Tx, eventId: string): Promise<EventRecord | null> {
  return one(tx, `SELECT ${COLUMNS} FROM events WHERE id = $1 FOR UPDATE`, [eventId]);
}

/** Publicados (não cancelados, R02), em ordem de início. */
export function listOnSaleEvents(db: Db | Tx = pool): Promise<EventRecord[]> {
  return many(db, `SELECT ${COLUMNS} FROM events WHERE status = 'published' ORDER BY starts_at, id`, []);
}

export async function updateEvent(tx: Tx, eventId: string, input: EventInput): Promise<void> {
  await tx.query(
    'UPDATE events SET name = $2, starts_at = $3, venue = $4, capacity = $5, price_cents = $6, updated_at = now() WHERE id = $1',
    [eventId, input.name, input.startsAt, input.venue, input.capacity, input.priceCents],
  );
}

/** Rascunho → publicado; no-op se já publicado ou cancelado. */
export async function publishEvent(tx: Tx, eventId: string): Promise<boolean> {
  const result = await tx.query(
    "UPDATE events SET status = 'published', published_at = now(), updated_at = now() WHERE id = $1 AND status = 'draft'",
    [eventId],
  );
  return (result.rowCount ?? 0) > 0;
}
