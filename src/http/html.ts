// HTML do servidor, sem framework de front: o brief não avalia design.
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

export interface LayoutUser {
  name: string;
  role: 'participant' | 'organizer';
}

export function layout(title: string, body: string, user?: LayoutUser | null): string {
  const nav = user
    ? `<span>${esc(user.name)}</span> · ${user.role === 'organizer' ? '<a href="/organizer/events">Meus eventos</a>' : '<a href="/me/tickets">Meus ingressos</a>'} · <form method="post" action="/logout" style="display:inline"><button>Sair</button></form>`
    : '<a href="/login">Entrar</a> · <a href="/signup">Criar conta</a>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)} · Catraca</title></head>
<body><header><a href="/">Catraca</a> · ${nav}</header><main><h1>${esc(title)}</h1>${body}</main></body></html>`;
}
