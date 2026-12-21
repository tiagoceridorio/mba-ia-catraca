#!/bin/zsh
# Spec Writer: sessão claude -p nova que escreve spec.md, plan.md e contract.md de uma feature a partir do PRD.
# uso: scripts/agents/spec.sh <F0x> <slug> [instrução extra]
set -eu
FID="$1"; SLUG="$2"; EXTRA="${3:-}"
ROOT=$(git rev-parse --show-toplevel); HERE="$ROOT/scripts/agents"
LOGS="$ROOT/.agent-logs"; mkdir -p "$LOGS"; STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FDIR="docs/features/$FID-$SLUG"; mkdir -p "$ROOT/$FDIR"
cd "$ROOT"
claude -p "Você é o SPEC WRITER do projeto Catraca. Escreva $FDIR/spec.md, $FDIR/plan.md e $FDIR/contract.md para a feature
$FID do docs/PRD.md, seguindo docs/process/spec-writer.md à risca. Leia antes AGENTS.md, docs/brief.md, docs/PRD.md, o código
atual em src/ e tests/, e as pastas das features anteriores em docs/features/ (para reaproveitar nomes, rotas e tabelas já
decididos). Ao terminar, rode node scripts/check-traceability.mjs: o contrato precisa cobrir todos os critérios $FID-AC-* e os
cross-feature em que $FID é a consumidora. Não escreva código. Sem interação: não use AskUserQuestion.
$EXTRA" \
  --output-format json --strict-mcp-config --mcp-config "$HERE/mcp.json" --permission-mode acceptEdits \
  --allowedTools "Read" "Glob" "Grep" "Write($FDIR/**)" "Edit($FDIR/**)" "mcp__context7" "Bash(node scripts/check-traceability.mjs:*)" "Bash(ls:*)" "Bash(cat:*)" "Bash(git log:*)" \
  --disallowedTools "AskUserQuestion" "Bash(git add:*)" "Bash(git commit:*)" "Bash(rm:*)" \
  > "$LOGS/spec-$FID-$STAMP.json" 2> "$LOGS/spec-$FID-$STAMP.err"
python3 -c "import json;d=json.load(open('$LOGS/spec-$FID-$STAMP.json'));print(d.get('subtype'),d.get('num_turns'));print(d.get('result','')[:1500])"
