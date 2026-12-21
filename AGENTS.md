# AGENTS.md — porta de entrada dos agentes

Catraca: venda de ingressos para eventos pequenos. Produto: [docs/brief.md](docs/brief.md). O quê: [docs/PRD.md](docs/PRD.md).
Estado do projeto: [docs/prd_progress.json](docs/prd_progress.json). O `CLAUDE.md` é um link para este arquivo.

## Comandos (só Docker, Git e Node no host)
- Subir tudo, com migrações e seed: `./scripts/up.sh` (main: http://localhost:8080; worktree: porta do `.env.local`).
- Derrubar tudo que a subida e os gates iniciaram: `./scripts/down.sh` (`--clean` apaga também o banco).
- Gates: `./scripts/gates.sh` — rastreabilidade, relatórios/estado, typecheck e testes num projeto Compose efêmero.
- Worktree de feature (wave paralela): `./scripts/worktree.sh F04 api-parceiros 8084`.
- Nunca rode `npm`, `node dist/...` ou o servidor no host: tudo de produto roda em container. Node no host só para os
  scripts `scripts/*.mjs`.
- Os scripts de agente (`scripts/agents/*.sh`) usam também `claude` e `python3` no host; subir, derrubar e gates não.

## Mapa dos artefatos
| O quê | Onde |
|---|---|
| Brief (R01–R13, gateway, API fixa) | `docs/brief.md` |
| PRD (features, provê/consome, grafo, waves, critérios, fora de escopo) | `docs/PRD.md` |
| Estado (status e relatório mais recente de cada feature) | `docs/prd_progress.json` |
| Spec, plano e contrato da feature | `docs/features/F0x-<slug>/{spec,plan,contract}.md` |
| Relatórios de avaliação (um arquivo novo por rodada, nunca editado) | `docs/features/F0x-<slug>/evals/eval-<AAAAMMDDTHHMMZ>.md` |
| Modelo do relatório e regras do avaliador | `docs/process/eval-report-template.md`, `docs/process/evaluator.md` |
| Como implementar uma feature | `docs/process/implementer.md` |

## Regras do projeto
- Código: TypeScript estrito, Fastify, `pg` com SQL explícito, HTML do servidor (sem framework de front).
  `process.env` só em `src/config.ts`.
- Cada feature mexe só na própria pasta `src/features/f0x-*/`, nos próprios testes `tests/f0x-*.test.ts` e nas
  próprias migrações `src/db/migrations/0x0_*.sql` (F01 = 010, F02 = 020, ...). O registro `src/features/index.ts` já
  lista todas as features: não edite. Mudança fora disso (fundação ou outra feature) só se o plano da feature disser e
  justificar.
- A página de gestão (F02) é composta de seções (`ManagementSection`) que F05, F06 e F07 registram no próprio módulo.
- Dinheiro em centavos inteiros (`price_cents`); reais só na borda (formulário e tela).
- Lotação (R07): a compra trava a linha do evento (`SELECT ... FOR UPDATE`) e conta pendentes + confirmados na mesma
  transação. Edição de lotação e cancelamento travam a mesma linha primeiro (ordem evento → ingressos).
- Gateway: a compra grava `payment_due_at` e o resultado sorteado; o worker aplica com transição condicional
  (`WHERE status = 'pending'`). Nada de `setTimeout` para resposta do gateway.
- Toda regra nova tem teste em `tests/`; os testes rodam pelos gates contra o app e o banco do projeto efêmero
  (`APP_URL`, `DATABASE_URL`).
- Mensagens da interface exatamente como no brief (check-in, «Ingressos esgotados»).
- Quem implementa não avalia. O avaliador não altera código, ambiente, relógio, seed nem contrato.
- Nunca commitar `.env`, `.env.local`, chaves ou tokens.
