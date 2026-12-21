# Plano: F05 Check-in

**Pré-requisitos:** F01, F02 e F03 integradas no `main` (`requireOrganizer`, `sessionUser`; `loadOwnedEvent`,
`renderManagementPage`, `managementPath`, `EventRecord`, `EventStatus`, a página de gestão chamando
`managementSections()`; `findTicketByCode`, `TicketRecord`, `TicketStatus`, a coluna `tickets.checked_in_at` e o worker
do gateway); contas da seed `org.a@example.com`, `org.b@example.com` e `participante@example.com`; ler
[spec.md](spec.md) e [contract.md](contract.md). Trabalho na worktree da F05 (`./scripts/worktree.sh F05 checkin <porta>`),
em paralelo com a F04, sem tocar fora de `src/features/f05-checkin/` e `tests/f05-*.test.ts`. Tudo roda em container;
verificar com `./scripts/gates.sh`.

### Etapa 1: Regra de R10 pura
1. Criar `src/features/f05-checkin/model.ts` com `CheckInOutcome`, `CHECKIN_MESSAGES` (as cinco mensagens exatas),
   `classifyCheckIn` na ordem da D1 da spec, `isCheckedIn`, `normalizeCodeInput`, `CHECKIN_SECTION_ID` e `checkInPath`.
   Só imports de tipo de outras features; nada de `config` ou `pool`.
2. Criar `tests/f05-units.test.ts` com os casos da seção 7 da spec, inclusive a varredura exaustiva de `classifyCheckIn`
   contra um oráculo escrito na forma da lista do brief.

### Etapa 2: Serviço `checkIn` com trava compartilhada e marcação condicional
1. Criar `repo.ts` com `lockEventStatusForCheckIn` (`SELECT status FROM events WHERE id = $1 FOR SHARE`),
   `markCheckedIn` (o `UPDATE ... WHERE id = $1 AND event_id = $2 AND status = 'confirmed' AND checked_in_at IS NULL
   RETURNING id`) e `countCheckIns`.
2. Criar `checkin.ts` com `checkIn(eventId, code)`: código vazio → inválido sem banco; senão `withTransaction` com trava
   do evento → `findTicketByCode(code, tx)` → `classifyCheckIn` → `markCheckedIn` só em `admitted` → zero linhas relê e
   reclassifica. Dentro da transação, só o `tx`.
3. Reexportar a API pública da seção 2 da spec em `index.ts` (o `feature` ainda só com `id`); gates verdes (typecheck e
   unidades).

### Etapa 3: Seção na página de gestão e rota
1. Criar `section.ts` (`checkInSection`, `id: 'checkin'`, `order: 20`: título, resultado numa linha só quando há
   `flash`, formulário numa linha com `name="code"` vazio) e `views.ts` (`notFoundPage` com a mesma marcação do 404 da
   F02 e `html` que termina em `\n`).
2. Criar `routes.ts` com `POST /organizer/events/:id/checkin` (`onRequest: requireOrganizer`; `loadOwnedEvent` antes do
   corpo → 404; `checkIn`; relê o evento; `renderManagementPage` com status 200 e `flash: { section: 'checkin', message }`)
   e ligar `register` e `managementSections` em `feature`.
3. Criar `tests/f05-checkin.test.ts` com F05-AC-01 e X-F05-F03-01: seção na página, as cinco mensagens (vazio,
   inexistente, outro evento, pendente inserido no banco, recusado, confirmado em minúsculas com espaços, repetido,
   canal `partner`) e a ordem com o cancelamento simulado no banco.

### Etapa 4: Concorrência e acesso
1. Adicionar ao `tests/f05-checkin.test.ts` o F05-AC-02: três rodadas de 20 check-ins simultâneos do mesmo código
   (exatamente uma «Entrada liberada») e a rodada com o cancelamento simulado no meio (nunca «Ingresso não confirmado»,
   no máximo uma liberada).
2. Adicionar F05-AC-03 e X-F05-F02-01: B no evento de A → 404 igual ao da F02 (também com corpo vazio e sem
   `Content-Type`), o código de A no evento de B → inválido, visitante 302, participante 403, nada gravado, A libera
   depois.
3. Conferir manualmente cada item do `contract.md` contra `./scripts/up.sh` (tempos reais do gateway, worker parado e
   religado no `UI-R10-01`) e os itens da F02 e da F03 que leem a página de gestão (`UI-MANAGE-01` e `UI-OWNER-02`
   da F02, `UI-CAPACITY-01` da F03), que precisam continuar passando com a seção nova.
