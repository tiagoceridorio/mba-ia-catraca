// F07: modelo puro do painel (model.ts não importa config, pool nem outra feature em tempo de execução).
import { describe, expect, it } from 'vitest';
import { formatCents } from '../src/features/f02-events/format.js';
import { DASHBOARD_SECTION_ID, dashboardItems, type DashboardNumbers } from '../src/features/f07-dashboard/model.js';

const ZERO: DashboardNumbers = { confirmed: 0, pending: 0, checkIns: 0, availableSeats: 0, revenueCents: 0, refunded: 0 };

describe('F07 dashboardItems (R12)', () => {
  it('seis itens com id, rótulo e ordem da spec; só a receita passa pelo formato de dinheiro', () => {
    const numbers = { confirmed: 1234, pending: 2, checkIns: 1, availableSeats: 5, revenueCents: 3000, refunded: 7 };
    expect(dashboardItems(numbers, (cents) => `<${cents}>`)).toEqual([
      { id: 'painel-confirmados', label: 'Confirmados', value: '1234' },
      { id: 'painel-pendentes', label: 'Pendentes', value: '2' },
      { id: 'painel-checkins', label: 'Check-ins', value: '1' },
      { id: 'painel-vagas', label: 'Vagas disponíveis', value: '5' },
      { id: 'painel-receita', label: 'Receita', value: '<3000>' },
      { id: 'painel-estornados', label: 'Estornados', value: '7' },
    ]);
  });

  it('zeros aparecem como 0 e R$ 0,00', () => {
    expect(dashboardItems(ZERO, formatCents).map((i) => i.value)).toEqual(['0', '0', '0', '0', 'R$ 0,00', '0']);
  });

  it('receita de 250050 centavos → R$ 2.500,50', () => {
    const item = dashboardItems({ ...ZERO, revenueCents: 250050 }, formatCents).find((i) => i.id === 'painel-receita');
    expect(item?.value).toBe('R$ 2.500,50');
  });

  it('id da seção', () => {
    expect(DASHBOARD_SECTION_ID).toBe('painel');
  });
});
