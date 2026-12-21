// Página de gestão do evento (R04): dados, edição, Publicar e as seções que F05, F06 e F07 registram.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { esc, layout } from '../../http/html.js';
import { sessionUser } from '../f01-accounts/index.js';
// Import circular index.ts → f02 → index.ts é seguro: managementSections só é lido na hora da requisição.
import { managementSections } from '../index.js';
import { formatCents, formatStartsAt, statusLabel } from './format.js';
import { canEdit, canPublish, type EventRecord } from './model.js';
import { alertBox, eventForm, eventFormValues } from './views.js';

export function managementPath(eventId: string): string {
  return `/organizer/events/${eventId}`;
}

export interface ManagementPageOptions {
  status?: number;
  /** Mensagem para uma seção registrada (só a seção com este id a recebe). */
  flash?: { section: string; message: string };
  formErrors?: Record<string, string>;
  formValues?: Record<string, string>;
  /** Mensagem da própria F02 no topo da página (ex.: evento cancelado). */
  message?: string;
}

export async function managementPageHtml(request: FastifyRequest, event: EventRecord, opts: ManagementPageOptions = {}): Promise<string> {
  const user = sessionUser(request);
  const path = managementPath(event.id);
  const parts: string[] = [
    `<p>Status: ${esc(statusLabel(event.status))}</p>`,
    alertBox(opts.message),
    `<p>Início: ${esc(formatStartsAt(event.startsAt))}</p>`,
    `<p>Local: ${esc(event.venue)}</p>`,
    `<p>Lotação: ${event.capacity}</p>`,
    `<p>Preço: ${esc(formatCents(event.priceCents))}</p>`,
  ];
  if (canEdit(event.status)) {
    parts.push(
      `<h2>Editar evento</h2>\n${eventForm({
        action: `${path}/edit`,
        submitLabel: 'Salvar alterações',
        values: { ...eventFormValues(event), ...(opts.formValues ?? {}) },
        errors: opts.formErrors ?? {},
      })}`,
    );
  }
  if (canPublish(event.status)) {
    parts.push(`<form method="post" action="${esc(path)}/publish"><button>Publicar</button></form>`);
  }
  for (const section of managementSections()) {
    const flash = opts.flash && opts.flash.section === section.id ? opts.flash.message : undefined;
    const content = await section.render({ request, eventId: event.id, organizerId: user.id, flash });
    parts.push(`<section id="secao-${esc(section.id)}">${content}</section>`);
  }
  parts.push('<p><a href="/organizer/events">Meus eventos</a></p>');
  return layout(event.name, parts.filter(Boolean).join('\n'), user);
}

/** Responde com a página de gestão (F05 e F06 usam para mostrar a mensagem na própria seção). */
export async function renderManagementPage(
  request: FastifyRequest,
  reply: FastifyReply,
  event: EventRecord,
  opts: ManagementPageOptions = {},
): Promise<FastifyReply> {
  const body = await managementPageHtml(request, event, opts);
  return reply.code(opts.status ?? 200).type('text/html; charset=utf-8').send(`${body}\n`);
}
