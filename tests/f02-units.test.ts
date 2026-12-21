// F02: módulos puros (não importam config nem pool).
import { describe, expect, it } from 'vitest';
import { centsToInput, formatCents, formatStartsAt, statusLabel, toApiStartsAt, toDateTimeLocal } from '../src/features/f02-events/format.js';
import { availableSeats, canEdit, canPublish, capacityError, isOnSale } from '../src/features/f02-events/model.js';
import { EVENT_MESSAGES, parsePriceToCents, parseStartsAt, validateEventForm } from '../src/features/f02-events/validation.js';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const VALID = { name: 'Jazz', startsAt: '2030-03-10T21:00', venue: 'Porão', capacity: '50', price: '150,00' };

describe('F02 parsePriceToCents', () => {
  it.each([
    ['150', 15000],
    ['150,5', 15050],
    ['150,50', 15050],
    ['89,90', 8990],
    ['89,9', 8990],
    ['75.5', 7550],
    ['150.50', 15050],
    ['1.234,56', 123456],
    ['1.234', 123400],
    [' 10 ', 1000],
    ['0,01', 1],
    ['1.000.000,00', 100000000],
  ])('%s → %d', (raw, cents) => {
    expect(parsePriceToCents(raw)).toBe(cents);
  });

  it.each(['0', '0,00', '-10', 'abc', '1,234', '10,999', '', '   ', '1.000.000,01', '1000000,01', '12,', ',50', '1e3', '1.23.4'])(
    'recusa %j',
    (raw) => {
      expect(parsePriceToCents(raw)).toBeNull();
    },
  );
});

describe('F02 parseStartsAt', () => {
  it('interpreta como horário de Brasília (-03:00)', () => {
    expect(parseStartsAt('2030-03-10T21:00')?.toISOString()).toBe('2030-03-11T00:00:00.000Z');
    expect(parseStartsAt('2030-03-10T21:00:30')?.toISOString()).toBe('2030-03-11T00:00:30.000Z');
  });

  it.each(['2030-13-01T10:00', '2030-02-30T10:00', '2030-01-01T24:00', 'amanhã', '', '2030-03-10', '2030-03-10 21:00'])('recusa %j', (raw) => {
    expect(parseStartsAt(raw)).toBeNull();
  });
});

describe('F02 validateEventForm', () => {
  it('aceita dados válidos e ignora status/organizer_id do corpo', () => {
    const result = validateEventForm({ ...VALID, name: '  Jazz  ', status: 'published', organizer_id: 'x', organizerId: 'y' }, NOW);
    expect(result).toEqual({
      ok: true,
      value: { name: 'Jazz', startsAt: new Date('2030-03-11T00:00:00.000Z'), venue: 'Porão', capacity: 50, priceCents: 15000 },
    });
    if (result.ok) expect(Object.keys(result.value).sort()).toEqual(['capacity', 'name', 'priceCents', 'startsAt', 'venue']);
  });

  it('cada campo faltando gera a mensagem exata', () => {
    const result = validateEventForm({}, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toEqual({
        name: 'Informe o nome do evento',
        startsAt: 'Informe a data e hora de início',
        venue: 'Informe o local',
        capacity: 'A lotação precisa ser um número inteiro maior ou igual a 1',
        price: 'Informe um preço maior que zero, em reais (ex.: 150,00)',
      });
      expect(result.values).toEqual({ name: '', startsAt: '', venue: '', capacity: '', price: '' });
    }
  });

  it.each([
    ['name', ''],
    ['name', '   '],
    ['name', 'x'.repeat(121)],
    ['venue', ''],
    ['venue', 'x'.repeat(201)],
    ['startsAt', 'amanhã'],
  ] as const)('%s=%j recusado', (field, value) => {
    const result = validateEventForm({ ...VALID, [field]: value }, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toEqual([field]);
  });

  it.each(['0', '2.5', 'abc', '100001', '-1', ''])('capacity %j recusado', (capacity) => {
    const result = validateEventForm({ ...VALID, capacity }, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual({ capacity: EVENT_MESSAGES.capacity });
  });

  it('capacity 1 e 100000 aceitos; nome com 120 e local com 200 aceitos', () => {
    expect(validateEventForm({ ...VALID, capacity: '1' }, NOW).ok).toBe(true);
    expect(validateEventForm({ ...VALID, capacity: '100000' }, NOW).ok).toBe(true);
    expect(validateEventForm({ ...VALID, name: 'x'.repeat(120), venue: 'y'.repeat(200) }, NOW).ok).toBe(true);
  });

  it('início igual a agora ou no passado é recusado', () => {
    const now = new Date('2030-03-11T00:00:00.000Z');
    for (const startsAt of ['2030-03-10T21:00', '2030-03-10T20:59', '2020-01-01T10:00']) {
      const result = validateEventForm({ ...VALID, startsAt }, now);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors).toEqual({ startsAt: 'A data de início precisa estar no futuro' });
    }
    expect(validateEventForm({ ...VALID, startsAt: '2030-03-10T21:01' }, now).ok).toBe(true);
  });

  it('preço 0 e -10 recusados com a mensagem de preço', () => {
    for (const price of ['0', '0,00', '-10']) {
      const result = validateEventForm({ ...VALID, price }, NOW);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors).toEqual({ price: EVENT_MESSAGES.price });
    }
  });

  it('valores não-texto do corpo viram vazio', () => {
    const result = validateEventForm({ ...VALID, name: ['a', 'b'] }, NOW);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual({ name: EVENT_MESSAGES.name });
    expect(validateEventForm(undefined, NOW).ok).toBe(false);
  });
});

describe('F02 format', () => {
  it('formatCents', () => {
    expect(formatCents(15000)).toBe('R$ 150,00');
    expect(formatCents(123456)).toBe('R$ 1.234,56');
    expect(formatCents(5)).toBe('R$ 0,05');
    expect(formatCents(100000000)).toBe('R$ 1.000.000,00');
  });

  it('centsToInput', () => {
    expect(centsToInput(15000)).toBe('150,00');
    expect(centsToInput(123456)).toBe('1234,56');
    expect(parsePriceToCents(centsToInput(123456))).toBe(123456);
  });

  it('datas em America/Sao_Paulo', () => {
    const date = new Date('2030-03-11T00:00:00.000Z');
    expect(formatStartsAt(date)).toBe('10/03/2030 21:00');
    expect(toDateTimeLocal(date)).toBe('2030-03-10T21:00');
    expect(toApiStartsAt(date)).toBe('2030-03-10T21:00:00-03:00');
    expect(toApiStartsAt(new Date('2026-12-06T00:00:00.000Z'))).toBe('2026-12-05T21:00:00-03:00');
    expect(formatStartsAt(new Date('2030-03-10T03:05:00.000Z'))).toBe('10/03/2030 00:05');
  });

  it('o valor do input volta à mesma data', () => {
    const date = new Date('2031-05-20T22:30:00.000Z');
    expect(parseStartsAt(toDateTimeLocal(date))?.getTime()).toBe(date.getTime());
  });

  it('statusLabel', () => {
    expect(statusLabel('draft')).toBe('Rascunho');
    expect(statusLabel('published')).toBe('Publicado');
    expect(statusLabel('cancelled')).toBe('Cancelado');
  });
});

describe('F02 model', () => {
  it('availableSeats', () => {
    expect(availableSeats({ capacity: 50, status: 'published' }, 3)).toBe(47);
    expect(availableSeats({ capacity: 50, status: 'published' }, 60)).toBe(0);
    expect(availableSeats({ capacity: 50, status: 'cancelled' }, 3)).toBe(0);
    expect(availableSeats({ capacity: 50, status: 'draft' }, 0)).toBe(50);
  });

  it('capacityError', () => {
    expect(capacityError(4, 5)).toBe('A lotação não pode ser menor que as vagas ocupadas (5)');
    expect(capacityError(5, 5)).toBeNull();
    expect(capacityError(6, 5)).toBeNull();
  });

  it('canEdit, canPublish, isOnSale por status', () => {
    expect([canEdit('draft'), canEdit('published'), canEdit('cancelled')]).toEqual([true, true, false]);
    expect([canPublish('draft'), canPublish('published'), canPublish('cancelled')]).toEqual([true, false, false]);
    expect([isOnSale({ status: 'draft' }), isOnSale({ status: 'published' }), isOnSale({ status: 'cancelled' })]).toEqual([false, true, false]);
  });
});
