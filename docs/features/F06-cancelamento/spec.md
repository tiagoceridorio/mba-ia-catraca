# Spec: F06 Cancelamento

Fonte: [PRD §6 F06](../../PRD.md), critérios F06-AC-01…04, X-F06-F02-01, X-F06-F03-01, X-F06-F04-01 e X-F06-F05-01;
regras R02, R05, R08, R10, R11 e R13 do [brief](../../brief.md). Consome a F01
([../F01-contas/spec.md](../F01-contas/spec.md)), a F02 ([../F02-eventos/spec.md](../F02-eventos/spec.md)), a F03
([../F03-ingressos/spec.md](../F03-ingressos/spec.md)), a F04 ([../F04-api-parceiros/spec.md](../F04-api-parceiros/spec.md))
e a F05 ([../F05-checkin/spec.md](../F05-checkin/spec.md)) como estão no `main`. É a wave W5; a F07 (painel) depende
dela para contar «Estornados».

## 1. Visão técnica

F06 põe na página de gestão do evento (R04) uma seção «Cancelamento» com o botão «Cancelar evento», visível só em evento
publicado. O cancelamento é uma única transação, na ordem evento → ingressos do AGENTS.md:

1. `requireOrganizer` (F01) → `lockOwnedEvent(tx, organizerId, eventId)` (F02, `SELECT ... FOR UPDATE` com filtro de
   dono): nulo → 404 «Página não encontrada» (R13), nada gravado.
2. Evento não publicado (rascunho ou já cancelado) → 409 com a página de gestão e «Só evento publicado pode ser
   cancelado» na seção de cancelamento, nada gravado.
3. `UPDATE events SET status = 'cancelled', cancelled_at = now() ... WHERE id = $1 AND status = 'published'`.
4. Na mesma transação, uma instrução para todos os ingressos vivos: `confirmed → refunded`, `pending → cancelled` (a
   instrução combinada na seção 2 da spec da F03). `declined` fica como está.
5. `COMMIT` → 303 para a página de gestão, que já mostra «Status: Cancelado», sem edição, sem Publicar, sem o botão.

Como as transições acontecem no mesmo `COMMIT` que cancela o evento, «em até 10 segundos» (R11) vale com folga: não há
passo assíncrono. O resto de R11 já sai das features consumidas, sem código novo nelas:

| Efeito de R11 | Quem garante | Por quê |
|---|---|---|
| sai da vitrine e da API | F02 `listOnSaleEvents` (`status = 'published'`) | a vitrine `/` e `GET /api/partner/events` usam o mesmo filtro |
| não vende (vitrine e API) | F03 `purchaseTicket` (`lockEvent` → `!isOnSale` → `event_not_available`) | a compra trava a mesma linha; quem espera a trava do cancelamento lê `cancelled` |
| não edita nem republica | F02 (D8 da F02: 409 «Evento cancelado não pode ser alterado», página sem formulário) | as duas rotas travam a mesma linha e conferem `cancelled` |
| vagas disponíveis 0 | F02 `availableSeats` (cancelado → 0) e a contagem de R05 (estornado/cancelado não ocupam) | — |
| resposta tardia do gateway não muda nada | F03 worker (`WHERE status = 'pending'`) | depois do cancelamento não há mais `pending` no evento |
| check-in dá «Evento cancelado» | F05 `classifyCheckIn` (situação 2 antes da 3) e `FOR SHARE` | o check-in nunca vê o evento publicado com os ingressos já transicionados |

O trabalho da F06 é a transição atômica, a seção na página e a prova (testes e contrato) de que cada efeito acima vale
com cancelamento real, inclusive com compras, respostas do gateway e check-ins chegando no mesmo instante.

## 2. Impacto na arquitetura

### Consome
- **F01** (`src/features/f01-accounts/index.js`): `requireOrganizer` (`onRequest` da rota: visitante → 302 `/login`,
  participante → 403 «Acesso restrito a organizadores»), `sessionUser` (id do organizador e nav do 404).
- **F02** (`src/features/f02-events/index.js`): `lockOwnedEvent(tx, organizerId, eventId)` (dono e trava numa consulta),
  `loadOwnedEvent(organizerId, eventId)` (a seção lê o status e a data do cancelamento), `renderManagementPage(request,
  reply, event, { status, flash: { section, message } })` (409 com a mensagem na própria seção), `managementPath`,
  `formatStartsAt` (data do cancelamento, `DD/MM/AAAA HH:MM` em `America/Sao_Paulo`), `EventRecord`, `EventStatus`.
  Tabela `events`: F06 grava `status = 'cancelled'`, `cancelled_at` e `updated_at` (colunas e CHECKs da 020; seção 2
  «Tabelas» da spec da F02).
- **F03** (`src/features/f03-purchase/index.js`): `TicketStatus`. Tabela `tickets`: F06 grava só `status` e
  `updated_at`, pela instrução da seção 2 da spec da F03. O worker da F03 (`applyDueGatewayResponses`, transição
  condicional `WHERE status = 'pending'` com `FOR UPDATE SKIP LOCKED`) é consumido como está, sem chamada direta.
- **F04**: consumida só pelo comportamento (`GET /api/partner/events`, `POST /api/partner/events/{id}/purchases`,
  `GET /api/partner/tickets/{id}`) nos testes e no contrato; nenhum import.
- **F05**: consumida pela rota `POST /organizer/events/:id/checkin` e por `CHECKIN_MESSAGES` (só nos testes); nenhum
  import em código de produto.
- **Fundação:** `withTransaction`, `pool`, `Db`, `Tx` (`src/db/pool.ts`); `layout`, `esc` (`src/http/html.ts`);
  `FeatureModule.register` e `FeatureModule.managementSections` (`src/features/types.ts`); a página de gestão da F02 já
  chama `managementSections()` e embrulha cada seção em `<section id="secao-<id>">`.

### Provê (API pública, tudo exportado de `src/features/f06-cancellation/index.ts`)
| Nome | Assinatura | Usado por |
|---|---|---|
| `cancelEvent` | `(organizerId: string, eventId: string) => Promise<CancelResult>` — a transação da seção 1 | F06 (rota), testes |
| `CancelResult` | `{ kind: 'not_found' } \| { kind: 'not_published'; event: EventRecord } \| { kind: 'cancelled'; eventId: string; refunded: number; cancelled: number }` | F06 |
| `canCancel` | `(status: EventStatus) => boolean` — `status === 'published'` | F06 (rota e seção) |
| `ticketStatusOnCancel` | `(status: TicketStatus) => TicketStatus` — `confirmed → refunded`, `pending → cancelled`, os outros iguais | testes (oráculo da instrução SQL) |
| `countRefunded` | `(db: Db \| Tx, eventId: string) => Promise<number>` — ingressos `refunded` do evento (definição de «Estornados» em R12) | F07 |
| `CANCEL_NOT_PUBLISHED_MESSAGE` | `'Só evento publicado pode ser cancelado'` | F06, testes |
| `CANCEL_SECTION_ID` | `'cancelamento'` | F07 (só para não repetir o id) |
| `cancelPath` | `(eventId: string) => string` — `/organizer/events/${eventId}/cancel` | testes |

Uso esperado pela F07:
```ts
const refunded = await countRefunded(pool, event.id); // «Estornados»
// Confirmados, Pendentes e Receita ficam 0 sozinhos: depois do cancelamento não há confirmed nem pending no evento.
```

### Contrato com as tabelas
As duas únicas escritas da F06, dentro da mesma transação, depois de `lockOwnedEvent`:
```sql
UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now()
 WHERE id = $1 AND status = 'published';

UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END, updated_at = now()
 WHERE event_id = $1 AND status IN ('pending', 'confirmed')
 RETURNING status;
```
Satisfazem os CHECKs já existentes: `events_cancelled_at_ck` (cancelado ⇔ `cancelled_at`), `events_published_at_ck`
(`published_at` continua preenchido), `tickets_resolved_ck` (estornado mantém o `resolved_at` que o confirmado já
tinha; cancelado mantém o `resolved_at` nulo do pendente) e `tickets_checked_in_ck` (estornado pode ter
`checked_in_at`, que não é apagado). Como `now()` é o instante da transação, `tickets.updated_at` dos ingressos
transicionados é igual a `events.cancelled_at`: o contrato usa essa igualdade para provar que tudo aconteceu no mesmo
`COMMIT`.

### Rotas
`POST /organizer/events/:id/cancel` — o caminho reservado pela F02 («`POST /organizer/events/:id/<ação>` (ex.:
`checkin`, `cancel`)»). Não há `GET` próprio: o botão aparece no `GET /organizer/events/:id` da F02, pela seção.

### Seção da página de gestão
`ManagementSection { id: 'cancelamento', order: 90 }`, registrada em `feature.managementSections`. A ordem 90 põe a ação
destrutiva por último, depois do check-in (20) e do espaço que a F07 escolher para o painel.

### Tabelas e migração
Nenhuma tabela nova e nenhuma migração `060_*.sql`: as colunas e os CHECKs são da 020 e da 030; a transição dos ingressos
usa `tickets_event_status_idx (event_id, status)` e `countRefunded` também.

### Fora da pasta da feature
Nada. F06 não edita `src/features/index.ts`, `types.ts`, `app.ts`, `worker.ts` nem as pastas da F01–F05.

## 3. Decisões técnicas

**D1. Transições na mesma transação do cancelamento.** R11 permite até 10 s, mas fazer no mesmo `COMMIT` elimina o
estado intermediário «evento cancelado com ingresso confirmado» que o painel (F07) e o check-in (F05) poderiam ler.
São no máximo 100 000 linhas (lotação máxima da F02) numa instrução indexada. *Descartado:* transição pelo worker num
passo seguinte (janela de até 10 s com receita e check-in errados; precisaria de marcação «a transicionar» e de
cuidado com respostas do gateway no meio) e um `UPDATE` por ingresso (N idas ao banco e uma janela entre elas).

**D2. Trava do evento primeiro, com o filtro de dono (`lockOwnedEvent`).** A ordem evento → ingressos é a mesma da
compra (F03 D1), da edição (F02 D4) e do check-in (F05 D3, `FOR SHARE`). Consequências:
- compra simultânea: ou commita antes (o ingresso nasce `pending` e é cancelado pela instrução, porque a instrução roda
  depois da trava e vê o commit — READ COMMITTED lê o último commit a cada instrução), ou espera a trava e lê
  `cancelled` → `event_not_available` (vitrine 404, API 404). Nunca sobra ingresso vivo em evento cancelado;
- edição/publicação simultânea: ou commita antes (o cancelamento vê a edição) ou espera e responde 409 «Evento
  cancelado não pode ser alterado»;
- dois cancelamentos simultâneos: o segundo espera, lê `cancelled` e responde 409 (exatamente um 303);
- check-in simultâneo: o `FOR SHARE` da F05 espera o `COMMIT`; depois dele, a F05 lê `cancelled` e responde «Evento
  cancelado».
Não há ciclo de travas: o worker da F03 não trava evento e pula ingressos travados (`SKIP LOCKED`); ninguém que segura um
ingresso pede depois o evento. *Descartado:* `lockEvent` seguido de checagem de dono em memória (duas regras para a
mesma coisa; `lockOwnedEvent` já existe para isso) e advisory lock (não serializa com compra e edição, que travam a
linha).

**D3. Corrida com o worker resolvida pela reavaliação do PostgreSQL.** O worker transiciona `pending → confirmed |
declined` numa instrução com `FOR UPDATE SKIP LOCKED`. Três casos:
- worker antes: o ingresso já está `confirmed` (vira `refunded`) ou `declined` (fica `declined`, não ocupa vaga, nada a
  estornar);
- worker no mesmo instante, segurando a linha: o `UPDATE` da F06 espera, reavalia `status IN ('pending', 'confirmed')`
  e o `CASE` sobre a versão nova da linha (EvalPlanQual do READ COMMITTED): `confirmed` → `refunded`, `declined` →
  excluído;
- worker depois: a subconsulta `status = 'pending'` não acha nada; a resposta tardia é ignorada (R11, F06-AC-03).
Em nenhum caso sobra `pending` ou `confirmed` no evento cancelado. *Descartado:* a F06 apagar `gateway_outcome` ou
`payment_due_at` (desnecessário: a condição do worker já basta, e os dados contam a história do pagamento) e
`SERIALIZABLE` (erro de serialização no clique do organizador).

**D4. Só evento publicado é cancelado; resposta 409 com a mensagem do PRD.** Rascunho e cancelado respondem 409 com a
página de gestão e `Só evento publicado pode ser cancelado` na seção (a mesma convenção de estado conflitante da F02,
D10 de lá). Cancelar de novo não é no-op silencioso (diferente de publicar de novo na F02): o PRD dá mensagem para esse
caso, e o 409 deixa a concorrência visível (um 303 e o resto 409). Rascunho não tem ingressos, então cancelá-lo não
teria efeito de R11; o organizador simplesmente não publica. *Descartado:* permitir cancelar rascunho (o PRD proíbe) e
303 idempotente no segundo cancelamento (esconderia que outro pedido já cancelou).

**D5. Dono antes de tudo; 404 igual ao da F02.** `lockOwnedEvent` devolve nulo para evento alheio e inexistente; a rota
responde 404 com a mesma marcação do 404 da F02
(`layout('Página não encontrada', '<p><a href="/">Voltar à vitrine</a></p>', user)`), byte a byte igual ao
`GET /organizer/events/:id` de outro dono, sem ler o corpo (corpo vazio, sem `Content-Type` ou com campos quaisquer dá
o mesmo 404). Nada é gravado, e o `ROLLBACK` da transação vazia libera a trava. A F02 e a F05 não exportam o 404; a F06
tem a mesma marcação em `views.ts`, como a F05 (D4 de lá). *Descartado:* 403 para evento alheio (confirma que o id
existe).

**D6. Sucesso → 303 para a página de gestão (POST/redirect/GET).** Recarregar a página depois do cancelamento não
reenvia o POST. O estado aparece na própria página: `Status: Cancelado` (F02) e a linha de estado da seção (D7). O
corpo do POST é ignorado: não há campo de confirmação no servidor; a confirmação é um `confirm()` no `onsubmit` do
formulário (só no navegador). *Descartado:* exigir um campo `confirm=sim` (o PRD pede um botão; o contrato e a API
ficariam com um passo a mais sem regra correspondente) e responder 200 com a página (recarregar reenviaria e daria
409).

**D7. A seção desenha um estado por status, sem `<strong>` com «Evento cancelado».** A seção lê o evento
(`loadOwnedEvent`, uma consulta) e desenha:
- publicado: o aviso de irreversibilidade e o formulário com o botão «Cancelar evento»;
- rascunho: `O cancelamento fica disponível depois que o evento é publicado.` e nenhum formulário;
- cancelado: `<p id="cancelamento-estado">Evento cancelado em DD/MM/AAAA HH:MM. Confirmados estornados: N; pendentes
  cancelados: M.</p>` (N e M contados no banco) e nenhum formulário.
A mensagem de erro (D4) só aparece na resposta 409, em `<p id="cancelamento-resultado" class="erro"
role="alert"><strong>Só evento publicado pode ser cancelado</strong></p>`. Nenhuma linha da seção traz
`<strong>Evento cancelado</strong>`: o contrato da F05 lê as mensagens de check-in com
`<strong>(…|Evento cancelado|…)</strong>` e exige exatamente uma por resposta. *Descartado:* esconder a seção em
evento não publicado (o organizador não saberia por que não há botão) e reaproveitar o texto «Evento cancelado» em
negrito (quebraria a leitura do contrato da F05).

**D8. Nenhuma mudança nas consumidoras.** Vitrine, API, compra, edição, publicação e check-in já tratam
`status = 'cancelled'` (tabela da seção 1). Se algum teste da F06 mostrar o contrário, a correção é na feature dona, com
justificativa no plano — não um caminho paralelo na F06. *Descartado:* a F06 interceptar rotas de outras features.

## 4. Componentes

Pasta `src/features/f06-cancellation/`:

| Arquivo | Conteúdo |
|---|---|
| `index.ts` | `feature: FeatureModule` (`id: 'F06'`, `register: registerRoutes`, `managementSections: [cancelSection]`); reexporta a API pública da seção 2. |
| `model.ts` | `CancelResult`, `canCancel`, `ticketStatusOnCancel`, `CANCEL_NOT_PUBLISHED_MESSAGE`, `CANCEL_SECTION_ID`, `cancelPath`. Puro: só imports de tipo de outras features. |
| `repo.ts` | SQL explícito: `markEventCancelled(tx, eventId)` (o primeiro `UPDATE` da seção 2, devolve `boolean`), `transitionTicketsOnCancel(tx, eventId)` (o segundo, devolve `{ refunded, cancelled }` a partir do `RETURNING status`), `countRefunded(db, eventId)`, `countCancelledTickets(db, eventId)`. |
| `cancel.ts` | `cancelEvent(organizerId, eventId)` (D1, D2, D4) com `withTransaction` e só o `tx` lá dentro. |
| `section.ts` | `cancelSection: ManagementSection` — `render({ eventId, organizerId, flash })` lê o evento e devolve o HTML da D7. |
| `views.ts` | `notFoundPage(user)` (mesma marcação do 404 da F02), `html(reply, status, body)` que termina em `\n`, `cancelSectionHtml(event, counts, flash?)`. |
| `routes.ts` | `POST /organizer/events/:id/cancel` com `onRequest: requireOrganizer` (seção 5). |

Migração: nenhuma (seção 2).
Testes: `tests/f06-units.test.ts` (só `model.ts`) e `tests/f06-cancellation.test.ts` (integração HTTP + banco + worker
+ API de parceiros + check-in).

## 5. Contratos HTTP

Entrada: corpo ignorado (vazio, com ou sem `Content-Type`); resposta `text/html; charset=utf-8`, terminada em `\n`.

| Método e rota | Entrada | Saída | Status |
|---|---|---|---|
| `POST /organizer/events/:id/cancel` | visitante | `Location: /login`; nada gravado | 302 |
| | participante | «Acesso restrito a organizadores» (F01); nada gravado | 403 |
| | organizador que não é o dono, ou id inexistente (qualquer corpo) | «Página não encontrada», corpo igual ao `GET /organizer/events/:id` da F02 nas mesmas condições; nada gravado | 404 |
| | dono; evento publicado | evento `cancelled` com `cancelled_at`; confirmados → `refunded`, pendentes → `cancelled`, na mesma transação; `Location: /organizer/events/<id>` | 303 |
| | dono; rascunho ou já cancelado | página de gestão com «Só evento publicado pode ser cancelado» na seção de cancelamento; nada gravado | 409 |

Efeitos observáveis depois do 303 (rotas das outras features, sem mudança nelas):

| Rota | Resposta para o evento cancelado |
|---|---|
| `GET /` | o evento não aparece |
| `GET /events/:id`, `POST /events/:id/purchase` (participante, qualquer cartão) | 404 «Evento indisponível para venda»; nenhuma linha nova |
| `GET /api/partner/events` | o evento não aparece |
| `POST /api/partner/events/:id/purchases` (corpo válido) | 404 `{"error":"event_not_available"}`; nenhuma linha nova |
| `GET /api/partner/tickets/:id` | `status` `refunded` (era confirmado) ou `cancelled` (era pendente); `checkedIn` preservado |
| `POST /organizer/events/:id/edit`, `/publish` | 409 «Evento cancelado não pode ser alterado»; nada muda |
| `POST /organizer/events/:id/checkin` | código do evento → «Evento cancelado»; código de outro evento → «Ingresso inválido para este evento» |
| `GET /me/tickets` | `Status: estornado` / `Status: cancelado` |
| `GET /organizer/events` | o evento com o rótulo `Cancelado` |

Seção de cancelamento, dentro de `<section id="secao-cancelamento">` (embrulho da F02), em toda página de gestão do dono:
1. `<h2>Cancelamento</h2>`
2. Só na resposta 409: `<p id="cancelamento-resultado" class="erro" role="alert"><strong>Só evento publicado pode ser cancelado</strong></p>`.
3. Conforme o status, uma das três (cada uma numa linha):
   - publicado: `<p>Cancelar é irreversível: o evento sai da vitrine e da API de parceiros, não vende mais e não pode ser
     editado nem republicado; os ingressos confirmados são estornados e os pendentes, cancelados.</p>` e
     `<form method="post" action="/organizer/events/<id>/cancel" onsubmit="return confirm('Cancelar este evento? Não dá para desfazer.')"><button>Cancelar evento</button></form>`;
   - rascunho: `<p>O cancelamento fica disponível depois que o evento é publicado.</p>`;
   - cancelado: `<p id="cancelamento-estado">Evento cancelado em DD/MM/AAAA HH:MM. Confirmados estornados: N; pendentes cancelados: M.</p>`.

Mensagens exatas:

| Situação | Mensagem |
|---|---|
| cancelar rascunho ou evento já cancelado | `Só evento publicado pode ser cancelado` |
| editar ou publicar evento cancelado (F02) | `Evento cancelado não pode ser alterado` |
| evento alheio ou inexistente | `Página não encontrada` |
| participante na rota (F01) | `Acesso restrito a organizadores` |
| título da seção e botão | `Cancelamento`, `Cancelar evento` |
| rascunho | `O cancelamento fica disponível depois que o evento é publicado.` |
| cancelado | `Evento cancelado em DD/MM/AAAA HH:MM. Confirmados estornados: N; pendentes cancelados: M.` |

## 6. Modelo de dados

Sem DDL: a F06 usa as colunas da F02 e da F03.
```sql
-- 020_events.sql (F02), já no main
status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
cancelled_at TIMESTAMPTZ,
CONSTRAINT events_cancelled_at_ck CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))

-- 030_tickets.sql (F03), já no main
status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
CONSTRAINT tickets_resolved_ck CHECK ((status IN ('pending', 'cancelled')) = (resolved_at IS NULL)),
CONSTRAINT tickets_checked_in_ck CHECK (checked_in_at IS NULL OR status IN ('confirmed', 'refunded'))
```

Consultas da F06:
- trava e dono: `lockOwnedEvent` da F02 (`SELECT ... FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`)
- evento: o primeiro `UPDATE` da seção 2
- ingressos: o segundo `UPDATE` da seção 2, com `RETURNING status`
- «Estornados»: `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status = 'refunded'`
- seção: `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status = 'cancelled'`

## 7. Estratégia de testes

`tests/f06-units.test.ts` (importa só `model.ts`):
- `canCancel`: só `published` → `true`.
- `ticketStatusOnCancel` para os cinco status (`confirmed → refunded`, `pending → cancelled`, `declined`, `cancelled`,
  `refunded` iguais).
- `CANCEL_NOT_PUBLISHED_MESSAGE` exata; `cancelPath('evt_x')` → `/organizer/events/evt_x/cancel`;
  `CANCEL_SECTION_ID` = `cancelamento`.

`tests/f06-cancellation.test.ts` (HTTP contra `APP_URL`, `redirect: 'manual'`, cookies das contas da seed; banco via
`DATABASE_URL`; worker real com `GATEWAY_DELAY_SCALE` dos gates; API com `X-Api-Key` = `PARTNER_API_KEY` do ambiente,
padrão `catraca-parceiro-dev`; nomes e e-mails com sufixo aleatório). Cada teste cria e publica o próprio evento pelas
rotas da F02 e compra pela vitrine (F03) e pela API (F04). Pendente estável = ingresso inserido no banco com
`payment_due_at = now() + interval '1 hour'` (o teste não pode parar o worker); resposta vencida «tardia» = ingresso
`pending` com `payment_due_at` no passado inserido logo antes do cancelamento.
- **F06-AC-02 / X-F06-F04-01:** evento com confirmados e pendentes da vitrine e da API e um recusado → `POST cancel`
  303 para a página de gestão; logo depois da resposta (sem espera): evento `cancelled` com `cancelled_at`;
  confirmados → `refunded` com `resolved_at` intacto, pendentes → `cancelled` com `resolved_at` nulo, recusado igual;
  `updated_at` de cada transicionado = `cancelled_at`; ocupadas = 0; `GET /api/partner/tickets` devolve `refunded` e
  `cancelled`; «Meus ingressos» mostra `estornado` e `cancelado`.
- **F06-AC-01 / X-F06-F02-01:** depois do cancelamento: fora da vitrine e da listagem da API; página do evento e compra
  na vitrine → 404 sem linha nova; compra pela API → 404 `event_not_available` sem linha nova; edição válida e
  publicação → 409 «Evento cancelado não pode ser alterado» com a linha intacta; segundo cancelamento → 409
  «Só evento publicado pode ser cancelado»; página de gestão sem «Salvar alterações», sem `/publish`, sem `/cancel` e
  com `id="cancelamento-estado"`.
- **F06-AC-03 / X-F06-F03-01:** pendentes com resposta futura (`approved` e `declined`) e pendentes com resposta já
  vencida (inseridos logo antes) → cancelamento → depois de `40 × escala + 2` s todos continuam `cancelled` com
  `resolved_at` nulo; um evento de controle no mesmo intervalo tem o seu pendente confirmado (o worker estava rodando).
- **Corrida com o worker (D3):** cinco rodadas, cada uma com 20 ingressos `pending` vencidos `now()` inseridos e o
  cancelamento disparado imediatamente → nenhum `pending` nem `confirmed` sobra; cada ingresso é `refunded` (com
  `resolved_at`), `cancelled` (sem `resolved_at`) ou `declined`; `refunded` só onde `gateway_outcome = 'approved'`.
- **Corrida com compras (D2):** três rodadas: 30 compras simultâneas (vitrine e API misturadas) num evento de lotação
  50 com o cancelamento disparado no meio → cada compra responde 303/202 ou 404; cada ingresso criado está `cancelled`
  ou `refunded` ou `declined`; nenhum `pending`/`confirmed`; nenhuma compra aceita depois do `cancelled_at`
  (`created_at <= cancelled_at` para todos).
- **Corrida entre cancelamentos e com edição:** 10 cancelamentos simultâneos → exatamente um 303 e nove 409; edição e
  cancelamento simultâneos → ou a edição commita antes (303 e a linha editada, depois cancelada) ou responde 409.
- **X-F06-F05-01:** confirmado com check-in feito antes, confirmado sem check-in, pendente → cancelamento → os três
  códigos dão «Evento cancelado» no check-in (nunca «Entrada liberada», «Ingresso já utilizado» nem «Ingresso não
  confirmado»); `checked_in_at` preservado no estornado e nenhum gravado depois; código de outro evento →
  «Ingresso inválido para este evento». Mais uma rodada com 10 check-ins simultâneos do confirmado sem check-in e o
  cancelamento no meio: cada resposta é «Entrada liberada» ou «Evento cancelado», no máximo uma liberada.
- **F06-AC-04:** o organizador B no evento de A (corpo vazio e sem `Content-Type`) e id inexistente → 404 com corpo
  igual ao `GET` da página de gestão de A por B; visitante → 302 `/login`; participante → 403; evento de A intacto;
  rascunho do dono → 409 com a mensagem e o rascunho intacto (`cancelled_at` nulo); página do rascunho sem formulário
  de cancelamento e com o texto do rascunho.

A F06 é provedora só de X-F07-F06-01, que fica no contrato da F07, usando `countRefunded` e o estado desta spec.
