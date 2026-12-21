import type { FeatureModule } from '../types.js';
import { registerRoutes } from './routes.js';
import { seedAccounts } from './seed.js';

// F01 Contas e acesso: ver docs/features/F01-contas/. Só a feature F01 edita esta pasta.
export const feature: FeatureModule = {
  id: 'F01',
  register: registerRoutes,
  seed: seedAccounts,
};

export type { Role, SessionUser } from './access.js';
export { SEED_ACCOUNTS } from './seed.js';
export {
  SESSION_COOKIE,
  getSessionUser,
  requireOrganizer,
  requireParticipant,
  requireUser,
  sessionUser,
} from './session.js';
export { isValidEmail, normalizeEmail } from './validation.js';
