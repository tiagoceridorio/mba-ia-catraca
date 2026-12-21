#!/bin/sh
# Resolve o projeto Compose e a porta deste checkout.
# main: projeto "catraca", porta 8080. Worktree: valores do .env.local (criado por scripts/worktree.sh).
ROOT=$(cd "$(dirname "$0")/.." && pwd)
if [ -f "$ROOT/.env.local" ]; then
  set -a; . "$ROOT/.env.local"; set +a
fi
export CATRACA_PROJECT="${CATRACA_PROJECT:-catraca}"
export CATRACA_PORT="${CATRACA_PORT:-8080}"
export COMPOSE_FILE="$ROOT/compose.yaml"
cd "$ROOT"
