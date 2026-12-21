# Contract: F07 Painel

Fonte: [PRD §6 e §9 F07](../../PRD.md), [spec.md](spec.md). Os comandos rodam no host, a partir da raiz do repositório,
contra o produto em `http://localhost:8080` (projeto Compose `catraca`), subido com banco limpo. Cada bloco `sh` traz um
comando por linha, sem variáveis de shell; os valores são fixos (nomes de evento terminados em `F07`, e-mails
`*.f07@example.com`). Arquivos temporários ficam em `/tmp/f07-*`. Para repetir um item, recomece com banco limpo
(`./scripts/down.sh --clean` e `./scripts/up.sh`) e refaça as sessões. A data dos eventos é fixa no futuro:
`2030-03-10T21:00` (horário de Brasília).

**Ids e códigos gerados.** O id do evento (`evt_` + 12 hex), o id do ingresso (`tkt_` + 12 hex) e o código (8
caracteres) só existem depois da criação e da compra. Quando um item precisa deles, o bloco anterior termina com uma
consulta SQL que os imprime; copie cada valor literal no lugar de `<ID>`, `<IDV>`, `<K1>` etc. nos comandos do bloco
seguinte antes de rodá-los. Rode cada bloco inteiro de uma vez.

**Leitura do painel.** O painel é lido da página de gestão com
`grep -oE '<li id="painel-[a-z]+">[^<]*</li>'`, que imprime uma linha por número. Nas expectativas,
`painel [3 | 2 | 1 | 5 | R$ 30,00 | 0]` quer dizer exatamente estas seis linhas, nesta ordem:
```html
<li id="painel-confirmados">Confirmados: 3</li>
<li id="painel-pendentes">Pendentes: 2</li>
<li id="painel-checkins">Check-ins: 1</li>
<li id="painel-vagas">Vagas disponíveis: 5</li>
<li id="painel-receita">Receita: R$ 30,00</li>
<li id="painel-estornados">Estornados: 0</li>
```

**Gateway com tempos reais.** O avaliador roda com `GATEWAY_DELAY_SCALE=1` (padrão do `compose.yaml`): finais `0001`
(aprova) e `0002` (recusa) respondem em 2–5 s; `0003` (aprova) e `0004` (recusa) em 30–40 s. Os `sleep` já dão a folga;
não encurte. O painel com pendentes `0003`/`0004` é lido logo depois da compra, no mesmo bloco, antes dos 30 s.

## Prerequisites
- **Ambiente no ar** — `./scripts/up.sh` no commit avaliado, com banco limpo; `curl -s http://localhost:8080/health`
  responde `{"ok":true}`; `docker compose -p catraca ps --status running --services | sort` imprime `app`, `db`,
  `worker`.
  Used by: todos os itens.
- **Seed carregada** (estado persistente criado pela subida) — contas da seção «Credenciais» do `README.md`:
  Organizador A `org.a@example.com` / `catraca-org-a`, Organizador B `org.b@example.com` / `catraca-org-b`,
  Participante Demo `participante@example.com` / `catraca-participante`.
  Used by: todos os itens.
- **Sessões** — rodar uma vez antes dos itens:
  ```sh
  curl -s -o /dev/null -c /tmp/f07-a.jar -w 'A %{http_code}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f07-b.jar -w 'B %{http_code}\n' --data-urlencode "email=org.b@example.com" --data-urlencode "password=catraca-org-b" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f07-p.jar -w 'P %{http_code}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
  ```
  As três linhas são `A 303`, `B 303` e `P 303`. Used by: todos os itens (`/tmp/f07-a.jar` = organizador A, dono dos
  eventos; `/tmp/f07-b.jar` = organizador B, em `UI-ACCESS-01`; `/tmp/f07-p.jar` = participante, comprador na vitrine).
- **Chave de parceiro documentada** — `catraca-parceiro-dev`, na seção «API de parceiros» do `README.md`.
  Used by: `UI-NUMBERS-01`, `UI-REVENUE-01`, `UI-CHANNEL-01`, `UI-CHECKIN-01`, `UI-CANCEL-01`.
- **Consulta ao banco** — `docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "<sql>"` (só leitura:
  nenhum item deste contrato escreve no banco).
  Used by: todos os itens.
- **Configuração** — nenhuma além do padrão do `compose.yaml`.
  Used by: todos os itens.

## Quality gates
- **gates** — `./scripts/gates.sh` — sai 0 e imprime `GATES: OK`

## Coverage Manifest
| Critério | Itens |
|---|---|
| **F07-AC-01** O painel mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados conforme R12 (R05, R12) | `UI-SECTION-01`, `UI-NUMBERS-01`, `UI-CANCEL-01` |
| **F07-AC-02** A receita usa o preço vigente em cada compra (R03, R12) | `UI-REVENUE-01` |
| **F07-AC-03** Outro organizador, participante e visitante não veem o painel (R13) | `UI-ACCESS-01` |
| **X-F07-F02-01** O painel fica na página de gestão do dono e o organizador B não vê nenhum número de A (F02 → F07, R12, R13) | `UI-SECTION-01`, `UI-ACCESS-01` |
| **X-F07-F03-01** Pendentes, Confirmados e Vagas disponíveis acompanham a compra e a resposta do gateway (F03 → F07, R05, R12) | `UI-GATEWAY-01`, `UI-NUMBERS-01` |
| **X-F07-F04-01** Compras pela API entram no painel exatamente como as da vitrine (F04 → F07, R12) | `UI-CHANNEL-01`, `UI-NUMBERS-01` |
| **X-F07-F04-02** Ingresso vendido pela API passa no check-in e conta em Check-ins como o da vitrine (F04 → F07, R10, R12) | `UI-CHECKIN-01` |
| **X-F07-F05-01** Check-ins contam só confirmados com check-in, e eles continuam em Confirmados (F05 → F07, R12) | `UI-CHECKIN-01` |
| **X-F07-F06-01** Depois do cancelamento: Confirmados 0, Pendentes 0, Vagas 0, Receita R$ 0,00 e Estornados igual aos confirmados que havia; estorno nunca entra na receita (F06 → F07, R11, R12) | `UI-CANCEL-01` |

## UI (HTML do servidor)

### Painel na página de gestão

#### `UI-SECTION-01` — o painel fica na página de gestão do dono, em rascunho e em publicado
- given: ambiente no ar; sessão de A; nenhum evento `Secao F07`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Secao F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=12" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Secao F07'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /tmp/f07-s1.html -b /tmp/f07-a.jar -w 'rascunho %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  grep -oE '<section id="secao-[a-z]+">' /tmp/f07-s1.html
  grep -c '<h2>Painel</h2>' /tmp/f07-s1.html
  grep -oE '<li id="painel-[a-z]+">[^<]*</li>' /tmp/f07-s1.html
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f07-s2.html -b /tmp/f07-a.jar -w 'publicado %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  grep -oE '<li id="painel-[a-z]+">[^<]*</li>' /tmp/f07-s2.html
  ```
- then:
  - bloco 1: `303 http://localhost:8080/organizer/events/<ID>`
  - `rascunho 200`; as seções são exatamente três, nesta ordem: `<section id="secao-painel">`,
    `<section id="secao-checkin">`, `<section id="secao-cancelamento">`; o título aparece uma vez (`1`)
  - rascunho: `painel [0 | 0 | 0 | 12 | R$ 0,00 | 0]`
  - `publish 303`; `publicado 200` com `painel [0 | 0 | 0 | 12 | R$ 0,00 | 0]`

#### `UI-NUMBERS-01` — os seis números com vendas da vitrine e da API em todos os estados da venda
- given: ambiente no ar (worker incluído); sessões de A e do participante; chave de parceiro; nenhum evento `Numeros F07`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w '%{http_code}\n' --data-urlencode "name=Numeros F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Numeros F07'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0001-a %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0001-b %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana.f07@example.com","cardNumber":"4000000000000001"}' -w 'api-0001 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  sleep 6
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT channel, card_last4, status, code FROM tickets WHERE event_id = '<ID>' ORDER BY channel, card_last4, created_at"
  ```
- when (bloco 3; `<K1>` = o código da primeira linha `showcase|0001`):
  ```sh
  curl -s -b /tmp/f07-a.jar --data-urlencode "code=<K1>" http://localhost:8080/organizer/events/<ID>/checkin | grep -o '<strong>Entrada liberada</strong>'
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0004 %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"bia.f07@example.com","cardNumber":"4000000000000003"}' -w 'api-0003 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  sleep 45
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FILTER (WHERE status = 'confirmed'), count(*) FILTER (WHERE status = 'pending'), count(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL), sum(price_cents) FILTER (WHERE status = 'confirmed'), count(*) FILTER (WHERE status = 'refunded'), count(*) FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - bloco 1: `303`; bloco 2: `publish 303`, `vitrine-0001-a 303`, `vitrine-0001-b 303`, `vitrine-0002 303`, `api-0001 202`
  - depois do `sleep 6`: `painel [3 | 0 | 0 | 7 | R$ 30,00 | 0]` (o recusado não conta em nenhum número); o banco
    devolve quatro linhas, nesta ordem: `partner|0001|confirmed`, `showcase|0001|confirmed`, `showcase|0001|confirmed` e
    `showcase|0002|declined`, cada uma seguida de `|` e do código
  - bloco 3: `<strong>Entrada liberada</strong>`, `vitrine-0004 303`, `api-0003 202`
  - com os dois pendentes: `painel [3 | 2 | 1 | 5 | R$ 30,00 | 0]` (pendente ocupa vaga e não entra na receita)
  - depois do `sleep 45`: `painel [4 | 0 | 1 | 6 | R$ 40,00 | 0]` (o `0003` confirmou; o `0004` foi recusado e liberou a
    vaga); o banco devolve `4|0|1|4000|0|6`

#### `UI-GATEWAY-01` — pendentes, confirmados e vagas acompanham a compra e a resposta do gateway, com o evento lotado
- given: ambiente no ar (worker incluído); sessões de A e do participante; nenhum evento `Gateway F07`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w '%{http_code}\n' --data-urlencode "name=Gateway F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=2" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Gateway F07'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'compra-0003 %{http_code}\n' --data-urlencode "cardNumber=4000000000000003" http://localhost:8080/events/<ID>/purchase
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'compra-0004 %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'compra-lotado %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  sleep 45
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  curl -s http://localhost:8080/events/<ID> | grep -oE 'Vagas disponíveis: [0-9]+' | sort -u
  ```
- then:
  - bloco 1: `303`; bloco 2: `publish 303`, `compra-0003 303`
  - depois da primeira compra: `painel [0 | 1 | 0 | 1 | R$ 0,00 | 0]`
  - `compra-0004 303`, `compra-lotado 409`; com o evento lotado: `painel [0 | 2 | 0 | 0 | R$ 0,00 | 0]` (a compra recusada
    por falta de vaga não aparece)
  - depois do `sleep 45`: `painel [1 | 0 | 0 | 1 | R$ 10,00 | 0]`; a página pública do evento mostra o mesmo número:
    `Vagas disponíveis: 1`

### Receita

#### `UI-REVENUE-01` — a receita soma o preço vigente em cada compra, mesmo com o preço mudando depois
- given: ambiente no ar (worker incluído); sessões de A e do participante; chave de parceiro; nenhum evento `Receita F07`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w '%{http_code}\n' --data-urlencode "name=Receita F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=1000,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Receita F07'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  sleep 6
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'preco-1500 %{http_code}\n' --data-urlencode "name=Receita F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=1500,50" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"caio.f07@example.com","cardNumber":"4000000000000001"}' -w 'api %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'preco-5 %{http_code}\n' --data-urlencode "name=Receita F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=5,00" http://localhost:8080/organizer/events/<ID>/edit
  sleep 6
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT t.channel, t.price_cents, t.status, e.price_cents FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.id = '<ID>' ORDER BY t.price_cents"
  ```
- then:
  - bloco 1: `303`; bloco 2: `publish 303`, `vitrine 303`, `preco-1500 303`
  - com o preço já em R$ 1.500,50, a receita continua a da compra feita: `painel [1 | 0 | 0 | 9 | R$ 1.000,00 | 0]`
  - `api 202`, `preco-5 303`; depois do `sleep 6`: `painel [2 | 0 | 0 | 8 | R$ 2.500,50 | 0]` (a compra da API vale o preço
    do momento da compra, mesmo que ele tenha mudado antes da resposta do gateway)
  - o banco devolve, nesta ordem: `showcase|100000|confirmed|500` e `partner|150050|confirmed|500`

### API de parceiros no painel

#### `UI-CHANNEL-01` — as mesmas compras pela vitrine e pela API dão o mesmo painel
- given: ambiente no ar (worker incluído); sessões de A e do participante; chave de parceiro; nenhum evento
  `Canal Vitrine F07` nem `Canal Parceiro F07`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'vitrine %{http_code}\n' --data-urlencode "name=Canal Vitrine F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=5" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'parceiro %{http_code}\n' --data-urlencode "name=Canal Parceiro F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=5" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Canal Vitrine F07', 'Canal Parceiro F07') ORDER BY name"
  ```
- when (bloco 2, com o id de `Canal Vitrine F07` no lugar de `<IDV>` e o de `Canal Parceiro F07` no lugar de `<IDP>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish-v %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDV>/publish
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish-p %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDP>/publish
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'v-0001-a %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<IDV>/purchase
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'v-0001-b %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<IDV>/purchase
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'v-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<IDV>/purchase
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"davi.f07@example.com","cardNumber":"4000000000000001"}' -w 'p-0001-a %{http_code}\n' http://localhost:8080/api/partner/events/<IDP>/purchases
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"elis.f07@example.com","cardNumber":"4000000000000001"}' -w 'p-0001-b %{http_code}\n' http://localhost:8080/api/partner/events/<IDP>/purchases
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"fabio.f07@example.com","cardNumber":"4000000000000002"}' -w 'p-0002 %{http_code}\n' http://localhost:8080/api/partner/events/<IDP>/purchases
  sleep 6
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'v-0003 %{http_code}\n' --data-urlencode "cardNumber=4000000000000003" http://localhost:8080/events/<IDV>/purchase
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"gabi.f07@example.com","cardNumber":"4000000000000003"}' -w 'p-0003 %{http_code}\n' http://localhost:8080/api/partner/events/<IDP>/purchases
  curl -s -o /tmp/f07-cv.html -b /tmp/f07-a.jar -w 'gestao-v %{http_code}\n' http://localhost:8080/organizer/events/<IDV>
  curl -s -o /tmp/f07-cp.html -b /tmp/f07-a.jar -w 'gestao-p %{http_code}\n' http://localhost:8080/organizer/events/<IDP>
  grep -oE '<li id="painel-[a-z]+">[^<]*</li>' /tmp/f07-cv.html
  cat /tmp/f07-cv.html /tmp/f07-cp.html | grep -oE '<li id="painel-[a-z]+">[^<]*</li>' | sort | uniq -c
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, t.channel, count(*) FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.id IN ('<IDV>', '<IDP>') GROUP BY e.name, t.channel ORDER BY e.name"
  ```
- then:
  - bloco 1: `vitrine 303`, `parceiro 303`; bloco 2: `publish-v 303`, `publish-p 303`; as quatro compras `v-` dão `303` e
    as quatro `p-` dão `202`; `gestao-v 200`, `gestao-p 200`
  - o evento da vitrine: `painel [2 | 1 | 0 | 2 | R$ 20,00 | 0]`
  - os dois juntos: exatamente seis linhas, cada uma com a contagem `2` (com os espaços à esquerda do `uniq -c`), ou
    seja, os seis números são iguais nos dois eventos
  - o banco devolve, nesta ordem: `Canal Parceiro F07|partner|4` e `Canal Vitrine F07|showcase|4`

### Check-in no painel

#### `UI-CHECKIN-01` — ingressos da API e da vitrine contam em Check-ins, continuam em Confirmados e só contam uma vez
- given: ambiente no ar (worker incluído); sessões de A e do participante; chave de parceiro; nenhum evento `Porta F07`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w '%{http_code}\n' --data-urlencode "name=Porta F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Porta F07'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"hugo.f07@example.com","cardNumber":"4000000000000001"}' -w 'api-0001 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID>/purchase
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT channel, card_last4, status, id, code FROM tickets WHERE event_id = '<ID>' ORDER BY channel, card_last4"
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  ```
- when (bloco 3; `<T1>` e `<K1>` = id e código da linha `partner|0001`; `<K2>` = código da `showcase|0001`; `<K3>` =
  código da `showcase|0002`):
  ```sh
  curl -s -b /tmp/f07-a.jar --data-urlencode "code=<K1>" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<li id="painel-[a-z]+">[^<]*</li>|<strong>(Ingresso|Entrada|Evento)[^<]*</strong>'
  curl -s -H "X-Api-Key: catraca-parceiro-dev" -w ' ticket-api %{http_code}\n' http://localhost:8080/api/partner/tickets/<T1>
  curl -s -b /tmp/f07-a.jar --data-urlencode "code=<K1>" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<li id="painel-[a-z]+">[^<]*</li>|<strong>(Ingresso|Entrada|Evento)[^<]*</strong>'
  curl -s -b /tmp/f07-a.jar --data-urlencode "code=<K3>" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<li id="painel-[a-z]+">[^<]*</li>|<strong>(Ingresso|Entrada|Evento)[^<]*</strong>'
  curl -s -b /tmp/f07-a.jar --data-urlencode "code=<K2>" http://localhost:8080/organizer/events/<ID>/checkin | grep -oE '<li id="painel-[a-z]+">[^<]*</li>|<strong>(Ingresso|Entrada|Evento)[^<]*</strong>'
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  ```
- then:
  - bloco 1: `303`; bloco 2: `publish 303`, `api-0001 202`, `vitrine-0001 303`, `vitrine-0002 303`; o banco devolve três
    linhas, nesta ordem, começando por `partner|0001|confirmed`, `showcase|0001|confirmed` e `showcase|0002|declined`
  - antes do check-in: `painel [2 | 0 | 0 | 8 | R$ 20,00 | 0]`
  - cada check-in do bloco 3 imprime as seis linhas do painel e, em seguida, a mensagem:
    - `<K1>` (API): `painel [2 | 0 | 1 | 8 | R$ 20,00 | 0]` e `<strong>Entrada liberada</strong>`
    - `<K1>` de novo: `painel [2 | 0 | 1 | 8 | R$ 20,00 | 0]` e `<strong>Ingresso já utilizado</strong>`
    - `<K3>` (recusado): `painel [2 | 0 | 1 | 8 | R$ 20,00 | 0]` e `<strong>Ingresso não confirmado</strong>`
    - `<K2>` (vitrine): `painel [2 | 0 | 2 | 8 | R$ 20,00 | 0]` e `<strong>Entrada liberada</strong>`
  - a consulta entre o primeiro e o segundo check-in imprime
    `{"ticketId":"<T1>","code":"<K1>","eventId":"<ID>","status":"confirmed","checkedIn":true} ticket-api 200`
  - a página recarregada: `painel [2 | 0 | 2 | 8 | R$ 20,00 | 0]`

### Cancelamento no painel

#### `UI-CANCEL-01` — depois do cancelamento só Estornados fica diferente de zero, e a resposta tardia não muda nada
- given: ambiente no ar (worker incluído); sessões de A e do participante; chave de parceiro; nenhum evento `Cancela F07`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w '%{http_code}\n' --data-urlencode "name=Cancela F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Cancela F07'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"iris.f07@example.com","cardNumber":"4000000000000001"}' -w 'api-0001 %{http_code}\n' http://localhost:8080/api/partner/events/<ID>/purchases
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT channel, card_last4, status, code FROM tickets WHERE event_id = '<ID>' ORDER BY channel, card_last4"
  ```
- when (bloco 3; `<K1>` = o código da linha `showcase|0001`):
  ```sh
  curl -s -b /tmp/f07-a.jar --data-urlencode "code=<K1>" http://localhost:8080/organizer/events/<ID>/checkin | grep -o '<strong>Entrada liberada</strong>'
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'vitrine-0003 %{http_code}\n' --data-urlencode "cardNumber=4000000000000003" http://localhost:8080/events/<ID>/purchase
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'cancel %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/cancel
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE 'Status: Cancelado|<li id="painel-[a-z]+">[^<]*</li>'
  sleep 45
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<ID> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, count(*) FROM tickets WHERE event_id = '<ID>' GROUP BY status ORDER BY status"
  ```
- then:
  - bloco 1: `303`; bloco 2: `publish 303`, `vitrine-0001 303`, `vitrine-0002 303`, `api-0001 202`; o banco devolve três
    linhas, nesta ordem, começando por `partner|0001|confirmed`, `showcase|0001|confirmed` e `showcase|0002|declined`
  - bloco 3: `<strong>Entrada liberada</strong>`, `vitrine-0003 303`
  - antes do cancelamento: `painel [2 | 1 | 1 | 7 | R$ 20,00 | 0]`
  - `cancel 303`; logo depois, sem espera: `Status: Cancelado` e `painel [0 | 0 | 0 | 0 | R$ 0,00 | 2]` (os 2 confirmados
    que havia, um da vitrine com check-in e um da API; o pendente e o recusado não contam como estornados)
  - depois do `sleep 45` (a aprovação do `0003` venceu): o mesmo `painel [0 | 0 | 0 | 0 | R$ 0,00 | 2]`; o banco devolve
    `cancelled|1`, `declined|1`, `refunded|2`

### Acesso (R13)

#### `UI-ACCESS-01` — organizador B, participante e visitante não veem o painel de A
- given: ambiente no ar (worker incluído); sessões de A, B e do participante; nenhum evento `Segredo F07` nem
  `Proprio F07`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'evento-a %{http_code}\n' --data-urlencode "name=Segredo F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Cofre" --data-urlencode "capacity=37" --data-urlencode "price=321,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f07-b.jar -w 'evento-b %{http_code}\n' --data-urlencode "name=Proprio F07" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=8" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Segredo F07', 'Proprio F07') ORDER BY name"
  ```
- when (bloco 2, com o id de `Segredo F07` no lugar de `<IDA>` e o de `Proprio F07` no lugar de `<IDB>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f07-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDA>/publish
  curl -s -o /dev/null -b /tmp/f07-p.jar -w 'compra %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<IDA>/purchase
  sleep 6
  curl -s -b /tmp/f07-a.jar http://localhost:8080/organizer/events/<IDA> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  curl -s -o /tmp/f07-b-get.html -b /tmp/f07-b.jar -w 'b-gestao %{http_code}\n' http://localhost:8080/organizer/events/<IDA>
  curl -s -o /tmp/f07-b-post.html -b /tmp/f07-b.jar -w 'b-checkin %{http_code}\n' --data-urlencode "code=ZZZZZZZZ" http://localhost:8080/organizer/events/<IDA>/checkin
  curl -s -o /tmp/f07-b-none.html -b /tmp/f07-b.jar -w 'b-inexistente %{http_code}\n' http://localhost:8080/organizer/events/evt_000000000000
  curl -s -o /tmp/f07-p-get.html -b /tmp/f07-p.jar -w 'participante %{http_code}\n' http://localhost:8080/organizer/events/<IDA>
  curl -s -o /tmp/f07-v-get.html -w 'visitante %{http_code} %{redirect_url}\n' http://localhost:8080/organizer/events/<IDA>
  cat /tmp/f07-b-get.html /tmp/f07-b-post.html /tmp/f07-b-none.html /tmp/f07-p-get.html /tmp/f07-v-get.html | grep -cF -e 'painel' -e 'Painel' -e 'Segredo F07' -e '321,00' -e 'Receita' -e 'Vagas disponíveis' -e '<IDA>'
  grep -o 'Página não encontrada' /tmp/f07-b-get.html /tmp/f07-b-post.html /tmp/f07-b-none.html | sort -u
  cat /tmp/f07-b-get.html /tmp/f07-b-none.html | sort | uniq -u | wc -l
  grep -o 'Acesso restrito a organizadores' /tmp/f07-p-get.html | sort -u
  curl -s http://localhost:8080/events/<IDA> | grep -c 'painel-'
  curl -s -b /tmp/f07-b.jar http://localhost:8080/organizer/events | grep -c 'Segredo F07'
  curl -s -b /tmp/f07-b.jar http://localhost:8080/organizer/events/<IDB> | grep -oE '<li id="painel-[a-z]+">[^<]*</li>'
  ```
- then:
  - bloco 1: `evento-a 303`, `evento-b 303`; bloco 2: `publish 303`, `compra 303`
  - A vê o próprio painel: `painel [1 | 0 | 0 | 36 | R$ 321,00 | 0]`
  - `b-gestao 404`, `b-checkin 404`, `b-inexistente 404`, `participante 403`,
    `visitante 302 http://localhost:8080/login`
  - nenhuma das cinco respostas traz o painel, o nome, a receita ou o id do evento de A (`0`)
  - as três respostas de B trazem `Página não encontrada` (três linhas, uma por arquivo), e o 404 do evento de A é igual
    ao de um id inexistente (`0`)
  - o participante lê `Acesso restrito a organizadores`
  - a página pública do evento não tem painel (`0`); a lista de B não mostra o evento de A (`0`)
  - B vê só os números do próprio evento: `painel [0 | 0 | 0 | 8 | R$ 0,00 | 0]`
