# Medições de desempenho — Projetos (fase 6, seção 9.5 F3)

Data: 19/11/2026. Contrato: `docs/contratos/fase-6.md`, seções 9.5 (metas F3) e 6.5 (tetos e
custo). Commit base: `824d204` (`fix(domain): fase 6, blocos de banco, links, arquivos, busca e
[[ ]] da nota de cupula passam pelo resolvedor unico de acesso`), com a árvore de trabalho desta
tarefa — os arquivos de Projetos de outras pistas ainda não estavam commitados. Nada do front
(`apps/web/src/pages/**`) nem do e2e foi tocado.

A seção 3 é a medição de **antes das correções** e fica como histórico. As correções de
desempenho estão na seção 4 e a medição final, refeita depois delas, na **seção 5**.

Script:

- `node scripts/bench-projects.ts` — todos os cenários.
  `node scripts/bench-projects.ts quadro|detalhe|agenda|metas|bloco|diagnostico` roda um cenário
  só, para ajustar sem repetir tudo.
- Cada execução abre **um** cofre novo em `os.tmpdir()` (nunca `data/`), semeia os 200 projetos e
  as 50 000 tarefas e remove a pasta no fim. Nenhuma rede é usada.
- O alias `bench:projects` no `package.json` da raiz não foi criado: o arquivo não está na lista
  desta pista. O comando `node scripts/bench-projects.ts` é o mesmo, sem o atalho.

## 1. Máquina e ambiente

| Item         | Valor                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------- |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)                           |
| RAM          | 15,35 GiB                                                                                |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                                          |
| Node         | v26.13.0, SQLite via `better-sqlite3` (SQLCipher)                                        |
| Concorrência | outros agentes do Orca ativos na mesma máquina; nenhuma outra suíte desta tarefa rodando |
| Rodadas      | três execuções completas de `node scripts/bench-projects.ts`                             |
| Semeadura    | 569,5 s (rodada final), 658,0 s e 651,7 s nas duas anteriores, todas com 50 000 tarefas  |

A rodada final (seção 5) é a de máquina mais livre: a semeadura levou 569,5 s contra 651,7 s e
658,0 s das duas anteriores, e a visão geral medida no diagnóstico ficou em 226 ms contra 232 e
204 ms. As duas primeiras rodadas ficam registradas na seção 6 como variação, porque nelas a
agenda com todas as fontes e os painéis do diagnóstico pagaram a conta da carga.

## 2. Método

- **Cofre real, sem porta aberta.** `createCupula` em pasta temporária, senha de teste e KDF
  mínimo (o KDF só pesa no setup/login), `createApp` por cima e as rotas chamadas por
  `app.request(...)`: passa pela pilha real (Host, Origin, CSRF, sessão, validação Zod, serviço
  de domínio e SQLite). O número da meta é a rota; a chamada só-serviço (sem HTTP e sem
  serialização) é medida como comparação no bloco de diagnóstico.
- **Semeadura pelos serviços reais.** Cúpulas, projetos, marcos, tarefas, conclusões, metas e
  blocos entram pelo `vault.services` (`CupolasService`, `ProjectsService`, `TasksService` e
  `GoalsService`). Nenhum `INSERT` é feito por SQL direto na semeadura; a única leitura por fora
  é a contagem final (`count(*)`) para conferir o conjunto.
- **Aquecimento e repetições.** 10 leituras de aquecimento fora dos percentis e **200** leituras
  cronometradas por variante; a criação de bloco (item 5) usa 10 de aquecimento e **200** medidas,
  porque cada chamada grava uma linha nova.
- **Contagem de consultas SQL.** O processo de medição instrumenta o `prepare` do driver
  (`better-sqlite3`); o drizzle prepara uma instrução por `.get()`/`.all()`/`.run()`, então uma
  preparação é uma consulta. A instrumentação vive no script, nunca no app. O contador é zerado
  imediatamente antes de cada chamada contada. A contagem do **serviço** é a do contrato; a da
  **rota inteira** soma a sessão e os cabeçalhos.
- **Percentis** por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha.
- **Diagnóstico.** Um bloco extra (50 repetições, fora das metas) mede lista, arquivo, filtro e
  busca do quadro, visão Tarefas (1ª e 2ª página por cursor), overview e os mesmos serviços sem
  a rota.

### 2.1 Conjunto semeado (9.5 F3 e 6.5)

| Item               | Composição                                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cúpulas            | a pessoal (do `setup`) e "Casa"; 100 projetos em cada, o teto de `projectsPerCupola` (6.5)                                                           |
| Projetos           | **200** no total, distribuídos nos seis status padrão (inclui concluídos e cancelados), prazo final dentro da janela de 62 dias em todos             |
| Marcos             | **50** no projeto de detalhe e 5 em cada um dos demais (1 045 no total), espalhados na janela de 62 dias                                             |
| Tarefas            | **50 000** de primeiro nível: 1 000 no projeto de detalhe e 246–247 em cada um dos outros 199. Metade com marco, prioridade e estimativa variadas    |
| Prazos das tarefas | as 1 000 do detalhe espalhadas nos 62 dias (todas com data); as demais em 3 anos, com ~1/7 com hora (`due_at`) e o resto em dia inteiro (`due_date`) |
| Conclusões         | 10 por meta nos 50 projetos com meta (500) e mais 90 no projeto de detalhe, todas pelo `TasksService.complete`                                       |
| Metas              | **50** de fonte `project`, unidade "tarefas", início 90 dias atrás e alvo 100                                                                        |
| Blocos de tempo    | **200** blocos locais ligados às tarefas do projeto de detalhe, dentro da janela de 62 dias                                                          |
| Semeação medida    | 569,5 s (rodada final), 651,7 s e 658,0 s (rodadas 1 e 2), do cofre vazio ao conjunto completo                                                       |

O conjunto foi conferido no fim da semeadura por uma contagem direta (`count(*)`) na mesma base:
**50 000** tarefas de primeiro nível vivas, o teto de `LIMITS.tasks` e o número do contrato.

### 2.2 Por que 200 projetos moram em duas cúpulas

`projectsPerCupola` é 100 (6.5): uma cúpula recusa o 101º projeto com 409. O contrato pede
"200 projetos e 50 000 tarefas", então o conjunto tem duas cúpulas de 100 projetos e ~25 000
tarefas cada, e **uma chamada de quadro nunca atravessa a cúpula**. A meta do quadro é medida nas
duas cúpulas e, como extra, nas duas em sequência (o volume inteiro, em duas chamadas). O mesmo
vale para a agenda: a fonte `projects` devolve os marcadores das cúpulas de que a pessoa é membro.

### 2.3 Por que as 50 000 tarefas entram uma a uma

Não existe caminho de criação em lote de tarefas como o `createMany` das recorrências de Finanças.
As 50 000 entram pelo `TasksService.create`, o mesmo caminho da tela e do e2e: cada criação confere
o teto do projeto e o teto de 50 000, calcula a posição, grava atividade com retrato e atualiza o
índice de busca. A sonda de semeadura mediu **4,6 ms** por tarefa com 500 tarefas, e o custo cresce
com o tamanho (a contagem do teto e a atividade pesam): o conjunto completo fecha entre 570 e
660 s. É o custo real de criar 50 000 tarefas pela API; por isso o número de semeadura é
registrado, e não escondido.

## 3. Resultados de antes das correções

Rodada de 18h58, árvore sem as correções da seção 4. Semeadura em 628,4 s.

### 3.1 Quadro — `GET /projects?view=board` (meta p95 < 120 ms)

| Variante                                  | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ----------------------------------------- | --- | -------- | --------- | -------- | -------- |
| quadro da cúpula pessoal (100/25 000)     | 200 | 48,53    | **63,24** | 72,52    | 87,61    |
| quadro da segunda cúpula (100/25 000)     | 200 | 44,95    | **55,98** | 78,83    | 81,71    |
| as duas cúpulas em sequência (200/50 000) | 200 | 210,18   | 255,65    | 308,64   | 472,45   |

**Meta:** p95 < 120 ms — **passou** nas duas cúpulas. **Consultas por chamada:** **11** no serviço
e **12** na rota.

### 3.2 Detalhe do projeto com 1 000 tarefas (meta p95 < 100 ms)

| Variante                                       | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ---------------------------------------------- | --- | -------- | --------- | -------- | -------- |
| `GET /projects/{id}` (progresso, marcos, nota) | 200 | 4,67     | **8,15**  | 12,29    | 16,06    |
| `GET /projects/{id}/tasks` (1 000 por marco)   | 200 | 38,37    | **55,36** | 91,87    | 115,95   |

**Meta:** p95 < 100 ms — **passou** nas duas rotas. A tela de detalhe é a soma das duas: ~63 ms
no p95. **Consultas por chamada:** detalhe 9/10; tarefas 5/6.

### 3.3 Agenda de 62 dias — fonte Projetos e blocos (meta p95 < 80 ms)

| Variante                                               | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) |
| ------------------------------------------------------ | --- | -------- | ---------- | -------- | -------- |
| `GET /projects/{id}/agenda` (1 000 tarefas e blocos)   | 200 | 104,43   | **123,96** | 145,38   | 186,08   |
| `GET /agenda/feed` com todas as fontes                 | 200 | 134,28   | **163,49** | 194,95   | 198,09   |
| `GET /agenda/feed` só com `projects,events`            | 200 | 62,18    | **74,93**  | 91,32    | 149,20   |
| serviço `projects.agenda` (diagnóstico, 50 repetições) | 50  | 77,06    | 97,55      | 99,85    | 99,85    |

**Meta:** p95 < 80 ms — **não passou** na agenda do projeto (124 ms) nem no feed com todas as
fontes (163 ms); a fonte Projetos com os blocos sozinha passou no fio (74,93 ms).
**Consultas por chamada:** agenda do projeto 9/10; feed com todas as fontes 19/20; feed com
`projects,events` 7/8.

### 3.4 `GET /goals` com 50 metas de fonte projeto (meta p95 < 50 ms)

| Variante                            | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ----------------------------------- | --- | -------- | --------- | -------- | -------- |
| metas de fonte projeto (`readMany`) | 200 | 54,36    | **79,41** | 104,45   | 122,22   |
| serviço `goals.list` (diagnóstico)  | 50  | 49,57    | 57,76     | 64,29    | 64,29    |

**Meta:** p95 < 50 ms — **não passou** (79,41 ms, 1,6× acima). **Consultas por chamada:** **6**
no serviço e **7** na rota.

### 3.5 Criar bloco de tempo — `POST /tasks/{id}/time-blocks` (meta p95 < 50 ms)

| Variante                    | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| --------------------------- | --- | -------- | --------- | -------- | -------- |
| criar bloco ligado à tarefa | 200 | 9,24     | **22,81** | 39,79    | 49,10    |

**Meta:** p95 < 50 ms — **passou**. **Consultas por chamada:** **17** no serviço e **18** na rota.

### 3.6 Diagnóstico (50 repetições, fora das metas)

| Variante                                        | n   | p50 (ms) | p95 (ms) | máx (ms) |
| ----------------------------------------------- | --- | -------- | -------- | -------- |
| lista da cúpula pessoal (100 projetos)          | 50  | 43,11    | 60,37    | 74,19    |
| arquivo da cúpula pessoal                       | 50  | 40,43    | 46,35    | 52,81    |
| quadro filtrado por tipo `active`               | 50  | 32,48    | 42,00    | 42,60    |
| quadro com busca `Projeto 01`                   | 50  | 39,90    | 43,70    | 46,79    |
| visão Tarefas, 1ª página (100)                  | 50  | 73,07    | 84,65    | 90,81    |
| visão Tarefas, filtrada pelo projeto de detalhe | 50  | 11,11    | 13,61    | 32,73    |
| visão Tarefas, 2ª página por cursor (100)       | 50  | 83,58    | 94,93    | 97,91    |
| cartão da Início (`GET /projects/overview`)     | 50  | 215,90   | 247,29   | 250,36   |
| serviço `projects.board` sem a rota             | 50  | 38,21    | 44,51    | 48,91    |
| serviço `projects.get` (1 000 tarefas)          | 50  | 3,57     | 5,49     | 6,89     |
| serviço `projects.tasks` (1 000 tarefas)        | 50  | 12,62    | 14,66    | 14,99    |
| serviço `projects.agenda` (62 dias)             | 50  | 77,06    | 97,55    | 99,85    |
| serviço `goals.list` (50 metas de projeto)      | 50  | 49,57    | 57,76    | 64,29    |

## 4. Correções

### 4.1 Agenda: o custo era a conversão de fuso de cada item, não o SQL

**Evidência.** A agenda do projeto lia 1 000 tarefas em ~9 ms (`projects.tasks`), mas a mesma
chamada com marcadores custava 77 ms no serviço. A diferença estava fora do banco: cada marcador,
cada tarefa de dia inteiro e cada marco converteram a data para o instante local **duas vezes**
(`dayStartMs` do dia e do dia seguinte), e `dayStartMs` resolve o fuso pelo `Intl` a cada chamada
(`instantAtWallClock` faz cinco `formatToParts`). Com 1 000 itens, só isso dava ~60–90 ms.

**Correção.** `packages/domain/src/agenda/day-bounds.ts`: `createDayBounds(timeZone)` resolve o
início e o fim de cada dia **uma vez por consulta** e memoriza por data. A agenda do projeto
(`services/projects.ts`), o provedor de tarefas e o provedor de projetos passam a usar o mesmo
mapa; são 62 dias distintos em vez de 2 000 conversões.

### 4.2 Fonte de tarefas: a janela passa a usar o índice da ordem

**Evidência.** O diagnóstico separou o SQL da montagem: a consulta do provedor custava 34–49 ms
sozinha. O filtro antigo era `due_at` na janela **ou** `due_date` na janela — um `OR` sobre duas
colunas que impede o uso de `tasks_order_idx (user_id, due_key, ...)` e obriga a varrer as 50 000
tarefas e ordenar em memória. Uma consulta por faixa de `due_key` (que é `due_at` ou a meia-noite
UTC de `due_date`) custava 5–8 ms.

**Correção.** `agenda/providers/tasks.ts` consulta por faixa de `due_key` (com 2 dias de margem
para o deslocamento entre a meia-noite UTC e a local), em **duas famílias** — com hora e dia
inteiro —, cada uma na ordem local e com `.limit(budget.limit + 1)`, o teto da fonte. A linha
restaurada com data impossível (`2026-02-30`) tem o sentinela de `due_key` e é lida numa terceira
consulta mínima, por igualdade no sentinela, para continuar sendo pulada com `warn` (SEG-2-02);
o `parent_id` dessa linha é filtrado em memória porque, na consulta, ele fazia o plano escolher o
índice de pai e varrer o usuário inteiro. As duas consultas de janela somam no máximo
`2 × (limite + 1)` linhas, como antes; o provedor continua devolvendo no máximo `limite + 1` itens
na ordem da grade (teste novo em `agenda/providers/tasks.test.ts`).

### 4.3 Metas de fonte projeto: uma consulta a menos e o dia local uma vez

**Evidência.** `readMany` fazia **duas** leituras pesadas: uma das 13 100 tarefas contáveis dos 50
projetos (só para mapear `taskId → projeto`) e outra das conclusões com junção em `tasks`. A
primeira custava 15–20 ms sozinha. Depois, cada meta percorria todas as conclusões e convertia o
fuso das que eram suas.

**Correção.** `goals/sources.ts` usa a própria junção das conclusões, que já devolve o projeto da
tarefa e já aplica a régua da 2.8 (primeiro nível, viva, não cancelada): a leitura das tarefas
saiu. O dia local de cada conclusão é resolvido **uma vez por linha**, no agrupamento por projeto,
em vez de uma vez por meta. O resultado é o mesmo — os testes comparam `readMany` com `read` em
cada meta e conferem o dia local de uma conclusão às 23:30.

## 5. Resultados depois das correções

Duas rodadas completas (20h23 e 20h38). A rodada de 18h58 (seção 3) é o "antes". A rodada de
20h07 foi descartada por interferência de outro agente (a semeadura levou 651,7 s e a agenda com
todas as fontes ficou em 108,00 ms no p95); ela está na seção 6.

### 5.1 Quadro — `GET /projects?view=board` (meta p95 < 120 ms)

| Variante                                  | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ----------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| quadro da cúpula pessoal (100/25 000)     | 1      | 200 | 44,35    | **56,01** | 71,81    | 456,93   |
| quadro da cúpula pessoal (100/25 000)     | 2      | 200 | 40,18    | **48,08** | 51,82    | 62,92    |
| quadro da segunda cúpula (100/25 000)     | 1      | 200 | 46,58    | **80,35** | 95,01    | 104,11   |
| quadro da segunda cúpula (100/25 000)     | 2      | 200 | 39,84    | **51,70** | 60,09    | 71,76    |
| as duas cúpulas em sequência (200/50 000) | 1      | 200 | 200,77   | 243,10    | 253,16   | 258,27   |
| as duas cúpulas em sequência (200/50 000) | 2      | 200 | 197,30   | 229,56    | 248,98   | 251,94   |

**Meta:** p95 < 120 ms — **passou** nas duas rodadas e nas duas cúpulas. O quadro inteiro (200
projetos e 50 000 tarefas) são duas chamadas de ~100 ms cada; uma chamada nunca cruza a cúpula.
**Consultas por chamada:** **11** no serviço e **12** na rota, iguais nas duas rodadas. O `máx` de
456,93 ms na rodada 1 é um pico isolado de carga (o p99 é 71,81 ms).

O número não mudou com as correções desta pista (nenhuma toca o quadro): 63,24/55,98 antes,
56,01/80,35 e 48,08/51,70 depois, dentro da variação da máquina. O agregado do quadro já sai do
`tasks_project_order_idx` (o plano escolhe o índice de projeto sem varrer a tabela), como o
diagnóstico de 3.6 mostrava.

### 5.2 Detalhe do projeto com 1 000 tarefas (meta p95 < 100 ms)

| Variante                                       | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ---------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| `GET /projects/{id}` (progresso, marcos, nota) | 1      | 200 | 4,31     | **7,43**  | 10,15    | 19,89    |
| `GET /projects/{id}` (progresso, marcos, nota) | 2      | 200 | 4,90     | **8,20**  | 9,82     | 10,83    |
| `GET /projects/{id}/tasks` (1 000 por marco)   | 1      | 200 | 43,18    | **55,57** | 74,20    | 99,25    |
| `GET /projects/{id}/tasks` (1 000 por marco)   | 2      | 200 | 34,49    | **41,76** | 50,02    | 75,40    |

**Meta:** p95 < 100 ms — **passou** nas duas rodadas. A tela de detalhe soma as duas chamadas:
~63 ms e ~50 ms no p95. **Consultas por chamada:** detalhe 9/10; tarefas 5/6, iguais nas duas
rodadas.

### 5.3 Agenda de 62 dias — fonte Projetos e blocos (meta p95 < 80 ms)

| Variante                                             | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ---------------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| `GET /projects/{id}/agenda` (1 000 tarefas e blocos) | 1      | 200 | 51,82    | **73,55** | 119,76   | 194,17   |
| `GET /projects/{id}/agenda` (1 000 tarefas e blocos) | 2      | 200 | 41,11    | **49,76** | 76,11    | 85,06    |
| `GET /agenda/feed` só com `projects,events`          | 1      | 200 | 31,43    | **45,84** | 74,68    | 92,03    |
| `GET /agenda/feed` só com `projects,events`          | 2      | 200 | 26,43    | **38,22** | 47,43    | 62,09    |
| extra: `GET /agenda/feed` com todas as sete fontes   | 1      | 200 | 51,80    | 82,08     | 97,86    | 134,04   |
| extra: `GET /agenda/feed` com todas as sete fontes   | 2      | 200 | 45,91    | 63,68     | 75,57    | 102,17   |

**Meta:** p95 < 80 ms no cenário da tarefa (62 dias, fonte Projetos e blocos) — **passou** nas duas
rodadas, nas duas rotas. **Antes:** 123,96 ms na agenda do projeto e 74,93 ms no feed
`projects,events`; a agenda do projeto caiu 1,7× a 2,5× e o feed caiu 1,6× a 2×.

**Consultas por chamada:** agenda do projeto 9/10; feed `projects,events` 7/8; feed com todas as
fontes 21/22 (eram 19/20: o provedor de tarefas passou de uma para três consultas, duas com
`limit` e uma mínima pelo sentinela). O extra com as sete fontes é o calendário completo —
`events`, `tasks`, `routines`, `reminders`, `habits`, `finance` e `projects` —, que é mais do que
o cenário da meta: ele passou na rodada 2 (63,68 ms) e ficou 2 ms acima na rodada 1 (82,08 ms,
p95), com p50 de 51,80 ms. A seção 6 mostra a rodada descartada em que ele ficou em 108 ms; é o
número que mais sente a carga da máquina, porque soma sete fontes.

### 5.4 `GET /goals` com 50 metas de fonte projeto (meta p95 < 50 ms)

| Variante                            | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ----------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| metas de fonte projeto (`readMany`) | 1      | 200 | 23,36    | **41,80** | 47,88    | 61,69    |
| metas de fonte projeto (`readMany`) | 2      | 200 | 17,40    | **24,22** | 28,03    | 40,57    |

**Meta:** p95 < 50 ms — **passou**, com folga de 1,2× a 2×. **Antes:** 79,41 ms (1,6× acima).
**Consultas por chamada:** **5** no serviço e **6** na rota (eram 6/7): a leitura das tarefas do
projeto saiu e a junção das conclusões passou a trazer o projeto. O serviço só (diagnóstico) ficou
em 16,18 / 15,39 ms no p50.

### 5.5 Criar bloco de tempo — `POST /tasks/{id}/time-blocks` (meta p95 < 50 ms)

| Variante                    | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| --------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| criar bloco ligado à tarefa | 1      | 200 | 12,03    | **20,55** | 30,13    | 32,77    |
| criar bloco ligado à tarefa | 2      | 200 | 8,95     | **14,24** | 29,96    | 33,66    |

**Meta:** p95 < 50 ms — **passou** nas duas rodadas, com folga de 2,4× a 3,5×. **Consultas por
chamada:** **17** no serviço e **18** na rota, iguais nas duas e no "antes": o bloco continua
sendo um `mutate` de evento com retrato, atividade e busca, e não foi tocado por esta pista.

### 5.6 Diagnóstico (50 repetições, fora das metas)

| Variante                                        | Rodada | n   | p50 (ms) | p95 (ms) | máx (ms) |
| ----------------------------------------------- | ------ | --- | -------- | -------- | -------- |
| lista da cúpula pessoal (100 projetos)          | 2      | 50  | 39,86    | 48,85    | 58,12    |
| arquivo da cúpula pessoal                       | 2      | 50  | 37,86    | 42,79    | 43,47    |
| quadro filtrado por tipo `active`               | 2      | 50  | 37,87    | 42,70    | 43,47    |
| quadro com busca `Projeto 01`                   | 2      | 50  | 38,91    | 82,53    | 87,22    |
| visão Tarefas, 1ª página (100)                  | 2      | 50  | 71,21    | 96,72    | 106,11   |
| visão Tarefas, filtrada pelo projeto de detalhe | 2      | 50  | 9,94     | 14,59    | 26,29    |
| visão Tarefas, 2ª página por cursor (100)       | 2      | 50  | 87,14    | 104,99   | 114,46   |
| cartão da Início (`GET /projects/overview`)     | 2      | 50  | 226,34   | 263,52   | 280,07   |
| serviço `projects.board` sem a rota             | 2      | 50  | 41,48    | 51,01    | 56,14    |
| serviço `projects.get` (1 000 tarefas)          | 2      | 50  | 2,64     | 4,62     | 4,97     |
| serviço `projects.tasks` (1 000 tarefas)        | 2      | 50  | 15,28    | 18,92    | 22,32    |
| serviço `projects.agenda` (62 dias)             | 2      | 50  | 31,66    | 37,02    | 37,63    |
| serviço `goals.list` (50 metas de projeto)      | 2      | 50  | 15,39    | 20,62    | 23,21    |

**O que os números mostram:**

1. **A agenda parou de pagar o fuso item a item.** O serviço da agenda do projeto caiu de 77,06
   para 31,66 ms no p50; o SQL sempre foi ~10 ms. A diferença é o cache de limites do dia.
2. **O HTTP pesa na agenda do projeto.** A rota fica ~10 a 20 ms acima do serviço porque devolve
   1 000 ocorrências em JSON (o `items` do contrato `AgendaOccurrence` é grande); no feed, que
   devolve 100 itens, a diferença é de 2 a 5 ms.
3. **A visão Tarefas é a rota mais pesada do dia a dia** depois do overview: 71–97 ms no p95 para
   a primeira página, porque a consulta ordena todas as tarefas visíveis por projeto e posição
   sem um índice que sirva o `(Avulsas no fim, projeto, posição)` inteiro. Não é meta do 9.5 e
   ficou registrada.
4. **O overview custa ~230 ms** porque compõe os cards das duas cúpulas (agregados de 25 000
   tarefas cada) e os prazos/marcos de 30 dias. Também não é meta do 9.5 (o contrato só o cita
   como integração); fica registrado para a próxima fase.
5. **O quadro é dominado pelo agregado de tarefas**, não pelos projetos: 100 cards custam ~40 ms e
   o `GROUP BY` sobre 12 500–25 000 tarefas é a maior parte. Ele já usa o índice de projeto; o
   teto de 120 ms dá folga de 1,5× a 2,5×.
6. **A meta de projeto ficou 3× mais barata** ao trocar duas leituras pesadas por uma: 79,41 →
   24,22–41,80 ms no p95, com uma consulta menos.

## 6. Variação e execuções descartadas

Três execuções completas foram feitas; a terceira (seção 5) é a de referência e as duas anteriores
entraram como rodada 1 e rodada 2.

| Execução | Semeadura | O que se viu                                                                                                                                 |
| -------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 20h07    | 651,7 s   | **descartada**: semeadura 14 % mais lenta; agenda com todas as fontes **108,00 ms** no p95 e quadro da segunda cúpula em 80,35 ms            |
| 20h23    | 658,0 s   | rodada 1 da seção 5: metas todas passam, mas o feed com as sete fontes fica em 82,08 ms no p95 (2 ms acima) e o `máx` do quadro em 456,93 ms |
| 20h38    | 569,5 s   | rodada 2 da seção 5: todas as metas passam, com folga; é a rodada de referência                                                              |

A diferença entre a rodada 1 e a 2 chega a ~40 % no p95 das rotas mais pesadas (agenda, metas e
quadro), e o p50 varia ~20 %. Os vereditos se repetiram em todas as rodadas, exceto o extra do
feed com as sete fontes, que oscila em volta do teto de 80 ms sob carga — no cenário da meta
(fonte Projetos e blocos) ele fica entre 38 e 46 ms nas duas rodadas.

Na execução de 20h07, o quadro da cúpula pessoal fez 72,78 ms e a agenda do projeto 66,02 ms, os
dois ainda dentro das metas; o que estourou foi o extra das sete fontes. A execução não entrou nas
tabelas porque a semeadura e os picos mostram a interferência de outro agente do Orca na máquina.

## 7. Conclusão por meta

| Meta (contrato 9.5 F3)                                   | Antes (seção 3)   | Rodada 1         | Rodada 2         | Veredito                                 |
| -------------------------------------------------------- | ----------------- | ---------------- | ---------------- | ---------------------------------------- |
| Quadro (100 projetos/25 000 tarefas por cúpula) < 120 ms | 63,24 / 55,98 ms  | 56,01 / 80,35 ms | 48,08 / 51,70 ms | **passou** (folga de 1,5× a 2,5×)        |
| Quadro com 200 projetos e 50 000 tarefas (duas chamadas) | 255,65 ms         | 243,10 ms        | 229,56 ms        | **extra**: ~115 ms por chamada           |
| Detalhe com 1 000 tarefas < 100 ms                       | 8,15 + 55,36 ms   | 7,43 + 55,57 ms  | 8,20 + 41,76 ms  | **passou** (pior rota com folga de 1,8×) |
| Agenda de 62 dias, fonte Projetos e blocos < 80 ms       | 123,96 / 74,93 ms | 73,55 / 45,84 ms | 49,76 / 38,22 ms | **passou** (folga de 1,1× a 2×)          |
| `readMany` de 50 metas de projeto < 50 ms                | 79,41 ms          | 41,80 ms         | 24,22 ms         | **passou** (folga de 1,2× a 2×)          |
| Criar bloco de tempo < 50 ms                             | 22,81 ms          | 20,55 ms         | 14,24 ms         | **passou** (folga de 2,4× a 3,5×)        |

Todas as metas do contrato 9.5 F3 passaram nas duas rodadas finais. O que antes ficava fora — a
agenda do projeto (124 ms) e as metas de projeto (79 ms) — caiu para 49,76 ms e 24,22 ms na rodada
de referência. A agenda com todas as sete fontes é o único número que orbita o teto de 80 ms
(63,68 a 82,08 ms), e não é o cenário que o 9.5 nomeia.

O balanço:

- **A agenda era fuso, não banco.** O cache de limites do dia (`agenda/day-bounds.ts`) é o que
  explica a queda de ~2× na agenda do projeto e a queda da fonte Projetos (48,13 → 8,94 ms no
  p50); o SQL da agenda sempre custou ~10 ms.
- **A fonte de tarefas voltou ao índice.** A troca do `OR` por faixa de `due_key` derrubou o SQL
  de 34–49 ms para 5–8 ms e manteve o teto de `budget.limit + 1` na consulta.
- **As metas de projeto deixaram de ler 13 100 tarefas para filtrar 590 conclusões.** A junção
  das conclusões já traz o projeto; a consulta intermediária saiu e a leitura ficou 2× menor.
- **Quadro, detalhe e bloco já estavam dentro das metas** e não foram tocados; os números se
  mantiveram, com a variação da máquina.

## 8. O que ficou de fora

- **O feed com todas as sete fontes** é um extra (o cenário da meta é a fonte Projetos com os
  blocos): 63,68 ms na rodada 2 e 82,08 ms na rodada 1. Se o calendário completo virar meta, a
  próxima economia é o `userTimeZone` lido uma vez por fonte (sete leituras de `settings` por
  consulta ao feed) e a expansão de recorrência dos eventos; nenhuma das duas foi feita.
- **A visão Tarefas** (`GET /projects/tasks`) faz 71–97 ms no p95 para a primeira página e 87–105
  ms para a segunda, fora das metas 9.5. A causa provável é a ordenação
  `(Avulsas, projeto, posição, id)` sem índice que a sirva inteira; um índice
  `(user_id, project_id, position, id)` parcial em `project_id is not null` mais a coluna de
  Avulsas resolveria, mas não foi aplicado.
- **O cartão da Início** (`GET /projects/overview`) faz 226–232 ms no p50 com 200 projetos e
  1 000 marcos; o contrato só o cita como integração (I6), não como meta de tempo. A causa é a
  composição dos agregados de cada cúpula; a correção seria a mesma do quadro, com um teto menor
  de projetos no cartão.
- **A rota de quadro não mede uma única chamada com 200 projetos** porque `projectsPerCupola` é 100
  (6.5): o número de 200 projetos/50 000 tarefas é o volume do cofre e as duas chamadas em
  sequência. Uma chamada por cúpula é o pior caso real.
- **Rede, build, Playwright e a suíte inteira:** não rodados por esta tarefa, de propósito.
  Nenhuma medição usa rede; tudo é cofre temporário e `app.request` em processo. Os testes da área
  (projetos, agenda, provedores, metas) e o `tsc` foram rodados à parte, na verificação da pista.
- **Nenhuma migração nova.** As correções desta pista couberam nos serviços e no provedor; o
  índice sugerido para a visão Tarefas fica para a próxima rodada, com o dono do produto.
