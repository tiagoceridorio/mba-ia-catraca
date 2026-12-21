# Plano: F04 API de parceiros

**Pré-requisitos:** F02 e F03 integradas no `main` (`listOnSaleEvents`, `availableSeats`, `toApiStartsAt`;
`purchaseTicket`, `occupiedSeats`, `getTicket`, `isValidCardNumber`, `TicketRecord`; tabelas `events` e `tickets` com
`channel` e `checked_in_at`; worker do gateway); `config.partnerApiKey` na fundação (`PARTNER_API_KEY`, padrão
`catraca-parceiro-dev` no `compose.yaml` e no `compose.gates.yaml`); ler [spec.md](spec.md) e
[contract.md](contract.md). Trabalho na worktree da W4 (`./scripts/worktree.sh F04 api-parceiros 8084`), em paralelo com
a F05: não tocar em `src/features/f05-checkin/` nem em `tests/f05-*`. Tudo roda em container; verificar com
`./scripts/gates.sh`.

### Etapa 1: Módulos puros
1. Criar `errors.ts` (`PARTNER_ERRORS` com `unauthorized`, `invalid_request`, `event_not_available`, `sold_out`,
   `ticket_not_found`, `internal_error`; `errorBody(code)`) e `key.ts` (`isPartnerKey` com `sha256` +
   `timingSafeEqual`, sensível a maiúsculas, sem `trim`, recusando tudo que não seja `string` não vazia).
2. Criar `validation.ts` (`parsePurchaseBody`: `JSON.parse` do texto, objeto não nulo e não array, `buyerEmail` pela
   regra da F01 e `cardNumber` por `isValidCardNumber` da F03) e `serialize.ts` (`toPartnerEvent`, `toPartnerPurchase`,
   `toPartnerTicket` com as chaves na ordem do brief). Importar só os arquivos puros das outras features (D8 da spec).
3. Criar `tests/f04-units.test.ts` com os casos puros da seção 7 da spec.

### Etapa 2: Escopo da API, chave, listagem e consulta
1. Criar `routes.ts` com `registerRoutes(scope)`: `onRequest` que responde 401 `unauthorized` quando
   `isPartnerKey(request.headers['x-api-key'], config.partnerApiKey)` é falso; `removeAllContentTypeParsers()` e parser
   `'*'` como texto (8 KiB); `setErrorHandler` que transforma `FST_ERR_CTP_*` em 422 `invalid_request` e o resto em 500
   `internal_error`. Ligar `register` em `feature` no `index.ts` e reexportar `PARTNER_ERRORS` e os tipos.
2. Adicionar `GET /api/partner/events` (`listOnSaleEvents` + `occupiedSeats` + `availableSeats` por evento) e
   `GET /api/partner/tickets/:ticketId` (`getTicket`; nulo → 404 `ticket_not_found`).
3. Criar `tests/f04-partner-api.test.ts` com F04-AC-01, F04-AC-02 (cancelado posto no banco), F04-AC-04 (`checked_in_at`
   posto no banco) e X-F04-F02-01; adicionar ao `README.md` a seção «API de parceiros» (chave `catraca-parceiro-dev`,
   cabeçalho `X-Api-Key`, um `curl` por rota), exigida pelo brief.

### Etapa 3: Compra pela API
1. Adicionar `POST /api/partner/events/:eventId/purchases` (`bodyLimit` 8 KiB): `parsePurchaseBody` → 422; depois
   `purchaseTicket({ eventId, buyer: { userId: null, email }, cardNumber, channel: 'partner' })` →
   202 `toPartnerPurchase`, 404 `event_not_available`, 409 `sold_out` (e `invalid_card` → 422 por defesa).
2. Testes: F04-AC-03 (cada 422 sem linha, inclusive em evento inexistente e esgotado; 404 para inexistente, rascunho e
   cancelado; 409; e-mail do participante da seed sem vínculo à conta), X-F04-F03-01 (esgotado por um canal vale para o
   outro e a rajada mista 15 + 15 em lotação 5), X-F04-F03-02 (cinco rodadas de 30 compras simultâneas em lotação 5) e
   X-F04-F03-03 (pendente → confirmado/recusado pelo worker e a vaga liberada na listagem).
3. Conferência manual de cada item do `contract.md` contra `./scripts/up.sh` (tempos reais do gateway, porta da
   worktree no lugar de 8080) e dos itens da F03 que compram pela vitrine (`UI-BURST-01`, `UI-SEAT-01`), que precisam
   continuar passando.
