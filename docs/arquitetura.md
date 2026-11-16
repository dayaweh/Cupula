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

## Desenvolvimento

- `npm run dev` sobe o servidor e o Vite; abra `http://cupula.localhost:5173`. O proxy reescreve `Host` para `cupula.localhost:<porta da API>` e só troca o `Origin` do próprio front.
- `.npmrc` tem `ignore-scripts=true`: nenhum pacote roda script na instalação. Os nativos (`better-sqlite3-multiple-ciphers`, `@node-rs/argon2`, `esbuild`) vêm pré-compilados.
- Depois de clonar, rode uma vez `npm run prepare` para ativar o hook de varredura de segredos (`.githooks/pre-commit`).
