// Validação dos formulários de cadastro e login, pura: sem banco, sem config.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX = 254;
const NAME_MAX = 100;
export const PASSWORD_MIN = 8;

export const MESSAGES = {
  name: 'Informe o nome',
  signupEmail: 'Informe um e-mail válido',
  signupPassword: 'A senha precisa ter pelo menos 8 caracteres',
  loginEmail: 'Informe o e-mail',
  loginPassword: 'Informe a senha',
  duplicateEmail: 'E-mail já cadastrado',
  invalidCredentials: 'E-mail ou senha inválidos',
} as const;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= EMAIL_MAX && EMAIL_RE.test(email);
}

export type Validation<T, F extends string> =
  | { ok: true; value: T }
  | { ok: false; errors: Partial<Record<F, string>> };

export interface SignupInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

function field(body: unknown, key: string): string {
  if (!body || typeof body !== 'object') return '';
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

export function validateSignup(body: unknown): Validation<SignupInput, keyof SignupInput> {
  const name = field(body, 'name').trim();
  const email = normalizeEmail(field(body, 'email'));
  const password = field(body, 'password');
  const errors: Partial<Record<keyof SignupInput, string>> = {};
  if (name.length === 0 || name.length > NAME_MAX) errors.name = MESSAGES.name;
  if (!isValidEmail(email)) errors.email = MESSAGES.signupEmail;
  if (password.length < PASSWORD_MIN) errors.password = MESSAGES.signupPassword;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, email, password } };
}

export function validateLogin(body: unknown): Validation<LoginInput, keyof LoginInput> {
  const email = normalizeEmail(field(body, 'email'));
  const password = field(body, 'password');
  const errors: Partial<Record<keyof LoginInput, string>> = {};
  if (email.length === 0) errors.email = MESSAGES.loginEmail;
  if (password.length === 0) errors.password = MESSAGES.loginPassword;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { email, password } };
}
