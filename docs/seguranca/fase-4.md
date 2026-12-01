# Auditoria de segurança: fase 4 (Metas e Hábitos)

Data: 17/11/2026. Escopo: os 19 commits de `6f8abd0` (contrato aprovado) a `335af79` (HEAD
na hora da auditoria), na árvore de trabalho com um arquivo não rastreado de outro agente
(`scripts/bench-habits.ts`). A superfície nova é
`packages/contracts/src/{habits,goals,life-wheel}.ts` e os acréscimos em
`{common,agenda,reminders,settings,pages}.ts`, `packages/db/drizzle/0010_goals_habits.sql` e
`packages/db/src/schema/goals.ts`, `packages/domain/src/{habits,goals}/**`,
`packages/domain/src/services/{habits,goals,life-wheel,life-areas,reminder-horizon,reminders,agenda,pages,settings}.ts`,
`packages/domain/src/agenda/providers/habits.ts`, `apps/server/src/routes/{habits,goals,life-wheel,pages}.ts`,
`apps/web/src/api/{habits,goals,life-wheel}*.ts`, `apps/web/src/pages/goals/**`,
`apps/web/src/pages/home/today-habits.tsx` e `packages/ui/src/components/charts/**`.

Referências: `SECURITY.md`, `docs/seguranca/fase-3.md` (formato e régua),
`docs/contratos/fase-4.md` (seções 2, 3, 5 e 6 inteiras), decisão 14 do `PROGRESSO.md`, OWASP
ASVS nível 2 e OWASP Top 10 adaptados a um app local de um usuário.

Método: leitura do código sem confiar em comentários e ataque ao servidor montado com
`createApp` + `app.request`, passando pela pilha real (Host, Origin, `Sec-Fetch-Site`, CSRF,
cabeçalho próprio, tipo de conteúdo, sessão, Zod, serviço, SQLite). Cofre real em pasta
temporária (`os.tmpdir()`), exportação real gerada pelos serviços e adulterada linha a linha
para a importação hostil. Para o horizonte de lembretes e para contar consultas, o `Core` foi
montado como nos testes de domínio, com relógio fixo. A pasta `data/` do repositório **não**
foi tocada; nenhuma sonda abriu socket para fora do loopback. As sondas ficaram em
`%TEMP%\opencode\seg4\` (fora do repositório) e estão listadas na seção 9.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 0          |
| Média       | 1          |
| Baixa       | 3          |
| Informativo | 4          |

Veredito de segurança: **pode avançar de fase** pela mesma régua das fases 1, 2 e 3 (nenhum
achado crítico ou alto aberto). As defesas centrais resistiram: entrada estrita e sem campo
calculado, `day`/`month` com regex e calendário, tetos de 100/300 hábitos, 200 metas, 50
marcos, 2 000 check-ins e 24 meses de Roda, isolamento por usuário em toda leitura e escrita
nova, incremento somado no banco, revisão otimista, CSRF/Origin/cabeçalho próprio e sessão em
todas as rotas que alteram, gráficos em SVG desenhados pelo React como texto, nenhuma
dependência nova e CSP exatamente a da fase 3.

Recomendação: corrigir **SEG-4-01** nesta fase. O teto de três anos não vale para a sequência,
para o recorde nem para a métrica `days` de meta: um `start_day` em `0100-01-01` (aceito pela
API e por uma importação) faz uma leitura de estatística custar ~0,9 s e um `GET /goals` com
cinco metas custar 4,4 s no thread único — com 200 metas, ~3 minutos. **SEG-4-02** é
endurecimento da importação (integridade e disponibilidade, sem vazamento encontrado) e vale
fechar antes de aceitar exportação de terceiros. Os demais são endurecimento/contrato.

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                                                          | Onde                                                                                                                                                                               | Estado                    |
| -------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| SEG-4-01 | Média       | `start_day` sem piso faz a estatística e a meta `days` varrerem ~700 mil dias e travarem o thread                                               | `packages/domain/src/habits/stats.ts:277,302,347,373`; `packages/domain/src/goals/sources.ts:282`; `packages/domain/src/services/habits.ts:1166-1179`; `services/goals.ts:566-575` | confirmado por medição    |
| SEG-4-02 | Baixa       | Importação não confere dono nem limites das 6 tabelas: FK entre usuários e valores fora do contrato entram                                      | `packages/domain/src/vault.ts:563-593`; `packages/db/src/export.ts:87-111`; `packages/db/drizzle/0010_goals_habits.sql:59-60,77,107-108,125`                                       | confirmado por exploração |
| SEG-4-03 | Baixa       | Reordenar metas e marcos com id de outro usuário responde 400, não o 404 do contrato                                                            | `packages/domain/src/services/goals.ts:877-889,1110-1122`; contraste em `services/habits.ts:1040-1045`                                                                             | confirmado por exploração |
| SEG-4-04 | Baixa       | Títulos de meta e nomes de área da Roda chegam à tela sem isolamento bidi (as telas de hábito já usam `bdi`)                                    | `apps/web/src/pages/goals/goal-detail-page.tsx:274`; `goals-list-page.tsx:244`; `life-wheel-charts.tsx:126`; `packages/ui/src/components/charts/radar-chart.tsx:198-207`           | confirmado por exploração |
| SEG-4-05 | Informativo | `GET /habits/today?day=` aceita dia futuro; só a escrita recusa                                                                                 | `packages/domain/src/services/habits.ts:1055-1059`                                                                                                                                 | confirmado por exploração |
| SEG-4-06 | Informativo | Com 100 hábitos com lembrete o teto de 2 000 pendentes é sempre atingido e o job falha a cada hora (a ordem "mais próximo primeiro" está certa) | `packages/domain/src/services/reminder-horizon.ts:588,596-608,661-683,813-818`                                                                                                     | confirmado por medição    |
| SEG-4-07 | Informativo | `GET /habits/today` com 100 hábitos faz 4 consultas, não as 3 do contrato                                                                       | `packages/domain/src/services/habits.ts:1061-1070`; `packages/domain/src/services/settings.ts:89-96`                                                                               | confirmado por medição    |
| SEG-4-08 | Informativo | O recorte de logs da estatística chega a ~2× a janela de três anos por causa do período anterior de comparação                                  | `packages/domain/src/services/habits.ts:1166-1179`                                                                                                                                 | confirmado por leitura    |

## 3. Achados

### SEG-4-01 (Média): `start_day` sem piso faz a estatística e a meta `days` varrerem ~700 mil dias

**Descrição.** O contrato promete que "estatística aceita no máximo **3 anos** de janela por
chamada" (4.1) e que o custo é "no máximo ~1 100 dias de logs por hábito por chamada" (6.4).
O recorte dos **logs** respeita isso (`streakFrom = today − 1 095`, `habits.ts:1169`), mas os
laços que **contam dias** não respeitam: partem de `habit.start_day`/`goal.start_day` sem
piso nem janela.

- `dailyStreak` (`stats.ts:277`) desce de hoje até `habit.startDay`;
- `dailyBest` (`stats.ts:302`) sobe de `habit.startDay` até hoje;
- `weeklyStreak`/`weeklyBest` (`stats.ts:347,373`) percorrem semanas desde `habit.startDay`;
- a fonte `habit` com `habitMetric = 'days'` (`sources.ts:282`) percorre
  `max(goal.startDay, habit.startDay)` até hoje, **sem nenhum teto** — nem os três anos.

`start_day` entra pela API com `daySchema` (regex + calendário) e o serviço só recusa futuro
(`services/habits.ts:822-827`; `services/goals.ts:629-630` não recusa nem futuro). `0000-01-01`
é recusado por `parseDay`, mas `0100-01-01` passa: `Date.UTC(100, …)` é o ano 100 de verdade.
A partir daí são **703 777 dias** até 17/11/2026.

**Como reproduzir.** Sondas `probe3.ts` e `probe10.ts`, com o app montado como nos testes de
rota:

```
POST /habits {"title":"Hábito desde 0100",...,"startDay":"0100-01-01"}   → 201
GET /habits/{id}/stats?from=2026-11-16&to=2026-11-16                    → 200 em  926 ms
GET /habits/{id}/stats?from=2023-11-18&to=2026-11-17                    → 200 em  911 ms
POST /goals {"source":"habit","habitMetric":"days","startDay":"0100-01-01",...} → 201
GET /goals (1 meta)                                                      → 200 em  896 ms
GET /goals/{id}/progress                                                 → 200 em  893 ms
GET /goals (5 metas, cada uma com a mesma conta)                         → 200 em 4 395 ms
criação das 5 metas                                                      → 8 728 ms
```

A conta é linear no número de metas: 200 metas (o teto de 6.3) ligadas ao mesmo hábito fariam
`GET /goals` gastar ~176 s no thread único — a tela de metas simplesmente não abre. O caso não
exige sessão de outro dono nem escrita concorrente: um `start_day` digitado errado, ou uma
exportação hostil importada (SEG-4-02), basta. `GET /habits/today` com o mesmo hábito continua
em 2 ms; o problema é só a estatística e a fonte `days`.

**Recomendação.** Três mudanças pequenas, todas com teste:

1. Limitar os laços de sequência/recorde à mesma janela de logs que a consulta já lê
   (`LIMITS.habitStatsWindowDays`), documentando que o "recorde de todo o histórico" vale para
   os três anos guardados — ou pré-calcular as sequências na escrita, se o dono quiser o
   histórico inteiro.
2. Na fonte `days`, contar dias cumpridos com uma consulta indexada (ou percorrer só os dias
   agendados dentro da janela), em vez de um laço por dia desde `start_day`; no mínimo, aplicar
   o mesmo teto de três anos.
3. Recusar `start_day` absurdo na entrada (por exemplo, anterior a 1900) com `400` de código
   fechado, na criação e na edição, e cobrir `0100-01-01` num teste de custo/iterações.

### SEG-4-02 (Baixa): a importação não confere dono nem limites das 6 tabelas

**Descrição.** `setupFromExport` valida apenas o **formato** do envelope
(`exportDataSchema`, `vault.ts:563-566`) e entrega cada linha crua a `loadTable`
(`db/export.ts:87-111`). O banco só barra o que tem `CHECK`: `score` 0–10, `kind`/`source`/
`frequency` das listas fechadas e `habit_logs.value >= 0` (`0010_goals_habits.sql:59-60,77,107-108,125`).
Não há conferência de que `life_area_id`, `habit_id`, `page_id` e `goal_id` pertencem ao
**mesmo** `user_id` da linha, nem dos tetos de 6.3 (`value` ≤ 1 000 000, `target` > 0, dia e
mês válidos, título 120 etc.).

**Como reproduzir.** Sondas `probe4.ts` e `probe8.ts`: exportação real gerada por
`services.exporter`, `data.json` adulterado e `setupFromExport` numa pasta vazia.

```
score 11                → recusou: CHECK constraint failed: life_wheel_scores_score_ck
goal kind "evil"        → recusou: CHECK constraint failed: goals_kind_ck
habit kind "evil"       → recusou: CHECK constraint failed: habits_kind_ck
habit_logs.value -1     → recusou: CHECK constraint failed: habit_logs_value_ck
habit.life_area_id de outro usuário (FK existe)              → importou (22 linhas)
goal.habit_id de outro usuário (FK existe)                   → importou (22 linhas)
duas linhas de habit_logs com value 1e308                    → importou; GET /goals → 400 "Valor de progresso inválido."
habits.target = -5                                           → importou; GET /habits devolve target -5
habit_logs.day = "2026-02-30"                                → importou
```

Não encontrei caminho de **leitura** entre usuários com essas referências: toda consulta filtra
`user_id` e, quando o pai é de outro dono, o item é descartado ou cai em "não encontrado"
(`life-wheel` filtra pelas áreas do dono em `scoresOfRows`; a fonte `habit` devolve
`habitRemoved` sem título; o painel da nota exige a nota do dono). O dano é de integridade e de
disponibilidade: a lista de metas pode passar a responder `400` para sempre por causa de duas
linhas, e o banco fica com dados que a API nunca aceitaria.

**Recomendação.** Validar cada linha na importação, antes de `loadTable`: (a) o pai
(`life_area_id`, `habit_id`, `page_id`, `goal_id`, `checkin_id`/`milestone_id`) existe **e**
tem o mesmo `user_id`; (b) os limites e formatos de 6.3 (valor, dia/mês, título, unidade,
nota); (c) `habit_metric`/`kind` coerentes. Uma verificação pós-carga em transação, com
mensagem fechada e rollback, resolve sem migração; `CHECK` de coluna pode vir depois. Acrescentar
os casos acima ao teste de ida e volta (`backup.test.ts:522`) — hoje ele cobre só a exportação
honesta.

### SEG-4-03 (Baixa): reordenar metas e marcos com id de outro usuário responde 400, não 404

**Descrição.** O contrato 6.2 diz que id de marco/check-in de outro usuário responde **404,
nunca 403** (e a mesma regra vale para meta, hábito, área e nota). `HabitsService.reorder` faz
isso certo: confere cada id contra os hábitos vivos do dono e lança `NotFoundError`
(`habits.ts:1040-1045`). `GoalsService.reorder` e `reorderMilestones` comparam o conjunto
recebido com o conjunto **do dono** e lançam `ValidationError` (400) quando não bate
(`goals.ts:877-889` e `1110-1122`). O mesmo acontece quando o `:id` da meta é de outro usuário:
`milestonesOf` devolve lista vazia e a validação responde 400, sem passar por `findGoal`.

**Como reproduzir.** Sonda `probe2.ts`:

```
PUT /goals/order {"ids":[<meta de outro usuário>]}                     → 400 validation_error
PUT /goals/{minha}/milestones/order {"ids":[<marco alheio>]}           → 400 validation_error
PUT /goals/{meta alheia}/milestones/order {"ids":[...]}                → 400 validation_error
PUT /habits/order {"ids":[<hábito alheio>]}                            → 404 not_found  (contraste)
```

Não há oráculo de existência: meta alheia e id inexistente dão a mesma resposta 400 com a
mesma mensagem. É desvio de contrato e de consistência, não vazamento. A rota não aparece na
lista de referências alheias de `goals.test.ts:605`, por isso a suíte não pegou.

**Recomendação.** Em `reorder`, buscar cada id com `scoped(goals, userId)` e lançar
`NotFoundError` no primeiro que faltar; em `reorderMilestones`, chamar `findGoal` antes e
conferir cada marco com `findMilestone`. Acrescentar as duas rotas ao teste de referência
alheia.

### SEG-4-04 (Baixa): títulos de meta e nomes de área da Roda chegam à tela sem isolamento bidi

**Descrição.** A fase 2 fechou o SEG-2-04 desenhando o texto da agenda com `<bdi>`/`dir="auto"`
e registrou como risco aceito "exportação ou tela futura que não use o mesmo cuidado"
(`SECURITY.md:69`). A fase 4 tem as duas coisas: as telas de **hábito** usam `<bdi>`
(`habits-page.tsx:413`, `habit-detail-page.tsx:196,434`, `habit-quick-log.tsx:148,156`), mas as
de **meta** não (`goal-detail-page.tsx:274`, `goals-list-page.tsx:244`) e os rótulos da Roda
(`life-wheel-charts.tsx:126`) vão para `<text>` do SVG e para a tabela equivalente sem
isolamento. O título é guardado literalmente (sonda `probe6.ts`: `"\u202Egnp.100"` volta igual
da API), então um RLO/PDF no dado — digitado ou vindo de exportação — pode inverter ou
sobrepor o texto na tela, inclusive um "100%" falso ao lado de uma meta vazia.

Não há script: React escapa texto e atributo, e o SVG recebe o rótulo como nó de texto (o
teste `goal-list-page.test.tsx:139` prova `<b>negrito</b>` literal). O risco é de
**spoofing visual**, como no SEG-2-04.

**Recomendação.** Envolver título de meta, nome da área e células da tabela em `<bdi>` (ou
`dir="auto"`); no SVG, usar a classe `[unicode-bidi:isolate]` que o calendário já usa
(`fullcalendar-adapter.tsx:186`), ou remover marcas de direção só na exibição. Teste com RLO
como `agenda-item.test.tsx:143`.

### SEG-4-05 (Informativo): `GET /habits/today?day=` aceita dia futuro

**Descrição.** O contrato 4.2 fixa `day ≤ hoje` na validação do serviço, e a escrita cumpre
(`assertLoggableDay`, `habits.ts:286-298`). A leitura `today(day?)` só faz `parseDay`
(`habits.ts:1055-1059`): `GET /habits/today?day=2026-11-18` devolve 200 com os hábitos
agendados e a semana daquele dia futuro (sonda `probe1.ts`, hoje 17/11). É leitura, não cria
nem altera nada; a tela não pede dia futuro.

**Recomendação.** Recusar `day > hoje` também em `today` (mesmo `ValidationError` e mensagem
da escrita) ou documentar que a rota aceita qualquer dia passado ou futuro como consulta.

### SEG-4-06 (Informativo): com 100 hábitos com lembrete o teto de 2 000 pendentes é sempre atingido

**Descrição.** A ordem de criação está certa: `desired` é ordenado por `occurrenceAt`, depois
`dueAt`, e o mais próximo primeiro; o evento de amanhã entra mesmo tendo sido o último a ser
gerado (`reminder-horizon.ts:664-683`). O problema é aritmético: 100 hábitos ativos
(`LIMITS.activeHabits`) com `reminder_time` e frequência diária geram 3 000 pendências em 30
dias, contra o teto de 2 000 (`MAX_PENDING_OCCURRENCE_REMINDERS`). No máximo legítimo, a rodada
**sempre** termina `capped = true`; o job passa a lançar `IntegrityError` em toda rodada
(`reminder-horizon.ts:813-818`, comportamento coberto por `reminder-horizon.test.ts:347`) e os
~10 dias mais distantes ficam sem lembrete, contra o "um por dia agendado nos próximos 30
dias" (2.9).

**Como reproduzir.** Sonda `probe5.ts`, com relógio fixo em 17/11/2026 10:00 em São Paulo:

```
100 hábitos diários com reminderTime (50 às 23:00, 50 às 08:00) + 1 evento amanhã 09:00
rodada 1: created=2000 pending=2000 capped=true iterations=100   (4 123 ms)
rodada 2: created=0    pending=2000 capped=true                  (106 ms)
pendentes: habit=1999 event=1; primeiro=2026-11-17; evento de 18/11 guardado: sim
```

**Recomendação.** Tratar o teto como truncamento normal (registrar `warn` com a contagem,
devolver `nextRunAt` e não derrubar o job) ou elevar o teto para caber 100 × 30 + outras
fontes; separar por fonte também resolve. Não é falha de segurança: nenhum dado vaza e a ordem
está correta.

### SEG-4-07 (Informativo): `GET /habits/today` com 100 hábitos faz 4 consultas, não 3

**Descrição.** O contrato 6.4 diz "no máximo três consultas (hábitos, logs do dia, logs da
semana)". A sonda `probe5.ts`, contando `prepare` no driver, vê quatro: `select timezone from
users` (`userTimeZone`, `settings.ts:89-96`), `select … from habits`, e os dois `select … from
habit_logs` (`habits.ts:1061-1070`). A leitura do fuso não usa `cachedSettings`, que já tem o
fuso em memória. Custo desprezível (chave primária; 5,7 ms com 100 hábitos via rota), mas o
número do contrato não fecha.

**Recomendação.** Ler o fuso de `cachedSettings(core, userId).calendar.timeZone` (ou passar o
`Settings` já lido para `today`) e ajustar o teste para contar o total, não só as três
consultas de dados.

### SEG-4-08 (Informativo): o recorte de logs da estatística chega a ~2× a janela de três anos

**Descrição.** `stats` escolhe o início da leitura como o **mínimo** entre a janela pedida, o
calor (12 meses), a sequência (3 anos) e `previousFrom`
(`habits.ts:1166-1179`). Como `previousFrom = addDays(previousTo, −span)` e `span` pode ser
1 095, com `from = today − 1 095` a leitura começa em `today − 2 191` e vai até hoje: ~2 192
dias, o dobro do "~1 100 dias por chamada" de 6.4. O comentário de
`STATS_LOOKBACK_DAYS` fala só da janela mais o calor e não conta o período anterior. Não há
impacto prático (no máximo uma linha por dia e há índice por `(user, habit, day)`), mas o
orçamento escrito não corresponde ao código.

**Recomendação.** Buscar o período anterior numa consulta própria (ou reaproveitar o mapa já
lido) e corrigir o comentário/teste de custo; se o orçamento for o número do contrato, cortar
a leitura em 1 100 dias e calcular a comparação a partir dos pontos da série.

## 4. Testes obrigatórios da 6.6

Todos os itens da seção 6.6 do contrato, mais os que esta tarefa pediu. "Coberto" aponta o
teste principal; as sondas confirmaram por fora.

| Item da 6.6                                                        | Status      | Cobertura                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Recusa de número não finito                                        | Coberto     | `apps/server/src/routes/habits.test.ts:451` (`1e400` vira `Infinity`, `"NaN"`, `1e999`) e `goals.test.ts:478`; `packages/contracts/src/habits.test.ts`/`goals.test.ts` (casas decimais e exponencial). Sonda `probe1.ts`: `1e-7`, `0.0001`, `1.2345`, `1000001`, `-1`, `1000000000.0001` → `400`.                              |
| Recusa de dia inválido e futuro                                    | Parcial     | Escrita: `habits.test.ts:349` (`2026-02-30`, futuro, anterior ao início), `goals.test.ts:478` (`2026-02-30`, futuro); sonda `probe1.ts` (`2026-13-01`, `2026-2-3`, `0000-01-01`) e `probe7.ts` (virada de fuso em Kiritimati: dia local aceito, seguinte `400`). Leitura `GET /habits/today?day=futuro` aceita — **SEG-4-05**. |
| Referência de outro usuário em toda rota (área, hábito, nota)      | Parcial     | `habits.test.ts:520`, `goals.test.ts:605`, `life-wheel.test.ts:264`, `pages-attached.test.ts:127`; domínio `habits.test.ts:498`, `goals.test.ts:640`; sondas `probe2.ts`/`probe7.ts`. **Falta** a ordem de metas/marcos, que responde 400 — **SEG-4-03**.                                                                      |
| Incremento concorrente soma certo                                  | Coberto     | `apps/server/src/routes/habits.test.ts:272` (`Promise.all` com +0,5 e +0,75 sobre 1,75 → 3,0), domínio `habits.test.ts:379`; sonda `probe2.ts` (rajada de 30 incrementos). `setLog` × `incrementLog` são serializados pelo `better-sqlite3` síncrono; o incremento é `value = value + delta` no SQL (`habits.ts:757-789`).     |
| Teto de hábitos e de marcos                                        | Coberto     | Domínio `habits.test.ts:471` (100 ativos e 300 no total), rota `habits.test.ts:504` (101º → `409`); metas `goals.test.ts:578` (201ª), marcos `goals.test.ts:597` e rota `goals.test.ts:577` (51º), check-ins `goals.test.ts:616` (2 001º).                                                                                     |
| Nenhum campo calculado aceito na entrada                           | Coberto     | Rota `habits.test.ts:451` (`streak`, `done`, `revision`), `goals.test.ts:478` (`percent`, `status`, `progress`, `habitRemoved`); sonda `probe1.ts` (`completedAt`, `revision`, `status`, `percent`, `lifeAreaName` na Roda) → todos `400`.                                                                                     |
| Texto com HTML aparece literal na tela                             | Coberto     | `apps/web/src/pages/goals/goal-list-page.test.tsx:139` (`<b>` e `<script>`), `today-page.test.tsx:99` (`<b>água</b>`), servidor `life-wheel.test.ts:146`; sonda `probe1.ts` (título/ícone) e `probe6.ts` (RLO gravado literal). Gráficos: nós de texto do React.                                                               |
| Janela de estatística > 3 anos recusada                            | Coberto     | `apps/server/src/routes/habits.test.ts:416` (1 100 dias → `400`); sonda `probe1.ts` (1 096 dias → `400`) e contrato `habitStatsQuerySchema`.                                                                                                                                                                                   |
| Roda > 24 meses recusada                                           | Coberto     | `life-wheel.test.ts:165`; sonda `probe1.ts` (25 meses → `400`, 24 → `200`).                                                                                                                                                                                                                                                    |
| `/habits/today` com 100 hábitos no máximo em 3 consultas           | **Parcial** | Domínio `habits.test.ts:542` (1 consulta em `habits` + 2 em `habit_logs`); sonda `probe5.ts` mede 4 no total por causa do fuso — **SEG-4-07**. Tempo: 5,7 ms via rota.                                                                                                                                                         |
| Feed da agenda com muitos hábitos dentro do orçamento (SEG-2-01)   | Coberto     | Domínio `habits.test.ts:732` (corte no orçamento da fonte e sonda de truncamento); sonda `probe3.ts` (100 hábitos, janela de 62 dias, `limit=100`, 100 itens, `truncated=true`, 6,0 ms). O provedor consome um candidato por item e para em `limit+1` (`providers/habits.ts:101-145`).                                         |
| Horizonte com 100 hábitos × 30 dias e teto de 2 000 (mais próximo) | Coberto     | Sonda `probe5.ts`: 3 000 desejados, 2 000 criados, `capped=true`, `iterations=100`, evento de amanhã preservado. Comportamento do teto em `reminder-horizon.test.ts:347` e 30/dia em `:863`. O efeito colateral (job sempre `capped`) é **SEG-4-06**.                                                                          |
| Importação hostil recusada (score 11, kind inválido, FK alheia)    | **Parcial** | `score 11`, `kind` inválido e `value -1` recusados pelo `CHECK` (sondas `probe4.ts`/`probe8.ts`); FK entre usuários e valores fora dos tetos **entram** — **SEG-4-02**. A ida e volta honesta das 6 tabelas está coberta por `backup.test.ts:522`.                                                                             |

## 5. CSP

Texto exato, em `apps/server/src/security.ts:39-44` (afirmado pelo S14,
`apps/server/src/security.test.ts:419`):

```
default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

**Continua idêntica à da fase 3.** `git diff 6f8abd0..HEAD -- apps/server/src/security.ts` vem
vazio: nenhuma diretiva, host ou exceção nova; `Permissions-Policy` também não mudou. A fase 4
não injeta `<style>`: os gráficos são SVG do React com classes de token (nenhum `style=` nos
arquivos de `packages/ui/src/components/charts` nem em `apps/web/src/pages/goals`), e o único
`<style data-fullcalendar>` do app continua coberto pelo hash da string vazia. As sondas viram o
cabeçalho nas respostas de API, erro e 404; o `dist` não foi inspecionado (a tarefa não pediu
build), mas nenhuma dependência nova entrou — `git diff 6f8abd0..HEAD --stat -- package.json
package-lock.json` está vazio — e nenhum arquivo novo da fase referencia `http(s)://` em código.

## 6. O que foi atacado e resistiu

### 6.1 Entrada (6.1)

- **Números**: `NaN` textual, `1e400`/`1e999` (`Infinity`), `1e-7`, `0.0001`, `1.2345`,
  `1000001`, `-1`, `1000000000.0001`, delta de `-1000001` e `1.2345` → todos `400`. O
  `decimalPlaces` recusa notação exponencial pela forma mais curta (`habits.ts:60-86`,
  `goals.ts:43-61`), e o `refine(Number.isFinite)` recusa `NaN`/`Infinity` antes do serviço.
- **`delta` abaixo de zero**: `set 0,25` e `increment -5` → `200` com `value = 0`, `done =
false`; a linha viva é apagada (soft delete) e "sem linha" volta a significar zero
  (`habits.ts:703-791`).
- **`value` acima do teto**: `1 000 001` e `1,2345` (quatro casas) → `400`; o teto é 1 000 000
  com três casas (`LIMITS.habitValue`).
- **Dia e mês**: `2026-02-30`, `2026-13-01`, `2026-2-3`, `0000-01-01` → `400`; `2026-13` e
  `2026-00` na Roda → `400`; `2026-12` (mês futuro em 17/11) → `400`. O `daySchema` confere o
  calendário com `toISOString` (`common.ts:168-177`), e o serviço repete com `parseDay`.
- **Fuso na virada do dia**: com o fuso do usuário em `Pacific/Kiritimati` (UTC+14), "hoje"
  virou 18/11 enquanto São Paulo ainda era 17/11: `/habits/today` sem `day` devolveu 18/11, o
  registro em 18/11 foi aceito, o de 19/11 recusado com `400` e o de 15/11 (retroativo) aceito
  (sonda `probe7.ts`).
- **Dia futuro e antes do início**: escrita recusa os dois (rota e domínio), e a
  estatística recusa janela invertida ou acima de 1 095 dias.
- **`icon`**: URL (`https://…`), `<svg onload=…>`, dois emojis (`📚📚`), zero-width dentro do
  nome (`a\u200Bb`) e RLO (`abc\u202Edef`) → `400`; nome do design system (`list-checks`) e um
  único grafema emoji com tom de pele (`🫶🏽`) → `201`. O teto de 16 caracteres vale para o
  grafema composto.
- **Texto com HTML/JS**: `<b>`, `<script>` e `<img onerror>` são gravados e devolvidos
  literalmente; a tela os desenha como nó de texto (testes citados na seção 4). A Roda guarda a
  nota literal (`life-wheel.test.ts:146`).
- **Campos calculados**: `streak`, `done`, `revision`, `percent`, `status`, `progress`,
  `completedAt`, `habitRemoved` e `lifeAreaName` na entrada → `400` pelos `strictObject`; a
  revisão só existe em `baseRevision`.
- **Regras cruzadas**: caixa com meta/unidade/incremento, quantidade sem meta, `step` acima de
  dez vezes a meta, `daysOfWeek` fora de `weekdays`, `timesPerWeek` fora de `weekly`, alvo igual
  ao inicial, meta por hábito não numérica e marco em meta que não é de marcos → `400`.

### 6.2 Isolamento e referências (6.2)

- Hábito, registro, estatística, meta, marco, check-in, área, nota e `habit_id` de meta de
  outro usuário respondem `404` (não `403`, não `500`) nas rotas de leitura e escrita: sondas
  `probe2.ts`/`probe7.ts` e testes de rota/domínio. O painel
  `GET /pages/{id}/attached` de nota alheia responde `404` antes de qualquer lista
  (`pages.ts:1333-1335`), e hábito/meta presos a nota alheia não são criados
  (`findLive`/`assertPage`).
- Listas, `today`, feed, estatísticas, progresso, Roda e atividade sempre partem de
  `scoped(userId)` ou de `eq(userId)`; a Roda resolve o nome da área por `areasOfUser`, que
  filtra o dono mesmo para área apagada. Nenhuma sonda achou item de outra conta em lista ou
  número.
- **Ressalva**: as rotas de **ordem** de metas e de marcos respondem `400` para id alheio
  (SEG-4-03). Não há oráculo (alheio e inexistente dão a mesma resposta), mas o contrato pede
  `404`.

### 6.3 Tetos e custo (6.3 e 6.4)

- **100 ativos / 300 no total**: `409` com mensagem fechada; arquivar libera a vaga ativa e o
  teto total continua. **200 metas**: `409`; **50 marcos** e **2 000 check-ins**: `409`;
  **janela > 3 anos** e **Roda > 24 meses**: `400`; **valor > 1 000 000** e **meta > 1e9**:
  `400`. Os tetos de criação são conferidos dentro da transação, então dois cliques não passam
  do limite; as janelas são recusadas no schema e repetidas no serviço.
- **`GET /habits/today` com 100 hábitos**: 5,7 ms via rota; as consultas de dados são 1 em
  `habits` e 2 em `habit_logs` (o teste de domínio conta exatamente isso); o total é 4 por
  causa do fuso (SEG-4-07).
- **Feed da agenda**: 100 hábitos em 62 dias, `limit=100`, 6,0 ms, `truncated=true`; o
  provedor respeita o orçamento de candidatos da fonte e devolve a sonda de truncamento
  (`providers/habits.ts:101-145`, teste `habits.test.ts:732`). O orçamento agregado do SEG-2-01
  continua o mesmo (risco herdado).
- **Lembretes**: 100 hábitos × 30 dias gera 3 000 desejados, cria 2 000, mantém o evento de
  amanhã e corta os mais distantes — a ordem "mais próximo primeiro" funciona (SEG-4-06 para o
  efeito do teto).
- **Estatística**: uma consulta indexada por hábito; calor sempre 371 dias; série no máximo
  1 096 pontos. O recorte de logs, porém, chega a ~2× a janela (SEG-4-08), e os laços de
  sequência e da fonte `days` não têm teto (SEG-4-01).

### 6.4 Concorrência, desfazer e atividade

- **Incremento simultâneo**: o `Promise.all` de `+0,5` e `+0,75` somou 3,0 (rota), e a
  rajada de 30 incrementos de 0,001 terminou em 0,03 sem `429` nem erro. O SQL faz
  `round(min(1 000 000, max(0, value + delta)), 3)` e depois lê o valor; tudo na transação do
  `mutate` (`habits.ts:757-789`). `setLog` é absoluto e não perde o incremento por
  ler-e-gravar.
- **Revisão otimista**: `PATCH` com `baseRevision` velha → `409` com `currentRevision` e
  `updatedAt` (hábito e meta, rota e domínio). Arquivar/desarquivar/concluir sobem a revisão.
- **Desfazer depois de outra escrita**: a primeira entrada de `habit_log` ficou `stale` e o
  `undo` respondeu `409 conflict` (sonda `probe7.ts`); desfazer atividade de outro usuário
  respondeu `404` (a consulta é `scoped`).
- **Atividade**: os resumos são fixos ("Registro do hábito alterado" etc.) e o retrato leva só
  o necessário para o desfazer — `habit_log` leva `id/userId/habitId/day/value` (sem título);
  `goal_checkin` leva `day/value/note`; `goal` leva título e descrição; a Roda leva as notas do
  mês. Nada sensível vai para o log do processo: a fase 4 não loga título, nota, valor nem
  texto de usuário (só `habitId` no `warn` de horário inválido do horizonte). O retrato fica no
  banco cifrado e sai na exportação em claro, como nas fases anteriores (risco aceito).

### 6.5 CSRF, Origin, sessão e 429

- **24 rotas que alteram** da fase 4 (criar/editar/reordenar/arquivar/desarquivar/excluir
  hábito, os três registros do dia, criar/editar/reordenar/arquivar/desarquivar/concluir/
  reabrir/excluir meta, check-in, marco e Roda): sem `X-Cupula-Request`, com `Origin` hostil
  (`http://evil.example`) ou com `Sec-Fetch-Site: cross-site` → `403` em todas; sem cookie →
  `401` em todas (sondas `probe2.ts`/`probe7.ts`). O `contentTypeGuard` global recusa
  `text/plain`/formulário com `415` antes da rota, inclusive no `DELETE` com corpo.
- **429**: as rotas da fase 4 não têm trava de taxa (o contrato não pede). A única `429` da
  fase é a do login (5 falhas, `security.test.ts:511`); a do "sincronizar agora" é da fase 3.
  Um site não consegue disparar as rotas da fase 4 (CSRF + `Origin` + `Sec-Fetch-Site` + cookie
  `SameSite=Strict`), e um processo local com a sessão já teria o cookie.
- **Sessão bloqueada**: `423` pelo `sessionGuard` global; nenhuma rota nova abre exceção.

### 6.6 Front, CSP e XSS

- **Nenhum `innerHTML`, `dangerouslySetInnerHTML`, `eval` ou `new Function`** no código de
  produção de `apps/web/src` nem de `packages/ui/src` (fora dos testes; busca). Os gráficos
  desenham `<text>`, `<rect>` e `<polygon>` com o rótulo como filho de texto do React;
  `aria-label` e células da tabela
  equivalente também são texto/atributo escapado. Não há `<style>` em tempo de execução nos
  componentes novos; o único `<style>` é o vazio do FullCalendar, coberto pelo hash.
- **Cor só por token**: nenhum `#RRGGBB`, `rgb()`, `hsl()` ou classe de cor fixa nos arquivos
  novos; `data-area="goals"` e as classes `stroke-area-*`/`fill-*` vêm dos tokens. O detector
  `apps/web/src/no-fixed-colors.test.ts` varre `apps/web` e `packages/ui` inteiros.
- **Nada de rede no front**: nenhum `http(s)://` em código novo; a API é a mesma origem e a CSP
  continua `connect-src 'self'`.
- **Dependências**: `package.json` e `package-lock.json` sem mudança em toda a fase (diff
  vazio); nenhuma biblioteca de gráfico foi adicionada.
- **Risco que sobra**: o bidi das telas de meta e da Roda (SEG-4-04), que é exibição, não
  script.

### 6.7 Exportação, importação e backup

- **Exportação**: `exportAll` é genérica e inclui as seis tabelas novas; o teste de ida e volta
  (`backup.test.ts:522`) cria hábito + registro, meta numérica + check-in, meta por marcos +
  marco e Roda, exporta, importa numa pasta vazia e confere os valores e os vínculos. O backup
  diário é o dump do banco inteiro, então também leva as seis (a migração `0010` só cria
  tabelas; `migrate.test.ts` e o backup `pre_migration` continuam valendo).
- **Importação hostil**: `score` 11, `kind` inválido e `value` negativo são recusados pelos
  `CHECK`; referência entre usuários e valores/dias fora do contrato entram (SEG-4-02). A
  importação ignora `sessions`, `backups`, `jobs` e `search_docs`, como antes.
- **Sem vazamento novo**: a exportação em claro é o risco aceito da fase 0/1 (a pedido e com a
  senha mestra); a importação não cria sessão nem usuário administrador — o cofre abre no
  usuário mais antigo da exportação, e não há papel/escopo por usuário.

## 7. Herdados e riscos aceitos

- **SEG-2-01** (custo agregado do feed) continua; o provedor de hábitos entra no mesmo
  orçamento de candidatos e não acrescenta caminho novo de expansão.
- **SEG-2-04** foi fechado na agenda, mas a fase 4 reabre a mesma lacuna nas telas de meta e da
  Roda (SEG-4-04); o risco é de spoofing visual, não de script.
- **Multiusuário**: o app é de um usuário; o isolamento é exercitado com usuário sintético no
  mesmo banco, não por uma API multiusuário.
- **Atividade**: o retrato do `activity_log` leva título, descrição, nota e valor do dia porque
  é o que o desfazer precisa; fica no banco cifrado e sai na exportação em claro a pedido.
- **Importação é manual**: exige a senha mestra e uma pasta vazia; o risco de uma exportação
  hostil é de integridade/disponibilidade (SEG-4-02), não de execução de código.
- **`SECURITY.md` não foi atualizado** com a linha da fase 4 na tabela de relatórios nem com o
  risco do bidi das telas novas. É pendência de documentação de quem fecha a fase, não achado
  de código; esta auditoria só podia criar `docs/seguranca/fase-4.md`.

## 8. Fora do escopo de segurança (dois defeitos funcionais encontrados na leitura)

Não entram na contagem nem na régua de segurança; ficam registrados porque quebram a fase e são
reproduzíveis.

1. **O cliente valida uma resposta que o servidor não devolve.** As rotas de check-in e de
   marco respondem `goalDetailSchema` (`apps/server/src/routes/goals.ts:136-206`), mas
   `apps/web/src/api/goals.ts:174-217` valida `goalCheckinSchema`/`goalMilestoneSchema`/
   `goalDeleteResultSchema`. Sonda `probe9.ts` contra o servidor real: `POST /goals/{id}/checkins`
   → `200` e `goalCheckinSchema` **falha**; `POST /goals/{id}/milestones` → `200` e
   `goalMilestoneSchema` falha; `DELETE` do check-in → `200` e `goalDeleteResultSchema` falha.
   No app real, adicionar/remover check-in ou marco mostra "resposta inválida do servidor"; o
   `fake-api` devolve o filho e esconde o problema (`fake-api.ts:5347`, `:5411`). Alinhar o
   contrato da rota e do cliente (o detalhe da meta é o mais útil para invalidar o cache).
2. **A projeção pode gerar data inválida.** Com meta numérica `startValue 0`,
   `targetValue 1 000 000 000`, `startDay` ontem e check-in de `1` hoje, `GET /goals/{id}/progress`
   responde `200` com `projection.day = "0NaN-NaN-NaN"`: `remaining` em dias passa do limite do
   `Date` e `addDays` devolve `NaN` (`goals/progress.ts:142-166`, `calendar-time.ts:275`). O
   `goalProgressSchema` do cliente recusa e o gráfico da meta não abre. Devolver `null` quando a
   data projetada passar de 9999-12-31 (ou limitar o alvo) e testar o caso.

## 9. Sondas exploratórias

Ficaram em `%TEMP%\opencode\seg4\` (fora do repositório), com cofre em `os.tmpdir()` e limpeza
no fim. Rodaram com `node <sonda>.ts` (Node 26 executa `.ts` direto), importando o repositório
por `file://`; nenhuma usou a pasta `data/` nem abriu socket fora do loopback.

| Sonda        | O que cobre                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------- |
| `probe0.ts`  | Fumaça: `createApp` + `app.request`, setup e `GET /habits`                                        |
| `probe1.ts`  | Entrada: ícones, números, dia/mês, campos calculados, metas, Roda, janela de estatística          |
| `probe2.ts`  | Isolamento e ordem (meta, marco, check-in, área, nota), CSRF em 24 rotas, rajada de incrementos   |
| `probe3.ts`  | 100 hábitos: `today`, feed de 62 dias, estatística e meta `days` com `start_day` em 0100          |
| `probe4.ts`  | Importação: linha honesta, `score` 11, `kind` inválido, `value` negativo, FK entre usuários       |
| `probe5.ts`  | Horizonte 100 × 30 com relógio fixo, ordem do teto, segunda rodada, consultas de `today`          |
| `probe6.ts`  | Projeção além do `Date`, título com RLO gravado literal                                           |
| `probe7.ts`  | Atividade e desfazer (stale 409, alheio 404), sessão em 24 escritas, virada de fuso em Kiritimati |
| `probe8.ts`  | Importação fora do contrato: `1e308` em duas linhas, dia `2026-02-30`, `target -5`                |
| `probe9.ts`  | Divergência cliente × servidor nas respostas de check-in e marco                                  |
| `probe10.ts` | Custo de `GET /goals` com 5 metas `days` de `start_day` 0100                                      |

## 10. Verificações

Execução em 17/11/2026, na árvore de trabalho (com um arquivo não rastreado de outro agente,
`scripts/bench-habits.ts`, que não foi tocado):

- `npm run typecheck`: passou (raiz, web e e2e).
- `npx vitest run --maxWorkers=4` no escopo da fase 4 (contratos, `packages/domain/src/habits`,
  `goals`, os serviços de hábitos/metas/Roda/áreas/horizonte/painel, `backup.test.ts`,
  `agenda/registry.test.ts`, as quatro rotas, `security.test.ts`, os clientes/hooks/telas de
  metas, hábitos, Roda, Início e os gráficos): **36 arquivos, 523 testes, todos verdes**
  (25,3 s).
- `npx prettier --write docs/seguranca/fase-4.md`: aplicado.
- `npx eslint docs/seguranca/fase-4.md`: não há regra para Markdown no `eslint.config.js`;
  responde "File ignored because no matching configuration was supplied", como nas fases 2 e 3.
- A suíte inteira não foi rodada (a tarefa dispensou); nenhum teste foi `it.fails`/`skip` no
  escopo conferido.
- Nenhum arquivo do repositório foi alterado por esta auditoria além deste relatório; nenhum
  `git add`/`commit`/`checkout` foi executado. As sondas fecharam os cofres e as pastas de
  importação foram removidas; as pastas `cupula-*` deixadas pelo harness foram apagadas do
  `%TEMP%` no fim.

## 11. Arquivos lidos

Integralmente: `SECURITY.md`; `PROGRESSO.md` (decisão 14); `docs/contratos/fase-4.md` (seções 1,
2, 3, 4, 5 e 6); `docs/seguranca/fase-3.md`;
`packages/contracts/src/{habits,goals,life-wheel,common,agenda,reminders,settings,pages}.ts`;
`packages/db/drizzle/0010_goals_habits.sql`; `packages/db/src/schema/goals.ts`;
`packages/db/src/export.ts`; `packages/domain/src/habits/{schedule,stats}.ts`;
`packages/domain/src/goals/{progress,sources}.ts`;
`packages/domain/src/services/{habits,goals,life-wheel,reminder-horizon,settings,reminders,life-areas,pages,exporter}.ts`;
`packages/domain/src/agenda/providers/habits.ts`; `packages/domain/src/{entities,vault,core,registry,calendar-time}.ts`;
`apps/server/src/{app,security,test-helpers}.ts` e `apps/server/src/routes/{habits,goals,life-wheel,pages}.ts`;
`apps/web/src/api/{habits,goals,life-wheel,client}.ts`; `apps/web/src/pages/goals/**` (telas,
formulários, gráficos e testes), `apps/web/src/pages/home/today-habits.tsx`;
`packages/ui/src/components/charts/**`.

Consultados por trechos, assinaturas ou busca: `apps/server/src/{session,errors,env}.ts`;
`apps/server/src/routes/{core,auth,system,agenda,google}.ts`;
`packages/domain/src/services/{agenda,pages-tree,search,backups}.ts`;
`packages/domain/src/services/*.test.ts`, `apps/server/src/**/*.test.ts` e
`apps/web/src/**/*.test.{ts,tsx}` (nomes e asserções da seção 4); `apps/web/src/test/fake-api.ts`;
`apps/web/src/no-fixed-colors.test.ts`; `vitest.config.ts`; `package.json`.

## 12. Status depois das correções

Data: 17/11/2026. Base conferida: `83be7fa` (`git log --oneline b2c5611..HEAD`: `b35cc26`, `0f9c5f5`, `ee52009`, `1f00247`, `83be7fa`, mais `58609d9` do piso). Cada linha abaixo foi conferida **no código** (arquivo e comportamento), não só na mensagem do commit. Os três relatórios (`docs/revisao/fase-4.md`, `docs/qa/fase-4.md` e este) apontam para os mesmos commits.

| Achado   | Estado    | Correção e onde conferir                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SEG-4-01 | Corrigido | `58609d9` cria `MIN_START_DAY = '2000-01-01'` em `packages/contracts/src/common.ts` e aplica o piso em `habits.ts`/`goals.ts` (contrato, serviço e importação). `ee52009` tira o laço por dia de `stats.ts`: o mapa `dia → valor` é montado uma vez e a sequência/recorde percorre só dias agendados, e a fonte `days` de `goals/sources.ts` percorre só os dias **com registro** (`habitResultOf`, com o comentário do SEG-4-01). A medição de F3 confirma: início em 2000 fica em 23,7–24,7 ms de p95, contra ~900 ms de `0100-01-01` (que agora é `400`). |
| SEG-4-02 | Corrigido | `1f00247`: `vault.ts` ganhou `IMPORT_VALIDATED_TABLES`, os validadores por tabela, `assertImportedUsers` e `assertImportedOwners` (referências cruzadas com o mesmo `user_id`, dentro da transação). `backup.test.ts` cobre a ida e volta honesta; a sonda hostil da auditoria (score 11, FK alheia, `1e308`, `2026-02-30`, `target -5`) agora cai na mensagem fechada. Resíduo conhecido: `habit_logs.value` não é cruzado com `habits.kind` (ver "Limitações conhecidas da fase 4").                                                                       |
| SEG-4-03 | Corrigido | `1f00247`: `GoalsService.reorder` e `reorderMilestones` passaram a lançar `NotFoundError` para id alheio/inexistente, e `reorderMilestones` chama `findGoal` antes de olhar os marcos (`services/goals.ts`). Responde `404` como `habits.reorder`.                                                                                                                                                                                                                                                                                                           |
| SEG-4-04 | Corrigido | `b35cc26`: título, descrição e nome de área das telas de meta e da Roda vão em `<bdi>` (`goal-detail-page.tsx`, `goals-list-page.tsx`), o radial usa `[unicode-bidi:isolate]` no rótulo (`radar-chart.tsx`) e o cabeçalho de linha da tabela equivalente vai em `<bdi>` (`chart-support.tsx`). O dado continua aceitando marcas de direção; o isolamento é de exibição, como no SEG-2-04.                                                                                                                                                                    |
| SEG-4-05 | Corrigido | `ee52009`: `HabitsService.today` recusa `day > hoje` com `FUTURE_READ_DAY_MESSAGE`, a mesma regra da escrita (`assertLoggableDay`). `habitToday` no cliente usa sempre `todayInZone`, nunca dia futuro.                                                                                                                                                                                                                                                                                                                                                      |
| SEG-4-06 | Corrigido | `ee52009`: `HABIT_REMINDER_HORIZON_DAYS = 7` em `services/reminder-horizon.ts`; 100 hábitos diários pedem 700 ocorrências contra o teto de 2 000, e a medição de F3 registra `capped = false` e `jobs.last_error = null`. O horizonte também pula o dia cumprido (REV-4-01). A ordem "mais próximo primeiro" ficou como estava.                                                                                                                                                                                                                              |
| SEG-4-07 | Corrigido | `ee52009`: `today` e `stats` leem fuso e semana de `cachedSettings` (`calendarOf` em `services/habits.ts`), sem a consulta em `users`. A medição conta **3 consultas no serviço** (hábitos + logs do dia + logs da semana) e 4 na rota inteira (sessão), com **0** de fuso.                                                                                                                                                                                                                                                                                  |
| SEG-4-08 | Corrigido | `ee52009`: `stats` decide a comparação **antes** da consulta (`comparable = previousFrom >= habit.startDay`) e só inclui `previousFrom` no recorte quando ele existe. A janela de 3 anos lê 1 095 dias, não ~2 190; a medição de F3 confirma a queda do balde diário de 60,45/65,41 ms para 13,85/13,31 ms.                                                                                                                                                                                                                                                  |

Os dois defeitos funcionais da seção 8 também foram corrigidos, embora não contem na régua de segurança:

| Achado da seção 8                                                         | Estado    | Correção                                                                                                                                                                                                   |
| ------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cliente validava resposta diferente da rota em check-in e marco (QA-4-01) | Corrigido | `b35cc26`: `apps/web/src/api/goals.ts` passou a ler `goalDetailSchema` em check-in, marco e ordem de marcos; a escrita aplica a meta inteira no cache (`goals-hooks.ts`) e a tela atualiza sem recarregar. |
| Projeção gerava `0NaN-NaN-NaN`                                            | Corrigido | `1f00247`: `goals/progress.ts` ganhou `MAX_PROJECTION_DAYS = 36 525` (100 anos) e devolve `null` acima disso; o teste de `progress.test.ts` cobre a chegada fora do calendário.                            |

**Veredito depois das correções:** o único achado médio está fechado e os três baixos também; os quatro informativos estão fechados ou aceitos de forma explícita (o teto do horizonte virou 7 dias). A contagem original (0 crítica, 0 alta, 1 média, 3 baixas, 4 informativos) continua sendo o retrato da rodada; nenhuma correção abriu achado novo na conferência de código. Esta auditoria **não** foi reexecutada no Chrome nem com sondas novas: a conferência é de código e de suíte automatizada, e o QA registra que a rodada dele também não foi refeita depois de `b2c5611`.
