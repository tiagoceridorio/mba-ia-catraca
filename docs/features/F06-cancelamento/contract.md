# Contract: F06 Cancelamento

Fonte: [PRD §6 e §9 F06](../../PRD.md), [spec.md](spec.md). Os comandos rodam no host, a partir da raiz do
repositório, contra o produto em `http://localhost:8080` (projeto Compose `catraca`), subido com banco limpo. Cada
bloco `sh` traz um comando por linha, sem variáveis de shell; os valores são fixos (nomes de evento terminados em
`F06`, e-mails `*.f06@example.com`, que não colidem porque o banco começa limpo). Arquivos temporários ficam em
`/tmp/f06-*`. Para repetir um item, recomece com banco limpo (`./scripts/down.sh --clean` e `./scripts/up.sh`) e refaça
as sessões. A data dos eventos é fixa no futuro: `2030-03-10T21:00` (horário de Brasília). Onde a saída é uma lista de
linhas, a ordem entre elas não importa, salvo quando o item diz «nesta ordem».

**Ids e códigos gerados.** O id de um evento (`evt_` + 12 hex), o id de um ingresso (`tkt_` + 12 hex) e o código (8
caracteres) só existem depois da criação e da compra. Quando um item precisa deles, o bloco anterior termina com uma
consulta SQL que os imprime; copie cada valor literal no lugar de `<ID>`, `<ID1>`, `<T1>`, `<K1>` etc. nos comandos do
bloco seguinte antes de rodá-los. Nas expectativas, cada marcador é o mesmo valor impresso. `ZZZZZZZZ` é um código no
formato certo que não existe.

**Cancelar.** O cancelamento é `curl -s -o /dev/null -b /tmp/f06-a.jar -w '<rótulo> %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<ID>/cancel`;
o sucesso imprime `<rótulo> 303 http://localhost:8080/organizer/events/<ID>`. As transições dos ingressos acontecem no
mesmo `COMMIT` (spec D1): as consultas logo depois do cancelamento, sem `sleep`, já precisam mostrar o estado final.

**Leitura da mensagem de check-in.** Como no contrato da F05: cada tentativa passa a página por
`grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'`
e a saída esperada são exatamente duas linhas: a mensagem e o rótulo com o status, nesta ordem.

**Saída das respostas JSON.** O corpo JSON da API de parceiros não termina em quebra de linha; nos comandos que o
imprimem, o `-w` acrescenta um espaço, um rótulo e o status (ex.: `{"error":"event_not_available"} api-depois 404`). O
corpo é comparado inteiro, caractere a caractere.

**Gateway com tempos reais.** O avaliador roda com `GATEWAY_DELAY_SCALE=1` (padrão do `compose.yaml`): finais `0001` e
`0002` respondem em 2–5 s; `0003` e `0004` em 30–40 s. Os `sleep` dos itens já dão a folga; não encurte. Cartões usados:
`4000000000000001` (aprova, rápido), `4000000000000002` (recusa, rápido), `4000000000000003` (aprova, lento),
`4000000000000004` (recusa, lento).

## Prerequisites
- **Ambiente no ar** — `./scripts/up.sh` no commit avaliado, com banco limpo; `curl -s http://localhost:8080/health`
  responde `{"ok":true}`; `docker compose -p catraca ps --status running --services | sort` imprime `app`, `db`,
  `worker`.
  Used by: todos os itens.
- **Seed carregada** (estado persistente criado pela subida) — contas da F01, na seção «Credenciais» do `README.md`:
  Organizador A `org.a@example.com` / `catraca-org-a`, Organizador B `org.b@example.com` / `catraca-org-b`,
  Participante Demo `participante@example.com` / `catraca-participante`.
  Used by: todos os itens.
- **Sessões** — rodar uma vez antes dos itens (os arquivos de cookie valem 7 dias):
  ```sh
  curl -s -o /dev/null -c /tmp/f06-a.jar -w 'A %{http_code}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f06-b.jar -w 'B %{http_code}\n' --data-urlencode "email=org.b@example.com" --data-urlencode "password=catraca-org-b" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f06-p.jar -w 'P %{http_code}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
  ```
  As três linhas são `A 303`, `B 303` e `P 303`. Used by: todos os itens (`/tmp/f06-a.jar` = organizador A, dono dos
  eventos, quem cancela e faz o check-in; `/tmp/f06-b.jar` = organizador B, em `UI-ACCESS-01`; `/tmp/f06-p.jar` =
  participante da seed, comprador pela vitrine).
- **Chave de parceiro documentada** — a seção «API de parceiros» do `README.md` traz a chave `catraca-parceiro-dev`
  (padrão do `compose.yaml`); os comandos da API mandam `-H "X-Api-Key: catraca-parceiro-dev"`.
  Used by: `API-CANCEL-01`, `UI-CANCEL-01`, `WORKER-LATE-01`.
- **Consulta ao banco** — `docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "<sql>"` (só leitura:
  nenhum item deste contrato escreve no banco).
  Used by: todos os itens (ids, códigos, status, `resolved_at`, `cancelled_at`, `checked_in_at`).
- **Worker parado e religado** — `docker compose -p catraca stop worker` e `docker compose -p catraca start worker`,
  como no `WORKER-RESTART-01` da F03: com o worker parado, as respostas do gateway vencem sem ser aplicadas e chegam
  todas depois do cancelamento, sem depender da velocidade de quem copia valores. O item termina com o worker de novo no
  ar (se um passo intermediário falhar, rode o `start worker` mesmo assim antes do item seguinte).
  Used by: `WORKER-LATE-01`.
- **Configuração** — nenhuma além do padrão do `compose.yaml` (`PARTNER_API_KEY=catraca-parceiro-dev`,
  `GATEWAY_DELAY_SCALE=1`, `WORKER_INTERVAL_MS=200`).

## Quality gates
- **gates** — `./scripts/gates.sh` — sai 0 e imprime `GATES: OK`

## Coverage Manifest
| Critério | Itens |
|---|---|
| **F06-AC-01** Cancelar evento publicado é irreversível: não edita, não republica, não vende (R11) | `UI-IRREV-01`, `UI-CONC-01` |
| **F06-AC-02** Confirmados viram estornados e pendentes viram cancelados em até 10 s (R11) | `UI-CANCEL-01`, `UI-CONC-01` |
| **F06-AC-03** Resposta do gateway que chega depois do cancelamento não muda nenhum ingresso (R11) | `WORKER-LATE-01` |
| **F06-AC-04** Só o dono cancela; rascunho não pode ser cancelado (R11, R13) | `UI-ACCESS-01`, `UI-SECTION-01` |
| **X-F06-F02-01** Evento cancelado sai da vitrine e a página de gestão não permite editar nem republicar (F02 → F06, R02, R11) | `UI-IRREV-01`, `UI-SECTION-01` |
| **X-F06-F03-01** Depois do cancelamento, a resposta tardia do gateway (cartões 0003/0004) não muda os ingressos cancelados (F03 → F06, R08, R11) | `WORKER-LATE-01` |
| **X-F06-F04-01** Evento cancelado sai da listagem da API e a compra pela API responde 404 `event_not_available`; ingressos vendidos pela API também são estornados ou cancelados (F04 → F06, R11) | `API-CANCEL-01`, `UI-CANCEL-01` |
| **X-F06-F05-01** Check-in de ingresso de evento cancelado dá «Evento cancelado», nunca «Entrada liberada» (F05 → F06, R10, R11) | `UI-CHECKIN-01` |

## HTTP API

### API de parceiros depois do cancelamento

#### `API-CANCEL-01` — evento cancelado sai da listagem da API, não vende pela API e os ingressos da API são estornados ou cancelados
- given: ambiente no ar; sessão de A; chave de parceiro; nenhum evento `Api F06`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Api F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=3" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Api F06'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; rode o bloco inteiro de uma vez):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '\{[^}]*"name":"Api F06"[^}]*\}'
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"carla.f06@example.com","cardNumber":"4000000000000001"}' -w 'api-0001 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"davi.f06@example.com","cardNumber":"4000000000000003"}' -w 'api-0003 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  sleep 6
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -oE '\{[^}]*"name":"Api F06"[^}]*\}'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'antes ' || card_last4, status FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'cancel %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<ID>/cancel
  curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events | grep -c '"name":"Api F06"'
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"elis.f06@example.com","cardNumber":"4000000000000001"}' -w ' api-depois %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, id, code, status, buyer_user_id IS NULL FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  ```
- when (bloco 3; `<T1>` e `<C1>` = id e código da linha `0001`; `<T3>` e `<C3>` = da linha `0003`):
  ```sh
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' ticket-0001 %{http_code}\n' http://localhost:8080/api/partner/tickets/<T1>
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' ticket-0003 %{http_code}\n' http://localhost:8080/api/partner/tickets/<T3>
  sleep 40
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' ticket-0003-depois %{http_code}\n' http://localhost:8080/api/partner/tickets/<T3>
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'final ' || card_last4, status, resolved_at IS NULL FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  ```
- then:
  - bloco 1: `303 http://localhost:8080/organizer/events/<ID>`
  - bloco 2: `publish 303`; a listagem traz
    `{"id":"<ID>","name":"Api F06","startsAt":"2030-03-10T21:00:00-03:00","priceCents":1000,"availableSeats":3}`;
    `api-0001 202`, `api-0003 202`; depois do `sleep 6`, a listagem traz o mesmo objeto com `"availableSeats":1`; o
    banco devolve `antes 0001|confirmed` e `antes 0003|pending`
  - `cancel 303 http://localhost:8080/organizer/events/<ID>`; a listagem não traz mais o evento (`0`)
  - a compra pela API depois do cancelamento imprime exatamente `{"error":"event_not_available"} api-depois 404`
  - o banco devolve exatamente duas linhas, nesta ordem: `0001|<T1>|<C1>|refunded|t` e `0003|<T3>|<C3>|cancelled|t`
    (nenhum ingresso novo; os dois são da API, sem conta de participante)
  - bloco 3: `{"ticketId":"<T1>","code":"<C1>","eventId":"<ID>","status":"refunded","checkedIn":false} ticket-0001 200`
    e `{"ticketId":"<T3>","code":"<C3>","eventId":"<ID>","status":"cancelled","checkedIn":false} ticket-0003 200`
  - depois do `sleep 40` (a resposta `approved` do `0003` venceu), `ticket-0003-depois` imprime o mesmo corpo com
    `"status":"cancelled"`; o banco devolve `final 0001|refunded|f` e `final 0003|cancelled|t`

## UI (HTML do servidor)

### Seção de cancelamento na página de gestão

#### `UI-SECTION-01` — a seção fica na página de gestão; o botão só aparece em evento publicado
- given: ambiente no ar; sessão de A; nenhum evento `Secao F06`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Secao F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Secao F06'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /tmp/f06-s1.html -b /tmp/f06-a.jar -w 'gestao-rascunho %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  grep -oF -e 'Status: Rascunho' -e '<section id="secao-cancelamento">' -e '<h2>Cancelamento</h2>' -e 'O cancelamento fica disponível depois que o evento é publicado.' /tmp/f06-s1.html | sort -u
  grep -c -e 'action="/organizer/events/<ID>/cancel"' -e 'Cancelar evento' -e 'cancelamento-resultado' /tmp/f06-s1.html
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f06-s2.html -b /tmp/f06-a.jar -w 'gestao-publicado %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  grep -oF -e 'Status: Publicado' -e '<section id="secao-cancelamento">' -e '<h2>Cancelamento</h2>' -e 'Cancelar é irreversível' -e 'action="/organizer/events/<ID>/cancel"' -e '<button>Cancelar evento</button>' /tmp/f06-s2.html | sort -u
  grep -c 'action="/organizer/events/<ID>/cancel"' /tmp/f06-s2.html
  grep -c -e 'O cancelamento fica disponível' -e 'cancelamento-estado' -e 'cancelamento-resultado' /tmp/f06-s2.html
  grep -oF -e 'Salvar alterações' -e '<section id="secao-checkin">' /tmp/f06-s2.html | sort -u
  ```
- then:
  - bloco 1: `303 http://localhost:8080/organizer/events/<ID>`
  - `gestao-rascunho 200`; a página traz exatamente as quatro linhas `Status: Rascunho`, `<section id="secao-cancelamento">`,
    `<h2>Cancelamento</h2>` e `O cancelamento fica disponível depois que o evento é publicado.`; sem formulário, botão
    nem resultado de cancelamento (`0`)
  - `publish 303`; `gestao-publicado 200` com exatamente as seis linhas `Status: Publicado`,
    `<section id="secao-cancelamento">`, `<h2>Cancelamento</h2>`, `Cancelar é irreversível`,
    `action="/organizer/events/<ID>/cancel"` e `<button>Cancelar evento</button>`; o formulário aparece uma vez (`1`);
    nenhum texto de rascunho, de estado cancelado ou de resultado (`0`)
  - a edição da F02 e a seção de check-in da F05 continuam na página (`<section id="secao-checkin">` e
    `Salvar alterações`)

### Cancelamento e transição dos ingressos

#### `UI-CANCEL-01` — confirmados viram estornados e pendentes viram cancelados no mesmo instante, da vitrine e da API
- given: ambiente no ar (worker incluído); sessões de A e do participante; chave de parceiro; nenhum evento `Cancela F06`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Cancela F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Cancela F06'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; rode o bloco inteiro de uma vez — os pendentes `0003` e `0004`
  precisam ainda estar pendentes no cancelamento, menos de 30 s depois da compra):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'vitrine-0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'vitrine-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f06@example.com","cardNumber":"4000000000000001"}' -w 'api-0001 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  sleep 6
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'vitrine-0004 %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"bia.f06@example.com","cardNumber":"4000000000000003"}' -w 'api-0003 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'antes ' || channel, card_last4, status FROM tickets WHERE event_id = '<ID>' ORDER BY channel, card_last4"
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'cancel %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<ID>/cancel
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'depois ' || channel, card_last4, status, resolved_at IS NOT NULL FROM tickets WHERE event_id = '<ID>' ORDER BY channel, card_last4"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, cancelled_at IS NOT NULL, published_at IS NOT NULL FROM events WHERE id = '<ID>'"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'mesmo-commit ' || count(*) FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.id = '<ID>' AND t.status IN ('refunded', 'cancelled') AND t.updated_at = e.cancelled_at"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'ocupadas ' || count(*) FROM tickets WHERE event_id = '<ID>' AND status IN ('pending', 'confirmed')"
  curl -s -o /tmp/f06-c1.html -b /tmp/f06-a.jar -w 'gestao %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  grep -oF -e 'Status: Cancelado' -e '<section id="secao-cancelamento">' -e 'id="cancelamento-estado"' -e 'Confirmados estornados: 2; pendentes cancelados: 2.' /tmp/f06-c1.html | sort -u
  grep -c -e 'Salvar alterações' -e 'action="/organizer/events/<ID>/publish"' -e 'action="/organizer/events/<ID>/cancel"' /tmp/f06-c1.html
  curl -s -b /tmp/f06-p.jar http://localhost:8080/me/tickets | grep -F 'Cancela F06' | grep -oE 'Status: [a-z]+' | sort | uniq -c
  ```
- then:
  - bloco 1: `303 http://localhost:8080/organizer/events/<ID>`
  - bloco 2: `publish 303`, `vitrine-0001 303`, `vitrine-0002 303`, `api-0001 202`, `vitrine-0004 303`, `api-0003 202`
  - antes do cancelamento, nesta ordem: `antes partner|0001|confirmed`, `antes partner|0003|pending`,
    `antes showcase|0001|confirmed`, `antes showcase|0002|declined`, `antes showcase|0004|pending`
  - `cancel 303 http://localhost:8080/organizer/events/<ID>`
  - logo depois, sem espera, nesta ordem: `depois partner|0001|refunded|t`, `depois partner|0003|cancelled|f`,
    `depois showcase|0001|refunded|t`, `depois showcase|0002|declined|t`, `depois showcase|0004|cancelled|f`
    (confirmados → estornados, pendentes → cancelados, recusado intacto, vitrine e API iguais)
  - o evento: `cancelled|t|t`; `mesmo-commit 4` (os quatro transicionados têm `updated_at` igual ao `cancelled_at`:
    mesma transação, muito antes dos 10 s de R11); `ocupadas 0`
  - `gestao 200` com exatamente as quatro linhas `Status: Cancelado`, `<section id="secao-cancelamento">`,
    `id="cancelamento-estado"` e `Confirmados estornados: 2; pendentes cancelados: 2.`; sem edição, Publicar nem botão
    de cancelamento (`0`)
  - «Meus ingressos» do participante, para este evento, imprime exatamente três linhas (com os espaços à esquerda do
    `uniq -c`): `1 Status: cancelado`, `1 Status: estornado`, `1 Status: recusado`

#### `UI-IRREV-01` — evento cancelado sai da vitrine, não vende, não edita, não republica e não cancela de novo
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Irreversivel F06`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Irreversivel F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=5" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Irreversivel F06'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'compra-antes %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  sleep 6
  curl -s http://localhost:8080/ | grep -c 'Irreversivel F06'
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'cancel %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<ID>/cancel
  curl -s http://localhost:8080/ | grep -c 'Irreversivel F06'
  curl -s -o /tmp/f06-i-page.html -w 'pagina-evento %{http_code}\n' http://localhost:8080/events/<ID>
  curl -s -o /tmp/f06-i-buy.html -b /tmp/f06-p.jar -w 'compra-depois %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  grep -o 'Evento indisponível para venda' /tmp/f06-i-page.html /tmp/f06-i-buy.html | sort -u
  curl -s -o /tmp/f06-i-edit.html -b /tmp/f06-a.jar -w 'editar %{http_code}\n' --data-urlencode "name=Reaberto F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=50" --data-urlencode "price=20,00" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /tmp/f06-i-pub.html -b /tmp/f06-a.jar -w 'republicar %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  grep -o 'Evento cancelado não pode ser alterado' /tmp/f06-i-edit.html /tmp/f06-i-pub.html | sort -u
  curl -s -o /tmp/f06-i-again.html -b /tmp/f06-a.jar -w 'cancelar-de-novo %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/cancel
  grep -oF -e '<strong>Só evento publicado pode ser cancelado</strong>' -e 'id="cancelamento-resultado"' -e 'Status: Cancelado' /tmp/f06-i-again.html | sort -u
  grep -c -e 'Salvar alterações' -e 'action="/organizer/events/<ID>/publish"' -e 'action="/organizer/events/<ID>/cancel"' /tmp/f06-i-edit.html /tmp/f06-i-pub.html /tmp/f06-i-again.html
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name, capacity, price_cents, status FROM events WHERE id = '<ID>'"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'ingressos ' || count(*) || ' ' || string_agg(status, ',') FROM tickets WHERE event_id = '<ID>'"
  curl -s -b /tmp/f06-a.jar http://localhost:8080/organizer/events | grep -F 'Irreversivel F06' | grep -oE '(Rascunho|Publicado|Cancelado)</li>'
  ```
- then:
  - bloco 1: `303 http://localhost:8080/organizer/events/<ID>`
  - `publish 303`, `compra-antes 303`; a vitrine mostra o evento antes do cancelamento (`1`)
  - `cancel 303 http://localhost:8080/organizer/events/<ID>`; a vitrine não mostra mais o evento (`0`)
  - `pagina-evento 404` e `compra-depois 404`, os dois com `Evento indisponível para venda` (duas linhas, uma por
    arquivo)
  - `editar 409` e `republicar 409`, os dois com `Evento cancelado não pode ser alterado` (duas linhas, uma por arquivo)
  - `cancelar-de-novo 409` com exatamente as três linhas `<strong>Só evento publicado pode ser cancelado</strong>`,
    `id="cancelamento-resultado"` e `Status: Cancelado`
  - as três respostas 409 não têm edição, Publicar nem botão de cancelamento (`:0` nos três arquivos)
  - o banco devolve `Irreversivel F06|5|1000|cancelled` (nada da edição foi gravado) e `ingressos 1 refunded` (a
    compra depois do cancelamento não criou ingresso)
  - «Meus eventos» de A mostra o evento como `Cancelado</li>`

#### `UI-CONC-01` — dez cancelamentos simultâneos: um cancela, nove recebem 409, e os ingressos transicionam uma vez
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Duplo F06`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Duplo F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Duplo F06'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'compra-1 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'compra-2 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'antes ' || status, count(*) FROM tickets WHERE event_id = '<ID>' GROUP BY status"
  curl -s --parallel --parallel-max 10 -b /tmp/f06-a.jar -X POST -o "/tmp/f06-dup-#1.html" -w '%{http_code}\n' "http://localhost:8080/organizer/events/<ID>/cancel?n=[1-10]" | sort | uniq -c
  cat /tmp/f06-dup-[0-9]*.html | grep -c '<strong>Só evento publicado pode ser cancelado</strong>'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'depois ' || status, count(*) FROM tickets WHERE event_id = '<ID>' GROUP BY status"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'mesmo-commit ' || count(*) FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.id = '<ID>' AND t.updated_at = e.cancelled_at"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status FROM events WHERE id = '<ID>'"
  ```
- then:
  - bloco 1: `303 http://localhost:8080/organizer/events/<ID>`
  - bloco 2: `publish 303`, `compra-1 303`, `compra-2 303`; `antes confirmed|2`
  - os status dos dez pedidos simultâneos são exatamente duas linhas (com os espaços à esquerda do `uniq -c`):
    `1 303` e `9 409`
  - as nove respostas 409 trazem a mensagem (`9`)
  - `depois refunded|2`; `mesmo-commit 2` (os dois estornos vieram do único cancelamento que passou); o evento
    `cancelled`
  - a corrida entre compras (vitrine e API) e o cancelamento, a edição simultânea ao cancelamento e a corrida com o
    worker aplicando respostas no mesmo instante (nenhum `pending` nem `confirmed` sobra) rodam nos testes dos gates
    (`tests/f06-cancellation.test.ts`, cobertos pelo gate **gates**)

### Check-in em evento cancelado

#### `UI-CHECKIN-01` — estornado (com e sem check-in) e cancelado dão «Evento cancelado», nunca «Entrada liberada»
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Porta F06`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Porta F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Porta F06'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'compra-0001-a %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'compra-0001-b %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  sleep 6
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'compra-0004 %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, code FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4, created_at"
  ```
- when (bloco 3; `<K1>` e `<K2>` = os códigos das duas linhas `0001`, nessa ordem; `<K3>` = o da linha `0004`):
  ```sh
  curl -s -b /tmp/f06-a.jar -w 'antes-k1 %{http_code}\n' --data-urlencode "code=<K1>" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'cancel %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<ID>/cancel
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, checked_in_at IS NOT NULL FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4, created_at"
  curl -s -b /tmp/f06-a.jar -w 'estornado-com-checkin %{http_code}\n' --data-urlencode "code=<K1>" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f06-a.jar -w 'estornado %{http_code}\n' --data-urlencode "code=<K2>" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f06-a.jar -w 'era-pendente %{http_code}\n' --data-urlencode "code=<K3>" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f06-a.jar -w 'inexistente %{http_code}\n' --data-urlencode "code=ZZZZZZZZ" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, checked_in_at IS NOT NULL FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4, created_at"
  curl -s -b /tmp/f06-a.jar http://localhost:8080/organizer/events/<ID> | grep -c -e '<strong>Evento cancelado</strong>' -e 'checkin-resultado'
  ```
- then:
  - bloco 1: `303 http://localhost:8080/organizer/events/<ID>`
  - bloco 2: `publish 303`, `compra-0001-a 303`, `compra-0001-b 303`, `compra-0004 303`; o banco devolve, nesta ordem,
    `0001|confirmed|<K1>`, `0001|confirmed|<K2>`, `0004|pending|<K3>`
  - `antes-k1`: `<strong>Entrada liberada</strong>` e `antes-k1 200` (check-in feito antes do cancelamento)
  - `cancel 303 http://localhost:8080/organizer/events/<ID>`; o banco devolve, nesta ordem, `0001|refunded|t`,
    `0001|refunded|f`, `0004|cancelled|f` (se mais de 30 s se passaram desde a `compra-0004`, o gateway já recusou o
    `<K3>` e a última linha é `0004|declined|f` — o resto do item vale igual)
  - cada tentativa com exatamente estas duas linhas, nesta ordem:
    - `estornado-com-checkin`: `<strong>Evento cancelado</strong>` e `estornado-com-checkin 200` — não «Ingresso já
      utilizado»
    - `estornado`: `<strong>Evento cancelado</strong>` e `estornado 200` — nunca «Entrada liberada»
    - `era-pendente`: `<strong>Evento cancelado</strong>` e `era-pendente 200` — não «Ingresso não confirmado»
    - `inexistente`: `<strong>Ingresso inválido para este evento</strong>` e `inexistente 200`
  - o banco devolve as mesmas três linhas de antes (o check-in de `<K1>` foi preservado no estornado; nenhum check-in
    gravado depois do cancelamento)
  - a página de gestão do evento cancelado (`GET`) não traz `<strong>Evento cancelado</strong>` nem resultado de
    check-in (`0`): a mensagem só aparece como resposta ao check-in

### Acesso (R13) e estado

#### `UI-ACCESS-01` — só o dono cancela; B, visitante e participante não mudam nada; rascunho não pode ser cancelado
- given: ambiente no ar; sessões de A, B e do participante; nenhum evento `Dono F06` nem `Rascunho F06`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'dono %{http_code}\n' --data-urlencode "name=Dono F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'rascunho %{http_code}\n' --data-urlencode "name=Rascunho F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Dono F06', 'Rascunho F06') ORDER BY name"
  ```
- when (bloco 2, com o id de `Dono F06` no lugar de `<IDD>` e o de `Rascunho F06` no lugar de `<IDR>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDD>/publish
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'compra %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<IDD>/purchase
  sleep 6
  curl -s -o /tmp/f06-b-get.html -b /tmp/f06-b.jar -w 'b-gestao %{http_code}\n' http://localhost:8080/organizer/events/<IDD>
  curl -s -o /tmp/f06-b-post.html -b /tmp/f06-b.jar -w 'b-cancel %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDD>/cancel
  curl -s -o /tmp/f06-b-corpo.html -b /tmp/f06-b.jar -w 'b-cancel-com-corpo %{http_code}\n' --data-urlencode "confirm=sim" http://localhost:8080/organizer/events/<IDD>/cancel
  curl -s -o /tmp/f06-b-none.html -b /tmp/f06-b.jar -w 'b-inexistente %{http_code}\n' -X POST http://localhost:8080/organizer/events/evt_000000000000/cancel
  grep -o 'Página não encontrada' /tmp/f06-b-get.html /tmp/f06-b-post.html /tmp/f06-b-corpo.html /tmp/f06-b-none.html | sort -u
  grep -cF -e 'Dono F06' -e '<IDD>' -e 'Cancelamento' -e 'cancelamento-' /tmp/f06-b-post.html /tmp/f06-b-corpo.html /tmp/f06-b-none.html
  cat /tmp/f06-b-get.html /tmp/f06-b-post.html | sort | uniq -u | wc -l
  cat /tmp/f06-b-post.html /tmp/f06-b-corpo.html | sort | uniq -u | wc -l
  cat /tmp/f06-b-post.html /tmp/f06-b-none.html | sort | uniq -u | wc -l
  curl -s -o /dev/null -w 'visitante %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<IDD>/cancel
  curl -s -b /tmp/f06-p.jar -w '\nparticipante %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDD>/cancel | grep -oE 'Acesso restrito a organizadores|^participante [0-9]{3}$' | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'intacto ' || e.status || ' ' || t.status || ' ' || (e.cancelled_at IS NULL) FROM events e JOIN tickets t ON t.event_id = e.id WHERE e.id = '<IDD>'"
  curl -s -o /tmp/f06-r.html -b /tmp/f06-a.jar -w 'cancel-rascunho %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDR>/cancel
  grep -oF -e '<strong>Só evento publicado pode ser cancelado</strong>' -e 'id="cancelamento-resultado"' -e 'Status: Rascunho' -e 'O cancelamento fica disponível depois que o evento é publicado.' /tmp/f06-r.html | sort -u
  grep -c 'action="/organizer/events/<IDR>/cancel"' /tmp/f06-r.html
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'rascunho ' || status || ' ' || (cancelled_at IS NULL) FROM events WHERE id = '<IDR>'"
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'cancel-dono %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<IDD>/cancel
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'cancelado ' || e.status || ' ' || t.status FROM events e JOIN tickets t ON t.event_id = e.id WHERE e.id = '<IDD>'"
  ```
- then:
  - bloco 1: `dono 303`, `rascunho 303`; bloco 2: `publish 303`, `compra 303`
  - `b-gestao 404`, `b-cancel 404`, `b-cancel-com-corpo 404`, `b-inexistente 404`; os quatro arquivos trazem
    `Página não encontrada` (quatro linhas, uma por arquivo)
  - o `grep -cF` imprime `:0` nos três arquivos de cancelamento (nem nome do evento, nem id, nem seção)
  - as três comparações imprimem `0`: o 404 do cancelamento de B é igual ao 404 da página de gestão (F02), ao do POST
    com corpo e ao de um id inexistente — não revela que o evento existe
  - `visitante 302 http://localhost:8080/login`
  - o participante recebe exatamente `Acesso restrito a organizadores` e `participante 403`
  - `intacto published confirmed true`: ninguém além do dono cancelou
  - `cancel-rascunho 409` com exatamente as quatro linhas `<strong>Só evento publicado pode ser cancelado</strong>`,
    `id="cancelamento-resultado"`, `Status: Rascunho` e
    `O cancelamento fica disponível depois que o evento é publicado.`; sem botão de cancelamento (`0`);
    `rascunho draft true`
  - `cancel-dono 303 http://localhost:8080/organizer/events/<IDD>`; `cancelado cancelled refunded`

## Worker

### Resposta tardia do gateway

#### `WORKER-LATE-01` — respostas do gateway que chegam depois do cancelamento (0001–0004, vitrine e API) não mudam nenhum ingresso
- given: ambiente no ar (worker incluído); sessões de A e do participante; chave de parceiro; nenhum evento `Tardio F06`
  nem `Controle F06`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'tardio %{http_code}\n' --data-urlencode "name=Tardio F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'controle %{http_code}\n' --data-urlencode "name=Controle F06" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Controle F06', 'Tardio F06') ORDER BY name"
  ```
- when (bloco 2, com o id de `Tardio F06` no lugar de `<ID1>` e o de `Controle F06` no lugar de `<ID2>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish1 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID1>/publish
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'publish2 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID2>/publish
  docker compose -p catraca stop worker
  docker compose -p catraca ps --status running --services | sort
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'vitrine-0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID1>/purchase
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'vitrine-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID1>/purchase
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'vitrine-0003 %{http_code}\n' --data-urlencode "cardNumber=4000000000000003" http://localhost:8080/events/<ID1>/purchase
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'vitrine-0004 %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID1>/purchase
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"eva.f06@example.com","cardNumber":"4000000000000003"}' -w 'api-0003 %{http_code}\n' http://localhost:8080/api/partner/events/<ID1>/purchases
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"fabio.f06@example.com","cardNumber":"4000000000000004"}' -w 'api-0004 %{http_code}\n' http://localhost:8080/api/partner/events/<ID1>/purchases
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'antes ' || channel, card_last4, status, gateway_outcome, payment_due_at <= now() FROM tickets WHERE event_id = '<ID1>' ORDER BY channel, card_last4"
  curl -s -o /dev/null -b /tmp/f06-a.jar -w 'cancel %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<ID1>/cancel
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'cancelado ' || channel, card_last4, status, resolved_at IS NULL FROM tickets WHERE event_id = '<ID1>' ORDER BY channel, card_last4"
  docker compose -p catraca start worker
  curl -s -o /dev/null -b /tmp/f06-p.jar -w 'controle-0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID2>/purchase
  sleep 45
  docker compose -p catraca ps --status running --services | sort
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'depois ' || channel, card_last4, status, resolved_at IS NULL, payment_due_at <= now() FROM tickets WHERE event_id = '<ID1>' ORDER BY channel, card_last4"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'controle ' || status FROM tickets WHERE event_id = '<ID2>'"
  ```
- then:
  - bloco 1: `tardio 303`, `controle 303`; bloco 2: `publish1 303`, `publish2 303`; com o worker parado, o `ps` lista só
    `app` e `db`
  - `vitrine-0001 303`, `vitrine-0002 303`, `vitrine-0003 303`, `vitrine-0004 303`, `api-0003 202`, `api-0004 202`
  - antes do cancelamento, nesta ordem (as respostas rápidas já venceram, mas o worker parado não as aplicou):
    `antes partner|0003|pending|approved|f`, `antes partner|0004|pending|declined|f`,
    `antes showcase|0001|pending|approved|t`, `antes showcase|0002|pending|declined|t`,
    `antes showcase|0003|pending|approved|f`, `antes showcase|0004|pending|declined|f`
  - `cancel 303 http://localhost:8080/organizer/events/<ID1>`; as seis linhas passam a `cancelado <canal>|<final>|cancelled|t`
    (mesma ordem; `resolved_at` nulo)
  - depois de religar o worker e do `sleep 45`: o `ps` lista `app`, `db`, `worker`; as seis linhas, na mesma ordem, são
    `depois <canal>|<final>|cancelled|t|t` — todas as respostas (aprovação e recusa, rápidas e lentas, vitrine e API)
    venceram e chegaram depois do cancelamento, e nenhuma mudou o ingresso
  - `controle confirmed`: o worker estava rodando e aplicando respostas no mesmo intervalo
  - o item termina com o worker rodando
