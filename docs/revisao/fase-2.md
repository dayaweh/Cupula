# Revisão de código — Fase 2 (Calendário, tarefas e rotinas)

Data: 15/11/2026. Escopo: tudo o que entrou na fase 2 — pacotes `contracts` (agenda, calendário, eventos, tarefas, rotinas, lembretes, settings, páginas), `db` (esquema da agenda e migrações 0006/0007), `domain` (recorrência, tempo, calendários, eventos e ocorrências, tarefas, rotinas, agenda e provedores, horizonte de lembretes, ajustes em lembretes/páginas/settings, registro de entidades e jobs), `server` (rotas de calendários, eventos, agenda, tarefas, rotinas, `pages/:id/attached` e ajustes em core/pages/segurança) e `web` (`api/*` da agenda e `pages/calendar/*`, além do que a pista E5 fechou em `pages/home/*`, `pages/pages.tsx`, `shell/command-menu.tsx` e `pages/notes/page-view.tsx`), com o contrato `docs/contratos/fase-2.md` como referência. A auditoria de segurança da fase fica em `docs/seguranca/fase-2.md` (não existe ainda; ver REV-2-18); aqui o foco é correção, contrato, acoplamento, acessibilidade e desempenho, e só se registra problema de segurança quando ele nasce de um defeito de correção.

Base: `298256a` (o commit do contrato) até `30f04d5` (`feat(web): Inicio com agenda de hoje e integracoes de tela (fase 2, E5)`). Enquanto esta revisão rodava, a pista E5 commitou `30f04d5` (antes disso o trabalho estava no diretório de trabalho); o código lido de `pages/home/*`, `pages/pages.tsx`, `shell/command-menu.tsx` e `pages/notes/page-view.tsx` é o de `30f04d5`. Nenhum arquivo do repositório foi alterado por esta revisão além deste relatório; os testes rápidos usaram `os.tmpdir()` por meio de `openVault()` e o arquivo temporário foi removido ao fim.

Legenda de estado: **confirmado** (reproduzido em teste rápido ou verificado no plano de consulta), **provável** (verificado por leitura, sem reprodução), **sugestão** (melhoria, não defeito).

## 1. Resumo

Veredito: **não atende ao critério de pronto da fase 2 enquanto REV-2-01 e REV-2-02 estiverem abertos.** O caminho de dados da agenda está completo e bem testado no domínio — série + exceções sem instância materializada, três escopos com divisão de série e `COUNT` recalculado, recorrência rolante de tarefa, rotina com marcação por dia, feed único com provedores, horizonte de lembretes idempotente e poda. A divisão com `COUNT` foi conferida em teste rápido e fecha a conta (5 ocorrências viram 2 + 3).

O problema é de **tela ligada à API**: (a) editar "só este" pelo diálogo manda `pageId` e `reminderMinutes` no corpo, que o serviço recusa por serem campos da série — o caminho principal do critério de pronto ("editar 'só este'") responde `400` sempre; (b) num cofre novo **não existe calendário nenhum**, `ensureDefault` e o hook de criação de calendário não são chamados por ninguém, e o diálogo recusa criar evento sem calendário — ou seja, o primeiro uso não cria evento nenhum. Os testes de tela passam porque o `fake-api` aceita o que o servidor recusa e não sobe a revisão no `scope=this` (REV-2-06).

Fora isso, os achados são de correção em casos de borda (desfazer não reindexa a busca e não devolve subtarefas, retrato da divisão com campo sempre vazio, `GET /events` devolvendo série já terminada), de desempenho (lista de tarefas e `GET /tasks/today` ordenando com B-tree temporária, horizonte de lembretes com N+1) e de contrato (e2e e medições da fase ausentes, acessibilidade das grades delegada ao FullCalendar, destinos da paleta sem `data`/`dia`).

| Prioridade | Quantidade |
| ---------- | ---------- |
| Alta       | 2          |
| Média      | 8          |
| Baixa      | 10         |
| **Total**  | **20**     |

Resultado dos comandos (rodados nesta revisão, na base acima):

| Comando                                        | Resultado                                                                                                                                |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`                            | ok (exit 0), incluindo `tsconfig.web.json` e `e2e/tsconfig.json`                                                                         |
| `npx vitest run packages/domain`               | ok: 31 arquivos, 533 testes, 14,9 s                                                                                                      |
| `npx vitest run` (suíte inteira, em `30f04d5`) | ok: 147 arquivos, 2 102 testes, 76,5 s, exit 0                                                                                           |
| teste rápido fora da suíte                     | `packages/domain/src/__revisao-temp.test.ts`, 9 casos, arquivo temporário removido ao fim (nenhum arquivo do repositório ficou alterado) |
| `npx eslint docs/revisao/fase-2.md`            | 0 erros; 1 aviso ("File ignored because no matching configuration"): o ESLint do projeto não cobre Markdown                              |
| `npx prettier --write docs/revisao/fase-2.md`  | executado; `--check` no arquivo passa depois da formatação                                                                               |

Os nove casos do teste temporário (nomes como no arquivo, todos com `openVault()` em `os.tmpdir()`):

| Caso | O que fazia                                                                                | Resultado                                |
| ---- | ------------------------------------------------------------------------------------------ | ---------------------------------------- |
| A    | `PATCH /events` com `scope=this`, `title` e `reminderMinutes` (payload do diálogo)         | `400` "Este campo é da série"            |
| A2   | `PATCH /events` com `scope=this`, `title` e `pageId: null`; e a mesma escrita sem `pageId` | `400` com `pageId`; ok sem ele           |
| B    | apagar evento e desfazer pelo `ActivityService`; ler `search_fts`                          | evento volta, índice não                 |
| B2   | dividir série (`following`) e desfazer; ler `search_fts`                                   | série nova excluída, índice não          |
| C    | apagar tarefa com subtarefa e desfazer; ler `deleted_at` da filha                          | filha continua excluída                  |
| D    | `EXPLAIN QUERY PLAN` da consulta equivalente à lista de tarefas (`pageOf`)                 | `SEARCH` por `parent_id` + `TEMP B-TREE` |
| E    | `GET /events` de novembro devolvendo série semanal que terminou em janeiro                 | devolve                                  |
| F    | divisão de série `FREQ=DAILY;COUNT=5` no terceiro dia; contar ocorrências das duas séries  | 2 + 3 (correto)                          |
| G    | `eventSeriesUndo.snapshot` de uma série com exceção já existente                           | `movedExceptionIds: []`                  |

## 2. Tabela de achados

| Id       | Prioridade | Título                                                                                      | Local                                                                                                                                           | Estado     |
| -------- | ---------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| REV-2-01 | Alta       | Editar "só este" sempre falha: o diálogo manda `pageId` e `reminderMinutes` no PATCH        | `apps/web/src/pages/calendar/calendar-shell.tsx:474-489,1124-1151`; `packages/domain/src/services/events-occurrences.ts:694-767`                | confirmado |
| REV-2-02 | Alta       | Cofre novo não tem calendário: `ensureDefault` não é chamado e não há tela de criar         | `packages/domain/src/services/calendars.ts:286-293`; `apps/web/src/pages/calendar/calendar-shell.tsx:1126-1131`; `calendar-sidebar.tsx:158-159` | confirmado |
| REV-2-03 | Média      | Desfazer evento não reindexa a busca; desfazer divisão deixa a série nova no índice         | `packages/domain/src/services/events-occurrences.ts:1204-1255`; `packages/domain/src/core.ts:115-117`; `services/activity.ts:141-167`           | confirmado |
| REV-2-04 | Média      | Desfazer a exclusão de tarefa não devolve as subtarefas                                     | `packages/domain/src/services/tasks.ts:970-1001`; `services/activity.ts:192-224`                                                                | confirmado |
| REV-2-05 | Média      | Lista de tarefas ordena por `coalesce(...)` e cai em B-tree temporária                      | `packages/domain/src/services/tasks.ts:181-187,241-248,724`; `packages/db/src/schema/agenda.ts:183-188`                                         | confirmado |
| REV-2-06 | Média      | `fake-api` aceita e grava o que o servidor recusa (`scope=this`, revisão)                   | `apps/web/src/test/fake-api.ts:1475-1482,1518-1522`                                                                                             | confirmado |
| REV-2-07 | Média      | Grades de mês/semana/dia no desktop não cumprem a 7.6 (sem `role=grid`, sem setas)          | `apps/web/src/pages/calendar/views/month-view.tsx:313-333`; `views/week-view.tsx:450`; `docs/seguranca/fase-2-spike-csp.md:28-33,153-155`       | confirmado |
| REV-2-08 | Média      | e2e da fase (F2) e os testes de integração I2/I6/I7/I8/I10 não existem                      | `e2e/` (só infraestrutura); `docs/contratos/fase-2.md:204-222,1036-1043`                                                                        | confirmado |
| REV-2-09 | Média      | Horizonte de lembretes faz uma consulta de exceções por evento e carrega tudo               | `packages/domain/src/services/reminder-horizon.ts:120-191`                                                                                      | confirmado |
| REV-2-10 | Média      | Purga desliga `page_id` fora do `mutate` e fora da transação da purga                       | `packages/domain/src/services/pages.ts:647-672,1245-1264`; `services/pages-content.ts:1071-1082`                                                | provável   |
| REV-2-11 | Baixa      | Validação de RRULE duplicada em `contracts` e `domain`, com divergências                    | `packages/contracts/src/events.ts:46-252`; `packages/domain/src/recurrence.ts:285-382`                                                          | confirmado |
| REV-2-12 | Baixa      | `GET /events` devolve série que terminou antes da janela, e o hook não tem consumidor       | `packages/domain/src/services/events.ts:248-265`; `apps/web/src/api/agenda-hooks.ts:253-266`                                                    | confirmado |
| REV-2-13 | Baixa      | Rotas redefinem os schemas de query do contrato                                             | `apps/server/src/routes/events.ts:44-72`; `routes/agenda.ts:38-68`; `packages/contracts/src/events.ts:597-634`                                  | confirmado |
| REV-2-14 | Baixa      | `movedExceptionIds` do retrato da divisão é sempre vazio                                    | `packages/domain/src/services/events-occurrences.ts:1177-1196`                                                                                  | confirmado |
| REV-2-15 | Baixa      | Destino da paleta deixa de fora `data`/`dia` que o contrato fixa                            | `apps/web/src/shell/command-menu.tsx:53-61`                                                                                                     | confirmado |
| REV-2-16 | Baixa      | Anúncio do período na casca é código morto                                                  | `apps/web/src/pages/calendar/calendar-shell.tsx:714-720,1373-1382,1725-1729`                                                                    | confirmado |
| REV-2-17 | Baixa      | Hooks de duplicar, lembretes e nota do evento sem uso (o PATCH assumiu o papel)             | `apps/web/src/api/agenda-hooks.ts:358-370,398-418`                                                                                              | confirmado |
| REV-2-18 | Baixa      | F3/F4 da fase não entregues: sem medições, sem `docs/seguranca/fase-2.md`, PROGRESSO parado | `docs/medicoes/fase-2.md`; `docs/seguranca/fase-2.md`; `PROGRESSO.md:5-7`                                                                       | confirmado |
| REV-2-19 | Baixa      | Mapeadores de tarefa e lembrete duplicados em `pages.ts`                                    | `packages/domain/src/services/pages.ts:602-645` × `services/tasks.ts:141-161`, `services/reminders.ts:28-43`                                    | confirmado |
| REV-2-20 | Baixa      | `GET /tasks/today` faz duas consultas (o plano C2 diz "em uma")                             | `packages/domain/src/services/tasks.ts:749-761`; `apps/server/src/routes/tasks.ts:36`                                                           | confirmado |

## 3. Detalhe dos achados

### REV-2-01 — Editar "só este" sempre falha: o diálogo manda `pageId` e `reminderMinutes` no PATCH (Alta, confirmado)

**Local:** `apps/web/src/pages/calendar/calendar-shell.tsx:461-490` (`eventUpdateInputFrom` monta o corpo; `reminderMinutes` na linha 487 e `pageId` na 488) e `1124-1151` (`submit` → `saveUpdate`, com `pageArg` na 1150). No servidor, `packages/domain/src/services/events-occurrences.ts:694-699` (`THIS_FORBIDDEN_FIELDS = ['calendarId', 'pageId', 'reminderMinutes', 'rrule']`), `757-767` (o laço que recusa) e `899-913` (`writeOccurrenceThis`).

**Problema:** o formulário de evento sempre devolve `reminderMinutes` (`event-dialog.tsx:360`) e a casca sempre inclui `pageId` (`pageResolved ? input.values.page : undefined`, e `page` é `null` quando o evento não tem nota). Os dois campos entram no corpo mesmo em `scope=this`, e `buildThisValues` recusa qualquer um deles com `ValidationError`. Resultado: **toda** edição "só este" — inclusive a de um evento sem nota e sem lembrete — responde `400` com a mensagem "Este campo é da série; altere com o escopo 'todos'." Reproduzido nos casos A e A2: o mesmo `PATCH` sem `pageId`/`reminderMinutes` responde 200 e sobe a revisão.

**Por que importa:** é o caminho principal do critério de pronto ("editar 'só este'", seção 1) e o gesto que a decisão 11 do dono escolheu como padrão para arrastar série. Apagar "só este" funciona (o `DELETE` não manda esses campos); só a edição quebra. O `scope=following` funciona porque passa por `updateValues`, que aceita os dois campos na série nova — o que torna o defeito ainda mais silencioso para quem testa só a divisão.

**Correção:** montar o corpo por escopo: em `this`, enviar só os campos que a exceção aceita (`title`, `description`, `location`, `linkUrl`, `allDay`/instantes/datas, `timeZone`, `travelMinutes`, `status`) e deixar nota e lembretes para as rotas dedicadas (`PUT /events/:id/page`, `PUT /events/:id/reminders`, que já existem e têm hook pronto — REV-2-17). Teste de rota com o corpo **do diálogo** (não com `{title}`), como em `apps/server/src/routes/events.test.ts:349-380`, que hoje passa justamente por mandar só o título.

### REV-2-02 — Cofre novo não tem calendário: `ensureDefault` não é chamado e não há tela de criar (Alta, confirmado)

**Local:** `packages/domain/src/services/calendars.ts:286-293` (`ensureDefault`, o único lugar que cria "Pessoal") — chamado **só** por testes (`services/events.test.ts:62`, `agenda.test.ts:127`, `pages-attached.test.ts:61` etc.); `apps/web/src/pages/calendar/calendar-shell.tsx:1126-1131` (`calendarId === null` → toast `calendar.shell.noCalendar` e o evento não é criado); `apps/web/src/pages/calendar/calendar-sidebar.tsx:158-159` (vazio = só um texto, sem botão); `apps/web/src/api/agenda-hooks.ts:209-246` (`useCreateCalendar`, `useDeleteCalendar`, `useReorderCalendars` sem nenhum consumidor).

**Problema:** `vault.ts` não cria calendário no `setup` e nenhuma rota chama `ensureDefault`. Num cofre novo, `GET /calendars` devolve `[]`; o calendário mostra a mensagem de vazio, o diálogo de evento recusa criar por falta de `calendarId`, e não há botão de criar calendário, renomear, trocar cor padrão, apagar nem reordenar em lugar nenhum da interface. Ou seja: **o primeiro uso da fase 2 não cria evento**, e o CRUD de calendário do contrato (4.2, 5.2) fica só na API. As telas de tarefas e rotinas funcionam, o que esconde o problema num teste que já tenha calendário (todos os testes de domínio chamam `ensureDefault` no `beforeEach`).

**Por que importa:** é o primeiro passo de qualquer pessoa que abre o app depois de atualizar. O contrato 4.2 pede explicitamente "cria 'Pessoal' no primeiro uso" e a 7.2 prevê a barra lateral com `Checkbox` e `DropdownMenu` (cor/editar).

**Correção:** chamar `calendars.ensureDefault(ctx)` na primeira leitura do bloco (`GET /calendars`, ou no `create` de evento quando não houver calendário, num `mutate`), e dar à barra lateral as ações de criar/renomear/apagar/reordenar com os hooks que já existem. Teste de rota: cofre novo → `GET /calendars` devolve um "Pessoal" padrão; `POST /events` sem `calendarId` no corpo não existe (o campo é obrigatório), então o teste é "criar evento logo após o setup".

### REV-2-03 — Desfazer evento não reindexa a busca; desfazer divisão deixa a série nova no índice (Média, confirmado)

**Local:** `packages/domain/src/services/events-occurrences.ts:1204-1221` (`eventSeriesUndo.restore` restaura a regra, move as exceções e exclui a série nova, sem tocar em busca) e `1238-1255` (`eventDeleteUndo.restore` só religa `deleted_at`); `packages/domain/src/core.ts:115-117` (o `mutate` só sincroniza a busca quando **não** há `snapshot`); `packages/domain/src/services/activity.ts:141-167` (o ramo de manipulador chama `mutate` **com** `snapshot`).

**Problema:** reproduzido nos casos B e B2. Apagar um evento tira o documento do `search_fts` (`deleteWholeSeries` chama `core.syncSearch(..., null)`); desfazer pelo histórico traz a linha de volta (`events.get` responde 200) mas o índice continua sem ela — a busca global não acha mais o evento. Na divisão de série é o inverso: `splitSeriesForUpdate` indexa a série nova (`events-occurrences.ts:1048-1051`) e o desfazer a exclui logicamente sem remover o documento; a busca passa a devolver um evento que responde `404` ao abrir. É o mesmo padrão do REV-1-03 da fase 1, agora no caminho do desfazer.

**Por que importa:** a 2.16/I8 promete "busca global acha evento, tarefa e rotina e abre o item certo"; desfazer é justamente o que a pessoa faz depois de apagar sem querer (2.9). O índice fica errado até o próximo `reindex` (que não existe para evento).

**Correção:** no `eventDeleteUndo.restore`, chamar `core.syncSearch(userId, 'event', eventId, <linha atual>)`; no `eventSeriesUndo.restore`, `syncSearch(..., newEventId, null)` depois de excluir a série nova (e reindexar a velha, que volta a valer). Alternativa mais estrutural: dar ao `UndoHandler` acesso ao `syncSearch` (ou deixar `core.mutate` sincronizar sempre, com o tipo da entidade sendo `event`), o que corrige de uma vez os manipuladores sem tabela.

### REV-2-04 — Desfazer a exclusão de tarefa não devolve as subtarefas (Média, confirmado)

**Local:** `packages/domain/src/services/tasks.ts:970-1001` (`remove` exclui a tarefa e, em laço, as filhas) e `packages/domain/src/services/activity.ts:192-224` (o desfazer genérico aplica o retrato de **uma** linha).

**Problema:** reproduzido no caso C: pai com uma filha, `DELETE /tasks/:id` marca as duas com `deleted_at`; desfazer a entrada do histórico religa só o pai. A filha continua excluída, e como as listas escondem subtarefa (`pageOf` sempre exige `parent_id is null`), ela desaparece sem nenhum caminho de volta — o detalhe do pai devolve `subtasks: []`.

**Por que importa:** a 2.9 lista "apagar tarefa" como desfazível e o desfazer é a rede de proteção do gesto; devolver o pai sem as filhas é pior do que não devolver nada, porque a pessoa acha que restaurou tudo.

**Correção:** registrar um manipulador próprio (`task_delete`) com retrato `{ taskId, childIds }` e restaurar todos, como `event_delete` faz com as exceções; ou passar a apagar só o pai e tratar as filhas órfãs na leitura (menos desejável). Teste: apagar pai com filha, desfazer, `GET /tasks/:id` com `subtasks` de volta.

### REV-2-05 — Lista de tarefas ordena por `coalesce(...)` e cai em B-tree temporária (Média, confirmado)

**Local:** `packages/domain/src/services/tasks.ts:181-187` (`dueKeyExpr` = `coalesce(due_at, cast(strftime('%s', due_date) as integer) * 1000, 8000000000000000)`), `241-248` (`afterTaskCursor` repete a expressão) e `724` (`orderBy(asc(dueKeyExpr()), desc(priorityRankExpr()), asc(position), asc(id))`). Índices existentes: `packages/db/src/schema/agenda.ts:183-188` (`tasks_due_idx`, `tasks_due_date_idx`, ambos parciais com `status = 'open'`).

**Problema:** o plano da consulta equivalente (caso D) é `SEARCH tasks USING INDEX tasks_parent_idx (user_id=? AND parent_id=?)` + `USE TEMP B-TREE FOR ORDER BY`. A ordenação por expressão impede o uso de `tasks_due_idx`/`tasks_due_date_idx` para ordem e para o cursor: toda página lê **todas** as tarefas de primeiro nível do usuário (até 50 000 pelo teto da 6.4) e ordena em memória. O mesmo vale para `GET /tasks/today`, que roda esse desenho duas vezes (REV-2-20), e para as listas `today`/`overdue`, cujo filtro por `due_at` também depende de expressão na ordenação.

**Por que importa:** é exatamente o risco R7 ("consulta por faixa com índice") no caminho mais usado da fase (a lista de tarefas e o bloco "Hoje" da Início). Com 5 000 tarefas abertas, cada página custa uma varredura + ordenação completa.

**Correção:** paginar por uma chave materializada — por exemplo uma coluna `due_key` (inteiro, preenchida na escrita, com índice `(user_id, due_key, id) WHERE status='open' AND deleted_at IS NULL`) — ou duas listas com `UNION ALL` (uma por `due_at`, outra por `due_date`) com cursor por (chave, id), cada uma usando o seu índice. Enquanto a chave for expressão, nenhum índice resolve ordem e cursor. Medir com a F3 (`docs/medicoes/fase-2.md`, que também não existe — REV-2-18).

### REV-2-06 — `fake-api` aceita e grava o que o servidor recusa (`scope=this`, revisão) (Média, confirmado)

**Local:** `apps/web/src/test/fake-api.ts:1518-1522` (em `scope='this'` cria a exceção, aplica o patch inteiro e devolve `revision: record.revision`, sem subir) e `1475-1482` (aceita `reminderMinutes` no patch de exceção).

**Problema:** o duplo de testes da API divergiu do servidor em três pontos que importam para a fase: (a) aceita `reminderMinutes`/`pageId` em `scope=this`, escondendo o REV-2-01; (b) **não** incrementa `revision` na escrita "só este", enquanto o servidor incrementa (`bumpRevision` em `events-occurrences.ts:834-841`, afirmado em `apps/server/src/routes/events.test.ts:311`), então o teste de tela nunca vê a revisão mudar; (c) aplica o patch de série na exceção, o que o servidor não faz. Os testes de `calendar-shell`/`event-dialog` passam, mas exercitam uma API que não existe.

**Por que importa:** é o mecanismo que deixou o REV-2-01 chegar até aqui. Um duplo mais fiel (recusar os campos proibidos e subir a revisão) teria falhado no primeiro teste de "só este".

**Correção:** levar ao `fake-api` a mesma lista de campos proibidos de `writeOccurrenceThis` e o incremento de revisão; um teste comparando o contrato do duplo com o do servidor (ou gerar o duplo a partir dos mesmos schemas/serviço, como o `pages-attached.test.ts` faz chamando o serviço de verdade) evita a próxima divergência.

### REV-2-07 — Grades de mês/semana/dia no desktop não cumprem a 7.6 (Média, confirmado)

**Local:** `apps/web/src/pages/calendar/views/month-view.tsx:313-333` (grade do FullCalendar a partir de `sm`, lista navegável só em `sm:hidden`), `apps/web/src/pages/calendar/views/week-view.tsx:450` (grade de tempo do FullCalendar; a visão não tem `onKeyDown` nem `tabIndex`), e o próprio relatório do spike `docs/seguranca/fase-2-spike-csp.md:28-33,153-155` ("células `role=gridcell` sem `tabindex`, tabela `role=grid` sem `aria-rowcount`/`aria-colcount`, sem `aria-live`, sem navegação por setas").

**Problema:** a 7.6 pede, para as três grades, `role="grid"` com `aria-rowcount`/`aria-colcount`, células com `role="gridcell"` e nome "terça, 18 de novembro, 3 itens", navegação por setas, `Home`/`End`, `Enter`/`N`. No desktop a grade é a do FullCalendar, que não tem nada disso; a lista com `roving tabindex`, setas e `Home`/`End` existe apenas abaixo de 640 px (`month-view.tsx:333`). A saída prevista no contrato — "a visão de agenda é a visão acessível oficial" — existe e funciona, mas a 7.6 exige as duas coisas, e a única navegação de teclado na grade de semana/dia é o `Tab` entre eventos.

**Por que importa:** R12 é "acessibilidade da grade ficar só no discurso", com revisão por teclado no IP2. Quem usa leitor de tela no desktop ouve uma tabela sem contagem de linhas/colunas e não consegue andar entre células; quem usa teclado só alcança os eventos.

**Correção:** envolver a grade com `role="grid"` e as contagens (o adaptador já tem os itens e os dias, então `aria-rowcount`/`aria-colcount` são deriváveis), dar `role="gridcell"`/`tabindex` às células de dia via `dayCellContent`/callback do adaptador e uma navegação por setas/`Home`/`End` como a da lista compacta — ou aceitar formalmente (ADR/nota no contrato) que a grade não é o caminho acessível e que a 7.6 vale só para a agenda, o que muda o critério de pronto.

### REV-2-08 — e2e da fase (F2) e os testes de integração I2/I6/I7/I8/I10 não existem (Média, confirmado)

**Local:** `e2e/` tem `support.ts`, `run-e2e.ts`, `playwright.config.ts`, `cleanup-data-dir.ts`, `global-teardown.ts`, `package.json` e `tsconfig.json` — **nenhum `.spec.ts`**, e `git diff 298256a..HEAD --stat -- e2e` vem vazio. Contrato: seção 2.16 (I2, I6, I7, I8, I10 pedem e2e) e 9.6 F2 ("fluxo de criar evento recorrente, arrastar, editar 'só este', apagar 'este e os próximos', criar tarefa, concluir recorrente, montar rotina e marcar passo, ver a Início com a agenda").

**Problema:** os testes que fecham a fase no navegador não existem, e são justamente os que pegariam REV-2-01 (editar "só este") e REV-2-02 (primeiro uso sem calendário), porque os testes de componente usam o `fake-api` (REV-2-06). Os testes de domínio cobrem o miolo (I1, I3, I4, I5, I9, I11 têm teste de `packages/domain`/`apps/server`), mas a metade de tela da 2.16 não tem prova nenhuma.

**Por que importa:** o critério de pronto da seção 1 diz "os testes de integração da seção 2.16 e os testes de segurança da seção 6.7 verdes"; sem F2, a fase não tem como provar "editar 'só este'" nem "receber a notificação e abrir o evento por ela" no app real.

**Correção:** escrever os fluxos de F2 em `e2e/` (`playwright` já configurado) e os de I6/I7/I8/I10 junto; o de "editar só este" precisa usar o diálogo de verdade para valer.

### REV-2-09 — Horizonte de lembretes faz uma consulta de exceções por evento e carrega tudo (Média, confirmado)

**Local:** `packages/domain/src/services/reminder-horizon.ts:120-131` (carrega **todos** os eventos vivos com `reminder_minutes`, sem filtro de janela) e `138-150` (`listExceptionRows` dentro do laço, uma consulta por evento).

**Problema:** o job roda de hora em hora e, para cada evento com lembrete, dispara uma consulta de exceções (`events-occurrences.ts:285-314`). Com 500 eventos com lembrete são 501 consultas por rodada; e a varredura inicial ignora a janela de 30 dias, então eventos que nunca mais vão acontecer (série com `UNTIL` no passado) continuam sendo lidos e expandidos para nada. O job também não tem teto de séries lidas, diferente do provedor do feed (`EVENT_SCAN_LIMIT = 1_000`).

**Por que importa:** é o mesmo N+1 que a R7 pede para evitar no feed, agora no caminho de fundo — e ele roda mesmo quando ninguém está usando o app, competindo com as requisições. O contrato 2.11 mede o custo do horizonte com 1 000 pendências (F3), mas não o custo da varredura.

**Correção:** uma consulta de exceções para todos os eventos da rodada (`inArray(eventIds)`, como o provedor faz em `agenda/providers/events.ts:50-80`), filtrar por `start_at` dentro do horizonte com `or(isNull(rrule), ...)`/`lt(start_at, horizonEnd)` e um teto de séries por rodada com `warn`.

### REV-2-10 — Purga desliga `page_id` fora do `mutate` e fora da transação da purga (Média, provável)

**Local:** `packages/domain/src/services/pages.ts:647-672` (`unlinkPageItems`, três `UPDATE` crus que sobem `revision`) e `1245-1264` (`purge`/`emptyTrash` chamam `unlinkPageItems` e depois `content.purge`); `packages/domain/src/services/pages-content.ts:1071-1082` (a purga roda na transação própria dela).

**Problema:** o desligamento é uma escrita de dado do usuário em `tasks`, `events` e `routines` que (a) não passa por `core.mutate` — não há entrada em `activity_log`, ao contrário de toda escrita da fase (2.9); (b) roda em transação separada da purga: se `purgePages` falhar (apagar blob/arquivo, por exemplo), a nota continua na lixeira mas os itens já foram desvinculados, e a pessoa não vê mais "itens desta nota" na nota que ainda existe; (c) não é desfazível, embora a purga em si também não seja — o problema é o estado intermediário. Além disso `pages.purge` relê `subtreeRows` (`1247`) e confere `deleted_at` que `content.purge` volta a conferir (`pages-content.ts:1072-1075`), duas travessias da subárvore por chamada.

**Por que importa:** a 2.13 desenha a purga como "desliga a ligação e mantém o item" e a 2.9 fecha a porta de "escrita fora do `mutate`"; o teste S11 (`pages-attached.test.ts`) cobre o caminho feliz, não a falha no meio.

**Correção:** mover `unlinkPageItems` para dentro do `mutate` da purga (ou para dentro da transação de `purgePages`, com o `activity_log` de cada item desligado), de modo que ou tudo acontece ou nada. Teste: forçar falha na purga (blob ausente) e conferir que o `page_id` continua preenchido.

### REV-2-11 — Validação de RRULE duplicada em `contracts` e `domain`, com divergências (Baixa, confirmado)

**Local:** `packages/contracts/src/events.ts:46-252` (`isValidRrule`, lista fechada, `COUNT`, `UNTIL` com `Date.now()` em `93-96`) e `packages/domain/src/recurrence.ts:285-429` (`parseRule`/`canonicalText`, mesma lista, `UNTIL` com `limits.now` em `340`).

**Problema:** as duas implementações da mesma gramática já divergiram em casos concretos: `BYDAY=1MO,01MO` passa em `contracts` (o `Set` de `validByDay` guarda o texto bruto, `validByDay` em `events.ts:124-148`) e é recusado pelo domínio (`parseByDay` normaliza ordinal + dia, `recurrence.ts:220-254`); e a janela de `UNTIL` é medida contra dois relógios diferentes (`Date.now()` no schema, `ctx.now()` no serviço), então num teste com relógio controlado a regra pode passar no contrato e falhar no serviço — ou o contrário, dependendo da data real. Também são duas as listas de "partes permitidas" e dois os tetos (`LIMITS.rruleCount` × `limits.maxCount`), que podem divergir na próxima mudança de contrato.

**Por que importa:** é a duplicação que a própria tarefa de revisão aponta como exemplo; o custo é uma regra válida para a rota e inválida para o serviço (com mensagem diferente para o mesmo defeito) e um teste de contrato que não garante o que o serviço aceita.

**Correção:** deixar um validador só — o do domínio — e o contrato importar a forma canônica por um módulo puro compartilhado (ou o schema chamar `parseAndCanonicalize` via um `port`), mantendo `packages/contracts` sem importar `domain`. Enquanto forem dois, um teste de propriedade comparando os dois veredictos para uma lista de regras evita a divergência silenciosa.

### REV-2-12 — `GET /events` devolve série que terminou antes da janela, e o hook não tem consumidor (Baixa, confirmado)

**Local:** `packages/domain/src/services/events.ts:248-265` (condição `lt(events.startAt, to)` + `or(isNotNull(events.rrule), gt(events.endAt, from))`) e `apps/web/src/api/agenda-hooks.ts:253-266` (`useEvents`, sem uso em tela nenhuma; `listEvents` só aparece em teste).

**Problema:** reproduzido no caso E: uma série `FREQ=WEEKLY;COUNT=2` que aconteceu em janeiro é devolvida por uma consulta de novembro, só porque tem `rrule` — a condição de "série precisa começar antes do fim da janela" não tem o par "e não pode ter terminado antes do início". Para uma série com `UNTIL`/`COUNT` no passado, `list` devolve um resumo que a expansão não gera em ocorrência nenhuma. A rota em si é exigida pela 5.2 e está certa em existir; o hook do front é que não tem consumidor (o calendário lê o feed).

**Por que importa:** contrato 5.2 fala em "resumos por calendário e faixa"; devolver série fora da faixa faz a lista mentir e é o tipo de coisa que a fase 3 (Google) vai herdar ao reconciliar séries.

**Correção:** ou filtrar as séries já terminadas (calcular `UNTIL`/`COUNT` na leitura é caro; a alternativa barata é excluir as que têm `UNTL` anterior a `from` e `COUNT` já consumido — dá para resolver no `expandSeries` de uma leitura por série), ou documentar na 5.2 que a lista é "séries que passam pela faixa ou começam antes dela" e remover o hook sem uso.

### REV-2-13 — Rotas redefinem os schemas de query do contrato (Baixa, confirmado)

**Local:** `apps/server/src/routes/events.ts:44-72` (`eventListQueryInputSchema`, `eventGetQueryInputSchema`, `eventScopeQueryInputSchema`, com `z.coerce.number()`) e `routes/agenda.ts:38-68` (`agendaFeedQueryInputSchema`), contra `packages/contracts/src/events.ts:597-634` (`eventScopeQuerySchema`, `eventListQuerySchema`) e `packages/contracts/src/agenda.ts:134-155` (`agendaFeedQuerySchema`).

**Problema:** as versões do contrato existem, são testadas (`contracts/src/events.test.ts:274-299`) e **não são usadas pelo servidor**; só o `fake-api` e os testes de contrato as conhecem. O motivo é legítimo (instantes chegam como texto na query e `timestampSchema` é `z.int()`), mas o resultado é duas verdades: uma mudança no schema do contrato não chega à rota, e o teste do contrato passa afirmando coisa que o servidor não faz. No feed a duplicação repete até a regra da janela de 62 dias (`agenda.ts:56-68`).

**Correção:** exportar do contrato as variantes de query com coerção (`timestampQuerySchema = z.coerce.number().int().min(0)...`) e montar as rotas com elas, num lugar só. O teste do contrato passa a valer para a rota.

### REV-2-14 — `movedExceptionIds` do retrato da divisão é sempre vazio (Baixa, confirmado)

**Local:** `packages/domain/src/services/events-occurrences.ts:1177-1196` (`seriesSnapshot`) e `1204-1221` (`restore`).

**Problema:** o contrato 2.9 define o retrato da divisão como `{ oldEventId, newEventId, oldUntil, movedExceptionIds }`; aqui `movedExceptionIds` é montado a partir das exceções **da série nova**, que ainda não existe quando o `mutate` tira o retrato — o caso G mostra `movedExceptionIds: []` mesmo com uma exceção viva na série velha. Pior: o `restore` ignora o campo e ressuscita **todas** as exceções que hoje apontam para a série nova (`deletedAt: null` em todas), então o retrato não é o que governa o desfazer. O `oldUntil` bem documentado (guarda a regra inteira) compensa o nome, mas o campo vazio é contrato não cumprido e fica como armadilha para quem for implementar o desfazer de "apagar este e os próximos" com exceções.

**Correção:** tirar o retrato das exceções da série **velha** com `recurrenceAt >= occurrence` (a informação está lá antes da divisão) e fazer o `restore` religar só os ids do retrato. Teste: série com exceção depois do corte, dividir, desfazer, conferir as exceções da série velha.

### REV-2-15 — Destino da paleta deixa de fora `data`/`dia` que o contrato fixa (Baixa, confirmado)

**Local:** `apps/web/src/shell/command-menu.tsx:53-61` (`hitDestination`).

**Problema:** a 2.14 fixa `/calendario?evento=<id>&data=<AAAA-MM-DD>`, `/calendario/tarefas?tarefa=<id>` e `/calendario/rotinas?rotina=<id>&dia=<AAAA-MM-DD>`. A paleta manda `/calendario?evento=<id>` e `/calendario/rotinas?rotina=<id>`, sem data. O comentário explica (o `SearchHit` não traz data), mas a consequência é a prevista: sem `data` a casca usa a janela de hoje, `linkedRequest` fica com `occurrence: null` e o diálogo abre a **série** — num evento recorrente encontrado pela busca não há como agir na ocorrência, e num evento de outro mês a grade atrás do diálogo mostra o mês errado.

**Correção:** incluir a data no `SearchHit` do evento/rotina (o índice já tem o id e o tipo; o `searchDoc` poderia carregar uma data) ou usar a primeira ocorrência do feed quando o id aparece nele. Enquanto não houver data, aceitar o comportamento e registrar o desvio no contrato vale mais do que deixar a rota prometendo um parâmetro que ninguém manda.

### REV-2-16 — Anúncio do período na casca é código morto (Baixa, confirmado)

**Local:** `apps/web/src/pages/calendar/calendar-shell.tsx:714-720` (`SELF_ANNOUNCING_VIEWS` com as quatro visões), `1373-1382` (`announcement` com `COUNT_KEYS`) e `1725-1729` (o `<p aria-live>` só renderiza quando `!SELF_ANNOUNCING_VIEWS.has(view)`).

**Problema:** o conjunto tem `month`, `week`, `day` e `agenda`, que são todas as visões possíveis (`CALENDAR_VIEW_ORDER`), então a condição da linha 1725 é sempre falsa: o bloco `aria-live` da casca nunca é montado e o `announcement`/`COUNT_KEYS` só existem para alimentar um ramo inalcançável. As visões têm o próprio anúncio, então não falta funcionalidade — sobra código que parece proteger um caso e não protege.

**Correção:** remover `announcement`, `COUNT_KEYS` e o bloco da casca (ou deixar um comentário dizendo que todas as visões anunciam e o bloco existe para a próxima visão que não anunciar).

### REV-2-17 — Hooks de duplicar, lembretes e nota do evento sem uso (Baixa, confirmado)

**Local:** `apps/web/src/api/agenda-hooks.ts:358-370` (`useDuplicateEvent`), `398-405` (`useSetEventReminders`), `408-418` (`useLinkEventPage`) — nenhum consumidor em `apps/web/src` além do próprio arquivo.

**Problema:** as três rotas que esses hooks cobrem (`POST /events/:id/duplicate`, `PUT /events/:id/reminders`, `PUT /events/:id/page`) existem no servidor e não têm caminho na tela; lembretes e nota foram para o `PATCH` do diálogo, que é a causa do REV-2-01, e "duplicar este" (4.3/5.2) não aparece em menu nenhum. Ou seja: o contrato tem a rota, o hook está pronto e a tela não usa — e a alternativa escolhida pela tela é a que o serviço recusa.

**Correção:** ligar os três hooks no diálogo/menu do item (lembretes e nota como escritas próprias, com a revisão que voltar do servidor) e um item "Duplicar este" no menu do evento. Isso resolve o REV-2-01 pela raiz em vez de filtrar campos no cliente.

### REV-2-18 — F3/F4 da fase não entregues: sem medições, sem `docs/seguranca/fase-2.md`, PROGRESSO parado (Baixa, confirmado)

**Local:** `docs/medicoes/fase-2.md` não existe; `docs/seguranca/fase-2.md` não existe (só `fase-2-spike-csp.md`); `PROGRESSO.md:5-7` ainda diz "fase 2 ... em andamento" e a linha do estado não menciona o que entrou (o diff de `PROGRESSO.md` no intervalo é de 3 linhas).

**Problema:** o 9.6 F3 pede p95 de `GET /agenda/feed` em mês cheio (meta < 80 ms), p95 de `POST /tasks/:id/complete`, custo do horizonte com 1 000 pendências e primeira renderização do bloco `/calendario/*`; F4 pede `docs/seguranca/fase-2.md` com o texto da CSP decidido em P1, `docs/arquitetura.md`, ADR 0009/0010, `SECURITY.md` e `PROGRESSO.md`. Nada disso entrou. Sem as medições, o REV-2-05 e o REV-2-09 ficam sem o número que a R7 usa como gatilho ("acima de 80 ms p95, cache em memória").

**Correção:** rodar F3 (o harness de benchmark da fase 1 serve) e escrever F4; o número do feed e o da lista de tarefas precisam entrar no relatório antes de a fase ser declarada pronta.

### REV-2-19 — Mapeadores de tarefa e lembrete duplicados em `pages.ts` (Baixa, confirmado)

**Local:** `packages/domain/src/services/pages.ts:602-645` (`attachedTask`, `attachedReminder`) × `packages/domain/src/services/tasks.ts:141-161` (`toSummary`) e `packages/domain/src/services/reminders.ts:28-43` (`toReminder`).

**Problema:** o painel "itens desta nota" reimplementa os dois mapeadores linha a linha porque os originais não são exportados. Um campo novo no `TaskSummary` (a próxima fase acrescenta `projectId` de verdade, por exemplo) passa a exigir duas edições, e a resposta de `/pages/:id/attached` pode divergir da de `/tasks` sem nenhum teste reclamar — os schemas do contrato são os mesmos, mas só um dos lados é validado em runtime nos testes.

**Correção:** exportar `toTaskSummary`/`toReminder` de `tasks.ts`/`reminders.ts` e usá-los em `pages.ts`; ou mover os mapeadores para um módulo `mappers.ts` do domínio.

### REV-2-20 — `GET /tasks/today` faz duas consultas (o plano C2 diz "em uma") (Baixa, confirmado)

**Local:** `packages/domain/src/services/tasks.ts:749-761` (`today` chama `pageOf` duas vezes, mais `userTimeZone` e as validações) e `apps/server/src/routes/tasks.ts:36` ("resolve os dois blocos em uma chamada").

**Problema:** o plano 9.3/C2 lista como aceite "`GET /tasks/today` em uma consulta"; o serviço faz duas consultas completas (cada uma com a ordenação em B-tree do REV-2-05) e o comentário do código assume a escolha ("Duas consultas, uma por bloco"). A rota não mente (é uma **chamada** HTTP), mas o aceite do plano não é atendido e o custo dobra no bloco que a Início usa.

**Correção:** uma consulta com `or(today, overdue)` e duas listas separadas na memória (o limite de 50 por bloco continua), ou corrigir o plano para "uma chamada, duas consultas". Com o índice do REV-2-05 as duas consultas ficam baratas, então isso é cosmético depois daquele conserto.

## 4. O que está bom e deve virar padrão

- **Série + exceções sem instância materializada**: `expandSeries`/`nextAfter` trabalham em hora de parede do fuso do evento (`recurrence.ts:528-553`), aplicam exceção que move ocorrência para dentro/fora da janela (`639-684`) e nunca entram em laço infinito (teto de iterações e `ruleCannotMatch`, `483-514`). A divisão de série com `COUNT` fecha a conta: verificado em teste rápido (5 → 2 + 3), inclusive o `UNTIL` recalculado em `splitRule` (`780-838`).
- **Dia inteiro como data local com instante derivado**: `all-day` sai de `allDayRange` (`calendar-time.ts:326-338`) e o invariante é conferido na leitura (`occurrenceFromWall`, `528-545`); DST resolvido nos dois sentidos com `Intl` e sem dependência (`instantAtWallClock`, `202-235`), com teste próprio.
- **Revisão otimista com `409` e duas saídas**: `assertBaseRevision` no serviço (`events-occurrences.ts:164-174`), `RevisionConflictError` no cliente (`api/calendar.ts:84-156`), barra de conflito com "manter a minha" e "usar a do servidor" (`calendar-shell.tsx:1154-1186`), e arrastar sem diálogo, descartando o gesto e recarregando a janela (`use-calendar-drag.ts:276-287`) — exatamente a 2.8.
- **Feed como ponto único**: `AgendaService.feed` valida a janela, distribui orçamento por provedor, ordena por `(start, id, occurrenceAt, kind)` e pagina por cursor com `truncated` (`services/agenda.ts:130-184`); os quatro provedores carregam exceções/passos/marcações em uma consulta por lote (`agenda/providers/events.ts:50-80`); provedor novo não toca no serviço (I11 tem teste com provedor de mentira).
- **Horizonte de lembretes reconciliador**: apaga só o futuro, mantém a pendente vencida para o `reminders.fire`, respeita o teto de 2 000 e grava `jobs.last_error` sem dado do usuário (`reminder-horizon.ts:354-386,460-475`); soneca por ocorrência sai de graça porque cada ocorrência é uma linha.
- **Desfazer com conflito de estado**: o desfazer genérico recusa quando o registro não está mais como a entrada o deixou (`activity.ts:174-182`) e os manipuladores sem tabela comparam o retrato antes de restaurar (`141-167`).
- **Cuidado de acessibilidade que dá gosto**: `aria-live` próprio por visão, nome acessível do item montado com período, título e fonte (`agenda-item.tsx:219-257`), cor nunca sozinha (ícone + rótulo), roving tabindex na lista compacta de mês (`month-view.tsx:340-363`), atalhos de teclado documentados na barra (`calendar-toolbar.tsx`), `prefers-reduced-motion` respeitado e nenhum `<style>`/`style=`/cor fixa nas telas do calendário (conferido por varredura).
- **Migrações 0006/0007**: incrementais, sem backfill, com teste de banco populado em 0005/0006 que confere a coluna nova, os índices parciais e a não-reconstrução de tabela (`packages/db/src/migrate.test.ts:490-905`).
- **CSP fechada com hash**: o spike P1 provou que o FullCalendar 6 injeta um `<style>` vazio e insere as regras por CSSOM; o hash da string vazia mantém `style-src 'self'` sem `unsafe-inline` (`security.ts:19-42`, S14 em `security.test.ts`), e o script de conferência falha quando a versão muda o comportamento.

## 5. O que não foi revisado

- `event-dialog.tsx`, `recurrence-editor.tsx`, `timezone-select.tsx`, `task-dialog.tsx`, `routine-editor.tsx` e `tasks-page.tsx` foram lidos por amostragem (fluxo de salvar, escopo, validação e `baseRevision`), não linha a linha; a lógica pesada dos cinco está coberta pelos testes de componente, que usam o `fake-api` (REV-2-06).
- `views/week-view.tsx` (grade, deslocamento, conflito de fuso) e `fullcalendar-adapter.tsx` foram lidos nas partes de acessibilidade e de mapeamento; o desenho fino da grade (posicionamento, redimensionar, sobreposição de itens) não foi revisado visualmente.
- O e2e não existe (REV-2-08), então nenhum fluxo foi exercitado no navegador; toda a verificação de tela é de leitura e de teste de componente.
- `apps/web/src/pages/home/*`, `pages/pages.tsx`, `shell/command-menu.tsx` e `pages/notes/page-view.tsx` chegaram no commit `30f04d5` no meio desta revisão e foram lidos depois dos demais; a captura rápida (I7), a Início (I10) e o painel da nota (I5) foram conferidos na leitura e nos testes do próprio commit, sem sonda manual.
- Não medi desempenho (F3 não existe): o achado REV-2-05 vem do plano de consulta, não de um tempo.
- A auditoria de segurança da fase (`docs/seguranca/fase-2.md`) não foi feita; os testes S1–S15 foram conferidos por inventário (existem e não são `it.fails`), não por revisão de cada asserção.

## 6. Correções aplicadas

Nenhuma. Esta revisão só lê e relata: o único arquivo escrito foi este relatório.
