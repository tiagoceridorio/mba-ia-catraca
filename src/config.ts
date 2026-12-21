// Único lugar que lê process.env.
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`variável de ambiente ${name} ausente; esperado um valor não vazio`);
  return value;
}

function number(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`variável ${name}=${raw} inválida; esperado número >= 0`);
  }
  return value;
}

export const config = {
  databaseUrl: required('DATABASE_URL'),
  port: number('PORT', 8080),
  partnerApiKey: required('PARTNER_API_KEY'),
  sessionSecret: required('SESSION_SECRET'),
  // 1 = tempos do brief (modo do avaliador). Os gates usam 0.1 para os cartões lentos não travarem a suíte.
  gatewayDelayScale: number('GATEWAY_DELAY_SCALE', 1),
  workerIntervalMs: number('WORKER_INTERVAL_MS', 200),
} as const;
