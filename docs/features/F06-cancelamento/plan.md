# Plano: F06 Cancelamento

**Pré-requisitos:** F01–F05 integradas no `main` (`requireOrganizer`, `sessionUser`; `lockOwnedEvent`, `loadOwnedEvent`,
`renderManagementPage`, `managementPath`, `formatStartsAt`, `EventRecord`, `EventStatus` e a página de gestão chamando
`managementSections()`; `TicketStatus`, a tabela `tickets` e o worker do gateway; as três rotas da API de parceiros com
a chave `catraca-parceiro-dev`; a rota de check-in e `CHECKIN_MESSAGES`); contas da seed `org.a@example.com`,
`org.b@example.com` e `participante@example.com`; ler [spec.md](spec.md) e [contract.md](contract.md). Trabalho só em
`src/features/f06-cancellation/` e `tests/f06-*.test.ts`, sem migração. Tudo roda em container; verificar com
`./scripts/gates.sh`.

### Etapa 1: Regra pura do cancelamento
1. Criar `src/features/f06-cancellation/model.ts` com `CancelResult`, `canCancel`, `ticketStatusOnCancel`,
   `CANCEL_NOT_PUBLISHED_MESSAGE` (`Só evento publicado pode ser cancelado`), `CANCEL_SECTION_ID` (`cancelamento`) e
   `cancelPath`. Só imports de tipo de outras features; nada de `config` ou `pool`.
2. Criar `tests/f06-units.test.ts` com os casos da seção 7 da spec (os cinco status de `ticketStatusOnCancel`, os três
   de `canCancel`, mensagem, id e caminho).

### Etapa 2: Serviço `cancelEvent` numa transação
1. Criar `repo.ts` com `markEventCancelled` (`UPDATE events ... WHERE id = $1 AND status = 'published'`),
   `transitionTicketsOnCancel` (a instrução única da seção 2 da spec, com `RETURNING status`, contando `refunded` e
   `cancelled`), `countRefunded` e `countCancelledTickets`.
2. Criar `cancel.ts` com `cancelEvent(organizerId, eventId)`: `withTransaction` → `lockOwnedEvent` (nulo →
   `not_found`) → `canCancel` (falso → `not_published`, nada gravado) → `markEventCancelled` →
   `transitionTicketsOnCancel` → `cancelled` com as contagens. Dentro da transação, só o `tx`.
3. Reexportar a API pública da seção 2 da spec em `index.ts` (o `feature` ainda só com `id`); gates verdes (typecheck e
   unidades).

### Etapa 3: Seção na página de gestão e rota
1. Criar `views.ts` (`notFoundPage` com a mesma marcação do 404 da F02, `html` que termina em `\n`,
   `cancelSectionHtml` com os três estados da D7 e o resultado 409 numa linha) e `section.ts` (`cancelSection`,
   `id: 'cancelamento'`, `order: 90`, lê o evento com `loadOwnedEvent` e as contagens só quando cancelado).
2. Criar `routes.ts` com `POST /organizer/events/:id/cancel` (`onRequest: requireOrganizer`; corpo ignorado;
   `cancelEvent`; `not_found` → 404; `not_published` → `renderManagementPage` com status 409 e
   `flash: { section: 'cancelamento', message }`; `cancelled` → 303 para `managementPath`) e ligar `register` e
   `managementSections` em `feature`.
3. Criar `tests/f06-cancellation.test.ts` com F06-AC-02, X-F06-F04-01, F06-AC-01, X-F06-F02-01 e F06-AC-04 da seção 7
   da spec (transições imediatas com vitrine e API, efeitos nas rotas das outras features, 404 de B igual ao da F02,
   409 do rascunho e do segundo cancelamento, os três estados da seção).

### Etapa 4: Gateway tardio, check-in e concorrência
1. Adicionar ao `tests/f06-cancellation.test.ts` o F06-AC-03 e o X-F06-F03-01 (pendentes com resposta futura e
   vencida continuam `cancelled` depois de `40 × escala + 2` s; evento de controle prova que o worker rodou) e a
   corrida com o worker (D3 da spec: 20 pendentes vencidos por rodada, nenhum `pending`/`confirmed` sobra).
2. Adicionar o X-F06-F05-01 (três códigos → «Evento cancelado», `checked_in_at` preservado) e as corridas da D2:
   compras simultâneas pela vitrine e pela API com o cancelamento no meio, 10 cancelamentos simultâneos (um 303),
   edição × cancelamento e check-ins × cancelamento.
3. Conferir manualmente cada item do `contract.md` contra `./scripts/up.sh` com tempos reais do gateway (worker parado
   e religado no `WORKER-LATE-01`) e os itens das features anteriores que leem a página de gestão (`UI-MANAGE-01` da
   F02, `UI-SECTION-01` e `UI-R10-02` da F05), que precisam continuar passando com a seção nova.
