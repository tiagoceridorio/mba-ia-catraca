import type { FeatureModule } from '../types.js';
import { registerRoutes } from './routes.js';

// F04 API de parceiros: ver docs/features/F04-api-parceiros/. Só a feature F04 edita esta pasta.
export const feature: FeatureModule = { id: 'F04', register: registerRoutes };

// API pública da F04 (spec §2).
export { PARTNER_ERRORS, type PartnerErrorCode } from './errors.js';
export type { PartnerEvent, PartnerPurchase, PartnerTicket } from './serialize.js';
