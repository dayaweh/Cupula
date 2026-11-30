# Medições de desempenho — Início, busca, diário e revisão (fase 10, seção 9.6, pista M)

Data: 30/11/2026. Contrato: `docs/contratos/fase-10.md`, seções 9.6 (pista M) e 6.6 (tetos e custo).
Molde: `scripts/bench-dreams.ts`, `scripts/bench-travel.ts` e `docs/medicoes/fase-9.md`.

Script:

- `npm run bench:today` (ou `node scripts/bench-today.ts`) — todos os cenários.
  `node scripts/bench-today.ts inicio|diario|revisao|ano|area|busca|diagnostico` roda um cenário só,
  para ajustar sem repetir tudo.
- Cada execução completa abre **um** cofre novo em `os.tmpdir()` (nunca `data/`), semeia a carga pelo
  domínio, mede e remove a pasta no fim. Nenhuma rede é usada: o `fetch` global fica bloqueado durante
  toda a medição e o clima usa o cliente falso de
  `packages/domain/src/test-support/weather-fake.ts`.
- A medição é **pelo serviço**, como pede a 9.6: `createCupula` provisiona o cofre, `rawHandle` abre
  a mesma base e `createServices` monta o domínio real; as leituras chamam os serviços, sem HTTP e
  sem `listen`. A porta 4317 não é tocada e nenhuma rota é aberta.
- **Semeadura e medição em processos separados.** O script semeia no processo pai e mede num
  `node` novo sobre o mesmo cofre, que é como o app lê depois de reabrir. A primeira tentativa media
  no mesmo processo da semeadura e o cache do SQLite, cheio de páginas de escrita, inflava as pontas
  (p95 de 125 a 164 ms na Início); separar os processos estabilizou a medição.
- `CUPULA_BENCH_DIR=<pasta>` reaproveita um cofre já semeado (a semeadura é pulada quando há 20 000
  tarefas) e mede em processo novo. Serve para repetir um cenário depois de uma correção sem pagar os
  ~12 minutos de semeadura.

## 1. Máquina e ambiente

| Item          | Valor                                                                       |
| ------------- | --------------------------------------------------------------------------- |
| CPU           | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)              |
| RAM           | 15,35 GiB                                                                   |
| Sistema       | Windows 11 (build 26300), x64, disco local NTFS                             |
| Node          | v26.13.0, SQLite via `better-sqlite3` (SQLCipher, SQLite 3.53.4)            |
| Rodadas       | duas, cada uma com cofre novo, semeadura do zero e medição em processo novo |
| Concorrência  | as duas rodadas de medição rodaram sozinhas, sem suíte de testes junto      |
| Semeadura (A) | 698,9 s, do cofre vazio ao conjunto completo                                |
| Semeadura (B) | 715,9 s (pelo comando completo `npm run bench:today`)                       |

A variação entre as duas rodadas é de 11,5 ms no pior caso (`GET /year`: 47,56 contra 36,07 ms); o
veredito de cada meta não muda. Os números da seção 3 são da rodada A; a seção 4 traz as duas.

## 2. Método

- **Cofre real.** `createCupula` com senha de teste, KDF mínimo e o cliente falso de clima;
  `rawHandle` abre a mesma base cifrada e `createServices` monta o domínio completo. As leituras são
  as chamadas de serviço que os cartões e as telas fazem (as rotas só acrescentariam sessão, Zod e
  serialização; a 9.6 pede o serviço).
- **Semeadura em uma transação.** O conjunto inteiro é criado dentro de `core.transaction`, com os
  `mutate` internos virando savepoints: um único commit cifrado no fim. Sem isso o custo de fsync por
  lançamento dominava a semeadura. Os 30 000 lançamentos entram pelo `createMany` do próprio serviço
  (o lote que a materialização de recorrências usa); o resto passa pelos `create` normais.
- **Conclusões espalhadas.** As tarefas são concluídas com um relógio injetado na data do prazo, para
  que `task_completions` fique distribuído pelos cinco anos como numa base real, em vez de amontoar
  19 000 conclusões no dia da semeadura.
- **Aquecimento e repetições.** Cada leitura tem aquecimento fora dos percentis e amostras
  cronometradas: 8 de aquecimento e 40 leituras por cartão e por cenário; a Início inteira usa 50
  passagens com as quinze leituras em sequência; a busca usa 10 de aquecimento e 50 por variante.
- **Percentis** por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha.
- **Diagnóstico.** Um bloco extra (20 repetições, fora das metas) mede as peças isoladas do caminho
  — os `select` completos de tarefas e lançamentos, as consultas de cada cartão, as peças do resumo
  do dia e da semana — e imprime o `EXPLAIN QUERY PLAN` das consultas que decidem o custo.

### 2.1 Conjunto semeado (9.6)

| Item           | Composição                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Janela         | 5 anos (2022 a 2026), ancorada no dia da execução; o ano corrente fica parcial                                                                                       |
| Diário         | **1 800 dias** (`journal_days`), um por dia, cada um com a nota aberta pelo domínio; **80%** com humor 1–5, **45** com estrela e destaque                            |
| Revisões       | **260** semanas concluídas (da semana −2 até −261), com as quatro respostas e o destaque; a semana passada fica pendente                                             |
| Tarefas        | **20 080**: 20 000 pessoais/de projeto, prazo espalhado de −5 anos a +60 dias, 6 áreas, 60% em 30 projetos; **80** na cúpula. **19 040** concluídas na data do prazo |
| Lançamentos    | **30 000** em 5 anos, 10% receitas, 90% despesas em 10 categorias, 2 contas (conta corrente e cartão), orçamento mensal por categoria                                |
| Documentos     | **52 907** no índice de busca (tarefas, lançamentos, notas do diário e das revisões, eventos, metas, hábitos, projetos, pessoas, sonhos e viagens)                   |
| Eventos        | **500** ao longo dos 5 anos, calendário padrão visível                                                                                                               |
| Metas          | **40** numéricas manuais, 30 com 6 check-ins e 10 com 2                                                                                                              |
| Hábitos        | **12** diários com **7 200** marcações espalhadas pelos 5 anos                                                                                                       |
| Sonhos         | **60** no quadro principal, **20** realizados em datas diferentes                                                                                                    |
| Viagens        | **40** com duas paradas cada, datas passadas e futuras, área associada                                                                                               |
| Pessoas        | **40** com área                                                                                                                                                      |
| Projetos       | **31**: 30 na cúpula pessoal e **1** na cúpula "Família"                                                                                                             |
| Cúpula         | "Família" com **outro membro** (`editor`) e o projeto compartilhado com 80 tarefas                                                                                   |
| Áreas e Roda   | as **6** áreas do `setup`; **24 meses** de notas da Roda da Vida em duas áreas                                                                                       |
| Frases e clima | **5** frases próprias; cidade de São Paulo nos Ajustes e uma leitura de clima para encher o cache                                                                    |

O script confere o conjunto no fim: 20 080 tarefas, 30 000 lançamentos, 1 800 dias de diário,
260 revisões e 52 907 documentos de busca.

### 2.2 Custo da semeadura

Rodada A: **698,9 s** no total; rodada B: **715,9 s**. As 20 000 tarefas custam ~13 ms cada (~270 s)
porque o `create` e o `complete` gravam atividade, revisão e índice de busca além da linha. Os 30 000
lançamentos custam ~11 ms cada (~340 s) pelo `createMany` em lotes de 500. O diário custa 24 s, as 260
revisões 43 s e os 7 200 registros de hábito 16 s. É o custo de criar o conjunto pela API, registrado e
não escondido; ele fica fora dos números das metas.

## 3. Resultados (rodada A)

### 3.1 Início inteira — soma das quinze leituras (meta p95 < 150 ms)

| Leitura             | n   | p50 (ms)  | p95 (ms)  | máx (ms)  |
| ------------------- | --- | --------- | --------- | --------- |
| finanças do mês     | 40  | 2,24      | 2,70      | 5,94      |
| metas em andamento  | 40  | 1,68      | 1,95      | 4,28      |
| foco da semana      | 40  | 0,41      | 0,56      | 1,04      |
| diário de hoje      | 40  | 0,17      | 0,22      | 0,39      |
| frase do dia        | 40  | 0,32      | 0,47      | 0,62      |
| clima com cache     | 40  | 0,10      | 0,25      | 0,29      |
| agenda de hoje      | 40  | 6,47      | 8,00      | 8,22      |
| tarefas de hoje     | 40  | 14,12     | 14,45     | 15,32     |
| hábitos de hoje     | 40  | 0,75      | 0,97      | 1,60      |
| projetos            | 40  | 18,58     | 20,52     | 23,12     |
| pessoas             | 40  | 0,44      | 0,73      | 0,98      |
| viagem              | 40  | 1,53      | 2,05      | 2,22      |
| sonho do dia        | 40  | 1,57      | 2,41      | 2,98      |
| lembretes           | 40  | 0,15      | 0,21      | 0,23      |
| revisão pendente    | 40  | 0,20      | 0,36      | 0,39      |
| **soma das quinze** | 50  | **50,32** | **58,54** | **68,67** |

**Meta:** p95 < 150 ms — **passou** com folga de 2,6×. A soma em sequência (50,32 ms p50) fica perto
da soma dos p50 de cada cartão (~48,7 ms), então o passe inteiro não tem custo escondido além das
próprias leituras.

### 3.2 Diário do dia — `journal.summary` (meta p95 < 50 ms)

| Variante                                            | n   | p50 (ms) | p95 (ms) | máx (ms) |
| --------------------------------------------------- | --- | -------- | -------- | -------- |
| resumo do dia com agenda, tarefas, hábitos e gastos | 40  | 5,26     | **5,97** | 7,02     |

**Meta:** p95 < 50 ms — **passou** com folga de 8,4×.

### 3.3 Revisão semanal — `weeklyReviews.summary` (meta p95 < 80 ms)

| Variante                                      | n   | p50 (ms) | p95 (ms)  | máx (ms) |
| --------------------------------------------- | --- | -------- | --------- | -------- |
| resumo da semana com números, dinheiro e foco | 40  | 57,43    | **60,01** | 63,36    |

**Meta:** p95 < 80 ms — **passou** com folga de 1,3×. O custo é dominado pelos dois recortes de
"tarefas atrasadas" (semana e semana anterior), calculados numa varredura só (5.3).

### 3.4 "Meu ano" — `yearSummary.read` (meta p95 < 300 ms)

| Variante                     | n   | p50 (ms) | p95 (ms)  | máx (ms) |
| ---------------------------- | --- | -------- | --------- | -------- |
| ano corrente (2026, parcial) | 40  | 34,17    | 47,56     | 47,72    |
| ano fechado (2025)           | 40  | 34,14    | **38,04** | 45,05    |

**Meta:** p95 < 300 ms — **passou** com folga de 6,3× (pior das duas leituras). As consultas são
agregadas por área, mês e categoria; o que cresce com o volume é o número de linhas agregadas, não o
número de idas ao banco.

### 3.5 Painel por área — `lifeAreaPanel.read` (meta p95 < 100 ms)

| Variante                                          | n   | p50 (ms) | p95 (ms)  | máx (ms) |
| ------------------------------------------------- | --- | -------- | --------- | -------- |
| painel com projetos, tarefas, metas, notas e roda | 40  | 19,81    | **25,45** | 27,77    |

**Meta:** p95 < 100 ms — **passou** com folga de 3,9×.

### 3.6 Busca com filtros — `search.query` (meta p95 < 100 ms)

| Variante                        | n   | p50 (ms) | p95 (ms)  | máx (ms) |
| ------------------------------- | --- | -------- | --------- | -------- |
| termo livre (reunião)           | 50  | 5,90     | 7,01      | 7,20     |
| termo livre (mercado)           | 50  | 0,10     | 0,16      | 0,22     |
| termo do diário                 | 50  | 5,68     | 7,32      | 7,95     |
| filtro por área                 | 50  | 17,82    | 20,16     | 20,67    |
| filtro por data do ano corrente | 50  | 0,10     | 0,19      | 0,22     |
| escopo pessoal                  | 50  | 5,70     | 6,27      | 6,66     |
| escopo da cúpula                | 50  | 23,92    | **28,17** | 37,13    |
| área e data juntas              | 50  | 17,24    | 23,64     | 27,48    |
| um tipo só (paleta)             | 50  | 6,23     | 6,92      | 7,98     |

**Meta:** p95 < 100 ms — **passou** em todas as variantes (pior p95: 28,17 ms, folga de 3,5×). O
filtro de área e o de cúpula são os mais caros porque ainda leem o papel e a área de cada resultado;
o que a correção 5.1 garante é que isso é uma consulta por tipo, não uma por resultado.

## 4. Atendimento das metas

| Meta (9.6, pista M)              | Rodada A | Rodada B | Veredito                  |
| -------------------------------- | -------- | -------- | ------------------------- |
| Início inteira, < 150 ms p95     | 58,54 ms | 56,13 ms | **passou** (2,6× no pior) |
| `journal.summary`, < 50 ms p95   | 5,97 ms  | 5,90 ms  | **passou** (8,4× no pior) |
| `weeklyReviews.summary`, < 80 ms | 60,01 ms | 62,18 ms | **passou** (1,3× no pior) |
| `yearSummary.read`, < 300 ms     | 47,56 ms | 36,07 ms | **passou** (6,3×)         |
| `lifeAreaPanel.read`, < 100 ms   | 25,45 ms | 26,24 ms | **passou** (3,8×)         |
| `search` com filtros, < 100 ms   | 28,17 ms | 27,50 ms | **passou** (3,5×)         |

O conjunto semeado foi conferido nas duas rodadas pelo próprio script: 20 080 tarefas, 30 000
lançamentos, 1 800 dias de diário, 260 revisões e 52 907 documentos de busca.

## 5. Correções (antes e depois)

### 5.1 B11 — busca: uma consulta por tipo, sem reavaliar entre rodadas

**Antes:** cada resultado pagava de 1 a 4 consultas (visibilidade por tipo, área, `updatedAt`,
`special`) e, quando a busca filtrada precisava de mais resultados, o laço dobrava o `fetchLimit` e
reavaliava todos os hits da rodada anterior: com o `limit` de 20 da paleta, 20 → 40 → 80 → 100, até
~240 avaliações × 3–6 consultas.

**Correção, em `packages/domain/src/services/search.ts`:** os hits novos de cada rodada são agrupados
por tipo e resolvidos em bloco com `inArray` (linhas da entidade, páginas vivas, papel na cúpula,
área do projeto, `special` e o dia da ocorrência). O mapa de resultados já conferidos é preservado
entre as rodadas, então uma segunda rodada custa só a consulta do índice; nada é recalculado.

**Depois:** o teste conta as preparações do driver: **11 consultas** tanto para 3 quanto para 50
resultados, e a segunda rodada acrescenta **1** consulta, a do índice. A busca filtrada fecha em
28,17 ms de p95 (rodada A), contra ~100 ms de teto.

**Testes:** `o número de consultas não cresce com o número de resultados` e `não reavalia os
resultados já conferidos a cada rodada` (`search-batch.test.ts`). As mutações que provaram o
vermelho: trocar o `special` em lote por uma consulta por página (152 × 11 preparações) e refazer
todos os hits a cada rodada (a diferença vira 2, não 1).

### 5.2 B19 — foco da semana com o papel do usuário na resposta

**Antes:** o cartão de foco fazia um `GET /projects/:id` por linha e um `GET /cupolas` para descobrir
o papel, até cinco pedidos por carga da Início.

**Correção:** o contrato `focusSchema` ganhou `myRole` (`cupolaRoleSchema.nullable()`); o serviço
`taskFocus.list`/`mark` devolve o papel do usuário na cúpula do projeto da tarefa (nulo na tarefa
pessoal) com uma leitura em lote por projeto (`projectRolesOf`, também usada pelo foco que sobra na
revisão); a rota repassa; o `fake-api` calcula o papel da mesma forma; o cartão usa `item.myRole` e
não consulta projeto nem cúpula.

**Testes:** `traz o papel do usuário no projeto, ou nulo na tarefa sem projeto` (contrato),
`tarefa sem projeto vem sem papel` e `tarefa de projeto de cúpula traz o papel de cada membro`
(domínio), `devolve o papel do usuário em cada tarefa em foco` (rota) e `o papel vem na resposta do
foco, sem um GET de projeto por linha` (tela, com o cartão do leitor existente). Três mutações
confirmaram o vermelho: `myRole: null` no serviço, `reader = false` no cartão e o `useProject` por
linha de volta.

### 5.3 Revisão semanal: duas varreduras de atrasadas viraram uma

**Antes:** `weekNumbers` carregava **todas** as tarefas com prazo antes do fim da semana (~19 000
linhas) e mandava esses ids num `inArray` para `task_completions`, duas vezes (semana e semana
anterior). A primeira medição, com as conclusões amontoadas no dia da semeadura, marcou 506 ms de p95.

**Causa:** o custo era o volume de linhas lidas e o `inArray` com 19 000 parâmetros. O índice parcial
de `tasks` por prazo só cobre tarefas abertas, e a consulta inclui concluídas.

**Correção, em `weekly-reviews.ts`:** a contagem virou `NOT EXISTS` no SQL — uma varredura das
tarefas do usuário com a subconsulta por `(user_id, task_id)`, que o índice único de
`task_completions` atende. O resumo monta as duas semanas (atual e anterior) numa consulta só, com
dois `sum(case …)` e as duas subconsultas, e passa os totais para `weekNumbers`/`previousNumbers`.
`tasksDone` virou `count(distinct task_id)`.

**Depois:** o caminho anterior custa 89,29 ms de p50 e o `NOT EXISTS` 27,40 ms; o resumo da semana
fechou em 60,01 ms de p95 (rodada A).

**Testes:** a suíte existente de `weekly-reviews.test.ts` (30 testes) cobre atrasadas, semana anterior
e o resumo; a mudança é de consulta, não de resultado.

### 5.4 Diário do dia: o resumo não junta mais as conclusões com as tarefas

**Antes:** `journal.summary` fazia `task_completions` com `inner join` em `tasks` para trazer o
título. Quando um dia concentra muitas conclusões (a semeadura antiga amontoava 19 000 no mesmo dia),
o join custava 32 ms; com o histórico espalhado, a peça custa ~4 ms, mas o join continua proporcional
ao volume do dia.

**Correção, em `journal.ts`:** a leitura pega só `(task_id, id)` das conclusões do dia (ordenadas),
deduplica os ids e busca os títulos com `inArray` nas tarefas vivas. O resultado é o mesmo, inclusive
a ordem e a exclusão de tarefa apagada, e o custo não cresce com o número de conclusões do dia.

**Depois:** 3,77 ms sem o join contra 3,92 ms com ele na peça; o resumo do dia fechou em 5,97 ms de
p95 (rodada A), contra 78,56 ms da primeira medição com o dia artificialmente cheio.

**Testes:** `traz as tarefas concluídas no dia, sem as de outro dia` e os demais testes de
`journal.summary` seguem verdes.

### 5.5 Painel por área: progresso dos projetos agregado no SQL

**Antes:** o painel lia todas as tarefas de primeiro nível dos projetos da área (milhares de linhas)
para calcular o percentual em JS. O painel marcava 150,88 ms de p95 na primeira medição.

**Correção, em `life-area-panel.ts`:** o progresso virou um `group by project_id, status` com as
mesmas regras de `projectProgress` (primeiro nível, sem recorrência, sem cancelada): `done / (done +
open)`; sem tarefas contáveis, o manual ou 0.

**Depois:** 25,45 ms de p95 (rodada A); as peças do diagnóstico mostram `goals.list` 1,72 ms,
`habits.list` 0,24 ms, `people.list` 1,32 ms e `trips.list` 2,20 ms, e o restante é a leitura das
tarefas abertas, das notas e da roda.

**Testes:** `life-area-panel.test.ts` (14 testes), incluindo o percentual de 40% e a área alheia.

### 5.6 Finanças do mês: o cartão não paga mais a visão geral inteira

**Antes:** `home.finance` chamava `financeReports.overview`, que soma o movimento de **todo** o
histórico das contas para fechar o patrimônio — 31,54 ms dos 41,89 ms do cartão.

**Correção, em `home.ts`:** o cartão passou a ler só o que mostra: uma conta existente, o gasto do mês
(uma soma indexada por dia), o orçamento do mês pelo `financeBudgets.month` (1,64 ms), as três
categorias mais perto do limite e os próximos vencimentos — lançamentos planejados em 7 dias mais as
ocorrências das recorrências ainda não materializadas, com a mesma ordenação e o mesmo recorte de 3
da visão geral.

**Depois:** 2,34 ms de p50 (3,20 ms de p95), contra 41,89/55,94 ms da primeira medição.

**Testes:** `apps/server/src/routes/home.test.ts` (sem conta 204; gasto do mês e listas curtas) e
`services.test.ts`, ambos verdes.

## 6. Diagnóstico (20 repetições, fora das metas)

Rodada A, sobre o conjunto de 20 080 tarefas e 30 000 lançamentos.

| Peça isolada                                              | p50 (ms) | p95 (ms) |
| --------------------------------------------------------- | -------- | -------- |
| SQL: select completo das 20 000 tarefas                   | 98,13    | 120,27   |
| SQL: select completo dos 30 000 lançamentos               | 149,60   | 179,41   |
| SQL: select completo dos 1 800 dias de diário             | 4,18     | 6,15     |
| completions da semana (range)                             | 4,21     | 6,29     |
| tarefas atrasadas, linhas + `inArray` (caminho anterior)  | 89,29    | 97,04    |
| tarefas atrasadas, `count` com `NOT EXISTS`               | 27,40    | 33,16    |
| completions do dia (range)                                | 3,77     | 4,49     |
| completions do dia com join de tarefas (caminho anterior) | 3,92     | 5,88     |
| eventos do dia (`agenda.feed` só events)                  | 0,38     | 0,81     |
| hábitos marcados no dia (join)                            | 0,10     | 0,13     |
| gastos do dia                                             | 0,09     | 0,16     |
| viagens começando ou terminando no dia                    | 0,11     | 0,13     |
| sonhos realizados no dia                                  | 0,11     | 0,18     |
| `reports.overview`                                        | 31,54    | 33,93    |
| `budgets.month`                                           | 1,64     | 2,13     |
| `home.finance`                                            | 2,34     | 3,20     |
| `goals.list`                                              | 1,72     | 3,50     |
| `home.goals`                                              | 1,74     | 2,66     |
| `habits.list`                                             | 0,24     | 0,27     |
| `people.list` da área                                     | 1,32     | 2,07     |
| `trips.list` da área                                      | 2,20     | 2,68     |
| `lifeAreaPanel.read`                                      | 20,07    | 29,08    |
| `journal.summary`                                         | 5,62     | 8,32     |
| `weeklyReviews.summary`                                   | 61,55    | 67,48    |

**O que os números mostram:**

1. **O volume de linhas é o custo, não o índice.** O select completo das 20 000 tarefas custa 98 ms
   e o dos 30 000 lançamentos 150 ms: é o preço de decifrar todas as linhas. Todas as consultas das
   metas são recortes indexados (dia, semana, área, mês); nenhuma delas lê a tabela inteira, e o
   diagnóstico confirma com os planos.
2. **Os planos são os do contrato.** Tarefas abertas: `SEARCH tasks USING INDEX tasks_open_idx
(user_id=?)`; tarefas por prazo: o índice parcial `tasks_due_date_idx`; lançamentos e diário por dia:
   `finance_transactions_list_idx` e `journal_days_day_uq`; revisões por ano: `weekly_reviews_week_uq`.
3. **A busca ficou constante.** A correção 5.1 tira o custo por resultado; o que sobra é a consulta do
   índice FTS e uma consulta por tipo presente nos hits, com o papel e a área em lote.
4. **A Início soma o que a tela soma.** O p50 da soma (50,32 ms) é praticamente a soma dos p50 dos
   cartões; as leituras mais caras são projetos (20,52), tarefas (14,45) e agenda (8,00).

## 7. O que ficou de fora

- **Nenhum índice novo e nenhuma migração.** O `EXPLAIN` mostra os índices das fases anteriores
  servindo todas as consultas. `task_completions` não tem índice por `completed_at`, mas o recorte da
  semana e do dia custa 4 a 6 ms com a carga do contrato; o que estourava era o caminho de linhas +
  `inArray`, corrigido na consulta (5.3).
- **Rotas HTTP.** A 9.6 pede a medição pelo serviço; a rota acrescentaria sessão, CSRF, `Origin` e
  serialização, mas não muda o comportamento medido. O custo de HTTP das fases 6 a 9 fica como
  referência (1 a 5 ms no p95).
- **Agenda, projetos e tarefas de hoje.** São os três cartões mais caros da Início (20,52, 14,45 e
  8,00 ms de p95 de projetos, tarefas e agenda, nessa ordem) e vivem em `services/projects.ts`,
  `services/tasks.ts` e `services/agenda.ts`, fora dos arquivos desta pista. A meta passou com folga;
  se outra pista mexer neles, vale aplicar o mesmo padrão de agregação no SQL (5.3 e 5.5).
- **O `reports.overview` continua no domínio.** O cartão deixou de usá-lo, mas a visão geral de
  Finanças segue existindo para a tela de Finanças; ela não entra em nenhuma meta desta pista.
- **Clima, frases e exportação PNG.** O clima medido é o cache quente com o cliente falso; a busca de
  cidade e a atualização de 1 h são da pista B4 e dos testes de segurança. A exportação do "Meu ano"
  é canvas no navegador e fica no e2e.
- **Os cartões escondidos não consultam.** O script mede os quinze visíveis; a Início esconde cartão
  vazio e cartão desligado, então a tela real pode pagar menos que a soma medida.

## 8. Como reproduzir

```sh
npm run bench:today                        # semeia (~12 min), mede em processo novo e apaga o cofre
node scripts/bench-today.ts inicio         # um cenário: inicio|diario|revisao|ano|area|busca|diagnostico
CUPULA_BENCH_DIR=/caminho/cofre node scripts/bench-today.ts busca
npx vitest run packages/domain apps/server apps/web/src/pages/home
npx tsc -p tsconfig.json --noEmit
npx tsc -p tsconfig.web.json --noEmit
npx prettier --check scripts/bench-today.ts docs/medicoes/fase-10.md
npx eslint scripts/bench-today.ts
```

Cada execução completa cria o cofre temporário, semeia, mede em processo novo e apaga a pasta; não usa
`data/`, não abre porta e não toca a rede (o `fetch` fica bloqueado). Com `CUPULA_BENCH_DIR`, o cofre é
mantido e a semeadura é pulada quando já há 20 000 tarefas, para repetir um cenário depois de uma
correção.

A verificação desta pista rodou `npx vitest run packages/domain apps/server apps/web/src/pages/home`
(268 arquivos, 3 921 testes), os dois `tsc`, `prettier` e `eslint`; tudo verde.
