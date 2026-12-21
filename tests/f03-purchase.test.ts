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

describe('F03 página do evento', () => {
  it('evento à venda: dados, vagas e compra só para participante (UI-SHOW-01)', async () => {
    const event = await createEvent('Pagina', 2, { price: '80,00' });
    const visitor = await request('GET', `/events/${event.id}`);
    expect(visitor.status).toBe(200);
    expect(visitor.body.endsWith('\n')).toBe(true);
    for (const s of [event.name, 'Início: 10/03/2030 21:00', 'Local: Bar F03', 'Preço: R$ 80,00', 'Vagas disponíveis: 2', 'Entre para comprar']) {
      expect(visitor.body).toContain(s);
    }
    expect(visitor.body).not.toContain('name="cardNumber"');
    const participant = await request('GET', `/events/${event.id}`, { token: tokenP });
    expect(participant.status).toBe(200);
    for (const s of [`action="/events/${event.id}/purchase"`, 'name="cardNumber"', 'Comprar ingresso', 'Vagas disponíveis: 2']) {
      expect(participant.body).toContain(s);
    }
    expect(participant.body).not.toContain('Entre para comprar');
    const organizer = await request('GET', `/events/${event.id}`, { token: tokenA });
    expect(organizer.status).toBe(200);
    expect(organizer.body).toContain('Compras são feitas com uma conta de participante');
    expect(organizer.body).not.toContain('name="cardNumber"');
  });
});

describe('F03 compra pela vitrine', () => {
  it('F03-AC-03: lotação confirmada → «Ingressos esgotados» e compra 409 sem nova linha', async () => {
    const event = await createEvent('Esgotado', 1);
    await insertTicketRow(event.id, 'confirmed');
    expect(await showcaseLine(event.id)).toContain('Ingressos esgotados');
    for (const token of [undefined, tokenP, tokenA]) {
      const page = await request('GET', `/events/${event.id}`, { token });
      expect(page.status).toBe(200);
      expect(page.body).toContain('Ingressos esgotados');
      for (const s of ['name="cardNumber"', 'Vagas disponíveis', 'Entre para comprar', 'Compras são feitas']) expect(page.body).not.toContain(s);
    }
    const res = await buy(event.id, CARD.approveFast);
    expect(res.status).toBe(409);
    expect(res.body).toContain('<p class="erro" role="alert"><strong>Ingressos esgotados</strong></p>');
    expect(res.body).not.toContain('name="cardNumber"');
    expect(await tickets(event.id)).toHaveLength(1);
  });

  it('F03-AC-05: cartão sem exatamente 16 dígitos → 422 sem linha e sem ecoar o número', async () => {
    const event = await createEvent('Cartao', 10);
    for (const card of ['400000000000001', '40000000000000011', '4000 0000 0000 0001', '4000-0000-0000-0001', '400000000000000A', '', undefined]) {
      const res = await buy(event.id, card, tokenP, card === undefined ? { outro: '1' } : {});
      expect(res.status, `cartão ${JSON.stringify(card)}`).toBe(422);
      expect(res.body).toContain('Número do cartão precisa ter 16 dígitos');
      expect(res.body).toContain('name="cardNumber"');
      expect(res.body).not.toContain('value="4000');
    }
    expect(await tickets(event.id)).toHaveLength(0);
    expect((await buy(event.id, ` ${CARD.approveFast} `)).status).toBe(303);
    expect(await tickets(event.id)).toHaveLength(1);
  });

  it('campos extras do corpo são ignorados: evento da URL, preço da linha, comprador da sessão', async () => {
    const event = await createEvent('Extras', 10, { price: '25,00' });
    const other = await createEvent('ExtrasOutro', 10);
    const { rows } = await db.query<{ id: string }>("SELECT id FROM users WHERE email = 'org.a@example.com'");
    const res = await buy(event.id, CARD.approveFast, tokenP, {
      eventId: other.id,
      price: '1,00',
      price_cents: '100',
      status: 'confirmed',
      channel: 'partner',
      buyer_user_id: rows[0]!.id,
    });
    expect(res.status).toBe(303);
    const [t, ...rest] = await tickets(event.id);
    expect(rest).toEqual([]);
    expect(t).toMatchObject({ status: 'pending', channel: 'showcase', buyer_user_id: participantId, price_cents: 2500 });
    expect(await tickets(other.id)).toHaveLength(0);
  });

  it('F03-AC-04: cinco rodadas de 30 compras simultâneas em lotação 5 criam exatamente 5 ingressos', async () => {
    for (let round = 1; round <= 5; round++) {
      const event = await createEvent(`Rajada${round}`, 5);
      const results = await Promise.all(Array.from({ length: 30 }, () => buy(event.id, CARD.approveFast)));
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 303), `rodada ${round}`).toHaveLength(5);
      expect(statuses.filter((s) => s === 409), `rodada ${round}`).toHaveLength(25);
      for (const r of results.filter((x) => x.status === 409)) expect(r.body).toContain('Ingressos esgotados');
      const rows = await tickets(event.id);
      expect(rows).toHaveLength(5);
      expect(new Set(rows.map((r) => r.code)).size).toBe(5);
      const { rows: occ } = await db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')",
        [event.id],
      );
      expect(occ[0]!.n).toBe(5);
      expect(await showcaseLine(event.id)).toContain('Ingressos esgotados');
    }
  });

  it('F03-AC-04 / X-F03-F02-03: edição de lotação 5 → 3 no meio de 30 compras nunca deixa ocupadas acima da lotação', async () => {
    for (let round = 1; round <= 3; round++) {
      const event = await createEvent(`RajadaMista${round}`, 5);
      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) => (i === 10 ? editCapacity(event, 3) : buy(event.id, CARD.approveFast))),
      );
      const edit = results[10]!;
      const bought = results.filter((r, i) => i !== 10 && r.status === 303).length;
      const capacity = await capacityOf(event.id);
      const rows = await tickets(event.id);
      expect(rows).toHaveLength(bought);
      expect([303, 409]).toContain(edit.status);
      if (edit.status === 303) {
        expect(capacity).toBe(3);
        expect(bought).toBe(3);
      } else {
        expect(edit.body).toMatch(/A lotação não pode ser menor que as vagas ocupadas \([45]\)/);
        expect(capacity).toBe(5);
        expect(bought).toBe(5);
      }
      expect(rows.length).toBeLessThanOrEqual(capacity);
    }
  });
});

describe('F03 evento à venda (F02 → F03)', () => {
  it('X-F03-F02-01: rascunho fora da vitrine e sem venda; publicado vende; cancelado sai de venda', async () => {
    const event = await createEvent('Rascunho', 10, { publish: false });
    expect((await request('GET', '/')).body).not.toContain(`href="/events/${event.id}"`);
    const draftPage = await request('GET', `/events/${event.id}`, { token: tokenP });
    const missing = await request('GET', '/events/evt_000000000000', { token: tokenP });
    const visitorDraft = await request('GET', `/events/${event.id}`);
    for (const res of [draftPage, missing, visitorDraft]) {
      expect(res.status).toBe(404);
      expect(res.body).toContain('Evento indisponível para venda');
    }
    expect(draftPage.body).toBe(missing.body);
    for (const s of [event.name, 'Bar F03', 'R$ 10,00', event.id, 'name="cardNumber"']) {
      expect(draftPage.body).not.toContain(s);
      expect(visitorDraft.body).not.toContain(s);
    }
    for (const card of [CARD.approveFast, '123', undefined]) {
      const res = await buy(event.id, card);
      expect(res.status).toBe(404);
      expect(res.body).toContain('Evento indisponível para venda');
    }
    expect((await buy('evt_000000000000', CARD.approveFast)).status).toBe(404);
    expect(await tickets(event.id)).toHaveLength(0);

    expect((await request('POST', `/organizer/events/${event.id}/publish`, { token: tokenA })).status).toBe(303);
    expect((await request('GET', '/')).body).toContain(`href="/events/${event.id}"`);
    expect((await request('GET', `/events/${event.id}`, { token: tokenP })).status).toBe(200);
    expect((await buy(event.id, CARD.approveFast)).status).toBe(303);
    expect(await tickets(event.id)).toHaveLength(1);

    await db.query("UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [event.id]);
    const cancelledPage = await request('GET', `/events/${event.id}`, { token: tokenP });
    expect(cancelledPage.status).toBe(404);
    expect(cancelledPage.body).toBe(missing.body);
    for (const card of [CARD.approveFast, '123']) expect((await buy(event.id, card)).status).toBe(404);
    expect(await tickets(event.id)).toHaveLength(1);
  });

  it('X-F03-F02-02: o preço pago é o da hora da compra', async () => {
    const event = await createEvent('Preco', 10, { price: '150,00' });
    expect((await buy(event.id, CARD.approveFast)).status).toBe(303);
    expect((await editCapacity(event, 10, '99,90')).status).toBe(303);
    const page = await request('GET', `/events/${event.id}`, { token: tokenP });
    expect(page.body).toContain('Preço: R$ 99,90');
    expect(page.body).not.toContain('R$ 150,00');
    expect((await buy(event.id, CARD.approveFast)).status).toBe(303);
    expect((await tickets(event.id)).map((t) => t.price_cents)).toEqual([15000, 9990]);
  });

  it('X-F03-F02-03: com pendentes, reduzir abaixo das ocupadas é 409; igual e maior passam', async () => {
    const event = await createEvent('Lotacao', 3);
    expect((await buy(event.id, CARD.declineSlow)).status).toBe(303);
    expect((await buy(event.id, CARD.declineSlow)).status).toBe(303);
    const low = await editCapacity(event, 1);
    expect(low.status).toBe(409);
    expect(low.body).toContain('A lotação não pode ser menor que as vagas ocupadas (2)');
    expect(await capacityOf(event.id)).toBe(3);
    expect((await editCapacity(event, 2)).status).toBe(303);
    expect((await buy(event.id, CARD.approveFast)).status).toBe(409);
    expect((await editCapacity(event, 4)).status).toBe(303);
    expect((await buy(event.id, CARD.approveFast)).status).toBe(303);
    const again = await editCapacity(event, 2);
    expect(again.status).toBe(409);
    expect(again.body).toContain('A lotação não pode ser menor que as vagas ocupadas (3)');
    expect(await capacityOf(event.id)).toBe(4);
  });
});

// O worker roda a cada 200 ms sem escala: a resposta é aplicada até um intervalo (mais folga) depois do vencimento.
const WORKER_SLACK_S = 0.5;

async function myTicketLine(token: string, ticketId: string): Promise<string> {
  const res = await request('GET', '/me/tickets', { token });
  expect(res.status).toBe(200);
  return res.body.split('\n').find((l) => l.includes(`id="ticket-${ticketId}"`)) ?? '';
}

describe('F03 worker do gateway e «Meus ingressos»', () => {
  it('F03-AC-01: compra 0001 responde na hora, nasce pendente e fica confirmada no tempo do gateway', async () => {
    const event = await createEvent('Compra', 10, { price: '150,00' });
    const started = Date.now();
    const res = await buy(event.id, CARD.approveFast);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(res.status).toBe(303);
    expect(res.location).toBe('/me/tickets');
    const [t, ...rest] = await tickets(event.id);
    expect(rest).toEqual([]);
    expect(t).toMatchObject({ status: 'pending', channel: 'showcase', buyer_user_id: participantId, buyer_email: 'participante@example.com', price_cents: 15000, card_last4: '0001', gateway_outcome: 'approved' });
    expect(t!.code).toMatch(CODE_RE);
    expect(t!.id).toMatch(/^tkt_[0-9a-f]{12}$/);
    const pending = await myTicketLine(tokenP, t!.id);
    for (const s of [event.name, '10/03/2030 21:00', 'Status: pendente', `Código: ${t!.code}`, 'R$ 150,00']) expect(pending).toContain(s);
    await sleep((5 * SCALE + 1) * 1000);
    const confirmed = await myTicketLine(tokenP, t!.id);
    expect(confirmed).toContain('Status: confirmado');
    expect(confirmed).toContain(`Código: ${t!.code}`);
    const [after] = await tickets(event.id);
    expect(after!.status).toBe('confirmed');
    expect(after!.resolved_s!).toBeGreaterThanOrEqual(2 * SCALE);
    expect(after!.resolved_s!).toBeGreaterThanOrEqual(after!.due_s);
    expect(after!.resolved_s!).toBeLessThanOrEqual(5 * SCALE + WORKER_SLACK_S);
  });

  it('F03-AC-02: compra pendente ocupa a vaga; a recusa libera', async () => {
    const event = await createEvent('Vaga', 1);
    expect((await buy(event.id, CARD.declineFast)).status).toBe(303);
    expect((await tickets(event.id))[0]!.status).toBe('pending');
    expect(await showcaseLine(event.id)).toContain('Ingressos esgotados');
    const page = await request('GET', `/events/${event.id}`, { token: tokenP });
    expect(page.body).toContain('Ingressos esgotados');
    expect(page.body).not.toContain('name="cardNumber"');
    const second = await buy(event.id, CARD.approveFast);
    expect(second.status).toBe(409);
    expect(second.body).toContain('Ingressos esgotados');
    expect(await tickets(event.id)).toHaveLength(1);
    await sleep((5 * SCALE + 1) * 1000);
    expect((await tickets(event.id))[0]!.status).toBe('declined');
    expect(await showcaseLine(event.id)).toContain('Vagas disponíveis: 1');
    expect((await request('GET', `/events/${event.id}`, { token: tokenP })).body).toContain('name="cardNumber"');
    expect((await buy(event.id, CARD.approveFast)).status).toBe(303);
    expect((await tickets(event.id)).map((r) => `${r.card_last4}|${r.status}`)).toEqual(['0002|declined', '0001|pending']);
  });

  it('F03-AC-05: resposta e tempo seguem o final do cartão', async () => {
    const event = await createEvent('Gateway', 10);
    const finals = [
      [CARD.approveFast, 'approved', 'confirmed', 2, 4.5],
      [CARD.declineFast, 'declined', 'declined', 2, 4.5],
      [CARD.approveSlow, 'approved', 'confirmed', 30, 39.5],
      [CARD.declineSlow, 'declined', 'declined', 30, 39.5],
      [CARD.other, 'declined', 'declined', 2, 4.5],
    ] as const;
    for (const [card] of finals) expect((await buy(event.id, card)).status).toBe(303);
    const rows = await tickets(event.id);
    expect(rows.map((r) => r.status)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending']);
    const eps = 0.002;
    rows.forEach((r, i) => {
      const [card, outcome, , min, max] = finals[i]!;
      expect(r.card_last4).toBe(card.slice(-4));
      expect(r.gateway_outcome).toBe(outcome);
      expect(r.due_s).toBeGreaterThanOrEqual(min * SCALE - eps);
      expect(r.due_s).toBeLessThanOrEqual(max * SCALE + eps);
    });
    await sleep((40 * SCALE + 1) * 1000);
    const done = await tickets(event.id);
    done.forEach((r, i) => {
      const [, , status, min] = finals[i]!;
      expect(r.status).toBe(status);
      expect(r.resolved_s!).toBeGreaterThanOrEqual(min * SCALE);
      expect(r.resolved_s!).toBeLessThanOrEqual((min === 2 ? 5 : 40) * SCALE + WORKER_SLACK_S);
    });
    const list = (await request('GET', '/me/tickets', { token: tokenP })).body.split('\n').filter((l) => l.includes(event.name));
    expect(list.filter((l) => l.includes('Status: confirmado'))).toHaveLength(2);
    expect(list.filter((l) => l.includes('Status: recusado'))).toHaveLength(3);
  });

  it('F03-AC-06: resposta só muda ingresso pendente, é aplicada uma vez e não se perde', async () => {
    const event = await createEvent('Condicional', 10);
    expect((await buy(event.id, CARD.approveSlow)).status).toBe(303);
    expect((await buy(event.id, CARD.approveFast)).status).toBe(303);
    const [slow, fast] = await tickets(event.id);
    const cancel = await db.query("UPDATE tickets SET status = 'cancelled', updated_at = now() WHERE id = $1 AND status = 'pending'", [slow!.id]);
    expect(cancel.rowCount).toBe(1);
    await sleep((5 * SCALE + 1) * 1000);
    const first = await tickets(event.id);
    expect(first.find((r) => r.id === fast!.id)).toMatchObject({ status: 'confirmed' });
    const resolvedAt = first.find((r) => r.id === fast!.id)!.resolved_at!.getTime();
    await sleep((40 * SCALE + 1) * 1000);
    const later = await tickets(event.id);
    const cancelled = later.find((r) => r.id === slow!.id)!;
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.resolved_at).toBeNull();
    const { rows: due } = await db.query<{ past: boolean }>('SELECT payment_due_at < now() AS past FROM tickets WHERE id = $1', [slow!.id]);
    expect(due[0]!.past).toBe(true);
    const confirmed = later.find((r) => r.id === fast!.id)!;
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.resolved_at!.getTime()).toBe(resolvedAt);
    expect(await myTicketLine(tokenP, slow!.id)).toContain('Status: cancelado');

    // Resposta já vencida enquanto ninguém a aplicou (worker parado): o próximo passo aplica.
    const overdue = await insertTicketRow(event.id, 'pending', "now() - interval '1 second'");
    await sleep(1000);
    const { rows } = await db.query<{ status: string; ok: boolean }>(
      'SELECT status, resolved_at > payment_due_at AS ok FROM tickets WHERE id = $1',
      [overdue],
    );
    expect(rows[0]).toEqual({ status: 'confirmed', ok: true });
  });

  it('X-F03-F01-01: participante recém-cadastrado vê o ingresso só nos próprios «Meus ingressos»; visitante e organizador não compram', async () => {
    const event = await createEvent('Acesso', 10);
    const email = `ana.${RUN}@example.com`;
    const tokenAna = await signup('Ana F03', email, 'senha-ana-f03');
    const empty = await request('GET', '/me/tickets', { token: tokenAna });
    expect(empty.status).toBe(200);
    expect(empty.body).toContain('Você ainda não comprou ingressos');
    expect((await buy(event.id, CARD.approveFast, tokenAna)).status).toBe(303);
    const [t, ...rest] = await tickets(event.id);
    expect(rest).toEqual([]);
    expect(t!.buyer_email).toBe(email);
    const mine = await request('GET', '/me/tickets', { token: tokenAna });
    expect(mine.body).toContain('Meus ingressos');
    expect(mine.body).toContain(`Código: ${t!.code}`);
    expect(mine.body).not.toContain('Você ainda não comprou ingressos');
    const seed = await request('GET', '/me/tickets', { token: tokenP });
    expect(seed.body).not.toContain(event.name);
    expect(seed.body).not.toContain(t!.code);

    for (const res of [await request('GET', '/me/tickets'), await buy(event.id, CARD.approveFast, '')]) {
      expect(res.status).toBe(302);
      expect(res.location).toBe('/login');
    }
    for (const res of [await request('GET', '/me/tickets', { token: tokenA }), await buy(event.id, CARD.approveFast, tokenA), await buy(event.id, '1', tokenA)]) {
      expect(res.status).toBe(403);
      expect(res.body).toContain('Acesso restrito a participantes');
    }
    expect(await tickets(event.id)).toHaveLength(1);
  });
});
