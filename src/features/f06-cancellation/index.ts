import type { FeatureModule } from '../types.js';
import { registerRoutes } from './routes.js';
import { cancelSection } from './section.js';

// F06 Cancelamento: ver docs/features/F06-cancelamento/. Só a feature F06 edita esta pasta.
export const feature: FeatureModule = { id: 'F06', register: registerRoutes, managementSections: [cancelSection] };

// API pública da F06 (spec §2), usada pela F07.
export type { CancelResult } from './model.js';
export { CANCEL_NOT_PUBLISHED_MESSAGE, CANCEL_SECTION_ID, canCancel, cancelPath, ticketStatusOnCancel } from './model.js';
export { cancelEvent } from './cancel.js';
export { countRefunded } from './repo.js';
