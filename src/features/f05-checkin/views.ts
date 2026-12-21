// F05: HTML da seção de check-in e o 404 com a mesma marcação do 404 da F02 (D4).
import type { FastifyReply } from 'fastify';
import { esc, layout, type LayoutUser } from '../../http/html.js';
import { CHECKIN_MESSAGES, checkInPath } from './model.js';

/** Igual ao notFoundPage da F02: não ecoa id, código nem caminho (R13). */
export function notFoundPage(user: LayoutUser | null): string {
  return layout('Página não encontrada', '<p><a href="/">Voltar à vitrine</a></p>', user);
}

/** Toda página termina em quebra de linha. */
export function html(reply: FastifyReply, status: number, body: string): FastifyReply {
  return reply.code(status).type('text/html; charset=utf-8').send(body.endsWith('\n') ? body : `${body}\n`);
}

/** Conteúdo da seção (D8): título, resultado numa linha só na resposta do POST, formulário numa linha, sempre vazio. */
export function checkInSectionHtml(eventId: string, message?: string): string {
  const lines = ['<h2>Check-in</h2>'];
  if (message) {
    const cls = message === CHECKIN_MESSAGES.admitted ? 'checkin-liberada' : 'checkin-recusada';
    lines.push(`<p id="checkin-resultado" class="${cls}" role="status"><strong>${esc(message)}</strong></p>`);
  }
  const autofocus = message ? ' autofocus' : '';
  lines.push(
    `<form method="post" action="${esc(checkInPath(eventId))}"><label>Código do ingresso <input type="text" name="code" autocomplete="off" required${autofocus}></label> <button>Fazer check-in</button></form>`,
  );
  return `\n${lines.join('\n')}\n`;
}
