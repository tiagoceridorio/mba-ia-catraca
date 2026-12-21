#!/bin/zsh
# Avaliador: sessão claude -p nova, de contexto vazio, numa worktree destacada no commit avaliado, com projeto
# Compose e porta próprios. Só pode escrever o relatório da feature. Não commita: o orquestrador commita o arquivo.
# Roda como o corretor: projeto Compose "catraca", porta 8080, banco limpo. Uma avaliação por vez.
# uso: scripts/agents/evaluate.sh <commit> <F0x>
set -eu
SHA=$(git rev-parse "$1"); FID="$2"; PORT=8080
ROOT=$(git rev-parse --show-toplevel)
HERE="$ROOT/scripts/agents"
LOGS="$ROOT/.agent-logs"; mkdir -p "$LOGS"
STAMP=$(date -u +%Y%m%dT%H%MZ)
LOWER=$(echo "$FID" | tr 'A-Z' 'a-z')
DIR="$ROOT/.worktrees/eval-$LOWER-$STAMP"
git -C "$ROOT" worktree add --detach "$DIR" "$SHA" >/dev/null
FDIR=$(cd "$DIR" && ls -d docs/features/$FID-*)
REPORT="$FDIR/evals/eval-$STAMP.md"
mkdir -p "$DIR/$FDIR/evals"
cd "$DIR"
claude -p "Você é o AVALIADOR independente da feature $FID do projeto Catraca. Você não implementou nada e não conhece a
conversa de quem implementou. Siga à risca docs/process/evaluator.md. Commit avaliado: $SHA (esta árvore). Seu ambiente:
projeto Compose catraca, http://localhost:8080, como o corretor. Comece por ./scripts/down.sh --clean (banco limpo) e
./scripts/up.sh; termine com ./scripts/down.sh --clean. Avalie cada item de $FDIR/contract.md e grave o relatório em $REPORT no formato de
docs/process/eval-report-template.md. Data de hoje: $(date -u +%Y-%m-%dT%H:%MZ). Ferramenta: Claude Code $(claude --version | cut -d' ' -f1),
sessão claude -p nova. Registre no campo Modelo o id do modelo que você é.
Não altere nenhum outro arquivo, não altere o ambiente para um item passar, não faça commit. Sem interação: não use
AskUserQuestion. Ao final, derrube o ambiente com ./scripts/down.sh e responda só com o veredito geral e a contagem." \
  --output-format json --strict-mcp-config --mcp-config "$HERE/mcp.json" \
  --permission-mode acceptEdits \
  --allowedTools "Read" "Glob" "Grep" "Write($FDIR/evals/**)" "TodoWrite" \
     "Bash(./scripts/up.sh:*)" "Bash(./scripts/down.sh:*)" "Bash(./scripts/gates.sh:*)" \
     "Bash(docker compose:*)" "Bash(docker ps:*)" "Bash(docker logs:*)" \
     "Bash(curl:*)" "Bash(seq:*)" "Bash(xargs:*)" "Bash(sort:*)" "Bash(uniq:*)" "Bash(sleep:*)" "Bash(date:*)" "Bash(jq:*)" \
     "Bash(git status:*)" "Bash(git log:*)" "Bash(git rev-parse:*)" "Bash(ls:*)" "Bash(cat:*)" "Bash(head:*)" "Bash(tail:*)" "Bash(grep:*)" "Bash(wc:*)" \
  --disallowedTools "Edit" "Bash(git add:*)" "Bash(git commit:*)" "Bash(git push:*)" "Bash(git checkout:*)" "Bash(rm:*)" "Bash(npm:*)" "Bash(npx:*)" "AskUserQuestion" \
  > "$LOGS/eval-$FID-$STAMP.json" 2> "$LOGS/eval-$FID-$STAMP.err"
python3 -c "import json;d=json.load(open('$LOGS/eval-$FID-$STAMP.json'));print(d.get('subtype'),d.get('num_turns'),d.get('session_id'));print(d.get('result',''))"
# A contagem não depende do modelo: o script confere e, se não bater, devolve ao mesmo avaliador antes do commit.
SID=$(python3 -c "import json;print(json.load(open('$LOGS/eval-$FID-$STAMP.json')).get('session_id',''))")
for TENTATIVA in 1 2; do
  MSG=$(node "$ROOT/scripts/agents/eval-count.mjs" "$DIR/$REPORT" "$DIR/$FDIR/contract.md") && break
  echo "contagem: $MSG"
  claude -p --resume "$SID" "Conferência automática do relatório: $MSG Corrija só a linha **Itens:** do relatório $REPORT (reescreva o arquivo com Write, mudando apenas essa linha) e responda só «corrigido»." \
    --output-format json --permission-mode acceptEdits --allowedTools "Read" "Write($FDIR/evals/**)" \
    --disallowedTools "Edit" "Bash" "AskUserQuestion" > "$LOGS/eval-$FID-$STAMP-contagem$TENTATIVA.json" 2>&1
done
node "$ROOT/scripts/agents/eval-count.mjs" "$DIR/$REPORT" "$DIR/$FDIR/contract.md" || { echo "AVALIAÇÃO COM CONTAGEM INCONSISTENTE"; exit 5; }
echo "relatório: $DIR/$REPORT"
