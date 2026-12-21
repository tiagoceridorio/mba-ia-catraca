import { config } from './config.js';
import { pool } from './db/pool.js';
import { features } from './features/index.js';

// Laço do worker: chama o passo de cada feature que tem trabalho de fundo (F03: respostas do gateway).
// O estado de cada trabalho fica no banco, então reiniciar o worker não perde nada.
let running = true;
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { running = false; });

const log = (level: string, msg: string, extra: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ level, msg, time: new Date().toISOString(), ...extra }));

log('info', 'worker iniciado', { intervalMs: config.workerIntervalMs, gatewayDelayScale: config.gatewayDelayScale });
while (running) {
  for (const feature of features) {
    if (!feature.workerTick) continue;
    try {
      await feature.workerTick(pool);
    } catch (error) {
      log('error', 'falha no passo do worker', { feature: feature.id, error: String(error) });
    }
  }
  await new Promise((resolve) => setTimeout(resolve, config.workerIntervalMs));
}
await pool.end();
log('info', 'worker encerrado');
