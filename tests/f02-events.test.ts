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

describe('F02 página de gestão e edição', () => {
  it('página do dono traz dados, edição preenchida e Publicar', async () => {
    const name = `Gestao F02 ${RUN}`;
    const id = await createAs(tokenA, name);
    const res = await request('GET', `/organizer/events/${id}`, { token: tokenA });
    expect(res.status).toBe(200);
    for (const s of [
      `<h1>${name}</h1>`,
      '<p>Status: Rascunho</p>',
      '<p>Início: 10/03/2030 21:00</p>',
      '<p>Local: Porão F02</p>',
      '<p>Lotação: 50</p>',
      '<p>Preço: R$ 150,00</p>',
      `action="/organizer/events/${id}/edit"`,
      `<form method="post" action="/organizer/events/${id}/publish"><button>Publicar</button></form>`,
      'value="2030-03-10T21:00"',
      'value="150,00"',
      'value="50"',
      'Salvar alterações',
      'href="/organizer/events"',
    ]) {
      expect(res.body).toContain(s);
    }
  });

  it('edição válida grava e a página mostra os novos dados', async () => {
    const id = await createAs(tokenA, `Original F02 ${RUN}`);
    const name = `Editado F02 ${RUN}`;
    const res = await request('POST', `/organizer/events/${id}/edit`, {
      token: tokenA,
      form: { name, startsAt: '2031-05-20T19:30', venue: 'Teatro F02', capacity: '80', price: '175,50', status: 'published' },
    });
    expect([res.status, res.location]).toEqual([303, `/organizer/events/${id}`]);
    const page = (await request('GET', `/organizer/events/${id}`, { token: tokenA })).body;
    for (const s of [name, 'Status: Rascunho', 'Início: 20/05/2031 19:30', 'Local: Teatro F02', 'Lotação: 80', 'Preço: R$ 175,50']) expect(page).toContain(s);
    expect(page).not.toContain(`Original F02 ${RUN}`);
    expect(await rowById(id)).toMatchObject({ name, status: 'draft', venue: 'Teatro F02', capacity: 80, price_cents: 17550, starts_local: '2031-05-20 19:30' });
  });

  it('edição inválida de evento publicado: 422 com a mensagem e nada muda', async () => {
    const name = `Valida F02 ${RUN}`;
    const id = await createAs(tokenA, name);
    expect((await request('POST', `/organizer/events/${id}/publish`, { token: tokenA })).status).toBe(303);
    const before = await rowById(id);
    const cases: [Record<string, string>, string[]][] = [
      [form(name, { startsAt: '2020-01-01T10:00' }), [MESSAGES.past]],
      [form(name, { capacity: '0' }), [MESSAGES.capacity]],
      [form(name, { price: '0,00' }), [MESSAGES.price]],
      [form('', {}), [MESSAGES.name]],
      [form(name, { capacity: '1.5', price: 'abc' }), [MESSAGES.capacity, MESSAGES.price]],
    ];
    for (const [body, expected] of cases) {
      const res = await request('POST', `/organizer/events/${id}/edit`, { token: tokenA, form: body });
      expect(res.status).toBe(422);
      expect(Object.values(MESSAGES).filter((m) => res.body.includes(m)).sort()).toEqual([...expected].sort());
      expect(res.body).toContain(`action="/organizer/events/${id}/edit"`);
    }
    expect(await rowById(id)).toEqual(before);
    expect(before).toMatchObject({ status: 'published', venue: 'Porão F02', capacity: 50, price_cents: 15000, starts_local: '2030-03-10 21:00' });
  });

  it('dono editando com corpo vazio recebe 422', async () => {
    const id = await createAs(tokenA, `Vazio F02 ${RUN}`);
    const res = await request('POST', `/organizer/events/${id}/edit`, { token: tokenA });
    expect(res.status).toBe(422);
    expect(res.body).toContain(MESSAGES.name);
  });

  it('evento cujo início já passou: editar só o preço dá 422 «A data de início precisa estar no futuro»', async () => {
    const name = `Passado F02 ${RUN}`;
    const id = await createAs(tokenA, name);
    await db.query("UPDATE events SET starts_at = now() - interval '1 day' WHERE id = $1", [id]);
    const before = await rowById(id);
    const page = await request('GET', `/organizer/events/${id}`, { token: tokenA });
    const startsAt = /name="startsAt" value="([^"]+)"/.exec(page.body)?.[1] ?? '';
    expect(startsAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    const res = await request('POST', `/organizer/events/${id}/edit`, { token: tokenA, form: form(name, { startsAt, price: '99,00' }) });
    expect(res.status).toBe(422);
    expect(res.body).toContain(MESSAGES.past);
    expect(await rowById(id)).toEqual(before);
  });
});

describe('F02 publicação', () => {
  it('publicar: 303, published, sem botão Publicar; republicar não muda published_at', async () => {
    const id = await createAs(tokenA, `Publica F02 ${RUN}`);
    const res = await request('POST', `/organizer/events/${id}/publish`, { token: tokenA, emptyForm: true });
    expect([res.status, res.location]).toEqual([303, `/organizer/events/${id}`]);
    const first = await rowById(id);
    expect(first.status).toBe('published');
    expect(first.published_at).toBeInstanceOf(Date);
    const page = (await request('GET', `/organizer/events/${id}`, { token: tokenA })).body;
    expect(page).toContain('Status: Publicado');
    expect(page).not.toContain(`/organizer/events/${id}/publish`);
    expect(page).toContain(`action="/organizer/events/${id}/edit"`);
    const again = await request('POST', `/organizer/events/${id}/publish`, { token: tokenA });
    expect([again.status, again.location]).toEqual([303, `/organizer/events/${id}`]);
    expect((await rowById(id)).published_at?.getTime()).toBe(first.published_at?.getTime());
  });

  it('evento cancelado: edição e publicação dão 409 e a página não tem formulários', async () => {
    const id = await createAs(tokenA, `Cancelado F02 ${RUN}`);
    await db.query("UPDATE events SET status = 'cancelled', published_at = now(), cancelled_at = now() WHERE id = $1", [id]);
    const before = await rowById(id);
    for (const res of [
      await request('POST', `/organizer/events/${id}/edit`, { token: tokenA, form: form(`Mudou F02 ${RUN}`) }),
      await request('POST', `/organizer/events/${id}/publish`, { token: tokenA }),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body).toContain('Evento cancelado não pode ser alterado');
      expect(res.body).not.toContain(`/organizer/events/${id}/edit`);
      expect(res.body).not.toContain(`/organizer/events/${id}/publish`);
    }
    const page = await request('GET', `/organizer/events/${id}`, { token: tokenA });
    expect(page.status).toBe(200);
    expect(page.body).toContain('Status: Cancelado');
    expect(page.body).not.toContain(`/organizer/events/${id}/edit`);
    expect(page.body).not.toContain(`/organizer/events/${id}/publish`);
    expect(await rowById(id)).toEqual(before);
  });
});

describe('F02 gestão por dono (R13)', () => {
  it('B recebe 404 sem dado do evento de A, igual ao de id inexistente, e nada muda', async () => {
    const name = `Segredo F02 ${RUN}`;
    const id = await createAs(tokenA, name, { venue: 'Cofre F02', price: '321,00' });
    const before = await rowById(id);
    const missing = await request('GET', '/organizer/events/evt_000000000000', { token: tokenB });
    expect(missing.status).toBe(404);
    const responses = [
      await request('GET', `/organizer/events/${id}`, { token: tokenB }),
      await request('POST', `/organizer/events/${id}/edit`, { token: tokenB, form: form(`Hack F02 ${RUN}`, { capacity: '1', price: '1,00' }) }),
      await request('POST', `/organizer/events/${id}/edit`, { token: tokenB }),
      await request('POST', `/organizer/events/${id}/edit`, { token: tokenB, emptyForm: true }),
      await request('POST', `/organizer/events/${id}/publish`, { token: tokenB }),
      await request('GET', '/organizer/events/qualquer-id', { token: tokenB }),
      await request('POST', '/organizer/events/qualquer-id/edit', { token: tokenB }),
      await request('POST', '/organizer/events/qualquer-id/publish', { token: tokenB }),
    ];
    // Regressão: o corpo termina em \n, senão `cat a b | sort | uniq -u` cola a última linha de a na primeira de b.
    expect(missing.body.endsWith('\n')).toBe(true);
    const lines = `${missing.body}${responses[0]!.body}`.split('\n').filter(Boolean);
    expect(lines.filter((l) => lines.indexOf(l) === lines.lastIndexOf(l))).toEqual([]);
    for (const res of responses) {
      expect(res.status).toBe(404);
      expect(res.body).toContain('Página não encontrada');
      for (const leak of [name, 'Cofre F02', 'R$ 321,00', id, 'Status:', 'Lotação']) expect(res.body).not.toContain(leak);
      expect(res.body).toBe(missing.body);
    }
    expect(await rowById(id)).toEqual(before);
    expect((await request('GET', `/organizer/events/${id}`, { token: tokenA })).status).toBe(200);
  });

  it('visitante e participante não chegam à gestão', async () => {
    const id = await createAs(tokenA, `Guarda F02 ${RUN}`);
    const routes = [
      ['GET', `/organizer/events/${id}`],
      ['POST', `/organizer/events/${id}/edit`],
      ['POST', `/organizer/events/${id}/publish`],
    ] as const;
    for (const [method, path] of routes) {
      const visitor = await request(method, path);
      expect([visitor.status, visitor.location]).toEqual([302, '/login']);
      const participant = await request(method, path, { token: tokenP });
      expect(participant.status).toBe(403);
      expect(participant.body).toContain('Acesso restrito a organizadores');
    }
    expect((await rowById(id)).status).toBe('draft');
  });
});

describe('F02 vitrine (R02)', () => {
  const lineOf = (body: string, id: string) => body.split('\n').filter((l) => l.includes(`href="/events/${id}"`));

  it('rascunho fora; publicado dentro, sem cookie, com data, local, preço e vagas numa linha', async () => {
    const name = `Vitrine F02 ${RUN}`;
    const id = await createAs(tokenA, name);
    const before = await request('GET', '/');
    expect(before.status).toBe(200);
    expect(before.body).toContain('Eventos à venda');
    expect(lineOf(before.body, id)).toEqual([]);
    expect((await request('POST', `/organizer/events/${id}/publish`, { token: tokenA })).status).toBe(303);
    const after = await request('GET', '/');
    const lines = lineOf(after.body, id);
    expect(lines).toHaveLength(1);
    for (const s of [name, '10/03/2030 21:00', 'Porão F02', 'R$ 150,00', 'Vagas disponíveis: 50']) expect(lines[0]).toContain(s);
    expect(after.body).toContain('href="/login"');
  });

  it('edição de publicado reflete na vitrine; rascunho continua fora; com sessão a nav mostra o usuário', async () => {
    const draft = await createAs(tokenA, `Rascunho F02 ${RUN}`);
    const id = await createAs(tokenA, `Republica F02 ${RUN}`);
    await request('POST', `/organizer/events/${id}/publish`, { token: tokenA });
    const edit = await request('POST', `/organizer/events/${id}/edit`, { token: tokenA, form: form(`Republica F02 ${RUN}`, { capacity: '60', price: '99,90' }) });
    expect(edit.status).toBe(303);
    const page = await request('GET', '/', { token: tokenP });
    expect(lineOf(page.body, draft)).toEqual([]);
    const [line] = lineOf(page.body, id);
    expect(line).toContain('R$ 99,90');
    expect(line).toContain('Vagas disponíveis: 60');
    expect(line).not.toContain('R$ 150,00');
    expect(page.body).toContain('Participante Demo');
  });

  it('evento cancelado sai da vitrine', async () => {
    const id = await createAs(tokenA, `Fora F02 ${RUN}`);
    await request('POST', `/organizer/events/${id}/publish`, { token: tokenA });
    expect(lineOf((await request('GET', '/')).body, id)).toHaveLength(1);
    await db.query("UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [id]);
    expect(lineOf((await request('GET', '/')).body, id)).toEqual([]);
  });

  it('B não altera evento de A e ele continua fora da vitrine', async () => {
    const id = await createAs(tokenA, `Alheio F02 ${RUN}`);
    expect((await request('POST', `/organizer/events/${id}/publish`, { token: tokenB })).status).toBe(404);
    expect((await rowById(id)).status).toBe('draft');
    expect(lineOf((await request('GET', '/')).body, id)).toEqual([]);
  });
});
