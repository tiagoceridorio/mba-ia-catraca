# Contract: F03 Compra e vagas

Fonte: [PRD §6 e §9 F03](../../PRD.md), [spec.md](spec.md). Os comandos rodam no host, a partir da raiz do
repositório, contra o produto em `http://localhost:8080` (projeto Compose `catraca`), subido com banco limpo. Cada
bloco `sh` traz um comando por linha, sem variáveis de shell; os valores são fixos (nomes de evento terminados em
`F03`, e-mail `ana.f03@example.com`, que não colidem porque o banco começa limpo). Arquivos temporários ficam em
`/tmp/f03-*`. Para repetir um item, recomece com banco limpo (`./scripts/down.sh --clean` e `./scripts/up.sh`) e refaça
as sessões. A data dos eventos é fixa no futuro: `2030-03-10T21:00` (horário de Brasília). Onde a saída é uma lista de
linhas, a ordem entre elas não importa, salvo quando o item diz «nesta ordem».

**Ids e códigos gerados.** O id de um evento (`evt_` + 12 hex) só existe depois da criação. Quando um item precisa dele,
o primeiro bloco termina com uma consulta SQL que imprime o id; copie esse valor literal no lugar de `<ID>` (ou `<ID1>`,
`<ID2>`) nos comandos do bloco seguinte antes de rodá-los. `<CODE>` é o código do ingresso impresso pela consulta SQL do
próprio item; nas expectativas, é esse mesmo valor.

**Gateway com tempos reais.** O avaliador roda com `GATEWAY_DELAY_SCALE=1` (padrão do `compose.yaml`): finais `0001`,
`0002` e outros respondem em 2–5 s; `0003` e `0004` em 30–40 s. Os `sleep` dos itens já dão a folga; não encurte.
Cartões usados: `4000000000000001` (aprova, rápido), `4000000000000002` (recusa, rápido), `4000000000000003` (aprova,
lento), `4000000000000004` (recusa, lento), `4000000000000009` (outro final: recusa, rápido).

## Prerequisites
- **Ambiente no ar** — `./scripts/up.sh` no commit avaliado, com banco limpo; `curl -s http://localhost:8080/health`
  responde `{"ok":true}`; `docker compose -p catraca ps --status running --services | sort` imprime `app`, `db`,
  `worker`.
  Used by: todos os itens.
- **Seed carregada** (estado persistente criado pela subida) — contas da F01, na seção «Credenciais» do `README.md`:
  Organizador A `org.a@example.com` / `catraca-org-a`, Participante Demo `participante@example.com` /
  `catraca-participante`.
  Used by: todos os itens.
- **Sessões** — rodar uma vez antes dos itens (os arquivos de cookie valem 7 dias):
  ```sh
  curl -s -o /dev/null -c /tmp/f03-a.jar -w 'A %{http_code}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f03-p.jar -w 'P %{http_code}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
  ```
  As duas linhas são `A 303` e `P 303`. Used by: todos os itens (`/tmp/f03-a.jar` = organizador A, dono dos eventos;
  `/tmp/f03-p.jar` = participante da seed, comprador).
- **Consulta ao banco** — `docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "<sql>"`.
  Used by: todos os itens (ids, status dos ingressos e tempos do gateway).
- **Worker parado e religado** — `docker compose -p catraca stop worker` e `docker compose -p catraca start worker`. O
  F03-AC-06 pede exatamente isso («reiniciar o worker com compra pendente»); o item termina com o worker de novo no ar
  (se um passo intermediário falhar, rode o `start worker` mesmo assim antes do item seguinte).
  Used by: `WORKER-RESTART-01`.
- **Escrita no banco da própria linha do item** — `WORKER-COND-01` grava `status = 'cancelled'` num ingresso pendente
  que o próprio item acabou de comprar: é o que a F06 (ainda inexistente) fará, e o item prova que a resposta do
  gateway que chega depois não desfaz essa transição. Não toca seed, relógio, código nem linhas de outros itens.
  Used by: `WORKER-COND-01`.
- **Configuração** — nenhuma além do padrão do `compose.yaml` (`GATEWAY_DELAY_SCALE=1`, `WORKER_INTERVAL_MS=200`).

## Quality gates
- **gates** — `./scripts/gates.sh` — sai 0 e imprime `GATES: OK`

## Coverage Manifest
| Critério | Itens |
|---|---|
| **F03-AC-01** Compra na vitrine com o final 0001 nasce pendente e fica confirmada em até 5 s; aparece em «Meus ingressos» com evento, status e código (R06, R08, R09) | `UI-SHOW-01`, `UI-BUY-01` |
| **F03-AC-02** Compra pendente ocupa vaga até a resposta; recusa libera a vaga (R05, R06, R08) | `UI-SEAT-01` |
| **F03-AC-03** Sem vaga, a vitrine mostra «Ingressos esgotados» e a compra é recusada (R07) | `UI-SOLD-01` |
| **F03-AC-04** Compras simultâneas nunca passam da lotação: rajada de 30 compras em lotação 5 cria exatamente 5 ingressos, repetida em eventos novos (R07) | `UI-BURST-01` |
| **F03-AC-05** Os tempos do gateway seguem o final do cartão; cartão sem 16 dígitos é rejeitado sem criar ingresso | `WORKER-TIME-01`, `UI-CARD-01` |
| **F03-AC-06** Resposta do gateway só muda ingresso `pending`; reiniciar o worker com compra pendente não perde a resposta | `WORKER-COND-01`, `WORKER-RESTART-01` |
| **X-F03-F01-01** Participante recém-cadastrado compra e vê o ingresso só nos próprios «Meus ingressos» (F01 → F03, R09) | `UI-ACCESS-01` |
| **X-F03-F02-01** Só evento publicado e não cancelado aceita compra na vitrine; rascunho não aparece nem vende (F02 → F03, R02) | `UI-ONSALE-01`, `UI-SHOW-01` |
| **X-F03-F02-02** Mudar o preço não altera o preço pago das compras anteriores (F02 → F03, R03) | `UI-PRICE-01` |
| **X-F03-F02-03** Reduzir a lotação abaixo das vagas ocupadas é rejeitado e aumentar é aceito, também com compras chegando (F03 → gancho da F02, R03, R05) | `UI-CAPACITY-01` |

## UI (HTML do servidor)

### Página do evento

#### `UI-SHOW-01` — página do evento publicado: dados, vagas e compra só para participante
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Pagina F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Pagina F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F03" --data-urlencode "capacity=2" --data-urlencode "price=80,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Pagina F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f03-s1v.html -w 'visitante %{http_code}\n' http://localhost:8080/events/<ID>
  grep -oF -e 'Pagina F03' -e 'Início: 10/03/2030 21:00' -e 'Local: Bar F03' -e 'Preço: R$ 80,00' -e 'Vagas disponíveis: 2' -e 'Entre para comprar' /tmp/f03-s1v.html | sort -u
  grep -c 'name="cardNumber"' /tmp/f03-s1v.html
  curl -s -o /tmp/f03-s1p.html -b /tmp/f03-p.jar -w 'participante %{http_code}\n' http://localhost:8080/events/<ID>
  grep -oF -e 'action="/events/<ID>/purchase"' -e 'name="cardNumber"' -e 'Comprar ingresso' -e 'Vagas disponíveis: 2' /tmp/f03-s1p.html | sort -u
  curl -s -o /tmp/f03-s1a.html -b /tmp/f03-a.jar -w 'organizador %{http_code}\n' http://localhost:8080/events/<ID>
  grep -oF 'Compras são feitas com uma conta de participante' /tmp/f03-s1a.html | sort -u
  grep -c 'name="cardNumber"' /tmp/f03-s1a.html
  curl -s http://localhost:8080/ | grep -F 'href="/events/<ID>"' | grep -oF -e 'Pagina F03' -e 'Vagas disponíveis: 2' | sort -u
  ```
- then:
  - `publish 303`; `visitante 200`; `participante 200`; `organizador 200`
  - a página do visitante traz exatamente as seis linhas `Pagina F03`, `Início: 10/03/2030 21:00`, `Local: Bar F03`,
    `Preço: R$ 80,00`, `Vagas disponíveis: 2`, `Entre para comprar`, e o `grep -c` imprime `0` (sem formulário)
  - a página do participante traz exatamente `action="/events/<ID>/purchase"`, `name="cardNumber"`,
    `Comprar ingresso`, `Vagas disponíveis: 2`
  - a página do organizador traz `Compras são feitas com uma conta de participante` e o `grep -c` imprime `0`
  - a linha do evento na vitrine traz `Pagina F03` e `Vagas disponíveis: 2`

### Compra pela vitrine

#### `UI-BUY-01` — compra com final 0001 nasce pendente, responde na hora e fica confirmada em até 5 s
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Compra F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Compra F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Compra F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; rode os comandos em sequência, sem pausa até o `sleep`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra %{http_code} %{redirect_url} %{time_total}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT t.status, t.channel, u.email, t.buyer_email, t.price_cents, t.card_last4, t.code ~ ('^[A-HJ-NP-Z2-9]{8}' || chr(36)), t.id ~ ('^tkt_[0-9a-f]{12}' || chr(36)) FROM tickets t JOIN users u ON u.id = t.buyer_user_id WHERE t.event_id = '<ID>'"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'Código: ' || code FROM tickets WHERE event_id = '<ID>'"
  curl -s -b /tmp/f03-p.jar http://localhost:8080/me/tickets | grep -F 'Compra F03' | grep -oE 'Compra F03|10/03/2030 21:00|Status: [a-z]+|Código: [A-Z0-9]{8}|R\$ 150,00' | sort -u
  sleep 6
  curl -s -b /tmp/f03-p.jar http://localhost:8080/me/tickets | grep -F 'Compra F03' | grep -oE 'Compra F03|10/03/2030 21:00|Status: [a-z]+|Código: [A-Z0-9]{8}|R\$ 150,00' | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, EXTRACT(EPOCH FROM resolved_at - created_at) BETWEEN 2 AND 5, round(EXTRACT(EPOCH FROM resolved_at - created_at)::numeric, 1) FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - `publish 303`
  - `compra 303 http://localhost:8080/me/tickets <t>`, com `<t>` menor que `1` segundo (a compra não espera o gateway)
  - o banco devolve `pending|showcase|participante@example.com|participante@example.com|15000|0001|t|t`
  - a consulta seguinte imprime `Código: <CODE>`
  - «Meus ingressos», logo depois da compra, traz exatamente as cinco linhas `10/03/2030 21:00`, `Compra F03`,
    `Código: <CODE>` (o mesmo do banco), `R$ 150,00`, `Status: pendente`
  - depois do `sleep 6`, as mesmas linhas, mas com `Status: confirmado` no lugar de `Status: pendente`
  - o banco devolve `confirmed|t|<s>`, com `<s>` entre `2.0` e `5.0` (confirmado em até 5 s)

#### `UI-SEAT-01` — compra pendente ocupa vaga; a recusa libera
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Vaga F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Vaga F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=1" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Vaga F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; em sequência, sem pausa até o `sleep`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'antes ' || status FROM tickets WHERE event_id = '<ID>'"
  curl -s http://localhost:8080/ | grep -F 'href="/events/<ID>"' | grep -oF -e 'Ingressos esgotados' -e 'Vagas disponíveis: 1' | sort -u
  curl -s -o /tmp/f03-v1.html -b /tmp/f03-p.jar http://localhost:8080/events/<ID>
  grep -c 'name="cardNumber"' /tmp/f03-v1.html
  curl -s -o /tmp/f03-v2.html -b /tmp/f03-p.jar -w 'segunda %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  grep -oF 'Ingressos esgotados' /tmp/f03-v2.html | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'depois ' || status FROM tickets WHERE event_id = '<ID>'"
  curl -s http://localhost:8080/ | grep -F 'href="/events/<ID>"' | grep -oF -e 'Ingressos esgotados' -e 'Vagas disponíveis: 1' | sort -u
  curl -s -o /tmp/f03-v3.html -b /tmp/f03-p.jar http://localhost:8080/events/<ID>
  grep -c 'name="cardNumber"' /tmp/f03-v3.html
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'terceira %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status FROM tickets WHERE event_id = '<ID>' ORDER BY created_at"
  ```
- then:
  - `publish 303`; `compra-0002 303`; `antes pending`
  - enquanto o ingresso está pendente: a vitrine traz só `Ingressos esgotados`; a página do evento não tem formulário
    (`0`); a segunda compra responde `segunda 409` e o corpo traz `Ingressos esgotados`; o banco tem `1` ingresso
  - depois do `sleep 6`: `depois declined`; a vitrine traz só `Vagas disponíveis: 1`; a página volta a ter o formulário
    (`1`); `terceira 303`
  - a última consulta devolve, nesta ordem, `0002|declined` e `0001|pending`

#### `UI-SOLD-01` — sem vaga, «Ingressos esgotados» na vitrine e na página, e a compra é recusada
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Esgotado F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Esgotado F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=1" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Esgotado F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status FROM tickets WHERE event_id = '<ID>'"
  curl -s http://localhost:8080/ | grep -F 'href="/events/<ID>"' | grep -oF -e 'Ingressos esgotados' -e 'Vagas disponíveis' | sort -u
  curl -s -o /tmp/f03-e1v.html -w 'pagina-visitante %{http_code}\n' http://localhost:8080/events/<ID>
  curl -s -o /tmp/f03-e1p.html -b /tmp/f03-p.jar -w 'pagina-participante %{http_code}\n' http://localhost:8080/events/<ID>
  grep -c 'Ingressos esgotados' /tmp/f03-e1v.html /tmp/f03-e1p.html
  grep -c -e 'name="cardNumber"' -e 'Vagas disponíveis' -e 'Entre para comprar' /tmp/f03-e1v.html /tmp/f03-e1p.html
  curl -s -o /tmp/f03-e2.html -b /tmp/f03-p.jar -w 'nova-compra %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  grep -oF 'Ingressos esgotados' /tmp/f03-e2.html | sort -u
  grep -c 'name="cardNumber"' /tmp/f03-e2.html
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - `publish 303`; `compra 303`; o ingresso está `confirmed`
  - a linha do evento na vitrine traz só `Ingressos esgotados` (sem `Vagas disponíveis`)
  - `pagina-visitante 200` e `pagina-participante 200`; o primeiro `grep -c` dá contagem ≥ 1 nos dois arquivos; o
    segundo imprime `:0` nos dois (sem formulário, sem vagas, sem convite para comprar: «Ingressos esgotados» no lugar
    da compra)
  - `nova-compra 409`, o corpo traz `Ingressos esgotados` e nenhum formulário (`0`)
  - o banco devolve `1` (a compra recusada não criou ingresso)

#### `UI-BURST-01` — duas rajadas de 30 compras simultâneas em lotação 5 criam exatamente 5 ingressos cada
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Rajada1 F03` nem `Rajada2 F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'rajada1 %{http_code}\n' --data-urlencode "name=Rajada1 F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=5" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'rajada2 %{http_code}\n' --data-urlencode "name=Rajada2 F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=5" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Rajada1 F03', 'Rajada2 F03') ORDER BY name"
  ```
- when (bloco 2, com o id de `Rajada1 F03` no lugar de `<ID1>` e o de `Rajada2 F03` no lugar de `<ID2>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish1 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID1>/publish
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish2 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID2>/publish
  curl -s --parallel --parallel-max 30 -b /tmp/f03-p.jar --data-urlencode "cardNumber=4000000000000001" -o "/tmp/f03-r1-#1.html" -w '%{http_code}\n' "http://localhost:8080/events/<ID1>/purchase?n=[1-30]" | sort | uniq -c
  grep -l 'Ingressos esgotados' /tmp/f03-r1-[0-9]*.html | wc -l
  curl -s --parallel --parallel-max 30 -b /tmp/f03-p.jar --data-urlencode "cardNumber=4000000000000001" -o "/tmp/f03-r2-#1.html" -w '%{http_code}\n' "http://localhost:8080/events/<ID2>/purchase?n=[1-30]" | sort | uniq -c
  grep -l 'Ingressos esgotados' /tmp/f03-r2-[0-9]*.html | wc -l
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, e.capacity, count(t.id), count(t.id) FILTER (WHERE t.status IN ('pending', 'confirmed')) FROM events e LEFT JOIN tickets t ON t.event_id = e.id WHERE e.name IN ('Rajada1 F03', 'Rajada2 F03') GROUP BY e.name, e.capacity ORDER BY e.name"
  curl -s http://localhost:8080/ | grep -E 'href="/events/(<ID1>|<ID2>)"' | grep -oF 'Ingressos esgotados' | wc -l
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, count(t.id) FILTER (WHERE t.status = 'confirmed') FROM events e JOIN tickets t ON t.event_id = e.id WHERE e.name IN ('Rajada1 F03', 'Rajada2 F03') GROUP BY e.name ORDER BY e.name"
  ```
- then:
  - `publish1 303`, `publish2 303`
  - cada rajada imprime exatamente duas linhas de contagem: `5 303` e `25 409` (com os espaços à esquerda do `uniq -c`)
  - cada `grep -l ... | wc -l` imprime `25` (as 25 recusas trazem «Ingressos esgotados»)
  - o banco devolve `Rajada1 F03|5|5|5` e `Rajada2 F03|5|5|5`: exatamente 5 ingressos em cada evento, nenhum além da
    lotação
  - a vitrine traz `Ingressos esgotados` nas duas linhas (`2`)
  - depois do `sleep 6`, `Rajada1 F03|5` e `Rajada2 F03|5` (os 5 de cada evento confirmados)

#### `UI-CARD-01` — cartão sem exatamente 16 dígitos é rejeitado sem criar ingresso
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Cartao F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Cartao F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Cartao F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f03-ca.html -b /tmp/f03-p.jar -w '15-digitos %{http_code}\n' --data-urlencode "cardNumber=400000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /tmp/f03-cb.html -b /tmp/f03-p.jar -w '17-digitos %{http_code}\n' --data-urlencode "cardNumber=40000000000000011" http://localhost:8080/events/<ID>/purchase
  curl -s -o /tmp/f03-cc.html -b /tmp/f03-p.jar -w 'com-espacos %{http_code}\n' --data-urlencode "cardNumber=4000 0000 0000 0001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /tmp/f03-cd.html -b /tmp/f03-p.jar -w 'com-hifens %{http_code}\n' --data-urlencode "cardNumber=4000-0000-0000-0001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /tmp/f03-ce.html -b /tmp/f03-p.jar -w 'com-letra %{http_code}\n' --data-urlencode "cardNumber=400000000000000A" http://localhost:8080/events/<ID>/purchase
  curl -s -o /tmp/f03-cf.html -b /tmp/f03-p.jar -w 'vazio %{http_code}\n' --data-urlencode "cardNumber=" http://localhost:8080/events/<ID>/purchase
  curl -s -o /tmp/f03-cg.html -b /tmp/f03-p.jar -w 'ausente %{http_code}\n' --data-urlencode "outro=1" http://localhost:8080/events/<ID>/purchase
  grep -c 'Número do cartão precisa ter 16 dígitos' /tmp/f03-ca.html /tmp/f03-cb.html /tmp/f03-cc.html /tmp/f03-cd.html /tmp/f03-ce.html /tmp/f03-cf.html /tmp/f03-cg.html
  grep -c 'value="4000' /tmp/f03-ca.html /tmp/f03-cb.html /tmp/f03-cc.html /tmp/f03-cd.html /tmp/f03-ce.html /tmp/f03-cf.html /tmp/f03-cg.html
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'valido %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - `publish 303`
  - `15-digitos 422`, `17-digitos 422`, `com-espacos 422`, `com-hifens 422`, `com-letra 422`, `vazio 422`,
    `ausente 422`
  - o primeiro `grep -c` dá contagem ≥ 1 nos sete arquivos; o segundo imprime `:0` nos sete (o número digitado não volta
    no HTML)
  - o banco devolve `0` depois das sete tentativas (nenhum ingresso criado)
  - `valido 303` e o banco devolve `1`

### Acesso (F01 → F03)

#### `UI-ACCESS-01` — participante recém-cadastrado compra e vê o ingresso só nos próprios «Meus ingressos»
- given: ambiente no ar; sessões de A e do participante da seed; nenhum evento `Acesso F03`; nenhuma conta
  `ana.f03@example.com`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Acesso F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Acesso F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -c /tmp/f03-ana.jar -w 'signup %{http_code} %{redirect_url}\n' --data-urlencode "name=Ana F03" --data-urlencode "email=ana.f03@example.com" --data-urlencode "password=senha-ana-f03" http://localhost:8080/signup
  curl -s -o /dev/null -b /tmp/f03-ana.jar -w 'compra-ana %{http_code} %{redirect_url}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT u.email, t.buyer_email, t.channel, 'Código: ' || t.code FROM tickets t JOIN users u ON u.id = t.buyer_user_id WHERE t.event_id = '<ID>'"
  curl -s -b /tmp/f03-ana.jar -w '\n%{http_code}\n' http://localhost:8080/me/tickets | grep -oE 'Meus ingressos|Acesso F03|Status: [a-z]+|Código: [A-Z0-9]{8}|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f03-p.jar http://localhost:8080/me/tickets | grep -c 'Acesso F03'
  curl -s -o /dev/null -w 'visitante-lista %{http_code} %{redirect_url}\n' http://localhost:8080/me/tickets
  curl -s -o /dev/null -w 'visitante-compra %{http_code} %{redirect_url}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -b /tmp/f03-a.jar -w '\n%{http_code}\n' http://localhost:8080/me/tickets | grep -oE 'Acesso restrito a participantes|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f03-a.jar -w '\n%{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase | grep -oE 'Acesso restrito a participantes|^[0-9]{3}$' | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - `publish 303`; `signup 303 http://localhost:8080/`; `compra-ana 303 http://localhost:8080/me/tickets`
  - o banco devolve `ana.f03@example.com|ana.f03@example.com|showcase|Código: <CODE>`
  - «Meus ingressos» da Ana traz exatamente `200`, `Meus ingressos`, `Acesso F03`, `Código: <CODE>` (o mesmo do banco)
    e uma linha de status, `Status: pendente` ou `Status: confirmado`
  - «Meus ingressos» do participante da seed não traz o ingresso da Ana (`0`)
  - `visitante-lista 302 http://localhost:8080/login` e `visitante-compra 302 http://localhost:8080/login`
  - o organizador recebe, nas duas requisições, exatamente `403` e `Acesso restrito a participantes`
  - o banco devolve `1` (visitante e organizador não criaram ingresso)

### Evento à venda (F02 → F03)

#### `UI-ONSALE-01` — rascunho não aparece nem vende; publicado vende
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Rascunho F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Rascunho F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F03" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Rascunho F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s http://localhost:8080/ | grep -c 'href="/events/<ID>"'
  curl -s -o /tmp/f03-o1v.html -w 'visitante %{http_code}\n' http://localhost:8080/events/<ID>
  curl -s -o /tmp/f03-o1p.html -b /tmp/f03-p.jar -w 'participante %{http_code}\n' http://localhost:8080/events/<ID>
  curl -s -o /tmp/f03-o1x.html -b /tmp/f03-p.jar -w 'inexistente %{http_code}\n' http://localhost:8080/events/evt_000000000000
  grep -o 'Evento indisponível para venda' /tmp/f03-o1v.html /tmp/f03-o1p.html /tmp/f03-o1x.html | sort -u
  grep -cF -e 'Rascunho F03' -e 'Porão F03' -e 'R$ 10,00' -e '<ID>' -e 'name="cardNumber"' /tmp/f03-o1v.html /tmp/f03-o1p.html
  cat /tmp/f03-o1p.html /tmp/f03-o1x.html | sort | uniq -u | wc -l
  curl -s -o /tmp/f03-o2.html -b /tmp/f03-p.jar -w 'compra-rascunho %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  grep -o 'Evento indisponível para venda' /tmp/f03-o2.html | sort -u
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-rascunho-cartao-invalido %{http_code}\n' --data-urlencode "cardNumber=123" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-inexistente %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/evt_000000000000/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s http://localhost:8080/ | grep -c 'href="/events/<ID>"'
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'pagina-publicado %{http_code}\n' http://localhost:8080/events/<ID>
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-publicado %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM tickets WHERE event_id = '<ID>'"
  ```
- then:
  - o rascunho não está na vitrine (`0`)
  - `visitante 404`, `participante 404`, `inexistente 404`; os três arquivos trazem `Evento indisponível para venda`
  - o `grep -cF` imprime `:0` nos dois arquivos do rascunho (nem nome, nem local, nem preço, nem id, nem formulário)
  - a contagem de linhas que só existem em um dos dois arquivos (rascunho e inexistente, mesma sessão) é `0`
  - `compra-rascunho 404` com `Evento indisponível para venda`; `compra-rascunho-cartao-invalido 404`;
    `compra-inexistente 404`; o banco devolve `0`
  - depois de publicar: `publish 303`; o evento aparece na vitrine (`1`); `pagina-publicado 200`;
    `compra-publicado 303`; o banco devolve `1`
  - evento cancelado fora de venda é coberto pelos testes dos gates (cancelado posto no banco) e pelos contratos da F06
    (`X-F06-F02-01`, `X-F06-F04-01`), quando o cancelamento existir

#### `UI-PRICE-01` — mudar o preço não altera o preço pago das compras anteriores
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Preco F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Preco F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Preco F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-150 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'edita-preco %{http_code}\n' --data-urlencode "name=Preco F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=99,90" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -b /tmp/f03-p.jar http://localhost:8080/events/<ID> | grep -oF -e 'Preço: R$ 99,90' -e 'Preço: R$ 150,00' | sort -u
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-99 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, price_cents FROM tickets WHERE event_id = '<ID>' ORDER BY created_at"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT price_cents FROM events WHERE id = '<ID>'"
  curl -s -b /tmp/f03-p.jar http://localhost:8080/me/tickets | grep -F 'Preco F03' | grep -oF -e 'R$ 150,00' -e 'R$ 99,90' | sort | uniq -c
  ```
- then:
  - `publish 303`, `compra-150 303`, `edita-preco 303`, `compra-99 303`
  - a página do evento traz só `Preço: R$ 99,90`
  - o banco devolve, nesta ordem, `confirmed|15000` e `confirmed|9990` (a primeira compra continua com o preço da hora
    em que foi feita), e o evento `9990`
  - «Meus ingressos» traz uma linha com `R$ 150,00` e uma com `R$ 99,90` (`1 R$ 150,00` e `1 R$ 99,90`)

#### `UI-CAPACITY-01` — lotação abaixo das ocupadas é rejeitada, igual ou maior é aceita, acompanhando compras e recusas
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Lotacao F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Lotacao F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=3" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Lotacao F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; em sequência, sem pausa até o `sleep`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-0004-a %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-0004-b %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID>/purchase
  curl -s -o /tmp/f03-l1.html -b /tmp/f03-a.jar -w 'lotacao-1 %{http_code}\n' --data-urlencode "name=Lotacao F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=1" --data-urlencode "price=10,00" http://localhost:8080/organizer/events/<ID>/edit
  grep -oF 'A lotação não pode ser menor que as vagas ocupadas (2)' /tmp/f03-l1.html | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'lotacao ' || capacity FROM events WHERE id = '<ID>'"
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'lotacao-2 %{http_code}\n' --data-urlencode "name=Lotacao F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=2" --data-urlencode "price=10,00" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-lotado %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'lotacao-4 %{http_code}\n' --data-urlencode "name=Lotacao F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=4" --data-urlencode "price=10,00" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra-ampliado %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /tmp/f03-l2.html -b /tmp/f03-a.jar -w 'lotacao-2-de-novo %{http_code}\n' --data-urlencode "name=Lotacao F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=2" --data-urlencode "price=10,00" http://localhost:8080/organizer/events/<ID>/edit
  grep -oF 'A lotação não pode ser menor que as vagas ocupadas (3)' /tmp/f03-l2.html | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'lotacao ' || capacity FROM events WHERE id = '<ID>'"
  sleep 42
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4, created_at"
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'lotacao-1-depois-da-recusa %{http_code}\n' --data-urlencode "name=Lotacao F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=1" --data-urlencode "price=10,00" http://localhost:8080/organizer/events/<ID>/edit
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'lotacao ' || capacity FROM events WHERE id = '<ID>'"
  curl -s http://localhost:8080/ | grep -F 'href="/events/<ID>"' | grep -oF -e 'Ingressos esgotados' -e 'Vagas disponíveis' | sort -u
  ```
- then:
  - `publish 303`, `compra-0004-a 303`, `compra-0004-b 303` (dois pendentes, que o gateway só recusa em 30–40 s)
  - `lotacao-1 409` com `A lotação não pode ser menor que as vagas ocupadas (2)`; o banco continua `lotacao 3`
  - `lotacao-2 303` (igual às ocupadas é aceito); `compra-lotado 409` (a lotação nova vale para as compras)
  - `lotacao-4 303` (aumentar é aceito); `compra-ampliado 303`
  - `lotacao-2-de-novo 409` com `A lotação não pode ser menor que as vagas ocupadas (3)`; o banco continua `lotacao 4`
  - depois do `sleep 42`: `0001|confirmed`, `0004|declined`, `0004|declined`
  - `lotacao-1-depois-da-recusa 303` (a recusa liberou as vagas e a edição passou a contar 1 ocupada); `lotacao 1`; a
    vitrine traz só `Ingressos esgotados`
  - a versão com compras simultâneas (edição de lotação no meio de uma rajada de 30 compras, terminando sempre com
    ocupadas ≤ lotação gravada) roda nos testes dos gates (`tests/f03-purchase.test.ts`, coberta pelo gate **gates**)

## Worker

### Tempos do gateway

#### `WORKER-TIME-01` — resposta e tempo seguem o final do cartão
- given: ambiente no ar (worker incluído); sessões de A e do participante; nenhum evento `Gateway F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Gateway F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Gateway F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; em sequência, sem pausa até o primeiro `sleep`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f03-p.jar -w '0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-p.jar -w '0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-p.jar -w '0003 %{http_code}\n' --data-urlencode "cardNumber=4000000000000003" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-p.jar -w '0004 %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-p.jar -w '0009 %{http_code}\n' --data-urlencode "cardNumber=4000000000000009" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  sleep 36
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, round(EXTRACT(EPOCH FROM resolved_at - created_at)::numeric, 1), CASE WHEN card_last4 IN ('0003', '0004') THEN EXTRACT(EPOCH FROM resolved_at - created_at) BETWEEN 30 AND 40 ELSE EXTRACT(EPOCH FROM resolved_at - created_at) BETWEEN 2 AND 5 END FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  curl -s -b /tmp/f03-p.jar http://localhost:8080/me/tickets | grep -F 'Gateway F03' | grep -oE 'Status: [a-z]+' | sort | uniq -c
  ```
- then:
  - `publish 303`; `0001 303`, `0002 303`, `0003 303`, `0004 303`, `0009 303`
  - logo depois das compras, os cinco estão `pending`: `0001|pending`, `0002|pending`, `0003|pending`, `0004|pending`,
    `0009|pending`
  - depois do `sleep 6`, nesta ordem: `0001|confirmed`, `0002|declined`, `0003|pending`, `0004|pending`,
    `0009|declined` (os rápidos responderam; os lentos ainda não)
  - depois do `sleep 36`, nesta ordem: `0001|confirmed|<s>|t`, `0002|declined|<s>|t`, `0003|confirmed|<s>|t`,
    `0004|declined|<s>|t`, `0009|declined|<s>|t` — `<s>` é o tempo, em segundos, entre a compra e a resposta aplicada:
    entre 2 e 5 para `0001`, `0002` e `0009`, entre 30 e 40 para `0003` e `0004` (a última coluna `t` confirma a faixa)
  - «Meus ingressos» traz `2 Status: confirmado` e `3 Status: recusado` para o evento

### Transição condicional e reinício

#### `WORKER-COND-01` — resposta do gateway que chega depois não muda ingresso que já saiu de `pending`
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Condicional F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Condicional F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Condicional F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`; em sequência, sem pausa até o primeiro `sleep`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f03-p.jar -w '0003 %{http_code}\n' --data-urlencode "cardNumber=4000000000000003" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f03-p.jar -w '0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "UPDATE tickets SET status = 'cancelled', updated_at = now() WHERE event_id = '<ID>' AND card_last4 = '0003' AND status = 'pending'"
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, resolved_at IS NULL, to_char(resolved_at, 'HH24:MI:SS.US') FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  sleep 36
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, resolved_at IS NULL, to_char(resolved_at, 'HH24:MI:SS.US') FROM tickets WHERE event_id = '<ID>' ORDER BY card_last4"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT gateway_outcome, payment_due_at < now() FROM tickets WHERE event_id = '<ID>' AND card_last4 = '0003'"
  curl -s -b /tmp/f03-p.jar http://localhost:8080/me/tickets | grep -F 'Condicional F03' | grep -oE 'Status: [a-z]+' | sort
  ```
- then:
  - `publish 303`, `0003 303`, `0001 303`; o `UPDATE` imprime `UPDATE 1` (o ingresso `0003` ainda estava pendente e
    passa a `cancelled`, como a F06 fará no cancelamento)
  - depois do `sleep 6`, nesta ordem: `0001|confirmed|f|<T>` e `0003|cancelled|t|` (vazio no fim)
  - depois do `sleep 36`, exatamente as mesmas duas linhas, com o mesmo `<T>`: a aprovação do `0003`, que venceu nesse
    intervalo, não mudou o ingresso cancelado; e o `0001` não foi aplicado de novo
  - a resposta do `0003` existia e já tinha vencido: `approved|t`
  - «Meus ingressos» traz `Status: cancelado` e `Status: confirmado`

#### `WORKER-RESTART-01` — resposta que vence com o worker parado é aplicada quando ele volta
- given: ambiente no ar (`app`, `db`, `worker` rodando); sessões de A e do participante; nenhum evento `Reinicio F03`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Reinicio F03" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Reinicio F03'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f03-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  docker compose -p catraca stop worker
  docker compose -p catraca ps --status running --services | sort
  curl -s -o /dev/null -b /tmp/f03-p.jar -w 'compra %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  sleep 8
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'parado ' || status, resolved_at IS NULL, payment_due_at < now() FROM tickets WHERE event_id = '<ID>'"
  curl -s -b /tmp/f03-p.jar http://localhost:8080/me/tickets | grep -F 'Reinicio F03' | grep -oE 'Status: [a-z]+'
  docker compose -p catraca start worker
  sleep 6
  docker compose -p catraca ps --status running --services | sort
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'religado ' || status, resolved_at IS NULL, resolved_at > payment_due_at FROM tickets WHERE event_id = '<ID>'"
  curl -s -b /tmp/f03-p.jar http://localhost:8080/me/tickets | grep -F 'Reinicio F03' | grep -oE 'Status: [a-z]+'
  ```
- then:
  - `publish 303`; com o worker parado, o `ps` lista só `app` e `db`; `compra 303` (a compra não depende do worker)
  - depois do `sleep 8`, com a resposta já vencida (`payment_due_at` no passado) e ninguém para aplicá-la:
    `parado pending|t|t` e «Meus ingressos» com `Status: pendente` (o app não aplica resposta por timer)
  - depois de religar e do `sleep 6`: o `ps` lista `app`, `db`, `worker`; o banco devolve `religado confirmed|f|t`
    (a resposta guardada no banco foi aplicada depois do vencimento, sem se perder) e «Meus ingressos» traz
    `Status: confirmado`
  - o item termina com o worker rodando
