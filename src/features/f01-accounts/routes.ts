import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { DUMMY_HASH, hashPassword, verifyPassword } from './password.js';
import { deleteExpiredSessions, findUserByEmail, insertParticipant } from './repo.js';
import { endSession, requireOrganizer, requireUser, sessionUser, startSession } from './session.js';
import { MESSAGES, validateLogin, validateSignup } from './validation.js';
import { loginPage, mePage, notFoundPage, signupPage } from './views.js';

const HTML = 'text/html; charset=utf-8';

function html(reply: FastifyReply, status: number, body: string): FastifyReply {
  return reply.code(status).type(HTML).send(body);
}

function field(body: unknown, key: string): string {
  const value = body && typeof body === 'object' ? (body as Record<string, unknown>)[key] : undefined;
  return typeof value === 'string' ? value : '';
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';
}

export function registerRoutes(app: FastifyInstance): void {
  app.get('/signup', async (_request, reply) => html(reply, 200, signupPage()));

  app.post('/signup', async (request, reply) => {
    // O campo role do corpo é ignorado: o cadastro sempre cria participante (D11).
    const values = { name: field(request.body, 'name'), email: field(request.body, 'email') };
    const result = validateSignup(request.body);
    if (!result.ok) return html(reply, 422, signupPage({ values, errors: result.errors }));
    const { name, email, password } = result.value;
    const duplicate = () => html(reply, 409, signupPage({ values, errors: { email: MESSAGES.duplicateEmail } }));
    if (await findUserByEmail(email)) return duplicate();
    let userId: string;
    try {
      userId = await insertParticipant(name, email, await hashPassword(password));
    } catch (error) {
      // Cadastro simultâneo com o mesmo e-mail: a restrição UNIQUE decide quem fica.
      if (isUniqueViolation(error)) return duplicate();
      throw error;
    }
    await startSession(reply, userId);
    return reply.redirect('/', 303);
  });

  app.get('/login', async (_request, reply) => html(reply, 200, loginPage()));

  app.post('/login', async (request, reply) => {
    const result = validateLogin(request.body);
    if (!result.ok) {
      return html(reply, 422, loginPage({ values: { email: field(request.body, 'email') }, errors: result.errors }));
    }
    const { email, password } = result.value;
    const user = await findUserByEmail(email);
    // E-mail inexistente também paga o scrypt, para o tempo não revelar se a conta existe.
    const valid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !valid) {
      return html(reply, 401, loginPage({ values: { email: field(request.body, 'email') }, message: MESSAGES.invalidCredentials }));
    }
    await deleteExpiredSessions();
    await startSession(reply, user.id);
    return reply.redirect(user.role === 'organizer' ? '/organizer/events' : '/', 303);
  });

  app.post('/logout', async (request, reply) => {
    await endSession(request, reply);
    return reply.redirect('/', 303);
  });

  app.get('/me', { onRequest: requireUser }, async (request, reply) => html(reply, 200, mePage(sessionUser(request))));

  // Rede de segurança da área do organizador (D5): endereço sem rota própria continua protegido.
  // Rotas estáticas e paramétricas de F02/F05/F06/F07 vencem a curinga no roteador.
  const organizerFallback = async (request: FastifyRequest, reply: FastifyReply) =>
    html(reply, 404, notFoundPage(sessionUser(request)));
  for (const url of ['/organizer', '/organizer/*']) {
    app.route({ method: ['GET', 'POST'], url, onRequest: requireOrganizer, handler: organizerFallback });
  }
}
