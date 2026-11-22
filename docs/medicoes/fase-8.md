# Medições de desempenho — Viagens (fase 8, seção 9.6, pista M)

Data: 22/11/2026. Contrato: `docs/contratos/fase-8.md`, seções 9.6 (pista M), 6.9 (tetos e custo) e
9.8 (ordem da pista M). Molde: `scripts/bench-people.ts` e `docs/medicoes/fase-7.md`.

Nada do front, do e2e ou da suíte inteira foi rodado por esta pista; a verificação foi o
`bench:travel`, o `typecheck` e o lint nos arquivos tocados. O domínio de Viagens não foi alterado:
**nenhuma meta estourou em nenhuma das três medições**, então não houve correção nem teste novo de
domínio (seção 5).

Script:

- `npm run bench:travel` (ou `node scripts/bench-travel.ts`) — todos os cenários.
  `node scripts/bench-travel.ts lista|detalhe|roteiro|orcamento|mapa|inicio|agenda|diagnostico` roda um
  cenário só, para ajustar sem repetir tudo.
- Cada execução abre **um** cofre novo em `os.tmpdir()` (nunca `data/`), semeia as 500 viagens pelo
  domínio e remove a pasta no fim. Nenhuma rede é usada e a porta 4317 não é tocada: o app é criado
  com outra porta e as rotas são chamadas por `app.request` em processo, sem `listen`.
- O tile é servido pelo cache em disco escrito pelo cliente falso de
  `packages/domain/src/test-support/travel-fake-maps.ts`; o script confere que a fonte falsa foi
  chamada **uma** vez (para encher o cache) e que a rota não a chamou de novo.

## 1. Máquina e ambiente

| Item         | Valor                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)                                              |
| RAM          | 15,35 GiB                                                                                                   |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                                                             |
| Node         | v26.13.0, SQLite via `better-sqlite3` (SQLCipher)                                                           |
| Concorrência | a pista F7 rodando e2e na mesma máquina durante as três execuções; nenhum Playwright aqui                   |
| Rodadas      | três execuções completas pelo comando oficial `bench:travel`; a 3 é a do código final, com a guarda de rede |
| Semeadura    | 321,1 s (rodada 1), 327,8 s (rodada 2) e 312,0 s (rodada 3)                                                 |

A variação entre as rodadas é a mesma que a fase 7 registrou: com a mesma árvore, o `p50` do serviço
`list` foi 7,15 ms na rodada 1, 13,22 ms na rodada 2 e 7,01 ms na rodada 3, e o máximo do tile foi
14,72 ms, 61,13 ms e 25,14 ms. Os vereditos não mudaram.

## 2. Método

- **Cofre real, sem porta aberta.** `createCupula` em pasta temporária, senha de teste e KDF mínimo,
  `createApp` por cima e as rotas chamadas por `app.request(...)`: passa pela pilha real (Host,
  Origin, CSRF, sessão, validação Zod, serviço de domínio e SQLite). O número da meta é a rota; a
  chamada só-serviço aparece no diagnóstico.
- **Semeadura pelos serviços reais.** Viagens pelo `TravelTripsService.create`, paradas no próprio
  `create`, reservas pelo `TravelReservationsService.create`, roteiro pelo
  `TravelItineraryService.create` e gastos pelo `TravelMoneyService.createExpense` (que também grava
  o lançamento no Finanças na mesma transação). Nenhum `INSERT` direto na semeadura; a única leitura
  por fora é a contagem final (`count(*)`) e o `EXPLAIN QUERY PLAN` do diagnóstico.
- **Fakes só onde há fonte externa.** Os gastos em real não chamam rede e os gastos em euro entram
  com a taxa manual (6,12), então a cotação online nunca é chamada. O mapa usa o cliente falso. Os
  clientes de produção ficam no cofre, mas nunca são alcançados. Na rodada 3 o `fetch` global fica
  bloqueado durante toda a medição, então qualquer chamada de rede quebraria o script em vez de sair
  em silêncio; as rodadas 1 e 2 não tinham a guarda e chegaram ao mesmo resultado.
- **Aquecimento e repetições.** 10 leituras de aquecimento fora dos percentis e **100** leituras
  cronometradas por variante de cada cenário (o mesmo desenho da fase 7).
- **Contagem de consultas SQL.** O processo instrumenta o `prepare` do driver (`better-sqlite3`); o
  drizzle prepara uma instrução por `.get()`/`.all()`/`.run()`, então uma preparação é uma consulta.
  A instrumentação vive no script, nunca no app.
- **Percentis** por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha.
- **Diagnóstico.** Um bloco extra (30 repetições, fora das metas) mede as peças isoladas do caminho
  — o select das 500 viagens, o das 1 000 paradas, o dos 1 000 itens da viagem grande, o dos 20 000
  itens do cofre como referência, e os mesmos serviços sem a rota — e imprime o `EXPLAIN QUERY PLAN`
  das consultas que decidem o custo.

### 2.1 Conjunto semeado (9.6 e 6.9)

| Item            | Composição                                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Viagens         | **500**, o teto de `LIMITS.travelTrips`; uma por dia de −179 a +319 dias em torno de hoje, mais a viagem grande 30 dias à frente, todas com 10 dias de duração |
| Paradas         | **2 por viagem** (1 000 no total), no desenho Lisboa 3–6 e Porto 5–9: a primeira de 5 dias e a segunda de 5, começando no dia em que a anterior termina        |
| Reservas        | **2 por viagem** (1 000): um voo confirmado no primeiro dia e uma hospedagem pendente; a viagem grande ganha mais um passeio e um restaurante (1 002 no total) |
| Checklists      | **2 por viagem** (1 000), criadas pelo `create` a partir dos modelos "Mala" e "Antes de sair"                                                                  |
| Tags            | **8** tags do app; cada viagem tem uma, e uma em cada cinco tem duas                                                                                           |
| Roteiro         | **20 000** itens, o teto do cofre: **1 000 na viagem grande** (100 por dia em 10 dias) e 38 ou 39 em cada uma das outras 499; metade com horário               |
| Gastos          | **20 000**, o teto do cofre: **1 000 na viagem grande** e 38 ou 39 em cada uma das outras 499; 90 % em real e 10 % em euro com taxa manual                     |
| Orçamento       | total entre R$ 5 000,00 e R$ 20 000,00 por viagem e as seis categorias semeadas pelo `create`                                                                  |
| Finanças        | **1** conta corrente; cada gasto gera o lançamento em real com a categoria "Viagem"                                                                            |
| Semeação medida | 321,1 s (rodada 1), 327,8 s (rodada 2) e 312,0 s (rodada 3), do cofre vazio ao conjunto completo                                                               |

O conjunto foi conferido no fim da semeadura por contagem direta na mesma base: **500** viagens,
**20 000** itens de roteiro e **20 000** gastos vivos, os números do contrato. A viagem grande é a de
número 1, marcada para 30 dias à frente; é ela que serve de detalhe, roteiro e orçamento.

### 2.2 Custo da semeadura

As viagens custam ~23–25 ms cada (11,5 a 12,7 s para as 500) porque o `create` grava a viagem, as
paradas, as tags, os seis orçamentos, as duas checklists de modelo e a nota do diário, e devolve o
detalhe. Os 20 000 itens de roteiro custam ~3,1–3,9 ms cada (62 a 78 s) e os 20 000 gastos ~12 ms cada
(234 a 250 s), porque cada gasto grava o gasto, o lançamento no Finanças, a atividade com retrato
conjunta e confere os dois tetos (por viagem e do cofre). É o custo de criar o conjunto pela API,
registrado e não escondido; ele fica fora dos números das metas.

## 3. Resultados (as três rodadas)

As seções 3.1 a 3.7 trazem as rodadas 1 e 2. A rodada 3, a do código final com a guarda de rede,
está resumida na seção 3.8.

### 3.1 Lista — `GET /travel/trips` (meta p95 < 100 ms)

| Variante                                  | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| ----------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| primeira página (50, ordem por data)      | 1      | 100 | 19,49    | **46,11** | 53,33    | 62,79    | 12 / 13                  |
| primeira página (50, ordem por data)      | 2      | 100 | 21,22    | **44,37** | 73,25    | 73,94    | 12 / 13                  |
| página do meio pelo cursor (página 5)     | 1      | 100 | 18,98    | **26,72** | 28,66    | 30,66    | 12 / 13                  |
| página do meio pelo cursor (página 5)     | 2      | 100 | 21,11    | **28,61** | 33,79    | 49,76    | 12 / 13                  |
| extra: busca por `Lisboa` (nome e parada) | 1      | 100 | 19,34    | 36,11     | 41,90    | 45,99    | 12 / 13                  |
| extra: busca por `Lisboa` (nome e parada) | 2      | 100 | 19,50    | 33,90     | 38,23    | 114,28   | 12 / 13                  |

**Meta:** p95 < 100 ms — **passou** nas duas variantes que o contrato pede, nas duas rodadas, com
folga de 2,2× na primeira página e de 3,5× na página do meio. O `p50` é estável (19–21 ms); o que
oscila com a carga da máquina é o `p99` da primeira página (53,33 e 73,25 ms). A página do meio ficou
mais barata que a primeira nas duas rodadas, com a mesma contagem de consultas.

### 3.2 Detalhe — `GET /travel/trips/{id}` da viagem grande (meta p95 < 100 ms)

| Variante                                             | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| ---------------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| detalhe com 1 000 gastos, 1 000 itens e 2 checklists | 1      | 100 | 8,14     | **12,85** | 20,77    | 114,97   | 32 / 33                  |
| detalhe com 1 000 gastos, 1 000 itens e 2 checklists | 2      | 100 | 9,99     | **15,42** | 19,24    | 24,64    | 32 / 33                  |
| extra: reservas da viagem grande                     | 1      | 100 | 2,67     | 5,45      | 6,82     | 8,25     | 11 / 12                  |
| extra: reservas da viagem grande                     | 2      | 100 | 3,32     | 6,04      | 9,30     | 12,26    | 11 / 12                  |

**Meta:** p95 < 100 ms — **passou** com folga de 6,5× a 7,8×. O detalhe não carrega o roteiro nem a
lista de gastos: os contadores vêm de agregados por viagem, o orçamento é uma leitura própria e a
próxima reserva é uma leitura da reserva. O máximo de 114,97 ms da rodada 1 é um pico isolado (o
`p99` é 20,77 ms); a rodada seguinte, com a mesma árvore, não repetiu.

### 3.3 Roteiro — `GET /travel/trips/{id}/itinerary` da viagem grande (1 000 itens)

| Variante                                       | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| ---------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| roteiro com dias, reservas derivadas e Sem dia | 1      | 100 | 9,90     | **13,57** | 15,21    | 21,83    | 4 / 5                    |
| roteiro com dias, reservas derivadas e Sem dia | 2      | 100 | 10,06    | **13,34** | 14,63    | 14,71    | 4 / 5                    |

O 9.6 cita o roteiro de uma viagem grande **sem número**; fica medido como referência. A resposta
traz 10 dias, 1 004 itens (os 1 000 do roteiro mais os 4 derivados das reservas) e 0 em "Sem dia". O
serviço lê a viagem, as paradas, os itens e as reservas em **4 consultas** — a tela não agrupa nem
busca filho por filho.

### 3.4 Orçamento — `GET /travel/trips/{id}/budget` da viagem grande (meta p95 < 80 ms)

| Variante                                | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| --------------------------------------- | ------ | --- | -------- | -------- | -------- | -------- | ------------------------ |
| orçamento com 1 000 gastos e 4 reservas | 1      | 100 | 3,09     | **5,89** | 7,39     | 8,78     | 11 / 12                  |
| orçamento com 1 000 gastos e 4 reservas | 2      | 100 | 3,33     | **6,53** | 7,54     | 7,78     | 11 / 12                  |

**Meta:** p95 < 80 ms — **passou** com folga de 12× a 13,5×. O resumo é agregado no banco (planejado,
realizado por categoria, totais por pagador e reservas), mais a meta ligada; nenhum gasto é lido um a
um e a tela não recalcula nada.

### 3.5 Tile já em cache — `GET /api/v1/map/tiles/{z}/{x}/{y}` (meta p95 < 30 ms)

| Variante                               | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| -------------------------------------- | ------ | --- | -------- | -------- | -------- | -------- | ------------------------ |
| tile 8/96/143 já no cache do map-proxy | 1      | 100 | 1,85     | **2,64** | 9,04     | 14,72    | 1 / 2                    |
| tile 8/96/143 já no cache do map-proxy | 2      | 100 | 1,81     | **2,87** | 3,59     | 61,13    | 1 / 2                    |

**Meta:** p95 < 30 ms — **passou** com folga de 10× a 11×. A consulta do serviço é a leitura de
`settings.online`; o resto do caminho é o cache em disco (duas leituras e a regravação do
`lastAccess` do metadado). O script confirma que o cliente falso não foi chamado depois do
aquecimento. O máximo de 61,13 ms da rodada 2 é um pico de I/O isolado (o `p99` é 3,59 ms).

### 3.6 Cartão da Início — `GET /travel/trips/overview`

| Variante               | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| ---------------------- | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| cartão com 500 viagens | 1      | 100 | 15,24    | **18,07** | 19,97    | 20,75    | 13 / 14                  |
| cartão com 500 viagens | 2      | 100 | 15,90    | **21,80** | 22,50    | 24,41    | 13 / 14                  |

O 9.6 cita o overview **sem número**; fica medido como referência. A resposta traz a próxima viagem
(a de número 182, que começa dois dias à frente), a viagem em andamento e um lugar sorteado quando
não há viagem. A leitura pega as 500 viagens e as 1 000 paradas, escolhe as duas que interessam e só
então busca reservas e progresso de checklist dessas duas.

### 3.7 Feed do mês — `GET /agenda/feed` com a fonte Viagens

| Variante                                          | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| ------------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| feed do mês só com `travel` (100 itens na página) | 1      | 100 | 19,35    | **21,39** | 22,93    | 23,66    | 6 / 7                    |
| feed do mês só com `travel` (100 itens na página) | 2      | 100 | 20,97    | **29,20** | 31,31    | 32,22    | 6 / 7                    |
| extra: feed do mês com todas as fontes            | 1      | 100 | 25,43    | 33,90     | 38,88    | 40,11    | 27 / 28                  |
| extra: feed do mês com todas as fontes            | 2      | 100 | 25,64    | 34,08     | 37,78    | 37,79    | 27 / 28                  |

O 9.6 cita o feed **sem número**; fica medido como referência. O mês tem 13 viagens na página (o
orçamento do feed corta em 100 itens), com 11 reservas e 76 itens de roteiro com horário. O provedor
resolve a janela por faixa (os dias da viagem e das paradas) e filtra itens por dia; as outras fontes
custam 21 consultas a mais no extra, sem mudar o desenho.

### 3.8 Rodada 3 — o código final, com a guarda de rede

Execução final, semeadura em 312,0 s, pelo `npm run bench:travel` com o `fetch` global bloqueado: é a
mesma árvore dos cenários das rodadas 1 e 2, mais a guarda (que não foi acionada). Os vereditos se
repetiram e os números ficaram na faixa das outras duas rodadas.

| Variante                          | n   | p50 (ms) | p95 (ms)  |
| --------------------------------- | --- | -------- | --------- |
| lista, primeira página            | 100 | 20,70    | **39,09** |
| lista, página do meio pelo cursor | 100 | 23,74    | **35,04** |
| detalhe da viagem grande          | 100 | 8,68     | **17,29** |
| roteiro da viagem grande          | 100 | 9,88     | **15,44** |
| orçamento da viagem grande        | 100 | 2,96     | **5,00**  |
| tile 8/96/143 já em cache         | 100 | 1,94     | **2,77**  |
| cartão da Início                  | 100 | 13,48    | **15,69** |
| feed do mês só com `travel`       | 100 | 21,15    | **28,81** |

Extras da mesma rodada: busca por `Lisboa` 23,39/38,54 ms, reservas da viagem grande 3,39/6,37 ms e o
feed do mês com todas as fontes 29,89/36,40 ms.

## 4. Atendimento das metas

| Meta (9.6, pista M)                             | Rodada 1 | Rodada 2 | Rodada 3 | Veredito                   |
| ----------------------------------------------- | -------- | -------- | -------- | -------------------------- |
| Lista, primeira página, < 100 ms p95            | 46,11 ms | 44,37 ms | 39,09 ms | **passou** (folga de 2,5×) |
| Lista, página do meio pelo cursor, < 100 ms p95 | 26,72 ms | 28,61 ms | 35,04 ms | **passou** (folga de 2,9×) |
| Detalhe, < 100 ms p95                           | 12,85 ms | 15,42 ms | 17,29 ms | **passou** (folga de 5,8×) |
| Roteiro da viagem grande (1 000 itens)          | 13,57 ms | 13,34 ms | 15,44 ms | **referência** (sem meta)  |
| Orçamento, < 80 ms p95                          | 5,89 ms  | 6,53 ms  | 5,00 ms  | **passou** (folga de 16×)  |
| Tile já em cache no map-proxy, < 30 ms p95      | 2,64 ms  | 2,87 ms  | 2,77 ms  | **passou** (folga de 11×)  |
| Overview da Início (500 viagens)                | 18,07 ms | 21,80 ms | 15,69 ms | **referência** (sem meta)  |
| Feed da agenda de um mês com viagens            | 21,39 ms | 29,20 ms | 28,81 ms | **referência** (sem meta)  |

O conjunto semeado também foi verificado pelo script nas três rodadas: 500 viagens, 20 000 itens e
20 000 gastos vivos, exatamente os tetos do contrato.

## 5. Correções

**Nenhuma.** Todas as metas do 9.6 passaram nas três medições, antes de qualquer mudança, com 2,2× a
2,5× de folga no pior caso (a primeira página da lista) e mais de uma ordem de grandeza no orçamento e
no tile. Não houve "antes e depois" de correção: não se mexeu no domínio de Viagens, não se criou
índice nem migração, e os testes de `packages/domain` não foram rodados porque nada neles mudou.

O que a medição mostra sobre o desenho já existente:

- **A lista não faz N+1.** Uma consulta traz no máximo 51 linhas de `travel_trips` com a data
  efetiva pela subconsulta em `travel_stops` (índice `travel_stops_trip_idx`), e só depois vêm as
  paradas, as tags, as contagens, o progresso de checklist e a próxima reserva **da página** — 12
  consultas para 50 viagens.
- **O detalhe não carrega o que não mostra.** O roteiro e a lista de gastos têm rotas próprias; o
  detalhe traz contadores agregados, o resumo do orçamento, as duas checklists, a próxima reserva e
  as paradas.
- **O orçamento é agregado no banco.** O plano é
  `SEARCH travel_expenses USING INDEX travel_expenses_category_idx (trip_id=?)`, a mesma consulta
  para qualquer quantidade de gastos da viagem.
- **O tile em cache não toca a fonte.** O caminho é o cache em disco e, no serviço, a leitura de
  `settings.online`; a fonte externa só é chamada no primeiro pedido de cada tile.

O único ponto de atenção é a **primeira página da lista**: para ordenar por data o SQLite varre as
500 viagens e roda a subconsulta de paradas em cada uma antes do `LIMIT`, o que aparece no plano como
`SCAN travel_trips` + `CORRELATED SCALAR SUBQUERY` + `USE TEMP B-TREE FOR ORDER BY`. Com 500 viagens
isso cabe com 2,2× a 2,5× de folga; se o teto de viagens subir muito, o próximo passo é gravar a data
efetiva na linha da viagem (coluna derivada na escrita) ou ordenar por `start_day` antes da
subconsulta. Não foi feito porque a meta está atendida e o contrato não pede a mudança.

## 6. Diagnóstico (30 repetições, fora das metas)

Rodada 3 (o código final, com a guarda de rede), sobre o conjunto de 500 viagens, 1 000 paradas,
20 000 itens e 20 000 gastos.

| Peça isolada                                                        | p50 (ms) | p95 (ms) |
| ------------------------------------------------------------------- | -------- | -------- |
| SQL: select das 500 viagens                                         | 1,93     | 2,32     |
| SQL: select das 1 000 paradas                                       | 2,98     | 4,59     |
| SQL: select dos 1 000 itens da viagem grande                        | 2,79     | 4,38     |
| SQL: select dos 20 000 itens do cofre (referência, fora do caminho) | 63,05    | 82,56    |
| serviço `list`, primeira página (sem a rota)                        | 7,01     | 9,07     |
| serviço `get`, viagem grande (sem a rota)                           | 5,78     | 7,53     |
| serviço `itinerary`, viagem grande (sem a rota)                     | 4,09     | 5,97     |
| serviço `budget`, viagem grande (sem a rota)                        | 1,89     | 2,86     |
| serviço `overview` (sem a rota)                                     | 12,81    | 15,59    |
| serviço `agenda`, feed do mês só com `travel` (sem a rota)          | 18,36    | 22,68    |

**O que os números mostram:**

1. **O custo do roteiro é o filtro por viagem.** O select dos 1 000 itens da viagem grande custa
   2,79 ms; o dos 20 000 itens do cofre custa 63,05 ms no `p50`. A rota filtra por `trip_id` no
   índice `travel_itinerary_day_idx` e nunca varre o cofre — por isso o roteiro de 1 000 itens fecha
   em 15,44 ms na rota.
2. **O HTTP e o Zod pesam de 1 a 10 ms no p95** nas rotas que devolvem poucos itens; o detalhe paga o
   maior acréscimo (17,29 contra 7,53 ms do serviço). A lista, que serializa 50 viagens completas, é a
   que mais paga a rota (39,09 contra 9,07 ms do serviço, no p95 da rodada 3).
3. **O overview é a rota própria mais pesada** (12,81 ms no serviço): ele lê as 500 viagens e as
   1 000 paradas para escolher a próxima e a atual. Cabe na referência informal de 100 ms com folga.
4. **O feed do mês é dominado pelo provedor de Viagens** (18,36 ms no serviço contra 21,15 ms na rota
   só com `travel`): a janela por faixa com `EXISTS` em `travel_stops` roda em cada uma das 500
   viagens. As outras fontes acrescentam 4 a 9 ms no `p50` nas três rodadas, sem mudar o desenho.

## 7. O que ficou de fora

- **A rota multipart da foto e a do anexo de reserva**: não são metas do 9.6 e o custo é o do
  `fileStore`, já medido nas fases anteriores. O conjunto de medição não tem fotos nem anexos.
- **A exportação, a importação e a migração das tabelas de viagem**: fora do escopo da pista M; os
  testes de `packages/db` cobrem esses caminhos e não foram alterados.
- **O globo em si (MapLibre)**: o contrato mede o **tile já em cache no repasse**, não a renderização
  no navegador. O e2e da F7 é quem exercita o globo real.
- **A busca por nome/cidade e as ordenações por nome e criação**: só a busca por `Lisboa` foi medida
  como extra; as três ordenações usam a mesma página e as mesmas consultas de filhos, com `ORDER BY` e
  cursor próprios.
- **Nenhuma migração nova, nenhum índice novo, nenhuma mudança de domínio.** As correções não foram
  necessárias.

## 8. Como reproduzir

```sh
npm run bench:travel                 # todos os cenários (~5 min de semeadura nesta máquina)
node scripts/bench-travel.ts lista   # um cenário: lista|detalhe|roteiro|orcamento|mapa|inicio|agenda|diagnostico
npx tsc -p tsconfig.json --noEmit
npx prettier --check scripts/bench-travel.ts
npx eslint scripts/bench-travel.ts
```

Cada execução cria e apaga o cofre temporário sozinha; não usa `data/`, não abre porta e não toca a
rede (o `fetch` fica bloqueado e os clientes externos são os fakes). O script imprime, no fim, o
veredito de cada meta do contrato e a linha
`Tudo em cofre temporário com os serviços reais: nenhuma rede, nada em data/`.
