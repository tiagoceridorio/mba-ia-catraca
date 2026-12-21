// F01: integração HTTP contra APP_URL e banco via DATABASE_URL (projeto efêmero dos gates).
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

const APP_URL = process.env.APP_URL ?? 'http://localhost:8080';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca', max: 4 });
const RUN = `${Date.now()}${randomBytes(3).toString('hex')}`;
const COOKIE = 'catraca_session';

afterAll(async () => {
  await db.end();
});

interface Res {
  status: number;
  location: string | null;
  setCookies: string[];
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
  return { status: res.status, location: res.headers.get('location'), setCookies: res.headers.getSetCookie(), body: await res.text() };
}

function tokenOf(res: Res): string {
  const line = res.setCookies.find((c) => c.startsWith(`${COOKIE}=`));
  if (!line) throw new Error(`sem cookie ${COOKIE}: ${JSON.stringify(res.setCookies)}`);
  return line.slice(COOKIE.length + 1).split(';')[0]!;
}

async function login(email: string, password: string): Promise<{ res: Res; token: string }> {
  const res = await request('POST', '/login', { form: { email, password } });
  return { res, token: res.status === 303 ? tokenOf(res) : '' };
}

const SEED = {
  a: { name: 'Organizador A', email: 'org.a@example.com', password: 'catraca-org-a' },
  b: { name: 'Organizador B', email: 'org.b@example.com', password: 'catraca-org-b' },
  p: { name: 'Participante Demo', email: 'participante@example.com', password: 'catraca-participante' },
};

describe('F01 seed', () => {
  it('as três contas existem uma vez cada, com o papel certo e hash scrypt', async () => {
    const { rows } = await db.query<{ email: string; role: string; n: number; scrypt: boolean }>(
      `SELECT email, role, count(*)::int AS n, bool_and(password_hash LIKE 'scrypt$%') AS scrypt FROM users
        WHERE email IN ('org.a@example.com','org.b@example.com','participante@example.com')
        GROUP BY email, role ORDER BY email`,
    );
    expect(rows).toEqual([
      { email: 'org.a@example.com', role: 'organizer', n: 1, scrypt: true },
      { email: 'org.b@example.com', role: 'organizer', n: 1, scrypt: true },
      { email: 'participante@example.com', role: 'participant', n: 1, scrypt: true },
    ]);
  });
});

describe('F01 cadastro', () => {
  const countByEmail = async (email: string) =>
    (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM users WHERE lower(email) = lower($1)', [email])).rows[0]!.n;

  it('GET /signup traz o formulário', async () => {
    const res = await request('GET', '/signup');
    expect(res.status).toBe(200);
    for (const s of ['name="name"', 'name="email"', 'name="password"', 'type="password"', 'href="/login"']) expect(res.body).toContain(s);
  });

  it('cadastro válido cria participante (role do corpo ignorado), abre sessão e /me mostra o perfil', async () => {
    const email = `ana.${RUN}@example.com`;
    const res = await request('POST', '/signup', { form: { name: 'Ana Teste', email: ` Ana.${RUN}@Example.com `, password: 'segredo123', role: 'organizer' } });
    expect(res.status).toBe(303);
    expect(res.location).toBe('/');
    const cookie = res.setCookies.find((c) => c.startsWith(`${COOKIE}=`))!;
    expect(cookie).toMatch(/HttpOnly/);
    const me = await request('GET', '/me', { token: tokenOf(res) });
    expect(me.status).toBe(200);
    expect(me.body).toContain('Ana Teste');
    expect(me.body).toContain(email);
    expect(me.body).toContain('<p>Perfil: Participante</p>');
    const { rows } = await db.query<{ role: string; password_hash: string; sessions: number }>(
      'SELECT role, password_hash, (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id) AS sessions FROM users u WHERE email = $1',
      [email],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.role).toBe('participant');
    expect(rows[0]!.password_hash.startsWith('scrypt$')).toBe(true);
    expect(rows[0]!.password_hash).not.toContain('segredo123');
    expect(rows[0]!.sessions).toBe(1);
  });

  it('campos faltando ou inválidos: 422 com mensagens, valores de volta, sem cookie e sem linha', async () => {
    const empty = await request('POST', '/signup', { form: { name: '', email: '', password: '' } });
    expect(empty.status).toBe(422);
    for (const m of ['Informe o nome', 'Informe um e-mail válido', 'A senha precisa ter pelo menos 8 caracteres']) expect(empty.body).toContain(m);
    expect(empty.setCookies).toEqual([]);

    const email = `caio.${RUN}@example`;
    const bad = await request('POST', '/signup', { form: { name: 'Caio <b>', email, password: '1234567' } });
    expect(bad.status).toBe(422);
    expect(bad.body).toContain('Informe um e-mail válido');
    expect(bad.body).toContain('A senha precisa ter pelo menos 8 caracteres');
    expect(bad.body).not.toContain('Informe o nome');
    expect(bad.body).toContain('value="Caio &lt;b&gt;"');
    expect(bad.body).not.toContain('1234567');
    expect(bad.setCookies).toEqual([]);
    expect(await countByEmail(email)).toBe(0);
  });

  it('e-mail repetido em outra caixa: 409 «E-mail já cadastrado», conta original intacta', async () => {
    const first = await request('POST', '/signup', { form: { name: 'Bia', email: `Bia.${RUN}@Example.com`, password: 'segredo123' } });
    expect(first.status).toBe(303);
    const second = await request('POST', '/signup', { form: { name: 'Bia Outra', email: `BIA.${RUN}@EXAMPLE.COM`, password: 'outrasenha' } });
    expect(second.status).toBe(409);
    expect(second.body).toContain('E-mail já cadastrado');
    expect(second.setCookies).toEqual([]);
    const { rows } = await db.query('SELECT email, name FROM users WHERE lower(email) = $1', [`bia.${RUN}@example.com`]);
    expect(rows).toEqual([{ email: `bia.${RUN}@example.com`, name: 'Bia' }]);
  });

  it('cadastros simultâneos com o mesmo e-mail: um 303, o resto 409, uma conta só', async () => {
    const email = `rajada.${RUN}@example.com`;
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => request('POST', '/signup', { form: { name: `Rajada ${n}`, email, password: 'segredo123' } })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([303, 409, 409, 409, 409]);
    expect(await countByEmail(email)).toBe(1);
  });

  it('recém-cadastrado entra de novo com o e-mail em outra caixa', async () => {
    await request('POST', '/signup', { form: { name: 'Edu Teste', email: `edu.${RUN}@example.com`, password: 'segredo123' } });
    const { res, token } = await login(`EDU.${RUN}@example.com`, 'segredo123');
    expect(res.status).toBe(303);
    expect(res.location).toBe('/');
    expect((await request('GET', '/me', { token })).body).toContain('Edu Teste');
  });
});

describe('F01 guarda da área do organizador (R13)', () => {
  const paths: Array<['GET' | 'POST', string]> = [
    ['GET', '/organizer'],
    ['GET', '/organizer/events'],
    ['GET', '/organizer/events/qualquer-id'],
    ['POST', '/organizer/events'],
    ['POST', '/organizer'],
  ];

  it('visitante vai para /login, inclusive em POST incompleto', async () => {
    for (const [method, path] of paths) {
      const res = await request(method, path, method === 'POST' ? { form: { name: 'X' } } : {});
      expect([method, path, res.status, res.location]).toEqual([method, path, 302, '/login']);
    }
  });

  it('participante recebe 403 «Acesso restrito a organizadores»', async () => {
    const { token } = await login(SEED.p.email, SEED.p.password);
    for (const [method, path] of paths) {
      const res = await request(method, path, { token, ...(method === 'POST' ? { form: { name: 'X' } } : {}) });
      expect([method, path, res.status]).toEqual([method, path, 403]);
      expect(res.body).toContain('Acesso restrito a organizadores');
    }
  });

  it('organizador passa pela guarda e recebe 404 onde não há rota', async () => {
    const { token } = await login(SEED.a.email, SEED.a.password);
    const res = await request('GET', '/organizer/nao-existe', { token });
    expect(res.status).toBe(404);
    expect(res.body).toContain('Página não encontrada');
    expect(res.body).not.toContain('Acesso restrito');
    const post = await request('POST', '/organizer/nao-existe/x', { token, form: { a: '1' } });
    expect(post.status).toBe(404);
  });
});

describe('F01 login e logout', () => {
  it('participante da seed entra e cai na vitrine; /me mostra o perfil', async () => {
    const { res, token } = await login(SEED.p.email, SEED.p.password);
    expect(res.status).toBe(303);
    expect(res.location).toBe('/');
    const cookie = res.setCookies.find((c) => c.startsWith(`${COOKIE}=`))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const me = await request('GET', '/me', { token });
    expect(me.status).toBe(200);
    expect(me.body).toContain('Participante Demo');
    expect(me.body).toContain(SEED.p.email);
    expect(me.body).toContain('<p>Perfil: Participante</p>');
  });

  it('organizadores A e B entram e caem em /organizer/events', async () => {
    for (const account of [SEED.a, SEED.b]) {
      const { res, token } = await login(account.email.toUpperCase(), account.password);
      expect(res.status).toBe(303);
      expect(res.location).toBe('/organizer/events');
      const me = await request('GET', '/me', { token });
      expect(me.body).toContain(account.name);
      expect(me.body).toContain('<p>Perfil: Organizador</p>');
    }
  });

  it('senha errada e e-mail inexistente: 401, mesma mensagem, sem cookie', async () => {
    const wrong = await request('POST', '/login', { form: { email: SEED.p.email, password: 'senha-errada' } });
    const missing = await request('POST', '/login', { form: { email: `ninguem.${RUN}@example.com`, password: SEED.p.password } });
    for (const res of [wrong, missing]) {
      expect(res.status).toBe(401);
      expect(res.body).toContain('E-mail ou senha inválidos');
      expect(res.body).not.toMatch(/senha incorreta|não cadastrado|não encontrado|inexistente/i);
      expect(res.setCookies).toEqual([]);
    }
  });

  it('campos faltando: 422 com as mensagens por campo', async () => {
    const res = await request('POST', '/login', { form: { email: '', password: '' } });
    expect(res.status).toBe(422);
    expect(res.body).toContain('Informe o e-mail');
    expect(res.body).toContain('Informe a senha');
    expect(res.setCookies).toEqual([]);
    const noBody = await request('POST', '/login');
    expect(noBody.status).toBe(422);
  });

  it('logout apaga a sessão no banco e o token antigo deixa de valer', async () => {
    const { token } = await login(SEED.p.email, SEED.p.password);
    expect((await request('GET', '/me', { token })).status).toBe(200);
    const hash = (await db.query<{ h: string }>("SELECT encode(sha256(convert_to($1, 'UTF8')), 'hex') AS h", [token])).rows[0]!.h;
    expect((await db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [hash])).rowCount).toBe(1);

    const out = await request('POST', '/logout', { token });
    expect(out.status).toBe(303);
    expect(out.location).toBe('/');
    expect(out.setCookies.some((c) => c.startsWith(`${COOKIE}=;`))).toBe(true);

    const again = await request('GET', '/me', { token });
    expect(again.status).toBe(302);
    expect(again.location).toBe('/login');
    expect((await db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [hash])).rowCount).toBe(0);
  });

  it('logout sem cookie e /me sem sessão ou com token inventado', async () => {
    const out = await request('POST', '/logout');
    expect(out.status).toBe(303);
    expect(out.location).toBe('/');
    const me = await request('GET', '/me');
    expect(me.status).toBe(302);
    expect(me.location).toBe('/login');
    const fake = await request('GET', '/me', { token: randomBytes(32).toString('base64url') });
    expect(fake.status).toBe(302);
  });
});
