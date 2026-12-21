# Contract: F04 API de parceiros

Fonte: [PRD §6 e §9 F04](../../PRD.md), [spec.md](spec.md), seção «API de parceiros (contrato fixo)» do
[brief](../../brief.md). Os comandos rodam no host, a partir da raiz do repositório, contra o produto em
`http://localhost:8080` (projeto Compose `catraca`), subido com banco limpo. Cada bloco `sh` traz um comando por linha,
sem variáveis de shell; os valores são fixos (nomes de evento terminados em `F04`, e-mails `*.f04@example.com`, que não
colidem porque o banco começa limpo). Arquivos temporários ficam em `/tmp/f04-*`. Para repetir um item, recomece com
banco limpo (`./scripts/down.sh --clean` e `./scripts/up.sh`) e refaça as sessões. A data dos eventos é fixa no futuro:
`2030-03-10T21:00` (horário de Brasília), que a API devolve como `2030-03-10T21:00:00-03:00`.

**Chave.** A chave de parceiro é a da seção «API de parceiros» do `README.md`: `catraca-parceiro-dev` (padrão do
`compose.yaml`). Os comandos com chave mandam `-H "X-Api-Key: catraca-parceiro-dev"`.

**Saída das respostas JSON.** O corpo JSON não termina em quebra de linha. Nos comandos que imprimem o corpo, o `-w`
acrescenta depois dele um espaço, um rótulo e o status; a linha esperada é, por exemplo,
`{"error":"unauthorized"} events-sem-chave 401`. O corpo é comparado inteiro, caractere a caractere.

**Ids e códigos gerados.** Ids de evento (`evt_` + 12 hex) e de ingresso (`tkt_` + 12 hex) e códigos (8 caracteres) só
existem depois da criação. Quando um item precisa deles, o bloco anterior termina com uma consulta SQL ou um `grep -o`
que os imprime; copie esse valor literal no lugar de `<ID>`, `<ID1>`, `<TKT1>`, `<CODE1>` etc. nos comandos do bloco
seguinte antes de rodá-los. Nas expectativas, cada marcador é o mesmo valor impresso.

**Gateway com tempos reais.** O avaliador roda com `GATEWAY_DELAY_SCALE=1` (padrão do `compose.yaml`): finais `0001` e
`0002` respondem em 2–5 s; `0003` em 30–40 s. Os `sleep` dos itens já dão a folga; não encurte. Cartões usados:
`4000000000000001` (aprova, rápido), `4000000000000002` (recusa, rápido), `4000000000000003` (aprova, lento).

## Prerequisites
- **Ambiente no ar** — `./scripts/up.sh` no commit avaliado, com banco limpo; `curl -s http://localhost:8080/health`
  responde `{"ok":true}`; `docker compose -p catraca ps --status running --services | sort` imprime `app`, `db`,
  `worker`.
  Used by: todos os itens.
- **Chave de parceiro documentada** — o `README.md` tem a seção «API de parceiros» com a chave `catraca-parceiro-dev` e
  o cabeçalho `X-Api-Key`; conferir com `grep -c -e 'catraca-parceiro-dev' -e 'X-Api-Key' README.md` (≥ 2). O app sobe
  com `PARTNER_API_KEY` no padrão do `compose.yaml`.
  Used by: todos os itens.
- **Seed carregada** (estado persistente criado pela subida) — contas da F01, na seção «Credenciais» do `README.md`:
  Organizador A `org.a@example.com` / `catraca-org-a`, Organizador B `org.b@example.com` / `catraca-org-b`,
  Participante Demo `participante@example.com` / `catraca-participante`.
  Used by: todos os itens.
- **Sessões** — rodar uma vez antes dos itens (os arquivos de cookie valem 7 dias):
  ```sh
  curl -s -o /dev/null -c /tmp/f04-a.jar -w 'A %{http_code}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f04-b.jar -w 'B %{http_code}\n' --data-urlencode "email=org.b@example.com" --data-urlencode "password=catraca-org-b" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f04-p.jar -w 'P %{http_code}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
  ```
  As três linhas são `A 303`, `B 303` e `P 303`. Used by: todos os itens (`/tmp/f04-a.jar` = organizador A, que cria e
  publica os eventos; `/tmp/f04-b.jar` = organizador B, em `API-LIST-01`; `/tmp/f04-p.jar` = participante da seed,
  comprador pela vitrine em `API-BUY-01`, `API-TICKET-01`, `API-SHARED-01`).
- **Consulta ao banco** — `docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "<sql>"`.
  Used by: todos os itens (ids, linhas de `tickets` e status).
- **Escrita no banco da própria linha do item** — dois itens gravam no banco uma transição que pertence a uma feature
  ainda inexistente na W4, só na linha que o próprio item criou: `API-LIST-02` põe o próprio evento em `cancelled` (o que
  a F06 fará) para provar que ele sai da listagem e da venda; `API-TICKET-01` grava `checked_in_at` num ingresso
  confirmado do próprio item (o que a F05 fará) para provar que a consulta devolve `checkedIn: true`. Não tocam seed,
  relógio, código nem linhas de outros itens.
  Used by: `API-LIST-02`, `API-TICKET-01`.
- **Configuração** — nenhuma além do padrão do `compose.yaml` (`PARTNER_API_KEY=catraca-parceiro-dev`,
  `GATEWAY_DELAY_SCALE=1`, `WORKER_INTERVAL_MS=200`).

## Quality gates
- **gates** — `./scripts/gates.sh` — sai 0 e imprime `GATES: OK`

## Coverage Manifest
| Critério | Itens |
|---|---|
| **F04-AC-01** As três rotas respondem 401 `{"error":"unauthorized"}` sem `X-Api-Key` ou com chave inválida | `API-AUTH-01`, `API-AUTH-02` |
| **F04-AC-02** `GET /api/partner/events` devolve os campos do contrato fixo, só de eventos publicados e não cancelados (R02) | `API-LIST-01`, `API-LIST-02` |
| **F04-AC-03** A compra responde 202 com `pending`; erros na ordem 422 `invalid_request`, 404 `event_not_available`, 409 `sold_out` (R06, R07) | `API-BUY-01`, `API-BUY-02`, `API-BUY-03` |
| **F04-AC-04** `GET /api/partner/tickets/{id}` devolve o ingresso de qualquer canal; inexistente → 404 `ticket_not_found` | `API-TICKET-01` |
| **X-F04-F02-01** Rascunho fica fora da listagem da API; publicado aparece com `availableSeats` e `priceCents` (F02 → F04, R02, R05) | `API-SEATS-01`, `API-LIST-01` |
| **X-F04-F03-01** Compra pela API ocupa a mesma lotação da vitrine: com o evento lotado pela API a vitrine mostra «Ingressos esgotados», e vice-versa (F03 → F04, R05, R07) | `API-SHARED-01` |
| **X-F04-F03-02** Duas rodadas de 30 compras simultâneas pela API, em eventos novos com lotação 5, dão exatamente 5×202 e 25×409 (F03 → F04, R07) | `API-BURST-01` |
| **X-F04-F03-03** O ingresso da API passa por pendente → confirmado/recusado pelo gateway e a recusa libera a vaga na listagem (F03 → F04, R08) | `API-GATEWAY-01` |

## HTTP API

### Chave `X-Api-Key`

#### `API-AUTH-01` — as três rotas respondem 401 sem chave, com chave vazia ou inválida, e não criam ingresso
- given: ambiente no ar; sessão de A; nenhum evento `Chave F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Chave F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Chave F04'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -w ' events-sem-chave %{http_code} %{content_type}\n' http://localhost:8080/api/partner/events
  curl -s -H "X-Api-Key;" -w ' events-vazia %{http_code}\n' http://localhost:8080/api/partner/events
  curl -s -H "X-Api-Key: errada" -w ' events-errada %{http_code}\n' http://localhost:8080/api/partner/events
  curl -s -H "X-Api-Key: CATRACA-PARCEIRO-DEV" -w ' events-maiusculas %{http_code}\n' http://localhost:8080/api/partner/events
  curl -s -H "X-Api-Key: catraca-parceiro-dev-x" -w ' events-sufixo %{http_code}\n' http://localhost:8080/api/partner/events
  curl -s -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' compra-sem-chave %{http_code} %{content_type}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key;" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' compra-vazia %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: errada" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' compra-errada %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -w ' ticket-sem-chave %{http_code} %{content_type}\n' http://localhost:8080/api/partner/tickets/tkt_000000000000
  curl -s -H "X-Api-Key;" -w ' ticket-vazia %{http_code}\n' http://localhost:8080/api/partner/tickets/tkt_000000000000
  curl -s -H "X-Api-Key: errada" -w ' ticket-errada %{http_code}\n' http://localhost:8080/api/partner/tickets/tkt_000000000000
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -w 'events-com-chave %{http_code}\n' http://localhost:8080/api/partner/events
  ```
- then:
  - `publish 303`
  - cada uma das onze requisições sem chave válida imprime o corpo exato `{"error":"unauthorized"}` seguido do rótulo e
    de `401`: `events-sem-chave`, `events-vazia`, `events-errada`, `events-maiusculas`, `events-sufixo`,
    `compra-sem-chave`, `compra-vazia`, `compra-errada`, `ticket-sem-chave`, `ticket-vazia`, `ticket-errada`
  - nas três linhas com `%{content_type}`, o tipo é `application/json; charset=utf-8`
  - o banco devolve `0` (as compras sem chave válida, com corpo e evento válidos, não criaram ingresso)
  - `events-com-chave 200`

#### `API-AUTH-02` — o 401 vem antes de qualquer outra validação e só o cabeçalho `X-Api-Key` vale
- given: ambiente no ar; sessão de A; nenhum evento `Ordem401 F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Ordem401 F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Ordem401 F04'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f04-k1.json -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000003"}' -w 'compra-valida %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  grep -oE 'tkt_[0-9a-f]{12}' /tmp/f04-k1.json
  curl -s -H "X-Api-Key: errada" -H "Content-Type: application/json" -d '{"buyerEmail":' -w ' json-quebrado-inexistente %{http_code}\n' http://localhost:8080/api/partner/events/evt_000000000000/purchases
  curl -s -H "Content-Type: application/json" -d '{}' -w ' corpo-invalido-sem-chave %{http_code}\n' http://localhost:8080/api/partner/events/evt_000000000000/purchases
  curl -s -X POST -H "X-Api-Key: errada" -w ' sem-corpo %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -w ' chave-na-query %{http_code}\n' "http://localhost:8080/api/partner/events?apiKey=catraca-parceiro-dev"
  curl -s -H "Authorization: Bearer catraca-parceiro-dev" -w ' bearer %{http_code}\n' http://localhost:8080/api/partner/events
  curl -s -o /dev/null -H "x-api-key: catraca-parceiro-dev" -w 'cabecalho-minusculo %{http_code}\n' http://localhost:8080/api/partner/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  ```
- when (bloco 3, com o id de ingresso impresso pelo `grep` no lugar de `<TKT>`):
  ```sh
  curl -s -H "X-Api-Key: errada" -w ' ticket-existente-errada %{http_code}\n' http://localhost:8080/api/partner/tickets/<TKT>
  curl -s -w ' ticket-existente-sem-chave %{http_code}\n' http://localhost:8080/api/partner/tickets/<TKT>
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -w 'ticket-existente-com-chave %{http_code}\n' http://localhost:8080/api/partner/tickets/<TKT>
  ```
- then:
  - `publish 303`; `compra-valida 202`; o `grep` imprime um id `tkt_` + 12 hex (`<TKT>`)
  - `{"error":"unauthorized"} json-quebrado-inexistente 401` (nem o JSON quebrado nem o evento inexistente passam à frente
    da chave); `{"error":"unauthorized"} corpo-invalido-sem-chave 401`; `{"error":"unauthorized"} sem-corpo 401`
  - `{"error":"unauthorized"} chave-na-query 401` e `{"error":"unauthorized"} bearer 401` (só o cabeçalho vale)
  - `cabecalho-minusculo 200` (o nome do cabeçalho não diferencia maiúsculas, como no HTTP)
  - o banco devolve `1` (só a compra com chave válida criou ingresso)
  - bloco 3: `{"error":"unauthorized"} ticket-existente-errada 401` e `{"error":"unauthorized"} ticket-existente-sem-chave 401`
    (ingresso que existe não vaza sem chave); `ticket-existente-com-chave 200`

### Listagem de eventos

#### `API-LIST-01` — só publicados, de qualquer organizador, com exatamente os campos do contrato
- given: ambiente no ar; sessões de A e B; nenhum evento `ListaA F04`, `ListaB F04` nem `Rascunho F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'listaA %{http_code}\n' --data-urlencode "name=ListaA F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F04" --data-urlencode "capacity=4" --data-urlencode "price=45,50" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f04-b.jar -w 'listaB %{http_code}\n' --data-urlencode "name=ListaB F04" --data-urlencode "startsAt=2030-04-01T19:30" --data-urlencode "venue=Sala F04" --data-urlencode "capacity=2" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'rascunho %{http_code}\n' --data-urlencode "name=Rascunho F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F04" --data-urlencode "capacity=3" --data-urlencode "price=20,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('ListaA F04', 'ListaB F04', 'Rascunho F04') ORDER BY name"
  ```
- when (bloco 2, com os ids impressos no lugar de `<IDA>` (`ListaA F04`), `<IDB>` (`ListaB F04`) e `<IDR>`
  (`Rascunho F04`)):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publishA %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDA>/publish
  curl -s -o /dev/null -b /tmp/f04-b.jar -w 'publishB %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDB>/publish
  curl -s -o /tmp/f04-l1.json -H "X-Api-Key: catraca-parceiro-dev" -w 'lista %{http_code} %{content_type}\n' http://localhost:8080/api/partner/events
  head -c 1 /tmp/f04-l1.json
  tail -c 1 /tmp/f04-l1.json
  grep -oE '\{[^}]*"name":"Lista[AB] F04"[^}]*\}' /tmp/f04-l1.json
  grep -c -e '"name":"Rascunho F04"' -e '<IDR>' /tmp/f04-l1.json
  grep -c -e '"venue"' -e '"capacity"' -e '"status"' -e '"organizerId"' -e '"price"' -e 'Porão F04' /tmp/f04-l1.json
  ```
- then:
  - `listaA 303`, `listaB 303`, `rascunho 303`; `publishA 303`, `publishB 303`
  - `lista 200 application/json; charset=utf-8`; o primeiro caractere do corpo é `[` e o último é `]` (um array)
  - o `grep -oE` imprime exatamente estas duas linhas, nesta ordem (ordem de início):
    - `{"id":"<IDA>","name":"ListaA F04","startsAt":"2030-03-10T21:00:00-03:00","priceCents":4550,"availableSeats":4}`
    - `{"id":"<IDB>","name":"ListaB F04","startsAt":"2030-04-01T19:30:00-03:00","priceCents":1000,"availableSeats":2}`
  - o rascunho não aparece (`0`) nem pelo nome nem pelo id
  - nenhum campo fora do contrato vaza (`0`): sem local, lotação, status, dono ou preço em reais

#### `API-LIST-02` — evento cancelado sai da listagem e da venda
- given: ambiente no ar; sessão de A; nenhum evento `Cancelado F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Cancelado F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=3" --data-urlencode "price=30,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Cancelado F04'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '\{[^}]*"name":"Cancelado F04"[^}]*\}'
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w 'compra-publicado %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = '<ID>' AND status = 'published'"
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -c '"name":"Cancelado F04"'
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' compra-cancelado %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"123"}' -w ' compra-cancelado-corpo-invalido %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - `publish 303`; enquanto publicado, a listagem traz
    `{"id":"<ID>","name":"Cancelado F04","startsAt":"2030-03-10T21:00:00-03:00","priceCents":3000,"availableSeats":3}`
  - `compra-publicado 202`; o `UPDATE` imprime `UPDATE 1` (o que a F06 fará ao cancelar)
  - depois do cancelamento, o evento não está na listagem (`0`)
  - `{"error":"event_not_available"} compra-cancelado 404`; `{"error":"invalid_request"} compra-cancelado-corpo-invalido 422`
    (o corpo é conferido antes do evento)
  - o banco devolve `1` (só a compra feita enquanto publicado)
  - o cancelamento pelo produto (botão da F06) e o destino dos ingressos da API ficam no `X-F06-F04-01` do contrato da F06

### Compra

#### `API-BUY-01` — compra responde 202 `pending` na hora, grava ingresso do canal `partner` sem conta de participante
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Compra F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Compra F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=10" --data-urlencode "price=45,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Compra F04'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; em sequência, sem pausa até o `sleep`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f04-c1.json -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":" Ana.F04@Example.COM ","cardNumber":"4000000000000001","priceCents":1,"status":"confirmed","channel":"showcase"}' -w 'compra %{http_code} %{content_type} %{time_total}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  grep -cxE '\{"ticketId":"tkt_[0-9a-f]{12}","code":"[A-HJ-NP-Z2-9]{8}","status":"pending"\}' /tmp/f04-c1.json
  grep -oE 'tkt_[0-9a-f]{12}|"code":"[A-Z0-9]{8}"' /tmp/f04-c1.json
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, channel, buyer_user_id IS NULL, buyer_email, price_cents, card_last4, id, code FROM tickets WHERE event_id = '<ID>'"
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"participante@example.com","cardNumber":"4000000000000001"}' -w 'compra-email-da-seed %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -d '{"buyerEmail":"bia.f04@example.com","cardNumber":"4000000000000001"}' -w 'compra-sem-content-type-json %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT buyer_email, channel, buyer_user_id IS NULL, status FROM tickets WHERE event_id = '<ID>' ORDER BY created_at"
  curl -s -b /tmp/f04-p.jar http://localhost:8080/me/tickets | grep -c 'Compra F04'
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, count(*) FROM tickets WHERE event_id = '<ID>' GROUP BY status"
  ```
- then:
  - `publish 303`
  - `compra 202 application/json; charset=utf-8 <t>`, com `<t>` menor que `1` segundo (a compra não espera o gateway)
  - o corpo casa exatamente com `{"ticketId":"tkt_…","code":"…","status":"pending"}` (`1`); o `grep -oE` imprime o id
    (`<TKT>`) e `"code":"<CODE>"`
  - o banco devolve `pending|partner|t|ana.f04@example.com|4500|0001|<TKT>|<CODE>`: canal `partner`, sem conta de
    participante, e-mail normalizado (trim + minúsculas), preço vigente do evento (os campos extras `priceCents`,
    `status` e `channel` do corpo foram ignorados), o mesmo id e código da resposta
  - `compra-email-da-seed 202`; `compra-sem-content-type-json 202` (o corpo JSON vale mesmo sem
    `Content-Type: application/json`)
  - a consulta seguinte devolve, nesta ordem, `ana.f04@example.com|partner|t|pending`,
    `participante@example.com|partner|t|pending`, `bia.f04@example.com|partner|t|pending`: o e-mail igual ao do
    participante da seed não liga o ingresso à conta
  - «Meus ingressos» do participante da seed não traz o evento (`0`)
  - depois do `sleep 6`: `confirmed|3`

#### `API-BUY-02` — corpo inválido responde 422 `invalid_request` sem criar ingresso
- given: ambiente no ar; sessão de A; nenhum evento `Invalido F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Invalido F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Invalido F04'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"cardNumber":"4000000000000001"}' -w ' sem-email %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com"}' -w ' sem-cartao %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana-sem-arroba","cardNumber":"4000000000000001"}' -w ' email-sem-arroba %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana@","cardNumber":"4000000000000001"}' -w ' email-sem-dominio %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana@exemplo","cardNumber":"4000000000000001"}' -w ' email-sem-ponto %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"","cardNumber":"4000000000000001"}' -w ' email-vazio %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":123,"cardNumber":"4000000000000001"}' -w ' email-numero %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"400000000000001"}' -w ' cartao-15 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"40000000000000011"}' -w ' cartao-17 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000 0000 0000 0001"}' -w ' cartao-espacos %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000-0000-0000-0001"}' -w ' cartao-hifens %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"400000000000000A"}' -w ' cartao-letra %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":4000000000000001}' -w ' cartao-numero %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":' -w ' json-quebrado %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '[]' -w ' array %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d 'null' -w ' null %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -X POST -H "X-Api-Key: catraca-parceiro-dev" -w ' sem-corpo %{http_code} %{content_type}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":" 4000000000000001 "}' -w 'valido %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*), max(card_last4) FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - `publish 303`
  - cada uma das dezessete requisições imprime o corpo exato `{"error":"invalid_request"}` seguido do rótulo e de `422`:
    `sem-email`, `sem-cartao`, `email-sem-arroba`, `email-sem-dominio`, `email-sem-ponto`, `email-vazio`,
    `email-numero`, `cartao-15`, `cartao-17`, `cartao-espacos`, `cartao-hifens`, `cartao-letra`, `cartao-numero`,
    `json-quebrado`, `array`, `null`, `sem-corpo`; a linha `sem-corpo` termina com `application/json; charset=utf-8`
  - o banco devolve `0` (nenhum ingresso criado)
  - `valido 202` (espaços só nas pontas do cartão são aceitos, como na vitrine) e o banco devolve `1|0001`

#### `API-BUY-03` — ordem dos erros: 422 antes de 404, 404 para inexistente e rascunho, 409 sem vaga
- given: ambiente no ar; sessão de A; nenhum evento `OrdemL F04` nem `OrdemR F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'lotado %{http_code}\n' --data-urlencode "name=OrdemL F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=1" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'rascunho %{http_code}\n' --data-urlencode "name=OrdemR F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=1" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('OrdemL F04', 'OrdemR F04') ORDER BY name"
  ```
- when (bloco 2, com o id de `OrdemL F04` no lugar de `<IDL>` e o de `OrdemR F04` no lugar de `<IDR>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDL>/publish
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w 'enche %{http_code}\n' http://localhost:8080/api/partner/events/<IDL>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"123"}' -w ' invalido-inexistente %{http_code}\n' http://localhost:8080/api/partner/events/evt_000000000000/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"123"}' -w ' invalido-rascunho %{http_code}\n' http://localhost:8080/api/partner/events/<IDR>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"123"}' -w ' invalido-lotado %{http_code}\n' http://localhost:8080/api/partner/events/<IDL>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' valido-inexistente %{http_code}\n' http://localhost:8080/api/partner/events/evt_000000000000/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' valido-id-malformado %{http_code}\n' http://localhost:8080/api/partner/events/nao-existe/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' valido-rascunho %{http_code}\n' http://localhost:8080/api/partner/events/<IDR>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' valido-lotado %{http_code} %{content_type}\n' http://localhost:8080/api/partner/events/<IDL>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"bia.f04@example.com","cardNumber":"4000000000000002"}' -w ' valido-lotado-outro-cartao %{http_code}\n' http://localhost:8080/api/partner/events/<IDL>/purchases
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, count(t.id) FROM events e LEFT JOIN tickets t ON t.event_id = e.id WHERE e.name IN ('OrdemL F04', 'OrdemR F04') GROUP BY e.name ORDER BY e.name"
  ```
- then:
  - `lotado 303`, `rascunho 303`; `publish 303`; `enche 202` (a única vaga de `OrdemL F04` fica ocupada pelo pendente)
  - corpo inválido vence evento e vaga: `{"error":"invalid_request"} invalido-inexistente 422`,
    `{"error":"invalid_request"} invalido-rascunho 422`, `{"error":"invalid_request"} invalido-lotado 422`
  - corpo válido, evento fora de venda: `{"error":"event_not_available"} valido-inexistente 404`,
    `{"error":"event_not_available"} valido-id-malformado 404`, `{"error":"event_not_available"} valido-rascunho 404`
    (cancelado → 404 está no `API-LIST-02`)
  - corpo válido, evento sem vaga: `{"error":"sold_out"} valido-lotado 409 application/json; charset=utf-8` e
    `{"error":"sold_out"} valido-lotado-outro-cartao 409`
  - o banco devolve `OrdemL F04|1` e `OrdemR F04|0`: nenhuma das recusas criou ingresso

### Consulta de ingresso

#### `API-TICKET-01` — consulta devolve o ingresso de qualquer canal, com `status` e `checkedIn`; inexistente → 404
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Consulta F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Consulta F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=10" --data-urlencode "price=25,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Consulta F04'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w 'api-0001 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000003"}' -w 'api-0003 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -o /dev/null -b /tmp/f04-p.jar -w 'vitrine-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, channel, id, code FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  sleep 6
  ```
- when (bloco 3, rodado logo depois do bloco 2, com os valores impressos: `<TKT1>`/`<CODE1>` da linha `0001`,
  `<TKT2>`/`<CODE2>` da linha `0002`, `<TKT3>`/`<CODE3>` da linha `0003`):
  ```sh
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' api-0001 %{http_code} %{content_type}\n' http://localhost:8080/api/partner/tickets/<TKT1>
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' vitrine-0002 %{http_code}\n' http://localhost:8080/api/partner/tickets/<TKT2>
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' api-0003 %{http_code}\n' http://localhost:8080/api/partner/tickets/<TKT3>
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, checked_in_at IS NOT NULL FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "UPDATE tickets SET checked_in_at = now(), updated_at = now() WHERE id = '<TKT1>' AND status = 'confirmed' AND checked_in_at IS NULL"
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' api-0001-com-checkin %{http_code}\n' http://localhost:8080/api/partner/tickets/<TKT1>
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' inexistente %{http_code} %{content_type}\n' http://localhost:8080/api/partner/tickets/tkt_000000000000
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' malformado %{http_code}\n' http://localhost:8080/api/partner/tickets/nao-existe
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' codigo-no-lugar-do-id %{http_code}\n' http://localhost:8080/api/partner/tickets/<CODE3>
  ```
- then:
  - `publish 303`; `api-0001 202`, `api-0003 202`, `vitrine-0002 303`
  - a consulta do bloco 2 imprime, nesta ordem, `0001|partner|<TKT1>|<CODE1>`, `0002|showcase|<TKT2>|<CODE2>`,
    `0003|partner|<TKT3>|<CODE3>`
  - bloco 3, cada corpo exatamente:
    - `{"ticketId":"<TKT1>","code":"<CODE1>","eventId":"<ID>","status":"confirmed","checkedIn":false} api-0001 200 application/json; charset=utf-8`
    - `{"ticketId":"<TKT2>","code":"<CODE2>","eventId":"<ID>","status":"declined","checkedIn":false} vitrine-0002 200`
      (ingresso da vitrine pela mesma rota)
    - `{"ticketId":"<TKT3>","code":"<CODE3>","eventId":"<ID>","status":"pending","checkedIn":false} api-0003 200` — o
      cartão `0003` só responde em 30–40 s; se o bloco 3 começar mais de 30 s depois da compra, o status pode já ser
      `confirmed`. Em qualquer caso, o `status` dos três corpos é o mesmo da consulta ao banco logo abaixo
  - o banco devolve `0001|confirmed|f`, `0002|declined|f`, `0003|pending|f` (ou `0003|confirmed|f`, como acima)
  - o `UPDATE` imprime `UPDATE 1` (o que a F05 fará no check-in) e a consulta seguinte devolve
    `{"ticketId":"<TKT1>","code":"<CODE1>","eventId":"<ID>","status":"confirmed","checkedIn":true} api-0001-com-checkin 200`
  - `{"error":"ticket_not_found"} inexistente 404 application/json; charset=utf-8`;
    `{"error":"ticket_not_found"} malformado 404`; `{"error":"ticket_not_found"} codigo-no-lugar-do-id 404` (a rota
    busca pelo id, não pelo código)
  - o check-in pelo produto (campo da F05) e a contagem no painel ficam no `X-F07-F04-02` do contrato da F07

### Vagas e preço vindos da F02 (F02 → F04)

#### `API-SEATS-01` — rascunho fora; publicado com `availableSeats` e `priceCents` vigentes, acompanhando compra e edição
- given: ambiente no ar; sessão de A; nenhum evento `Vagas F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Vagas F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=3" --data-urlencode "price=120,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Vagas F04'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -c -e '"name":"Vagas F04"' -e '<ID>'
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '\{[^}]*"name":"Vagas F04"[^}]*\}'
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w 'compra %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '\{[^}]*"name":"Vagas F04"[^}]*\}'
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'edita %{http_code}\n' --data-urlencode "name=Vagas F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=5" --data-urlencode "price=99,90" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '\{[^}]*"name":"Vagas F04"[^}]*\}'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT channel, price_cents FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - em rascunho, o evento não está na listagem (`0`), nem pelo nome nem pelo id
  - `publish 303`; a listagem traz
    `{"id":"<ID>","name":"Vagas F04","startsAt":"2030-03-10T21:00:00-03:00","priceCents":12000,"availableSeats":3}`
  - `compra 202`; a listagem traz o mesmo objeto com `"availableSeats":2` (o pendente ocupa vaga, R05)
  - `edita 303`; a listagem traz
    `{"id":"<ID>","name":"Vagas F04","startsAt":"2030-03-10T21:00:00-03:00","priceCents":9990,"availableSeats":4}`
    (preço vigente e lotação nova menos a ocupada)
  - o banco devolve `partner|12000` (a compra anterior guarda o preço da hora em que foi feita, R03)

### Lotação compartilhada com a vitrine (F03 → F04)

#### `API-SHARED-01` — esgotado pela API, a vitrine mostra «Ingressos esgotados»; esgotado pela vitrine, a API responde `sold_out`
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Dividido1 F04` nem `Dividido2 F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'dividido1 %{http_code}\n' --data-urlencode "name=Dividido1 F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=2" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'dividido2 %{http_code}\n' --data-urlencode "name=Dividido2 F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=1" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Dividido1 F04', 'Dividido2 F04') ORDER BY name"
  ```
- when (bloco 2, com o id de `Dividido1 F04` no lugar de `<ID1>` e o de `Dividido2 F04` no lugar de `<ID2>`; em
  sequência, sem pausa):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish1 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID1>/publish
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish2 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID2>/publish
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w 'api-1 %{http_code}\n' http://localhost:8080/api/partner/events/<ID1>/purchases
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"bia.f04@example.com","cardNumber":"4000000000000001"}' -w 'api-2 %{http_code}\n' http://localhost:8080/api/partner/events/<ID1>/purchases
  curl -s http://localhost:8080/ | grep -F 'href="/events/<ID1>"' | grep -oF -e 'Ingressos esgotados' -e 'Vagas disponíveis' | sort -u
  curl -s -o /tmp/f04-d1.html -b /tmp/f04-p.jar -w 'pagina-1 %{http_code}\n' http://localhost:8080/events/<ID1>
  grep -c 'name="cardNumber"' /tmp/f04-d1.html
  grep -oF 'Ingressos esgotados' /tmp/f04-d1.html | sort -u
  curl -s -o /tmp/f04-d2.html -b /tmp/f04-p.jar -w 'vitrine-depois-da-api %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID1>/purchase
  grep -oF 'Ingressos esgotados' /tmp/f04-d2.html | sort -u
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '"name":"Dividido1 F04","startsAt":"[^"]*","priceCents":[0-9]+,"availableSeats":[0-9]+'
  curl -s -o /dev/null -b /tmp/f04-p.jar -w 'vitrine-2 %{http_code} %{redirect_url}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID2>/purchase
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000001"}' -w ' api-depois-da-vitrine %{http_code}\n' http://localhost:8080/api/partner/events/<ID2>/purchases
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '"name":"Dividido2 F04","startsAt":"[^"]*","priceCents":[0-9]+,"availableSeats":[0-9]+'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, t.channel, count(*) FROM events e JOIN tickets t ON t.event_id = e.id WHERE e.name IN ('Dividido1 F04', 'Dividido2 F04') GROUP BY e.name, t.channel ORDER BY e.name, t.channel"
  ```
- then:
  - `publish1 303`, `publish2 303`; `api-1 202`, `api-2 202` (as duas vagas de `Dividido1 F04` ocupadas pela API, ainda
    pendentes)
  - a linha do evento na vitrine traz só `Ingressos esgotados`; `pagina-1 200`, sem formulário (`0`) e com
    `Ingressos esgotados`
  - `vitrine-depois-da-api 409` e o corpo traz `Ingressos esgotados`
  - a listagem da API traz `"name":"Dividido1 F04","startsAt":"2030-03-10T21:00:00-03:00","priceCents":1000,"availableSeats":0`
    (esgotado continua listado, com zero vagas)
  - `vitrine-2 303 http://localhost:8080/me/tickets`; `{"error":"sold_out"} api-depois-da-vitrine 409`
  - a listagem traz `"name":"Dividido2 F04","startsAt":"2030-03-10T21:00:00-03:00","priceCents":1000,"availableSeats":0`
  - o banco devolve `Dividido1 F04|partner|2` e `Dividido2 F04|showcase|1`: nenhum canal passou da lotação
  - a versão simultânea (15 compras pela API e 15 pela vitrine ao mesmo tempo em lotação 5, terminando com exatamente 5
    ingressos) roda nos testes dos gates (`tests/f04-partner-api.test.ts`, coberta pelo gate **gates**)

### Rajada pela API (F03 → F04)

#### `API-BURST-01` — duas rodadas de 30 compras simultâneas pela API em lotação 5 dão exatamente 5×202 e 25×409
- given: ambiente no ar; sessão de A; nenhum evento `RajadaA F04` nem `RajadaB F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'rajadaA %{http_code}\n' --data-urlencode "name=RajadaA F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=5" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'rajadaB %{http_code}\n' --data-urlencode "name=RajadaB F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=5" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('RajadaA F04', 'RajadaB F04') ORDER BY name"
  ```
- when (bloco 2, com o id de `RajadaA F04` no lugar de `<ID1>` e o de `RajadaB F04` no lugar de `<ID2>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish1 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID1>/publish
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish2 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID2>/publish
  curl -s --parallel --parallel-max 30 -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"rajada.f04@example.com","cardNumber":"4000000000000001"}' -o "/tmp/f04-r1-#1.json" -w '%{http_code}\n' "http://localhost:8080/api/partner/events/<ID1>/purchases?n=[1-30]" | sort | uniq -c
  grep -lx '{"error":"sold_out"}' /tmp/f04-r1-[0-9]*.json | wc -l
  grep -lxE '\{"ticketId":"tkt_[0-9a-f]{12}","code":"[A-HJ-NP-Z2-9]{8}","status":"pending"\}' /tmp/f04-r1-[0-9]*.json | wc -l
  curl -s --parallel --parallel-max 30 -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"rajada.f04@example.com","cardNumber":"4000000000000001"}' -o "/tmp/f04-r2-#1.json" -w '%{http_code}\n' "http://localhost:8080/api/partner/events/<ID2>/purchases?n=[1-30]" | sort | uniq -c
  grep -lx '{"error":"sold_out"}' /tmp/f04-r2-[0-9]*.json | wc -l
  grep -lxE '\{"ticketId":"tkt_[0-9a-f]{12}","code":"[A-HJ-NP-Z2-9]{8}","status":"pending"\}' /tmp/f04-r2-[0-9]*.json | wc -l
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, e.capacity, count(t.id), count(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed')), count(DISTINCT t.code), bool_and(t.channel = 'partner') FROM events e LEFT JOIN tickets t ON t.event_id = e.id WHERE e.name IN ('RajadaA F04', 'RajadaB F04') GROUP BY e.name, e.capacity ORDER BY e.name"
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '"name":"Rajada[AB] F04","startsAt":"[^"]*","priceCents":[0-9]+,"availableSeats":[0-9]+'
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, count(t.id) FILTER (WHERE t.status = 'confirmed') FROM events e JOIN tickets t ON t.event_id = e.id WHERE e.name IN ('RajadaA F04', 'RajadaB F04') GROUP BY e.name ORDER BY e.name"
  ```
- then:
  - `publish1 303`, `publish2 303`
  - cada rajada imprime exatamente duas linhas de contagem: `5 202` e `25 409` (com os espaços à esquerda do `uniq -c`)
  - em cada rajada, `25` arquivos com o corpo exato `{"error":"sold_out"}` e `5` com o corpo de compra `pending`
  - o banco devolve `RajadaA F04|5|5|5|5|t` e `RajadaB F04|5|5|5|5|t`: exatamente 5 ingressos por evento, com 5 códigos
    distintos, todos do canal `partner`, nenhum além da lotação
  - a listagem traz `"name":"RajadaA F04",…,"availableSeats":0` e `"name":"RajadaB F04",…,"availableSeats":0`
    (`startsAt` `2030-03-10T21:00:00-03:00`, `priceCents` `1000`)
  - depois do `sleep 6`, `RajadaA F04|5` e `RajadaB F04|5` (os 5 de cada evento confirmados)

### Gateway pela API (F03 → F04)

#### `API-GATEWAY-01` — ingresso da API vai de pendente a recusado/confirmado; a recusa libera a vaga na listagem
- given: ambiente no ar (worker incluído); sessão de A; nenhum evento `Gateway F04`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Gateway F04" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F04" --data-urlencode "capacity=1" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Gateway F04'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; em sequência, sem pausa até o primeiro `sleep`):
  ```sh
  curl -s -o /dev/null -b /tmp/f04-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f04-g1.json -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f04@example.com","cardNumber":"4000000000000002"}' -w 'api-0002 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  grep -oE 'tkt_[0-9a-f]{12}|"status":"[a-z]+"' /tmp/f04-g1.json
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'antes ' || status FROM tickets WHERE event_id = '<ID>'"
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '"name":"Gateway F04","startsAt":"[^"]*","priceCents":[0-9]+,"availableSeats":[0-9]+'
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"bia.f04@example.com","cardNumber":"4000000000000001"}' -w ' segunda %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'depois ' || status FROM tickets WHERE event_id = '<ID>'"
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '"name":"Gateway F04","startsAt":"[^"]*","priceCents":[0-9]+,"availableSeats":[0-9]+'
  curl -s -o /tmp/f04-g2.json -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"bia.f04@example.com","cardNumber":"4000000000000001"}' -w 'terceira %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  grep -oE 'tkt_[0-9a-f]{12}|"status":"[a-z]+"' /tmp/f04-g2.json
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, round(EXTRACT(EPOCH FROM resolved_at - created_at)::numeric, 1) FROM tickets WHERE event_id = '<ID>' ORDER BY created_at"
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '"name":"Gateway F04","startsAt":"[^"]*","priceCents":[0-9]+,"availableSeats":[0-9]+'
  ```
- when (bloco 3, com o id do primeiro `grep` no lugar de `<TKTA>` e o do segundo no lugar de `<TKTB>`):
  ```sh
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' recusado %{http_code}\n' http://localhost:8080/api/partner/tickets/<TKTA>
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' confirmado %{http_code}\n' http://localhost:8080/api/partner/tickets/<TKTB>
  ```
- then:
  - `publish 303`; `api-0002 202`; o `grep` imprime o id (`<TKTA>`) e `"status":"pending"`; `antes pending`
  - com o pendente ocupando a única vaga, a listagem traz `…"availableSeats":0` e a segunda compra responde
    `{"error":"sold_out"} segunda 409`
  - depois do `sleep 6`: `depois declined`; a listagem traz `…"availableSeats":1` (a recusa liberou a vaga, R08); a
    terceira compra responde `terceira 202` e o `grep` imprime o id (`<TKTB>`) e `"status":"pending"`
  - depois do segundo `sleep 6`, nesta ordem: `0002|declined|<s>` e `0001|confirmed|<s>`, com cada `<s>` entre `2.0` e
    `5.0`; a listagem traz `…"availableSeats":0` (o confirmado ocupa a vaga)
  - bloco 3: `{"ticketId":"<TKTA>","code":"<código>","eventId":"<ID>","status":"declined","checkedIn":false} recusado 200`
    e `{"ticketId":"<TKTB>","code":"<código>","eventId":"<ID>","status":"confirmed","checkedIn":false} confirmado 200`
    (`<código>` é o código de 8 caracteres do respectivo ingresso)
  - nas três listagens, `startsAt` é `2030-03-10T21:00:00-03:00` e `priceCents` é `1000`
