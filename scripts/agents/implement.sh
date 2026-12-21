#!/bin/zsh
# Implementador: sessão claude -p nova, na worktree da feature. Commita na branch; não faz push nem PR.
# uso: scripts/agents/implement.sh <dir-da-worktree> <F0x> [instrução extra, ex.: "corrigir conforme evals/eval-...md"]
set -eu
DIR="$1"; FID="$2"; EXTRA="${3:-}"
HERE=$(cd "$(dirname "$0")" && pwd)
LOGS="$HERE/../../.agent-logs"; mkdir -p "$LOGS"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
cd "$DIR"
claude -p "Você é o IMPLEMENTADOR da feature $FID do projeto Catraca. Siga AGENTS.md e docs/process/implementer.md.
Leia docs/PRD.md e a pasta docs/features/$FID-*/ (spec.md, plan.md, contract.md). Implemente conforme o plano, com testes,
um commit por etapa (git add + git commit; nunca push). Rode ./scripts/gates.sh até ficar verde e exercite cada item do
contrato uma vez contra ./scripts/up.sh (porta do .env.local deste checkout), depois ./scripts/down.sh.
Execução sem interação: não use AskUserQuestion. Não edite docs/prd_progress.json, docs/PRD.md, o contrato nem relatórios.
$EXTRA" \
  --output-format json --strict-mcp-config --mcp-config "$HERE/mcp.json" \
  --permission-mode acceptEdits \
  --allowedTools "Read" "Glob" "Grep" "Edit" "Write" "Task" "TodoWrite" "mcp__context7" \
     "Bash(./scripts/up.sh:*)" "Bash(./scripts/down.sh:*)" "Bash(./scripts/gates.sh:*)" "Bash(node scripts/check-traceability.mjs:*)" "Bash(node scripts/check-reports.mjs:*)" \
     "Bash(docker compose:*)" "Bash(docker ps:*)" "Bash(docker logs:*)" "Bash(docker run:*)" \
     "Bash(curl:*)" "Bash(seq:*)" "Bash(xargs:*)" "Bash(sort:*)" "Bash(uniq:*)" "Bash(sleep:*)" "Bash(date:*)" \
     "Bash(git add:*)" "Bash(git commit:*)" "Bash(git status:*)" "Bash(git diff:*)" "Bash(git log:*)" "Bash(git show:*)" \
     "Bash(ls:*)" "Bash(cat:*)" "Bash(head:*)" "Bash(tail:*)" "Bash(wc:*)" "Bash(grep:*)" "Bash(find:*)" "Bash(mkdir:*)" \
  --disallowedTools "Bash(git push:*)" "Bash(git reset:*)" "Bash(git checkout:*)" "Bash(git rebase:*)" "Bash(rm:*)" "Bash(npm:*)" "Bash(npx:*)" "AskUserQuestion" \
  > "$LOGS/impl-$FID-$STAMP.json" 2> "$LOGS/impl-$FID-$STAMP.err"
python3 -c "import json,sys;d=json.load(open('$LOGS/impl-$FID-$STAMP.json'));print(d.get('subtype'),d.get('num_turns'),d.get('session_id'));open('$LOGS/impl-$FID-$STAMP.md','w').write(d.get('result',''))"
