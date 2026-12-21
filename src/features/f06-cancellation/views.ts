// F06: HTML da seção de cancelamento e o 404 com a mesma marcação do 404 da F02 (D5).
import type { FastifyReply } from 'fastify';
import { esc, layout, type LayoutUser } from '../../http/html.js';
import { formatStartsAt, type EventRecord } from '../f02-events/index.js';
import { canCancel, cancelPath } from './model.js';

/** Igual ao notFoundPage da F02: não ecoa id nem caminho (R13). */
export function notFoundPage(user: LayoutUser | null): string {
  return layout('Página não encontrada', '<p><a href="/">Voltar à vitrine</a></p>', user);
}

/** Toda página termina em quebra de linha. */
export function html(reply: FastifyReply, status: number, body: string): FastifyReply {
  return reply.code(status).type('text/html; charset=utf-8').send(body.endsWith('\n') ? body : `${body}\n`);
}

export interface CancelCounts {
  refunded: number;
  cancelled: number;
}

function stateLines(event: EventRecord, counts: CancelCounts): string[] {
  if (canCancel(event.status)) {
    return [
      '<p>Cancelar é irreversível: o evento sai da vitrine e da API de parceiros, não vende mais e não pode ser editado nem republicado; os ingressos confirmados são estornados e os pendentes, cancelados.</p>',
      `<form method="post" action="${esc(cancelPath(event.id))}" onsubmit="return confirm('Cancelar este evento? Não dá para desfazer.')"><button>Cancelar evento</button></form>`,
    ];
  }
  if (event.cancelledAt) {
    return [
      `<p id="cancelamento-estado">Evento cancelado em ${esc(formatStartsAt(event.cancelledAt))}. Confirmados estornados: ${counts.refunded}; pendentes cancelados: ${counts.cancelled}.</p>`,
    ];
  }
  return ['<p>O cancelamento fica disponível depois que o evento é publicado.</p>'];
}

/**
 * Conteúdo da seção (D7): título, resultado do 409 numa linha e o estado do evento. Nunca traz «Evento cancelado» em
 * <strong>: essa marcação é a da resposta do check-in (F05).
 */
export function cancelSectionHtml(event: EventRecord, counts: CancelCounts, message?: string): string {
  const lines = ['<h2>Cancelamento</h2>'];
  if (message) {
    lines.push(`<p id="cancelamento-resultado" class="erro" role="alert"><strong>${esc(message)}</strong></p>`);
  }
  lines.push(...stateLines(event, counts));
  return `\n${lines.join('\n')}\n`;
}
