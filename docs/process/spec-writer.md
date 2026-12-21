# Como escrever spec, plano e contrato (Spec Writer)

Três arquivos por feature em `docs/features/F0x-<slug>/`, escritos juntos a partir do PRD.

## spec.md — decisões técnicas
1. Visão técnica · 2. Impacto na arquitetura (o que consome e provê, nomes exatos de funções, rotas e tabelas) ·
3. Decisões técnicas (cada uma com o porquê e a alternativa descartada) · 4. Componentes (arquivos em
`src/features/f0x-*/`, migração `0x0_*.sql`) · 5. Contratos HTTP (método, rota, entrada, saída, status, mensagens
exatas) · 6. Modelo de dados (DDL) · 7. Estratégia de testes (o que cada `tests/f0x-*.test.ts` prova, incluindo os
cross-feature). Respeite as regras de AGENTS.md (pasta própria, prefixo da migração, slots da página de gestão).

## plan.md — etapas
`# Plano: F0x <Nome>`, `**Pré-requisitos:**`, depois `### Etapa N: <nome>` com itens numerados de 1 a 3 frases.
Cada etapa termina num estado com gates verdes e vira um commit. Sem estimativa de tempo; sem estado de execução.

## contract.md — o que o avaliador exercita
```
# Contract: F0x <Nome>
## Prerequisites        (serviços, estado persistente da seed, configuração; cada um com "Used by: <itens>")
## Quality gates        (- **gates** — `./scripts/gates.sh` — sai 0 e imprime GATES: OK)
## Coverage Manifest    (| Critério | Itens | — um critério do PRD por linha, com o ID em negrito e os IDs de item em `crase`)
## <Superfície>         (HTTP API, UI (HTML do servidor), Worker, Service, E2E — nessa ordem)
### <Capacidade>
#### `<SUP>-<CAP>-<NN>` — rótulo
- given: ...
- when: comando exato (curl com -c/-b para cookies; $WEB = http://localhost:$CATRACA_PORT)
- then:
  - status, corpo, trecho exato do HTML ou linha do banco esperados
```
Regras: cada critério `F0x-AC-*` e cada cross-feature `X-F0x-*` (em que esta feature é a consumidora) aparece no
Coverage Manifest com pelo menos um item. Os comandos precisam rodar como escritos, no host, só com Docker, curl, git e
Node (sem jq; para extrair um valor use `node -e` ou `docker compose exec db psql`). Consulta ao banco:
`docker compose -p $CATRACA_PROJECT exec -T db psql -U catraca -d catraca -Atc "<sql>"` (o projeto vem do `.env.local`;
o avaliador roda `. scripts/env.sh` antes). Tempos do gateway são reais: diga quanto esperar. Nada de item que dependa
de mudar relógio, seed ou código.
