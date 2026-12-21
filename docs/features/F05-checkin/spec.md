# Spec: F05 Check-in

Fonte: [PRD §6 F05](../../PRD.md), critérios F05-AC-01…03, X-F05-F02-01 e X-F05-F03-01; regras R04, R10 e R13 do
[brief](../../brief.md). Consome a F01 ([../F01-contas/spec.md](../F01-contas/spec.md)), a F02
([../F02-eventos/spec.md](../F02-eventos/spec.md)) e a F03 ([../F03-ingressos/spec.md](../F03-ingressos/spec.md)) como
estão no `main`. Roda em paralelo com a F04 (W4): não depende dela nem mexe em nada que ela use.

## 1. Visão técnica

F05 põe na página de gestão do evento (R04) uma seção «Check-in» com um campo para o código do ingresso. O organizador
informa o código e a mesma página volta com uma única mensagem, a da primeira situação verdadeira de R10, nesta ordem:

| # | Situação | Mensagem exata |
|---|---|---|
| 1 | o código não existe ou é de outro evento | `Ingresso inválido para este evento` |
| 2 | o evento está cancelado | `Evento cancelado` |
| 3 | o ingresso não está confirmado | `Ingresso não confirmado` |
| 4 | o ingresso já passou pelo check-in | `Ingresso já utilizado` |
| 5 | nenhuma das anteriores | `Entrada liberada` |

Só a situação 5 grava algo: `tickets.checked_in_at = now()`, por um `UPDATE` condicional que garante que dois check-ins
simultâneos do mesmo código liberam uma entrada só (F05-AC-02). Ter passado pelo check-in não é status (brief): o status
do ingresso não muda; a informação fica na coluna `checked_in_at`, que a F03 já criou nula (D9 da F03) e que a F04
expõe como `checkedIn` e a F07 conta em «Check-ins».

Fluxo de `POST /organizer/events/:id/checkin` (organizador):
1. `requireOrganizer` (F01) → `loadOwnedEvent` (F02): evento de outro organizador ou inexistente → 404 «Página não
   encontrada», sem ler o código (R13).
2. `checkIn(eventId, code)`: numa transação, trava a linha do evento em modo compartilhado, busca o ingresso pelo código,
   classifica pela tabela acima e, se for o caso 5, marca o check-in condicionalmente.
3. Responde 200 com a página de gestão (`renderManagementPage` da F02) e a mensagem na seção de check-in.

## 2. Impacto na arquitetura

### Consome
- **F01** (`src/features/f01-accounts/index.js`): `requireOrganizer` (`onRequest` da rota: visitante → 302 `/login`,
  participante → 403 «Acesso restrito a organizadores»), `sessionUser` (id do organizador e nav do 404).
- **F02** (`src/features/f02-events/index.js`): `loadOwnedEvent(organizerId, eventId)` (dono antes de tudo, R13),
  `renderManagementPage(request, reply, event, { status, flash: { section, message } })` (resposta com a mensagem na
  própria seção), `managementPath(eventId)`, `EventRecord`, `EventStatus`. Tabela `events` só para leitura com trava
  (`SELECT status ... FOR SHARE`, D3).
- **F03** (`src/features/f03-purchase/index.js`): `findTicketByCode(code, db)` (já normaliza com `trim` + maiúsculas),
  `TicketRecord`, `TicketStatus`. Tabela `tickets`: F05 escreve só `checked_in_at` (e `updated_at`), exatamente pela
  instrução combinada na seção 2 da spec da F03.
- **Fundação:** `withTransaction`, `pool`, `Db`, `Tx` (`src/db/pool.ts`); `layout`, `esc` (`src/http/html.ts`);
  `FeatureModule.register` e `FeatureModule.managementSections` (`src/features/types.ts`); a página de gestão da F02 já
  chama `managementSections()` e embrulha cada seção em `<section id="secao-<id>">`.

### Provê (API pública, tudo exportado de `src/features/f05-checkin/index.ts`)
| Nome | Assinatura | Usado por |
|---|---|---|
| `CheckInOutcome` | `'invalid_ticket' \| 'event_cancelled' \| 'not_confirmed' \| 'already_used' \| 'admitted'` | F06, F07 (testes) |
| `CHECKIN_MESSAGES` | `Record<CheckInOutcome, string>` — as cinco mensagens exatas da seção 1 | F06 (o próprio contrato cita «Evento cancelado») |
| `checkIn` | `(eventId: string, code: unknown) => Promise<{ outcome: CheckInOutcome; message: string; ticketId: string \| null }>` — R10 na ordem; só `admitted` grava. Não confere dono: quem chama já passou por `loadOwnedEvent` | F05 (rota), F06 (X-F06-F05-01 exercita pela rota) |
| `classifyCheckIn` | `(input: { eventId: string; eventStatus: EventStatus \| null; ticket: Pick<TicketRecord, 'eventId' \| 'status' \| 'checkedInAt'> \| null }) => CheckInOutcome` — regra pura, primeira situação verdadeira | F05 |
| `isCheckedIn` | `(ticket: Pick<TicketRecord, 'checkedInAt'>) => boolean` — `checkedInAt !== null`; é o `checkedIn` da API | F04 (`GET /api/partner/tickets/{id}`), F07 |
| `countCheckIns` | `(db: Db \| Tx, eventId: string) => Promise<number>` — confirmados com `checked_in_at` não nulo (definição de «Check-ins» em R12) | F07 |
| `CHECKIN_SECTION_ID` | `'checkin'` | F06/F07 (só para não repetir o id) |
| `checkInPath` | `(eventId: string) => string` — `/organizer/events/${eventId}/checkin` | testes |

Uso esperado:
```ts
// F04: GET /api/partner/tickets/{id}
const ticket = await getTicket(id);           // F03
reply.send({ ..., checkedIn: isCheckedIn(ticket) });

// F07: painel
const checkIns = await countCheckIns(pool, event.id);
```

A F04 pode ler `ticket.checkedInAt !== null` direto (a coluna é da F03, criada na 030) e não precisa esperar a F05:
`isCheckedIn` existe para as duas features usarem a mesma definição depois de integradas.

### Contrato com a tabela `tickets`
A única escrita da F05:
```sql
UPDATE tickets SET checked_in_at = now(), updated_at = now()
 WHERE id = $1 AND event_id = $2 AND status = 'confirmed' AND checked_in_at IS NULL
```
É a instrução da seção 2 da spec da F03 mais `event_id = $2` (defesa: o ingresso precisa ser do evento travado). Satisfaz
`tickets_checked_in_ck` (check-in só em `confirmed`/`refunded`). O cancelamento da F06 depois transforma o confirmado
com check-in em `refunded` sem apagar `checked_in_at`; «Check-ins» (F07) conta só `confirmed`, então o estornado sai da
contagem.

### Rotas
`POST /organizer/events/:id/checkin` — o caminho reservado pela F02 («`POST /organizer/events/:id/<ação>` (ex.:
`checkin`, `cancel`)»). Não há `GET` próprio: o campo aparece no `GET /organizer/events/:id` da F02, pela seção.

### Seção da página de gestão
`ManagementSection { id: 'checkin', order: 20 }`, registrada em `feature.managementSections`. A ordem 20 deixa espaço
para a F07 (painel) e a F06 (cancelamento) escolherem antes ou depois sem renumerar.

### Tabelas e migração
Nenhuma tabela nova e nenhuma migração `050_*.sql`: `checked_in_at` já existe (030, D9 da F03), a busca por código usa o
índice da `UNIQUE (code)` e `countCheckIns` usa `tickets_event_status_idx (event_id, status)`.

### Fora da pasta da feature
Nada. F05 não edita `src/features/index.ts`, `types.ts`, `app.ts` nem as pastas da F01, F02 e F03.

## 3. Decisões técnicas

**D1. A ordem de R10 é uma função pura.** `classifyCheckIn` recebe o estado já lido e devolve a primeira situação
verdadeira:
```
ticket = null ou ticket.eventId ≠ eventId ou eventStatus = null → invalid_ticket
eventStatus = 'cancelled'                                       → event_cancelled
ticket.status ≠ 'confirmed'                                     → not_confirmed
ticket.checkedInAt ≠ null                                       → already_used
senão                                                            → admitted
```
Consequências que os testes fixam: código de outro evento é «Ingresso inválido para este evento» mesmo se o outro evento
estiver cancelado ou o ingresso confirmado; em evento cancelado, ingresso pendente, recusado, cancelado ou estornado (com
ou sem check-in) é «Evento cancelado», nunca «Ingresso não confirmado», «Ingresso já utilizado» nem «Entrada liberada»
(X-F06-F05-01); evento em rascunho não tem ingressos, então todo código nele é inválido. *Descartado:* espalhar os `if`
pela rota (a ordem é o ponto central de R10 e merece teste de unidade exaustivo).

**D2. Código: o que o organizador digitou, normalizado pela F03.** `code` não-string (campo ausente, repetido) vira `''`;
`''` depois do `trim` é `invalid_ticket` sem consultar o banco. O resto vai para `findTicketByCode`, que normaliza com
`trim` + maiúsculas (` k7q2m9xa ` acha `K7Q2M9XA`). Código fora do formato simplesmente não existe → inválido. O código
digitado nunca volta no HTML. *Descartado:* validar o formato `^[A-HJ-NP-Z2-9]{8}$` antes com mensagem própria (R10 não
tem essa mensagem: código inexistente é «Ingresso inválido para este evento»).

**D3. Trava compartilhada da linha do evento, depois o ingresso (ordem evento → ingressos).** `checkIn` roda em
`withTransaction`:
1. `SELECT status FROM events WHERE id = $1 FOR SHARE` (null → `invalid_ticket`);
2. `findTicketByCode(code, tx)`;
3. `classifyCheckIn`; se não for `admitted`, termina (nada gravado);
4. `UPDATE` condicional da seção 2 com `RETURNING id`; uma linha → `admitted`;
5. zero linhas (outro check-in ganhou a corrida): relê o ingresso pelo `tx` (em READ COMMITTED cada instrução vê o
   último commit) e reclassifica → `already_used` (ou `not_confirmed`, se o status mudou).

`FOR SHARE` conflita com o `FOR UPDATE` do cancelamento (F06) e da compra (F03), então um check-in nunca vê o evento
publicado enquanto um cancelamento já transicionou os ingressos (sem trava, o check-in leria `published`, o `UPDATE`
acharia `refunded` e responderia «Ingresso não confirmado» em vez de «Evento cancelado»). Dois check-ins entre si não se
bloqueiam no evento (`FOR SHARE` é compatível com `FOR SHARE`): eles se encontram na linha do ingresso, onde o segundo
`UPDATE` espera o primeiro, reavalia `checked_in_at IS NULL` e não muda nada. Não há ciclo: ninguém que segura a linha de
um ingresso pede depois a linha do evento (o worker da F03 não trava evento e usa `SKIP LOCKED`). *Descartado:*
`lockEvent` da F02 (`FOR UPDATE`: serializaria check-ins entre si e esconderia o `UPDATE` condicional que o PRD pede);
nenhuma trava (a corrida com o cancelamento acima); `SERIALIZABLE` com retry (erro de serialização na porta do evento).

**D4. Dono primeiro, fora da transação; página relida depois.** A rota chama `loadOwnedEvent(organizerId, id)` antes de
olhar o corpo: evento alheio ou inexistente → 404 com o mesmo corpo do 404 da F02 (D5 da F02), inclusive com corpo
vazio ou sem `Content-Type`, e nenhum ingresso é tocado. O dono de um evento nunca muda, então checar fora da transação
é seguro. Depois do `checkIn`, a rota relê o evento (`loadOwnedEvent`) para desenhar a página com o status atual. A F02
não exporta `notFoundPage`; a F05 tem a mesma marcação
(`layout('Página não encontrada', '<p><a href="/">Voltar à vitrine</a></p>', user)`), e o teste compara os corpos byte a
byte. *Descartado:* 403 para evento alheio (confirma que o id existe); editar a F02 para exportar o 404 (fora da pasta,
sem necessidade).

**D5. Toda resposta de R10 é 200.** As cinco mensagens são o resultado normal da operação na porta, não erro do
pedido: a página de gestão volta com status 200 e a mensagem na seção. A distinção fica na mensagem (o que R10 exige) e
numa classe CSS (`checkin-liberada` para `admitted`, `checkin-recusada` para as demais). 404 só para R13; 302/403 das
guardas da F01. *Descartado:* 409/422 por mensagem (cinco códigos HTTP para uma tela que o organizador lê, e
«Entrada liberada» seria o único 200).

**D6. Resposta direta, sem redirecionar.** POST → 200 com a página, sem POST/redirect/GET: a mensagem vale para aquela
tentativa e não há onde guardá-la entre requisições (a sessão da F01 não tem flash). Recarregar a página pelo navegador
reenviaria o código e daria «Ingresso já utilizado», o que está certo. *Descartado:* 303 com a mensagem na query string
(o organizador poderia forjar a mensagem na URL).

**D7. O campo continua disponível em evento cancelado.** R10 permite trocar o campo por «Evento cancelado» ou mantê-lo;
a F05 mantém o campo em qualquer status (rascunho, publicado, cancelado) e a lista vale sempre. A seção não precisa
ler o evento para se desenhar, e o mesmo caminho (POST) responde «Evento cancelado» para qualquer código do evento
cancelado (X-F06-F05-01). *Descartado:* esconder o campo em evento cancelado (dois comportamentos para a F06 provar e uma
consulta a mais por página).

**D8. Uma linha de HTML para o resultado e para o formulário.** O resultado é
`<p id="checkin-resultado" class="checkin-liberada|checkin-recusada" role="status"><strong>MENSAGEM</strong></p>` numa
linha, e o `<strong>` traz só a mensagem exata, sem prefixo: o contrato a encontra com
`grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|...)</strong>'`. Nenhuma outra parte da página
da F05 usa `<strong>` com esses textos (a mensagem da F02 «Evento cancelado não pode ser alterado» não casa com
`Evento cancelado</strong>`).

## 4. Componentes

Pasta `src/features/f05-checkin/`:

| Arquivo | Conteúdo |
|---|---|
| `index.ts` | `feature: FeatureModule` (`id: 'F05'`, `register: registerRoutes`, `managementSections: [checkInSection]`); reexporta a API pública da seção 2. |
| `model.ts` | `CheckInOutcome`, `CHECKIN_MESSAGES`, `classifyCheckIn` (D1), `isCheckedIn`, `normalizeCodeInput(raw: unknown): string` (não-string → `''`, `trim`), `CHECKIN_SECTION_ID`, `checkInPath`. Puro: não importa `config`, `pool` nem outra feature em tempo de execução (só tipos). |
| `repo.ts` | SQL explícito: `lockEventStatusForCheckIn(tx, eventId)` (`SELECT status ... FOR SHARE`), `markCheckedIn(tx, ticketId, eventId)` (o `UPDATE` da seção 2, devolve `boolean`), `countCheckIns(db, eventId)`. |
| `checkin.ts` | `checkIn(eventId, code)` (D2, D3), com `withTransaction` e só o `tx` lá dentro. |
| `section.ts` | `checkInSection: ManagementSection` — `render({ eventId, flash })` devolve o HTML da seção (seção 5). |
| `views.ts` | `notFoundPage(user)` com a mesma marcação do 404 da F02 (D4); `html(reply, status, body)` local que termina em `\n`. |
| `routes.ts` | `POST /organizer/events/:id/checkin` com `onRequest: requireOrganizer` (seção 5). |

Migração: nenhuma (seção 2).
Testes: `tests/f05-units.test.ts` (só `model.ts`) e `tests/f05-checkin.test.ts` (integração HTTP + banco + worker).

## 5. Contratos HTTP

Entrada `application/x-www-form-urlencoded` com o campo `code`; resposta `text/html; charset=utf-8`, terminada em `\n`.

| Método e rota | Entrada | Saída | Status |
|---|---|---|---|
| `POST /organizer/events/:id/checkin` | visitante | `Location: /login`; nada gravado | 302 |
| | participante | «Acesso restrito a organizadores» (F01); nada gravado | 403 |
| | organizador que não é o dono, ou id inexistente (qualquer corpo, inclusive vazio e sem `Content-Type`) | «Página não encontrada», corpo igual ao `GET /organizer/events/:id` da F02 nas mesmas condições; nada gravado | 404 |
| | dono; qualquer `code` (inclusive vazio ou ausente) | página de gestão do evento com a mensagem de R10 na seção de check-in; grava `checked_in_at` só em «Entrada liberada» | 200 |

Seção de check-in, dentro de `<section id="secao-checkin">` (embrulho da F02), em toda página de gestão do dono:
1. `<h2>Check-in</h2>`
2. Só na resposta do POST: `<p id="checkin-resultado" class="checkin-liberada" role="status"><strong>Entrada liberada</strong></p>`
   (classe `checkin-recusada` nas outras quatro mensagens).
3. Numa linha: `<form method="post" action="/organizer/events/<id>/checkin"><label>Código do ingresso <input type="text"
   name="code" autocomplete="off" required></label> <button>Fazer check-in</button></form>` — sempre vazio (o código
   anterior não volta); com `autofocus` no `input` só na resposta do POST, para o próximo código.

Mensagens exatas:

| Situação | Mensagem |
|---|---|
| código vazio, ausente, inexistente, de outro evento ou evento sem ingressos | `Ingresso inválido para este evento` |
| evento cancelado (código do próprio evento) | `Evento cancelado` |
| ingresso do evento pendente ou recusado (evento não cancelado) | `Ingresso não confirmado` |
| ingresso confirmado que já passou pelo check-in | `Ingresso já utilizado` |
| ingresso confirmado, sem check-in, de evento não cancelado | `Entrada liberada` |
| evento alheio ou inexistente | `Página não encontrada` |
| participante na rota (F01) | `Acesso restrito a organizadores` |
| título da seção, rótulo e botão | `Check-in`, `Código do ingresso`, `Fazer check-in` |

## 6. Modelo de dados

Sem DDL: a F05 usa a coluna da F03.
```sql
-- 030_tickets.sql (F03), já no main
checked_in_at TIMESTAMPTZ,  -- nula; só a F05 escreve
CONSTRAINT tickets_checked_in_ck CHECK (checked_in_at IS NULL OR status IN ('confirmed', 'refunded'))
```

Consultas da F05:
- trava: `SELECT status FROM events WHERE id = $1 FOR SHARE`
- ingresso: `findTicketByCode(code, tx)` da F03 (`SELECT ... FROM tickets WHERE code = $1`)
- marcação: o `UPDATE` da seção 2, com `RETURNING id`
- releitura depois de zero linhas: `findTicketByCode(code, tx)` de novo
- «Check-ins»: `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status = 'confirmed' AND checked_in_at IS NOT NULL`

## 7. Estratégia de testes

`tests/f05-units.test.ts` (importa só `model.ts`):
- `CHECKIN_MESSAGES` com as cinco strings exatas da seção 1.
- `classifyCheckIn`, exaustivo: para `eventStatus` ∈ {`draft`, `published`, `cancelled`, `null`}, ingresso ∈ {nulo, de
  outro evento, do evento} × `status` ∈ os cinco × `checkedInAt` ∈ {nulo, data} (só onde o CHECK permite), confere a
  primeira situação verdadeira da tabela da seção 1 (oráculo escrito como a lista do brief, não como a implementação).
  Casos nomeados: outro evento confirmado → inválido; evento cancelado + estornado com check-in → «Evento cancelado»;
  cancelado + pendente → «Evento cancelado»; publicado + recusado → não confirmado; publicado + confirmado com check-in →
  já utilizado.
- `normalizeCodeInput`: `' k7q2m9xa '` → `'k7q2m9xa'` (a caixa fica com a F03), `undefined`, `['A','B']`, `42` → `''`.
- `isCheckedIn`; `checkInPath('evt_x')` → `/organizer/events/evt_x/checkin`.

`tests/f05-checkin.test.ts` (HTTP contra `APP_URL`, `redirect: 'manual'`, cookies das contas da seed; banco via
`DATABASE_URL`; worker real com `GATEWAY_DELAY_SCALE` dos gates; nomes com sufixo aleatório). Cada teste cria e publica
o próprio evento pelas rotas da F02 e compra pela vitrine da F03 (`4000000000000001` confirma; `4000000000000002`
recusa). Ingresso pendente estável é inserido direto no banco com `payment_due_at = now() + interval '1 hour'` (o teste
não pode parar o worker); cancelamento é simulado no banco, numa transação que trava a linha do evento
(`FOR UPDATE`) e roda as duas instruções que a F06 vai usar (evento `cancelled` + `cancelled_at`; ingressos
`confirmed → refunded`, `pending → cancelled`).
- **F05-AC-01 / X-F05-F03-01:** página de gestão do dono tem a seção, o formulário e nenhum resultado; código vazio,
  inexistente e de outro evento confirmado → «Ingresso inválido para este evento»; pendente e recusado → «Ingresso não
  confirmado»; confirmado digitado em minúsculas com espaços → «Entrada liberada», `checked_in_at` preenchido e `status`
  ainda `confirmed`; de novo → «Ingresso já utilizado» com `checked_in_at` igual; o código do outro evento, no próprio
  evento → «Entrada liberada». Ingresso de canal `partner` (inserido no banco, sem comprador) confirmado → «Entrada
  liberada» igual ao da vitrine. Cada resposta 200 traz exatamente uma das cinco mensagens.
- **F05-AC-01 (ordem com evento cancelado):** depois do cancelamento simulado: código de outro evento → inválido;
  estornado com check-in, estornado sem check-in, cancelado (era pendente) e recusado → «Evento cancelado»; nenhum
  `checked_in_at` muda; a seção continua na página do evento cancelado.
- **F05-AC-02:** três rodadas, cada uma com um ingresso confirmado novo, de 20 POSTs simultâneos (`Promise.all`) do
  mesmo código → exatamente 1 «Entrada liberada» e 19 «Ingresso já utilizado», todos 200. Mais uma rodada com o
  cancelamento simulado disparado no meio dos check-ins: cada resposta é «Entrada liberada» (antes do cancelamento) ou
  «Evento cancelado» (depois), nunca «Ingresso não confirmado», e no máximo uma «Entrada liberada».
- **F05-AC-03 / X-F05-F02-01:** o organizador B, com o código confirmado de A: `POST` no evento de A → 404 com corpo
  igual ao `GET` de B na página de gestão de A e ao `POST` num id inexistente, sem nome do evento nem formulário; com
  corpo vazio e sem `Content-Type` → 404; o mesmo código no evento do próprio B → «Ingresso inválido para este evento»;
  visitante → 302 `/login`; participante → 403 «Acesso restrito a organizadores»; `checked_in_at` continua nulo; depois,
  A → «Entrada liberada».

Os critérios em que a F05 é provedora (X-F06-F05-01, X-F07-F05-01, X-F07-F04-02) ficam nos contratos da F06 e da F07,
usando a rota, `checkIn`, `countCheckIns`, `isCheckedIn` e a coluna `checked_in_at` desta spec.
