# Contrato da fase 2 — Calendário local, tarefas e rotinas

Data: 15/11/2026. Estado: proposto ao dono do produto. Complementa `docs/arquitetura.md` (fase 0) e `docs/contratos/fase-1.md`, que continuam valendo: convenções de tabela, serviços com `ctx`, `Core.mutate` + `activity_log`, registro de entidades, desfazer, busca FTS, `/api/v1`, segurança HTTP e o vocabulário do documento da nota. O que este documento acrescenta são as decisões da fase 2; o que ele contradiz está marcado como **desvio** e precisa de ADR.

Quem implementa segue o que está aqui. Dúvida que mude o resultado volta ao dono do produto (seção 11); ajuste pequeno se resolve no código com teste.

## 1. Escopo e critério de pronto

Entra:

- **Calendário local** com pelo menos dois calendários do usuário (nome, cor, visibilidade, ordem): visões **mês, semana, dia e agenda**; criar, editar, arrastar, redimensionar e apagar eventos; dia inteiro e com horário; local, descrição, link, fuso por evento e tempo de deslocamento; **recorrência RRULE com exceções** e as três perguntas de edição ("só este", "este e os próximos", "todos"); lembretes por evento que viram notificação pelo agendador.
- **Tarefas (base)**: título, notas, data ou prazo (com ou sem hora), prioridade, status, recorrência, estimativa de tempo, subtarefas simples, tags, ligação com nota; listas **Hoje**, **Próximos**, **Atrasadas** e **Sem data**.
- **Rotinas**: blocos recorrentes do dia (rotina da manhã) com horário, passos simples marcáveis **no dia** e lembrete.
- **Expansão do `rrule` dos lembretes** da fase 0, que hoje é guardado mas nunca dispara de novo.
- **Feed da agenda**: um ponto único de agregação por intervalo de datas em que cada área registra um provedor. Nesta fase plugam eventos, tarefas, rotinas, lembretes avulsos e lembretes de bloco das notas.
- **Integração entre áreas** (decisão 10 do dono): o calendário mostra as outras áreas com cor e ícone próprios; evento e tarefa ligam-se a nota nos dois sentidos; criar tarefa a partir de item de checklist e de bloco da nota; lembrete ligado a evento; captura rápida virando tarefa; busca global achando eventos e tarefas; notificação abrindo o item certo.
- **Início**: a tela inicial ganha "agenda de hoje" e "tarefas e rotinas do dia" lendo o feed.
- **Fuso**: `users.timezone` (já existe, padrão `America/Sao_Paulo`) passa a ser editável em Configurações, fechando a metade de fuso do QA-0-04. Moeda continua na fase 5.

Não entra: Google Calendar (fase 3 — mas o modelo nasce com as colunas de sincronização, seção 2.15), hábitos e metas (fase 4), projetos, kanban e Pomodoro (fases 6 e 13), participantes/convidados, salas, anexos de evento, notificações do sistema operacional (continua o sino), arrastar tarefa para virar evento (avaliado na fase 6), recorrência por "a cada N dias depois de concluir" em eventos (só em tarefas).

**Critério de pronto:** criar um evento recorrente semanal com exceção, arrastá-lo na semana, editar "só este", apagar "este e os próximos", receber a notificação do lembrete e abrir o evento por ela; criar tarefas nas quatro listas, concluir uma recorrente e vê-la voltar na data seguinte; montar uma rotina com três passos, marcar dois hoje e ver o bloco no dia; ver tudo isso junto no mês com cores e ícones distintos; os testes de integração da seção 2.16 e os testes de segurança da seção 6.7 verdes, em especial o de RRULE explosiva e o de fuso inválido.

## 2. Decisões

### 2.1 Série + exceções, expansão na leitura, sem instâncias materializadas

**Decisão.** A tabela `events` guarda a **série** (`rrule`, `start_at`/`start_date` = o primeiro evento, `end_*`, `time_zone`, `duration` implícita no par). Uma instância alterada ou cancelada vira **uma linha em `event_exceptions`**, identificada por `recurrence_at` — o instante UTC (ou a data local, no dia inteiro) em que aquela ocorrência **começaria pela regra**. A ocorrência nunca é materializada: o servidor a calcula na leitura, dentro da janela pedida.

Três tipos de exceção:

- `override`: a ocorrência existe com campos próprios (início/fim, título, local, descrição, link, dia inteiro, fuso, deslocamento). Campo nulo herda da série.
- `cancelled`: a ocorrência não existe ("apagar só este").
- `moved`: é um `override` com `start_at` diferente do `recurrence_at`; guardado como `override` para não criar um terceiro tipo, e a diferença é derivada.

**Descartado.** (a) **Instâncias materializadas** (uma linha por ocorrência): "todo dia às 7h" geraria 365 linhas por ano por evento e precisaria de regeneração total a cada edição da regra; o id da instância sumiria a cada regeneração, quebrando notificação, link e busca apontando para ela. (b) **Só datas em tabela de ocorrências sem série**: perde a regra, então editar "todos" vira atualização em massa. (c) **Exceção como evento novo independente**: duplica identidade, e "este e os próximos" teria de adivinhar quais eventos soltos pertenciam à série.

**Consequência.** Toda leitura de agenda passa por expansão, e por isso a seção 6.1 fecha a porta de explosão: janela máxima de 62 dias por consulta, 400 ocorrências por série por consulta, `COUNT` ≤ 500 na regra, teto de iterações e `UNTIL` limitado. A UI nunca pede mais que a janela da visão (mês = até 42 dias; agenda = 31 dias por página).

**Por que isso casa com o Google (fase 3).** O Google guarda exatamente isso: um `recurringEventId` (a série) e, por instância alterada, um evento filho com `originalStartTime`. `event_exceptions.recurrence_at` é a tradução direta de `originalStartTime`, e é por isso que a fase 3 não vai precisar de migração destrutiva.

### 2.2 Dia inteiro como data local; com horário como instante UTC + fuso

**Decisão.**

- Evento **com horário**: `all_day = 0`, `start_at`/`end_at` em milissegundos UTC, `time_zone` IANA obrigatório. O fuso é **do evento** (não o do usuário), então um voo marcado em Lisboa continua às 9h de Lisboa.
- Evento de **dia inteiro**: `all_day = 1`, `start_date`/`end_date` em `AAAA-MM-DD` (**inclusivos**: 15/11 a 15/11 é um dia), `time_zone` gravado mas não usado para deslocar o dia, e `start_at`/`end_at` **derivados**: 00:00 local do `start_date` e 00:00 local do dia seguinte ao `end_date`, convertidos para UTC.
- `start_at`/`end_at` são **sempre preenchidos** (not null) para que a consulta por intervalo use **um** índice. A regra "derivado é sempre igual ao que a data diz" é invariante do serviço e tem teste próprio.

**Descartado.** (a) Guardar só datas para dia inteiro e consultar por duas condições em toda consulta de faixa: um `OR` que dobra caminhos de índice e é fonte clássica de evento que "some" na virada do dia. (b) Guardar dia inteiro como 00:00 UTC: no Brasil (UTC−3) o evento aparece no dia anterior, que é o defeito mais comum em app de calendário. (c) Um fuso global por usuário: quebra viagem e quebra reunião com gente de outro fuso.

**Consequência.** A conversão data↔instante vive em `packages/domain/src/calendar-time.ts`, feita com `Intl.DateTimeFormat` (o mesmo caminho já usado em `time.ts`), sem dependência nova. DST é tratado explicitamente: hora que não existe (adiantamento) usa o primeiro instante válido depois do buraco; hora que existe duas vezes usa a primeira ocorrência. A fase 3 converte para o formato do Google (`end` exclusivo) e de volta, num adaptador só.

### 2.3 Calendários locais com paleta do design system, sem token novo

**Decisão.** `calendars` guarda os calendários do usuário: `name`, `palette`, `position`, `is_visible`, `is_default`. `palette` é uma **enumeração de oito nomes de cor** (`blue`, `amber`, `orange`, `green`, `violet`, `red`, `teal`, `magenta`) que o front aplica com `data-area` sobre os tokens `--area-*` que já existem (`calendar`, `notes`, `goals`, `finance`, `projects`, `people`, `travel`, `dreams`). Nada de `#RRGGBB` guardado: cor livre em app com dois temas é como se ganha texto ilegível no escuro.

**Descartado.** (a) `color` em hexadecimal: 8 cores válidas viram infinitas combinações que o `/styleguide` não valida, e o contraste no tema escuro deixa de ser garantido. (b) Tokens novos `--cal-1..8` em `packages/ui`: mexer no design system é caro e desnecessário quando as nove paletas de área já cobrem o espectro com variante clara e escura. (c) Cor por evento: o pedido diz "cor por calendário"; cor por evento é ruído e a fase 3 sincroniza a cor do Google por calendário.

**Consequência.** `packages/ui` **não muda** nesta fase. O componente de chip recebe `palette` e vira `data-area="<paleta>"`, e a cor de texto/fundo sai de `--area-soft`/`--area-deep`, já conferidos para contraste.

### 2.4 Tarefa: modelo próprio; recorrência rola depois de concluir

**Decisão.** `tasks` é tabela própria (não é evento, não é nota, não é lembrete). A recorrência de uma tarefa é **rolante**: concluir a tarefa grava uma linha em `task_completions` (histórico) e, se houver `rrule`, recalcula `due_at`/`due_date` para a **próxima ocorrência a partir de agora**, mantendo o status aberto. Sem `rrule`, concluir fecha a tarefa (`status = 'done'`, `completed_at`).

**Descartado.** (a) Expandir tarefa recorrente como o evento, com instâncias e exceções: tarefa não é bloco de agenda, não tem duração nem "só este dia"; a pessoa nunca quer "editar a ocorrência de terça" de uma tarefa — quer concluí-la e ver a próxima. (b) Uma linha nova materializada por dia: enche a lista de pendências duplicadas quando a pessoa não conclui, que é justamente o comportamento irritante que o app deve evitar. (c) Tratar tarefa como lembrete: lembrete é canal de aviso (fase 0), não tem status de tarefa, prioridade, subtarefa nem histórico de conclusão.

**Consequência.** A lista "Hoje" mostra a tarefa uma vez, no dia dela. Uma tarefa atrasada aparece em "Atrasadas" e **não** é duplicada em "Hoje" (a decisão de mostrar junto é da tela, somando as duas consultas). `task_completions` existe para a fase 4 (hábitos) e a fase 6 (progresso de projeto) lerem histórico sem inventar tabela depois.

### 2.5 Rotina: nem evento recorrente, nem hábito

**Decisão.** Rotina é modelo próprio e leve: `routines` (nome, ícone, `start_time` `HH:MM`, `duration_minutes`, `days_of_week`, `reminder_offset_minutes`, `is_active`, `position`), `routine_steps` (passos ordenados) e `routine_checks` (um passo marcado **num dia**, `day` = `AAAA-MM-DD` local, único por passo e dia).

A diferença, em uma frase cada:

- **Evento recorrente** ocupa um intervalo e é uma **compromisso**: tem local, link, fuso, convidados no futuro, vai ao Google. Editar "só este" faz sentido porque cada ocorrência é um encontro.
- **Rotina** é um **ritual do dia**: um bloco de horário com passos que se marcam a cada dia, com histórico de execução. Não tem local, não vai ao Google, não tem exceção por ocorrência — se hoje não deu, os passos ficam sem marcar e o dia está registrado assim.
- **Hábito** (fase 4) é **tendência**: quantidade ou caixa por dia, frequência ("3× por semana"), sequência, taxa de cumprimento, gráfico de calor. Uma rotina não tem meta numérica nem sequência: tem uma lista de passos.

**Descartado.** (a) Rotina como evento recorrente com checklist na descrição: o estado de execução teria de ir para o texto do evento (sem consulta, sem histórico, sem unicidade), e o bloco entraria na sincronização do Google na fase 3 — rotina de manhã não é compromisso de agenda para o Google. (b) Rotina como tarefa com `kind='routine'`: mistura as listas ("Atrasadas" com rotina de ontem), e a conclusão de tarefa é por ocorrência única enquanto a rotina tem N passos por dia. (c) Rotina como hábito: hábito da fase 4 precisa de métrica e frequência que rotina não tem, e rotina precisa de passos e horário que hábito não tem. (d) Tabela `routine_days` materializada por dia: mesma explosão de 2.1, e o passado só precisa das marcações, não da lista.

**Consequência.** Três modelos, cada um respondendo uma pergunta diferente, e nenhum redundante: **quando** (evento), **o que fazer** (tarefa), **como começar o dia** (rotina). O feed da agenda é o único lugar onde os três se encontram, e é por isso que ele é obrigatório (2.7). Sem `rrule` em rotina: `days_of_week` cobre "todo dia", "dias úteis" e "seg, qua, sex" com um campo e nenhuma expansão cara; o `rrule` fica reservado a evento (e ao lembrete avulso, 2.12).

### 2.6 Um item de agenda é uma entidade; lembrete é canal, não item

**Decisão.** O feed devolve **um item por ocorrência de entidade**: evento, tarefa com data, rotina. Lembretes aparecem como item **só quando são avulsos** (sem `entity_type`) ou presos a bloco de nota (`entity_type='page'` + `block_id`). Um lembrete preso a evento, tarefa ou rotina **não** vira item: ele é o aviso daquele item, e duplicaria a linha na grade.

**Descartado.** Mostrar todo lembrete como item: o dia de quem usa lembretes para eventos mostraria cada compromisso duas vezes (o evento e o aviso 10 minutos antes), e a grade viraria ruído.

**Consequência.** A regra é do provedor de lembretes (`entity_type is null or entity_type = 'page'`) e tem teste. O lembrete de bloco abre a nota no bloco (`/anotacoes/<pageId>#b-<blockId>`), reaproveitando o link que a fase 1 já monta no servidor.

### 2.7 Feed da agenda: um ponto de agregação, um provedor por área

**Decisão.** `AgendaService.feed(ctx, { from, to, sources })` é o **único** caminho para "o que tem neste intervalo". Cada área registra um `AgendaProvider` no `AgendaRegistry` (mesmo padrão do `EntityRegistry`: tipo repetido é erro na construção):

```ts
interface AgendaProvider {
  readonly id: AgendaSourceId; // 'events' | 'tasks' | 'routines' | 'reminders'
  readonly palettes: readonly CalendarPalette[]; // identidade visual da fonte
  readonly icon: AgendaIconName;
  expand(ctx: Ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[];
}
```

O serviço valida a janela, distribui um orçamento de itens por provedor, junta tudo, ordena por `(start, id)`, pagina por cursor e marca `truncated` quando estourou. Os provedores desta fase ficam em `packages/domain/src/agenda/providers/{events,tasks,routines,reminders}.ts`; as fases seguintes (hábitos, vencimentos financeiros, aniversários, viagens, contatos, diário) só acrescentam arquivo e uma linha de registro.

**Descartado.** (a) O front chamando cinco rotas e juntando: cada tela teria a sua própria ordenação, o fuso seria aplicado em cinco lugares e a fase 10 (Início) repetiria a cola. (b) Uma tabela `agenda_items` alimentada por gatilho/sincronização: segunda verdade de tudo, com o custo de manter coerente a cada edição de qualquer entidade. (c) SQL único com `UNION` de cinco tabelas: cada fonte tem regra de expansão diferente (rrule, dias da semana, recorrência rolante), e o `UNION` transformaria isso num `CASE` ilegível, sem teste isolado por fonte.

**Consequência.** O contrato de `AgendaOccurrence` é fechado e estável (seção 5.1); provedor novo não muda a API nem o front. O Início (fase 10) e a fase 2 usam a **mesma** rota.

### 2.8 Concorrência entre abas: revisão otimista com 409

**Decisão.** `events`, `tasks` e `routines` ganham `revision` (inteiro, começa em 1) que sobe a cada alteração efetiva. Toda escrita (`PATCH`, `PUT`, `POST .../complete`, `.../check`) manda `baseRevision`; se não bater, a resposta é `409 conflict` com `details: { currentRevision, updatedAt }` e **nada** é gravado.

Duas saídas, conforme o risco:

- **Diálogo de edição** (evento, tarefa, rotina): barra de conflito com "manter a minha" (reenvia com a revisão nova) e "usar a do servidor" — mesma mecânica da fase 1 (2.7), sem a terceira opção, porque aqui não existe versão manual para guardar.
- **Arrastar/redimensionar na grade**: não há texto digitado a perder. O cliente descarta o gesto, recarrega o intervalo e avisa por toast ("o evento mudou em outra aba"). Nunca aplica a mudança por cima.

**Descartado.** (a) Último a escrever vence: com a fase 3 chegando (duas fontes escrevendo a mesma linha), perderia alteração em silêncio. (b) Revisão por campo: complicação sem uso — o diálogo edita a linha inteira. (c) Bloquear a edição por "quem abriu primeiro": irritante num app de uma pessoa.

**Consequência.** `baseRevision` é obrigatório e não opcional: campo ausente é `400`, para que nenhum cliente novo escreva sem passar pela conferência.

### 2.9 Atividade e desfazer: tudo passa por `mutate`

**Decisão.** Evento, calendário, tarefa, rotina, passo e marcação de passo passam por `Core.mutate`, com retrato antes/depois. Diferente do conteúdo da nota (ADR 0008), nenhuma dessas linhas é grande: a maior é a descrição de um evento (10 000 caracteres), e mesmo ela é aceitável no histórico — e desfazer é justamente o que a pessoa espera depois de apagar um evento sem querer. **Nenhuma escrita desta fase usa transação direta** (a lista do `transaction-guard.test.ts` não ganha arquivo novo).

São desfazíveis: criar/editar/apagar evento, calendário, tarefa, rotina, passo; mover e redimensionar (é `update`, o retrato antigo volta); concluir e reabrir tarefa; marcar e desmarcar passo; mudar ordem de calendário e de tarefa.

Não são desfazíveis (`undoable: false`): disparo de lembrete (padrão da fase 0, REV-0-05), geração de ocorrências de lembrete pelo job de horizonte (2.11), poda de histórico.

Manipuladores de desfazer próprios (`registerUndoHandler`), no padrão de `page_trash`:

- `event_series` — divisão de série (2.10): retrato `{ oldEventId, newEventId, oldUntil, movedExceptionIds }`; desfazer apaga a série nova (exclusão lógica) e devolve o `UNTIL` antigo à série velha.
- `event_delete` — retrato `{ eventId, exceptionIds }`: restaurar a série **e** as exceções que caíram junto, senão a série volta com as ocorrências erradas.

### 2.10 "Só este", "este e os próximos", "todos"

**Decisão.** Escopo é parâmetro explícito de toda escrita em evento de série (`scope=this|following|all` + `occurrence=<instante ISO da ocorrência>`):

- `this`: `upsert` de uma linha em `event_exceptions` com `recurrence_at = occurrence`. Apagar "só este" grava `kind='cancelled'`.
- `following`: **divide a série**. A série velha recebe `UNTIL = occurrence − 1 ms` na regra; uma série nova nasce com `start_at = occurrence`, a mesma regra sem `COUNT` (ou com `COUNT` recalculado, ver abaixo) e recebe as exceções com `recurrence_at ≥ occurrence`; a edição pedida aplica-se à série nova. Um `mutate` só, com o manipulador `event_series`.
- `all`: atualiza a série inteira. Exceções existentes **permanecem** (é o que o Google faz e o que a pessoa espera: a reunião de terça que ela moveu continua movida).

**`COUNT` na divisão.** `COUNT` é recalculado como `COUNT − (índice da ocorrência de corte)`. Como o `COUNT` é limitado a 500 (6.1), o índice é sempre calculável dentro do teto de iterações. Série sem `COUNT` mas com `UNTIL`: o `UNTIL` é herdado pela série nova. Sem `COUNT` nem `UNTIL`: série nova infinita, como a velha.

**Descartado.** (a) "Este e os próximos" como N exceções geradas: 300 exceções por edição de uma série diária. (b) `following` reescrevendo a série original e criando um "fim" em tabela separada: o `UNTIL` já é a representação canônica de fim de série, e a fase 3 o mapeia direto. (c) Perguntar o escopo sempre, inclusive em série sem exceções nem recorrência: em evento único o escopo é ignorado e o diálogo não pergunta.

### 2.11 Lembretes de item: horizonte de 30 dias, uma linha por ocorrência

**Decisão.** O evento guarda a **intenção** (`reminder_minutes`: até 3 valores, 0 a 10 080, ex. `[10, 60]`), a tarefa e a rotina guardam o offset próprio (`reminder_offset_minutes`, um valor). Um job `agenda.reminder_horizon` (de hora em hora) garante que exista **uma linha em `reminders` por ocorrência futura dentro de 30 dias**, com `entity_type = 'event'|'task'|'routine'`, `entity_id`, `occurrence_at` (o início da ocorrência) e `due_at = occurrence_at − offset`. O disparo continua sendo **só** o `reminders.fire` da fase 0, que já respeita `snoozed_until`.

Regras:

- Idempotência por índice único parcial `(user_id, entity_type, entity_id, occurrence_at, due_at) WHERE occurrence_at IS NOT NULL AND deleted_at IS NULL`.
- Editar o evento, a tarefa ou a rotina apaga (`deleted_at`) as linhas **pendentes** com `occurrence_at > agora` e o job recria no próximo ciclo. Linha já disparada não volta.
- Apagar o item apaga as pendentes na mesma transação.
- Adiar ("soneca") é por ocorrência, porque cada ocorrência tem a sua linha — exatamente o que a fase 0 já faz com `snoozed_until`.
- O job tem teto: 2 000 linhas pendentes por usuário; acima disso ele para de criar e registra `jobs.last_error` com a contagem (sem título nem dado do evento).

**Descartado.** (a) Expandir `rrule` no momento do disparo: `fireDue` passaria a ser um expansor e cada ocorrência precisaria de estado próprio ("já avisei esta?") em memória, que não sobrevive a reinício. (b) Um lembrete com `rrule` copiado do evento: ao disparar, o lembrete da fase 0 vira `fired` e nunca mais toca; e adiar uma ocorrência adiaria todas. (c) Notificação gerada direto pelo job, sem `reminders`: perde o histórico de lembrete, a soneca e a tela de lembretes que já existe.

**Consequência.** Um dia cheio (10 eventos, 3 lembretes cada) gera 30 linhas em 30 dias — pouco. A tela de lembretes da fase 0 continua valendo e passa a listar, se o dono quiser, os lembretes de item (filtro `source` na query, seção 5.5).

### 2.12 Expansão do `rrule` dos lembretes avulsos (pendência da fase 0)

**Decisão.** `RemindersService.fireDue` passa a tratar lembrete com `rrule`:

1. Ao disparar uma ocorrência, grava a notificação e `occurrence_at` da ocorrência disparada;
2. calcula a **próxima ocorrência** depois de `now` com a regra canônica, dentro do teto de iterações;
3. se existir, mantém `status = 'pending'` e move `due_at` para ela; se não existir (fim por `COUNT`/`UNTIL`), marca `fired`;
4. regra que não parseia (dado antigo gravado sem validação, da fase 0) **não derruba o laço**: `logger.warn` sem o texto da regra, marca `fired` e segue. Teste obrigatório.

**Descartado.** Tabela de ocorrências de lembrete: o lembrete avulso é um só, com uma data que anda; materializar seria a mesma explosão de 2.1 sem ganho.

**Consequência.** `reminders` ganha `occurrence_at` (nulo) e a regra canônica é gravada na criação/edição por um único validador (6.1), então o que está no banco já foi aceito por nós.

### 2.13 Nota ↔ item: coluna `page_id`, sem `links`

**Decisão.** `events.page_id`, `tasks.page_id` e `routines.page_id` (nulos) ligam o item à **nota dele** — no máximo uma por item, com índice. A nota mostra os itens por `GET /pages/:id/attached` (tarefas, eventos e lembretes presos a ela, até 50 de cada). Criar a partir da nota (`POST /tasks` com `pageId`, ou o botão "virar tarefa" de um item de checklist) já preenche a coluna; e a tarefa mostra "Abrir nota".

**Descartado.** (a) Usar `links` (`source_type='task'`, `relation='related'`): `links` expressa referência livre entre quaisquer entidades e é a representação de `[[ ]]`; aqui a relação é de **posse** (o item pertence à nota), é única, precisa de índice para o painel e tem de cair junto quando a nota é purgada. Manter as duas formas criaria duas verdades para a mesma pergunta — o erro que a fase 1 evitou em 2.4 e 2.11. (b) `links` **além** da coluna: idem, com o agravante de dessincronizar na purga.

**Consequência.** A purga da nota (fase 1, 2.9) ganha três linhas: apagar (`deleted_at`) tarefas, eventos e rotinas daquela página? **Não** — decisão: a purga **desliga** a ligação (`page_id = null`) e mantém o item, porque apagar uma nota não deve apagar compromisso de agenda nem tarefa. Exceção: tarefa criada a partir de checklist cujo texto só existe lá continua viva com o texto copiado no título, o que já é o comportamento esperado. Teste obrigatório.

### 2.14 Captura rápida, busca e notificação

**Decisão.**

- **Captura rápida** da Início ganha um seletor de destino (nota ou tarefa). O padrão continua sendo Caixa de Entrada das notas (fase 1); `POST /tasks` com `{ title }` é o caminho da tarefa, com `due_date = hoje` só se a pessoa escolher "hoje". Nada de linguagem natural ("amanhã 15h") nesta fase.
- **Busca global** passa a indexar `event`, `task` e `routine` (3.5) e a paleta de comandos ganha destino por tipo (5.7): evento abre `/calendario?evento=<id>&data=<AAAA-MM-DD>`, tarefa `/calendario/tarefas?tarefa=<id>`, rotina `/calendario/rotinas?rotina=<id>&dia=<AAAA-MM-DD>`.
- **Notificação** recebe `link` montado **pelo servidor** a partir de ids e datas (nunca de texto do usuário), no mesmo formato dos destinos acima. O sino da fase 0 já navega por `notification.link` — nenhuma mudança no front do sino.

**Descartado.** Interpretar linguagem natural no servidor (é agente de IA, fase 11) e abrir notificação em tela genérica (o dono pediu "abrindo o item certo").

### 2.15 Colunas do Google desde já, sem migração destrutiva depois

**Decisão.** A migração `0006` já cria, nulas e sem uso nesta fase: `calendars.google_calendar_id`, `calendars.origin` (`local`|`google`, padrão `local`), `events.origin`, `events.google_event_id`, `events.google_etag`, `events.google_recurring_event_id`, `events.external_updated_at`. Índice único parcial `(user_id, google_calendar_id, google_event_id) WHERE google_event_id IS NOT NULL`.

**Descartado.** Criar na fase 3: adicionar coluna é barato no SQLite, mas `events.origin` muda a semântica de "quem manda neste registro" e chegar depois obrigaria a reclassificar linhas existentes com regra adivinhada. Nascer com o campo nulo e `origin='local'` é a diferença entre "não sei" e "é meu".

**Consequência.** A fase 3 só acrescenta `calendar_accounts`, tokens e o adaptador; nenhuma tabela desta fase é reconstruída.

### 2.16 Integração com outras áreas (resumo e testes)

Decisão 10 do dono: as áreas conversam quando a relação faz sentido. Esta seção junta o que as decisões acima espalham e fixa o teste de cada ligação. Toda fase seguinte repete esta seção para as áreas que acrescentar.

| #   | Ligação                                                                                                                 | Onde está decidido | Teste obrigatório (nome pelo número)                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------- |
| I1  | Lembretes avulsos já criados (inclusive os de antes desta fase) aparecem no calendário                                  | 2.6, 2.7           | `packages/domain`: lembrete criado pela API da fase 0 sai no feed do dia dele           |
| I2  | Lembrete de bloco de nota aparece no calendário e abre a nota no bloco                                                  | 2.6                | `packages/domain` + e2e: item do feed com link `/anotacoes/<pageId>#b-<blockId>`        |
| I3  | Lembrete avulso com `rrule` aparece em cada ocorrência no calendário e dispara de novo                                  | 2.12               | `packages/domain`: semanal aparece 4 vezes no mês; disparo move `due_at` para a próxima |
| I4  | Lembrete de evento, tarefa e rotina avisa sem duplicar o item na grade                                                  | 2.6, 2.11          | S12                                                                                     |
| I5  | Evento, tarefa e rotina ligados a nota, nos dois sentidos                                                               | 2.13               | `packages/domain`: `GET /pages/:id/attached` lista; item devolve `pageId`; S11 na purga |
| I6  | Item de checklist da nota vira tarefa ligada à nota                                                                     | 2.13, 9.5 (E5)     | e2e: "virar tarefa" cria a tarefa com `pageId` e ela aparece em Hoje/Sem data           |
| I7  | Captura rápida da Início cria tarefa                                                                                    | 2.14               | e2e: destino "tarefa" cria a tarefa e ela aparece na lista                              |
| I8  | Busca global acha evento, tarefa e rotina e abre o item certo                                                           | 2.14, 3.5          | `packages/domain` (índice) + e2e (paleta abre o destino)                                |
| I9  | Notificação abre o item certo                                                                                           | 2.14               | S13                                                                                     |
| I10 | Início mostra a agenda e as tarefas e rotinas de hoje pelo mesmo feed                                                   | 2.7, 7.8           | e2e: evento, tarefa, rotina e lembrete de hoje aparecem na Início                       |
| I11 | Fases futuras (hábitos, finanças, aniversários, viagens, contatos, diário) entram no calendário só com um provedor novo | 2.7                | `packages/domain`: provedor de teste registrado aparece no feed sem mudar a rota        |

Esses testes fazem parte do critério de pronto da fase (seção 1).

## 3. Esquema

Tudo segue a convenção: `id` UUIDv7 em texto, `user_id`, `created_at`/`updated_at` em milissegundos UTC, `deleted_at` para exclusão lógica, nomes em inglês `snake_case`, índices parciais `WHERE deleted_at IS NULL`, consultas parametrizadas pelo Drizzle, leitura sempre por `scoped()`.

### 3.1 Tabelas novas

**`calendars`** — calendário local (e, na fase 3, espelho de um calendário do Google).

| Coluna               | Tipo              | Regra                                                     |
| -------------------- | ----------------- | --------------------------------------------------------- |
| padrão               |                   | `id`, `user_id`, `created_at`, `updated_at`, `deleted_at` |
| `name`               | texto, não nulo   | até 60                                                    |
| `palette`            | texto, não nulo   | uma das 8 paletas de 2.3 (`CHECK`)                        |
| `position`           | inteiro, não nulo | ordem na barra lateral, começa em 0                       |
| `is_visible`         | inteiro booleano  | padrão 1                                                  |
| `is_default`         | inteiro booleano  | padrão 0; no máximo um por usuário (garantido no serviço) |
| `origin`             | texto, não nulo   | `local`, `google` (`CHECK`), padrão `local`               |
| `google_calendar_id` | texto, nulo       | fase 3                                                    |

Índices: `calendars_pos_idx (user_id, position) WHERE deleted_at IS NULL`; `calendars_google_idx (user_id, google_calendar_id) WHERE google_calendar_id IS NOT NULL AND deleted_at IS NULL`.

**`events`** — a série (ou o evento único).

| Coluna                      | Tipo              | Regra                                                               |
| --------------------------- | ----------------- | ------------------------------------------------------------------- |
| padrão                      |                   | colunas padrão                                                      |
| `calendar_id`               | texto, não nulo   | FK `calendars(id)`                                                  |
| `title`                     | texto, não nulo   | até 300; vazio permitido ("Sem título")                             |
| `description`               | texto, nulo       | até 10 000                                                          |
| `location`                  | texto, nulo       | até 300                                                             |
| `link_url`                  | texto, nulo       | só `http`/`https`, até 2 048 (6.3)                                  |
| `all_day`                   | inteiro booleano  | padrão 0                                                            |
| `start_at`                  | inteiro, não nulo | UTC ms; derivado quando `all_day = 1` (2.2)                         |
| `end_at`                    | inteiro, não nulo | UTC ms; > `start_at`                                                |
| `start_date`                | texto, nulo       | `AAAA-MM-DD`, só em dia inteiro                                     |
| `end_date`                  | texto, nulo       | `AAAA-MM-DD` inclusivo, só em dia inteiro; ≥ `start_date`           |
| `time_zone`                 | texto, não nulo   | IANA da lista do Node (6.2)                                         |
| `travel_minutes`            | inteiro, nulo     | 0–1 440                                                             |
| `rrule`                     | texto, nulo       | regra canônica (6.1); nulo = evento único                           |
| `reminder_minutes`          | JSON, nulo        | lista de até 3 inteiros 0–10 080, ordenada e sem repetição          |
| `page_id`                   | texto, nulo       | FK `pages(id)`; nota do evento (2.13)                               |
| `status`                    | texto, não nulo   | `confirmed`, `tentative`, `cancelled` (`CHECK`), padrão `confirmed` |
| `revision`                  | inteiro, não nulo | começa em 1 (2.8)                                                   |
| `origin`                    | texto, não nulo   | `local`, `google` (`CHECK`), padrão `local`                         |
| `google_event_id`           | texto, nulo       | fase 3                                                              |
| `google_etag`               | texto, nulo       | fase 3                                                              |
| `google_recurring_event_id` | texto, nulo       | fase 3                                                              |
| `external_updated_at`       | inteiro, nulo     | fase 3                                                              |

Índices: `events_range_idx (user_id, start_at, id) WHERE deleted_at IS NULL` (faixa e ordenação); `events_calendar_idx (user_id, calendar_id, start_at) WHERE deleted_at IS NULL`; `events_series_idx (user_id, start_at) WHERE rrule IS NOT NULL AND deleted_at IS NULL` (achar séries que começaram antes da janela); `events_page_idx (user_id, page_id) WHERE page_id IS NOT NULL AND deleted_at IS NULL`; `events_google_uq (user_id, google_calendar_id, google_event_id) WHERE google_event_id IS NOT NULL AND deleted_at IS NULL`.

**`event_exceptions`** — ocorrência alterada ou cancelada (2.1).

| Coluna           | Tipo            | Regra                                                                  |
| ---------------- | --------------- | ---------------------------------------------------------------------- |
| padrão           |                 | colunas padrão                                                         |
| `event_id`       | texto, não nulo | FK `events(id)`                                                        |
| `recurrence_at`  | inteiro         | início **original** da ocorrência, UTC ms (ou meia-noite local do dia) |
| `kind`           | texto           | `override`, `cancelled` (`CHECK`)                                      |
| `start_at`       | inteiro, nulo   | só `override`; nulo herda                                              |
| `end_at`         | inteiro, nulo   | só `override`                                                          |
| `all_day`        | inteiro, nulo   | nulo herda                                                             |
| `start_date`     | texto, nulo     | idem                                                                   |
| `end_date`       | texto, nulo     | idem                                                                   |
| `title`          | texto, nulo     | idem (até 300)                                                         |
| `description`    | texto, nulo     | idem (até 10 000)                                                      |
| `location`       | texto, nulo     | idem                                                                   |
| `link_url`       | texto, nulo     | idem                                                                   |
| `time_zone`      | texto, nulo     | idem                                                                   |
| `travel_minutes` | inteiro, nulo   | idem                                                                   |
| `status`         | texto, nulo     | idem                                                                   |

Índices: `event_exceptions_uq (user_id, event_id, recurrence_at) WHERE deleted_at IS NULL`; `event_exceptions_event_idx (user_id, event_id) WHERE deleted_at IS NULL`.

Coerência garantida no serviço e testada: `kind='cancelled'` não tem nenhum campo de override; `kind='override'` tem pelo menos um campo, e herdar em branco é permitido.

**`tasks`**

| Coluna             | Tipo              | Regra                                                    |
| ------------------ | ----------------- | -------------------------------------------------------- |
| padrão             |                   | colunas padrão                                           |
| `title`            | texto, não nulo   | até 300                                                  |
| `notes`            | texto, nulo       | até 10 000                                               |
| `due_at`           | inteiro, nulo     | UTC ms, quando o prazo tem hora                          |
| `due_date`         | texto, nulo       | `AAAA-MM-DD`, quando o prazo é um dia                    |
| `priority`         | texto, não nulo   | `none`, `low`, `medium`, `high` (`CHECK`), padrão `none` |
| `status`           | texto, não nulo   | `open`, `done`, `cancelled` (`CHECK`), padrão `open`     |
| `completed_at`     | inteiro, nulo     | preenchido ao concluir                                   |
| `rrule`            | texto, nulo       | recorrência rolante (2.4)                                |
| `estimate_minutes` | inteiro, nulo     | 1–10 080                                                 |
| `parent_id`        | texto, nulo       | subtarefa (profundidade 2); FK `tasks(id)`               |
| `position`         | inteiro, não nulo | ordem dentro da lista, começa em 0                       |
| `page_id`          | texto, nulo       | FK `pages(id)` (2.13)                                    |
| `life_area_id`     | texto, nulo       | FK `life_areas(id)`; áreas já existem na fase 0          |
| `project_id`       | texto, nulo       | reservado para a fase 6 (sem FK nesta fase)              |
| `revision`         | inteiro, não nulo | começa em 1 (2.8)                                        |

Índices: `tasks_due_idx (user_id, due_at, id) WHERE status = 'open' AND deleted_at IS NULL`; `tasks_due_date_idx (user_id, due_date, id) WHERE status = 'open' AND deleted_at IS NULL`; `tasks_parent_idx (user_id, parent_id, position) WHERE deleted_at IS NULL`; `tasks_open_idx (user_id, position, id) WHERE status = 'open' AND deleted_at IS NULL`; `tasks_page_idx (user_id, page_id) WHERE page_id IS NOT NULL AND deleted_at IS NULL`; `tasks_project_idx (user_id, project_id) WHERE project_id IS NOT NULL AND deleted_at IS NULL`.

Invariante testada: no máximo um entre `due_at` e `due_date` preenchido; `due_date` só quando não há hora.

**`task_completions`** — histórico de conclusão (2.4).

| Coluna          | Tipo            | Regra                                             |
| --------------- | --------------- | ------------------------------------------------- |
| padrão          |                 | colunas padrão                                    |
| `task_id`       | texto, não nulo | FK `tasks(id)`                                    |
| `occurrence_at` | inteiro         | `due_at`/meia-noite local do `due_date` concluído |
| `completed_at`  | inteiro         | instante da conclusão                             |

Índice: `task_completions_uq (user_id, task_id, occurrence_at) WHERE deleted_at IS NULL`.

**`routines`**

| Coluna                    | Tipo              | Regra                                              |
| ------------------------- | ----------------- | -------------------------------------------------- |
| padrão                    |                   | colunas padrão                                     |
| `title`                   | texto, não nulo   | até 120                                            |
| `icon`                    | texto, nulo       | emoji ou nome curto, até 64                        |
| `start_time`              | texto, não nulo   | `HH:MM`                                            |
| `duration_minutes`        | inteiro, não nulo | 5–720, padrão 60                                   |
| `days_of_week`            | texto, não nulo   | dígitos 0–6 separados por vírgula, ex. `1,2,3,4,5` |
| `reminder_offset_minutes` | inteiro, nulo     | 0–1 440; nulo = sem lembrete                       |
| `is_active`               | inteiro booleano  | padrão 1                                           |
| `page_id`                 | texto, nulo       | FK `pages(id)`                                     |
| `position`                | inteiro, não nulo | ordem                                              |
| `revision`                | inteiro, não nulo | começa em 1                                        |

Índices: `routines_pos_idx (user_id, position) WHERE deleted_at IS NULL`; `routines_page_idx (user_id, page_id) WHERE page_id IS NOT NULL AND deleted_at IS NULL`.

**`routine_steps`**

| Coluna             | Tipo              | Regra             |
| ------------------ | ----------------- | ----------------- |
| padrão             |                   | colunas padrão    |
| `routine_id`       | texto, não nulo   | FK `routines(id)` |
| `title`            | texto, não nulo   | até 200           |
| `duration_minutes` | inteiro, nulo     | 1–720             |
| `position`         | inteiro, não nulo | ordem             |

Índice: `routine_steps_pos_idx (user_id, routine_id, position) WHERE deleted_at IS NULL`.

**`routine_checks`** — passo marcado num dia.

| Coluna       | Tipo            | Regra                           |
| ------------ | --------------- | ------------------------------- |
| padrão       |                 | colunas padrão                  |
| `routine_id` | texto, não nulo | FK `routines(id)`               |
| `step_id`    | texto, não nulo | FK `routine_steps(id)`          |
| `day`        | texto, não nulo | `AAAA-MM-DD` no fuso do usuário |
| `checked_at` | inteiro         | instante da marcação            |

Índice: `routine_checks_uq (user_id, step_id, day) WHERE deleted_at IS NULL`; `routine_checks_day_idx (user_id, day) WHERE deleted_at IS NULL`.

### 3.2 Colunas novas em tabelas existentes

| Tabela      | Mudança                                                                                                                                                                                         | Motivo                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `reminders` | `occurrence_at` (inteiro, nulo); índice único parcial `reminders_occurrence_uq (user_id, entity_type, entity_id, occurrence_at, due_at) WHERE occurrence_at IS NOT NULL AND deleted_at IS NULL` | lembrete por ocorrência (2.11) e disparo de avulso recorrente (2.12) |

`reminders.entity_type` passa a aceitar `event`, `task` e `routine` — nenhuma restrição de coluna precisa mudar: o registro de entidades é quem valida (3.4).

### 3.3 Migração

Uma migração incremental: `packages/db/drizzle/0006_agenda.sql` + `meta/0006_snapshot.json` + entrada no `_journal.json`, gerada por `npm run db:generate` e revisada à mão.

Regras:

- Só `CREATE TABLE`, `CREATE INDEX` e um `ALTER TABLE reminders ADD COLUMN occurrence_at` (adicionar coluna anulável não reconstrói tabela no SQLite).
- **Nenhum backfill.** As tabelas nascem vazias. Os lembretes antigos ficam com `occurrence_at` nulo, que é a forma correta de dizer "não é ocorrência de item".
- O servidor já faz backup `pre_migration` antes de aplicar (fase 0).
- Teste obrigatório em `packages/db/src/migrate.test.ts`: banco com 0000–0005 e dados de todas as áreas anteriores (páginas, conteúdo, versões, tags, links, arquivos, lembretes com `block_id`, atividades, jobs) recebe 0006 e nada some; todos os índices novos existem; `reminders` continua com as linhas e o novo `occurrence_at` nulo.

### 3.4 Registro de entidades

| Tipo            | Tabela           | `linkable` | `undoable` | `searchDoc`                                       |
| --------------- | ---------------- | ---------- | ---------- | ------------------------------------------------- |
| `calendar`      | `calendars`      | não        | sim        | —                                                 |
| `event`         | `events`         | sim        | sim        | título + local + descrição                        |
| `task`          | `tasks`          | sim        | sim        | título + notas                                    |
| `routine`       | `routines`       | sim        | sim        | título + texto dos passos (via `db`, como `page`) |
| `routine_step`  | `routine_steps`  | não        | sim        | —                                                 |
| `routine_check` | `routine_checks` | não        | sim        | —                                                 |

`event_exception` **não** é entidade de topo: ela só existe dentro da série, não recebe tag, vínculo, anexo nem busca, e é lida e escrita sempre pelo serviço de eventos. (Registrar daria a ela um `id` que ninguém referencia e a possibilidade de desfazer uma exceção isolada, deixando a série incoerente.)

Manipuladores de desfazer sem tabela: `event_series` e `event_delete` (2.9).

### 3.5 Busca

`event`, `task` e `routine` entram no índice FTS pelo registro, com o mesmo `searchDoc` truncado em `LIMITS.body` (20 000). `routine` precisa do banco para ler os passos, igual ao caso de `page` (fase 1, 4.1) — o parâmetro já existe.

Notas de subtarefa entram naturalmente (subtarefa é linha de `tasks`). Ficam fora: o texto de uma exceção de evento — só a série é indexada, e a exceção é detalhe de uma ocorrência —, o histórico de conclusão e o estado das marcações de rotina, que não são texto.

### 3.6 Preferências do calendário

`settings` ganha um bloco `calendar` (strict, com padrão em `DEFAULT_SETTINGS`):

| Campo               | Tipo                      | Regra                                        |
| ------------------- | ------------------------- | -------------------------------------------- |
| `weekStartsOn`      | inteiro 0–6               | padrão 0 (domingo, como o Google no Brasil)  |
| `hiddenSources`     | lista de `AgendaSourceId` | fontes desligadas na grade; padrão vazio     |
| `defaultCalendarId` | UUID ou nulo              | calendário do "novo evento"; nulo = primeiro |
| `timeZone`          | IANA ou nulo              | gravado em `users.timezone` (uma verdade)    |

`timeZone` no bloco de settings é **a** forma de editar `users.timezone`, que já existe e já é lida por `userTimeZone`; o serviço de settings escreve na coluna do usuário em vez de duplicar em `settings.value_json`. A fase 0 previa isso no QA-0-04.

## 4. Serviços de domínio

Todos os métodos recebem `ctx`, filtram por `user_id` e respondem com os erros tipados da fase 0 (`NotFoundError`, `ValidationError`, `ConflictError`, `ForbiddenError`).

### 4.1 Módulos puros (sem banco)

`packages/domain/src/recurrence.ts` — a regra de repetição, sem I/O:

```ts
interface Occurrence {
  readonly startAt: number; // UTC ms
  readonly endAt: number;
  readonly recurrenceAt: number; // chave da ocorrência (2.1)
  readonly allDay: boolean;
}
expandSeries(series: SeriesInput, range: Range, limits: RecurrenceLimits): Occurrence[];
nextAfter(series: SeriesInput, instant: number, limits: RecurrenceLimits): Occurrence | null;
splitRule(rule: string, cutoff: number, limits: RecurrenceLimits): { before: string; after: string };
parseAndCanonicalize(input: string, limits: RecurrenceLimits): string; // usado só na escrita
```

`expandSeries` aplica as exceções recebidas prontas (o serviço as carrega) e devolve no máximo `limits.occurrencesPerSeries`; estourar o teto **não** é erro: a resposta marca `truncated` (a janela é limitada, então o caso real é uma série diária com 400 ocorrências em 62 dias — impossível, e é justamente o que o teto protege).

`packages/domain/src/calendar-time.ts` — conversões date↔instante por fuso com `Intl`, e a lista de fusos aceitos (6.2), com cache do processo.

### 4.2 `CalendarsService` (`services/calendars.ts`)

```ts
interface CalendarsService {
  list(ctx): CalendarList; // lista curta, sem paginação (teto de 20)
  create(ctx, input: CalendarCreateInput): CalendarSummary;
  update(ctx, id, input: CalendarUpdateInput): CalendarSummary;
  delete(ctx, id): { events: number }; // recusa se o calendário tiver evento
  reorder(ctx, input: { ids: string[] }): CalendarList;
  ensureDefault(ctx): CalendarSummary; // cria "Pessoal" no primeiro uso
}
```

Regras: teto de 20 calendários; `delete` exige calendário vazio (`ConflictError` com a contagem), para não apagar 300 eventos por engano; trocar `is_default` desmarca o anterior na mesma transação; `reorder` recebe a lista completa e valida que é exatamente o conjunto atual (mesmo padrão de `life-areas/order`).

### 4.3 `EventsService` (`services/events.ts`)

```ts
interface EventsService {
  list(ctx, query: EventListQuery): EventList; // CRUD: por calendário e faixa, resumos com rrule
  get(ctx, id, options?: { from?: number; to?: number; occurrence?: number }): EventDetail; // série + exceções da janela
  create(ctx, input: EventCreateInput): EventDetail;
  update(ctx, id, input: EventUpdateInput): EventWriteResult; // baseRevision + scope + occurrence
  move(ctx, id, input: EventMoveInput): EventWriteResult; // arrastar/redimensionar
  delete(ctx, id, query: EventScopeQuery): EventWriteResult;
  duplicate(ctx, id, input: { occurrence: number }): EventDetail; // "duplicar este"
  setReminders(ctx, id, input: { minutes: number[] }): EventDetail;
  linkPage(ctx, id, input: { pageId: string | null }): EventDetail;
}
```

Detalhes que valem teste:

- `create` com `rrule`: canonicaliza e valida (6.1); `time_zone` da lista; dia inteiro exige `startDate`/`endDate` e recusa instantes; com horário exige instantes e recusa datas; `end > start`; duração ≤ 365 dias; `calendar` do usuário e vivo; `reminderMinutes` normalizado (ordenado, único, ≤ 3).
- `update`/`delete` com `scope=this` exige `occurrence` que **seja** uma ocorrência da regra (senão `ValidationError` — evita criar exceção órfã); `scope=following` exige `occurrence` e usa `splitRule` (2.10); `scope=all` ignora `occurrence`.
- Toda escrita confere `baseRevision` (2.8) e incrementa `revision`.
- `move` é `update` de `start_at`/`end_at` (ou das datas) com a duração preservada; o cliente manda `scope` sempre, e o arrasto na grade manda `this` (pergunta 8).
- `duplicate` cria um evento único (sem `rrule`, sem exceções) na mesma ocorrência.
- `delete` de série inteira usa o manipulador `event_delete` (2.9).

### 4.4 `TasksService` (`services/tasks.ts`)

```ts
interface TasksService {
  list(ctx, query: TaskListQuery): TaskList; // view + filtros + cursor
  get(ctx, id): TaskDetail; // com subtarefas e tags
  create(ctx, input: TaskCreateInput): TaskDetail;
  update(ctx, id, input: TaskUpdateInput): TaskDetail;
  complete(ctx, id, input: { baseRevision: number }): TaskCompleteResult;
  reopen(ctx, id, input: { baseRevision: number }): TaskDetail;
  remove(ctx, id): void;
  move(ctx, id, input: { beforeId: string | null; baseRevision: number }): TaskSummary;
  linkPage(ctx, id, input: { pageId: string | null }): TaskDetail;
  createFromChecklist(ctx, input: { pageId: string; blockId: string; text: string }): TaskDetail;
}
```

Regras:

- `view`: `today` (`due_date = hoje local` ou `due_at` dentro do dia local), `upcoming` (depois de hoje), `overdue` (antes de hoje **e** `open`), `no_date`, `all`. Toda view ordena por `(due em ordem crescente, prioridade desc, position, id)` e pagina por cursor `(chave, id)`.
- `complete`: 2.4; grava `task_completions`; se `rrule`, calcula a próxima ocorrência ≥ agora com `nextAfter` (mesmo módulo dos eventos) e mantém `open`; se a regra já acabou (`COUNT`/`UNTIL`), fecha como `done` e devolve `{ next: null }`.
- `create` com `parentId`: pai precisa ser tarefa viva **sem** pai (profundidade 2), teto de 50 subtarefas.
- `createFromChecklist`: simétrico da fase 1; o item de checklist continua na nota (não removemos conteúdo do documento) e a tarefa nasce com `page_id`, título = texto do item e `position` no fim. O front oferece "marcar como feito na nota" como ação separada e explícita.
- Teto: 50 000 tarefas vivas por usuário (`assertBelowLimit`).

### 4.5 `RoutinesService` (`services/routines.ts`)

```ts
interface RoutinesService {
  list(ctx): RoutineList; // com passos; lista curta (teto de 50)
  get(ctx, id): RoutineDetail;
  create(ctx, input: RoutineCreateInput): RoutineDetail;
  update(ctx, id, input: RoutineUpdateInput): RoutineDetail;
  delete(ctx, id): void;
  replaceSteps(ctx, id, input: { steps: RoutineStepInput[]; baseRevision: number }): RoutineDetail;
  check(ctx, id, input: { stepId: string; day: string; checked: boolean }): RoutineDayStatus;
  day(ctx, date: string): RoutineDayList; // rotinas ativas naquele dia + estado dos passos
}
```

Regras: `days_of_week` normalizado (dígitos únicos, ordenados, 0–6, não vazio); `replaceSteps` reordena e marca passos removidos como excluídos (histórico de `routine_checks` antigas continua consistente, porque a marcação aponta para o passo excluído e o `day()` só lista passos vivos); `check` recusa `day` fora do intervalo de ±1 ano de hoje; `day` devolve, por rotina, `{ total, checked, done }`.

### 4.6 `AgendaService` e os provedores (`services/agenda.ts`, `agenda/providers/*`)

```ts
interface AgendaService {
  feed(ctx, query: AgendaFeedQuery): AgendaFeed; // from, to, sources, limit, cursor
}
```

Regras: `to − from` ≤ 62 dias (`ValidationError` acima); `from`/`to` inteiros UTC; `sources` validados contra o registro (desconhecido é `400`); orçamento de 400 itens por provedor e 1 000 no total; provedor que lança erro **derruba a consulta** (erro de programação não vira grade vazia silenciosa) — e o log registra o `id` do provedor, sem dado do usuário.

### 4.7 Ajustes em serviços existentes

| Serviço            | Ajuste                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `reminders`        | `occurrenceAt` na criação interna; expansão de `rrule` no `fireDue` (2.12); `source` como filtro derivado de `entity_type` |
| `pages` (purga)    | ao purgar página, `page_id` de eventos, tarefas e rotinas daquela página vira nulo (2.13); nada é apagado junto            |
| `pages` (attached) | novo `GET /pages/:id/attached`, que consulta as três tabelas por `page_id` + lembretes com `entity_type='page'`            |
| `notifications`    | `link` por tipo de item, montado no servidor (2.14)                                                                        |
| `settings`         | bloco `calendar` e escrita de `users.timezone` (3.6)                                                                       |
| `search`           | nada além de registrar `event`, `task` e `routine`                                                                         |

### 4.8 Jobs novos (`services/index.ts`)

| Kind                      | Frequência | O que faz                                                                                                               |
| ------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| `agenda.reminder_horizon` | 1×/hora    | garante as linhas de `reminders` das ocorrências dos próximos 30 dias (2.11); idempotente, com teto por usuário         |
| `agenda.prune`            | 1×/dia     | apaga `task_completions` e `routine_checks` com mais de 2 anos; apaga `event_exceptions` de séries excluídas há 30 dias |

Nenhum é desfazível; falha grava `jobs.last_error` sem título, local nem descrição. `reminders.fire` continua sendo o **único** que cria notificação.

## 5. API

Prefixo `/api/v1`, corpos e respostas com schema Zod em `packages/contracts/src/agenda.ts`, `tasks.ts`, `routines.ts`, `calendar.ts` (e ajustes em `reminders.ts`, `settings.ts`, `notes.ts`, `search.ts`), OpenAPI gerado como hoje. Erros padrão de toda rota autenticada: `400 validation_error`, `401 unauthorized`, `423 locked`, `500 internal_error`; a tabela lista só os específicos. Listas paginam por cursor (`limit` padrão 50, teto 100) e listas curtas declaram o teto.

Ordem de registro: `/agenda/feed` e `/agenda/sources` antes de `/agenda/:id`; `/tasks/today` antes de `/tasks/:id`; `/routines/today` antes de `/routines/:id`; `/events/:id/duplicate` é `POST` com `:id` e não colide.

### 5.1 Agenda (feed)

| Método e rota         | Corpo / query                                                              | Resposta                                                 | Erros específicos      |
| --------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------- |
| `GET /agenda/feed`    | `from`, `to` (obrigatórios, UTC ms), `sources?` (lista), `limit`, `cursor` | `AgendaFeed` (itens + `truncated` + `nextCursor`)        | `400` janela > 62 dias |
| `GET /agenda/sources` | —                                                                          | `{ items: AgendaSource[] }` (id, rótulo, ícone, paletas) | —                      |

`AgendaOccurrence` (fechado, o mesmo para toda fonte):

```ts
{
  kind: 'event' | 'task' | 'routine' | 'reminder';
  id: string;              // id da entidade
  occurrenceAt: number;    // chave estável da ocorrência
  title: string;
  start: number; end: number; allDay: boolean;
  timeZone: string;
  palette: CalendarPalette; icon: AgendaIconName;
  sourceId: string | null;      // calendário, quando kind = 'event'
  navigable: boolean;           // false quando a origem não tem tela de detalhe
  meta: {
    status?: 'open' | 'done';  priority?: TaskPriority;
    pageId?: string | null; blockId?: string | null;
    eventId?: string; taskId?: string; routineId?: string;
    calendarId?: string;
    travelMinutes?: number;
    checkedSteps?: number; totalSteps?: number;
    link?: string | null;      // só http/https, já validado
  };
}
```

### 5.2 Calendários e eventos

| Método e rota                | Corpo / query                                                           | Resposta                                             | Erros específicos                      |
| ---------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------- |
| `GET /calendars`             | —                                                                       | `CalendarList` (≤ 20)                                | —                                      |
| `POST /calendars`            | `CalendarCreateInput` (`name`, `palette`, `isDefault?`)                 | `CalendarSummary` (201)                              | `409` teto                             |
| `PATCH /calendars/:id`       | `CalendarUpdateInput` (`name?`, `palette?`, `isVisible?`, `isDefault?`) | `CalendarSummary`                                    | `404`                                  |
| `DELETE /calendars/:id`      | —                                                                       | `{ ok: true, events: number }`                       | `404`; `409` tem evento                |
| `PUT /calendars/order`       | `{ ids: string[] }`                                                     | `CalendarList`                                       | `400` conjunto diferente               |
| `GET /events`                | `from`, `to`, `calendarId?`, `cursor`, `limit`                          | `EventList` (resumos, com `rrule`)                   | `404` calendário                       |
| `POST /events`               | `EventCreateInput`                                                      | `EventDetail` (201)                                  | `404`; `400` regra/fuso/datas          |
| `GET /events/:id`            | `occurrence?`, `from?`, `to?`                                           | `EventDetail` (série, exceções, `revision`)          | `404`; `400` janela                    |
| `PATCH /events/:id`          | `EventUpdateInput` (`baseRevision`, `scope?`, `occurrence?`, campos)    | `EventWriteResult` (`eventId`, `revision`, `split?`) | `404`; `409` revisão; `400` ocorrência |
| `POST /events/:id/move`      | `{ baseRevision, scope?, occurrence?, start, end }` (ou datas)          | `EventWriteResult`                                   | idem                                   |
| `POST /events/:id/duplicate` | `{ occurrence }`                                                        | `EventDetail` (201)                                  | `404`; `400` ocorrência                |
| `DELETE /events/:id`         | `scope`, `occurrence?`                                                  | `EventWriteResult`                                   | `404`; `400` ocorrência                |
| `PUT /events/:id/reminders`  | `{ minutes: number[] }`                                                 | `EventDetail`                                        | `400` lista                            |
| `PUT /events/:id/page`       | `{ pageId: uuid \| null }`                                              | `EventDetail`                                        | `404` página                           |

`EventWriteResult` inclui `split: { oldEventId, newEventId } | null`, para o front recarregar as duas séries depois de "este e os próximos".

### 5.3 Tarefas

| Método e rota                | Corpo / query                                                                                                           | Resposta                                                       | Erros específicos                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------- |
| `GET /tasks`                 | `view` (`today`\|`upcoming`\|`overdue`\|`no_date`\|`all`), `date?`, `tagId?`, `pageId?`, `parentId?`, `cursor`, `limit` | `TaskList`                                                     | `400` view                       |
| `GET /tasks/today`           | `date?`                                                                                                                 | `{ today: TaskSummary[]; overdue: TaskSummary[] }` (≤ 50 cada) | —                                |
| `POST /tasks`                | `TaskCreateInput`                                                                                                       | `TaskDetail` (201)                                             | `404` página/área; `409` teto    |
| `GET /tasks/:id`             | —                                                                                                                       | `TaskDetail`                                                   | `404`                            |
| `PATCH /tasks/:id`           | `TaskUpdateInput` (`baseRevision` + campos)                                                                             | `TaskDetail`                                                   | `404`; `409`                     |
| `POST /tasks/:id/complete`   | `{ baseRevision }`                                                                                                      | `TaskCompleteResult` (`task`, `next`)                          | `404`; `409`; `400` já concluída |
| `POST /tasks/:id/reopen`     | `{ baseRevision }`                                                                                                      | `TaskDetail`                                                   | `404`; `409`                     |
| `POST /tasks/:id/move`       | `{ beforeId: uuid \| null, baseRevision }`                                                                              | `TaskSummary`                                                  | `404`; `409`                     |
| `PUT /tasks/:id/page`        | `{ pageId: uuid \| null }`                                                                                              | `TaskDetail`                                                   | `404`                            |
| `POST /tasks/from-checklist` | `{ pageId, blockId, text }`                                                                                             | `TaskDetail` (201)                                             | `404` página/bloco; `400` texto  |
| `DELETE /tasks/:id`          | —                                                                                                                       | `{ ok: true }`                                                 | `404`                            |

### 5.4 Rotinas

| Método e rota              | Corpo / query                                                 | Resposta                         | Erros específicos   |
| -------------------------- | ------------------------------------------------------------- | -------------------------------- | ------------------- |
| `GET /routines`            | —                                                             | `RoutineList` (≤ 50, com passos) | —                   |
| `POST /routines`           | `RoutineCreateInput`                                          | `RoutineDetail` (201)            | `409` teto          |
| `GET /routines/today`      | `date?`                                                       | `RoutineDayList`                 | `400` data          |
| `GET /routines/:id`        | —                                                             | `RoutineDetail`                  | `404`               |
| `PATCH /routines/:id`      | `RoutineUpdateInput` (`baseRevision` + campos)                | `RoutineDetail`                  | `404`; `409`        |
| `PUT /routines/:id/steps`  | `{ baseRevision, steps: [{ id?, title, durationMinutes? }] }` | `RoutineDetail`                  | `404`; `409`; `400` |
| `POST /routines/:id/check` | `{ stepId, day, checked }`                                    | `RoutineDayStatus`               | `404`; `400` dia    |
| `DELETE /routines/:id`     | —                                                             | `{ ok: true }`                   | `404`               |

### 5.5 Rotas existentes que mudam de contrato

| Rota                      | Mudança                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET /reminders`          | aceita `source` (`standalone`, `page`, `event`, `task`, `routine`) como conveniência de filtro         |
| `POST /reminders`         | recusa `rrule` com mais de 500 caracteres ou fora da lista de partes (6.1) — hoje só confere o tamanho |
| `GET /notifications`      | `link` passa a vir preenchido também para evento, tarefa e rotina                                      |
| `GET /search`             | `entityTypes=event,task,routine` passa a devolver resultado                                            |
| `GET /settings`           | ganha o bloco `calendar` (3.6)                                                                         |
| `PATCH /settings`         | aceita `calendar` e grava `timeZone` em `users.timezone`                                               |
| `GET /pages/:id/attached` | rota nova no bloco de páginas, listando tarefas, eventos e lembretes da nota                           |
| `DELETE /pages/:id/purge` | antes de apagar, desliga `page_id` de tarefas, eventos e rotinas (2.13)                                |

### 5.6 Schemas a criar em `packages/contracts`

`calendar.ts`: `CALENDAR_PALETTES`, `calendarPaletteSchema`, `calendarSchema`, `calendarListSchema`, `calendarCreateInputSchema`, `calendarUpdateInputSchema`, `calendarOrderInputSchema`.

`agenda.ts`: `AGENDA_SOURCE_IDS`, `agendaSourceIdSchema`, `AGENDA_ICONS`, `agendaOccurrenceSchema`, `agendaFeedSchema`, `agendaFeedQuerySchema`, `agendaRangeBounds` (função pura de validação da janela), `AGENDA_LIMITS`.

`events.ts`: `rruleInputSchema` (a lista fechada de 6.1), `eventSummarySchema`, `eventDetailSchema`, `eventListSchema`, `eventExceptionSchema`, `eventCreateInputSchema`, `eventUpdateInputSchema`, `eventMoveInputSchema`, `eventScopeQuerySchema`, `eventWriteResultSchema`, `eventRemindersInputSchema`, `eventLinkPageInputSchema`, `safeEventLink`.

`tasks.ts`: `TASK_PRIORITIES`, `TASK_STATUSES`, `TASK_VIEWS`, `taskSummarySchema`, `taskDetailSchema`, `taskListSchema`, `taskCreateInputSchema`, `taskUpdateInputSchema`, `taskCompleteInputSchema`, `taskCompleteResultSchema`, `taskMoveInputSchema`, `taskListQuerySchema`, `taskTodaySchema`, `taskFromChecklistInputSchema`.

`routines.ts`: `routineSummarySchema`, `routineDetailSchema`, `routineListSchema`, `routineStepSchema`, `routineDayListSchema`, `routineDayStatusSchema`, `routineCreateInputSchema`, `routineUpdateInputSchema`, `routineStepsInputSchema`, `routineCheckInputSchema`.

`common.ts`: `LIMITS` ganha `calendarName`, `eventTitle`, `eventDescription`, `eventLocation`, `eventLink`, `taskTitle`, `taskNotes`, `routineTitle`, `routineStepTitle`, `calendarPalettes`, `agendaSources`, `agendaIcons`.

### 5.7 Cliente do front (`apps/web/src/api`)

| Arquivo           | Conteúdo                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| `calendar.ts`     | uma função por rota de calendário e evento; `EventConflictError` para o `409` com `details`      |
| `tasks.ts`        | uma função por rota de tarefa                                                                    |
| `routines.ts`     | uma função por rota de rotina                                                                    |
| `agenda.ts`       | `getAgendaFeed`, `getAgendaSources`                                                              |
| `agenda-hooks.ts` | chaves `['agenda', from, to, sources]`, `['events', id]`, `['tasks', view, ...]`, `['routines']` |

Regra de cache: mover um evento invalida só a janela visível (`['agenda', from, to]`) e `['event', id]`; concluir tarefa invalida as views de tarefa **e** a agenda do dia (porque a tarefa está nas duas). Não existe invalidação global.

`shell/command-menu.tsx` ganha os três destinos de `hitDestination` (2.14).

## 6. Segurança

O modelo de ameaça não muda; o que muda é a superfície: agora o app aceita **regras de repetição**, **fusos** e **links** vindos do usuário, e um deles pode fazer o servidor trabalhar sem fim.

### 6.1 RRULE: lista fechada de partes, tetos e forma canônica

**Validação na escrita** (uma função só, em `recurrence.ts`, usada por evento, tarefa e lembrete):

- Tamanho ≤ `LIMITS.rrule` (500), só ASCII imprimível (`/^[\x20-\x7e]+$/`, que o schema de lembrete já exige).
- Caracteres permitidos: `A-Z`, `0-9`, `=`, `;`, `,`, `:` e `-`. Qualquer outro → `400` **antes** de qualquer parser.
- Partes permitidas: `FREQ`, `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`, `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`, `WKST`. Qualquer outra (`BYSECOND`, `BYMINUTE`, `BYHOUR`, `BYWEEKNO`, `BYYEARDAY`, `RDATE`, `EXDATE` dentro do texto) → `400`.
- `FREQ` ∈ `DAILY`, `WEEKLY`, `MONTHLY`, `YEARLY`. `SECONDLY`, `MINUTELY` e `HOURLY` são recusados: um evento por hora por ano são 8 760 ocorrências, e nada nesta fase precisa disso.
- `INTERVAL` 1–366; `COUNT` 1–500; **`COUNT` e `UNTIL` juntos são recusados** (regra ambígua que cada biblioteca resolve diferente e que o Google também trata como inválida); `UNTIL` entre hoje − 5 anos e hoje + 50 anos.
- `BYDAY` até 7 valores, `BYMONTHDAY` até 31 inteiros −31..31 sem zero, `BYMONTH` até 12 inteiros 1–12, `BYSETPOS` até 5 inteiros −366..366 sem zero, `WKST` um dia.
- **Parse uma vez, na escrita**: o texto é interpretado no servidor e o que vai para a coluna é `rrule.toString()` **canônico**. Assim o caminho de leitura nunca interpreta texto do usuário, e a comparação de regras (fase 3, "este evento mudou?") fica trivial.

**ReDoS.** O risco não é uma regex catastrófica (o parser da biblioteca trabalha sobre ≤ 500 caracteres de um alfabeto minúsculo), é **expansão explosiva**. Defesa em profundidade:

1. a lista fechada acima reduz o alfabeto e a gramática;
2. o parser roda uma vez, na escrita, com o texto já filtrado;
3. a expansão só existe sobre **regra canônica nossa**;
4. teto de iterações (`1 000` por série por consulta) no adaptador de expansão, que devolve o que achou e marca `truncated` — nunca `while(true)`;
5. teto de 400 ocorrências por série e 62 dias de janela (4.6).

**Teste obrigatório (S1).** Regras que historicamente travam expansor: `FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30` (nunca casa), `FREQ=DAILY;COUNT=500;INTERVAL=1` sobre janela de 62 dias, `FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;INTERVAL=1`, `FREQ=MONTHLY;BYMONTHDAY=31`, `FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29`, `FREQ=MINUTELY`, `FREQ=DAILY;COUNT=100000`, `FREQ=DAILY;UNTIL=19000101T000000Z`, e uma string de 400 caracteres de `;` repetidos. As oito primeiras: as inválidas respondem `400` em menos de 50 ms; as válidas expandem em menos de 50 ms para a janela de 62 dias.

### 6.2 Fuso: só lista IANA, resolvida no processo

- `time_zone` validado contra `Intl.supportedValuesOf('timeZone')` (Node 24+), com o `Set` montado **uma vez** no processo; nome fora da lista → `400` com mensagem genérica ("Fuso inválido.") que não ecoa o valor.
- Formato antes da lista: `/^[A-Za-z][A-Za-z0-9_+\-/]{1,63}$/`, sem espaço, sem `..`, sem `%`, sem caractere de controle. `UTC` é aceito explicitamente.
- Nunca `new Date(string)` com texto do usuário: instantes chegam como inteiro (schema `timestampSchema`) ou como `AAAA-MM-DD` válido (`daySchema` já recusa dia inexistente).
- A conversão falha de forma segura: se `Intl` recusar o fuso na leitura (banco restaurado de outra máquina com base tz diferente), cai para o fuso do usuário e registra `warn` **sem** o nome do evento.

> **Atualização (18/11/2026):** a lista de `Intl.supportedValuesOf('timeZone')` saiu da validação (`2035268`). Vale o formato e a **resolução** pelo `Intl.DateTimeFormat` do processo — o mesmo motor que formata as datas, como `isSupportedTimeZone` no domínio —, e não a lista de canônicos do ICU do Node: nomes IANA válidos e atuais (`Asia/Kolkata`, `Europe/Kyiv`, `America/Argentina/Buenos_Aires`, `Etc/UTC`) passam a ser aceitos, e `UTC` deixa de ter caso especial. `400` fica para o que o `Intl` não resolve. Texto original mantido como histórico.

### 6.3 Link do evento: só `http` e `https`

`safeEventLink` (contrato novo, em `events.ts`): aceita `http:` e `https:`; recusa `mailto:` (não é link de reunião), `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, protocolo relativo (`//`), usuário/senha na URL (`https://user:senha@…`), espaço, caractere de controle e esquema sem `//`. Tamanho ≤ 2 048. O front renderiza com `<a rel="noreferrer noopener" target="_blank">` e **nunca** transforma o link em `iframe` nem em imagem.

### 6.4 Limites

| Limite                            | Valor                         | Onde é aplicado     |
| --------------------------------- | ----------------------------- | ------------------- |
| Janela do feed                    | 62 dias                       | contrato + serviço  |
| Itens por consulta do feed        | 1 000 (400 por provedor)      | serviço             |
| Ocorrências por série             | 400                           | expansão            |
| Iterações de expansão             | 1 000                         | expansão            |
| Regra de repetição                | 500 caracteres, `COUNT` ≤ 500 | contrato            |
| Exceções por série                | 500                           | serviço             |
| Calendários                       | 20                            | serviço             |
| Título / descrição / local        | 300 / 10 000 / 300            | contrato            |
| Link do evento                    | 2 048                         | contrato            |
| Lembretes por evento              | 3 offsets (0–10 080 min)      | contrato            |
| Deslocamento                      | 1 440 min                     | contrato            |
| Duração de evento                 | 365 dias                      | serviço             |
| Tarefas por usuário               | 50 000                        | `assertBelowLimit`  |
| Subtarefas por tarefa             | 50, profundidade 2            | serviço             |
| Estimativa                        | 1–10 080 min                  | contrato            |
| Rotinas / passos por rotina       | 50 / 30                       | serviço             |
| Lembretes gerados pendentes       | 2 000 por usuário             | job do horizonte    |
| Histórico (`checks`, completions) | 2 anos                        | job de poda         |
| Corpo JSON                        | 1 MiB                         | middleware (fase 0) |

### 6.5 CSP e o `<style>` do FullCalendar

A CSP do documento é `style-src 'self'; style-src-attr 'unsafe-inline'` (fase 0), e a fase 1 se orgulhou de não injetar `<style>` (TipTap com `injectCSS: false`). O FullCalendar 6.1.22 **não publica nenhum arquivo CSS**: os pacotes não têm campo `style` nem entrada `.css` em `exports` — ou seja, o estilo (se existir) só pode chegar por JS, e o comportamento conhecido das versões 5 e 6 é injetar um elemento `<style>` na montagem. **A confirmar no spike P1.** Se confirmado, com a CSP atual o calendário renderiza **sem estilo**.

Três saídas, em ordem de preferência:

1. **Hash na CSP** (`style-src 'self' 'sha256-…'`), gerando os hashes de build a partir dos textos injetados (`scripts/calendar-csp-hashes.mjs`) e afirmando-os em `security.test.ts`. Mantém a política fechada. Custo: frágil a mudança de versão — mitigado por versão fixa (`.npmrc` com `save-exact`), teste que falha quando o hash não bate e a nota de que subir a versão do FullCalendar exige recalcular.
2. **`'unsafe-inline'` apenas em `style-src`** (mantendo `style-src-attr 'unsafe-inline'`): o mesmo recuo previsto na fase 1 (6.5) e nunca necessário lá. Risco aceitável porque `script-src 'self'`, `connect-src 'self'` e `img-src` continuam fechados; CSS injetado não exfiltra (`url()` externo é bloqueado) nem executa script. Só vale com o aceite explícito do dono (pergunta 2).
3. **Visões escritas no app**, sem FullCalendar: grade de mês, grade de tempo da semana/dia e lista de agenda em CSS grid, com os tokens do Ateliê. Custo: ~3 telas a mais e a acessibilidade por nossa conta (que já seria); benefício: CSP intacta, cores do design system sem gambiarra e nenhum pacote de calendário. É a saída se 1 e 2 falharem.

Spike **P1** (1 dia, antes da pista D) mede: quantos `<style>` o FullCalendar injeta por pacote, se o texto é idêntico entre duas montagens, se as cores da paleta entram por variável CSS ou por estilo inline (se entrar por `style=""`, `style-src-attr 'unsafe-inline'` já resolve), e se o teclado alcança eventos e células. O resultado entra em `docs/seguranca/fase-2.md` com o texto final da CSP.

### 6.6 Isolamento por usuário

- Toda consulta de agenda parte de `scoped()` na tabela de origem; provedor não tem acesso a SQL próprio além das tabelas da sua fonte.
- `calendarId`, `pageId`, `beforeId`, `stepId` e `parentId` vindos do cliente são conferidos como **do usuário e vivos** (`NotFoundError`), nunca por igualdade de id solta.
- Expandir série não pode revelar evento de outro usuário: as exceções são carregadas com `and(user_id, event_id)`.
- `GET /pages/:id/attached` filtra as três tabelas por `user_id` além de `page_id` (mesmo cuidado do SEG-1-08).

### 6.7 Testes de segurança obrigatórios

Devem existir como teste automatizado, com nome pelo achado, e nenhum pode ser `it.fails`:

| #   | Teste                                                                                                                 | Onde                 |
| --- | --------------------------------------------------------------------------------------------------------------------- | -------------------- |
| S1  | RRULE inválida (`FREQ=MINUTELY`, `COUNT=100000`, `COUNT`+`UNTIL`, parte desconhecida, 400 `;`) → `400` em < 50 ms     | `packages/contracts` |
| S2  | RRULE válida mas que nunca casa (`BYMONTH=2;BYMONTHDAY=30`) expande em < 50 ms e devolve vazio, sem laço              | `packages/domain`    |
| S3  | Janela de 63 dias, 1 001 itens e 401 ocorrências de uma série são recusados ou truncados com `truncated`              | `apps/server`        |
| S4  | Fuso `America/Sao_Paulo` aceito; `../../etc/passwd`, `Foo/Bar`, vazio, 300 caracteres e `+05:00` recusados            | `packages/contracts` |
| S5  | Link `javascript:`, `data:text/html`, `mailto:`, `//evil`, `https://u:p@h/`, CRLF e 2 049 caracteres recusados        | `packages/contracts` |
| S6  | `eventos`/`tarefas`/`rotinas` de outro usuário: GET, PATCH, DELETE, `calendarId` alheio, `pageId` alheio → `404`      | `packages/domain`    |
| S7  | Conflito de revisão: duas escritas com a mesma `baseRevision` → a segunda recebe `409` e nada é sobrescrito           | `packages/domain`    |
| S8  | "Este e os próximos" divide a série, move as exceções e o desfazer devolve o `UNTIL` original e apaga a série nova    | `packages/domain`    |
| S9  | "Só este" com `occurrence` que não pertence à regra → `400`, e nenhuma exceção órfã é criada                          | `apps/server`        |
| S10 | Regra de lembrete antiga e inválida no banco não derruba `reminders.fire`; o laço segue e o lembrete vira `fired`     | `packages/domain`    |
| S11 | Purga de nota desliga `page_id` de tarefa, evento e rotina e **não** apaga os itens                                   | `packages/domain`    |
| S12 | Feed: lembrete de item não vira item; lembrete avulso e de bloco viram; `sources` desconhecido → `400`                | `packages/domain`    |
| S13 | Notificação de evento, tarefa e rotina tem `link` montado pelo servidor e navegável (sem texto do usuário no caminho) | `packages/domain`    |
| S14 | CSP final da resposta do documento, com (ou sem) os hashes do FullCalendar, afirmada por teste                        | `apps/server`        |
| S15 | Tarefa concluída com `rrule` avança a data e não duplica; com `COUNT` esgotado fecha como `done`                      | `packages/domain`    |

## 7. Front

### 7.1 Rotas

| Rota                  | Tela                                                                        |
| --------------------- | --------------------------------------------------------------------------- |
| `/calendario`         | Calendário: mês, semana, dia e agenda (visão em `?view=`, data em `?data=`) |
| `/calendario/tarefas` | Tarefas: Hoje, Próximos, Atrasadas, Sem data, filtros por tag/nota          |
| `/calendario/rotinas` | Rotinas: lista, editor de passos, marcação de hoje                          |

Um bloco lazy próprio para `/calendario/*` (`React.lazy` + `Suspense`, como as outras áreas). `areaForPath` já devolve `calendar` para `/calendario/*` — **`areas.ts` não muda**.

**Por que tarefas e rotinas dentro de Calendário.** O app tem nove áreas fixas em `AREA_IDS` (`packages/ui`), cada uma com paleta própria; uma décima área custaria tokens novos, entrada na barra lateral e uma cor que o `/styleguide` não validou — e "Tarefas" não é área, é o mesmo dia. Na fase 6, quando Projetos existir, as tarefas ganham o workspace de projeto e `/calendario/tarefas` passa a redirecionar (pergunta 1).

### 7.2 Componentes e onde reutilizar `packages/ui`

| Novo                                                   | Reaproveita                                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `pages/calendar/calendar-shell.tsx` (barra + conteúdo) | `AreaAtmosphere area="calendar"`, `AreaSeal`, `ScrollArea`, `Separator`                    |
| `pages/calendar/calendar-toolbar.tsx`                  | `Button`, `IconButton`, `Tabs` (mês/semana/dia/agenda), `DropdownMenu`                     |
| `pages/calendar/calendar-sidebar.tsx`                  | `Checkbox` (calendários e fontes), `Badge`, `DropdownMenu` (cor/editar)                    |
| `pages/calendar/views/month-view.tsx`                  | (grade própria ou adaptador, 7.3)                                                          |
| `pages/calendar/views/week-view.tsx`                   | idem                                                                                       |
| `pages/calendar/views/day-view.tsx`                    | idem                                                                                       |
| `pages/calendar/views/agenda-view.tsx`                 | `Card`, `EmptyState`, `Badge`                                                              |
| `pages/calendar/agenda-item.tsx` (chip unificado)      | `Badge`, `Tooltip`, `DropdownMenu` (menu do item)                                          |
| `pages/calendar/event-dialog.tsx`                      | `Dialog`/`DrawerContent`, `Field`, `Input`, `Textarea`, `Checkbox`, `AlertDialog` (apagar) |
| `pages/calendar/scope-dialog.tsx`                      | `AlertDialog` (só este / este e os próximos / todos)                                       |
| `pages/calendar/recurrence-editor.tsx`                 | `Select`, `Checkbox`, `RadioGroup`, `Input type="date"`                                    |
| `pages/calendar/timezone-select.tsx`                   | `Select` (lista IANA curta + "usar o fuso do sistema")                                     |
| `pages/calendar/conflict-bar.tsx`                      | (padrão da fase 1, sem componente novo)                                                    |
| `pages/tasks/tasks-page.tsx`                           | `PageHeader`, `Tabs`, `Card`, `EmptyState`                                                 |
| `pages/tasks/task-list.tsx` / `task-item.tsx`          | `Checkbox`, `Badge` (prioridade), `Kbd`, `DropdownMenu`                                    |
| `pages/tasks/task-dialog.tsx`                          | `Dialog`, `Field`, `Input`, `Select`, `Textarea`                                           |
| `pages/tasks/quick-add.tsx`                            | `Input`, `Button`, `Kbd`                                                                   |
| `pages/routines/routine-card.tsx`                      | `Card`, `Checkbox`, `Progress` (passos do dia)                                             |
| `pages/routines/routine-editor.tsx`                    | `Dialog`, `Input`, `Checkbox` (dias), `Button`                                             |
| `pages/home/today-agenda.tsx`                          | `Card`, `CardHeader`, `Badge`, `EmptyState`                                                |
| `pages/home/today-tasks.tsx`                           | idem                                                                                       |

Nenhum componente novo em `packages/ui` (2.3).

### 7.3 FullCalendar: licença, injeção de estilo e o adaptador

**Licença (conferida em 15/11/2026).** Todos os pacotes usados são **MIT**: `@fullcalendar/core`, `@fullcalendar/react`, `@fullcalendar/daygrid`, `@fullcalendar/timegrid`, `@fullcalendar/list`, `@fullcalendar/interaction` e, se fizer falta, `@fullcalendar/multimonth`. **Nenhum plugin premium** (`@fullcalendar-premium/*`, `resource-timeline`, `vertical-resource`) entra: licença comercial, incompatível com o projeto. O `@fullcalendar/rrule` **não** entra: a recorrência é expandida no servidor, e um plugin cliente só criaria segunda verdade.

**Versão.** Fixar **6.1.22 em todos** os pacotes. O 7.x está em transição: `@fullcalendar/core@7.1.5` é só um pacote de tipos que depende de `@full-ui/headless-calendar@7.1.5`, e as visões (`daygrid`, `timegrid`, `list`) ainda não têm publicação 7.x — misturar 6 e 7 quebra em tempo de execução. A versão 6.1.22 é a `legacy` do `core`/`react` e a `latest` das visões.

**Adaptador** (`pages/calendar/fullcalendar-adapter.tsx`), se P1 aprovar: recebe `AgendaOccurrence[]`, mapeia para `EventInput` (`id` = `kind:id:occurrenceAt`, `start`/`end`, `allDay`, `backgroundColor: 'transparent'`, classe por fonte), ouve `datesSet` para pedir o feed da janela, `eventDrop`/`eventResize` para `POST /events/:id/move`, `dateClick`/`select` para o novo evento, `eventClick` para abrir o diálogo. **Nenhuma chamada de API dentro do FullCalendar**: o adaptador só traduz.

Regra de ouro: as quatro visões e a grade acessível leem **o mesmo** `AgendaOccurrence`, então trocar o FullCalendar pelas visões próprias (opção 3 de 6.5) não toca em API, domínio nem telas de tarefa/rotina.

### 7.4 Cor de assinatura e identidade das fontes

A área de Calendário é **azul**: os tokens `--area-calendar-soft/mid/deep/wash` já existem em claro e escuro, e `AreaSeal`/`AreaAtmosphere` já os aplicam com `area="calendar"`.

Identidade das fontes no feed (cor nunca é o único indicador: sempre cor **e** ícone, e o ícone também no rótulo lido pelo leitor de tela):

| Fonte             | Paleta               | Ícone                              |
| ----------------- | -------------------- | ---------------------------------- |
| evento            | paleta do calendário | `CalendarDays`                     |
| tarefa            | `goals`              | quadrado de marcar (`SquareCheck`) |
| rotina            | `finance`            | lista de passos (`ListChecks`)     |
| lembrete          | `notes`              | `AlarmClock`                       |
| lembrete de bloco | `notes`              | `AlarmClock` + marca de nota       |

Os nomes de ícone do `lucide-react@1.72.0` devem ser conferidos na instalação (`CalendarDays` e `AlarmClock` já estão em uso no app); se um não existir, troca-se pelo equivalente, sem mudar o contrato.

### 7.5 Estados vazio, carregando e erro

- **Calendário sem evento:** a grade aparece com a dica "Clique num dia para criar" e o botão "Novo evento"; nada de tela em branco.
- **Feed demorando:** esqueleto na grade (não spinner de página inteira), e a grade anterior continua visível durante a troca de período.
- **Erro de feed:** `ErrorState` com "tentar de novo" **dentro** da grade, mantendo a barra de ferramentas utilizável.
- **Semana/mês truncados:** aviso discreto "há mais itens neste período do que cabem aqui" com atalho para a visão de agenda (é o `truncated` do servidor).
- **Tarefas:** cada lista com `EmptyState` curto e próprio ("Nada para hoje", "Nenhuma atrasada").
- **Rotinas:** "Nenhuma rotina ainda" com o botão de criar e o exemplo da rotina da manhã.
- **Conflito:** barra fixa no diálogo (2.8), nunca `ErrorState`.
- **Fuso:** se o fuso do evento for diferente do do usuário, o item mostra a marca de fuso no diálogo e no tooltip.

### 7.6 Teclado e leitor de tela no calendário

Grade é o pior lugar da web para acessibilidade, então o desenho assume isso:

- **A visão de agenda é a visão acessível oficial.** `Tab` percorre os itens em ordem cronológica; cada item é um `button` com nome "10:00–11:00, Dentista, evento do calendário Pessoal"; `Enter` abre, `Espaço` marca (tarefa/passo), `Delete` pede confirmação.
- **Grades (mês/semana/dia):** `role="grid"` com `aria-rowcount`/`aria-colcount`, células com `role="gridcell"` e nome "terça, 18 de novembro, 3 itens". Navegação por setas entre células, `Home`/`End` na semana, `PageUp`/`PageDown` muda de período, `Enter` abre o dia (visão dia) e `N` cria evento no dia focado.
- **Arrastar nunca é o único caminho:** o menu do item (`DropdownMenu`) tem "Mover para…" (abre o diálogo com data/hora) e "Mudar duração".
- **Anúncio:** `aria-live="polite"` anuncia "Novembro de 2026, 12 eventos, 4 tarefas" ao trocar de período, e "Evento movido para terça, 10h" depois de arrastar.
- **Foco:** trocar de visão mantém o foco na barra (não cai no `body`); `Escape` fecha diálogo e devolve o foco ao item.
- **Movimento reduzido:** `prefers-reduced-motion` desliga a transição do período.
- **Contraste:** cor do chip sempre com `--area-deep` sobre `--area-soft`, que o `/styleguide` já valida nos dois temas.

### 7.7 Celular (360 px)

- **Visão padrão abaixo de 640 px é a agenda** (lista), não o mês: 360 px de largura cabe uma coluna.
- Mês no celular mostra **um dia por linha** com os pontos de cor (ou uma grade de 7 colunas só com pontos, sem texto) e o toque abre o dia.
- Semana no celular vira **lista de dias** (um dia por bloco), não grade de tempo apertada; dia vira lista de horários.
- Barra de ferramentas em duas linhas, alvos de 44 px, e o botão "Novo" fixo no canto.
- Arrastar e redimensionar **não** existem no toque: o menu do item ("Mover para…", "Mudar duração") é o caminho, e o texto da tela diz isso uma vez.
- Diálogo de evento vira folha inferior (`DrawerContent`), com o foco preso e o teclado virtual sem cobrir o campo ativo.
- Nenhum gesto exclusivo, nenhum hover obrigatório, nenhuma tabela que force rolagem horizontal da página (a grade rola dentro de si).

### 7.8 Início

`HomePage` passa a ter, abaixo da saudação: **"Agenda de hoje"** (feed do dia com eventos, tarefas com hora, rotinas e lembretes, cada um com ícone e cor) e **"Tarefas e rotinas do dia"** (tarefas de hoje + atrasadas em um bloco, rotinas com passos marcáveis ali mesmo). O cartão de lembretes da fase 0 continua, agora alimentado pelo mesmo feed (fonte `reminders`). Nada mais do Início (hábitos, finanças, metas, clima, frase do dia) — fase 10.

## 8. Dependências novas propostas

Versões e licenças conferidas com `npm view` em 15/11/2026 (nenhum dos pacotes está instalado; API exata é "a confirmar" na instalação). Regra da casa: versão exata, `ignore-scripts=true`, licença na lista de `scripts/check-licenses.mjs` (MIT, ISC, BSD-2/3, Apache-2.0, 0BSD, MPL-2.0).

### 8.1 Obrigatórias

| Pacote                      | Versão | Licença      | Por quê                                                           | Alternativa descartada                                                   |
| --------------------------- | ------ | ------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `rrule`                     | 2.8.1  | BSD-3-Clause | expandir RRULE no servidor (evento, tarefa, lembrete), com `tzid` | implementação própria: `BYSETPOS`, `WKST`, mês curto e DST erram fácil   |
| `@fullcalendar/core`        | 6.1.22 | MIT          | motor do calendário (decisão do pedido)                           | visões próprias (opção 3 de 6.5, se P1 reprovar)                         |
| `@fullcalendar/react`       | 6.1.22 | MIT          | integração React                                                  | idem                                                                     |
| `@fullcalendar/daygrid`     | 6.1.22 | MIT          | visão mês                                                         | idem                                                                     |
| `@fullcalendar/timegrid`    | 6.1.22 | MIT          | visões semana e dia                                               | idem                                                                     |
| `@fullcalendar/list`        | 6.1.22 | MIT          | visão agenda                                                      | lista própria (barata — se o resto do FullCalendar cair, esta cai junto) |
| `@fullcalendar/interaction` | 6.1.22 | MIT          | arrastar, redimensionar, selecionar intervalo                     | implementação própria sobre ponteiro (frágil no toque)                   |

`rrule` traz `tslib` (0BSD) como dependência — já aceito pela lista. `@fullcalendar/multimonth` fica de fora: mês + agenda cobrem o pedido, e um pacote a menos é um pacote a menos.

### 8.2 Não entram

- `@fullcalendar/rrule` (recorrência é do servidor), `luxon`/`moment`/`date-fns` (o app já converte fuso com `Intl` em `time.ts`, e o FullCalendar aceita `Date`/string ISO), `temporal-polyfill` (só é exigido pelo 7.x, que não usamos), qualquer `@fullcalendar-premium/*`.
- `ical.js`/`rrule-parser` alternativos: um expansor só.
- `react-big-calendar`/`schedule-x`: trocar FullCalendar por outra biblioteca não resolve o problema do `<style>` e muda a decisão do dono sem motivo.

### 8.3 Impacto no build

Bloco lazy de `/calendario/*`: estimativa 90–140 kB gzip com FullCalendar 6 (core + três visões + interaction). `rrule` fica no **servidor** e não pesa no front. O limite de aviso de chunk do Vite segue por bloco, como na fase 1.

## 9. Plano de implementação

Seis pistas (A–F). Cada tarefa lista arquivos próprios; duas tarefas da mesma pista não tocam o mesmo arquivo. Pontos de integração (IP) são os únicos momentos de espera.

### 9.1 Pista A — contratos, banco e registro (bloqueia o resto)

**A1. Módulo de recorrência e tempo** — sem dependência (instalar `rrule` já no começo).
Arquivos: `packages/domain/src/recurrence.ts` (novo), `recurrence.test.ts` (novo), `calendar-time.ts` (novo), `calendar-time.test.ts` (novo), `packages/domain/package.json` (uma linha).
Aceite: S1, S2, S15 (parte de próxima ocorrência) verdes; expansão com exceções cancela e sobrescreve; `splitRule` recalcula `COUNT`; conversão de fuso com DST nos dois sentidos.

**A2. Contratos** — depende de A1 (tipos).
Arquivos: `packages/contracts/src/calendar.ts`, `events.ts`, `tasks.ts`, `routines.ts`, `agenda.ts` (novos, com testes), `reminders.ts`, `settings.ts`, `search.ts`, `common.ts`, `index.ts`.
Aceite: todos os schemas da 5.6 existem; `strictObject` nas entradas; S4 e S5 verdes; `LIMITS` completo.

**A3. Esquema e migração** — paralelo com A2.
Arquivos: `packages/db/src/schema/agenda.ts` (novo), `schema/index.ts`, `schema/system.ts` (`reminders.occurrence_at` + índice), `drizzle/0006_agenda.sql`, `meta/0006_snapshot.json`, `meta/_journal.json`, `migrate.test.ts`.
Aceite: banco novo aplica 0000–0006; banco em 0005 com dados aplica sem perder linha; índices parciais existem; nenhuma tabela antiga reconstruída.

**A4. Registro, entidades e jobs** — depende de A2 + A3.
Arquivos: `packages/domain/src/entities.ts`, `packages/domain/src/services/index.ts` (registro dos serviços e dos jobs), `apps/server/src/app.ts` (bloco de registro das rotas), `packages/contracts/src/index.ts` se faltou.
Aceite: `registry.get('event'|'task'|'routine')` funciona, tipo repetido continua erro; `searchableTypes()` inclui os três; fase 0/1 continua verde.

**IP1**: `npm run check` verde e migração aplicada. Libera B, C e D.

### 9.2 Pista B — domínio (depende de IP1)

**B1. Calendários e eventos, parte 1 (CRUD e série)** — depende de A4.
Arquivos: `services/calendars.ts` (novo), `services/events.ts` (novo), testes de ambos.
Aceite: CRUD com tetos; criação de série válida; `list/get` respeitando faixa; S6, S7.

**B2. Eventos, parte 2 (escopos, exceções, divisão)** — depende de B1 (mesmo autor, arquivo continua).
Arquivos: `services/events-occurrences.ts` (novo, importado por `events.ts`), testes.
Aceite: `this`/`following`/`all` com ocorrência validada; `splitRule` aplicado; manipuladores `event_series` e `event_delete`; S8, S9.

**B3. Tarefas** — depende de A4.
Arquivos: `services/tasks.ts` (novo) + teste.
Aceite: quatro views, cursor, subtarefa de profundidade 2, conclusão rolante, `createFromChecklist`, teto de 50 000; S15.

**B4. Rotinas** — depende de A4.
Arquivos: `services/routines.ts` (novo) + teste.
Aceite: dias da semana, passos substituídos por lista, marcação por dia idempotente, `day()` com contagem.

**B5. Feed da agenda e provedores** — depende de B1, B3, B4.
Arquivos: `services/agenda.ts`, `agenda/registry.ts`, `agenda/providers/events.ts`, `tasks.ts`, `routines.ts`, `reminders.ts` (novos), testes.
Aceite: janela e orçamento; ordenação e cursor; S12; provedor novo registrado sem tocar no serviço (teste com provedor de mentira).

**B6. Lembretes, horizonte e página** — depende de B1–B4.
Arquivos: `services/reminders.ts`, `services/reminder-horizon.ts` (novo), `services/pages.ts` (purga + `attached`), `services/settings.ts` (bloco `calendar`), testes.
Aceite: S10, S11, S13; horizonte idempotente e com teto; soneca por ocorrência; `page_id` desligado na purga.

### 9.3 Pista C — servidor (depende de IP1; rotas esperam a interface de B)

**C1. Rotas de calendário, evento e agenda** — depende de B1, B2, B5.
Arquivos: `apps/server/src/routes/calendars.ts`, `routes/events.ts`, `routes/agenda.ts` (novos), `app.ts` (bloco), testes.
Aceite: ordem de registro; OpenAPI completo; `409` com `details.currentRevision`; S3.

**C2. Rotas de tarefas e rotinas** — depende de B3, B4.
Arquivos: `routes/tasks.ts`, `routes/routines.ts` (novos), testes.
Aceite: `GET /tasks/today` em uma consulta; paginação por cursor em todas as listas; erros específicos de cada rota.

**C3. Rotas de página, busca, configurações e notificação** — depende de B6.
Arquivos: `routes/pages.ts` (attached), `routes/core.ts` (reminders/settings/search), testes.
Aceite: `GET /pages/:id/attached`; `link` das notificações; `entityTypes` novos na busca; `timeZone` gravando em `users.timezone`.

### 9.4 Pista D — componentes de calendário (depende de A2; roda contra fake-api)

**D1. Spike P1 e adaptador** — depende de A2 e da instalação do FullCalendar.
Arquivos: `apps/web/src/pages/calendar/fullcalendar-adapter.tsx` (ou `views/*` próprios), `docs/seguranca/fase-2-spike-csp.md` (relatório), `scripts/calendar-csp-hashes.mjs` (se a opção 1 vencer).
Aceite: decisão registrada com o texto final da CSP; adaptador traduz `AgendaOccurrence` ⇄ `EventInput` sem chamar API.

**D2. Grade de mês e agenda** — depende de D1.
Arquivos: `views/month-view.tsx`, `views/agenda-view.tsx`, `agenda-item.tsx`, testes.
Aceite: mês com dia inteiro e hora; agenda por dia; teclado e `aria-live` (7.6); 360 px (7.7).

**D3. Semana e dia** — depende de D2.
Arquivos: `views/week-view.tsx`, `views/day-view.tsx`, `use-calendar-drag.ts`, testes.
Aceite: arrastar e redimensionar com confirmação por menu; deslocamento desenhado antes do evento; conflito de fuso mostrado.

**D4. Diálogo de evento e recorrência** — depende de A2.
Arquivos: `event-dialog.tsx`, `scope-dialog.tsx`, `recurrence-editor.tsx`, `timezone-select.tsx`, `conflict-bar.tsx`, testes.
Aceite: dia inteiro/hora, local, descrição, link, fuso, deslocamento, lembretes, nota; presets de recorrência; três escopos; `409` com as duas saídas.

**IP2**: `/calendario` renderiza com fake-api, teclado e celular conferidos. Libera E.

### 9.5 Pista E — telas (depende de A2; começa com fake-api)

**E1. Cliente e hooks** — `apps/web/src/api/{calendar,tasks,routines,agenda,agenda-hooks}.ts`, `test/fake-api.ts` (extensão).
Aceite: uma função por rota, resposta validada por schema, chaves de cache da 5.7, `EventConflictError` mapeado.

**E2. Casca e barra do calendário** — `calendar-shell.tsx`, `calendar-toolbar.tsx`, `calendar-sidebar.tsx`, `pages/calendar/index.ts`, `router.tsx` (rotas).
Aceite: navegação de período, visões, calendários e fontes com visibilidade, atalhos, `AreaAtmosphere` azul, estados da 7.5.

**E3. Tarefas** — `tasks-page.tsx`, `task-list.tsx`, `task-item.tsx`, `task-dialog.tsx`, `quick-add.tsx`.
Aceite: quatro listas, criar/editar/concluir/reabrir/ordenar, subtarefas, tags, nota, prioridade com cor **e** texto.

**E4. Rotinas** — `routines-page.tsx`, `routine-card.tsx`, `routine-editor.tsx`.
Aceite: passos, dias, horário, lembrete; marcar no dia com `aria-live`; histórico não é tela nesta fase.

**E5. Início e integrações de tela** — `pages/home/today-agenda.tsx`, `today-tasks.tsx`, `pages/pages.tsx` (Início), `shell/command-menu.tsx` (destinos), `pages/notes/page-view.tsx` (painel "itens desta nota" + "virar tarefa" no checklist), `packages/i18n/src/locales/pt-BR.ts`.
Aceite: S13 na tela (notificação abre o item), busca abre item, checklist vira tarefa, painel da nota lista e cria itens.

**IP3**: todas as rotas de E apontando para a API real; fake-api só nos testes.

### 9.6 Pista F — fechamento

**F1. Testes de segurança** (S1–S15) distribuídos entre as pistas, com inventário conferido no fim.

**F2. e2e (Playwright)** — fluxo de criar evento recorrente, arrastar, editar "só este", apagar "este e os próximos", criar tarefa, concluir recorrente, montar rotina e marcar passo, e ver o Início com a agenda.

**F3. Medições** (`docs/medicoes/fase-2.md`) — p95 de `GET /agenda/feed` em mês cheio (meta < 80 ms local), p95 de `POST /tasks/:id/complete`, custo do horizonte de lembretes com 1 000 pendências, primeira renderização do bloco `/calendario/*`.

**F4. Documentação** — `docs/arquitetura.md` (seção da fase 2), ADR 0009 (série + exceções e feed por provedores), ADR 0010 (rotina ≠ evento ≠ hábito), `PROGRESSO.md`, `SECURITY.md` (RRULE, fuso, link, CSP final), `docs/seguranca/fase-2.md` com o texto da CSP decidido em P1.

### 9.7 Ordem e paralelismo

| Onda | Em paralelo                          | Espera de     |
| ---- | ------------------------------------ | ------------- |
| 1    | A1 · A3                              | —             |
| 2    | A2                                   | A1 · A3       |
| 3    | A4 · **P1 (spike)** · D1 (esqueleto) | A2            |
| 4    | **IP1** → B1 · D2 · E1               | A4            |
| 5    | B2 · B3 · B4 · D4                    | B1            |
| 6    | B5 · B6 · C1 · E2                    | B2–B4         |
| 7    | C2 · C3 · D3 · E3 · E4               | B5 · B6 · C1  |
| 8    | **IP2 / IP3** → E5 · F1              | D2–D4 · E2–E4 |
| 9    | F2 · F3 · F4                         | E5            |

Regras práticas para vários agentes ao mesmo tempo:

- `packages/contracts`, `packages/db` e a migração são de **um** agente até IP1; migração não se resolve em merge.
- `services/index.ts`, `entities.ts` e `apps/server/src/app.ts` são arquivos de encontro: avisar antes de tocar e acrescentar sempre no fim do bloco.
- Pista D não importa `domain` nem `server`; pista E não importa `db`. Se precisar, o contrato está errado.
- `packages/ui` **não muda** nesta fase. Token que falte = parar e perguntar.
- Só um agente por vez roda `npm run build` / `npm run e2e` (usam `apps/web/dist`); os outros usam build temporário.
- Testes de segurança nascem com a tarefa que os torna possíveis (S1/S2/S15 em A1, S3–S5 em A2, S6–S13 em B, S14 em D1).

## 10. Riscos

| #   | Risco                                                                       | Mitigação / gatilho                                                                                                                              |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | RRULE explosiva (expansão sem fim) trava o servidor                         | lista fechada de partes + `COUNT` ≤ 500 + teto de iterações e de ocorrências + janela de 62 dias + S1/S2/S3 antes de qualquer tela               |
| R2  | FullCalendar injetar `<style>` e a CSP bloquear (calendário sem estilo)     | P1 antes da pista D; hash na CSP (opção 1) ou `unsafe-inline` só em `style-src` com aceite do dono (opção 2) ou visões próprias (opção 3)        |
| R3  | Versões do FullCalendar divergirem (6 e 7 misturados) e quebrar em execução | versão exata nos sete pacotes + teste que compara `package.json` com a lista permitida                                                           |
| R4  | Fuso errado no dia inteiro (evento "andando" um dia)                        | `start_at` derivado com invariante testada (2.2) + testes com `America/Sao_Paulo`, `Europe/Lisbon` e DST                                         |
| R5  | "Este e os próximos" corromper a série (duas séries sobrepostas)            | divisão em uma transação, com teste de sobreposição e desfazer (S8); `COUNT`/`UNTIL` recalculados no módulo puro                                 |
| R6  | Exceções órfãs depois de editar/apagar a série                              | `occurrence` sempre validada contra a regra (S9); purga de exceções de série excluída no job `agenda.prune`                                      |
| R7  | Feed pesado no mês cheio (N+1 por provedor)                                 | orçamento por provedor, consulta por faixa com índice, medição em F3; gatilho: acima de 80 ms p95, cache em memória por `(user, janela)` de 30 s |
| R8  | Revisão otimista atrapalhar arrastar (409 a cada gesto)                     | `baseRevision` vem do item carregado; conflito em arrastar só descarta o gesto e recarrega, sem diálogo (2.8)                                    |
| R9  | Rotina virar hábito pela porta dos fundos (sequência, meta, gráfico)        | escopo travado em 2.5; qualquer pedido de streak/quantidade volta como pergunta para a fase 4                                                    |
| R10 | Lembrete duplicado (item + lembrete na grade)                               | regra do 2.6 com teste (S12); provedor de lembretes filtra `entity_type`                                                                         |
| R11 | Google (fase 3) exigir mudança de modelo                                    | colunas `google_*` e `origin` desde a 0006 (2.15); nenhuma tabela desta fase é reconstruída na fase 3                                            |
| R12 | Acessibilidade da grade ficar só no discurso                                | visão de agenda como caminho acessível oficial + revisão por teclado e leitor no IP2 + 7.6 como checklist fechado                                |

## 11. Perguntas para o dono do produto

Só as que mudam o resultado. As demais estão decididas acima com o motivo.

1. **Onde ficam tarefas e rotinas.** Nesta fase elas entram como abas dentro de `/calendario` (Tarefas e Rotinas), porque não existem áreas "Tarefas" nem "Rotinas" na barra lateral e criar uma custaria cor e entrada novas. Na fase 6, quando Projetos existir, as tarefas ganham o workspace de projeto e a aba redireciona. Aceita, ou já quer uma entrada própria na barra lateral agora?
   - **Recomendação:** aceitar como aba nesta fase. É o mesmo dia, e é o que a Início vai mostrar junto.
2. **CSP e FullCalendar.** Se o FullCalendar injetar `<style>` (é o que os pacotes indicam: não publicam CSS), a CSP atual bloqueia e o calendário fica sem estilo. Prefere (a) hash calculado no build, mantendo `style-src 'self'`; (b) `'unsafe-inline'` só em `style-src`, como a fase 1 previu como reserva; ou (c) escrever as quatro visões no app, sem FullCalendar?
   - **Recomendação:** (a) primeiro; se o hash se mostrar instável entre builds, (b) — porque sem injeção de HTML o CSS inline não executa nem exfiltra. (c) só se P1 reprovar também teclado e cores.
3. **Semana começando em domingo ou segunda.** O padrão do Google no Brasil é domingo; muita gente prefere segunda.
   - **Recomendação:** domingo como padrão, com opção em Configurações (`weekStartsOn`).
4. **Rotina na grade.** A rotina ocupa um bloco de horário no dia/semana (com os passos no clique) ou aparece só na lista do dia, sem ocupar espaço na grade?
   - **Recomendação:** ocupar bloco — é o que faz a rotina da manhã proteger o horário —, e também aparecer na lista do dia.
5. **Tarefa recorrente: rolar ou repetir.** Concluir uma tarefa "toda segunda" deve criar a próxima **depois de concluir** (rolando) ou mostrar a ocorrência da semana seguinte mesmo sem concluir a desta?
   - **Recomendação:** rolar depois de concluir (2.4). Repetir sem concluir enche a lista de atrasadas e é o comportamento que mais irrita em app de tarefa.
6. **Lembretes de item e soneca.** Lembretes de item (evento, tarefa, rotina) são gerados 30 dias à frente e adiar vale para a ocorrência (soneca). Está bom, ou quer poder marcar "não lembrar desta ocorrência"?
   - **Recomendação:** 30 dias e soneca por ocorrência; "silenciar esta ocorrência" é uma linha a mais e pode entrar se você usar.
7. **Histórico.** Marcações de rotina, conclusões de tarefa e exceções de evento com mais de 2 anos são apagados pelo job de poda. Aceita 2 anos, ou quer guardar tudo?
   - **Recomendação:** 2 anos nesta fase, com o número num lugar só para mudar depois sem migração.
8. **Escopo padrão ao arrastar.** Arrastar uma ocorrência de série pergunta "só este / este e os próximos / todos" ou assume "só este" e deixa a escolha no menu?
   - **Recomendação:** assumir "só este" e mostrar um aviso discreto "mudei só esta ocorrência — alterar a série" com desfazer. Perguntar a cada arrasto cansa.

## 12. Anexo — o que foi conferido

Conferido no repositório, nesta data:

- `PROGRESSO.md` (estado, decisão 10 do dono, achados abertos incluindo "recorrência de lembretes guardada mas não expandida: fase 2" e QA-0-04), `docs/contratos/fase-1.md` (formato e profundidade), `docs/arquitetura.md` (convenções, serviços, agendador, CSP), `docs/adr/0004` e `0008`, `SECURITY.md`.
- Pedido original do dono (`spec-original.txt`): seções 4.1, 4.2, 4.3 (lembretes de nota), 4.6, 4.11, 8, 12 e 13 e a lista de fases.
- `packages/db/src/schema/*` (`baseColumns`, `coreColumns`, `enumCheck`, `notDeletedSql`, `reminders` com `block_id`, `links` com `target_title_key`, `pages`/`page_contents`), `drizzle/0000`–`0005` e `_journal.json` (a próxima migração é a **0006**), `users.timezone` (padrão `America/Sao_Paulo`).
- `packages/contracts/src/*` (`LIMITS` com `rrule: 500`, `daySchema`, `timeOfDaySchema`, `timestampSchema`, `pageSchema`, `cursorQuerySchema`, `ERROR_HTTP_STATUS`, `settingsSchema`/`DEFAULT_SETTINGS`, `reminderSchema` com `blockId`).
- `packages/domain/src/{core,registry,entities,scheduler,time}.ts` e `services/{reminders,pages,pages-content,search,activity,index,settings}.ts`: `mutate` com `undoable`, `registerUndoHandler`, `assertBelowLimit`, `fireDue` (dispara uma vez e vira `fired`), `transaction-guard.test.ts` (lista de quem pode usar transação direta), `nextTimeOfDay` com tratamento de DST.
- `apps/server/src/{app,security}.ts` e `routes/*.ts`: ordem de registro das rotas, CSP `style-src 'self'`, `X-Cupula-Request`, limite de corpo.
- `apps/web/src/{router,areas}.ts`, `pages/pages.tsx` (Início atual), `pages/reminders-card.tsx`, `pages/notes/notes-shell.tsx`, `shell/command-menu.tsx` (`hitDestination`), `shell/notifications.tsx`, `api/{client,notes,hooks}.ts`, `test/fake-api.ts`.
- `packages/ui/src/index.tsx`, `components/*` (nomes exatos dos componentes citados), `styles/tokens.css` (nove paletas `--area-*` em claro e escuro; `--area-calendar-*` é azul).
- `scripts/check-licenses.mjs` (MIT, ISC, BSD-2/3, Apache-2.0, 0BSD, MPL-2.0 aceitos), `.npmrc` (`save-exact`, `ignore-scripts`), `package.json` (Node `>=24`, workspaces, scripts).
- Versões e licenças com `npm view` em 15/11/2026: `rrule@2.8.1` (BSD-3-Clause, tipos em `dist/esm/index.d.ts`, depende de `tslib`); `@fullcalendar/{core,react}@6.1.22` (MIT, dist-tag `legacy`), `@fullcalendar/{daygrid,timegrid,list,interaction,multimonth}@6.1.22` (MIT, `latest`); `@fullcalendar/{core,react}@7.1.5` (MIT, dependem de `@full-ui/headless-calendar@7.1.5` e exigem `temporal-polyfill@^1.0.7`), sem visões 7.x publicadas.

Não conferido, e por isso marcado "a confirmar": API exata de `rrule@2.8.1` (`RRule.fromString`, opção `tzid`, `toString()` canônico) e do FullCalendar 6 (`datesSet`, `eventDrop`, `EventInput`), os nomes de ícone `SquareCheck` e `ListChecks` em `lucide-react@1.72.0`, e — o ponto que mais importa — **quantos `<style>` o FullCalendar injeta e se o texto é estável entre builds**. O que se sabe por evidência de pacote é que 6.1.22 não publica CSS (`exports` sem `.css`, sem campo `style`), então o estilo vem do JS; o comportamento só se confirma no navegador, no spike P1 (seção 6.5).
