#!/bin/sh
# Derruba tudo que up.sh e gates.sh subiram neste checkout. --clean apaga também o banco (volume).
set -eu
. "$(dirname "$0")/env.sh"
VOLUMES=""
[ "${1:-}" = "--clean" ] && VOLUMES="--volumes"
docker compose -p "$CATRACA_PROJECT" down --remove-orphans $VOLUMES
docker compose -p "$CATRACA_PROJECT-gates" -f compose.yaml -f compose.gates.yaml --profile gates down --remove-orphans --volumes >/dev/null 2>&1 || true
echo "Catraca derrubada (projeto $CATRACA_PROJECT)."
