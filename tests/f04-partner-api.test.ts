// F04: integração HTTP contra APP_URL, banco via DATABASE_URL e worker real do projeto efêmero dos gates.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const KEY = process.env.PARTNER_API_KEY ?? 'catraca-parceiro-dev';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca', max: 4 });
const SCALE = Number(process.env.GATEWAY_DELAY_SCALE ?? '1');
const RUN = `${Date.now()}${randomBytes(3).toString('hex')}`;
const COOKIE = 'catraca_session';
const JSON_TYPE = 'application/json; charset=utf-8';
const TICKET_ID_RE = /^tkt_[0-9a-f]{12}$/;
const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

const CARD = { approveFast: '4000000000000001', declineFast: '4000000000000002', approveSlow: '4000000000000003' };
const UNAUTHORIZED = '{"error":"unauthorized"}';
const INVALID = '{"error":"invalid_request"}';
const NOT_AVAILABLE = '{"error":"event_not_available"}';
const SOLD_OUT = '{"error":"sold_out"}';
const NOT_FOUND = '{"error":"ticket_not_found"}';

afterAll(async () => {
  await db.end();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Tempo para o worker aplicar respostas rápidas (2–5 s na escala 1). */
const fastGatewayMs = () => (5 * SCALE + 1) * 1000;

interface Res {
  status: number;
  type: string | null;
  location: string | null;
  body: string;
}

async function toRes(res: Response): Promise<Res> {
  return { status: res.status, type: res.headers.get('content-type'), location: res.headers.get('location'), body: await res.text() };
}

/** Requisição à API de parceiros. `key: null` não manda o cabeçalho; `body` string vai crua. */
async function api(
  method: 'GET' | 'POST',
  path: string,
  opts: { key?: string | null; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Res> {
  const headers: Record<string, string> = { ...opts.headers };
  const key = opts.key === undefined ? KEY : opts.key;
  if (key !== null) headers['x-api-key'] = key;
  let body: string | undefined;
  if (opts.body !== undefined) {
    body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
  }
  return toRes(await fetch(`${APP_URL}${path}`, { method, headers, body, redirect: 'manual' }));
}

async function form(path: string, token: string, data?: Record<string, string>): Promise<Res> {
  return toRes(
    await fetch(`${APP_URL}${path}`, {
      method: 'POST',
      headers: { cookie: `${COOKIE}=${token}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(data ?? {}).toString(),
      redirect: 'manual',
    }),
  );
}

async function page(path: string, token?: string): Promise<Res> {
  return toRes(await fetch(`${APP_URL}${path}`, { headers: token ? { cookie: `${COOKIE}=${token}` } : {}, redirect: 'manual' }));
}

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${APP_URL}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }).toString(),
    redirect: 'manual',
  });
  const line = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
  if (res.status !== 303 || !line) throw new Error(`sessão de ${email} falhou: ${res.status}`);
  return line.slice(COOKIE.length + 1).split(';')[0]!;
}

let tokenA = '';
let tokenB = '';
let tokenP = '';

beforeAll(async () => {
  tokenA = await login('org.a@example.com', 'catraca-org-a');
  tokenB = await login('org.b@example.com', 'catraca-org-b');
  tokenP = await login('participante@example.com', 'catraca-participante');
});

interface TestEvent {
  id: string;
  name: string;
}

function eventForm(name: string, capacity: number, price: string, startsAt = '2030-03-10T21:00'): Record<string, string> {
  return { name, startsAt, venue: 'Bar F04', capacity: String(capacity), price };
}

async function createEvent(
  label: string,
  capacity: number,
  opts: { price?: string; publish?: boolean; token?: string; startsAt?: string } = {},
): Promise<TestEvent> {
  const token = opts.token ?? tokenA;
  const name = `${label} F04 ${RUN}`;
  const res = await form('/organizer/events', token, eventForm(name, capacity, opts.price ?? '10,00', opts.startsAt));
  expect(res.status).toBe(303);
  const id = res.location?.replace('/organizer/events/', '') ?? '';
  expect(id).toMatch(/^evt_[0-9a-f]{12}$/);
  if (opts.publish !== false) expect((await form(`/organizer/events/${id}/publish`, token)).status).toBe(303);
  return { id, name };
}

interface ListedEvent {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
}

async function listing(): Promise<ListedEvent[]> {
  const res = await api('GET', '/api/partner/events');
  expect(res.status).toBe(200);
  expect(res.type).toBe(JSON_TYPE);
  return JSON.parse(res.body) as ListedEvent[];
}

async function listed(eventId: string): Promise<ListedEvent | undefined> {
  return (await listing()).find((e) => e.id === eventId);
}

function buyShowcase(eventId: string, card: string = CARD.approveFast): Promise<Res> {
  return form(`/events/${eventId}/purchase`, tokenP, { cardNumber: card });
}

function buyApi(eventId: string, body: unknown = { buyerEmail: `ana.${RUN}@example.com`, cardNumber: CARD.approveFast }, key?: string | null): Promise<Res> {
  return api('POST', `/api/partner/events/${eventId}/purchases`, { body, key });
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
}

async function tickets(eventId: string): Promise<TicketRow[]> {
  const { rows } = await db.query<TicketRow>(
    `SELECT id, code, status, channel, buyer_user_id, buyer_email, price_cents, card_last4
       FROM tickets WHERE event_id = $1 ORDER BY created_at, id`,
    [eventId],
  );
  return rows;
}

const ROUTES: Array<['GET' | 'POST', string]> = [
  ['GET', '/api/partner/events'],
  ['GET', '/api/partner/tickets/tkt_000000000000'],
];

describe('F04-AC-01 chave X-Api-Key', () => {
  it.each(ROUTES)('%s %s: sem chave, vazia, errada, maiúsculas, sufixo → 401 exato', async (method, path) => {
    for (const key of [null, '', 'errada', KEY.toUpperCase(), `${KEY}-x`, KEY.slice(0, -1)]) {
      const res = await api(method, path, { key });
      expect(res.status, `chave ${JSON.stringify(key)}`).toBe(401);
      expect(res.body).toBe(UNAUTHORIZED);
      expect(res.type).toBe(JSON_TYPE);
    }
  });

  it('chave na query ou em Authorization: Bearer não vale; nome do cabeçalho não diferencia maiúsculas', async () => {
    expect((await api('GET', `/api/partner/events?apiKey=${KEY}`, { key: null })).body).toBe(UNAUTHORIZED);
    const bearer = await api('GET', '/api/partner/events', { key: null, headers: { authorization: `Bearer ${KEY}` } });
    expect([bearer.status, bearer.body]).toEqual([401, UNAUTHORIZED]);
    const upper = await api('GET', '/api/partner/events', { key: null, headers: { 'X-Api-Key': KEY } });
    expect(upper.status).toBe(200);
    expect((await api('GET', '/api/partner/events')).status).toBe(200);
  });

  it('ingresso existente não vaza sem chave', async () => {
    const event = await createEvent('ChaveTkt', 3);
    expect((await buyShowcase(event.id)).status).toBe(303);
    const [ticket] = await tickets(event.id);
    const path = `/api/partner/tickets/${ticket!.id}`;
    expect(await api('GET', path, { key: 'errada' })).toMatchObject({ status: 401, body: UNAUTHORIZED });
    expect(await api('GET', path, { key: null })).toMatchObject({ status: 401, body: UNAUTHORIZED });
    expect((await api('GET', path)).status).toBe(200);
  });
});

describe('F04-AC-02 listagem de eventos', () => {
  it('só publicados (de qualquer organizador), com exatamente os campos do contrato, na ordem de início', async () => {
    const a = await createEvent('ListaA', 4, { price: '45,50' });
    const b = await createEvent('ListaB', 2, { token: tokenB, startsAt: '2030-04-01T19:30' });
    const draft = await createEvent('Rascunho', 3, { publish: false });
    const res = await api('GET', '/api/partner/events');
    expect(res.status).toBe(200);
    expect(res.type).toBe(JSON_TYPE);
    expect(res.body.endsWith(']')).toBe(true);
    const all = JSON.parse(res.body) as ListedEvent[];
    expect(Array.isArray(all)).toBe(true);
    for (const e of all) expect(Object.keys(e)).toEqual(['id', 'name', 'startsAt', 'priceCents', 'availableSeats']);
    expect(res.body).toContain(
      JSON.stringify({ id: a.id, name: a.name, startsAt: '2030-03-10T21:00:00-03:00', priceCents: 4550, availableSeats: 4 }),
    );
    expect(res.body).toContain(
      JSON.stringify({ id: b.id, name: b.name, startsAt: '2030-04-01T19:30:00-03:00', priceCents: 1000, availableSeats: 2 }),
    );
    expect(res.body).not.toContain(draft.id);
    expect(res.body).not.toContain(draft.name);
    expect(res.body).not.toMatch(/"venue"|"capacity"|"status"|"organizerId"|"price"|Bar F04/);
    // ordem do brief/F02: startsAt, id
    const ia = all.findIndex((e) => e.id === a.id);
    const ib = all.findIndex((e) => e.id === b.id);
    expect(ia).toBeGreaterThanOrEqual(0);
    expect(ib).toBeGreaterThan(ia);
  });

  it('evento cancelado (posto no banco, como a F06 fará) sai da listagem', async () => {
    const event = await createEvent('Cancelado', 3, { price: '30,00' });
    expect(await listed(event.id)).toEqual({ id: event.id, name: event.name, startsAt: '2030-03-10T21:00:00-03:00', priceCents: 3000, availableSeats: 3 });
    const upd = await db.query(
      "UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1 AND status = 'published'",
      [event.id],
    );
    expect(upd.rowCount).toBe(1);
    expect(await listed(event.id)).toBeUndefined();
  });

  it('esgotado continua listado com availableSeats 0', async () => {
    const event = await createEvent('EsgotadoLista', 1);
    expect((await buyShowcase(event.id)).status).toBe(303);
    expect((await listed(event.id))?.availableSeats).toBe(0);
  });
});

describe('F04-AC-04 consulta de ingresso', () => {
  it('ingresso da vitrine pela mesma rota, campos exatos, status do banco e checkedIn do check-in', async () => {
    const event = await createEvent('ConsultaVitrine', 5);
    expect((await buyShowcase(event.id)).status).toBe(303);
    const [row] = await tickets(event.id);
    const pending = await api('GET', `/api/partner/tickets/${row!.id}`);
    expect(pending.status).toBe(200);
    expect(pending.type).toBe(JSON_TYPE);
    expect(Object.keys(JSON.parse(pending.body))).toEqual(['ticketId', 'code', 'eventId', 'status', 'checkedIn']);
    expect(['pending', 'confirmed']).toContain(JSON.parse(pending.body).status);

    await sleep(fastGatewayMs());
    const confirmed = await api('GET', `/api/partner/tickets/${row!.id}`);
    expect(confirmed.body).toBe(
      JSON.stringify({ ticketId: row!.id, code: row!.code, eventId: event.id, status: 'confirmed', checkedIn: false }),
    );
    const upd = await db.query(
      "UPDATE tickets SET checked_in_at = now(), updated_at = now() WHERE id = $1 AND status = 'confirmed' AND checked_in_at IS NULL",
      [row!.id],
    );
    expect(upd.rowCount).toBe(1);
    expect((await api('GET', `/api/partner/tickets/${row!.id}`)).body).toBe(
      JSON.stringify({ ticketId: row!.id, code: row!.code, eventId: event.id, status: 'confirmed', checkedIn: true }),
    );

    // inexistente, malformado e código no lugar do id → 404
    for (const id of ['tkt_000000000000', 'nao-existe', row!.code]) {
      const res = await api('GET', `/api/partner/tickets/${id}`);
      expect([res.status, res.body, res.type]).toEqual([404, NOT_FOUND, JSON_TYPE]);
    }
  });
});

describe('X-F04-F02-01 rascunho fora; publicado com vagas e preço vigentes', () => {
  it('publicar, comprar e editar refletem na listagem; o ingresso guarda o preço da hora', async () => {
    const event = await createEvent('Vagas', 3, { price: '120,00', publish: false });
    expect(await listed(event.id)).toBeUndefined();
    expect((await form(`/organizer/events/${event.id}/publish`, tokenA)).status).toBe(303);
    expect(await listed(event.id)).toEqual({ id: event.id, name: event.name, startsAt: '2030-03-10T21:00:00-03:00', priceCents: 12000, availableSeats: 3 });
    expect((await buyShowcase(event.id)).status).toBe(303);
    expect((await listed(event.id))?.availableSeats).toBe(2);
    const edit = await form(`/organizer/events/${event.id}/edit`, tokenA, eventForm(event.name, 5, '99,90'));
    expect(edit.status).toBe(303);
    expect(await listed(event.id)).toEqual({ id: event.id, name: event.name, startsAt: '2030-03-10T21:00:00-03:00', priceCents: 9990, availableSeats: 4 });
    expect((await tickets(event.id)).map((t) => t.price_cents)).toEqual([12000]);
  });
});
