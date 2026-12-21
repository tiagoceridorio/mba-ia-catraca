import type { FeatureModule } from '../types.js';
import { registerRoutes } from './routes.js';
import { checkInSection } from './section.js';

// F05 Check-in: ver docs/features/F05-checkin/. Só a feature F05 edita esta pasta.
export const feature: FeatureModule = { id: 'F05', register: registerRoutes, managementSections: [checkInSection] };

// API pública da F05 (spec §2), usada por F04, F06 e F07.
export type { CheckInOutcome } from './model.js';
export { CHECKIN_MESSAGES, CHECKIN_SECTION_ID, checkInPath, classifyCheckIn, isCheckedIn } from './model.js';
export { checkIn, type CheckInResult } from './checkin.js';
export { countCheckIns } from './repo.js';
