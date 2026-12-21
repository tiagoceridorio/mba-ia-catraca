# Plano: F01 Contas e acesso

**Pré-requisitos:** fundação no `main` (registro `src/features/index.ts`, `src/http/html.ts`, `src/db/pool.ts`,
`000_foundation.sql` com `pgcrypto`, `@fastify/cookie` e `@fastify/formbody` registrados em `src/app.ts`); ler
[spec.md](spec.md) e [contract.md](contract.md). Tudo roda em container; verificar com `./scripts/gates.sh`.

### Etapa 1: Migração e módulos puros
1. Criar `src/db/migrations/010_accounts.sql` com as tabelas `users` e `sessions` exatamente como na seção 6 da spec.
2. Criar `access.ts` (`Role`, `SessionUser`, `decideAccess`), `password.ts` (`hashPassword`, `verifyPassword`,
   `DUMMY_HASH` com scrypt N=16384, r=8, p=1) e `validation.ts` (`normalizeEmail`, `isValidEmail`, `validateSignup`,
   `validateLogin` com as mensagens exatas da seção 5). Nenhum deles importa `config.ts` nem `pool.ts`.
3. Criar `tests/f01-units.test.ts` cobrindo os casos puros da seção 7 da spec.

### Etapa 2: Seed, sessão e login/logout
1. Criar `seed.ts` com `SEED_ACCOUNTS` (tabela D10 da spec) e `seedAccounts(db)` com `ON CONFLICT (email) DO NOTHING`;
   ligar em `feature.seed` no `index.ts`.
2. Criar `repo.ts` (SQL explícito) e `session.ts`: cookie `catraca_session` com token aleatório e SHA-256 no banco,
   `getSessionUser` memoizado, `requireUser`, `requireOrganizer`, `requireParticipant` aplicando `decideAccess`, e
   `sessionUser`.
3. Criar `views.ts` e `routes.ts` com `GET/POST /login`, `POST /logout` e `GET /me`; login com e-mail inexistente roda o
   scrypt contra `DUMMY_HASH`; organizador vai para `/organizer/events`, participante para `/`.
4. Em `tests/f01-accounts.test.ts`: login das três contas da seed, credenciais erradas (401, mesma mensagem), campos
   faltando (422), logout invalidando o token antigo e apagando a linha de sessão.

### Etapa 3: Cadastro de participante
1. Adicionar `GET/POST /signup`: valida, normaliza o e-mail, grava sempre `role = 'participant'` (ignora `role` do
   corpo), abre a sessão e redireciona 303 para `/`.
2. Tratar `23505` do `INSERT` como «E-mail já cadastrado» (409) para cobrir o cadastro simultâneo; 422 com mensagem por
   campo e valores preenchidos de volta (sem a senha).
3. Testes: cadastro válido com `/me`, hash `scrypt$`, inválidos sem linha nova, e-mail repetido em outra caixa, e dois
   cadastros simultâneos com o mesmo e-mail (um 303, um 409).

### Etapa 4: Guarda da área do organizador e README
1. Registrar `GET|POST /organizer` e `GET|POST /organizer/*` com `onRequest: requireOrganizer`; organizador recebe 404
   «Página não encontrada»; participante 403 «Acesso restrito a organizadores»; visitante 302 `/login` (D5 da spec).
2. Reexportar no `index.ts` a API pública da seção 2 da spec (`requireOrganizer`, `requireParticipant`, `requireUser`,
   `sessionUser`, `getSessionUser`, `SEED_ACCOUNTS`, `normalizeEmail`, `isValidEmail`, `SESSION_COOKIE`, tipos).
3. Fora da pasta, justificado pelo brief e pelo F01-AC-04: criar no `README.md` a seção «Credenciais» com a tabela das
   três contas da seed (nome, e-mail, senha, papel).
4. Testes da guarda (visitante, participante, organizador) e conferência manual de cada item do `contract.md` contra
   `./scripts/up.sh`.
