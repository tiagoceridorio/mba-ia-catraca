import { registerOccupiedSeatsCounter } from '../f02-events/index.js';
import type { FeatureModule } from '../types.js';
import { applyDueGatewayResponses, occupiedSeats } from './repo.js';
import { registerRoutes } from './routes.js';

// F03 Compra e vagas: ver docs/features/F03-ingressos/. Só a feature F03 edita esta pasta.
// Gancho da lotação da F02 (D7): vitrine e edição de lotação passam a contar pendentes + confirmados.
registerOccupiedSeatsCounter(occupiedSeats);

export const feature: FeatureModule = {
  id: 'F03',
  register: registerRoutes,
  // Respostas do gateway vencidas → confirmado/recusado, só se ainda pendente (D6). Estado no banco, sem timer.
  workerTick: (db) => applyDueGatewayResponses(db).then(() => undefined),
};

// API pública da F03 (spec §2), usada por F04–F07.
export type { PurchaseResult, TicketChannel, TicketRecord, TicketStatus } from './model.js';
export { SOLD_OUT_MESSAGE, isValidCardNumber, ticketStatusLabel } from './model.js';
export { applyDueGatewayResponses, findTicketByCode, getTicket, occupiedSeats } from './repo.js';
export { purchaseTicket, type PurchaseInput } from './purchase.js';
