// F05: integração HTTP contra APP_URL, banco via DATABASE_URL e worker real do projeto efêmero dos gates.
import { randomBytes, randomInt } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca', max: 6 });
const SCALE = Number(process.env.GATEWAY_DELAY_SCALE ?? '1');
const RUN = `${Date.now()}${randomBytes(3).toString('hex')}`;
const COOKIE = 'catraca_session';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const CARD = { approveFast: '4000000000000001', declineFast: '4000000000000002' };

const MSG = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  used: 'Ingresso já utilizado',
  admitted: 'Entrada liberada',
} as const;
const MESSAGE_RE = new RegExp(`<strong>(${Object.values(MSG).join('|')})</strong>`, 'g');

afterAll(async () => {
  await db.end();
});

interface Res {
  status: number;
  location: string | null;
  body: string;
}

async function request(
  method: 'GET' | 'POST',
  path: string,
  opts: { form?: Record<string, string>; token?: string; rawBody?: string } = {},
): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.cookie = `${COOKIE}=${opts.token}`;
  let body: string | undefined = opts.rawBody;
  if (opts.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.form).toString();
  }
  const res = await fetch(`${APP_URL}${path}`, { method, headers, body, redirect: 'manual' });
  return { status: res.status, location: res.headers.get('location'), body: await res.text() };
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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function createEvent(label: string, opts: { token?: string; publish?: boolean } = {}): Promise<string> {
  const token = opts.token ?? tokenA;
  const name = `${label} F05 ${RUN}`;
  const res = await request('POST', '/organizer/events', {
    token,
    form: { name, startsAt: '2030-03-10T21:00', venue: 'Bar F05', capacity: '50', price: '10,00' },
  });
  expect(res.status).toBe(303);
  const id = res.location?.replace('/organizer/events/', '') ?? '';
  expect(id).toMatch(/^evt_[0-9a-f]{12}$/);
  if (opts.publish !== false) {
    const pub = await request('POST', `/organizer/events/${id}/publish`, { token });
    expect(pub.status).toBe(303);
  }
  return id;
}

interface TicketRow {
  id: string;
  code: string;
  status: string;
  checked_in_at: Date | null;
}

async function ticketsOf(eventId: string): Promise<TicketRow[]> {
  const { rows } = await db.query<TicketRow>('SELECT id, code, status, checked_in_at FROM tickets WHERE event_id = $1 ORDER BY created_at, id', [
    eventId,
  ]);
  return rows;
}

async function ticketByCode(code: string): Promise<TicketRow> {
  const { rows } = await db.query<TicketRow>('SELECT id, code, status, checked_in_at FROM tickets WHERE code = $1', [code]);
  return rows[0]!;
}

/** Compra pela vitrine (F03) e espera o worker aplicar a resposta do gateway. */
async function buy(eventId: string, card: string): Promise<TicketRow> {
  const before = new Set((await ticketsOf(eventId)).map((t) => t.id));
  const res = await request('POST', `/events/${eventId}/purchase`, { token: tokenP, form: { cardNumber: card } });
  expect(res.status).toBe(303);
  const created = (await ticketsOf(eventId)).find((t) => !before.has(t.id))!;
  const deadline = Date.now() + Math.max(15_000, 10_000 * SCALE);
  for (;;) {
    const row = await ticketByCode(created.code);
    if (row.status !== 'pending') return row;
    if (Date.now() > deadline) throw new Error('worker não resolveu a compra');
    await sleep(100);
  }
}

function randomCode(): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

/** Ingresso inserido direto no banco: pendente estável (resposta em 1 h) ou confirmado (vitrine ou parceiro). */
async function insertTicket(eventId: string, status: 'pending' | 'confirmed', channel: 'showcase' | 'partner' = 'showcase'): Promise<TicketRow> {
  const due = status === 'pending' ? "now() + interval '1 hour'" : "now() - interval '30 minutes'";
  const resolved = status === 'pending' ? 'NULL' : 'now()';
  const { rows } = await db.query<TicketRow>(
    `INSERT INTO tickets (event_id, code, status, channel, buyer_user_id, buyer_email, price_cents, card_last4, gateway_outcome, payment_due_at, resolved_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1000, '0001', 'approved', ${due}, ${resolved}, now() - interval '1 hour')
     RETURNING id, code, status, checked_in_at`,
    [eventId, randomCode(), status, channel, channel === 'showcase' ? participantId : null, channel === 'showcase' ? 'participante@example.com' : 'parceiro@example.com'],
  );
  return rows[0]!;
}

/** Cancelamento simulado com as instruções que a F06 vai usar, travando a linha do evento primeiro. */
async function cancelEvent(eventId: string): Promise<void> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    await client.query("UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1 AND status = 'published'", [
      eventId,
    ]);
    await client.query(
      `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END, updated_at = now()
        WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [eventId],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function messagesOf(body: string): string[] {
  return [...body.matchAll(MESSAGE_RE)].map((m) => m[1]!);
}

/** POST do check-in; exige 200 e exatamente uma das cinco mensagens. */
async function checkin(eventId: string, code: string | undefined, token = tokenA): Promise<string> {
  const res = await request('POST', `/organizer/events/${eventId}/checkin`, { token, form: code === undefined ? {} : { code } });
  expect(res.status).toBe(200);
  const messages = messagesOf(res.body);
  expect(messages).toHaveLength(1);
  expect(res.body).toContain('<section id="secao-checkin">');
  expect(res.body.split('\n')).toContain(
    `<p id="checkin-resultado" class="${messages[0] === MSG.admitted ? 'checkin-liberada' : 'checkin-recusada'}" role="status"><strong>${messages[0]}</strong></p>`,
  );
  return messages[0]!;
}

describe('F05-AC-01 / X-F05-F02-01 seção de check-in na página de gestão', () => {
  it('a página do dono traz a seção, o formulário e nenhum resultado; a resposta do POST é a própria página', async () => {
    const id = await createEvent('Secao', { publish: false });
    const page = await request('GET', `/organizer/events/${id}`, { token: tokenA });
    expect(page.status).toBe(200);
    expect(page.body).toContain('<section id="secao-checkin">\n<h2>Check-in</h2>\n');
    const formLine = `<form method="post" action="/organizer/events/${id}/checkin"><label>Código do ingresso <input type="text" name="code" autocomplete="off" required></label> <button>Fazer check-in</button></form>`;
    expect(page.body.split('\n')).toContain(formLine);
    expect(page.body.split(`action="/organizer/events/${id}/checkin"`)).toHaveLength(2);
    expect(page.body).not.toContain('checkin-resultado');

    const res = await request('POST', `/organizer/events/${id}/checkin`, { token: tokenA, form: { code: 'ZZZZZZZZ' } });
    expect(res.status).toBe(200);
    expect(messagesOf(res.body)).toEqual([MSG.invalid]);
    expect(res.body).toContain('Status: Rascunho');
    expect(res.body).toContain('Salvar alterações');
    expect(res.body).not.toContain('ZZZZZZZZ');
    expect(res.body).toContain(' autofocus></label>');
    expect(res.body.endsWith('\n')).toBe(true);
  });
});

describe('F05-AC-01 / X-F05-F03-01 mensagens de R10', () => {
  it('vazio, inexistente e outro evento → inválido; pendente e recusado → não confirmado; confirmado libera uma vez', async () => {
    const id = await createEvent('Checkin');
    const other = await createEvent('Outro');
    const otherConfirmed = await buy(other, CARD.approveFast);
    expect(otherConfirmed.status).toBe('confirmed');
    const declined = await buy(id, CARD.declineFast);
    expect(declined.status).toBe('declined');
    const pending = await insertTicket(id, 'pending');
    const confirmed = await buy(id, CARD.approveFast);
    expect(confirmed.status).toBe('confirmed');

    expect(await checkin(id, '')).toBe(MSG.invalid);
    expect(await checkin(id, '   ')).toBe(MSG.invalid);
    expect(await checkin(id, undefined)).toBe(MSG.invalid);
    expect(await checkin(id, 'ZZZZZZZZ')).toBe(MSG.invalid);
    expect(await checkin(id, 'não é código')).toBe(MSG.invalid);
    expect(await checkin(id, otherConfirmed.code)).toBe(MSG.invalid);
    expect(await checkin(id, pending.code)).toBe(MSG.notConfirmed);
    expect(await checkin(id, declined.code)).toBe(MSG.notConfirmed);
    for (const t of await ticketsOf(id)) expect(t.checked_in_at).toBeNull();
    expect((await ticketByCode(otherConfirmed.code)).checked_in_at).toBeNull();

    expect(await checkin(id, ` ${confirmed.code.toLowerCase()} `)).toBe(MSG.admitted);
    const first = await ticketByCode(confirmed.code);
    expect(first.checked_in_at).not.toBeNull();
    expect(first.status).toBe('confirmed');

    expect(await checkin(id, confirmed.code)).toBe(MSG.used);
    const again = await ticketByCode(confirmed.code);
    expect(again.checked_in_at?.getTime()).toBe(first.checked_in_at?.getTime());
    expect(again.status).toBe('confirmed');

    expect(await checkin(other, otherConfirmed.code)).toBe(MSG.admitted);
    expect((await ticketByCode(pending.code)).status).toBe('pending');
    expect((await ticketByCode(declined.code)).checked_in_at).toBeNull();
  });

  it('ingresso do canal partner confirmado libera igual ao da vitrine', async () => {
    const id = await createEvent('Parceiro');
    const partner = await insertTicket(id, 'confirmed', 'partner');
    expect(await checkin(id, partner.code)).toBe(MSG.admitted);
    expect(await checkin(id, partner.code)).toBe(MSG.used);
    const row = await ticketByCode(partner.code);
    expect(row.status).toBe('confirmed');
    expect(row.checked_in_at).not.toBeNull();
  });

  it('evento cancelado: outro evento é inválido; qualquer código do evento dá «Evento cancelado»; nada é gravado', async () => {
    const id = await createEvent('Cancelado');
    const neighbor = await createEvent('Vizinho');
    const k1 = await buy(id, CARD.approveFast);
    const k2 = await buy(id, CARD.approveFast);
    const k3 = await buy(id, CARD.declineFast);
    const k4 = await insertTicket(id, 'pending');
    const v1 = await buy(neighbor, CARD.approveFast);
    expect(await checkin(id, k1.code)).toBe(MSG.admitted);

    await cancelEvent(id);
    const before = await ticketsOf(id);
    expect(before.map((t) => [t.code, t.status, t.checked_in_at !== null])).toEqual(
      expect.arrayContaining([
        [k1.code, 'refunded', true],
        [k2.code, 'refunded', false],
        [k3.code, 'declined', false],
        [k4.code, 'cancelled', false],
      ]),
    );

    const page = await request('GET', `/organizer/events/${id}`, { token: tokenA });
    expect(page.status).toBe(200);
    expect(page.body).toContain('Status: Cancelado');
    expect(page.body).toContain('<section id="secao-checkin">');
    expect(page.body).toContain(`action="/organizer/events/${id}/checkin"`);
    expect(page.body).not.toContain('Salvar alterações');

    expect(await checkin(id, v1.code)).toBe(MSG.invalid);
    expect(await checkin(id, 'ZZZZZZZZ')).toBe(MSG.invalid);
    expect(await checkin(id, '')).toBe(MSG.invalid);
    expect(await checkin(id, k1.code)).toBe(MSG.cancelled);
    expect(await checkin(id, k2.code)).toBe(MSG.cancelled);
    expect(await checkin(id, k3.code)).toBe(MSG.cancelled);
    expect(await checkin(id, k4.code.toLowerCase())).toBe(MSG.cancelled);

    const after = await ticketsOf(id);
    expect(after.map((t) => [t.id, t.status, t.checked_in_at?.getTime() ?? null])).toEqual(
      before.map((t) => [t.id, t.status, t.checked_in_at?.getTime() ?? null]),
    );
    expect(await checkin(neighbor, v1.code)).toBe(MSG.admitted);
  });
});

describe('F05-AC-02 check-ins simultâneos', () => {
  it('três rodadas de 20 check-ins simultâneos do mesmo código liberam exatamente uma entrada', async () => {
    const id = await createEvent('Simultaneo');
    for (let round = 0; round < 3; round++) {
      const ticket = await insertTicket(id, 'confirmed');
      const results = await Promise.all(Array.from({ length: 20 }, () => checkin(id, ticket.code)));
      expect(results.filter((m) => m === MSG.admitted)).toHaveLength(1);
      expect(results.filter((m) => m === MSG.used)).toHaveLength(19);
      const row = await ticketByCode(ticket.code);
      expect(row.checked_in_at).not.toBeNull();
      expect(row.status).toBe('confirmed');
    }
  });

  it('com o cancelamento no meio do mesmo código: nunca «Ingresso não confirmado», no máximo uma liberada', async () => {
    const id = await createEvent('Corrida');
    const ticket = await insertTicket(id, 'confirmed');
    const pending = Array.from({ length: 20 }, (_, i) => sleep(i * 3).then(() => checkin(id, ticket.code)));
    await sleep(25);
    await cancelEvent(id);
    const results = await Promise.all(pending);
    expect(results).not.toContain(MSG.notConfirmed);
    expect(results.every((m) => m === MSG.admitted || m === MSG.used || m === MSG.cancelled)).toBe(true);
    const admitted = results.filter((m) => m === MSG.admitted).length;
    expect(admitted).toBeLessThanOrEqual(1);
    const row = await ticketByCode(ticket.code);
    expect(row.status).toBe('refunded');
    expect(row.checked_in_at !== null).toBe(admitted === 1);
  });

  it('com o cancelamento no meio, códigos distintos: cada resposta é «Entrada liberada» ou «Evento cancelado»', async () => {
    const id = await createEvent('Corrida distintos');
    const tickets = await Promise.all(Array.from({ length: 20 }, () => insertTicket(id, 'confirmed')));
    const pending = tickets.map((t, i) => sleep(i * 3).then(() => checkin(id, t.code)));
    await sleep(25);
    await cancelEvent(id);
    const results = await Promise.all(pending);
    expect(results.every((m) => m === MSG.admitted || m === MSG.cancelled)).toBe(true);
    const rows = await ticketsOf(id);
    // Cada liberada foi gravada antes do cancelamento (e virou estornada com check-in); nenhuma depois.
    expect(rows.filter((t) => t.checked_in_at !== null)).toHaveLength(results.filter((m) => m === MSG.admitted).length);
    expect(rows.every((t) => t.status === 'refunded')).toBe(true);
  });
});

describe('F05-AC-03 / X-F05-F02-01 só o dono faz check-in', () => {
  it('B, visitante e participante não marcam nada; o 404 é igual ao da F02; o dono libera depois', async () => {
    const idA = await createEvent('Acesso');
    const idB = await createEvent('Evento B', { token: tokenB });
    const ticket = await buy(idA, CARD.approveFast);
    expect(ticket.status).toBe('confirmed');

    const getB = await request('GET', `/organizer/events/${idA}`, { token: tokenB });
    const postB = await request('POST', `/organizer/events/${idA}/checkin`, { token: tokenB, form: { code: ticket.code } });
    const emptyB = await request('POST', `/organizer/events/${idA}/checkin`, { token: tokenB });
    const emptyFormB = await request('POST', `/organizer/events/${idA}/checkin`, { token: tokenB, form: {} });
    const noneB = await request('POST', '/organizer/events/evt_000000000000/checkin', { token: tokenB, form: { code: ticket.code } });
    for (const res of [getB, postB, emptyB, emptyFormB, noneB]) {
      expect(res.status).toBe(404);
      expect(res.body).toContain('Página não encontrada');
    }
    for (const res of [postB, emptyB, emptyFormB, noneB]) {
      expect(res.body).toBe(getB.body);
      for (const leak of [idA, ticket.code, 'Acesso F05', 'name="code"', 'checkin-resultado']) expect(res.body).not.toContain(leak);
    }

    expect(await checkin(idB, ticket.code, tokenB)).toBe(MSG.invalid);

    const visitor = await request('POST', `/organizer/events/${idA}/checkin`, { form: { code: ticket.code } });
    expect(visitor.status).toBe(302);
    expect(visitor.location).toBe('/login');

    const participant = await request('POST', `/organizer/events/${idA}/checkin`, { token: tokenP, form: { code: ticket.code } });
    expect(participant.status).toBe(403);
    expect(participant.body).toContain('Acesso restrito a organizadores');
    expect(participant.body).not.toContain('checkin-resultado');

    const untouched = await ticketByCode(ticket.code);
    expect(untouched.status).toBe('confirmed');
    expect(untouched.checked_in_at).toBeNull();

    expect(await checkin(idA, ticket.code)).toBe(MSG.admitted);
    expect((await ticketByCode(ticket.code)).checked_in_at).not.toBeNull();
  });
});
