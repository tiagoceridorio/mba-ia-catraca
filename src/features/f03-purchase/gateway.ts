// Gateway simulado (D4): a resposta é sorteada na compra e persistida; o worker a aplica no vencimento. Puro.
export type GatewayOutcome = 'approved' | 'declined';

export interface GatewayRule {
  outcome: GatewayOutcome;
  /** Faixa do sorteio em segundos, antes da escala. O topo fica 0,5 s abaixo do máximo do brief (intervalo do worker). */
  minSeconds: number;
  maxSeconds: number;
}

const FAST = { minSeconds: 2, maxSeconds: 4.5 };
const SLOW = { minSeconds: 30, maxSeconds: 39.5 };

/** Final do cartão → resposta e faixa. Qualquer outro final: recusa rápida. */
export const GATEWAY_RULES: Readonly<Record<string, GatewayRule>> = {
  '0001': { outcome: 'approved', ...FAST },
  '0002': { outcome: 'declined', ...FAST },
  '0003': { outcome: 'approved', ...SLOW },
  '0004': { outcome: 'declined', ...SLOW },
};

export const GATEWAY_DEFAULT_RULE: GatewayRule = { outcome: 'declined', ...FAST };

export interface GatewayResponse {
  outcome: GatewayOutcome;
  delaySeconds: number;
}

/** `random()` em [0, 1); `scale` multiplica o atraso (1 no produto, 0,1 nos gates). */
export function drawGatewayResponse(last4: string, random: () => number, scale: number): GatewayResponse {
  const rule = GATEWAY_RULES[last4] ?? GATEWAY_DEFAULT_RULE;
  const seconds = rule.minSeconds + random() * (rule.maxSeconds - rule.minSeconds);
  return { outcome: rule.outcome, delaySeconds: seconds * scale };
}
