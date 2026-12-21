# Como implementar uma feature

O implementador é uma sessão `claude -p` aberta por `scripts/agents/implement.sh` na worktree/branch da feature.

1. Leia `AGENTS.md`, o PRD, e a pasta `docs/features/<F0x>-*/` (spec, plano, contrato). O contrato vence em
   comportamento observável; a spec vence em estrutura interna.
2. Siga o plano em etapas; um commit por etapa (`feat(F0x): ...`), autor do repositório, sem `Co-Authored-By`.
3. Antes de declarar pronto: `./scripts/gates.sh` verde, e cada item do contrato exercitado uma vez contra
   `./scripts/up.sh`, porque o avaliador roda os comandos como estão escritos.
4. Não avalie o próprio trabalho: ao fim, escreva só um resumo do que fez e do que ficou de fora. Não edite
   `docs/prd_progress.json`, o PRD, o contrato nem relatórios de avaliação.
5. Correção depois de uma reprovação: leia o relatório mais recente, corrija só os itens reprovados e o que eles
   revelam, com teste de regressão, e rode os gates de novo.
