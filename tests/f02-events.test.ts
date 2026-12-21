// F02: integração HTTP contra APP_URL e banco via DATABASE_URL (projeto efêmero dos gates).
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca', max: 4 });
const RUN = `${Date.now()}${randomBytes(3).toString('hex')}`;
const COOKIE = 'catraca_session';
const ID_RE = /^evt_[0-9a-f]{12}$/;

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
  opts: { form?: Record<string, string>; token?: string; emptyForm?: boolean } = {},
): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.cookie = `${COOKIE}=${opts.token}`;
  let body: string | undefined;
  if (opts.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.form).toString();
  } else if (opts.emptyForm) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = '';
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
  if (res.status !== 303 || !line) throw new Error(`login de ${email} falhou: ${res.status}`);
  return line.slice(COOKIE.length + 1).split(';')[0]!;
}

interface Row {
  id: string;
  organizer_email: string;
  name: string;
  status: string;
  venue: string;
  capacity: number;
  price_cents: number;
  starts_local: string;
  published_at: Date | null;
  cancelled_at: Date | null;
}

async function rowsByName(name: string): Promise<Row[]> {
  const { rows } = await db.query<Row>(
    `SELECT e.id, u.email AS organizer_email, e.name, e.status, e.venue, e.capacity, e.price_cents,
            to_char(e.starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') AS starts_local, e.published_at, e.cancelled_at
       FROM events e JOIN users u ON u.id = e.organizer_id WHERE e.name = $1`,
    [name],
  );
  return rows;
}

async function rowById(id: string): Promise<Row> {
  const { rows } = await db.query<Row>(
    `SELECT e.id, u.email AS organizer_email, e.name, e.status, e.venue, e.capacity, e.price_cents,
            to_char(e.starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') AS starts_local, e.published_at, e.cancelled_at
       FROM events e JOIN users u ON u.id = e.organizer_id WHERE e.id = $1`,
    [id],
  );
  if (!rows[0]) throw new Error(`evento ${id} não existe`);
  return rows[0];
}

async function countLike(prefix: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM events WHERE name LIKE $1', [`${prefix}%`]);
  return rows[0]!.n;
}

const MESSAGES = {
  name: 'Informe o nome do evento',
  startsAt: 'Informe a data e hora de início',
  past: 'A data de início precisa estar no futuro',
  venue: 'Informe o local',
  capacity: 'A lotação precisa ser um número inteiro maior ou igual a 1',
  price: 'Informe um preço maior que zero, em reais (ex.: 150,00)',
};

const form = (name: string, extra: Record<string, string> = {}) => ({
  name,
  startsAt: '2030-03-10T21:00',
  venue: 'Porão F02',
  capacity: '50',
  price: '150,00',
  ...extra,
});

let tokenA = '';
let tokenB = '';
let tokenP = '';

beforeAll(async () => {
  tokenA = await login('org.a@example.com', 'catraca-org-a');
  tokenB = await login('org.b@example.com', 'catraca-org-b');
  tokenP = await login('participante@example.com', 'catraca-participante');
});

async function createAs(token: string, name: string, extra: Record<string, string> = {}): Promise<string> {
  const res = await request('POST', '/organizer/events', { token, form: form(name, extra) });
  expect(res.status).toBe(303);
  const id = res.location?.replace('/organizer/events/', '') ?? '';
  expect(id).toMatch(ID_RE);
  return id;
}

describe('F02 criação', () => {
  it('formulário de criação e link em «Meus eventos»', async () => {
    const res = await request('GET', '/organizer/events/new', { token: tokenA });
    expect(res.status).toBe(200);
    for (const s of ['action="/organizer/events"', 'name="name"', 'name="startsAt"', 'type="datetime-local"', 'name="venue"', 'name="capacity"', 'name="price"']) {
      expect(res.body).toContain(s);
    }
    const list = await request('GET', '/organizer/events', { token: tokenA });
    expect(list.status).toBe(200);
    expect(list.body).toContain('Meus eventos');
    expect(list.body).toContain('href="/organizer/events/new"');
  });

  it('criação válida gera rascunho do organizador logado, ignorando status e organizer_id do corpo', async () => {
    const name = `Jazz F02 ${RUN}`;
    const { rows } = await db.query<{ id: string }>("SELECT id FROM users WHERE email = 'org.b@example.com'");
    const res = await request('POST', '/organizer/events', {
      token: tokenA,
      form: form(name, { status: 'published', organizer_id: rows[0]!.id, organizerId: rows[0]!.id }),
    });
    expect(res.status).toBe(303);
    expect(res.location).toMatch(/^\/organizer\/events\/evt_[0-9a-f]{12}$/);
    const [row, ...rest] = await rowsByName(name);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      organizer_email: 'org.a@example.com',
      status: 'draft',
      venue: 'Porão F02',
      capacity: 50,
      price_cents: 15000,
      starts_local: '2030-03-10 21:00',
      published_at: null,
      cancelled_at: null,
    });
    expect(res.location).toBe(`/organizer/events/${row!.id}`);

    const list = await request('GET', '/organizer/events', { token: tokenA });
    const line = list.body.split('\n').find((l) => l.includes(`href="/organizer/events/${row!.id}"`));
    expect(line).toBeDefined();
    for (const s of [name, 'Rascunho', '10/03/2030 21:00']) expect(line).toContain(s);
  });

  it('preço em reais vira centavos inteiros', async () => {
    const cases: [string, number][] = [['150', 15000], ['89,9', 8990], ['1.234,56', 123456], ['75.5', 7550]];
    for (const [price, cents] of cases) {
      const name = `Preco F02 ${RUN} ${price}`;
      await createAs(tokenA, name, { price });
      expect((await rowsByName(name))[0]?.price_cents).toBe(cents);
    }
  });

  it('dados inválidos ou faltando: 422 com mensagens, valores de volta e nenhuma linha nova', async () => {
    const prefix = `Invalido F02 ${RUN}`;
    const cases: { body: Record<string, string>; expected: string[] }[] = [
      { body: { name: '', startsAt: '', venue: '', capacity: '', price: '' }, expected: [MESSAGES.name, MESSAGES.startsAt, MESSAGES.venue, MESSAGES.capacity, MESSAGES.price] },
      { body: form(`${prefix} b`, { startsAt: '2020-01-01T10:00', capacity: '0', price: '0,00' }), expected: [MESSAGES.past, MESSAGES.capacity, MESSAGES.price] },
      { body: form(`${prefix} c`, { capacity: '2.5', price: '-10' }), expected: [MESSAGES.capacity, MESSAGES.price] },
      { body: form(`${prefix} d`, { startsAt: 'amanhã', capacity: 'abc', price: 'abc' }), expected: [MESSAGES.startsAt, MESSAGES.capacity, MESSAGES.price] },
      { body: { name: `${prefix} e`, startsAt: '2030-03-10T21:00', capacity: '10', price: '10,00' }, expected: [MESSAGES.venue] },
    ];
    for (const { body, expected } of cases) {
      const res = await request('POST', '/organizer/events', { token: tokenA, form: body });
      expect(res.status).toBe(422);
      const shown = Object.values(MESSAGES).filter((m) => res.body.includes(m));
      expect(shown.sort()).toEqual([...expected].sort());
      if (body.name) expect(res.body).toContain(`value="${body.name}"`);
    }
    expect(await countLike(prefix)).toBe(0);
  });

  it('valores digitados voltam escapados', async () => {
    const res = await request('POST', '/organizer/events', { token: tokenA, form: form('<b>"x"</b>', { price: '0' }) });
    expect(res.status).toBe(422);
    expect(res.body).toContain('value="&lt;b&gt;&quot;x&quot;&lt;/b&gt;"');
    expect(res.body).not.toContain('<b>"x"</b>');
  });
});

describe('F02 «Meus eventos» por dono (R13)', () => {
  it('cada organizador só vê os próprios eventos', async () => {
    const nameA = `DonoA F02 ${RUN}`;
    const nameB = `DonoB F02 ${RUN}`;
    const idA = await createAs(tokenA, nameA);
    const idB = await createAs(tokenB, nameB);
    const listA = (await request('GET', '/organizer/events', { token: tokenA })).body;
    const listB = (await request('GET', '/organizer/events', { token: tokenB })).body;
    expect(listA).toContain(nameA);
    expect(listA).not.toContain(nameB);
    expect(listA).not.toContain(idB);
    expect(listB).toContain(nameB);
    expect(listB).not.toContain(nameA);
    expect(listB).not.toContain(idA);
  });
});

describe('F02 acesso à criação (X-F02-F01-01)', () => {
  it('visitante vai para /login, participante recebe 403, nenhum evento criado; organizador da seed cria', async () => {
    const prefix = `Intruso F02 ${RUN}`;
    const visitorForm = await request('GET', '/organizer/events/new');
    expect([visitorForm.status, visitorForm.location]).toEqual([302, '/login']);
    const visitorCreate = await request('POST', '/organizer/events', { form: form(`${prefix} v`) });
    expect([visitorCreate.status, visitorCreate.location]).toEqual([302, '/login']);
    const visitorList = await request('GET', '/organizer/events');
    expect([visitorList.status, visitorList.location]).toEqual([302, '/login']);

    for (const res of [
      await request('GET', '/organizer/events/new', { token: tokenP }),
      await request('POST', '/organizer/events', { token: tokenP, form: form(`${prefix} p`) }),
      await request('GET', '/organizer/events', { token: tokenP }),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body).toContain('Acesso restrito a organizadores');
    }
    expect(await countLike(prefix)).toBe(0);

    const token = await login('org.a@example.com', 'catraca-org-a');
    expect((await request('GET', '/organizer/events/new', { token })).status).toBe(200);
    const name = `Seed F02 ${RUN}`;
    await createAs(token, name);
    expect((await rowsByName(name)).map((r) => [r.organizer_email, r.status])).toEqual([['org.a@example.com', 'draft']]);
  });
});
