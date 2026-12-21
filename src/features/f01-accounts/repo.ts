// SQL explícito das contas e sessões.
import { pool } from '../../db/pool.js';
import type { Role, SessionUser } from './access.js';

export interface UserWithHash extends SessionUser {
  passwordHash: string;
}

export async function findUserByEmail(email: string): Promise<UserWithHash | null> {
  const { rows } = await pool.query<{ id: string; name: string; email: string; role: Role; password_hash: string }>(
    'SELECT id, name, email, role, password_hash FROM users WHERE email = $1',
    [email],
  );
  const row = rows[0];
  return row ? { id: row.id, name: row.name, email: row.email, role: row.role, passwordHash: row.password_hash } : null;
}

/** Sempre participante (D11). Lança o erro 23505 do pg se o e-mail já existe. */
export async function insertParticipant(name: string, email: string, passwordHash: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'participant') RETURNING id",
    [name, email, passwordHash],
  );
  return rows[0]!.id;
}

export async function insertSession(tokenHash: string, userId: string, maxAgeSeconds: number): Promise<void> {
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))",
    [tokenHash, userId, maxAgeSeconds],
  );
}

export async function deleteSession(tokenHash: string): Promise<void> {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

export async function findSessionUser(tokenHash: string): Promise<SessionUser | null> {
  const { rows } = await pool.query<SessionUser>(
    `SELECT u.id, u.name, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash],
  );
  return rows[0] ?? null;
}

export async function deleteExpiredSessions(): Promise<void> {
  await pool.query('DELETE FROM sessions WHERE expires_at < now()');
}
