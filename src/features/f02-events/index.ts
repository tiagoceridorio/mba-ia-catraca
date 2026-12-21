import type { FeatureModule } from '../types.js';
import { registerRoutes } from './routes.js';

// F02 Eventos e gestão: ver docs/features/F02-eventos/. Só a feature F02 edita esta pasta.
export const feature: FeatureModule = { id: 'F02', register: registerRoutes };
