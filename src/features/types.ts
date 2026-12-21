import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../db/pool.js';

/**
 * Seção da página de gestão de um evento (R04). F02 desenha a página e chama, em ordem, as seções que
 * F05 (check-in), F06 (cancelamento) e F07 (painel) registram, sem editar o arquivo da F02.
 */
export interface ManagementSection {
  id: string;
  order: number;
  render(args: { request: FastifyRequest; eventId: string; organizerId: string; flash?: string }): Promise<string>;
}

/** Contrato de cada feature com a fundação. Cada feature preenche só o próprio módulo. */
export interface FeatureModule {
  id: string;
  /** Rotas HTTP da feature. */
  register?(app: FastifyInstance): Promise<void> | void;
  /** Seed idempotente: pode rodar a cada subida. */
  seed?(db: Db): Promise<void>;
  /** Um passo do worker (chamado em laço pelo processo worker). */
  workerTick?(db: Db): Promise<void>;
  managementSections?: ManagementSection[];
}
