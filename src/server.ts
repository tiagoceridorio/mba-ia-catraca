import { buildApp } from './app.js';
import { config } from './config.js';
import { migrate } from './db/migrate.js';
import { pool } from './db/pool.js';
import { seed } from './seed.js';

const applied = await migrate();
await seed(pool);
const app = await buildApp();
app.log.info({ applied }, 'migrações aplicadas e seed carregada');
await app.listen({ host: '0.0.0.0', port: config.port });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().then(() => pool.end()).finally(() => process.exit(0));
  });
}
