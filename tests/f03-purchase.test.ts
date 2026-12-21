// F03: integração HTTP contra APP_URL, banco via DATABASE_URL e worker real do projeto efêmero dos gates.
import { randomBytes, randomInt } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca', max: 4 });
const SCALE = Number(process.env.GATEWAY_DELAY_SCALE ?? '1');
const RUN = `${Date.now()}${randomBytes(3).toString('hex')}`;
const COOKIE = 'catraca_session';
const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const CARD = {
  approveFast: '4000000000000001',
  declineFast: '4000000000000002',
  approveSlow: '4000000000000003',
  declineSlow: '4000000000000004',
  other: '4000000000000009',
};

afterAll(async () => {
  await db.end();
});

interface Res {
  status: number;
  location: string | null;
  body: string;
}

async function request(method: 'GET' | 'POST', path: string, opts: { form?: Record<string, string>; token?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.cookie = `${COOKIE}=${opts.token}`;
  let body: string | undefined;
  if (opts.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.form).toString();
  }
  const res = await fetch(`${APP_URL}${path}`, { method, headers, body, redirect: 'manual' });
  return { status: res.status, location: res.headers.get('location'), body: await res.text() };
}

function sessionFrom(res: Response, who: string): string {
  const line = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
  if (res.status !== 303 || !line) throw new Error(`sessão de ${who} falhou: ${res.status}`);
  return line.slice(COOKIE.length + 1).split(';')[0]!;
}

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${APP_URL}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }).toString(),
    redirect: 'manual',
  });
  return sessionFrom(res, email);
}

async function signup(name: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${APP_URL}/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ name, email, password }).toString(),
    redirect: 'manual',
  });
  return sessionFrom(res, email);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let tokenA = '';
let tokenP = '';
let participantId = '';

beforeAll(async () => {
  tokenA = await login('org.a@example.com', 'catraca-org-a');
  tokenP = await login('participante@example.com', 'catraca-participante');
  const { rows } = await db.query<{ id: string }>("SELECT id FROM users WHERE email = 'participante@example.com'");
  participantId = rows[0]!.id;
});

function eventForm(name: string, capacity: number, price = '10,00'): Record<string, string> {
  return { name, startsAt: '2030-03-10T21:00', venue: 'Bar F03', capacity: String(capacity), price };
}

async function createEvent(label: string, capacity: number, opts: { price?: string; publish?: boolean } = {}): Promise<{ id: string; name: string }> {
  const name = `${label} F03 ${RUN}`;
  const res = await request('POST', '/organizer/events', { token: tokenA, form: eventForm(name, capacity, opts.price) });
  expect(res.status).toBe(303);
  const id = res.location?.replace('/organizer/events/', '') ?? '';
  expect(id).toMatch(/^evt_[0-9a-f]{12}$/);
  if (opts.publish !== false) {
    const pub = await request('POST', `/organizer/events/${id}/publish`, { token: tokenA });
    expect(pub.status).toBe(303);
  }
  return { id, name };
}

function editCapacity(event: { id: string; name: string }, capacity: number, price = '10,00'): Promise<Res> {
  return request('POST', `/organizer/events/${event.id}/edit`, { token: tokenA, form: eventForm(event.name, capacity, price) });
}

function buy(eventId: string, card: string | undefined, token = tokenP, extra: Record<string, string> = {}): Promise<Res> {
  const form: Record<string, string> = { ...extra };
  if (card !== undefined) form.cardNumber = card;
  return request('POST', `/events/${eventId}/purchase`, { token, form });
}

interface TicketRow {
  id: string;
  code: string;
  status: string;
  channel: string;
  buyer_user_id: string | null;
  buyer_email: string;
  price_cents: number;
  card_last4: string;
  gateway_outcome: string;
  due_s: number;
  resolved_s: number | null;
  resolved_at: Date | null;
}

async function tickets(eventId: string): Promise<TicketRow[]> {
  const { rows } = await db.query<TicketRow>(
    `SELECT id, code, status, channel, buyer_user_id, buyer_email, price_cents, card_last4, gateway_outcome, resolved_at,
            EXTRACT(EPOCH FROM payment_due_at - created_at)::float8 AS due_s,
            EXTRACT(EPOCH FROM resolved_at - created_at)::float8 AS resolved_s
       FROM tickets WHERE event_id = $1 ORDER BY created_at, id`,
    [eventId],
  );
  return rows;
}

async function capacityOf(eventId: string): Promise<number> {
  const { rows } = await db.query<{ capacity: number }>('SELECT capacity FROM events WHERE id = $1', [eventId]);
  return rows[0]!.capacity;
}

function randomCode(): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

/** Ingresso posto direto no banco, com resposta longe no futuro (o worker não o toca enquanto pendente). */
async function insertTicketRow(eventId: string, status: 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded', dueSql = "now() + interval '1 hour'"): Promise<string> {
  const resolved = status === 'pending' || status === 'cancelled' ? 'NULL' : 'now()';
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO tickets (event_id, code, status, channel, buyer_user_id, buyer_email, price_cents, card_last4, gateway_outcome, payment_due_at, resolved_at, created_at)
     VALUES ($1, $2, $3, 'showcase', $4, 'participante@example.com', 1000, '0001', 'approved', ${dueSql}, ${resolved}, now() - interval '1 hour')
     RETURNING id`,
    [eventId, randomCode(), status, participantId],
  );
  return rows[0]!.id;
}

/** Linha da vitrine do evento. */
async function showcaseLine(eventId: string): Promise<string> {
  const res = await request('GET', '/');
  return res.body.split('\n').find((l) => l.includes(`href="/events/${eventId}"`)) ?? '';
}

describe('F03 gancho de lotação na F02', () => {
  it('pendentes e confirmados ocupam vaga; recusados, cancelados e estornados não', async () => {
    const event = await createEvent('Gancho', 5);
    await insertTicketRow(event.id, 'pending');
    await insertTicketRow(event.id, 'confirmed');
    await insertTicketRow(event.id, 'declined');
    await insertTicketRow(event.id, 'cancelled');
    await insertTicketRow(event.id, 'refunded');
    expect(await showcaseLine(event.id)).toContain('Vagas disponíveis: 3');
    const low = await editCapacity(event, 1);
    expect(low.status).toBe(409);
    expect(low.body).toContain('A lotação não pode ser menor que as vagas ocupadas (2)');
    expect(await capacityOf(event.id)).toBe(5);
    expect((await editCapacity(event, 2)).status).toBe(303);
    expect(await showcaseLine(event.id)).toContain('Ingressos esgotados');
    expect((await editCapacity(event, 4)).status).toBe(303);
    expect(await showcaseLine(event.id)).toContain('Vagas disponíveis: 2');
  });
});
