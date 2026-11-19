# Auditoria de segurança: fase 2 (Calendário, tarefas e rotinas)

Data: 15/11/2026. Escopo: o código da fase 2 na árvore de trabalho sobre o cabeça `3294a35`
(`docs(qa): QA da fase 2 no Chrome (13 achados)`), com as alterações ainda não commitadas de
outros agentes nos arquivos que a revisão está corrigindo. O alvo é a superfície
nova: `packages/contracts` (agenda, calendário, eventos, tarefas, rotinas, lembretes, settings,
`rrule`), `packages/db` (esquema da agenda e migrações `0006`/`0007`/`0008`), `packages/domain`
(recorrência, tempo do calendário, `agenda/**`, serviços de calendários, eventos, ocorrências,
tarefas, rotinas, agenda, lembretes, horizonte, páginas e settings), `apps/server`
(`security.ts`, rotas novas) e `apps/web` (`api/*` da agenda e `pages/calendar/**`, mais o que a
E5 fechou em `pages/home/*`, `pages/pages.tsx`, `shell/command-menu.tsx` e
`pages/notes/page-view.tsx`).

Referências: `SECURITY.md`, `docs/arquitetura.md` (seção "Segurança HTTP"), contrato da fase 2
(`docs/contratos/fase-2.md`, seções 2.x, 6 inteira, S1–S15 e 2.16), `docs/seguranca/fase-1.md`
(formato e régua de severidade), `docs/seguranca/fase-2-spike-csp.md`, OWASP ASVS nível 2 e
OWASP Top 10 adaptados a um app local de um usuário.

Método: leitura do código sem confiar em comentários e ataque ao servidor montado com
`createApp` + `app.request`, passando pela pilha real (Host, Origin, CSRF, cabeçalho próprio,
limite de corpo, tipo de conteúdo, sessão, Zod da rota, serviço, SQLite). Cofre real em pasta
temporária (`os.tmpdir()` + `mkdtemp`) e limpeza no fim; a pasta `data/` do repositório não foi
tocada. Os scripts de sonda ficaram em `%TEMP%\opencode\seg2\` (fora do repositório) e estão
listados na seção 8. O `FullCalendar` foi exercitado em jsdom isolado, sem servidor.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 0          |
| Média       | 2          |
| Baixa       | 3          |
| Informativo | 5          |

Veredito de segurança: **pode avançar de fase**, pela mesma régua da fase 1 (nenhum achado
crítico ou alto aberto). As defesas centrais resistiram: isolamento por usuário em toda rota
nova (inclusive `calendarId`, `pageId`, `stepId` e `occurrence`), lista fechada do `RRULE` na
rota e no serviço, fuso só da lista IANA, link só `http`/`https`, CSRF/Origin/cabeçalho próprio
em toda alteração, CSP final com o hash do `<style>` vazio do FullCalendar, nenhum HTML cru vindo
de texto do usuário (título do FullCalendar é texto escapado), logs e `jobs.last_error` sem dado
do usuário, desfazer que não toca em outro usuário, purga de nota preservando os itens e poda de
2 anos funcionando.

Recomendação: corrigir SEG-2-01 e SEG-2-02 **antes da fase 3 (Google Calendar)**, porque a
sincronização trará séries antigas e regras vindas de fora — que é exatamente o gatilho dos dois
achados. SEG-2-03, SEG-2-04 e SEG-2-05 são endurecimento; os informativos não bloqueiam.

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                                          | Onde                                                                                                                                                                                                         | Estado                    |
| -------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| SEG-2-01 | Média       | Expansão de série antiga custa ~100 ms por série; o feed não tem orçamento de iterações e a lista de eventos paga o mesmo custo | `packages/domain/src/recurrence.ts:412`, `packages/domain/src/agenda/providers/events.ts:158-207`, `packages/domain/src/services/agenda.ts:145-170`, `packages/domain/src/services/events.ts:98-113,293-326` | confirmado por medição    |
| SEG-2-02 | Média       | Uma linha com `rrule` inválida/corrompida (ou `UNTIL` que envelheceu) derruba o feed inteiro com `400`                          | `packages/contracts/src/rrule.ts:271-282`, `packages/domain/src/recurrence.ts:143-153`, `agenda/providers/events.ts:191`, `agenda/providers/tasks.ts:45`                                                     | confirmado por exploração |
| SEG-2-03 | Baixa       | `occurrence` perto do máximo de `timestampSchema` gera `500` (erro do `rrule` não tratado) em vez de `400`                      | `packages/domain/src/recurrence.ts:499-523`, `services/events-occurrences.ts:662-678`, `services/events.ts:193-277,389-430,445-487`                                                                          | confirmado por exploração |
| SEG-2-04 | Baixa       | Texto novo da agenda (título, local, nome de calendário, tarefa, rotina, passo) chega à tela sem isolamento bidi                | `packages/contracts/src/events.ts:114-133`, `common.ts:198,208-215`; `apps/web/src/pages/calendar/{agenda-item,task-item,routine-card,calendar-sidebar,views/*}.tsx`                                         | confirmado por exploração |
| SEG-2-05 | Baixa       | Desfazer `event_series` depois de editar a série nova a apaga e descarta a edição, sem `409`                                    | `services/events-occurrences.ts:1241-1300,1282-1310`; `services/activity.ts:143-168`                                                                                                                         | confirmado por exploração |
| SEG-2-06 | Informativo | O hash do `<style>` vazio autoriza **qualquer** `<style>` vazio, não só o do FullCalendar; risco residual baixo                 | `apps/server/src/security.ts:19-44`; `docs/seguranca/fase-2-spike-csp.md`                                                                                                                                    | analisado                 |
| SEG-2-07 | Informativo | O front não renderiza `linkUrl` em lugar nenhum; a exigência de `rel`/`target` da 6.3 não é exercida e o link não abre          | `apps/web/src/pages/calendar/event-dialog.tsx:317-319,536`; `fullcalendar-adapter.tsx:168-192`                                                                                                               | confirmado por leitura    |
| SEG-2-08 | Informativo | `contentTypeGuard` não cobre `DELETE`; `text/plain` passa pelo filtro (mas continua exigindo cabeçalho próprio e Origin)        | `apps/server/src/security.ts:265-283`; `apps/server/src/routes/events.ts`                                                                                                                                    | confirmado por exploração |
| SEG-2-09 | Informativo | Feed com `to` no máximo de `timestampSchema` responde `400 "Data inválida."` (aritmética de dias estoura o ano 275760)          | `packages/domain/src/calendar-time.ts:275-284`; `agenda/providers/routines.ts:159-165`                                                                                                                       | confirmado por exploração |
| SEG-2-10 | Informativo | `GET /calendars` cria o calendário "Pessoal" (escrita em método seguro, fora do CSRF), como correção do REV-2-02                | `packages/domain/src/services/calendars.ts:209-219,304-307`                                                                                                                                                  | confirmado por leitura    |

## 3. Achados

### SEG-2-01 (Média): expansão de série antiga custa ~100 ms por série e não há orçamento de iterações agregado

**Descrição.** O contrato promete, na 6.1, um "teto de iterações (`1 000` por série por consulta)
no adaptador de expansão" e, na 6.4, `400` ocorrências por série. O teto existe, mas conta apenas
as ocorrências **aceitas** no callback de `rule.between` (`recurrence.ts:410-427`): o `rrule`
percorre internamente todos os candidatos desde `dtstart` até a janela, e o callback não é
chamado nesse trecho. Uma série `FREQ=DAILY` iniciada em 1970 e consultada em 2026 varre
~20 400 dias antes de entregar as 62 ocorrências da janela. O provedor de eventos expande até
`EVENT_SCAN_LIMIT = 1 000` séries por consulta (`agenda/providers/events.ts:35,158-207`), e o
serviço não distribui orçamento de iterações entre provedores (`services/agenda.ts:145-170`):
o orçamento limita **itens devolvidos**, não trabalho.

**Como reproduzir.**

- Domínio (sonda `probe4.ts`): `expandSeries` com `startAt = 0` (1970-01-01), `format: DAILY`,
  janela de 62 dias a partir de hoje. Média de 20 rodadas:

  ```
  FREQ=DAILY                         101,82 ms  (62 ocorrências)
  FREQ=DAILY;BYDAY=MO                100,62 ms  (9 ocorrências)
  FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29  84,92 ms  (0 ocorrências)
  mesma série com startAt 10 dias atrás: 4,94 ms
  ```

- HTTP (sonda `probe5.ts`, servidor real em pasta temporária): 60 séries normais (início 10
  dias atrás) e depois 60 séries com `startAt = 0`, criadas por `POST /events` (todas `201`):

  ```
  60 séries normais               GET /agenda/feed 200 em  261 ms
  120 séries (60 hostis)          GET /agenda/feed 200 em 6 129–6 754 ms
  ```

  O feed devolve 100 itens e `truncated: true` nos dois casos: o corte de itens não corta o
  trabalho. Com 1 000 séries (o teto de varredura) a extrapolação é ~100 s por requisição, no
  único thread do Node. A paginação por cursor repete a expansão completa em cada página.

- Lista de eventos (sonda `probe13.ts`, já sobre a correção REV-2-12 em andamento): a lista
  passou a chamar `nextAfter` por linha para descartar série já terminada
  (`services/events.ts:98-113,293-326`), e `nextAfter` tem o mesmo custo. Com 100 séries
  `FREQ=DAILY` começando em 1970:

  ```
  GET /events?from=hoje&to=+62d&limit=1    200 em   213 ms (repetição sob carga: 924 ms)
  GET /events?from=hoje&to=+62d&limit=10   200 em 1 086 ms (repetição sob carga: 4 129 ms)
  GET /events?from=hoje&to=+62d&limit=100  200 em 11 611 ms (repetição sob carga: 23 160 ms)
  ```

  O crescimento é linear no número de séries (o teste rodou com a máquina sob carga na
  repetição; a primeira medição é a de referência).

  A varredura ainda pode repetir `LIST_SCAN_ROUNDS = 20` vezes (`events.ts:66,293`) quando as
  séries são descartadas, o que leva o pior caso a ~2 000 `nextAfter` por requisição. A rota é
  exigida pela 5.2 e não tem consumidor de tela (REV-2-12/REV-2-17), mas está exposta na API.

- Job do horizonte (código e custo de `probe4.ts`): `collectEventReminders` expande toda série
  com `reminder_minutes` a cada hora (`services/reminder-horizon.ts:121-210`), com teto de
  `1 000` séries mas sem orçamento de iterações. Mil séries antigas com lembrete custam ~100 s
  de CPU por rodada, mesmo sem ninguém usando o app; é o mesmo trabalho da SEG-2-01, agora no
  processo de fundo.

**Impacto no modelo.** Disponibilidade. Hoje o atacante tem de ser o próprio usuário (não há
importação de `.ics` na fase 2), mas o modelo de ameaça já inclui "conteúdo hostil que entra no
app", e a fase 3 importa do Google exatamente séries com `start_at` antigo e `RRULE` de fora. Um
calendário migrado com algumas dezenas de séries antigas já passa de segundos por troca de mês;
com centenas, o servidor fica surdo para as outras requisições enquanto expande. Não há leitura
de dado alheio: o problema é custo, não confidencialidade.

**Correção recomendada.**

1. Fazer o expansor **avançar o `dtstart` por períodos inteiros** até a janela antes de chamar
   `between` (dia/semana/mês/ano conforme `FREQ` e `INTERVAL`), preservando a fase da regra; é o
   que corta o custo de 20 000 para dezenas de iterações. Alternativa: contar candidatos dentro
   de um laço próprio com `rule.after` e um teto real de 1 000 **candidatos**, não de aceitos.
2. Distribuir um orçamento de iterações no `AgendaService` (por exemplo, 100 000 candidatos por
   consulta) e marcar `truncated` quando estourar, em vez de só cortar itens.
3. Baixar `EVENT_SCAN_LIMIT` para perto do orçamento de itens (`400`), para o pior caso não ser
   mil séries.
4. Teste de regressão: uma série `FREQ=DAILY` com `start_at` de 1970 na janela de 62 dias deve
   expandir em < 5 ms, não em ~100 ms (o S1 atual só mede séries que começam na janela).
5. Na lista de eventos (REV-2-12), não chamar `nextAfter` por linha sem o mesmo avanço de
   `dtstart`: ou o filtro vira SQL (séries com `UNTIL`/`COUNT` já terminados), ou a lista volta a
   documentar que devolve "séries que começam antes da janela" em vez de tentar decidir por
   linha. Enquanto for por linha, o teto de `LIST_SCAN_ROUNDS` não protege o custo.

### SEG-2-02 (Média): uma linha com `rrule` inválida/corrompida (ou `UNTIL` envelhecido) derruba o feed inteiro com `400`

**Descrição.** O provedor de eventos chama `expandSeries` sem `try/catch`
(`agenda/providers/events.ts:191-195`). `expandSeries` revalida a regra na **leitura** com a
gramática de `contracts/src/rrule.ts`, inclusive a janela de `UNTIL` medida contra o relógio
atual (`rrule.ts:271-282`; `recurrence.ts:143-153`). Se qualquer linha tiver regra corrompida,
o `ValidationError` sobe pelo provedor, o `AgendaService` registra `{ provider: 'events' }` e
relança (`services/agenda.ts:152-159`), e a resposta é `400 "Regra de recorrência inválida."`.
O mesmo vale para o provedor de tarefas: `dayStartMs(row.dueDate, …)` em
`agenda/providers/tasks.ts:44-51` lança com um `AAAA-MM-DD` inexistente e não há captura. O
provedor de lembretes já faz o certo (captura `ValidationError`, registra e segue —
`agenda/providers/reminders.ts:129-160`), o que mostra que o padrão existe e não foi aplicado aos
outros dois.

Há um segundo gatilho, **sem corrupção**: a janela de `UNTIL` é reaplicada na leitura. Uma regra
válida na escrita ("termina em 15/11/2026") deixa de ser válida quando a data fica a mais de 5
anos do relógio. Uma série que terminou há 5 anos e 1 dia torna o feed inteiro `400`, sem
intervenção do usuário.

**Como reproduzir** (sonda `probe12.ts`, linhas inseridas direto no banco para simular banco
restaurado/importado):

```
rrule 'FREQ=HOURLY;BYSECOND=0' na janela                     -> 400 validation_error
rrule 'FREQ=DAILY;UNTIL=<6 anos atrás>' na janela            -> 400 validation_error
time_zone 'Mars/Phobos' na mesma linha                       -> 200 (resolveTimeZone cai para o padrão)
dueDate '2026-02-30' na janela de fevereiro                  -> 400 validation_error
removidas as duas linhas ruins                               -> 200
```

A sonda `probe6.ts` reproduziu o mesmo `400` com 1 350 itens legítimos na janela: o feed inteiro
cai por causa de uma linha.

**Impacto no modelo.** Disponibilidade e integridade de leitura. Um backup restaurado, uma
importação (fase 3) ou uma migração de dado da fase 0 com regra fora da gramática atual deixa o
calendário inutilizável até a linha ser encontrada e corrigida — e a tela que listaria a linha é
justamente a que depende do feed. Com o envelhecimento do `UNTIL`, isso deixa de ser hipótese e
vira data marcada para toda série que terminar.

**Correção recomendada.**

1. No provedor de eventos e no de tarefas, isolar cada série: capturar `ValidationError`, contar,
   `logger.warn` com o id (nunca título/regra) e continuar, como o provedor de lembretes faz.
2. Separar validação de **escrita** e de **leitura** da regra: a janela de `UNTIL` (hoje − 5 anos
   a hoje + 50 anos) é regra de entrada; na leitura, interpretar a forma e tratar `UNTIL`
   vencido como "série terminada" (`[]`), não como erro.
3. Teste: banco com uma regra inválida e uma válida → feed `200` com a válida, `truncated`
   coerente e `warn` sem texto da regra.

### SEG-2-03 (Baixa): `occurrence` perto do máximo de `timestampSchema` gera `500` em vez de `400`

**Descrição.** `timestampSchema` aceita até `8_640_000_000_000_000` (maior instante de `Date`).
`nextAfter` calcula `horizon = cursorWall + 50 anos` e chama `rule.between(new Date(cursorWall),
new Date(horizon))` (`recurrence.ts:499-523`). Para `occurrence` a menos de 50 anos do máximo, o
segundo `Date` é inválido e o `rrule` lança `Error('Invalid date passed in to RRule.between')`.
O erro não é `ValidationError`, então a rota responde `500 internal_error` em vez do `400` que a
S9 promete para ocorrência fora da regra. O caminho é alcançável em `PATCH`/`DELETE` com
`scope=this|following` (`services/events.ts:193-277,389-430`) e em `POST /duplicate`
(`services/events-occurrences.ts:653-662`).

**Como reproduzir** (sondas `probe8.ts` e `probe9.ts`):

```
GET  /events/<id>?occurrence=8640000000000000            -> 200 (não expande)
DELETE /events/<id>?scope=this&occurrence=8640000000000000 -> 500 internal_error (4 ms)
DELETE /events/<id>?scope=this&occurrence=8639999999999999 -> 500 internal_error (3 ms)
nextAfter(series, 8640000000000000 - 1, …)               -> Error: Invalid date passed in to RRule.between
```

**Impacto no modelo.** Entrada hostil gera erro interno sem vazamento (a resposta é genérica,
sem pilha), mas foge do contrato de erro e polui o log; qualquer cliente pode repetir. Não há
negação de serviço: as chamadas falham em ~4 ms.

**Correção recomendada.** Limitar `occurrence` na leitura/escrita ao intervalo da série (por
exemplo, `start_at − 1 dia` até `hoje + 50 anos`, o mesmo horizonte de `nextAfter`), ou capturar
`Error` do `rrule` e convertê-lo em `ValidationError('Ocorrência inválida.')`; teste com os dois
extremos do `timestampSchema`.

### SEG-2-04 (Baixa): texto novo da agenda chega à tela sem isolamento bidi

**Descrição.** A fase 1 corrigiu SEG-1-04 com `<bdi>`/`dir="auto"` nas telas de Anotações. A fase
2 repete o padrão antigo nos campos novos: título de evento (`agenda-item.tsx:285`, grade do
FullCalendar em `views/month-view.tsx:197-207` e `views/week-view.tsx:183-196`), título de tarefa
(`task-item.tsx:184`), título de rotina e de passo (`routine-card.tsx:152,223,265`), nome de
calendário (`calendar-sidebar.tsx:220`) e título de lembrete no sino
(`shell/notifications.tsx:40-43`) são texto puro, sem `<bdi>`/`dir="auto"`. A validação
aceita `\p{Cf}`: `eventTitleSchema`, `eventLocationSchema` e `singleLineText` recusam só
`\p{Cc}` (`contracts/src/events.ts:114-133`; `common.ts:208-215`). O diálogo de evento usa
`dir="auto"` nos campos (`event-dialog.tsx:503-519`), mas não nas superfícies de exibição.

**Como reproduzir** (sonda `probe1.ts`): `POST /events` com título `"\u202Egnp.exe"` →
`201`; o valor volta no feed e é desenhado como texto sem `<bdi>`. O mesmo vale para local e
nome de calendário (`POST /calendars` com `name` contendo U+202E).

**Impacto no modelo.** Spoofing visual: a pessoa lê `.exe` como `.png`, ou o título invertido,
na grade e na lista; não executa nada e não altera o dado. É a mesma classe de SEG-1-04, agora na
área que a fase 2 introduziu.

**Correção recomendada.** Envolver todo texto vindo do servidor em `<bdi>` (ou aplicar
`unicode-bidi: isolate` nas classes dos chips/listas) e, na escrita, recusar as marcas de direção
(`\u202A-\u202E`, `\u2066-\u2069`) nos campos de exibição, mantendo U+200D para emoji. Teste de
componente com `\u202E` em título, local, nome de calendário e passo.

### SEG-2-05 (Baixa): desfazer `event_series` depois de editar a série nova apaga a edição sem aviso

**Descrição.** O retrato de `event_series` é `{ oldEventId, newEventId, oldUntil,
movedExceptionIds }` (`events-occurrences.ts:1241-1300`), sem `revision` nem `updatedAt` das
séries. O desfazer genérico só aceita quando o retrato atual é igual ao `after` gravado
(`services/activity.ts:143-168`). Como a edição posterior da série nova não altera nenhum dos
campos do retrato, o desfazer da divisão continua válido: ele devolve a regra velha, move as
exceções e **soft-deleta a série nova** (`events-occurrences.ts:1282-1310`), descartando título,
local e horário editados depois.

**Como reproduzir** (sonda `probe11.ts`):

```
1. POST /events  FREQ=WEEKLY;COUNT=10
2. PATCH ?scope=following  (corte na 2ª ocorrência)          -> 200, split.newEventId
3. PATCH /events/<newEventId> { title: 'editada', location: 'sala nova' } -> 200 (revisão 2)
4. POST /activity/<entrada event_series>/undo                -> 200
   série nova fica com deletedAt != null e a edição some da grade
```

**Impacto no modelo.** Integridade, não isolamento: é o próprio usuário desfazendo uma ação
antiga pelo histórico. A regra REV-0-01 ("só desfaça se o estado atual ainda é o que a ação
deixou") existe justamente para impedir isso; aqui ela não vê a edição.

**Correção recomendada.** Incluir `revision` (e os campos que o desfazer vai sobrescrever) das
duas séries no retrato e compará-los no `restore`; ou registrar a divisão como `undoable: false`
quando já houver entrada posterior para a mesma série. Teste: dividir, editar a nova, desfazer →
`409` e nada apagado.

### Achados informativos (SEG-2-06 a SEG-2-09)

**SEG-2-06 — o hash autoriza qualquer `<style>` vazio.** O `CALENDAR_STYLE_HASH` é o SHA-256 da
string vazia (`security.ts:19-44`) e a CSP o aceita em `style-src`. O spike já mediu que o
elemento do FullCalendar nasce vazio e recebe 249 regras por `sheet.insertRule`, que o Chrome
não reavalia contra a CSP; a sonda `probe7.ts` reproduziu o elemento vazio (com `daygrid`, 158
regras) e confirmou que o texto é `""`. O risco residual está avaliado na seção 5: não é um
buraco explorável hoje, porque não há sink de HTML (o React escapa e o FullCalendar monta o
título como texto) e, para injetar regras via CSSOM, seria preciso executar script — quando isso
acontece, a CSP de estilo é o menor dos problemas.

**SEG-2-07 — `linkUrl` não é renderizado.** A 6.3 manda o front renderizar o link com
`<a rel="noreferrer noopener" target="_blank">` e nunca em `iframe`/imagem. A busca em
`apps/web/src` encontra `linkUrl` apenas no formulário (`event-dialog.tsx:317-319,536`:
`safeEventLink` + `<Input>`); não há `<a>`, `href`, `target` nem `rel` gerado a partir dele, e o
adaptador do FullCalendar documenta "sem `url`" (`fullcalendar-adapter.tsx:168-192`). Não há
risco de navegação hoje (o link não é clicável), mas o recurso do contrato está incompleto e a
exigência de `rel`/`target` não é exercida. Se for renderizar, use a forma canônica
(`parsed.href`, não o texto digitado) e mantenha `rel`/`target`.

**SEG-2-08 — `DELETE` com `text/plain` passa pelo filtro de tipo.** `contentTypeGuard`
(`security.ts:265-283`) só cobre `POST`/`PUT`/`PATCH`; um `DELETE /api/v1/events/<id>` com
`Content-Type: text/plain` e os cabeçalhos válidos chega à rota e responde `200` (sonda
`probe1.ts`). Não é CSRF: o `DELETE` exige `X-Cupula-Request: 1` e `Origin`, um formulário HTML
não envia esse método e um `fetch` cross-site com `DELETE` dispara preflight (recusado sem
CORS). Fica como inconsistência barata de fechar (aplicar o filtro a todo método com corpo).

**SEG-2-09 — feed no limite do `Date`.** `timestampSchema` aceita até o maior instante de
`Date`; `GET /agenda/feed` com `to` nesse valor e janela válida responde `400 "Data inválida."`
porque algum provedor soma dias além do ano 275760 (`calendar-time.ts:275-284`; sonda
`probe10.ts`). É um `400` controlado, sem impacto de segurança; documentar o teto efetivo do
feed (por exemplo, `hoje + 50 anos`) evita confusão de cliente.

**SEG-2-10 — `GET /calendars` escreve.** Para fechar o REV-2-02, `CalendarsService.list` cria
"Pessoal" quando a lista está vazia (`services/calendars.ts:210-219`), dentro de
`core.mutate`/`create`. É idempotente e resolve o primeiro uso, mas é **escrita em método
seguro**: não passa pelo `csrfGuard` (que só olha métodos não seguros), não exige
`X-Cupula-Request` e grava histórico de atividade numa leitura. Não é CSRF na prática (o cookie
`SameSite=Strict` não vai em requisição de outro site, e o efeito é criar um calendário vazio),
mas quebra a regra "GET não altera estado". O teste de `apps/web/src/api/calendar.test.ts` passou
a falhar porque o dublê não reproduzia a criação automática — é o sintoma visível de a leitura
ter virado escrita; o teste foi ajustado durante a correção. Preferível criar o calendário no
`setup` do cofre ou no primeiro `POST /events`; se ficar como está, documentar o desvio no
contrato e no teste.

## 4. S1–S15

Todos os itens da seção 6.7 do contrato existem como teste automatizado, com o nome do achado, e
nenhum é `it.fails`/`skip` (conferido por busca). A coluna "Cobertura" aponta o teste principal;
as sondas desta auditoria confirmaram o comportamento por fora.

| #   | Status  | Cobertura                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1  | Coberto | `packages/contracts/src/events.test.ts:36` (forma e lista fechada) e `packages/domain/src/recurrence.test.ts:134,167` (recusa antes do parser; válidas < 50 ms). Sonda `probe1.ts`: 16 regras hostis → `400` em 1–13 ms; válidas → `201`. **Ressalva:** o teste mede série que começa na janela; a série antiga é SEG-2-01                                                                                         |
| S2  | Coberto | `packages/domain/src/recurrence.test.ts:227,241` (regra que nunca casa devolve vazio sem varrer o calendário). Sonda `probe4.ts`: `BYMONTH=2;BYMONTHDAY=30` e `BYDAY=5MO;BYMONTH=2` → 0 ocorrências em < 10 ms                                                                                                                                                                                                     |
| S3  | Coberto | `apps/server/src/routes/agenda.test.ts:170` (63 dias e fonte desconhecida) e `:225` (401 ocorrências da fonte e > 1 000 itens viram `truncated`). Sonda `probe1.ts` (62/63 dias, `limit` 0/101, cursor) e `probe6.ts` (10 páginas, 1 000 itens únicos, `truncated: true`)                                                                                                                                          |
| S4  | Coberto | `packages/contracts/src/events.test.ts:86` (lista IANA) e `apps/server/src/routes/core.test.ts:122` (settings grava `users.timezone`). Sonda `probe1.ts`: `America/Sao_Paulo` e `UTC` aceitos; `../../etc/passwd`, `Foo/Bar`, vazio, 300 caracteres, `+05:00`, `America/Sao Paulo` recusados                                                                                                                       |
| S5  | Coberto | `packages/contracts/src/events.test.ts:118` (link do evento). Sonda `probe1.ts`: 14 casos; só `http(s)://host` sem usuário/senha/espaço/controle; `javascript:`, `data:`, `mailto:`, `//`, `file:`, `blob:`, 2 049 caracteres → `400`                                                                                                                                                                              |
| S6  | Coberto | `packages/domain/src/services/{calendars,events,routines,tasks}.test.ts` (S6) e `apps/server/src/routes/{calendars,events,routines,tasks,pages-attached}.test.ts`. Sonda `probe2.ts`: 28 tentativas de IDOR em evento, calendário, tarefa, rotina, passo, página, lembrete, atividade e settings → todas `404`; `attached` não lista item de outro usuário                                                         |
| S7  | Coberto | `services/events.test.ts:424`, `services/routines.test.ts:282,297`, `services/tasks.test.ts:542`. Sonda `probe6.ts`: segunda escrita com a mesma `baseRevision` → `409` com `details.currentRevision` e título inalterado                                                                                                                                                                                          |
| S8  | Coberto | `services/events-occurrences.test.ts:317` (divisão, exceções e desfazer). Sonda `probe6.ts`: divisão → `UNTIL` na velha, exceção movida para a nova, desfazer devolve a regra e a exceção viva. Ressalva de integridade em SEG-2-05                                                                                                                                                                                |
| S9  | Coberto | `services/events-occurrences.test.ts:282`, `routes/events.test.ts:349`, `apps/web/src/api/calendar.test.ts:298`. Sonda `probe2.ts`: `occurrence` fora da regra → `400` e 0 exceções órfãs. Ressalva de extremo em SEG-2-03                                                                                                                                                                                         |
| S10 | Coberto | `packages/domain/src/services/reminder-horizon.test.ts:518` (regra antiga inválida não derruba o laço, marca `fired`, não vaza a regra no log). Sondas `probe3.ts` e `probe14.ts`: lembrete com `FREQ=HOURLY;BYSECOND=0` → `fired` e o evento regular da mesma rodada disparou; evento com a mesma regra inválida no job do horizonte → `warn` com `eventId`, sem título nem regra, 0 lembretes e `tick` sem falha |
| S11 | Coberto | `packages/domain/src/services/pages-attached.test.ts:119`. Sonda `probe3.ts`: purga da nota → tarefa, evento e rotina vivos com `pageId: null`; lembrete, notificação e histórico da nota apagados                                                                                                                                                                                                                 |
| S12 | Coberto | `packages/domain/src/services/agenda.test.ts:207,552` (fonte desconhecida `400`; lembrete de item não vira item; avulso e de nota viram). Sonda `probe3.ts`: lembrete de bloco aparece no feed com `kind: 'reminder'`                                                                                                                                                                                              |
| S13 | Coberto | `packages/domain/src/services/reminder-horizon.test.ts:557` e `apps/server/src/routes/core.test.ts:237`. Sonda `probe3.ts`: evento → `/calendario?evento=<id>&data=AAAA-MM-DD`; tarefa → `/calendario/tarefas?tarefa=<id>`; rotina → `/calendario/rotinas?rotina=<id>&dia=…`; bloco → `/anotacoes/<id>#b-<uuid>`; nenhum link contém texto do usuário                                                              |
| S14 | Coberto | `apps/server/src/security.test.ts:730` (texto exato, hash = SHA-256 da string vazia, um hash, sem `unsafe-inline` em `style-src`) e `apps/web/src/pages/calendar/fullcalendar-adapter.test.tsx:260` (hash do elemento real). Sonda `probe1.ts` (CSP em 6 rotas) e `probe7.ts` (`<style>` vazio, regras via CSSOM)                                                                                                  |
| S15 | Coberto | `packages/domain/src/services/tasks.test.ts:461` (rola para a próxima e não duplica) e `:493` (`COUNT` esgotado fecha `done`). Sonda `probe6.ts`: conclusão mantém `open` com prazo futuro e uma única linha de tarefa                                                                                                                                                                                             |

## 5. CSP final e risco residual do `<style>` do FullCalendar

Texto exato em `apps/server/src/security.ts:39-44` (afirmado por S14):

```
default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

É a CSP da fase 1 com **um** acréscimo: o hash SHA-256 da string vazia em `style-src`; nada mais
afrouxou. `style-src-attr 'unsafe-inline'` continua porque o FullCalendar posiciona evento e
célula por `style=""` (só geometria; nenhum atributo de estilo carrega dado do usuário). A CSP é
a mesma para documento, API, erro e 404; só o conteúdo de arquivo do usuário e o `.md` têm a CSP
`sandbox` da fase 1.

Avaliação do risco residual (baixo, aceito):

1. **O hash autoriza qualquer `<style>` vazio, não só o do FullCalendar.** A CSP confere o texto
   do elemento; um `<style data-outra-biblioteca></style>` vazio também casa. Hoje não há sink de
   HTML para criar esse elemento: o React escapa texto, o FullCalendar monta o título como texto
   (sonda `probe7.ts`: `<img …>` e `<script>` saem escapados, 0 `img`, 0 `script`, sem `href`,
   sem execução), e não há `dangerouslySetInnerHTML` em `apps/web/src`. Para injetar um elemento
   e depois preenchê-lo por CSSOM é preciso executar script; com `script-src 'self'` e sem script
   inline, isso já significa comprometimento da origem (dependência ou build), quando a política
   de estilo deixa de ser a defesa relevante.
2. **O CSSOM não é reavaliado.** As 249 regras entram por `insertRule` e o Chrome não as confere
   contra a CSP. Se uma fase futura montar regras a partir de dado do usuário, isso vira um canal
   de injeção de estilo (redress/sobreposição de interface), ainda sem script e sem rede —
   `img-src`/`font-src`/`connect-src` fechados e `script-src 'self'` continuam valendo. A defesa
   certa é não montar CSS a partir de dado; hoje não há esse caminho.
3. **Dependência de comportamento do motor.** Se um navegador passar a conferir `insertRule`, o
   calendário perde o estilo em silêncio (o FullCalendar só registra `warnOnce`). É
   disponibilidade/UX, não segurança; `scripts/calendar-csp-hashes.mjs --check` e S14 falham
   quando o elemento deixar de ser vazio.
4. **`style-src-attr 'unsafe-inline'`** permite `style=""` injetado por HTML, mas não há injeção
   de HTML; um atributo de estilo sozinho não executa script e não carrega recurso externo
   (`img-src`/`font-src` fechados). O risco seria sobreposição visual, que exige o mesmo sink de
   HTML que não existe.
5. **`font-src 'self'`** bloqueia a fonte de ícones embutida em `data:` (`fcicons`); a
   configuração sem barra de ferramentas não usa esses ícones e nada quebra — só aparece a
   violação no console. Não relaxar para `data:`.
6. **Subir a versão do FullCalendar exige recalcular.** Se a 7.x distribuir CSS em arquivo, o
   hash do vazio vira ruído e o CSS passa a vir de `link`, coberto por `'self'`. Manter o script
   de conferência no CI.

Recomendação de médio prazo (do spike): extrair o CSS do FullCalendar para um arquivo do app
servido por `'self'` e desligar a injeção; aí a CSP não precisa de hash nenhum e some a
dependência do CSSOM. Enquanto isso, manter a política como está e o teste que afirma **um**
`<style>` vazio.

## 6. O que foi atacado e resistiu

Isolamento e IDOR (sonda `probe2.ts`; segundo usuário inserido no mesmo banco para simular o
multiusuário do ADR 0006):

- Evento alheio: `GET`, `PATCH`, `move`, `duplicate`, `PUT reminders`, `PUT page` e `DELETE all`
  → `404`; `GET /events?calendarId=<alheio>` → `404`; criar evento com `calendarId` ou `pageId`
  alheios → `404`.
- Tarefa alheia: `GET`, `PATCH`, `complete`, `reopen`, `move`, `PUT page`, `DELETE` → `404`;
  criar com `parentId`, `pageId` ou `lifeAreaId` alheios → `404`.
- Rotina alheia: `GET`, `PATCH`, `PUT steps`, `check`, `DELETE` → `404`; `stepId` de outra
  rotina (mesmo usuário) → `404`; criar com `pageId` alheio → `404`.
- Página alheia: `GET /pages/<id>/attached` → `404`; `POST /tasks/from-checklist` com
  `pageId`/`blockId` alheios → `404`; lembrete com `entityType: event|page` e id alheio → `404`.
- `PATCH /settings` com `calendar.defaultCalendarId` alheio → `404`; `PATCH`/`DELETE` de
  calendário alheio → `404`; `PUT /calendars/order` com id alheio → `400` (sem revelar nada).
- `POST /activity/<id alheio>/undo` → `404`; o desfazer do meu evento não toca no evento do
  outro (`deletedAt` do outro continua `null`), e `task_move` do outro mantém a posição.
- `GET /pages/<minha>/attached` não lista uma tarefa do outro usuário que aponte para a minha
  página: a consulta filtra `user_id` além de `page_id` (`services/pages.ts:674-707`).
- `occurrence` forjada em série minha (`DELETE ?scope=this&occurrence=<agora>`) → `400` e
  **nenhuma** exceção órfã (contagem antes/depois `0/0`).

`RRULE` (sondas `probe1.ts`/`probe4.ts`/`probe5.ts`):

- 16 regras hostis (`FREQ=MINUTELY`, `HOURLY`, `COUNT=100000`, `COUNT`+`UNTIL`, `BYHOUR`,
  `RDATE`, `EXDATE`, `BYSECOND`, `INTERVAL=0/367`, `BYDAY=XX`, `BYSETPOS=0`, `UNTIL=1900`,
  prefixo `RRULE:`, 400 `;`, minúsculas) → `400` em 1–13 ms, antes do parser.
- Regras válidas que nunca casam (`FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30`,
  `FREQ=MONTHLY;BYDAY=5MO;BYMONTH=2`, `FREQ=YEARLY;BYDAY=53MO`) → `[]` em < 10 ms; nenhum laço.
- `COUNT=500`, `INTERVAL`, `BYDAY` etc. aceitos e canonicalizados; a mesma gramática agora é uma
  só (`packages/contracts/src/rrule.ts`), usada por rota e domínio.
- O **custo** da série antiga não resistiu: é SEG-2-01 (não é laço infinito, é varredura longa).

Fuso (sonda `probe1.ts`):

- `America/Sao_Paulo` e `UTC` aceitos; `../../etc/passwd`, `Foo/Bar`, vazio, 300 caracteres,
  `+05:00` e `America/Sao Paulo` recusados com mensagem genérica que não ecoa o valor.
- `Etc/GMT+12` é recusado porque não está em `Intl.supportedValuesOf('timeZone')` (o Node lista
  418 zonas e não inclui esse alias); é o comportamento do contrato ("só lista IANA") e não abre
  nada.
- `time_zone` corrompido no banco (`Mars/Phobos`) não derruba o feed: `resolveTimeZone` cai para
  o padrão (`America/Sao_Paulo`) na leitura.

> **Atualização (18/11/2026):** `Etc/GMT+12` e outros aliases IANA que o Node não lista passam a
> ser **aceitos** (`1b06bc1`): a validação deixou a lista de `Intl.supportedValuesOf` e passou a
> aceitar o que o `Intl.DateTimeFormat` do processo resolve, com o mesmo formato de antes
> (`SECURITY.md`, "Fuso vindo do cliente"). A sonda desta seção vale como histórico.

Link do evento (sonda `probe1.ts`):

- Só `http://`/`https://` com host, sem usuário/senha, espaço ou controle; `javascript:`,
  `data:text/html`, `mailto:`, `//evil`, `https://u:p@h/`, `file:`, `blob:`, `https:/…`, CRLF e
  2 049 caracteres → `400`; `HTTPS://EXAMPLE.COM/ok` → `201`.
- O front não transforma o link em `href`/`iframe`/`img` (SEG-2-07), então não há sink hoje.

XSS armazenado (sondas `probe1.ts`/`probe7.ts`):

- Título, descrição e local aceitam `<img onerror>`, `</script><script>` e `"><svg onload>` como
  texto (o servidor não escapa, como esperado) e recusam caractere de controle (`\u0007` → `400`).
- No FullCalendar, o título vira **texto**: `innerHTML` sai com `&lt;img …&gt;`, 0 `img`, 0
  `script`, `href` nulo, `window.PWN` indefinido; com `daygrid` há **um** `<style>` com texto
  vazio e 158 regras via CSSOM.
- Nas telas, todo texto é React (nenhum `dangerouslySetInnerHTML` em `apps/web/src`); o nome do
  calendário, o título do evento/tarefa/rotina e o passo são nós de texto. A lacuna é bidi
  (SEG-2-04), não HTML.
- O `linkUrl` não é usado para montar `href`; a paleta, o sino e a Início navegam por ids com
  `encodeURIComponent`.

CSRF, Origin e cabeçalho próprio (sonda `probe1.ts`): 9 rotas que alteram (calendário criar/
editar/reordenar/apagar, evento, tarefa, rotina, lembrete, settings), cada uma em 5 variantes:
sem `X-Cupula-Request`, sem `Origin`, `Origin` hostil, `Sec-Fetch-Site: cross-site` → `403`;
`text/plain` → `415`. Preflight (`OPTIONS`) → `403` sem `Access-Control-*`. O caso `DELETE` com
`text/plain` responde `200` (SEG-2-08), mas continua exigindo o cabeçalho próprio e `Origin`.

Cabeçalhos: CSP exata, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
COOP/CORP, `Permissions-Policy` fechada e `Cache-Control: no-store` em `/agenda/feed`, `/events`,
`/calendars`, `/tasks`, `/routines` e `/settings` (sonda `probe1.ts`).

Tetos e paginação (sondas `probe1.ts`/`probe6.ts`):

- Feed de 62 dias `200`; 63 dias `400`; `to <= from` `400`; `sources` desconhecido `400`;
  `limit` 0/101 `400`; cursor inválido `400`; cursor de outra entidade só filtra (não vaza).
- 450 eventos + 450 tarefas + 450 rotinas na janela: 10 páginas de 100, **1 000 itens únicos**,
  distribuição `events: 400`, `tasks: 400`, `routines: 200`, `truncated: true` em todas; nenhum
  item repetido ou pulado entre páginas.
- 401 ocorrências de uma fonte (> 400) e > 1 000 itens no total já têm teste (S3) e foram
  reproduzidos.

Logs e `jobs.last_error` (sondas `probe1.ts`/`probe3.ts`):

- Marcadores em título, descrição, local, nome de calendário, rotina e tarefa; requisições
  válidas e inválidas; nenhum marcador nos logs, nenhum cookie, nenhum caminho de pasta.
- Regra inválida no horizonte: `warn` com `eventId`, sem texto da regra; `reminders.fire` seguiu
  o laço e disparou o lembrete regular (S10). Sonda `probe14.ts`: evento com `FREQ=HOURLY` no
  job do horizonte → `tick` sem falha, 0 lembretes para a linha e log sem título nem regra.
- Teto do horizonte (2 000 pendentes): o job falha com
  `"integrity_error: Horizonte de lembretes atingiu 2000 pendentes; criação interrompida."`, sem
  título nem marcador; `GET /system/jobs` devolve o mesmo texto e **não** devolve `payloadJson`.

Desfazer, purga e poda (sondas `probe2.ts`/`probe3.ts`/`probe6.ts`/`probe11.ts`):

- `event_delete`: apagar a série e desfazer devolve a linha e as exceções, sem tocar no evento
  do outro usuário.
- `event_series`: divisão com `COUNT` gera `UNTIL` na série velha e move a exceção ≥ corte para a
  nova; o desfazer devolve a regra original, a exceção viva e apaga a série nova. Ressalva de
  integridade em SEG-2-05.
- `task_move`: reordenar A/B/C e desfazer volta as três posições; a tarefa do outro usuário
  mantém a posição.
- Purga de nota: `DELETE` + `purge` → `pages: 1`, itens vivos com `pageId: null`, página `404`,
  lembrete da nota sem linha viva, notificação da nota `1 → 0`, histórico da página `0`.
- Poda: `task_completions` e `routine_checks` com mais de 2 anos saem, as recentes ficam;
  exceções de série apagada há > 30 dias saem, as da série apagada ontem ficam.

## 7. Herdados e riscos aceitos

- **SEG-1-04 (bidi)** foi corrigido nas telas de Anotações, mas a fase 2 repete o padrão nos
  campos novos (SEG-2-04). Não é regressão do código antigo; é ausência do mesmo cuidado no
  código novo.
- **Aliases de fuso** (`Etc/GMT+12`, `US/Eastern`, `GMT`) são recusados pela lista de
  `Intl.supportedValuesOf`; é o contrato e não abre caminho de leitura. `UTC` é aceito.

> **Atualização (18/11/2026):** este risco deixou de existir (`1b06bc1`): a lista de
> `supportedValuesOf` saiu e o fuso é aceito quando o `Intl.DateTimeFormat` do processo o
> resolve, então esses aliases IANA passam a ser aceitos e `UTC` não é mais caso especial. Não é
> caminho de leitura novo — o motor é o mesmo que formata as datas (`SECURITY.md`, "Fuso vindo
> do cliente").

- **CSP e CSSOM**: risco residual baixo, aceito com as ressalvas da seção 5.
- **Fonte `fcicons` em `data:`** bloqueada por `font-src 'self'`; não usada na configuração atual.
- **Limite do `Date` no feed** (SEG-2-09): `400` controlado; documentar o teto efetivo.
- **Multiusuário**: o app é de um usuário; o isolamento foi exercitado com um segundo usuário
  sintético no mesmo banco (o cenário do ADR 0006). Não há sessão de outro usuário no servidor
  atual.
- **Risco aceito da fase 0/1** (processo local lê memória, exportação em claro, PDF sem
  `sandbox`) continua valendo e não muda com a fase 2.

## 8. Sondas exploratórias

Ficaram em `%TEMP%\opencode\seg2\` (fora do repositório), com cofre em `os.tmpdir()` e limpeza
no fim. O Node 26 executa `.ts` direto, mas o `rrule` publica CJS no `main`; por isso as sondas
rodam com um loader que resolve `rrule` para o shim:

```
node --no-warnings --experimental-loader "file:///%TEMP%/opencode/seg2/hooks.mjs" "<sonda>.ts"
```

| Sonda                          | O que cobre                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `lib.ts`                       | `createHarness`/`signedIn`, cofre temporário, segundo usuário via `rawHandle`, `call` com cookie e medição de tempo |
| `hooks.mjs` + `rrule-shim.mjs` | Resolve `rrule` (CJS) para o Node puro; só para as sondas, fora do app                                              |
| `probe1.ts`                    | Contratos de RRULE/fuso/link, limites e cursor do feed, CSRF/Origin em 9 rotas, cabeçalhos, XSS armazenado, logs    |
| `probe2.ts`                    | Matriz de IDOR (28 tentativas), criação citando ids alheios, `attached`, desfazer alheio e próprio                  |
| `probe3.ts`                    | Horizonte, `reminders.fire`, links S13, poda de 2 anos, purga de nota, teto de 2 000 e `jobs.last_error`            |
| `probe4.ts`                    | Custo de `expandSeries`/`nextAfter` por série, início antigo × recente                                              |
| `probe5.ts`                    | Amplificação HTTP: 60 séries normais × 60 com `startAt = 0` no feed                                                 |
| `probe6.ts`                    | Orçamento/paginação de 1 350 itens, rrule corrompida, divisão+desfazer, `task_move`, S7 e S15                       |
| `probe7.ts`                    | FullCalendar em jsdom: título hostil, `img`/`script`/`href`, `<style>` vazio e regras via CSSOM                     |
| `probe8.ts`/`probe9.ts`        | `occurrence` nos extremos do `timestampSchema` e o erro do `rrule`                                                  |
| `probe10.ts`                   | Feed com `to` no máximo do `Date` e janelas vizinhas                                                                |
| `probe11.ts`                   | Desfazer `event_series` depois de editar a série nova                                                               |
| `probe12.ts`                   | Linha com rrule corrompida/`UNTIL` envelhecido/`dueDate` inválida derrubando o feed; fuso corrompido com fallback   |
| `probe13.ts`                   | `GET /events` com 100 séries de 1970: 213 ms com `limit=1`, 1 086 ms com 10 e 11 611 ms com 100                     |
| `probe14.ts`                   | Evento com rrule inválida no job do horizonte: `warn` com id, 0 lembretes, `tick` sem falha e log sem título/regra  |

## 9. Verificações

Execução final em 15/11/2026, 20:54, sobre a árvore em correção (cabeça `3294a35` + alterações
não commitadas de outros agentes; arquivos de outros agentes mudaram durante a auditoria e os
números abaixo são da última execução, depois de a árvore voltar a compilar):

- `npm run typecheck`: passou (três projetos: raiz, web e e2e).
- `npx prettier --write docs/seguranca/fase-2.md`: aplicado.
- `npx eslint docs/seguranca/fase-2.md`: não há regra para Markdown no `eslint.config.js` (as
  regras são de TypeScript/JS); não se aplica.
- `npx vitest run` (suíte inteira): **149 arquivos, 2 138 testes, todos verdes** (79,0 s). Uma
  execução intermediária, feita no meio da correção de outro agente, teve 1 falha em
  `apps/web/src/api/calendar.test.ts` porque o `GET /calendars` passou a criar "Pessoal"
  (SEG-2-10) e o teste esperava lista vazia; o teste foi ajustado pelo próprio agente e a
  execução final ficou verde.
- `npx vitest run` do escopo da fase 2 (contratos, domínio, servidor e web do calendário):
  **47 arquivos, 580 testes, todos verdes** (99,3 s), incluindo `security.test.ts` (S14),
  `recurrence.test.ts` (S1/S2), `agenda.test.ts` (S3/S12), `tasks.test.ts` (S7/S15),
  `events-occurrences.test.ts` (S8/S9), `reminder-horizon.test.ts` (S10/S13) e
  `pages-attached.test.ts` (S11).
- Nenhum teste foi `it.fails`/`skip` (busca em `packages` e `apps`).
- A árvore continuava com 51 caminhos modificados não commitados de outros agentes no momento da
  última leitura; se esses arquivos mudarem de novo, os achados que dependem de
  `recurrence.ts`/`agenda/providers/*`/`services/events.ts` devem ser reexecutados com as sondas
  da seção 8.

## 10. Arquivos lidos

`SECURITY.md`; `docs/seguranca/fase-1.md`; `docs/seguranca/fase-2-spike-csp.md`;
`docs/contratos/fase-2.md`; `docs/revisao/fase-2.md` (para não duplicar achado de correção);
`packages/contracts/src/{calendar,events,rrule,tasks,routines,agenda,reminders,settings,common,pages}.ts`;
`packages/db/drizzle/0006_agenda.sql`, `0007_*.sql`, `0008_*.sql` e `packages/db/src/schema/agenda.ts`;
`packages/domain/src/{recurrence,calendar-time}.ts`, `packages/domain/src/agenda/**` e
`packages/domain/src/services/{calendars,events,events-occurrences,tasks,routines,agenda,reminders,reminder-horizon,pages,pages-content,settings}.ts`;
`apps/server/src/security.ts` e `apps/server/src/routes/{calendars,events,agenda,tasks,routines,pages,core}.ts`;
`apps/web/src/pages/calendar/**`, `apps/web/src/api/{calendar,tasks,routines,agenda,agenda-hooks}.ts`,
`apps/web/src/pages/home/*`, `apps/web/src/shell/{notifications,command-menu}.tsx` e
`apps/web/src/pages/notes/page-view.tsx` (o que a E5 tocou).
