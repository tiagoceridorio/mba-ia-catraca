# Plano: F07 Painel

**Pré-requisitos:** F01–F06 integradas no `main` (`availableSeats`, `formatCents` e a página de gestão chamando
`managementSections()`; tabela `tickets` e worker do gateway; API de parceiros com a chave `catraca-parceiro-dev`; rotas
de check-in e de cancelamento; `countCheckIns` e `countRefunded`); contas da seed `org.a@example.com`,
`org.b@example.com` e `participante@example.com`; ler [spec.md](spec.md) e [contract.md](contract.md). Trabalho só em
`src/features/f07-dashboard/` e `tests/f07-*.test.ts`, sem migração. Tudo roda em container; verificar com
`./scripts/gates.sh`.

### Etapa 1: Modelo puro do painel
1. Criar `src/features/f07-dashboard/model.ts` com `DashboardNumbers`, `DashboardItem`, `DASHBOARD_SECTION_ID` e
   `dashboardItems(numbers, formatMoney)`, com ids, rótulos e ordem da seção 5 da spec. Nada de `config`, `pool` ou
   importação de outra feature em tempo de execução.
2. Criar `tests/f07-units.test.ts` com os casos de unidade da seção 7 da spec.

### Etapa 2: Consulta e seção na página de gestão
1. Criar `repo.ts` com `loadDashboard(db, organizerId, eventId)`: a consulta única da seção 6 da spec, com filtro de
   dono, e `availableSeats` da F02 sobre pendentes + confirmados. A receita fica em `bigint`, sem conversão para `int`.
2. Criar `views.ts` (`dashboardSectionHtml`, um elemento por linha) e `section.ts` (`dashboardSection`, `id: 'painel'`,
   `order: 10`, vazia quando `loadDashboard` devolve `null`).
3. Registrar `managementSections: [dashboardSection]` em `index.ts` e reexportar a API pública da seção 2 da spec.
4. Criar `tests/f07-dashboard.test.ts` com F07-AC-01, F07-AC-02, F07-AC-03 e X-F07-F02-01 da seção 7 da spec.

### Etapa 3: Encontros com compra, API, check-in e cancelamento
1. Adicionar ao `tests/f07-dashboard.test.ts` X-F07-F03-01, X-F07-F04-01, X-F07-F04-02, X-F07-F05-01 e X-F07-F06-01,
   com o worker real aplicando as respostas do gateway.
2. Adicionar os dois testes de coerência sob concorrência: leituras durante 30 compras simultâneas em lotação 5 e
   leituras durante o cancelamento.
3. Exercitar cada item do `contract.md` contra `./scripts/up.sh`, com os tempos reais do gateway. Repetir os itens das
   features anteriores que leem a página de gestão (`UI-MANAGE-01` da F02, `UI-SECTION-01` da F05, `UI-SECTION-01` e
   `UI-CANCEL-01` da F06), que precisam continuar passando com a seção nova.
