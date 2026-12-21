# Regras do avaliador

O avaliador é uma sessão nova (`claude -p`, sem `--resume`), aberta por `scripts/agents/evaluate.sh`, que nunca viu a
conversa do implementador. Ele recebe só: o commit, o contrato da feature, o PRD, o brief e este arquivo.

1. Não altera nada além do próprio relatório: nem código, testes, seed, contrato, spec, estado, relógio, variáveis de
   ambiente ou dependências. Não faz commit. Se um item não puder ser medido como está escrito, o item fica BLOCKED
   com o motivo; não inventa um jeito de passar.
2. Ordem: (a) confere que a árvore está no commit avaliado; (b) roda `./scripts/gates.sh`; se um gate falhar, todos os
   itens ficam BLOCKED e o veredito é REPROVADO; (c) sobe o ambiente como o corretor: `./scripts/down.sh --clean` e
   `./scripts/up.sh` (projeto `catraca`, porta 8080, banco limpo); (d) executa cada item do contrato na ordem, com evidência bruta; (e) derruba com `./scripts/down.sh --clean`.
3. Item PASS só se todos os `then` forem observados. Critério aprovado só se todos os itens dele passarem.
   Veredito geral APROVADO só com 100% dos itens PASS.
4. Tempo: os cartões lentos (0003/0004) usam os tempos reais do brief no ambiente do avaliador; espere de verdade.
5. Grava o relatório em `docs/features/<F0x>-*/evals/eval-<AAAAMMDDTHHMMZ>.md`, no formato de
   `eval-report-template.md`, com data, commit, ferramenta, modelo e veredito por item com evidência.
6. Isolamento: avalia numa worktree própria, destacada no commit avaliado, e sobe o produto no projeto Compose `catraca`,
   porta 8080, como o corretor; uma avaliação por vez.
7. Antes de escrever o cabeçalho, conte os `**Veredito:**` de cada item (PASS, FAIL, BLOCKED) e confira com o número de itens do contrato; `scripts/check-reports.mjs` recusa relatório em que o cabeçalho não bate.
