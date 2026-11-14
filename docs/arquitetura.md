# Arquitetura da Cúpula

Este documento é o contrato da fundação (fase 0). Quem implementa segue o que está aqui; mudanças passam por ADR em `docs/adr/`.

## Visão geral

Um processo Node serve a API REST e o front compilado em uma única porta, somente em `127.0.0.1`. O navegador chega a ele pelo nome canônico `http://cupula.localhost:<porta>` (padrão 4317): os navegadores resolvem `*.localhost` para o loopback sem DNS, e o nome próprio isola o cookie de sessão dos outros serviços locais (ADR 0003). Interface, API, servidor MCP e agente de IA gravam no banco apenas pelos serviços de `packages/domain`.

```
apps/server      Hono: rotas, middlewares de segurança, agendador, arquivos estáticos
apps/web         React + Vite (fase 0, depois da escolha visual)
packages/contracts   schemas Zod: entrada e saída da API, tipos compartilhados, OpenAPI
packages/domain      serviços de domínio e regras puras
packages/db          schema Drizzle, migrações, abertura do banco criptografado, FTS5
packages/storage     interface FileStore e implementação em disco
packages/crypto      KDF, cofre de chaves, AES-256-GCM, tokens
packages/ui          design system (tokens, componentes, /styleguide)
packages/i18n        mensagens pt-BR
```

Dependências permitidas: `server → domain → {db, storage, crypto, contracts}`. `contracts` não depende de nada interno. `db`, `storage` e `crypto` não dependem entre si.

## Execução e TypeScript

- Node 24 ou superior executa os arquivos `.ts` direto (remoção de tipos nativa). Por isso: imports relativos com extensão `.ts`, somente sintaxe apagável (`erasableSyntaxOnly`: sem `enum`, sem `namespace`, sem parameter properties), `import type` para tipos.
- Pacotes internos exportam o código-fonte: `"exports": { ".": "./src/index.ts" }`.
- TypeScript estrito conforme `tsconfig.base.json`. Sem `any`; sem `as` para calar erro.
- Testes ao lado do código: `*.test.ts`, com Vitest.
- Versões de dependências fixas (`.npmrc` com `save-exact`).

## Pasta de dados

`CUPULA_DATA_DIR` (padrão `./data`, fora do git):

```
data/
  keystore.json     parâmetros do KDF e chave mestra embrulhada (não contém segredo em claro)
  auth-state.json   contador de tentativas e bloqueio temporário
  cupula.db         banco SQLite criptografado (SQLCipher)
  files/ab/<id>     anexos criptografados (ab = dois primeiros caracteres do id)
  backups/<carimbo UTC>/  cópias diárias
  exports/<carimbo UTC>/  exportações em claro, feitas a pedido
```

## Chaves e criptografia (ADR 0002)

- Chave mestra (MK): 32 bytes aleatórios, gerada na configuração inicial.
- KEK: Argon2id(senha mestra normalizada em NFKC, sal de 16 bytes), parâmetros gravados em `keystore.json`. Cofres novos usam 256 MiB, 3 iterações, paralelismo 1 (cerca de 0,5 s neste computador); o mínimo aceito ao abrir é 64 MiB, 3, 1.
- MK é embrulhada com AES-256-GCM pela KEK. Conseguir desembrulhar é a verificação da senha; não existe hash de senha separado.
- Subchaves por HKDF-SHA256(MK, info): `cupula/db/v1`, `cupula/files/v1`, `cupula/backup/v1`.
- Banco: SQLCipher via `better-sqlite3-multiple-ciphers`, chave bruta em hexadecimal (`PRAGMA cipher='sqlcipher'` e `PRAGMA key="x'...'"`).
- Arquivos: AES-256-GCM por arquivo, IV aleatório de 12 bytes, AAD igual ao id do arquivo. Formato no disco: `versão(1) | iv(12) | tag(16) | ciphertext`.
- Trocar a senha reembrulha a MK; banco e arquivos não são recriptografados.
- Chaves vivem só na memória do processo. Nunca vão para log, resposta HTTP ou disco em claro.

## Estados do servidor

| Estado          | Condição                                                 | O que funciona                    |
| --------------- | -------------------------------------------------------- | --------------------------------- |
| `uninitialized` | não existe `keystore.json`                               | `GET /status`, `POST /auth/setup` |
| `sealed`        | existe keystore, banco fechado (processo recém-iniciado) | `GET /status`, `POST /auth/login` |
| `open`          | banco aberto                                             | tudo, conforme a sessão           |

Com o banco aberto, a sessão do navegador pode estar `locked` (bloqueio por inatividade): a API responde `423` até `POST /auth/unlock`. As tarefas de fundo seguem rodando enquanto o processo estiver `open`.

## Autenticação e sessão (ADR 0003)

- Senha mestra com no mínimo 10 caracteres.
- Sessão: token opaco de 32 bytes no cookie `__Host-cupula_session` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, sem `Domain`). `cupula.localhost` é contexto seguro para o navegador mesmo em http, então o `Secure` vale ali. O banco guarda apenas o SHA-256 do token.
- Expiração absoluta de 7 dias; bloqueio por inatividade configurável (padrão 15 minutos), decidido pelo servidor. Requisições automáticas do cliente (consulta periódica do sino, `GET /status`) levam `X-Cupula-Background: 1` e não renovam o prazo.
- Reautenticação: `PATCH /settings` que troca `backup.dir` e `POST /export` exigem `password` no corpo, conferida pelo cofre com o mesmo limite de tentativas.
- Cada falha de senha e cada espera do limite viram uma linha `warn` no log (`event`, `action`, `requestId`, contagem), sem senha nem token.
- Tentativas: a partir da 5ª falha seguida, espera de 30 s que dobra até 15 min. O estado fica em `auth-state.json` para sobreviver a reinício.
- Resposta de falha é sempre a mesma mensagem genérica.

## Segurança HTTP

Ordem dos middlewares em toda requisição:

1. `Host` precisa ser `cupula.localhost:<porta>`; senão `403` (DNS rebinding). Exceção: GET ou HEAD fora de `/api` em `127.0.0.1:<porta>` ou `localhost:<porta>` recebe `308` para o mesmo caminho em `http://cupula.localhost:<porta>`, montado com valores do servidor.
2. Se houver `Origin`, precisa ser `http://cupula.localhost:<porta>`. `Sec-Fetch-Site` só pode ser `same-origin`, `none` ou ausente; fora da `/api`, navegação de documento (`Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`, GET/HEAD) passa com qualquer valor, porque só recebe o front. Preflight `OPTIONS` é recusado. Sem CORS.
3. Métodos que alteram estado exigem o cabeçalho `X-Cupula-Request: 1` e `Origin` presente e válido (CSRF).
4. Cabeçalhos: CSP (`default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy` restritiva.
5. Limite de tamanho de corpo (1 MiB para JSON; uploads têm limite próprio).
6. Sessão e estado (`401` sem sessão, `423` bloqueada).
7. Validação Zod de params, query e corpo.
8. Tratador de erros: resposta `{ error: { code, message } }`, sem stack trace; detalhes só no log do servidor, sem dados sensíveis.

Respostas de arquivos enviados pelo usuário levam `Content-Security-Policy: sandbox; default-src 'none'`, `nosniff` e `Content-Disposition` montado pelo servidor. Só tipos seguros são servidos `inline` (png, jpeg, webp, gif, avif, pdf, áudio, vídeo, texto puro); o resto, incluindo SVG e HTML, vai como `attachment`.

## Banco de dados

Convenções:

- Toda tabela: `id` (UUIDv7, texto), `user_id`, `created_at`, `updated_at` (inteiro, milissegundos UTC), `deleted_at` (nulo ou milissegundos; exclusão lógica).
- Datas sem hora: texto `AAAA-MM-DD`. Dinheiro: inteiro em centavos.
- Nomes de tabela e coluna em inglês, `snake_case`; no TypeScript, `camelCase`.
- Consultas sempre parametrizadas pelo Drizzle; nada de SQL concatenado.
- Todo acesso filtra por `user_id` e `deleted_at IS NULL`, por meio de helpers do pacote `db`.

Tabelas da fase 0:

| Tabela                | Colunas além das padrão                                                                                                                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`               | `display_name`, `locale`, `timezone`                                                                                                                                                                                       |
| `sessions`            | `token_hash` (único), `expires_at`, `last_seen_at`, `locked_at`, `user_agent`                                                                                                                                              |
| `settings`            | `key` (único por usuário), `value_json`                                                                                                                                                                                    |
| `activity_log`        | `actor_type` (user, agent, mcp, system, sync), `actor_id`, `action` (create, update, delete, restore, custom), `entity_type`, `entity_id`, `summary`, `before_json`, `after_json`, `request_id`, `undone_at`, `undo_of_id` |
| `links`               | `source_type`, `source_id`, `target_type`, `target_id`, `relation`, `meta_json`; único por (origem, destino, relação)                                                                                                      |
| `tags`                | `name`, `name_key` (nome normalizado; único por usuário), `color`                                                                                                                                                          |
| `taggings`            | `tag_id`, `entity_type`, `entity_id`; único por (tag, entidade)                                                                                                                                                            |
| `files`               | `storage_key`, `sha256`, `mime`, `size`, `original_name`, `extracted_text`, `width`, `height`                                                                                                                              |
| `attachments`         | `file_id`, `entity_type`, `entity_id`, `position`                                                                                                                                                                          |
| `custom_field_defs`   | `entity_type`, `key`, `label`, `field_type`, `options_json`, `position`                                                                                                                                                    |
| `custom_field_values` | `def_id`, `entity_id`, `value_json`                                                                                                                                                                                        |
| `life_areas`          | `name`, `color`, `icon`, `position`                                                                                                                                                                                        |
| `reminders`           | `entity_type`, `entity_id`, `title`, `due_at`, `rrule`, `status` (pending, fired, done, dismissed), `snoozed_until`                                                                                                        |
| `notifications`       | `reminder_id`, `title`, `body`, `link`, `read_at`                                                                                                                                                                          |
| `jobs`                | `kind`, `payload_json`, `run_at`, `status` (pending, running, done, failed), `attempts`, `last_error`, `locked_at`, `finished_at`                                                                                          |
| `backups`             | `path`, `size`, `sha256`, `kind` (auto, manual, pre_migration), `verified_at`                                                                                                                                              |
| `search_fts`          | tabela virtual FTS5: `entity_type`, `entity_id`, `user_id` (não indexados), `title`, `body`; tokenizer `unicode61 remove_diacritics 2`                                                                                     |

Migrações: SQL versionado gerado pelo drizzle-kit em `packages/db/drizzle`, aplicado na abertura do banco. Antes de aplicar migração pendente em banco existente, o servidor faz um backup `pre_migration`.

## Serviços de domínio (ADR 0004)

- Todo método recebe `ctx` e uma entrada já validada: `ctx = { userId, actor: { type, id? }, requestId, now() }`.
- Toda alteração passa por um helper que executa em transação e grava em `activity_log` o antes e o depois.
- Registro de entidades: cada módulo registra `entityType → tabela`. Vínculos, tags, anexos, busca e desfazer usam esse registro; `entity_type` desconhecido é erro de validação.
- Desfazer genérico: `create` vira exclusão lógica, `update` restaura o `before_json`, `delete` restaura o registro. Gera nova entrada no log apontando `undo_of_id`.
- Erros de domínio são tipados (`NotFound`, `Validation`, `Conflict`, `Forbidden`, `Locked`) e o servidor os traduz em status HTTP.
- Segredos e conteúdo sensível não entram em `summary` do log.

## API da fase 0

Prefixo `/api/v1`. Todos os corpos e respostas têm schema Zod em `packages/contracts`, de onde sai o OpenAPI servido em `/api/v1/openapi.json`.

| Método e rota                                                                     | Função                                                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `GET /status`                                                                     | estado do servidor, se há sessão, se está bloqueada, versão                    |
| `POST /auth/setup`                                                                | cria a senha mestra, o cofre, o banco e a primeira sessão                      |
| `POST /auth/login`                                                                | abre o banco se estiver selado e cria sessão                                   |
| `POST /auth/logout`                                                               | encerra a sessão                                                               |
| `POST /auth/lock`, `POST /auth/unlock`                                            | bloqueio manual e desbloqueio                                                  |
| `POST /auth/change-password`                                                      | troca a senha (exige a atual) e encerra as outras sessões                      |
| `GET /auth/session`                                                               | dono da sessão e validade (usado pelo portão de sessão do web)                 |
| `GET /settings`, `PATCH /settings`                                                | preferências tipadas; trocar `backup.dir` exige `password` no corpo            |
| `GET /activity`, `POST /activity/:id/undo`                                        | log de atividades com paginação por cursor; desfazer                           |
| `POST /files`, `GET /files/:id`, `GET /files/:id/meta`, `DELETE /files/:id`       | upload multipart, conteúdo, metadados, exclusão lógica                         |
| `GET /links`, `POST /links`, `DELETE /links/:id`                                  | vínculos genéricos                                                             |
| `GET /tags`, `POST /tags`, `PATCH /tags/:id`, `DELETE /tags/:id`, `PUT /taggings` | tags                                                                           |
| `GET /taggings`                                                                   | tags de uma entidade (`entityType` e `entityId`)                               |
| `GET /life-areas`, `POST`, `PATCH /:id`, `DELETE /:id`                            | áreas da vida                                                                  |
| `PUT /life-areas/order`                                                           | grava a ordem inteira numa transação e numa única entrada de atividade         |
| `GET /reminders`, `POST`, `PATCH /:id`, `DELETE /:id`                             | lembretes; a lista aceita `status` (vírgula) e pagina por cursor de `dueAt`    |
| `GET /notifications`, `POST /notifications/:id/read`                              | notificações                                                                   |
| `GET /search?q=`                                                                  | busca global FTS5                                                              |
| `GET /backups`, `POST /backups`, `POST /backups/:id/verify`                       | lista, backup manual, verificação de integridade                               |
| `POST /export`                                                                    | exportação completa em claro (exige `password`) para `data/exports/<carimbo>/` |
| `GET /system/jobs`                                                                | estado do agendador                                                            |
| `GET /openapi.json`                                                               | documento OpenAPI gerado a partir dos schemas Zod                              |

Restauração de backup e importação de exportação rodam por linha de comando com o servidor parado (`npm run restore`, `npm run import`), porque trocam o banco inteiro.

## Arquivos

- Limite padrão de 50 MiB por arquivo.
- Tipo detectado pelos magic bytes do conteúdo; a extensão e o `Content-Type` enviados pelo cliente são ignorados.
- Nome no disco é o id gerado pelo servidor. O nome original fica só no banco e é saneado antes de ir para `Content-Disposition`.
- `FileStore` recusa qualquer chave que não seja um id válido (sem `/`, `\`, `..`).

## Agendador

Tabela `jobs` e um laço no processo (intervalo de 30 s). Cada tipo de tarefa registra um manipulador. Tarefas da fase 0: `backup.daily`, `reminders.fire`, `sessions.cleanup`. Falha registra `last_error` sem dados sensíveis e reagenda com recuo.

## Backup e exportação (ADR 0005)

- Backup: pasta `backups/<carimbo UTC>/` com cópia consistente do banco com `VACUUM INTO` (a API de backup online do SQLite não funciona com banco cifrado nesta biblioteca; a cópia é gravada em arquivo temporário e renomeada no fim), `keystore.json`, os arquivos (ligação física quando possível, cópia quando não) e `manifest.json` com SHA-256 de cada item. Mantém os últimos 14 automáticos. Como banco e arquivos já são criptografados, o backup é sempre criptografado e depende da senha mestra. A pasta é montada em `.<carimbo>-<12 hex>.partial` e só recebe o nome final ao terminar; duas execuções no mesmo segundo recebem sufixo `-2`, `-3` e assim por diante, inclusive se o nome for tomado entre a conferência e o `rename`.
- Verificação: confere o manifesto e abre a cópia do banco com `PRAGMA integrity_check`.
- Exportação: JSON com todas as linhas de todas as tabelas e os arquivos decifrados. É em claro por definição; a interface avisa antes e pede a senha mestra. Também usa pasta provisória (`<carimbo>.partial`), renomeada só ao concluir. Na abertura do cofre, pastas `*.partial` órfãs de exportação e backup são apagadas (só dentro da raiz, sem seguir ligação).
- Pasta de backup: só caminho absoluto local (letra de unidade no Windows; `/` nos outros). Rede (UNC), `\\?\`, `\\.\`, relativo, `.`/`..`, caractere de controle, nome de dispositivo e pasta dentro de `files/` são recusados (`validateBackupDir`).
- Limpeza: só apaga pasta com nome de carimbo, que não seja ligação/junção e cujo caminho real seja filho direto da raiz atual ou da padrão.
- Importação: ignora `backups`, `jobs` e `sessions` (estado da máquina de origem).

## Limitações conhecidas da fase 0

Decisões aceitas agora, com o gatilho para rever (REV-0-08):

- `VACUUM INTO`, `PRAGMA integrity_check` e a montagem da exportação rodam na thread principal do servidor. Durante um backup ou exportação, as outras requisições esperam. O custo é aceitável com o banco da fase 0 (dezenas de MB); a partir de ~100 MB, ou se um backup passar de ~500 ms, essas tarefas passam para `worker_threads` com conexão própria.
- O download de arquivo e o upload fazem cópias em memória (`Uint8Array`, `formData`). O limite de 50 MiB por arquivo mantém isso sob controle; acima disso, o caminho vira streaming.
- `index.html` é lido uma vez por processo; trocar o front compilado exige reiniciar o servidor (ou um novo deploy).
- As configurações do usuário ficam em cache em memória enquanto o cofre está aberto; o cache é invalidado ao fim de `settings.patch`, com sucesso ou erro. Leitura feita fora da API (importação, restauração) não passa pelo cache, porque abre um cofre novo. `backup.dir` muda com senha mestra e o mesmo `patch` invalida, então a próxima requisição já vê o valor novo.

## Anotações (fase 1)

Contrato completo em `docs/contratos/fase-1.md`; segurança em `docs/seguranca/fase-1.md`; medições em `docs/medicoes/fase-1.md`.

- **Tabelas** (migrações `0004_notes` e `0005`): `pages` (metadados e árvore), `page_contents` (documento, texto plano, revisão), `page_versions`, `note_templates`, `note_db_fields`, `note_db_rows`; `links` passou a aceitar vínculo pendente (`target_id` nulo + `target_title_key`) para `[[título]]` de nota que ainda não existe; `reminders.block_id` prende lembrete a um bloco.
- **Documento**: JSON do ProseMirror com vocabulário fechado (`EDITOR_NODES`/`EDITOR_MARKS` em `packages/contracts/src/notes-doc.ts`), validado inteiro no servidor a cada gravação vinda do cliente (512 KiB, 5 000 nós, profundidade 8). O que o servidor já validou é lido do banco por um caminho tipado barato; registro corrompido vira `IntegrityError`.
- **Gravação**: conteúdo fora do `mutate` (ADR 0008), com revisão otimista e `409` com `details.currentRevision`. O front salva 800 ms depois de parar de digitar e faz flush ao sair da rota, esconder a aba ou fechar.
- **Versões**: automática a cada 10 min de edição, antes de restaurar, no fim da sessão (`POST /pages/{id}/versions/session-end`) e manual.
- **Vínculos e grafo**: `[[` no editor busca em `GET /pages/link-targets`; ao salvar, o domínio recalcula os vínculos da página e resolve os pendentes quando surge uma nota com o título. Grafo limitado a 500 nós e 2 000 arestas, com `truncated`.
- **Lixeira**: exclusão manda a página e as filhas para a lixeira; restaurar devolve só o que foi junto. Purga (excluir de vez, esvaziar, job `notesPurgeDeleted` depois de 30 dias) apaga conteúdo, versões, vínculos, linhas do bloco, índice, histórico e anexos sem outra referência viva.
- **Modelos**: 7 embutidos em código (`packages/domain/src/note-templates.ts`, `ref` `b.*`) e os do usuário em `note_templates`; embutido se edita duplicando.
- **Editor** (`packages/editor`): TipTap 3 com `injectCSS: false` (o CSS base está em `editor.css`, só tokens), colagem pelo DOMPurify, prévia de PDF em moldura sem `sandbox` (só PDF, só da própria origem).
- **Front**: `/anotacoes/*` em bloco lazy próprio (~790 kB, ~242 kB gzip), por causa do editor.

## Desenvolvimento

- `npm run dev` sobe o servidor e o Vite; abra `http://cupula.localhost:5173`. O proxy reescreve `Host` para `cupula.localhost:<porta da API>` e só troca o `Origin` do próprio front.
- `.npmrc` tem `ignore-scripts=true`: nenhum pacote roda script na instalação. Os nativos (`better-sqlite3-multiple-ciphers`, `@node-rs/argon2`, `esbuild`) vêm pré-compilados.
- Depois de clonar, rode uma vez `npm run prepare` para ativar o hook de varredura de segredos (`.githooks/pre-commit`).
