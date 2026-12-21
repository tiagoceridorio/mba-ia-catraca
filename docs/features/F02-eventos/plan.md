# Plano: F02 Eventos e gestão

**Pré-requisitos:** F01 integrada no `main` (`requireOrganizer`, `sessionUser`, `getSessionUser`, tabela `users`, contas da
seed `org.a@example.com`, `org.b@example.com`, `participante@example.com`); ler [spec.md](spec.md) e
[contract.md](contract.md). Tudo roda em container; verificar com `./scripts/gates.sh`.

### Etapa 1: Migração e módulos puros
1. Criar `src/db/migrations/020_events.sql` com a tabela `events`, os dois CHECKs de coerência e os dois índices
   exatamente como na seção 6 da spec.
2. Criar `model.ts` (`EventStatus`, `EventRecord`, `EventInput`, `isOnSale`, `availableSeats`, `canEdit`, `canPublish`,
   `capacityError`, `EVENT_CANCELLED_MESSAGE`), `validation.ts` (`parsePriceToCents`, `parseStartsAt` com `-03:00`,
   `validateEventForm(body, now)` com as mensagens exatas da seção 5) e `format.ts` (`formatCents`, `formatStartsAt`,
   `toDateTimeLocal`, `toApiStartsAt`, `statusLabel`). Nenhum deles importa `config.ts` nem `pool.ts`.
3. Criar `tests/f02-units.test.ts` com os casos puros da seção 7 da spec.

### Etapa 2: Repositório, criação e «Meus eventos»
1. Criar `repo.ts` com o SQL da seção 6 da spec (`insertEvent` sem a coluna `status`, `listEventsByOrganizer`,
   `loadOwnedEvent`, `lockOwnedEvent`, `getEvent`, `lockEvent`, `listOnSaleEvents`, `updateEvent`, `publishEvent`,
   `toRecord`).
2. Criar `views.ts` (lista «Meus eventos» com um `<li>` por linha, formulário de evento, página 404 «Página não
   encontrada») e `routes.ts` com `GET /organizer/events`, `GET /organizer/events/new` e `POST /organizer/events`, todas
   com `onRequest: requireOrganizer`; criação 303 para a página de gestão, 422 com mensagens e valores de volta.
3. Ligar `register` em `feature` no `index.ts`.
4. Em `tests/f02-events.test.ts`: criação válida (rascunho do organizador logado, `status` e `organizer_id` do corpo
   ignorados), criações inválidas sem linha nova, lista de A sem os eventos de B, e X-F02-F01-01 (visitante 302,
   participante 403, nenhuma linha).

### Etapa 3: Página de gestão, edição e publicação
1. Criar `seats.ts` (`registerOccupiedSeatsCounter`, `countOccupiedSeats` com contador padrão 0) e `management.ts`
   (`managementPath`, `renderManagementPage` com dados, edição, Publicar só em rascunho, formulários ocultos em evento
   cancelado e as seções de `managementSections()` em ordem, `flash` só para a seção indicada).
2. Adicionar `GET /organizer/events/:id`, `POST /organizer/events/:id/edit` (transação da D4: trava o evento do dono →
   404 → 409 cancelado → 422 → contagem → 409 lotação → `UPDATE`) e `POST /organizer/events/:id/publish` (trava, 404,
   409 cancelado, no-op se publicado). Evento alheio ou inexistente dá 404 antes de olhar o corpo.
3. Testes: página do dono com dados e ações; edição válida e inválida (inclusive evento com início já passado, posto no
   banco); publicação e republicação sem mudar `published_at`; evento posto em `cancelled` no banco responde 409 e não
   mostra formulários; B recebe 404 em `GET`, edição (válida e vazia) e publicação, com a linha intacta.

### Etapa 4: Vitrine e API pública
1. Adicionar `GET /` (vitrine): `listOnSaleEvents` + `countOccupiedSeats` + `availableSeats`, um `<li>` por linha com
   link `/events/<id>`, data, local, preço e «Vagas disponíveis: N» (ou «Ingressos esgotados»), nav com
   `getSessionUser`; vazio → «Nenhum evento à venda no momento».
2. Reexportar no `index.ts` toda a API pública da seção 2 da spec (`loadOwnedEvent`, `lockOwnedEvent`, `getEvent`,
   `lockEvent`, `listOnSaleEvents`, `isOnSale`, `availableSeats`, `registerOccupiedSeatsCounter`, `countOccupiedSeats`,
   `managementPath`, `renderManagementPage`, `formatCents`, `formatStartsAt`, `toApiStartsAt`, `statusLabel`,
   `EVENT_CANCELLED_MESSAGE`, tipos).
3. Testes: rascunho fora e publicado dentro da vitrine sem cookie, preço editado refletido, evento cancelado (posto no
   banco) fora da vitrine; conferência manual de cada item do `contract.md` contra `./scripts/up.sh`, e dos itens
   `UI-GUARD-*` do contrato da F01 (as rotas novas não podem mudar a guarda).
