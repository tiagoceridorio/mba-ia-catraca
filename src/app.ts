import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance } from 'fastify';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { features } from './features/index.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: 'info' } });
  await app.register(cookie, { secret: config.sessionSecret });
  await app.register(formbody);
  app.get('/health', async () => {
    await pool.query('SELECT 1');
    return { ok: true };
  });
  for (const feature of features) {
    if (feature.register) await app.register(async (scope) => feature.register?.(scope));
  }
  return app;
}
