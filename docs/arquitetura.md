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
- Editar "só este" e "este e os próximos" numa série que já existe no Google depende do **spike P0** (formato do id de instância, `409 duplicate`, `If-Match`, `EXDATE` em UTC). Enquanto o spike não for feito na conta real: o formato é o documentado pelo Google, o fallback autônomo cobre `404`/`410`/`400`, e "este e os próximos" numa série importada é o caminho mais frágil da fase — se o P0 reprovar, ele passa a responder `409` com mensagem, sem mudar o modelo.

Abertas ou adiadas depois das três auditorias (revisão, segurança e QA), no código do fechamento da fase (commit `ae5903c`), registradas para quem fechar a fase:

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
- **Spike P0 pendente.** Falta confirmar, na conta real e num calendário de teste: `PATCH` direto no id de instância, `409 duplicate` do `iCalUID` (corpo do erro), `If-Match`/`412` em `PATCH`/`DELETE` e `EXDATE` em UTC. O resultado deve entrar em `docs/seguranca/fase-3.md` ou num anexo do ADR 0011; se o formato de instância reprovar, `this`/`following` em série do Google viram `409` com mensagem, como já previsto.

## Desenvolvimento

- `npm run dev` sobe o servidor e o Vite; abra `http://cupula.localhost:5173`. O proxy reescreve `Host` para `cupula.localhost:<porta da API>` e só troca o `Origin` do próprio front.
- `.npmrc` tem `ignore-scripts=true`: nenhum pacote roda script na instalação. Os nativos (`better-sqlite3-multiple-ciphers`, `@node-rs/argon2`, `esbuild`) vêm pré-compilados.
- Depois de clonar, rode uma vez `npm run prepare` para ativar o hook de varredura de segredos (`.githooks/pre-commit`).
