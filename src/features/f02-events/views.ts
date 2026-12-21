// HTML das páginas da F02, sempre dentro do layout da fundação. Uma linha de HTML por evento nas listas (D11).
import { esc, layout, type LayoutUser } from '../../http/html.js';
import { centsToInput, formatCents, formatStartsAt, statusLabel, toDateTimeLocal } from './format.js';
import type { EventRecord } from './model.js';
import type { EventFormValues } from './validation.js';

export type FieldErrors = Partial<Record<string, string>>;

function fieldError(errors: FieldErrors, key: string): string {
  const message = errors[key];
  return message ? ` <strong class="erro" role="alert">${esc(message)}</strong>` : '';
}

export function alertBox(message?: string): string {
  return message ? `<p class="erro" role="alert"><strong>${esc(message)}</strong></p>` : '';
}

/** Valores do formulário a partir de um evento gravado (edição). */
export function eventFormValues(event: EventRecord): EventFormValues {
  return {
    name: event.name,
    startsAt: toDateTimeLocal(event.startsAt),
    venue: event.venue,
    capacity: String(event.capacity),
    price: centsToInput(event.priceCents),
  };
}

export interface EventFormState {
  action: string;
  submitLabel: string;
  values?: Partial<EventFormValues>;
  errors?: FieldErrors;
}

/** Formulário de evento (criação e edição). */
export function eventForm(state: EventFormState): string {
  const v = state.values ?? {};
  const e = state.errors ?? {};
  return `<form method="post" action="${esc(state.action)}">
  <p><label>Nome <input type="text" name="name" value="${esc(v.name)}" maxlength="120" required></label>${fieldError(e, 'name')}</p>
  <p><label>Início <input type="datetime-local" name="startsAt" value="${esc(v.startsAt)}" required></label>${fieldError(e, 'startsAt')}</p>
  <p><label>Local <input type="text" name="venue" value="${esc(v.venue)}" maxlength="200" required></label>${fieldError(e, 'venue')}</p>
  <p><label>Lotação <input type="number" name="capacity" value="${esc(v.capacity)}" min="1" max="100000" step="1" required></label>${fieldError(e, 'capacity')}</p>
  <p><label>Preço (R$) <input type="text" name="price" value="${esc(v.price)}" inputmode="decimal" required></label>${fieldError(e, 'price')}</p>
  <p><button type="submit">${esc(state.submitLabel)}</button></p>
</form>`;
}

export function newEventPage(user: LayoutUser, state: { values?: Partial<EventFormValues>; errors?: FieldErrors } = {}): string {
  return layout(
    'Novo evento',
    `${eventForm({ action: '/organizer/events', submitLabel: 'Criar evento', ...state })}
<p><a href="/organizer/events">Meus eventos</a></p>`,
    user,
  );
}

export function myEventsPage(user: LayoutUser, events: EventRecord[]): string {
  const list = events.length
    ? `<ul>\n${events
        .map(
          (e) =>
            `<li><a href="/organizer/events/${esc(e.id)}">${esc(e.name)}</a> · ${esc(formatStartsAt(e.startsAt))} · ${esc(statusLabel(e.status))}</li>`,
        )
        .join('\n')}\n</ul>`
    : '<p>Você ainda não criou eventos</p>';
  return layout('Meus eventos', `<p><a href="/organizer/events/new">Novo evento</a></p>\n${list}`, user);
}

export interface ShowcaseItem {
  event: EventRecord;
  available: number;
}

export function showcasePage(user: LayoutUser | null, items: ShowcaseItem[]): string {
  const list = items.length
    ? `<ul>\n${items
        .map(({ event: e, available }) => {
          const seats = available > 0 ? `Vagas disponíveis: ${available}` : 'Ingressos esgotados';
          return `<li><a href="/events/${esc(e.id)}">${esc(e.name)}</a> · ${esc(formatStartsAt(e.startsAt))} · ${esc(e.venue)} · ${esc(formatCents(e.priceCents))} · ${seats}</li>`;
        })
        .join('\n')}\n</ul>`
    : '<p>Nenhum evento à venda no momento</p>';
  return layout('Eventos à venda', list, user);
}

/** Igual para evento alheio e inexistente: não ecoa id nem caminho (R13, D5). */
export function notFoundPage(user: LayoutUser | null): string {
  return layout('Página não encontrada', '<p><a href="/">Voltar à vitrine</a></p>', user);
}
