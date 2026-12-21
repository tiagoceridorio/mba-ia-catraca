# Catraca

MVP de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups): vitrine pública, conta de
participante, área do organizador com página de gestão por evento (edição, publicação, check-in, cancelamento e painel),
gateway de pagamento simulado com resposta assíncrona e uma API de parceiros com contrato fixo.

O produto foi construído em modo agente, com especificação antes do código: PRD com features, grafo de dependências e
waves; spec, plano e contrato por feature; implementação numa sessão; avaliação do contrato em outra sessão, que nunca
viu a conversa de quem implementou.

## Como rodar

**Pré-requisitos:** Docker com Compose v2, Git e Node 24 ou mais novo. O produto, o banco e os testes rodam só em
container. O Node do host roda apenas os scripts de conferência dos gates (`scripts/*.mjs`), sem instalar nada. A
porta 8080 precisa estar livre.

| Ação | Comando | O que faz |
|---|---|---|
| Subir | `./scripts/up.sh` | builda as imagens, sobe banco, app e worker, aplica as migrações e a seed, e espera o produto responder |
| Derrubar | `./scripts/down.sh` | para e remove os containers e a rede do projeto (`--clean` apaga também o banco) |
| Gates | `./scripts/gates.sh` | rastreabilidade PRD → contratos, relatórios e estado, typecheck e testes automatizados num projeto Compose efêmero, derrubado no fim |

```sh
git clone https://github.com/tiagoceridorio/mba-ia-catraca.git && cd mba-ia-catraca
./scripts/up.sh       # produto em http://localhost:8080, com a seed carregada
./scripts/gates.sh    # GATES: OK
./scripts/down.sh     # nenhuma porta do produto responde e nenhum container do projeto fica rodando
```

Subir de novo depois de derrubar funciona sem erro: as migrações são idempotentes e a seed não duplica contas.
Nenhuma chave de pagamento é necessária: o gateway simulado é o modo padrão.

## Endereços

| | Endereço |
|---|---|
| Produto (`$WEB`) | http://localhost:8080 |
| API de parceiros (`$API`) | http://localhost:8080 (rotas em `/api/partner/...`) |

Páginas principais: vitrine em `/`, entrar em `/login`, cadastro de participante em `/signup`, «Meus ingressos» em
`/me/tickets`, área do organizador em `/organizer/events` e página de gestão de um evento em `/organizer/events/<id>`.

## Credenciais

Contas de demonstração criadas pela seed a cada subida, sem duplicar. Não são segredos.

| Conta | Nome | E-mail | Senha | Papel |
|---|---|---|---|---|
| Organizador A | Organizador A | `org.a@example.com` | `catraca-org-a` | organizador |
| Organizador B | Organizador B | `org.b@example.com` | `catraca-org-b` | organizador |
| Participante | Participante Demo | `participante@example.com` | `catraca-participante` | participante |

Chave de parceiro (`$KEY`): `catraca-parceiro-dev`. Vem da variável `PARTNER_API_KEY`, com esse valor como padrão no
`compose.yaml`; em outro ambiente, troque a variável.

Participantes novos se cadastram em `/signup`; organizador só existe pela seed.

## API de parceiros

JSON sobre HTTP, com o contrato fixo do brief. Toda rota exige o cabeçalho `X-Api-Key`; sem ele, com valor vazio ou
diferente, a resposta é `401 {"error":"unauthorized"}`. Só o cabeçalho vale (nem `?apiKey=` nem `Authorization`).

| Rota | Sucesso | Erros |
|---|---|---|
| `GET /api/partner/events` | 200, eventos publicados e não cancelados: `[{"id","name","startsAt","priceCents","availableSeats"}]` | 401 |
| `POST /api/partner/events/{eventId}/purchases` com `{"buyerEmail","cardNumber"}` | 202 `{"ticketId","code","status":"pending"}` | 401, 422 `invalid_request`, 404 `event_not_available`, 409 `sold_out` (nesta ordem) |
| `GET /api/partner/tickets/{ticketId}` | 200 `{"ticketId","code","eventId","status","checkedIn"}` | 401, 404 `ticket_not_found` |

```sh
curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events
curl -s -X POST http://localhost:8080/api/partner/events/<eventId>/purchases \
  -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" \
  -d '{"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}'
curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/tickets/<ticketId>
```

A compra responde na hora com `pending`; o gateway simulado confirma ou recusa depois (consulte o ingresso).

## Mapa dos artefatos

| O quê | Onde |
|---|---|
| Porta de entrada dos agentes (comandos, mapa, regras) | [`AGENTS.md`](AGENTS.md) (o `CLAUDE.md` é um link para ele) |
| Brief do produto (R01–R13, gateway, API fixa) | [`docs/brief.md`](docs/brief.md) |
| PRD: features com provê/consome, grafo, waves, critérios com ID, fora de escopo | [`docs/PRD.md`](docs/PRD.md) |
| Arquivo de estado: status e relatório mais recente de cada feature | [`docs/prd_progress.json`](docs/prd_progress.json) |
| Processo: Spec Writer, implementador, avaliador e modelo do relatório | [`docs/process/`](docs/process/) |
| Scripts dos agentes (spec, implementação, avaliação) | [`scripts/agents/`](scripts/agents/) |

Cada feature tem uma pasta com spec, plano, contrato e relatórios de avaliação. Um relatório novo é criado a cada rodada
e nunca é editado; o mais recente é o que vale e é o que o arquivo de estado aponta.

| Feature | Pasta | Relatório mais recente | PR |
|---|---|---|---|
| F01 Contas e acesso | [`docs/features/F01-contas/`](docs/features/F01-contas/) | [`eval-20261221T1737Z.md`](docs/features/F01-contas/evals/eval-20261221T1737Z.md) | [#1](https://github.com/tiagoceridorio/mba-ia-catraca/pull/1) |
| F02 Eventos e gestão | [`docs/features/F02-eventos/`](docs/features/F02-eventos/) | [`eval-20261221T1753Z.md`](docs/features/F02-eventos/evals/eval-20261221T1753Z.md) | [#2](https://github.com/tiagoceridorio/mba-ia-catraca/pull/2) |
| F03 Compra e vagas | [`docs/features/F03-ingressos/`](docs/features/F03-ingressos/) | [`eval-20261221T1905Z.md`](docs/features/F03-ingressos/evals/eval-20261221T1905Z.md) | [#3](https://github.com/tiagoceridorio/mba-ia-catraca/pull/3), reavaliação em [#4](https://github.com/tiagoceridorio/mba-ia-catraca/pull/4) |
| F04 API de parceiros | [`docs/features/F04-api-parceiros/`](docs/features/F04-api-parceiros/) | [`eval-20261221T1913Z.md`](docs/features/F04-api-parceiros/evals/eval-20261221T1913Z.md) | [#6](https://github.com/tiagoceridorio/mba-ia-catraca/pull/6) (wave paralela) |
| F05 Check-in | [`docs/features/F05-checkin/`](docs/features/F05-checkin/) | [`eval-20261221T1859Z.md`](docs/features/F05-checkin/evals/eval-20261221T1859Z.md) | [#7](https://github.com/tiagoceridorio/mba-ia-catraca/pull/7) (wave paralela) |
| F06 Cancelamento | [`docs/features/F06-cancelamento/`](docs/features/F06-cancelamento/) | [`eval-20261221T1946Z.md`](docs/features/F06-cancelamento/evals/eval-20261221T1946Z.md) | [#10](https://github.com/tiagoceridorio/mba-ia-catraca/pull/10) |
| F07 Painel | [`docs/features/F07-painel/`](docs/features/F07-painel/) | [`eval-20261221T2009Z.md`](docs/features/F07-painel/evals/eval-20261221T2009Z.md) | [#12](https://github.com/tiagoceridorio/mba-ia-catraca/pull/12) |

### Wave paralela (W4: F04 e F05)

F04 e F05 dependem só de F03 e não dependem uma da outra, então o PRD as coloca na mesma wave. Cada uma foi
implementada na sua worktree e branch (`feat/F04-api-parceiros` e `feat/F05-checkin`), em sessões de agente rodando ao
mesmo tempo, cada uma com o próprio banco e a própria porta. Os dois PRs foram mergeados:

- [#6 F04 API de parceiros](https://github.com/tiagoceridorio/mba-ia-catraca/pull/6): primeiro commit 18:42:09 UTC,
  último 19:24:28 UTC.
- [#7 F05 Check-in](https://github.com/tiagoceridorio/mba-ia-catraca/pull/7): primeiro commit 18:42:01 UTC, último
  19:24:28 UTC.

O primeiro commit de cada PR é anterior ao último do outro. Os PRs de cada feature continuam visíveis no GitHub.

## Decisões

**Stack: TypeScript com Fastify, PostgreSQL 17 e HTML renderizado no servidor, tudo em Docker Compose.** O que o
produto precisa provar é regra sob concorrência (R07, R11), e o PostgreSQL resolve isso com transação e trava de linha,
sem infraestrutura a mais. SQL explícito com `pg`, sem ORM, deixa cada trava e cada transição visível no código e no
review. HTML do servidor, sem framework de front, mantém uma linguagem só e deixa as mensagens exatas do brief
(«Ingressos esgotados», as do check-in) num lugar só. O Compose dá o comando único de subida que o fluxo do avaliador
pede, com o banco, o app e o worker juntos e nenhuma dependência no host além de Docker.

**R07 sob concorrência: a compra trava a linha do evento.** Na mesma transação, a compra faz `SELECT ... FOR UPDATE` na
linha do evento, conta pendentes mais confirmados e só então insere o ingresso pendente. Duas compras do mesmo evento
passam uma de cada vez pela contagem, então nunca existem mais ingressos ocupando vaga do que a lotação. A edição da
lotação (R03) e o cancelamento (R11) travam a mesma linha primeiro, na mesma ordem (evento, depois ingressos), o que
evita deadlock. Os testes automatizados rodam a rajada de 30 compras simultâneas contra lotação 5 em cinco eventos novos seguidos, e
exigem exatamente 5 respostas 202 e 25 respostas 409 em cada rodada.

**Resposta assíncrona do gateway: prazo gravado no banco e um worker.** Ao criar o ingresso pendente, a compra grava o
resultado do gateway simulado (pelo final do cartão) e o momento da resposta (`payment_due_at`, com o atraso sorteado
dentro da faixa do brief). Um processo separado, o worker, aplica a cada ciclo as respostas vencidas numa instrução só:
`UPDATE ... WHERE status = 'pending' AND payment_due_at <= now()`, com `FOR UPDATE SKIP LOCKED`. Como a transição só
vale para ingresso ainda pendente, uma resposta que chega depois do cancelamento não ressuscita o ingresso (R11), e
reiniciar o app ou o worker não perde nenhuma resposta, porque o estado está no banco e não em `setTimeout`. No modo
padrão os atrasos são os do brief; a variável `GATEWAY_DELAY_SCALE` encurta os atrasos só nos testes.

**Avaliação isolada do implementador.** Cada feature passou por três papéis, cada um numa sessão nova de agente:
Spec Writer (spec, plano e contrato), implementador e avaliador. O avaliador (`scripts/agents/evaluate.sh`):

- abre uma sessão nova, sem acesso à conversa do implementador, e recebe só o commit, o contrato, o PRD, o brief e as
  regras de [`docs/process/evaluator.md`](docs/process/evaluator.md);
- trabalha numa worktree própria, no commit avaliado, e sobe o produto como o corretor sobe (projeto Compose `catraca`,
  porta 8080, banco limpo), uma avaliação por vez;
- não pode alterar código, testes, seed, contrato, relógio nem ambiente para um item passar; o que não consegue medir
  fica BLOCKED;
- grava um relatório novo, com data, commit, ferramenta, modelo e veredito por item com evidência bruta.

Uma feature só vira concluída no arquivo de estado, no mesmo PR que a fecha, com o caminho de um relatório aprovado.
Os gates recusam relatório alterado depois do commit que o criou, cabeçalho que não bate com os vereditos e estado que
aponta para relatório inexistente ou reprovado. Quando um relatório saiu com erro de contagem (F03), ele não foi
editado: uma avaliação nova gerou outro relatório.
