# Contract: F01 Contas e acesso

Fonte: [PRD §6 e §9 F01](../../PRD.md), [spec.md](spec.md). Os comandos rodam no host, a partir da raiz do
repositório, contra o produto em `http://localhost:8080` (projeto Compose `catraca`), subido com banco limpo. Cada
bloco `sh` traz um comando por linha, sem variáveis de shell; os valores são fixos (e-mails `*.f01@example.com`, que
não colidem porque o banco começa limpo). Arquivos temporários ficam em `/tmp/f01-*`. Para repetir um item que cria
contas, recomece com banco limpo (`./scripts/down.sh --clean` e `./scripts/up.sh`). Nenhum item depende de relógio,
gateway ou worker. Onde a saída é uma lista de linhas, a ordem entre elas não importa.

## Prerequisites
- **Ambiente no ar** — `./scripts/up.sh` no commit avaliado, com banco limpo; `curl -s http://localhost:8080/health`
  responde `{"ok":true}`.
  Used by: todos os itens.
- **Seed carregada** (estado persistente criado pela subida) — contas da tabela abaixo, também documentadas na seção
  «Credenciais» do `README.md`:

  | Conta | E-mail | Senha | Papel |
  |---|---|---|---|
  | Organizador A | `org.a@example.com` | `catraca-org-a` | organizador |
  | Organizador B | `org.b@example.com` | `catraca-org-b` | organizador |
  | Participante Demo | `participante@example.com` | `catraca-participante` | participante |

  Used by: `UI-LOGIN-01`, `UI-LOGIN-04`, `UI-GUARD-02`, `UI-GUARD-03`, `SVC-SEED-01`.
- **Consulta ao banco** — `docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "<sql>"`.
  Used by: `UI-SIGNUP-02`, `UI-SIGNUP-03`, `UI-SIGNUP-04`, `UI-SIGNUP-05`, `UI-LOGOUT-01`, `SVC-SEED-01`.
- **Configuração** — nenhuma além do padrão do `compose.yaml`.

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
  curl -s -w '\n%{http_code}\n' http://localhost:8080/signup | grep -oE 'name="(name|email|password)"|type="password"|^200$' | sort -u
  ```
- then:
  - a saída tem exatamente estas cinco linhas: `200`, `name="email"`, `name="name"`, `name="password"`, `type="password"`

#### `UI-SIGNUP-02` — cadastro válido cria participante e já entra (campo `role` ignorado)
- given: ambiente no ar; `ana.f01@example.com` ainda não existe
- when:
  ```sh
  curl -s -o /dev/null -D /tmp/f01-s02.h -c /tmp/f01-s02.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=Ana Teste" --data-urlencode "email=ana.f01@example.com" --data-urlencode "password=segredo123" --data-urlencode "role=organizer" http://localhost:8080/signup
  grep -i '^set-cookie' /tmp/f01-s02.h
  curl -s -b /tmp/f01-s02.jar -w '\n%{http_code}\n' http://localhost:8080/me | grep -oE 'Ana Teste|ana\.f01@example\.com|Perfil: Participante|^200$' | sort -u
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT u.role, split_part(u.password_hash, chr(36), 1) = 'scrypt', position('segredo123' IN u.password_hash) = 0, (SELECT count(*) FROM sessions s WHERE s.user_id = u.id) FROM users u WHERE u.email = 'ana.f01@example.com'"
  ```
- then:
  - primeira linha: `303 http://localhost:8080/`
  - a linha `set-cookie` contém `catraca_session=`, `HttpOnly` e `SameSite=Lax`
  - `/me` devolve exatamente as linhas `200`, `Ana Teste`, `Perfil: Participante` e `ana.f01@example.com`
  - o banco devolve `participant|t|t|1` (papel participante apesar de `role=organizer`, hash scrypt sem a senha em
    claro, uma sessão aberta)

#### `UI-SIGNUP-03` — campos faltando ou inválidos não criam conta
- given: ambiente no ar
- when:
  ```sh
  curl -s -o /tmp/f01-s03a.html -D /tmp/f01-s03a.h -w '%{http_code}\n' --data-urlencode "name=" --data-urlencode "email=" --data-urlencode "password=" http://localhost:8080/signup
  grep -oE 'Informe o nome|Informe um e-mail válido|A senha precisa ter pelo menos 8 caracteres' /tmp/f01-s03a.html | sort -u
  curl -s -o /tmp/f01-s03b.html -D /tmp/f01-s03b.h -w '%{http_code}\n' --data-urlencode "name=Caio" --data-urlencode "email=caio.f01@example" --data-urlencode "password=1234567" http://localhost:8080/signup
  grep -oE 'Informe o nome|Informe um e-mail válido|A senha precisa ter pelo menos 8 caracteres|value="Caio"' /tmp/f01-s03b.html | sort -u
  grep -ci '^set-cookie' /tmp/f01-s03a.h /tmp/f01-s03b.h
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM users WHERE email LIKE 'caio.f01%'"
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
- given: ambiente no ar; nenhum e-mail `bia.f01@example.com` em qualquer caixa
- when:
  ```sh
  curl -s -o /dev/null -w '%{http_code}\n' --data-urlencode "name=Bia" --data-urlencode "email=Bia.F01@Example.com" --data-urlencode "password=segredo123" http://localhost:8080/signup
  curl -s -o /tmp/f01-s04.html -D /tmp/f01-s04.h -w '%{http_code}\n' --data-urlencode "name=Bia Outra" --data-urlencode "email=BIA.F01@EXAMPLE.COM" --data-urlencode "password=outrasenha" http://localhost:8080/signup
  grep -o 'E-mail já cadastrado' /tmp/f01-s04.html | sort -u
  grep -ci '^set-cookie' /tmp/f01-s04.h
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT email, name FROM users WHERE lower(email) = 'bia.f01@example.com'"
  ```
- then:
  - primeiro cadastro: `303`; segundo: `409`
  - a página do segundo traz `E-mail já cadastrado`; `grep -ci` imprime `0`
  - o banco devolve uma linha só: `bia.f01@example.com|Bia` (e-mail guardado em minúsculas, conta original intacta)

#### `UI-SIGNUP-05` — cadastros simultâneos com o mesmo e-mail criam uma conta só
- given: ambiente no ar; `rajada.f01@example.com` ainda não existe
- when (cinco POST iguais disparados ao mesmo tempo; a query `?n=1..5` só distingue as transferências, a rota
  ignora):
  ```sh
  curl -s --parallel --parallel-max 5 -o '/tmp/f01-s05-#1.html' -w '%{http_code}\n' --data-urlencode "name=Rajada" --data-urlencode "email=rajada.f01@example.com" --data-urlencode "password=segredo123" 'http://localhost:8080/signup?n=[1-5]'
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM users WHERE email = 'rajada.f01@example.com'"
  ```
- then:
  - os cinco códigos, em qualquer ordem, são um `303` e quatro `409` (nenhum `500`)
  - o banco devolve `1`

### Login e logout

#### `UI-LOGIN-01` — credenciais erradas, mesma mensagem sem dizer qual campo
- given: ambiente no ar; seed carregada; `ninguem.f01@example.com` não existe
- when:
  ```sh
  curl -s -o /tmp/f01-l01a.html -D /tmp/f01-l01a.h -w '%{http_code}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=senha-errada" http://localhost:8080/login
  curl -s -o /tmp/f01-l01b.html -D /tmp/f01-l01b.h -w '%{http_code}\n' --data-urlencode "email=ninguem.f01@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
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
  curl -s -o /tmp/f01-l02.html -w '%{http_code}\n' --data-urlencode "email=" --data-urlencode "password=" http://localhost:8080/login
  grep -oE 'Informe o e-mail|Informe a senha' /tmp/f01-l02.html | sort -u
  ```
- then:
  - `422`, seguido das linhas `Informe a senha` e `Informe o e-mail`

#### `UI-LOGIN-03` — participante recém-cadastrado entra de novo e cai na vitrine
- given: ambiente no ar; `edu.f01@example.com` ainda não existe
- when:
  ```sh
  curl -s -o /dev/null -w '%{http_code}\n' --data-urlencode "name=Edu Teste" --data-urlencode "email=edu.f01@example.com" --data-urlencode "password=segredo123" http://localhost:8080/signup
  curl -s -o /dev/null -c /tmp/f01-l03.jar -w '%{http_code} %{redirect_url}\n' --data-urlencode "email=EDU.F01@example.com" --data-urlencode "password=segredo123" http://localhost:8080/login
  curl -s -b /tmp/f01-l03.jar -w '\n%{http_code}\n' http://localhost:8080/me | grep -oE 'Edu Teste|Perfil: Participante|^200$' | sort -u
  ```
- then:
  - o cadastro responde `303`
  - o login (com o e-mail em outra caixa) responde `303 http://localhost:8080/`
  - `/me` devolve exatamente as linhas `200`, `Edu Teste`, `Perfil: Participante`

#### `UI-LOGIN-04` — contas da seed entram com as credenciais do README
- given: ambiente no ar; seed carregada
- when:
  ```sh
  grep -oE 'org\.a@example\.com|org\.b@example\.com|participante@example\.com|catraca-org-a|catraca-org-b|catraca-participante' README.md | sort -u
  curl -s -o /dev/null -c /tmp/f01-a.jar -w 'A %{http_code} %{redirect_url}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f01-b.jar -w 'B %{http_code} %{redirect_url}\n' --data-urlencode "email=org.b@example.com" --data-urlencode "password=catraca-org-b" http://localhost:8080/login
  curl -s -o /dev/null -c /tmp/f01-p.jar -w 'P %{http_code} %{redirect_url}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
  curl -s -b /tmp/f01-a.jar http://localhost:8080/me | grep -oE 'Organizador A|Perfil: Organizador' | sort -u
  curl -s -b /tmp/f01-b.jar http://localhost:8080/me | grep -oE 'Organizador B|Perfil: Organizador' | sort -u
  curl -s -b /tmp/f01-p.jar http://localhost:8080/me | grep -oE 'Participante Demo|Perfil: Participante' | sort -u
  ```
- then:
  - o `grep` no README devolve as seis linhas (três e-mails e três senhas)
  - `A 303 http://localhost:8080/organizer/events`
  - `B 303 http://localhost:8080/organizer/events`
  - `P 303 http://localhost:8080/`
  - `/me` de A traz `Organizador A` e `Perfil: Organizador`; de B, `Organizador B` e `Perfil: Organizador`; do
    participante, `Participante Demo` e `Perfil: Participante`

#### `UI-LOGOUT-01` — logout encerra a sessão no servidor
- given: ambiente no ar; `duda.f01@example.com` ainda não existe
- when (o cadastro grava o cookie em `/tmp/f01-o.jar`; o logout lê esse arquivo e grava o resultado em outro,
  `/tmp/f01-o-depois.jar`, de modo que `/tmp/f01-o.jar` continua com o token de antes do logout):
  ```sh
  curl -s -o /dev/null -c /tmp/f01-o.jar -w 'cadastro %{http_code}\n' --data-urlencode "name=Duda" --data-urlencode "email=duda.f01@example.com" --data-urlencode "password=segredo123" http://localhost:8080/signup
  curl -s -o /dev/null -b /tmp/f01-o.jar -w 'antes %{http_code}\n' http://localhost:8080/me
  curl -s -o /dev/null -D /tmp/f01-o.h -b /tmp/f01-o.jar -c /tmp/f01-o-depois.jar -w 'logout %{http_code} %{redirect_url}\n' -X POST http://localhost:8080/logout
  grep -i '^set-cookie' /tmp/f01-o.h
  curl -s -o /dev/null -b /tmp/f01-o.jar -w 'token-antigo %{http_code} %{redirect_url}\n' http://localhost:8080/me
  curl -s -o /dev/null -b /tmp/f01-o-depois.jar -w 'jar %{http_code} %{redirect_url}\n' http://localhost:8080/me
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = 'duda.f01@example.com'"
  ```
- then:
  - `cadastro 303`
  - `antes 200`
  - `logout 303 http://localhost:8080/`
  - a linha `set-cookie` do logout começa com `set-cookie: catraca_session=;` (cookie esvaziado e expirado)
  - `token-antigo 302 http://localhost:8080/login` (o token de antes do logout não vale mais)
  - `jar 302 http://localhost:8080/login`
  - o banco devolve `0`

### Guarda da área do organizador

#### `UI-GUARD-01` — visitante vai para o login
- given: ambiente no ar; nenhum cookie
- when:
  ```sh
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://localhost:8080/organizer
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://localhost:8080/organizer/events
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://localhost:8080/organizer/events/qualquer-id
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' --data-urlencode "name=X" http://localhost:8080/organizer/events
  ```
- then:
  - as quatro linhas são `302 http://localhost:8080/login`

#### `UI-GUARD-02` — participante recebe 403
- given: ambiente no ar; seed carregada
- when:
  ```sh
  curl -s -o /dev/null -c /tmp/f01-g2.jar -w '%{http_code}\n' --data-urlencode "email=participante@example.com" --data-urlencode "password=catraca-participante" http://localhost:8080/login
  curl -s -b /tmp/f01-g2.jar -w '\n%{http_code}\n' http://localhost:8080/organizer | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f01-g2.jar -w '\n%{http_code}\n' http://localhost:8080/organizer/events | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f01-g2.jar -w '\n%{http_code}\n' http://localhost:8080/organizer/events/qualquer-id | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  curl -s -b /tmp/f01-g2.jar -w '\n%{http_code}\n' --data-urlencode "name=X" http://localhost:8080/organizer/events | grep -oE 'Acesso restrito a organizadores|^[0-9]{3}$' | sort -u
  ```
- then:
  - o login responde `303`
  - cada uma das quatro requisições seguintes devolve exatamente as linhas `403` e `Acesso restrito a organizadores`

#### `UI-GUARD-03` — organizador passa pela guarda
- given: ambiente no ar; seed carregada
- when:
  ```sh
  curl -s -o /dev/null -c /tmp/f01-g3.jar -w '%{http_code}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  curl -s -b /tmp/f01-g3.jar -w '\n%{http_code}\n' http://localhost:8080/organizer/nao-existe | grep -oE 'Página não encontrada|Acesso restrito|^[0-9]{3}$' | sort -u
  ```
- then:
  - o login responde `303`
  - a segunda requisição devolve exatamente as linhas `404` e `Página não encontrada` (sem `Acesso restrito`, sem
    redirecionamento para o login)

## Service

### Seed

#### `SVC-SEED-01` — seed idempotente: rodar de novo não erra nem duplica
- given: ambiente no ar; seed carregada (rodou na subida)
- when (o app roda migrações e seed a cada partida, em `src/server.ts`; os dois `restart` executam a seed mais duas
  vezes sobre o banco já semeado, sem mudar código nem dados da seed):
  ```sh
  docker compose -p catraca restart app
  sleep 15
  docker compose -p catraca restart app
  sleep 15
  curl -s http://localhost:8080/health
  docker compose -p catraca ps app
  docker compose -p catraca exec -T db psql -U catraca -d catraca -Atc "SELECT email, role, count(*) FROM users WHERE email IN ('org.a@example.com','org.b@example.com','participante@example.com') GROUP BY email, role ORDER BY email"
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' --data-urlencode "email=org.a@example.com" --data-urlencode "password=catraca-org-a" http://localhost:8080/login
  ```
- then:
  - `/health` responde `{"ok":true}` (as duas partidas, com a seed repetida, terminaram sem erro); se ainda não
    responder, espere mais `sleep 15` e repita o `curl`
  - `docker compose ps` mostra o serviço `app` `Up` / `healthy`
  - o banco devolve exatamente três linhas: `org.a@example.com|organizer|1`, `org.b@example.com|organizer|1`,
    `participante@example.com|participant|1`
  - o login de A continua respondendo `303 http://localhost:8080/organizer/events`
