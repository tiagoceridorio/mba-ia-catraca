#!/bin/sh
# Cria a worktree de uma feature com projeto Compose e porta próprios (para a wave paralela).
# uso: scripts/worktree.sh F04 api-parceiros 8084
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
FID="$1"; SLUG="$2"; PORT="$3"
DIR="$ROOT/.worktrees/$FID-$SLUG"
git -C "$ROOT" worktree add -b "feat/$FID-$SLUG" "$DIR" main
LOWER=$(echo "$FID" | tr 'A-Z' 'a-z')
printf 'CATRACA_PROJECT=catraca-%s\nCATRACA_PORT=%s\n' "$LOWER" "$PORT" > "$DIR/.env.local"
echo "$DIR (projeto catraca-$LOWER, porta $PORT)"
