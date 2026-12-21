import type { Db } from '../../db/pool.js';
import type { Role } from './access.js';
import { hashPassword } from './password.js';

export interface SeedAccount {
  name: string;
  email: string;
  password: string;
  role: Role;
}

/** Contas de demonstração exigidas pelo brief (documentadas no README, seção Credenciais). Não são segredos. */
export const SEED_ACCOUNTS = {
  organizerA: { name: 'Organizador A', email: 'org.a@example.com', password: 'catraca-org-a', role: 'organizer' },
  organizerB: { name: 'Organizador B', email: 'org.b@example.com', password: 'catraca-org-b', role: 'organizer' },
  participant: { name: 'Participante Demo', email: 'participante@example.com', password: 'catraca-participante', role: 'participant' },
} as const satisfies Record<string, SeedAccount>;

/** Idempotente: quem já existe fica como está (nem a senha é sobrescrita). */
export async function seedAccounts(db: Db): Promise<void> {
  for (const account of Object.values(SEED_ACCOUNTS)) {
    const exists = await db.query('SELECT 1 FROM users WHERE email = $1', [account.email]);
    if (exists.rowCount) continue;
    await db.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING',
      [account.name, account.email, await hashPassword(account.password), account.role],
    );
  }
}
