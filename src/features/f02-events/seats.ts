// Gancho da lotação (D3): a F03 registra a contagem de pendentes + confirmados; a F02 não conhece a tabela tickets.
import type { Db, Tx } from '../../db/pool.js';

export type OccupiedSeatsCounter = (db: Db | Tx, eventId: string) => Promise<number>;

const defaultCounter: OccupiedSeatsCounter = async () => 0;
let counter: OccupiedSeatsCounter = defaultCounter;

/** Registra o contador de vagas ocupadas (chamado uma vez pela F03 no carregamento do módulo). */
export function registerOccupiedSeatsCounter(fn: OccupiedSeatsCounter): void {
  counter = fn;
}

/** Vagas ocupadas pelo contador registrado; sem registro, 0 (antes da F03 não existem ingressos). */
export async function countOccupiedSeats(db: Db | Tx, eventId: string): Promise<number> {
  return Number(await counter(db, eventId));
}
