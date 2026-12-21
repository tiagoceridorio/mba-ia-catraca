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
Coverage Manifest com pelo menos um item.

**Comandos do contrato** — o avaliador roda com permissões restritas e o produto como o corretor sobe:
- endereço literal `http://localhost:8080` e projeto Compose `catraca` (o avaliador sobe com banco limpo);
- **sem** variáveis de shell (`$S`, `$WEB`), **sem** `$(...)`, **sem** `&`, **sem** `node -e`, **sem** `jq`; um comando
  por linha; valores fixos (e-mails como `ana.f01@example.com`; o banco começa limpo, então não colidem);
- permitidos: `curl` (com `-c`/`-b` em `/tmp/<feature>-*.jar`, `-w`, `-o`, `--parallel --parallel-max N` para
  simultaneidade, globbing de URL `[1-30]`), `grep`, `sort`, `uniq`, `head`, `tail`, `wc`, `cat`, `seq | xargs -P`,
  `sleep`, e consulta ao banco com `docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "<sql>"`;
- valor gerado (id, código) que outro passo precisa: o passo seguinte o obtém por consulta SQL ou por `grep -o` na
  resposta salva em arquivo, e o item diz ao avaliador para copiar o valor literal no comando seguinte;
- tempos do gateway são reais: diga quanto esperar (`sleep N`). Nada de item que dependa de mudar relógio, seed ou código.
