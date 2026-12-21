# Contract: F01 Contas e acesso

Fonte: [PRD §6 e §9 F01](../../PRD.md), [spec.md](spec.md). Os comandos rodam no host (Docker, curl, git, Node), num
shell POSIX ou zsh, a partir da raiz do repositório. Arquivos temporários ficam em `/tmp/f01-*`. Cada item que cria
contas gera e-mails novos com `S=$(date +%s)`, então os itens podem ser repetidos sem limpar o banco.

## Prerequisites
- **Ambiente no ar** — `./scripts/up.sh` no commit avaliado; depois, no mesmo shell, `. scripts/env.sh` e
  `WEB=http://localhost:$CATRACA_PORT`. `curl -s "$WEB/health"` responde `{"ok":true}`.
  Used by: todos os itens.
- **Seed carregada** (estado persistente criado pela subida) — contas da tabela abaixo, também documentadas na seção
  «Credenciais» do `README.md`:

  | Conta | E-mail | Senha | Papel |
  |---|---|---|---|
  | Organizador A | `org.a@example.com` | `catraca-org-a` | organizador |
  | Organizador B | `org.b@example.com` | `catraca-org-b` | organizador |
  | Participante Demo | `participante@example.com` | `catraca-participante` | participante |

  Used by: `UI-LOGIN-01`, `UI-LOGIN-04`, `UI-GUARD-02`, `UI-GUARD-03`, `SVC-SEED-01`.
- **Consulta ao banco** — `docker compose -p "$CATRACA_PROJECT" exec -T db psql -U catraca -d catraca -Atc "<sql>"`
  (depois de `. scripts/env.sh`). Used by: `UI-SIGNUP-02`, `UI-SIGNUP-03`, `UI-SIGNUP-04`, `UI-SIGNUP-05`,
  `UI-LOGOUT-01`, `SVC-SEED-01`.
- **Configuração** — nenhuma além do padrão do `compose.yaml`. Nada depende de relógio, gateway ou worker.

## Quality gates
- **gates** — `./scripts/gates.sh` — sai 0 e imprime `GATES: OK`

## Coverage Manifest
| Critério | Itens |
|---|---|
| **F01-AC-01** Cadastro com nome, e-mail e senha cria um participante e já entra | `UI-SIGNUP-01`, `UI-SIGNUP-02`, `UI-SIGNUP-03` |
| **F01-AC-02** E-mail repetido (qualquer caixa) é recusado com «E-mail já cadastrado» | `UI-SIGNUP-04`, `UI-SIGNUP-05` |
| **F01-AC-03** Credenciais erradas mostram «E-mail ou senha inválidos»; logout encerra a sessão | `UI-LOGIN-01`, `UI-LOGIN-02`, `UI-LOGIN-03`, `UI-LOGOUT-01` |
| **F01-AC-04** Organizadores A e B e participante da seed entram com as credenciais do README; seed de novo não erra nem duplica | `UI-LOGIN-04`, `SVC-SEED-01` |
| **F01-AC-05** Visitante e participante não acessam `/organizer/*` (R13) | `UI-GUARD-01`, `UI-GUARD-02`, `UI-GUARD-03` |

## UI (HTML do servidor)

### Cadastro

#### `UI-SIGNUP-01` — formulário de cadastro
- given: ambiente no ar
- when:
  ```sh
  curl -s -w '\n%{http_code}\n' "$WEB/signup" | grep -oE 'name="(name|email|password)"|type="password"|^200$' | sort -u
  ```
- then:
  - a saída tem exatamente estas cinco linhas: `200`, `name="email"`, `name="name"`, `name="password"`, `type="password"`

#### `UI-SIGNUP-02` — cadastro válido cria participante e já entra (campo `role` ignorado)
- given: ambiente no ar; `S=$(date +%s)`
- when:
  ```sh
  curl -s -o /dev/null -D /tmp/f01-s02.h -c /tmp/f01-s02.jar -w '%{http_code} %{redirect_url}\n' \
    --data-urlencode "name=Ana Teste" --data-urlencode "email=ana.$S@example.com" \
    --data-urlencode "password=segredo123" --data-urlencode "role=organizer" "$WEB/signup"
  grep -i '^set-cookie' /tmp/f01-s02.h
  curl -s -b /tmp/f01-s02.jar -w '\n%{http_code}\n' "$WEB/me" | grep -oE "Ana Teste|ana\.$S@example\.com|Perfil: Participante|^200$" | sort -u
  docker compose -p "$CATRACA_PROJECT" exec -T db psql -U catraca -d catraca -Atc "SELECT u.role, u.password_hash LIKE 'scrypt\$%', position('segredo123' IN u.password_hash) = 0, (SELECT count(*) FROM sessions s WHERE s.user_id = u.id) FROM users u WHERE u.email = 'ana.$S@example.com'"
  ```
- then:
  - primeira linha: `303 http://localhost:$CATRACA_PORT/`
  - a linha `set-cookie` contém `catraca_session=`, `HttpOnly` e `SameSite=Lax`
  - `/me` devolve as linhas `200`, `Ana Teste`, `Perfil: Participante` e `ana.<S>@example.com`
  - o banco devolve `participant|t|t|1` (papel participante apesar de `role=organizer`, hash scrypt sem a senha em
    claro, uma sessão aberta)

#### `UI-SIGNUP-03` — campos faltando ou inválidos não criam conta
- given: ambiente no ar; `S=$(date +%s)`
- when:
  ```sh
  curl -s -o /tmp/f01-s03a.html -D /tmp/f01-s03a.h -w '%{http_code}\n' \
    --data-urlencode "name=" --data-urlencode "email=" --data-urlencode "password=" "$WEB/signup"
  grep -oE 'Informe o nome|Informe um e-mail válido|A senha precisa ter pelo menos 8 caracteres' /tmp/f01-s03a.html | sort -u
  curl -s -o /tmp/f01-s03b.html -D /tmp/f01-s03b.h -w '%{http_code}\n' \
    --data-urlencode "name=Caio" --data-urlencode "email=caio.$S@example" --data-urlencode "password=1234567" "$WEB/signup"
  grep -oE 'Informe o nome|Informe um e-mail válido|A senha precisa ter pelo menos 8 caracteres|value="Caio"' /tmp/f01-s03b.html | sort -u
  grep -ci '^set-cookie' /tmp/f01-s03a.h /tmp/f01-s03b.h
  docker compose -p "$CATRACA_PROJECT" exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM users WHERE email LIKE 'caio.$S%'"
  ```
- then:
  - primeiro POST: `422`; a página traz as três mensagens `A senha precisa ter pelo menos 8 caracteres`,
    `Informe o nome`, `Informe um e-mail válido`
  - segundo POST (e-mail sem domínio completo, senha de 7 caracteres): `422`; a página traz
    `A senha precisa ter pelo menos 8 caracteres`, `Informe um e-mail válido` e `value="Caio"`, e **não** traz
    `Informe o nome`
  - `grep -ci` imprime `/tmp/f01-s03a.h:0` e `/tmp/f01-s03b.h:0` (nenhum cookie)
  - o banco devolve `0`

#### `UI-SIGNUP-04` — e-mail repetido em outra caixa é recusado
- given: ambiente no ar; `S=$(date +%s)`
- when:
  ```sh
  curl -s -o /dev/null -w '%{http_code}\n' --data-urlencode "name=Bia" \
    --data-urlencode "email=Bia.$S@Example.com" --data-urlencode "password=segredo123" "$WEB/signup"
  curl -s -o /tmp/f01-s04.html -D /tmp/f01-s04.h -w '%{http_code}\n' --data-urlencode "name=Bia Outra" \
    --data-urlencode "email=BIA.$S@EXAMPLE.COM" --data-urlencode "password=outrasenha" "$WEB/signup"
  grep -o 'E-mail já cadastrado' /tmp/f01-s04.html | sort -u
  grep -ci '^set-cookie' /tmp/f01-s04.h
  docker compose -p "$CATRACA_PROJECT" exec -T db psql -U catraca -d catraca -Atc "SELECT email, name FROM users WHERE lower(email) = 'bia.$S@example.com'"
  ```
- then:
  - primeiro cadastro: `303`; segundo: `409`
  - a página do segundo traz `E-mail já cadastrado`; `grep -ci` imprime `0`
  - o banco devolve uma linha só: `bia.<S>@example.com|Bia` (e-mail guardado em minúsculas, conta original intacta)

#### `UI-SIGNUP-05` — cadastros simultâneos com o mesmo e-mail criam uma conta só
- given: ambiente no ar; `S=$(date +%s)`
- when:
  ```sh
  for n in 1 2 3 4 5; do
    curl -s -o /dev/null -w '%{http_code}\n' --data-urlencode "name=Rajada $n" \
      --data-urlencode "email=rajada.$S@example.com" --data-urlencode "password=segredo123" "$WEB/signup" &
  done; wait
  docker compose -p "$CATRACA_PROJECT" exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM users WHERE email = 'rajada.$S@example.com'"
  ```
- then:
  - os cinco códigos, em qualquer ordem, são um `303` e quatro `409` (nenhum `500`)
  - o banco devolve `1`

### Login e logout

#### `UI-LOGIN-01` — credenciais erradas, mesma mensagem sem dizer qual campo
- given: ambiente no ar; seed carregada
- when:
  ```sh
  curl -s -o /tmp/f01-l01a.html -D /tmp/f01-l01a.h -w '%{http_code}\n' \
    --data-urlencode "email=participante@example.com" --data-urlencode "password=senha-errada" "$WEB/login"
  curl -s -o /tmp/f01-l01b.html -D /tmp/f01-l01b.h -w '%{http_code}\n' \
    --data-urlencode "email=ninguem.$(date +%s)@example.com" --data-urlencode "password=catraca-participante" "$WEB/login"
  grep -c 'E-mail ou senha inválidos' /tmp/f01-l01a.html /tmp/f01-l01b.html
  grep -ciE 'senha incorreta|senha errada|não cadastrado|não encontrado|inexistente' /tmp/f01-l01a.html /tmp/f01-l01b.html
  grep -ci '^set-cookie' /tmp/f01-l01a.h /tmp/f01-l01b.h
  ```
- then:
  - os dois POST respondem `401`
  - o primeiro `grep -c` dá contagem ≥ 1 nos dois arquivos
  - o segundo `grep` imprime `:0` nos dois arquivos (a página não diz se foi o e-mail ou a senha)
  - o terceiro imprime `:0` nos dois arquivos (nenhum cookie de sessão)

#### `UI-LOGIN-02` — login com campos faltando
- given: ambiente no ar
- when:
  ```sh
  curl -s -o /tmp/f01-l02.html -w '%{http_code}\n' --data-urlencode "email=" --data-urlencode "password=" "$WEB/login"
  grep -oE 'Informe o e-mail|Informe a senha' /tmp/f01-l02.html | sort -u
  ```
- then:
  - `422`, seguido das linhas `Informe a senha` e `Informe o e-mail`

#### `UI-LOGIN-03` — participante recém-cadastrado entra de novo e cai na vitrine
- given: ambiente no ar; `S=$(date +%s)`
- when:
  ```sh
  curl -s -o /dev/null --data-urlencode "name=Edu Teste" --data-urlencode "email=edu.$S@example.com" \
    --data-urlencode "password=segredo123" "$WEB/signup"
  curl -s -o /dev/null -c /tmp/f01-l03.jar -w '%{http_code} %{redirect_url}\n' \
    --data-urlencode "email=EDU.$S@example.com" --data-urlencode "password=segredo123" "$WEB/login"
  curl -s -b /tmp/f01-l03.jar -w '\n%{http_code}\n' "$WEB/me" | grep -oE 'Edu Teste|Perfil: Participante|^200$' | sort -u
  ```
- then:
  - o login (com o e-mail em outra caixa) responde `303 http://localhost:$CATRACA_PORT/`
  - `/me` devolve as linhas `200`, `Edu Teste`, `Perfil: Participante`

#### `UI-LOGIN-04` — contas da seed entram com as credenciais do README
- given: ambiente no ar; seed carregada
- when:
  ```sh
  grep -oE 'org\.a@example\.com|org\.b@example\.com|participante@example\.com|catraca-org-a|catraca-org-b|catraca-participante' README.md | sort -u
  curl -s -o /dev/null -c /tmp/f01-a.jar -w 'A %{http_code} %{redirect_url}\n' \
    --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" "$WEB/login"
  curl -s -o /dev/null -c /tmp/f01-b.jar -w 'B %{http_code} %{redirect_url}\n' \
    --data-urlencode "email=org.b@example.com" --data-urlencode "password=catraca-org-b" "$WEB/login"
  curl -s -o /dev/null -c /tmp/f01-p.jar -w 'P %{http_code} %{redirect_url}\n' \
    --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" "$WEB/login"
  curl -s -b /tmp/f01-a.jar "$WEB/me" | grep -oE 'Organizador A|Perfil: Organizador' | sort -u
  curl -s -b /tmp/f01-b.jar "$WEB/me" | grep -oE 'Organizador B|Perfil: Organizador' | sort -u
  curl -s -b /tmp/f01-p.jar "$WEB/me" | grep -oE 'Participante Demo|Perfil: Participante' | sort -u
  ```
- then:
  - o `grep` no README devolve as seis linhas (três e-mails e três senhas)
  - `A 303 http://localhost:$CATRACA_PORT/organizer/events`
  - `B 303 http://localhost:$CATRACA_PORT/organizer/events`
  - `P 303 http://localhost:$CATRACA_PORT/`
  - `/me` de A traz `Organizador A` e `Perfil: Organizador`; de B, `Organizador B` e `Perfil: Organizador`; do
    participante, `Participante Demo` e `Perfil: Participante`

#### `UI-LOGOUT-01` — logout encerra a sessão no servidor
- given: ambiente no ar; `S=$(date +%s)`
- when:
  ```sh
  curl -s -o /dev/null -c /tmp/f01-o.jar --data-urlencode "name=Duda" --data-urlencode "email=duda.$S@example.com" \
    --data-urlencode "password=segredo123" "$WEB/signup"
  TOKEN=$(node -e "const l=require('fs').readFileSync('/tmp/f01-o.jar','utf8').split('\n').find(x=>x.includes('catraca_session'));console.log(l.split('\t').pop())")
  curl -s -o /dev/null -w 'antes %{http_code}\n' -H "Cookie: catraca_session=$TOKEN" "$WEB/me"
  curl -s -o /dev/null -D /tmp/f01-o.h -b /tmp/f01-o.jar -c /tmp/f01-o.jar -w 'logout %{http_code} %{redirect_url}\n' -X POST "$WEB/logout"
  grep -i '^set-cookie' /tmp/f01-o.h
  curl -s -o /dev/null -w 'token-antigo %{http_code} %{redirect_url}\n' -H "Cookie: catraca_session=$TOKEN" "$WEB/me"
  curl -s -o /dev/null -w 'jar %{http_code} %{redirect_url}\n' -b /tmp/f01-o.jar "$WEB/me"
  docker compose -p "$CATRACA_PROJECT" exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = 'duda.$S@example.com'"
  ```
- then:
  - `antes 200`
  - `logout 303 http://localhost:$CATRACA_PORT/`
  - a linha `set-cookie` do logout começa com `set-cookie: catraca_session=;` (cookie esvaziado e expirado)
  - `token-antigo 302 http://localhost:$CATRACA_PORT/login` (o token copiado antes do logout não vale mais)
  - `jar 302 http://localhost:$CATRACA_PORT/login`
  - o banco devolve `0`

### Guarda da área do organizador

#### `UI-GUARD-01` — visitante vai para o login
- given: ambiente no ar; nenhum cookie
- when:
  ```sh
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$WEB/organizer"
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$WEB/organizer/events"
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$WEB/organizer/events/qualquer-id"
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=X" "$WEB/organizer/events"
  ```
- then:
  - as quatro linhas são `302 http://localhost:$CATRACA_PORT/login`

#### `UI-GUARD-02` — participante recebe 403
- given: ambiente no ar; seed carregada
- when:
  ```sh
  curl -s -o /dev/null -c /tmp/f01-g2.jar --data-urlencode "email=participante@example.com" \
    --data-urlencode "password=catraca-participante" "$WEB/login"
  curl -s -b /tmp/f01-g2.jar -w '\n%{http_code}\n' "$WEB/organizer" | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f01-g2.jar -w '\n%{http_code}\n' "$WEB/organizer/events" | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f01-g2.jar -w '\n%{http_code}\n' "$WEB/organizer/events/qualquer-id" | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f01-g2.jar -w '\n%{http_code}\n' --data-urlencode "name=X" "$WEB/organizer/events" | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  ```
- then:
  - cada uma das quatro requisições devolve exatamente as linhas `403` e `Acesso restrito a organizadores`

#### `UI-GUARD-03` — organizador passa pela guarda
- given: ambiente no ar; seed carregada
- when:
  ```sh
  curl -s -o /dev/null -c /tmp/f01-g3.jar --data-urlencode "email=org.a@example.com" \
    --data-urlencode "password=catraca-org-a" "$WEB/login"
  curl -s -b /tmp/f01-g3.jar -w '\n%{http_code}\n' "$WEB/organizer/nao-existe" | grep -oE 'Página não encontrada|Acesso restrito|^[0-9]{3}$' | sort -u
  ```
- then:
  - exatamente as linhas `404` e `Página não encontrada` (sem `Acesso restrito`, sem redirecionamento para o login)

## Service

### Seed

#### `SVC-SEED-01` — seed idempotente: rodar de novo não erra nem duplica
- given: ambiente no ar; seed carregada (rodou na subida)
- when:
  ```sh
  docker compose -p "$CATRACA_PROJECT" exec -T app node --input-type=module -e "const { seed } = await import('/app/dist/seed.js'); const { pool } = await import('/app/dist/db/pool.js'); await seed(pool); await seed(pool); await pool.end(); console.log('seed ok');"; echo "exit=$?"
  docker compose -p "$CATRACA_PROJECT" restart app
  for i in $(seq 1 60); do curl -sf "$WEB/health" >/dev/null && break; sleep 1; done; curl -s "$WEB/health"; echo
  docker compose -p "$CATRACA_PROJECT" exec -T db psql -U catraca -d catraca -Atc "SELECT email, role, count(*) FROM users WHERE email IN ('org.a@example.com','org.b@example.com','participante@example.com') GROUP BY email, role ORDER BY email"
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' \
    --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" "$WEB/login"
  ```
- then:
  - `seed ok` e `exit=0` (duas rodadas extras da seed, sem erro)
  - depois do `restart` (que roda a seed de novo na subida), `/health` responde `{"ok":true}`
  - o banco devolve exatamente três linhas: `org.a@example.com|organizer|1`, `org.b@example.com|organizer|1`,
    `participante@example.com|participant|1`
  - o login de A continua respondendo `303 http://localhost:$CATRACA_PORT/organizer/events`
