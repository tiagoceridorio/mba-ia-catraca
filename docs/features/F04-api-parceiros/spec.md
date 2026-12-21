# Spec: F04 API de parceiros

Fonte: [PRD §6 F04](../../PRD.md), critérios F04-AC-01…04, X-F04-F02-01, X-F04-F03-01, X-F04-F03-02 e X-F04-F03-03;
seção «API de parceiros (contrato fixo)» do [brief](../../brief.md) e as regras R02, R05, R06, R07 e R08. Consome a F02
([../F02-eventos/spec.md](../F02-eventos/spec.md)) e a F03 ([../F03-ingressos/spec.md](../F03-ingressos/spec.md)) como
estão no `main`. Roda na W4, em paralelo com a F05: não depende de nada da F05 nem a F05 desta.

## 1. Visão técnica

F04 é uma borda JSON sobre o que a F02 e a F03 já garantem. Não cria tabela, não conta vagas por conta própria e não
grava ingresso fora do `purchaseTicket` da F03: a lotação (R07), o preço pago (R03) e o gateway (R08) valem para a API
exatamente como para a vitrine porque o caminho é o mesmo.

Três rotas, todas atrás da chave `X-Api-Key`:
- `GET /api/partner/events` → eventos publicados (não cancelados, R02) com `availableSeats` de R05.
- `POST /api/partner/events/{eventId}/purchases` → valida o corpo (422), chama `purchaseTicket` com
  `channel: 'partner'` e `buyer.userId: null`, e traduz o resultado: 202 `pending`, 404 `event_not_available`, 409
  `sold_out`. Responde sem esperar o gateway (R06): o worker da F03 aplica a resposta depois.
- `GET /api/partner/tickets/{ticketId}` → o ingresso de qualquer canal (vitrine ou API), com `status` (valor do brief) e
  `checkedIn` (lido de `tickets.checked_in_at`, que a F05 preenche).

Ordem de verificação, fixa pelo brief: chave (401) → corpo (422) → evento (404) → vaga (409). A chave é conferida no
`onRequest`, antes de o Fastify ler o corpo, então nem um JSON quebrado passa à frente do 401.

## 2. Impacto na arquitetura

### Consome
- **F02** (`src/features/f02-events/index.js`): `listOnSaleEvents` (listagem: `status = 'published'`, ordem
  `starts_at, id`), `availableSeats(event, occupied)` (R05; cancelado → 0), `toApiStartsAt` (ISO 8601 com offset de
  Brasília, ex.: `2030-03-10T21:00:00-03:00`), `EventRecord`. Os módulos puros da F04 importam `toApiStartsAt` direto
  de `src/features/f02-events/format.js` (D8).
- **F03** (`src/features/f03-purchase/index.js`): `purchaseTicket` (D1 da F03: trava a linha do evento, confere
  `isOnSale`, conta pendentes + confirmados, grava o ingresso `pending` com o preço da linha travada e a resposta do
  gateway sorteada), `occupiedSeats(db, eventId)` (o mesmo contador registrado no gancho da F02), `getTicket(ticketId)`,
  `isValidCardNumber`, `TicketRecord`, `TicketStatus`. Os módulos puros importam `isValidCardNumber` direto de
  `src/features/f03-purchase/model.js` (D8).
- **F01** (`src/features/f01-accounts/validation.js`, puro): `normalizeEmail` e `isValidEmail` — a mesma regra de e-mail
  do cadastro. Nenhuma sessão: a API não usa cookie.
- **Fundação:** `config.partnerApiKey` (`PARTNER_API_KEY`, padrão `catraca-parceiro-dev` no `compose.yaml` e no
  `compose.gates.yaml`), `pool`, `FeatureModule.register` (o `src/app.ts` já registra cada feature num escopo
  encapsulado do Fastify, então hook, parser e tratador de erro da F04 valem só para as rotas da F04).

### Provê (exportado de `src/features/f04-partner-api/index.ts`)
| Nome | O quê | Usado por |
|---|---|---|
| `GET /api/partner/events` | contrato fixo do brief (seção 5) | F06 (evento cancelado sai da listagem), F07 (nada; só lê `tickets`) |
| `POST /api/partner/events/{eventId}/purchases` | contrato fixo do brief; grava ingresso `channel = 'partner'`, `buyer_user_id` nulo | F06 (cancelado → 404; ingressos da API estornados/cancelados), F07 (vendas da API no painel) |
| `GET /api/partner/tickets/{ticketId}` | contrato fixo do brief | F06 e F07 (contratos conferem o status pela API) |
| `PARTNER_ERRORS` | `{ unauthorized, invalid_request, event_not_available, sold_out, ticket_not_found }` com os valores do brief | testes |
| `PartnerEvent`, `PartnerTicket`, `PartnerPurchase` | tipos dos corpos de resposta | testes |

O que F06 e F07 consomem é o efeito no banco: ingresso da API é uma linha de `tickets` com `channel = 'partner'`,
igual às da vitrine em tudo o mais (lotação, painel, check-in, cancelamento). Nenhuma das duas precisa importar código
da F04.

### Rotas
`GET /api/partner/events`, `POST /api/partner/events/:eventId/purchases`, `GET /api/partner/tickets/:ticketId`.
A query string é ignorada nas três (a chave não é aceita por ela).

### Tabelas
Nenhuma. F04 lê `events` (pela F02) e lê e grava `tickets` (pela F03). Sem migração `040_*.sql`.

### Fora da pasta da feature
- `README.md`: nova seção «API de parceiros» com a chave (`catraca-parceiro-dev`), o cabeçalho `X-Api-Key` e um exemplo
  de `curl` por rota. É exigência do brief («a chave de parceiro documentada no README») e o avaliador lê a chave de lá;
  só a F04 sabe o que documentar. Nenhum outro arquivo fora de `src/features/f04-partner-api/` e `tests/f04-*.test.ts`.

## 3. Decisões técnicas

**D1. Chave conferida no `onRequest` do escopo da F04.** `scope.addHook('onRequest', requirePartnerKey)` roda antes do
`preParsing` e da leitura do corpo (ciclo do Fastify 5), então o 401 vem antes de qualquer 422, 404 ou 409, com corpo
válido ou não. Como o hook fica no escopo encapsulado da F04, ele cobre exatamente as três rotas e nenhuma outra.
*Descartado:* `preHandler` (roda depois do parser: JSON quebrado sem chave daria 422) e conferir a chave dentro de cada
handler (fácil de esquecer numa rota nova).

**D2. Comparação da chave sem vazar tempo.** `isPartnerKey(header, expected)`: o cabeçalho precisa ser `string` não
vazia; compara `sha256(header)` com `sha256(expected)` por `crypto.timingSafeEqual` (os digests têm o mesmo tamanho, então
o tamanho da chave não vaza). Sensível a maiúsculas; sem `trim`; cabeçalho repetido (o Node junta em lista) é inválido.
O nome do cabeçalho segue o HTTP: `x-api-key` e `X-Api-Key` são o mesmo. `Authorization: Bearer …` e `?apiKey=` não
valem. *Descartado:* `===` (curto-circuita no primeiro caractere diferente) e tabela `partners` com chaves em hash (o
brief fala de uma chave documentada; mais de um parceiro está fora do escopo).

**D3. Corpo lido como texto pela F04, qualquer `Content-Type`.** No escopo da F04: `removeAllContentTypeParsers()` e um
parser `'*'` com `parseAs: 'string'` e `bodyLimit` de 8 KiB; `parsePurchaseBody(raw)` faz o `JSON.parse` e a
validação. Assim todo corpo inválido vira o mesmo 422 `invalid_request` do brief — JSON quebrado, corpo vazio, `null`,
array, número —, em vez do 400 ou 415 padrão do Fastify. Um JSON válido enviado com `Content-Type` diferente de
`application/json` (ex.: `curl -d` sem `-H`) é aceito: o contrato do brief é o corpo, e recusar por cabeçalho só
puniria o parceiro. Erros de parser que ainda venham do Fastify (`FST_ERR_CTP_*`, ex.: corpo acima de 8 KiB → 413) caem
no `setErrorHandler` do escopo e viram 422 `invalid_request`; qualquer outro erro vira 500
`{"error":"internal_error"}`, sem pilha. *Descartado:* o parser JSON padrão (400 `FST_ERR_CTP_INVALID_JSON` e 415 fora do
contrato) e exigir `Content-Type: application/json` (422 por cabeçalho não está na lista do brief).

**D4. Validação do corpo da compra = regra da vitrine.** O corpo precisa ser um objeto JSON com:
- `buyerEmail`: `string`; `normalizeEmail` (trim + minúsculas) e `isValidEmail` da F01 (`^[^\s@]+@[^\s@]+\.[^\s@]+$`,
  até 254 caracteres). `ana-sem-arroba`, `ana@`, `ana@exemplo`, `""`, número ou ausente → 422.
- `cardNumber`: `string` aceita por `isValidCardNumber` da F03 (exatamente 16 dígitos ASCII depois de `trim` das
  pontas). 15 ou 17 dígitos, espaços ou hífens no meio, letra, número JSON (`4000000000000001` sem aspas), ausente → 422.

Campos extras (`eventId`, `priceCents`, `status`, `channel`) são ignorados: o evento vem da URL, o preço da linha
travada, o canal é sempre `partner`. O 422 é único (`{"error":"invalid_request"}`), sem dizer qual campo — o brief não
prevê detalhe. *Descartado:* JSON Schema na rota (o Fastify responderia 400 com mensagem própria, fora do contrato).

**D5. Compra pelo serviço da F03, sem atalho.** Depois do 422, o handler chama
`purchaseTicket({ eventId, buyer: { userId: null, email: buyerEmail }, cardNumber, channel: 'partner' })` e traduz:
`ok` → 202 `{ticketId, code, status}` (o status vem do registro gravado: sempre `pending`); `event_not_available` → 404;
`sold_out` → 409; `invalid_card` (não acontece, porque o 422 já filtrou) → 422 por defesa. O serviço trava a linha do
evento (`SELECT ... FOR UPDATE`) e conta pendentes + confirmados na mesma transação, então compras da API e da vitrine
disputam a mesma lotação e nunca passam dela, nem em rajada (X-F04-F03-01, X-F04-F03-02). O e-mail não procura conta:
mesmo `participante@example.com` grava `buyer_user_id` nulo, e o ingresso não aparece em «Meus ingressos» (o CHECK
`tickets_channel_buyer_ck` da F03 garante). *Descartado:* um `INSERT` próprio da F04 (dois caminhos para R07).

**D6. Listagem: um contador de R05 só.** `listOnSaleEvents()` da F02 e, para cada evento, `availableSeats(event, await
occupiedSeats(pool, event.id))`. Eventos esgotados continuam na lista com `availableSeats: 0` (o brief lista os eventos
publicados e não cancelados, não os com vaga). Rascunho e cancelado ficam fora pelo filtro da F02 (`status =
'published'`). Eventos de todos os organizadores entram. Um `SELECT count(*)` por evento é barato no tamanho do produto
(índice `tickets_event_status_idx`). *Descartado:* uma consulta agregada própria `events LEFT JOIN tickets` na F04
(segunda definição de vagas ocupadas, fácil de divergir da F03 quando a F06 mexer em status).

**D7. Respostas JSON com exatamente os campos do brief, nessa ordem.** `Content-Type: application/json; charset=utf-8`;
corpo compacto (`JSON.stringify` do Fastify), sem quebra de linha no fim.
- evento: `{"id","name","startsAt","priceCents","availableSeats"}` — `startsAt` por `toApiStartsAt`; `priceCents` é o
  preço vigente (`events.price_cents`; mudança de preço aparece na hora, R03);
- compra: `{"ticketId","code","status"}`;
- ingresso: `{"ticketId","code","eventId","status","checkedIn"}` — `status` é o valor do brief (`pending`, `confirmed`,
  `declined`, `cancelled`, `refunded`, direto de `tickets.status`); `checkedIn = checked_in_at IS NOT NULL`;
- erro: `{"error":"<código>"}`.
Os serializadores (`toPartnerEvent`, `toPartnerPurchase`, `toPartnerTicket`) montam objetos novos com essas chaves, nunca
espalham o registro: `venue`, `capacity`, `status` do evento, `organizerId`, `buyerEmail`, `channel` e `priceCents` do
ingresso nunca vazam. IDs são os da F02/F03 (`evt_` + 12 hex, `tkt_` + 12 hex), strings.

**D8. Módulos puros importam arquivos puros das outras features.** `validation.ts` e `serialize.ts` importam
`f01-accounts/validation.js`, `f03-purchase/model.js` e `f02-events/format.js`, que não tocam `config` nem `pool`
(declarado nas specs de lá); assim `tests/f04-units.test.ts` roda sem banco. `routes.ts` usa só os `index.js` públicos.
*Descartado:* importar os `index.js` nos módulos puros (puxaria `pool.ts` → `config.ts` e exigiria `DATABASE_URL` nos
testes unitários) e copiar as regras (duas regras de e-mail e cartão).

**D9. Ingresso inexistente é 404 por id, sem busca por código.** `GET /api/partner/tickets/{ticketId}` usa
`getTicket(ticketId)`; qualquer id que não existe (formato certo, formato errado ou o código do ingresso no lugar do id)
→ 404 `ticket_not_found`. *Descartado:* aceitar o código na mesma rota (o brief fixa o id).

**D10. Sem seed da F04.** A chave vem do ambiente; cada item do contrato e cada teste cria e publica o próprio evento.

## 4. Componentes

Pasta `src/features/f04-partner-api/`:

| Arquivo | Conteúdo |
|---|---|
| `index.ts` | `feature: FeatureModule` (`id: 'F04'`, `register: registerRoutes`); reexporta `PARTNER_ERRORS` e os tipos `PartnerEvent`, `PartnerTicket`, `PartnerPurchase`. |
| `errors.ts` | `PARTNER_ERRORS` (os cinco códigos do brief mais `internal_error`), `PartnerErrorCode`, `errorBody(code)`. Puro. |
| `key.ts` | `PARTNER_KEY_HEADER = 'x-api-key'`, `isPartnerKey(header: unknown, expected: string): boolean` (D2). Puro (`node:crypto`). |
| `validation.ts` | `parsePurchaseBody(raw: unknown): { ok: true; value: { buyerEmail: string; cardNumber: string } } \| { ok: false }` (D3, D4). Puro. |
| `serialize.ts` | `toPartnerEvent(event, available)`, `toPartnerPurchase(ticket)`, `toPartnerTicket(ticket)` (D7). Puro. |
| `routes.ts` | `registerRoutes(scope)`: `onRequest` da chave (lê `config.partnerApiKey`), parser `'*'` como texto, `setErrorHandler`, as três rotas (seção 5). Único arquivo da F04 que lê `config`. |

Migração: nenhuma. Testes: `tests/f04-units.test.ts` (módulos puros) e `tests/f04-partner-api.test.ts` (integração HTTP
+ banco + worker). Fora da pasta: seção «API de parceiros» no `README.md` (seção 2).

## 5. Contratos HTTP

Toda rota: sem `X-Api-Key`, com valor vazio ou diferente da chave → **401** `{"error":"unauthorized"}`, antes de
qualquer outra verificação. Respostas `application/json; charset=utf-8`.

| Método e rota | Entrada | Saída | Status |
|---|---|---|---|
| `GET /api/partner/events` | chave válida | array (talvez vazio) de `{"id","name","startsAt","priceCents","availableSeats"}`, um por evento `published`, ordem `startsAt`, `id` | 200 |
| `POST /api/partner/events/{eventId}/purchases` | corpo não é objeto JSON, `buyerEmail` faltando ou mal formado, `cardNumber` faltando ou sem 16 dígitos (qualquer evento, inclusive inexistente) | `{"error":"invalid_request"}`; nenhuma linha | 422 |
| | corpo válido; evento inexistente, `draft` ou `cancelled` | `{"error":"event_not_available"}`; nenhuma linha | 404 |
| | corpo válido; evento publicado sem vaga (pendentes + confirmados ≥ lotação) | `{"error":"sold_out"}`; nenhuma linha | 409 |
| | corpo válido; evento publicado com vaga | `{"ticketId":"tkt_…","code":"XXXXXXXX","status":"pending"}`; linha `pending`, `channel = 'partner'`, `buyer_user_id` nulo, `buyer_email` normalizado, `price_cents` = preço vigente | 202 |
| `GET /api/partner/tickets/{ticketId}` | id de ingresso existente (vitrine ou API) | `{"ticketId","code","eventId","status","checkedIn"}` | 200 |
| | id inexistente | `{"error":"ticket_not_found"}` | 404 |

Exemplos (formato exato):
```
GET /api/partner/events → 200
[{"id":"evt_3f9a1c2b7d4e","name":"Jazz no Porão","startsAt":"2030-03-10T21:00:00-03:00","priceCents":10000,"availableSeats":2}]

POST /api/partner/events/evt_3f9a1c2b7d4e/purchases  {"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"} → 202
{"ticketId":"tkt_51a0b2c3d4e5","code":"K7Q2M9XA","status":"pending"}

GET /api/partner/tickets/tkt_51a0b2c3d4e5 → 200
{"ticketId":"tkt_51a0b2c3d4e5","code":"K7Q2M9XA","eventId":"evt_3f9a1c2b7d4e","status":"confirmed","checkedIn":false}
```

Códigos de erro exatos:

| Situação | Status | Corpo |
|---|---|---|
| sem chave, chave vazia ou inválida (as três rotas) | 401 | `{"error":"unauthorized"}` |
| corpo inválido na compra | 422 | `{"error":"invalid_request"}` |
| evento inexistente, rascunho ou cancelado na compra | 404 | `{"error":"event_not_available"}` |
| sem vaga na compra | 409 | `{"error":"sold_out"}` |
| ingresso inexistente na consulta | 404 | `{"error":"ticket_not_found"}` |
| erro inesperado | 500 | `{"error":"internal_error"}` |

## 6. Modelo de dados

Sem DDL novo. Colunas lidas e escritas (tabelas da F02 e da F03):

```sql
-- listagem (F02): SELECT ... FROM events WHERE status = 'published' ORDER BY starts_at, id
-- vagas (F03):    SELECT count(*) FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')
-- compra (F03):   INSERT INTO tickets (..., channel, buyer_user_id, buyer_email, ...) VALUES (..., 'partner', NULL, $email, ...)
-- consulta (F03): SELECT id, event_id, code, status, checked_in_at, ... FROM tickets WHERE id = $1
```

Mapeamento para a API: `events.id → id`, `events.name → name`, `events.starts_at → startsAt` (`toApiStartsAt`),
`events.price_cents → priceCents`, R05 → `availableSeats`; `tickets.id → ticketId`, `tickets.code → code`,
`tickets.event_id → eventId`, `tickets.status → status`, `tickets.checked_in_at IS NOT NULL → checkedIn`.

## 7. Estratégia de testes

`tests/f04-units.test.ts` (importa só `errors.ts`, `key.ts`, `validation.ts`, `serialize.ts`; sem banco):
- `isPartnerKey`: aceita a chave exata; recusa `undefined`, `''`, a chave em maiúsculas, com espaço no fim, prefixo,
  com um caractere a mais, lista `[chave, chave]`, número.
- `parsePurchaseBody`: aceita `{"buyerEmail":" Ana@Example.COM ","cardNumber":"4000000000000001"}` (e-mail normalizado)
  e campos extras; recusa `undefined`, `''`, `'{'`, `'null'`, `'[]'`, `'1'`, `'"x"'`, e-mail ausente, `''`,
  `ana-sem-arroba`, `ana@`, `ana@exemplo`, número; cartão ausente, 15 e 17 dígitos, com espaço, com hífen, com letra,
  número JSON.
- `toPartnerEvent`, `toPartnerPurchase`, `toPartnerTicket`: `Object.keys` exatamente nas ordens da D7; `startsAt`
  `2030-03-10T21:00:00-03:00` para `2030-03-11T00:00:00Z`; `checkedIn` `false`/`true` por `checkedInAt`.

`tests/f04-partner-api.test.ts` (HTTP contra `APP_URL` com `fetch`, chave de `PARTNER_API_KEY` do ambiente; banco via
`DATABASE_URL`; worker real com `GATEWAY_DELAY_SCALE` do ambiente — 0,1 nos gates; organizadores e participante da seed
para criar e publicar eventos pelas rotas da F02 e comprar pela vitrine; nomes com sufixo aleatório por execução):
- **F04-AC-01:** as três rotas sem cabeçalho, com `''`, chave errada e chave em maiúsculas → 401 com corpo exato e
  `application/json`; com chave errada, corpo `{` numa compra de evento inexistente → 401 (não 422) e nenhuma linha;
  com chave errada e corpo válido em evento à venda → 401 e nenhuma linha; `?apiKey=` e `Authorization: Bearer` → 401;
  cabeçalho `x-api-key` em minúsculas → 200.
- **F04-AC-02:** listagem traz exatamente as cinco chaves por objeto; rascunho de A fora; publicado de A e de B dentro;
  evento posto em `cancelled` no banco (simula a F06) sai da listagem; esgotado fica com `availableSeats: 0`.
- **F04-AC-03:** 202 com `pending` e formato de id e código em menos de 1 s; linha `partner`, `buyer_user_id` nulo,
  e-mail normalizado, preço vigente; cada caso de 422 da unidade passando pela rota, sem linha, inclusive em evento
  inexistente e esgotado (422 vence 404 e 409); 404 para inexistente, rascunho e cancelado; 409 sem vaga; e-mail igual ao
  do participante da seed não liga o ingresso à conta (fora de «Meus ingressos»).
- **F04-AC-04:** ingresso da API e ingresso da vitrine pela mesma rota, campos exatos, `status` igual ao do banco;
  `checkedIn: true` depois de `checked_in_at` gravado no banco num ingresso confirmado (simula a F05); inexistente,
  id malformado e código no lugar do id → 404 `ticket_not_found`.
- **X-F04-F02-01:** rascunho fora; depois de publicar, `availableSeats` = lotação e `priceCents` = preço; editar preço e
  lotação pela F02 muda os dois na listagem; o ingresso comprado antes mantém o preço antigo.
- **X-F04-F03-01:** lotação 2 esgotada pela API → vitrine «Ingressos esgotados» e compra da vitrine 409; lotação 1
  esgotada pela vitrine → API 409 `sold_out` e `availableSeats: 0`; rajada mista simultânea (15 pela API + 15 pela
  vitrine, `Promise.all`) em lotação 5 → exatamente 5 sucessos somados (202 + 303) e 5 linhas.
- **X-F04-F03-02:** cinco rodadas, cada uma num evento novo de lotação 5, de 30 compras simultâneas pela API →
  exatamente 5 × 202 e 25 × 409 `sold_out`, 5 linhas, ocupadas = 5, `availableSeats: 0`.
- **X-F04-F03-03:** `0001` pela API → `GET` do ingresso `pending` e, depois de `5 × escala + 1` s, `confirmed`;
  `0002` em lotação 1 → `availableSeats: 0` e segunda compra 409; depois da recusa → `declined`, `availableSeats: 1` e
  nova compra 202.

Os critérios em que a F04 é provedora (X-F06-F04-01, X-F07-F04-01, X-F07-F04-02) ficam nos contratos da F06 e da F07,
usando as três rotas desta spec e as linhas `channel = 'partner'` de `tickets`.
