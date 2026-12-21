// F07: modelo puro do painel (sem banco, sem config, sem importar outra feature em tempo de execução).

/** Os seis números de R12, todos do mesmo retrato do banco (D1). */
export interface DashboardNumbers {
  /** Ingressos confirmados, com ou sem check-in. */
  confirmed: number;
  pending: number;
  /** Confirmados que já passaram pelo check-in. */
  checkIns: number;
  /** Vagas disponíveis de R05: 0 em evento cancelado. */
  availableSeats: number;
  /** Soma do preço pago dos confirmados, em centavos. */
  revenueCents: number;
  refunded: number;
}

export interface DashboardItem {
  id: string;
  label: string;
  value: string;
}

export const DASHBOARD_SECTION_ID = 'painel';

/** Os seis itens na ordem da tela. O formato do dinheiro vem de fora para o modelo continuar puro. */
export function dashboardItems(numbers: DashboardNumbers, formatMoney: (cents: number) => string): DashboardItem[] {
  return [
    { id: 'painel-confirmados', label: 'Confirmados', value: String(numbers.confirmed) },
    { id: 'painel-pendentes', label: 'Pendentes', value: String(numbers.pending) },
    { id: 'painel-checkins', label: 'Check-ins', value: String(numbers.checkIns) },
    { id: 'painel-vagas', label: 'Vagas disponíveis', value: String(numbers.availableSeats) },
    { id: 'painel-receita', label: 'Receita', value: formatMoney(numbers.revenueCents) },
    { id: 'painel-estornados', label: 'Estornados', value: String(numbers.refunded) },
  ];
}
