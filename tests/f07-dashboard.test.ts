// F07: integração HTTP contra APP_URL, banco via DATABASE_URL e worker real do projeto efêmero dos gates.
import { randomBytes, randomInt } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countCheckIns } from '../src/features/f05-checkin/repo.js';
import { countRefunded } from '../src/features/f06-cancellation/repo.js';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca', max: 6 });
const RUN = `${Date.now()}${randomBytes(3).toString('hex')}`;
const COOKIE = 'catraca_session';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UNKNOWN_EVENT = 'evt_000000000000';

type Channel = 'showcase' | 'partner';
type Status = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';

afterAll(async () => {
  await db.end();
});

interface Res {
  status: number;
  location: string | null;
  body: string;
}

async function send(method: 'GET' | 'POST', path: string, headers: Record<string, string>, body?: string): Promise<Res> {
  const res = await fetch(`${APP_URL}${path}`, { method, headers, body, redirect: 'manual' });
  return { status: res.status, location: res.headers.get('location'), body: await res.text() };
}

function request(method: 'GET' | 'POST', path: string, opts: { form?: Record<string, string>; token?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.cookie = `${COOKIE}=${opts.token}`;
  if (!opts.form) return send(method, path, headers);
  headers['content-type'] = 'application/x-www-form-urlencoded';
  return send(method, path, headers, new URLSearchParams(opts.form).toString());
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
let participantId = '';

beforeAll(async () => {
  tokenA = await login('org.a@example.com', 'catraca-org-a');
  tokenB = await login('org.b@example.com', 'catraca-org-b');
  tokenP = await login('participante@example.com', 'catraca-participante');
  const { rows } = await db.query<{ id: string }>("SELECT id FROM users WHERE email = 'participante@example.com'");
  participantId = rows[0]!.id;
});

const eventName = (label: string) => `${label} F07 ${RUN}`;

function eventForm(label: string, capacity: number, price: string): Record<string, string> {
  return { name: eventName(label), startsAt: '2030-03-10T21:00', venue: 'Bar F07', capacity: String(capacity), price };
}

interface EventOpts {
  publish?: boolean;
  capacity?: number;
  price?: string;
  token?: string;
}

async function createEvent(label: string, opts: EventOpts = {}): Promise<string> {
  const token = opts.token ?? tokenA;
  const res = await request('POST', '/organizer/events', { token, form: eventForm(label, opts.capacity ?? 10, opts.price ?? '10,00') });
  expect(res.status).toBe(303);
  const id = res.location?.replace('/organizer/events/', '') ?? '';
  expect(id).toMatch(/^evt_[0-9a-f]{12}$/);
  if (opts.publish !== false) expect((await request('POST', `/organizer/events/${id}/publish`, { token })).status).toBe(303);
  return id;
}

const LABELS = [
  ['painel-confirmados', 'Confirmados'],
  ['painel-pendentes', 'Pendentes'],
  ['painel-checkins', 'Check-ins'],
  ['painel-vagas', 'Vagas disponíveis'],
  ['painel-receita', 'Receita'],
  ['painel-estornados', 'Estornados'],
];

/** Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados. */
type Panel = [number, number, number, number, string, number];

/** Lê o painel do HTML; falha se faltar um número, houver repetido ou os rótulos e a ordem não forem os da spec. */
function panelOf(body: string): Panel {
  const items = [...body.matchAll(/^<li id="(painel-[a-z]+)">([^<:]+): ([^<]+)<\/li>$/gm)];
  expect(items.map((m) => [m[1], m[2]])).toEqual(LABELS);
  expect(body.split('id="painel-')).toHaveLength(LABELS.length + 1);
  const values = items.map((m) => m[3]!);
  expect(values[4]).toMatch(/^R\$ \d{1,3}(\.\d{3})*,\d{2}$/);
  const count = (i: number) => {
    expect(values[i]).toMatch(/^\d+$/);
    return Number(values[i]);
  };
  return [count(0), count(1), count(2), count(3), values[4]!, count(5)];
}

async function panel(id: string, token = tokenA): Promise<Panel> {
  const res = await request('GET', `/organizer/events/${id}`, { token });
  expect(res.status).toBe(200);
  return panelOf(res.body);
}

function randomCode(): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

/** Ingresso inserido no banco no status pedido. A resposta do gateway vence em 1 hora: pendente não muda no teste. */
async function insertTicket(
  eventId: string,
  status: Status,
  opts: { channel?: Channel; priceCents?: number; checkedIn?: boolean; dueSeconds?: number } = {},
): Promise<string> {
  const channel = opts.channel ?? 'showcase';
  const showcase = channel === 'showcase';
  const { rows } = await db.query<{ code: string }>(
    `INSERT INTO tickets (event_id, code, status, channel, buyer_user_id, buyer_email, price_cents, card_last4, gateway_outcome,
                          payment_due_at, created_at, resolved_at, checked_in_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, '0003', $8, now() + make_interval(secs => $9), now() - interval '1 minute',
             CASE WHEN $10::boolean THEN now() END, CASE WHEN $11::boolean THEN now() END)
     RETURNING code`,
    [
      eventId,
      randomCode(),
      status,
      channel,
      showcase ? participantId : null,
      showcase ? 'participante@example.com' : 'parceiro.f07@example.com',
      opts.priceCents ?? 1000,
      status === 'declined' ? 'declined' : 'approved',
      opts.dueSeconds ?? 3600,
      status !== 'pending' && status !== 'cancelled',
      opts.checkedIn ?? false,
    ],
  );
  return rows[0]!.code;
}

describe('F07-AC-01 os seis números de R12', () => {
  it('rascunho mostra zeros e a lotação; a seção é a primeira, com a marcação da spec', async () => {
    const id = await createEvent('Rascunho', { publish: false, capacity: 12 });
    const { body } = await request('GET', `/organizer/events/${id}`, { token: tokenA });
    expect(panelOf(body)).toEqual([0, 0, 0, 12, 'R$ 0,00', 0]);
    expect(body).toContain('<section id="secao-painel">\n<h2>Painel</h2>\n<ul>\n<li id="painel-confirmados">Confirmados: 0</li>\n');
    expect(body).toContain('<li id="painel-estornados">Estornados: 0</li>\n</ul>\n</section>');
    expect([...body.matchAll(/<section id="(secao-[a-z]+)">/g)].map((m) => m[1])).toEqual([
      'secao-painel',
      'secao-checkin',
      'secao-cancelamento',
    ]);
    expect((await request('POST', `/organizer/events/${id}/publish`, { token: tokenA })).status).toBe(303);
    expect(await panel(id)).toEqual([0, 0, 0, 12, 'R$ 0,00', 0]);
  });

  it('ingressos nos cinco status, dos dois canais, com e sem check-in', async () => {
    const id = await createEvent('Estados', { capacity: 20 });
    // Quantidades diferentes por status: trocar um número por outro não passa.
    for (const channel of ['showcase', 'partner'] as const) {
      await insertTicket(id, 'confirmed', { channel, priceCents: 1000, checkedIn: true });
      await insertTicket(id, 'confirmed', { channel, priceCents: 2550 });
      await insertTicket(id, 'declined', { channel, priceCents: 7000 });
      await insertTicket(id, 'cancelled', { channel, priceCents: 9000 });
      await insertTicket(id, 'refunded', { channel, priceCents: 11000, checkedIn: true });
      await insertTicket(id, 'refunded', { channel, priceCents: 13000 });
      await insertTicket(id, 'refunded', { channel, priceCents: 13000 });
    }
    await insertTicket(id, 'confirmed', { priceCents: 1 });
    await insertTicket(id, 'pending', { priceCents: 5000 });
    await insertTicket(id, 'pending', { priceCents: 5000 });
    await insertTicket(id, 'pending', { priceCents: 5000, channel: 'partner' });

    const numbers = await panel(id);
    expect(numbers).toEqual([5, 3, 2, 12, 'R$ 71,01', 6]);
    // As definições repetidas no SQL do painel são as da F05 e da F06 (D1).
    expect(numbers[2]).toBe(await countCheckIns(db, id));
    expect(numbers[5]).toBe(await countRefunded(db, id));
  });
});

describe('F07-AC-02 receita pelo preço de cada compra', () => {
  it('mudar o preço não muda a receita das compras feitas, nem a da que ainda estava pendente', async () => {
    const id = await createEvent('Receita', { price: '1000,00' });
    const setPrice = async (price: string) =>
      expect((await request('POST', `/organizer/events/${id}/edit`, { token: tokenA, form: eventForm('Receita', 10, price) })).status).toBe(303);
    const buy = async () =>
      expect(
        (await request('POST', `/events/${id}/purchase`, { token: tokenP, form: { cardNumber: '4000000000000001' } })).status,
      ).toBe(303);
    await buy();
    await expect.poll(() => panel(id), { timeout: 15_000 }).toEqual([1, 0, 0, 9, 'R$ 1.000,00', 0]);
    await setPrice('1500,50');
    expect(await panel(id)).toEqual([1, 0, 0, 9, 'R$ 1.000,00', 0]);
    await buy();
    // O vencimento vai para longe para garantir que a compra ainda está pendente quando o preço muda.
    const held = await db.query("UPDATE tickets SET payment_due_at = now() + interval '1 hour' WHERE event_id = $1 AND status = 'pending'", [id]);
    expect(held.rowCount).toBe(1);
    await setPrice('5,00');
    expect(await panel(id)).toEqual([1, 1, 0, 8, 'R$ 1.000,00', 0]);
    await db.query("UPDATE tickets SET payment_due_at = created_at + interval '1 microsecond' WHERE event_id = $1 AND status = 'pending'", [id]);
    await expect.poll(() => panel(id), { timeout: 15_000 }).toEqual([2, 0, 0, 8, 'R$ 2.500,50', 0]);
  });

  it('soma acima do limite de int não estoura (D3)', async () => {
    const id = await createEvent('Grande', { capacity: 30 });
    await Promise.all(Array.from({ length: 25 }, () => insertTicket(id, 'confirmed', { priceCents: 100_000_000 })));
    expect(await panel(id)).toEqual([25, 0, 0, 5, 'R$ 25.000.000,00', 0]);
  });
});

describe('F07-AC-03 / X-F07-F02-01 só o dono vê o painel', () => {
  it('B recebe o 404 de um id inexistente; participante 403; visitante 302; nada do painel vaza', async () => {
    const id = await createEvent('Segredo', { capacity: 37, price: '321,00' });
    await insertTicket(id, 'confirmed', { priceCents: 32100 });
    expect(await panel(id)).toEqual([1, 0, 0, 36, 'R$ 321,00', 0]);

    const attempts = (eventId: string, token?: string) =>
      Promise.all([
        request('GET', `/organizer/events/${eventId}`, { token }),
        request('POST', `/organizer/events/${eventId}/edit`, { token, form: eventForm('Invasor', 50, '10,00') }),
        request('POST', `/organizer/events/${eventId}/publish`, { token }),
        request('POST', `/organizer/events/${eventId}/cancel`, { token }),
        request('POST', `/organizer/events/${eventId}/checkin`, { token, form: { code: 'ZZZZZZZZ' } }),
      ]);
    const other = await attempts(id, tokenB);
    const unknown = await attempts(UNKNOWN_EVENT, tokenB);
    const participant = await attempts(id, tokenP);
    const visitor = await attempts(id);

    expect(other.map((r) => r.status)).toEqual([404, 404, 404, 404, 404]);
    expect(other.map((r) => r.body)).toEqual(unknown.map((r) => r.body));
    for (const res of other) expect(res.body).toContain('Página não encontrada');
    expect(participant.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    expect(visitor.map((r) => `${r.status} ${r.location}`)).toEqual(Array.from({ length: 5 }, () => '302 /login'));
    for (const res of [...other, ...participant, ...visitor]) {
      expect(res.body).not.toMatch(/painel|Receita|Vagas disponíveis|321,00/i);
      expect(res.body).not.toContain(eventName('Segredo'));
      expect(res.body).not.toContain(id);
    }
    expect((await request('GET', `/events/${id}`)).body).not.toContain('painel-');
    expect(await panel(id)).toEqual([1, 0, 0, 36, 'R$ 321,00', 0]);
  });

  it('o painel de B não muda com vendas num evento de A', async () => {
    const [a, b] = await Promise.all([createEvent('De A'), createEvent('De B', { token: tokenB, capacity: 8 })]);
    await insertTicket(a, 'confirmed', { checkedIn: true });
    await insertTicket(a, 'pending');
    await insertTicket(b, 'confirmed', { priceCents: 700 });
    expect(await panel(a)).toEqual([1, 1, 1, 8, 'R$ 10,00', 0]);
    expect(await panel(b, tokenB)).toEqual([1, 0, 0, 7, 'R$ 7,00', 0]);
  });
});
