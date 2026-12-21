# Catraca

Formato do PRD Writer do curso (seções 1–9). Fonte do produto: [brief.md](brief.md). Cada critério de aceite tem um ID
(`F0x-AC-nn` para a feature, `X-<consumidora>-<provedora>-nn` para os que atravessam features) e cita as regras R01–R13
que verifica. O contrato de cada feature (`docs/features/<F0x>-*/contract.md`) mapeia cada um desses IDs a pelo menos um
item verificável; `scripts/check-traceability.mjs`, rodado pelos gates, confere essa cobertura.

## 1. Executive Summary

A Catraca vende ingressos para eventos pequenos (shows em bar, workshops, meetups). O MVP tem vitrine pública, conta de
participante, área do organizador com página de gestão por evento (edição, publicação, cancelamento, check-in e painel),
gateway de pagamento simulado com resposta assíncrona e uma API de parceiros com contrato fixo. A primeira tentativa,
feita feature por feature, quebrou onde as features se encontram (evento cancelado liberando entrada, estorno somado
como receita, 112 ingressos num show de 100). Este PRD torna cada encontro explícito: toda dependência entre features tem
um critério que prova que o que uma provê chega e funciona na que consome.

## 2. Problem and Opportunity

Organizadores de eventos pequenos precisam vender sem estourar a lotação, controlar a entrada na porta e ver a receita
real. Parceiros (outros sites de venda) precisam vender o mesmo estoque pela API. O risco central não está em nenhuma
tela isolada: está na lotação sob compras simultâneas de dois canais, no cancelamento que precisa alcançar ingressos,
check-in e painel, e na resposta tardia do gateway que não pode desfazer um cancelamento.

## 3. Target Audience

### Primary Users
- **Visitante:** sem login, vê a vitrine.
- **Participante:** cria conta (nome, e-mail, senha), entra, sai, compra e vê os próprios ingressos.
- **Organizador:** conta criada pela seed; cria e opera só os próprios eventos.
- **Parceiro:** sistema externo autenticado por `X-Api-Key`.

### Behavioral Profile
O organizador opera na porta do evento, com pressa: a mensagem do check-in precisa ser exata e imediata. O participante
recarrega a página para ver o status (sem tempo real). O parceiro dispara compras em rajada.

## 4. Objectives

- Vagas ocupadas nunca passam da lotação, nem com 30 compras simultâneas (R07).
- Cancelamento alcança todos os ingressos em até 10 s e nenhuma resposta tardia do gateway o desfaz (R11).
- Painel com números que batem com o estado dos ingressos, receita pelo preço de cada compra (R12).
- Cada organizador só vê e opera os próprios eventos (R13).
- Produto sobe com um comando, a partir de um clone limpo, com a seed carregada.

## 5. User Stories

### F01. Contas e acesso
- Como participante, quero criar minha conta e entrar e sair, para comprar e ver meus ingressos.
- Como organizador da seed, quero entrar e cair na minha área, para operar meus eventos.
- Como visitante ou participante, não devo conseguir abrir a área do organizador.

### F02. Eventos e gestão
- Como organizador, quero criar um evento como rascunho, editar, publicar e ter uma página de gestão com endereço próprio.

### F03. Compra e vagas
- Como participante, quero comprar um ingresso na vitrine com cartão e ver em «Meus ingressos» o evento, o status e o código.

### F04. API de parceiros
- Como parceiro, quero listar eventos à venda, comprar e consultar ingressos pela API com contrato fixo.

### F05. Check-in
- Como organizador, quero informar o código do ingresso na página de gestão e ver a mensagem exata de R10.

### F06. Cancelamento
- Como organizador, quero cancelar um evento publicado de forma irreversível, com estorno e cancelamento dos ingressos.

### F07. Painel
- Como organizador, quero ver na página de gestão os seis números de R12, contando vitrine e API.

## 6. Functionalities

### F01. Contas e acesso
**Consumes:** nada.
**Provides:**
- Sessão por cookie com o usuário corrente e o papel (`participant` ou `organizer`) (used by F02, F03, F05, F06, F07).
- Guarda de rota `requireOrganizer` e `requireParticipant` (used by F02, F03, F05, F06, F07).
- Seed idempotente: organizador A, organizador B e participante (used by F02, F03, F04).
**Core Scope:** cadastro de participante, login, logout, guarda de área do organizador.
**Capabilities:** e-mail único (sem diferenciar maiúsculas); senha com no mínimo 8 caracteres guardada com hash (scrypt);
organizador não se cadastra pelo produto.
**Experience:** `/signup`, `/login`, `/logout`; depois do login o participante vai para a vitrine e o organizador para
`/organizer/events`. Visitante que abre `/organizer/*` vai para `/login`; participante recebe 403 com «Acesso restrito
a organizadores».
**Error Handling:** e-mail repetido → «E-mail já cadastrado»; credenciais erradas → «E-mail ou senha inválidos» (sem dizer
qual dos dois); campos faltando → mensagem por campo.

### F02. Eventos e gestão
**Consumes:**
- F01: sessão de organizador e guarda de rota.
**Provides:**
- Evento com nome, início, local, lotação, preço em centavos e estado `draft | published | cancelled` (used by F03, F04, F05, F06, F07).
- Página de gestão `/organizer/events/:id` com pontos de extensão (seções de check-in, painel e cancelamento) (used by F05, F06, F07).
- Função `loadOwnedEvent(organizerId, eventId)` que devolve o evento só ao dono (used by F05, F06, F07).
- Gancho de validação de lotação que a F03 preenche com as vagas ocupadas (used by F03).
**Core Scope:** criar (sempre rascunho), editar, publicar, listar os próprios eventos, página de gestão.
**Capabilities:** R01 (campos, lotação inteira ≥ 1, preço > 0, início no futuro ao criar e ao editar); R02 (nasce rascunho);
R03 (mudança de preço só vale para compras futuras: o ingresso guarda o preço da compra); R04 (endereço próprio da página de
gestão); R13 (lista e página só do dono; evento de outro organizador responde 404 sem nenhum dado).
**Experience:** formulário de criação em reais (ex.: `150,00`) convertido para centavos na borda; a página de gestão mostra
dados, formulário de edição e botão Publicar.

### F03. Compra e vagas
**Consumes:**
- F01: sessão de participante.
- F02: evento publicado, preço vigente, lotação e gancho de validação de lotação.
**Provides:**
- Serviço `purchaseTicket({ eventId, buyer, cardNumber, channel })` que reserva a vaga de forma atômica e devolve o ingresso
  `pending` (used by F04).
- Ingresso com código único de 8 caracteres, status `pending | confirmed | declined | cancelled | refunded`, preço pago e canal (used by F04, F05, F06, F07).
- Gateway simulado com resposta assíncrona persistida (`payment_due_at`) e worker que aplica a transição condicional (used by F04, F06).
- Contagem de vagas ocupadas e disponíveis (R05) (used by F02, F04, F07).
**Core Scope:** vitrine, compra pela vitrine, gateway simulado, «Meus ingressos».
**Capabilities:** R05 (ocupadas = pendentes + confirmados; disponíveis = lotação − ocupadas, zero em evento cancelado);
R06 (uma compra = um ingresso, nasce pendente, ocupa vaga, responde sem esperar o gateway); R07 (sem vaga → recusa; nunca
passa da lotação sob concorrência: trava da linha do evento e contagem na mesma transação); R08 (aprovado → confirmado;
recusado → recusado e vaga liberada); R09 (código único; «Meus ingressos» com evento, status e código); gateway pelo final
do cartão (0001 aprova em 2–5 s, 0002 recusa em 2–5 s, 0003 aprova em 30–40 s, 0004 recusa em 30–40 s, outros recusam em
2–5 s); cartão sem 16 dígitos é rejeitado antes de criar o ingresso.
**Experience:** vitrine `/` lista eventos à venda com nome, data, local, preço e vagas; a página do evento tem o formulário
de compra ou «Ingressos esgotados»; «Meus ingressos» em `/me/tickets` com o rótulo do status em português.
**Error Handling:** sem vaga → «Ingressos esgotados»; cartão inválido → «Número do cartão precisa ter 16 dígitos»; evento
fora de venda → «Evento indisponível para venda».

### F04. API de parceiros
**Consumes:**
- F02: eventos publicados e não cancelados.
- F03: `purchaseTicket`, contagem de vagas, ingresso e status.
**Provides:**
- `GET /api/partner/events`, `POST /api/partner/events/{eventId}/purchases`, `GET /api/partner/tickets/{ticketId}` no
  contrato fixo do brief (used by F06, F07).
**Core Scope:** as três rotas, a chave `X-Api-Key` e a ordem de erros do brief.
**Capabilities:** 401 `unauthorized` sem chave ou com chave inválida, antes de qualquer outra validação; compra: 422
`invalid_request` → 404 `event_not_available` → 409 `sold_out`, nessa ordem; 202 com `{ticketId, code, status: "pending"}`;
consulta 404 `ticket_not_found`; `availableSeats` conforme R05; compras pela API sem conta de participante.

### F05. Check-in
**Consumes:**
- F02: página de gestão, `loadOwnedEvent`, estado do evento.
- F03: ingresso, código e status.
**Provides:**
- `checkedIn` no ingresso e o serviço `checkIn(eventId, code)` com a lista de R10 (used by F06, F07).
**Core Scope:** campo de check-in na página de gestão e a mensagem exata.
**Capabilities:** R10 na ordem: «Ingresso inválido para este evento» → «Evento cancelado» → «Ingresso não confirmado» →
«Ingresso já utilizado» → «Entrada liberada»; marcação por UPDATE condicional (dois check-ins simultâneos liberam um).

### F06. Cancelamento
**Consumes:**
- F02: evento, página de gestão, `loadOwnedEvent`.
- F03: ingressos e o worker do gateway (transição condicional só a partir de `pending`).
- F04: listagem e compra pela API.
- F05: serviço de check-in.
**Provides:**
- Estado `cancelled` irreversível e transições `confirmed → refunded`, `pending → cancelled` (used by F07).
**Core Scope:** botão Cancelar na página de gestão de evento publicado.
**Capabilities:** R11 (sai da vitrine e da API, não vende, não edita, não republica; ingressos transicionam em até 10 s —
na mesma transação do cancelamento —; resposta tardia do gateway não muda nada); trava da linha do evento na mesma ordem
da compra (evento → ingressos) para não dar deadlock com o worker.
**Error Handling:** cancelar evento em rascunho ou já cancelado → «Só evento publicado pode ser cancelado»; editar ou
publicar evento cancelado → «Evento cancelado não pode ser alterado».

### F07. Painel
**Consumes:**
- F02: página de gestão e `loadOwnedEvent`.
- F03: ingressos com preço pago e contagem de vagas.
- F04: ingressos vendidos pela API.
- F05: `checkedIn`.
- F06: ingressos estornados.
**Provides:** painel na página de gestão.
**Capabilities:** R12 — Confirmados (inclui os com check-in), Pendentes, Check-ins, Vagas disponíveis (R05), Receita (soma
do preço pago dos confirmados), Estornados; vitrine e API contadas igual.

## 7. Out of Scope

Deploy e ambientes além do local; gateway real, e-mail e notificações; app mobile e qualidade visual; cadastro de
organizador pelo produto; mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência pelo
participante; atualização em tempo real (recarregar basta); tratamento de fuso horário (o produto usa
`America/Sao_Paulo` na exibição e ISO 8601 com offset na API).

## 8. Dependency Graph

| # | Feature | Priority | Dependencies |
|---|---|---|---|
| 1 | F01. Contas e acesso | 1 | — |
| 2 | F02. Eventos e gestão | 1 | F01 |
| 3 | F03. Compra e vagas | 1 | F01, F02 |
| 4 | F04. API de parceiros | 1 | F02, F03 |
| 5 | F05. Check-in | 2 | F02, F03 |
| 6 | F06. Cancelamento | 1 | F02, F03, F04, F05 |
| 7 | F07. Painel | 2 | F02, F03, F04, F05, F06 |

### Foundation Features
F01, F02 e F03 são a fundação, em série: tudo depende do evento e do ingresso.

### Execution Waves
- **W1:** F01
- **W2:** F02
- **W3:** F03
- **W4 (paralela):** F04, F05 — cada uma na sua worktree e branch, ao mesmo tempo, integradas por PR.
- **W5:** F06
- **W6:** F07

### Priority levels
1 = sem ela o fluxo do avaliador não fecha; 2 = necessária, sem outra feature dependendo do comportamento interno.

```mermaid
graph TD
  F01 --> F02
  F01 --> F03
  F02 --> F03
  F02 --> F04
  F03 --> F04
  F02 --> F05
  F03 --> F05
  F02 --> F06
  F03 --> F06
  F04 --> F06
  F05 --> F06
  F02 --> F07
  F03 --> F07
  F04 --> F07
  F05 --> F07
  F06 --> F07
```

## 9. Acceptance Criteria

### F01. Contas e acesso
- [ ] **F01-AC-01** Cadastro com nome, e-mail e senha cria um participante e já entra.
- [ ] **F01-AC-02** E-mail repetido (qualquer caixa) é recusado com «E-mail já cadastrado».
- [ ] **F01-AC-03** Login com credenciais erradas mostra «E-mail ou senha inválidos»; logout encerra a sessão.
- [ ] **F01-AC-04** Os organizadores A e B e o participante da seed entram com as credenciais do README; rodar a seed de novo não dá erro nem duplica contas.
- [ ] **F01-AC-05** Visitante e participante não acessam `/organizer/*` (R13).

### F02. Eventos e gestão
- [ ] **F02-AC-01** Criar evento com dados válidos gera um rascunho do organizador logado (R01, R02).
- [ ] **F02-AC-02** Início no passado, lotação < 1 ou não inteira, preço ≤ 0 ou campo faltando são rejeitados ao criar e ao editar (R01).
- [ ] **F02-AC-03** Rascunho fica fora da vitrine; publicado aparece (R02).
- [ ] **F02-AC-04** Cada evento tem página de gestão em `/organizer/events/:id` com edição e publicação (R04).
- [ ] **F02-AC-05** O organizador B não vê eventos de A na lista e o endereço direto da página de gestão de A responde 404 sem nenhum dado do evento (R13).

### F03. Compra e vagas
- [ ] **F03-AC-01** Compra na vitrine com o final 0001 nasce pendente e fica confirmada em até 5 s; aparece em «Meus ingressos» com evento, status e código (R06, R08, R09).
- [ ] **F03-AC-02** Compra pendente ocupa vaga até a resposta; recusa libera a vaga (R05, R06, R08).
- [ ] **F03-AC-03** Sem vaga, a vitrine mostra «Ingressos esgotados» e a compra é recusada (R07).
- [ ] **F03-AC-04** Compras simultâneas nunca passam da lotação: rajada de 30 compras em lotação 5 cria exatamente 5 ingressos, repetida em eventos novos (R07).
- [ ] **F03-AC-05** Os tempos do gateway seguem o final do cartão; cartão sem 16 dígitos é rejeitado sem criar ingresso.
- [ ] **F03-AC-06** Resposta do gateway só muda ingresso `pending`; reiniciar o worker com compra pendente não perde a resposta.

### F04. API de parceiros
- [ ] **F04-AC-01** As três rotas respondem 401 `{"error":"unauthorized"}` sem `X-Api-Key` ou com chave inválida.
- [ ] **F04-AC-02** `GET /api/partner/events` devolve os campos do contrato fixo, só de eventos publicados e não cancelados (R02).
- [ ] **F04-AC-03** A compra responde 202 com `pending`; erros na ordem 422 `invalid_request`, 404 `event_not_available`, 409 `sold_out` (R06, R07).
- [ ] **F04-AC-04** `GET /api/partner/tickets/{id}` devolve o ingresso de qualquer canal; inexistente → 404 `ticket_not_found`.

### F05. Check-in
- [ ] **F05-AC-01** Na página de gestão, cada situação de R10 mostra a mensagem exata, na ordem da lista (R10).
- [ ] **F05-AC-02** Dois check-ins simultâneos do mesmo código liberam uma entrada só (R10).
- [ ] **F05-AC-03** O organizador só faz check-in nos próprios eventos (R13).

### F06. Cancelamento
- [ ] **F06-AC-01** Cancelar evento publicado é irreversível: não edita, não republica, não vende (R11).
- [ ] **F06-AC-02** Confirmados viram estornados e pendentes viram cancelados em até 10 s (R11).
- [ ] **F06-AC-03** Resposta do gateway que chega depois do cancelamento não muda nenhum ingresso (R11).
- [ ] **F06-AC-04** Só o dono cancela; rascunho não pode ser cancelado (R11, R13).

### F07. Painel
- [ ] **F07-AC-01** O painel mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados conforme R12 (R05, R12).
- [ ] **F07-AC-02** A receita usa o preço vigente em cada compra (R03, R12).
- [ ] **F07-AC-03** Outro organizador, participante e visitante não veem o painel (R13).

### Cross-Feature Integration
- [ ] **X-F02-F01-01** Organizador da seed entra e cria evento; participante e visitante não chegam à criação (F01 → F02, R13).
- [ ] **X-F03-F01-01** Participante recém-cadastrado compra e vê o ingresso só nos próprios «Meus ingressos» (F01 → F03, R09).
- [ ] **X-F03-F02-01** Só evento publicado e não cancelado aceita compra na vitrine; rascunho não aparece nem vende (F02 → F03, R02).
- [ ] **X-F03-F02-02** Mudar o preço não altera o preço pago das compras anteriores (F02 → F03, R03).
- [ ] **X-F03-F02-03** Reduzir a lotação abaixo das vagas ocupadas é rejeitado e aumentar é aceito, também com compras chegando (F03 → gancho da F02, R03, R05).
- [ ] **X-F04-F02-01** Rascunho fica fora da listagem da API; publicado aparece com `availableSeats` e `priceCents` (F02 → F04, R02, R05).
- [ ] **X-F04-F03-01** Compra pela API ocupa a mesma lotação da vitrine: com o evento lotado pela API a vitrine mostra «Ingressos esgotados», e vice-versa (F03 → F04, R05, R07).
- [ ] **X-F04-F03-02** Duas rodadas de 30 compras simultâneas pela API, em eventos novos com lotação 5, dão exatamente 5×202 e 25×409 (F03 → F04, R07).
- [ ] **X-F04-F03-03** O ingresso da API passa por pendente → confirmado/recusado pelo gateway e a recusa libera a vaga na listagem (F03 → F04, R08).
- [ ] **X-F05-F02-01** O campo de check-in fica na página de gestão do evento e o organizador B não faz check-in num evento de A (F02 → F05, R04, R13).
- [ ] **X-F05-F03-01** Código de ingresso confirmado libera entrada; pendente ou recusado dá «Ingresso não confirmado»; código de outro evento dá «Ingresso inválido para este evento» (F03 → F05, R10).
- [ ] **X-F06-F02-01** Evento cancelado sai da vitrine e a página de gestão não permite editar nem republicar (F02 → F06, R02, R11).
- [ ] **X-F06-F03-01** Depois do cancelamento, a resposta tardia do gateway (cartões 0003/0004) não muda os ingressos cancelados (F03 → F06, R08, R11).
- [ ] **X-F06-F04-01** Evento cancelado sai da listagem da API e a compra pela API responde 404 `event_not_available`; ingressos vendidos pela API também são estornados ou cancelados (F04 → F06, R11).
- [ ] **X-F06-F05-01** Check-in de ingresso de evento cancelado dá «Evento cancelado», nunca «Entrada liberada» (F05 → F06, R10, R11).
- [ ] **X-F07-F02-01** O painel fica na página de gestão do dono e o organizador B não vê nenhum número de A (F02 → F07, R12, R13).
- [ ] **X-F07-F03-01** Pendentes, Confirmados e Vagas disponíveis acompanham a compra e a resposta do gateway (F03 → F07, R05, R12).
- [ ] **X-F07-F04-01** Compras pela API entram no painel exatamente como as da vitrine (F04 → F07, R12).
- [ ] **X-F07-F04-02** Ingresso vendido pela API passa no check-in e conta em Check-ins como o da vitrine (F04 → F07, R10, R12).
- [ ] **X-F07-F05-01** Check-ins contam só confirmados com check-in, e eles continuam em Confirmados (F05 → F07, R12).
- [ ] **X-F07-F06-01** Depois do cancelamento: Confirmados 0, Pendentes 0, Vagas 0, Receita R$ 0,00 e Estornados igual aos confirmados que havia; estorno nunca entra na receita (F06 → F07, R11, R12).
