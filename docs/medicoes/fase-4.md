# Medições de desempenho — Metas e Hábitos (fase 4, seção 9.5 F3)

Data: 17/11/2026. Contrato: `docs/contratos/fase-4.md`, seção 9.5 (metas F3) e 6.4 (custo).
Commit medido: `7efff49` (`feat(web): aba Hoje, habitos, detalhe com calor, cartao da Inicio,
habitos na agenda e preferencia habitsInGrid (fase 4, D3)`), com a árvore de trabalho desta
tarefa — nada em `src` foi alterado por ela; o script e este documento são os arquivos novos.
A seção 5 mede de novo depois das correções da FIX-H, na árvore de trabalho.

Script (nenhum toca `data/`; cada cenário abre um cofre novo em `os.tmpdir()` e remove a pasta
no fim):

- `node scripts/bench-habits.ts` — os quatro cenários abaixo. `node scripts/bench-habits.ts
stats|today|feed|extras` roda um cenário só. Não há script no `package.json` da raiz: o
  `bench:google` que a tarefa citava não existe no repositório (o `bench-google.ts` é chamado
  por `node`, como o `bench-agenda.ts` da fase 2), então nada foi acrescentado lá.

## 1. Máquina e ambiente

| Item         | Valor                                                                             |
| ------------ | --------------------------------------------------------------------------------- |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)                    |
| RAM          | 15,35 GiB                                                                         |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                                   |
| Node         | v26.13.0 (V8 14.6.202.34-node.40), SQLite via `better-sqlite3` (SQLCipher)        |
| Concorrência | nenhuma outra suíte rodando por esta tarefa (a máquina tem outros agentes; ver 5) |

## 2. Método

- **Cofre real, sem porta aberta.** Cada cenário cria um cofre com `createCupula` em pasta
  temporária, senha de teste e KDF mínimo (o KDF só pesa no setup/login), monta a aplicação com
  `createApp` e chama as rotas por `app.request(...)`: passa por toda a pilha real (Host, Origin,
  CSRF, sessão, validação Zod, serviço de domínio e SQLite). Os dados são semeados pelos
  serviços de verdade (`habits.create`, `habits.setLog`, `goals.create`, `goals.addCheckin`),
  nunca por SQL direto.
- **Duas leituras por cenário.** A rota inteira é o número da meta, cronometrado da requisição
  até o corpo da resposta ser lido. A chamada só-serviço (sem HTTP e sem serialização) aparece
  como comparação e separa o custo do domínio do custo da rota.
- **Aquecimento e repetições.** 10 leituras de aquecimento fora dos percentis e **200** leituras
  cronometradas por cenário (itens 1 a 3). As variantes só-serviço de comparação de `today` e
  `goals` usam 20 repetições e estão marcadas com `n=20` nas tabelas.
- **Contagem de consultas SQL.** O processo de medição instrumenta o `prepare` do driver
  (`better-sqlite3`); o drizzle prepara uma instrução por `.get()`/`.all()`, então uma
  preparação é uma consulta. A instrumentação vive no script, nunca no app. O contador é zerado
  imediatamente antes de cada chamada medida.
- **Percentis** por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha.
- **Horizonte de lembretes** pelo caminho público (`scheduler.enqueue` + `scheduler.tick`), como
  o `bench-agenda.ts` da fase 2: uma rodada inicial do agendador em cofre vazio consome as
  tarefas padrão (que vencem na abertura) e depois só o job enfileirado fica vencido. O
  `capped` é lido do `jobs.last_error` que o próprio manipulador grava
  (`createReminderHorizonJob`, `services/reminder-horizon.ts`).

Conjuntos medidos:

| Cenário | Dados                                                                                                 |
| ------- | ----------------------------------------------------------------------------------------------------- |
| 1       | 1 hábito de quantidade, **1 096 logs diários** (18/11/2023 a 17/11/2026)                              |
| 2       | **100 hábitos ativos** (34 `daily`, 33 `weekdays`, 33 `weekly`), 234 logs da semana, 100 itens no dia |
| 3       | **50 hábitos** (metade de quantidade, metade de caixa) e 680 logs do mês                              |
| 4       | 100 hábitos com lembrete, **200 metas** (100 `habit`, 100 `manual`) e 500 check-ins                   |

## 3. Resultados

### 3.1 `GET /api/v1/habits/:id/stats` com 3 anos de logs (meta p95 < 50 ms)

Hábito de quantidade "3 L" com um registro por dia desde `start_day`, janela `from=start_day`,
`to=hoje` (1 095 dias, o teto de 6.3). A resposta do balde mensal tem 37 pontos, a do balde
diário 1 096 e a do balde semanal (1 ano, o gráfico da tela) 53.

| Variante                                         | Rodada | n   | p50 (ms)  | p95 (ms)  | p99 (ms) | máx (ms) |
| ------------------------------------------------ | ------ | --- | --------- | --------- | -------- | -------- |
| rota — 3 anos, balde **mensal** (37 pontos)      | 1      | 200 | **10,63** | **12,24** | 12,73    | 12,74    |
| rota — 3 anos, balde mensal                      | 2      | 200 | **12,31** | **21,60** | 32,23    | 34,76    |
| serviço — 3 anos, balde diário (1 096 pontos)    | 1      | 200 | 57,01     | 64,03     | 92,18    | 94,99    |
| serviço — 3 anos, balde diário                   | 2      | 200 | 58,96     | 68,97     | 80,44    | 90,61    |
| rota — 3 anos, balde **diário** (1 096 pontos)   | 1      | 200 | 56,56     | **60,46** | 71,36    | 72,67    |
| rota — 3 anos, balde diário                      | 2      | 200 | 59,92     | **65,41** | 75,40    | 86,01    |
| rota — 1 ano, balde semanal (53 pontos, gráfico) | 1      | 200 | 9,00      | 10,52     | 10,73    | 11,15    |
| rota — 1 ano, balde semanal (53 pontos, gráfico) | 2      | 200 | 9,47      | 11,04     | 11,76    | 12,10    |

**Meta:** p95 < 50 ms.

- **Passou** nas chamadas que a tela faz com 3 anos de histórico: balde **mensal** (a taxa do
  ano e a visão de longo prazo) com p95 de **12,24 ms** e **21,60 ms**, e balde **semanal** de
  1 ano (o gráfico principal do detalhe) com 10,52 ms e 11,04 ms. Todos leem os 3 anos de logs
  em **uma** consulta indexada (6.4) — o custo baixo é o da leitura, não o do volume.
- **Não passou** no pior caso que a API aceita: a mesma janela de 3 anos com `bucket=day`
  (1 096 pontos) dá p95 de **60,46 ms** e **65,41 ms**. A chamada só-serviço dá 64,03 ms e
  68,97 ms, ou seja, o custo está no domínio, não na rota nem na serialização. **Não foi
  otimizado** (fora do escopo desta tarefa); a causa provável e a sugestão estão em 4.1.

### 3.2 `GET /api/v1/habits/today` com 100 hábitos ativos (meta p95 < 30 ms; 3 consultas)

100 hábitos ativos com a mistura de frequências, todos agendados no dia (o grupo `weekdays`
inclui o dia de hoje) e logs da semana corrente (234 registros de domingo a hoje). A resposta
tem **100 itens**.

| Variante                          | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| --------------------------------- | ------ | --- | -------- | -------- | -------- | -------- |
| rota — `GET /habits/today`        | 1      | 200 | **3,88** | **4,72** | 5,27     | 5,65     |
| rota — `GET /habits/today`        | 2      | 200 | **4,16** | **5,01** | 6,05     | 6,54     |
| serviço `habits.today` (sem rota) | 1      | 20  | 3,19     | 3,36     | 4,10     | 4,10     |
| serviço `habits.today` (sem rota) | 2      | 20  | 3,51     | 4,29     | 5,16     | 5,16     |

**Meta de tempo:** p95 < 30 ms — **passou com folga de ~6×**: 4,72 ms e 5,01 ms no p95.

**Consultas por chamada** (contador de `prepare`, zerado em volta da chamada):

| Medida                                                       | Rodada 1 | Rodada 2 |
| ------------------------------------------------------------ | -------- | -------- |
| consultas do contrato (hábitos, logs do dia, logs da semana) | **3**    | **3**    |
| leitura de fuso (`users.timezone`, 2.2)                      | 1        | 1        |
| total no serviço                                             | 4        | 4        |
| total na rota inteira (sessão e cabeçalhos)                  | 5        | 5        |

**Meta de consultas:** no máximo 3 (6.4) — **passou**: as três consultas que o contrato nomeia
são exatamente as três do serviço. A quarta leitura é do fuso do usuário (`userTimeZone`), feita
uma vez por chamada e fora da conta do 6.4; a rota ainda soma a validação de sessão. As três
consultas não dependem do número de hábitos (é a mesma estrutura com 1 ou com 100).

### 3.3 `GET /api/v1/agenda/feed` de um mês com 50 hábitos (meta p95 < 80 ms)

Fonte `habits` ligada (o registro padrão da agenda) e mais nenhuma fonte com dados. Janela do
mês corrente (`2026-11-01` a `2026-12-01`, fim exclusivo), primeira página com `limit=100`.

| Variante                       | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| ------------------------------ | ------ | --- | -------- | -------- | -------- | -------- |
| 1ª página (100 itens)          | 1      | 200 | **4,78** | **5,82** | 6,58     | 7,20     |
| 1ª página (100 itens)          | 2      | 200 | **4,78** | **5,50** | 6,36     | 6,82     |
| caminhada completa (4 páginas) | 1      | 10  | 19,59    | 20,73    | 20,73    | 20,73    |
| caminhada completa (4 páginas) | 2      | 10  | 18,97    | 20,45    | 20,45    | 20,45    |

**Meta:** p95 < 80 ms — **passou com folga de mais de 13×**: 5,82 ms e 5,50 ms no p95.

**Observação de fronteira:** a janela de um mês com 50 hábitos diários tem ~1 500 ocorrências,
mas o provedor para na cota de **400 itens por fonte** (6.4), então a resposta vem com
`truncated=true` e a caminhada completa termina em 4 páginas / 400 itens — não nos ~1 500 da
janela. O número mede o que a API entrega; o custo de expandir a janela inteira não é medido
porque a cota o impede por construção.

### 3.4 Extra — `GET /api/v1/goals` com 200 metas (metade com fonte `habit`)

200 metas na ordem da lista, 100 alimentadas por hábito (`sum` e `days` alternados) e 100
manuais com 5 check-ins cada.

| Variante                        | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| ------------------------------- | ------ | --- | -------- | -------- | -------- | -------- |
| rota — `GET /goals`             | 1      | 200 | 98,62    | 151,32   | 185,62   | 219,41   |
| rota — `GET /goals`             | 2      | 200 | 94,44    | 106,57   | 123,38   | 137,62   |
| serviço `goals.list` (sem rota) | 1      | 20  | 147,99   | 176,67   | 185,32   | 185,32   |
| serviço `goals.list` (sem rota) | 2      | 20  | 94,96    | 97,27    | 98,47    | 98,47    |

**Consultas por chamada:** **701** no serviço e **702** na rota inteira, nas duas rodadas —
constante, porque é proporcional ao número de metas.

Composição do 701: 1 da lista + 200 dos marcos (1 por meta) + 200 da leitura de fuso (1 por
meta) + 300 das fontes (100 check-ins das metas manuais, 100 linhas de hábito e 100 consultas
de log das metas por hábito). É o **N+1** esperado: `listOf` chama `evaluatedOf` por meta e
`evaluatedOf` faz `milestonesOf`, `todayIn` e a leitura da fonte dentro do laço
(`services/goals.ts:546-577`). Não há meta de tempo do contrato para `GET /goals`; o número
fica registrado e a sugestão em 4.2.

### 3.5 Extra — `refreshReminderHorizon` com 100 hábitos com lembrete

100 hábitos ativos com `reminder_time` (todos os dias agendados nos próximos 30 dias, meta de
horizonte da 2.9).

| Medida                                      | Rodada 1                                                                                | Rodada 2        |
| ------------------------------------------- | --------------------------------------------------------------------------------------- | --------------- |
| 1ª rodada (cria até o teto e para)          | **6 030,61 ms**                                                                         | **4 119,15 ms** |
| `capped`                                    | **true**                                                                                | **true**        |
| `jobs.last_error`                           | `integrity_error: Horizonte de lembretes atingiu 2000 pendentes; criação interrompida.` | idem            |
| rodadas seguintes (estado estável, n=3) p50 | 84,55 ms                                                                                | 73,93 ms        |
| rodadas seguintes p95 / máx                 | 104,29 ms                                                                               | 74,71 ms        |

O horizonte desejado com 100 hábitos diários é de **~3 000 ocorrências** (100 × 30 dias), acima
do teto de **2 000 pendentes** por usuário (`MAX_PENDING_OCCURRENCE_REMINDERS`): a primeira
rodada cria 2 000 linhas, marca `capped` e o job termina em erro de integridade — por desenho
(`createReminderHorizonJob`). A criação custa ~2 a 3 ms por lembrete (transação do `mutate`,
retrato, `activity_log` e índice de busca). As rodadas seguintes não criam nada (já estão no
teto) e custam 70 a 104 ms para montar as ~3 000 ocorrências desejadas e reconciliar as 2 000
pendentes. As pendentes criadas são as mais próximas no tempo (a ordem de criação é a do
relógio), então a degradação é ordenada — mas o teto é alcançável **só com hábitos** e o job
fica `capped` a cada hora. Sugestão em 4.3.

## 4. Conclusão por meta

| Meta (contrato 9.5)                              | Rodada 1                              | Rodada 2                              | Veredito                                                                             |
| ------------------------------------------------ | ------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /habits/:id/stats` com 3 anos, p95 < 50 ms  | 12,24 ms (mensal) / 60,46 ms (diário) | 21,60 ms (mensal) / 65,41 ms (diário) | **passou** no mensal e no semanal de 1 ano; **não passou** no balde diário de 3 anos |
| `GET /habits/today` com 100 hábitos, p95 < 30 ms | 4,72 ms                               | 5,01 ms                               | **passou**                                                                           |
| `GET /habits/today`, no máximo 3 consultas       | 3 + 1 de fuso                         | 3 + 1 de fuso                         | **passou**                                                                           |
| Feed de um mês com 50 hábitos, p95 < 80 ms       | 5,82 ms                               | 5,50 ms                               | **passou**                                                                           |

- **O caminho que a tela usa está dentro das metas, com folga.** A estatística de 3 anos pela
  rota custa 12 a 22 ms no balde mensal e ~10 ms no balde semanal de 1 ano; `today` custa 4,7 a
  5,0 ms com 100 hábitos e exatamente as 3 consultas do 6.4; o feed de um mês com 50 hábitos
  custa 5,5 a 5,8 ms.
- **Uma combinação aceita pela API não cabe na meta:** `bucket=day` numa janela de 3 anos
  (1 096 pontos) fica em 60 a 65 ms. É um problema de custo de CPU no domínio, não de banco
  (a leitura é uma consulta só), e está registrado abaixo sem correção nesta tarefa.

### 4.1 Causa provável do balde diário de 3 anos (sem otimizar)

**Evidência.** A chamada só-serviço (64 a 69 ms) tem o mesmo custo da rota (60 a 65 ms), então
o tempo está no cálculo, não em HTTP/serialização. O mesmo dado com 37 baldes mensais custa
12 a 22 ms; com 1 096 baldes diários custa 60 a 65 ms — o acréscimo cresce com o produto
`baldes × logs`.

**Causa.** `HabitsService.stats` monta a série e chama `completionRate` **uma vez por balde**
(`services/habits.ts:1206-1231`); `completionRate` reconstrói o mapa de valores com
`valuesByDay(logs)` a cada chamada (`habits/stats.ts:194`), e `series` já construiu o mesmo mapa
(`habits/stats.ts:460`). Com janela de 3 anos e balde diário são **1 096 × 1 096 ≈ 1,2 milhão**
de inserções no mesmo mapa, mais `sumRange` por balde.

**Sugestão (não aplicada).** Construir `valuesByDay` uma vez em `stats()` e passar o mapa (ou um
acessório `valueOf(day)`) para as funções puras, em vez de a lista de logs; alternativamente,
calcular taxa e valor da série numa passada só. A mudança é pequena e fica em
`habits/stats.ts` + o laço de `services/habits.ts`, com as tabelas de casos do módulo puro
cobrindo o resultado. Enquanto não for feita, a tela não é afetada: o gráfico usa balde
semanal de 1 ano e a taxa do ano usa balde mensal.

### 4.2 Causa provável do N+1 de `GET /goals` (sem otimizar)

**Evidência.** 701 consultas para 200 metas, constante nas duas rodadas, e ~0,5 a 0,7 ms por
meta no p50 do serviço. A composição (1 + 200 marcos + 200 fusos + 300 fontes) mostra quatro
consultas por meta.

**Causa.** `listOf` avalia cada meta isoladamente (`services/goals.ts:560-577`); cada avaliação
lê os marcos (`milestonesOf`), o fuso (`todayIn` → `userTimeZone`) e a fonte (check-ins da meta
manual ou linha + logs do hábito). Nada é loteado.

**Sugestão (não aplicada).** Ler os marcos de todas as metas numa consulta (`inArray` sobre os
ids), resolver o fuso uma vez por chamada e dar à fonte um método de leitura em lote (metas por
hábito agrupadas). O contrato de `GoalSource` (4.3) é aberto para isso sem mudar rota nem tela.

### 4.3 Teto do horizonte com 100 hábitos (sem alterar)

**Evidência.** 100 hábitos × 30 dias ≈ 3 000 ocorrências desejadas; a rodada cria 2 000 e para
com `capped=true`, gravando `integrity_error` em `jobs.last_error` a cada execução.

**Causa.** `MAX_PENDING_OCCURRENCE_REMINDERS = 2 000` é menor que o máximo que só a fonte de
hábitos consegue pedir (100 hábitos com lembrete, teto de 6.3). Antes da fase 4 o teto era
folgado; com hábitos, um usuário no limite satura o horizonte.

**Sugestão (não aplicada).** Elevar o teto (por exemplo 3 500, acima do pior caso de hábitos
mais uma folga para eventos e rotinas) ou torná-lo uma cota por fonte; e trocar o erro por um
resultado `capped` no estado do job, para o painel de tarefas não mostrar falha onde o
comportamento é o desenho. O efeito funcional hoje é degradação ordenada: as pendentes mais
próximas são criadas primeiro.

## 5. Depois das correções (FIX-H)

Data: 17/11/2026, mesma máquina e método da seção 2 (cofre temporário, `app.request`, 10
leituras de aquecimento e 200 medidas por variante; percentil por posto mais próximo). O
commit medido é a árvore de trabalho com as correções da FIX-H (itens 1 a 9). Os cenários 1, 2
e 4 foram rodados de novo com `node scripts/bench-habits.ts`; duas rodadas de cada. A variante
de "início em 2000" do cenário 1 entrou depois e tem duas rodadas próprias. A subseção 5.5 é da
FIX-G (domínio de metas).

### 5.1 `GET /habits/:id/stats` com 3 anos de logs (meta p95 < 50 ms)

| Variante                                                  | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| --------------------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| rota — 3 anos, balde **mensal** (37 pontos)               | 1      | 200 | 8,61     | **10,22** | 10,55    | 10,86    |
| rota — 3 anos, balde mensal                               | 2      | 200 | 8,73     | **10,51** | 11,57    | 12,87    |
| rota — 3 anos, balde **diário** (1 096 pontos)            | 1      | 200 | 11,87    | **13,85** | 15,65    | 20,85    |
| rota — 3 anos, balde diário                               | 2      | 200 | 11,77    | **13,31** | 13,76    | 18,11    |
| serviço — 3 anos, balde diário                            | 1      | 200 | 10,46    | 12,14     | 12,90    | 15,16    |
| serviço — 3 anos, balde diário                            | 2      | 200 | 10,48    | 11,83     | 12,29    | 13,61    |
| rota — 1 ano, balde semanal (53 pontos, gráfico da tela)  | 1      | 200 | 7,21     | **8,47**  | 8,82     | 9,15     |
| rota — 1 ano, balde semanal                               | 2      | 200 | 6,95     | **8,43**  | 8,90     | 9,79     |
| serviço — início em 2000, 3 anos, balde diário (SEG-4-01) | 1      | 200 | 22,70    | **24,70** | 25,72    | 38,66    |
| serviço — início em 2000, 3 anos, balde diário            | 2      | 200 | 22,19    | **23,74** | 24,20    | 25,21    |

**Antes → depois (REV-4-08/SEG-4-08 e item 5).** O balde diário de 3 anos saiu de **60,46 /
65,41 ms** no p95 (seção 3.1) para **13,85 / 13,31 ms** — 4,5× mais rápido e agora **dentro**
da meta de 50 ms, no pior caso que a API aceita. O balde mensal ficou em 10,22 / 10,51 ms e o
semanal de 1 ano em 8,47 / 8,43 ms. A causa é a mesma da seção 4.1, corrigida: `stats` monta o
mapa `dia → valor` **uma vez** (`dayValues`) e passa o mesmo mapa para `series`,
`completionRate`, `heatmap` e `streaks`; cada balde só percorre os próprios dias, então o custo
é O(dias + registros) em vez de O(baldes × registros). A leitura de logs também deixou de
incluir o período anterior quando a comparação não existe (o caso da janela de 3 anos): em vez
de ~2 190 dias, lê os 1 095 da janela.

**Piso do dia de início (SEG-4-01, item 4).** A variante "início em 2000" usa
`start_day = MIN_START_DAY` e nenhum log: é o pior caso do histórico permitido, com sequência
e recorde varrendo ~9 800 dias. Fica em **22,2–22,7 ms no p50** e **23,7–24,7 ms no p95**; com
`0100-01-01`, que o contrato agora recusa, a mesma chamada custava **~900 ms** (seção SEG-4-01
da auditoria de segurança) por varrer ~700 mil dias.

### 5.2 `GET /habits/today` com 100 hábitos (meta p95 < 30 ms; 3 consultas)

| Variante                          | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| --------------------------------- | ------ | --- | -------- | -------- | -------- | -------- |
| rota — `GET /habits/today`        | 1      | 200 | **4,21** | **5,44** | 7,09     | 12,97    |
| rota — `GET /habits/today`        | 2      | 200 | **4,91** | **5,68** | 6,04     | 6,30     |
| serviço `habits.today` (sem rota) | 1      | 20  | 3,53     | 4,28     | 4,60     | 4,60     |
| serviço `habits.today` (sem rota) | 2      | 20  | 3,30     | 3,95     | 4,23     | 4,23     |

**Consultas por chamada:** o script aquece o cache de preferências antes de contar (uma
sessão aberta já o tem) e mede **3 no serviço** (`habits` + logs do dia + logs da semana) e
**4 na rota inteira** (sessão), com **0 de fuso**. Antes eram 4 no serviço e 5 na rota
(seção 3.2): `today` passou a ler fuso e semana de `cachedSettings`, que já traz os dois
(SEG-4-07 e item 9). Tempo no p95: 5,44 / 5,68 ms, folga de ~5× sobre a meta de 30 ms.

### 5.3 `refreshReminderHorizon` com 100 hábitos com lembrete (SEG-4-06, itens 1 e 2)

O horizonte de hábito passou a ser **7 dias** (`HABIT_REMINDER_HORIZON_DAYS`, divergência
registrada do contrato 2.9): 100 hábitos diários pedem 700 ocorrências, e não ~3 000.

| Medida                                      | Rodada 1         | Rodada 2         |
| ------------------------------------------- | ---------------- | ---------------- |
| 1ª rodada (cria 700 e cabe no teto)         | **1 069,70 ms**  | **1 187,40 ms**  |
| `capped`                                    | **false**        | **false**        |
| `jobs.last_error`                           | `null`           | `null`           |
| rodadas seguintes (estado estável, n=3) p50 | **22,08 ms**     | **23,43 ms**     |
| rodadas seguintes p95 / máx                 | 23,34 / 23,34 ms | 23,90 / 23,90 ms |

**Antes → depois.** A 1ª rodada caiu de **6 030,61 / 4 119,15 ms** para **1 069,70 /
1 187,40 ms** (~4×), deixou de chegar ao teto (`capped=false`, sem `integrity_error` a cada
hora) e as rodadas seguintes caíram de 73,93–104,29 ms para **22–24 ms**. O dia já cumprido
também deixou de voltar como pendente na rodada seguinte (REV-4-01): o horizonte pula o dia
quando `isDone` é verdadeiro (e, em `weekly`, a semana que bateu a meta).

### 5.4 O que esta seção não mede

- Feed da agenda (cenário 3) não foi alterado por esta correção e não foi remedido.
- Rede, build e Playwright continuam fora, como na seção 6.

### 5.5 `GET /goals` com 200 metas (REV-4-07, FIX-G)

Data: 17/11/2026, mesma máquina e método da seção 2. Cenário 4 de
`node scripts/bench-habits.ts extras` (100 hábitos, 200 metas — 100 `habit` com `sum`/`days`
alternados e 100 manuais com 5 check-ins, 500 registros), rotas por `app.request` e contagem
de `prepare` do driver; duas rodadas. A correção da FIX-G está na árvore de trabalho.

| Variante                        | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| rota — `GET /goals`             | 1      | 200 | 27,93    | **45,83** | 65,36    | 87,19    |
| rota — `GET /goals`             | 2      | 200 | 8,72     | **10,52** | 11,10    | 13,74    |
| serviço `goals.list` (sem rota) | 1      | 20  | 24,92    | 36,44     | 43,82    | 43,82    |
| serviço `goals.list` (sem rota) | 2      | 20  | 7,39     | 8,81      | 9,20     | 9,20     |

**Consultas por chamada: 6 no serviço e 7 na rota**, constante com 2 ou 200 metas. Composição:
1 da lista + 1 dos marcos + 1 do fuso + 1 dos check-ins manuais + 1 dos hábitos + 1 dos logs de
hábito — as fontes e os marcos entram em lote (`readMany`/`inArray`), e o fuso é lido uma vez
por chamada.

**Antes → depois (seção 3.4).** Eram **701 consultas no serviço** e 702 na rota, proporcionais
ao número de metas (1 lista + 200 marcos + 200 fusos + 300 fontes), com p95 de **151,32 /
106,57 ms** e ~0,5–0,7 ms por meta no p50. Agora são **6 / 7 consultas fixas**, p95 de
**45,83 / 10,52 ms** e **0,12 / 0,04 ms por meta** no p50 — ~2× a ~12× mais rápido conforme a
máquina e o número de metas. A rodada 1 pegou a máquina dividida com outros agentes (a cauda
vai a 87 ms); a rodada 2 é a leitura limpa. Não há meta de tempo do contrato para `list`; o
número fica registrado para a fase 5, que vai reusar o mesmo endpoint.

## 6. O que ficou de fora

- **Rede:** nenhuma medição usa rede; tudo é cofre temporário e `app.request` em processo.
- **Suíte inteira, build e Playwright:** não rodados por esta tarefa, de propósito (outros
  agentes usam o `dist`).
- **Janela de um mês de feed sem a cota por fonte:** impossível pela API (400 itens por fonte,
  6.4); a caminhada mostra 4 páginas / 400 itens com `truncated=true`.
- **Variação entre execuções:** as duas rodadas foram feitas na mesma máquina, sem outra suíte
  desta tarefa rodando, mas com outros agentes ativos. O p50 é estável (dentro de ~15 %); o p95
  e o máx variam mais (a rodada 2 do balde mensal foi de 12,24 para 21,60 ms; o `GET /goals` da
  rodada 1 teve cauda até 219 ms). A ordem de grandeza e os vereditos se repetiram.
- **Correções:** nenhuma foi feita em `src`; as sugestões de 4.1, 4.2 e 4.3 ficam para a decisão
  do dono do produto.
