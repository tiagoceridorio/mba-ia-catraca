// HTML das páginas da F03, sempre dentro do layout da fundação. Uma linha de HTML por ingresso nas listas (D13).
import { esc, layout, type LayoutUser } from '../../http/html.js';
import { formatCents, formatStartsAt, type EventRecord } from '../f02-events/index.js';
import { EVENT_UNAVAILABLE_MESSAGE, SOLD_OUT_MESSAGE, ticketStatusLabel } from './model.js';
import type { BuyerTicket } from './repo.js';

function alertBox(message?: string): string {
  return message ? `<p class="erro" role="alert"><strong>${esc(message)}</strong></p>` : '';
}

export interface EventPageState {
  /** Vagas disponíveis (0 → «Ingressos esgotados» no lugar do formulário). */
  available: number;
  /** Mensagem da tentativa de compra (422 cartão, 409 esgotado). */
  message?: string;
}

function purchaseBlock(event: EventRecord, user: LayoutUser | null, available: number): string {
  if (available <= 0) return `<p><strong>${esc(SOLD_OUT_MESSAGE)}</strong></p>`;
  const seats = `<p>Vagas disponíveis: ${available}</p>`;
  if (!user) return `${seats}\n<p><a href="/login">Entre para comprar</a></p>`;
  if (user.role !== 'participant') return `${seats}\n<p>Compras são feitas com uma conta de participante</p>`;
  // O número digitado nunca volta no HTML (sem value).
  return `${seats}
<form method="post" action="/events/${esc(event.id)}/purchase">
  <p><label>Número do cartão <input type="text" name="cardNumber" inputmode="numeric" maxlength="16" required></label></p>
  <p><button type="submit">Comprar ingresso</button></p>
</form>`;
}

/** Página pública do evento à venda (e corpo dos 409/422 da compra). */
export function eventPage(event: EventRecord, user: LayoutUser | null, state: EventPageState): string {
  const body = [
    `<p>Início: ${esc(formatStartsAt(event.startsAt))}</p>`,
    `<p>Local: ${esc(event.venue)}</p>`,
    `<p>Preço: ${esc(formatCents(event.priceCents))}</p>`,
    alertBox(state.message),
    purchaseBlock(event, user, state.available),
    '<p><a href="/">Voltar à vitrine</a></p>',
  ].filter(Boolean);
  return layout(event.name, body.join('\n'), user);
}

/** «Meus ingressos»: uma linha de HTML por ingresso, mais recente primeiro. */
export function myTicketsPage(user: LayoutUser, tickets: BuyerTicket[]): string {
  const list = tickets.length
    ? `<ul>\n${tickets
        .map(
          (t) =>
            `<li id="ticket-${esc(t.id)}">${esc(t.eventName)} · ${esc(formatStartsAt(t.eventStartsAt))} · Status: ${esc(ticketStatusLabel(t.status))} · Código: ${esc(t.code)} · ${esc(formatCents(t.priceCents))}</li>`,
        )
        .join('\n')}\n</ul>`
    : '<p>Você ainda não comprou ingressos</p>';
  return layout('Meus ingressos', `${list}\n<p><a href="/">Voltar à vitrine</a></p>`, user);
}

/** Igual para rascunho, cancelado e inexistente: não ecoa id, nome nem caminho (D11). */
export function eventUnavailablePage(user: LayoutUser | null): string {
  return layout(EVENT_UNAVAILABLE_MESSAGE, '<p><a href="/">Voltar à vitrine</a></p>', user);
}
