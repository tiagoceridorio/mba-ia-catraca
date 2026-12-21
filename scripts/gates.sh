#!/bin/sh
# Todos os gates do projeto num comando. Sai com erro se qualquer um falhar.
#  1. rastreabilidade PRD -> contratos (Node no host, só leitura)
#  2. relatórios de avaliação e arquivo de estado (Node + git no host, só leitura)
#  3. typecheck + testes automatizados (unitários, integração, rajada de R07) num projeto Compose
#     efêmero, com banco em tmpfs e sem porta no host; derrubado ao final, passe ou falhe.
set -u
. "$(dirname "$0")/env.sh"
G="$CATRACA_PROJECT-gates"
DC="docker compose -p $G -f compose.yaml -f compose.gates.yaml --profile gates"
falhou=0

echo "== gate: rastreabilidade"
node scripts/check-traceability.mjs || falhou=1
echo "== gate: relatórios e estado"
node scripts/check-reports.mjs || falhou=1

echo "== gate: typecheck e testes (projeto $G)"
cleanup() { $DC down --remove-orphans --volumes >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
cleanup
if $DC up -d --build --wait db app worker; then
  $DC run --rm --build tests || falhou=1
else
  echo "não subiu o ambiente dos gates"; $DC logs --tail 80; falhou=1
fi

if [ "$falhou" -ne 0 ]; then echo "GATES: FALHOU"; exit 1; fi
echo "GATES: OK"
