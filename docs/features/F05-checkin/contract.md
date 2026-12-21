# Contract: F05 Check-in

Fonte: [PRD §6 e §9 F05](../../PRD.md), [spec.md](spec.md). Os comandos rodam no host, a partir da raiz do
repositório, contra o produto em `http://localhost:8080` (projeto Compose `catraca`), subido com banco limpo. Cada
bloco `sh` traz um comando por linha, sem variáveis de shell; os valores são fixos (nomes de evento terminados em
`F05`, que não colidem porque o banco começa limpo). Arquivos temporários ficam em `/tmp/f05-*`. Para repetir um item,
recomece com banco limpo (`./scripts/down.sh --clean` e `./scripts/up.sh`) e refaça as sessões. A data dos eventos é
fixa no futuro: `2030-03-10T21:00` (horário de Brasília). Onde a saída é uma lista de linhas, a ordem entre elas não
importa, salvo quando o item diz «nesta ordem».

**Ids e códigos gerados.** O id de um evento (`evt_` + 12 hex) e o código de um ingresso (8 caracteres) só existem
depois da criação e da compra. Quando um item precisa deles, o bloco anterior termina com uma consulta SQL que os
imprime; copie cada valor literal no lugar de `<ID>`, `<ID1>`, `<C1>` etc. nos comandos do bloco seguinte antes de
rodá-los. `ZZZZZZZZ` é um código no formato certo que não existe (o banco começa limpo e tem poucas dezenas de
ingressos entre 32⁸ códigos possíveis).

**Leitura da mensagem de check-in.** A resposta do check-in é a página de gestão com o resultado numa linha,
`<p id="checkin-resultado" ...><strong>MENSAGEM</strong></p>`. Cada tentativa é um `curl` que imprime o status com um
rótulo (`-w '<rótulo> %{http_code}\n'`) e passa a página por
`grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'`.
A saída esperada de cada tentativa são exatamente duas linhas: a mensagem entre `<strong>` e `</strong>` e o rótulo com
o status, nesta ordem. Uma mensagem a mais, a menos ou com texto diferente reprova o item.

**Gateway com tempos reais.** O avaliador roda com `GATEWAY_DELAY_SCALE=1` (padrão do `compose.yaml`): finais `0001` e
`0002` respondem em 2–5 s; `0004` em 30–40 s. Os `sleep` dos itens já dão a folga; não encurte. Cartões usados:
`4000000000000001` (aprova, rápido), `4000000000000002` (recusa, rápido), `4000000000000004` (recusa, lento).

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
  curl -s -o /dev/null -c /tmp/f05-a.jar -w 'A %{http_code}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f05-b.jar -w 'B %{http_code}\n' --data-urlencode "email=org.b@example.com" --data-urlencode "password=catraca-org-b" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f05-p.jar -w 'P %{http_code}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
  ```
  As três linhas são `A 303`, `B 303` e `P 303`. Used by: todos os itens (`/tmp/f05-a.jar` = organizador A, dono dos
  eventos e quem faz o check-in; `/tmp/f05-b.jar` = organizador B; `/tmp/f05-p.jar` = participante da seed, comprador).
- **Consulta ao banco** — `docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "<sql>"`.
  Used by: todos os itens (ids, códigos, status e `checked_in_at` dos ingressos).
- **Worker parado e religado** — `docker compose -p catraca stop worker` e `docker compose -p catraca start worker`,
  como no `WORKER-RESTART-01` da F03: com o worker parado, um ingresso comprado fica pendente pelo tempo que o item
  precisar, sem depender da velocidade de quem copia o código. O item termina com o worker de novo no ar (se um passo
  intermediário falhar, rode o `start worker` mesmo assim antes do item seguinte).
  Used by: `UI-R10-01`.
- **Escrita no banco das linhas do próprio item** — `UI-R10-02` cancela, pelo banco, o evento que o próprio item criou,
  com as duas instruções que a F06 (ainda inexistente) fará: evento `published → cancelled` e ingressos
  `confirmed → refunded`, `pending → cancelled` (a mesma instrução da seção 2 da spec da F03). Não toca seed, relógio,
  código nem linhas de outros itens.
  Used by: `UI-R10-02`.
- **Configuração** — nenhuma além do padrão do `compose.yaml` (`GATEWAY_DELAY_SCALE=1`, `WORKER_INTERVAL_MS=200`).

## Quality gates
- **gates** — `./scripts/gates.sh` — sai 0 e imprime `GATES: OK`

## Coverage Manifest
| Critério | Itens |
|---|---|
| **F05-AC-01** Na página de gestão, cada situação de R10 mostra a mensagem exata, na ordem da lista (R10) | `UI-R10-01`, `UI-R10-02` |
| **F05-AC-02** Dois check-ins simultâneos do mesmo código liberam uma entrada só (R10) | `UI-CONC-01` |
| **F05-AC-03** O organizador só faz check-in nos próprios eventos (R13) | `UI-ACCESS-01` |
| **X-F05-F02-01** O campo de check-in fica na página de gestão do evento e o organizador B não faz check-in num evento de A (F02 → F05, R04, R13) | `UI-SECTION-01`, `UI-ACCESS-01` |
| **X-F05-F03-01** Código de ingresso confirmado libera entrada; pendente ou recusado dá «Ingresso não confirmado»; código de outro evento dá «Ingresso inválido para este evento» (F03 → F05, R10) | `UI-R10-01` |

## UI (HTML do servidor)

### Seção de check-in na página de gestão

#### `UI-SECTION-01` — o campo de check-in fica na página de gestão do evento, em rascunho e publicado
- given: ambiente no ar; sessão de A; nenhum evento `Secao F05`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Secao F05" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar F05" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Secao F05'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /tmp/f05-s1.html -b /tmp/f05-a.jar -w 'gestao-rascunho %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  grep -oF -e '<section id="secao-checkin">' -e '<h2>Check-in</h2>' -e 'action="/organizer/events/<ID>/checkin"' -e 'name="code"' -e 'Código do ingresso' -e 'Fazer check-in' /tmp/f05-s1.html | sort -u
  grep -c 'action="/organizer/events/<ID>/checkin"' /tmp/f05-s1.html
  grep -c 'id="checkin-resultado"' /tmp/f05-s1.html
  curl -s -o /tmp/f05-s2.html -b /tmp/f05-a.jar -w 'checkin-rascunho %{http_code}\n' --data-urlencode "code=ZZZZZZZZ" http://localhost:8080/organizer/events/<ID>/checkin
  grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>' /tmp/f05-s2.html
  grep -oF -e 'Secao F05' -e 'Status: Rascunho' -e 'action="/organizer/events/<ID>/checkin"' -e 'Salvar alterações' /tmp/f05-s2.html | sort -u
  grep -c 'value="ZZZZZZZZ"' /tmp/f05-s2.html
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f05-s3.html -b /tmp/f05-a.jar -w 'gestao-publicado %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  grep -oF -e 'Status: Publicado' -e '<section id="secao-checkin">' -e 'action="/organizer/events/<ID>/checkin"' -e 'name="code"' /tmp/f05-s3.html | sort -u
  grep -c 'id="checkin-resultado"' /tmp/f05-s3.html
  ```
- then:
  - `gestao-rascunho 200`; a página traz exatamente as seis linhas `<section id="secao-checkin">`, `<h2>Check-in</h2>`,
    `action="/organizer/events/<ID>/checkin"`, `name="code"`, `Código do ingresso`, `Fazer check-in`; o formulário de
    check-in aparece uma vez (`1`) e nenhum resultado aparece no `GET` (`0`)
  - `checkin-rascunho 200` e a única mensagem é `<strong>Ingresso inválido para este evento</strong>` (rascunho não tem
    ingressos); a resposta é a própria página de gestão: traz `Secao F05`, `Status: Rascunho`, o formulário de check-in
    e `Salvar alterações` (edição da F02); o código digitado não volta no formulário (`0`)
  - `publish 303`; `gestao-publicado 200` com `Status: Publicado`, `<section id="secao-checkin">`, o `action` e
    `name="code"`; nenhum resultado no `GET` (`0`)

### Mensagens de R10

#### `UI-R10-01` — inexistente e de outro evento são inválidos; pendente e recusado não confirmados; confirmado libera uma vez
- given: ambiente no ar (worker incluído); sessões de A e do participante; nenhum evento `Checkin F05` nem `Outro F05`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'checkin %{http_code}\n' --data-urlencode "name=Checkin F05" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'outro %{http_code}\n' --data-urlencode "name=Outro F05" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Checkin F05', 'Outro F05') ORDER BY name"
  ```
- when (bloco 2, com o id de `Checkin F05` no lugar de `<ID1>` e o de `Outro F05` no lugar de `<ID2>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'publish1 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID1>/publish
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'publish2 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID2>/publish
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-outro-0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID2>/purchase
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID1>/purchase
  sleep 6
  docker compose -p catraca stop worker
  docker compose -p catraca ps --status running --services | sort
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-0001 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID1>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, t.card_last4, t.status, t.code FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.name IN ('Checkin F05', 'Outro F05') ORDER BY e.name, t.card_last4"
  ```
- when (bloco 3, worker ainda parado; `<C1>` = código de `Checkin F05|0001`, `<C2>` = de `Checkin F05|0002`, `<C3>` =
  de `Outro F05|0001`):
  ```sh
  curl -s -b /tmp/f05-a.jar -w 'vazio %{http_code}\n' --data-urlencode "code=" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'inexistente %{http_code}\n' --data-urlencode "code=ZZZZZZZZ" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'outro-evento %{http_code}\n' --data-urlencode "code=<C3>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'pendente %{http_code}\n' --data-urlencode "code=<C1>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'recusado %{http_code}\n' --data-urlencode "code=<C2>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, t.card_last4, t.status, t.checked_in_at IS NOT NULL FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.name IN ('Checkin F05', 'Outro F05') ORDER BY e.name, t.card_last4"
  docker compose -p catraca start worker
  sleep 6
  docker compose -p catraca ps --status running --services | sort
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'agora ' || status FROM tickets WHERE code = '<C1>'"
  curl -s -b /tmp/f05-a.jar -w 'confirmado %{http_code}\n' --data-urlencode "code=<C1>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'primeiro ' || to_char(checked_in_at, 'HH24:MI:SS.US') FROM tickets WHERE code = '<C1>'"
  curl -s -b /tmp/f05-a.jar -w 'repetido %{http_code}\n' --data-urlencode "code=<C1>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'depois ' || to_char(checked_in_at, 'HH24:MI:SS.US') FROM tickets WHERE code = '<C1>'"
  curl -s -b /tmp/f05-a.jar -w 'outro-no-proprio %{http_code}\n' --data-urlencode "code=<C3>" http://localhost:8080/organizer/events/<ID2>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, t.card_last4, t.status, t.checked_in_at IS NOT NULL FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.name IN ('Checkin F05', 'Outro F05') ORDER BY e.name, t.card_last4"
  ```
- then:
  - bloco 2: `publish1 303`, `publish2 303`, `compra-outro-0001 303`, `compra-0002 303`; com o worker parado, o `ps`
    lista só `app` e `db`; `compra-0001 303`; o banco devolve, nesta ordem, `Checkin F05|0001|pending|<C1>`,
    `Checkin F05|0002|declined|<C2>`, `Outro F05|0001|confirmed|<C3>`
  - bloco 3, cada tentativa com exatamente estas duas linhas, nesta ordem:
    - `vazio`: `<strong>Ingresso inválido para este evento</strong>` e `vazio 200`
    - `inexistente`: `<strong>Ingresso inválido para este evento</strong>` e `inexistente 200`
    - `outro-evento` (ingresso confirmado, mas de outro evento): `<strong>Ingresso inválido para este evento</strong>`
      e `outro-evento 200`
    - `pendente`: `<strong>Ingresso não confirmado</strong>` e `pendente 200`
    - `recusado`: `<strong>Ingresso não confirmado</strong>` e `recusado 200`
  - nada foi marcado: `Checkin F05|0001|pending|f`, `Checkin F05|0002|declined|f`, `Outro F05|0001|confirmed|f`
  - depois de religar o worker e do `sleep 6`: o `ps` lista `app`, `db`, `worker`; `agora confirmed`
  - `confirmado`: `<strong>Entrada liberada</strong>` e `confirmado 200`; `primeiro <T>` com um horário `<T>`
  - `repetido`: `<strong>Ingresso já utilizado</strong>` e `repetido 200`; `depois <T>` com o mesmo `<T>` (o segundo
    check-in não regravou nada)
  - `outro-no-proprio` (o código que era inválido no evento vizinho, agora no próprio evento):
    `<strong>Entrada liberada</strong>` e `outro-no-proprio 200`
  - o banco devolve, nesta ordem, `Checkin F05|0001|confirmed|t`, `Checkin F05|0002|declined|f`,
    `Outro F05|0001|confirmed|t` (check-in não muda o status; só o confirmado do próprio evento foi marcado)
  - o item termina com o worker rodando

#### `UI-R10-02` — em evento cancelado: código de outro evento é inválido; qualquer código do evento dá «Evento cancelado»
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Cancelado F05` nem `Vizinho F05`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'cancelado %{http_code}\n' --data-urlencode "name=Cancelado F05" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'vizinho %{http_code}\n' --data-urlencode "name=Vizinho F05" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Cancelado F05', 'Vizinho F05') ORDER BY name"
  ```
- when (bloco 2, com o id de `Cancelado F05` no lugar de `<ID1>` e o de `Vizinho F05` no lugar de `<ID2>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'publish1 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID1>/publish
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'publish2 %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID2>/publish
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-0001-a %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID1>/purchase
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-0001-b %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID1>/purchase
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-0002 %{http_code}\n' --data-urlencode "cardNumber=4000000000000002" http://localhost:8080/events/<ID1>/purchase
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-vizinho %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID2>/purchase
  sleep 6
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-0004 %{http_code}\n' --data-urlencode "cardNumber=4000000000000004" http://localhost:8080/events/<ID1>/purchase
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT e.name, t.card_last4, t.status, t.code FROM tickets t JOIN events e ON e.id = t.event_id WHERE e.name IN ('Cancelado F05', 'Vizinho F05') ORDER BY e.name, t.card_last4, t.created_at"
  ```
- when (bloco 3; `<K1>` e `<K2>` = os códigos das duas linhas `Cancelado F05|0001`, nessa ordem; `<K3>` = de
  `Cancelado F05|0002`; `<K4>` = de `Cancelado F05|0004`; `<V1>` = de `Vizinho F05|0001`):
  ```sh
  curl -s -b /tmp/f05-a.jar -w 'antes-k1 %{http_code}\n' --data-urlencode "code=<K1>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = '<ID1>' AND status = 'published'"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END, updated_at = now() WHERE event_id = '<ID1>' AND status IN ('pending', 'confirmed')"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, checked_in_at IS NOT NULL FROM tickets WHERE event_id = '<ID1>' ORDER BY card_last4, created_at"
  curl -s -o /tmp/f05-c1.html -b /tmp/f05-a.jar -w 'gestao-cancelado %{http_code}\n' http://localhost:8080/organizer/events/<ID1>
  grep -oF -e 'Status: Cancelado' -e '<section id="secao-checkin">' -e 'action="/organizer/events/<ID1>/checkin"' -e 'name="code"' /tmp/f05-c1.html | sort -u
  grep -c 'Salvar alterações' /tmp/f05-c1.html
  curl -s -b /tmp/f05-a.jar -w 'vizinho-no-cancelado %{http_code}\n' --data-urlencode "code=<V1>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'inexistente %{http_code}\n' --data-urlencode "code=ZZZZZZZZ" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'estornado-com-checkin %{http_code}\n' --data-urlencode "code=<K1>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'estornado %{http_code}\n' --data-urlencode "code=<K2>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'recusado %{http_code}\n' --data-urlencode "code=<K3>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -b /tmp/f05-a.jar -w 'era-pendente %{http_code}\n' --data-urlencode "code=<K4>" http://localhost:8080/organizer/events/<ID1>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT card_last4, status, checked_in_at IS NOT NULL FROM tickets WHERE event_id = '<ID1>' ORDER BY card_last4, created_at"
  curl -s -b /tmp/f05-a.jar -w 'vizinho-no-proprio %{http_code}\n' --data-urlencode "code=<V1>" http://localhost:8080/organizer/events/<ID2>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  ```
- then:
  - bloco 2: `publish1 303`, `publish2 303`, `compra-0001-a 303`, `compra-0001-b 303`, `compra-0002 303`,
    `compra-vizinho 303`, `compra-0004 303`; o banco devolve, nesta ordem, `Cancelado F05|0001|confirmed|<K1>`,
    `Cancelado F05|0001|confirmed|<K2>`, `Cancelado F05|0002|declined|<K3>`, `Cancelado F05|0004|pending|<K4>`,
    `Vizinho F05|0001|confirmed|<V1>`
  - `antes-k1`: `<strong>Entrada liberada</strong>` e `antes-k1 200` (check-in feito antes do cancelamento)
  - as duas escritas imprimem `UPDATE 1` e `UPDATE 3` (`K1`, `K2` e `K4`); se mais de 30 s se passaram desde a
    `compra-0004`, o gateway já recusou o `K4` e a segunda imprime `UPDATE 2` — o resto do item vale igual
  - o banco devolve, nesta ordem, `0001|refunded|t`, `0001|refunded|f`, `0002|declined|f` e `0004|cancelled|f` (ou
    `0004|declined|f` no caso acima)
  - `gestao-cancelado 200` com `Status: Cancelado`, `<section id="secao-checkin">`, o `action` e `name="code"` (o
    campo continua disponível, então vale a lista de R10); sem formulário de edição (`0`)
  - cada tentativa com exatamente estas duas linhas, nesta ordem:
    - `vizinho-no-cancelado` (código confirmado de outro evento): `<strong>Ingresso inválido para este evento</strong>`
      e `vizinho-no-cancelado 200` — a situação 1 vem antes da 2
    - `inexistente`: `<strong>Ingresso inválido para este evento</strong>` e `inexistente 200`
    - `estornado-com-checkin`: `<strong>Evento cancelado</strong>` e `estornado-com-checkin 200` — não «Ingresso já
      utilizado» nem «Ingresso não confirmado»
    - `estornado`: `<strong>Evento cancelado</strong>` e `estornado 200` — nunca «Entrada liberada»
    - `recusado`: `<strong>Evento cancelado</strong>` e `recusado 200` — a situação 2 vem antes da 3
    - `era-pendente`: `<strong>Evento cancelado</strong>` e `era-pendente 200`
  - o banco devolve as mesmas quatro linhas de antes (nenhum check-in gravado em evento cancelado)
  - `vizinho-no-proprio`: `<strong>Entrada liberada</strong>` e `vizinho-no-proprio 200` (o evento vizinho não foi
    afetado)

### Concorrência

#### `UI-CONC-01` — check-ins simultâneos do mesmo código liberam uma entrada só, em duas rodadas
- given: ambiente no ar; sessões de A e do participante; nenhum evento `Simultaneo F05`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Simultaneo F05" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Simultaneo F05'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-1 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra-2 %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<ID>/purchase
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, code FROM tickets WHERE event_id = '<ID>' ORDER BY created_at"
  ```
- when (bloco 3, com o primeiro código impresso no lugar de `<C1>` e o segundo no lugar de `<C2>`):
  ```sh
  curl -s --parallel --parallel-max 10 -b /tmp/f05-a.jar --data-urlencode "code=<C1>" -o "/tmp/f05-par1-#1.html" -w '%{http_code}\n' "http://localhost:8080/organizer/events/<ID>/checkin?n=[1-10]" | sort | uniq -c
  cat /tmp/f05-par1-[0-9]*.html | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>' | sort | uniq -c
  curl -s --parallel --parallel-max 10 -b /tmp/f05-a.jar --data-urlencode "code=<C2>" -o "/tmp/f05-par2-#1.html" -w '%{http_code}\n' "http://localhost:8080/organizer/events/<ID>/checkin?n=[1-10]" | sort | uniq -c
  cat /tmp/f05-par2-[0-9]*.html | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>' | sort | uniq -c
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, checked_in_at IS NOT NULL FROM tickets WHERE event_id = '<ID>' ORDER BY created_at"
  ```
- then:
  - bloco 2: `publish 303`, `compra-1 303`, `compra-2 303`; o banco devolve `confirmed|<C1>` e `confirmed|<C2>`
  - cada rodada imprime uma linha de status, `10 200` (com os espaços à esquerda do `uniq -c`)
  - cada rodada imprime exatamente duas linhas de mensagem: `1 <strong>Entrada liberada</strong>` e
    `9 <strong>Ingresso já utilizado</strong>` — dez check-ins simultâneos do mesmo código, uma entrada só
  - o banco devolve `confirmed|t` e `confirmed|t`
  - a versão com o cancelamento disparado no meio dos check-ins simultâneos (cada resposta é «Entrada liberada» ou
    «Evento cancelado», nunca «Ingresso não confirmado», no máximo uma liberada) roda nos testes dos gates
    (`tests/f05-checkin.test.ts`, coberta pelo gate **gates**)

### Acesso (R13)

#### `UI-ACCESS-01` — só o dono faz check-in; B, visitante e participante não marcam nada
- given: ambiente no ar; sessões de A, B e do participante; nenhum evento `Acesso F05` nem `Evento B F05`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'evento-a %{http_code}\n' --data-urlencode "name=Acesso F05" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f05-b.jar -w 'evento-b %{http_code}\n' --data-urlencode "name=Evento B F05" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Acesso F05', 'Evento B F05') ORDER BY name"
  ```
- when (bloco 2, com o id de `Acesso F05` no lugar de `<IDA>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f05-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDA>/publish
  curl -s -o /dev/null -b /tmp/f05-p.jar -w 'compra %{http_code}\n' --data-urlencode "cardNumber=4000000000000001" http://localhost:8080/events/<IDA>/purchase
  sleep 6
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, code FROM tickets WHERE event_id = '<IDA>'"
  ```
- when (bloco 3, com `<IDA>`, o id de `Evento B F05` no lugar de `<IDB>` e o código impresso no lugar de `<CODE>`):
  ```sh
  curl -s -o /tmp/f05-b-get.html -b /tmp/f05-b.jar -w 'b-gestao %{http_code}\n' http://localhost:8080/organizer/events/<IDA>
  curl -s -o /tmp/f05-b-post.html -b /tmp/f05-b.jar -w 'b-checkin %{http_code}\n' --data-urlencode "code=<CODE>" http://localhost:8080/organizer/events/<IDA>/checkin
  curl -s -o /tmp/f05-b-vazio.html -b /tmp/f05-b.jar -w 'b-checkin-sem-corpo %{http_code}\n' -X POST http://localhost:8080/organizer/events/<IDA>/checkin
  curl -s -o /tmp/f05-b-none.html -b /tmp/f05-b.jar -w 'b-inexistente %{http_code}\n' --data-urlencode "code=<CODE>" http://localhost:8080/organizer/events/evt_000000000000/checkin
  grep -o 'Página não encontrada' /tmp/f05-b-get.html /tmp/f05-b-post.html /tmp/f05-b-vazio.html /tmp/f05-b-none.html | sort -u
  grep -cF -e 'Acesso F05' -e '<CODE>' -e '<IDA>' -e 'name="code"' -e 'checkin-resultado' /tmp/f05-b-post.html /tmp/f05-b-vazio.html /tmp/f05-b-none.html
  cat /tmp/f05-b-get.html /tmp/f05-b-post.html | sort | uniq -u | wc -l
  cat /tmp/f05-b-post.html /tmp/f05-b-vazio.html | sort | uniq -u | wc -l
  cat /tmp/f05-b-post.html /tmp/f05-b-none.html | sort | uniq -u | wc -l
  curl -s -b /tmp/f05-b.jar -w 'b-no-proprio %{http_code}\n' --data-urlencode "code=<CODE>" http://localhost:8080/organizer/events/<IDB>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  curl -s -o /dev/null -w 'visitante %{http_code} %{redirect_url}\n' --data-urlencode "code=<CODE>" http://localhost:8080/organizer/events/<IDA>/checkin
  curl -s -b /tmp/f05-p.jar -w '\nparticipante %{http_code}\n' --data-urlencode "code=<CODE>" http://localhost:8080/organizer/events/<IDA>/checkin | grep -oE 'Acesso restrito a organizadores|^participante [0-9]{3}$' | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'antes ' || status, checked_in_at IS NULL FROM tickets WHERE event_id = '<IDA>'"
  curl -s -b /tmp/f05-a.jar -w 'dono %{http_code}\n' --data-urlencode "code=<CODE>" http://localhost:8080/organizer/events/<IDA>/checkin | grep -oE '<strong>(Ingresso inválido para este evento|Evento cancelado|Ingresso não confirmado|Ingresso já utilizado|Entrada liberada)</strong>|^[a-z0-9-]+ [0-9]{3}$'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'depois ' || status, checked_in_at IS NULL FROM tickets WHERE event_id = '<IDA>'"
  ```
- then:
  - bloco 1: `evento-a 303`, `evento-b 303`; bloco 2: `publish 303`, `compra 303` e o banco devolve `confirmed|<CODE>`
  - `b-gestao 404`, `b-checkin 404`, `b-checkin-sem-corpo 404` (o dono é conferido antes do corpo), `b-inexistente 404`;
    os quatro arquivos trazem `Página não encontrada` (quatro linhas, uma por arquivo)
  - o `grep -cF` imprime `:0` nos três arquivos de check-in (nem nome do evento, nem código, nem id, nem formulário,
    nem resultado)
  - as três comparações imprimem `0`: o 404 do check-in de B é igual ao 404 da página de gestão (F02), ao do POST sem
    corpo e ao de um id inexistente — não revela que o evento existe
  - `b-no-proprio`: `<strong>Ingresso inválido para este evento</strong>` e `b-no-proprio 200` (o código de A não vale
    no evento de B)
  - `visitante 302 http://localhost:8080/login`
  - o participante recebe exatamente `Acesso restrito a organizadores` e `participante 403`
  - `antes confirmed|t`: ninguém além do dono marcou o ingresso
  - `dono`: `<strong>Entrada liberada</strong>` e `dono 200`; `depois confirmed|f`
