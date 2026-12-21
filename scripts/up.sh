#!/bin/sh
# Sobe tudo (banco, app, worker), aplica as migrações e carrega a seed. Idempotente.
set -eu
. "$(dirname "$0")/env.sh"
docker compose -p "$CATRACA_PROJECT" up -d --build --wait
echo ""
echo "Catraca no ar."
echo "  WEB: http://localhost:$CATRACA_PORT"
echo "  API: http://localhost:$CATRACA_PORT/api/partner"
echo "  Credenciais da seed e chave de parceiro: README.md, seção Credenciais."
