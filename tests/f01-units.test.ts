// F01: módulos puros (não importam config nem pool).
import { describe, expect, it } from 'vitest';
import { decideAccess, type SessionUser } from '../src/features/f01-accounts/access.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../src/features/f01-accounts/password.js';
import { isValidEmail, normalizeEmail, validateLogin, validateSignup } from '../src/features/f01-accounts/validation.js';

describe('F01 password', () => {
  it('gera scrypt$ com sal diferente a cada chamada e verifica', async () => {
    const a = await hashPassword('segredo123');
    const b = await hashPassword('segredo123');
    expect(a.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(a).not.toBe(b);
    expect(a).not.toContain('segredo123');
    expect(await verifyPassword('segredo123', a)).toBe(true);
    expect(await verifyPassword('segredo124', a)).toBe(false);
  });

  it('recusa hash malformado e o DUMMY_HASH não aceita senha nenhuma', async () => {
    expect(await verifyPassword('x', 'nada')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$1$2$3$$')).toBe(false);
    expect(await verifyPassword('x', 'bcrypt$16384$8$1$YQ==$YQ==')).toBe(false);
    expect(await verifyPassword('', DUMMY_HASH)).toBe(false);
    expect(await verifyPassword('catraca-participante', DUMMY_HASH)).toBe(false);
  });
});

describe('F01 e-mail', () => {
  it('normaliza com trim e minúsculas', () => {
    expect(normalizeEmail(' Ana@Example.COM ')).toBe('ana@example.com');
  });

  it('isValidEmail recusa sem @, sem domínio, com espaço e longo demais', () => {
    expect(isValidEmail('ana@example.com')).toBe(true);
    expect(isValidEmail('anaexample.com')).toBe(false);
    expect(isValidEmail('ana@example')).toBe(false);
    expect(isValidEmail('ana@')).toBe(false);
    expect(isValidEmail('an a@example.com')).toBe(false);
    expect(isValidEmail(`${'a'.repeat(250)}@example.com`)).toBe(false);
  });
});

describe('F01 validação de formulários', () => {
  it('cadastro: cada campo faltando gera a mensagem exata', () => {
    const r = validateSignup({ name: '', email: '', password: '' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual({
      name: 'Informe o nome',
      email: 'Informe um e-mail válido',
      password: 'A senha precisa ter pelo menos 8 caracteres',
    });
    const blank = validateSignup({ name: '   ', email: 'a@b.co', password: '12345678' });
    expect(blank.ok ? {} : blank.errors).toEqual({ name: 'Informe o nome' });
    const long = validateSignup({ name: 'x'.repeat(101), email: 'a@b.co', password: '12345678' });
    expect(long.ok ? {} : long.errors).toEqual({ name: 'Informe o nome' });
    expect(validateSignup(undefined).ok).toBe(false);
  });

  it('cadastro: senha de 7 recusada, de 8 aceita; e-mail normalizado', () => {
    const seven = validateSignup({ name: 'Ana', email: 'a@b.co', password: '1234567' });
    expect(seven.ok ? {} : seven.errors).toEqual({ password: 'A senha precisa ter pelo menos 8 caracteres' });
    const eight = validateSignup({ name: ' Ana ', email: ' A@B.CO ', password: '12345678' });
    expect(eight).toEqual({ ok: true, value: { name: 'Ana', email: 'a@b.co', password: '12345678' } });
  });

  it('login: campos faltando', () => {
    const r = validateLogin({ email: '', password: '' });
    expect(r.ok ? {} : r.errors).toEqual({ email: 'Informe o e-mail', password: 'Informe a senha' });
    expect(validateLogin({ email: ' X@Y.com', password: 'p' })).toEqual({ ok: true, value: { email: 'x@y.com', password: 'p' } });
  });
});

describe('F01 decideAccess', () => {
  const participant: SessionUser = { id: '1', name: 'P', email: 'p@x.com', role: 'participant' };
  const organizer: SessionUser = { id: '2', name: 'O', email: 'o@x.com', role: 'organizer' };

  it('visitante vai para o login em qualquer exigência', () => {
    for (const req of ['user', 'organizer', 'participant'] as const) {
      expect(decideAccess(null, req)).toEqual({ kind: 'login' });
    }
  });

  it('papel errado é proibido com a mensagem exata; papel certo passa', () => {
    expect(decideAccess(participant, 'organizer')).toEqual({ kind: 'forbidden', message: 'Acesso restrito a organizadores' });
    expect(decideAccess(organizer, 'participant')).toEqual({ kind: 'forbidden', message: 'Acesso restrito a participantes' });
    expect(decideAccess(participant, 'participant')).toEqual({ kind: 'ok' });
    expect(decideAccess(organizer, 'organizer')).toEqual({ kind: 'ok' });
    expect(decideAccess(participant, 'user')).toEqual({ kind: 'ok' });
    expect(decideAccess(organizer, 'user')).toEqual({ kind: 'ok' });
  });
});
