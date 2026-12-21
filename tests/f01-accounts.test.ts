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
