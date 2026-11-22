# Medições de desempenho — Pessoas (fase 7, seção 9.6, pista M, e decisão 12)

Data: 21/11/2026. Contrato: `docs/contratos/fase-7.md`, seções 9.6 (pista M), 6.6 (tetos e custo) e
decisão 12 do dono. Nada do front, do e2e ou da suíte inteira foi rodado; a verificação desta pista
é o `bench:people`, os testes de `packages/domain` e `packages/db`, o `typecheck` e o lint.

A seção 3 é a medição de **antes das correções** e fica como histórico. As correções estão na
seção 4 e a medição final, refeita depois delas, nas seções 5 e 6.

Script:

- `npm run bench:people` (ou `node scripts/bench-people.ts`) — todos os cenários.
  `node scripts/bench-people.ts lista|detalhe|visoes|agenda|diagnostico|importacao` roda um cenário
  só, para ajustar sem repetir tudo.
- Cada execução abre **um** cofre novo em `os.tmpdir()` (nunca `data/`), semeia as 5 000 pessoas e
  as 50 000 interações pelo domínio e remove a pasta no fim. Nenhuma rede é usada e a porta 4317 não
  é aberta: as rotas são chamadas por `app.request` em processo.
- A importação de 1 000 contatos é medida pelo `PersonImportService` (o mesmo que a rota multipart
  chama), como a prévia de extrato da fase 5.

## 1. Máquina e ambiente

| Item         | Valor                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------- |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)                                 |
| RAM          | 15,35 GiB                                                                                      |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                                                |
| Node         | v26.13.0, SQLite via `better-sqlite3` (SQLCipher)                                              |
| Concorrência | outras pistas do Orca ativas na mesma máquina durante toda a medição; nenhum Playwright        |
| Rodadas      | nove execuções completas; as rodadas de referência com o código final são 22h5x, 23h0x e 23h1x |
| Semeadura    | 151,1 s, 163,0 s e 235,2 s nas três rodadas finais; 169,9 s a 274,1 s nas anteriores           |

A variação da máquina é grande e aparece na seção 8: entre a rodada 1 (seção 5) e a rodada 2 o
`p95` da lista fica praticamente igual, mas rotas como o cartão da Início oscilam até 2×. A execução
de 22h4x foi descartada porque a carga de outra pista dobrou o `p50` da lista (61,57 ms) e estourou
o `p95` de tudo que é leitura (a mesma árvore fez 24,46 ms no `p50` meia hora depois).

## 2. Método

- **Cofre real, sem porta aberta.** `createCupula` em pasta temporária, senha de teste e KDF mínimo
  (o KDF só pesa no setup/login), `createApp` por cima e as rotas chamadas por `app.request(...)`:
  passa pela pilha real (Host, Origin, CSRF, sessão, validação Zod, serviço de domínio e SQLite). O
  número da meta é a rota; a chamada só-serviço é medida no bloco de diagnóstico.
- **Semeadura pelos serviços reais.** Círculos, tags, pessoas, interações e eventos entram pelo
  `vault.services` (`CirclesService`, `TagsService`, `PeopleService` e `EventsService`). Nenhum
  `INSERT` é feito por SQL direto na semeadura; a única leitura por fora é a contagem final
  (`count(*)`) para conferir o conjunto.
- **Aquecimento e repetições.** 10 leituras de aquecimento fora dos percentis e **100** leituras
  cronometradas por variante da lista, do detalhe e das visões; o feed usa as mesmas 100. A
  importação usa 1 de aquecimento e **3** medidas completas (prévia + commit + desfazer), porque
  cada uma grava 1 000 pessoas.
- **Contagem de consultas SQL.** O processo de medição instrumenta o `prepare` do driver
  (`better-sqlite3`); o drizzle prepara uma instrução por `.get()`/`.all()`/`.run()`, então uma
  preparação é uma consulta. A instrumentação vive no script, nunca no app.
- **Percentis** por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha.
- **Diagnóstico.** Um bloco extra (30 repetições, fora das metas) mede as peças isoladas do caminho
  — o select das 5 000 pessoas, os dois agregados de último contato (com `IN` e sem `IN`, com 5 000
  e com 1 000 ids), os encontros derivados, círculos, tags, e-mails, telefones, o laço de resumo em
  JavaScript e os mesmos serviços sem a rota — e imprime o `EXPLAIN QUERY PLAN` das consultas que
  decidem o custo.

### 2.1 Conjunto semeado (9.6 e 6.6)

| Item            | Composição                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Pessoas         | **5 000** no total, o teto de `LIMITS.people`; nomes, apelidos, empresas, cargos e "como nos conhecemos" variados                               |
| Círculos        | os quatro da semente (Família, Amigos, Trabalho, Conhecidos) e mais quatro criados pelo serviço (Vizinhança, Faculdade, Igreja, Academia)       |
| Tags            | **12** das tags do app; cada pessoa tem uma ou duas, e está em um ou dois círculos                                                              |
| Aniversários    | 92 % das pessoas com mês e dia espalhados nos doze meses; 1/4 sem ano (sem idade); 1 em 97 nasceu em 29/02                                      |
| Datas           | 1/3 com uma data anual "Casamento"; 1 em 11 com uma data única "Formatura"                                                                      |
| Contato         | e-mails (0 a 2), telefones (0 a 2) e redes (1 em 6) com rótulos; endereços e dígitos únicos, para a busca por e-mail e por dígitos              |
| Cadência        | **1 000** pessoas com cadência ligada (N entre 7 e 365 dias), todas com `cadence_started_day` no dia da semeadura                               |
| Interações      | **50 000** manuais: **1 000** na pessoa de detalhe (o teto por pessoa) e 9 ou 10 em cada uma das outras 4 999, em três anos, com os cinco tipos |
| Eventos         | **200** eventos locais passados com uma ou duas pessoas cada, para os encontros derivados e o último contato                                    |
| Semeação medida | 151,1 s (rodada 2), 163,0 s (rodada 3) e 235,2 s (rodada 1), do cofre vazio ao conjunto completo                                                |

O conjunto foi conferido no fim da semeadura por uma contagem direta na mesma base: **5 000** pessoas
vivas e **50 000** interações vivas, os números do contrato.

### 2.2 Por que 1 000 pessoas saem antes da importação

O cofre aceita no máximo 5 000 pessoas vivas (6.6). Com o conjunto cheio, o `commit` de um lote de
1 000 responderia 409 (`existing + chosen > LIMITS.people`), então a importação não poderia ser
medida. Antes do cenário 5 o script remove **1 000 pessoas pelo `PeopleService.remove`** (exclusão
lógica com desfazer, o caminho da tela), abrindo espaço para o lote; cada uma das três medidas faz
prévia, commit de 1 000 e `undoBatch`, e o cofre volta às 4 000 pessoas entre uma e outra. O custo
dessa preparação (13,9 a 14,4 s nas duas rodadas) fica registrado e fora da meta.

### 2.3 Custo da semeadura

Não há criação em lote de pessoa nem de interação no domínio. As 5 000 pessoas entram pelo
`PeopleService.create` (cada uma grava listas, círculos, tags, atividade e o documento de busca e
devolve o detalhe) e as 50 000 interações pelo `PeopleService.addInteraction` (cada uma confere o
teto, grava atividade com retrato e limpa o pendente de sino). O custo real é ~12 ms por pessoa e
~3 ms por interação nesta máquina, mais os 200 eventos: a semeadura fecha entre 151 s e 274 s. É o
custo de criar o conjunto pela API, registrado e não escondido.

## 3. Resultados de antes das correções

Execução de 21h03, árvore sem as correções da seção 4. Semeadura em 223,2 s.

### 3.1 Lista — `GET /people` (meta p95 < 100 ms)

| Variante                                       | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) |
| ---------------------------------------------- | --- | -------- | ---------- | -------- | -------- |
| lista sem busca, ordem por nome                | 100 | 209,46   | **258,05** | 292,81   | 313,12   |
| busca por nome (`Tomás`)                       | 100 | 302,72   | **385,34** | 415,43   | 421,11   |
| busca só pelos dígitos (`5390001554`)          | 100 | 294,85   | **380,56** | 422,72   | 457,13   |
| busca por empresa (`Estúdio Travessia`)        | 100 | 315,29   | **396,98** | 432,09   | 483,22   |
| busca por e-mail (`felipe`)                    | 100 | 358,68   | **503,52** | 577,89   | 678,05   |
| ordenação por último contato, sem busca        | 100 | 275,96   | **335,01** | 350,49   | 353,84   |
| ordenação por próximo prazo, sem busca         | 100 | 298,67   | **828,06** | 1105,28  | 1156,74  |
| extra: filtro `cadence=due` com busca por nome | 100 | 344,81   | 417,29     | 437,91   | 552,11   |
| extra: autocomplete da menção (8 alvos)        | 100 | 33,86    | 41,32      | 46,76    | 46,87    |

**Meta:** p95 < 100 ms — **não passou** em nenhuma variante que devolve a lista com busca (380 a 503
ms) nem na ordenação por último contato ou prazo. **Consultas por chamada:** 7 no serviço e 8 na
rota sem busca; 9 e 10 (11 na busca por nome) com busca.

### 3.2 Detalhe — `GET /people/{id}` com 1 000 interações (meta p95 < 100 ms)

| Variante                                   | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ------------------------------------------ | --- | -------- | --------- | -------- | -------- |
| detalhe com contadores, listas e cadência  | 100 | 9,65     | **15,92** | 37,02    | 37,64    |
| extra: cartão da Início (`overview`)       | 100 | 307,79   | 778,79    | 833,18   | 1132,96  |
| extra: primeira página de interações (100) | 100 | 6,11     | 9,21      | 10,51    | 10,65    |

**Meta:** p95 < 100 ms — **passou** com folga de 6×. **Consultas por chamada:** 19 no serviço e 20
na rota. O detalhe nunca carrega a lista de interações: os contadores são agregados e a página de
interações é uma rota própria.

### 3.3 "A contatar" e aniversários (meta p95 < 80 ms cada)

| Variante                                     | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) |
| -------------------------------------------- | --- | -------- | ---------- | -------- | -------- |
| `GET /people/to-contact` (746 vencidas)      | 100 | 88,68    | **103,24** | 147,12   | 148,19   |
| `GET /people/birthdays?month=11` (380 itens) | 100 | 37,38    | **50,22**  | 54,28    | 57,87    |

**Meta:** p95 < 80 ms — "A contatar" **não passou** (103,24 ms); aniversários passou raspando
(50,22 ms). **Consultas por chamada:** 7/8 e 2/3.

### 3.4 Feed do mês com a fonte Pessoas (sem meta própria no 9.6)

| Variante                                 | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| ---------------------------------------- | --- | -------- | -------- | -------- | -------- |
| `GET /agenda/feed` só com `people`       | 100 | 12,05    | 24,30    | 33,67    | 38,78    |
| extra: o feed com todas as fontes do mês | 100 | 22,30    | 30,87    | 44,50    | 58,12    |

**Consultas por chamada:** 3 no serviço e 4 na rota só com `people`; 23/24 com as oito fontes. O
contrato não fixa número para este cenário; fica medido porque a 9.6 o cita.

### 3.5 Importação de 1 000 contatos (meta prévia + commit < 3 s)

| Variante                               | n   | p50 (ms) | p95 (ms)    | máx (ms) |
| -------------------------------------- | --- | -------- | ----------- | -------- |
| prévia do vCard de 1 000 contatos      | 3   | 122,20   | 161,02      | 161,02   |
| commit de 1 000 pessoas                | 3   | 1854,79  | 2046,98     | 2046,98  |
| **prévia + commit (o número da meta)** | 3   | 2015,87  | **2169,23** | 2169,23  |

**Meta:** prévia + commit < 3 000 ms — **passou** antes das correções. **Consultas por prévia:** 3
(uma das pessoas, uma dos e-mails e uma dos telefones). O commit grava as 1 000 pessoas, os filhos,
o lote e o documento de busca numa transação.

## 4. Correções

### 4.1 Lista: resumo de todos os 5 000 candidatos para devolver 50

**Evidência.** A lista carregava as 5 000 pessoas, os círculos e as tags de **todas** elas, o último
contato de **todas** e, com busca, os e-mails e telefones de **todas**; em seguida montava um
`PersonSummary` completo (cadência com `parseDay`, próximo aniversário e idade) para cada uma das
5 000 e só então filtrava, ordenava e cortava a página. O diagnóstico mostra o preço de cada peça
para o conjunto inteiro: select das 5 000 pessoas ~20–23 ms, agregado de último contato com
`IN (5 000 ids)` ~42–47 ms, encontros derivados ~16–18 ms, círculos ~22–25 ms, tags ~24–26 ms,
e-mails ~20–27 ms, telefones ~20–23 ms e o laço de 5 000 resumos ~14–16 ms. Só aí passam de 150 ms
antes de olhar a página; o resto é o `fold` (NFKC + NFD + regex + `toLocaleLowerCase`) de ~12 000
strings de e-mail e telefone a cada busca.

**Correção.** `PeopleService.list` passou a trabalhar em três etapas: (1) filtra e ordena sobre a
linha da pessoa com a chave já gravada (`name_key`) e, quando a busca existe, sobre os mapas de
acertos de e-mail e telefone; (2) corta a página de 50 pelo cursor; (3) só então carrega círculos,
tags e último contato **da página** e monta os resumos. `livePersonRows` projeta só as 15 colunas do
resumo em vez das 24 da tabela. O resultado é o mesmo (os 56 testes de `people.test.ts` passam) com
5 consultas de `IN` de 50 ids no lugar das de 5 000.

### 4.2 Último contato: o `IN` de 5 000 ids custava mais que varrer as 50 000 interações

**Evidência.** O `EXPLAIN QUERY PLAN` do agregado com `IN (5 000 ids)` é
`SEARCH person_interactions USING INDEX person_interactions_person_idx (user_id=? AND person_id=?)`:
o SQLite faz uma busca por pessoa (5 000 sondagens). O diagnóstico mede **42–47 ms** (p50) com o
`IN` de 5 000 contra **18–21 ms** sem `IN` (varredura ordenada do mesmo índice, agrupando por
pessoa), e **9,8–12 ms** com o `IN` de 1 000. O mesmo vale para os encontros derivados: 16–18 ms
com `IN` de 5 000.

**Correção.** `loadLastContact` escolhe a forma pela quantidade: acima de 1 000 ids consulta **sem
`IN`** (todas as interações e todos os vínculos de evento do dono, agrupados) e depois lê do mapa só
os ids pedidos; com até 1 000 ids continua com `IN`, que é mais barato. É a consulta ampla que serve
a ordenação por último contato (todos os candidatos) e a estreita que serve "A contatar".

### 4.3 Busca: a normalização era feita em JavaScript sobre todos os e-mails e telefones

**Evidência.** Com `q`, a lista carregava os e-mails e telefones de todas as 5 000 pessoas e chamava
`fold` em cada valor, em cada chamada: ~7 000 linhas e ~12 000 normalizações `NFKC`/`NFD` com
`toLocaleLowerCase('pt-BR')` por busca. As variantes de busca custavam 385 a 503 ms no p95.

**Correção.** A busca usa as chaves que o contrato já grava para isso (2.6 e 2.11): o nome pela
`name_key` da linha, o e-mail por `instr(lower(address))` no SQL e o telefone por
`instr(lower(number_key || ' ' || number))` mais o blob de dígitos. O SQL devolve só **quem tem
acerto** (`Set` de ids), e o JavaScript continua aplicando `fold` a apelido, empresa e cargo, que não
têm coluna normalizada. Saiu o carregamento de 7 000 linhas e o `fold` de e-mails e telefones; o
resultado é o mesmo para os endereços e números do app (o `address_key` é a chave de busca da 2.6) e
os testes de busca por nome, apelido, empresa, e-mail e dígitos continuam iguais.

### 4.4 "A contatar": carregava os filhos de quem não estava vencido

**Evidência.** A visão lia as 5 000 pessoas inteiras, filtrava as 1 000 com cadência em memória,
carregava círculos, tags e último contato das 1 000 e montava 1 000 resumos para devolver as 746
vencidas. O detalhe do diagnóstico mostrava o select das 5 000 em ~20–23 ms e o agregado das 1 000
em ~10–12 ms.

**Correção.** `toContact` lê só as colunas do resumo, já filtradas pelo índice
`people_cadence_idx (user_id, contact_every_days)`; calcula o estado da cadência direto (sem montar
resumo) e carrega círculos, tags e o resumo completo **só de quem venceu**. O teste novo
`"a contatar" traz círculos, tags e último contato de quem venceu` guarda o contrato da saída.

### 4.5 Aniversários do mês: varria as 5 000 pessoas para achar 380

**Evidência.** `birthdays(month)` lia as 5 000 pessoas inteiras e filtrava o mês em JavaScript; 37,38
ms no p50 e 50,22 ms no p95, contra um teto de 80 ms.

**Correção.** A consulta filtra `birth_month` no SQL, que usa o índice
`people_birth_idx (user_id, birth_month, birth_day)`, e projeta só as colunas da saída. O p95 caiu
para 4,5 a 5,9 ms.

### 4.6 Importação: nada mudou

**A importação já passava** (2 169 ms de p95, meta de 3 s) e não foi tocada. A prévia custa ~100 ms
(parse linear do vCard em memória + uma carga dos conjuntos de nome, e-mail e telefone existentes,
a mitigação de R11) e o commit ~1,3 a 2,3 s (1 000 pessoas, filhos, lote, documento de busca, numa
transação). O que domina é a gravação, não a leitura: o commit é 10 a 20× a prévia.

## 5. Resultados depois das correções

Duas rodadas completas com o código final: 22h5x (rodada 1) e 23h0x (rodada 2); a rodada 3
(23h1x) rodou o comando oficial `npm run bench:people` e está na seção 5.6. A execução de 22h4x
foi descartada por interferência (seção 8).

### 5.1 Lista — `GET /people` (meta p95 < 100 ms)

| Variante                                       | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ---------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| lista sem busca, ordem por nome                | 1      | 100 | 24,46    | **27,01** | 27,24    | 27,74    |
| lista sem busca, ordem por nome                | 2      | 100 | 25,26    | **29,28** | 30,59    | 33,09    |
| busca por nome (`Tomás`)                       | 1      | 100 | 36,09    | **42,40** | 47,60    | 52,48    |
| busca por nome (`Tomás`)                       | 2      | 100 | 36,57    | **42,87** | 48,49    | 48,59    |
| busca só pelos dígitos (`5390001554`)          | 1      | 100 | 29,78    | **32,20** | 34,95    | 38,55    |
| busca só pelos dígitos (`5390001554`)          | 2      | 100 | 30,04    | **35,36** | 36,23    | 39,03    |
| busca por empresa (`Estúdio Travessia`)        | 1      | 100 | 35,53    | **40,17** | 42,72    | 43,93    |
| busca por empresa (`Estúdio Travessia`)        | 2      | 100 | 35,64    | **41,61** | 45,10    | 45,86    |
| busca por e-mail (`felipe`)                    | 1      | 100 | 35,98    | **52,03** | 54,22    | 54,97    |
| busca por e-mail (`felipe`)                    | 2      | 100 | 36,17    | **46,88** | 51,14    | 51,19    |
| extra: ordenação por último contato            | 1      | 100 | 62,27    | 84,28     | 88,61    | 89,92    |
| extra: ordenação por último contato            | 2      | 100 | 61,91    | 71,66     | 85,69    | 140,65   |
| extra: ordenação por próximo prazo             | 1      | 100 | 48,19    | 61,35     | 67,25    | 67,69    |
| extra: ordenação por próximo prazo             | 2      | 100 | 47,41    | 53,30     | 57,05    | 66,99    |
| extra: filtro `cadence=due` com busca por nome | 1      | 100 | 30,45    | 34,07     | 39,07    | 39,89    |
| extra: filtro `cadence=due` com busca por nome | 2      | 100 | 29,79    | 32,55     | 34,12    | 35,85    |
| extra: autocomplete da menção (8 alvos)        | 1      | 100 | 24,44    | 27,77     | 32,63    | 39,23    |
| extra: autocomplete da menção (8 alvos)        | 2      | 100 | 23,71    | 26,55     | 29,93    | 32,50    |

**Meta:** p95 < 100 ms na lista com busca — **passou** nas duas rodadas, com folga de 2× a 3× (a
pior variante é a busca por e-mail, 52,03 ms). **Antes:** 385,34 a 503,52 ms, uma queda de 7× a 10×.
**Consultas por chamada:** 7 no serviço e 8 na rota sem busca; 9 e 10 com busca (11 na busca por
nome), como antes — a correção cortou linhas e trabalho, não consultas.

### 5.2 Detalhe — `GET /people/{id}` com 1 000 interações (meta p95 < 100 ms)

| Variante                                   | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| ------------------------------------------ | ------ | --- | -------- | -------- | -------- | -------- |
| detalhe com contadores, listas e cadência  | 1      | 100 | 6,86     | **8,00** | 8,90     | 9,23     |
| detalhe com contadores, listas e cadência  | 2      | 100 | 6,97     | **9,15** | 10,33    | 11,63    |
| extra: cartão da Início (`overview`)       | 1      | 100 | 169,65   | 240,67   | 322,74   | 442,52   |
| extra: cartão da Início (`overview`)       | 2      | 100 | 163,66   | 227,97   | 243,90   | 481,58   |
| extra: primeira página de interações (100) | 1      | 100 | 4,80     | 6,32     | 7,00     | 7,04     |
| extra: primeira página de interações (100) | 2      | 100 | 5,15     | 7,13     | 7,44     | 7,91     |

**Meta:** p95 < 100 ms — **passou** com folga de 11× a 12×. **Consultas por chamada:** 19 no serviço
e 20 na rota, iguais nas duas rodadas. O cartão da Início caiu de 307,79 para 163,66–169,65 ms no p50
só de efeito colateral (a projeção de 15 colunas da lista e o agregado de último contato), e foi
corrigido de vez na revisão de código (seção 11).

### 5.3 "A contatar" e aniversários (meta p95 < 80 ms cada)

| Variante                                     | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| -------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| `GET /people/to-contact` (746 vencidas)      | 1      | 100 | 43,53    | **46,79** | 51,62    | 52,04    |
| `GET /people/to-contact` (746 vencidas)      | 2      | 100 | 48,43    | **66,12** | 71,59    | 159,20   |
| `GET /people/birthdays?month=11` (380 itens) | 1      | 100 | 3,29     | **4,49**  | 6,16     | 6,67     |
| `GET /people/birthdays?month=11` (380 itens) | 2      | 100 | 3,60     | **5,93**  | 8,26     | 9,65     |

**Meta:** p95 < 80 ms — **passou** nas duas. "A contatar" caiu de 103,24 para 46,79 ms no p95
(2,2×) e aniversários de 50,22 para 4,49 ms (11×). **Consultas por chamada:** 7/8 e 2/3, iguais.

O `máx` de 159,20 ms na rodada 2 de "A contatar" é um pico isolado: o p99 é 71,59 ms e o p50,
48,43 ms. A rodada 2 tem a mesma cara da rodada 1 nas outras rotas.

### 5.4 Feed do mês com a fonte Pessoas (sem meta própria no 9.6)

| Variante                                 | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| ---------------------------------------- | ------ | --- | -------- | -------- | -------- | -------- |
| `GET /agenda/feed` só com `people`       | 1      | 100 | 5,95     | 8,11     | 10,02    | 10,20    |
| `GET /agenda/feed` só com `people`       | 2      | 100 | 6,45     | 10,89    | 11,93    | 14,95    |
| extra: o feed com todas as fontes do mês | 1      | 100 | 14,49    | 25,76    | 39,04    | 41,24    |
| extra: o feed com todas as fontes do mês | 2      | 100 | 13,46    | 17,53    | 20,72    | 20,98    |

**Consultas por chamada:** 3 no serviço e 4 na rota só com `people` (23/24 com as oito fontes). O
`personDayWindowFilter` usa `people_birth_idx` e `person_dates_lookup_idx` por faixa de mês/dia; não
há varredura das 5 000 pessoas nem dos 50 000 itens de outras fontes. O contrato não fixa número
aqui; os 8,11 e 10,89 ms ficam registrados como referência.

### 5.5 Importação de 1 000 contatos (meta prévia + commit < 3 s)

| Variante                               | Rodada | n   | p50 (ms) | p95 (ms)    | máx (ms) |
| -------------------------------------- | ------ | --- | -------- | ----------- | -------- |
| prévia do vCard de 1 000 contatos      | 1      | 3   | 106,19   | 114,14      | 114,14   |
| prévia do vCard de 1 000 contatos      | 2      | 3   | 97,01    | 100,34      | 100,34   |
| commit de 1 000 pessoas                | 1      | 3   | 1456,65  | 2280,70     | 2280,70  |
| commit de 1 000 pessoas                | 2      | 3   | 1330,08  | 1355,54     | 1355,54  |
| **prévia + commit (o número da meta)** | 1      | 3   | 1570,83  | **2386,93** | 2386,93  |
| **prévia + commit (o número da meta)** | 2      | 3   | 1396,65  | **1452,64** | 1452,64  |

**Meta:** prévia + commit < 3 000 ms — **passou** com folga de 1,3× a 2×. **Antes:** 2 169,23 ms. A
única mudança é o ambiente: o commit é o mesmo. **Consultas por prévia:** 3.

### 5.6 Rodada 3 — o comando oficial `npm run bench:people`

Execução de 23h1x, semeadura em 163,0 s. É o alias do `package.json`, que chama o mesmo
`scripts/bench-people.ts` das outras rodadas; os vereditos se repetiram e os números ficaram entre
as rodadas 1 e 2.

| Variante                                | n   | p50 (ms) | p95 (ms) |
| --------------------------------------- | --- | -------- | -------- |
| lista sem busca, ordem por nome         | 100 | 27,00    | 33,91    |
| busca por nome (`Tomás`)                | 100 | 41,19    | 61,97    |
| busca só pelos dígitos (`5390001554`)   | 100 | 31,53    | 38,66    |
| busca por empresa (`Estúdio Travessia`) | 100 | 39,09    | 51,92    |
| busca por e-mail (`felipe`)             | 100 | 40,74    | 54,05    |
| detalhe com 1 000 interações            | 100 | 6,75     | 8,04     |
| `GET /people/to-contact` (746 vencidas) | 100 | 46,44    | 67,50    |
| `GET /people/birthdays?month=11`        | 100 | 3,39     | 5,05     |
| `GET /agenda/feed` só com `people`      | 100 | 5,72     | 7,08     |
| **prévia + commit de 1 000 contatos**   | 3   | 1408,75  | 1511,56  |

Extras da mesma rodada: ordenação por último contato 63,76/80,28 ms, ordenação por próximo prazo
47,51/50,71 ms, cartão da Início 165,23/232,02 ms, feed com todas as fontes 14,77/20,17 ms,
prévia isolada 84,46/92,62 ms e commit isolado 1 336,55/1 427,05 ms.

## 6. Diagnóstico (30 repetições, fora das metas)

Rodada 2 (23h0x), sobre o conjunto de 5 000 pessoas e 50 000 interações.

| Peça isolada                                               | p50 (ms) | p95 (ms) |
| ---------------------------------------------------------- | -------- | -------- |
| SQL: select das 5 000 pessoas (15 colunas)                 | 20,27    | 21,36    |
| SQL: último contato das 5 000 com `IN (5 000)`             | 42,28    | 44,30    |
| SQL: último contato sem `IN` (todas as interações do dono) | 17,87    | 24,49    |
| SQL: último contato das 1 000 com cadência (`IN (1 000)`)  | 9,84     | 11,25    |
| SQL: encontros derivados com `IN (5 000)`                  | 16,17    | 18,80    |
| SQL: círculos das 5 000                                    | 23,03    | 25,14    |
| SQL: tags das 5 000                                        | 24,66    | 30,62    |
| SQL: e-mails das 5 000                                     | 26,85    | 48,43    |
| SQL: telefones das 5 000                                   | 22,99    | 34,63    |
| JS: 5 000 resumos (cadência, aniversário e idade)          | 15,84    | 28,48    |
| serviço `list`, ordem por nome, página de 50               | 24,55    | 30,04    |
| serviço `list`, ordem por último contato                   | 61,13    | 79,16    |
| serviço `list`, busca por e-mail `felipe`                  | 35,38    | 37,98    |
| serviço `toContact`                                        | 40,61    | 47,34    |
| serviço `birthdays` do mês                                 | 1,97     | 2,70     |

**O que os números mostram:**

1. **O `IN` de 5 000 ids era o vilão do agregado.** A mesma consulta sem `IN` custa menos da metade
   (17,87 contra 42,28 ms no p50) porque o plano com `IN` é uma sondagem por pessoa
   (`SEARCH person_interactions USING INDEX person_interactions_person_idx (user_id=? AND
person_id=?)`) e o sem `IN` é uma varredura ordenada do mesmo índice agrupando por pessoa. Com
   1 000 ids o `IN` volta a valer a pena (9,84 ms).
2. **Carregar filhos de todos os candidatos custa 20–26 ms por peça.** Círculos, tags, e-mails e
   telefones das 5 000 somam ~97 ms no p50; na página de 50, cada um cai para menos de 1 ms. Era o
   que a lista fazia antes de cortar a página.
3. **Montar o resumo de todos é ~16 ms** e a ordenação por último contato é o único caminho que
   ainda precisa do agregado de todos (61,13 ms no serviço, 84,28/71,66 ms na rota).
4. **O HTTP pesa 2 a 10 ms** nas rotas que devolvem poucos itens (lista, detalhe, visões). Em "A
   contatar", que devolve 746 resumos, o HTTP pesa ~8 ms no p50.
5. **O cartão da Início é a rota mais pesada** (163,66 ms no p50): ele ainda carrega as 5 000
   pessoas, o último contato de todas e monta 5 000 resumos para devolver até 3 aniversários e 3
   atrasadas. Não é meta do 9.6; fica na seção 9 com a sugestão.

## 7. A nota de B2: a lista com o último contato de todos os candidatos cabe na meta?

O contrato (9.6) pede a **lista com busca** abaixo de 100 ms; a nota de B2 avisa que a lista carrega
o último contato, os círculos e as tags de **todos** os candidatos para ordenar por último contato
ou prazo, e pede para conferir se isso cabe com 5 000 pessoas. A resposta medida:

- **A busca cabe com folga.** As cinco variantes de busca ficaram entre 32,20 e 52,03 ms no p95 nas
  duas rodadas. Círculos e tags deixaram de ser carregados para todos (só para a página de 50), e a
  busca por e-mail e telefone passou a ser filtrada no SQL; o que sobra de "todos os candidatos" na
  busca é a varredura das 5 000 linhas projetadas (~20 ms).
- **A ordenação por último contato é o caso mais caro e passa no fio.** Ela precisa do agregado dos
  5 000 candidatos: 62,27/61,91/63,76 ms no p50 e 84,28/71,66/80,28 ms no p95 nas três rodadas, com
  um máximo de 140,65 ms. Com o `IN` de 5 000 (o desenho de antes) era 335,01 ms; a troca para o
  agregado amplo (4.2) foi o que trouxe para baixo do teto. Em uma execução sob carga (22h4x) ela
  fez 108,65 ms no p95 — o mesmo patamar da lista inteira naquela execução (119,82 ms) —, ou seja, o
  que oscila é a máquina, não o desenho.
- **O prazo é mais barato** (61,35/53,30 ms) porque o agregado é restrito a quem tem cadência
  (1 000 ids, o `IN` estreito).

Conclusão: **cabe**, e a correção que a tornou possível foi a de 4.2 (agregado amplo em vez do `IN`
de 5 000) mais a projeção de 4.1. Se o produto quiser margem maior, o próximo passo é ordenar no SQL
com `ORDER BY`/`LIMIT` sobre uma subconsulta que una as duas fontes de contato (interações e
eventos), sem trazer as 5 000 linhas para o JavaScript; não foi feito porque a meta do contrato é a
lista com busca e ela já está resolvida.

## 8. Variação e execuções descartadas

Nove execuções completas foram feitas. A tabela é o diário de bordo do que cada uma tinha.

| Execução | Semeadura | O que se viu                                                                                                                 |
| -------- | --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 21h03    | 223,2 s   | **antes** (seção 3): lista 258 a 503 ms, "A contatar" 103 ms, aniversários 50 ms                                             |
| 21h29    | 274,1 s   | **descartada**: carga de outra pista; select das 5 000 em 70 ms e todas as leituras ~2× a execução 1                         |
| 21h5x    | 252,8 s   | lista, contato e visões corrigidos; todas as metas passam; detalhe 39,66 ms no p95 (pico isolado, p50 9,21)                  |
| 22h1x    | 172,3 s   | entra a projeção de 15 colunas; todas as metas; a ordenação por último contato fica em 108,65 ms no p95 (extra, sem meta)    |
| 22h2x    | 169,9 s   | mesma árvore da anterior; "A contatar" em 86,93 ms no p95 (antes do ajuste de 4.4)                                           |
| 22h4x    | 202,5 s   | **descartada**: carga; lista com busca em 61 a 100 ms no p50 e 120 a 177 ms no p95; detalhe, visões e importação passam      |
| 22h5x    | 235,2 s   | **rodada 1 da seção 5**: tudo passa; lista 27 a 52 ms, "A contatar" 46,79 ms, aniversários 4,49 ms                           |
| 23h0x    | 151,1 s   | **rodada 2 da seção 5**: tudo passa; lista 29 a 47 ms, "A contatar" 66,12 ms, aniversários 5,93 ms                           |
| 23h1x    | 163,0 s   | **rodada 3 da seção 5.6**: `npm run bench:people`; tudo passa; lista 34 a 62 ms, "A contatar" 67,50 ms, aniversários 5,05 ms |

A diferença entre a rodada 2 e a execução descartada de 22h4x chega a 4× no `p50` da lista
(25,26 contra 61,57 ms) com a **mesma árvore**, e o `p95` de "A contatar" variou de 46,79 a 86,93 ms
entre execuções com o mesmo código (86,93 é da execução 22h2x, antes do ajuste de 4.4). É a carga
das outras pistas do Orca na mesma máquina, o mesmo fenômeno que a fase 6 registrou. Os vereditos se
repetiram em todas as execuções limpas.

## 9. O que ficou de fora

- **O cartão da Início (`GET /people/overview`)**: 163,66 a 169,65 ms no p50 e 227,97 a 240,67 ms no
  p95. Não é meta do 9.6 (o contrato o cita como integração, I8), mas era a rota mais pesada de
  Pessoas. A correção entrou na revisão de código (pista R) e está na seção 11.
- **Ordenar no SQL por último contato/prazo**: resolveria os 84,28 ms do extra de B2 com `LIMIT` em
  vez de trazer 5 000 linhas. Fica para quando a ordenação por último contato virar meta.
- **Rede, build, Playwright e a suíte inteira**: não rodados por esta tarefa, de propósito. Nenhuma
  medição usa rede; tudo é cofre temporário e `app.request` em processo.
- **A rota multipart da importação** (`POST /people/imports/preview`): medida pelo serviço
  `PersonImportService`, o mesmo que a rota chama, como na fase 5. A fiação existe em
  `vault.services`; medir a rota é só trocar o `measure` do script.
- **A foto da pessoa**: a importação de medição usa vCards sem `PHOTO` (o caminho da foto cifrada é o
  mesmo do anexo e já tem teste próprio). Incluir 1 000 fotos mudaria o commit para o `fileStore`,
  não a prévia.
- **Nenhuma migração nova.** As correções couberam nos serviços; não foi preciso índice novo. Os
  índices que atendem a lista (`people_name_idx`), "A contatar" (`people_cadence_idx`), os
  aniversários (`people_birth_idx`), o último contato (`person_interactions_person_idx` e
  `person_interactions_day_idx`) e os encontros (`event_people_person_idx`) já existiam na `0014`.

## 10. Conclusão por meta

| Meta (9.6 e decisão 12)                              | Antes (seção 3) | Rodada 1   | Rodada 2   | Veredito                                                         |
| ---------------------------------------------------- | --------------- | ---------- | ---------- | ---------------------------------------------------------------- |
| Lista com busca < 100 ms p95                         | 380 a 503 ms    | 32 a 52 ms | 35 a 47 ms | **passou** (folga de 2× a 3×)                                    |
| Detalhe com 1 000 interações < 100 ms                | 15,92 ms        | 8,00 ms    | 9,15 ms    | **passou** (folga de 11×)                                        |
| "A contatar" (746 vencidas) < 80 ms                  | 103,24 ms       | 46,79 ms   | 66,12 ms   | **passou** (folga de 1,2× a 1,7×)                                |
| Aniversários do mês (380 itens) < 80 ms              | 50,22 ms        | 4,49 ms    | 5,93 ms    | **passou** (folga de 13×)                                        |
| Feed do mês com a fonte Pessoas                      | 24,30 ms        | 8,11 ms    | 10,89 ms   | **referência** (sem meta no 9.6)                                 |
| Importação de 1 000 contatos (prévia + commit) < 3 s | 2 169 ms        | 2 387 ms   | 1 453 ms   | **passou** (folga de 1,3× a 2×)                                  |
| Extra: lista ordenada por último contato (B2)        | 335,01 ms       | 84,28 ms   | 71,66 ms   | **extra** (9.6 pede a lista com busca; B2 respondida na seção 7) |

Na rodada 3 (`npm run bench:people`) os p95 foram 33,91 ms (lista sem busca), 61,97, 38,66, 51,92 e
54,05 ms (as quatro buscas), 8,04 ms (detalhe), 67,50 ms ("A contatar"), 5,05 ms (aniversários) e
1 511,56 ms (importação) — todos dentro das metas, com os mesmos vereditos.

O balanço:

- **A lista pagava o resumo de 5 000 para devolver 50.** Fatiar em filtro → ordenação → página →
  filhos da página derrubou a busca de 7× a 10× e a lista sem busca de ~8×.
- **O `IN` de 5 000 ids era mais caro que a varredura inteira**, e era invisível no código: trocar
  por uma consulta ampla quando o conjunto é grande reduziu o agregado pela metade.
- **A busca foi para o SQL onde havia chave normalizada** (`name_key`, `address_key`, `number_key`),
  e o JavaScript ficou só com apelido, empresa e cargo.
- **"A contatar" e aniversários deixaram de ler o que não iam usar** (filhos de quem não venceu, as
  5 000 pessoas para achar 380); foram as duas maiores quedas relativas (2,2× e 11×).

## 11. Correção do cartão da Início (pista R)

A revisão de código apontou o `overview` como a rota mais pesada (seção 9) e pediu menos de 100 ms
p95 com o conjunto de 5 000 pessoas. A medição abaixo é do mesmo script, mesmo conjunto e mesma
máquina, com `node scripts/bench-people.ts detalhe` antes e depois da correção.

### 11.1 Antes

Execução de 23h15, semeadura em 188,5 s.

| Variante                             | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| ------------------------------------ | --- | -------- | ---------- | -------- | -------- | ------------------------ |
| extra: cartão da Início (`overview`) | 100 | 159,46   | **187,70** | 207,88   | 211,96   | 7 / 8                    |

O caminho carregava as 5 000 pessoas, os círculos e as tags de todas, o último contato de todas e
montava 5 000 resumos para devolver até 3 aniversários e 3 atrasadas.

### 11.2 Correção

`PeopleService.overview` passou a fazer só o que a resposta usa:

- **Aniversários:** uma consulta com `personDayWindowFilter(birth_month, birth_day, hoje, hoje+30)`
  (o mesmo filtro da agenda e do sino, que usa `people_birth_idx`) e a montagem de `nextBirthdays`
  só para quem cai na janela; o teto de 3 continua em `nextBirthdays`.
- **A contatar:** uma consulta restrita a `contact_every_days is not null` (índice
  `people_cadence_idx`), o último contato **só dessas pessoas** (uma consulta; a mesma função
  compartilhada com o horizonte de lembretes) e `toContactOrder` sobre elas, com o corte de 3.
- **Fora:** círculos e tags não entram no cartão; os 5 000 resumos e o agregado de último contato de
  todas as pessoas saíram.

### 11.3 Depois

Duas execuções: `node scripts/bench-people.ts detalhe` às 23h26 (semeadura em 156,5 s) e o alias
oficial `npm run bench:people -- detalhe` às 23h33.

| Variante                             | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) | consultas (serviço/rota) |
| ------------------------------------ | ------ | --- | -------- | --------- | -------- | -------- | ------------------------ |
| extra: cartão da Início (`overview`) | 1      | 100 | 25,59    | **28,93** | 30,07    | 30,54    | 5 / 6                    |
| extra: cartão da Início (`overview`) | 2      | 100 | 27,21    | **40,11** | 49,78    | 53,07    | 5 / 6                    |

O p95 caiu de 187,70 para **28,93 ms** na primeira rodada e **40,11 ms** na segunda (5,8× a 6,5×),
com duas consultas a menos e sem carregar filhos que o cartão não mostra. A variação entre as duas
rodadas de depois é a mesma da máquina nas seções 5 e 8; a distância para o antes é de desenho. A
meta informal de < 100 ms do cartão passou com folga de 2,5× a 3,4×.

## 12. Como reproduzir

```sh
npm run bench:people                 # todos os cenários (8 a 10 min nesta máquina)
node scripts/bench-people.ts lista   # um cenário: lista|detalhe|visoes|agenda|diagnostico|importacao
npx vitest run packages/domain packages/db
npm run typecheck
```

Cada execução cria e apaga o cofre temporário sozinha; não usa `data/`, não abre porta e não toca a
rede. O script imprime, no fim, o veredito de cada meta do contrato e a linha
`Tudo em cofre temporário com os serviços reais`.
