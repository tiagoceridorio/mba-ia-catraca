# Spec: F01 Contas e acesso

Fonte: [PRD §6 F01](../../PRD.md), critérios F01-AC-01…05; regra R13 do [brief](../../brief.md).

## 1. Visão técnica

F01 cria as contas (participante por cadastro, organizador só pela seed), a sessão por cookie guardada no banco e as
guardas de rota que todas as outras features usam. Ela não consome nada; é a primeira wave (W1). O que ela entrega
precisa ser estável, porque F02, F03, F05, F06 e F07 importam as guardas, e F02, F03 e F04 encontram as contas da seed
pelo e-mail.

Fluxos:
- `GET /signup` → formulário; `POST /signup` cria um **participante**, abre a sessão e redireciona para a vitrine `/`.
- `GET /login` → formulário; `POST /login` abre a sessão; participante → `/`, organizador → `/organizer/events`.
- `POST /logout` apaga a sessão no banco e o cookie; redireciona para `/`.
- `GET /me` («Minha conta») mostra nome, e-mail e perfil de quem está logado; é a página observável de «já entrou».
- Qualquer `/organizer` ou `/organizer/*` sem rota própria passa pela guarda de organizador (visitante → `/login`,
  participante → 403 «Acesso restrito a organizadores», organizador → 404).

## 2. Impacto na arquitetura

### Consome
Nada de outras features. Da fundação: `pool`/`Db`/`Tx` (`src/db/pool.ts`), `layout`/`esc`/`LayoutUser`
(`src/http/html.ts`), `FeatureModule` (`src/features/types.ts`), `@fastify/cookie` e `@fastify/formbody` já registrados em
`src/app.ts`, extensão `pgcrypto` (`000_foundation.sql`) para `gen_random_uuid()`.

### Provê (API pública, tudo exportado de `src/features/f01-accounts/index.ts`)
| Nome | Assinatura | Usado por |
|---|---|---|
| `Role` | `'participant' \| 'organizer'` | todas |
| `SessionUser` | `{ id: string; name: string; email: string; role: Role }` (compatível com `LayoutUser`) | todas |
| `getSessionUser` | `(request: FastifyRequest) => Promise<SessionUser \| null>` — lê o cookie e o banco, memoizado por requisição | F02, F03 (vitrine com nav), F05–F07 |
| `requireUser` | hook de rota `onRequest`: visitante → 302 `/login` | F01 (`/me`) |
| `requireOrganizer` | hook de rota `onRequest`: visitante → 302 `/login`; participante → 403 «Acesso restrito a organizadores» | F02, F05, F06, F07 |
| `requireParticipant` | hook de rota `onRequest`: visitante → 302 `/login`; organizador → 403 «Acesso restrito a participantes» | F03 |
| `sessionUser` | `(request: FastifyRequest) => SessionUser` — síncrono, depois de uma guarda; lança erro se nenhuma guarda rodou | F02, F03, F05, F06, F07 |
| `SEED_ACCOUNTS` | `{ organizerA, organizerB, participant }`, cada um `{ name, email, password, role }` | F02, F03, F04 (seeds acham o dono pelo e-mail) |
| `normalizeEmail` / `isValidEmail` | `(raw: string) => string` / `(email: string) => boolean` | F04 (`buyerEmail`), F03 |
| `SESSION_COOKIE` | `'catraca_session'` | testes de outras features |

Uso esperado numa feature consumidora:
```ts
import { requireOrganizer, sessionUser } from '../f01-accounts/index.js';
app.get('/organizer/events', { onRequest: requireOrganizer }, async (request) => {
  const organizer = sessionUser(request); // { id, name, email, role: 'organizer' }
  ...
});
```
A guarda vai em `onRequest` (não em `preHandler`) para rodar antes do parse e da validação do corpo: um visitante que
faz POST incompleto numa rota da área recebe 302 `/login`, não 400/422. O cookie já está disponível nesse ponto, porque
o `@fastify/cookie` é registrado na raiz e seus hooks rodam antes dos hooks da rota.

### Rotas
`GET /signup`, `POST /signup`, `GET /login`, `POST /login`, `POST /logout`, `GET /me`, `GET|POST /organizer`,
`GET|POST /organizer/*` (rede de segurança, ver D5).

### Tabelas
`users`, `sessions` (migração `010_accounts.sql`). F02 referencia `users(id)` em `events.organizer_id`.

### Fora da pasta da feature (justificado)
- `README.md`, seção «Credenciais»: o brief e o F01-AC-04 exigem que as credenciais da seed estejam no README; o
  `scripts/up.sh` já aponta para essa seção. F01 cria a seção com as três contas (a chave de parceiro é da F04).

## 3. Decisões técnicas

**D1. Sessão no banco (tabela `sessions`), cookie com token opaco.** O cookie `catraca_session` leva 32 bytes
aleatórios em base64url; o banco guarda só o SHA-256 do token. Logout apaga a linha, então um cookie copiado antes do
logout deixa de valer (F01-AC-03 «logout encerra a sessão»). *Descartado:* cookie assinado com o id do usuário
(`@fastify/cookie` com `signed`) — não dá para invalidar no logout sem lista negra.

**D2. Cookie `HttpOnly; SameSite=Lax; Path=/; Max-Age=604800` (7 dias), sem `Secure`.** `Lax` bloqueia POST
entre sites (logout/forms sem token CSRF); sem `Secure` porque o produto roda em `http://localhost`. *Descartado:* token
CSRF por formulário — custo sem ganho no escopo do MVP com `Lax`.

**D3. Senha com `scrypt` do `node:crypto`** (N=16384, r=8, p=1, sal de 16 bytes, chave de 64 bytes), guardada como
`scrypt$16384$8$1$<sal base64>$<hash base64>`; verificação com `timingSafeEqual`. Login com e-mail inexistente também
roda o scrypt contra um hash fixo, para o tempo não revelar se o e-mail existe. *Descartado:* bcrypt/argon2 — dependência
nativa nova, e o PRD pede scrypt.

**D4. E-mail normalizado na borda (`trim` + `toLowerCase`) e `UNIQUE` na coluna, com `CHECK (email = lower(email))`.**
Unicidade sem diferenciar caixa (F01-AC-02) vira uma restrição simples; cadastro simultâneo com o mesmo e-mail cai no
`23505` e vira «E-mail já cadastrado». *Descartado:* `citext` (extensão a mais) e índice funcional `lower(email)` (toda
consulta teria de lembrar do `lower`).

**D5. Guarda da área do organizador em duas camadas.** (a) Cada rota `/organizer/...` de F02/F05/F06/F07 declara
`onRequest: requireOrganizer`. (b) F01 registra `GET|POST /organizer` e `GET|POST /organizer/*` com `requireOrganizer`
e resposta 404 para organizador: qualquer endereço da área sem rota própria (incluindo, antes da F02, o próprio
`/organizer/events`) continua protegido. O roteador do Fastify é global e prefere rota estática e paramétrica à curinga,
então as rotas da F02 vencem sem conflito. *Descartado:* hook `onRequest` global — `src/app.ts` registra cada feature num
escopo encapsulado (o hook só valeria para rotas da F01) e `fastify-plugin` não é dependência; editar `app.ts` fugiria
da pasta da feature sem necessidade.

**D6. Visitante vai para `/login` exatamente, sem `?next=`.** O PRD diz «vai para `/login`»; depois do login o destino
é fixo pelo papel. *Descartado:* `next` — exige validar contra redirecionamento aberto e não é pedido.

**D7. Status HTTP das páginas de formulário:** sucesso → 303 (POST/redirect/GET); campo faltando ou inválido → 422 com o
formulário de volta e mensagem por campo; e-mail repetido → 409; credenciais erradas → 401; guardas → 302 (visitante) e
403 (papel errado). Os valores digitados voltam no formulário (escapados com `esc`), nunca a senha.

**D8. Lógica pura separada do banco e do `config`.** `password.ts`, `validation.ts` e `access.ts` não importam
`config.ts` nem `pool.ts`: o container `tests` dos gates não tem `SESSION_SECRET`, então só módulos puros podem ser
importados pelos testes. A decisão da guarda é a função pura `decideAccess(user, required)`; os hooks só a
aplicam. *Descartado:* testar as guardas montando um Fastify dentro do teste — puxaria `config.ts` e falharia.

**D9. Ids `UUID` (`gen_random_uuid()`).** Usuário não aparece na API de parceiros; UUID evita gerador próprio.

**D10. Seed idempotente com `INSERT ... ON CONFLICT (email) DO NOTHING`.** Rodar de novo não duplica nem dá erro, e não
sobrescreve a senha de quem já existe. Contas fixas em `SEED_ACCOUNTS`:

| Conta | Nome | E-mail | Senha | Papel |
|---|---|---|---|---|
| `organizerA` | Organizador A | `org.a@example.com` | `catraca-org-a` | `organizer` |
| `organizerB` | Organizador B | `org.b@example.com` | `catraca-org-b` | `organizer` |
| `participant` | Participante Demo | `participante@example.com` | `catraca-participante` | `participant` |

São credenciais de demonstração exigidas pelo brief (documentadas no README), não segredos.

**D11. Organizador não se cadastra.** `POST /signup` sempre grava `role = 'participant'`; qualquer campo `role` enviado é
ignorado. Não existe rota de cadastro de organizador.

**D12. Limpeza de sessões vencidas no login** (`DELETE FROM sessions WHERE expires_at < now()`), sem job de fundo.

## 4. Componentes

Pasta `src/features/f01-accounts/`:

| Arquivo | Conteúdo |
|---|---|
| `index.ts` | `feature: FeatureModule` (`id: 'F01'`, `register`, `seed`) e reexporta a API pública da seção 2. |
| `access.ts` | `Role`, `SessionUser`, `decideAccess(user, required: 'user' \| Role)` → `{ kind: 'ok' } \| { kind: 'login' } \| { kind: 'forbidden'; message }`. Puro. |
| `password.ts` | `hashPassword(plain): Promise<string>`, `verifyPassword(plain, stored): Promise<boolean>`, `DUMMY_HASH`. Puro. |
| `validation.ts` | `normalizeEmail`, `isValidEmail` (regex `^[^\s@]+@[^\s@]+\.[^\s@]+$`, até 254 caracteres), `validateSignup(body)` e `validateLogin(body)` → `{ ok: true, value } \| { ok: false, errors: Record<campo, mensagem> }`. Puro. |
| `repo.ts` | SQL explícito: `findUserByEmail`, `insertParticipant`, `insertSession`, `deleteSession`, `findSessionUser`, `deleteExpiredSessions`. |
| `session.ts` | `SESSION_COOKIE`, `startSession(reply, userId)`, `endSession(request, reply)`, `getSessionUser`, `requireUser`, `requireOrganizer`, `requireParticipant`, `sessionUser` (WeakMap por requisição). |
| `views.ts` | HTML: formulário de cadastro, de login, «Minha conta», página 403 e 404, sempre com `layout()`. |
| `routes.ts` | Registra as rotas da seção 5. |
| `seed.ts` | `SEED_ACCOUNTS` e `seedAccounts(db)`. |

Migração: `src/db/migrations/010_accounts.sql`.
Testes: `tests/f01-accounts.test.ts` (integração) e `tests/f01-units.test.ts` (módulos puros).

## 5. Contratos HTTP

Todas as entradas são `application/x-www-form-urlencoded`; todas as respostas de página são `text/html; charset=utf-8`.

| Método e rota | Entrada | Saída | Status |
|---|---|---|---|
| `GET /signup` | — | formulário com `name="name"`, `name="email"`, `name="password"` (type password) e link para `/login` | 200 |
| `POST /signup` | `name`, `email`, `password` (`role` ignorado) | cria participante, `Set-Cookie: catraca_session=…`, `Location: /` | 303 |
| | campo faltando ou inválido | formulário com mensagens por campo, sem cookie, sem linha nova | 422 |
| | e-mail já existe (qualquer caixa) | formulário com «E-mail já cadastrado», sem cookie | 409 |
| `GET /login` | — | formulário com `name="email"` e `name="password"` e link para `/signup` | 200 |
| `POST /login` | `email`, `password` | `Set-Cookie: catraca_session=…`; `Location: /` (participante) ou `/organizer/events` (organizador) | 303 |
| | campo faltando | formulário com mensagens por campo | 422 |
| | e-mail inexistente ou senha errada | formulário com «E-mail ou senha inválidos», sem cookie | 401 |
| `POST /logout` | cookie (opcional); corpo vazio, com ou sem `Content-Type` | apaga a sessão no banco, `Set-Cookie: catraca_session=; …` (expirado), `Location: /` | 303 |
| `GET /me` | cookie | página «Minha conta» com o nome, o e-mail e o texto contíguo `Perfil: Participante` ou `Perfil: Organizador` (ex.: `<p>Perfil: Participante</p>`) | 200 |
| | sem sessão válida | `Location: /login` | 302 |
| `GET\|POST /organizer`, `GET\|POST /organizer/*` (sem rota própria) | visitante | `Location: /login` | 302 |
| | participante | página com «Acesso restrito a organizadores» | 403 |
| | organizador | página com «Página não encontrada» | 404 |

Mensagens exatas:

| Situação | Mensagem |
|---|---|
| cadastro sem nome (ou só espaços, ou > 100 caracteres) | `Informe o nome` |
| cadastro/login com e-mail faltando ou mal formado (cadastro) | `Informe um e-mail válido` (cadastro) · `Informe o e-mail` (login) |
| cadastro com senha faltando ou < 8 caracteres | `A senha precisa ter pelo menos 8 caracteres` |
| login sem senha | `Informe a senha` |
| e-mail repetido | `E-mail já cadastrado` |
| credenciais erradas | `E-mail ou senha inválidos` |
| participante em `/organizer/*` | `Acesso restrito a organizadores` |
| organizador em rota de participante (`requireParticipant`) | `Acesso restrito a participantes` |

## 6. Modelo de dados

```sql
-- 010_accounts.sql
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  email         TEXT NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  password_hash TEXT NOT NULL CHECK (password_hash LIKE 'scrypt$%'),
  role          TEXT NOT NULL CHECK (role IN ('participant', 'organizer')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,                       -- sha256 hex do token do cookie
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
```

Consultas principais:
- sessão corrente: `SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()`
- cadastro: `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'participant') RETURNING id` (erro `23505` → «E-mail já cadastrado»)
- seed: `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING`

## 7. Estratégia de testes

`tests/f01-units.test.ts` (importa só `access.ts`, `password.ts`, `validation.ts`):
- `hashPassword` gera formato `scrypt$…`, sal diferente a cada chamada; `verifyPassword` aceita a senha certa e recusa a
  errada e um hash malformado.
- `normalizeEmail(' Ana@Example.COM ')` → `ana@example.com`; `isValidEmail` recusa sem `@`, sem domínio, com espaço.
- `validateSignup`: cada campo faltando gera a mensagem exata da seção 5; senha de 7 caracteres recusada, de 8 aceita.
- `decideAccess`: visitante → `login` para `user`, `organizer` e `participant`; participante em `organizer` →
  `forbidden` «Acesso restrito a organizadores»; organizador em `participant` → `forbidden` «Acesso restrito a
  participantes»; papel certo → `ok`.

`tests/f01-accounts.test.ts` (HTTP contra `APP_URL` com `redirect: 'manual'` e cookie manual; banco via `DATABASE_URL`
com `pg`; e-mails com sufixo aleatório por execução):
- cadastro válido → 303 `/`, cookie `catraca_session` HttpOnly, `/me` 200 com nome e «Participante»; linha com
  `role = 'participant'` mesmo com `role=organizer` no corpo; hash `scrypt$` sem a senha em claro.
- cadastro inválido → 422 com as mensagens e nenhuma linha nova.
- e-mail repetido em outra caixa → 409 «E-mail já cadastrado», uma linha só; dois cadastros simultâneos com o mesmo
  e-mail → um 303 e um 409.
- login errado (senha errada e e-mail inexistente) → 401 com a mesma mensagem e sem cookie; campos faltando → 422.
- login do participante → `/`; dos organizadores A e B → `/organizer/events`.
- logout → 303 `/`; o token antigo, reenviado à mão, recebe 302 `/login` em `/me`; linha de sessão apagada.
- guarda: visitante em `/organizer`, `/organizer/events`, `/organizer/events/x` (GET) e `POST /organizer/events` → 302
  `/login`; participante → 403 «Acesso restrito a organizadores»; organizador em `/organizer/nao-existe` → 404.
- seed: as três contas existem uma vez cada; chamar a seed de novo é coberto no contrato (o teste não importa
  `seed.ts`, que depende de `pool`/`config`).

Cross-feature: F01 não consome nenhuma feature, então não há `X-F01-*`. Os critérios em que F01 é provedora
(X-F02-F01-01, X-F03-F01-01) são provados pelos testes e contratos de F02 e F03, que usam `requireOrganizer`,
`requireParticipant`, `sessionUser` e `SEED_ACCOUNTS` como descritos aqui.
