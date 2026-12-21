// Decisão das guardas de rota (R13), pura: sem banco, sem config.
export type Role = 'participant' | 'organizer';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export type AccessRequirement = 'user' | Role;

export type AccessDecision = { kind: 'ok' } | { kind: 'login' } | { kind: 'forbidden'; message: string };

export const FORBIDDEN_MESSAGES: Record<Role, string> = {
  organizer: 'Acesso restrito a organizadores',
  participant: 'Acesso restrito a participantes',
};

export function decideAccess(user: SessionUser | null, required: AccessRequirement): AccessDecision {
  if (!user) return { kind: 'login' };
  if (required === 'user' || user.role === required) return { kind: 'ok' };
  return { kind: 'forbidden', message: FORBIDDEN_MESSAGES[required] };
}
