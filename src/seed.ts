import type { Db } from './db/pool.js';
import { features } from './features/index.js';

/** Roda a seed de cada feature; cada uma é idempotente. */
export async function seed(db: Db): Promise<void> {
  for (const feature of features) await feature.seed?.(db);
}
