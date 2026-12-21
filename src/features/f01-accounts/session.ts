// Sessão por cookie (token opaco, SHA-256 no banco) e guardas de rota.
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { decideAccess, type AccessRequirement, type SessionUser } from './access.js';
import { deleteSession, findSessionUser, insertSession } from './repo.js';
import { forbiddenPage } from './views.js';

export const SESSION_COOKIE = 'catraca_session';
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const lookups = new WeakMap<FastifyRequest, Promise<SessionUser | null>>();
const guarded = new WeakMap<FastifyRequest, SessionUser>();

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function cookieToken(request: FastifyRequest): string | null {
  const token = request.cookies?.[SESSION_COOKIE];
  return token && TOKEN_RE.test(token) ? token : null;
}

export async function startSession(reply: FastifyReply, userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  await insertSession(hashToken(token), userId, SESSION_MAX_AGE_SECONDS);
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function endSession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const token = cookieToken(request);
  if (token) await deleteSession(hashToken(token));
  reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax' });
}

/** Usuário da sessão corrente (ou null). Uma consulta ao banco por requisição. */
export function getSessionUser(request: FastifyRequest): Promise<SessionUser | null> {
  let lookup = lookups.get(request);
  if (!lookup) {
    const token = cookieToken(request);
    lookup = token ? findSessionUser(hashToken(token)) : Promise.resolve(null);
    lookups.set(request, lookup);
  }
  return lookup;
}

function guard(required: AccessRequirement) {
  return async function sessionGuard(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> {
    const user = await getSessionUser(request);
    const decision = decideAccess(user, required);
    if (decision.kind === 'login') return reply.redirect('/login', 302);
    if (decision.kind === 'forbidden') {
      return reply.code(403).type('text/html; charset=utf-8').send(forbiddenPage(decision.message, user));
    }
    guarded.set(request, user!);
    return undefined;
  };
}

/** Hook onRequest: visitante → 302 /login. */
export const requireUser = guard('user');
/** Hook onRequest: visitante → 302 /login; participante → 403 «Acesso restrito a organizadores». */
export const requireOrganizer = guard('organizer');
/** Hook onRequest: visitante → 302 /login; organizador → 403 «Acesso restrito a participantes». */
export const requireParticipant = guard('participant');

/** Usuário já conferido por uma guarda nesta requisição. Lança erro se nenhuma guarda rodou. */
export function sessionUser(request: FastifyRequest): SessionUser {
  const user = guarded.get(request);
  if (!user) throw new Error('sessionUser() chamado sem guarda: use onRequest: requireUser/requireOrganizer/requireParticipant na rota');
  return user;
}
