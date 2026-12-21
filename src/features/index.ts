import { feature as f01 } from './f01-accounts/index.js';
import { feature as f02 } from './f02-events/index.js';
import { feature as f03 } from './f03-purchase/index.js';
import { feature as f04 } from './f04-partner-api/index.js';
import { feature as f05 } from './f05-checkin/index.js';
import { feature as f06 } from './f06-cancellation/index.js';
import { feature as f07 } from './f07-dashboard/index.js';
import type { FeatureModule, ManagementSection } from './types.js';

// Registro fixo, criado pela fundação com todas as features: nenhuma feature precisa editar este arquivo.
export const features: readonly FeatureModule[] = [f01, f02, f03, f04, f05, f06, f07];

export function managementSections(): ManagementSection[] {
  return features.flatMap((f) => f.managementSections ?? []).sort((a, b) => a.order - b.order);
}
