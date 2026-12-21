# Plano: F03 Compra e vagas

**Pré-requisitos:** F01 e F02 integradas no `main` (`requireParticipant`, `sessionUser`, `getSessionUser`,
`normalizeEmail`; `lockEvent`, `getEvent`, `isOnSale`, `availableSeats`, `registerOccupiedSeatsCounter`, `formatCents`,
`formatStartsAt`; tabelas `users` e `events`; contas da seed `org.a@example.com` e `participante@example.com`); ler
[spec.md](spec.md) e [contract.md](contract.md). O `src/worker.ts` da fundação já chama `workerTick` em laço. Tudo roda
em container; verificar com `./scripts/gates.sh`.

### Etapa 1: Migração e módulos puros
1. Criar `src/db/migrations/030_tickets.sql` com a tabela `tickets`, os quatro CHECKs de coerência e os três índices
   exatamente como na seção 6 da spec (inclusive `checked_in_at`, nula, para a F05).
2. Criar `model.ts` (tipos, `ticketStatusLabel`, `isValidCardNumber`, `cardLast4`, alfabeto e regex do código,
   `generateTicketCode(randomInt)`, `normalizeTicketCode`, mensagens exatas) e `gateway.ts` (`GATEWAY_RULES`,
   `drawGatewayResponse(last4, random, scale)` com o topo da faixa 0,5 s abaixo do máximo do brief). Nenhum dos dois
   importa `config.ts` nem `pool.ts`.
3. Criar `tests/f03-units.test.ts` com os casos puros da seção 7 da spec.

### Etapa 2: Contador de vagas e serviço de compra
1. Criar `repo.ts` com o SQL da seção 6 (`occupiedSeats`, `insertTicket` com `ON CONFLICT (code) DO NOTHING`,
   `getTicket`, `findTicketByCode`, `listTicketsByBuyer`, `toRecord`) e, no `index.ts`, chamar
   `registerOccupiedSeatsCounter(occupiedSeats)` no topo do módulo e reexportar a API pública da seção 2.
2. Criar `purchase.ts` com `purchaseTicket`: cartão (sem transação) → `withTransaction` com `lockEvent` → à venda →
   `occupiedSeats(tx)` → vaga → sorteio do gateway com `config.gatewayDelayScale` → `insertTicket` com o preço da linha
   travada e até 5 tentativas de código. Dentro da transação, só o `tx`.
3. Teste de integração mínimo pela edição da F02: com ingressos inseridos direto no banco (pendente e confirmado), a
   vitrine mostra as vagas descontadas e a redução abaixo das ocupadas dá 409; recusado e cancelado não contam.

### Etapa 3: Página do evento e compra pela vitrine
1. Criar `views.ts` (página do evento com formulário para participante, «Entre para comprar» para visitante, aviso para
   organizador, «Ingressos esgotados» no lugar do formulário sem vaga; página 404 «Evento indisponível para venda» que não
   ecoa id nem caminho) e `routes.ts` com `GET /events/:id` e `POST /events/:id/purchase` (`onRequest:
   requireParticipant`; 303 `/me/tickets`, 422, 404, 409 conforme a seção 5 e a D2 da spec).
2. Ligar `register` em `feature` no `index.ts`.
3. Testes: F03-AC-03, F03-AC-05 (cartões inválidos sem linha), F03-AC-04 (cinco rodadas de 30 compras simultâneas em
   lotação 5 e a rodada concorrente com edição de lotação), X-F03-F02-01 (rascunho, cancelado posto no banco,
   inexistente), X-F03-F02-02 (preço pago) e X-F03-F02-03 (redução e aumento de lotação com pendentes).

### Etapa 4: Worker do gateway e «Meus ingressos»
1. Adicionar `applyDueGatewayResponses(db, limit = 200)` em `repo.ts` com o `UPDATE` condicional da D6
   (`FOR UPDATE SKIP LOCKED`, `AND t.status = 'pending'`) e ligar `workerTick` em `feature`.
2. Adicionar `GET /me/tickets` (`onRequest: requireParticipant`): um `<li id="ticket-<id>">` por linha com nome do
   evento, início, `Status: <rótulo>`, `Código: <código>` e preço pago; vazio → «Você ainda não comprou ingressos».
3. Testes: F03-AC-01 (pendente → confirmado nos tempos escalados), F03-AC-02 (recusa libera a vaga), F03-AC-05 (tempos e
   resultado por final), F03-AC-06 (ingresso cancelado no banco não muda, resposta aplicada uma vez, resposta já vencida
   aplicada) e X-F03-F01-01; depois, conferência manual de cada item do `contract.md` contra `./scripts/up.sh` (tempos
   reais) e dos itens da F02 que leem vagas (`UI-PUBLISH-01`, `UI-PUBLISH-02`), que precisam continuar passando.
