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
4. Cabeçalhos: CSP (`default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`; o hash é do `<style>` vazio do FullCalendar, ver "Calendário, tarefas e rotinas (fase 2)"), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy` restritiva.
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

## Calendário, tarefas e rotinas (fase 2)

Contrato completo em `docs/contratos/fase-2.md`; segurança em `docs/seguranca/fase-2.md` e no spike `docs/seguranca/fase-2-spike-csp.md`; revisão em `docs/revisao/fase-2.md`; QA em `docs/qa/fase-2.md`; medições em `docs/medicoes/fase-2.md`. As duas decisões estruturais estão em `docs/adr/0009-series-excecoes-e-feed-por-provedores.md` e `docs/adr/0010-rotina-evento-e-habito.md`.

### Migrações 0006, 0007 e 0008

- `0006_agenda`: cria `calendars`, `events`, `event_exceptions`, `tasks`, `task_completions`, `routines`, `routine_steps` e `routine_checks`; acrescenta `reminders.occurrence_at` e o índice único parcial `reminders_occurrence_uq (user_id, entity_type, entity_id, occurrence_at, due_at) WHERE occurrence_at IS NOT NULL AND deleted_at IS NULL`. As colunas do Google (`calendars.origin`, `calendars.google_calendar_id`, `events.origin`, `events.google_event_id`, `events.google_etag`, `events.google_recurring_event_id`, `events.external_updated_at`) nascem nulas, com `origin = 'local'`, para a fase 3 não precisar reconstruir tabela.
- `0007_task_reminder`: `tasks.reminder_offset_minutes`, o offset do aviso da tarefa (2.11).
- `0008_lame_the_fallen`: `tasks.due_key` e `tasks.priority_rank`, mais o índice `tasks_order_idx`, com backfill das linhas existentes. É o conserto do REV-2-05: a lista de tarefas ordena e pagina por coluna indexada, não por expressão.
- Nenhuma tabela anterior é reconstruída. Fora o backfill do 0008, não há preenchimento de dados.

### Série + exceções, expandida na leitura (ADR 0009)

- `events` guarda a **série**: `start_at`/`end_at` da primeira ocorrência, `time_zone`, `rrule` (nulo = evento único) e `duration` implícita no par.
- Uma ocorrência alterada ou cancelada vira **uma linha em `event_exceptions`**, identificada por `recurrence_at` — o instante em que ela começaria pela regra, em UTC (ou a meia-noite local, no dia inteiro). `kind` é `override` (campo nulo herda da série) ou `cancelled`. `moved` não existe: é `override` com `start_at` diferente de `recurrence_at`.
- Ocorrência **nunca é materializada**. Toda leitura expande a série dentro da janela pedida, com `expandSeries`/`nextAfter` de `packages/domain/src/recurrence.ts`.
- `event_exceptions` aceita até 500 linhas vivas por série; passar disso é `409` (`LIMITS.eventExceptions`). Não é entidade de topo: não tem tag, vínculo, anexo, busca nem desfazer isolado.
- Dia inteiro é data local (`start_date`/`end_date` inclusivos) com `start_at`/`end_at` **derivados** (00:00 local do início até 00:00 local do dia seguinte ao fim); evento com hora é instante UTC com fuso IANA obrigatório, o fuso do evento. A invariante "derivado é igual ao que a data diz" é conferida na leitura. As conversões ficam em `packages/domain/src/calendar-time.ts`, com `Intl` e DST tratado nos dois sentidos.
- A divisão de série (`scope=following`) troca `COUNT` por `UNTIL = corte − 1 ms` na série velha e recalcula `COUNT` na nova; sem `COUNT`, o `UNTIL` é herdado.

### Gramática RRULE fechada (`packages/contracts/src/rrule.ts`)

- Uma implementação só, pura (sem Zod, sem a biblioteca `rrule`), usada pelo schema da rota **e** pelo domínio. Duas gramáticas já divergiram (REV-2-11).
- Alfabeto: ASCII imprimível, só `A-Z`, `0-9`, `=`, `;`, `,`, `:` e `-`, até `LIMITS.rrule` (500 caracteres).
- Partes permitidas: `FREQ`, `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`, `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`, `WKST`. Qualquer outra é recusada antes de qualquer parser.
- `FREQ` só `DAILY`, `WEEKLY`, `MONTHLY` e `YEARLY`; `INTERVAL` 1–366; `COUNT` 1–500; `COUNT` e `UNTIL` juntos são recusados; `UNTIL` no formato `AAAAMMDDTHHMMSSZ`.
- Na **escrita**, `UNTIL` precisa cair entre hoje − 5 anos e hoje + 50 anos. Na **leitura**, a janela é ignorada: regra que terminou há mais de 5 anos é série terminada, não regra inválida (SEG-2-02). `enforceUntilWindow: false` é o que separa os dois caminhos.
- O texto gravado é a forma canônica (`rrule.toString()`), então a leitura nunca interpreta texto cru do usuário e a comparação de regras da fase 3 fica trivial.
- A expansão avança o `dtstart` por períodos inteiros até a janela antes de perguntar as ocorrências, o que corta a varredura de anos de histórico (SEG-2-01). Tetos: 400 ocorrências por série e 1 000 iterações por consulta; estourar não é erro, a resposta marca `truncated`.
- Regra corrompida no banco não derruba o feed nem o job do horizonte: a linha é pulada com `warn` que leva só o id (SEG-2-02).

### Feed único da agenda, com provedores

- `AgendaService.feed` (`packages/domain/src/services/agenda.ts`) é o **único** caminho para "o que tem neste intervalo". Nenhuma tela junta fontes por conta própria.
- Cada fonte registra um `AgendaProvider` no `AgendaRegistry` (`packages/domain/src/agenda/registry.ts`): `id`, `label`, `palettes`, `icon` e `expand(ctx, range, budget)`. Registrar o mesmo `id` duas vezes é erro de construção. Nesta fase: eventos, tarefas, rotinas e lembretes, em `packages/domain/src/agenda/providers/`.
- O serviço valida a janela (62 dias), resolve as fontes pedidas (`sources` desconhecida é `400`), distribui orçamento de **400 itens por fonte e 1 000 no total**, junta, ordena por `(start, id, occurrenceAt, kind)`, pagina por cursor e marca `truncated` quando o orçamento cortou. O provedor devolve `limit + 1` itens como sonda de truncamento; o corte é feito depois da ordenação, então a próxima página continua de onde a grade parou.
- O cursor é `base64url` de `start.id.occurrenceAt.kind`; cursor inválido é `400`. A paginação filtra a lista já expandida e reexpande a janela a cada página — o custo é limitado pelos tetos acima.
- Erro de provedor **derruba a consulta**, com `log` do `id` da fonte (erro de programação não vira grade vazia).
- `AgendaOccurrence` é fechado e igual para toda fonte: `kind`, `id`, `occurrenceAt`, `title`, `start`, `end`, `allDay`, `timeZone`, `palette`, `icon`, `sourceId` (calendário, quando é evento), `navigable` e `meta` (status, prioridade, ids, passos marcados, deslocamento, link já validado).
- Identidade visual por fonte, cor **e** ícone: evento usa a paleta do calendário e `calendar-days`; tarefa usa `orange` (área `goals`) e `square-check`; rotina usa `green` (`finance`) e `list-checks`; lembrete usa `amber` (`notes`) e `alarm-clock`.
- Um item por ocorrência de entidade. Lembrete de evento, tarefa ou rotina **não** vira item: ele é o aviso daquele item. Lembrete avulso (sem `entity_type`) e lembrete de bloco de nota (`entity_type='page'`) viram item, e este último leva o link `/anotacoes/<pageId>#b-<blockId>`.

### Escopos de escrita em série

- Toda escrita em evento de série recebe `scope=this|following|all`, com `occurrence` obrigatória em `this` e `following`.
- `this`: cria ou atualiza **uma linha** em `event_exceptions` (`override`, ou `cancelled` ao apagar). A ocorrência é validada contra a regra antes de gravar; ocorrência que não pertence à regra é `400` e não deixa exceção órfã. Campos da série (`calendarId`, `pageId`, `reminderMinutes`, `rrule`) são recusados nesse escopo e têm rota própria.
- `following`: **divide a série** em uma transação — a velha recebe `UNTIL`, a nova nasce no corte com as exceções a partir dele e a edição pedida. `EventWriteResult.split` devolve `oldEventId` e `newEventId` para a tela recarregar as duas.
- `all`: atualiza a série inteira e mantém as exceções existentes.
- Evento único ignora o escopo e não pergunta nada.

### Revisão otimista (`409`)

- `events`, `tasks` e `routines` têm `revision`, inteiro que começa em 1 e sobe a cada alteração efetiva.
- Toda escrita no evento, na tarefa ou na rotina manda `baseRevision` obrigatória; ausente ou não inteira é `400`. Divergente é `409 conflict` com `details: { currentRevision, updatedAt }` e **nada** gravado.
- No diálogo, a barra de conflito oferece "manter a minha" (reenvia com a revisão nova) e "usar a do servidor". No arrasto da grade não há texto digitado a perder: o cliente descarta o gesto, recarrega a janela e avisa por toast.

### Atividade e desfazer

- Evento, calendário, tarefa, rotina, passo e marcação de passo passam por `Core.mutate`, com retrato antes/depois em `activity_log`. Nenhuma escrita desta fase usa transação direta.
- São desfazíveis por `POST /activity/:id/undo`: criar, editar, apagar, mover, redimensionar, concluir e reabrir tarefa, marcar e desmarcar passo, reordenar calendário e tarefa.
- Manipuladores sem tabela própria (`registerUndoHandler`): `event_series` (desfaz a divisão: apaga a série nova e devolve a regra velha), `event_delete` (restaura a série e as exceções que caíram junto), `event_occurrence` (desfaz uma ocorrência de `scope=this`, inclusive removendo a exceção criada por um arrasto), `task_delete` (restaura a tarefa e as subtarefas), `task_move` e `calendar_order`.
- O desfazer de ocorrência é o caminho do "Desfazer" do arrasto na grade: o retrato guarda a exceção anterior e a revisão da série; se a série mudou depois, o desfazer recusa com `409` em vez de sobrescrever.
- Não são desfazíveis: disparo de lembrete, geração de ocorrências pelo job do horizonte e poda de histórico.

### Lembretes por ocorrência

- O evento guarda a intenção em `reminder_minutes` (até 3 offsets, 0–10 080). Tarefa e rotina guardam um offset próprio (`tasks.reminder_offset_minutes`, `routines.reminder_offset_minutes`).
- O job `agenda.reminder_horizon` roda **de hora em hora** e garante **uma linha em `reminders` por ocorrência futura dentro de 30 dias**, com `entity_type = 'event' | 'task' | 'routine'`, `entity_id`, `occurrence_at` e `due_at = occurrence_at − offset`.
- A idempotência é o índice único de `reminders_occurrence_uq`. O job é reconciliador: linha que deixou de corresponder a uma ocorrência válida (item apagado, ocorrência cancelada, horário ou offset alterado) é apagada e recriada no ciclo seguinte; linha já disparada não volta.
- Editar o item apaga as pendentes futuras; apagar o item apaga as pendentes. Adiar ("soneca") é por ocorrência, porque cada ocorrência tem a sua linha, e continua no `snoozed_until` da fase 0.
- Teto de **2 000 linhas pendentes por usuário**; acima disso o job para de criar e falha com `jobs.last_error` só com a contagem.
- O disparo continua sendo **só** `reminders.fire`, que é o único que escreve em `notifications`.
- Lembrete avulso com `rrule` (pendência da fase 0) passa a andar: ao disparar, grava a notificação e a ocorrência, calcula a próxima com `nextAfter` e mantém `pending` com o `due_at` novo; quando a regra acaba, vira `fired`. Regra antiga inválida não derruba o laço: `warn` sem o texto da regra, `fired` e segue.
- O link da notificação é montado **no servidor**, só com ids e datas: evento `/calendario?evento=<id>&data=<AAAA-MM-DD>`, tarefa `/calendario/tarefas?tarefa=<id>`, rotina `/calendario/rotinas?rotina=<id>&dia=<AAAA-MM-DD>`, lembrete avulso `/?lembrete=<id>` e bloco de nota `/anotacoes/<pageId>#b-<blockId>`.

### Jobs da fase 2

| Kind                      | Frequência | O que faz                                                                                                                         |
| ------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `agenda.reminder_horizon` | 1×/hora    | garante as linhas de `reminders` das ocorrências dos próximos 30 dias; idempotente, reconciliador e com teto de 2 000 por usuário |
| `agenda.prune`            | 1×/dia     | apaga `task_completions` e `routine_checks` com mais de 2 anos e as `event_exceptions` de séries excluídas há mais de 30 dias     |

Os dois são registrados em `packages/domain/src/services/index.ts` e criados na abertura do cofre. Nenhum é desfazível.

### Nota ↔ item, por `page_id`

- `events`, `tasks` e `routines` têm `page_id` nulo, com índice. É relação de **posse**: no máximo uma nota por item, e não passa por `links`.
- `GET /pages/:id/attached` lista tarefas, eventos e lembretes presos à nota (até 50 de cada), filtrando `user_id` além de `page_id`.
- Criar a partir da nota preenche a coluna: `POST /tasks` com `pageId` e `POST /tasks/from-checklist` (o item continua na nota; a tarefa nasce com o texto e o `page_id`).
- A purga da nota **desliga** a ligação (`page_id = null`) e mantém tarefa, evento e rotina vivos, dentro da transação da purga. Apagar uma nota não apaga compromisso nem tarefa.

### Calendário padrão

- `calendars` guarda nome, paleta (uma das oito cores), posição, visibilidade e padrão. Teto de 20 por usuário; apagar exige calendário sem evento (`409` com a contagem); `PUT /calendars/order` recebe a lista completa.
- O calendário **"Pessoal"** (azul, padrão) é criado na **abertura do cofre**, por `CalendarsService.ensureDefault`, de forma idempotente. `GET /calendars` é só leitura (SEG-2-10): a leitura não cria nem grava histórico.
- `settings.calendar` guarda `weekStartsOn`, `hiddenSources` e `defaultCalendarId`; `timeZone` é a única forma de editar `users.timezone` e não é duplicado em `settings.value_json`.

### API da fase 2

| Família                       | Rotas                                                                                                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Calendários                   | `GET/POST /calendars`, `PATCH/DELETE /calendars/:id`, `PUT /calendars/order`                                                                                                                            |
| Eventos                       | `GET/POST /events`, `GET/PATCH/DELETE /events/:id`, `POST /events/:id/move`, `POST /events/:id/duplicate`, `PUT /events/:id/reminders`, `PUT /events/:id/page`                                          |
| Agenda                        | `GET /agenda/feed`, `GET /agenda/sources`                                                                                                                                                               |
| Tarefas                       | `GET/POST /tasks`, `GET /tasks/today`, `GET/PATCH/DELETE /tasks/:id`, `POST /tasks/:id/complete`, `POST /tasks/:id/reopen`, `POST /tasks/:id/move`, `PUT /tasks/:id/page`, `POST /tasks/from-checklist` |
| Rotinas                       | `GET/POST /routines`, `GET /routines/today`, `GET/PATCH/DELETE /routines/:id`, `PUT /routines/:id/steps`, `POST /routines/:id/check`                                                                    |
| Páginas, busca, configurações | `GET /pages/:id/attached`, `GET /search?entityTypes=event,task,routine`, `GET/PATCH /settings` (bloco `calendar`)                                                                                       |

As listas longas paginam por cursor (padrão 50, teto 100); as curtas declaram o teto (`calendars` 20, `routines` 50, `agenda/sources` 4).

### Integrações entre áreas (I1–I11)

Resumo da seção 2.16 do contrato, que é a referência e fixa o teste de cada ligação:

- **I1**: lembrete avulso, inclusive os criados antes da fase 2, aparece no feed do dia dele.
- **I2**: lembrete de bloco de nota aparece no calendário e abre a nota no bloco.
- **I3**: lembrete avulso com `rrule` aparece em cada ocorrência e dispara de novo.
- **I4**: lembrete de evento, tarefa e rotina avisa sem duplicar o item na grade.
- **I5**: evento, tarefa e rotina ligados à nota, nos dois sentidos.
- **I6**: item de checklist da nota vira tarefa ligada à nota.
- **I7**: captura rápida da Início cria tarefa.
- **I8**: busca global acha evento, tarefa e rotina e abre o item certo.
- **I9**: notificação abre o item certo.
- **I10**: Início mostra agenda e tarefas/rotinas de hoje pelo mesmo feed.
- **I11**: fonte nova entra com um provedor registrado, sem mudar a rota (o id também precisa entrar na lista fechada do contrato; ver "Divergências").

### Front: FullCalendar 6.1.22

- Pacotes `@fullcalendar/core`, `react`, `daygrid`, `timegrid`, `list` e `interaction`, todos **6.1.22**, todos MIT. Nenhum plugin premium e nenhum `@fullcalendar/rrule`: a recorrência é expandida no servidor.
- O adaptador `apps/web/src/pages/calendar/fullcalendar-adapter.tsx` recebe `AgendaOccurrence[]` e traduz para `EventInput` (`id` = `kind:id:occurrenceAt`, `start`/`end`, `allDay`, `backgroundColor: 'transparent'`, classe e `data-*` por fonte). Ele **não chama a API**: repassa `datesSet`, `eventClick`, `eventDrop`, `eventResize` e `select` para a casca.
- As quatro visões (mês, semana, dia e agenda) e a grade compacta leem o mesmo `AgendaOccurrence`; trocar a biblioteca por visões próprias não toca em API nem em domínio.
- A cor sai de tokens: `palette` vira `data-area` (mapa `AREA_BY_PALETTE`) e o texto/fundo vêm de `--area-soft`/`--area-deep`. Nenhum `#RRGGBB`.
- Acessibilidade: cada evento da grade vira `role="button"`, `tabindex="0"` e nome "10:00–11:00, Dentista, evento do calendário Pessoal"; células de dia recebem `role="gridcell"` e nome; a tabela recebe `aria-rowcount`/`aria-colcount`. A visão de agenda é a visão acessível oficial; a navegação por setas entre células existe na lista compacta (celular), não na grade do FullCalendar.
- CSP: `packages/ui` e a política não mudaram, com **um** acréscimo em `style-src`, o hash SHA-256 da string vazia. O FullCalendar não publica CSS; na montagem cria **um** `<style data-fullcalendar>` vazio e insere as regras por `sheet.insertRule`, que a CSP não reavalia. O hash do texto vazio é o que autoriza o elemento. O adaptador remove do CSSOM o `@font-face` embutido dos ícones (`fcicons`, uma fonte em `data:`), que `font-src 'self'` bloquearia; a política não é afrouxada por isso. Detalhes em `SECURITY.md` e no spike.
- As telas de tarefas e rotinas moram em `/calendario/tarefas` e `/calendario/rotinas`, dentro da área de Calendário (`areas.ts` não muda).

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código. Estas são as diferenças encontradas:

- **Migrações 0007 e 0008 não estavam no contrato** (3.1/3.3). O 0007 acrescenta `tasks.reminder_offset_minutes`, que a seção 2.11 já pedia mas a tabela de `tasks` não listava. O 0008 acrescenta `due_key`, `priority_rank` e `tasks_order_idx`, com backfill, para a lista de tarefas usar índice (REV-2-05).
- **Índice único do Google em `events`**: o contrato escreve `(user_id, google_calendar_id, google_event_id)`, mas `google_calendar_id` só existe em `calendars`; o índice criado é `events_google_uq (user_id, calendar_id, google_event_id)`.
- **Terceiro e quarto manipuladores de desfazer**: o contrato (2.9) lista `event_series` e `event_delete`; o código tem também `event_occurrence` (desfazer "só este" e o arrasto, QA-2-15) e `task_delete` (devolver as subtarefas, REV-2-04).
- **"Pessoal" é criado na abertura do cofre**, não na primeira leitura: o contrato (4.2) fala em "primeiro uso", e o SEG-2-10 mostrou que a leitura não deve escrever. `GET /calendars` passou a ser só leitura.
- **Aba "Concluídas"** existe na tela de tarefas, mas não há `view=done` na API: a lista lê `view=all` e filtra `status='done'` no cliente (QA-2-06).
- **`GET /events` filtra série já terminada** com até 20 rodadas de leitura; o contrato (5.2) só fala em "resumos por calendário e faixa".
- **Fonte nova não é só um arquivo.** `AgendaSourceId` e `AgendaOccurrence.kind` são listas fechadas em `packages/contracts/src/agenda.ts`, e a query só resolve fonte que esteja nelas. O teste de I11 registra um provedor de mentira com um id existente (`tasks`) num registro próprio. Uma área nova (hábitos, finanças, aniversários) acrescenta o arquivo do provedor, a linha de registro **e** o id — e, se o item tiver outra natureza, o `kind` — ao contrato, mais o rótulo e o ícone no front. A rota e o serviço não mudam.

### Limitações conhecidas da fase 2

- **Navegação por setas dentro da grade** do FullCalendar não existe: o callback de montagem da célula não permite refazer o foco. A grade tem `role`, contagens e nomes; a navegação por teclado por célula fica na lista compacta, e a visão de agenda é o caminho acessível completo (REV-2-07, aceito e comentado no adaptador).
- **Cada página do feed reexpande a janela inteira.** O cursor pagina a lista já expandida, não o banco; os tetos de 62 dias, 400 itens por fonte e 1 000 iterações por série mantêm o custo limitado, e um orçamento agregado de 1 500 candidatos por consulta (fatia por provedor) marca `truncated` quando estoura; o job do horizonte tem teto de 2 000 candidatos por rodada, com retomada (SEG-2-01 fechado antes da fase 3).
- **A lista `GET /events` pode devolver menos que o `limit`** quando muitas séries já terminaram: ela descarta as terminadas e para depois de 20 rodadas de leitura.
- **`truncated` é sinal de corte, não de fim**: a tela mostra o aviso e o atalho para a agenda, mas o "carregar mais" da grade e o aviso de truncamento não foram exercitados no QA.
- **Filtro por tag** existe na tela de tarefas, mas o QA não o exercitou de ponta a ponta (o cofre de teste não tinha tags); o filtro por nota foi conferido.
- **Fuso na grade**: todas as visões mostram a hora no fuso do usuário e marcam a origem quando ela difere do fuso do evento; a hora de parede do fuso do evento não é desenhada na grade, só a marca.
- O **hash do `<style>` vazio** autoriza qualquer `<style>` vazio, não só o do FullCalendar. Sem sink de HTML no app, o risco residual é baixo e está descrito em `SECURITY.md`.
- Arquivo, download e backup continuam com as limitações da fase 0; a fase 3 (Google) e a fase 4 (hábitos) não entram nesta fase.

## Integração com o Google Calendar (fase 3)

Contrato em `docs/contratos/fase-3.md`; segurança em `docs/seguranca/fase-3.md`; revisão em `docs/revisao/fase-3.md`; QA em `docs/qa/fase-3.md`; a decisão do dono é a 12 do `PROGRESSO.md`. É a primeira fase que fala com a internet: **a conexão é o interruptor** — desligada, nada é enviado, nada é pedido, e o app funciona como na fase 2. As decisões estruturais estão em `docs/adr/0011-google-calendar-escopo-e-motor.md`; o passo a passo do Google Cloud é o do `README.md`, seção "Google Calendar (opcional)", e as duas variáveis vivem no `.env` da raiz, listadas sem valor no `.env.example`.

### Escopo e decisão 12

- **Dois escopos, nesta ordem**: `https://www.googleapis.com/auth/calendar.events.owned` e `https://www.googleapis.com/auth/calendar.calendarlist.readonly`, em `GOOGLE_SCOPES` (`packages/domain/src/google/scopes.ts`). Pedir um terceiro falha em `buildAuthorizationUrl` — não existe caminho com `calendar`, `calendar.events`, `openid`, `email` ou `profile`.
- Consequência direta: **só calendários com `accessRole = 'owner'`** podem ser escolhidos. Compartilhado com você como `writer`/`reader` aparece na lista com `selectable: false` e o motivo escrito; marcar responde `400`.
- **Só evento de calendário-espelho vai ao Google.** Tarefa, rotina, lembrete, hábito, vencimento, aniversário e viagem continuam locais; não existe campo "enviar ao Google" e a fila só aceita `entity = event`. O teste I20/S31 afirma que uma rodada inteira de uso local gera zero requisição.
- **Zero dependência nova**: `fetch` nativo, `AbortSignal.timeout`, `URL`/`URLSearchParams`, `node:crypto` e o que já existia (`packages/crypto`, `calendar-time.ts`, `recurrence.ts`, `core.mutate`, `activity_log`). `googleapis` (~246 MB), `@googleapis/calendar` e `google-auth-library` foram avaliados e recusados; `packages/domain/package.json` não mudou.
- **Desconectar mantém os eventos por padrão** (`keepEvents: true`): eles viram cópia local editável e o vínculo é refeito pelo `google_calendar_id` ao reconectar.

### OAuth de app Desktop: PKCE, loopback e `state`

O fluxo é o de código de autorização com PKCE, todo no servidor (`packages/domain/src/google/{pkce,oauth}.ts` e `services/google-accounts.ts`). Cliente **Desktop app** (cliente público): o `client_secret` vai junto com o binário, então quem protege o fluxo é o PKCE, não o segredo.

1. `POST /api/v1/integrations/google/connect` (sessão + CSRF) gera `state` e `code_verifier` de 32 bytes aleatórios em base64url (43 caracteres), calcula `code_challenge = BASE64URL(SHA256(verifier))` sem padding e grava uma linha em `calendar_oauth_states` com o **SHA-256 do `state` em hexadecimal**, o verifier **cifrado**, o `redirect_uri` usado e `expires_at = agora + 10 min` (`GOOGLE_LIMITS.oauthStateTtlMs`). Devolve `{ authorizationUrl, expiresAt }`. Sem `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` responde `409` (`invalid_state`) com mensagem que aponta o README, sem ecoar nada; o servidor sobe sem eles e o `status` diz `configured: false`.
2. A tela faz `window.location.assign(authorizationUrl)`. A URL é montada no servidor com `client_id`, `redirect_uri`, `response_type=code`, os dois escopos separados por espaço, `code_challenge`, `code_challenge_method=S256`, `state`, `access_type=offline` e `prompt=consent`.
3. O Google devolve o navegador para `http://127.0.0.1:<porta>/api/v1/integrations/google/callback?code=…&state=…` (ou `?error=…`). O `redirect_uri` é montado por `googleRedirectUri(port)` (`apps/server/src/env.ts`), com o loopback e a porta real do servidor.
4. O callback **não usa cookie de sessão** — o cookie é `__Host-` de `cupula.localhost` e não viaja para `127.0.0.1`. `completeConnect` acha o usuário pelo `state_hash`, confere validade, **consome a linha antes de falar com o Google** (uso único, `consumed_at`) e troca `code` + verifier + o `redirect_uri` **da linha** por tokens em `POST https://oauth2.googleapis.com/token` (formulário). O `code`, o `state` e o `error_description` nunca aparecem na URL de destino, no log ou na resposta.
5. A rota responde **sempre `303`** para `http://cupula.localhost:<porta>/configuracoes/integracoes?google=<resultado>`, com `Location` montado por `canonicalOrigin(port)` — nunca com o `Host` recebido. `resultado` é só `conectado`, `recusado`, `expirado`, `erro` ou `fechado`; qualquer outra coisa vira `erro`. Cofre selado não lê o `state`: vai para `/entrar?google=fechado`.
6. `error=access_denied` consome o `state`, devolve `recusado` e não altera a conta. Escopo concedido incompleto põe a conta em `reconnect_required` (e o callback devolve `erro`) em vez de falhar em cada chamada. Uma conexão bem-sucedida apaga as outras linhas de `state` do usuário; duas tentativas simultâneas coexistem e a segunda substitui os tokens da mesma conta (`provider` único por usuário).

**A exceção de `Host`/`Origin` é estreita e existe uma só** (`apps/server/src/security.ts`): `isGoogleCallbackRequest` aceita **apenas** `GET`, no caminho exato `/api/v1/integrations/google/callback`, com `Host` igual a `127.0.0.1:<porta do servidor>` (sem `localhost`, sem outra porta, sem curinga; na porta 80, sem a porta, como o navegador envia). `hostAllowlist` deixa essa requisição responder direto (sem `308`); `originCheck` a isenta da regra de `Sec-Fetch-Site`, porque a navegação que volta do Google chega sem `Origin` e como `cross-site` na `/api` e não é navegação de documento. `Origin` presente no callback continua tendo de ser o canônico e `Origin` hostil é `403`. `PUBLIC_ROUTES` (`apps/server/src/session.ts`) ganha exatamente `GET /api/v1/integrations/google/callback`; nenhuma outra rota perde sessão. A defesa real do callback é o `state` de uso único: sem ele a rota não fala com o Google e não grava nada.

### Tokens: subchave `tokens`, refresh cifrado, access só na memória

- `packages/crypto/src/subkeys.ts` ganhou o propósito `tokens` (`cupula/tokens/v1`), ao lado de `db`, `files` e `backup`. `packages/crypto/src/secrets.ts` expõe `sealSecret`/`openSecret` sobre `encryptBlob`/`decryptBlob`, com **AAD `"<id da linha>:<campo>"`** e recusa de base64 não canônico.
- **`refresh_token` é o único token em repouso**: vai cifrado em `calendar_accounts.refresh_token_cipher` (AAD `<accountId>:refresh_token`). O `code_verifier` tem o mesmo tratamento em `calendar_oauth_states.code_verifier_cipher` (AAD `<rowId>:code_verifier`).
- **`access_token` nunca vai ao disco**: vive em `accessTokenStore(core)` (`services/google-token-store.ts`), um `Map` por `Core` — **um cache só**, compartilhado pelo serviço de contas e pelo motor, para a desconexão invalidar os dois de uma vez. É preenchido no callback ou sob demanda (margem de 60 s antes de vencer) e apagado em `disconnect`, em `markReconnect` e numa renovação forçada.
- `dispose()` limpa o cache e é chamado no `Vault.close()` **e** no `Vault.lock()` (`packages/domain/src/vault.ts`). `close()` também zera a `tokensKey` com `zeroize`. Bloquear a sessão esquecer a access token é uma decisão a mais em relação ao contrato (2.3 fala só em `close`) e está registrada em `SECURITY.md`; o próximo poll renova, ao custo de um `refresh` por rodada enquanto a sessão estiver bloqueada.
- Cipher que não abre (chave de outra máquina, blob corrompido) **nunca derruba a abertura do cofre**: vira `reconnect_required`, o cipher inútil é descartado, o sino avisa e a conta pede reconexão.
- A exportação em claro leva só o ciphertext: sem a subchave `tokens` (que não está no banco nem no JSON), o token é inútil em outra máquina. Nenhum token aparece em `activity_log`, `jobs.last_error`, notificação, log de requisição, mensagem de erro ou resposta da API; `googleStatusSchema` não tem campo de token e há teste (S19) afirmando isso.
- `google/redact.ts` (SEG-3-07) é a segunda linha: `redactToken`/`redactErrorText` e o `createRedactingLogger` que o motor usa. O formato do log continua sendo só `{ status, code, attempt }`.

### Cliente HTTP

Um módulo só (`packages/domain/src/google/client.ts`), sem SDK:

- **Hosts fixos** em `GOOGLE_ENDPOINTS` (`accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`). `googleEndpointsFromEnv` só aceita `CUPULA_GOOGLE_TEST_ENDPOINTS` quando `CUPULA_E2E === '1'` **e** o host é loopback (sem `userinfo`, sem `file:`); em produção, a constante.
- `redirect: 'error'` (um `302` do Google falha a chamada, não é seguido), `cache: 'no-store'`, `credentials: 'omit'`, `Authorization: Bearer` (nunca token em query string).
- `AbortSignal.timeout(8 s)` combinado com o `AbortSignal` do job e do desligamento (`AbortSignal.any`).
- Corpo lido por stream com **1 MiB** (resposta normal) e **64 KiB** (JSON de erro); acima do teto é `network` e a rodada acaba. `events.list` pede `fields` com só os campos modelados (SEG-3-02).
- `calendarId`/`eventId` validados por `googleCalendarIdSchema` (`^[A-Za-z0-9_@.+-]{1,320}$`) antes do caminho e ainda `encodeURIComponent`; `/`, `..`, `?`, `#` e espaço nunca passam.
- Erro classificado em `GOOGLE_ERROR_CODES` (`google/errors.ts`), com `reason` saneado e `Retry-After`; `410` só vira `sync_token_expired` em `events.list` — em `get`/`patch`/`delete`/`instances` é `not_found` (`goneMeansDeleted`).
- Recuo `5 s × 2^(tentativas−1)`, teto de 15 min e jitter ±20%; log só com status, código e tentativa.

### Adaptador: série, exceções, dia inteiro, fuso, lembretes

`packages/domain/src/google/map.ts` é o único lugar do domínio que conhece o vocabulário do Google; `recurrence-map.ts` cuida de `RRULE`/`EXDATE`/`RDATE`; `html.ts` achata HTML; `palette.ts` converte cor; `hash.ts` e `services/google-conflicts.ts` calculam o hash do conteúdo enviável.

- **Dia inteiro**: `end.date` do Google é exclusivo e o nosso `end_date` é inclusivo (`end.date − 1 dia`); zero dias vira um dia e é contado. Na volta, `end.date = end_date + 1 dia`. `start_at`/`end_at` são recalculados com `calendar-time.ts`.
- **Fuso**: o instante vem do offset da string `dateTime` (nunca de `new Date(texto)`); `timeZone` ausente ou fora da lista IANA cai em `users.timezone` com `warn` só com o id.
- **Série**: `rrule` nulo + `recurringEventId` nulo é evento único; regra canônica é série; `rrule` nulo + `google_recurring_event_id` preenchido é ocorrência materializada de série espelho. `EXDATE` vira exceção `cancelled`; `RDATE`, exceção `override`; `recurringEventId` + `originalStartTime` vira exceção com identidade remota própria. `status='cancelled'` sem `recurringEventId` é exclusão lógica; com ele, exceção `cancelled`.
- **Lembretes**: só `method='popup'`, até 3 offsets de 0–10 080 min; `useDefault` vira `null` (não copiamos o padrão do calendário do Google). O que passa do teto é descartado e contado no status.
- **Texto**: `summary`/`location` em texto puro de uma linha, com teto e sem marcas de direção/controle; `description` passa por `flattenHtml` (tags fora, entidades decodificadas, entrada capada em 64 KiB, resultado ≤ 10 000, idempotente). `hangoutLink` só vira `link_url` se for `https` válido.
- **Cor**: `paletteFromGoogleColor` converte `#RRGGBB` para a paleta mais próxima por matiz (24 cores do Google no teste); cinza ou valor inválido cai em `blue`. Nenhum `#RRGGBB` do Google chega à tela.
- **Regra fora da gramática**: a gramática fechada da fase 2 não abre. `importRecurrence` devolve `mirror` com motivo fechado (`unsupported_freq`, `unsupported_parts`, `too_many`, `multi_rule`, `exrule`, `too_many_exceptions`) e o texto cru só para diagnóstico.

### Motor: ordem, orçamento e trava

`services/google-jobs.ts` é o único lugar que conhece as três metades (`google-sync-pull.ts`, `google-sync-push.ts`, `google-mirror.ts`) e o resolvedor de conflito (`google-conflicts.ts`). `runOnce` roda nesta ordem:

1. **`reconcile`** — rede de segurança da fila. Lê eventos dos calendários-espelho com `updated_at > scan_watermark` (teto de 300 por rodada) e enfileira o que o hash do conteúdo enviável diz que mudou. É o que cobre o **desfazer** (que escreve direto pela tabela, sem passar pelo serviço), a restauração de backup e qualquer caminho futuro.
2. **`pushOutbox`** — envia antes de receber, para o `etag` do envio ser o mais novo possível.
3. **`pullCalendar`** — por calendário escolhido.
4. **`refreshMirrors`** — quando o job diário pede **ou** a rodada acabou de descobrir uma série espelho (QA-3-03).

Trava por conta em memória (`running`) e trava de 10 s no "sincronizar agora" (`manualAt`, `429` com `details.retryAfterMs`). Orçamento: 90 s por rodada, 20 s por calendário, 25 envios, 8 s por requisição. Rodada que não terminou (orçamento, página retomável, desligamento) é `partial` e reencadeia em **30 s** (`next_attempt_at`), não em 5 min (REV-3-12).

**Puxar** (`google-sync-pull.ts`):

- **Primeira vez** (sem `sync_token`): `events.list` com `showDeleted=true`, `singleEvents=false`, `eventTypes=default`, `maxResults=2500` e o `fields` acima — **sem `timeMin`/`timeMax`** (fidelidade: série infinita antiga desaparece com filtro de data). Pagina por `pageToken`, grava a página seguinte em `full_sync_page_token` e **retoma** na rodada seguinte; o `nextSyncToken` só é gravado **depois** de a última página ser aplicada.
- **Depois**: o mesmo conjunto de parâmetros + `syncToken`. O Google recusa `400` se um parâmetro proibido vier junto ou se os demais divergirem.
- **`410 Gone`**: descarta o token, marca completa, limpa a página e executa a completa **na mesma rodada**, uma vez. A fila de saída **não** é tocada (R5).
- **Reconciliação**: ao fim da completa, evento `origin='google'` daquele calendário cujo `google_event_id` não apareceu e que **não** tem linha pendente na fila é excluído logicamente (`actor = sync`, `undoable: false`). Ocorrência materializada pelo espelho fica de fora (ela não vem de `events.list`). O evento tocado por uma página desta mesma varredura sobrevive (`updated_at >= início da varredura`), para a retomada não apagar o que já foi importado.
- **Incremental acima de 40 páginas**: a página também é retomada, reaproveitando `full_sync_page_token` (SEG-3-03); o `sync_token` preenchido é o que diz o modo.
- Teto de 100 000 itens por completa, erro visível (`full_sync_incomplete`) — não silêncio.
- Instância que chega antes do mestre: no máximo 25 buscas de mestre por rodada; sem mestre, o item é pulado.
- `link_url` é do Google: não entra no corpo enviado nem na assinatura de conteúdo, e a leitura repõe o valor remoto.

**Empurrar** (`google-sync-push.ts`):

- A fila `calendar_outbox` guarda **estado, não operação**: a linha diz "este evento, no seu estado atual, precisa ir"; o corpo é montado na hora e a operação (`upsert`/`delete`) é derivada de `deleted_at`. Duas edições seguidas viram uma linha (índice único parcial por evento enquanto `done_at is null`); a ordem dos envios não importa.
- **Dois caminhos para a mesma tabela**: o caminho rápido (`EventsService`/`delete`/`CalendarsService` enfileiram na transação da escrita, via `outbox.enqueue` injetado em `services/index.ts`) e a varredura de hash do `reconcile`.
- **`enqueue` devolve `false`** quando o hash já é o guardado — é o que impede o motor de se alimentar. O hash (`seriesSyncHash`) é o mesmo número gravado pela puxada e usado pelo conflito.
- **Idempotência**: `iCalUID = "<id local>@cupula.local"` e `extendedProperties.private.cupula_event_id`; `409 duplicate` adota o evento **de mesmo `iCalUID`** (nunca o primeiro da página) e converge com `PATCH`.
- **`PATCH`, nunca `PUT`**; `If-Match` com o `etag` guardado; `412` vai para o resolvedor de conflito (uma vez por item por rodada); `404`/`410` no envio significa que o evento sumiu — o remoto vence e a linha local é excluída logicamente, com `reason='remote_deleted'`.
- **Recuo e disjuntor**: transitórios (`429`, `403 rateLimitExceeded`, `5xx`, rede, timeout, `quota`) recuam `next_attempt_at`; dois `429` na rodada abrem o disjuntor e a rodada termina; `400` é permanente para o item: linha `done_at` + `last_error_code`, sem retentativa, com aviso único por código (REV-3-11). `401` pós-renovação e `403 insufficientPermissions` são de **conta**: interrompem a rodada e levam a `reconnect_required` com aviso no sino.
- **Série e exceções**: cancelar ocorrência reescreve a `recurrence` da série inteira com um `EXDATE` a mais; alterar ocorrência faz `PATCH` na instância `"<masterId>_<originalStart>"` e, em `404`/`410`/`400` sintetizado (ou com `exceptionMode: 'autonomous'`), cai no **modo autônomo**: `EXDATE` na série + `POST` de evento próprio com `cupula_exception_of` e `cupula_original_start`. Série que vira evento único manda `recurrence: []` (`clearRecurrence`) e encerra as exceções na mesma transação (REV-3-01).

**Conflito** (`google-conflicts.ts`): a regra é uma só — remoto vence se `updated` remoto > `updated_at` local + 2 000 ms; empate (dentro da margem) é do local; remoto sem data legível não participa e o local vence; `404`/`410` é `remote_deleted` com o remoto vencendo. O registro tem duas camadas: `calendar_sync_conflicts` (só metadados: `local_updated_at`, `remote_updated_at`, `winner`, `reason`, a lista de **nomes** de campos e `resolved_at`) e `activity_log` com `actor_type='sync'`, `action='update'`, `undoable: false` e resumo genérico. A ocorrência de série tem regra própria: o `412` da instância passa por `resolveOccurrence`, também registrando nas duas camadas (REV-3-05).

**Espelho** (`google-mirror.ts`): série fora da gramática entra em `calendar_mirror_series` com o motivo e o texto da regra (≤ 2 000, nunca em log) e as ocorrências são **eventos locais independentes** (`origin='google'`, `rrule = null`, `google_recurring_event_id` = id da série-mãe), buscadas por `GET …/events/{id}/instances` na janela de **7 dias atrás a 120 à frente**, no máximo **50 ocorrências por série** e **20 séries por conta**. A ocorrência é editável e apagável (`scope=this`); `following`/`all` respondem `409` com "edite a série no Google" (`assertScopeEditable`). O espelho nunca sobrescreve nem apaga cópia com envio pendente. Sai do modo espelho quando a regra volta a caber na gramática (a puxada avisa `onSupportedSeries`) ou quando a série some do Google (`404`/`410` de `instances`), apagando as cópias sem fila pendente (REV-3-07).

### Jobs da fase 3

| Kind                    | Frequência | O que faz                                                                                                                                                     |
| ----------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `google.sync_poll`      | 5 min      | uma rodada por conta `connected` cujo `next_attempt_at` venceu; `nextRunAt` acompanha o vencimento mais próximo (30 s numa rodada parcial), limitado a +5 min |
| `google.token_refresh`  | 1 h        | renova o access token das contas `connected` com `forceRefresh`, para o poll seguinte já achar token válido; `invalid_grant` vira `reconnect_required` + sino |
| `google.mirror_refresh` | 1×/dia     | renova a janela das séries em `calendar_mirror_series`; erro fica por série em `last_error_code` e a rodada segue                                             |
| `google.outbox_prune`   | 1×/dia     | apaga fila resolvida há mais de 30 dias, conflitos com mais de 180 dias e `calendar_oauth_states` expirados/consumidos                                        |

Os quatro são registrados em `services/index.ts` e criados na abertura do cofre (`ensureDefaultJobs`). Nenhum roda com o cofre fechado (ADR 0002), nenhum é desfazível. `GoogleSyncResult` devolve `pulled`, `pushed`, `conflicts`, `skipped` e `errors`; erro de conta vira **uma** notificação por código com `link = /configuracoes/integracoes` (I14), nunca o texto do Google.

### API e fiação do servidor

`apps/server/src/routes/google.ts` registra, nesta ordem: o **callback** (antes de qualquer `/integrations/google/{id}`) e as sete rotas autenticadas — `GET …/status`, `POST …/connect`, `GET/PUT …/calendars`, `POST …/sync`, `POST …/disconnect`, `GET …/conflicts`. Todas usam `ctxOf` (sessão), exceto o callback, que resolve o usuário pelo `state`. `POST …/sync` responde `429` com `details.retryAfterMs` e `409` desconectado; `translateGoogle` transforma `GoogleApiError` em `502` com o **código fechado** do Google (REV-3-09), e por isso os treze códigos entraram em `ERROR_CODES`/`ERROR_HTTP_STATUS` de `packages/contracts/src/common.ts`. `registerGoogleRoutes` é chamado por `apps/server/src/app.ts` depois dos middlewares de segurança; as rotas não falam com banco nem com rede — só com `vault.services.googleAccounts` (a conta) e com a superfície do motor (`syncNow`, `conflicts`).

`apps/server/src/main.ts` lê as credenciais do `.env`, monta `googleRedirectUri(port)` e passa o bloco `google` para `createCupula`. `Vault` monta o serviço com a subchave `tokens`; sem o bloco, lê o ambiente e a integração fica `configured: false`.

No front, `apps/web/src/api/{google,google-hooks}.ts` é o cliente e as chaves de cache (`['google','status']`, `['google','calendars']`, `['google','conflicts']`), com invalidação mínima: "sincronizar agora" refaz `['google']`, `['agenda']`, `['events']` e as notificações; escolher calendário refaz `['google']`, `['calendars']` e a agenda; desconectar refaz só o status (a lista remota não é mais consultável). As telas são `pages/settings/{integrations,google-card,google-calendar-picker,google-status-line}.tsx` e `pages/calendar/google-mirror-mark.tsx`; a marca de espelhado usa `meta.origin` do feed e aparece no chip da grade, na lista, na barra lateral e no diálogo.

### Desconectar

`POST …/disconnect` com `{ keepEvents: boolean }`:

1. Chama `POST https://oauth2.googleapis.com/revoke` com o refresh token (best effort, timeout de 5 s). Falha não impede a limpeza local: a tela avisa e `revocation_pending` fica 1.
2. Zera `refresh_token_cipher`, `token_scopes` e `account_email`; fecha as linhas pendentes da fila (`done_at` + exclusão lógica); apaga as linhas de `state` do usuário; limpa todos os `sync_token` e a página de retomada da conta; o access token sai do cache.
3. A conta vira `disconnected` (não é excluída).
4. `keepEvents = true` (padrão): os calendários-espelho e os eventos ficam, marcados "Google desconectado"; nada é enviado enquanto não há conta.
5. `keepEvents = false`: exclusão lógica dos eventos vivos com `origin='google'` daqueles calendários, com `actor = user`, `undoable: false`, contagem na confirmação e as pendências de lembrete apagadas. Os calendários-espelho ficam vazios.

Ao reconectar, o vínculo é refeito pelo `google_calendar_id`, sem duplicar calendário; evento apagado na desconexão com `keepEvents: false` volta vivo quando o Google ainda o tem (QA-3-06).

### Migração 0009

`packages/db/drizzle/0009_google_calendar.sql` (+ `meta/0009_snapshot.json` e `_journal.json`) cria `calendar_accounts`, `calendar_account_calendars`, `calendar_oauth_states`, `calendar_outbox`, `calendar_sync_conflicts` e `calendar_mirror_series`, com os `CHECK` de enumeração e os índices parciais do contrato, e acrescenta colunas: `events.google_sync_hash`; `event_exceptions.google_event_id`, `google_etag`, `google_sync_hash` e `origin` (`'local'` por padrão). Só `CREATE TABLE`, `CREATE INDEX` e `ALTER TABLE … ADD COLUMN`: **nenhuma tabela é reconstruída e não há backfill**. O schema Drizzle equivalente está em `packages/db/src/schema/google.ts`. O backup `pre_migration` continua sendo feito antes de aplicar, e `migrate.test.ts` confere que dados de 0000–0008 sobrevivem.

### Servidor falso e guarda de rede

`test-support/google-fake-server.ts` é um servidor HTTP em `127.0.0.1` (porta 0 nos testes, 4452 no e2e) que implementa só o subconjunto usado: authorize/token/revoke com **PKCE conferido de verdade** (verifier que não casa é `400 invalid_grant`), `calendarList`, `events` list/insert/patch/delete/instances/move, fixtures (`addCalendar`, `addEvent`, `addSeries`, `addException`), log de requisições, relógio injetado e falhas injetáveis (`failNext`, `delay`, `expireSyncToken`, `expireAccessToken`, `invalidateRefreshToken`, `setConsent`). `syncToken` é versionado, `etag` deriva da revisão (`"r7"`), `If-Match` divergente dá `412`, `iCalUID` repetido dá `409 duplicate` e `nextSyncToken` só vem na última página.

`test-support/network-guard.setup.ts` é registrado em `setupFiles` dos projetos `node` e `web` do Vitest: só `127.0.0.1`, `localhost` e `::1` podem ser acessados, e a guarda cobre `fetch`, `dns`/`dns.promises`, `http`/`https`, `net.connect`/`createConnection` e o `connect` do protótipo de `net.Socket` (o funil de qualquer socket TCP). `test-support/import-guard.test.ts` falha se algum arquivo de `src` importar `test-support`. Em produção não existe caminho para outro host: `CUPULA_GOOGLE_TEST_ENDPOINTS` sem `CUPULA_E2E=1` derruba a abertura do cofre, em vez de abrir a porta.

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código. Estas são as diferenças encontradas:

- **A retomada da incremental usa `full_sync_page_token`.** O contrato (3.1) define a coluna como retomada da **completa**; depois do SEG-3-03 ela também guarda a página da incremental, e o `sync_token` preenchido é o que diz o modo. Não há coluna nova.
- **`events.list` manda `fields`.** O conjunto congelado do contrato (2.5) é `showDeleted`, `singleEvents`, `eventTypes` e `maxResults`; o código acrescenta `fields` com só os campos modelados (SEG-3-02), o que o Google aceita e reduz o corpo. Continua idêntico em todas as chamadas.
- **A interface do serviço de contas é menor que a do contrato (4.2).** `GoogleAccountsService` tem `status`, `beginConnect`, `completeConnect`, `listCalendars`, `setSelection` e `disconnect`; `syncNow`, `conflicts` e `dispose` entram por composição em `services/index.ts` (`GoogleSyncSurface`), para não acoplar OAuth ao motor.
- **O motor é cinco arquivos.** O contrato (4.3) descreve um `GoogleSyncService` com oito métodos; o código tem `GoogleMotorService` (`runOnce`, `syncNow`, `accessToken`, `refreshMirrors`, `reportAccountError`, `conflicts`, `dispose`) em `google-jobs.ts`, mais `pullCalendar`, `pushOutbox`, `applyRemoteEvent`, `resolveConflict`, `resolveOccurrence` e `refreshMirrors` nos arquivos de cada metade. `reconcile` é interna ao motor.
- **`google.sync_poll` não devolve sempre `agora + 5 min`.** O contrato (4.5) fixa isso; o job acompanha o `next_attempt_at` mais próximo, para a rodada parcial reencadear em 30 s (REV-3-12).
- **Bloquear a sessão também esquece o access token.** O contrato (2.3) fala em `close()`; o código limpa no `lock()` também (SEG-3-08), ao custo de um `refresh` por rodada bloqueada.
- **O espelho materializa na mesma rodada que descobre a série.** O contrato (2.8/4.5) deixa a materialização para o job diário; o código também roda `refreshMirrors` quando a rodada encontrou série nova (QA-3-03).
- **`exceptionMode` é uma opção de configuração.** O contrato (2.8) decide o modo autônomo caso a caso (após `404`); o código tem `exceptionMode: 'instance' | 'autonomous'` (padrão `instance`), que é o interruptor do spike P0, além do fallback automático.
- **O evento autônomo leva `cupula_original_start`.** O contrato (2.8) só cita `cupula_exception_of`; o `originalStartTime` da instância não existe num evento criado pelo `POST`, então o instante original viaja numa segunda `extendedProperty`.
- **`link_url` é do Google.** O contrato (2.7) só define a importação; no código o campo não é enviado, não entra na assinatura de conteúdo e é reposto pela leitura, para o Meet não brigar com edição local (REV-3-15).
- **O envelope de erro cresceu.** O contrato da fase 0 tinha a lista fechada de `ERROR_CODES`; os treze códigos do Google entraram em `packages/contracts/src/common.ts` para o `502` sair com código fechado (REV-3-09). `not_configured`, `insufficient_permissions`, `quota`, `sync_token_expired`, `invalid_request`, `network`, `timeout`, `revoked`, `server_error` e `full_sync_incomplete` só aparecem nesse `502`.
- **Escopo concedido incompleto devolve `erro`, não `conectado`.** O contrato (6.1) exige a conta em `reconnect_required`, e o código faz isso; o código fechado do callback é `erro` (a lista de 2.2 não tem um valor próprio para "faltou permissão").
- **Não há gatilho `focus` separado.** O tipo `GoogleRunOptions.trigger` aceita `'focus'`, mas nada passa esse valor: o foco da janela chama o mesmo `POST …/sync` do botão (`trigger: 'manual'`), como já previsto em 2.5.
- **`403 insufficientPermissions` é de conta, não de item.** O contrato 2.5 o lista entre os erros permanentes "para aquele item"; o 6.7 e o código o tratam como erro de conta (`reconnect_required` + aviso no sino, rodada termina), junto com `401` pós-renovação e `revoked`. O contrato se contradiz, e o código segue o 6.7.
- **Importar exportação não marca a conta na hora.** O contrato (2.3) diz que a conta fica `reconnect_required` porque a subchave não viaja; o importador (`Vault.setupFromExport`) copia a linha com `status='connected'`, e a marca só aparece na primeira tentativa de `refresh`, quando o cipher não abre. O efeito final é o prometido, mas não no instante da importação.
- **`GOOGLE_SCOPES` mora no domínio.** O contrato (2.1/5.2) a põe em `@cupula/contracts`; o front importa esse pacote e o e2e S28 achou `googleapis.com` no bundle. A lista e o `googleScopeSchema` foram para `packages/domain/src/google/scopes.ts`, que só o servidor importa.
- **`listCalendars` pagina no máximo duas vezes.** O contrato (4.1/2.9) fala em paginação; o cliente pede `maxResults=250` e aceita uma segunda página, porque 250 é o teto do `calendarList` — a segunda página só serve para completar o teto.

### Limitações conhecidas da fase 3

Aceitas desde o contrato (seção 1) e confirmadas no código:

- A sincronização **não é instantânea**: até 5 minutos no polling ou ao voltar o foco. Sem webhooks, por decisão do dono (URL pública é impossível num app em `127.0.0.1`).
- O app fechado não sincroniza nada; a fila de saída fica no banco e sai na próxima abertura com login (ADR 0002).
- A **primeira sincronização** de um calendário importa todo o histórico (até 100 000 itens por calendário; acima disso é erro visível, `full_sync_incomplete`).
- Descrição com HTML é **achatada em texto**; formatação só se perde se o dono reeditar aquela descrição na Cúpula.
- Série com regra fora da gramática é **espelhada por instância**, numa janela de 7 dias atrás a 120 à frente, e não permite editar a regra na Cúpula.
- **Spike P0 feito na conta real** (`docs/seguranca/fase-3-spike-p0.md`): `PATCH` no id de instância, apagar ocorrência (`EXDATE`), "este e os próximos" e `If-Match`/`412` passaram. O `409 duplicate` do `iCalUID` não dá para provocar sem perder uma resposta de propósito e segue verificado só no servidor falso. O spike achou e corrigiu um bug: "só este" sem mudar horário mandava ao Google o início da primeira ocorrência.

Abertas ou adiadas depois das três auditorias (revisão, segurança e QA), no código do fechamento da fase (commit `606a5c0`), registradas para quem fechar a fase:

- **REV-3-06, segunda metade.** A puxada já **pula** a instância quando a série tem fila pendente (a edição local sobrevive), mas, quando a exceção local já tem `google_event_id`, ela não entra na regra do "mais recente": o conflito é contado e a fila continua, sem registro em `calendar_sync_conflicts` até o envio resolver. O desfecho é o mesmo (o local sobrevive), mas falta a linha de auditoria.
- **SEG-3-02 residual.** Com `fields`, a página de 2 500 itens ficou muito abaixo de 1 MiB no caso comum, mas o teto de 1 MiB por resposta continua: uma página patológica ainda é recusada como `network` e a rodada para, com código enganoso ("Sem conexão com o Google"). A correção de fundo seria uma classificação própria (`full_sync_incomplete`) ou redução de `maxResults`.
- **SEG-3-05 parcial.** O S28 existe e cobre a metade da CSP (nenhuma diretiva com domínio do Google, na política e nas respostas). A outra metade — varrer `apps/web/dist` atrás de `accounts.google.com`/`googleapis.com` — continua manual: o teste não roda build, e o build atual não contém esses domínios.
- **REV-3-10 / QA-3-07.** `GET …/conflicts` e `useGoogleConflicts` existem e são testados, mas **nenhuma tela** mostra os conflitos resolvidos; o dono só os vê em Atividades. O contrato (2.6) pede "a tela mostra o resultado".
- **REV-3-18 / QA-3-10.** O cartão sem `.env` explica onde está o passo a passo, mas **não tem link** para o README nem os passos numerados (7.3).
- **QA-3-05.** Não há seletor de calendário no diálogo de evento novo: o evento vai para `defaultCalendarId ?? calendars[0]`, e essa preferência não tem tela. Sem apontar o padrão para o espelho por API, a Cúpula só recebe evento do Google, não envia.
- **`applyRemoteEvent` é API sem consumidor de produção.** O método público da puxada (4.3) só é chamado em teste; o caminho real é `pullCalendar`. Ficou como ponto de extensão, não como caminho paralelo.
- **`link_url` editado na Cúpula não chega ao Google** e é reposto pela puxada seguinte. A decisão (o campo é do Google) está no código e nesta seção; o contrato não a registra.
- **Nada foi medido (F3).** A pasta `docs/medicoes/` não tem a medição da fase 3: não há p95 do feed com 50 séries importadas, nem duração de rodada com 1 000 eventos, nem custo da primeira completa com 5 000 itens. As metas da fase continuam sem número.
- **Não há e2e do Google (F2).** `e2e/tests` não tem spec da integração; o fluxo foi exercitado por testes de domínio/servidor com o servidor falso e pelo QA manual, que usou instrumentação própria (build e lançador temporários) e contornou o botão "Conectar" enquanto QA-3-01 estava aberto — o QA-3-01 foi corrigido depois, e o caminho "botão com o falso" não foi reexecutado.
- **App do Google em "Testando".** Publicar exige Branding completo (logotipo, página inicial, política de privacidade, domínio), que um app local não tem; o dono ficou em "Testando" com o próprio e-mail como usuário de teste. O Google expira a autorização em 7 dias: a conta vai para "reconectar", o sino avisa e "Reconectar" resolve sem perder dados.

## Metas e Hábitos (fase 4)

Contrato em `docs/contratos/fase-4.md`; segurança em `docs/seguranca/fase-4.md`; revisão em `docs/revisao/fase-4.md`; QA em `docs/qa/fase-4.md`; números em `docs/medicoes/fase-4.md`; a decisão do dono é a 14 do `PROGRESSO.md`. As decisões estruturais estão em `docs/adr/0012-metas-e-habitos.md`. **Zero dependência nova**: gráficos em SVG desenhados pelo React, cálculo em módulos puros e nenhuma rota ou tela falando com o banco (`package.json` e `package-lock.json` sem mudança em toda a fase).

### Hábito é modelo próprio, uma linha por dia

`habits` guarda a definição (título, ícone, área, tipo, meta, frequência, lembrete, `start_day`, `archived_at`, `page_id`, ordem e revisão otimista) e `habit_logs` guarda **o valor do dia** — uma linha por hábito por dia, protegida pelo índice único parcial `habit_logs_uq (user_id, habit_id, day) where deleted_at is null`. Não existe uma linha por toque: o toque é somado no registro do dia, e o detalhe por toque fica só no `activity_log` (desfazer). É a decisão 1 do ADR 0012, herdada do ADR 0010.

- **O dia é texto local `AAAA-MM-DD`** no fuso do usuário (`formatDay(now, userTimeZone)`), como `routine_checks` na fase 2. Não se guarda instante para o registro; mudar de fuso não reescreve histórico (2.2).
- **Valor do dia**: caixa é `0` ou `1` (o serviço recusa o resto, 2.3 e REV-4-09); quantidade é a soma do dia, com até 3 casas, de `0` a `1 000 000`, e passar da meta é permitido.
- **Zero apaga a linha** (exclusão lógica), para "sem linha" e "zero" significarem a mesma coisa. `PUT /habits/:id/logs/:day` **define** o absoluto; `POST …/increment` **soma no banco** com `round(min(1 000 000, max(0, value + delta)), 3)` e nunca lê-e-grava no cliente; linha excluída é **restaurada** pela mesma chave em vez de duplicada (`services/habits.ts`).
- **Caixa no incremento** é interruptor: passo positivo marca `1`, negativo desmarca `0`, zero não escreve (REV-4-09).
- **Arquivar** não apaga histórico: `archived_at` é instante e o dia do arquivamento é resolvido no fuso (`archivedDay`, `habits/schedule.ts`); o próprio dia do arquivamento ainda é agendado, os seguintes não.
- **Limites**: 100 ativos e 300 no total, conferidos **dentro** da transação do `core.mutate`; piso de `start_day` em `MIN_START_DAY` (`2000-01-01`) e dia de registro nunca futuro, nunca antes do início, nunca depois do arquivamento.

### Frequência e semana

Três frequências fechadas (`HABIT_FREQUENCIES`):

| `frequency` | Campos                   | Dia agendado                                         |
| ----------- | ------------------------ | ---------------------------------------------------- |
| `daily`     | —                        | todo dia desde `start_day`                           |
| `weekdays`  | `days_of_week` (`0`–`6`) | os dias marcados                                     |
| `weekly`    | `times_per_week` (1–7)   | todo dia é elegível; a meta é cumprida na **semana** |

A semana começa em `settings.calendar.weekStartsOn` (domingo por padrão, fase 2) e entra por parâmetro em todo cálculo (`weekOf`). `days_of_week` mora como texto (`"1,2,3"`) e é lido por `parseDaysOfWeek`, que ignora dígito corrompido em vez de derrubar a leitura.

### Módulos puros: a regra única

Nenhuma tela nem rota recalcula sequência, taxa, calor, percentual, ritmo, projeção ou status: tudo vive em quatro arquivos puros, testados com tabelas de casos, e o serviço só orquestra.

- **`packages/domain/src/habits/schedule.ts`** — `archivedDay`, `weekOf`, `isScheduledOn`, `isScheduled`, `scheduledDays`. Recebe o fuso (para resolver o dia do arquivamento uma vez por chamada) e `weekStartsOn`; valida o formato do dia por `weekdayOfDay`.
- **`packages/domain/src/habits/stats.ts`** — `isDone`, `heatmap`, `completionRate`, `streaks`, `series`, `compare` e `dayValues`. As funções aceitam as linhas cruas **ou** o mapa `dia → valor` já montado; quem chama uma por balde monta o mapa uma vez, e o custo vira O(dias + registros) em vez de O(baldes × registros) (medição F3). Janela máxima de `LIMITS.habitStatsWindowDays` (1 095 dias), estourar é `ValidationError`.
- **`packages/domain/src/goals/progress.ts`** — `currentValue`, `percent`, `idealAt`, `projection`, `status` e `series`. Recebe o valor atual já resolvido pela fonte, não lê banco.
- **`packages/domain/src/goals/sources.ts`** — o registro de fontes (`GoalSourceRegistry`) e as duas fontes desta fase, com leitura em lote opcional.

**Sequência e recorde (2.5).** `daily`/`weekdays` contam **dias agendados** cumpridos seguidos: dia fora da agenda não conta nem quebra, e hoje não quebra (a sequência é a que termina ontem). `weekly` conta **semanas** com pelo menos `times_per_week` dias cumpridos, e a semana corrente não quebra enquanto não termina. O recorde é a maior sequência na mesma unidade. O recorde olha **todo o histórico**: quando a leitura principal (limitada à janela + calor de 12 meses) não cobre `start_day..hoje`, o serviço faz uma segunda consulta curta só com os dias **cumpridos** (`value ≥ 1` em caixa, `value ≥ target` em quantidade) e refaz a sequência sobre ela (REV-4-19).

**Taxa (2.5).** `daily`/`weekdays` = dias agendados cumpridos ÷ dias agendados do período, excluindo dias futuros e anteriores a `start_day`. `weekly` = `Σ min(cumpridos da semana, meta proporcional) ÷ Σ meta proporcional`, com meta da semana parcial `times_per_week × dias cobertos ÷ 7`; a taxa é exata e `scheduled`/`done` saem arredondados porque o contrato pede inteiros. A comparação é o período anterior de mesmo tamanho, e só existe quando ele cabe inteiro depois de `start_day` — decidir isso **antes** da consulta é o que evita ler o dobro da janela (SEG-4-08).

**Calor (4.1).** Sempre 12 meses (`HABIT_HEATMAP_DAYS = 371` dias), terminando no fim da janela ou em hoje. Nível `0` sem registro, `4` cumprido, `1`–`3` frações da meta por `ceil(valor ÷ meta × 3)`; caixa é `0` ou `4`.

### Metas: tipos, fontes e cálculo na leitura

`goals` guarda tipo (`numeric`/`boolean`/`milestones`), fonte (`manual`/`habit`), valores, unidade, `start_day`, `due_day`, `completed_at`, `archived_at`, `page_id`, ordem e revisão. **Nada de progresso é denormalizado**: `get`, `list` e `progress` resolvem a fonte e aplicam as fórmulas puras na hora.

- **`numeric`**: `start_value`, `target_value` (nunca iguais), unidade; alvo **menor** que o inicial é meta de redução.
- **`boolean`**: concluída ou não, 0 % ou 100 %; a conclusão é ação do dono (`complete`/`reopen`).
- **`milestones`**: marcos com título, data opcional e `done_at`; progresso = concluídos ÷ total; até 50 marcos.
- **Fonte `manual`**: valor atual é o **último check-in por `day` e depois por `created_at`** (vários no mesmo dia são permitidos), ou `start_value` sem registro; a série tem um ponto por dia.
- **Fonte `habit`**: `start_value + métrica`, contada de `max(start_day da meta, start_day do hábito)` até hoje; `sum` soma as quantidades (não depende da meta diária, R5) e `days` conta os **dias agendados** cumpridos por `isDone`. Só meta numérica pode ter fonte `habit`.
- **Percentual** = `(atual − inicial) ÷ (alvo − inicial)`, limitado a `[0, 100]` (vale para redução). **Ritmo ideal** = reta de `start_value` em `start_day` até `target_value` em `due_day`, com o inicial antes do início e o alvo depois do prazo. **Projeção** = velocidade média desde o início projetada até o alvo; sem velocidade positiva não há projeção, e chegada a mais de 100 anos (`MAX_PROJECTION_DAYS = 36 525`) devolve `null` em vez de uma data inválida (o `Date` estourava e virava `0NaN-NaN-NaN`, defeito do relatório de segurança). **Status** = `completed` ao atingir 100 (ou ao dono marcar em `boolean`/`milestones`), `no_due` sem prazo, `behind` com mais de **5 pontos** abaixo do ideal de hoje ou prazo vencido sem atingir, senão `on_track` — a fronteira é estrita.
- **`completed_at`** é a única marca gravada. Em meta numérica (inclusive a alimentada por hábito, que muda sem escrita da meta) a data é **derivada do valor** e sincronizada em toda avaliação — lista, detalhe e progresso (`persistNumericCompletion`); não sobe `revision` e não cria atividade, porque é consequência do valor. Corrigir um registro para baixo do alvo reabre e limpa a data. Em `milestones` a sincronização roda nas escritas da meta; em `boolean` quem manda é `complete`/`reopen` (REV-4-16).
- **Hábito removido**: excluir o hábito não apaga a meta. A janela da fonte para no **dia da exclusão, inclusive**, a saída marca `habitRemoved` e a tela oferece "converter para manual". Converter (`PATCH source=manual`) grava o valor atual como primeiro check-in na **mesma transação**, com teto de 2 000 check-ins e tipo de atividade próprio (`goal_convert`), cujo desfazer devolve `source = habit` **e** apaga o check-in criado (REV-4-06). Desfazer a exclusão do hábito religa a fonte sem valor denormalizado.

### Roda da Vida

`life_wheel_scores` guarda uma nota inteira `0`–`10` e uma nota de texto opcional (≤ 500) por **mês** (`AAAA-MM`) e por **área da vida**, com índice único parcial `(user_id, month, life_area_id)`. As áreas são as do usuário, na ordem delas (`life_areas`, inclusive excluídas logicamente, para o histórico manter nome e posição). Mês futuro é recusado no fuso do usuário; a leitura por intervalo devolve **todos** os meses do intervalo, inclusive os vazios, com no máximo 24.

`save` **substitui o mês inteiro** numa transação, com retrato do mês e desfazer que devolve a avaliação anterior. A regra fina é o histórico da área apagada: um salvamento posterior remove só linhas de áreas que **ainda existem** (`liveAreaIds`); a nota de uma área apagada é histórico e fica intocada (REV-4-02). Avaliar área apagada é `404`. A tela permite **limpar o mês** enviando `scores: []`, como o contrato desenha (REV-4-11).

### Integração (I1–I10)

| Id  | Como está no código                                                                                                                                                                                                                                                                                                                           |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | Provedor `agenda/providers/habits.ts`: um item **por hábito agendado por dia**, de dia inteiro, `kind='habit'`, com `meta = { habitId, value, target, unit, done }`. A Início e a visão Agenda mostram; a grade depende da preferência.                                                                                                       |
| I2  | Início, chip da agenda e tela de hábitos usam o mesmo `HabitsService`; o cliente invalida `['habits','today']`, as estatísticas, a agenda e as metas no assentamento. O toque é otimista na **chave canônica do dia** (`todayInZone`), com reversão no erro (REV-4-03).                                                                       |
| I3  | Lembrete de hábito no sino pelo job `agenda.reminder_horizon`, com `source='habit'` e link `/metas/habitos/:id`; cumprir antes do horário cancela a pendente daquele dia, e o horizonte **pula dia cumprido**, então ela não volta na rodada seguinte (REV-4-01).                                                                             |
| I4  | Meta de hábito lê o registro na hora; nenhum valor denormalizado e nenhuma escrita cruzada entre os dois serviços.                                                                                                                                                                                                                            |
| I5  | `page_id` conferido como do mesmo dono em hábito e meta; o painel "Itens desta nota" lista os dois; purgar a nota desliga o vínculo **subindo `revision`**; o formulário de meta ganhou o mesmo `NotePickerDialog` do hábito (REV-4-15).                                                                                                      |
| I6  | Busca e paleta usam o índice genérico: documento do hábito é o título, o da meta é título + descrição (registro em `entities.ts`); a paleta abre pela mesma busca.                                                                                                                                                                            |
| I7  | Área apagada: hábitos e metas ficam **sem área**, com `life_area_id = null` e `revision + 1` na mesma transação (`life-areas.ts`), e o front invalida hábitos, metas, Roda e agenda (REV-4-10); o desfazer devolve a área e os vínculos. A Roda preserva o histórico com o nome que a área tinha.                                             |
| I8  | Toda escrita passa por `core.mutate`, com atividade e desfazer; `habit_order` e `goal_order` têm retrato da ordem inteira; `goal_convert` tem retrato próprio; desfazer uma alteração que soft-deletou a própria linha devolve o retrato anterior inteiro, inclusive `deletedAt` nulo (incremento que zera o dia, REV-4-04).                  |
| I9  | `exportAll` é genérica e leva as seis tabelas; a importação confere cada linha das seis (limites, dia/mês, listas fechadas, regras cruzadas), exige que o dono exista e que `life_area_id`, `habit_id`, `page_id` e `goal_id` apontem para o **mesmo** `user_id`, dentro da transação — linha hostil derruba a importação inteira (SEG-4-02). |
| I10 | `GoalSourceRegistry` é aberto: uma fonte nova implementa `{ id, read }` e, se quiser, `readMany`; `GoalsService` aceita um registro injetado e o teste de fonte nova existe. As fases 5 e 6 acrescentam `finance` e `project` sem mudar rota nem tela.                                                                                        |

**Agenda e preferências.** `AGENDA_SOURCE_IDS` e `AGENDA_KINDS` ganharam `habits`/`habit`; o item de hábito sai com `sourceId: null`, `allDay: true`, paleta `orange` (área `goals`) e um candidato do orçamento por dia emitido, com a sonda de truncamento em `limit + 1` (SEG-2-01). Onde aparece é a resposta da pergunta 1: **sempre** na visão Agenda e na Agenda de hoje, e na grade só com `calendar.habitsInGrid` ligado. A barra lateral mostra "Hábitos" como preferência própria, e `hiddenSources` **recusa** `habits` (REV-4-12). Clicar no item na Agenda do calendário abre o detalhe, como na Início (QA-4-02).

**Lembretes.** `HABIT_REMINDER_HORIZON_DAYS = 7` (divergência registrada da 2.9), até 7 dias de ocorrências por hábito com `reminder_time`; `source = 'habit'`, `entity_type = 'habit'`, `occurrenceAt = dueAt = horário no dia`. O horizonte pula dia cumprido e, em `weekly`, pula o resto da semana quando ela já atingiu `times_per_week`; cada hábito custa um candidato do orçamento agregado, e a fonte lê os valores de todos os hábitos numa consulta. Arquivar não apaga o histórico e o disparo descarta a pendente de hábito arquivado (`itemIsLive`).

### Gráficos em SVG

`packages/ui/src/components/charts/` tem `chart-support.tsx` (moldura, tabela e largura de eixo), `heatmap.tsx`, `line-chart.tsx`, `bar-chart.tsx` e `radar-chart.tsx`, exportados no barrel (`packages/ui/src/index.tsx`). `ProgressRing` já existia em `components/progress.tsx` e foi reaproveitado.

- **Sem biblioteca**: `<svg>` desenhado pelo React, sem `innerHTML`, sem `dangerouslySetInnerHTML`, sem `<style>` em tempo de execução; cor só por token (`stroke-area-*`, `fill-*`), verificado por `apps/web/src/no-fixed-colors.test.ts`.
- **Acessível**: `role="img"` com `aria-label` resumido, botão "Ver como tabela" com `aria-pressed` e `ChartTable` com `caption` e `note`; o calor tem roving tabindex e setas, anunciando o valor do dia. Cabeçalhos de linha da tabela e rótulos do radar usam isolamento bidi (`<bdi>`/`[unicode-bidi:isolate]`, SEG-4-04).
- **Robustos ao volume**: o eixo Y do gráfico de linha calcula a coluna pelo rótulo mais largo já formatado (`axisColumnWidth`, QA-4-04); o gráfico de barras pula rótulos no rodapé conforme a largura (`labelStep`, QA-4-05); cada gráfico rola dentro do próprio cartão em 360 px. A tabela equivalente do calor usa `mês · dd/mm` como cabeçalho de linha, não o mês repetido (REV-4-14).

### Migração 0010

`packages/db/drizzle/0010_goals_habits.sql` (+ `meta/0010_snapshot.json` e `_journal.json`) cria `habits`, `habit_logs`, `goals`, `goal_checkins`, `goal_milestones` e `life_wheel_scores`, com os `CHECK` de `kind`/`frequency`/`source`/`score` e o de `habit_logs.value >= 0`, e os índices parciais do contrato (`habits_pos_idx`, `habits_page_idx`, `habit_logs_uq`, `habit_logs_day_idx`, `goals_pos_idx`, `goals_habit_idx`, `goals_page_idx`, `goal_milestones_pos_idx`, `goal_checkins_day_idx`, `life_wheel_scores_uq`). Só `CREATE TABLE` e `CREATE INDEX`: **nenhuma tabela é reconstruída e não há backfill**. O schema Drizzle equivalente está em `packages/db/src/schema/goals.ts`; `migrate.test.ts` confere que dados de 0000–0009 sobrevivem, e o backup `pre_migration` continua sendo feito antes de aplicar.

### API e fiação do servidor

`apps/server/src/routes/{habits,goals,life-wheel}.ts`, registrados em `app.ts` depois dos middlewares de segurança. Nenhuma rota fala com banco: todas chamam o serviço, que filtra por `user_id`, confere `baseRevision` (409 com `details.currentRevision`) e responde `404` para referência de outro dono.

| Área    | Rotas                                                                                                                                                                                                                                                                                                                                           |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hábitos | `GET/POST /habits`, `GET /habits/today`, `PUT /habits/order`, `GET/PATCH/DELETE /habits/:id`, `POST /habits/:id/{archive,unarchive}`, `PUT/DELETE /habits/:id/logs/:day`, `POST /habits/:id/logs/:day/increment`, `GET /habits/:id/stats`                                                                                                       |
| Metas   | `GET/POST /goals`, `PUT /goals/order`, `GET/PATCH/DELETE /goals/:id`, `POST /goals/:id/{archive,unarchive,complete,reopen}`, `GET /goals/:id/progress`, `POST /goals/:id/checkins`, `DELETE /goals/:id/checkins/:checkinId`, `POST /goals/:id/milestones`, `PUT /goals/:id/milestones/order`, `PATCH/DELETE /goals/:id/milestones/:milestoneId` |
| Roda    | `GET /life-wheel?from=&to=` e `PUT /life-wheel/:month`                                                                                                                                                                                                                                                                                          |

A ordem de registro põe as rotas fixas antes de `{id}` (`/today`, `/order`, `/milestones/order`). Os contratos novos são `packages/contracts/src/{habits,goals,life-wheel}.ts`, com listas fechadas (`HABIT_KINDS`, `HABIT_FREQUENCIES`, `GOAL_KINDS`, `GOAL_SOURCES`, `GOAL_HABIT_METRICS`, `GOAL_STATUSES`, `HABIT_STATS_BUCKETS`) e tetos em `LIMITS`; `agenda.ts`, `reminders.ts`, `settings.ts`, `pages.ts` e `activity.ts` ganharam os valores novos. Nenhum campo calculado é aceito na entrada: os schemas são `strictObject` e o teste de rota manda `streak`, `done`, `revision`, `percent`, `status`, `progress`, `completedAt`, `habitRemoved` e `lifeAreaName` para esperar `400`.

No front, `apps/web/src/api/{habits,goals,life-wheel}{,-hooks}.ts` são os clientes e as chaves de cache (`['habits']`, `['habits','today',day]`, `['habits',id,'stats',…]`, `['goals']`, `['goals',id,'progress']`, `['life-wheel',…]`). A área `/metas` tem bloco lazy próprio (`router.tsx`) com as seis rotas da 7.1: Hoje, hábitos, detalhe do hábito, metas, detalhe da meta e Roda da Vida.

### Desempenho (números finais)

Medição em `docs/medicoes/fase-4.md`, cofre temporário e `app.request` (pilha real), 200 leituras por variante, p95 por posto mais próximo. Os números abaixo são os **depois das correções** (seção 5 de lá):

| Cenário                                              | Meta do contrato            | Resultado final                                                            |
| ---------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------- |
| `GET /habits/:id/stats`, 3 anos, balde mensal        | p95 < 50 ms                 | **10,22 / 10,51 ms**                                                       |
| `GET /habits/:id/stats`, 3 anos, balde diário (pior) | p95 < 50 ms                 | **13,85 / 13,31 ms** (era 60,46 / 65,41 antes da FIX-H)                    |
| `GET /habits/:id/stats`, 1 ano, balde semanal        | p95 < 50 ms                 | **8,47 / 8,43 ms**                                                         |
| Início em `MIN_START_DAY`, 3 anos, balde diário      | p95 < 50 ms                 | **23,74 / 24,70 ms** (com `0100-01-01`, ~900 ms antes do piso)             |
| `GET /habits/today`, 100 hábitos                     | p95 < 30 ms; 3 consultas    | **5,44 / 5,68 ms**; 3 no serviço, 4 na rota (sessão) e **0 de fuso**       |
| `GET /agenda/feed`, mês com 50 hábitos               | p95 < 80 ms                 | **5,82 / 5,50 ms** (não remedido depois da FIX-H: a fonte não mudou)       |
| `GET /goals`, 200 metas (100 por hábito)             | sem meta de tempo           | **6 / 7 consultas fixas**; p95 **45,83 / 10,52 ms** (era 701 consultas)    |
| Horizonte com 100 hábitos com lembrete               | 7 dias; não estourar o teto | 700 ocorrências, `capped = false`; 1ª rodada ~1,1–1,2 s, estáveis 22–24 ms |

A leitura da estatística é **uma consulta indexada** para a janela + calor + comparação; a comparação só entra no recorte quando cabe depois de `start_day` (SEG-4-08), e o recorde completo custa uma segunda consulta só com dias cumpridos. `today` lê fuso e semana do cache de preferências (`cachedSettings`), sem a consulta extra em `users` (SEG-4-07). A lista de metas resolve fuso uma vez, marcos numa consulta (`inArray`) e fontes em lote (`readMany`), sem N+1 (REV-4-07).

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código. Estas são as diferenças encontradas:

- **Os tetos respondem `409`, não `400`/`422`.** A 6.3 fecha a lista de tetos com "estourar responde 400/422 com código fechado"; o código lança `ConflictError` (`assertBelowHabitLimits`, `assertBelowLimit`) para 101º hábito ativo, 301º no total, 201ª meta, 51º marco e 2 001º check-in, e os testes de rota fixam `409` (REV-4-05). Fica registrado como divergência aceita: o `409` é o mesmo código da revisão otimista e a tela distingue pelo texto; mudar para `422` agora seria mudança de API sem ganho funcional nesta fase.
- **O lembrete de hábito tem horizonte de 7 dias, não 30.** `HABIT_REMINDER_HORIZON_DAYS = 7` (2.9 diz 30). Com 100 hábitos diários, 30 dias pediriam ~3 000 pendências contra o teto agregado de 2 000; o horizonte de 7 mantém 700 e deixa a rodada `capped = false` (SEG-4-06). A 2.9 diz "mesmo horizonte das rotinas" na contramão do próprio texto "nos próximos 30 dias"; o código escolheu o teto.
- **Existe um piso de início: `MIN_START_DAY = '2000-01-01'`.** O contrato não tinha piso; a 6.1 aceitava `0100-01-01`, e a sequência/recorde e a métrica `days` varriam ~700 mil dias (SEG-4-01). O piso vale para `habits.start_day` e `goals.start_day`, na rota, no serviço e na importação; a leitura continua aceitando qualquer dia.
- **`calendar.habitsInGrid` é preferência própria, e `hiddenSources` recusa `habits`.** A 5.4 e a tabela de settings não previam o campo, e o contrato de fontes da agenda aceitava `habits` em `hiddenSources` — dois caminhos para "esconder hábitos", com escopos diferentes (REV-4-12). O schema agora rejeita `habits` em `hiddenSources` com mensagem fechada, o campo é explícito na leitura (`false` por padrão) e a visão Agenda mostra sempre. O item do feed sai com `sourceId: null`, então `hiddenSources` não teria como filtrá-lo de qualquer forma.
- **`GET /habits/today` também recusa dia futuro.** A 4.2 fixava `day ≤ hoje` na escrita; a leitura aceitava qualquer dia (SEG-4-05). O código usa a mesma recusa da escrita, com mensagem própria.
- **`today` e `stats` leem fuso e semana do cache, não de `users`.** A 6.4 promete no máximo três consultas em `today`; o código faz exatamente as três de dados (hábitos, logs do dia, logs da semana) no serviço, e a quarta da rota é a sessão. Antes, a leitura do fuso custava uma consulta a mais por chamada (SEG-4-07).
- **`completed_at` de meta numérica é gravado na leitura.** A 2.6 diz "meta concluída grava `completed_at`"; numa meta alimentada por hábito, quem cruza o alvo é o registro do hábito, e o serviço de hábitos não conhece metas (I4). O código sincroniza a data em toda avaliação (`persistNumericCompletion`), sem atividade e sem subir `revision` (REV-4-16). É escrita em `GET`, idempotente e restrita à transição.
- **O recorde usa uma segunda consulta.** A 2.5 pede "o maior em todo o histórico" e a 4.1/6.3 limitam a estatística a 3 anos. O código mantém o teto para o que a tela pede e lê separadamente os dias cumpridos desde `start_day` para o recorde, em vez de denormalizar (REV-4-19).
- **`LifeWheelService.get(month)` não tem rota nem cliente.** A 4.4 lista o método, a 5.3 não tem `GET /life-wheel/:month` e o cliente usa `range` com `from = to`; só os testes chamam `get` (REV-4-22). Fica como superfície sem consumidor, registrada nas limitações.
- **O incremento de hábito de caixa é interruptor.** A 2.3 diz que caixa é 0 ou 1 e a 4.2 que o incremento pode ser negativo com resultado nunca abaixo de zero; o código resolve o caso de caixa como passo positivo → `1`, negativo → `0`, zero → não escreve, e `setLog` recusa qualquer valor fora de 0/1 (REV-4-09).
- **A atividade ganhou tipos próprios.** A tabela 3.4 fecha seis tipos de entidade; o código também grava `habit_order`, `goal_order`, `goal_convert` e `life_area_delete` — respectivamente a ordem dos hábitos, a ordem das metas, a conversão para manual com retrato próprio e a exclusão de área. `ACTIVITY_ENTITY_TYPES` e os rótulos do front foram estendidos para todos os tipos das fases 0–4 (REV-4-18).
- **O detalhe do hábito faz duas chamadas de estatística.** A 2.5 diz que as telas não recalculam; a tela pede uma estatística principal (calor, sequência e taxas) e uma do balde do gráfico, em vez de quatro `stats` completos (REV-4-21). As taxas de semana, mês e ano saem prontas na própria resposta de `GET /habits/:id/stats` (`rates`, calculadas por `completionRate` no fuso e no `weekStartsOn` do usuário, ancoradas no fim da janela pedida — que na tela é hoje): a tela só exibe, e a antiga soma de `scheduled`/`done` dos pontos diários saiu na FIX-F — em `weekly` a regra de 2.5 é por semana, então somar dias dava número errado.
- **Apagar área da vida sobe a revisão de hábitos e metas.** A 4.5 só diz que apaga o vínculo; o código também faz `revision + 1` na mesma transação, para uma aba com formulário aberto receber `409` em vez de reenviar a área morta e receber `404` (REV-4-10).
- **As fontes de meta aceitam leitura em lote.** A 4.3 descreve `{ currentValue, series }`; o código acrescenta `readMany` opcional, para a lista resolver todas as metas de uma fonte com uma consulta por família (REV-4-07). Uma fonte nova das fases 5 e 6 pode implementar só `read`.

### Limitações conhecidas da fase 4

Aceitas desde o contrato (seção 1) e confirmadas no código:

- Meta alimentada por **finanças** (fase 5) e por **tarefas de projeto** (fase 6) não existe nesta fase; o registro de fontes nasce aberto para recebê-las (I10).
- **Retrospectiva anual "Meu ano"**, cartão "Metas em andamento" na Início, conquistas/gamificação, hábitos "negativos" e sincronização de hábitos com o Google ficam para fases futuras (decisão 12: só evento vai ao Google).
- **Notificação do sistema operacional** não existe; o aviso é o sino do app, e ele só é gerado com o cofre aberto (ADR 0002).
- Mudar a **meta diária** de um hábito recalcula o passado: "cumprido" é sempre avaliado com a meta atual (R5), sem histórico de metas.

Abertas ou adiadas depois das três auditorias, no código do fechamento da fase (commits `ee52009` a `83be7fa`):

- **Os tetos continuam em `409`** (REV-4-05), contra o `400/422` da 6.3. Ver a divergência acima; é decisão de contrato, não de código pendente.
- **`LifeWheelService.get` sem rota nem tela** (REV-4-22). O método existe e é testado; a leitura real usa `range`. Se a fase 5 não usar, o caminho é expor `GET /life-wheel/:month` ou tornar o método privado.
- **`completed_at` de meta numérica é escrito na leitura** (REV-4-16). Duas leituras simultâneas podem gravar o mesmo instante duas vezes; o valor final é o mesmo e não há efeito na revisão. Quem ler a tabela direto (relatório futuro) encontra a data coerente com o valor.
- **A importação confere dono e limites, mas não o tipo do hábito no registro.** `habit_logs` é validada por valor `0..1 000 000` e dia real; um `value` de `5` numa linha de hábito de caixa passa na importação (o `CHECK` do banco só exige `>= 0`). O serviço recusa na próxima escrita; o dado importado pode ficar acima de 1 até ser reescrito. Fechar isso exige juntar a linha ao `habits.kind` na validação.
- **O comentário de `HabitsService.archive` está desatualizado.** Ele diz que "o lembrete de hoje continua valendo"; o horizonte gera a pendente do dia do arquivamento, mas o disparo a descarta por `itemIsLive` (hábito arquivado não avisa). O comportamento efetivo é "arquivou, não avisa mais", e é o que o teste cobre.
- **O detalhe do hábito ainda faz duas chamadas de `stats`** (uma diária do ano e outra do balde do gráfico) e a lista de metas inteira só para filtrar as ligadas (REV-4-21). Caiu de quatro para duas; um `GET /goals?habitId=` e um endpoint leve de taxas fechariam o resto.
- **O QA não retestou as correções.** A rodada de QA vale para o commit `335af79` e foi feita antes de `b2c5611`; os achados QA-4-01 a QA-4-06 estão corrigidos no código (`b35cc26`, `0f9c5f5`) e cobertos por teste automatizado, mas os roteiros no Chrome não foram refeitos. O e2e `metas-habitos.spec.ts` e as 16 baselines visuais da F2 (`44142d6`) percorrem o critério de pronto depois das correções.
- **O feed de um mês não foi remedido depois da FIX-H**; a fonte de hábitos não mudou e o número da seção 3.3 (5,82 / 5,50 ms) continua o de referência.
- **Acessibilidade com leitor de tela real e larguras intermediárias (768–1024 px)** não foram medidas; o QA conferiu papéis, nomes, foco, ordem de Tab e `aria-live` no Chrome, em 1280 e 360 px.

## Finanças (fase 5)

Contrato em `docs/contratos/fase-5.md`; segurança em `docs/seguranca/fase-5.md`; revisão em `docs/revisao/fase-5.md`; QA em `docs/qa/fase-5.md`; números em `docs/medicoes/fase-5.md`; a decisão do dono é a 15 do `PROGRESSO.md`. As decisões estruturais estão em `docs/adr/0013-financas.md`. **Zero dependência nova**: leitores de CSV e OFX próprios, gráficos da fase 4 reutilizados e nenhuma rota ou tela falando com o banco (`package.json` e `package-lock.json` sem mudança em toda a fase). A CSP continua exatamente a da fase 4.

### Contas, categorias e saldo por agregado

`finance_accounts` guarda o tipo fechado (`checking`, `savings`, `cash`, `investment`, `credit_card`), saldo inicial e dia de abertura, cor, ícone, ordem, revisão e `archived_at`; o cartão acrescenta fechamento, vencimento e limite. `finance_categories` é uma árvore de **um nível** (categoria e subcategoria), cada uma de receita ou de despesa, com a mesma lista-padrão editável em `services/finance-categories.ts`.

- **Saldo nunca é gravado.** Saldo de uma conta no dia = `opening_balance_cents` + Σ lançamentos **efetivados** até ali, com os sinais de `finance/balances.ts`: receita soma, despesa subtrai, transferência subtrai na origem e soma no destino, ajuste soma o próprio sinal. Lançamento previsto fica fora (o agregado filtra `status = 'cleared'`). Antes do `opening_day` a conta contribui com zero; conta arquivada sai do patrimônio a partir do dia seguinte ao arquivamento, mas o saldo do próprio dia continua válido.
- **O banco entrega totais, não linhas.** `movementTotals` agrupa por conta, dia e tipo para as séries; `accountBalance` (detalhe da conta), `overview` e o saldo de partida do fluxo de caixa usam `finance/account-balance.ts`, um agregado `SUM(CASE kind …)` com **uma linha por conta** e `day <= hoje`. É o que tirou o saldo da conta corrente de 24–32 ms para 13–15 ms (medição 5.5/7.6).
- **Patrimônio líquido** é Σ dos saldos das contas ativas, com o cartão entrando **negativo** (a dívida); a série é mensal, no máximo 60 meses, numa varredura só. **Investimento** não tem cotação: "Atualizar saldo" grava um `adjustment` com a diferença, que muda o saldo e o patrimônio mas não conta como receita nem despesa nos painéis.
- **Categorias**: dois níveis, `kind` do filho igual ao da mãe, e apagar categoria com lançamentos exige `moveTo`. A exclusão também move os **orçamentos** e as **recorrências** que apontavam para ela (SEG-5-06); apagar conta usada por recorrência é recusado com a sugestão de arquivar.

### Lançamentos: centavos inteiros, transferência numa linha, mês da fatura

`finance_transactions` é a única tabela de movimento. Todo valor é `integer` em **centavos** (`amount_cents`), de 1 a `MONEY_MAX_CENTS` (R$ 999.999.999,99); só `adjustment` tem sinal e nunca é zero. O formulário lê reais com vírgula por `parseBrl` (texto, nunca `parseFloat`, uma implementação só para domínio e front), as parcelas dividem o total em partes iguais com o **resto na primeira** e as somas passam por `Number.isSafeInteger` a cada passo.

- **Um lançamento, um tipo**: `income`, `expense`, `transfer` ou `adjustment`. Transferência é **uma linha** com `account_id` e `transfer_account_id`; categoria é obrigatória em receita/despesa, do mesmo `kind`, e proibida em transferência/ajuste. Outra conta de destino igual à origem é recusada.
- **O status nasce no fuso do usuário**: `cleared` para hoje e passado, `planned` para o futuro; `auto_clear` é só o sinalizador do job. A data futura agendada é permitida e entra na projeção, não no saldo.
- **Cartão**: cada compra grava o `statement_month` calculado por `finance/card.ts` (compra até o dia do fechamento, inclusive, cai na fatura que fecha no mês; depois, na seguinte). O mês é **calculado e gravado na escrita**, e mudar o fechamento vale para compras novas — as antigas ficam na fatura em que estavam, e a tela avisa (REV-5-14). Mover de fatura é edição explícita, uma parcela por vez.
- **Parcelada**: despesa no cartão gera N linhas (até 48) com o mesmo `installment_group_id`, índices 1..N, todas no **mesmo dia** da compra e uma em cada fatura seguinte (`installmentMonths`). Editar "esta e as próximas" mantém o deslocamento de mês de cada parcela (REV-5-04), e o desfazer do grupo é um retrato só.
- **Pagar a fatura** é uma transferência da conta pagadora para o cartão, com o `statement_month` da fatura, parcial permitida e **teto no que falta pagar** (SEG-5-05). O total da fatura desconta receita/estorno lançado no cartão, com piso zero (REV-5-22), e o mesmo número vale no serviço, na agenda e no horizonte.
- Tags e anexos usam as tabelas genéricas das fases anteriores (até 5 anexos por lançamento); apagar o lançamento solta a referência do arquivo, e o desfazer devolve o blob.

### Recorrências materializadas e assinaturas

`finance_recurrences` guarda o **modelo do lançamento** (tipo, valor, conta, categoria, descrição, forma de pagamento) e a regra, reutilizando a gramática RRULE da fase 2 restrita a `WEEKLY`, `MONTHLY` (com `BYMONTHDAY`; dia 31 cai no último dia) e `YEARLY`, com `INTERVAL`, início e fim. Não há motor novo.

- A ocorrência é **virtual** até o dia dela: aparece no calendário, no fluxo de caixa futuro e no painel de Assinaturas, mas não é linha. No dia, o job `finance.materialize` a transforma em lançamento `planned` (ou `cleared` quando a recorrência pede "efetivar automaticamente"), ligado por `recurrence_id` e `occurrence_day`. O índice único parcial `(recurrence_id, occurrence_day)` é a idempotência; o job roda também na abertura do cofre.
- **A materialização usa o lote** de `FinanceTransactionsService.createMany`: conta e categoria são lidas uma vez por recorrência, o teto da soma é conferido no fim e o gancho de orçamento é chamado **uma vez por categoria × mês da rodada**, não linha a linha (REV-5-06). Cada linha criada grava a própria atividade, e é isso que ainda custa 13,5 consultas por ocorrência (medição 7.8). O orçamento de 500 candidatos por rodada e o cursor no `payload_json` são os mesmos do horizonte de lembretes (SEG-2-01).
- **Pausar, retomar e pular**: pausar não materializa nada; a ocorrência do próprio dia continua visível e as seguintes somem. Retomar grava o período pausado como **exceções**, então o atraso não vira lançamento. Pular valida que o dia é ocorrência, apaga o previsto daquele dia se ainda não foi efetivado e é idempotente.
- **Aviso** antes do vencimento: `remind_days_before` (0–30, padrão 2) entra no horizonte de lembretes com `source = 'finance'`; efetivar antes cancela o aviso do dia. **Assinatura** é recorrência de despesa com `is_subscription`; o painel calcula a próxima cobrança e o custo mensal e anual equivalentes (semanal × 52, mensal × 12 ÷ intervalo, anual × 1 ÷ intervalo), com o total anual conferido em inteiro seguro.

### Orçamento versionado, alertas e painéis

`finance_budgets` guarda o orçamento por **categoria de despesa**: um padrão que vale de `start_month` em diante e um ajuste opcional de um mês (`month` nulo é o padrão). O padrão é **versionado**: definir um valor novo cria/atualiza a linha viva e recolhe a versão que valia antes como uma linha com `deleted_at` preenchido, então os meses anteriores mantêm o orçado que tinham (REV-5-05). O histórico é lido junto (`or(deleted_at is null, month is null)`), e o desfazer genérico devolve `startMonth`/valor sem apagar o histórico.

- A regra do orçado efetivo, do progresso e dos limiares mora em `finance/budgets.ts`: o ajuste do mês vence; entre padrões, vale o `start_month` mais recente que já começou. O serviço só publica o que o módulo calculou (REV-5-21).
- Gasto da categoria no mês = despesas efetivadas **e previstas** da categoria e das subcategorias, contadas no **mês da fatura** (`statement_month`, senão o mês do dia). A parcela de cartão conta no mês em que é cobrada, não no da compra.
- **Alertas** em 80 % e 100 %, no máximo um por categoria, mês e limiar (`finance_budget_alerts`, único), gerados na escrita: o serviço de lançamentos, o lote da recorrência e o lote da importação chamam o mesmo gancho `onExpenseChanged`, ligado em `createServices` a `financeBudgets.checkBudgetAlerts` (REV-5-06/07). Limiares são comparação inteira (`spent * 100 >= budget * threshold`), sem percentual fracionário.
- **Os seis painéis** vivem em `finance/reports.ts`, puros: gastos por categoria (subcategoria agrupada na mãe, com detalhe), receita × despesa (12 meses, sem transferência nem ajuste), evolução do patrimônio (até 60 meses), projeção do mês (efetivado + previstos + ocorrências até o fim, com a despesa variável projetada pela média diária dos últimos 3 meses), maiores gastos (10) e fluxo de caixa futuro (90 ou 365 dias: previstos, recorrências e vencimentos de fatura). `GET /finance/overview` compõe a visão geral numa chamada, lendo movimentos e mês **uma vez** e as faturas de todos os cartões em duas consultas (REV-5-13).

### Meta financeira (fonte `finance`)

A fase 4 deixou o registro de fontes de meta aberto (I10 do ADR 0012); a fase 5 acrescenta a fonte `finance` sem mudar rota, cálculo ou tela de meta. `goals.finance_metric` é `balance` ou `saved`, e as contas ligadas ficam em `goal_finance_accounts` (único por par). Meta financeira só pode ser `numeric`, com unidade "R$" fixa; a fonte converte centavos para reais, então percentual, ritmo, projeção e status continuam os de `goals/progress.ts`.

- **`balance`**: saldo somado das contas escolhidas **hoje** (ou no dia do arquivamento, quando a conta já foi arquivada); a série é o saldo no fim de cada dia com movimento, desde `start_day`.
- **`saved`**: quanto entrou líquido nessas contas desde `start_day` — útil quando a conta já tinha dinheiro antes da meta.
- **Leitura em lote**: `readMany` resolve todas as metas de uma vez (contas + os dois lados das transferências), sem N+1; conta apagada fica fora do cálculo e a saída marca `financeAccountWarning`, que a tela mostra como o "hábito removido" da fase 4. A conta arquivada congela o valor no dia do arquivamento.

### Limites e custo

| Limite                                 | Valor                          | Resposta      |
| -------------------------------------- | ------------------------------ | ------------- |
| Contas / categorias / recorrências     | 50 / 200 / 300                 | `409`         |
| Lançamentos por usuário                | 200 000                        | `409`         |
| Parcelas por compra                    | 48                             | `400`         |
| Anexos por lançamento                  | 5                              | `409`         |
| Linhas por importação                  | 10 000 (e 5 MB)                | `409` / `413` |
| Faturas por consulta                   | 24                             | `400`         |
| Patrimônio / fluxo / receita × despesa | 60 meses / 365 dias / 12 meses | `400`         |
| Maiores gastos                         | 10                             | `400`         |

O teto de um **valor** é R$ 999.999.999,99 em centavos inteiros; o de uma **soma** é `Number.MAX_SAFE_INTEGER`, conferido na escrita (`assertSumsSafe`, `409`) e na leitura (`addCents`, erro fechado). Estourar um teto de quantidade responde `409`, como na fase 4; janela fora da faixa responde `400` de validação. Saldos e painéis não carregam lançamento por lançamento: são `SUM ... GROUP BY` nos índices da 0011/0012, e a lista pagina por cursor. A exportação CSV é a exceção: lê o filtro inteiro numa consulta, limitada ao teto de 200 000 lançamentos, e monta o arquivo em memória.

### Importação CSV/OFX com prévia por token e exportação

Fluxo em três passos, sem biblioteca nova:

1. **Envio** do arquivo para uma conta escolhida (≤ 5 MB, ≤ 10 000 linhas). O servidor decodifica UTF-8 com fallback para Windows-1252, lê o CSV (RFC 4180, separador e decimal detectados, data `DD/MM/AAAA` ou `AAAA-MM-DD`) ou o OFX 1.x/2.x por leitor próprio que ignora DTD, entidade externa e instrução de processamento. O arquivo **não é gravado**, em claro nem cifrado; o nome saneado é o único texto que vai para o lote.
2. **Prévia em memória, ligada à sessão.** O resultado vive 15 minutos num `Map` do processo, preso ao `userId` **e** ao `sessionId`, com token aleatório de 256 bits; há no máximo 3 prévias por sessão e 20 no processo. Token desconhecido/expirado responde `409 invalid_state`; de outra sessão ou dono, `404`. Conta arquivada é recusada já na prévia (REV-5-23). A prévia devolve o mapeamento aplicado, para a tela não reenviar outro.
3. **Confirmação** grava lote e lançamentos numa transação, com `import_batch_id`; duplicado **certo** (FITID repetido na conta, inclusive dentro do arquivo) nunca entra, e o **provável** (mesmo dia, valor e descrição normalizada) entra só quando marcado. A categoria é sugerida pela última usada para a mesma descrição normalizada e do mesmo tipo, numa varredura de no máximo 5 000 linhas. **Desfazer a importação** apaga o lote inteiro com retrato próprio.

**Exportar CSV** gera no servidor, com BOM, `;`, decimal vírgula e CRLF (abre no Excel em português); toda célula de texto do usuário que comece com `=`, `+`, `-`, `@`, tab ou CR recebe `'` na frente, e a coluna de valor é gerada a partir dos centavos (documentadamente não neutralizada, para o Excel somar). A resposta é download com `Content-Disposition: attachment`, `nosniff` e `no-store`.

### Serviços, ganchos e jobs

| Peça                                                  | O que faz                                                                                                                                                                                          |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FinanceAccountsService` / `FinanceCategoriesService` | contas com saldo, arquivar/desarquivar, ajuste; árvore de categorias, `moveTo` e semeadura padrão                                                                                                  |
| `FinanceTransactionsService`                          | lista por cursor `(day, created_at, id)`, criação com parcelas e fatura, edição `one`/`following`, `clear`, `payStatement`, `statement`/`statements`, exportação CSV e o lote interno `createMany` |
| `FinanceRecurrencesService`                           | CRUD, pausa/retomada, pular, `materializeDue` (job e abertura do cofre) e `subscriptions`                                                                                                          |
| `FinanceBudgetsService` / `FinanceReportsService`     | painel do mês, padrão versionado, ajuste do mês, alertas; um método por painel e a visão geral                                                                                                     |
| `FinanceImportService`                                | `preview`, `commit`, `undoBatch` e a prévia em memória                                                                                                                                             |
| `finance-jobs.ts`                                     | job diário `finance.materialize`, com orçamento de candidatos e cursor                                                                                                                             |

Toda escrita de usuário passa por `Core.mutate`, com atividade e desfazer; a atividade de lançamento tem tipo próprio (`finance_transaction_edit`) e retrato de lançamentos, anexos e tags. A materialização e a importação usam `Core.transaction` (ADR 0008), e a semeadura preguiçosa de categorias também. O fuso do usuário entra por parâmetro em todo cálculo de dia e de mês; nenhum serviço lê o relógio por conta própria.

### Migração 0011 e o índice da 0012

`packages/db/drizzle/0011_finance.sql` cria as oito tabelas (`finance_accounts`, `finance_categories`, `finance_transactions`, `finance_recurrences`, `finance_budgets`, `finance_import_batches`, `finance_budget_alerts`, `goal_finance_accounts`) com os `CHECK` das listas fechadas e os índices parciais do contrato — `(user_id, account_id, day)`, `(user_id, transfer_account_id, day)`, `(user_id, day)`, `(user_id, category_id, day)`, `(user_id, account_id, statement_month)`, `(user_id, installment_group_id)`, além dos únicos de recorrência, FITID e orçamento. A mesma migração **reconstrói `goals`** para acrescentar `finance_metric` ao `CHECK` de `source`, copiando a tabela e recriando `goal_checkins`/`goal_milestones` sem perder ids nem revisões, com o backup `pre_migration` de sempre.

`0012_finance_transactions_indexes.sql` acrescenta **um** índice, sem tocar em tabela nem em dado: `finance_transactions_list_idx (user_id, day, created_at, id, kind, status, amount_cents, account_id, transfer_account_id) WHERE deleted_at is null`. Ele cobre os totais do filtro e serve a ordem `day desc, created_at desc, id desc` ao contrário, e é o que levou a lista de 5 anos de 58–118 ms para 18–26 ms (medição 7.3). `migrate.test.ts` aplica 0011 e 0012 sobre um banco 0010 com metas das três fontes, check-ins e marcos, e confere contagens, ids, revisões e chaves estrangeiras.

### API e fiação do servidor

`apps/server/src/routes/{finance,finance-transactions,finance-planning,finance-import}.ts`, registrados em `app.ts` depois dos middlewares de segurança. Nenhuma rota fala com banco: todas chamam o serviço, que filtra por `user_id`, confere `baseRevision` (409 com `details.currentRevision`) e responde `404` para referência de outro dono.

| Área         | Rotas                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contas       | `GET/POST /finance/accounts`, `PUT /finance/accounts/order`, `GET/PATCH/DELETE /finance/accounts/:id`, `POST …/:id/{archive,unarchive,adjust}`                                 |
| Categorias   | `GET/POST /finance/categories`, `PUT /finance/categories/order`, `PATCH/DELETE /finance/categories/:id?moveTo=`                                                                |
| Lançamentos  | `GET/POST /finance/transactions`, `GET /finance/transactions/export.csv`, `GET /finance/transactions/:id`, `PATCH/DELETE /finance/transactions/:id?scope=`, `POST …/:id/clear` |
| Cartão       | `GET /finance/cards/:id/statements?from=&to=`, `GET /finance/cards/:id/statements/:month`, `POST /finance/cards/:id/statements/:month/pay`                                     |
| Recorrências | `GET/POST /finance/recurrences`, `GET/PATCH/DELETE /finance/recurrences/:id`, `POST …/:id/{pause,resume,skip}`, `GET /finance/subscriptions`                                   |
| Orçamento    | `GET /finance/budgets/:month`, `PUT /finance/budgets/default/:categoryId`, `PUT /finance/budgets/:month/:categoryId`                                                           |
| Painéis      | `GET /finance/reports/{categories,income-expense,net-worth,month-projection,top-expenses,cash-flow}`, `GET /finance/overview`                                                  |
| Importação   | `POST /finance/imports/preview` (multipart), `POST /finance/imports/commit`, `DELETE /finance/imports/:id`                                                                     |

Os contratos são `packages/contracts/src/{finance,finance-import}.ts`, com listas fechadas (`FINANCE_ACCOUNT_KINDS`, `FINANCE_TRANSACTION_KINDS`, `FINANCE_PAYMENT_METHODS`, `FINANCE_STATUSES`, `FINANCE_STATEMENT_STATES`, `GOAL_FINANCE_METRICS`) e tetos em `LIMITS`. Nenhum campo calculado (saldo, estado de fatura, progresso, `revision` de saída) é aceito na entrada: os schemas são `strictObject` e o teste de rota manda os calculados para esperar `400`. No front, `apps/web/src/api/finance*.ts` e os hooks usam as chaves `['finance']`, `['agenda']` e `['goals']`; a área `/financas` é um bloco lazy próprio com as oito rotas da 7.1.

**A tela nunca recalcula.** Saldo de conta, patrimônio, total e estado de fatura, gasto e progresso do orçamento, percentual e projeção da meta, totais do filtro e cada ponto dos painéis chegam prontos do servidor; a tela formata e, no máximo, faz uma subtração de exibição ("falta pagar" = total − pago). A regra vale para o saldo de partida do fluxo de caixa e para o patrimônio da tela de contas, que consome `overview.netWorthCents` em vez de somar saldos (REV-5-12). Os valores em reais passam por um leitor único (`parseBrl` do contrato) e o fuso do usuário é o mesmo em todas as telas (REV-5-10/11).

### Integração (I1–I10)

| Id  | Como está no código                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | Provedor `agenda/providers/finance.ts`: três origens de dia inteiro com `kind = 'bill'` — ocorrência virtual de recorrência, lançamento previsto e vencimento de fatura (o que **falta pagar**, com estorno abatendo). Ocorrência já materializada não duplica a virtual; efetivada sai do feed. A barra lateral tem a fonte "Finanças", que nasce **ligada** (`hiddenSources` vazio por padrão); quem desliga grava a escolha, e o clique no chip abre o mesmo destino da Agenda. |
| I2  | Horizonte de lembretes com `source = 'finance'`: ocorrência e fatura com `remind_days_before` (2 por padrão), aviso no sino; efetivar antes suprime o aviso do dia.                                                                                                                                                                                                                                                                                                                |
| I3  | Fonte `finance` no registro de metas (ADR 0012): `balance` (saldo somado das contas escolhidas, conta arquivada congelada no dia) e `saved` (entrada líquida desde `start_day`), com `readMany` em lote e aviso `financeAccountWarning`. A tela de meta ganhou a fonte, a métrica e o seletor de contas (REV-5-02).                                                                                                                                                                |
| I4  | `page_id` em conta, lançamento e recorrência, conferido como do mesmo dono em criação e edição; o painel da nota lista os três; purgar a nota desliga o vínculo.                                                                                                                                                                                                                                                                                                                   |
| I5  | Busca e paleta: documento do lançamento é descrição + nota, o da conta e o da recorrência, a descrição; "Novo lançamento" abre o diálogo rápido.                                                                                                                                                                                                                                                                                                                                   |
| I6  | Tags genéricas nos lançamentos, com filtro por tag na lista e leitura em lote.                                                                                                                                                                                                                                                                                                                                                                                                     |
| I7  | Anexo de comprovante pelos arquivos cifrados da fase 1; `file-refs.ts` conta o anexo vivo e apagar o lançamento solta a referência.                                                                                                                                                                                                                                                                                                                                                |
| I8  | Atividade e desfazer em toda escrita (lançamento, grupo de parcelas, lote importado, recorrência, orçamento, conta e categoria), com tipos e rótulos próprios em `ACTIVITY_ENTITY_TYPES` (REV-5-15).                                                                                                                                                                                                                                                                               |
| I9  | Exportação/backup genéricos levam as oito tabelas; a importação confere dono e limites de cada linha, inclusive `csv_mapping` e `rrule` no schema fechado (SEG-5-04).                                                                                                                                                                                                                                                                                                              |
| I10 | Alertas de orçamento no sino, avaliados na escrita pelos três caminhos que criam despesa (rota, recorrência, importação).                                                                                                                                                                                                                                                                                                                                                          |

**Jobs e abertura.** `finance.materialize` roda no agendador e na abertura do cofre, porque o app pode ter ficado fechado em dias de vencimento. A rodada tem orçamento de 500 candidatos e retoma pelo cursor gravado no `payload_json`. Erro de recorrência (conta ou categoria apagada, regra corrompida) não derruba a rodada: o `warn` leva só o id.

### Desempenho (números finais)

Medição em `docs/medicoes/fase-5.md` (seção 7, depois das correções `b469f58`, `719f501`, `9d8a9d3` e `d8c7df4`), cofre temporário com 50 000 lançamentos em 5 anos e as rotas por `app.request` (pilha real), 200 leituras por variante:

| Cenário                                               | Meta do contrato | Resultado final                                         |
| ----------------------------------------------------- | ---------------- | ------------------------------------------------------- |
| `GET /finance/transactions`, mês, 1ª página e meio    | p95 < 50 ms      | **3,3–4,4 ms**                                          |
| `GET /finance/transactions`, 5 anos, 1ª página e meio | p95 < 50 ms      | **18,0–25,8 ms** (era 58–118 ms)                        |
| `GET /finance/overview`                               | p95 < 150 ms     | **63,5–86,7 ms** (era 608–699 ms)                       |
| `GET /finance/reports/net-worth`, 60 meses            | p95 < 150 ms     | **80,4–82,5 ms**                                        |
| `GET /finance/reports/month-projection`               | p95 < 150 ms     | **15,3–20,2 ms** (era 364–495 ms)                       |
| `GET /finance/reports/cash-flow`, 90 e 365 dias       | p95 < 150 ms     | **59,9–73,3** e **84,1–89,7 ms**                        |
| `GET /finance/accounts/:id`                           | p95 < 20 ms      | **13,2–15,0 ms** na corrente e **2,9–3,8 ms** no cartão |
| Prévia de importação, 10 000 linhas                   | < 2 s            | **112–141 ms** (máximo)                                 |

`materializeDue` com 20 recorrências e um ano de atraso caiu de 83–95 s para **2,9–3,3 s** com o lote (`b469f58`); ainda custa 13,5 consultas por ocorrência por causa da atividade de cada linha. `top-expenses` é o único painel sem folga (111–138 ms, p99 de 150,36 ms na rodada 2) porque ordena por `amount_cents` sem índice. A busca textual `q` na lista de 5 anos ficou em **~212 ms**, o item mais caro, porque `LIKE '%texto%'` não usa índice.

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código (e o registro):

- **A migração de índice é a `0012`, não a `0011`.** O contrato 3.1 previa só a `0011`; as tabelas e a reconstrução de `goals` ficaram nela, e o índice de cobertura da lista entrou na `0012`, na mesma série de migrações, com backup `pre_migration`.
- **A semeadura das categorias padrão é preguiçosa, não dentro da migração.** A 3.3 pedia o `INSERT` na `0011`; o código semeia na criação do cofre e na primeira leitura de um usuário que nunca teve categoria (REV-5-19, aceito — ver limitações).
- **O histórico do padrão de orçamento é linha recolhida, não tabela de versões.** A 2.6 não fixava o desenho; o código usa `deleted_at` na própria `finance_budgets` (REV-5-05).
- **Os tetos respondem `409`**, como na fase 4, inclusive o estouro da soma (`SUM_OVERFLOW_MESSAGE`); a soma acima do inteiro seguro é recusada na escrita e, se um dado antigo já a produzir, a leitura responde erro fechado em vez de um número errado (SEG-5-03/09).
- **O multipart existe só na prévia do extrato.** `contentTypeGuard` e `bodyLimit` abrem uma exceção estreita para `POST /api/v1/finance/imports/preview`, com teto próprio (`FINANCE_IMPORT_MAX_BYTES + 1 MiB`); as outras rotas continuam só JSON e o upload de anexos continua com 50 MiB (SEG-5-01).
- **A fonte "Finanças" do calendário nasce ligada** (`hiddenSources` vazio no cofre novo), ao contrário de "Hábitos", que tem preferência própria fora da grade (`habitsInGrid`). Quem desliga grava a escolha e continua desligado; o teste de regressão prende o padrão (QA-5-06).

### Limitações conhecidas da fase 5

- **Categorias padrão semeadas sob demanda** (REV-5-19, aceito). A migração `0011` não semeia; um cofre migrado e aberto por um cliente que só chame `POST /finance/transactions`, o backup ou a exportação vê a área sem o conjunto padrão até a primeira leitura de `GET /finance/categories`. O efeito é de estado de partida (a tela semeia antes de mostrar), e o teste de migração confere a tabela, não a semeadura.
- **O histórico do padrão de orçamento é guardado em linhas com `deleted_at`.** Cada mudança de valor deixa uma linha recolhida na própria `finance_budgets`; o histórico não tem tela, cresce uma linha por versão e entra na exportação/backup como qualquer linha. O desfazer devolve o `startMonth`/valor da linha viva sem apagar o histórico.
- **Busca textual na lista de 5 anos em ~212 ms, sem meta de contrato.** O `LIKE '%texto%'` em `description`/`note` não usa índice; com o índice da `0012`, o resto do caminho ficou barato e o `LIKE` passou a dominar. A sugestão é usar o documento de busca (`syncTransactionSearch`) ou FTS5/trigram, não aplicada nesta fase.
- **`top-expenses` passa sem folga** (111–138 ms contra 150): ordena ~49 mil despesas por `amount_cents` sem índice nessa coluna. Uma janela padrão menor ou um índice parcial fechariam; ficou registrado.
- **`materializeDue` ainda grava uma atividade por linha.** O lote derrubou o custo por ocorrência de 344–393 ms para 12–14 ms e as consultas de 23 para 13,5; uma entrada por rodada levaria a ~2, mas a atividade por linha é o que o desfazer genérico usa.
- **O QA no Chrome não refez os roteiros depois das correções.** Os achados QA-5-01 a QA-5-09 estão corrigidos no código (`536373a`, `67caf19`) e cobertos por teste de tela/rota; a rodada de QA vale para os commits anteriores.
- **Leitor de tela real, larguras intermediárias (768–1024 px), Firefox/Edge/Safari** não foram medidos; o QA cobriu 1280 e 360 px no Chrome, claro e escuro.
- **A automação e2e de Finanças e as baselines visuais** não fazem parte desta documentação; o critério de pronto foi percorrido no QA manual.

## Projetos (fase 6)

Contrato em `docs/contratos/fase-6.md` (perguntas 1 a 7 decididas pelo dono em 19/11/2026); segurança em `docs/seguranca/fase-6.md`; QA em `docs/qa/fase-6.md`; números em `docs/medicoes/fase-6.md`; os achados de revisão de código registrados nos commits são `05fc8c6` (R1) e `71d1d4f` (CR2). As decisões estruturais estão em `docs/adr/0014-cupulas-e-projetos.md`, que estende o caminho para multiusuário do ADR 0006. **Zero dependência nova**: o arrastar usa o `@fullcalendar/interaction` 6.1.22 já instalado desde a fase 2, os indicadores são os gráficos da fase 4 e nenhuma rota ou tela fala com o banco (`package.json` e `package-lock.json` sem mudança em toda a fase). A CSP continua exatamente a da fase 5.

### Cúpula: espaço com dono, membros e papéis

`cupolas` é o espaço onde projetos moram. Toda pessoa tem uma **cúpula pessoal** (`is_personal = 1`), privada, com o dono em `cupolas.user_id` e a linha `owner` em `cupola_members`; ela nasce na migração `0013` para o usuário existente, no `setup` para usuário novo e por `ensurePersonal` (o `seedPersonalCupola`, com `not exists`, é idempotente) quando a base restaurada vem sem ela. As outras cúpulas ("Casa", "Família") são criadas pelo dono. Nesta fase só projetos (com tarefas, marcos e a nota ligada) moram numa cúpula; finanças, diário, hábitos e metas continuam pessoais.

`cupola_members` guarda o papel de cada pessoa, inclusive o do dono, com único parcial `(cupola_id, user_id)`, índice por `(user_id, cupola_id)` e **um** `owner` vivo por cúpula (`cupola_members_owner_uq`). O papel vale para a cúpula inteira, não por projeto:

| Papel    | Lê cúpula, projetos, tarefas, marcos, status e agenda | Cria/edita projeto, status, tarefa e marco | Apaga projeto e status, renomeia/apaga cúpula e mexe em membros | Nota ligada e área da vida                               |
| -------- | ----------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------- |
| `viewer` | sim                                                   | 403                                        | 403                                                             | lê a nota; associa a própria área                        |
| `editor` | sim                                                   | sim                                        | 403                                                             | lê e edita a nota; associa a própria área                |
| `owner`  | sim                                                   | sim                                        | sim                                                             | lê, edita, apaga/restaura a nota; associa a própria área |

- **Papel aplicado no domínio.** `projects/roles.ts` tem `ROLE_RANK`, `canRead`, `canEdit`, `canOwn` e `assertRole` (403 tipado); `ProjectsService.resolveAccess`/`requireCupola` são o caminho único de projeto, status, marco, tarefa, agenda e overview, e `task-blocks.ts` repete a conferência com `resolveProjectAccess` para tarefa e bloco. Não-membro recebe **404** (não confirma existência), membro abaixo do mínimo recebe **403**, e a cúpula pessoal do dono é sempre `owner`, mesmo que a linha de membro falte.
- **Editor não apaga.** Apagar projeto desliga tarefas e marcos, e apagar status move projetos de todo mundo; as duas operações de consequência coletiva ficam com o `owner`, e o editor cuida do conteúdo do dia a dia. O `owner` não pode ser removido nem rebaixado, e a cúpula pessoal não aceita membro nem exclusão.
- **Preparada para multiusuário, sem compartilhamento real.** Não há conta, e-mail, convite nem chave por usuário: a cúpula nasce como espaço no banco mesmo com um usuário só. `addMember`, `setRole` e `removeMember` existem no domínio e são testados com **usuário sintético no mesmo banco** (`users` + `cupola_members`, sem sessão de navegador); a tela mostra os membros em leitura e avisa que o compartilhamento real chega na fase de multiusuário. Remover membro move para "Avulsas" as tarefas que ele criou nos projetos da cúpula, apaga as linhas de área dele, tira o acesso à nota e aos projetos (404) e **mantém a nota na cúpula** para os demais.
- **Sem mover projeto entre cúpulas** nesta fase: o status é da cúpula e mover exigiria remapear status por tipo. O projeto nasce na cúpula escolhida e fica nela; a mudança entra na fase de multiusuário, com desfazer.

### Status por tipo, quadro, lista e arquivo

`project_statuses` é por cúpula e nasce com seis linhas: Ideia e Planejado (`not_started`), Em andamento (`active`), Pausado (`paused`), Concluído (`done`) e Cancelado (`cancelled`), em `projects/status.ts`. O **tipo é fixo**: `PATCH` muda nome e paleta, nunca o tipo; `PUT /projects/statuses/order` grava as posições numa transação só.

- **Quadro**: uma coluna por status na ordem de `position`, menos os de tipo `cancelled`. Projetos concluídos continuam na coluna "Concluído"; cancelados saem do quadro e vão para o **arquivo**, com "Reabrir" para um status aberto.
- **Lista e filtros**: a lista é agrupada por tipo na ordem `not_started`, `active`, `paused`, `done`; o filtro de status é por **tipo** (cinco opções), nunca pelo nome que a pessoa deu, e combina com área, prazo e busca. A Início considera "projetos ativos" só os de tipo `active`; calendário e metas também perguntam ao tipo.
- **`closed_at`**: derivado, não aceito na entrada. Entrar em `done`/`cancelled` grava o instante (sem reiniciar ao trocar entre fechados) e sair limpa; é o corte da meta e a ordem do arquivo (`closedAtFor`).
- **Padrão e exclusão**: projeto sem `status_id` usa o primeiro `not_started` por posição (ou o primeiro status). Apagar status com projeto exige `moveTo` da mesma cúpula, recalcula `closed_at` dos projetos na mesma transação e recusa apagar o último; sem projeto, apaga direto. Nome é único na cúpula sem diferenciar maiúsculas.
- **O quadro agrega no banco.** Os contadores e o progresso de cada card saem de um `GROUP BY` em `tasks` no `tasks_project_order_idx`, uma leitura por consulta, sem carregar tarefas; 100 projetos com 25 000 tarefas custam ~50–80 ms no p95.

### Progresso: automático por tarefa, manual só sem contável

`projects/progress.ts` é puro e é a única regra; a tela nunca soma tarefas:

- **Contável** = tarefa de primeiro nível, viva, com status diferente de `cancelled` e sem `rrule`. Cancelada, subtarefa e recorrente ficam fora do numerador e do denominador; recorrente aparece com selo e alimenta só a meta (2.8).
- **Percentual** = `round(feitas / total × 100)`, com `done` e `total` na saída; sem tarefa contável, vale o `manual_progress` (inteiro 0–100) e o modo é `manual`, ou `empty` quando também não há manual.
- **Manual só sem contável**: com tarefa contável, a API recusa `manualProgress` com `400` em vez de ignorar; quando a primeira tarefa contável entra, o serviço limpa o manual na mesma transação, e quando a última sai o controle volta.
- **Saída e atraso**: `progress: { percent, mode, done, total }` mais `tasksOpen`, `tasksDone`, `tasksCancelled`, `tasksRecurring` e `milestoneCount`; `isOverdue` é `due_day < hoje` no fuso do usuário e status fora de `done`/`cancelled`, sempre com ícone e texto, nunca só cor.
- **Status não altera o percentual**: um projeto concluído com 60 % de tarefas mostra 60 % e o status; são informações diferentes.

### Tarefas de projeto e blocos de tempo locais

`tasks.project_id` deixa de ser texto sem FK e ganha `milestone_id`; a tarefa continua a mesma linha da fase 2, com prazo, prioridade, recorrência, subtarefas, tags, nota e histórico. Não nasce um segundo modelo.

- **Grupo e ordem**: `position` continua sendo a ordem, e o grupo de irmãos passa a ser `(parent_id, project_id, milestone_id)`, servido por `tasks_project_order_idx`. `POST /tasks/:id/move` aceita `milestoneId` e `beforeId` do grupo de destino, faz a troca e a posição numa escrita só e guarda a ordem antiga e a nova no retrato do desfazer. Tarefa avulsa mantém o grupo antigo e nada muda para quem não usa projeto.
- **Permissão e alcance**: `owner`/`editor` criam, editam, concluem, reordenam e apagam; `viewer` só lê. Subtarefa não recebe projeto nem marco (o pai é a unidade), e `milestoneId` de outro projeto responde 404. "Hoje" e o calendário continuam **pessoais** (`scoped(user_id)`): a tarefa de outro membro aparece no projeto e na visão Tarefas, mas não invade a agenda de quem não a criou.
- **Visão Tarefas**: `/projetos/tarefas` (e `GET /projects/tasks`) mostra todas as tarefas que a pessoa pode ver, agrupadas por projeto e pela seção "Avulsas" no fim, paginada por cursor `(avulsas, projeto, posição, id)`. `/calendario/tarefas` deixou de ser tela e redireciona no cliente, preservando `tarefa` e `dia`.
- **Marco**: `project_milestones` tem nome e data, não tem "concluído" próprio; é marcador de calendário e agrupador. Apagar marco devolve as tarefas para "Sem marco" na mesma transação, com o vínculo e a posição no retrato.

**Bloco de tempo.** Arrastar uma tarefa do painel "Tarefas para agendar" (ou "Agendar bloco…") cria um **evento local** ligado à tarefa, por `task-blocks.ts`:

- `events.task_id` (FK) e `events.task_occurrence_at` só são preenchidos pela rota de bloco; `POST /events` genérico não aceita `taskId`.
- O calendário **precisa ser local**: usa o padrão da pessoa se for local, senão o primeiro local, senão cria "Pessoal". `assertBlockShape` recusa calendário do Google, dia inteiro, `rrule` e duração fora de 5–480 min no mesmo dia local, em toda edição.
- **Nada vai ao Google**: o motor de envio retorna antes de enfileirar quando `events.task_id` existe (defesa em profundidade), e o teste roda a jornada inteira contra o servidor falso com zero requisição ao Calendar.
- **Ciclo**: concluir a tarefa mantém o bloco (a agenda o marca como concluído); apagar a tarefa exclui os blocos na mesma transação e o desfazer devolve os dois; apagar o bloco deixa a tarefa; apagar o projeto manda as tarefas para "Avulsas" e os blocos seguem ligados a elas.

### Calendário: fonte `projects` e tarefa com a cor do projeto

`agenda/providers/projects.ts` é a fonte nova `projects` do feed: um item de dia inteiro por **prazo final** e por **marco** de projeto vivo, exceto status `cancelled`. O título do prazo é o nome do projeto e o do marco é `Projeto · Marco`; `kind = 'project'`, `icon = 'folder-kanban'`, `palette` = paleta do projeto e `meta = { projectId, projectName, milestoneId?, projectItem: 'deadline' | 'milestone' }`. O `id` distingue prazo e marco no mesmo dia, e o clique abre `/projetos/<id>` (o marco rola até ele).

O provedor de tarefas passa a juntar o projeto: a ocorrência usa a **paleta do projeto** em vez do `orange` fixo e o `meta` ganha `projectId`, `projectName` e `projectPalette`; o chip mostra o nome do projeto em texto. A fonte "Projetos" entra em `hiddenSources`, ligada por padrão, e esconder a fonte esconde só os marcadores, não as tarefas. `AGENDA_SOURCE_IDS` sobe para 7, `AGENDA_KINDS` para 7 (`project`) e `AGENDA_ICONS` para 6 (`folder-kanban`).

### Meta de projeto (fonte `project`, registro do ADR 0012)

A fase 4 deixou o registro de fontes aberto; a fase 6 acrescenta a fonte **`project`** em `goals/sources.ts` sem mudar rota, tela nem cálculo de `goals/progress.ts`. `goals.project_id` é FK e a meta de projeto só pode ser `numeric`, com unidade fixa **"tarefas"**, e `projectId` obrigatório e acessível ao dono da meta; a meta é pessoal mesmo quando o projeto está numa cúpula compartilhada.

- **Valor atual** = `start_value` + número de **conclusões registradas** em `task_completions` das tarefas de primeiro nível do projeto, vivas e não canceladas, com dia local entre `start_day` e hoje (ou `closed_at`, se o projeto fechou). Cada ocorrência de recorrente conta; subtarefa e tarefa cancelada não.
- **Série** = acumulado por dia de conclusão, no fuso do usuário, começando em `start_value` (`projects/goal-source.ts`).
- **Projeto concluído** continua contando até `closed_at`; **cancelado** congela no `closed_at` e marca `projectCancelled`; **apagado ou fora do acesso** devolve `projectRemoved` e a tela oferece converter para manual, como o "hábito removido" da fase 4.
- **Leitura em lote**: `readMany` resolve todas as metas com uma consulta de conclusões que já traz o projeto e aplica a régua da 2.8, sem N+1 e sem ler as tarefas dos projetos (medição 5.4).
- **Poda**: `agenda.prune` deixa de apagar conclusões de tarefas de projetos com meta viva de fonte `project`; sem isso uma meta de três anos perderia as primeiras conclusões. Reabrir a tarefa não apaga a conclusão histórica, então a meta não recua enquanto o progresso do projeto recua — são métricas diferentes de propósito.

### Nota de cúpula: `page-access.ts` como resolvedor único

`pages.cupola_id` (coluna nova, nula por padrão) separa as duas classes de página na mesma tabela. `page-access.ts` é a **única** porta de entrada de `pages`, `pages-content`, `page-versions`, `page-links`, `note-databases`, `links`, `files`, `tags` e busca:

- **Página pessoal** (`cupola_id = null`): só `pages.user_id` entra; qualquer outro usuário recebe 404, como na fase 1.
- **Nota de cúpula** (`cupola_id` preenchido): o papel vem de `cupola_members`. Qualquer membro lê (`viewer` inclusive); `editor`/`owner` escrevem conteúdo, metadados, versões, anexos, capa e tags; só o `owner` move para a lixeira, restaura e apaga de vez. Não-membro e membro removido recebem **404**; membro sem papel para a escrita, **403**. O criador da página não tem privilégio extra: quem manda é o papel na cúpula.
- **Dono dos dados × ator**: `dataOwnerId` é sempre `pages.user_id`, e as linhas filhas (`page_contents`, `page_versions`, `note_db_fields`, `note_db_rows`, `attachments`, `taggings`, `links`) continuam gravadas e lidas com esse `user_id`, nunca com o do membro que editou. Arquivo enviado com `pageId` também nasce com `dataOwnerId`; o ator fica na atividade. É isso que mantém os índices e o isolamento da fase 1 intactos.
- **Listas e vínculos**: árvore, favoritos, recentes, caixa de entrada, lixeira e grafo filtram `cupola_id is null`, então a nota de cúpula não aparece na árvore pessoal de ninguém. `[[ ]]` de nota de cúpula resolve só outras notas da mesma cúpula, e o autocomplete usa `GET /pages/link-targets?cupolaId=`; não há vínculo entre nota pessoal e nota de cúpula nesta fase. Mover a nota é recusado (ela é plana, `parent_id` nulo) e favorito/fixado/caixa de entrada são só pessoais.
- **Ligação com o projeto**: vincular é ato de `editor`/`owner`, escolhe uma página pessoal **sem subpáginas** que ainda não seja nota de outro projeto, grava `cupola_id`, solta `parent_id` e sobe a revisão; `projects_page_uq` garante um projeto por nota. Desvincular ou apagar o projeto devolve a página ao estado pessoal sem apagar conteúdo, versões, anexos ou links; o desfazer do projeto religa, e se a nota já foi ligada a outro projeto nesse meio-tempo o desfazer responde 409.
- **Lixeira e purga**: `trash`/`restore`/`purge` de nota de cúpula exigem `owner`; o projeto mostra "nota na lixeira". `purge` desliga `projects.page_id` na mesma transação, inclusive nos projetos excluídos logicamente, e apaga conteúdo, versões, anexos, tags, links e arquivos órfãos; esvaziar a lixeira pessoal não toca em nota de cúpula.
- **O que a auditoria fechou**: blocos de banco de dados da nota, `/links` genérico, o atalho do próprio dono em `files`, o índice de busca e a pendência de `[[ ]]`/backlinks passaram todos pelo resolvedor com o papel da cúpula (SEG-6-01 a 04 e 07), e o teste com usuário sintético cobre `viewer`, removido e editor que não é dono dos dados.

### Sino de prazo e marco

O horizonte de lembretes ganhou os itens `project` (prazo final) e `project_milestone` (marco), às **09:00 locais um dia antes**, por projeto vivo e status fora de `done`/`cancelled`; `REMINDER_SOURCES` ganha `project`. `projects.remind_enabled` desliga o sino do prazo **e** dos marcos. Mudar prazo ou marco, fechar o projeto, desligar os avisos, apagar o projeto ou o marco limpa as pendências de **todos** os membros (`clearPendingForItemEverywhere`), inclusive as vencidas, porque item apagado ou fechado não dispara; remover membro limpa as pendências dele nos projetos e marcos da cúpula (`clearPendingForUserItem`). O horizonte continua sem ler item apagado — só não sobra pendência para reconciliar (SEG-6-06).

### Desfazer com revalidação do destino

Todo retrato novo entra por `assertUndoDestination` (`entities.ts`), chamado pelo caminho comum de `activity.ts` **antes** de qualquer restauração. Ele revalida o papel atual do ator e o destino do retrato, e qualquer divergência responde o **409** do desfazer sem restaurar nada:

- cada retrato resolve a cúpula de destino e exige o papel da operação original (`owner` em projeto, status, cúpula e remoção de membro; `editor` em marco e nota; `viewer` na área própria);
- cúpula apagada e status/projeto que sumiu são conflito — não se devolve projeto nem nota para uma cúpula morta;
- `project_delete` só reata a tarefa que continua em "Avulsas" (ou no mesmo projeto) e com o vínculo do retrato; tarefa movida para um projeto de **outra** cúpula responde 409 e não é arrancada de lá;
- o marco só recebe de volta a tarefa que está em "Sem marco" (ou já no marco) do mesmo projeto, e a nota religada a outra cúpula já era conflito desde a fase 6.

Os três casos que a auditoria reproduziu (membro removido desfazendo marco, tarefa de outra cúpula, cúpula apagada) viraram teste em `projects.test.ts`.

### Limites e custo

| Limite                         | Valor                                 | Resposta |
| ------------------------------ | ------------------------------------- | -------- |
| Cúpulas (incluindo a pessoal)  | 20                                    | `409`    |
| Membros por cúpula             | 20                                    | `409`    |
| Status por cúpula              | 50                                    | `409`    |
| Projetos / projetos por cúpula | 200 / 100                             | `409`    |
| Marcos por projeto             | 50                                    | `409`    |
| Tarefas de primeiro nível      | 1 000 por projeto (50 000 no cofre)   | `409`    |
| Área da vida                   | uma por membro e projeto              | —        |
| Nota                           | uma por projeto e um projeto por nota | `409`    |
| Agenda do projeto              | 62 dias                               | `400`    |
| Lista de tarefas por página    | 100 (cursor)                          | `400`    |

Estourar teto responde `409`, como nas fases 4 e 5; janela fora da faixa responde `400` de validação. O quadro e a lista leem agregados por `GROUP BY` no índice de projeto, sem carregar tarefas; `overview` faz poucas consultas por cúpula, não por projeto; a visão Tarefas pagina por cursor estável e corta no teto; a agenda do projeto corta em 1 000 itens e 62 dias. `GET /projects/tasks` é a única lista grande que pagina; quadro, lista, arquivo, status e membros são curtos por teto (200/200/50/20) e vêm inteiros.

### Migração 0013

`packages/db/drizzle/0013_projects.sql` cria `cupolas`, `cupola_members`, `project_statuses`, `projects`, `project_milestones` e `project_member_areas` com os `CHECK` das listas fechadas e os índices parciais do contrato — `cupolas_personal_uq`, `cupola_members_owner_uq`, `project_statuses_name_uq (… COLLATE NOCASE)`, `projects_page_uq`, `project_member_areas_uq`, entre outros. Depois:

1. **Backfill da cúpula pessoal**: para cada usuário vivo, uma cúpula "Pessoal", a linha `owner` e os seis status padrão, com ids UUIDv7 gerados no SQL e `not exists`, então rodar a migração de novo não duplica.
2. **Reconstrução de `tasks`**: a tabela nova ganha as FKs de `project_id`/`milestone_id`; `task_completions` é guardada em tabela temporária, a cópia roda com `PRAGMA defer_foreign_keys = ON` (a auto-FK de `parent_id` permite subtarefa antes do pai) e as conclusões voltam intactas. Nenhuma tarefa, subtarefa, conclusão ou `revision` muda.
3. **`events` e `pages`**: `ALTER TABLE` de `task_id`/`task_occurrence_at` e de `pages.cupola_id` (FK nula é aceita, sem reconstrução), com `events_task_idx` e `pages_cupola_idx`.
4. **Reconstrução de `goals`**: o `CHECK` de `source` da `0011` fecha em `('manual','habit','finance')`, então a tabela é refeita no mesmo vaivém da `0011`, agora levando também `goal_checkins`, `goal_milestones` e **`goal_finance_accounts`** em tabelas temporárias, com ids, revisões e FKs intactos; as metas antigas ficam com `project_id` nulo.

`migrate.test.ts` aplica `0013` sobre um banco `0012` com dados de todas as áreas (tarefa com subtarefa, recorrente e conclusões; evento local e do Google; rotinas; notas com documento, versões, anexos, capa, tags e `[[ ]]`; metas `manual`, `habit` e `finance` com check-ins, marcos e contas; finanças) e confere contagens, ids, revisões, FKs, `pages.cupola_id` nulo nas páginas antigas e `tasks.project_id` nulo. `export.test.ts` confere que as tabelas novas e os filhos das páginas saem no `data.json` e voltam na importação, e que `ensurePersonal` repetido não duplica cúpula nem status.

### API e fiação do servidor

`apps/server/src/routes/projects.ts` e `cupolas.ts`, registrados em `app.ts`; os acréscimos ficam em `tasks.ts`, `events.ts`, `agenda.ts`, `goals.ts`, `pages.ts`, `page-versions.ts`, `page-links.ts`, `page-export.ts`, `files.ts`, `note-databases.ts` e nas rotas genéricas de `links`/tags. Nenhuma rota fala com banco: todas chamam o serviço, que confere a cúpula, `baseRevision` (409 com `details.currentRevision`) e responde 404 para id de quem não é membro.

| Área          | Rotas                                                                                                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cúpulas       | `GET/POST /cupolas`, `GET/PATCH/DELETE /cupolas/:id`, `GET /cupolas/:id/members`, `PATCH/DELETE /cupolas/:id/members/:userId`                                         |
| Status        | `GET /projects/statuses?cupolaId=`, `POST /projects/statuses`, `PATCH/DELETE /projects/statuses/:id?moveTo=`, `PUT /projects/statuses/order`                          |
| Projetos      | `GET/POST /projects`, `GET/PATCH/DELETE /projects/:id`, `PUT /projects/:id/area`, `GET /projects/overview`                                                            |
| Tarefas       | `GET /projects/tasks?cupolaId=&projectId=&statusKind=&areaId=&due=&cursor=&limit=`, `GET /projects/:id/tasks`, `POST /tasks/:id/move` e `POST /tasks/:id/time-blocks` |
| Marcos/agenda | `POST /projects/:id/milestones`, `PATCH/DELETE /projects/:id/milestones/:milestoneId`, `GET /projects/:id/agenda?from=&to=`                                           |

As rotas estáticas (`/projects/statuses`, `/projects/statuses/order`, `/projects/overview` e `/projects/tasks`) entram antes de `/projects/:id`, como `/tasks/today` na fase 2. `cupolaId` ausente vale a **cúpula pessoal** em `/projects` e `/projects/statuses`; em `/projects/tasks` vale todas as cúpulas acessíveis; `/projects/overview` sempre varre todas, porque alimenta a Início. Sem `POST /cupolas/:id/members`: convite real não entra nesta fase; as rotas de papel existem para o dia em que houver membro e para a fase de multiusuário.

Os contratos são `packages/contracts/src/{projects,cupolas}.ts`, com listas fechadas (`PROJECT_STATUS_KINDS`, `PROJECT_PRIORITIES`, `PROJECT_VIEWS`, `PROJECT_DUE_FILTERS`, `CUPOLA_ROLES`, `PROJECT_PALETTES`) e tetos em `LIMITS`; os acréscimos vão em `tasks.ts` (`projectId`, `milestoneId`), `events.ts` (`taskId`/`taskOccurrenceAt` só na saída), `goals.ts` (`projectId` e as flags), `agenda.ts` (fonte, `kind` e `meta` de projeto), `reminders.ts` (`project`), `settings.ts` (`projects` em `hiddenSources`), `notes.ts` (`cupolaId` e `myRole`; `notePrivate` sai) e `common.ts`. Nenhum campo calculado (progresso, contadores, `isOverdue`, `closedAt`, papel, `revision` de saída) é aceito na entrada: os schemas são `strictObject`, e o teste de rota manda os calculados esperar `400`. No front, `apps/web/src/api/{projects,cupolas}.ts` e os hooks usam `['projects']`, `['projects', cupolaId, view, filtros]`, `['projects', id]`, `['projects', id, 'tasks']`, `['projects', id, 'agenda', from, to]`, `['projects', 'overview']`, `['project-statuses', cupolaId]`, `['cupolas']` e `['cupolas', id, 'members']`, e escrita de tarefa invalida `['projects']`, `['agenda']`, `['goals']` e `['search']`.

**A tela nunca recalcula.** Progresso, contadores de tarefas, atraso, tipo do status, próximo prazo, cartão da Início e cada ocorrência da agenda chegam prontos do servidor; a tela formata, escolhe ícone e desenha a barra. A regra vale para o card do quadro, para o detalhe e para a Agenda do projeto, que consome `AgendaOccurrence` como o calendário.

### Integração (I1–I11)

| Id  | Como está no código                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I1  | Tarefas do projeto no quadro, na lista e no progresso, com cancelada fora e recorrente à parte; subtarefa recusada no contrato e no serviço.                                                                       |
| I2  | Fonte `projects` no feed (prazo e marco), tarefa com cor e nome do projeto, fonte liga/desliga em `hiddenSources` e nasce ligada.                                                                                  |
| I3  | Arrastar tarefa cria bloco local ligado (`task-blocks.ts`), com o ciclo concluir/apagar da 2.7 e zero requisição ao Google.                                                                                        |
| I4  | Fonte `project` no registro de metas (ADR 0012), com conclusões, série, congelamento no cancelamento, aviso de projeto removido e `readMany` em lote.                                                              |
| I5  | Sino 1 dia antes do prazo e de cada marco, 09:00 locais, desligável por projeto; concluído/cancelado não avisa e a exclusão limpa os pendentes de todos os membros.                                                |
| I6  | `GET /projects/overview` alimenta o cartão "Projetos" da Início com até 3 projetos ativos e os próximos prazos/marcos de 30 dias; escondido quando não há nada.                                                    |
| I7  | `project_member_areas` guarda a área de cada membro; card, detalhe e filtro mostram só a de quem pediu, `PUT /projects/:id/area` grava só a linha do requester e apagar a área limpa só a dele.                    |
| I8  | Busca acha projeto por nome/descrição e a paleta abre `/projetos/:id`; tarefa abre `/projetos/tarefas?tarefa=`.                                                                                                    |
| I9  | Atividade e desfazer em toda escrita (cúpula, membro, status, projeto, marco, tarefa, bloco, nota e área), com tipos próprios e `assertUndoDestination` revalidando papel e destino.                               |
| I10 | Exportação/backup levam as seis tabelas novas, `pages.cupola_id` e os filhos das páginas; a importação restaura, reindexa e confere dono e limites.                                                                |
| I11 | Nota de projeto: `viewer` lê página, conteúdo, versões, backlinks, anexos, capa e `export.md`; `editor`/`owner` escrevem; não-membro e removido recebem 404; o `dataOwnerId` das linhas filhas é o dono dos dados. |

**Nota na busca e internet.** O índice da nota fica no dono dos dados e o do projeto no criador; nesta fase, com um usuário real, todo projeto é dele e o Ctrl+K acha. Um membro sintético de cúpula compartilhada ainda não acha o projeto alheio — indexar por cúpula entra com o compartilhamento real (2.4), e é a mesma limitação das tarefas de outro membro.

### Desempenho (números finais)

Medição em `docs/medicoes/fase-6.md` (seção 7, depois das correções `b7057e6`), cofre temporário com 200 projetos e 50 000 tarefas em duas cúpulas de 100, rotas por `app.request` (pilha real) e 200 leituras por variante:

| Cenário                                          | Meta do contrato | Antes             | Final (rodada de referência) |
| ------------------------------------------------ | ---------------- | ----------------- | ---------------------------- |
| Quadro, 100 projetos e 25 000 tarefas por cúpula | p95 < 120 ms     | 63,24 / 55,98 ms  | **48,08 / 51,70 ms**         |
| Detalhe e tarefas, 1 000 tarefas                 | p95 < 100 ms     | 8,15 + 55,36 ms   | **8,20 + 41,76 ms**          |
| Agenda de 62 dias, fonte Projetos e blocos       | p95 < 80 ms      | 123,96 / 74,93 ms | **49,76 / 38,22 ms**         |
| `readMany` de 50 metas de projeto                | p95 < 50 ms      | 79,41 ms          | **24,22 ms**                 |
| Criar bloco de tempo                             | p95 < 50 ms      | 22,81 ms          | **14,24 ms**                 |

As duas rodadas finais repetiram o veredito; a rodada 1 ficou em 56,01/80,35 ms no quadro, 7,43 + 55,57 ms no detalhe, 73,55/45,84 ms na agenda, 41,80 ms nas metas e 20,55 ms no bloco. **Consultas por chamada**: quadro 11 no serviço e 12 na rota; detalhe 9/10; tarefas 5/6; agenda do projeto 9/10; feed `projects,events` 7/8 (o feed com as sete fontes passou de 19/20 para 21/22); metas 5/6 (eram 6/7); bloco 17/18.

**As causas corrigidas** (commit `b7057e6`, medição seção 4):

- **A agenda pagava a conversão de fuso item a item.** Cada marcador, tarefa de dia inteiro e marco resolvia o início e o fim do dia duas vezes, e `dayStartMs` chamava o `Intl` a cada vez. `agenda/day-bounds.ts` passou a resolver os limites de cada dia **uma vez por consulta** e memorizar por data; são 62 dias distintos em vez de ~2 000 conversões. O serviço da agenda do projeto caiu de 77,06 para 31,66 ms no p50.
- **A fonte de tarefas não usava o índice da ordem.** O filtro `due_at` na janela **ou** `due_date` na janela impedia o uso de `tasks_order_idx` e varria as 50 000 tarefas. O provedor passou a consultar por faixa de `due_key` (com 2 dias de margem entre a meia-noite UTC e a local), em duas famílias (com hora e dia inteiro) com `.limit(budget.limit + 1)`, mais uma consulta mínima pelo sentinela da data impossível; o SQL caiu de 34–49 ms para 5–8 ms.
- **A meta lia 13 100 tarefas para filtrar 590 conclusões.** A junção das conclusões já traz o projeto e já aplica a régua da 2.8; a leitura intermediária saiu e o dia local de cada conclusão é resolvido uma vez por linha, não uma vez por meta. Ficou 2× mais barata e com uma consulta a menos.
- **Quadro, detalhe e bloco já estavam dentro da meta** e não foram tocados; os números se mantiveram com a variação da máquina. O quadro continua dominado pelo agregado de tarefas, não pelos projetos.

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código (e o registro):

- **A visão de `/projetos` é um caminho, não só `?vista=`.** O contrato 7.1 escreve `/projetos?cupula=&vista=quadro|lista|tarefas|arquivo`; o código registra `/projetos`, `/projetos/lista`, `/projetos/arquivo`, `/projetos/cupulas`, `/projetos/tarefas` e `/projetos/:projectId`, e a entrada `/projetos?vista=…` redireciona com `replace` para o caminho equivalente, preservando a query. O link antigo de `/calendario/tarefas` idem.
- **Os filhos da nota só passaram inteiros pelo resolvedor depois da auditoria.** A 4.5 já prometia o papel em página, versão, anexo, capa, link e exportação; `note-databases`, o `/links` genérico, o atalho do dono em `files` e o índice de busca ficaram como estavam até `e8ec16f`, e a pendência de `[[ ]]`/backlinks até a mesma correção (SEG-6-01 a 04 e 07).
- **O desfazer ganhou uma barreira que o contrato não nomeia.** `assertUndoDestination` não existia na 4.5/6.7; ele nasceu do SEG-6-05 e vale para todo retrato novo (projeto, status, marco, área, cúpula e remoção de membro), respondendo 409 quando o papel ou o destino mudou.
- **O horizonte não lê item apagado; a escrita limpa as pendências.** A 4.7 diz que editar, fechar ou apagar "limpa os pendentes do item"; o código faz isso para todos os membros na mesma transação (`clearPendingForItemEverywhere`), em vez de ensinar o horizonte a reconciliar item apagado (SEG-6-06).
- **Os tetos respondem `409`**, como nas fases 4 e 5, inclusive os de projeto, status, membro, marco e tarefa; a lista de tarefas por cursor responde `400` quando o cursor é inválido.

### Limitações conhecidas da fase 6

- **A visão Tarefas está fora das metas do 9.5**: 71–97 ms no p95 para a primeira página e 87–105 ms para a segunda, porque a ordenação `(Avulsas, projeto, posição, id)` não tem índice que a sirva inteira. Um índice `(user_id, project_id, position, id)` parcial resolveria; ficou registrado para a próxima rodada.
- **O cartão da Início (`GET /projects/overview`) custa 226–232 ms no p50** com 200 projetos e 1 000 marcos, porque compõe os agregados de cada cúpula. O contrato só o cita como integração (I6), não como meta de tempo; a correção seria a mesma do quadro, com um teto menor de projetos no cartão.
- **O feed com as sete fontes orbita o teto de 80 ms** (63,68 ms na rodada 2 e 82,08 ms na rodada 1). O cenário da meta é a fonte Projetos com os blocos (38–46 ms); as próximas economias seriam ler `userTimeZone` uma vez por fonte e a expansão de recorrência dos eventos, nenhuma feita.
- **O quadro com 200 projetos são duas chamadas**, porque `projectsPerCupola` é 100: uma chamada nunca cruza a cúpula, e o volume inteiro só aparece em duas chamadas em sequência (~115 ms cada).
- **Multiusuário é de domínio, não de produto.** Não há conta, convite, chave por usuário, servidor nem sincronização; o isolamento é provado com usuário sintético no mesmo banco. Enquanto isso, o Ctrl+K de um membro não acha o projeto ou a nota de outro, e "Hoje" e o calendário continuam pessoais — decisões da 2.4.
- **O QA no Chrome não cobriu** apagar o bloco e a tarefa ficar, recorrente/subtarefa/cancelada no progresso, lixeira/restauração/purga da nota, renomear/apagar cúpula, editar/remover membro pela tela, `[[ ]]` a partir de nota pessoal, a cadência real do horizonte por 24 h e o "zero requisição" ao Google (só o teste de integração prova). Os quatro achados do QA (QA-6-01 a 04) foram corrigidos em `c623249` e conferidos numa instância nova da `verify-cupula`.
- **Leitor de tela real, larguras intermediárias (768–1024 px), Firefox/Edge/Safari** não foram medidos; o QA cobriu 1280 e 360 px no Chrome, claro e escuro, com árvore ARIA.
- **O relatório de revisão de código da fase 6 não está na árvore** (`docs/revisao/fase-6.md` não existe); os achados registrados são `R1` (`05fc8c6`) e `CR2` (`71d1d4f`).

## Pessoas (fase 7)

Contrato em `docs/contratos/fase-7.md` (as 14 decisões do dono de 21/11/2026 estão na seção 11 e os ajustes da construção na 11.1); segurança em `docs/seguranca/fase-7.md`; revisão em `docs/revisao/fase-7.md`; QA em `docs/qa/fase-7.md`; números em `docs/medicoes/fase-7.md`; a decisão do dono é a 18 do `PROGRESSO.md`. As decisões estruturais estão em `docs/adr/0015-pessoas-e-mencoes.md`. **Zero dependência nova**: o leitor e o escritor de vCard são próprios (no molde do CSV/OFX da fase 5), o recorte da foto usa `canvas`/`toBlob` do navegador, a criptografia é a de `@cupula/crypto`, os indicadores são os gráficos da fase 4 e nenhuma rota ou tela fala com o banco (`package.json` e `package-lock.json` sem mudança em toda a fase). A CSP continua exatamente a da fase 6.

**Pessoas é sempre pessoal (2.13 e ADR 0014).** A resposta a "esta área pode morar numa cúpula compartilhada?" é **não**: nome, telefone, e-mail, aniversário e foto são dados de alguém que não usa o app e não consentiu, e cada membro tem a própria relação com a pessoa. As 11 tabelas têm `user_id`, toda leitura e escrita passa por `scoped(user_id)`, não existe `cupola_id`, papel, membro nem rota de cúpula para pessoa, e id de outro dono responde **404** (nunca 403). A fase 13.5 reavalia uma "agenda de contatos da cúpula" sem reabrir este modelo.

### Modelo das 11 tabelas

A migração `0014_people.sql` cria as tabelas com `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`), os `CHECK` das listas fechadas e os índices parciais `deleted_at is null`, como nas fases anteriores. **Não há reconstrução de tabela**: nenhuma tabela existente ganha coluna.

- **`people`** guarda `name` (1–120) e `name_key` normalizado, `nickname`, `photo_file_id` (FK de `files`), `company`, `role`, `met_where` ("como nos conhecemos", texto puro até 280), `page_id` (nota ligada, FK de `pages`), `life_area_id`, `birth_month`/`birth_day`/`birth_year`, `remind_days_before` (0–30, padrão 3), `contact_every_days` (nulo = cadência desligada), `cadence_started_day`, `contact_snoozed_until`, `import_batch_id` e `revision`. A pessoa **não** guarda senha, endereço, documento, dado bancário nem campo livre, **não tem `last_contact_at`** (o último contato é calculado na leitura, como hábito e meta não guardam progresso) e não tem "arquivada" nem purga própria: o ciclo é vivo → excluída logicamente, com desfazer. Índices: nome por dono, único parcial de `page_id`, único parcial de `photo_file_id`, área, aniversário, cadência e lote.
- **`circles`** é a lista pessoal e ordenável: `name` 1–40 (único por dono sem diferenciar maiúsculas), `name_key`, `palette` (uma das oito do app), `position` e `revision`. **`person_circles`** liga pessoa e círculo, com único parcial `(person_id, circle_id)`; apagar o círculo remove só esses vínculos.
- **`person_interactions`** guarda o que o dono registrou: `kind` fechado (`call`, `message`, `meeting`, `email`, `other`), `occurred_on` (dia real, hoje ou passado no fuso do usuário), nota até 280 e `revision`. O encontro derivado de evento local passado **não** vira linha.
- **`person_dates`** guarda as datas personalizadas: rótulo 1–60, mês/dia reais, ano opcional (obrigatório quando `yearly = 0`) e `yearly` 0/1. O aniversário mora em `people`, não aqui.
- **`person_emails`**, **`person_phones`** e **`person_links`** são os contatos vários: rótulo e valor, com a chave normalizada ao lado (`address_key`, `number_key` só com 8–20 dígitos); não há unicidade global, porque duas pessoas podem compartilhar e-mail ou telefone (casal, família).
- **`event_people`** e **`task_people`** ligam um item a várias pessoas (até 50 por evento e 20 por tarefa), com único parcial por par e índice por pessoa. Não há tabela nova em `events`/`tasks`.
- **`person_import_batches`** registra o lote de vCard: nome de arquivo sanitizado e os contadores de contatos, importados, duplicados e pulados.

**Reuso sem esquema novo.** A menção usa `links` (`source_type = 'page'`, `target_type = 'person'`, `relation = 'mentions'`, `meta = { name }`), e o único `links_source_target_relation_uq` já impede menção repetida. A foto usa `files` mais `people.photo_file_id`, e `file-refs.ts` passou a contar a foto como referência viva. O sino usa `reminders.entity_type` (sem `CHECK` no banco) com `person_birthday`, `person_date` e `person_cadence`, e o único de ocorrência garante um aviso por vencimento. `pages`, `links`, `reminders`, `files`, `tasks` e `events` não ganharam coluna.

**Semente dos círculos.** Família (magenta), Amigos (teal), Trabalho (blue) e Conhecidos (amber) nascem para o usuário existente na `0014` e no `setup` para usuário novo, com ids gerados no SQL e `not exists`, então reabrir o cofre não recria círculo apagado. A semente **não** roda na abertura; a importação de uma exportação anterior à fase 7 (sem `circles`) semeia uma vez.

### Serviços, provedor de agenda, sino e menção

As regras puras vivem em `packages/domain/src/people/` e recebem fuso, `today`, `now` e limites por parâmetro, como `habits/` e `goals/`: `dates.ts` (próximo aniversário, 29/02, idade, ocorrências na janela), `cadence.ts` (âncora, prazo, adiamento, `isDue`), `contact.ts` (último contato, encontros derivados e junção sem duplicar), `duplicates.ts` (precedência e-mail > telefone > nome, inclusive dentro do arquivo), `overview.ts` (cartão da Início) e `vcard/{parse,write}.ts`.

- **`PeopleService`** (`services/people.ts`) faz o CRUD com revisão otimista, listas (e-mails, telefones, redes, datas, círculos, tags), nota ligada, área, cadência, "falei com ela", adiar, interações, datas, foto, impacto, visão geral, "a contatar", aniversários do mês, alvos da menção, notas que mencionam, tarefas e eventos ligados. `list` filtra e ordena sobre a linha da pessoa e só carrega círculos, tags e último contato **da página**; id de outra pessoa é 404 em toda rota.
- **`CirclesService`** (`services/circles.ts`) faz o CRUD, a ordem numa escrita só, a remoção que não apaga pessoa (devolvendo quantas saíram) e a semente idempotente usada pelo `setup` e pela importação.
- **`PersonImportService`** (`services/person-import.ts`) faz `preview`, `commit` e `undoBatch`; a prévia guarda os bytes em memória, presa ao `userId` **e** ao `sessionId`, com TTL de 15 min, 3 por sessão e 6 no processo, e o arquivo nunca é gravado.
- **`person-mentions.ts`** reconcilia os nós `personMention` do documento em `links` na mesma transação do conteúdo e da restauração de versão (`reconcilePersonMentions`), resolve os ids para nome/foto/`deleted` (`resolveMentionTargets`) e lista as notas que mencionam a pessoa (`listPersonNotes`, com cursor).
- **`last-contact.ts`** é a consulta única de último contato (interações + encontros derivados num `UNION ALL`), compartilhada pelo serviço e pelo horizonte de lembretes.

**Menção como vínculo, não como backlink.** O editor ganhou o nó inline `personMention` (irmão do `wikilink`) com `personId` UUID e `name` de uma linha; o `@` no começo de palavra abre a lista por nome ou apelido, e "Criar pessoa 'X'" cria pelo próprio menu. O servidor não confia no documento: valida o nó, aceita só pessoa viva do mesmo dono e, se a pessoa não existe mais, deixa o nó como **texto simples** (o documento não é reescrito e a nota continua salvando). A menção só nasce em **nota pessoal**: nota de cúpula com menção responde 400 e o gatilho não aparece. `page-links.ts` não mudou — o vínculo `person` nunca vira backlink de página nem entra no grafo —, e a rota genérica `POST /links` recusa `relation: 'mentions'` quando uma das pontas é pessoa (400); a menção de pessoa nasce só pelo `saveContent`.

**Tarefas e eventos.** `personIds` entra na criação e na edição de tarefa e evento, substitui o conjunto na mesma transação e valida pessoa viva do dono (404); o detalhe devolve `people`. Concluir a tarefa **não** é interação. Participantes nunca viram convidados: o envio ao Google monta o corpo sem `attendees` e ignora `personIds`, e importar do Google não cria pessoa nem vínculo. Numa tarefa de projeto em cúpula, as pessoas ligadas só aparecem para o **dono da tarefa**: para os outros membros, `people` vem **ausente** da resposta, não vazio.

**Provedor de agenda `people`.** Aniversários e datas anuais (e a data única no dia dela) entram como item de **dia inteiro** dentro da janela de 62 dias, `kind = 'person'`, `palette = 'magenta'`, `icon = 'users-round'` e `meta = { personId, personName, personItem: 'birthday' | 'date', age?, dateId?, label? }`; o título leva o nome (e " · N anos" quando há ano) para a grade mostrar a idade sem abrir nada. O provedor resolve a janela por faixa de mês/dia nos índices de aniversário e de data, respeita o orçamento do feed e entra depois de `projects`. A fonte "Pessoas" nasce **ligada** (não está em `hiddenSources`) e clicar no item abre `/pessoas/<id>` (data rola até a aba Datas).

**Sino.** O horizonte de lembretes ganhou `person_birthday`, `person_date` e `person_cadence`: aniversário e data avisam `remind_days_before` dias antes (0–30, padrão 3), às 09:00 locais, e a cadência avisa **uma vez** no dia do prazo. Duas pessoas/datas no mesmo dia geram dois avisos. Editar a pessoa, a data, o N ou a cadência, apagar a data/pessoa e desligar a cadência limpam o pendente, e o horizonte recria o que ainda vale — o mesmo único de ocorrência impede o aviso repetido.

### vCard, foto, busca e privacidade

**vCard.** Leitor e escritor próprios, sem dependência nova. Importa **3.0 e 4.0**; 2.1 ou versão ausente recusa o arquivo inteiro (400). A gramática é fechada: desdobramento de linha, propriedade com grupo e parâmetros entre aspas, `TYPE`/`PREF`/`ENCODING`/`CHARSET`/`VALUE` aceitos, escape `\\`, `\,`, `\;`, `\n`, `QUOTED-PRINTABLE` decodificado com `CHARSET`, `PHOTO` só `BASE64` ou `data:image/(png|jpeg|webp)`. Lê `FN` (ou `N`), `NICKNAME`, `BDAY`, `ANNIVERSARY`, `EMAIL`, `TEL`, `ORG`, `TITLE`, `URL` e `PHOTO`; o resto é ignorado — inclusive `NOTE`, que só a **exportação** escreve (com `met_where`). Os limites são aplicados antes de decodificar tudo: 10 MiB, 2 000 cartões, 200 propriedades por cartão e linha desdobrada de 10 000.

- **Prévia**: multipart, leitura em memória, uma linha por cartão, duplicado calculado por e-mail, telefone ou nome (inclusive contra cartão anterior do mesmo arquivo) e marcado como "pular" por padrão, com "criar mesmo assim"; a foto vem com `none`, `kept` ou `ignored` e o motivo (`not_image`, `not_square`, `too_large`). Não há mesclar campo a campo.
- **Confirmação**: recalcula o duplicado na hora, grava lote + pessoas + filhos + foto numa transação e sincroniza a busca. **Desfazer o lote** apaga logicamente o lote e o que ele criou — pessoas, filhos, foto, interações, círculos, tags, vínculos de tarefa/evento e links de menção —, e grava `person_import_undo`.
- **Exportação** (`GET /people/export.vcf`): vCard 3.0 em UTF-8, CRLF, dobra em 75 octetos sem partir caractere, escape de `\`, `;`, `,` e quebra de linha; sai como anexo com nome sanitizado e CSP `sandbox`. Filtros por círculo, tag e área, `photos=0|1`, teto de 1 000 pessoas e 50 MiB de fotos.

**Foto.** É um arquivo comum do cofre: PNG, JPG ou WEBP até 5 MiB, tipo decidido pelos **magic bytes** (nunca pela extensão), raster quadrado de 64 a 512 px e no máximo 40 megapixels; SVG, GIF, AVIF, HTML e poliglota são recusados. O recorte e a redução a 512 × 512 acontecem no **navegador** (`canvas`/`toBlob`), o que remove EXIF/GPS de brinde; o servidor só valida o que recebe, cifra com AES-256-GCM e AAD do id e serve por `GET /files/:id` com `nosniff`, CSP `sandbox` e inline só para raster seguro. Sem foto, a tela mostra as iniciais em `<span aria-hidden="true">` com o nome ao lado. Trocar ou apagar é exclusão lógica com desfazer. A foto do vCard passa pelo mesmo filtro e é ignorada com motivo quando não é raster quadrado até 512 px; acima de 5 MiB o cartão entra **sem** foto, com `photoReason: 'too_large'` (não é erro de linha).

**Busca.** A pessoa é entidade do índice FTS que já existe, indexada por dono: título = nome; corpo = apelido, empresa, cargo, e-mails (texto e chave), telefones (texto e **blob só com os dígitos**) e rótulos das redes. É o blob que faz o Ctrl+K achar "98765" ou "11987654321" com o tokenizador do FTS. Criar, editar, importar e apagar ressincronizam o documento, o `reindex` inclui a pessoa e a `stillVisible` confere pessoa viva do mesmo dono. O autocomplete da menção usa a mesma busca, com até 8 alvos.

**Privacidade.** O desenho é o de minimização e confinamento: o que entra é o que o dono digitou e precisa, com teto em cada campo; tudo fica no cofre cifrado (foto em AES-256-GCM); não há compartilhamento, cúpula, nuvem nem telemetria; nada de Pessoas vai ao Google (nem em evento espelhado) nem a provedor de IA nesta fase; e nenhum nome, apelido, e-mail, telefone, data, nota ou caminho de foto vai para o log — o erro de importação cita linha e código fechado, nunca o valor. Apagar a pessoa é exclusão lógica com desfazer: os dados saem de toda leitura, mas continuam no banco cifrado e nas exportações/backups já feitos até a rotação, o mesmo risco aceito das fases 1–6.

### Limites e custo

| Limite                                       | Valor                      | Resposta      |
| -------------------------------------------- | -------------------------- | ------------- |
| Pessoas no cofre                             | 5 000                      | `409`         |
| Círculos / círculos por pessoa               | 30 / 20                    | `409` / `400` |
| E-mails, telefones, redes e datas por pessoa | 10 / 10 / 20 / 50          | `400`         |
| Interações por pessoa                        | 1 000                      | `400`         |
| Pessoas por tarefa / por evento              | 20 / 50                    | `400`         |
| Tags por pessoa                              | 100                        | `400`         |
| Menções resolvidas por nota                  | 500                        | teto          |
| Cartões por importação / propriedades        | 2 000 / 200                | `409` / linha |
| Pessoas e fotos por exportação               | 1 000 / 50 MiB             | `409`         |
| Arquivo `.vcf` / foto                        | 10 MiB / 5 MiB             | `413`         |
| Lado da foto / megapixels                    | 512 px (mínimo 64) / 40 MP | `400`         |
| Janela de eventos da pessoa e do feed        | 62 dias                    | `400`         |

Os tetos de **lista e de campo** são do zod (`400 validation_error`); os tetos de **serviço** — 5 000 pessoas, 30 círculos, 1 000 na exportação — respondem `409`, e tamanho de arquivo/foto responde `413`. A lista não carrega filhos: resumo e último contato são agregados restritos à página, e "A contatar" lê só quem tem cadência. As medições estão em `docs/medicoes/fase-7.md`.

### Migração 0014

`packages/db/drizzle/0014_people.sql` cria as 11 tabelas e os índices, e semeia os quatro círculos do usuário existente com ids UUIDv7 gerados no SQL e `not exists`. O snapshot/journal do Drizzle acompanha. `migrate.test.ts` aplica a `0014` sobre um banco `0013` com dados de todas as áreas (notas com documento, versões, anexos e `[[ ]]`; tarefas com projeto, marco e subtarefa; eventos locais e do Google; hábitos, metas, finanças e cúpulas) e confere contagens, ids, revisões e FKs antes/depois, os quatro círculos uma vez por usuário e que uma segunda execução de `setup`/importação não duplica. `export.test.ts` confere que as 11 tabelas e os filhos saem no `data.json` e voltam com foto, vínculos e `links` de menção, com a busca reindexada.

### API e fiação do servidor

`apps/server/src/routes/{people,circles,people-import}.ts`, registrados em `app.ts`; os acréscimos ficam em `tasks.ts`, `events.ts`, `pages.ts` e nas rotas genéricas de `taggings`/`links`. Nenhuma rota fala com banco: todas chamam o serviço, que confere `baseRevision` (409 com `details.currentRevision`) e responde 404 para id de outro dono.

| Área       | Rotas                                                                                                                                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pessoas    | `GET/POST /people`, `GET/PATCH/DELETE /people/:id`, `GET /people/overview`, `GET /people/to-contact`, `GET /people/birthdays?month=`, `GET /people/mention-targets?q=&limit=`, `GET /people/:id/{impact,tasks,events,notes}` |
| Círculos   | `GET/POST /circles`, `PATCH/DELETE /circles/:id`, `PUT /circles/order`                                                                                                                                                       |
| Interações | `GET/POST /people/:id/interactions`, `PATCH/DELETE /people/:id/interactions/:interactionId`, `POST /people/:id/{contact,snooze}`, `PUT /people/:id/cadence`                                                                  |
| Datas      | `GET/POST /people/:id/dates`, `PATCH/DELETE /people/:id/dates/:dateId`                                                                                                                                                       |
| Foto, nota | `PUT/DELETE /people/:id/photo`, `PUT /people/:id/note`, `GET /pages/:id/mentions`, `PUT /taggings`                                                                                                                           |
| vCard      | `POST /people/imports/preview` (multipart), `POST /people/imports`, `DELETE /people/imports/:id`, `GET /people/export.vcf`                                                                                                   |

As rotas estáticas (`/people/overview`, `/people/to-contact`, `/people/birthdays`, `/people/mention-targets`, `/people/imports/*` e `/people/export.vcf`) entram antes de `/people/:id`, e `PUT /circles/order` antes de `/circles/:id`. O multipart existe na prévia de vCard e no upload da foto, com teto próprio e a exceção estreita de `contentTypeGuard`, como a prévia de extrato da fase 5.

Os contratos são `packages/contracts/src/{people,circles,people-import}.ts`, com listas fechadas (`PERSON_INTERACTION_KINDS`, `PERSON_DUPLICATE_STATES`, `PERSON_PHOTO_STATES`, `PERSON_DUP_REASONS`, `CIRCLE_PALETTES`) e os tetos em `LIMITS`; os acréscimos vão em `notes-doc.ts` (`personMention`), `tasks.ts`/`events.ts` (`personIds` e `people` na saída), `agenda.ts` (fonte, `kind`, ícone e `meta`), `reminders.ts` (três fontes), `notes.ts` (`PageAttached.person`), `common.ts` e `index.ts`. Nenhum campo calculado (`lastContactDay`, `nextDueDay`, `isDue`, `age`, `personCount`, `photoFileId` na escrita) é aceito na entrada: os schemas são `strictObject`, e o teste de rota manda os calculados esperar `400`. No front, `apps/web/src/api/{people,circles,people-hooks,circles-hooks}.ts` usam `['people']`, `['people', 'list', filtros]`, `['people', id]` e as chaves de interações, datas, tarefas, eventos, notas, overview, a contatar, aniversários e alvos da menção, mais `['circles']` e `['pages', id, 'mentions']`.

**A tela nunca recalcula.** Último contato, próximo prazo, atraso, idade, dias até o aniversário, contadores e o cartão da Início chegam prontos; a tela formata, escolhe ícone e avatar e desenha.

### Integração (I1–I12)

| Id  | Como está no código                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I1  | Provedor `agenda/providers/people.ts`: aniversário e data anual de dia inteiro, `magenta`, `users-round`, idade no título, fonte ligada por padrão e clique no detalhe.              |
| I2  | Sino `person_birthday`/`person_date`/`person_cadence` às 09:00 locais, com `remind_days_before` e um aviso por ocorrência; editar/apagar limpa o pendente.                           |
| I3  | Menção `@pessoa` no editor, `links` de menção reconciliados no salvar e no restaurar, aba "Notas e menções", `attached.person` e texto simples quando a pessoa some.                 |
| I4  | `personIds` em tarefa, detalhe da pessoa com as tarefas e conclusão que não mexe em contato nem cadência.                                                                            |
| I5  | Evento local passado e não recorrente vira encontro derivado na leitura; evento do Google, cancelado, futuro ou recorrente não conta; último contato soma as duas fontes.            |
| I6  | Nada de Pessoas ao Google: o corpo enviado não tem `attendees` nem campo de pessoa, e o teste de integração contra o servidor falso confirma zero requisição com dado de pessoa.     |
| I7  | Busca por nome, apelido, empresa, e-mail e dígitos do telefone; Ctrl+K e a paleta abrem `/pessoas/<id>`, com o comando "Nova pessoa".                                                |
| I8  | `GET /people/overview` alimenta o cartão da Início com até 3 aniversários de 30 dias e até 3 atrasadas, escondido quando as duas listas estão vazias.                                |
| I9  | Área da vida e tags do dono; apagar a área limpa só a ligação daquela pessoa, com desfazer; tags usam `taggings` com `entityType: 'person'`.                                         |
| I10 | Atividade e desfazer em toda escrita (pessoa, círculo, interação, data, foto, lote e menção), com retrato agregado na edição da pessoa e `assertUndoDestination` antes de restaurar. |
| I11 | Exportação e backup levam as 11 tabelas, os filhos, a foto e os `links` de menção; a importação valida as 11 tabelas, confere dono e reindexa.                                       |
| I12 | Nenhuma rota, papel ou tela de cúpula para pessoa; nota ligada e menção são pessoais, e a matriz 404 cobre todo id de outro dono.                                                    |

### Desempenho (números finais)

Medição em `docs/medicoes/fase-7.md` (seções 5, 5.6 e 11), cofre temporário com 5 000 pessoas e 50 000 interações, rotas por `app.request` (pilha real) e 100 leituras por variante:

| Cenário                                      | Meta do contrato | Antes        | Final (rodadas de referência) |
| -------------------------------------------- | ---------------- | ------------ | ----------------------------- |
| Lista com busca (`GET /people`)              | p95 < 100 ms     | 380 a 503 ms | **32 a 62 ms**                |
| Detalhe com 1 000 interações                 | p95 < 100 ms     | 15,92 ms     | **8,00 a 9,15 ms**            |
| "A contatar" (746 vencidas)                  | p95 < 80 ms      | 103,24 ms    | **46,79 a 67,50 ms**          |
| Aniversários do mês (380 itens)              | p95 < 80 ms      | 50,22 ms     | **4,49 a 5,93 ms**            |
| Importação de 1 000 contatos (prévia+commit) | < 3 s            | 2 169 ms     | **1 453 a 2 387 ms**          |
| Cartão da Início (`overview`)                | p95 < 100 ms     | 187,70 ms    | **28,93 a 40,11 ms**          |
| Extra: lista ordenada por último contato     | sem meta         | 335,01 ms    | **71,66 a 84,28 ms**          |

As três correções que fecharam as metas foram: fatiar a lista em filtro → ordenação → página → filhos da página; trocar o `IN` de 5 000 ids pela consulta ampla de último contato (e manter o `IN` estreito até 1 000); e levar a busca para o SQL onde já havia chave normalizada (`name_key`, `address_key`, `number_key`). O cartão da Início foi corrigido na revisão de código, com a janela de aniversários no SQL e o último contato só de quem tem cadência. O feed só com a fonte Pessoas fica em 7 a 11 ms.

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código (e o registro; a lista também está na 11.1 do contrato):

- **Teto de `personIds` e das listas/campos responde `400`**, pelo zod, não `409`; só os tetos de serviço — 5 000 pessoas, 30 círculos, 1 000 na exportação — respondem `409`, e tamanho de arquivo responde `413`.
- **A foto do vCard acima de 5 MiB não é erro de linha**: o cartão entra sem foto, com `photoReason: 'too_large'`.
- **`invalid_value` entrou em `PEOPLE_IMPORT_ROW_ERRORS`** (valor com controle literal, inclusive quebra de linha vinda de `QUOTED-PRINTABLE`, é erro de linha).
- **`DELETE /people/imports/:id` de lote já desfeito responde `404 not_found`**, não 409: o lote excluído logicamente sai do escopo.
- **`personMentionTargetsQuerySchema` precisa de `z.coerce` no `limit`**; a rota usa uma cópia com coerção, e o contrato passou a registrar isso.
- **Numa tarefa de projeto em cúpula, as pessoas só aparecem para o dono da tarefa**, e `people` vem **ausente** (não vazio) para os outros membros.
- **O `NOTE` do vCard é ignorado na importação**; só a exportação o escreve, com `met_where`.
- **A seção 7 do contrato não listava a tela de vCard**: `/pessoas` ganhou o menu Importar/Exportar, com diálogo de prévia, "criar mesmo assim", desfazer do lote e exportação filtrada.
- **`remindDaysBefore` entrou no `personDetailSchema`**, para a aba Datas mostrar e editar quantos dias antes o sino avisa.
- **`POST /links` recusa `relation: 'mentions'` com pessoa (400)**: a menção de pessoa nasce só pelo conteúdo da nota, e vínculos `related` e `mentions` entre páginas continuam aceitos.
- **O cartão da Início passou a ter meta informal de 100 ms p95** e ficou em 29 a 40 ms depois da correção da revisão de código.

### Limitações conhecidas da fase 7

- **Encontro derivado não cobre evento recorrente.** Expandir uma série para trás não tem motor barato e a leitura ficaria imprevisível com 5 000 pessoas; a série continua ligada à pessoa, aparece em "Eventos" e o dono marca "falei com ela" quando quiser (R5, escolha de custo testada).
- **A ordenação por último contato passa no fio.** Com 5 000 pessoas e 50 000 interações ela faz 71 a 84 ms no p95 (a meta do contrato é a lista com busca, que fica em 32 a 62 ms). Ordenar no SQL com uma subconsulta que una as duas fontes de contato é o próximo passo se ela virar meta.
- **A prévia de vCard vive só na memória do processo.** Fechar o cofre, reiniciar o servidor ou trocar de sessão perde a prévia e a tela pede o arquivo de novo (`409 invalid_state`); o arquivo não fica em disco para ser apagado depois.
- **Marcação ativa depois dos 64 KiB de um raster não é vista pelo sniff** (SEG-7-05). A resposta continua inerte (`nosniff`, CSP `sandbox`, inline só para raster seguro); se uma fase futura abrir imagem de terceiro em volume, o sniff deve cobrir o arquivo inteiro ou haver re-encode no servidor.
- **A exportação `.vcf` não neutraliza fórmula** (SEG-7-06). vCard não é planilha e não tem motor de fórmula; o valor sai literal e escapado, e a decisão passa a ser de quem vier a abrir `.vcf` como planilha.
- **O retrato da atividade leva os dados da pessoa** (nome, filhos, ids de vínculo e foto) porque é isso que o desfazer precisa. Fica no banco cifrado e sai na exportação em claro a pedido, como nas fases 1–6; nunca vai para o log.
- **Desfazer a troca/exclusão da foto depois da limpeza de órfãos** não tem o que restaurar, o mesmo risco aceito dos anexos desde a fase 1 (R7).
- **Relações entre pessoas não existem** e não entram nesta fase nem em fase futura (decisão 2): não há "mãe de", "trabalha com" nem grafo de pessoas.
- **Google Contacts e a agenda de contatos da cúpula ficam para a fase 12 e a 13.5**; não há conector, upload nem sincronização de contatos, e nenhuma tela promete compartilhamento.
- **O leitor de tela real, as larguras de 768–1024 px e Firefox/Edge/Safari não foram medidos**; o roteiro do QA é em 1280 e 360 px no Chrome, claro e escuro (`docs/qa/fase-7.md`), e o e2e guarda 8 jornadas e 32 baselines.
- **Limites de escopo herdados**: sem mesclar contato campo a campo, sem anexo de arquivo na pessoa (só a foto), sem etiquetas de círculo aninhadas e sem reprocessar a foto no servidor.

## Viagens (fase 8)

Contrato em `docs/contratos/fase-8.md` (as 19 decisões do dono de 22/11/2026 estão na seção 11 e os ajustes da construção na 11.21); segurança em `docs/seguranca/fase-8.md`; revisão em `docs/revisao/fase-8.md`; números em `docs/medicoes/fase-8.md`; a decisão do dono é a 19 do `PROGRESSO.md`. As decisões estruturais estão em `docs/adr/0016-viagens-globo-e-dinheiro-em-moeda-estrangeira.md`. **Uma dependência de runtime nova**: `maplibre-gl` 6.19.0 (BSD-3-Clause, sem chave), importada só no bloco lazy do globo; o contorno dos países é um asset versionado; arrastar, upload, conversão e busca continuam com o que as fases anteriores já tinham (`package.json` e `package-lock.json` mudam só por ela).

**Viagens pode morar numa cúpula compartilhada: sim, com o pessoal de cada um separado (2.14).** `travel_trips.cupola_id` nulo é pessoal; preenchido, o papel vem de `cupola_members` e é a única porta de leitura e escrita de viagem, parada, roteiro, reserva, anexo, orçamento, gasto, checklist, galeria e nota. Companheiros, "Quero conhecer", "Por onde andei" e o lançamento no Finanças continuam pessoais de quem os fez; o gasto e o "quem pagou" aparecem na viagem, mas o lançamento mora no Finanças do pagador. Até a 13.5 o uso real é de um usuário só, e a matriz 404/403 é provada com usuário sintético no mesmo banco.

### Modelo das 14 tabelas

A migração `0015_travel.sql` cria as tabelas com `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`), os `CHECK` das listas fechadas e os índices parciais `deleted_at is null`, como nas fases anteriores. **Não há reconstrução de tabela**: a única coluna nova em tabela existente é `finance_transactions.travel_expense_id` (FK anulável e índice único parcial), e a migração ainda semeia os dois modelos de checklist com ids UUIDv7 gerados no SQL e `not exists`.

- **`travel_trips`** guarda `cupola_id` (nulo = pessoal), `name`, `cover_file_id`, `life_area_id`, `page_id` (nota/diário, único entre viagens vivas), `status` (só `dream`, `planning` ou `cancelled`), `start_day`/`end_day` (usados só sem paradas, os dois nulos ou os dois preenchidos), `time_zone`, `default_account_id`, `budget_total_cents`, `remind_enabled` (0/1, padrão 1), `goal_id` (único entre viagens vivas), `wish_place_id`, `position` e `revision`. O status exibido (seis) e as datas efetivas são derivados na leitura; a coluna não guarda `booked`, `ongoing` nem `done`.
- **`travel_stops`** tem cidade, país, `country_code` da lista fechada, `start_day`/`end_day`, `time_zone` (nulo herda o da viagem), coordenadas em micrograus (`lat_e6`/`lon_e6`) e `position`, que é a ordem dos arcos.
- **`travel_itinerary_items`** tem `day` (`AAAA-MM-DD` ou nulo = "Sem dia"), `position` dentro do dia, título, hora opcional, local, nota e link `http`/`https`. O item derivado de reserva **não é linha**: é projetado na leitura com `id = <reservationId>:r`.
- **`travel_reservations`** tem tipo fechado (voo, hospedagem, carro, trem ou ônibus, passeio ou ingresso, restaurante, outro), `start_at`/`end_at` em ms, `time_zone` do lugar, local, código de confirmação, valor e moeda, status, `paid`, `remind_minutes` (0 = sem aviso, nulo = padrão do tipo), nota e os campos próprios de voo (`airline`, `flight_number`, `origin`, `destination`) ou hospedagem (`address`, `check_in`, `check_out`). O zod recusa campo próprio de um tipo em outro.
- **`travel_expenses`** é o gasto: categoria do orçamento, descrição, dia local, valor na menor unidade, moeda, `rate_scaled`, `rate_source` (`api`/`manual`), `rate_day`, `brl_cents`, conta, `paid_by_user_id`, `reservation_id` (único) e `transaction_id` (único, o lançamento espelho).
- **`travel_budgets`** tem uma linha por `(trip, category)`, com único parcial e `planned_cents`; o total livre mora em `travel_trips.budget_total_cents`.
- **`travel_rates`** é o cache de câmbio, único por `(user_id, currency, day)`, com `rate_scaled`, `source` (`awesomeapi`, `frankfurter` ou `manual`) e `fetched_at`.
- **`travel_checklist_templates`** e **`travel_checklist_template_items`** são os modelos pessoais; **`travel_checklists`** tem `template_id` opcional e os contadores `checked_count`/`item_count` **materializados na escrita**; **`travel_checklist_items`** tem `checked`, `position` e `task_id` opcional (o item que virou tarefa).
- **`travel_photos`** liga a viagem ao arquivo cifrado (`file_id`, único por viagem), com posição, legenda e dia da foto. **`file-refs.ts`** conta `travel_photos.file_id` e `travel_trips.cover_file_id` como referência viva.
- **`travel_places`** é um modelo só para "Quero conhecer" (`kind = 'wish'`) e "Por onde andei" (`kind = 'visited'`), com cidade, país, `country_code`, coordenadas opcionais, nota, viagem de origem, item do roteiro que marcou e `visited_day` (obrigatório no visitado).
- **`travel_companions`** liga uma pessoa da fase 7 à viagem com unique por `(user_id, trip_id, person_id)`; o `user_id` é de quem ligou, e o outro membro não vê nem edita a linha.

**Reuso sem esquema novo.** Anexos de reserva usam `attachments` com `entityType = 'travel_reservation'` (5 por reserva, 50 MiB); a capa e a galeria usam `files`; as tags usam `taggings` com `entityType = 'travel_trip'`; o sino usa `reminders` com `entity_type = 'travel_reservation'`; a nota ligada usa `pages`; e a meta usa `goals` pela ligação `travel_trips.goal_id`. `settings` não ganha coluna: a chave `online` entra no JSON do usuário.

**Semente dos modelos.** "Mala" (Documentos, Remédios, Carregadores, Roupas, Necessaire) e "Antes de sair" (Reservas conferidas, Check-in feito, Documentos à mão, Casa fechada) nascem para cada usuário vivo na `0015`, no `setup` e na primeira leitura de modelos de quem não tem nenhum; a semente é idempotente e não roda na abertura, então modelo apagado não volta. `migrate.test.ts` aplica a `0015` sobre `0014` com dados de todas as áreas e confere contagens, ids, revisões, FKs, a coluna nova e os modelos uma vez por usuário; `export.test.ts` leva as 14 tabelas, os filhos, as linhas de `files` das fotos e os anexos, recalcula os contadores de checklist e reindexa a busca.

### Serviços e regras puras

As regras puras vivem em `packages/domain/src/travel/` e recebem fuso, `today`, `now` e limites por parâmetro, como `habits/`, `goals/` e `people/`: `dates.ts` (`effectiveRange` com paradas, `tripDays`, `daysOutside`, `daysUntil`, `tripDurationDays`), `status.ts` (`statusOf`, a precedência única dos seis status), `money.ts` (`convertToBrl`, `rateFromText`, `assertRateSafe`, `formatOriginal`), `rates.ts` (`pickRate`, `rateDayFor`, `pairOf`), `budget.ts` (`budgetSummary`, `reservationBrlCents`, `predictedFromReservations`), `itinerary.ts` (`groupByDay`, `derivedReservationItem`, `mergeDay`, `moveWithin`, `undatedBox`), `places.ts` (`visitedCountries`, `timeline`, `counts`, `geodesicArc`) e `checklists.ts` (`progress`, `applyTemplate`).

- **`TravelTripsService`** (`services/travel-trips.ts`): `list`, `get`, `overview`, `create`, `update`, `remove`, `reorder`, `setCover`, `setArea`, `setGoal`, `setDefaultAccount`, `setPage` e `impact`. O `create` resolve a cúpula (404 de não-membro, 403 de `viewer`), valida área/tags/meta/lugar, escolhe a conta padrão viva quando o dono não escolhe, e grava numa transação a viagem, as paradas, as tags, os seis orçamentos zerados, as duas checklists dos modelos e a nota do diário pelo modelo `b.trip`. O `update` recalcula as datas efetivas, manda itens que saíram para "Sem dia" e garante os cabeçalhos do diário sem reescrever o texto do dono. O `remove` exige `owner`, apaga logicamente viagem, filhos, reservas, gastos **e os lançamentos**, fotos, checklists, companheiros e orçamento, desvincula a nota e devolve o impacto; o desfazer restaura pelos ids originais, inclusive anexos de reserva e vínculos de lugar. O `list` faz uma consulta para a página e só as consultas de filhos (paradas, tags, contagens, progresso e próxima reserva) **da página**.
- **`TravelItineraryService`** (`services/travel-itinerary.ts`): `days` (dias efetivos, reservas derivadas e a caixa "Sem dia"), `create`, `update`, `remove`, `move` (com ordem antiga e nova numa escrita) e `toTask` (devolve `{ taskId }`). O dia fora do intervalo é 400; encurtar a viagem não apaga item.
- **`TravelReservationsService`** (`services/travel-reservations.ts`): CRUD com revisão, `setPaid` (assíncrono, aceita `accountId`), `addFile`/`removeFile` e `defaultReminder` (24 h no voo, 3 h nos demais). A reserva paga cria o gasto e o lançamento na mesma transação; desmarcar só com o gasto existente e do próprio pagador (ou `owner`). Apagar a reserva **não** apaga o gasto.
- **`TravelMoneyService`** (`services/travel-money.ts`): `rates`, `refreshRate`, `resolveMoney`, `budget`, `setBudget`, `setPlan` (total e seis categorias numa escrita e um desfazer), `listExpenses`, `createExpense`, `updateExpense`, `removeExpense`, `manualRate`, `recreateTransaction` e `createReservationExpense`. O gasto e o lançamento nascem, mudam e somem na mesma transação; a taxa manual nunca é sobrescrita pela automática; estourar `MONEY_MAX_CENTS` ou a soma segura responde 409 sem gravar.
- **`TravelChecklistsService`** (`services/travel-checklists.ts`): modelos (`templates`, `createTemplate`, `updateTemplate`, `removeTemplate`) e checklists da viagem (CRUD, `applyTemplate`, itens, `setChecked` com contador na mesma transação e `toTask`, que guarda `task_id` no item). Editar modelo não reescreve checklist existente.
- **`TravelPhotosService`** (`services/travel-photos.ts`): `list`, `upload` (10 MiB, magic bytes, 12 MP, 4096 px, AES-256-GCM com AAD do id, primeira foto vira capa), `update`, `remove`, `reorder` e `setCover`. Apagar foto exige `owner` (a tabela não guarda autor) e o desfazer devolve foto **e** capa.
- **`TravelPlacesService`** (`services/travel-places.ts`): `wishlist`, `visited`, `timeline`, CRUD, `visit`, `wish`, `createTripFromPlace` e `search`. Sempre pessoal, com `scoped(user_id)` e 404 para id de outro dono; a viagem sonho nasce com `status = 'dream'`, `wish_place_id` e a área/tags do formulário.
- **`TravelCompanionsService`** (`services/travel-companions.ts`): `list`, `add` e `remove`, sempre com o `user_id` do ator; o `people` de outro membro vem ausente.
- **`TravelGeocodingService`** (`services/travel-geocoding.ts`): fila global de 1 pedido por segundo, cache de 30 dias por consulta normalizada (500 entradas), recusa com "Recursos online" desligado e só busca por Enter (sem autocompletar).
- **`MapProxyService`** (`services/map-proxy.ts`) e **`MapCache`** (`services/map-cache.ts`): repasse de estilo, tile, glifo e sprite, reescrita do estilo para o próprio app, cache em disco com teto de 256 MiB, TTL de 30 dias e LRU por bytes e acesso.

**Acesso por papel (`travel/access.ts`, pista B2).** `requireTrip(db, ctx, tripId, minimum)` lê a viagem viva, resolve o papel por `travelRoleOf` (pessoal: `owner` só para o dono; cúpula: `cupola_members` vivo, e a cúpula pessoal do dono é sempre `owner`) e aplica `assertRole` de `projects/roles.ts`: não-membro e membro removido recebem **404**, papel abaixo do mínimo recebe **403**. `loadTripForRead`, `loadTripForEdit` e `loadTripForOwn` são os atalhos usados por todos os serviços; as tabelas filhas sempre conferem o `trip_id` da viagem resolvida. Companheiros, lugares e o Finanças de cada pagador continuam pessoais; a nota/diário passa pelo `page-access.ts` da fase 6.

### Dinheiro, câmbio e Finanças

O valor é inteiro na **menor unidade** da moeda, em uma lista fechada de **30 moedas** (`TRAVEL_CURRENCIES`, com `minorUnits` e símbolo); a taxa é **BRL por 1 unidade maior** escalada por `RATE_SCALE = 100_000_000` (8 casas), e a conversão de `travel/money.ts` confere `Number.isSafeInteger` em cada passo. `BRL` entra com taxa 1 e não chama rede; moeda de 0 casas (JPY, KRW, CLP, PYG) usa o mesmo `minorUnits` da lista. Cada gasto guarda `amount_minor`, `currency`, `rate_scaled`, `rate_source`, `rate_day` e `brl_cents`, então o selo "€ 45,00 a R$ 6,12" é leitura, não recálculo de tela.

- **Cotação**: o servidor chama a AwesomeAPI (`<MOEDA>-BRL`) e, quando ela falha ou não tem o dia, o Frankfurter; sem rede, usa a última guardada (`pickRate`: dia exato → maior dia ≤ alvo → menor dia > alvo) e marca `stale` na saída. O cache é por usuário, moeda e dia; a série histórica pede no máximo 30 dias. A correção manual por gasto é `rate_source = 'manual'` e **nunca** é sobrescrita por escrita automática.
- **Lançamento espelho**: todo gasto vira `finance_transactions` com `kind = 'expense'`, `amount_cents = brl_cents`, o dia do gasto, a conta do gasto, a subcategoria "Viagem" correspondente, `note = "Viagem: <nome>"`, `status = 'cleared'` e `travel_expense_id` (coluna nova, única parcial). A lista e o extrato fazem o join do gasto (selo, valor original e `travelTripId`) e aceitam `travel=1` e `travelTripId`; `PATCH`/`DELETE` do lançamento respondem **409** com "Edite esse gasto na viagem." e `details.tripId`, `POST /finance/transactions` recusa `travelExpenseId` e o `moveTo` de categoria não tira o lançamento da árvore "Viagem". Se o lançamento sumir por fora, a próxima edição responde 409 e a tela oferece "recriar o lançamento".
- **Categoria "Viagem"**: a mãe e as seis filhas (Transporte, Hospedagem, Alimentação, Passeios, Compras, Outros) são resolvidas por `name_key` e semeadas na primeira escrita de gasto, mas a ligação estável de cada categoria fica na chave **`travel.categoryMap`** das preferências do usuário (id da mãe e das filhas por categoria), e não no nome: renomear a categoria não duplica nem quebra o `moveTo`; se o dono apagar uma, a próxima escrita recria e regrava o mapa. Apagar conta com gasto responde 409 com a contagem; arquivar é permitido.
- **Conta e quem pagou**: `default_account_id` é escolhida ao criar a viagem (a primeira conta viva se o dono não escolher) e trocável por gasto ou no pagamento da reserva (`PUT .../paid` aceita `accountId`). O gasto de um membro usa a conta e a árvore "Viagem" **do próprio pagador**, e o lançamento nasce com `user_id = paid_by_user_id`; o orçamento soma os gastos de todos e mostra "quem pagou", mas ninguém lê o Finanças do outro.
- **Meta**: `goal_id` liga uma meta da fase 5 (fonte `finance`), o orçamento mostra o progresso lido de `goals` e apagar a meta limpa a ligação.

### Agenda, sino e Início

`agenda/providers/travel.ts` é a fonte **`travel`**, ligada por padrão, com paleta `teal` e ícone `plane`. A viagem é uma ocorrência de dia inteiro (`kind = 'trip'`, `meta = { tripId, tripName, tripStatus }`); cada reserva viva é uma ocorrência com horário no fuso dela (`kind = 'trip_reservation'`, `icon = 'plane'` no voo e `ticket` nos demais) e cada item de roteiro **com hora** entra como `kind = 'trip_item'` (`map-pin`) no fuso da viagem. Sonho e cancelada ficam fora; o provedor resolve a janela por faixa e respeita `budget.limit`; clicar abre a viagem na aba certa. **Nada de viagem vai ao Google**: o motor de envio não conhece `travel_*` e o teste de integração confirma zero requisição com viagem, reserva e item no mesmo dia de um evento.

O sino ganhou `travel_reservation`: avisa `remind_minutes` antes do início (24 h no voo, 3 h nos demais quando nulo), `remindMinutes: 0` não gera aviso, e o aviso é **de cada membro** que pode ler a viagem. Editar/apagar a reserva limpa a pendência de todos (`clearPendingForItemEverywhere`), remover membro limpa a dele (`clearPendingForUserItem`), e apagar a viagem ou desligar `remindEnabled` também limpa; o horizonte recria o que ainda vale.

`GET /travel/trips/overview` alimenta o cartão "Próxima viagem": a próxima viagem não cancelada com data futura, a viagem em andamento ("Dia N de M" e até quatro itens de hoje) ou um lugar sorteado de "Quero conhecer" quando não há viagem, com o progresso da checklist "Mala". O `destinationCode` do cartão vem da cidade da primeira parada e o `originCode`, da origem do primeiro voo (ou nulo, e o cartão mostra só o destino).

### Clientes externos injetáveis

`packages/domain/src/external/` concentra a saída para a internet. `http.ts` tem a **lista fixa de hosts** (`economia.awesomeapi.com.br`, `api.frankfurter.app`, `nominatim.openstreetmap.org` e `tiles.openfreemap.org`), monta a URL de host + caminho validado (sem URL, host, porta ou esquema vindos de parâmetro), usa `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, `AbortSignal.timeout(8 s)`, `User-Agent` `Cupula/0.0 (app local)` e teto de resposta por tipo. `awesomeapi.ts` e `frankfurter.ts` implementam `TravelRateClient` (`daily` e `on`); `nominatim.ts` implementa `PlaceSearchClient` (`search`); `openfreemap.ts` implementa `MapTileClient` (`style`, `tile`, `glyphs`, `sprite`).

Os quatro entram em `createServices(core, { external })` como `TravelExternalClients` (rates com AwesomeAPI + Frankfurter de reserva, places e maps), e os testes usam `packages/domain/src/test-support/travel-fake-{rates,places,maps}.ts`, que respondem de forma determinística e **contam chamadas** — nenhum teste abre socket para fora. A fila e o cache do Nominatim moram em `travel-geocoding.ts`; o cache do repasse, em `map-cache.ts`.

### Globo MapLibre 6 e "Recursos online"

O globo é a única tela com `maplibre-gl` (6.19.0), carregado no bloco lazy `globe-lazy.tsx`; o CSS entra pelo bundle do Vite e a tela não injeta `<style>`. O worker vem como **asset do bundle** (`maplibre-gl/dist/maplibre-gl-worker.mjs?url` + `setWorkerUrl`), o que permitiu a CSP ficar em `worker-src 'self'` **sem** `blob:`. A projeção é `globe` e a rotação lenta respeita `prefers-reduced-motion` e o botão "Parar a rotação". Os contornos dos países são o GeoJSON Natural Earth 110m versionado (**175 países**, ~189 KB, gerado por `scripts/build-world-outlines.mjs` com decodificador TopoJSON próprio, sem dependência) em `apps/web/src/assets/world-110m.geojson`, com a mesma cópia servida por `GET /travel/world` (`application/geo+json`, sem rede); o globo funciona sem internet com eles.

Com rede, estilo, tiles, glifos e sprites vêm do OpenFreeMap por **repasse** em `/api/v1/map/*`: o servidor reescreve `sources.*.tiles`, `glyphs` e `sprite` para o próprio app, descarta qualquer valor com URL absoluta (inclusive com barra invertida) e serve o estilo sem host externo. O cache é em disco em `<dataDir>/map-cache/` (nome derivado de SHA-256 da chave), com teto de 256 MiB, TTL de 30 dias e LRU; em teste o `dataDir` é temporário e a pasta `data/` do repositório é recusada. A atribuição "© OpenFreeMap © OpenStreetMap" aparece em texto com link.

O interruptor **"Recursos online"** é por usuário (`settings.online = { enabled }`, padrão `true`, lido por `onlineEnabled(db, ctx.userId)`). Desligado, `POST /travel/rates/refresh`, a cotação **sem nenhuma taxa guardada**, a busca de lugar, o estilo, o tile, o glifo e o sprite respondem **409 `invalid_state`** e nenhum cliente externo é chamado; a cotação já guardada continua sendo servida (a do dia exato, ou a última com `stale: true`), o globo fica só com os contornos, cada local ganha "Abrir no mapa" (link externo em nova aba) e o gasto em moeda estrangeira exige taxa manual.

### Desfazer e atividade

Os retratos e handlers novos vivem em `packages/domain/src/entities.ts`, mais dois registrados pelos próprios serviços:

- **Dedicados**: `travelExpenseUndo` (`travel_expense`) e `travelExpenseDeleteUndo` (`travel_expense_delete`) restauram **gasto e lançamento** juntos; `travelPhotoUndo` devolve foto e capa; `travelChecklistApplyUndo` devolve a checklist e os itens aplicados; `travelChecklistTemplateUndo` devolve o modelo **com os itens antigos**; `travelItineraryMoveUndo` devolve as ordens antiga e nova; `travelTripDeleteUndo` devolve a viagem, os filhos, as reservas com **anexos**, os gastos com lançamentos, as fotos, as checklists, os companheiros, os orçamentos e os vínculos dos lugares. Não existe o tipo `travel_expense_undo` do texto original: os dois tipos de gasto têm handler próprio.
- **Genérico de linha**: `travel_trip_edit` (retrato agregado com a viagem, paradas, posições do roteiro e tags), `travel_budget_plan` (total e seis categorias numa escrita), `travel_cover`, `travel_reservation_delete`, `travel_reservation_paid`, `travel_reservation_file`, `travel_place` e `travel_companion`; `travel_budget` (genérico) e `travel_checklist` (genérico) ficaram sem uso depois das correções.
- **Revalidação**: todo retrato de cúpula passa por `assertUndoDestination`, que confere o papel **atual** e o destino (viagem viva, reserva/pago coerentes, gasto não religado, foto não reaproveitada, roteiro no lugar); divergência responde **409** e nada é restaurado pela metade. O caso de reserva excluída/paga entrou na auditoria (SEG-8-02).

### API e fiação do servidor

`apps/server/src/routes/{travel,travel-reservations,travel-money,travel-places,map}.ts`, registrados em `app.ts` depois de `people`; as rotas estáticas (`/travel/trips/overview`, `/travel/trips/order`, `/travel/checklist-templates`, `/travel/places/timeline`, `/travel/places/search`) entram antes das de `:id`. As rotas de viagem cobrem CRUD, impacto, ordem, capa, área, meta, conta, mapa, roteiro (com `move` e `task`), companheiros (`GET/POST /travel/trips/:id/companions` e `DELETE .../:personId`), checklists e modelos (com `apply` e `task`), reservas (com `paid` e `files`), dinheiro (cotações, orçamento, gastos, taxa manual e `transaction`), fotos (multipart e ordem) e lugares (visita, desejo, viagem sonho e busca). O `DELETE` devolve `{ ok: true }`, e o diálogo de exclusão lê o impacto por `GET /travel/trips/:id/impact`.

Fora das rotas de viagem: `GET /api/v1/map/{style.json,tiles/:z/:x/:y,fonts/:fontstack/:range,sprite/:name}`, `GET /travel/geocode`, `GET /travel/world`, `GET/PATCH /settings` com `online`, `GET /search` com `tripId` no hit da reserva, `GET /people/:id/trips` e a rota de arquivos ciente da viagem — `GET /files/:id` abre foto, capa ou anexo de uma viagem de cúpula visível ao membro, mas não foto de viagem pessoal, de outra cúpula nem anexo de nota. Os contratos são `packages/contracts/src/{travel,travel-money,travel-geo}.ts`, com acréscimos em `agenda.ts`, `reminders.ts`, `settings.ts`, `finance.ts`, `notes.ts`, `people.ts`, `search.ts`, `activity.ts`, `common.ts` e `index.ts`.

**A tela não recalcula.** Status derivado, datas efetivas, dias, contagens, progresso de checklist, orçamento, `brlCents`, cotação do dia e "quem pagou" chegam prontos; a tela formata e desenha.

### Integração (I1–I16)

| Id  | Como está no código                                                                                                                                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | Fonte `travel` do feed ligada por padrão: faixa da viagem de dia inteiro, reserva com horário no fuso dela e item com hora; sonho e cancelada fora.                                                                                                              |
| I2  | Sino `travel_reservation` 24 h no voo e 3 h nos demais, por membro, com `remindMinutes: 0` sem aviso e limpeza ao editar/apagar/remover membro.                                                                                                                  |
| I3  | Todo gasto vira lançamento em reais com a categoria "Viagem", selo "✈ nome", valor original, filtro `travel`/`travelTripId` e leitura só no Finanças (409 com `details.tripId`).                                                                                 |
| I4  | Reserva paga vira gasto e lançamento na mesma transação; desfazer desfaz os dois; editar o gasto reescreve o lançamento; gasto e reserva não se apagam sozinhos.                                                                                                 |
| I5  | Meta da fase 5 ligada por `travel_trips.goal_id` e lida por `goals`; apagar a meta limpa a ligação.                                                                                                                                                              |
| I6  | Companheiros são pessoas da fase 7, pessoais de quem ligou, aparecem no detalhe da pessoa (`GET /people/:id/trips`) e a viagem não conta como interação.                                                                                                         |
| I7  | Cúpula pelo papel com `travel/access.ts` (404/403), companheiros e Finanças pessoais, orçamento somando todos e "quem pagou".                                                                                                                                    |
| I8  | Nota do modelo `b.trip` criada com a viagem e cabeçalho `## Dia N — AAAA-MM-DD` só acrescentado na seção "Diário"; o painel de itens ligados da nota lista a viagem do diário (`PageAttached.travelTrip`, com link), e viagem apagada ou sem acesso não aparece. |
| I9  | Área e tags da viagem; apagar a área limpa só a ligação daquela viagem, com desfazer; tags por `taggings`.                                                                                                                                                       |
| I10 | Ctrl+K acha viagem (nome e parada), reserva (código, título e local) e lugar, e a paleta abre a reserva na aba certa pelo `tripId` do hit, sem varrer viagens.                                                                                                   |
| I11 | Cartão "Próxima viagem" na Início (próxima, em andamento com roteiro de hoje, lugar sorteado) e progresso da checklist "Mala".                                                                                                                                   |
| I12 | Atividade e desfazer em toda escrita, com gasto + lançamento e viagem + filhos no mesmo retrato e `assertUndoDestination`.                                                                                                                                       |
| I13 | Exportação e backup levam as 14 tabelas, a coluna nova e as fotos; a importação valida dono das FKs, listas, dias, moedas e taxas, recalcula contadores e reindexa.                                                                                              |
| I14 | Nada de viagem vai ao Google, provado com evento no mesmo dia e **zero** requisição no servidor falso.                                                                                                                                                           |
| I15 | AwesomeAPI, Frankfurter, Nominatim e OpenFreeMap só pelo servidor, atrás de `TravelRateClient`, `PlaceSearchClient` e `MapTileClient` injetáveis, com fakes que contam chamadas.                                                                                 |
| I16 | "Recursos online" por usuário desliga globo detalhado, busca e cotação de uma vez (409 `invalid_state`), mantém o cache legível e exige taxa manual.                                                                                                             |

### Desempenho (números finais)

Medição em `docs/medicoes/fase-8.md` (seções 3, 4 e 6), cofre temporário com **500 viagens, 20 000 itens de roteiro e 20 000 gastos**, rotas por `app.request` (pilha real) e 100 leituras por variante:

| Cenário                                 | Meta do contrato | Rodadas 1 e 2 | Rodada 3 (código final) |
| --------------------------------------- | ---------------- | ------------- | ----------------------- |
| Lista, primeira página                  | p95 < 100 ms     | 44,37–46,11   | **39,09 ms**            |
| Lista, página do meio pelo cursor       | p95 < 100 ms     | 26,72–28,61   | **35,04 ms**            |
| Detalhe da viagem grande (1 000 gastos) | p95 < 100 ms     | 12,85–15,42   | **17,29 ms**            |
| Roteiro da viagem grande (1 000 itens)  | sem meta         | 13,34–13,57   | **15,44 ms**            |
| Orçamento com 1 000 gastos              | p95 < 80 ms      | 5,89–6,53     | **5,00 ms**             |
| Tile já em cache no `map-proxy`         | p95 < 30 ms      | 2,64–2,87     | **2,77 ms**             |
| Cartão da Início (500 viagens)          | sem meta         | 18,07–21,80   | **15,69 ms**            |
| Feed do mês só com `travel`             | sem meta         | 21,39–29,20   | **28,81 ms**            |

As quatro metas passaram nas três rodadas, com folga de 2,5× na primeira página e mais de uma ordem de grandeza no orçamento e no tile; não houve correção nem índice novo. O desenho que explica os números: a lista faz uma consulta para a página (a data efetiva vem de subconsulta em `travel_stops`) e só busca filhos da página; o detalhe não carrega roteiro nem lista de gastos; o orçamento é agregado no banco (`travel_expenses_category_idx`) e o tile em cache só lê `settings.online` e o disco. O ponto de atenção é a primeira página, que ordena as 500 viagens antes do `LIMIT`: com o teto de 500 cabe, e subir o teto pediria a data efetiva gravada na linha.

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código (e o registro; a lista também está na 11.21 do contrato):

- **`maplibre-gl` é 6.19.0**, não `^5`: a 6 já traz a projeção globo e o worker em arquivo próprio.
- **A CSP entregue é `worker-src 'self'`, sem `blob:`**: o worker é asset do bundle (`?url` + `setWorkerUrl`), mais restritivo que o texto da 6.4. `connect-src 'self'` continua fechado porque estilo, tiles, glifos, sprites, cotação e busca passam pelo servidor.
- **`DELETE` das rotas de viagem devolve `{ ok: true }`**, não o impacto: o diálogo lê `GET /travel/trips/:id/impact`.
- **Companheiros têm rota própria** (`GET/POST /travel/trips/:id/companions` e `DELETE .../:personId`), com `personRef` na resposta.
- **`travel/access.ts` nasceu na B2**, e não na B4, porque viagens e roteiro já dependiam dele.
- **`travel_trip_edit` e `travel_budget_plan` são os tipos de atividade** da edição da viagem e do orçamento (no lugar do genérico `travel_budget`); a edição grava um retrato agregado com tags, área, meta, conta, cúpula e posições do roteiro.
- **`PUT .../paid` aceita `accountId`** (a conta escolhida no diálogo) além de `paid` e `baseRevision`; o `POST`/`PATCH` de reserva recusa `paid: true` com 400.
- **A nota do diário é ligada/desligada pelo `pageId` no `PATCH /travel/trips/:id`**, e não por rota própria.
- **O `SearchHit` carrega `tripId`**: a reserva abre a viagem certa e a paleta não faz N requisições.
- **`TravelTrip` ganhou `days`, `remindEnabled`, `destination`, `nextReservation` e `checklist`** (além de `counts` e `page`) para o cartão da lista e o interruptor do sino.
- **A chave estável das categorias "Viagem" é `travel.categoryMap` nas preferências**, não o `name_key`: renomear a categoria não duplica nem quebra o `moveTo`.
- **`GET /travel/places` não pagina** (sem `cursor`/`limit`; o teto é 2 000 e `nextCursor` vem nulo), e `year`/`limit` chegam como texto e são convertidos na rota.
- **O harness de teste mora em `test-support/travel-harness.ts`**, fora de `src`, com a guarda de import valendo.
- **`travel_expense` e `travel_expense_delete` têm handler dedicado**, e não o tipo `travel_expense_undo` do texto; os tipos `travel_budget`, `travel_rate_manual`, `travel_checklist` e `travel_checklist_item_task` continuam na lista da 3.4 sem uso.

### Limitações conhecidas da fase 8

- **A lista não tem filtro "só pessoais" nem contagem total.** O servidor filtra por cúpula e status, mas não tem `cupolaId = null` como opção nem `total` na página (`pageSchema` só traz `items` e `nextCursor`), então a contagem anunciada é a do que já foi carregado; o "carregar mais" cobre a paginação.
- **A viagem sonho criada pela Início nasce sem o formulário de área e tags.** O cartão do globo pede área e tags antes de criar; o "Planejar viagem" da Início chama a rota com `{}` e a viagem nasce só com nome, `wish_place_id` e a nota.
- **O blob de foto e anexo pode ser purgado antes do desfazer.** A exclusão é lógica e o desfazer restaura as linhas, mas a limpeza de órfãos depois da carência pode já ter apagado o arquivo cifrado; é o mesmo risco aceito dos anexos desde a fase 1.
- **Quatro tipos de atividade da 3.4 estão fixados e sem uso**: `travel_budget`, `travel_rate_manual`, `travel_checklist` e `travel_checklist_item_task`. O orçamento usa `travel_budget_plan`, a taxa manual entra na atividade do gasto, a checklist usa `travel_checklist_apply` e o item que vira tarefa também.
- **A busca de cúpula ainda é por dono dos dados** (SEG-8-06): o membro não acha no Ctrl+K a viagem do outro, e a `stillVisible` nova garante que item apagado não volta. É restrição funcional, não vazamento.
- **Apagar foto exige `owner`** (SEG-8-07): `travel_photos` não guarda autor, então o `editor` não apaga nem a própria foto; a matriz ficou mais restritiva que o texto, sem caminho de ataque.
- **Poliglota depois dos 64 KiB** (SEG-8-04) continua passando como raster/octet-stream; a resposta é inerte (`nosniff`, CSP `sandbox`), o mesmo risco da fase 7.
- **O e2e e as baselines da fase 8 são da F7** e não foram medidos por esta documentação; o globo real, o arrastar e o "zero requisição externa" ficam com o `viagens.spec.ts` e a regressão visual.
- **Leitor de tela real, larguras de 768–1024 px e Firefox/Edge/Safari não foram medidos**, como nas fases anteriores; o e2e da F7 cobre 1280 e 360 px, claro e escuro, e o relatório de QA da fase ainda não está na árvore.

## Quadro dos Sonhos (fase 9)

Contrato em `docs/contratos/fase-9.md` (as 30 decisões do dono de 25/11/2026 estão na seção 11, as escolhas do contrato na 11.31 e os ajustes da construção na 11.32); segurança em `docs/seguranca/fase-9.md`; revisão em `docs/revisao/fase-9.md`; números em `docs/medicoes/fase-9.md`; QA em `docs/qa/fase-9.md`; a decisão do dono é a 21 do `PROGRESSO.md`. As decisões estruturais estão em `docs/adr/0017-quadro-dos-sonhos-canvas-e-imagens-externas.md`. **Duas dependências de runtime novas**: `konva` 10.11.0 e `react-konva` 19.3.2 (MIT, sem `postinstall`), importadas só no bloco lazy da área livre; elas trazem `its-fine`, `scheduler` e `react-reconciler` como dependências de execução. O `package-lock.json` muda só por elas, e a CSP não mudou.

**O Quadro dos Sonhos pode morar numa cúpula compartilhada: sim, com o pessoal de cada um separado (2.14).** `dreams.cupola_id` e `dream_boards.cupola_id` nulos são pessoais; preenchidos, o papel vem de `cupola_members` e `dreams/access.ts` é a única porta de leitura e escrita de sonho, quadro, item, layout, fundo, realizado e ligação. Ficam pessoais de quem fez a **ligação com meta e lugar**, a **área da vida** do sonho de cúpula (é do dono dos dados, como na viagem), a **menção em nota pessoal** e o **lembrete de revisitar**. Ficam compartilhados o quadro, os sonhos, os itens, a geometria, o fundo, os realizados, as ligações com projeto e viagem da mesma cúpula e a nota ligada pelo `page-access.ts`. Até a 13.5 o uso real é de um usuário só, e a matriz 404/403 é provada com usuário sintético no mesmo banco.

### Modelo das 4 tabelas

A migração `0016_dreams.sql` cria as tabelas com `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`), os `CHECK` das listas fechadas e os índices parciais `deleted_at is null`, como nas fases anteriores. **Não há reconstrução de tabela nem coluna nova em tabela existente**; a última migração era a `0015_travel`.

- **`dream_boards`** guarda `cupola_id` (nulo = pessoal), `name` (1–80), `is_main` (0/1), `background` (`paper`, `lavender`, `night`, `mist` ou `image`), `background_file_id`/`background_thumb_file_id` (obrigatórios com `image`), `layout_revision` (a revisão da geometria, separada da `revision` dos campos), `position` e `revision`. Os únicos parciais `dream_boards_main_personal_uq (user_id)` e `dream_boards_main_cupola_uq (cupola_id)` garantem **exatamente um principal por escopo**; os índices de posição são `(user_id, position)` no pessoal e `(cupola_id, position)` na cúpula.
- **`dreams`** guarda título (1–120), frase (≤ 280), o par de imagem (`image_file_id`/`image_thumb_file_id`, os dois ou nenhum), `image_source` (`upload`, `app` ou `openverse`), os sete campos de crédito (só com `openverse`), `life_area_id`, o horizonte em três campos (`horizon_kind` `year`/`someday`/`date`, `horizon_year` 2000–2200, `horizon_day` `AAAA-MM-DD`), `status` (`dreaming`, `on_the_way` ou `realized`), `page_id` (nota ligada, única entre sonhos vivos), `realized_day` (obrigatório em `realized`), `realized_note` (≤ 1 000), o par da foto do realizado, `position` e `revision`. Os `CHECK` cobrem as listas, o horizonte coerente com o tipo, `realized` com dia, os dois pares de arquivo, crédito só em `openverse` e licença `cc0`/`by`/`by-sa`.
- **`dream_board_items`** é o que está no quadro: `kind` (`dream`, `text` ou `image`), `dream_id` ou `text`/`text_style` (`title`/`phrase`) ou o par de imagem e o crédito, a geometria (`x`/`y` de −20 000 a 20 000, `width`/`height` de 40 a 4 000, `rotation` de −180 a 180, `z`), `mosaic_position` e `revision`. O único `dream_board_items_uq (board_id, dream_id)` impede o mesmo sonho duas vezes no quadro, e o `CHECK` de forma exige os campos de cada `kind` e só eles.
- **`dream_links`** liga o sonho ao que ele virou: `user_id` de quem ligou, `dream_id`, `target_type` (`goal`, `project`, `travel_trip` ou `travel_place`), `target_id` sem FK polimórfica (validado no serviço), `suggestion_dismissed_at` e `revision`. O único `(dream_id, target_type, target_id)` impede duplicata.

**Reuso sem esquema novo.** `files` não muda e `file-refs.ts` passa a contar os **oito** campos de arquivo (imagem e miniatura do sonho, foto e miniatura do realizado, fundo e miniatura do quadro, imagem e miniatura do item). As tags usam `taggings` com `entityType = 'dream'`; a menção usa `links` com `target_type = 'dream'` e `relation = 'mentions'` (ADR 0015); o sino usa `reminders` com `entity_type = 'dream_revisit'` (id do usuário) e `dream_realized` (id da ligação); `settings` ganha a chave `dreams: { revisit }` e a chave interna `dreams.lastVisitAt`; a nota ligada usa `pages` e o modelo embutido "Sonho" entra em `note-templates.ts`; metas, projetos, viagens e lugares ganham `dream: { id, title } | null` na saída. **Sem semente**: o quadro principal "Meu quadro" nasce no primeiro acesso, de forma idempotente, e reabrir o cofre ou fazer `setup` não cria quadro. `migrate.test.ts` aplica a `0016` sobre um banco `0000`–`0015` com dados de todas as áreas e confere contagens, ids, revisões e FKs, inclusive que nenhum quadro nasce; `export.test.ts` leva as quatro tabelas e as linhas de `files`, recusa escopo trocado, lista fechada, dia irreal, geometria fora da faixa, crédito fora do Openverse e dois principais, descarta ligação órfã com aviso e reindexa a busca.

### Serviços e regras puras

As regras puras vivem em `packages/domain/src/dreams/` e recebem fuso, `today`, `now` e limites por parâmetro, como `travel/`, `goals/` e `people/`: `horizon.ts` (`horizonLabel`, `assertHorizon`, `horizonSortKey`), `status.ts` (`afterLink`, `afterUnrealize`, `realizedSuggestion`), `layout.ts` (`clampGeometry`, `nextZ`, `centerOf`, `boundsOf`, `diffLayout`, `mosaicMove`), `today.ts` (`dreamOfDay`, hash estável de `(day, userId)` que não repete o de ontem quando há mais de um candidato), `contrast.ts` (`veilAlpha`, de 0,35 a 0,7, para 4,5:1), `credit.ts` (`creditText`, `footerCredits`, `licenseLabel`) e `revisit.ts` (`revisitDueDay`). Nada aqui toca banco.

- **`DreamsService`** (`services/dreams.ts`): `list`, `get`, `create`, `update`, `remove`, `reorder`, `setImage`, `realize`, `unrealize`, `realizedTimeline`, `today`, `copyTo`, `impact` e `setPage`. O `create` resolve o escopo (pessoal se ausente) e o papel `editor`, grava o sonho, as tags, a nota opcional e o item no quadro quando `boardId` vem (no `at` informado ou no fim do mosaico), numa transação; **com `boardId` e sem `cupolaId`, herda o escopo do quadro** e confere os tetos de itens, sonhos e quadros. `copyTo` decifra e cifra de novo o par no servidor, com ids novos e dono do destino, copia título, frase, horizonte, tags e crédito, não leva ligações, nota nem status realizado, e **só leva a área da vida quando o sonho é do próprio usuário**. O `get` monta o `Dream` com quadros, progresso e sugestão lidos em lote; o `list` não tem N+1 e pagina por cursor.
- **`DreamBoardsService`** (`services/dream-boards.ts`): `list`, `get`, `ensureMain`, `create`, `update`, `remove`, `setMain`, `setBackground`, `addItem`, `updateItem`, `removeItem`, `saveLayout`, `moveMosaic`, `reorder` e `visit`. O recorte de escopo da cúpula é o `cupola_id` **apenas** (o `user_id` só entra no escopo pessoal), então principal, teto de 50 quadros e ordem são por cúpula; `setMain` desliga o principal de toda a cúpula numa escrita, e apagar o principal promove o mais antigo vivo e devolve o novo id. O `saveLayout` confere a `layoutRevision` (409), aplica `clampGeometry`, grava **só os itens alterados** numa instrução `UPDATE … FROM json_each(?)` e agrupa a atividade `dream_board_layout` de movimentos seguidos do mesmo ator no mesmo quadro em até 60 s.
- **`DreamLinksService`** (`services/dream-links.ts`): `list`, `transform`, `link`, `unlink`, `dismissSuggestion`, `fromTravel`, `travelCandidates`, `readTargets` e `dreamOf`. O `transform` chama os serviços de metas, projetos, viagens e lugares pela interface pública deles, dentro da transação aninhada, cria a ligação, aplica `afterLink` (sonhando › a caminho, nunca rebaixa realizado) e grava `dream_transform`; o título do alvo é o do sonho. O `readTargets` lê progresso e "cumprido" em lote, com uma consulta por tipo, e o `dreamOf` alimenta a saída das quatro áreas.
- **`DreamImagesService`** (`services/dream-images.ts`): `upload`, `appPhotos`, `search`, `proxyThumb`, `proxyImage` e `copyPair`. O `upload` valida 15 MiB e 1 MiB na miniatura, os magic bytes, o raster de até 12 MP e 4 096 px e a miniatura de até 480 px, cifra os dois e grava `files` com o dono de quem envia ou copia; com `source = 'openverse'`, o crédito sai do cache da busca. O `appPhotos` lista a galeria das viagens e os anexos de imagem das notas que o usuário lê; escolher **sempre copia**.
- **`DreamMentionsService`** (`services/dream-mentions.ts`) sincroniza o nó `dreamMention` em `links` como `person-mentions.ts`, com a regra de escopo da 2.16.

**Acesso por papel (`dreams/access.ts`).** `requireDream`, `requireBoard` e `requireItem` devolvem a linha, o escopo e o papel, no molde de `travel/access.ts`; não-membro e membro removido recebem **404**, papel abaixo do mínimo **403**, e a cúpula pessoal do dono é sempre `owner`. Toda tabela filha confere o `board_id` ou o `dream_id` da linha resolvida, e o desfazer passa por `assertUndoDestination`.

### Área livre e mosaico: duas visões sobre os mesmos itens

**A área livre e o mosaico são duas leituras do mesmo `dream_board_items`.** O sonho nunca é copiado entre quadros: cada quadro tem uma linha de item com a **geometria própria** (`x`, `y`, `width`, `height`, `rotation`, `z`) e uma posição própria no mosaico (`mosaic_position`), e o mesmo sonho pode estar em vários quadros.

- **Área livre**: `konva` com `react-konva` no bloco lazy `canvas-lazy.tsx`, carregado só por `/sonhos/quadros/:id` na visão livre. Arrastar move; as alças do `Transformer` redimensionam e giram (encaixe de 15° com Shift); seleção múltipla com Shift; zoom de 25% a 400% e panorâmica com espaço, arrasto no vazio ou pinça; clique no vazio desseleciona. O `Group` do cartão carrega `id`, `width` e `height`, senão o `stage.findOne` das alças não acha o nó e o arrastar zera o tamanho (QA-9-01 e QA-9-05). No celular a área livre abre em **só leitura**, com pinça e panorâmica, e a tela diz "Edite a área livre no computador".
- **Teclado**: com o item selecionado, setas movem 1 px (10 px com Shift), `[` e `]` giram 1° (15° com Shift), `+` e `-` mudam o tamanho em 5%, `Delete` apaga e `Esc` desseleciona. O canvas é `aria-hidden` e cada ação é anunciada por `aria-live`; o link "Ver como mosaico" fica sempre visível no topo. O mosaico é o equivalente completo: grade masonry (2 colunas em 360 px e 4 em 1280 px), cartão focável com `aria-label` inteiro e "Mover para cima/baixo/topo/fim" por menu, arrastar com desfazer e o anúncio "Movido".
- **Gravação do layout**: o movimento termina com `PUT /dreams/boards/:id/layout`, com debounce de 400 ms, mandando **só o diff** (`diffLayout`) e a `baseRevision` igual à `layoutRevision` do quadro. A revisão vencida responde **409**; a tela recarrega e **zera a pilha do Ctrl+Z**, reancorada no estado do servidor, para o desfazer não devolver o item que o outro editor acabou de mover (R9-03).
- **Desfazer local**: pilha no navegador, por quadro, com até 100 passos de mover, girar, redimensionar, mudar a camada e apagar; cada passo desfeito grava o estado anterior pelo mesmo `PUT`, e a pilha zera ao sair do quadro. O aviso "Desfazer" do app continua valendo para sonho, quadro e item.
- **Itens soltos**: `text` (título de seção ou frase, até 280) e `image` (decorativa, com par e crédito) são do quadro — não entram na busca como sonho nem no cartão da Início. Item novo entra no centro da vista, com `z` no topo; no mosaico, no fim.
- **Fundo**: `paper`, `lavender`, `night` e `mist` são SVG/CSS do bundle pelos tokens `--area-dreams-*`, sem baixar nada; `image` aponta para o par do usuário e recebe o **véu de contraste** (`veilAlpha` sobre a luminância média da miniatura), que também vai na exportação.
- **Visão padrão**: `?visao=livre` no computador e `?visao=mosaico` no celular (até 768 px ou ponteiro grosso); a escolha fica na URL e não é guardada no servidor.

### Imagens: três fontes, um par de arquivos e cópia recifrada

Toda imagem de sonho, item decorativo, fundo ou foto de realizado termina como **par de arquivos cifrados**: o principal, de até 2 560 px no maior lado, e a miniatura de 480 px, em WEBP 0,9 (JPEG quando o navegador não codifica WEBP). Os dois são `files` comuns do cofre (AES-256-GCM, AAD do id) e o `user_id` é **de quem envia ou copia** — não o dono dos dados do escopo, como diz a 2.10 (SEG-9-03).

- **Upload**: PNG, JPG ou WEBP de até 15 MiB; o navegador decodifica, reduz e envia o par no multipart `POST /dreams/images` (15 MiB + 1 MiB + moldura, na exceção estreita do `contentTypeGuard`). Reduzir remove EXIF e GPS. O servidor **não confia** no navegador: confere os magic bytes, o raster de até 12 MP e 4 096 px, a miniatura de até 480 px e a marcação ativa da fase 1, e recusa SVG, GIF, AVIF, HTML e poliglota.
- **Fotos do app**: o seletor lista a galeria das viagens e os anexos de imagem das notas que o usuário lê, com as miniaturas por `GET /files/:id`; escolher **copia sempre**, mesmo no mesmo escopo, para o sonho não depender da vida da foto de origem e a cúpula nunca enxergar o arquivo pessoal.
- **Openverse**: ver a subseção seguinte; escolher baixa pelo repasse, reduz e envia pelo mesmo caminho, com o crédito vindo do cache do servidor.
- **Cópia entre escopos**: "Copiar para…" recifra o par **no servidor** (`copyPair`), com ids novos e dono do destino; o destino não reaproveita o blob da origem. O original pessoal continua privado.
- **Servir**: `GET /files/:id` da fase 1, com `nosniff`, CSP `sandbox` e inline só para raster seguro. No canvas o Konva carrega a imagem da mesma origem, então o canvas não fica "sujo" e a exportação funciona.
- **Troca e órfãos**: trocar a imagem é exclusão lógica do par anterior com desfazer, e `fileHasLiveReference` conta os oito campos antes da purga — o risco de a purga chegar antes do desfazer é o mesmo aceito desde a fase 1.

### Openverse: busca, repasse fechado e licenças

O Openverse entra no molde dos clientes externos da fase 8, atrás de `ImageSearchClient` (`search(term, page)`, `thumb(id, { fullSize })`), com o fake determinístico `test-support/dreams-fake-openverse.ts`, que conta chamadas — **nenhum teste chama o Openverse**.

- **Host fixo** `api.openverse.org`; nenhuma URL vem de parâmetro, banco ou resposta. A busca é `GET /v1/images/?q=<termo>&license=cc0,by,by-sa&mature=false&page_size=20&page=<n>`, com o termo de 1 a 120 caracteres, sem controle e sem HTML, e a página de 1 a 5.
- **Leitura fechada da resposta**: só os campos do contrato, strings cortadas no teto, URLs apenas `https` e guardadas como texto, licença conferida contra a lista `cc0`/`by`/`by-sa`, e resultado com `mature` (qualquer valor presente diferente de `false`, SEG-9-01) ou licença fora da lista descartado.
- **Repasse fechado ao cache**: `GET /dreams/openverse/:imageId/thumb` e `/image` só atendem um UUID validado que esteja no **cache da busca do mesmo usuário** nas últimas 24 h; id desconhecido, de outra pessoa, vencido ou malformado responde 404 sem chamar o cliente, para o repasse não virar proxy aberto. O servidor chama **só** `https://api.openverse.org/v1/images/<uuid>/thumb/` (com `full_size=true` na original), nunca a URL do provedor original; `redirect: 'error'`, `cache: 'no-store'`, `credentials: 'omit'`, timeout de 8 s e teto de 15 MiB. A resposta só passa se for PNG, JPEG ou WEBP pelos magic bytes, e sai com `nosniff`, `Cache-Control: no-store` e CSP `sandbox; default-src 'none'`.
- **Fila e cache**: fila global de **1 pedido por segundo** no processo, inclusive nas duas tentativas da queda; cache em memória de 200 buscas normalizadas por 24 h (e das imagens dessas buscas); 429 do Openverse vira 502 `rate_limited`. O cache some ao reiniciar.
- **Queda de resolução**: se `full_size=true` falhar ou redirecionar, a original cai para a miniatura grande (`compressed=false`) em **outra passagem da fila**, a rota marca `X-Dream-Image-Full-Size: 0` e a tela avisa "imagem em resolução menor" (R9-15).
- **Crédito**: guardado no sonho ou item (`credit_creator`, `credit_creator_url`, `credit_license`, `credit_license_version`, `credit_license_url`, `credit_landing_url` e `credit_source_id`), sempre **do cache do servidor**, nunca do navegador — o campo `credit` no multipart é recusado. Crédito vazio é aceito em CC0, exibido como "Domínio público (CC0)". O detalhe mostra "Foto: <autor> · <licença> · ver origem" com `target="_blank"` e `rel="noopener noreferrer"`, e o PNG leva o rodapé.
- **"Recursos online" desligado**: busca e repasse respondem **409 `invalid_state`** e nenhum cliente externo é chamado; a aba "Buscar online" vira o aviso "Busca de imagens desligada nos Ajustes". O que sai da máquina é o termo, a página, o UUID e o `User-Agent` `Cupula/0.0 (app local)` — nunca quem buscou, sonho, imagem enviada, cookie, `Referer` ou `Authorization`.

### Sino: revisitar e sugestão de realizado

Dois itens novos no horizonte de lembretes, sem job novo: `REMINDER_SOURCES` e `ITEM_TYPES` ganham `dream_revisit` e `dream_realized` (a coluna não tem `CHECK`).

- **`dream_revisit`**: `settings.dreams.revisit` é `off` (padrão), `monthly` ou `quarterly`. A última visita é gravada por `POST /dreams/visit`, chamado ao abrir qualquer quadro com debounce de uma vez por dia, na chave interna `dreams.lastVisitAt` (instante; fora do `settingsPatchSchema`). A ocorrência nasce às 09:00 locais do dia em que vence o intervalo (30 ou 90 dias depois da última visita, ou da ativação se nunca visitou) e visitar limpa a pendência. **`dream_revisit` é a exceção à janela de 30 dias do horizonte**: o coletor não descarta o dia devido que está além da janela, senão o trimestral avisaria um mês antes (R9-07).
- **`dream_realized`**: uma ocorrência por par (sonho, ligação cumprida), às 09:00 locais do dia seguinte ao cumprimento lido, com o texto "Você concluiu a meta '…'. Marcar '…' como realizado?". Em cúpula, o aviso é de **cada membro** que pode ler o sonho e a ligação (a ligação é pessoal: só de quem ligou). Realizar, dispensar ("Agora não", `suggestion_dismissed_at`), apagar o sonho ou a ligação, desligar a ligação e remover o membro limpam a pendência na hora.
- **Sugestão no cartão**: o sonho não realizado com ao menos uma ligação cumprida sai com `realizedSuggestion` e o cartão (biblioteca, mosaico e área livre) mostra "Marcar como realizado?" e "Agora não"; o app **nunca** marca sozinho.

### Início, busca, cúpula, menção, notas e roda da vida

- **Início**: `GET /dreams/today` alimenta o cartão "Do Quadro dos Sonhos", com o sonho do dia vindo do **quadro principal pessoal**, entre os não realizados com imagem ou frase; o `dreamOfDay` é determinístico por `(day, userId)` e o cartão troca à meia-noite, no fuso do usuário (a tela reagenda o refetch). Sem candidato, o cartão não aparece. Fica depois de `TodayTrip` em `pages.tsx`.
- **Busca e Ctrl+K**: `search.ts` indexa `dream` (título, frase, tags e horizonte em texto) e `dream_board` (nome); o `stillVisible` confere o escopo pelo papel, e itens soltos não entram. A paleta abre `/sonhos/sonho/<id>` e `/sonhos/quadros/<id>`.
- **Menção e notas**: o `@` das notas ganha o grupo "Sonhos" abaixo de "Pessoas"; o nó `dreamMention` (`dreamId`, `title` de uma linha) vira `links` com `relation = 'mentions'`. Nota pessoal menciona sonho pessoal do dono, nota de cúpula menciona sonho da mesma cúpula, e os outros casos respondem 400 sem gravar; `POST /links` recusa `mentions` com sonho. `PageAttached.dreams` lista os sonhos mencionados e o sonho de que a nota é a nota ligada. Criar pela tela usa o modelo embutido "Sonho" (Por que eu quero, Como vai ser, Primeiros passos); desligar não apaga a nota.
- **Roda da vida**: a rota real `GET /life-wheel` ganha `dreamCounts: { lifeAreaId, active, realized }[]` e cada área mostra "N sonhos", com link para `/sonhos/todos?area=<id>` — não existe página de área da vida (11.31). A contagem é do dono dos dados, coerente com a 2.14.
- **Atividade e desfazer**: tipos próprios (`dream*`), mais `goal_delete` e `travel_place_delete` para o retrato das ligações quando a meta ou o lugar é apagado (as entradas antigas `goal` continuam desfazendo). `dream_delete` guarda sonho, itens com geometria, ligações, tags e menções; `dream_board_delete` guarda o quadro, os itens e o principal anterior; `dream_board_layout` guarda a geometria anterior; `dream_transform` desfaz o alvo e a ligação e devolve o status anterior pelo `dreamTransformUndo`, tirando o alvo da busca.
- **Outras áreas**: `GET /goals/:id`, `GET /projects/:id`, `GET /travel/trips/:id` e `GET /travel/places` mostram "Do Quadro dos Sonhos: <título>" quando o leitor pode ler o sonho; o sonho dos lugares é lido em lote. Concluir meta, fechar projeto, terminar viagem e visitar lugar **não** escrevem no sonho: a sugestão é lida na hora e o sino vem do horizonte. Finanças só pela meta ou pela viagem, e o horizonte não vira evento na agenda.

### Exportar PNG

A exportação é **no navegador**, pelo Konva (`stage.toBlob({ pixelRatio })`); nada vai ao servidor e nenhum link é criado.

- **Quadro inteiro**: o retângulo que envolve todos os itens visíveis, com margem de 64 px e `pixelRatio` 3; acima de 8 000 px no maior lado, a razão cai até caber e a tela avisa.
- **Papel de parede**: 16:9 (3840 × 2160) ou 9:16 (2160 × 3840), com um retângulo de recorte de proporção travada, arrastável, com prévia.
- **Rodapé de crédito**: quando algum item **exportado** tem imagem do Openverse, uma faixa discreta no canto inferior traz "Imagens: <autor> (CC BY 4.0), …", corta em 3 créditos e "+N", e a lista completa vai num `.txt` ao lado quando há mais de 3. O crédito considera só o que cruza o recorte (R9-25) e a fonte diminui até o texto inteiro caber na largura (QA-9-06); CC0 não exige crédito, mas aparece se houver autor.
- **Arquivo**: `quadro-<nome-normalizado>-<AAAA-MM-DD>.png`, por link de download de `blob:`. No celular, a exportação usa o mesmo canvas, só leitura, com o recorte centralizado.

### API e fiação do servidor

`apps/server/src/routes/{dreams,dream-boards,dream-images}.ts`, registrados em `app.ts`; as estáticas (`/dreams/today`, `/dreams/realized`, `/dreams/order`, `/dreams/visit`, `/dreams/boards`, `/dreams/boards/order`, `/dreams/images/app-photos`, `/dreams/openverse`) entram antes das de `:id`. As rotas cobrem CRUD, impacto, ordem, imagem, realizar e levar de volta, copiar, ligações, transformar, dispensar, Trazer de Viagens, quadros (principal, fundo, itens, layout, mosaico e ordem), imagens (multipart, fotos do app, busca e repasse) e visita. Fora das rotas novas: `GET/PATCH /settings` com `dreams`, `GET /search` com `dream` e `dream_board`, `GET /dreams/today` na Início, `dream` nas quatro saídas, `GET /life-wheel` com `dreamCounts`, `GET /pages/:id/attached` com `dreams` e `GET /files/:id` ciente da referência de sonho, quadro e item. **Um multipart novo** (`POST /dreams/images`) entra na exceção estreita do `contentTypeGuard`.

Os contratos são `packages/contracts/src/dreams.ts`, com acréscimos em `reminders.ts`, `settings.ts`, `pages.ts`, `notes-doc.ts`, `goals.ts`, `projects.ts`, `travel.ts`, `life-wheel.ts`, `activity.ts`, `search.ts`, `common.ts` e `index.ts`. O cliente do front vive em `apps/web/src/api/dream-*.ts`, com as chaves `['dreams', …]` de 5.7; o layout invalida só `['dreams', 'boards', id]`, com atualização otimista, e transformar também `['goals']`, `['projects']` ou `['travel']`. A `fake-api` é fiel (principal idempotente, layout com revisão, progresso, sugestão e Openverse sem rede) e sustenta as telas: `/sonhos`, `/sonhos/quadros`, `/sonhos/quadros/:boardId`, `/sonhos/todos`, `/sonhos/realizados` e `/sonhos/sonho/:dreamId`, mais o cartão da Início, a paleta, o `@`, a roda e os Ajustes.

**A tela não recalcula**: horizonte, progresso, sugestão, contraste do véu, crédito, geometria presa nas faixas e o sonho do dia chegam prontos; a tela formata e desenha.

### Desempenho (números finais)

Medição em `docs/medicoes/fase-9.md` (seções 3, 4 e 6), cofre temporário com **1 000 sonhos, 50 quadros e 300 itens no quadro grande**, rotas por `app.request` (pilha real) e 50 leituras por variante:

| Cenário                                  | Meta do contrato | Linha de base | Código final |
| ---------------------------------------- | ---------------- | ------------- | ------------ |
| Quadro com 300 itens                     | p95 < 100 ms     | 21,39 ms      | **17,76 ms** |
| Biblioteca, primeira página              | p95 < 100 ms     | 17,60 ms      | **16,14 ms** |
| Biblioteca, página do meio pelo cursor   | p95 < 100 ms     | 17,46 ms      | **15,83 ms** |
| Layout de 300 itens                      | p95 < 80 ms      | 172,28 ms     | **44,39 ms** |
| Sonho do dia                             | p95 < 30 ms      | 10,33 ms      | **8,24 ms**  |
| Lista de 50 quadros (sem meta)           | —                | —             | 3,64 ms      |
| Detalhe de um sonho do quadro (sem meta) | —                | —             | 5,41 ms      |

As quatro metas passaram na rodada final, com folga de 1,8× no layout e de 3,6× a 6,2× nas demais. As correções foram o `PUT` do layout em lote (de 662 para 25 consultas), o quadro em **4 consultas de base** mais as leituras em lote por tipo de alvo (15 no cenário, contra 54), o `goals.readMany` em lote (de 4 consultas por meta para 4 no total), o sonho do dia em 3 consultas e a biblioteca com o mesmo número de consultas em qualquer página (16). O que cresce com o número de sonhos é só o tamanho da consulta deles, não a quantidade de idas ao banco.

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código (e o registro; a lista também está na 11.32 do contrato):

- **`konva` é 10.11.0 e `react-konva` é 19.3.2** (versões exatas, não `^10`/`^19`), e o par traz `its-fine`, `scheduler` e `react-reconciler` como dependências de execução; a 8 falava em "nada além do `react`".
- **`POST /dreams` aceita `pageId` na criação** e, com `boardId` e sem `cupolaId`, **herda o escopo do quadro** — a 5.1 só listava `pageId` no `PATCH` e o 2.14 exigia o `cupolaId` explícito (R9-01 e R9-18).
- **`DELETE /dreams/boards/:id` devolve `{ ok, mainBoardId }`** e a tela avisa qual quadro virou principal; o contrato dizia só "apaga com desfazer (promove o principal)" (R9-02).
- **Principal, teto de 50 quadros e ordem são por cúpula**, não por membro; o recorte da cúpula é `cupola_id` apenas. `PUT /dreams/boards/order` existe, embora a 5.3 não o listasse (R9-02).
- **Na cópia para o pessoal, a área da vida só vai junto quando o sonho é do próprio usuário**; a 2.12 não previa a área de outro membro (R9-12).
- **`dream_revisit` é a exceção à janela de 30 dias do horizonte**: a ocorrência nasce no dia devido, mesmo além da janela (R9-07).
- **A rota da roda da vida é `GET /life-wheel`**, não `/goals/life-wheel` como dizem a 2.16 e a 5.5 (R9-23).
- **A decisão 25 foi resolvida por construção**: "Pôr no quadro…" só oferece quadros do mesmo escopo, então o aviso de "foto pessoal em quadro de cúpula" nunca aparece; o caminho é "Copiar para…".
- **O repasse marca `X-Dream-Image-Full-Size: 0`** quando cai para a miniatura grande, e a tela avisa; o contrato descrevia o aviso sem dizer como o servidor o comunicava (R9-15).
- **"Transformar em" herda o título do sonho** (o diálogo não pede título), e **a imagem do sonho entra pelo detalhe**: não há campo de imagem no diálogo "Novo sonho".
- **A leitura do quadro não é literalmente "quatro consultas"**: são 4 de base (quadro, itens, sonhos com as relações e ligações) mais **uma leitura em lote por tipo de alvo ligado** — 5 de metas, 2 de projetos e 4 de viagens no cenário medido, 15 no total. O número é constante no número de sonhos (R9-22 parcial).

### Limitações conhecidas da fase 9

- **A capa trazida de Viagens e as fotos do app usam o arquivo original como miniatura** (R9-17, aceito). O servidor não reduz imagem: `POST /dreams/images` recebe o par já reduzido pelo navegador. Em "Trazer de Viagens" e em `appPhotos`, o `thumbFileId` é o próprio `fileId`, então a "miniatura" pode ter 2 560 px. Não quebra dado (os dois ids são válidos e a leitura continua pela referência e pelo papel), mas a grade do seletor e o cartão carregam a original. O desenho do par fica registrado no ADR 0017, e a correção é reduzir no navegador no próximo "trocar imagem".
- **A duplicação dos módulos puros entre domínio e front** (R9-19, aceito): `creditText`/`licenseLabel`/rodapé (`export-render.ts`), `veilAlpha` (`veil.tsx`), `horizonLabel` (`dream-format.tsx`) e a ordem do mosaico (`board-mosaic.tsx` e o `splice` do serviço) existem duas vezes, com o módulo de `packages/domain/src/dreams/` usado só em teste. Hoje são cópias literais; mover para `@cupula/contracts` mexeria em muitos imports fora da fase, e o risco é de divergência futura, não de comportamento atual.
- **"Quatro consultas" no quadro é o número de base**, não o total (R9-22 parcial): cada tipo de alvo ligado custa a sua leitura em lote. O N+1 dos lugares foi corrigido e o quadro caiu de 54 para 15; o literal do contrato não existe porque as leituras por tipo são o desenho do `readTargets`.
- **A busca de cúpula continua sendo por dono dos dados** (SEG-9-04): o membro não acha no Ctrl+K o sonho ou o quadro do outro, e o `stillVisible` já barra o apagado. É restrição funcional, não vazamento.
- **O dono do arquivo é quem envia ou copia** (SEG-9-03): em cúpula, o `editor` que envia é o dono da linha `files`, mesmo que o sonho seja de outro membro. A leitura continua pela referência viva e pelo papel; a divergência literal da 2.10 fica registrada no ADR 0017.
- **Poliglota depois dos 64 KiB** (SEG-9-02) continua passando como raster/octet-stream; a resposta é inerte (`nosniff`, CSP `sandbox`), o mesmo risco aceito das fases 1, 7 e 8. SEG-9-05 (query extra ignorada no repasse) e SEG-9-06 (apagar arquivo pela rota genérica só alcança quem enviou) também ficam como informativos aceitos.
- **A pilha local do Ctrl+Z não cobre "criar item"**: ela desfaz mover, girar, redimensionar, camada e apagar, e a criação de item solto entra pelo desfazer do servidor (aviso). O QA registrou como lacuna de escopo da rodada, embora a 2.3 liste criar e apagar na pilha.
- **O enquadramento inicial da área livre em 360 px é a transformação identidade**: quando os cartões nasceram na vista de 1280, o celular abre num trecho vazio até "Ajustar à tela" (ou a pinça). A visão é só leitura e não viola o contrato; ficou como sugestão do QA.
- **O sino não foi entregue dentro da rodada de QA**: a sugestão de realizado apareceu na hora no cartão e no detalhe, mas a ocorrência do sino é das 09:00 locais do dia seguinte ao cumprimento (2.13), coberta pelos testes de domínio. É a mesma limitação de relógio das fases anteriores.
- **Leitor de tela real, Firefox/Edge/Safari, papéis editor/leitor no navegador (até a 13.5), o arrastar do recorte da exportação com o mouse e o Openverse real** não foram exercitados, como nas fases anteriores; a matriz 404/403 é coberta pelos testes de rota e o Openverse, pelo fake.
- **O e2e e as baselines da fase 9 são da F7 e do Q**: `e2e/tests/sonhos.spec.ts` (jornada do critério de pronto, zero CSP, zero erro de console e zero requisição externa) e `99-regressao-visual-sonhos.spec.ts` (**36 baselines**: 9 telas × 2 temas × 1280 e 360 px).

## Início, busca, diário e revisão (fase 10)

Contrato em `docs/contratos/fase-10.md` (as 27 decisões do dono de 30/11/2026 estão na seção 11, as escolhas do contrato na 11.28, o aceite do protótipo na 11.29 e os ajustes da construção na 11.30); segurança em `docs/seguranca/fase-10.md`; revisão em `docs/revisao/fase-10.md`; números em `docs/medicoes/fase-10.md`; QA em `docs/qa/fase-10.md`. As decisões estruturais estão em `docs/adr/0018-diario-e-revisao-como-notas-pessoais.md`. **Nenhuma dependência nova** (o gráfico de humor, os números do "Meu ano" e o PNG usam SVG/canvas próprios, e o Open-Meteo é `fetch` nativo pelo `http.ts`), e a CSP não mudou.

**Diário e revisão são notas comuns; a data mora na tabela.** O dia é uma página da coleção "Diário" (modelo `b.journal`) e a semana é uma página da coleção "Revisões"; as coleções são páginas-mãe em `special_pages`. O que o calendário, a revisão e o "Meu ano" leem sem abrir o texto fica em `journal_days` e `weekly_reviews`. **Diário, revisão, foco, buscas recentes, frases, Início e clima são sempre pessoais**: não há papel de cúpula, e a fronteira é o guarda único `special-page-guard.ts`, usado pelo serviço de páginas, pelo vínculo de projeto e pela busca. O clima é repassado pelo servidor com hosts fixos, coordenadas arredondadas e interruptor.

### Modelo das 7 tabelas

A migração `0017_today.sql` cria as tabelas com `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`), os `CHECK` das listas fechadas e os índices parciais `deleted_at is null`, como nas fases anteriores. **Não há reconstrução de tabela nem coluna nova em tabela existente**; a última migração era a `0016_dreams`. `migrate.test.ts` aplica a `0017` sobre um banco com as migrações até a `0016` e dados de todas as áreas e confere contagens, ids, revisões, FKs e que nenhuma linha nova nasce; `export.test.ts` leva as seis tabelas pessoais, recusa escopo trocado e lista fechada, anula/descarta ligação órfã com aviso e reindexa, e confere que `weather_cache` fica fora.

- **`special_pages`** guarda `kind` (`journal` | `reviews`) e `page_id` (**NOT NULL**) → `pages`; o único `special_pages_kind_uq (user_id, kind)` entre vivos garante uma coleção de cada tipo. É organização, não a fonte da data: apagar a mãe e abrir o diário cria outra.
- **`journal_days`** guarda `day` (texto `AAAA-MM-DD`), `page_id` nulo enquanto a nota não existe, `mood` inteiro nulo com `CHECK` 1–5, `starred` (0/1) e `highlight` (≤ 280). O único `(user_id, day)` e os índices parciais `(user_id, starred)` e `(user_id, page_id)` sustentam o calendário e o "Meu ano".
- **`weekly_reviews`** guarda `week_start` (com `CHECK` de data real e `strftime('%w') = '1'`, sempre segunda), `status` (`done` | `skipped`), `page_id` nulo (o `CHECK` exige nulo em `skipped`), `answers_json`, `highlight` (≤ 500), `completed_at` e `revision`. O único `(user_id, week_start)` entre vivos impede duas revisões da mesma semana.
- **`task_focus`** guarda `task_id` → `tasks` e `week_start` (com o mesmo `CHECK` de segunda); o único `(user_id, task_id, week_start)` entre vivos impede a marca repetida e o índice `(user_id, week_start)` serve a lista e o teto.
- **`search_recents`** guarda `query` (até 200), `query_key` normalizado e `used_at`; o único `(user_id, query_key)` faz a busca repetida subir em vez de duplicar, e o índice `(user_id, used_at desc)` devolve as 10 últimas.
- **`quotes`** guarda `text` (500), `author` (120) nulo e `position`; o índice `(user_id, position)` entre vivos serve a ordem.
- **`weather_cache`** guarda `latitude`/`longitude` em **centésimos** (inteiros), `payload_json` e `fetched_at`, com o único `(user_id, latitude, longitude)`; **não tem `deleted_at`** e é a única tabela da fase **fora** da exportação e da importação — é cache autoconfigurado.

**Reuso sem esquema novo.** `settings` ganha as chaves `home`, `journal`, `review`, `quotes`, `weather` e `year`; `pages` continua sendo a nota; a atividade usa `journal_open`, `journal_star`, `review_complete`, `review_skip`, `task_focus` e `task_unfocus`; o sino usa `journal_daily` e `weekly_review` em `REMINDER_SOURCES`, sem job novo; a busca usa o índice da fase 1 e o tipo `page` ganha a marca `special`; a exportação leva as seis tabelas pessoais e o `settleTodayImport` corrige ligações órfãs.

### Serviços e regras puras

As regras puras vivem em `packages/domain/src/today/` e recebem fuso, `today` e limites por parâmetro: `week.ts` (`weekStartOf`, `weekRange`, `pendingWeek`, `weekNumber` ISO), `journal-title.ts` (título do dia e da semana, "Diário: 30 de novembro de 2026" e "Revisão: semana 48 (23 a 29 de nov. de 2026)"), `home-cards.ts` (`normalizeHomeCards`), `quotes.ts` (as 60 embutidas com autor e obra), `quote-of-day.ts` (`pick`, `hash(userId, dia) mod n`, estável no dia), `weather-codes.ts` (WMO → 9 condições) e `review-doc.ts` (o documento da nota da revisão). Nada aqui toca banco.

- **`special-pages.ts`**: `ensure(ctx, kind)`, idempotente; a coleção nasce no primeiro uso, com o título do dia/semana vindo de `journal-title.ts`.
- **`journal.ts`**: `open` (transação, cria a nota sob a coleção e liga a data; idempotente, inclusive sob concorrência, e a perdedora vai para a lixeira), `get`, `update` (humor/estrela/destaque; humor não registra atividade), `month` (calendário, com um `leftJoin` em `pages`), `summary` (painel "O dia": ocorrências visíveis da agenda, tarefas concluídas, hábitos marcados, gasto total e 5 maiores despesas, viagens começando/terminando e sonhos realizados).
- **`weekly-reviews.ts`**: `pending`, `summary`, `get`, `complete`, `skip` e o desfazer pelo retrato. `summary` monta os cinco passos: números da semana e da anterior (`previous`), dinheiro, metas/sonhos/viagens, humor de 7 dias e o foco que sobrou. `complete` roda numa transação: grava a linha, cria/atualiza a nota com `review-doc.ts`, aplica o foco da semana seguinte e registra a atividade; `skip` numa semana `done` responde 409.
- **`task-focus.ts`**: `list`, `mark`, `unmark` e `applyFocusWeek`; a marca é do membro (`user_id`), só tarefa aberta pode ser marcada (`requireOpen` no passo 5), concluir mantém a marca até o fim da semana, o teto duro é 50 e `applyFocusWeek` **une** o desejado às linhas existentes da semana-alvo. A resposta traz `count` e `myRole` (o papel do usuário na cúpula do projeto da tarefa, nulo na tarefa pessoal), resolvido em lote por `projectRolesOf`.
- **`year-summary.ts`**: `read(ctx, year)` agrega por área, mês e categoria; sonhos, viagens, metas, sequências, finanças, humor, notas e destaques (respostas "Destaque da semana" das revisões + dias com estrela **e** destaque não vazio). Aceita 2000 até o ano corrente; futuro é 400.
- **`life-area-panel.ts`**: `read(ctx, areaId)` devolve projetos (com status e progresso agregado no SQL), as 20 tarefas abertas mais próximas do prazo e as concluídas nos últimos 30 dias, metas, hábitos, sonhos, viagens, pessoas, notas ligadas (até 20) e 12 meses de Roda da Vida; área alheia ou apagada 404.
- **`home.ts`**: `finance(ctx)` (gasto do mês, orçamento, 3 categorias perto do limite e 3 vencimentos, sem pagar a visão geral inteira) e `goals(ctx)` (3 metas ativas mais próximas do prazo); sem conta/meta, `204`/lista vazia e o cartão some.
- **`quotes.ts`**: CRUD e `today(ctx)`, com o conjunto do dia = próprias + embutidas (se `settings.quotes.builtIn`), teto de 500 e reordenação numa transação.
- **`weather.ts`**: `searchPlaces` e `read`, com `WeatherClient` injetável (fake em `test-support/weather-fake.ts`); fila de 1 pedido por segundo por usuário na busca de cidade, cache de 50 buscas de cidade no processo, cache de 1 h em `weather_cache`, `stale`/`fetchedAt` na falha, `204` sem dado e cache servido com "Recursos online" desligado.
- **Ajustes em serviços existentes**: `search.ts` (filtros, `special`, recentes), `pages.ts` e `projects.ts` (o guarda), `tasks.ts` (`focusWeek` e `q`), `reminder-horizon.ts`/`reminders.ts` (duas fontes), `settings.ts` (seis chaves), `exporter.ts`/`vault.ts` (tabelas e `settleTodayImport`).
- **Cliente externo**: `external/open-meteo.ts` (`forecast(lat, lon, timeZone)` e `geocode(name)`), pelo `http.ts` (host fixo, sem redirect, timeout de 8 s, leitura de até 256 KiB, `User-Agent` do app).

### Início em grade, 15 cartões e "Editar Início"

- **Identificadores fechados** em `HOME_CARD_IDS`: `capture`, `journal`, `agenda`, `tasks`, `focus`, `habits`, `finance`, `goals`, `projects`, `people`, `trip`, `dream`, `weather`, `quote`, `reminders`. O padrão é a ordem da seção 1 do contrato, todos visíveis, guardado em `settings.home`.
- **Grade de três colunas** no computador (`md:grid-cols-3`), com a captura rápida ocupando a largura toda, e uma coluna em 360 px. A ordem do "Editar Início" é a de leitura (esquerda para a direita, de cima para baixo). O cartão que devolve `null` (vazio ou desligado) usa `empty:hidden`, então não reserva célula (QA-10-02).
- **Leitura tolerante**: id desconhecido é descartado, id que falta entra visível no fim (cartão de fase futura aparece sozinho) e repetido fica só o primeiro; "Restaurar padrão" volta aos 15. Testado no contrato e na tela.
- **"Editar Início"**: botão no cabeçalho e atalho dos Ajustes (`/?editar=inicio`, lido e limpo pela `HomePage`); cada cartão vira uma linha com alça de arrastar, interruptor "Mostrar" e "Mover para cima/baixo" por teclado, com anúncio em `aria-live`; "Concluir" grava de uma vez, "Cancelar" descarta; o modo de edição não carrega os dados dos cartões.
- **Cartões novos**: Diário de hoje (5 humores com desfazer, estrela, "Abrir diário"; marcar humor não cria a nota), Foco da semana (até 5, com "feita" e "+N"; a conclusão respeita o papel), Finanças do mês (gasto × orçamento, 3 categorias e 3 vencimentos; sem orçamento mostra só o gasto, e sem conta o cartão some), Metas em andamento (3 com prazo mais próximo e percentual), Clima (cidade, agora, mínima/máxima e 3 dias, "atualizado há X" quando velho) e Frase do dia (texto e autor, rodízio estável no dia).
- **Aviso "Revisão da semana pendente"**: faixa acima da grade, com "Fazer agora" e "Pular esta semana"; não entra em `settings.home` e não pode ser escondida enquanto a semana pendente não tem linha. O "Pular" oferece desfazer e restaura a pendência.

### Diário: nota comum + `journal_days`

- **Coleção "Diário"** criada no primeiro uso em `special_pages` (`kind = 'journal'`), com a página-mãe em Anotações. Se o usuário apagar a mãe, a próxima abertura cria outra; as notas existentes continuam onde estão.
- **Abrir um dia** (`POST /journal/:day/open`) é idempotente: cria a nota com o título longo e o modelo `b.journal` sob a coleção, liga em `journal_days.page_id` e devolve o `pageId`. Se a nota ligada foi para a lixeira, abrir cria outra e religa; restaurar a antiga **não** troca a ligação. Duas aberturas simultâneas devolvem a mesma nota e criam uma única coleção.
- **Datas**: `day` no fuso do usuário; futuro é 400 `journal_future_day`, passado sem limite. Renomear a nota é livre e não muda o dia.
- **Humor, estrela e destaque**: escala fechada `MOODS = [1,2,3,4,5]` (péssimo, ruim, ok, bom, ótimo), `PUT /journal/:day` grava na hora; humor não entra na atividade (ruído), estrela e destaque entram.
- **Painel "O dia"** (`GET /journal/:day/summary`) lê ao vivo a agenda visível, as tarefas concluídas, os hábitos marcados, o gasto e as 5 maiores despesas, as viagens começando/terminando e os sonhos realizados. Fica ao lado da nota em 1280 px e abaixo, recolhido, em 360 px. **"Inserir resumo"** cola no fim da nota um bloco de texto comum, montado no front pelo editor, com desfazer do editor — não há bloco especial nem dado vivo dentro da nota.
- **Calendário** (`/diario`, `GET /journal?month=`): grade com dias que têm nota, humor e estrela, navegação por setas e o atalho "Diário de hoje".

### Revisão em 5 passos e o retrato para desfazer

- **Semana fixa de segunda a domingo**, chave `weekStart` = segunda, no fuso do usuário, independente de `settings.calendar.weekStartsOn`. `:weekStart` que não é segunda responde 400 `review_invalid_week`; semana futura 400 `review_future_week`.
- **Pendência** (`GET /reviews/pending`): no domingo é a semana corrente; de segunda a sábado, a anterior. Só a mais recente fica pendente; as antigas não acumulam, mas podem ser feitas por `/revisao/:weekStart`.
- **Passos**: (1) a semana em números — tarefas concluídas, atrasadas no fim da semana, hábitos marcados sobre o esperado, eventos visíveis, humor médio e gráfico de 7 dias, com a diferença sobre a semana anterior (`previous`) quando há dado; (2) dinheiro — gasto da semana, do mês até domingo contra o orçado e 3 maiores despesas; (3) metas, sonhos e viagens — metas com check-in/progresso, sonhos que mudaram de status e viagens que começaram, terminaram ou estão a menos de 30 dias; (4) perguntas — uma caixa por pergunta dos Ajustes, com contador e teto de 10 000; (5) próxima semana — o foco que sobrou, "manter/soltar" um a um ou "manter todos", e a escolha de novas tarefas por busca no servidor.
- **Concluir** (`POST /reviews/:weekStart/complete`) roda numa transação: grava `weekly_reviews` (`done`), cria ou atualiza a nota da coleção "Revisões" com as respostas em seções e os números dos passos 1–3 como texto fixo, e aplica o foco escolhido na semana seguinte **unindo** ao que já estava marcado (teto de 50). **Pular** (`POST .../skip`) grava `skipped` sem nota; pular uma semana `done` responde 409.
- **Reabrir** uma semana `done` carrega as respostas; concluir de novo atualiza a mesma nota. Uma semana `skipped` pode ser feita depois e vira `done`.
- **Desfazer**: o retrato `reviewCompleteSnapshot` guarda a linha, a nota e o foco das duas semanas; desfazer apaga a linha, manda a nota criada para a lixeira (ou restaura a anterior) e reverte o foco; `reviewSkipSnapshot` apaga a linha do pulo. O QA-10-01 corrigiu o `sameJson` que bloqueava o desfazer da conclusão original depois de desfazer a reabertura.

### Foco da semana: `focusWeek` e `myRole`

`task_focus` é uma marca pessoal por tarefa e semana. `PUT /tasks/:id/focus { weekStart }` marca, `DELETE /tasks/:id/focus?weekStart=` desmarca e `GET /tasks/focus?weekStart=` lista (só tarefas que o usuário lê), com `count` e `myRole`. A lista de Tarefas ganhou o filtro "Foco da semana" e o selo "Foco"; o filtro usa o servidor (`GET /tasks?focusWeek=`) e a chave de cache considera `q` e `focusWeek`. Acima de 5 a tela avisa; o teto duro de 50 responde `focus_limit`. Concluir a tarefa mantém a marca até o fim da semana; apagar a tarefa esconde a marca nas leituras e o desfazer a traz de volta.

### Busca: filtros, grupos, recentes e `q` no `GET /tasks`

- **`GET /search`** aceita `lifeAreaId`, `from`/`to` (dias, sobre a atualização do item), `scope` (`all` | `personal` | id de cúpula) e `entityTypes`, limitado a `MAX_SEARCH_LIMIT` (50). O filtro de área vale para os tipos que têm área; os outros somem quando a área é pedida. Tarefa de projeto de cúpula resolve o escopo pelo projeto.
- **A `/busca`** agrupa por tipo na ordem notas, tarefas, eventos, projetos, metas, hábitos, pessoas, viagens, sonhos e finanças; cada grupo mostra 5 e "Ver mais" filtra pelo tipo. O resultado de página traz `special: 'journal' | 'review'` para o ícone. Em 360 os filtros abrem numa gaveta.
- **Diário e revisões** entram na busca normal como páginas pessoais; outro membro não as encontra.
- **Recentes** (`search_recents`): gravadas ao enviar a busca na `/busca` e ao escolher um resultado no Ctrl+K com texto digitado; `query_key` normalizado (NFKC/NFD sem acento, minúsculas, espaços colapsados), único por usuário, guarda as 10 últimas por uso, com `GET`, `DELETE` (limpar tudo) e `DELETE /:id`. Limpar apaga a linha de verdade.
- **Ctrl+K**: comandos "Diário de hoje", "Fazer revisão da semana" (pendente ou corrente), "Meu ano" e "Buscar em tudo" (`/busca?q=`, com `pinLast`, sempre na última linha quando há texto); as recentes aparecem com o campo vazio. **Nenhum atalho de tecla única novo**; a lupa da `/busca` fica na barra superior.
- **`GET /tasks`** ganhou `q` (FTS no título, termos normalizados, até 200 caracteres), usado pelo passo 5 da revisão e pelo filtro de foco.

### "Meu ano" e exportação PNG

`GET /year/:year` (2000 até o ano corrente; futuro 400) devolve o período de 1/jan a 31/dez ou até hoje: por área (tarefas concluídas, metas concluídas, dias de hábito, sonhos realizados, viagens feitas, projetos fechados e média da Roda da Vida); listas de sonhos, viagens e metas; as 3 maiores sequências de hábitos; finanças (receitas, despesas, saldo e 3 maiores categorias); humor por mês e distribuição 1–5; notas escritas (sem contar diário e revisões, que têm contagem própria: dias com diário e revisões feitas); e destaques em ordem de data. **Os totais do cabeçalho e do PNG somam as áreas**, então tarefa concluída sem área não entra no total (observação da QA, registrada). A exportação é no navegador: história **1080 × 1920** ou quadrada **2160 × 2160**, até 6 destaques, com a frase de abertura de `settings.year.titles`; sem link público e sem chamada ao servidor.

### Painel por área

`GET /life-areas/:id/panel` devolve, só com o que o usuário lê: projetos associados à área por ele (status e progresso), as 20 tarefas abertas mais próximas do prazo e as concluídas nos últimos 30 dias, metas, hábitos, sonhos, viagens, pessoas, as notas ligadas a qualquer desses itens (até 20, pelo `links`) e 12 meses de Roda da Vida. "Avaliar este mês" abre `/metas/roda-da-vida` com a área focada; a Roda ganhou "Ver área" em cada fatia e na lista. Finanças fica fora (lançamentos não têm área); área apagada ou de outro usuário 404.

### Lembretes do diário e da revisão

Duas fontes novas em `REMINDER_SOURCES`, sem job novo, na janela do horizonte existente e no fuso do usuário:

- **`journal_daily`**: com `settings.journal.reminder.enabled` (padrão desligado), uma ocorrência por dia no horário escolhido (padrão 21:00), só se o dia ainda não tem nota nem humor; abrir o diário ou marcar o humor limpa a pendência do dia. A entidade é o dia (`AAAA-MM-DD`).
- **`weekly_review`**: com `settings.review.reminder.enabled` (padrão ligado), no dia da semana e hora escolhidos (padrão domingo 18:00), só se a **semana pendente** daquele dia não tem linha; concluir ou pular limpa. A entidade é a segunda da semana pendente (`pendingWeek`), não `weekStartOf`.

### Clima e frases

- **Clima**: cidade escolhida à mão pela busca do próprio Open-Meteo (`GET /weather/places?q=`, 2 a 80 caracteres, 503 `online_disabled` com o interruptor desligado); previsão (`GET /weather`) com coordenadas a 2 casas e o fuso da cidade; 9 condições fechadas; cache de 1 h em `weather_cache` com `stale`/`fetchedAt`; sem dado, `204` e o cartão some; com o interruptor desligado, o cache é servido marcado `stale` e nenhum cliente é chamado. Hosts fixos, sem redirect, timeout, teto de leitura e fila de 1/s por usuário na busca de cidade.
- **Frases**: 60 embutidas em domínio público, com autor e obra (`today/quotes.ts`), mais as próprias em `quotes` (teto de 500, texto 500, autor 120, CRUD e ordem nos Ajustes); o conjunto do dia é próprias + embutidas (se `settings.quotes.builtIn`) e a escolhida é `hash(userId, dia) mod n`, estável no dia e trocando à meia-noite do fuso. Sem nenhuma frase, o cartão some.

### API e fiação do servidor

`apps/server/src/routes/{journal,reviews,focus,year,life-area-panel,home,quotes,weather}.ts`, registrados em `app.ts`, mais os acréscimos em `search.ts`, `tasks.ts` e `pages.ts`; as estáticas (`/journal` com `month`, `/reviews/pending`, `/tasks/focus`, `/quotes/today`, `/search/recents`) entram antes das de `:id`. As rotas cobrem diário (mês, dia, abrir, humor/estrela, resumo), revisão (pendente, lista por ano, detalhe, resumo, concluir, pular), foco (listar, marcar, desmarcar), ano, painel por área, cartões da Início, frases e clima. Fora das rotas novas: `GET /search` com filtros e `special`, `GET /tasks` com `q` e `focusWeek`, `GET/PATCH /settings` com as seis chaves, o `GET /year` e o `GET /life-areas/:id/panel`.

Os contratos são `packages/contracts/src/today.ts`, com acréscimos em `settings.ts`, `search.ts`, `tasks.ts`, `reminders.ts`, `activity.ts`, `notes.ts` e `index.ts`; o `LIMITS` ganhou `focusPerWeek` 50, `quotes` 500, `quoteText` 500, `quoteAuthor` 120, `journalHighlight` 280, `reviewHighlight` 500, `reviewQuestions` 8, `reviewQuestion` 120, `reviewAnswer` 10 000 e `searchRecents` 10. O cliente do front vive em `apps/web/src/api/{journal,reviews,focus,year,life-area-panel,home,quotes,weather}.ts`, com React Query, chaves por módulo e invalidação cruzada (concluir revisão invalida foco; diário invalida Início e sino); a `fake-api` é fiel, inclusive à pendência pelo relógio do fake, e sustenta `/diario`, `/diario/:day`, `/revisao`, `/revisao/:weekStart`, `/meu-ano/:ano`, `/areas/:id` e `/busca`.

**A tela não recalcula**: os números da semana, do ano, do painel da área e dos cartões chegam prontos; a tela formata, desenha o SVG/canvas e trata teclado, celular e leitor de tela.

### Desempenho (números finais)

Medição em `docs/medicoes/fase-10.md` (seções 3, 4 e 6), cofre temporário semeado pelo domínio com **5 anos, 1 800 dias de diário, 260 revisões, 20 080 tarefas, 30 000 lançamentos e 52 907 documentos de busca**, leitura pelo serviço em processo novo e 40–50 amostras por cenário (as duas rodadas concordam):

| Cenário                      | Meta do contrato | Código final (p95, pior rodada) |
| ---------------------------- | ---------------- | ------------------------------- |
| Início inteira (15 leituras) | < 150 ms         | **58,54 ms**                    |
| `journal.summary` (o dia)    | < 50 ms          | **5,97 ms**                     |
| `weeklyReviews.summary`      | < 80 ms          | **62,18 ms**                    |
| `yearSummary.read`           | < 300 ms         | **47,56 ms**                    |
| `lifeAreaPanel.read`         | < 100 ms         | **26,24 ms**                    |
| `search` com filtros         | < 100 ms         | **28,17 ms**                    |

As seis metas passaram. As correções antes/depois estão na seção 5 das medições: busca agrupada por tipo (R10-15), papel do usuário no foco em lote (R10-23), atrasadas em `NOT EXISTS` numa varredura só, resumo do dia sem join das conclusões, progresso da área agregado no SQL e finanças do mês sem a visão geral inteira.

### Divergências entre o contrato e o código

Onde os dois divergem, vale o código (e o registro; a lista também está na 11.30 do contrato):

- **`GET /reviews` exige `year`** e **`GET /journal` exige `month`**; a 5.1/5.2 mostrava as rotas sem dizer que o parâmetro é obrigatório.
- **`settings.year.titles`** guarda a frase de abertura do "Meu ano": anos de 2000 até o corrente + 1, texto de 1 a 120 caracteres, até 50 anos, e `null` apaga o ano. A 11.29 criou o campo; a 2.8 não o listava.
- **`ReviewSummary.previous`** (tarefas concluídas, atrasadas, hábitos, eventos e gasto da semana anterior, ou `null`) alimenta a comparação do passo 1; a 2.6 descrevia só a semana atual.
- **`GET /tasks` aceita `focusWeek` e `q`** (FTS no título, até 200 caracteres), e **`GET /tasks/focus` traz `myRole`**; a 2.7/5.2 não listava `q` nem o papel, e o front precisava de um `GET /projects/:id` por linha.
- **Pular semana já concluída responde 409** e a nota continua a mesma; a 2.6 dizia só "pular grava `skipped` sem nota" (R10-05).
- **O foco da semana seguinte é unido, não substituído**, ao concluir a revisão, com teto de 50; a 2.6/2.7 não previa o que já estava marcado (R10-08).
- **`taskFocus.carryOver` foi removido**: não tinha rota nem chamada de produção e o `entityId` da atividade não era o id inserido (R10-22).
- **`weather_cache` fica fora da importação** (além da exportação); a 3.3 dizia só "fora do backup e da exportação" (SEG-10-03).
- **A nota especial só vira de cúpula pelo vínculo de projeto** (`POST`/`PATCH /projects` com `pageId`), e isso é recusado com 400 `special_page_personal`; o `PATCH /pages/:id` com `cupolaId` que a 2.10 citava não existe na API (SEG-10-01/02).
- **O total do "Meu ano" soma só por área**: a tarefa concluída sem área fica fora do cabeçalho e do PNG; a 2.8 só define números por área e a QA registrou a observação.
- **A entrega do sino no horário exato não foi observada na QA**; o horizonte e as limpezas são cobertos por teste de domínio, o mesmo limite de relógio das fases anteriores.

### Limitações conhecidas da fase 10

- **R10-16 (foco "manter" como padrão)**: quem conclui sem passar pelo passo 5 mantém o foco não feito, e reabrir uma semana antiga e concluir de novo reaplica as escolhas à semana seguinte daquela semana. Depois de R10-08 a conclusão não apaga mais o que já estava marcado; o que resta é UX (exigir escolha explícita ou mostrar o foco já marcado), desfazível pelo histórico.
- **R10-22 parcial**: `PageUpdateServiceInput.cupolaId`/`PageMoveServiceInput.cupolaId` continuam sem rota (código alcançável só pelo serviço) e o número da semana ISO existe em cinco cópias (domínio e front), hoje concordantes; mover para `@cupula/contracts` atravessa pistas.
- **Seletor de nota do projeto**: o `link-targets` ainda lista a nota de diário, de revisão e a página-mãe, e a escolha só é recusada no salvamento, com `special_page_personal`; o guarda garante a regra, mas o filtro no seletor seria melhor UX e fica para uma fase futura.
- **SEG-10-04**: o cache de 50 buscas de cidade é do processo e global; com dois usuários, um pode despejar as buscas do outro. É cache, sem vazamento; o teto por usuário fica para a 13.5.
- **O total do "Meu ano" soma só por área** e a tarefa sem área fica fora do total (QA); decidir se o total deve incluir as sem área é produto, não defeito.
- **O sino não foi entregue dentro da rodada de QA no horário exato**: a prova foi o horizonte depois do tick e a limpeza ao abrir o diário; a cadência real não foi esperada.
- **A busca repete o título no trecho** quando o item não tem trecho próprio (cosmético, vem do contrato de resultado) e o mural de lembretes do horizonte fica alto com uma ocorrência por dia (desenho para uma fase futura).
- **O "sonhando" do painel da área** aparece em gerúndio no cartão de Sonhos, diferente do resto do app (cosmético).
- **Leitor de tela real, Firefox/Edge/Safari, papéis editor/leitor no navegador (até a 13.5), o arrastar do recorte da exportação e o Open-Meteo real** não foram exercitados; a acessibilidade foi conferida por árvore ARIA, papéis, nomes e teclado, a matriz 404/403 é coberta por teste de rota e o clima, pelo fake.
- **O e2e e as baselines da fase 10 são da F6 e do Q**: `e2e/tests/hoje.spec.ts` (jornada do critério de pronto, zero CSP, zero erro de console e zero requisição externa) e `100-regressao-visual-hoje.spec.ts` (**36 baselines**: 9 telas × 2 temas × 1280 e 360 px), com 28 baselines antigas regravadas pela Início em grade, pelas seções novas dos Ajustes, pelas atividades novas, pela lupa e pelo filtro de foco.

## Servidor MCP (fase 11)

Contrato em `docs/contratos/fase-11.md` (as decisões do dono estão na seção 11.1, as escolhas do contrato na 11.2 e o ajuste do fechamento na 2.1); segurança em `docs/seguranca/fase-11.md`; a revisão de fim de fase está nos comentários do PR #41 (rodadas R3 a R5); as decisões estruturais estão no ADR 0019. O QA no Chrome com o Claude Code conectado ainda está pendente, e a fase segue em fechamento.

**O MCP é a única porta de IA do app.** Não há chat, chave de API nem modelo dentro da Cúpula (decisão 22). A IA do usuário entra pelo servidor MCP, que chama os mesmos serviços de domínio da interface, passa pelo mesmo portão e grava nos mesmos registros.

### Fluxo de uma chamada

**Ponte ou HTTP → rota → autenticação → portão → ferramenta → pedido ou efeito → registro.**

1. **Entrada.** O Claude Desktop fala com a ponte `scripts/mcp-ponte.ts` (stdio), que repassa cada linha JSON-RPC como `POST /mcp` com `Authorization: Bearer`. O Claude Code fala com a rota por HTTP direto.
2. **Rota** (`apps/server/src/routes/mcp.ts`). Antes de tudo, o token é contado no limite de falhas, pelo SHA-256. Depois: o token precisa ter o formato `cmcp_` (um token com formato inválido ou na query string vira falha); com o cofre selado a resposta é `-32001`, mesmo para um token bem formado e desconhecido; o token é procurado pelo hash e marca `last_used_at` no máximo uma vez por minuto; com as sessões do dono bloqueadas, `-32002`; `tools/list` e `tools/call` com a IA desligada, `-32003`.
3. **SDK.** O `McpServer` do SDK oficial despacha `tools/list` e `tools/call` pelo transporte Web Standard, sem estado de sessão e com resposta em JSON.
4. **Portão** (`packages/domain/src/services/mcp-gate.ts`). Confere cofre e sessão (`Vault.hasUsableSession`, que não renova nada), o interruptor do módulo da ferramenta e o limite de 120 chamadas por minuto por cliente. `tools/list` também conta.
5. **Ferramenta** (`packages/domain/src/mcp/tools.ts`, `callMcpTool`). Confere se a ferramenta existe e se o módulo está ligado, depois o escopo do cliente (`-32006`) e a validação dos argumentos com zod (`-32602`). Só então chama `run`.
6. **Pedido ou efeito.** Leitura responde na hora, com no máximo 50 itens por lista. Escrita de baixo risco chama o serviço. Apagar e mandar ao Google não executam: criam um pedido em `mcp_approvals` e a ferramenta responde "aguardando aprovação" com o id. A aprovação, pela rota `/api/v1/ai/approvals/:id/approve` (sessão e CSRF, sem senha), executa com o papel atual do dono.
7. **Registro.** Escrita bem-sucedida entra no `activity_log` como "MCP · nome do cliente", com o desfazer. Leitura, recusa e falha entram em `mcp_access_log`.

### Modelo das 3 tabelas

A migração `packages/db/drizzle/0018_mcp.sql` cria as tabelas com `baseColumns()` (o registro usa só parte delas, ver abaixo), os `CHECK` das listas fechadas e os índices descritos abaixo. A última migração anterior era a `0017_today.sql`.

- **`mcp_clients`** guarda `name` (1 a 60), `token_hash` (único, SHA-256 do token), `scope` (`read` por padrão ou `write`), `last_used_at` e `revoked_at`. Nunca guarda o token. O índice de `user_id` serve a lista do dono.
- **`mcp_approvals`** guarda `client_id`, `tool`, `args_json` (os argumentos validados), `summary` (o texto que o pedido mostra), `status` (`pending`, `approved`, `rejected`, `expired`, `executed` ou `failed`), `result_json`, `expires_at` (24 horas), `decided_at`. Os índices `(user_id, status)` e o parcial de pendentes por vencimento sustentam a aba de pedidos e o job de expiração.
- **`mcp_access_log`** guarda `client_id`, `tool`, `entity_type`, `entity_ids_json` (até 50 ids), `outcome` (`ok`, `denied` ou `error`) e `created_at`. Usa só parte das colunas-base (`id`, `user_id` e `created_at`): não tem `updated_at` nem `deleted_at`. Os índices `(user_id, client_id, created_at)` e `created_at` sustentam a tela de Atividade e a purga.

As três tabelas ficam **fora da exportação em claro** (`EXPORT_EXCLUDED_TABLES` e `IMPORT_EXCLUDED_TABLES` em `packages/domain/src/services/exporter.ts`; `NOT_EXPORTED_TABLES` em `packages/db/src/export.ts` também as deixa de fora de `listTables`). Elas entram no backup cifrado, que copia o banco inteiro com `VACUUM INTO` (`packages/db/src/backup.ts`). Importar numa pasta nova começa sem clientes, pedidos nem registro.

Jobs: `mcpExpireApprovals` a cada 5 minutos marca os pedidos vencidos como `expired`; `mcpPurge` uma vez por dia apaga o registro de acesso e os pedidos finais com mais de 90 dias.

### Prévia de aprovação

`packages/domain/src/mcp/approval-preview.ts` monta a prévia para `criar_evento` e `editar_evento`. As outras ferramentas de aprovação (apagar nota, tarefa e evento) mostram só o resumo do pedido.

- A prévia tem campos fechados (`MCP_APPROVAL_PREVIEW_KEYS`): título, calendário, ocorrência, início, fim, dia inteiro, fuso, local, descrição, repetição e lembretes. Quando o calendário de destino é ligado ao Google, o nome sai com "(Google)", e o campo de calendário mostra a troca de origem e de destino.
- Em `editar_evento`, a prévia mostra o **evento resultante inteiro**. Os campos que mudam em relação ao estado atual recebem `changed`, e o cartão marca como "novo".
- **Ocorrência de série.** Quando o pedido traz `ocorrencia`, a prévia parte do instante dessa ocorrência, com a duração da série e a exceção já existente aplicada (`findLiveException` e `applyExceptionRow`). O campo "Ocorrência" mostra a data e a hora, ou só a data no dia inteiro. Repetição, lembretes ou troca de calendário numa ocorrência são recusados já no pedido (`-32602`), e a série inteira fica fora do MCP.
- Um campo de texto com caractere invisível indevido é recusado antes da prévia (`hidden-text.ts`). A prévia também limpa o que sobra de um texto que veio do banco, e troca tabulação por espaço.

### Limites (`MCP_LIMITS` e constantes da rota)

| Limite                                    | Valor                                                                                                            | Onde                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Clientes ativos por usuário               | 10                                                                                                               | `packages/contracts/src/mcp.ts`            |
| Pedidos pendentes por cliente             | 20                                                                                                               | `MCP_LIMITS.maxPendingApprovalsPerClient`  |
| Chamadas por minuto por cliente           | 120 (janela de 60 s)                                                                                             | `MCP_LIMITS.callsPerMinute`, `mcp-gate.ts` |
| Itens por resposta                        | 50                                                                                                               | `MCP_LIMITS.maxItemsPerResponse`           |
| Texto de nota por item                    | 8.000 caracteres, com aviso de corte                                                                             | `MCP_LIMITS.maxNoteChars`                  |
| Texto escrito por chamada                 | 64 KiB                                                                                                           | `MCP_LIMITS.maxWriteBytes`                 |
| Corpo da requisição em `/mcp`             | 256 KiB                                                                                                          | `MCP_LIMITS.maxBodyBytes`                  |
| Validade do pedido                        | 24 h                                                                                                             | `MCP_LIMITS.approvalTtlMs`                 |
| Retenção do registro e dos pedidos finais | 90 dias                                                                                                          | `MCP_LIMITS.retentionDays`                 |
| Falhas de autenticação por token          | mais de 20 por minuto: bloqueio de 60 s só para o token (chave: SHA-256)                                         | `routes/mcp.ts`                            |
| Falhas de autenticação somadas            | mais de 200 por minuto: bloqueio de 60 s para todos, com exceção para tokens que autenticaram nos últimos 10 min | `routes/mcp.ts`                            |
| Gravação de `last_used_at`                | no máximo uma vez por minuto                                                                                     | `mcp-clients.ts`                           |

### Registro de acesso

`mcp_access_log` guarda **leituras, recusas e falhas**, sem conteúdo: a ferramenta, o tipo e os ids lidos (até 50), e o desfecho (`ok`, `denied` ou `error`). Recusa por escopo, por papel, por módulo desligado por id ou por item de outro usuário entra como `denied`; argumento inválido e falha interna entram como `error`.

**Escrita bem-sucedida não entra nele.** Ela já está no `activity_log`, com o nome do cliente e o desfazer. Por isso a tela de Atividade junta as duas fontes. Os bloqueios do portão (cofre, sessão, interruptor geral e limite por minuto) acontecem antes da ferramenta e **não** são gravados no registro. Ferramenta inexistente ou de módulo desligado (`-32007`) também não entra, porque a checagem para antes do registro.

### Limitações conhecidas da fase 11

- **RRULE crua no cartão de aprovação.** Quando a repetição vem da série, o cartão mostra o texto da regra como ela está guardada, e não uma frase em português.
- **Textos fixos no domínio, fora do i18n.** A prévia usa "Sim", "Não", "Sem repetição", "Sem lembretes" e "min antes" como constantes de `approval-preview.ts`. Eles não passam pelo `packages/i18n`.
- **Texto da tela de Pessoas incompleto.** A descrição de Pessoas em `packages/i18n/src/locales/pt-BR.ts` (`ai.settings.modules.items.people.description`) não cita apelido nem "como nos conhecemos", que a IA lê. A correção é de código e fica para depois.
- **`tools/list` em lote com a IA desligada** devolve lista vazia, e não o erro `-32003` que a chamada única devolve. A rota só checa o interruptor quando o método é `tools/list` ou `tools/call` no corpo único.
- **`buscar` pode devolver menos itens que o limite de 50.** A ferramenta pede ao serviço de busca até `limite` resultados e só depois filtra por módulo ligado, página protegida e pessoa. O que sai do filtro não é reposto.
- **`ver_agenda` faz um `events.get` por item** da resposta, para saber se o evento repete. São até 50 leituras extras por chamada; o custo não foi medido.
- **Ocorrência de dia inteiro num dia de 23 horas.** Num dia de 23 horas (horário de verão), a prévia pode mostrar o Fim um dia depois. É só a exibição: o que vai ao Google sai certo. A correção exigiria a linha completa do evento e o instante "agora", que a prévia não tem.
- **Rótulo de ocorrência de dia inteiro com outro fuso.** Quando o pedido traz `fuso` diferente do da série, o rótulo mostra a data no fuso do pedido, e não no da série.
- **Ocorrência fora da regra.** A prévia mostra valores para uma ocorrência que não está na regra da série, mas a aprovação falha. A revisão (R4) aceitou esse limite.
- **Pedidos de série já pendentes** com lembretes ou repetição falham ao aprovar, com a mensagem nova (R4, limite aceito).
- **Notificações antigas na revogação.** A revogação marca como lidas as notificações que apontam para o pedido pelo link `/ia/pedidos?pedido=<id>`. Notificações criadas antes desse link, sem o id, não são marcadas.
- **O link `/ia/pedidos?pedido=<id>` abre a lista, mas não destaca o pedido.** A tela de Pedidos não lê o parâmetro.
- **Canal invisível de baixa capacidade.** ZWNJ e hífen suave entre letras, e ZWJ entre pictogramas, continuam permitidos no que vai ao Google (eventos). Nos textos locais não há checagem. A capacidade não foi medida. Ver o ADR 0019, "Riscos aceitos".
- **Teste de tempo instável.** `recurrence.test.ts`, "SEG-2-01", tem limite de 25 ms. Sob a carga da suíte completa, falhou na rodada R5; isolado, passou 71 de 71.
- **Subida pelas páginas de cima.** A checagem de diário, revisão, pessoa, viagem e sonho sobe pelas páginas de cima com uma consulta por item. No SQLite local é aceitável; na troca para Postgres deve virar uma consulta em lote. O custo não foi medido.
- **Cúpula compartilhada.** Uma página especial de outro membro, dentro de uma página de cúpula, não foi testada. Hoje uma página de cúpula não tem filhas, então o caso não acontece. Ele volta a valer na fase 12.
- **Clique duplo pela rota.** Quem conta as execuções é o teste de domínio. O teste de rota não prova a contagem sozinho (`docs/seguranca/fase-11.md`, "Limites conhecidos").
- **Testes de exceção de middleware e de ferramenta** cobrem os casos da seção 6.2 do contrato, mas nem todas as defesas têm mutação própria. O mapa completo está em `docs/seguranca/fase-11.md`.
- **Cliente real não conferido.** O QA no Chrome com o Claude Code e o Claude Desktop conectados de verdade ainda não foi feito; os testes usam o servidor em memória e a ponte contra um servidor falso.

### Divergências entre o contrato e o código

- **Endereço da ponte** (contrato 2.1). O contrato dizia `http://127.0.0.1:<CUPULA_PORT>/mcp`. O código lê a URL completa de `CUPULA_MCP_URL`, com padrão `http://127.0.0.1:4317/mcp`. Corrigido no contrato com o "Ajuste do fechamento (09/12/2026)".
- **Token da ponte** (contrato 1). O contrato 1 cita só `CUPULA_MCP_TOKEN`, mas a 2.2 já prevê `CUPULA_MCP_TOKEN_FILE`. Não há divergência, só texto incompleto na seção 1.
- **Módulo desligado** (contrato 5.3). O contrato lista `-32004` para módulo desligado. Ao chamar diretamente uma ferramenta de módulo desligado, o código responde `-32007` ("Ferramenta não encontrada ou desligada nas Configurações"), e o `-32004` vale para item protegido por id (contrato 2.8).

### Configuração da ponte

| Variável                | Padrão                      | Para que serve                                                                                          |
| ----------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `CUPULA_MCP_TOKEN`      | sem padrão                  | Token começado em `cmcp_`, seguido de 43 caracteres base64url. Obrigatória sem `CUPULA_MCP_TOKEN_FILE`. |
| `CUPULA_MCP_TOKEN_FILE` | sem padrão                  | Caminho de um arquivo com o token; quando definida, vale no lugar de `CUPULA_MCP_TOKEN`.                |
| `CUPULA_MCP_URL`        | `http://127.0.0.1:4317/mcp` | URL completa da rota; aceita só `http`, os hosts `127.0.0.1` e `cupula.localhost` e o caminho `/mcp`.   |
| `CUPULA_MCP_TIMEOUT_MS` | `60000`                     | Espera máxima por resposta; acima de `600000` ou inválido volta ao padrão.                              |

Erros de conexão viram erro JSON-RPC `-32000` com a mensagem da ponte. Um `401` do servidor vira "Token inválido ou revogado". Resposta acima de 8 MiB é recusada.

## Desenvolvimento

- `npm run dev` sobe o servidor e o Vite; abra `http://cupula.localhost:5173`. O proxy reescreve `Host` para `cupula.localhost:<porta da API>` e só troca o `Origin` do próprio front.
- `.npmrc` tem `ignore-scripts=true`: nenhum pacote roda script na instalação. Os nativos (`better-sqlite3-multiple-ciphers`, `@node-rs/argon2`, `esbuild`) vêm pré-compilados.
- Depois de clonar, rode uma vez `npm run prepare` para ativar o hook de commit (`.githooks/pre-commit`): varredura de segredos e Prettier nos arquivos em stage.
