# Spec: F03 Compra e vagas

Fonte: [PRD §6 F03](../../PRD.md), critérios F03-AC-01…06, X-F03-F01-01, X-F03-F02-01, X-F03-F02-02 e X-F03-F02-03;
regras R05, R06, R07, R08 e R09 do [brief](../../brief.md), mais o gateway simulado. Consome a F01
([../F01-contas/spec.md](../F01-contas/spec.md)) e a F02 ([../F02-eventos/spec.md](../F02-eventos/spec.md)) como
estão no `main`.

## 1. Visão técnica

F03 cria o ingresso. É a última feature da fundação (W3): F04, F05, F06 e F07 leem a tabela `tickets` e chamam o serviço
`purchaseTicket`, então o nome das colunas, os status e a assinatura do serviço precisam ficar estáveis.

Fluxos:
- `GET /events/:id` (página do evento, pública): nome, data, local, preço e vagas disponíveis; formulário de compra para
  o participante logado, ou «Ingressos esgotados» no lugar do formulário quando não há vaga. Evento em rascunho,
  cancelado ou inexistente → 404 «Evento indisponível para venda», sem nenhum dado do evento.
- `POST /events/:id/purchase` (participante): valida o cartão, trava a linha do evento, confere que está à venda, conta
  pendentes + confirmados, grava o ingresso `pending` com o preço vigente, o código único e a resposta do gateway já
  sorteada (`gateway_outcome`, `payment_due_at`), e responde 303 para «Meus ingressos» na hora, sem esperar o gateway (R06).
- Worker (`workerTick`): a cada `WORKER_INTERVAL_MS` (200 ms) aplica as respostas vencidas com
  `UPDATE ... WHERE status = 'pending'`: `approved` → `confirmed`, `declined` → `declined` (R08). Nada de `setTimeout`:
  a resposta fica no banco, então reiniciar o worker não a perde (F03-AC-06).
- `GET /me/tickets` (participante): «Meus ingressos», uma linha por ingresso com o evento, o rótulo do status e o código (R09).
- Gancho de lotação da F02: no carregamento do módulo, a F03 registra a contagem de vagas ocupadas (pendentes +
  confirmados, R05); a partir daí a vitrine da F02 mostra as vagas reais e a edição da F02 recusa lotação abaixo das
  ocupadas (X-F03-F02-03).

## 2. Impacto na arquitetura

### Consome
- **F01** (`src/features/f01-accounts/index.js`): `requireParticipant` (`onRequest` de `POST /events/:id/purchase` e
  `GET /me/tickets`: visitante → 302 `/login`, organizador → 403 «Acesso restrito a participantes»), `sessionUser`
  (comprador), `getSessionUser` (página pública do evento: decide entre formulário, «Entre para comprar» e o aviso para
  organizador), `normalizeEmail` (e-mail do comprador). Tabela `users(id)` para `tickets.buyer_user_id`.
- **F02** (`src/features/f02-events/index.js`): `lockEvent(tx, id)` (trava da compra, R07), `getEvent` (página do
  evento), `isOnSale` (R02), `availableSeats(event, occupied)` (R05), `registerOccupiedSeatsCounter` (gancho D3 da F02),
  `countOccupiedSeats`, `formatCents`, `formatStartsAt`, `EventRecord`. Tabela `events(id)` para `tickets.event_id`.
- **Fundação:** `pool`, `withTransaction`, `Db`, `Tx`; `config.gatewayDelayScale` e `config.workerIntervalMs` (só em
  `purchase.ts`, via `src/config.ts`); `layout`, `esc`; `FeatureModule.register`, `FeatureModule.workerTick` (o
  `src/worker.ts` já chama o `workerTick` de cada feature em laço); `gen_random_bytes` do `pgcrypto`.

### Provê (API pública, tudo exportado de `src/features/f03-purchase/index.ts`)
| Nome | Assinatura | Usado por |
|---|---|---|
| `TicketStatus` | `'pending' \| 'confirmed' \| 'declined' \| 'cancelled' \| 'refunded'` | F04, F05, F06, F07 |
| `TicketChannel` | `'showcase' \| 'partner'` | F04, F07 |
| `TicketRecord` | `{ id: string; eventId: string; code: string; status: TicketStatus; channel: TicketChannel; buyerUserId: string \| null; buyerEmail: string; priceCents: number; checkedInAt: Date \| null; createdAt: Date; resolvedAt: Date \| null }` | F04, F05, F06, F07 |
| `purchaseTicket` | `(input: { eventId: string; buyer: { userId: string \| null; email: string }; cardNumber: string; channel: TicketChannel }) => Promise<PurchaseResult>` | F03 (vitrine), F04 (API) |
| `PurchaseResult` | `{ ok: true; ticket: TicketRecord } \| { ok: false; error: 'invalid_card' \| 'event_not_available' \| 'sold_out' }` — verificados nessa ordem (a mesma do brief para a API) | F04 |
| `isValidCardNumber` | `(raw: unknown) => boolean` — string com exatamente 16 dígitos ASCII, depois de tirar espaços só das pontas | F04 (monta o 422 `invalid_request` junto com o e-mail antes de chamar o serviço) |
| `occupiedSeats` | `(db: Db \| Tx, eventId: string) => Promise<number>` — pendentes + confirmados (R05); é o contador registrado na F02 | F04, F07 (ou `countOccupiedSeats` da F02, que dá o mesmo número) |
| `getTicket` | `(ticketId: string, db?: Db \| Tx) => Promise<TicketRecord \| null>` | F04 (`GET /api/partner/tickets/{id}`) |
| `findTicketByCode` | `(code: string, db?: Db \| Tx) => Promise<TicketRecord \| null>` — código normalizado com `trim` + maiúsculas | F05 (check-in) |
| `ticketStatusLabel` | `(status: TicketStatus) => string` — `pendente`, `confirmado`, `recusado`, `cancelado`, `estornado` (rótulos do brief) | F05, F06, F07 |
| `SOLD_OUT_MESSAGE` | `'Ingressos esgotados'` | F04 (não usa; a API responde `sold_out`), telas |
| `applyDueGatewayResponses` | `(db: Db, limit?: number) => Promise<number>` — o passo do worker (seção 3, D6) | F06 (só como referência do contrato de transição) |

Uso esperado:
```ts
// F04: compra pela API, depois de conferir chave, e-mail e cartão (422) na ordem do brief
const result = await purchaseTicket({ eventId, buyer: { userId: null, email: buyerEmail }, cardNumber, channel: 'partner' });
if (!result.ok) /* 'event_not_available' → 404, 'sold_out' → 409 */;
else reply.code(202).send({ ticketId: result.ticket.id, code: result.ticket.code, status: result.ticket.status });

// F05: check-in
const ticket = await findTicketByCode(code); // null ou ticket.eventId !== eventId → «Ingresso inválido para este evento»
```

### Contrato da tabela `tickets` com as features seguintes
A tabela é da F03, mas F05 e F06 gravam nela, cada uma só a própria transição e sempre condicional:
- **F05** grava só `checked_in_at` (`UPDATE tickets SET checked_in_at = now() WHERE id = $1 AND status = 'confirmed' AND checked_in_at IS NULL`).
  A coluna nasce aqui, nula e sem escritor na F03 (D9).
- **F06**, depois de travar a linha do evento, transiciona numa única instrução:
  `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END, updated_at = now() WHERE event_id = $1 AND status IN ('pending', 'confirmed')`.
  Assim o worker (que só muda `pending`) nunca desfaz o cancelamento, e uma resposta aplicada no mesmo instante é
  reavaliada pelo PostgreSQL (READ COMMITTED) e vira `refunded` (D6, D7).
- **F04/F07** só leem.

### Rotas
`GET /events/:id`, `POST /events/:id/purchase`, `GET /me/tickets`. A vitrine `GET /` continua da F02 (já aponta para
`/events/:id` e mostra as vagas pelo gancho). O link «Meus ingressos» do participante já está no `layout()` da fundação.

### Tabelas
`tickets` (migração `030_tickets.sql`).

### Fora da pasta da feature
Nada. F03 não edita `src/features/index.ts`, `types.ts`, `app.ts`, `worker.ts` nem as pastas da F01 e da F02: o
gancho de lotação e o `workerTick` já existem para isso.

## 3. Decisões técnicas

**D1. Lotação garantida pela trava da linha do evento (R07).** `purchaseTicket` roda numa transação:
`lockEvent(tx, eventId)` (`SELECT ... FROM events WHERE id = $1 FOR UPDATE`) → `null` ou `!isOnSale` →
`event_not_available` → `occupiedSeats(tx, eventId)` → `occupied >= capacity` → `sold_out` → `INSERT` do ingresso →
`COMMIT`. A trava serializa todas as compras do mesmo evento (vitrine e API, porque as duas passam pelo mesmo serviço) e
também a edição de lotação e preço da F02 e o cancelamento da F06, que travam a mesma linha primeiro (ordem evento →
ingressos). Com a contagem feita depois da trava, nenhuma compra conta sobre um estado velho, então as ocupadas nunca
passam da lotação. Dentro da transação tudo usa o `tx`, nunca o `pool`: 30 compras paradas na trava seguram conexões,
e uma consulta pelo `pool` lá dentro esgotaria o pool (`max: 20`) e travaria tudo. *Descartado:* contador
`seats_taken` na tabela `events` com `UPDATE ... WHERE seats_taken < capacity` (dois lugares guardando o mesmo número, a
F02 e a F06 teriam de mantê-lo, e recusa/cancelamento precisariam decrementar); isolamento `SERIALIZABLE` com retry
(falhas de serialização viram 500 se o retry falhar, e prova mais difícil); advisory lock por evento (não serializa
com a edição da F02, que trava a linha).

**D2. Ordem dos erros da compra: cartão → evento → vaga.** É a ordem do brief para a API (422 → 404 → 409) e o serviço é
o mesmo para os dois canais. Na vitrine, o cartão inválido num evento que não está à venda responde o 404 do evento
(não há formulário para corrigir o cartão): a rota, ao receber `invalid_card`, carrega o evento e, se ele não está à
venda, devolve o 404. Cartão inválido nunca abre transação nem grava linha (F03-AC-05). *Descartado:* conferir o evento
antes do cartão também no serviço (quebraria a ordem fixa da API da F04).

**D3. Cartão: exatamente 16 dígitos.** `isValidCardNumber` aceita `string` que, depois de `trim()`, casa com
`^[0-9]{16}$`. Espaços ou hífens no meio, letras, 15 ou 17 dígitos, campo vazio ou ausente → `invalid_card` com
«Número do cartão precisa ter 16 dígitos». O banco guarda só os 4 últimos dígitos (`card_last4`), o suficiente para o
sorteio e para o contrato conferir os tempos; o número completo não é persistido nem registrado em log. *Descartado:*
aceitar `4000 0000 0000 0001` (o brief fala em 16 dígitos; uma regra só vale para vitrine e API).

**D4. Gateway simulado: a resposta é sorteada na compra e persistida.** `drawGatewayResponse(last4, random, scale)`
(puro) devolve `{ outcome, delaySeconds }`:

| Final | `outcome` | Faixa do brief | `delaySeconds` (antes da escala) |
|---|---|---|---|
| `0001` | `approved` | 2–5 s | uniforme em [2, 4,5] |
| `0002` | `declined` | 2–5 s | uniforme em [2, 4,5] |
| `0003` | `approved` | 30–40 s | uniforme em [30, 39,5] |
| `0004` | `declined` | 30–40 s | uniforme em [30, 39,5] |
| outro | `declined` | 2–5 s | uniforme em [2, 4,5] |

O topo da faixa sorteada fica 0,5 s abaixo do máximo do brief para o worker (intervalo de 200 ms) aplicar a resposta
dentro da faixa: o que o participante observa (o status mudar) acontece entre o mínimo e o máximo. `delaySeconds` é
multiplicado por `config.gatewayDelayScale` (1 no produto e no avaliador; 0,1 nos gates). A compra grava
`gateway_outcome` e `payment_due_at = now() + make_interval(secs => $delay)` — o relógio é o do banco, o mesmo que o
worker usa para achar as respostas vencidas, então app e worker nunca discordam da hora. *Descartado:* `setTimeout` no
app (proibido no AGENTS.md; reiniciar perde a resposta e a resposta escaparia de qualquer trava); fila externa
(serviço novo no Compose sem ganho).

**D5. Código do ingresso: 8 caracteres de um alfabeto sem ambíguos.** `A–Z` sem `I` e `O`, mais `2–9` (32 símbolos,
regex `^[A-HJ-NP-Z2-9]{8}$`, como `K7Q2M9XA` do brief), gerado com `crypto.randomInt`. Unicidade por `UNIQUE (code)`;
o `INSERT ... ON CONFLICT (code) DO NOTHING RETURNING ...` tenta de novo com outro código (até 5 vezes) sem abortar a
transação. 32⁸ ≈ 10¹² códigos: colisão é rara e nunca vira erro. O código não revela o id nem a ordem das compras.
*Descartado:* código derivado do id (previsível) e `SAVEPOINT` por tentativa (mais idas ao banco para nada).

**D6. Worker: transição condicional numa instrução, sem travar o evento.**
```sql
UPDATE tickets t
   SET status = CASE t.gateway_outcome WHEN 'approved' THEN 'confirmed' ELSE 'declined' END,
       resolved_at = now(), updated_at = now()
 WHERE t.id IN (SELECT id FROM tickets
                 WHERE status = 'pending' AND payment_due_at <= now()
                 ORDER BY payment_due_at LIMIT $1
                 FOR UPDATE SKIP LOCKED)
   AND t.status = 'pending'
```
`WHERE status = 'pending'` garante que a resposta só muda ingresso pendente (F03-AC-06, base do R11 na F06) e que cada
resposta é aplicada uma vez. `SKIP LOCKED` faz o worker pular ingressos que o cancelamento da F06 travou, sem esperar;
o worker não trava a linha do evento, então não há ciclo com a ordem evento → ingressos de compra e cancelamento. A
resposta vencida enquanto o worker estava parado continua no banco e é aplicada no primeiro passo depois que ele volta
(F03-AC-06). Recusa libera a vaga só por deixar de ser `pending`: a contagem de R05 olha o status (R08). *Descartado:*
`LISTEN/NOTIFY` com timer (perde o aviso se o worker estiver fora) e um `SELECT` seguido de `UPDATE` por id (duas
idas e janela entre elas).

**D7. Vagas ocupadas = `count(*) WHERE status IN ('pending', 'confirmed')`.** Recusados, cancelados e estornados não
ocupam (R05, R08). A F03 registra essa contagem no gancho da F02 (`registerOccupiedSeatsCounter(occupiedSeats)`) na
avaliação de `index.ts`; daí a vitrine da F02 e a edição de lotação (que já conta dentro da transação com o evento
travado) passam a usar ingressos reais. Disponíveis = `availableSeats(event, occupied)` da F02 (cancelado → 0). Índice
`(event_id, status)` mantém a contagem barata. *Descartado:* a F03 recalcular a vitrine (é da F02).

**D8. Preço pago gravado no ingresso (R03).** O `INSERT` copia `event.priceCents` da linha travada para
`tickets.price_cents`; a edição de preço da F02 trava a mesma linha, então cada compra leva o preço vigente no instante
dela e nenhuma mudança posterior a altera (X-F03-F02-02). A receita da F07 soma `tickets.price_cents`.

**D9. Colunas para as features seguintes nascem aqui.** `channel` (`showcase` | `partner`), `buyer_user_id` (nulo na
API), `buyer_email` e `checked_in_at` (nulo; só a F05 escreve). F04 e F05 rodam em paralelo (W4): se a F05 criasse
`checked_in_at` na migração 050, a F04 não poderia ler `checkedIn` na própria branch. Com a coluna na 030, as duas leem
e escrevem sobre o mesmo esquema sem migração cruzada. *Descartado:* a F05 criar a coluna (bloqueia a F04) e uma tabela
`checkins` à parte (a F04 e a F07 teriam de juntar duas tabelas de features diferentes).

**D10. CHECKs de coerência no banco.** `(channel = 'showcase') = (buyer_user_id IS NOT NULL)`;
`(status IN ('pending', 'cancelled')) = (resolved_at IS NULL)` (confirmado, recusado e estornado passaram pelo gateway;
pendente e cancelado não); `checked_in_at IS NULL OR status IN ('confirmed', 'refunded')`; `payment_due_at > created_at`.
Um erro de outra feature vira violação de restrição, não dado incoerente no painel.

**D11. Página do evento fora de venda é 404 sem dados.** Rascunho, cancelado e id inexistente dão a mesma página
«Evento indisponível para venda», que não ecoa id, nome nem caminho: o corpo é igual nos três casos para a mesma sessão,
e um rascunho não vaza pela vitrine (X-F03-F02-01, R02). *Descartado:* mostrar o evento cancelado com aviso (a F06 tira o
evento da vitrine; a página continuaria expondo dados de um evento fora de venda).

**D12. Status HTTP da vitrine:** compra aceita → 303 `Location: /me/tickets` (POST/redirect/GET; o ingresso aparece
pendente); cartão inválido → 422 com a página do evento e a mensagem; sem vaga → 409 com a página do evento mostrando
«Ingressos esgotados» no lugar do formulário e como resposta à tentativa; evento fora de venda → 404. As guardas da F01
rodam antes (`onRequest`), então visitante recebe 302 `/login` e organizador 403 mesmo com corpo inválido.

**D13. Uma linha de HTML por ingresso** em «Meus ingressos» (`<li id="ticket-<id>">` sem quebra interna), como na
vitrine da F02 (D11 de lá): legível por `grep` no contrato. O rótulo do status aparece exatamente como no brief
(`pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`), prefixado por `Status: `.

**D14. Sem seed de ingressos.** Cada item do contrato e cada teste cria o próprio evento e compra os próprios ingressos.

## 4. Componentes

Pasta `src/features/f03-purchase/`:

| Arquivo | Conteúdo |
|---|---|
| `index.ts` | `feature: FeatureModule` (`id: 'F03'`, `register`, `workerTick: (db) => applyDueGatewayResponses(db).then(() => undefined)`); `registerOccupiedSeatsCounter(occupiedSeats)` no topo do módulo; reexporta a API pública da seção 2. |
| `model.ts` | `TicketStatus`, `TicketChannel`, `TicketRecord`, `PurchaseResult`, `ticketStatusLabel`, `isValidCardNumber`, `cardLast4`, `TICKET_CODE_ALPHABET`, `TICKET_CODE_RE`, `generateTicketCode(randomInt)`, `normalizeTicketCode`, mensagens (`CARD_INVALID_MESSAGE`, `SOLD_OUT_MESSAGE`, `EVENT_UNAVAILABLE_MESSAGE`). Puro. |
| `gateway.ts` | `GatewayOutcome = 'approved' \| 'declined'`, `GATEWAY_RULES` (tabela da D4), `drawGatewayResponse(last4, random: () => number, scale: number)`. Puro. |
| `repo.ts` | SQL explícito: `occupiedSeats`, `insertTicket` (com `ON CONFLICT (code) DO NOTHING`), `getTicket`, `findTicketByCode`, `listTicketsByBuyer` (com nome e início do evento), `applyDueGatewayResponses`; `toRecord(row)`. |
| `purchase.ts` | `purchaseTicket` (D1, D2, D4, D5, D8): único arquivo da F03 que lê `config` (`gatewayDelayScale`). |
| `views.ts` | HTML com `layout()`: página do evento, página 404 «Evento indisponível para venda», «Meus ingressos». |
| `routes.ts` | Rotas da seção 5; `html(reply, status, body)` local que termina a página com `\n`. |

Migração: `src/db/migrations/030_tickets.sql`.
Testes: `tests/f03-units.test.ts` (módulos puros) e `tests/f03-purchase.test.ts` (integração HTTP + banco + worker).

## 5. Contratos HTTP

Entradas `application/x-www-form-urlencoded`; respostas `text/html; charset=utf-8`, terminadas em `\n`.

| Método e rota | Entrada | Saída | Status |
|---|---|---|---|
| `GET /events/:id` | evento à venda (publicado); qualquer sessão | página do evento (abaixo) | 200 |
| | rascunho, cancelado ou inexistente | página «Evento indisponível para venda», sem dado do evento | 404 |
| `POST /events/:id/purchase` | visitante | `Location: /login` (nenhuma linha) | 302 |
| | organizador | página com «Acesso restrito a participantes» (nenhuma linha) | 403 |
| | participante; `cardNumber` com 16 dígitos; evento à venda com vaga | ingresso `pending` do participante; `Location: /me/tickets` | 303 |
| | participante; `cardNumber` faltando ou sem 16 dígitos; evento à venda | página do evento com «Número do cartão precisa ter 16 dígitos»; nenhuma linha | 422 |
| | participante; evento rascunho, cancelado ou inexistente (qualquer cartão) | «Evento indisponível para venda»; nenhuma linha | 404 |
| | participante; sem vaga | página do evento com «Ingressos esgotados» no lugar do formulário; nenhuma linha | 409 |
| `GET /me/tickets` | participante | «Meus ingressos» (abaixo) | 200 |
| | visitante | `Location: /login` | 302 |
| | organizador | «Acesso restrito a participantes» | 403 |

Campos extras no corpo da compra (`eventId`, `price`, `status`, `channel`, `buyer_user_id`) são ignorados: o evento vem
da URL, o preço da linha travada, o comprador da sessão.

Página do evento (`GET /events/:id`, e corpo dos 409/422), na ordem:
1. Título = nome do evento.
2. `<p>Início: DD/MM/AAAA HH:MM</p>`, `<p>Local: …</p>`, `<p>Preço: R$ x,yy</p>`.
3. Mensagem da tentativa, quando houver: `<p class="erro" role="alert"><strong>…</strong></p>` (422: «Número do cartão
   precisa ter 16 dígitos»; 409: «Ingressos esgotados»).
4. Com vaga: `<p>Vagas disponíveis: N</p>` e
   - participante: `<form method="post" action="/events/<id>/purchase">` com `<input type="text" name="cardNumber"
     inputmode="numeric" maxlength="16" required>` e botão «Comprar ingresso» (o número digitado nunca volta no HTML);
   - visitante: `<p><a href="/login">Entre para comprar</a></p>`;
   - organizador: `<p>Compras são feitas com uma conta de participante</p>`.
5. Sem vaga: `<p><strong>Ingressos esgotados</strong></p>` no lugar das vagas e do formulário, para qualquer sessão.
6. Link «Voltar à vitrine» (`/`).

«Meus ingressos» (`GET /me/tickets`): título «Meus ingressos»; um `<li id="ticket-<tkt_id>">` por ingresso do
participante logado (só `buyer_user_id = sessão`), mais recente primeiro, numa linha:
`<nome do evento> · DD/MM/AAAA HH:MM · Status: <rótulo> · Código: <código> · R$ x,yy` (preço pago). Sem ingressos →
`<p>Você ainda não comprou ingressos</p>`.

Mensagens exatas:

| Situação | Mensagem |
|---|---|
| cartão faltando, vazio ou sem exatamente 16 dígitos | `Número do cartão precisa ter 16 dígitos` |
| sem vaga (no lugar do formulário e como resposta à compra) | `Ingressos esgotados` |
| evento rascunho, cancelado ou inexistente | `Evento indisponível para venda` |
| visitante na página do evento | `Entre para comprar` |
| organizador na página do evento | `Compras são feitas com uma conta de participante` |
| organizador em rota de participante (F01) | `Acesso restrito a participantes` |
| «Meus ingressos» vazio | `Você ainda não comprou ingressos` |
| rótulos de status | `pendente`, `confirmado`, `recusado`, `cancelado`, `estornado` |

## 6. Modelo de dados

```sql
-- 030_tickets.sql
CREATE TABLE tickets (
  id              TEXT PRIMARY KEY DEFAULT ('tkt_' || encode(gen_random_bytes(6), 'hex')),
  event_id        TEXT NOT NULL REFERENCES events(id),
  code            TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  channel         TEXT NOT NULL CHECK (channel IN ('showcase', 'partner')),
  buyer_user_id   UUID REFERENCES users(id),
  buyer_email     TEXT NOT NULL CHECK (buyer_email = lower(btrim(buyer_email)) AND position('@' IN buyer_email) > 1),
  price_cents     INTEGER NOT NULL CHECK (price_cents > 0),
  card_last4      TEXT NOT NULL CHECK (card_last4 ~ '^[0-9]{4}$'),
  gateway_outcome TEXT NOT NULL CHECK (gateway_outcome IN ('approved', 'declined')),
  payment_due_at  TIMESTAMPTZ NOT NULL,
  resolved_at     TIMESTAMPTZ,
  checked_in_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tickets_channel_buyer_ck CHECK ((channel = 'showcase') = (buyer_user_id IS NOT NULL)),
  CONSTRAINT tickets_resolved_ck CHECK ((status IN ('pending', 'cancelled')) = (resolved_at IS NULL)),
  CONSTRAINT tickets_checked_in_ck CHECK (checked_in_at IS NULL OR status IN ('confirmed', 'refunded')),
  CONSTRAINT tickets_due_ck CHECK (payment_due_at > created_at)
);
CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_due_idx ON tickets (payment_due_at) WHERE status = 'pending';
CREATE INDEX tickets_buyer_idx ON tickets (buyer_user_id, created_at DESC) WHERE buyer_user_id IS NOT NULL;
```

Consultas principais:
- ocupadas: `SELECT count(*) AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`
- compra (dentro da transação, depois do `lockEvent`):
  `INSERT INTO tickets (event_id, code, channel, buyer_user_id, buyer_email, price_cents, card_last4, gateway_outcome, payment_due_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(secs => $9)) ON CONFLICT (code) DO NOTHING RETURNING *`
- worker: o `UPDATE` da D6, com `LIMIT 200`
- «Meus ingressos»: `SELECT t.*, e.name AS event_name, e.starts_at AS event_starts_at FROM tickets t JOIN events e ON e.id = t.event_id WHERE t.buyer_user_id = $1 ORDER BY t.created_at DESC, t.id`
- por id / por código: `SELECT * FROM tickets WHERE id = $1` / `WHERE code = $1`

## 7. Estratégia de testes

`tests/f03-units.test.ts` (importa só `model.ts` e `gateway.ts`, que não tocam `config`/`pool`):
- `isValidCardNumber`: aceita `4000000000000001` e `' 4000000000000001 '`; recusa 15 e 17 dígitos,
  `4000 0000 0000 0001`, `4000-0000-0000-0001`, `400000000000000A`, vazio, `undefined`, número (não string).
- `drawGatewayResponse` com `random` fixo em 0 e em 0,999…: `0001` → `approved` em [2; 4,5]; `0002` → `declined` em
  [2; 4,5]; `0003` → `approved` em [30; 39,5]; `0004` → `declined` em [30; 39,5]; `0009` e `1234` → `declined` em
  [2; 4,5]; `scale` 0,1 multiplica o atraso.
- `generateTicketCode`: 8 caracteres casando `^[A-HJ-NP-Z2-9]{8}$` para 10 000 sorteios; `random` fixo dá código fixo.
  `normalizeTicketCode(' k7q2m9xa ')` → `K7Q2M9XA`.
- `ticketStatusLabel` para os cinco status.

`tests/f03-purchase.test.ts` (HTTP contra `APP_URL`, `redirect: 'manual'`, cookie montado à mão a partir do login das
contas da seed e de participantes cadastrados no teste; banco via `DATABASE_URL`; worker real do projeto efêmero com
`GATEWAY_DELAY_SCALE` lido do ambiente — 0,1 nos gates; nomes e e-mails com sufixo aleatório por execução). Cada teste
cria e publica o próprio evento pelas rotas da F02.
- **F03-AC-01:** compra `0001` → 303 `/me/tickets` em menos de 1 s; linha `pending` com `channel = 'showcase'`,
  `buyer_user_id` do participante, código no formato; «Meus ingressos» mostra nome, `Status: pendente` e o código; depois
  de `5 × escala + 1` s, `Status: confirmado` e `resolved_at − created_at` entre `2 × escala` e `5 × escala`.
- **F03-AC-02:** lotação 1, compra `0002` pendente → vitrine e página do evento com «Ingressos esgotados», segunda
  compra 409; depois da recusa → `declined`, «Vagas disponíveis: 1», nova compra 303.
- **F03-AC-03:** lotação 1 confirmada → página sem formulário e com «Ingressos esgotados»; compra → 409, uma linha só.
- **F03-AC-04:** cinco rodadas, cada uma num evento novo de lotação 5, de 30 compras simultâneas (`Promise.all`) →
  exatamente 5 × 303 e 25 × 409, 5 linhas, ocupadas = 5. Mais uma rodada mista no mesmo instante (vitrine) com uma
  edição de lotação 5 → 3 concorrente: ou a edição dá 303 e há exatamente 3 ingressos, ou dá 409 e há exatamente 5.
- **F03-AC-05:** os cinco finais (`0001`, `0002`, `0003`, `0004`, `0009`) produzem `gateway_outcome` e
  `payment_due_at − created_at` nas faixas da D4 multiplicadas pela escala, e o status final esperado; cartões
  inválidos (15, 17, com espaço, com letra, vazio, ausente) → 422 com a mensagem e nenhuma linha; cartão inválido em
  rascunho → 404.
- **F03-AC-06:** ingresso posto em `cancelled` direto no banco antes da resposta (simula a F06) continua `cancelled`
  com `resolved_at` nulo depois do vencimento; ingresso confirmado mantém `resolved_at` em passos seguintes; ingresso
  inserido com `payment_due_at` já vencido (simula resposta vencida com o worker parado) é aplicado no passo seguinte.
- **X-F03-F01-01:** participante cadastrado no teste compra; o ingresso aparece nos «Meus ingressos» dele e não nos do
  participante da seed; visitante 302 `/login` em `/me/tickets` e na compra; organizador 403 «Acesso restrito a
  participantes» nos dois; nenhuma linha de visitante ou organizador.
- **X-F03-F02-01:** rascunho fora da vitrine, `GET /events/:id` 404 «Evento indisponível para venda» com corpo igual ao
  de um id inexistente, compra 404 sem linha; depois de publicar, compra 303; evento posto em `cancelled` no banco → 404
  na página e na compra.
- **X-F03-F02-02:** compra a R$ 150,00, preço editado para R$ 99,90, nova compra → `price_cents` 15000 e 9990, e
  «Meus ingressos» mostra os dois preços.
- **X-F03-F02-03:** com ingressos pendentes, editar a lotação para menos que as ocupadas → 409 com
  «A lotação não pode ser menor que as vagas ocupadas (N)» e lotação intacta; igual às ocupadas e maior → 303; depois da
  recusa, a mesma redução passa; e a rodada concorrente do F03-AC-04 (edição + 30 compras) nunca termina com ocupadas
  acima da lotação gravada.

Os critérios em que a F03 é provedora (X-F04-F03-*, X-F05-F03-01, X-F06-F03-01, X-F07-F03-01) ficam nos contratos das
consumidoras, usando `purchaseTicket`, `getTicket`, `findTicketByCode`, a tabela `tickets` e o worker desta spec.
