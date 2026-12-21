# Contract: F02 Eventos e gestão

Fonte: [PRD §6 e §9 F02](../../PRD.md), [spec.md](spec.md). Os comandos rodam no host, a partir da raiz do
repositório, contra o produto em `http://localhost:8080` (projeto Compose `catraca`), subido com banco limpo. Cada
bloco `sh` traz um comando por linha, sem variáveis de shell; os valores são fixos (nomes de evento terminados em
`F02`, que não colidem porque o banco começa limpo). Arquivos temporários ficam em `/tmp/f02-*`. Para repetir um item
que cria eventos, recomece com banco limpo (`./scripts/down.sh --clean` e `./scripts/up.sh`) e refaça as sessões.
As datas usadas são fixas: `2030-03-10T21:00` (futuro) e `2020-01-01T10:00` (passado), em horário de Brasília. Nenhum
item depende de relógio, gateway ou worker. Onde a saída é uma lista de linhas, a ordem entre elas não importa.

**Ids gerados.** O id de um evento (`evt_` + 12 hex) só existe depois da criação. Quando um item precisa dele, o
primeiro bloco termina com uma consulta SQL que imprime o id; copie esse valor literal no lugar de `<ID>` (ou `<ID1>`,
`<ID2>`, `<IDA>`, `<IDB>`) nos comandos do bloco seguinte antes de rodá-los. Nas expectativas, `<ID>` é esse mesmo
valor.

## Prerequisites
- **Ambiente no ar** — `./scripts/up.sh` no commit avaliado, com banco limpo; `curl -s http://localhost:8080/health`
  responde `{"ok":true}`.
  Used by: todos os itens.
- **Seed carregada** (estado persistente criado pela subida) — contas da F01, documentadas na seção «Credenciais» do
  `README.md`: Organizador A `org.a@example.com` / `catraca-org-a`, Organizador B `org.b@example.com` /
  `catraca-org-b`, Participante Demo `participante@example.com` / `catraca-participante`.
  Used by: todos os itens.
- **Sessões** — rodar uma vez antes dos itens (os arquivos de cookie valem 7 dias):
  ```sh
  curl -s -o /dev/null -c /tmp/f02-a.jar -w 'A %{http_code}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f02-b.jar -w 'B %{http_code}\n' --data-urlencode "email=org.b@example.com" --data-urlencode "password=catraca-org-b" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f02-p.jar -w 'P %{http_code}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
  ```
  As três linhas são `A 303`, `B 303`, `P 303`. Used by: todos os itens (`/tmp/f02-a.jar` = A, `/tmp/f02-b.jar` = B,
  `/tmp/f02-p.jar` = participante).
- **Consulta ao banco** — `docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "<sql>"`.
  Used by: `UI-CREATE-02`, `UI-CREATE-03`, `UI-VALID-01`, `UI-VALID-02`, `UI-MANAGE-01`, `UI-EDIT-01`,
  `UI-PUBLISH-01`, `UI-PUBLISH-02`, `UI-OWNER-01`, `UI-OWNER-02`, `UI-OWNER-03`, `UI-ACCESS-01`.
- **Configuração** — nenhuma além do padrão do `compose.yaml`.

## Quality gates
- **gates** — `./scripts/gates.sh` — sai 0 e imprime `GATES: OK`

## Coverage Manifest
| Critério | Itens |
|---|---|
| **F02-AC-01** Criar evento com dados válidos gera um rascunho do organizador logado (R01, R02) | `UI-CREATE-01`, `UI-CREATE-02`, `UI-CREATE-03` |
| **F02-AC-02** Início no passado, lotação < 1 ou não inteira, preço ≤ 0 ou campo faltando são rejeitados ao criar e ao editar (R01) | `UI-VALID-01`, `UI-VALID-02` |
| **F02-AC-03** Rascunho fica fora da vitrine; publicado aparece (R02) | `UI-PUBLISH-01`, `UI-PUBLISH-02` |
| **F02-AC-04** Cada evento tem página de gestão em `/organizer/events/:id` com edição e publicação (R04) | `UI-MANAGE-01`, `UI-EDIT-01`, `UI-PUBLISH-01` |
| **F02-AC-05** B não vê eventos de A na lista e o endereço direto da gestão de A responde 404 sem dado do evento (R13) | `UI-OWNER-01`, `UI-OWNER-02`, `UI-OWNER-03` |
| **X-F02-F01-01** Organizador da seed entra e cria evento; participante e visitante não chegam à criação (F01 → F02, R13) | `UI-ACCESS-01`, `UI-CREATE-02` |

## UI (HTML do servidor)

### Criação

#### `UI-CREATE-01` — formulário de criação e link em «Meus eventos»
- given: ambiente no ar; sessão de A
- when:
  ```sh
  curl -s -b /tmp/f02-a.jar -w '\n%{http_code}\n' http://localhost:8080/organizer/events/new | grep -oE 'action="/organizer/events"|name="(name|startsAt|venue|capacity|price)"|type="datetime-local"|^200$' | sort -u
  curl -s -b /tmp/f02-a.jar -w '\n%{http_code}\n' http://localhost:8080/organizer/events | grep -oE 'Meus eventos|href="/organizer/events/new"|^200$' | sort -u
  ```
- then:
  - o primeiro comando imprime exatamente oito linhas: `200`, `action="/organizer/events"`, `name="capacity"`,
    `name="name"`, `name="price"`, `name="startsAt"`, `name="venue"`, `type="datetime-local"`
  - o segundo imprime exatamente `200`, `Meus eventos`, `href="/organizer/events/new"`

#### `UI-CREATE-02` — criação válida gera rascunho do organizador logado (`status` e `organizer_id` do corpo ignorados)
- given: ambiente no ar; sessão de A; nenhum evento `Jazz F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Jazz F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=150,00" --data-urlencode "status=published" --data-urlencode "organizer_id=00000000-0000-0000-0000-000000000000" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT u.email, e.name, e.status, e.venue, e.capacity, e.price_cents, to_char(e.starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI'), e.published_at IS NULL, e.id ~ ('^evt_[0-9a-f]{12}' || chr(36)) FROM events e JOIN users u ON u.id = e.organizer_id WHERE e.name = 'Jazz F02'"
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Jazz F02'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -b /tmp/f02-a.jar http://localhost:8080/organizer/events | grep -F 'href="/organizer/events/<ID>"' | grep -oF -e 'Jazz F02' -e 'Rascunho' -e '10/03/2030 21:00' | sort -u
  ```
- then:
  - primeira linha: `303 http://localhost:8080/organizer/events/<ID>`, com `<ID>` no formato `evt_` + 12 hex
  - o banco devolve `org.a@example.com|Jazz F02|draft|Porão F02|50|15000|2030-03-10 21:00|t|t`
  - a linha do evento em «Meus eventos» traz exatamente `10/03/2030 21:00`, `Jazz F02` e `Rascunho`

#### `UI-CREATE-03` — preço em reais vira centavos inteiros
- given: ambiente no ar; sessão de A; nenhum evento `Preco F02 *`
- when:
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '150 %{http_code}\n' --data-urlencode "name=Preco F02 150" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=150" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '89,9 %{http_code}\n' --data-urlencode "name=Preco F02 89,9" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=89,9" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '1.234,56 %{http_code}\n' --data-urlencode "name=Preco F02 1.234,56" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=1.234,56" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '75.5 %{http_code}\n' --data-urlencode "name=Preco F02 75.5" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=75.5" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || price_cents FROM events WHERE name LIKE 'Preco F02 %' ORDER BY price_cents"
  ```
- then:
  - quatro linhas `150 303`, `89,9 303`, `1.234,56 303`, `75.5 303`
  - o banco devolve, nesta ordem: `Preco F02 75.5=7550`, `Preco F02 89,9=8990`, `Preco F02 150=15000`,
    `Preco F02 1.234,56=123456`

### Validação

As seis mensagens de validação, exatamente como na spec: `Informe o nome do evento`, `Informe a data e hora de
início`, `A data de início precisa estar no futuro`, `Informe o local`,
`A lotação precisa ser um número inteiro maior ou igual a 1`, `Informe um preço maior que zero, em reais (ex.: 150,00)`.

#### `UI-VALID-01` — dados inválidos ou faltando são rejeitados ao criar
- given: ambiente no ar; sessão de A
- when:
  ```sh
  curl -s -o /tmp/f02-v1a.html -b /tmp/f02-a.jar -w 'a %{http_code}\n' --data-urlencode "name=" --data-urlencode "startsAt=" --data-urlencode "venue=" --data-urlencode "capacity=" --data-urlencode "price=" http://localhost:8080/organizer/events
  grep -oF -e 'Informe o nome do evento' -e 'Informe a data e hora de início' -e 'A data de início precisa estar no futuro' -e 'Informe o local' -e 'A lotação precisa ser um número inteiro maior ou igual a 1' -e 'Informe um preço maior que zero, em reais (ex.: 150,00)' /tmp/f02-v1a.html | sort -u
  curl -s -o /tmp/f02-v1b.html -b /tmp/f02-a.jar -w 'b %{http_code}\n' --data-urlencode "name=Invalido F02 b" --data-urlencode "startsAt=2020-01-01T10:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=0" --data-urlencode "price=0,00" http://localhost:8080/organizer/events
  grep -oF -e 'Informe o nome do evento' -e 'Informe a data e hora de início' -e 'A data de início precisa estar no futuro' -e 'Informe o local' -e 'A lotação precisa ser um número inteiro maior ou igual a 1' -e 'Informe um preço maior que zero, em reais (ex.: 150,00)' -e 'value="Invalido F02 b"' /tmp/f02-v1b.html | sort -u
  curl -s -o /tmp/f02-v1c.html -b /tmp/f02-a.jar -w 'c %{http_code}\n' --data-urlencode "name=Invalido F02 c" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=2.5" --data-urlencode "price=-10" http://localhost:8080/organizer/events
  grep -oF -e 'Informe o nome do evento' -e 'Informe a data e hora de início' -e 'A data de início precisa estar no futuro' -e 'Informe o local' -e 'A lotação precisa ser um número inteiro maior ou igual a 1' -e 'Informe um preço maior que zero, em reais (ex.: 150,00)' /tmp/f02-v1c.html | sort -u
  curl -s -o /tmp/f02-v1d.html -b /tmp/f02-a.jar -w 'd %{http_code}\n' --data-urlencode "name=Invalido F02 d" --data-urlencode "startsAt=amanhã" --data-urlencode "venue=Bar" --data-urlencode "capacity=abc" --data-urlencode "price=abc" http://localhost:8080/organizer/events
  grep -oF -e 'Informe o nome do evento' -e 'Informe a data e hora de início' -e 'A data de início precisa estar no futuro' -e 'Informe o local' -e 'A lotação precisa ser um número inteiro maior ou igual a 1' -e 'Informe um preço maior que zero, em reais (ex.: 150,00)' /tmp/f02-v1d.html | sort -u
  curl -s -o /tmp/f02-v1e.html -b /tmp/f02-a.jar -w 'e %{http_code}\n' --data-urlencode "name=Invalido F02 e" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  grep -oF -e 'Informe o nome do evento' -e 'Informe a data e hora de início' -e 'A data de início precisa estar no futuro' -e 'Informe o local' -e 'A lotação precisa ser um número inteiro maior ou igual a 1' -e 'Informe um preço maior que zero, em reais (ex.: 150,00)' /tmp/f02-v1e.html | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM events WHERE name LIKE 'Invalido F02%'"
  ```
- then:
  - `a 422`, seguido exatamente das cinco linhas `Informe o nome do evento`, `Informe a data e hora de início`,
    `Informe o local`, `A lotação precisa ser um número inteiro maior ou igual a 1`,
    `Informe um preço maior que zero, em reais (ex.: 150,00)` (sem `A data de início precisa estar no futuro`)
  - `b 422` (passado, lotação 0, preço 0,00), seguido exatamente de `A data de início precisa estar no futuro`,
    `A lotação precisa ser um número inteiro maior ou igual a 1`,
    `Informe um preço maior que zero, em reais (ex.: 150,00)` e `value="Invalido F02 b"`
  - `c 422` (lotação 2.5, preço -10), seguido exatamente das mensagens de lotação e de preço
  - `d 422` (data fora do formato, lotação e preço não numéricos), seguido exatamente de
    `Informe a data e hora de início` e das mensagens de lotação e de preço
  - `e 422` (campo `venue` ausente do corpo), seguido exatamente de `Informe o local`
  - o banco devolve `0`

#### `UI-VALID-02` — dados inválidos ou faltando são rejeitados ao editar (evento publicado)
- given: ambiente no ar; sessão de A; nenhum evento `Valida F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Valida F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Valida F02'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f02-v2a.html -b /tmp/f02-a.jar -w 'a %{http_code}\n' --data-urlencode "name=Valida F02" --data-urlencode "startsAt=2020-01-01T10:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /tmp/f02-v2b.html -b /tmp/f02-a.jar -w 'b %{http_code}\n' --data-urlencode "name=Valida F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=0" --data-urlencode "price=150,00" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /tmp/f02-v2c.html -b /tmp/f02-a.jar -w 'c %{http_code}\n' --data-urlencode "name=Valida F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=0,00" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /tmp/f02-v2d.html -b /tmp/f02-a.jar -w 'd %{http_code}\n' --data-urlencode "name=" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /tmp/f02-v2e.html -b /tmp/f02-a.jar -w 'e %{http_code}\n' --data-urlencode "name=Valida F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=1.5" --data-urlencode "price=abc" http://localhost:8080/organizer/events/<ID>/edit
  grep -oF 'A data de início precisa estar no futuro' /tmp/f02-v2a.html | sort -u
  grep -oF 'A lotação precisa ser um número inteiro maior ou igual a 1' /tmp/f02-v2b.html | sort -u
  grep -oF 'Informe um preço maior que zero, em reais (ex.: 150,00)' /tmp/f02-v2c.html | sort -u
  grep -oF 'Informe o nome do evento' /tmp/f02-v2d.html | sort -u
  grep -oF -e 'A lotação precisa ser um número inteiro maior ou igual a 1' -e 'Informe um preço maior que zero, em reais (ex.: 150,00)' /tmp/f02-v2e.html | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name, status, venue, capacity, price_cents, to_char(starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') FROM events WHERE name = 'Valida F02'"
  ```
- then:
  - criação `303 http://localhost:8080/organizer/events/<ID>`; `publish 303`
  - `a 422`, `b 422`, `c 422`, `d 422`, `e 422`
  - os `grep` imprimem, na ordem: `A data de início precisa estar no futuro`;
    `A lotação precisa ser um número inteiro maior ou igual a 1`; `Informe um preço maior que zero, em reais (ex.: 150,00)`;
    `Informe o nome do evento`; e as duas linhas de lotação e preço
  - o banco devolve `Valida F02|published|Porão F02|50|15000|2030-03-10 21:00` (nenhuma edição inválida gravou nada)

### Página de gestão e edição

#### `UI-MANAGE-01` — página de gestão com endereço próprio, dados, edição e publicação
- given: ambiente no ar; sessão de A; nenhum evento `Gestao F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Gestao F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Gestao F02'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /tmp/f02-m01.html -b /tmp/f02-a.jar -w '%{http_code}\n' http://localhost:8080/organizer/events/<ID>
  grep -oF -e 'Gestao F02' -e 'Status: Rascunho' -e 'Início: 10/03/2030 21:00' -e 'Local: Porão F02' -e 'Lotação: 50' -e 'Preço: R$ 150,00' -e 'action="/organizer/events/<ID>/edit"' -e 'action="/organizer/events/<ID>/publish"' -e 'Publicar' -e 'value="2030-03-10T21:00"' -e 'value="150,00"' -e 'value="50"' /tmp/f02-m01.html | sort -u
  ```
- then:
  - criação `303 http://localhost:8080/organizer/events/<ID>` (o endereço da página de gestão é
    `/organizer/events/<ID>`)
  - a página de gestão responde `200`
  - o `grep` imprime exatamente doze linhas: `Gestao F02`, `Status: Rascunho`, `Início: 10/03/2030 21:00`,
    `Local: Porão F02`, `Lotação: 50`, `Preço: R$ 150,00`, `action="/organizer/events/<ID>/edit"`,
    `action="/organizer/events/<ID>/publish"`, `Publicar`, e o formulário de edição preenchido com
    `value="2030-03-10T21:00"`, `value="150,00"` e `value="50"`

#### `UI-EDIT-01` — edição válida grava e a página mostra os novos dados
- given: ambiente no ar; sessão de A; nenhum evento `Original F02` nem `Editado F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Original F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Original F02'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w 'edit %{http_code} %{redirect_url}\n' --data-urlencode "name=Editado F02" --data-urlencode "startsAt=2031-05-20T19:30" --data-urlencode "venue=Teatro F02" --data-urlencode "capacity=80" --data-urlencode "price=175,50" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -b /tmp/f02-a.jar http://localhost:8080/organizer/events/<ID> | grep -oF -e 'Editado F02' -e 'Original F02' -e 'Status: Rascunho' -e 'Início: 20/05/2031 19:30' -e 'Local: Teatro F02' -e 'Lotação: 80' -e 'Preço: R$ 175,50' | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name, status, venue, capacity, price_cents, to_char(starts_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') FROM events WHERE id = '<ID>'"
  ```
- then:
  - `edit 303 http://localhost:8080/organizer/events/<ID>`
  - a página traz exatamente `Editado F02`, `Início: 20/05/2031 19:30`, `Local: Teatro F02`, `Lotação: 80`,
    `Preço: R$ 175,50`, `Status: Rascunho` (e **não** traz `Original F02`)
  - o banco devolve `Editado F02|draft|Teatro F02|80|17550|2031-05-20 19:30`

### Publicação e vitrine

#### `UI-PUBLISH-01` — rascunho fora da vitrine; publicar põe o evento na vitrine
- given: ambiente no ar; sessão de A; nenhum evento `Vitrine F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Vitrine F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Vitrine F02'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /tmp/f02-p1a.html -w 'vitrine %{http_code}\n' http://localhost:8080/
  grep -c 'href="/events/<ID>"' /tmp/f02-p1a.html
  curl -s -o /dev/null -b /tmp/f02-a.jar -w 'publish %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  curl -s -o /tmp/f02-p1b.html -b /tmp/f02-a.jar http://localhost:8080/organizer/events/<ID>
  grep -oF -e 'Status: Publicado' -e 'Status: Rascunho' /tmp/f02-p1b.html | sort -u
  grep -c 'action="/organizer/events/<ID>/publish"' /tmp/f02-p1b.html
  grep -c 'action="/organizer/events/<ID>/edit"' /tmp/f02-p1b.html
  curl -s http://localhost:8080/ | grep -F 'href="/events/<ID>"' | grep -oF -e 'Vitrine F02' -e '10/03/2030 21:00' -e 'Porão F02' -e 'R$ 150,00' -e 'Vagas disponíveis: 50' | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, published_at IS NOT NULL FROM events WHERE id = '<ID>'"
  ```
- then:
  - criação `303 http://localhost:8080/organizer/events/<ID>`; a vitrine (visitante, sem cookie) responde
    `vitrine 200` e o primeiro `grep -c` imprime `0` (rascunho fora)
  - `publish 303 http://localhost:8080/organizer/events/<ID>`
  - a página de gestão traz só `Status: Publicado`; o botão Publicar sumiu (`0`) e a edição continua (`1`)
  - a linha do evento na vitrine (visitante) traz exatamente `10/03/2030 21:00`, `Porão F02`, `R$ 150,00`,
    `Vagas disponíveis: 50`, `Vitrine F02`
  - o banco devolve `published|t`

#### `UI-PUBLISH-02` — rascunho continua fora; edição de publicado reflete na vitrine; republicar não muda nada
- given: ambiente no ar; sessão de A; nenhum evento `Rascunho F02` nem `Republica F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w 'rascunho %{http_code}\n' --data-urlencode "name=Rascunho F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Republica F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('Rascunho F02', 'Republica F02') ORDER BY name"
  ```
- when (bloco 2, com o id de `Rascunho F02` no lugar de `<ID1>` e o de `Republica F02` no lugar de `<ID2>`):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID2>/publish
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT 'antes ' || to_char(published_at, 'YYYY-MM-DD HH24:MI:SS.US') FROM events WHERE id = '<ID2>'"
  curl -s -o /dev/null -b /tmp/f02-a.jar -w 'edit %{http_code}\n' --data-urlencode "name=Republica F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Porão F02" --data-urlencode "capacity=60" --data-urlencode "price=99,90" http://localhost:8080/organizer/events/<ID2>/edit
  curl -s -o /dev/null -b /tmp/f02-a.jar -w 'republish %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/organizer/events/<ID2>/publish
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT status, capacity, price_cents, 'depois ' || to_char(published_at, 'YYYY-MM-DD HH24:MI:SS.US') FROM events WHERE id = '<ID2>'"
  curl -s -o /tmp/f02-p2.html http://localhost:8080/
  grep -c 'href="/events/<ID1>"' /tmp/f02-p2.html
  grep -F 'href="/events/<ID2>"' /tmp/f02-p2.html | grep -oF -e 'R$ 99,90' -e 'R$ 150,00' -e 'Vagas disponíveis: 60' | sort -u
  curl -s -b /tmp/f02-a.jar http://localhost:8080/organizer/events/<ID2> | grep -oF -e 'Status: Publicado' -e 'Preço: R$ 99,90' -e 'Lotação: 60' | sort -u
  ```
- then:
  - bloco 1: `rascunho 303`, `303 http://localhost:8080/organizer/events/<ID2>`, e duas linhas
    `Rascunho F02=<ID1>` e `Republica F02=<ID2>`
  - bloco 2: `publish 303`, `edit 303`, `republish 303 http://localhost:8080/organizer/events/<ID2>`
  - o banco devolve `published|60|9990|depois <T>`, com `<T>` idêntico ao valor impresso em `antes <T>`
    (republicar não mudou `published_at`)
  - o rascunho não está na vitrine (`0`)
  - a linha do publicado na vitrine traz exatamente `R$ 99,90` e `Vagas disponíveis: 60` (sem `R$ 150,00`)
  - a página de gestão traz exatamente `Lotação: 60`, `Preço: R$ 99,90`, `Status: Publicado`

### Acesso por dono (R13)

#### `UI-OWNER-01` — cada organizador só vê os próprios eventos em «Meus eventos»
- given: ambiente no ar; sessões de A e B; nenhum evento `DonoA F02` nem `DonoB F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=DonoA F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -o /dev/null -b /tmp/f02-b.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=DonoB F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name || '=' || id FROM events WHERE name IN ('DonoA F02', 'DonoB F02') ORDER BY name"
  ```
- when (bloco 2, com o id de `DonoA F02` no lugar de `<IDA>` e o de `DonoB F02` no lugar de `<IDB>`):
  ```sh
  curl -s -o /tmp/f02-o1a.html -b /tmp/f02-a.jar http://localhost:8080/organizer/events
  curl -s -o /tmp/f02-o1b.html -b /tmp/f02-b.jar http://localhost:8080/organizer/events
  grep -cF 'DonoA F02' /tmp/f02-o1a.html
  grep -cF 'DonoB F02' /tmp/f02-o1a.html
  grep -cF '<IDB>' /tmp/f02-o1a.html
  grep -cF 'DonoB F02' /tmp/f02-o1b.html
  grep -cF 'DonoA F02' /tmp/f02-o1b.html
  grep -cF '<IDA>' /tmp/f02-o1b.html
  ```
- then:
  - as duas criações respondem `303 http://localhost:8080/organizer/events/evt_…`
  - na lista de A: `1`, `0`, `0` (A vê o próprio e não vê nem o nome nem o id do evento de B)
  - na lista de B: `1`, `0`, `0` (B vê o próprio e não vê nem o nome nem o id do evento de A)

#### `UI-OWNER-02` — endereço direto da gestão de A, aberto por B, responde 404 sem nenhum dado
- given: ambiente no ar; sessões de A e B; nenhum evento `Segredo F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Segredo F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Cofre F02" --data-urlencode "capacity=10" --data-urlencode "price=321,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Segredo F02'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /tmp/f02-o2a.html -b /tmp/f02-b.jar -w 'B-em-A %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  curl -s -o /tmp/f02-o2b.html -b /tmp/f02-b.jar -w 'B-inexistente %{http_code}\n' http://localhost:8080/organizer/events/evt_000000000000
  grep -o 'Página não encontrada' /tmp/f02-o2a.html | sort -u
  grep -cF -e 'Segredo F02' -e 'Cofre F02' -e 'R$ 321,00' -e '<ID>' -e 'Status:' -e 'Lotação' /tmp/f02-o2a.html
  wc -c /tmp/f02-o2a.html /tmp/f02-o2b.html
  cat /tmp/f02-o2a.html /tmp/f02-o2b.html | sort | uniq -u | wc -l
  curl -s -o /dev/null -b /tmp/f02-a.jar -w 'A-no-proprio %{http_code}\n' http://localhost:8080/organizer/events/<ID>
  ```
- then:
  - `B-em-A 404` e `B-inexistente 404`
  - a página traz `Página não encontrada`; o `grep -cF` imprime `0` (nem nome, nem local, nem preço, nem id, nem
    status, nem lotação do evento)
  - `wc -c` mostra o mesmo tamanho para os dois arquivos e a contagem de linhas que só existem em um deles é `0` (o
    404 do evento de A é igual ao de um id que não existe)
  - `A-no-proprio 200`

#### `UI-OWNER-03` — B não edita nem publica evento de A
- given: ambiente no ar; sessões de A e B; nenhum evento `Alheio F02`
- when (bloco 1):
  ```sh
  curl -s -o /dev/null -b /tmp/f02-a.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Alheio F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=50" --data-urlencode "price=150,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT id FROM events WHERE name = 'Alheio F02'"
  ```
- when (bloco 2, com o id impresso no lugar de `<ID>`):
  ```sh
  curl -s -o /tmp/f02-o3a.html -b /tmp/f02-b.jar -w 'edit %{http_code}\n' --data-urlencode "name=Hack F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=X" --data-urlencode "capacity=1" --data-urlencode "price=1,00" http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /tmp/f02-o3b.html -b /tmp/f02-b.jar -w 'edit-vazio %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/edit
  curl -s -o /tmp/f02-o3c.html -b /tmp/f02-b.jar -w 'publish %{http_code}\n' -X POST http://localhost:8080/organizer/events/<ID>/publish
  grep -c 'Página não encontrada' /tmp/f02-o3a.html /tmp/f02-o3b.html /tmp/f02-o3c.html
  grep -cF 'Alheio F02' /tmp/f02-o3a.html /tmp/f02-o3b.html /tmp/f02-o3c.html
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT name, status, venue, capacity, price_cents FROM events WHERE id = '<ID>'"
  curl -s http://localhost:8080/ | grep -c 'href="/events/<ID>"'
  ```
- then:
  - `edit 404`, `edit-vazio 404` (o 404 vem antes da validação do corpo), `publish 404`
  - o primeiro `grep -c` dá contagem ≥ 1 nos três arquivos; o segundo imprime `:0` nos três
  - o banco devolve `Alheio F02|draft|Bar|50|15000` (nada mudou)
  - o último `grep -c` imprime `0` (o evento continua fora da vitrine)

### Acesso à criação (F01 → F02)

#### `UI-ACCESS-01` — organizador da seed cria; visitante e participante não chegam à criação
- given: ambiente no ar; seed carregada; sessão do participante; nenhum evento `Intruso F02 *` nem `Seed F02`
- when:
  ```sh
  curl -s -o /dev/null -w 'visitante-form %{http_code} %{redirect_url}\n' http://localhost:8080/organizer/events/new
  curl -s -o /dev/null -w 'visitante-cria %{http_code} %{redirect_url}\n' --data-urlencode "name=Intruso F02 v" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  curl -s -b /tmp/f02-p.jar -w '\n%{http_code}\n' http://localhost:8080/organizer/events/new | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f02-p.jar -w '\n%{http_code}\n' --data-urlencode "name=Intruso F02 p" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM events WHERE name LIKE 'Intruso F02%'"
  curl -s -o /dev/null -c /tmp/f02-x.jar -w 'login %{http_code} %{redirect_url}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -o /dev/null -b /tmp/f02-x.jar -w 'form %{http_code}\n' http://localhost:8080/organizer/events/new
  curl -s -o /dev/null -b /tmp/f02-x.jar -w 'cria %{http_code}\n' --data-urlencode "name=Seed F02" --data-urlencode "startsAt=2030-03-10T21:00" --data-urlencode "venue=Bar" --data-urlencode "capacity=10" --data-urlencode "price=10,00" http://localhost:8080/organizer/events
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT u.email, e.status FROM events e JOIN users u ON u.id = e.organizer_id WHERE e.name = 'Seed F02'"
  ```
- then:
  - `visitante-form 302 http://localhost:8080/login` e `visitante-cria 302 http://localhost:8080/login`
  - as duas requisições do participante devolvem exatamente as linhas `403` e `Acesso restrito a organizadores`
  - o banco devolve `0` (nenhum evento criado por visitante ou participante)
  - `login 303 http://localhost:8080/organizer/events`, `form 200`, `cria 303`
  - o banco devolve `org.a@example.com|draft`
