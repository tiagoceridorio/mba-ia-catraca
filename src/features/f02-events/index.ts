import type { FeatureModule } from '../types.js';
import { registerRoutes } from './routes.js';

// F02 Eventos e gestão: ver docs/features/F02-eventos/. Só a feature F02 edita esta pasta.
export const feature: FeatureModule = { id: 'F02', register: registerRoutes };

// API pública da F02 (spec §2), usada por F03–F07.
export type { EventInput, EventRecord, EventStatus } from './model.js';
export { EVENT_CANCELLED_MESSAGE, availableSeats, isOnSale } from './model.js';
export { formatCents, formatStartsAt, statusLabel, toApiStartsAt } from './format.js';
export { getEvent, listOnSaleEvents, loadOwnedEvent, lockEvent, lockOwnedEvent } from './repo.js';
export { countOccupiedSeats, registerOccupiedSeatsCounter, type OccupiedSeatsCounter } from './seats.js';
export { managementPath, renderManagementPage, type ManagementPageOptions } from './management.js';
