// HTML das páginas da F01, sempre dentro do layout da fundação.
import { esc, layout } from '../../http/html.js';
import type { SessionUser } from './access.js';

type FieldErrors = Partial<Record<string, string>>;

const ROLE_LABEL: Record<SessionUser['role'], string> = { participant: 'Participante', organizer: 'Organizador' };

function fieldError(errors: FieldErrors, key: string): string {
  const message = errors[key];
  return message ? ` <strong class="erro" role="alert">${esc(message)}</strong>` : '';
}

function formError(message?: string): string {
  return message ? `<p class="erro" role="alert"><strong>${esc(message)}</strong></p>` : '';
}

export interface SignupFormState {
  values?: { name?: string; email?: string };
  errors?: FieldErrors;
  message?: string;
}

export function signupPage(state: SignupFormState = {}): string {
  const values = state.values ?? {};
  const errors = state.errors ?? {};
  return layout(
    'Criar conta',
    `${formError(state.message)}
<form method="post" action="/signup">
  <p><label>Nome <input type="text" name="name" value="${esc(values.name)}" maxlength="100" required></label>${fieldError(errors, 'name')}</p>
  <p><label>E-mail <input type="email" name="email" value="${esc(values.email)}" required></label>${fieldError(errors, 'email')}</p>
  <p><label>Senha <input type="password" name="password" minlength="8" required></label>${fieldError(errors, 'password')}</p>
  <p><button type="submit">Criar conta</button></p>
</form>
<p>Já tem conta? <a href="/login">Entrar</a></p>`,
  );
}

export interface LoginFormState {
  values?: { email?: string };
  errors?: FieldErrors;
  message?: string;
}

export function loginPage(state: LoginFormState = {}): string {
  const values = state.values ?? {};
  const errors = state.errors ?? {};
  return layout(
    'Entrar',
    `${formError(state.message)}
<form method="post" action="/login">
  <p><label>E-mail <input type="email" name="email" value="${esc(values.email)}" required></label>${fieldError(errors, 'email')}</p>
  <p><label>Senha <input type="password" name="password" required></label>${fieldError(errors, 'password')}</p>
  <p><button type="submit">Entrar</button></p>
</form>
<p>Ainda não tem conta? <a href="/signup">Criar conta</a></p>`,
  );
}

export function mePage(user: SessionUser): string {
  return layout(
    'Minha conta',
    `<p>Nome: ${esc(user.name)}</p>
<p>E-mail: ${esc(user.email)}</p>
<p>Perfil: ${ROLE_LABEL[user.role]}</p>`,
    user,
  );
}

export function forbiddenPage(message: string, user: SessionUser | null): string {
  return layout('Acesso negado', `<p>${esc(message)}</p><p><a href="/">Voltar à vitrine</a></p>`, user);
}

export function notFoundPage(user: SessionUser | null): string {
  return layout('Página não encontrada', '<p><a href="/">Voltar à vitrine</a></p>', user);
}
