# Catraca

MVP de venda de ingressos para eventos pequenos, construído em modo agente (desafio do MBA em IA da Full Cycle).
Em construção: este README ganha as seções completas (como rodar, endereços, credenciais, mapa, decisões) ao final.

- Agentes: comece por [AGENTS.md](AGENTS.md).
- Produto: [docs/brief.md](docs/brief.md) · PRD: [docs/PRD.md](docs/PRD.md) · Estado: [docs/prd_progress.json](docs/prd_progress.json).

## Credenciais

Contas de demonstração criadas pela seed a cada subida (`./scripts/up.sh`), sem duplicar. Não são segredos.

| Conta | Nome | E-mail | Senha | Papel |
|---|---|---|---|---|
| Organizador A | Organizador A | `org.a@example.com` | `catraca-org-a` | organizador |
| Organizador B | Organizador B | `org.b@example.com` | `catraca-org-b` | organizador |
| Participante | Participante Demo | `participante@example.com` | `catraca-participante` | participante |

Participantes novos se cadastram em `/signup`; organizador só existe pela seed. Entrar: `/login`.

## API de parceiros

JSON sobre HTTP, contrato fixo do brief. Toda rota exige o cabeçalho `X-Api-Key` com a chave de parceiro; sem ela, com
valor vazio ou diferente, a resposta é `401 {"error":"unauthorized"}`.

- Chave de desenvolvimento: `catraca-parceiro-dev` (variável `PARTNER_API_KEY`, padrão do `compose.yaml`). Não é
  segredo; em outro ambiente, troque a variável.
- Só o cabeçalho vale (nem `?apiKey=` nem `Authorization: Bearer`).

| Rota | Sucesso | Erros |
|---|---|---|
| `GET /api/partner/events` | 200, eventos publicados: `[{"id","name","startsAt","priceCents","availableSeats"}]` | 401 |
| `POST /api/partner/events/{eventId}/purchases` com `{"buyerEmail","cardNumber"}` | 202 `{"ticketId","code","status":"pending"}` | 401, 422 `invalid_request`, 404 `event_not_available`, 409 `sold_out` |
| `GET /api/partner/tickets/{ticketId}` | 200 `{"ticketId","code","eventId","status","checkedIn"}` | 401, 404 `ticket_not_found` |

A compra responde na hora com `pending`; o gateway simulado confirma ou recusa depois (consulte o ingresso).

```sh
curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/events
curl -s -H "X-Api-Key: catraca-parceiro-dev" -H "Content-Type: application/json" -d '{"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}' http://localhost:8080/api/partner/events/<eventId>/purchases
curl -s -H "X-Api-Key: catraca-parceiro-dev" http://localhost:8080/api/partner/tickets/<ticketId>
```
