# Contrato da fase 4 — Metas e Hábitos

Status: aprovado em 17/11/2026 (decisão 14 do `PROGRESSO.md`: as 6 recomendações da seção 11 aceitas).

Fonte: seção 4.4 do pedido original ("Metas e Hábitos, módulo central"), decisões 10 (áreas integradas) e 11 do `PROGRESSO.md`, ADR 0010 (rotina ≠ evento ≠ hábito), contrato da fase 2 (seção 2.5, "hábito é tendência") e o protótipo Ateliê (`design/prototipos/atelie/`, cor de área "pêssego", `data-area="goals"`).

## 1. Escopo e critério de pronto

Entra:

- **Hábitos** (checklist diário turbinado): título, ícone, área da vida, tipo **caixa** (feito/não feito) ou **quantidade** (meta diária + unidade, ex.: 3 L, 20 páginas), frequência (**todo dia**, **dias da semana**, **X vezes por semana**), horário de lembrete opcional, nota ligada opcional, arquivar sem perder histórico.
- **Registro rápido** com um toque: botão de incremento por hábito (+250 ml, +10 páginas), na tela de hábitos **e na Início**; registro retroativo de dias passados.
- **Visualizações de hábito**: calendário de calor de 12 meses, sequência atual e recorde, taxa de cumprimento por semana/mês/ano, gráfico de quantidade no tempo, comparação entre dois períodos.
- **Metas**: título, descrição curta, área da vida, tipo **numérica** (valor inicial, alvo, unidade), **sim/não** ou **por marcos**; data de início e prazo opcional; atualização **manual** (registros de progresso com data) ou **automática por hábito**; gráfico real × ritmo ideal, percentual, projeção da data de chegada e status (**no ritmo**, **atrasada**, **concluída**, **sem prazo**).
- **Roda da Vida**: nota de 0 a 10 por área da vida, uma avaliação por mês, gráfico radar do mês e evolução por área.
- **Integração** (seção 2.10): hábitos no feed da agenda e na Agenda de hoje, lembretes de hábito no sino, meta e hábito ligados a nota (`page_id`), busca, atividade e desfazer, exportação e backup.

Não entra: meta alimentada por **finanças** (fase 5) e por **tarefas de projeto** (fase 6) — o modelo nasce com `source` extensível (2.6); **Retrospectiva anual "Meu ano"** (fase 10, precisa de todas as áreas); cartão "Metas em andamento" na Início (fase 10, junto com o resto da Início); sincronizar hábitos com o Google (decisão 12: só eventos vão ao Google); notificações do sistema operacional (continua o sino); conquistas/gamificação; hábitos "negativos" (parar de fumar) — vão para "Ideias futuras" se o dono quiser.

**Critério de pronto**: criar um hábito de quantidade "Beber água, 3 L, todo dia, +250 ml", registrar pela Início com um toque, ver a sequência e o calendário de calor mudarem; criar "Ler, 20 páginas, 5× por semana" e ver a semana contar; criar a meta "Ler 600 páginas até março" alimentada pelo hábito de leitura e ver percentual, ritmo e projeção; criar uma meta por marcos e concluir os marcos; avaliar a Roda da Vida do mês e ver o radar; ver os hábitos no calendário (conforme a resposta da pergunta 1) e o lembrete do hábito no sino; desfazer um registro; tudo em claro/escuro, 1280 e 360 px, por teclado. App sobe, testes e e2e verdes, nenhum achado crítico ou alto aberto.

## 2. Decisões

### 2.1 Hábito é modelo próprio (ADR 0010)

Hábito não é rotina, não é tarefa e não é evento. Tabela própria `habits` e histórico em `habit_logs`, **uma linha por hábito por dia** com o valor do dia. `routine_checks` e `task_completions` não são reaproveitados: rotina tem passos e horário; tarefa tem conclusão única por ocorrência; hábito tem meta numérica e frequência.

**Descartado.** (a) Hábito como tarefa recorrente: a conclusão de tarefa é binária e rola a data; "3 L de água" precisa de soma no dia. (b) Uma linha por toque (`habit_events`): cada "+250 ml" viraria linha nova, e estatística de 3 anos somaria milhares de linhas por hábito; o dia é a unidade de toda métrica pedida (calor, sequência, taxa). O detalhe por toque fica no `activity_log` (desfazer), não no modelo.

### 2.2 O dia é `AAAA-MM-DD` no fuso do usuário

Como em `routine_checks.day` (fase 2): o dia é texto local, calculado com `userTimeZone` e `formatDay`. Não se guarda instante para hábito. Virar o dia é meia-noite do fuso do usuário. Mudar de fuso não reescreve histórico.

### 2.3 Valor do dia e o que conta como "cumprido"

- **Caixa**: `value` é 0 ou 1. Cumprido = 1.
- **Quantidade**: `value` é a soma do dia, real ≥ 0, com até 3 casas decimais. Cumprido = `value ≥ target`. Passar da meta é permitido (3,5 L conta como cumprido e o valor real fica guardado).
- Dia sem linha = 0. Dia com linha e valor 0 existe só se o usuário zerar; a linha é apagada (exclusão lógica) quando o valor volta a 0, para "sem linha" e "zero" significarem a mesma coisa.

O registro rápido **incrementa** no banco (`value = value + delta`, `upsert`), nunca lê-e-grava no cliente: dois toques em duas abas somam os dois. Editar o valor do dia é **definir** (valor absoluto). Os dois passam por `mutate` (desfazer devolve o valor anterior).

### 2.4 Frequência e agenda do hábito

Três formas, lista fechada:

| `frequency` | Campos                                 | Dia "agendado"                                     |
| ----------- | -------------------------------------- | -------------------------------------------------- |
| `daily`     | —                                      | todo dia desde `start_day`                         |
| `weekdays`  | `days_of_week` (`0`–`6`, como rotinas) | os dias marcados                                   |
| `weekly`    | `times_per_week` (1–7)                 | todo dia da semana é elegível; a meta é por semana |

A semana segue `settings.calendar.weekStartsOn` (domingo por padrão, fase 2). Hábito arquivado não é agendado depois de `archived_at`; o histórico continua visível.

### 2.5 Sequência e taxa de cumprimento (regra única, em módulo puro)

Pergunta 3 confirma. Proposta:

- **`daily` e `weekdays`**: a sequência conta **dias agendados** cumpridos seguidos. Dia não agendado não conta nem quebra. **Hoje** não quebra: se hoje ainda não está cumprido, a sequência atual é a que termina ontem.
- **`weekly`**: a sequência conta **semanas** com pelo menos `times_per_week` dias cumpridos. A semana corrente não quebra enquanto não terminar.
- **Recorde**: a maior sequência em todo o histórico, na mesma unidade.
- **Taxa** num período: `daily`/`weekdays` = dias agendados cumpridos ÷ dias agendados no período (excluindo dias futuros e anteriores a `start_day`); `weekly` = Σ min(cumpridos da semana, meta) ÷ Σ meta das semanas do período (semanas parciais proporcionais à parte dentro do período).
- O cálculo vive em `packages/domain/src/habits/stats.ts`, puro, testado com tabelas de casos; servidor e telas nunca recalculam por conta própria.

### 2.6 Meta: tipos, fonte e progresso

- **`numeric`**: `start_value`, `target_value` (diferente do inicial; alvo **menor** que o inicial é meta de redução, ex.: peso), `unit`.
- **`boolean`**: concluída ou não; progresso 0 % ou 100 %.
- **`milestones`**: marcos com título e data opcional; progresso = marcos concluídos ÷ total.

Fonte (`source`, lista fechada e extensível): `manual` (registros de progresso em `goal_checkins`, cada um com data e o **valor atual** naquela data) e `habit` (ligada a um hábito, com `habit_metric` = `sum` — soma das quantidades — ou `days` — dias cumpridos —, contados de `start_day` até hoje). Pergunta 4 confirma. Meta de hábito só pode ser `numeric`. As fases 5 e 6 acrescentam `finance` e `project` sem mudar o resto.

**Valor atual**: `manual` → último registro (ou `start_value`); `habit` → `start_value + métrica`. **Percentual** = (atual − inicial) ÷ (alvo − inicial), limitado a [0, 100]. **Ritmo ideal** = reta de `start_value` em `start_day` até `target_value` em `due_day`. **Projeção**: velocidade média desde o início (atual − inicial) ÷ dias decorridos, projetada até o alvo; sem velocidade positiva, "sem projeção". **Status**: `completed` quando atingiu (ou o dono marcou, em `boolean`/`milestones`), `no_due` sem prazo, `behind` quando o percentual está mais de **5 pontos** abaixo do ideal de hoje ou o prazo passou sem atingir, senão `on_track`. Cálculo em `packages/domain/src/goals/progress.ts`, puro.

Meta concluída grava `completed_at`; voltar abaixo do alvo (registro corrigido) reabre. Meta pode ser **arquivada** (some das listas ativas, histórico fica).

### 2.7 Roda da Vida usa as áreas da vida do usuário

A tabela `life_areas` existe desde a fase 0, com seis áreas padrão editáveis (Saúde, Finanças, Carreira, Estudos, Relacionamentos, Lazer). A Roda usa **essas** áreas, na ordem delas. Uma avaliação por **mês** (`AAAA-MM`): nota inteira 0–10 por área e uma nota de texto opcional por área. Pode avaliar o mês atual e meses passados; mês futuro é recusado. Área apagada depois sai do radar dos meses novos e continua no histórico com o nome que tinha (o histórico guarda `life_area_id`; o nome vem da área, mesmo apagada logicamente). Pergunta 5 confirma.

### 2.8 Hábito na agenda: provedor novo, sem mexer nos outros

Como previsto no ADR 0010 e em I11 da fase 2: fonte nova `habits` e `kind` novo `habit` em `packages/contracts/src/agenda.ts`, provedor em `packages/domain/src/agenda/providers/habits.ts`, uma linha no registro. Um item por hábito agendado por dia, **dia inteiro**, com `meta` = `{ habitId, value, target, unit, done }`. Onde aparece na tela é a pergunta 1.

### 2.9 Lembrete de hábito: o mesmo horizonte das rotinas

`reminder_time` (`HH:MM`) opcional. O job `agenda.reminder_horizon` (fase 2) passa a gerar também lembretes de hábito, com `source = 'habit'` em `REMINDER_SOURCES`, um por dia agendado nos próximos 30 dias. Registrar o hábito como cumprido **antes** do horário cancela o lembrete daquele dia; desfazer não o recria (o horizonte recria na rodada seguinte se ainda couber). Em `weekly`, o lembrete vale para todo dia até a semana atingir a meta. A coluna `reminders.entity_type` não tem `CHECK`: não há rebuild.

### 2.10 Integração com outras áreas (resumo e testes)

| Id  | Ligação                                                                                           | Teste obrigatório                                       |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| I1  | Hábito agendado aparece no feed da agenda (`habits`) e na Agenda de hoje com valor e meta         | `packages/domain`: provedor; `apps/web`: Agenda de hoje |
| I2  | Registrar na Início, no chip da agenda ou na tela de hábitos é o mesmo serviço e invalida as três | `apps/web`: cache                                       |
| I3  | Lembrete de hábito no sino; cumprir antes cancela o do dia                                        | `packages/domain`: horizonte                            |
| I4  | Meta alimentada por hábito muda quando o hábito é registrado                                      | `packages/domain`: integração                           |
| I5  | Hábito e meta ligados a nota (`page_id`); a nota mostra os itens ligados no painel existente      | `packages/domain` + `apps/web`                          |
| I6  | Busca acha hábito (título) e meta (título + descrição); paleta de comandos abre                   | `packages/domain`: busca                                |
| I7  | Área da vida liga hábito, meta e Roda; apagar área não apaga hábito/meta (fica "sem área")        | `packages/domain`                                       |
| I8  | Atividade e desfazer em toda escrita (registro, meta, marco, Roda)                                | `packages/domain`                                       |
| I9  | Exportação e backup incluem as tabelas novas; importação restaura                                 | `packages/domain`: export                               |
| I10 | Fases 5 e 6 entram como `source` nova de meta sem mudar rota nem tela de meta                     | `packages/domain`: fonte de teste registrada            |

## 3. Esquema

### 3.1 Tabelas novas (migração `0010_goals_habits.sql`)

Todas com `baseColumns()` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`) e índices parciais `deleted_at is null`, como nas fases anteriores.

**`habits`**

| Coluna           | Tipo                     | Regra                                                      |
| ---------------- | ------------------------ | ---------------------------------------------------------- |
| `title`          | text                     | 1–120                                                      |
| `icon`           | text null                | emoji ou nome de ícone, ≤ 16                               |
| `life_area_id`   | text null → `life_areas` | do mesmo usuário                                           |
| `kind`           | text                     | `check` \| `quantity` (`CHECK`)                            |
| `target`         | real null                | `quantity`: > 0, ≤ 1 000 000; `check`: nulo                |
| `unit`           | text null                | ≤ 24; só `quantity`                                        |
| `step`           | real null                | incremento do toque, > 0, ≤ `target`×10; padrão = `target` |
| `frequency`      | text                     | `daily` \| `weekdays` \| `weekly` (`CHECK`)                |
| `days_of_week`   | text null                | só `weekdays`, dígitos `0`–`6`                             |
| `times_per_week` | integer null             | só `weekly`, 1–7                                           |
| `reminder_time`  | text null                | `HH:MM`                                                    |
| `start_day`      | text                     | `AAAA-MM-DD`, padrão hoje                                  |
| `archived_at`    | integer null             |                                                            |
| `page_id`        | text null → `pages`      |                                                            |
| `position`       | integer                  | ordem da lista                                             |
| `revision`       | integer                  | revisão otimista (409), como na fase 2                     |

Índices: `habits_pos_idx (user_id, position)`, `habits_page_idx` parcial.

**`habit_logs`**: `habit_id` → `habits`, `day` text, `value` real ≥ 0. Únicos: `habit_logs_uq (user_id, habit_id, day)` parcial. Índice `habit_logs_day_idx (user_id, day)` parcial.

**`goals`**

| Coluna                         | Tipo                     | Regra                                                             |
| ------------------------------ | ------------------------ | ----------------------------------------------------------------- |
| `title`                        | text                     | 1–120                                                             |
| `description`                  | text null                | ≤ 2 000                                                           |
| `life_area_id`                 | text null → `life_areas` |                                                                   |
| `kind`                         | text                     | `numeric` \| `boolean` \| `milestones` (`CHECK`)                  |
| `unit`                         | text null                | ≤ 24; só `numeric`                                                |
| `start_value` / `target_value` | real null                | só `numeric`; diferentes; \|v\| ≤ 1e9                             |
| `source`                       | text                     | `manual` \| `habit` (`CHECK`; fases 5/6 acrescentam por migração) |
| `habit_id`                     | text null → `habits`     | só `source = habit`                                               |
| `habit_metric`                 | text null                | `sum` \| `days`                                                   |
| `start_day`                    | text                     |                                                                   |
| `due_day`                      | text null                | ≥ `start_day`                                                     |
| `completed_at` / `archived_at` | integer null             |                                                                   |
| `page_id`                      | text null → `pages`      |                                                                   |
| `position`, `revision`         | integer                  |                                                                   |

**`goal_checkins`**: `goal_id`, `day`, `value` real, `note` text null ≤ 500. Índice `(user_id, goal_id, day)` parcial (vários no mesmo dia são permitidos; vale o último por `created_at`).

**`goal_milestones`**: `goal_id`, `title` 1–120, `due_day` null, `done_at` integer null, `position`.

**`life_wheel_scores`**: `month` text `AAAA-MM`, `life_area_id` → `life_areas`, `score` integer 0–10 (`CHECK`), `note` text null ≤ 500. Único `(user_id, month, life_area_id)` parcial.

### 3.2 Colunas novas

Nenhuma em tabela existente. `REMINDER_SOURCES` ganha `habit` só no contrato (sem `CHECK` no banco).

### 3.3 Migração

Só `CREATE TABLE` e `CREATE INDEX`; nada reconstruído, sem backfill. `migrate.test.ts`: banco com 0000–0009 e dados de todas as áreas recebe 0010 e nada some. Backup `pre_migration` antes, como sempre.

### 3.4 Registro de entidades

| Tipo               | Tabela              | `linkable` | `undoable` | `searchDoc`        |
| ------------------ | ------------------- | ---------- | ---------- | ------------------ |
| `habit`            | `habits`            | sim        | sim        | título             |
| `habit_log`        | `habit_logs`        | não        | sim        | —                  |
| `goal`             | `goals`             | sim        | sim        | título + descrição |
| `goal_checkin`     | `goal_checkins`     | não        | sim        | —                  |
| `goal_milestone`   | `goal_milestones`   | não        | sim        | —                  |
| `life_wheel_score` | `life_wheel_scores` | não        | sim        | —                  |

`habit_log` e `goal_checkin` não recebem tag nem vínculo. As escritas de `habit_logs`, `goals` e `life_wheel_scores` entram em `transaction-guard.test.ts` só se precisarem de `Core.transaction` (escrita em mais de uma tabela).

## 4. Serviços de domínio

### 4.1 Módulos puros (sem banco)

- `habits/schedule.ts`: `isScheduled(habit, day)`, `weekOf(day, weekStartsOn)`, `scheduledDays(habit, from, to)`.
- `habits/stats.ts`: `streaks(habit, logs, today)`, `completionRate(habit, logs, from, to, today)`, `heatmap(habit, logs, from, to)` (nível 0–4 por dia: 0 sem registro, 4 cumprido, 1–3 frações da meta), `series(logs, from, to, bucket: 'day'|'week'|'month')`, `compare(periodA, periodB)`.
- `goals/progress.ts`: `currentValue`, `percent`, `idealAt(day)`, `projection`, `status`, `series` (pontos reais e reta ideal para o gráfico).

Teto de cálculo: estatística aceita no máximo **3 anos** de janela por chamada; o calor é sempre 12 meses (53 semanas).

### 4.2 `HabitsService` (`services/habits.ts`)

`list({ includeArchived })`, `get(id)`, `create`, `update(id, baseRevision, patch)`, `archive(id)`, `unarchive(id)`, `remove(id)` (exclusão lógica + desfazer), `reorder(ids)`, `today(day?)` (hábitos agendados no dia com valor, meta, cumprido e progresso da semana), `setLog(id, day, value)`, `incrementLog(id, day, delta)`, `clearLog(id, day)`, `stats(id, { from, to, bucket })`. Todas as escritas por `core.mutate*`; o registro cancela o lembrete do dia (2.9) e recalcula metas ligadas só na leitura (não há valor denormalizado).

Validação: `day` ≤ hoje e ≥ `start_day`; hábito arquivado aceita registro só em dias até `archived_at`; `delta` pode ser negativo (botão −), resultado nunca < 0.

### 4.3 `GoalsService` (`services/goals.ts`)

`list({ status?, includeArchived })`, `get(id)` (com progresso calculado), `create`, `update`, `archive`, `unarchive`, `remove`, `reorder`, `complete(id)` / `reopen(id)` (`boolean` e `milestones`), `addCheckin(id, { day, value, note })`, `removeCheckin`, `addMilestone`, `updateMilestone`, `removeMilestone`, `reorderMilestones`, `progress(id)` (série real, reta ideal, projeção, status). Meta de hábito recusa check-in manual. Apagar um hábito ligado a metas é permitido: a meta continua com `source = habit`, passa a contar só os registros até a exclusão e mostra o aviso "hábito removido", com a ação "converter para manual" (o valor atual vira o primeiro check-in). Desfazer a exclusão do hábito religa a meta.

Registro de fontes de meta (`goals/sources.ts`): `manual` e `habit` implementam `{ currentValue, series }`; I10 registra uma fonte de teste.

### 4.4 `LifeWheelService` (`services/life-wheel.ts`)

`get(month)`, `range(fromMonth, toMonth)` (até 24 meses), `save(month, scores[])` (substitui o mês inteiro numa transação; desfazer devolve o mês anterior).

### 4.5 Ajustes em serviços existentes

- `agenda/providers/habits.ts` + registro + `AGENDA_SOURCE_IDS`/`AGENDA_KINDS`.
- `reminder-horizon.ts`: itens `habit`.
- `search.ts`: tipos novos.
- `exporter.ts` e importação: tabelas novas.
- `life-areas.ts`: apagar área zera `life_area_id` de hábitos e metas na mesma transação (I7).
- `pages`: o painel de itens ligados lista hábito e meta.

### 4.6 Jobs

Nenhum novo. O horizonte de lembretes já roda diariamente.

## 5. API (`/api/v1`, mesmas regras de sessão, CSRF, `Origin` e cota)

### 5.1 Hábitos

| Método e caminho                          | Uso                               |
| ----------------------------------------- | --------------------------------- |
| `GET /habits?archived=`                   | lista                             |
| `POST /habits`                            | cria                              |
| `GET /habits/:id`                         | detalhe                           |
| `PATCH /habits/:id`                       | edita (`baseRevision`, 409)       |
| `DELETE /habits/:id`                      | exclusão lógica                   |
| `POST /habits/:id/archive`, `/unarchive`  | arquivar                          |
| `PUT /habits/order`                       | reordenar                         |
| `GET /habits/today?day=`                  | hábitos do dia para Início e tela |
| `PUT /habits/:id/logs/:day`               | `{ value }` absoluto              |
| `POST /habits/:id/logs/:day/increment`    | `{ delta }`                       |
| `DELETE /habits/:id/logs/:day`            | zera o dia                        |
| `GET /habits/:id/stats?from=&to=&bucket=` | calor, sequências, taxas, série   |

### 5.2 Metas

| Método e caminho                                                                                                   | Uso                                 |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| `GET /goals?status=&archived=`                                                                                     | lista com progresso resumido        |
| `POST /goals`, `GET/PATCH/DELETE /goals/:id`                                                                       | CRUD                                |
| `POST /goals/:id/archive`, `/unarchive`, `/complete`, `/reopen`                                                    | estado                              |
| `PUT /goals/order`                                                                                                 | reordenar                           |
| `GET /goals/:id/progress`                                                                                          | série real, ideal, projeção, status |
| `POST /goals/:id/checkins`, `DELETE /goals/:id/checkins/:checkinId`                                                | progresso manual                    |
| `POST /goals/:id/milestones`, `PATCH/DELETE /goals/:id/milestones/:milestoneId`, `PUT /goals/:id/milestones/order` | marcos                              |

### 5.3 Roda da Vida

`GET /life-wheel?from=AAAA-MM&to=AAAA-MM` e `PUT /life-wheel/:month` (`{ scores: [{ lifeAreaId, score, note? }] }`).

### 5.4 Contratos (`packages/contracts`)

Arquivos novos `habits.ts`, `goals.ts`, `life-wheel.ts` com schemas de entrada e saída, listas fechadas (`HABIT_KINDS`, `HABIT_FREQUENCIES`, `GOAL_KINDS`, `GOAL_SOURCES`, `GOAL_HABIT_METRICS`, `GOAL_STATUSES`) e tetos em `LIMITS` (6.3). `agenda.ts` e `reminders.ts` ganham os valores novos. Sem campo de cálculo aceito na entrada (percentual, status, sequência são só saída).

### 5.5 Cliente do front

`apps/web/src/api/{habits,goals,life-wheel}.ts` + hooks. Chaves: `['habits']`, `['habits','today',day]`, `['habits',id,'stats',…]`, `['goals']`, `['goals',id,'progress']`, `['life-wheel',…]`. Registrar hábito invalida `['habits','today']`, as estatísticas do hábito, `['agenda']` e as metas ligadas (I2, I4).

## 6. Segurança

### 6.1 Entrada

Todo número passa por `z.number().finite()` com teto e casas decimais (`value`, `target`, `step`, `delta`: até 3 casas; valores de meta até 4); `NaN`/`Infinity`/notação exponencial absurda recusados. `day` e `month` com regex estrita **e** validação de calendário (sem 2026-02-30). Texto com tetos de 6.3, sem HTML (o front renderiza como texto). `icon`: lista curta de caracteres permitidos (um emoji ou nome de ícone do design system), nunca URL.

### 6.2 Isolamento e referências

Toda consulta com `scoped(userId)`. `life_area_id`, `habit_id`, `page_id` e ids de marco/check-in são conferidos como do mesmo usuário (6.6 das fases anteriores); id de outro usuário responde 404, nunca 403 (não confirma existência).

### 6.3 Tetos

100 hábitos ativos e 300 no total; 200 metas; 50 marcos por meta; 2 000 check-ins por meta; um registro por hábito por dia (único); `value` ≤ 1 000 000; janela de estatística ≤ 3 anos; Roda ≤ 24 meses por leitura; título 120, unidade 24, descrição 2 000, nota 500. Estourar responde 400/422 com código fechado.

### 6.4 Custo

Estatística e progresso são calculados na leitura, com orçamento: no máximo ~1 100 dias de logs por hábito por chamada (3 anos) e uma consulta indexada por hábito; `GET /habits/today` com 100 hábitos faz no máximo três consultas (hábitos, logs do dia, logs da semana).

### 6.5 Front e CSP

Gráficos em SVG desenhados pelo React, sem biblioteca nova, sem `innerHTML`, sem `<style>`; cor só por token (`data-area="goals"` e tons da área). CSP inalterada.

### 6.6 Testes de segurança obrigatórios

Recusa de número não finito, dia inválido e futuro; referência de outro usuário (área, hábito, nota) em toda rota; incremento concorrente soma certo; teto de hábitos e marcos; nenhum campo calculado aceito na entrada; texto com HTML aparece literal na tela.

## 7. Front

### 7.1 Rotas (substituem o `AreaPlaceholderPage` de `/metas`)

`/metas` (aba **Hoje**: hábitos do dia com registro rápido e metas ativas resumidas), `/metas/habitos` (lista e gerenciamento), `/metas/habitos/:id` (detalhe com calor, sequência, taxa, gráfico, comparação), `/metas/metas` (lista com status), `/metas/metas/:id` (detalhe com gráfico real × ideal, projeção, registros ou marcos), `/metas/roda-da-vida` (avaliação do mês, radar, evolução). Bloco lazy próprio.

### 7.2 Componentes

Gráficos novos em `packages/ui` (reutilizáveis pelas finanças na fase 5), em SVG, com tokens: `Heatmap`, `LineChart` (série + reta tracejada), `BarChart`, `RadarChart`, `ProgressRing` (se `progress.tsx` não cobrir). Cada gráfico tem descrição acessível (`role="img"` + `aria-label` com o resumo) e uma **tabela equivalente** acessível por botão "Ver como tabela". Formulários reutilizam `field`, `choice`, `overlays`.

### 7.3 Registro rápido

Botão grande de toque (≥ 44 px) com o incremento (`+250 ml`), botão − discreto, caixa para hábito `check`. Resposta otimista com reversão se a API falhar; toast "Desfazer" por 5 s.

### 7.4 Início

Cartão **"Hábitos de hoje"** abaixo de "Tarefas e rotinas do dia", com o registro rápido. Sem hábito agendado: estado vazio com atalho para criar.

### 7.5 Estados, teclado e celular

Vazio, carregando e erro em toda tela (padrão da fase 2). Calor navegável por setas com o valor do dia anunciado. 360 px: gráficos com rolagem horizontal própria, nunca estouro da página.

## 8. Dependências novas

Nenhuma. Gráficos em SVG próprio (custo: uns 4 componentes; benefício: zero dependência, CSP intacta, tokens de cor nativos, reuso na fase 5).

## 9. Plano de implementação

### 9.1 Pista A — contratos, banco e registro (bloqueia o resto)

- **A1** `packages/contracts`: `habits.ts`, `goals.ts`, `life-wheel.ts`, `LIMITS`, `agenda.ts`, `reminders.ts`, `index.ts` + testes.
- **A2** `packages/db`: `schema/goals.ts`, `0010_goals_habits.sql` + snapshot/journal, `migrate.test.ts`, `export.test.ts`.
- **A3** `packages/domain/src/entities.ts` (registro 3.4).

### 9.2 Pista B — domínio (depende de A)

- **B1** módulos puros (4.1) com tabelas de casos (sequência, taxa, semana, projeção, status).
- **B2** `HabitsService` + provedor da agenda + horizonte de lembretes (I1, I3).
- **B3** `GoalsService` + fontes (`manual`, `habit`) + `LifeWheelService` (I4, I7, I10).
- **B4** busca, exportação/importação, `life-areas` (I6, I7, I9) e integração.

### 9.3 Pista C — servidor (depende de A; rotas esperam as interfaces de B)

- **C1** `routes/{habits,goals,life-wheel}.ts` + testes de rota e de segurança (6.6), registro em `app.ts`.

### 9.4 Pista D — front (depende de A; começa contra `fake-api`)

- **D1** cliente e hooks + `fake-api`.
- **D2** gráficos em `packages/ui` + página do guia de estilo.
- **D3** telas de hábitos (Hoje, lista, formulário, detalhe) + cartão da Início + chip na agenda.
- **D4** telas de metas (lista, formulário, detalhe, marcos, registros).
- **D5** Roda da Vida.

### 9.5 Pista E/F — fechamento

Segurança, revisão e QA no Chrome em paralelo; correções; **F2** e2e `metas-habitos.spec.ts` (critério de pronto) e baselines `94-regressao-visual-metas.spec.ts` (Hoje, detalhe de hábito, detalhe de meta, Roda; claro/escuro; 1280/360) sem mexer nas antigas; **F3** medições (`docs/medicoes/fase-4.md`): `GET /habits/:id/stats` com 3 anos de logs p95 < 50 ms, `GET /habits/today` com 100 hábitos p95 < 30 ms, feed de mês com 50 hábitos p95 < 80 ms; **E** documentação (`docs/arquitetura.md`, ADR 0012, `SECURITY.md`, `PROGRESSO.md`).

### 9.6 Ordem e paralelismo

A1 → (A2 ∥ D1) → A3 → (B1 ∥ D2) → (B2 ∥ B3 ∥ C1 esqueleto ∥ D3 ∥ D4) → (B4 ∥ D5) → auditorias → correções → F2/F3 → E. Nenhum par de pistas paralelas edita o mesmo arquivo; `pt-BR.ts` só recebe acréscimos, em blocos por pista.

## 10. Riscos

| Id  | Risco                                            | Mitigação                                                                                                                                                                         |
| --- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Regras de sequência discutíveis ("hoje quebra?") | regra única em módulo puro (2.5), confirmada na pergunta 3, com tabela de casos                                                                                                   |
| R2  | Estatística lenta com histórico longo            | uma linha por dia, índice por hábito/dia, teto de 3 anos, medição F3                                                                                                              |
| R3  | Gráficos sem biblioteca ficarem pobres           | quatro componentes focados, tabela equivalente, baselines visuais                                                                                                                 |
| R4  | Grade do calendário poluída por hábitos          | pergunta 1                                                                                                                                                                        |
| R5  | Mudar a meta diária de um hábito muda o passado  | "cumprido" é avaliado sempre com a meta **atual** (uma regra, sem histórico de metas); `sum` não depende da meta; a tela de edição avisa que sequência e calor serão recalculados |
| R6  | Fuso trocado no meio do histórico                | o dia é texto local gravado (2.2); não se recalcula                                                                                                                               |

## 11. Perguntas para o dono do produto

1. **Onde os hábitos aparecem no calendário?** Recomendação: na visão **Agenda** (lista) e na **Agenda de hoje** da Início, como item de dia inteiro com o valor ("Água 1,5/3 L"); na **grade** de mês/semana/dia ficam **escondidos por padrão**, com a fonte "Hábitos" na barra lateral para ligar quando quiser. Motivo: 6 hábitos por dia viram 6 chips em cada dia do mês e escondem os compromissos.
2. **Registro retroativo**: recomendação: pode registrar **qualquer dia passado** desde o início do hábito, nunca dia futuro; corrigir o passado muda a sequência (o número fica honesto).
3. **Sequência**: recomendação: a regra da seção 2.5 — dias agendados seguidos (dia fora da agenda não quebra; hoje não quebra até acabar); em "X vezes por semana", conta **semanas** cumpridas.
4. **Meta alimentada por hábito**: recomendação: duas formas, escolhidas na meta — **soma das quantidades** (ex.: páginas lidas, litros) ou **número de dias cumpridos** — contadas desde o início da meta. Conversões ("20 páginas = 1 livro") ficam fora; "ler 24 livros" continua manual.
5. **Roda da Vida**: recomendação: usar as **suas áreas da vida** (as 6 padrão, editáveis em Configurações), **uma avaliação por mês**, editável a qualquer momento para o mês atual e os passados.
6. **Meta ligada a tarefas agora?** Recomendação: **não**; meta por tarefas entra na fase 6, junto com projetos (progresso = tarefas concluídas do projeto). Nesta fase, só manual e por hábito.

## 12. Anexo — o que foi conferido no código

- `life_areas` (fase 0) com seis áreas padrão em `services/life-areas.ts` (`DEFAULT_LIFE_AREAS`), CRUD e reordenação com desfazer.
- `routines`/`routine_checks` (dia `AAAA-MM-DD`, `days_of_week` `0`–`6`) como modelo de dia local e agenda semanal.
- Feed por provedores (`AGENDA_SOURCE_IDS`, `AGENDA_KINDS` em `packages/contracts/src/agenda.ts`; `agenda/providers/*`), e I11 da fase 2.
- `REMINDER_SOURCES` em `packages/contracts/src/reminders.ts`; `reminders.entity_type` sem `CHECK` (sem rebuild).
- `settings.calendar.weekStartsOn` (padrão domingo).
- Rota `/metas` hoje é `AreaPlaceholderPage area="goals"` (`apps/web/src/router.tsx`); token `[data-area='goals']` em `packages/ui/src/styles/tokens.css`.
- Início: `pages/home/{today-agenda,today-tasks}.tsx`.
