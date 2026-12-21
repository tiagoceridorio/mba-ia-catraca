# Spec: F07 Painel

Fonte: [PRD §6 F07](../../PRD.md), critérios F07-AC-01…03, X-F07-F02-01, X-F07-F03-01, X-F07-F04-01, X-F07-F04-02,
X-F07-F05-01 e X-F07-F06-01; regras R03, R04, R05, R10, R11, R12 e R13 do [brief](../../brief.md). Consome a F02
([../F02-eventos/spec.md](../F02-eventos/spec.md)), a F03 ([../F03-ingressos/spec.md](../F03-ingressos/spec.md)), a F04
([../F04-api-parceiros/spec.md](../F04-api-parceiros/spec.md)), a F05
([../F05-checkin/spec.md](../F05-checkin/spec.md)) e a F06
([../F06-cancelamento/spec.md](../F06-cancelamento/spec.md)) como estão no `main`. É a wave W6, a última.

## 1. Visão técnica

A F07 põe na página de gestão do evento (R04) uma seção «Painel» com os seis números de R12. É só leitura: uma
instrução SQL lê a linha do evento (com filtro de dono) e agrega os ingressos dele, e a seção escreve uma lista HTML.

| Número | Definição (R12) | Origem |
|---|---|---|
| Confirmados | ingressos `confirmed`, com ou sem check-in | `tickets.status` (F03) |
| Pendentes | ingressos `pending` | `tickets.status` (F03) |
| Check-ins | ingressos `confirmed` com check-in | `tickets.checked_in_at` (F05) |
| Vagas disponíveis | lotação − (pendentes + confirmados); 0 em evento cancelado (R05) | `availableSeats` (F02) sobre os números acima |
| Receita | soma do preço pago (`tickets.price_cents`) dos `confirmed` | preço gravado na compra (F03, R03) |
| Estornados | ingressos `refunded` | `tickets.status` (F06) |

Recusados e cancelados não aparecem em nenhum número. O canal (`showcase` ou `partner`) não entra na consulta: vitrine
e API contam igual por construção. Os números são calculados a cada requisição; recarregar a página atualiza (tempo
real está fora de escopo no PRD).

## 2. Impacto na arquitetura

### Consome
- **F01**: nenhuma importação. A guarda `requireOrganizer` já protege as rotas que desenham a página de gestão.
- **F02** (`src/features/f02-events/index.js`): `availableSeats(event, occupied)` (R05), `formatCents(cents)`
  (`R$ 1.234,56`), `EventStatus`. A página de gestão (`GET /organizer/events/:id` e as respostas de
  `renderManagementPage`) chama a seção só depois de `loadOwnedEvent`: evento alheio ou inexistente responde 404 antes.
  Tabela `events`: leitura de `id`, `organizer_id`, `capacity` e `status`.
- **F03**: tabela `tickets`: leitura de `event_id`, `status`, `price_cents` e `checked_in_at`. A definição de vagas
  ocupadas é a de `occupiedSeats` (pendentes + confirmados).
- **F04**: só pelo efeito no banco (linhas com `channel = 'partner'`); nenhuma importação.
- **F05**: a definição de `countCheckIns` (confirmado com `checked_in_at` não nulo); a função é oráculo nos testes (D1).
- **F06**: a definição de `countRefunded` (`refunded`); a função é oráculo nos testes (D1).
- **Fundação:** `pool`, `Db`, `Tx` (`src/db/pool.ts`); `esc` (`src/http/html.ts`); `FeatureModule.managementSections` e
  `ManagementSection` (`src/features/types.ts`).

### Provê (exportado de `src/features/f07-dashboard/index.ts`)
Nenhuma feature depende da F07.

| Nome | Assinatura | Usado por |
|---|---|---|
| `feature` | `FeatureModule` com `id: 'F07'` e `managementSections: [dashboardSection]` | registro da fundação |
| `loadDashboard` | `(db: Db \| Tx, organizerId: string, eventId: string) => Promise<DashboardNumbers \| null>` — `null` se o evento não existe ou é de outro dono | F07 (seção) |
| `DashboardNumbers` | `{ confirmed: number; pending: number; checkIns: number; availableSeats: number; revenueCents: number; refunded: number }` | F07 |
| `DASHBOARD_SECTION_ID` | `'painel'` | F07 |

### Rotas
Nenhuma rota nova. O painel aparece em toda resposta que desenha a página de gestão do dono.

### Seção da página de gestão
`ManagementSection { id: 'painel', order: 10 }`: primeira seção, antes do check-in (20) e do cancelamento (90).

### Tabelas e migração
Nenhuma tabela nova e nenhuma migração `070_*.sql`. A agregação usa `tickets_event_status_idx (event_id, status)`.

### Fora da pasta da feature
Nada. A F07 não edita `src/features/index.ts`, `types.ts`, `app.ts`, `worker.ts` nem as pastas da F01–F06.

## 3. Decisões técnicas

**D1. Uma instrução SQL para os seis números.** Em READ COMMITTED cada instrução vê um retrato único do banco. Com o
evento e os ingressos na mesma instrução, os números sempre batem entre si: em evento publicado,
`confirmados + pendentes + vagas = lotação`, e um cancelamento (F06, um `COMMIT` só) aparece inteiro ou não aparece.
As definições de Check-ins e Estornados ficam repetidas no SQL; os testes comparam o painel com `countCheckIns` e
`countRefunded` para que não divirjam. *Descartado:* chamar `countOccupiedSeats`, `countCheckIns` e `countRefunded` em
consultas separadas (uma compra, resposta do gateway ou cancelamento entre duas delas daria um painel incoerente) e
juntar essas chamadas numa transação `REPEATABLE READ` (coerente, mas com cinco idas ao banco para o mesmo resultado).

**D2. Nada de contador guardado.** O painel é calculado dos ingressos a cada leitura. *Descartado:* colunas de total em
`events` ou visão materializada (compra, worker, check-in e cancelamento teriam de mantê-las, e é nesse encontro que a
primeira versão do produto quebrou).

**D3. Receita soma `tickets.price_cents`, em `bigint`.** O preço pago foi copiado da linha travada do evento na compra
(F03), então mudar o preço do evento não altera a receita (R03). `sum(integer)` já devolve `bigint`, que o
`src/db/pool.ts` converte em número. O máximo (100 000 ingressos × R$ 1.000.000,00) é 10¹³ centavos, abaixo de 2⁵³. A
receita não pode ser convertida para `int`: o limite seria R$ 21.474.836,47. *Descartado:* `confirmados × preço do
evento` (viola R12) e guardar reais com ponto flutuante (regra do projeto: centavos inteiros).

**D4. Vagas pela função da F02.** O SQL devolve lotação, status e contagens; `availableSeats` aplica R05, inclusive o
zero em evento cancelado. *Descartado:* repetir a regra num `CASE` no SQL (mais uma cópia da regra que a vitrine e a API
já usam pela função).

**D5. Filtro de dono também na consulta.** A página já responde 404 a quem não é dono, e a consulta repete
`organizer_id = $2`. Se uma feature chamar a seção sem conferir o dono, a seção sai vazia em vez de vazar números (R13).
*Descartado:* confiar só na página.

**D6. Seção em qualquer status, sem travas.** Rascunho mostra zeros e a lotação inteira em Vagas disponíveis;
cancelado mostra só os estornados. A leitura não usa `FOR UPDATE` nem `FOR SHARE`: abrir o painel não atrasa a compra.
*Descartado:* esconder o painel em rascunho (R12 não faz essa exceção).

**D7. Um item de lista por número, com `id` estável, sem `<strong>`.** Cada número fica numa linha própria
(`<li id="painel-receita">Receita: R$ 30,00</li>`), fácil de conferir por linha. Os contratos da F05 e da F06 leem
mensagens de check-in em `<strong>`; o painel não usa essa marcação. *Descartado:* tabela com rótulo e valor em células
separadas (o par ficaria em marcações distintas).

**D8. O check-in já responde com o painel atualizado.** O `POST` da F05 grava, confirma a transação e só então desenha
a página; o painel dessa resposta inclui o check-in que acabou de ser feito, sem código novo. O status no topo da
página (F02) vem de uma leitura anterior: numa corrida com o cancelamento, o topo pode dizer «Publicado» com o painel já
zerado, e recarregar resolve. *Descartado:* mudar a F02 para ler tudo num retrato só.

## 4. Componentes

Pasta `src/features/f07-dashboard/`:

| Arquivo | Conteúdo |
|---|---|
| `index.ts` | `feature` (`id: 'F07'`, `managementSections: [dashboardSection]`) e a API pública da seção 2. Hoje só tem `id`. |
| `model.ts` | `DashboardNumbers`, `DASHBOARD_SECTION_ID`, `DashboardItem` (`{ id: string; label: string; value: string }`) e `dashboardItems(numbers, formatMoney)`, que devolve os seis itens na ordem da seção 5. Puro: `formatMoney: (cents: number) => string` vem por parâmetro. |
| `repo.ts` | `loadDashboard(db, organizerId, eventId)`: a consulta da seção 6 e `availableSeats` da F02. |
| `views.ts` | `dashboardSectionHtml(numbers)`: HTML da seção 5, com `esc` e `formatCents`. |
| `section.ts` | `dashboardSection: ManagementSection`: chama `loadDashboard(pool, organizerId, eventId)`; `null` → `''`. Ignora `flash`. |

Migração: nenhuma (seção 2).
Testes: `tests/f07-units.test.ts` (só `model.ts` e `format.ts` da F02) e `tests/f07-dashboard.test.ts` (integração).

## 5. Contratos HTTP

Sem rota nova. Comportamento das rotas que desenham a página de gestão:

| Método e rota | Quem | Painel | Status |
|---|---|---|---|
| `GET /organizer/events/:id` | dono, evento em qualquer status | presente | 200 |
| | outro organizador, ou id inexistente | ausente; «Página não encontrada» (F02) | 404 |
| | participante | ausente; «Acesso restrito a organizadores» (F01) | 403 |
| | visitante | ausente; `Location: /login` | 302 |
| `POST /organizer/events/:id/checkin` (F05) | dono | presente, já com o check-in feito | 200 |
| `POST .../edit`, `.../publish`, `.../cancel` com erro (F02, F06) | dono | presente | 409 ou 422 |

Marcação, dentro de `<section id="secao-painel">` (embrulho da F02), nesta ordem e com cada elemento numa linha:
```html
<h2>Painel</h2>
<ul>
<li id="painel-confirmados">Confirmados: 3</li>
<li id="painel-pendentes">Pendentes: 2</li>
<li id="painel-checkins">Check-ins: 1</li>
<li id="painel-vagas">Vagas disponíveis: 5</li>
<li id="painel-receita">Receita: R$ 30,00</li>
<li id="painel-estornados">Estornados: 0</li>
</ul>
```
Contagens são inteiros sem separador de milhar; a receita usa `formatCents` (`R$ 0,00`, `R$ 2.500,50`). O espaço entre
`R$` e o valor é o espaço comum.

## 6. Modelo de dados

Sem DDL. A única consulta da F07:
```sql
SELECT e.capacity, e.status,
       count(t.id) FILTER (WHERE t.status = 'confirmed')::int AS confirmed,
       count(t.id) FILTER (WHERE t.status = 'pending')::int AS pending,
       count(t.id) FILTER (WHERE t.status = 'confirmed' AND t.checked_in_at IS NOT NULL)::int AS check_ins,
       count(t.id) FILTER (WHERE t.status = 'refunded')::int AS refunded,
       coalesce(sum(t.price_cents) FILTER (WHERE t.status = 'confirmed'), 0)::bigint AS revenue_cents
  FROM events e LEFT JOIN tickets t ON t.event_id = e.id
 WHERE e.id = $1 AND e.organizer_id = $2
 GROUP BY e.id;
```
O `LEFT JOIN` devolve a linha do evento mesmo sem ingressos; nenhuma linha significa evento inexistente ou de outro
dono. `GROUP BY e.id` basta para ler `capacity` e `status`, porque `id` é a chave primária.

## 7. Estratégia de testes

`tests/f07-units.test.ts`:
- `dashboardItems` devolve os seis itens com ids, rótulos exatos e ordem da seção 5, para números quaisquer e para zeros.
- Com `formatCents` de `src/features/f02-events/format.js`: receita 0 → `R$ 0,00`; 250050 → `R$ 2.500,50`.
- `DASHBOARD_SECTION_ID` é `painel`.

`tests/f07-dashboard.test.ts` (HTTP contra `APP_URL`, banco por `DATABASE_URL`, worker real com a escala dos gates,
contas da seed, API com `PARTNER_API_KEY`, nomes com sufixo aleatório). Um auxiliar lê os seis números do HTML e falha
se faltar um ou houver repetido. Pendente estável é um ingresso inserido no banco com vencimento em 1 hora, como nos
testes da F06.
- **F07-AC-01:** rascunho mostra zeros e a lotação; evento com ingressos nos cinco status, dos dois canais, com e sem
  check-in, mostra os seis números esperados. Check-ins e Estornados são iguais a `countCheckIns` e `countRefunded`
  (os `repo.ts` da F05 e da F06 só importam tipos). A seção vem antes de `secao-checkin` e `secao-cancelamento`.
- **F07-AC-02:** compras com preços diferentes, uma delas ainda pendente quando o preço muda, somam o preço de cada
  compra. 25 confirmados inseridos a R$ 1.000.000,00 mostram `R$ 25.000.000,00` (acima do limite de `int`, D3).
- **F07-AC-03 / X-F07-F02-01:** o organizador B recebe 404 igual ao de um id inexistente no `GET` e nos `POST` de
  `edit`, `publish`, `cancel` e `checkin`; participante 403; visitante 302. Nenhuma dessas respostas traz `painel-`. O
  painel de um evento de B não muda com vendas num evento de A.
- **X-F07-F03-01:** compra pela vitrine vira pendente e ocupa vaga; aprovação passa para Confirmados e soma receita;
  recusa devolve a vaga sem somar receita. Mudar a lotação muda Vagas disponíveis.
- **X-F07-F04-01:** as mesmas compras num evento só pela vitrine e noutro só pela API dão o mesmo painel.
- **X-F07-F04-02 / X-F07-F05-01:** check-in de ingresso da API e da vitrine conta um cada, já na resposta do `POST`;
  repetir o código ou usar código não confirmado não muda o painel; Confirmados e Receita ficam iguais.
- **X-F07-F06-01:** cancelar evento com confirmados (com e sem check-in), pendente e recusado dá zeros, `R$ 0,00` e
  Estornados igual aos confirmados que havia; a resposta tardia do gateway não muda o painel.
- **Coerência sob concorrência (D1):** com 30 compras simultâneas dos dois canais em lotação 5 e leituras repetidas da
  página, toda leitura satisfaz `confirmados + pendentes + vagas = 5`. Com o cancelamento disparado durante leituras
  repetidas, cada uma mostra o painel inteiro de antes ou o inteiro de depois.
