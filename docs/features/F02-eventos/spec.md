# Spec: F02 Eventos e gestão

Fonte: [PRD §6 F02](../../PRD.md), critérios F02-AC-01…05 e X-F02-F01-01; regras R01, R02, R03, R04 e R13 do
[brief](../../brief.md). Consome a F01 como descrita em [../F01-contas/spec.md](../F01-contas/spec.md).

## 1. Visão técnica

F02 cria o evento (sempre rascunho), a lista «Meus eventos» do organizador, a página de gestão com endereço próprio
(`/organizer/events/:id`), a edição, a publicação e a vitrine pública `/` com os eventos à venda. É a wave W2: tudo
o que vende, faz check-in, cancela ou conta depende da tabela `events` e das funções que ela exporta.

Fluxos:
- `GET /organizer/events` → lista só os eventos do organizador logado, com link para a página de gestão de cada um e
  para «Novo evento».
- `GET /organizer/events/new` → formulário; `POST /organizer/events` valida, grava um **rascunho** do organizador logado e
  redireciona para a página de gestão.
- `GET /organizer/events/:id` → página de gestão: dados do evento, formulário de edição, botão Publicar (só em rascunho)
  e, abaixo, as seções registradas por F05, F06 e F07 (`ManagementSection`).
- `POST /organizer/events/:id/edit` → valida e grava; `POST /organizer/events/:id/publish` → rascunho vira publicado.
- `GET /` (vitrine, sem login) → eventos publicados (não cancelados), com nome, data, local, preço e vagas disponíveis,
  cada um com link para `/events/:id` (página do evento e compra, da F03).
- Evento de outro organizador ou inexistente → 404 «Página não encontrada», sem nenhum dado do evento (R13).

## 2. Impacto na arquitetura

### Consome
- **F01** (de `src/features/f01-accounts/index.js`): `requireOrganizer` (hook `onRequest` em toda rota `/organizer/...`),
  `sessionUser(request)` (id do organizador), `getSessionUser(request)` (nav da vitrine), `SessionUser`,
  `SESSION_COOKIE` e `SEED_ACCOUNTS` (só nos testes, via HTTP e e-mail). Tabela `users(id)` para `events.organizer_id`.
- **Fundação:** `pool`, `withTransaction`, `Db`, `Tx` (`src/db/pool.ts`); `layout`, `esc` (`src/http/html.ts`);
  `FeatureModule`, `ManagementSection` (`src/features/types.ts`); `managementSections()` (`src/features/index.ts`, só
  leitura, chamado na hora da requisição — o import circular `index.ts → f02 → index.ts` é seguro porque nada é lido
  durante a avaliação do módulo); `gen_random_bytes` do `pgcrypto` (`000_foundation.sql`).

### Provê (API pública, tudo exportado de `src/features/f02-events/index.ts`)
| Nome | Assinatura | Usado por |
|---|---|---|
| `EventStatus` | `'draft' \| 'published' \| 'cancelled'` | todas |
| `EventRecord` | `{ id: string; organizerId: string; name: string; startsAt: Date; venue: string; capacity: number; priceCents: number; status: EventStatus; createdAt: Date; publishedAt: Date \| null; cancelledAt: Date \| null }` | todas |
| `loadOwnedEvent` | `(organizerId: string, eventId: string, db?: Db \| Tx) => Promise<EventRecord \| null>` — `null` se não existe ou é de outro dono | F05, F06, F07 |
| `lockOwnedEvent` | `(tx: Tx, organizerId: string, eventId: string) => Promise<EventRecord \| null>` — igual, com `FOR UPDATE` | F06 (cancelamento trava o evento antes dos ingressos) |
| `getEvent` | `(eventId: string, db?: Db \| Tx) => Promise<EventRecord \| null>` — sem filtro de dono | F03, F04 |
| `lockEvent` | `(tx: Tx, eventId: string) => Promise<EventRecord \| null>` — `SELECT ... FOR UPDATE` da linha do evento | F03 (compra, R07), F06 |
| `listOnSaleEvents` | `(db?: Db \| Tx) => Promise<EventRecord[]>` — `status = 'published'`, ordem `starts_at, id` | F04 (`GET /api/partner/events`) |
| `isOnSale` | `(event: EventRecord) => boolean` — `status === 'published'` | F03, F04 |
| `availableSeats` | `(event: Pick<EventRecord, 'capacity' \| 'status'>, occupied: number) => number` — `cancelled` → 0; senão `max(capacity − occupied, 0)` (R05) | F03, F04, F07 |
| `registerOccupiedSeatsCounter` | `(fn: OccupiedSeatsCounter) => void` — gancho da lotação; `OccupiedSeatsCounter = (db: Db \| Tx, eventId: string) => Promise<number>` | F03 (registra a contagem pendentes + confirmados) |
| `countOccupiedSeats` | `(db: Db \| Tx, eventId: string) => Promise<number>` — chama o contador registrado; sem registro, 0 | F02 (edição, vitrine), F04, F07 |
| `managementPath` | `(eventId: string) => string` — `/organizer/events/${eventId}` | F05, F06, F07 |
| `renderManagementPage` | `(request: FastifyRequest, reply: FastifyReply, event: EventRecord, opts?: { status?: number; flash?: { section: string; message: string }; formErrors?: Record<string, string>; formValues?: Record<string, string> }) => FastifyReply` | F05, F06 (respondem ao POST com a página e a mensagem na própria seção) |
| `formatCents` | `(cents: number) => string` — `15000` → `R$ 150,00`; `123456` → `R$ 1.234,56` | F03, F07 |
| `formatStartsAt` | `(date: Date) => string` — `DD/MM/AAAA HH:MM` em `America/Sao_Paulo` | F03 |
| `toApiStartsAt` | `(date: Date) => string` — ISO 8601 com offset, ex.: `2026-12-05T21:00:00-03:00` | F04 |
| `statusLabel` | `(status: EventStatus) => string` — `Rascunho`, `Publicado`, `Cancelado` | F06 |
| `EVENT_CANCELLED_MESSAGE` | `'Evento cancelado não pode ser alterado'` | F06 (mesma mensagem no próprio contrato) |

Uso esperado:
```ts
// F03: registra a contagem de R05 uma vez, no carregamento do módulo
import { registerOccupiedSeatsCounter, lockEvent, isOnSale } from '../f02-events/index.js';
registerOccupiedSeatsCounter(async (db, eventId) =>
  (await db.query<{ n: number }>("SELECT count(*) AS n FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')", [eventId])).rows[0].n);

// F05/F06/F07: dentro de uma seção ou rota da área do organizador
const event = await loadOwnedEvent(organizerId, eventId); // null → 404
```

### Rotas
`GET /`, `GET /organizer/events`, `GET /organizer/events/new`, `POST /organizer/events`, `GET /organizer/events/:id`,
`POST /organizer/events/:id/edit`, `POST /organizer/events/:id/publish`. Reservado para a F03: `GET /events/:id` (a
vitrine da F02 já aponta para ele). Reservado para F05/F06: `POST /organizer/events/:id/<ação>` (ex.: `checkin`,
`cancel`), sempre com `onRequest: requireOrganizer` e `loadOwnedEvent`.

### Tabelas
`events` (migração `020_events.sql`). F03 referencia `events(id)` em `tickets.event_id` (TEXT). F06 grava
`status = 'cancelled'` e `cancelled_at` nesta tabela (as colunas e os CHECKs já existem aqui; F06 não precisa de
migração para o evento).

### Fora da pasta da feature
Nada. F02 não edita `src/features/index.ts`, `types.ts`, `app.ts` nem a pasta da F01.

## 3. Decisões técnicas

**D1. Id do evento é TEXT `evt_` + 12 hex (`'evt_' || encode(gen_random_bytes(6), 'hex')`).** A API de parceiros usa ids
string (exemplo do brief `evt_8f2k`), e com TEXT qualquer segmento de URL (`qualquer-id`) é só «não encontrado», sem erro
de cast como daria com UUID. *Descartado:* UUID (cast falha em id malformado e vira 500 se esquecido) e serial (ids
previsíveis facilitam varrer eventos de outros).

**D2. A vitrine `GET /` é da F02.** O F02-AC-03 («rascunho fica fora da vitrine; publicado aparece») é avaliado no commit
da F02, antes da F03 existir; então a lista pública nasce aqui, com o filtro de R02 num só lugar (`listOnSaleEvents`).
A F03 fica com a página do evento `GET /events/:id` (compra e «Ingressos esgotados» na tentativa) e preenche as vagas pelo
gancho (D3). *Descartado:* a F03 criar a vitrine (F02-AC-03 ficaria sem item verificável) e a F02 desenhar um esboço que
a F03 substituiria (a F03 teria de editar a pasta da F02).

**D3. Gancho de lotação por registro, não por import.** A F02 não pode importar a F03 (a F03 importa a F02 e nasce depois).
`registerOccupiedSeatsCounter(fn)` guarda o contador num módulo da F02; a F03 o chama no carregamento do próprio
`index.ts`. Sem registro, o contador devolve 0 (não existem ingressos antes da F03). A edição usa o contador dentro da
transação que já travou o evento (D4); a vitrine usa o mesmo contador para «Vagas disponíveis». *Descartado:* um campo
novo em `FeatureModule` (exigiria editar `types.ts` da fundação) e a F02 contar `tickets` direto (tabela que ainda não
existe e não é dela).

**D4. Edição em transação com o evento travado primeiro.** `POST /organizer/events/:id/edit` roda, numa transação:
`lockOwnedEvent` (`SELECT ... WHERE id = $1 AND organizer_id = $2 FOR UPDATE`) → 404 se nulo → 409 se cancelado →
validação (422) → `countOccupiedSeats(tx, id)` → 409 se `capacity < ocupadas` → `UPDATE`. A compra da F03 trava a mesma
linha antes de contar, então lotação reduzida e compra simultânea são serializadas (ordem evento → ingressos do
AGENTS.md); a contagem nunca fica velha. *Descartado:* validar fora da transação (corrida com compras) e CHECK no banco
contra a contagem (exigiria trigger cruzando tabelas de outra feature).

**D5. Dono antes de tudo.** Toda rota `/organizer/events/:id[...]` busca com `organizer_id = sessionUser.id`; evento de
outro dono e evento inexistente dão a mesma resposta 404 «Página não encontrada», com a mesma página (nada do evento, nem
o nome, nem que ele existe): o corpo do 404 não ecoa o id nem o caminho pedido, então a resposta é byte a byte igual
para os dois casos com a mesma sessão. O 404 vem antes da validação do corpo: o B postando um corpo vazio na edição do evento de A
recebe 404, não 422. *Descartado:* 403 para evento alheio (confirma que o id existe).

**D6. Preço em reais só na borda.** O formulário recebe texto (`150,00`); `parsePriceToCents` aceita `150`, `150,5`,
`150,50`, `150.50` e milhar com ponto `1.234,56`; o banco guarda `price_cents INTEGER` entre 1 e 100.000.000
(R$ 1.000.000,00). Na tela, `formatCents` → `R$ 1.234,56`. *Descartado:* `NUMERIC` em reais (arredondamento espalhado) e
`parseFloat` (`0.1 + 0.2`).

**D7. Data e hora em `America/Sao_Paulo`.** O formulário usa `<input type="datetime-local" name="startsAt">`
(`AAAA-MM-DDTHH:MM`), interpretado como horário de Brasília com offset fixo `-03:00` (sem horário de verão desde 2019;
fuso fora de escopo no PRD). A exibição usa `Intl.DateTimeFormat` com `timeZone: 'America/Sao_Paulo'` montado como
`DD/MM/AAAA HH:MM`; o formulário de edição vem preenchido no mesmo formato do input. «No futuro» = `startsAt > agora`,
checado ao criar e ao editar (inclusive quando o organizador muda só o preço de um evento cujo início já passou). A
publicação não revalida a data (R01 fala em criar e editar). *Descartado:* `CHECK (starts_at > now())` no banco (um
evento passado ficaria impossível de atualizar em qualquer coluna, inclusive pela F06).

**D8. Estado por coluna `status` com CHECKs de coerência.** `draft` → `published` (F02) → `cancelled` (F06). CHECKs:
`(status = 'draft') = (published_at IS NULL)` e `(status = 'cancelled') = (cancelled_at IS NOT NULL)`. A criação nunca
lê `status` do corpo (o INSERT não tem a coluna; o default é `draft`). Publicar evento já publicado é no-op (303 sem
mudar `published_at`); editar ou publicar evento cancelado responde 409 com «Evento cancelado não pode ser alterado» e a
página de gestão de evento cancelado não mostra formulário de edição nem botão Publicar — assim a F06 não precisa mexer
na F02. *Descartado:* tabela de transições (só três estados e duas transições).

**D9. Mudança de preço vale só para compras futuras (R03) por construção.** A F02 só atualiza `events.price_cents`; o
ingresso da F03 guarda o próprio preço pago na compra. Nenhuma rotina da F02 toca ingressos.

**D10. Status HTTP:** sucesso de criação, edição e publicação → 303 para a página de gestão (POST/redirect/GET); validação
→ 422 com o formulário de volta, valores digitados (escapados) e mensagem por campo; lotação abaixo das ocupadas e evento
cancelado → 409; não encontrado ou de outro dono → 404. As guardas da F01 (302 `/login`, 403) rodam antes (`onRequest`).

**D11. Uma linha de HTML por evento** na vitrine e em «Meus eventos» (`<li>` sem quebra de linha interna). Deixa a
página legível por `grep` no contrato e não custa nada.

**D12. Sem seed de eventos.** Cada item do contrato e cada teste cria o próprio evento; um evento fixo da seed seria
comprado, cancelado e editado pelos contratos das features seguintes e mudaria de estado entre rodadas, e uma data fixa
no futuro vence. *Descartado:* seed com evento de demonstração.

## 4. Componentes

Pasta `src/features/f02-events/`:

| Arquivo | Conteúdo |
|---|---|
| `index.ts` | `feature: FeatureModule` (`id: 'F02'`, `register`) e reexporta a API pública da seção 2. |
| `model.ts` | `EventStatus`, `EventRecord`, `EventInput` (`{ name, startsAt: Date, venue, capacity, priceCents }`), `isOnSale`, `availableSeats`, `canEdit(status)`, `canPublish(status)`, `capacityError(capacity, occupied)` → mensagem ou `null`, `EVENT_CANCELLED_MESSAGE`. Puro. |
| `validation.ts` | `parsePriceToCents(raw)`, `parseStartsAt(raw)` (`AAAA-MM-DDTHH:MM` → `Date` com `-03:00`), `validateEventForm(body, now: Date)` → `{ ok: true, value: EventInput } \| { ok: false, errors: Record<campo, mensagem>, values }`. Puro (recebe `now`, não lê relógio). |
| `format.ts` | `formatCents`, `formatStartsAt`, `toDateTimeLocal` (valor do input), `toApiStartsAt`, `statusLabel`. Puro. |
| `seats.ts` | `OccupiedSeatsCounter`, `registerOccupiedSeatsCounter`, `countOccupiedSeats`. |
| `repo.ts` | SQL explícito: `insertEvent`, `listEventsByOrganizer`, `loadOwnedEvent`, `lockOwnedEvent`, `getEvent`, `lockEvent`, `listOnSaleEvents`, `updateEvent`, `publishEvent`; `toRecord(row)`. |
| `views.ts` | HTML com `layout()`: «Meus eventos», formulário de evento (criação e edição), página de gestão, vitrine, 404. |
| `management.ts` | `managementPath`, `renderManagementPage` (dados + edição + Publicar + `managementSections()` em ordem, passando `flash` só à seção com o `id` indicado). |
| `routes.ts` | Registra as rotas da seção 5. |

Migração: `src/db/migrations/020_events.sql`.
Testes: `tests/f02-units.test.ts` (módulos puros) e `tests/f02-events.test.ts` (integração HTTP + banco).

## 5. Contratos HTTP

Entradas `application/x-www-form-urlencoded`; respostas de página `text/html; charset=utf-8`. Toda rota `/organizer/...`
tem `onRequest: requireOrganizer` (visitante → 302 `/login`; participante → 403 «Acesso restrito a organizadores»).
Campos do formulário de evento: `name`, `startsAt` (`AAAA-MM-DDTHH:MM`), `venue`, `capacity`, `price` (reais). Campos a
mais (`status`, `organizer_id`, `organizerId`) são ignorados.

| Método e rota | Entrada | Saída | Status |
|---|---|---|---|
| `GET /` | — (com ou sem sessão) | título «Eventos à venda»; um `<li>` por evento publicado, numa linha: `<a href="/events/<id>">nome</a>`, `DD/MM/AAAA HH:MM`, local, `R$ x,yy`, `Vagas disponíveis: N` (ou `Ingressos esgotados` quando N = 0); vazio → «Nenhum evento à venda no momento» | 200 |
| `GET /organizer/events` | sessão de organizador | título «Meus eventos»; link `href="/organizer/events/new"` «Novo evento»; um `<li>` por evento do dono, numa linha: `<a href="/organizer/events/<id>">nome</a>`, data, rótulo do status; vazio → «Você ainda não criou eventos» | 200 |
| `GET /organizer/events/new` | — | formulário `method="post" action="/organizer/events"` com `name="name"`, `name="startsAt"` (`type="datetime-local"`), `name="venue"`, `name="capacity"`, `name="price"` | 200 |
| `POST /organizer/events` | campos do evento | cria rascunho do organizador logado; `Location: /organizer/events/<id>` | 303 |
| | campo faltando ou inválido | formulário com mensagens por campo e valores digitados; nenhuma linha nova | 422 |
| `GET /organizer/events/:id` | dono | página de gestão (abaixo) | 200 |
| | outro organizador ou id inexistente | página «Página não encontrada», sem dado do evento | 404 |
| `POST /organizer/events/:id/edit` | dono; campos do evento | grava; `Location: /organizer/events/<id>` | 303 |
| | dono; campo inválido | página de gestão com mensagens no formulário e valores digitados; nada muda | 422 |
| | dono; `capacity` < vagas ocupadas | página de gestão com «A lotação não pode ser menor que as vagas ocupadas (N)»; nada muda | 409 |
| | dono; evento cancelado | página de gestão com «Evento cancelado não pode ser alterado»; nada muda | 409 |
| | outro organizador ou inexistente (qualquer corpo, inclusive vazio e sem `Content-Type`) | «Página não encontrada»; nada muda | 404 |
| `POST /organizer/events/:id/publish` | dono; rascunho (corpo vazio, com ou sem `Content-Type`) | `status = 'published'`, `published_at = now()`; `Location: /organizer/events/<id>` | 303 |
| | dono; já publicado | nada muda; `Location: /organizer/events/<id>` | 303 |
| | dono; cancelado | página de gestão com «Evento cancelado não pode ser alterado» | 409 |
| | outro organizador ou inexistente | «Página não encontrada» | 404 |

Página de gestão (`GET /organizer/events/:id`), na ordem:
1. Título = nome do evento; `<p>Status: Rascunho</p>` (ou `Publicado`, `Cancelado`).
2. `<p>Início: DD/MM/AAAA HH:MM</p>`, `<p>Local: …</p>`, `<p>Lotação: N</p>`, `<p>Preço: R$ x,yy</p>`.
3. Formulário de edição `method="post" action="/organizer/events/<id>/edit"` com os cinco campos preenchidos
   (`startsAt` como `value="AAAA-MM-DDTHH:MM"`, preço como `150,00`) e botão «Salvar alterações» — ausente em evento
   cancelado.
4. Só em rascunho: `<form method="post" action="/organizer/events/<id>/publish"><button>Publicar</button></form>`.
5. As seções de `managementSections()` em ordem de `order`, cada uma com `render({ request, eventId, organizerId, flash })`.
6. Link «Meus eventos» (`/organizer/events`).

Mensagens exatas:

| Situação | Mensagem |
|---|---|
| nome faltando, só espaços ou > 120 caracteres | `Informe o nome do evento` |
| início faltando ou fora do formato | `Informe a data e hora de início` |
| início no passado ou agora (criar e editar) | `A data de início precisa estar no futuro` |
| local faltando, só espaços ou > 200 caracteres | `Informe o local` |
| lotação faltando, não inteira, < 1 ou > 100000 | `A lotação precisa ser um número inteiro maior ou igual a 1` |
| preço faltando, fora do formato, ≤ 0 ou > R$ 1.000.000,00 | `Informe um preço maior que zero, em reais (ex.: 150,00)` |
| lotação menor que as ocupadas | `A lotação não pode ser menor que as vagas ocupadas (N)` |
| editar ou publicar evento cancelado | `Evento cancelado não pode ser alterado` |
| evento alheio ou inexistente | `Página não encontrada` |

## 6. Modelo de dados

```sql
-- 020_events.sql
CREATE TABLE events (
  id           TEXT PRIMARY KEY DEFAULT ('evt_' || encode(gen_random_bytes(6), 'hex')),
  organizer_id UUID NOT NULL REFERENCES users(id),
  name         TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  starts_at    TIMESTAMPTZ NOT NULL,
  venue        TEXT NOT NULL CHECK (length(btrim(venue)) BETWEEN 1 AND 200),
  capacity     INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 100000),
  price_cents  INTEGER NOT NULL CHECK (price_cents BETWEEN 1 AND 100000000),
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  CONSTRAINT events_published_at_ck CHECK ((status = 'draft') = (published_at IS NULL)),
  CONSTRAINT events_cancelled_at_ck CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
CREATE INDEX events_organizer_idx ON events (organizer_id, starts_at);
CREATE INDEX events_on_sale_idx ON events (starts_at) WHERE status = 'published';
```

Consultas principais:
- criar: `INSERT INTO events (organizer_id, name, starts_at, venue, capacity, price_cents) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`
- dono: `SELECT * FROM events WHERE id = $1 AND organizer_id = $2` (com `FOR UPDATE` em `lockOwnedEvent`)
- lista do dono: `SELECT * FROM events WHERE organizer_id = $1 ORDER BY starts_at, id`
- vitrine/API: `SELECT * FROM events WHERE status = 'published' ORDER BY starts_at, id`
- editar: `UPDATE events SET name = $2, starts_at = $3, venue = $4, capacity = $5, price_cents = $6, updated_at = now() WHERE id = $1`
- publicar: `UPDATE events SET status = 'published', published_at = now(), updated_at = now() WHERE id = $1 AND status = 'draft'`

## 7. Estratégia de testes

`tests/f02-units.test.ts` (importa só `model.ts`, `validation.ts`, `format.ts`, que não tocam `config`/`pool`):
- `parsePriceToCents`: `150` → 15000, `150,5` → 15050, `89,90` → 8990, `75.5` → 7550, `1.234,56` → 123456; recusa
  `0`, `0,00`, `-10`, `abc`, `1,234`, `10,999`, vazio e `1.000.000,01`.
- `parseStartsAt('2030-03-10T21:00')` → `2030-03-11T00:00:00.000Z`; recusa `2030-13-01T10:00`, `amanhã`, vazio.
- `validateEventForm`: cada campo faltando gera a mensagem exata da seção 5; `capacity` `0`, `2.5`, `abc`, `100001`
  recusados, `1` aceito; início igual a `now` e anterior recusados com «A data de início precisa estar no futuro»;
  `status=published` no corpo não aparece em `value`.
- `formatCents` (`15000` → `R$ 150,00`, `123456` → `R$ 1.234,56`, `5` → `R$ 0,05`), `formatStartsAt`
  (`10/03/2030 21:00`), `toDateTimeLocal`, `toApiStartsAt` (`2030-03-10T21:00:00-03:00`), `statusLabel`.
- `availableSeats`: publicado 50/ocupadas 3 → 47; ocupadas > lotação → 0; cancelado → 0. `capacityError(4, 5)` → mensagem
  com `(5)`; `capacityError(5, 5)` → `null`. `canEdit`/`canPublish` por status.

`tests/f02-events.test.ts` (HTTP contra `APP_URL` com `redirect: 'manual'` e cookie `catraca_session` montado à mão a
partir do login das contas da seed; banco via `DATABASE_URL` com `pg`; nomes com sufixo aleatório por execução):
- criação válida → 303 para `/organizer/events/evt_<12 hex>`; linha `draft` do organizador A com `price_cents` certo,
  mesmo com `status=published` e `organizer_id` de B no corpo.
- criação inválida (vazio; passado; lotação 0 e 2.5; preço 0 e -10) → 422 com as mensagens e nenhuma linha nova.
- página de gestão do dono → 200 com dados, ação de edição, botão Publicar; edição válida → 303 e linha atualizada;
  edição inválida (passado, lotação 0, preço 0, nome vazio) → 422 e linha intacta; evento com `starts_at` posto no
  passado direto no banco → editar só o preço dá 422 «A data de início precisa estar no futuro».
- publicação → 303, `published`, sem botão Publicar; publicar de novo não muda `published_at`; vitrine `/` sem cookie
  mostra o publicado e não mostra o rascunho; preço editado aparece na vitrine.
- evento posto em `cancelled` direto no banco (com `published_at` e `cancelled_at`) → edição e publicação dão 409
  «Evento cancelado não pode ser alterado», página sem formulário, evento fora da vitrine.
- R13: B não vê o evento de A em `/organizer/events`; `GET`, `POST .../edit` (válido e vazio) e `POST .../publish` de B
  no evento de A → 404 sem o nome do evento e linha intacta; id inexistente → 404 igual.
- X-F02-F01-01: visitante em `GET /organizer/events/new` e `POST /organizer/events` → 302 `/login`; participante → 403
  «Acesso restrito a organizadores»; nenhuma linha criada; organizador da seed → 200 e 303.

O gancho de lotação (D3/D4) com ingressos reais só existe depois da F03: o critério X-F03-F02-03 (reduzir abaixo das
ocupadas → rejeitado, aumentar → aceito, com compras chegando) é da F03, que é a consumidora; aqui ele é provado pela
unidade `capacityError` e pelo caminho com contador padrão (0). Os demais critérios em que a F02 é provedora (X-F03-F02-*,
X-F04-F02-01, X-F05-F02-01, X-F06-F02-01, X-F07-F02-01) ficam nos contratos das consumidoras, usando as funções da seção 2.
