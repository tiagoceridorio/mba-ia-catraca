// F06: integração HTTP contra APP_URL, banco via DATABASE_URL e worker real do projeto efêmero dos gates.
import { randomBytes, randomInt } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ticketStatusOnCancel } from '../src/features/f06-cancellation/model.js';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca', max: 6 });
const SCALE = Number(process.env.GATEWAY_DELAY_SCALE ?? '1');
const API_KEY = process.env.PARTNER_API_KEY ?? 'catraca-parceiro-dev';
const RUN = `${Date.now()}${randomBytes(3).toString('hex')}`;
const COOKIE = 'catraca_session';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const CARD = { approveFast: '4000000000000001', declineFast: '4000000000000002' };
const NOT_PUBLISHED = 'Só evento publicado pode ser cancelado';
const CANCELLED_EVENT = 'Evento cancelado não pode ser alterado';
const DRAFT_TEXT = 'O cancelamento fica disponível depois que o evento é publicado.';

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

const apiGet = (path: string) => send('GET', `/api/partner${path}`, { 'x-api-key': API_KEY });

const apiBuy = (eventId: string, cardNumber: string) =>
  send(
    'POST',
    `/api/partner/events/${eventId}/purchases`,
    { 'x-api-key': API_KEY, 'content-type': 'application/json' },
    JSON.stringify({ buyerEmail: 'parceiro.f06@example.com', cardNumber }),
  );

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

const eventName = (label: string) => `${label} F06 ${RUN}`;

async function createEvent(label: string, opts: { publish?: boolean; capacity?: number } = {}): Promise<string> {
  const res = await request('POST', '/organizer/events', {
    token: tokenA,
    form: { name: eventName(label), startsAt: '2030-03-10T21:00', venue: 'Bar F06', capacity: String(opts.capacity ?? 50), price: '10,00' },
  });
  expect(res.status).toBe(303);
  const id = res.location?.replace('/organizer/events/', '') ?? '';
  expect(id).toMatch(/^evt_[0-9a-f]{12}$/);
  if (opts.publish !== false) {
    expect((await request('POST', `/organizer/events/${id}/publish`, { token: tokenA })).status).toBe(303);
  }
  return id;
}

interface EventRow {
  name: string;
  capacity: number;
  price_cents: number;
  status: string;
  cancelled_at: Date | null;
  updated_at: Date;
}

async function eventRow(id: string): Promise<EventRow> {
  const { rows } = await db.query<EventRow>('SELECT name, capacity, price_cents, status, cancelled_at, updated_at FROM events WHERE id = $1', [id]);
  return rows[0]!;
}

interface TicketRow {
  id: string;
  code: string;
  status: string;
  channel: string;
  gateway_outcome: string;
  resolved_at: Date | null;
  checked_in_at: Date | null;
  /** updated_at do ingresso = cancelled_at do evento, comparado no banco (microssegundos). */
  same_commit: boolean | null;
}

async function ticketsOf(eventId: string): Promise<TicketRow[]> {
  const { rows } = await db.query<TicketRow>(
    `SELECT t.id, t.code, t.status, t.channel, t.gateway_outcome, t.resolved_at, t.checked_in_at, t.updated_at = e.cancelled_at AS same_commit
       FROM tickets t JOIN events e ON e.id = t.event_id WHERE t.event_id = $1 ORDER BY t.created_at, t.id`,
    [eventId],
  );
  return rows;
}

const byId = (rows: TicketRow[]) => new Map(rows.map((t) => [t.id, t]));

function randomCode(): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

type Outcome = 'approved' | 'declined';

/** Pendente inserido no banco: resposta em `dueSeconds` (3600 = estável; 0 = já vencida, o worker aplica no próximo passo). */
async function insertPending(eventId: string, outcome: Outcome = 'approved', dueSeconds = 3600, channel: 'showcase' | 'partner' = 'showcase'): Promise<string> {
  const showcase = channel === 'showcase';
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO tickets (event_id, code, channel, buyer_user_id, buyer_email, price_cents, card_last4, gateway_outcome, payment_due_at, created_at)
     VALUES ($1, $2, $3, $4, $5, 1000, $6, $7, now() + make_interval(secs => $8), now() - interval '1 minute')
     RETURNING id`,
    [
      eventId,
      randomCode(),
      channel,
      showcase ? participantId : null,
      showcase ? 'participante@example.com' : 'parceiro.f06@example.com',
      outcome === 'approved' ? '0003' : '0004',
      outcome,
      dueSeconds,
    ],
  );
  return rows[0]!.id;
}

/** Espera o worker aplicar as respostas até não restar pendente com resposta próxima. */
async function waitResolved(eventId: string): Promise<TicketRow[]> {
  const deadline = Date.now() + Math.max(15_000, 10_000 * SCALE);
  for (;;) {
    const rows = await ticketsOf(eventId);
    if (rows.every((t) => t.status !== 'pending')) return rows;
    if (Date.now() > deadline) throw new Error('worker não resolveu as compras');
    await sleep(100);
  }
}

/** Espera ao menos `n` conexões do app paradas numa trava do banco (só os testes, em série, usam este banco). */
async function waitLockWaiters(n: number): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const { rows } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    );
    if (rows[0]!.n >= n) return;
    if (Date.now() > deadline) throw new Error(`esperava ${n} conexões na trava, há ${rows[0]!.n}`);
    await sleep(10);
  }
}

const buy = (eventId: string, cardNumber: string) => request('POST', `/events/${eventId}/purchase`, { token: tokenP, form: { cardNumber } });
const cancel = (eventId: string, token: string | undefined = tokenA) => request('POST', `/organizer/events/${eventId}/cancel`, { token });
const page = (eventId: string, token = tokenA) => request('GET', `/organizer/events/${eventId}`, { token });

async function cancelOk(eventId: string): Promise<void> {
  const res = await cancel(eventId);
  expect(res.status).toBe(303);
  expect(res.location).toBe(`/organizer/events/${eventId}`);
}

function expectNoForms(body: string, id: string): void {
  expect(body).not.toContain('Salvar alterações');
  expect(body).not.toContain(`action="/organizer/events/${id}/publish"`);
  expect(body).not.toContain(`action="/organizer/events/${id}/cancel"`);
}

const CHECKIN_RE = /<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)<\/strong>/g;

/** Check-in pela rota da F05; exige 200 e exatamente uma das cinco mensagens. */
async function checkin(eventId: string, code: string): Promise<string> {
  const res = await request('POST', `/organizer/events/${eventId}/checkin`, { token: tokenA, form: { code } });
  expect(res.status).toBe(200);
  const messages = [...res.body.matchAll(CHECKIN_RE)].map((m) => m[1]!);
  expect(messages).toHaveLength(1);
  return messages[0]!;
}

describe('F06-AC-02 / X-F06-F04-01 transição dos ingressos', () => {
  it('confirmados → estornados e pendentes → cancelados no mesmo commit, vitrine e API; recusado intacto', async () => {
    const id = await createEvent('Transicao');
    const purchases = await Promise.all([buy(id, CARD.approveFast), buy(id, CARD.declineFast), apiBuy(id, CARD.approveFast)]);
    expect(purchases.map((r) => r.status)).toEqual([303, 303, 202]);
    await waitResolved(id);
    await insertPending(id, 'declined', 3600, 'showcase');
    await insertPending(id, 'approved', 3600, 'partner');
    const before = await ticketsOf(id);
    expect(before.map((t) => `${t.channel} ${t.status}`).sort()).toEqual([
      'partner confirmed',
      'partner pending',
      'showcase confirmed',
      'showcase declined',
      'showcase pending',
    ]);

    await cancelOk(id);

    const event = await eventRow(id);
    expect(event.status).toBe('cancelled');
    expect(event.cancelled_at).not.toBeNull();
    const after = byId(await ticketsOf(id));
    expect(after.size).toBe(before.length);
    for (const old of before) {
      const now = after.get(old.id)!;
      expect(now.status).toBe(ticketStatusOnCancel(old.status as Parameters<typeof ticketStatusOnCancel>[0]));
      expect(now.resolved_at?.getTime() ?? null).toBe(old.resolved_at?.getTime() ?? null);
      expect(now.same_commit).toBe(old.status !== 'declined');
      const api = await apiGet(`/tickets/${old.id}`);
      expect(api.status).toBe(200);
      expect(JSON.parse(api.body)).toEqual({ ticketId: old.id, code: old.code, eventId: id, status: now.status, checkedIn: false });
    }

    const mine = (await request('GET', '/me/tickets', { token: tokenP })).body.split('\n').filter((l) => l.includes(eventName('Transicao')));
    expect(mine.map((l) => /Status: ([a-z]+)/.exec(l)?.[1]).sort()).toEqual(['cancelado', 'estornado', 'recusado']);
    expect((await page(id)).body).toMatch(
      /<p id="cancelamento-estado">Evento cancelado em \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\. Confirmados estornados: 2; pendentes cancelados: 2\.<\/p>/,
    );
  });
});

describe('F06-AC-01 / X-F06-F02-01 / X-F06-F04-01 irreversível', () => {
  it('sai da vitrine e da API, não vende, não edita, não republica e não cancela de novo', async () => {
    const id = await createEvent('Irreversivel');
    await insertPending(id);
    const name = eventName('Irreversivel');
    expect((await request('GET', '/')).body).toContain(name);
    expect((await apiGet('/events')).body).toContain(id);

    await cancelOk(id);
    const event = await eventRow(id);
    const tickets = await ticketsOf(id);

    expect((await request('GET', '/')).body).not.toContain(name);
    expect((await apiGet('/events')).body).not.toContain(id);
    for (const res of [await request('GET', `/events/${id}`), await buy(id, CARD.approveFast)]) {
      expect(res.status).toBe(404);
      expect(res.body).toContain('Evento indisponível para venda');
    }
    const api = await apiBuy(id, CARD.approveFast);
    expect(api.status).toBe(404);
    expect(api.body).toBe('{"error":"event_not_available"}');

    const edit = await request('POST', `/organizer/events/${id}/edit`, {
      token: tokenA,
      form: { name: 'Reaberto', startsAt: '2030-04-10T21:00', venue: 'Outro', capacity: '99', price: '20,00' },
    });
    const publish = await request('POST', `/organizer/events/${id}/publish`, { token: tokenA });
    for (const res of [edit, publish]) {
      expect(res.status).toBe(409);
      expect(res.body).toContain(CANCELLED_EVENT);
      expectNoForms(res.body, id);
    }

    const again = await cancel(id);
    expect(again.status).toBe(409);
    expect(again.body.split('\n')).toContain(
      `<p id="cancelamento-resultado" class="erro" role="alert"><strong>${NOT_PUBLISHED}</strong></p>`,
    );
    expectNoForms(again.body, id);

    const get = await page(id);
    expect(get.status).toBe(200);
    expect(get.body).toContain('Status: Cancelado');
    expect(get.body).toContain('id="cancelamento-estado"');
    expect(get.body).not.toContain('cancelamento-resultado');
    // A mensagem do check-in (F05) não pode aparecer fora da resposta dele.
    expect(get.body).not.toContain('<strong>Evento cancelado</strong>');
    expectNoForms(get.body, id);

    expect(await eventRow(id)).toEqual(event);
    expect(await ticketsOf(id)).toEqual(tickets);
  });
});

describe('F06-AC-04 só o dono cancela, só publicado', () => {
  it('B e id inexistente recebem o 404 da F02; visitante e participante são barrados; nada muda', async () => {
    const id = await createEvent('Dono');
    await insertPending(id);
    const event = await eventRow(id);
    const tickets = await ticketsOf(id);

    const reference = await page(id, tokenB);
    expect(reference.status).toBe(404);
    const attempts = [
      await cancel(id, tokenB),
      await request('POST', `/organizer/events/${id}/cancel`, { token: tokenB, form: { confirm: 'sim' } }),
      await cancel('evt_000000000000', tokenB),
    ];
    for (const res of attempts) {
      expect(res.status).toBe(404);
      expect(res.body).toBe(reference.body);
      expect(res.body).toContain('Página não encontrada');
    }

    const visitor = await request('POST', `/organizer/events/${id}/cancel`);
    expect([visitor.status, visitor.location]).toEqual([302, '/login']);
    const participant = await cancel(id, tokenP);
    expect(participant.status).toBe(403);
    expect(participant.body).toContain('Acesso restrito a organizadores');

    expect(await eventRow(id)).toEqual(event);
    expect(await ticketsOf(id)).toEqual(tickets);
    await cancelOk(id);
  });

  it('rascunho → 409 com a mensagem e intacto; o botão só aparece depois de publicar', async () => {
    const id = await createEvent('Rascunho', { publish: false });
    const before = await eventRow(id);
    const draft = await page(id);
    expect(draft.body).toContain(`<section id="secao-cancelamento">\n<h2>Cancelamento</h2>\n<p>${DRAFT_TEXT}</p>\n</section>`);
    expect(draft.body).not.toContain('Cancelar evento');

    const res = await cancel(id);
    expect(res.status).toBe(409);
    expect(res.body).toContain(`<strong>${NOT_PUBLISHED}</strong>`);
    expect(res.body).toContain('Status: Rascunho');
    expect(res.body).toContain(DRAFT_TEXT);
    expect(res.body).not.toContain(`action="/organizer/events/${id}/cancel"`);
    expect(res.body.endsWith('\n')).toBe(true);
    expect(await eventRow(id)).toEqual(before);
    expect(before.cancelled_at).toBeNull();

    expect((await request('POST', `/organizer/events/${id}/publish`, { token: tokenA })).status).toBe(303);
    const published = await page(id);
    expect(published.body.split(`action="/organizer/events/${id}/cancel"`)).toHaveLength(2);
    expect(published.body).toContain('<button>Cancelar evento</button>');
    expect(published.body).toContain('Cancelar é irreversível');
    expect(published.body).not.toContain(DRAFT_TEXT);
    expect(published.body).not.toContain('cancelamento-');
    // A ação destrutiva é a última seção, depois do check-in.
    expect(published.body.indexOf('id="secao-checkin"')).toBeLessThan(published.body.indexOf('id="secao-cancelamento"'));
  });
});

describe('F06-AC-03 / X-F06-F03-01 resposta tardia do gateway', () => {
  it('aprovação e recusa que vencem depois do cancelamento não mudam nada; o worker segue aplicando as de outro evento', async () => {
    const [id, control] = await Promise.all([createEvent('Tardio'), createEvent('Controle')]);
    // Respostas em 1 s: vencem com o evento já cancelado. As compras 0003/0004 têm o tempo do gateway na escala dos gates.
    await Promise.all([insertPending(id, 'approved', 1), insertPending(id, 'declined', 1, 'partner')]);
    const slow = await Promise.all([buy(id, '4000000000000003'), buy(id, '4000000000000004'), apiBuy(id, '4000000000000003'), apiBuy(id, '4000000000000004')]);
    expect(slow.map((r) => r.status)).toEqual([303, 303, 202, 202]);
    await cancelOk(id);
    const before = await ticketsOf(id);
    expect(before).toHaveLength(6);
    for (const t of before) expect([t.status, t.resolved_at, t.same_commit]).toEqual(['cancelled', null, true]);

    await insertPending(control, 'approved', 1);
    await sleep((40 * SCALE + 2) * 1000);
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND payment_due_at > now()', [id]);
    expect(rows[0]!.n).toBe(0);
    expect(await ticketsOf(id)).toEqual(before);
    expect((await ticketsOf(control)).map((t) => t.status)).toEqual(['confirmed']);
  });

  it('worker real aplicando respostas vencidas no mesmo instante: nenhum pendente nem confirmado sobra', async () => {
    for (let round = 0; round < 5; round++) {
      const id = await createEvent(`Worker ${round}`);
      await Promise.all(Array.from({ length: 20 }, (_, i) => insertPending(id, i % 2 ? 'approved' : 'declined', 0)));
      await cancelOk(id);
      const rows = await ticketsOf(id);
      expect(rows).toHaveLength(20);
      for (const t of rows) {
        expect(['refunded', 'cancelled', 'declined']).toContain(t.status);
        expect(t.resolved_at === null).toBe(t.status === 'cancelled');
        if (t.status === 'refunded') expect(t.gateway_outcome).toBe('approved');
        if (t.status === 'declined') expect(t.gateway_outcome).toBe('declined');
      }
    }
  });

  it('resposta do gateway segurando as linhas: o cancelamento espera e reavalia (aprovado → estornado, recusado fica)', async () => {
    const id = await createEvent('Reavalia');
    const approved = await insertPending(id, 'approved');
    const declined = await insertPending(id, 'declined');
    const gateway = await db.connect();
    let cancelling: Promise<Res>;
    try {
      await gateway.query('BEGIN');
      // A mesma transição do worker (F03), com o COMMIT adiado até o cancelamento estar esperando a linha.
      await gateway.query(
        `UPDATE tickets SET status = CASE gateway_outcome WHEN 'approved' THEN 'confirmed' ELSE 'declined' END,
                resolved_at = now(), updated_at = now() WHERE event_id = $1 AND status = 'pending'`,
        [id],
      );
      cancelling = cancel(id);
      await waitLockWaiters(1);
      await gateway.query('COMMIT');
    } finally {
      await gateway.query('ROLLBACK').catch(() => undefined);
      gateway.release();
    }
    expect((await cancelling).status).toBe(303);
    const rows = byId(await ticketsOf(id));
    expect(rows.get(approved)!.status).toBe('refunded');
    expect(rows.get(approved)!.resolved_at).not.toBeNull();
    expect(rows.get(declined)!.status).toBe('declined');
  });
});

describe('F06 concorrência na linha do evento (D2)', () => {
  it('três rodadas de 30 compras (vitrine e API) com o cancelamento no meio: nenhum ingresso vivo sobra', async () => {
    for (let round = 0; round < 3; round++) {
      const id = await createEvent(`Compras ${round}`);
      const purchase = (i: number) => (i % 2 ? buy(id, CARD.approveFast) : apiBuy(id, CARD.approveFast));
      const gate = await db.connect();
      let first: Promise<Res>[] = [];
      let second: Promise<Res>[] = [];
      let cancelling: Promise<{ res: Res; count: number }>;
      try {
        // Segura a linha do evento para enfileirar compras, cancelamento e mais compras, e solta tudo de uma vez.
        await gate.query('BEGIN');
        await gate.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [id]);
        first = Array.from({ length: 15 }, (_, i) => purchase(i));
        await waitLockWaiters(15);
        cancelling = cancel(id).then(async (res) => ({ res, count: (await ticketsOf(id)).length }));
        await waitLockWaiters(16);
        second = Array.from({ length: 15 }, (_, i) => purchase(i));
        await gate.query('COMMIT');
      } finally {
        await gate.query('ROLLBACK').catch(() => undefined);
        gate.release();
      }
      const { res, count } = await cancelling;
      expect(res.status).toBe(303);
      const results = await Promise.all([...first, ...second]);
      const accepted = results.filter((r) => r.status === 303 || r.status === 202);
      expect(accepted.length + results.filter((r) => r.status === 404).length).toBe(30);
      expect(accepted.length).toBeGreaterThan(0);
      const rows = await ticketsOf(id);
      expect(rows).toHaveLength(accepted.length);
      // Nenhuma compra foi aceita depois da resposta do cancelamento.
      expect(rows).toHaveLength(count);
      for (const t of rows) expect(['cancelled', 'refunded', 'declined']).toContain(t.status);
    }
  });

  it('10 cancelamentos simultâneos: um 303, nove 409, e os ingressos transicionam uma vez', async () => {
    const id = await createEvent('Duplo');
    await insertPending(id);
    const results = await Promise.all(Array.from({ length: 10 }, () => cancel(id)));
    expect(results.filter((r) => r.status === 303)).toHaveLength(1);
    const refused = results.filter((r) => r.status === 409);
    expect(refused).toHaveLength(9);
    for (const r of refused) expect(r.body).toContain(`<strong>${NOT_PUBLISHED}</strong>`);
    expect((await ticketsOf(id)).map((t) => [t.status, t.same_commit])).toEqual([['cancelled', true]]);
  });

  it('edição simultânea: ou grava antes do cancelamento ou recebe 409 sem gravar', async () => {
    for (let round = 0; round < 5; round++) {
      const id = await createEvent(`Edicao ${round}`);
      const edited = eventName(`Editado ${round}`);
      const edit = () =>
        request('POST', `/organizer/events/${id}/edit`, {
          token: tokenA,
          form: { name: edited, startsAt: '2030-03-10T21:00', venue: 'Bar F06', capacity: '60', price: '20,00' },
        });
      const [editRes, cancelRes] = await Promise.all([edit(), cancel(id)]);
      expect(cancelRes.status).toBe(303);
      expect([303, 409]).toContain(editRes.status);
      if (editRes.status === 409) expect(editRes.body).toContain(CANCELLED_EVENT);
      const row = await eventRow(id);
      expect(row.status).toBe('cancelled');
      expect([row.name, row.capacity, row.price_cents]).toEqual(
        editRes.status === 303 ? [edited, 60, 2000] : [eventName(`Edicao ${round}`), 50, 1000],
      );
    }
  });
});

describe('X-F06-F05-01 check-in em evento cancelado', () => {
  it('estornado com e sem check-in e cancelado dão «Evento cancelado»; código de outro evento segue inválido', async () => {
    const [id, other] = await Promise.all([createEvent('Porta'), createEvent('Vizinho')]);
    await Promise.all([buy(id, CARD.approveFast), apiBuy(id, CARD.approveFast), buy(other, CARD.approveFast)]);
    const [confirmed, neighbors] = await Promise.all([waitResolved(id), waitResolved(other)]);
    expect(confirmed.map((t) => t.status)).toEqual(['confirmed', 'confirmed']);
    await insertPending(id);
    expect(await checkin(id, confirmed[0]!.code)).toBe('Entrada liberada');

    await cancelOk(id);
    const before = await ticketsOf(id);
    expect(before.map((t) => `${t.status} ${t.checked_in_at !== null}`).sort()).toEqual(['cancelled false', 'refunded false', 'refunded true']);
    for (const t of before) expect(await checkin(id, t.code)).toBe('Evento cancelado');
    expect(await checkin(id, neighbors[0]!.code)).toBe('Ingresso inválido para este evento');
    expect(await ticketsOf(id)).toEqual(before);
    const api = await apiGet(`/tickets/${confirmed[0]!.id}`);
    expect(JSON.parse(api.body)).toMatchObject({ status: 'refunded', checkedIn: true });
  });

  it('10 check-ins simultâneos com o cancelamento no meio: no máximo uma entrada, nunca «Ingresso não confirmado»', async () => {
    const id = await createEvent('Porta corrida');
    await buy(id, CARD.approveFast);
    const [ticket] = await waitResolved(id);
    expect(ticket!.status).toBe('confirmed');
    const pending = Array.from({ length: 10 }, (_, i) => sleep(i * 4).then(() => checkin(id, ticket!.code)));
    await sleep(15);
    await cancelOk(id);
    const results = await Promise.all(pending);
    // «Ingresso já utilizado» é a resposta certa de R10 para quem chega depois da entrada e antes do cancelamento.
    for (const message of results) expect(['Entrada liberada', 'Ingresso já utilizado', 'Evento cancelado']).toContain(message);
    const admitted = results.filter((m) => m === 'Entrada liberada').length;
    expect(admitted).toBeLessThanOrEqual(1);
    const [row] = await ticketsOf(id);
    expect(row!.status).toBe('refunded');
    expect(row!.checked_in_at !== null).toBe(admitted === 1);
    expect(await checkin(id, ticket!.code)).toBe('Evento cancelado');
  });
});
