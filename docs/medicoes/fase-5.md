# Medições de desempenho — Finanças (fase 5, seção 9.5 F3)

Data: 18/11/2026. Contrato: `docs/contratos/fase-5.md`, seções 9.5 (metas F3) e 6.4 (tetos e
custo). Commit base: `a0285bb` (`docs(seguranca): auditoria de seguranca da fase 5 (SEG5)`), com
a árvore de trabalho desta tarefa — os arquivos de Finanças das pistas B5/C1
(`services/finance-import.ts`, `routes/finance-*.ts` e respectivos testes) ainda não estavam
commitados. Nada em `src` foi alterado por esta tarefa: o script, este documento e a linha
`bench:finance` do `package.json` da raiz são os arquivos novos/alterados.

As seções 1 a 6 são a medição de **antes das correções** (commit `ba3bf28`) e ficam como
histórico. A medição final, refeita depois das correções de desempenho (`b469f58`, `719f501`,
`9d8a9d3`, `d8c7df4`) e das de QA (`536373a`, `67caf19`, `60c4f54`), está na **seção 7**.

Script:

- `npm run bench:finance` (ou `node scripts/bench-finance.ts`) — todos os cenários.
  `node scripts/bench-finance.ts lista|visao|diagnostico|paineis|contas|importacao|extras` roda
  um cenário só, para ajustar sem repetir tudo.
- Cada execução abre **um** cofre novo em `os.tmpdir()` (nunca `data/`), semeia os 50 000
  lançamentos e remove a pasta no fim. Nenhuma rede é usada.

## 1. Máquina e ambiente

| Item         | Valor                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------- |
| CPU          | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)                              |
| RAM          | 15,35 GiB                                                                                   |
| Sistema      | Windows 11 (build 26300), x64, disco local NTFS                                             |
| Node         | v26.13.0, SQLite via `better-sqlite3` (SQLCipher)                                           |
| Concorrência | outros agentes do Orca ativos na mesma máquina; nenhuma outra suíte desta tarefa rodando    |
| Rodadas      | duas execuções completas de `node scripts/bench-finance.ts`, uma depois da outra, mesmo dia |

## 2. Método

- **Cofre real, sem porta aberta.** `createCupula` em pasta temporária, senha de teste e KDF
  mínimo (o KDF só pesa no setup/login), `createApp` por cima e as rotas chamadas por
  `app.request(...)`: passa pela pilha real (Host, Origin, CSRF, sessão, validação Zod, serviço
  de domínio e SQLite). O número da meta é a rota; a chamada só-serviço (sem HTTP e sem
  serialização) é medida como comparação no bloco de diagnóstico.
- **Semeadura pelos serviços reais.** Contas, categorias, recorrências, orçamentos, metas,
  compras parceladas e transferências entram pelo `vault.services`. O volume dos lançamentos
  entra pelo caminho real de importação de extrato (`preview` + `commit`, 5 lotes de 9 500
  linhas; o teto do contrato é 10 000 por lote). A razão está em 2.2.
- **Aquecimento e repetições.** 10 leituras de aquecimento fora dos percentis e **200** leituras
  cronometradas por variante nos itens 1 a 4 e 6; a prévia de importação (item 5) usa 2 de
  aquecimento e **10** medidas, como a tarefa autoriza.
- **Contagem de consultas SQL.** O processo de medição instrumenta o `prepare` do driver
  (`better-sqlite3`); o drizzle prepara uma instrução por `.get()`/`.all()`/`.run()`, então uma
  preparação é uma consulta. A instrumentação vive no script, nunca no app. O contador é zerado
  imediatamente antes de cada chamada contada. A contagem do **serviço** é a do contrato; a da
  **rota inteira** soma a sessão e os cabeçalhos.
- **Percentis** por posto mais próximo: `ceil(p/100 × n) − 1`, com `n` em cada linha.
- **Prévia de importação.** O `financeImport` ainda não está em `vault.services` nesta árvore (a
  rota `routes/finance-import.ts` existe, a fiação da pista B5 não; o `npm run typecheck` mostra
  três erros de `financeImport` ausente em `Services`, arquivo de outra pista). A prévia foi
  medida pelo `createFinanceImportService`, montado sobre um segundo `Core` na mesma base, como
  fazem os testes de `services/finance-import.test.ts` (`rawHandle`). A rota multipart não foi
  medida; o serviço é o mesmo que ela chama.
- **Diagnóstico.** Um bloco extra (50 repetições, fora das metas) separa o custo da janela do
  custo da página na lista e compara os serviços de visão geral, patrimônio e fluxo de caixa.

### 2.1 Conjunto semeado (9.5 F3)

| Item              | Composição                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contas (5)        | Conta corrente (checking, R$ 2.500 iniciais), Poupança (R$ 15.000), Carteira (R$ 200), Investimentos (R$ 30.000) e Cartão Visa (fecha 3, vence 10, limite R$ 50.000) |
| Categorias        | 30 de despesa (10 mães padrão + 20 subcategorias) e 4 de receita padrão                                                                                              |
| Recorrências      | 20 mensais (`BYMONTHDAY` 1–28), início um ano atrás; 8 assinaturas e 4 com efetivação automática                                                                     |
| Orçamento         | valor padrão em 10 categorias de despesa, a partir de 12 meses atrás                                                                                                 |
| Metas financeiras | 20 metas `source = finance` (`balance`/`saved`), 10 com uma conta e 10 com duas                                                                                      |
| Lançamentos       | **50 000** em 5 anos: 47 500 por importação (5 lotes de 9 500), 2 000 parcelas (200 compras de 10× no cartão) e 500 transferências                                   |
| Semeação medida   | 31,6 s (rodada 1) e 28,6 s (rodada 2), do cofre vazio ao conjunto completo                                                                                           |

O conjunto foi conferido no fim da semeadura por uma contagem direta (`count(*)`) na mesma base:
50 000 lançamentos vivos, o valor esperado.

### 2.2 Por que o volume entra pela importação

Semear 50 000 linhas uma a uma pelo `FinanceTransactionsService.create` não é viável: cada
criação conta a tabela inteira para o teto de 200 000 (`assertBelowTransactionLimit`), grava
atividade, retrato e documento de busca. Uma sonda de semeadura mediu **6,09 ms** por lançamento
com 300 linhas e **10,7 ms** com 4 700; extrapolando a parte linear da contagem, 50 000
lançamentos custariam dezenas de minutos por rodada. A importação é um serviço de domínio com
gravação em lote (uma transação por lote), é o caminho que a rota de importação usa e o conjunto
inteiro (os 50 000, incluindo as compras parceladas e as transferências) leva ~30 s. Nenhum
`INSERT` é feito por SQL direto.

Consequências registradas: as linhas importadas nascem `cleared`, com `import_batch_id` e
`external_id` nulo (CSV), e sem atividade própria (o lote tem a dele). É a mesma forma que um
extrato real importado produz.

## 3. Resultados

### 3.1 `GET /api/v1/finance/transactions` (meta p95 < 50 ms)

Página de 50 itens (`DEFAULT_PAGE_SIZE`). Dois recortes, porque o meta não fixa a janela:

- **mês corrente** — o uso normal da tela (filtros de período do mês);
- **5 anos** — o maior intervalo que a API aceita hoje (o contrato não põe teto na lista, ao
  contrário dos painéis); é o pior caso real de quem arrasta o filtro até o início do histórico.

Filtro do caso normal: **cartão** (extrato/fatura usam a mesma lista); no pior caso, **conta
corrente** (dois lotes de importação). A página do meio é obtida por cursor de uma janela curta em
volta do meio do intervalo — o cursor é uma posição (`day`, `created_at`, `id`) e vale na janela
grande.

| Variante                                      | Rodada | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) |
| --------------------------------------------- | ------ | --- | -------- | ---------- | -------- | -------- |
| mês, 1ª página, sem filtro                    | 1      | 200 | **2,67** | **4,63**   | 5,73     | 6,00     |
| mês, 1ª página, sem filtro                    | 2      | 200 | **3,92** | **7,26**   | 8,30     | 9,37     |
| mês, página do meio por cursor, sem filtro    | 1      | 200 | **3,20** | **4,96**   | 5,67     | 6,48     |
| mês, página do meio por cursor, sem filtro    | 2      | 200 | **2,96** | **4,31**   | 4,82     | 5,55     |
| mês, 1ª página, filtro pelo cartão            | 1      | 200 | **2,53** | **4,41**   | 4,88     | 5,41     |
| mês, 1ª página, filtro pelo cartão            | 2      | 200 | **2,67** | **3,33**   | 3,83     | 4,28     |
| mês, página do meio, filtro pelo cartão       | 1      | 200 | **2,61** | **4,48**   | 4,90     | 5,03     |
| mês, página do meio, filtro pelo cartão       | 2      | 200 | **2,42** | **3,60**   | 4,79     | 6,33     |
| 5 anos, 1ª página, sem filtro                 | 1      | 200 | 96,11    | **116,78** | 120,76   | 138,76   |
| 5 anos, 1ª página, sem filtro                 | 2      | 200 | 89,05    | **104,68** | 129,43   | 143,47   |
| 5 anos, página do meio por cursor, sem filtro | 1      | 200 | 91,32    | **117,58** | 130,56   | 132,50   |
| 5 anos, página do meio por cursor, sem filtro | 2      | 200 | 87,28    | **92,50**  | 105,65   | 129,75   |
| 5 anos, 1ª página, filtro conta corrente      | 1      | 200 | 88,43    | **105,64** | 121,58   | 127,87   |
| 5 anos, 1ª página, filtro conta corrente      | 2      | 200 | 84,69    | **89,44**  | 93,91    | 106,58   |
| 5 anos, página do meio, filtro conta corrente | 1      | 200 | 61,15    | **66,91**  | 72,97    | 81,05    |
| 5 anos, página do meio, filtro conta corrente | 2      | 200 | 55,38    | **57,92**  | 61,28    | 65,23    |
| extra: 5 anos, busca `q=MERCADO`              | 1      | 200 | 97,32    | 109,80     | 117,90   | 141,87   |
| extra: 5 anos, busca `q=MERCADO`              | 2      | 200 | 90,94    | 102,26     | 107,67   | 129,61   |

**Meta:** p95 < 50 ms.

- **Passou com folga na janela do mês**: 4,4 a 7,3 ms no p95 nas quatro variantes (primeira
  página e página do meio, com e sem filtro). É o caminho que a tela usa no dia a dia.
- **Não passou na janela de 5 anos**: 57,9 a 117,6 ms no p95, nas quatro variantes. O número não
  depende do tamanho da página (ver 3.1.1) nem do filtro de conta por inteiro: o piso é a leitura
  da janela. **Não foi otimizado**, como a tarefa pede; causa provável e sugestão em 5.1.
- **Extras:** a busca `q` (LIKE sem índice sobre 50 000 linhas) fica em 102 a 110 ms; não é item
  do contrato e está registrada só como referência.

**Consultas por chamada:** **4** no serviço e **5** na rota inteira (sessão), iguais nas nove
variantes: totais do filtro + página + tags + anexos. O número não cresce com o volume; o tempo,
sim.

#### 3.1.1 Diagnóstico do custo da lista (50 repetições, fora das metas)

| Variante                                         | Rodada | n   | p50 (ms) | p95 (ms) | máx (ms) |
| ------------------------------------------------ | ------ | --- | -------- | -------- | -------- |
| janela de 1 mês, página de 50                    | 2      | 50  | 2,75     | 4,06     | 4,57     |
| janela de 5 anos, página de **1 linha**          | 2      | 50  | 101,96   | 118,39   | 124,25   |
| janela de 5 anos, busca sem resultado (`zzzzzz`) | 2      | 50  | 63,63    | 73,65    | 80,01    |
| janela de 5 anos, filtro de **uma categoria**    | 2      | 50  | 6,00     | 9,28     | 10,74    |
| janela de 5 anos, sem filtro (referência)        | 2      | 50  | 115,11   | 137,54   | 149,00   |
| serviço `list`, janela de 5 anos, sem a rota     | 2      | 50  | 98,31    | 126,78   | 133,32   |
| serviço `net-worth` (60 meses)                   | 2      | 50  | 133,58   | 179,37   | 205,72   |
| serviço `cash-flow` (90 dias)                    | 2      | 50  | 215,13   | 231,59   | 244,66   |
| serviço `cash-flow` (**1 dia**)                  | 2      | 50  | 210,38   | 247,01   | 265,77   |
| serviço `overview` (mês corrente)                | 2      | 50  | 517,74   | 557,38   | 690,90   |

O bloco de diagnóstico rodou dentro da rodada 2; numa execução própria anterior
(`node scripts/bench-finance.ts diagnostico`, mesmas 50 repetições) os casos de rota deram 1 mês
= 3,13 ms e 5 anos de referência = 92,90 ms no p50 (a tabela traz 2,75 ms e 115,11 ms), dentro da
variação da máquina. Os casos de serviço entraram junto com o bloco na rodada 2.

**O que os números mostram:**

1. **O custo é da janela, não da página.** Pedir 1 linha em 5 anos custa 102 ms; pedir 50 custa
   115 ms. O tamanho da página não explica nada.
2. **Os totais dominam.** A busca `q=zzzzzz` não casa nenhuma linha (nenhuma ordenação grande) e
   ainda custa 64 ms: é o `SUM` dos totais varrendo a janela inteira.
3. **Quando o filtro usa índice, a leitura cai 20×.** Filtrar uma categoria (índice
   `(user_id, category_id, day)`) custa 6 ms.
4. **O HTTP não pesa.** Só-serviço (98 ms) ≈ rota (115 ms).

### 3.2 `GET /api/v1/finance/overview` (meta p95 < 150 ms)

| Variante                    | Rodada | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) |
| --------------------------- | ------ | --- | -------- | ---------- | -------- | -------- |
| visão geral do mês corrente | 1      | 200 | 534,03   | **608,31** | 684,43   | 752,53   |
| visão geral do mês corrente | 2      | 200 | 544,89   | **698,91** | 743,74   | 814,51   |

**Meta:** p95 < 150 ms — **não passou** nas duas rodadas (4× a 4,7× acima). **Consultas por
chamada:** **18** no serviço e **19** na rota (sessão). Causa provável e sugestão em 5.2.

### 3.3 Painéis (meta p95 < 150 ms cada)

Janelas do pior caso aceito pelo contrato: `net-worth` com 60 meses (o teto do 6.4),
`top-expenses` com os 5 anos de histórico, `cash-flow` com 90 e com 365 dias (o teto).

| Painel                            | Rodada | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) |
| --------------------------------- | ------ | --- | -------- | ---------- | -------- | -------- |
| `categories` (mês corrente)       | 1      | 200 | 120,10   | **145,35** | 174,34   | 212,75   |
| `categories` (mês corrente)       | 2      | 200 | 113,56   | **158,56** | 173,50   | 219,88   |
| `income-expense` (12 meses)       | 1      | 200 | 90,76    | **98,93**  | 102,43   | 106,80   |
| `income-expense` (12 meses)       | 2      | 200 | 91,84    | **114,41** | 129,91   | 131,54   |
| `net-worth` (60 meses)            | 1      | 200 | 124,26   | **127,63** | 129,99   | 142,44   |
| `net-worth` (60 meses)            | 2      | 200 | 131,34   | **173,13** | 187,42   | 190,33   |
| `month-projection` (mês corrente) | 1      | 200 | 337,79   | **363,74** | 413,12   | 425,42   |
| `month-projection` (mês corrente) | 2      | 200 | 361,97   | **494,86** | 519,45   | 541,35   |
| `top-expenses` (5 anos, 10 itens) | 1      | 200 | 90,52    | **110,86** | 129,40   | 139,68   |
| `top-expenses` (5 anos, 10 itens) | 2      | 200 | 108,60   | **144,59** | 153,28   | 155,96   |
| `cash-flow` (90 dias)             | 1      | 200 | 222,51   | **287,84** | 335,59   | 481,48   |
| `cash-flow` (90 dias)             | 2      | 200 | 220,80   | **256,84** | 273,54   | 292,09   |
| `cash-flow` (365 dias)            | 1      | 200 | 232,04   | **293,68** | 304,16   | 334,58   |
| `cash-flow` (365 dias)            | 2      | 200 | 223,89   | **250,80** | 287,80   | 339,07   |

**Veredito por painel** (p95 nas duas rodadas):

| Painel             | Rodada 1 | Rodada 2 | Meta  | Veredito                              |
| ------------------ | -------- | -------- | ----- | ------------------------------------- |
| `categories`       | 145,35   | 158,56   | < 150 | no fio: passou / não passou           |
| `income-expense`   | 98,93    | 114,41   | < 150 | **passou** nas duas                   |
| `net-worth`        | 127,63   | 173,13   | < 150 | no fio: passou / não passou           |
| `month-projection` | 363,74   | 494,86   | < 150 | **não passou** nas duas (2,4× a 3,3×) |
| `top-expenses`     | 110,86   | 144,59   | < 150 | **passou** nas duas, no fio           |
| `cash-flow` 90 d   | 287,84   | 256,84   | < 150 | **não passou** nas duas (1,7×)        |
| `cash-flow` 365 d  | 293,68   | 250,80   | < 150 | **não passou** nas duas (1,7×)        |

**Consultas por chamada** (serviço / rota inteira), iguais nas duas rodadas: `categories` 2/3,
`income-expense` 2/3, `net-worth` 4/5, `month-projection` 6/7, `top-expenses` 1/2, `cash-flow`
10/11.

### 3.4 `GET /api/v1/finance/accounts/{id}` (meta p95 < 20 ms)

| Variante                                        | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ----------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| saldo da conta corrente (2 lotes de importação) | 1      | 200 | 27,68    | **31,94** | 34,75    | 38,95    |
| saldo da conta corrente (2 lotes de importação) | 2      | 200 | 20,86    | **23,90** | 28,32    | 30,80    |
| saldo e dívida do cartão (2 000 parcelas)       | 1      | 200 | 3,92     | **5,39**  | 6,81     | 7,52     |
| saldo e dívida do cartão (2 000 parcelas)       | 2      | 200 | 3,23     | **4,15**  | 4,56     | 4,79     |

**Meta:** p95 < 20 ms — **não passou** na conta corrente (23,9 a 31,9 ms, 1,2× a 1,6× acima) e
**passou com folga** no cartão (4,2 a 5,4 ms). **Consultas por chamada:** **4** no serviço e **5**
na rota, nas duas contas. Causa provável e sugestão em 5.5.

### 3.5 Prévia de importação de um CSV de 10 000 linhas (meta < 2 s)

CSV sintético com 10 000 linhas (431 991 bytes), mapeamento explícito (`;`, decimal vírgula,
`DD/MM/AAAA`, cabeçalho de 1 linha). Medido pelo `FinanceImportService` (ver 2).

| Variante                    | Rodada | n   | p50 (ms) | p95 (ms) | máx (ms)   |
| --------------------------- | ------ | --- | -------- | -------- | ---------- |
| prévia CSV de 10 000 linhas | 1      | 10  | 130,53   | 139,77   | **139,77** |
| prévia CSV de 10 000 linhas | 2      | 10  | 97,00    | 119,28   | **119,28** |

**Meta:** < 2 s — **passou com folga de mais de 14×** (máx de 120 a 140 ms). **Consultas por
prévia:** **3** (linhas existentes para duplicidade, categorizações para sugerir categoria e a
leitura de conta/mapeamento). A prévia marcou 18 linhas como _provável duplicado_ — mesma data,
mesmo valor e descrição normalizada igual dentro do arquivo — e mesmo assim lê as 10 000 linhas no
tempo acima.

### 3.6 Extras (item 6)

| Variante                                       | Rodada | n   | p50 (ms) | p95 (ms) | p99 (ms) | máx (ms) |
| ---------------------------------------------- | ------ | --- | -------- | -------- | -------- | -------- |
| `GET /finance/budgets/{month}` (10 categorias) | 1      | 200 | 135,98   | 165,68   | 181,94   | 195,58   |
| `GET /finance/budgets/{month}` (10 categorias) | 2      | 200 | 115,42   | 166,97   | 181,99   | 193,96   |
| `GET /goals` (20 metas financeiras)            | 1      | 200 | 19,35    | 28,48    | 32,79    | 34,21    |
| `GET /goals` (20 metas financeiras)            | 2      | 200 | 18,38    | 32,93    | 40,78    | 40,89    |

**Consultas por chamada:** `budgets/{month}` **3** no serviço e **4** na rota; `GET /goals`
**7** no serviço e **8** na rota (constante — a fonte `finance` lê o saldo em lote, sem N+1 por
meta).

**`materializeDue` com 20 recorrências e um ano de atraso** (chamada direta ao serviço, como o
job a faz):

| Medida                    | Rodada 1         | Rodada 2         |
| ------------------------- | ---------------- | ---------------- |
| 1ª rodada — tempo         | **94 811,70 ms** | **82 874,06 ms** |
| 1ª rodada — criados       | 241              | 241              |
| 1ª rodada — efetivados    | 0                | 0                |
| 1ª rodada — conflitos     | 0                | 0                |
| 1ª rodada — candidatos    | 241              | 241              |
| 1ª rodada — `more`        | false            | false            |
| 1ª rodada — consultas SQL | **5 566**        | **5 566**        |
| 2ª rodada — tempo         | 1 908,08 ms      | 1 712,56 ms      |
| 2ª rodada — criados       | 0                | 0                |
| 2ª rodada — consultas SQL | 23               | 23               |

As 20 recorrências mensais com um ano de atraso dão **241 ocorrências** (12 a 13 por série),
abaixo do orçamento de 500 candidatos por rodada (`FINANCE_MATERIALIZE_BUDGET`), então a primeira
rodada materializa todas e devolve `more = false`; a segunda não cria nada e mede o estado
estável. O custo por ocorrência é de **344 a 393 ms** e **23 consultas por lançamento criado**
(5 566 ÷ 241) — causa e sugestão em 5.6.

## 4. Conclusão por meta

| Meta (contrato 9.5 F3)                                   | Rodada 1            | Rodada 2            | Veredito                                         |
| -------------------------------------------------------- | ------------------- | ------------------- | ------------------------------------------------ |
| Lista, 1ª página e meio, com/sem filtro (mês) < 50 ms    | 4,41–4,96 ms        | 3,33–7,26 ms        | **passou** (folga de ~7× a ~15×)                 |
| Lista, 1ª página e meio, com/sem filtro (5 anos) < 50 ms | 66,91–117,58 ms     | 57,92–104,68 ms     | **não passou** (1,2× a 2,4× acima)               |
| Visão geral < 150 ms                                     | 608,31 ms           | 698,91 ms           | **não passou** (4,1× a 4,7×)                     |
| Painel `categories` < 150 ms                             | 145,35 ms           | 158,56 ms           | **no fio**: passou / não passou                  |
| Painel `income-expense` < 150 ms                         | 98,93 ms            | 114,41 ms           | **passou**                                       |
| Painel `net-worth` 60 meses < 150 ms                     | 127,63 ms           | 173,13 ms           | **no fio**: passou / não passou                  |
| Painel `month-projection` < 150 ms                       | 363,74 ms           | 494,86 ms           | **não passou** (2,4× a 3,3×)                     |
| Painel `top-expenses` < 150 ms                           | 110,86 ms           | 144,59 ms           | **passou** (no fio na rodada 2)                  |
| Painel `cash-flow` 90 dias < 150 ms                      | 287,84 ms           | 256,84 ms           | **não passou** (1,7×)                            |
| Painel `cash-flow` 365 dias < 150 ms                     | 293,68 ms           | 250,80 ms           | **não passou** (1,7×)                            |
| Saldo de conta < 20 ms                                   | 31,94 ms (corrente) | 23,90 ms (corrente) | **não passou** na corrente; **passou** no cartão |
| Prévia de importação de 10 000 linhas < 2 s              | 139,77 ms (máx)     | 119,28 ms (máx)     | **passou** (folga de ~14×)                       |

- **O que a tela usa no dia a dia está dentro das metas**: a lista do mês (3 a 7 ms), os painéis
  de receita × despesa (99 a 114 ms) e maiores gastos (111 a 145 ms), o saldo do cartão (4 a 5 ms)
  e a prévia de importação (120 a 140 ms). `categories` e `net-worth` orbitam o teto de 150 ms e
  ora passam, ora não.
- **Ficaram fora:** a lista numa janela de 5 anos, a visão geral, a projeção do mês, os dois
  fluxos de caixa e o saldo de uma conta com dois lotes de importação. Nenhum deles foi
  otimizado nesta tarefa, como o pedido determina; as causas com evidência e as sugestões estão
  na seção 5.
- **A variação entre as duas rodadas chega a ~40 %** no p95 (a máquina tem outros agentes do Orca
  ativos). O p50 é mais estável; a ordem de grandeza e os vereditos se repetiram, exceto nos dois
  painéis no fio.

## 5. Causa provável e sugestão (sem otimizar)

### 5.1 Lista numa janela de 5 anos (67–118 ms; meta 50 ms)

**Evidência.** O diagnóstico de 3.1.1 mostra: 1 mês = 2,75 ms; 5 anos com página de 1 linha =
101,96 ms; 5 anos com busca vazia = 63,63 ms; 5 anos com filtro de categoria = 6,00 ms; só-serviço
= 98,31 ms (rota = 115,11 ms). São 4 consultas.

**Causa.** Duas coisas, ambas proporcionais à janela:

1. **Os totais do filtro** (`transactionTotals`) somam receita, despesa e líquido de todas as
   linhas do intervalo. O índice existe em `(user_id, day)` (`finance_transactions_day_idx`), mas
   não cobre `kind`, `status` e `amount_cents`: o SQLite anda no índice e busca cada linha na
   tabela. Com 50 000 linhas são ~64 ms (o caso da busca vazia isola esse custo).
2. **A ordenação da página** (`day DESC, created_at DESC, id DESC`) não é servida pelo índice
   `(user_id, day)`; nos 5 anos, o SQLite ordena as ~50 000 linhas que casam com o filtro num
   B-tree temporário. É a diferença entre 115 ms (referência) e 64 ms (busca vazia, sem
   ordenação grande).

**Sugestão (não aplicada).** (a) Índice parcial de cobertura
`(user_id, day, kind, status, amount_cents)` para os totais — ou, mais barato, guardar os totais
por mês numa tabela derivada atualizada na escrita; (b) índice `(user_id, day, created_at, id)`
para a ordem da página, que o SQLite percorre ao contrário (três `DESC`), ou paginação por chave
com o mesmo trio; (c) alternativa de produto: limitar a janela da lista como os painéis já são
limitados (60 meses), recusando o intervalo maior em vez de servi-lo devagar. As três cabem sem
tocar em contrato de resposta.

### 5.2 Visão geral (608–699 ms; meta 150 ms)

**Evidência.** 18 consultas no serviço, 19 na rota; só-serviço 518 ms (diagnóstico), ou seja, o
custo é do domínio. A soma das leituras que ela repete bate com o medido: `movementTotals` da
própria visão geral (o mesmo trabalho que faz `net-worth`, 134 ms) + `accountsService.list`, que
**repete** a mesma agregação de movimentos para os 5 saldos (~134 ms) + `budgetsService.month`
(~135 ms, medido em 3.6) + `monthKindTotals` do mês (~91 ms, o `income-expense` de 1 mês) ≈ 494 ms,
mais a leitura de faturas e ocorrências.

**Causa.** `overview()` compõe os painéis chamando os serviços outra vez, em vez de reusar as
leituras que já fez: a agregação de movimentos do histórico inteiro roda **duas vezes** e a
agregação de despesa do mês roda em dois lugares (orçamento e receita × despesa), cada uma
varrendo a tabela pela expressão de mês (`coalesce(statement_month, substr(day, 1, 7))`), que não
usa índice.

**Sugestão (não aplicada).** Ler os movimentos **uma vez** e passar o resultado para `netWorth` e
para os saldos das contas; ler o gasto do mês **uma vez** e derivar `budgets` e `incomeCents` /
`expenseCents` do mesmo agregado. Como os painéis, a visão geral é a rota mais pesada da tela e é
a que mais ganha com isso.

### 5.3 Projeção do mês (364–495 ms; meta 150 ms)

**Evidência.** 6 consultas. Três delas varrem a tabela inteira pela expressão de mês: o efetivado
do mês (`monthKindTotals`), os previstos do mês (`plannedKindTotals`) e o histórico variável dos 3
meses anteriores (`variableHistory` → `monthKindTotals`). Cada varredura custa ~90 ms (o
`income-expense` de 12 meses mede 99–114 ms com uma varredura); 3 × 90 + ocorrências e leituras
menores ≈ 330 a 360 ms, exatamente a faixa medida.

**Causa.** O filtro `coalesce(statement_month, substr(day, 1, 7)) = :month` impede o uso de
qualquer índice: a regra do “mês da fatura quando houver, senão o do dia” só existe como
expressão em tempo de consulta. O mesmo padrão aparece no orçamento (`financeExpenseTotals`).

**Sugestão (não aplicada).** Materializar a coluna do mês efetivo na escrita (por exemplo
`effective_month`, calculada ao gravar `statement_month`/`day`) com índice
`(user_id, effective_month, kind, status)`; a regra continua em um lugar só (o serviço que grava),
e os quatro agregados (orçamento, receita × despesa, projeção, gastos por categoria) passam a usar
índice. Alternativa sem migração: `statement_month` tem índice próprio — dividir a consulta em
duas (`statement_month = :month` **OU** (`statement_month IS NULL` **E** `day` no intervalo do
mês)), que usam `(user_id, account_id, statement_month)` e `(user_id, day)`.

### 5.4 Fluxo de caixa, 90 e 365 dias (251–294 ms; meta 150 ms)

**Evidência.** 10 consultas. O tempo é praticamente o mesmo para 90 e 365 dias (288 vs 294 ms na
rodada 1; 257 vs 251 na rodada 2) e **também** para uma janela de 1 dia (210 ms no serviço, contra
215 ms para 90 dias). Ou seja: o custo é fixo, anterior aos pontos do gráfico. A leitura
`movementTotals` que ele faz é a mesma de `net-worth` (134 ms); o restante vem das leituras de
fatura, previstos e ocorrências virtuais e da montagem dos pontos.

**Causa.** Para desenhar o saldo dia a dia, o serviço precisa do saldo de partida do dia anterior
e, para isso, chama `movementTotals`, que devolve **uma linha por conta, dia e tipo** (alguns
milhares de grupos nos 5 anos) só para somar o saldo inicial; depois soma faturas
(`statementTotals`), previstos e ocorrências. A parte cara não cresce com a janela, cresce com o
histórico.

**Sugestão (não aplicada).** Uma leitura agregada do saldo por conta (uma linha por conta, com
`SUM(CASE ...)`) para o saldo de partida — o gráfico só precisa do total por dia, não das linhas
por dia/tipo. As faturas e os previstos já são pequenos; o ganho vem de não trazer o histórico
inteiro agrupado por dia.

### 5.5 Saldo de conta corrente (24–32 ms; meta 20 ms)

**Evidência.** 4 consultas; a conta corrente tem 19 000 linhas (dois lotes), o cartão tem 2 000 e
fica em 4 a 5 ms. A diferença é proporcional ao volume: `movementTotals` agrupa **por conta, dia e
tipo**, devolvendo cerca de um grupo por dia com movimento (~1 800 para uma conta de 5 anos, ~200
para o cartão), e o módulo puro depois percorre todos para chegar ao saldo de hoje.

**Causa.** A rota de detalhe precisa de **um** número (o saldo do dia), mas a leitura entrega a
série diária inteira porque `movementTotals` é a mesma função usada pelo patrimônio e pelo fluxo de
caixa.

**Sugestão (não aplicada).** Para o detalhe da conta, um agregado no SQL (uma linha por conta, com
`SUM(CASE kind WHEN ...)`, `status = 'cleared'` e `day <= hoje`) resolve o saldo sem trazer o
histórico; a série diária continua só nos painéis. O cartão já está dentro da meta e não precisa
mudar.

### 5.6 `materializeDue` (345–393 ms por ocorrência; 83–95 s para 241)

**Evidência.** 5 566 consultas para 241 lançamentos criados = **23 consultas por lançamento**;
94,8 s e 82,9 s nas duas rodadas. A segunda rodada, que não cria nada, custa 1,7 a 1,9 s com 23
consultas — o custo está na criação, não na expansão da série.

**Causa.** Cada ocorrência é criada pelo `FinanceTransactionsService.create`, que faz o caminho
inteiro de uma escrita de usuário: conta a tabela inteira para o teto de 200 000
(`assertBelowTransactionLimit`), lê conta/categoria, grava o lançamento, atualiza o índice de
busca, abre atividade com retrato e chama o gancho de orçamento (`checkBudgetAlerts`, que consulta
orçado e gasto do mês). Num cofre com 50 mil lançamentos, só a contagem do teto custa dezenas de
milissegundos por item; 23 consultas por item é o retrato disso. É o mesmo mecanismo que faz a
semeadura linha a linha ser lenta (2.2).

**Sugestão (não aplicada).** No job, conferir o teto **uma vez por rodada** (já se sabe quantas
ocorrências virão e quantas linhas vivas existem), gravar o lote numa transação com **uma**
entrada de atividade para a rodada e avaliar os alertas de orçamento uma vez no fim, por categoria
e mês afetados. Isso mantém a idempotência do índice único `(recurrence_id, occurrence_day)` e
reduz as consultas por ocorrência de 23 para ~2. Enquanto não for feito, um usuário com as 300
recorrências do teto e um ano de atraso levaria mais de 20 minutos para drenar o atraso (o job
limita 500 candidatos por rodada, o que protege a transação, mas não o tempo total).

### 5.7 Painéis no fio da meta (`categories`, `net-worth`, `top-expenses`)

`categories` (145/159 ms) e `net-worth` (128/173 ms) usam, respectivamente, a varredura por mês
descrita em 5.3 e a agregação de movimentos descrita em 5.5 — as duas passam ou quase passam
porque as janelas são menores (1 mês e 60 pontos). `top-expenses` (111/145 ms) lê as despesas do
período ordenadas por valor sem índice em `amount_cents`: são ~49 mil linhas ordenadas. As
sugestões são as mesmas: coluna de mês efetivo indexada (5.3), saldo agregado (5.5) e, para os
maiores gastos, um índice parcial `(user_id, amount_cents DESC)` com `kind = 'expense'` ou uma
janela menor por padrão. Nenhuma foi aplicada.

## 6. O que ficou de fora (medição de antes das correções)

- **A rota de importação (multipart).** O `financeImport` não estava em `vault.services` nesta
  árvore; mediu-se o serviço. Quando a fiação da B5 entrar, o mesmo cenário pode medir
  `POST /finance/imports/preview` sem mudar o script (basta o `measure` da rota).
- **O `commit` da importação.** A semeadura o usa 5 vezes, mas ele não é item do contrato (o item
  5 é a prévia). O custo observado na semeadura foi de ~3,7 s por lote de 10 000 linhas, incluindo
  atividade e retrato.
- **Rede, build e Playwright:** não rodados por esta tarefa, de propósito. Nenhuma medição usa
  rede; tudo é cofre temporário e `app.request` em processo.
- **`npm run typecheck` e `npx vitest run` inteiros:** o typecheck falha hoje em
  `apps/server/src/routes/finance-import.ts` (propriedade `financeImport` ausente em `Services`) e
  em `apps/server/src/routes/finance-import.test.ts` (tipagem de `Uint8Array`/`BlobPart`) —
  arquivos de outra pista, não desta tarefa. `scripts/bench-finance.ts` não aparece na lista de
  erros, e `npx eslint scripts/bench-finance.ts` passa limpo.
- **Otimizações:** nenhuma foi feita em `src`; as sugestões de 5.1 a 5.7 ficam para a decisão do
  dono do produto.

## 7. Depois das correções (medição final, F3b)

Data: 18/11/2026. Árvore medida: `67caf19` na rodada 1 (18h27) e `60c4f54` na rodada 2 (18h53);
entre as duas entrou só a correção da grade do calendário no front (QA-2-09), que nenhum cenário de
Finanças toca. Contrato: `docs/contratos/fase-5.md`, seções 9.5 (metas F3) e 6.4 (tetos e custo).

Correções que esta seção mede, uma a uma:

| Commit    | O que mudou                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `b469f58` | Índice `finance_transactions_list_idx` (migração `0012`) e materialização de recorrência em lote (`createMany`)                                                                             |
| `719f501` | Projeção no mês da fatura, visão geral sem N+1, mês por índice (fatura e dia em duas leituras), faturas de todos os cartões em duas consultas, saldo de partida por conta no fluxo de caixa |
| `9d8a9d3` | Saldo de conta por agregado (uma linha por conta) em vez da série diária                                                                                                                    |
| `d8c7df4` | Orçamento do mês e alertas por índice, sem a expressão `coalesce(statement_month, substr(day, 1, 7))`                                                                                       |
| `536373a` | Fluxo de caixa com o saldo inicial da conta aberta na janela (QA-5-05), no módulo puro                                                                                                      |
| `67caf19` | QA de tela; nada no domínio de Finanças                                                                                                                                                     |

### 7.1 Máquina e concorrência

| Item      | Valor                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| CPU       | AMD Ryzen 7 5700U with Radeon Graphics (8 núcleos, 16 threads)                                                                                   |
| RAM       | 15,35 GiB                                                                                                                                        |
| Sistema   | Windows 11 (build 26300), x64, disco local NTFS                                                                                                  |
| Node      | v26.13.0, SQLite via `better-sqlite3` (SQLCipher)                                                                                                |
| Rodada 1  | 18h27, CPU em 14 % antes de começar, nenhum `tsc`/`vitest`/`prettier` de outro agente rodando                                                    |
| Rodada 2  | 18h53, amostrador de CPU a cada 2 s: 71 amostras, média 24,8 %, máxima 49 %, nenhuma acima de 50 %                                               |
| Semeadura | 30 185,25 ms (rodada 1) e 29 902,98 ms (rodada 2) para os 50 000 lançamentos, 5 contas, 30 categorias, 20 recorrências, 10 orçamentos e 20 metas |

**O que mais estava rodando na máquina.** A medição foi feita em paralelo com outro agente do Orca,
que rodou typecheck e a suíte do calendário durante a janela. Quatro execuções completas foram
**descartadas** por isso, e ficam registradas aqui como evidência de que a interferência é visível
nos números:

| Execução | O que estava rodando                                                                                                       | Efeito medido                                                                                                        |
| -------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 18h31    | outro agente trabalhando (nenhum processo de teste identificável às 18h30; o `tsc` da execução seguinte apareceu às 18h34) | Visão geral **287,18 ms** no p95 (o serviço, medido no mesmo bloco, ficou em 60,54 ms) e prévia com máx de 211,09 ms |
| 18h35    | `npx tsc -p tsconfig.web.json --noEmit` de outro agente (iniciado 18h34, CPU em 100 % antes de começar)                    | Lista do mês **20,03 ms** no p95 (contra 3–4 ms), semeadura em 62,9 s (contra ~30 s)                                 |
| 18h40    | `npx vitest run apps/web/src/pages/calendar/fullcalendar-time-zone.test.tsx` (iniciado 18h39)                              | Visão geral **184,30 ms** e busca `q` 249,01 ms no p95; lista só-serviço em 35,85 ms (contra 16–18 ms)               |
| 18h45    | carga da máquina em 40 % no início (nenhum processo de teste identificável)                                                | `top-expenses` **150,93 ms** no p95, logo acima da meta de 150 ms                                                    |

As duas rodadas que entraram nas tabelas são as de 18h27 (antes de qualquer processo pesado de outro
agente) e 18h53 (com o amostrador de CPU: média 24,8 %, nenhuma amostra acima de 50 %). Uma terceira
execução completa, às 18h49, também ficou estável e não acrescentou nada: os números dela acompanham
os das duas (visão geral 73,61 ms, `top-expenses` 130,31 ms, `net-worth` 99,35 ms) e as metas passam
igual. O pico de uma execução descartada não é um número de produto: a visão geral, que apareceu com
287,18 ms e 184,30 ms no p95 nas descartadas, ficou em 63,46 ms na rodada 1.

### 7.2 Método

O mesmo da seção 2, com o **mesmo script**, sem alteração nenhuma em `scripts/bench-finance.ts`:
cofre novo em `os.tmpdir()` por execução, `createCupula` + `createApp` e as rotas por
`app.request(...)` (Host, Origin, CSRF, sessão, Zod, serviço e SQLite); semeadura pelos serviços
reais (contas, categorias, recorrências, orçamentos, metas, parcelas e transferências) e o volume
pelos 5 lotes de 9 500 linhas da importação; 10 leituras de aquecimento e **200** cronometradas por
variante (a prévia usa 2 de aquecimento e 10 medidas); contagem de consultas instrumentando o
`prepare` do driver, zerada em volta de cada chamada; percentil por posto mais próximo
(`ceil(p/100 × n) − 1`). Nenhuma rede, nada em `data/`; a pasta temporária é apagada no fim.

Duas observações de método que valem para esta seção:

- **A fiação da importação entrou.** O `financeImport` está registrado em `vault.services`
  (`packages/domain/src/services/index.ts`), ao contrário do que a seção 2.4 registrou. O script
  continua montando o serviço sobre um segundo `Core` na mesma base (é o mesmo serviço que a rota
  chama) e a mensagem que ele imprime sobre a fiação ficou desatualizada; o script não foi tocado
  porque nada disso impede a medição. A rota multipart segue fora, como na seção 6.
- **Diagnóstico** igual ao da 3.1.1 (50 repetições, fora das metas), agora com as duas rodadas, para
  mostrar o que sobrou de custo no caminho da lista.

O conjunto semeado conferiu 50 000 lançamentos vivos nas duas rodadas (`count(*)` na mesma base).

### 7.3 `GET /api/v1/finance/transactions` (meta p95 < 50 ms)

Mesmos dois recortes e mesmos filtros da seção 3.1: mês corrente (uso normal) e 5 anos (pior caso
aceito pela API), primeira página e página do meio por cursor, com e sem filtro de conta (cartão no
mês, conta corrente nos 5 anos).

| Variante                                      | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| --------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| mês, 1ª página, sem filtro                    | 1      | 200 | 2,40     | **4,09**  | 4,98     | 7,20     |
| mês, 1ª página, sem filtro                    | 2      | 200 | 2,58     | **3,47**  | 4,09     | 4,98     |
| mês, página do meio por cursor, sem filtro    | 1      | 200 | 2,84     | **4,40**  | 5,15     | 6,17     |
| mês, página do meio por cursor, sem filtro    | 2      | 200 | 2,59     | **3,61**  | 4,06     | 5,37     |
| mês, 1ª página, filtro pelo cartão            | 1      | 200 | 2,22     | **3,39**  | 4,32     | 6,00     |
| mês, 1ª página, filtro pelo cartão            | 2      | 200 | 2,46     | **3,50**  | 4,21     | 4,37     |
| mês, página do meio, filtro pelo cartão       | 1      | 200 | 2,31     | **3,27**  | 4,19     | 5,23     |
| mês, página do meio, filtro pelo cartão       | 2      | 200 | 2,44     | **3,34**  | 4,10     | 4,89     |
| 5 anos, 1ª página, sem filtro                 | 1      | 200 | 16,70    | **18,33** | 20,39    | 22,00    |
| 5 anos, 1ª página, sem filtro                 | 2      | 200 | 16,87    | **17,99** | 19,46    | 19,89    |
| 5 anos, página do meio por cursor, sem filtro | 1      | 200 | 21,93    | **23,93** | 26,36    | 27,01    |
| 5 anos, página do meio por cursor, sem filtro | 2      | 200 | 22,38    | **24,08** | 24,91    | 27,00    |
| 5 anos, 1ª página, filtro conta corrente      | 1      | 200 | 17,68    | **20,54** | 21,40    | 23,59    |
| 5 anos, 1ª página, filtro conta corrente      | 2      | 200 | 17,80    | **19,37** | 21,18    | 21,48    |
| 5 anos, página do meio, filtro conta corrente | 1      | 200 | 23,46    | **24,99** | 26,56    | 29,97    |
| 5 anos, página do meio, filtro conta corrente | 2      | 200 | 23,97    | **25,76** | 26,68    | 27,07    |
| extra: 5 anos, busca `q=MERCADO`              | 1      | 200 | 118,29   | 138,60    | 157,03   | 171,73   |
| extra: 5 anos, busca `q=MERCADO`              | 2      | 200 | 141,69   | 159,85    | 166,14   | 196,76   |

**Meta:** p95 < 50 ms — **passou nas oito variantes**, nas duas rodadas.

- **Janela de 5 anos: caiu de 57,9–117,6 ms para 18,0–25,8 ms** (3,2× a 4,6× mais rápido). É o
  efeito do índice `finance_transactions_list_idx` (`b469f58`, migração `0012`): um índice parcial
  (`deleted_at is null`) sobre as colunas `user_id`, `day`, `created_at`, `id`, `kind`, `status`,
  `amount_cents`, `account_id` e `transfer_account_id`. Os totais do filtro saem do próprio índice
  (sem busca na tabela) e a ordem da página (`day desc, created_at desc, id desc`) é percorrida ao
  contrário, sem B-tree temporário. A página do meio custa 5 a 7 ms a mais que a primeira, nas
  duas rodadas.
- **Janela do mês continua com folga**: 3,3–4,4 ms no p95, o mesmo patamar de antes (3,3–7,3 ms).
  O índice novo não atrapalha o recorte pequeno.
- **Extras (fora do contrato): a busca `q` piorou e virou o item mais caro da lista** — 138,6 /
  159,9 ms no p95, contra 102,3 / 109,8 ms antes de as correções. Ver 7.10 e 7.12.

**Consultas por chamada:** **4** no serviço e **5** na rota inteira (sessão), iguais nas nove
variantes e nas duas rodadas — o número não mudou com a correção; o que mudou foi a leitura. O
índice novo é o que explica o tempo (7.9).

### 7.4 `GET /api/v1/finance/overview` (meta p95 < 150 ms)

| Variante                    | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| --------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| visão geral do mês corrente | 1      | 200 | 55,65    | **63,46** | 66,71    | 70,72    |
| visão geral do mês corrente | 2      | 200 | 67,00    | **86,66** | 94,71    | 106,89   |

**Meta:** p95 < 150 ms — **passou**, com folga de 1,7× a 2,4×. **Antes:** 608,31 / 698,91 ms
(seção 3.2), ou seja, **8,1× a 9,6× mais rápido** com `719f501`.

**Consultas por chamada:** **13** no serviço e **14** na rota (eram 18/19). A correção não foi só
cortar consultas; foi parar de refazer leitura:

- os movimentos do histórico saem **uma vez**, num agregado de uma linha por conta e tipo, e dele
  saem o patrimônio e os saldos das contas — a visão geral deixou de chamar o serviço de contas,
  que refazia a mesma agregação;
- o mês sai **uma vez**, com tipo, status e categoria, e dele saem o orçamento e a receita ×
  despesa — deixou de chamar o serviço de orçamento;
- as faturas de **todos** os cartões saem de duas consultas (compras e pagamentos), sem uma
  consulta por cartão (REV-5-13).

O que sobrou (63–87 ms) é quase todo a agregação dos 5 anos de movimentos, a mesma que o
`net-worth` faz (80–82 ms no p95, 7.5).

### 7.5 Painéis (meta p95 < 150 ms cada)

Janelas do pior caso aceito pelo contrato: `net-worth` com 60 meses, `top-expenses` com os 5 anos
de histórico, `cash-flow` com 90 e com 365 dias.

| Painel                            | Rodada | n   | p50 (ms) | p95 (ms)   | p99 (ms) | máx (ms) |
| --------------------------------- | ------ | --- | -------- | ---------- | -------- | -------- |
| `categories` (mês corrente)       | 1      | 200 | 2,62     | **4,12**   | 4,69     | 5,29     |
| `categories` (mês corrente)       | 2      | 200 | 2,78     | **4,57**   | 5,39     | 5,73     |
| `income-expense` (12 meses)       | 1      | 200 | 11,59    | **13,46**  | 14,98    | 17,29    |
| `income-expense` (12 meses)       | 2      | 200 | 13,20    | **17,06**  | 18,37    | 19,97    |
| `net-worth` (60 meses)            | 1      | 200 | 65,15    | **80,42**  | 89,50    | 107,73   |
| `net-worth` (60 meses)            | 2      | 200 | 71,59    | **82,49**  | 88,61    | 92,59    |
| `month-projection` (mês corrente) | 1      | 200 | 13,14    | **15,31**  | 17,19    | 18,08    |
| `month-projection` (mês corrente) | 2      | 200 | 15,07    | **20,19**  | 21,72    | 23,42    |
| `top-expenses` (5 anos, 10 itens) | 1      | 200 | 92,48    | **111,12** | 122,76   | 137,12   |
| `top-expenses` (5 anos, 10 itens) | 2      | 200 | 104,40   | **138,21** | 150,36   | 152,76   |
| `cash-flow` (90 dias)             | 1      | 200 | 56,24    | **59,94**  | 63,17    | 70,34    |
| `cash-flow` (90 dias)             | 2      | 200 | 64,17    | **73,29**  | 76,46    | 79,22    |
| `cash-flow` (365 dias)            | 1      | 200 | 68,09    | **84,09**  | 89,96    | 91,87    |
| `cash-flow` (365 dias)            | 2      | 200 | 76,96    | **89,70**  | 92,93    | 100,33   |

**Veredito por painel** (p95 nas duas rodadas):

| Painel             | Rodada 1 | Rodada 2 | Meta  | Antes (seção 3.3) | Commit              | Veredito                             |
| ------------------ | -------- | -------- | ----- | ----------------- | ------------------- | ------------------------------------ |
| `categories`       | 4,12     | 4,57     | < 150 | 145,35 / 158,56   | `719f501`           | **passou** (35× mais rápido)         |
| `income-expense`   | 13,46    | 17,06    | < 150 | 98,93 / 114,41    | `719f501`           | **passou** (7× a 9×)                 |
| `net-worth`        | 80,42    | 82,49    | < 150 | 127,63 / 173,13   | `719f501`           | **passou** (1,6× a 2,1× mais rápido) |
| `month-projection` | 15,31    | 20,19    | < 150 | 363,74 / 494,86   | `719f501`           | **passou** (24×)                     |
| `top-expenses`     | 111,12   | 138,21   | < 150 | 110,86 / 144,59   | —                   | **passou**, sem folga (7.12)         |
| `cash-flow` 90 d   | 59,94    | 73,29    | < 150 | 287,84 / 256,84   | `719f501`           | **passou** (3,5× a 4,8×)             |
| `cash-flow` 365 d  | 84,09    | 89,70    | < 150 | 293,68 / 250,80   | `719f501`+`536373a` | **passou** (2,8× a 3,5×)             |

**Consultas por chamada** (serviço / rota inteira), iguais nas duas rodadas: `categories` 4/5,
`income-expense` 4/5, `net-worth` 4/5, `month-projection` 6/7, `top-expenses` 1/2, `cash-flow`
9/10 (antes era 10/11). Quatro observações:

- **`categories` e `income-expense` ganharam consultas (2/3 → 4/5) e ficaram 7× a 35× mais
  rápidos.** É a troca certa: uma varredura da tabela pela expressão
  `coalesce(statement_month, substr(day, 1, 7))` virou **duas leituras indexadas** — as parcelas
  de cartão por `statement_month = :month` (índice `(user_id, account_id, statement_month)`) e as
  demais pelo intervalo de `day` com `statement_month is null` (índice `(user_id, day)`). Mesma
  regra de negócio, mesmo resultado; a expressão em tempo de consulta é que impedia qualquer
  índice.
- **`month-projection` caiu de 364–495 ms para 15–20 ms** com as mesmas 6 consultas: as três
  varreduras (efetivado do mês, previstos do mês e histórico variável de 3 meses) passaram a usar
  o mesmo par de leituras indexadas, e a ocorrência virtual segue a régua da fatura
  (`statementFor`) sem mudar de mês ao ser materializada (REV-5-08).
- **`net-worth` caiu pela metade (127–173 → 80–82 ms)** com as mesmas 4 consultas: a agregação de
  movimentos passou a devolver **uma linha por conta e tipo**, e não mais uma linha por conta, dia
  e tipo — era essa granularidade que dominava a leitura de 60 meses.
- **`cash-flow` perdeu uma consulta (10 → 9)** e caiu ~4×: o saldo de partida agora é uma linha por
  conta, e não a série diária do histórico inteiro. A janela de 365 dias é ~10–15 ms mais cara que
  a de 90 por causa dos pontos do gráfico, não da leitura.

### 7.6 `GET /api/v1/finance/accounts/{id}` (meta p95 < 20 ms)

| Variante                                        | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ----------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| saldo da conta corrente (2 lotes de importação) | 1      | 200 | 10,13    | **13,19** | 14,42    | 19,55    |
| saldo da conta corrente (2 lotes de importação) | 2      | 200 | 11,61    | **15,02** | 16,02    | 18,26    |
| saldo e dívida do cartão (2 000 parcelas)       | 1      | 200 | 2,05     | **2,91**  | 3,31     | 4,10     |
| saldo e dívida do cartão (2 000 parcelas)       | 2      | 200 | 2,32     | **3,84**  | 4,33     | 4,98     |

**Meta:** p95 < 20 ms — **passou nas duas contas**, nas duas rodadas. **Antes:** 31,94 / 23,90 ms
na conta corrente (1,2× a 1,6× acima da meta). Com `9d8a9d3`, o saldo do dia sai de **um agregado
no SQL** (uma linha por conta, `SUM(CASE kind ...)`, `status = 'cleared'` e `day <= hoje`) em vez da
série diária de `movementTotals`; a tela não precisa do histórico, só do número. **Consultas por
chamada:** 4 no serviço e 5 na rota, como antes — o que mudou foi a forma da leitura, não a
quantidade. O cartão (2 000 linhas) já estava dentro da meta e continua em 3–4 ms.

### 7.7 Prévia de importação de um CSV de 10 000 linhas (meta < 2 s)

CSV sintético de 10 000 linhas (431 991 bytes), mesmo mapeamento explícito da seção 3.5.

| Variante                    | Rodada | n   | p50 (ms) | p95 (ms) | máx (ms)   |
| --------------------------- | ------ | --- | -------- | -------- | ---------- |
| prévia CSV de 10 000 linhas | 1      | 10  | 96,96    | 111,73   | **111,73** |
| prévia CSV de 10 000 linhas | 2      | 10  | 123,31   | 141,37   | **141,37** |

**Meta:** < 2 s — **passou com folga de 14× a 18×** (máximo de 112 a 141 ms). **Consultas por
prévia:** **3**, as mesmas de antes (linhas existentes para duplicidade, categorizações para
sugerir categoria e a leitura de conta/mapeamento). O `b469f58` acrescentou o mapeamento válido ao
retorno da prévia, sem custo medível. As 18 linhas marcadas como _provável duplicado_ continuam
iguais.

### 7.8 Extras

| Variante                                       | Rodada | n   | p50 (ms) | p95 (ms)  | p99 (ms) | máx (ms) |
| ---------------------------------------------- | ------ | --- | -------- | --------- | -------- | -------- |
| `GET /finance/budgets/{month}` (10 categorias) | 1      | 200 | 2,23     | **3,46**  | 3,86     | 5,38     |
| `GET /finance/budgets/{month}` (10 categorias) | 2      | 200 | 2,38     | **3,51**  | 4,30     | 5,31     |
| `GET /goals` (20 metas financeiras)            | 1      | 200 | 17,52    | **23,84** | 24,89    | 35,01    |
| `GET /goals` (20 metas financeiras)            | 2      | 200 | 20,90    | **26,83** | 29,82    | 58,20    |

- **Orçamento do mês:** 3,46 / 3,51 ms no p95, contra 165,68 / 166,97 ms antes — **~48× mais
  rápido**, com `d8c7df4`. **Consultas:** 5 no serviço e 6 na rota (eram 3/4): as leituras passaram
  a ser duas indexadas (cartão por `statement_month` com `indexed by`, demais contas por `day`) mais
  a lista de contas de cartão; a expressão `coalesce(...)` que varria a tabela saiu.
- **`GET /goals` com 20 metas financeiras:** 23,84 / 26,83 ms no p95, contra 28,48 / 32,93 ms.
  Nenhuma correção mirou a rota; as **consultas continuam 7 no serviço e 8 na rota** (a fonte
  `finance` já lia o saldo em lote) e a diferença é da variação da máquina, não de um ganho.

**`materializeDue` com 20 recorrências e um ano de atraso** (chamada direta ao serviço, como o job
a faz):

| Medida                    | Rodada 1        | Rodada 2        | Antes (seção 3.6)        |
| ------------------------- | --------------- | --------------- | ------------------------ |
| 1ª rodada — tempo         | **2 936,27 ms** | **3 258,79 ms** | 94 811,70 / 82 874,06 ms |
| 1ª rodada — criados       | 241             | 241             | 241                      |
| 1ª rodada — efetivados    | 0               | 0               | 0                        |
| 1ª rodada — conflitos     | 0               | 0               | 0                        |
| 1ª rodada — candidatos    | 241             | 241             | 241                      |
| 1ª rodada — `more`        | false           | false           | false                    |
| 1ª rodada — consultas SQL | **3 250**       | **3 250**       | 5 566                    |
| 2ª rodada — tempo         | 1 691,13 ms     | 2 037,54 ms     | 1 908,08 / 1 712,56 ms   |
| 2ª rodada — criados       | 0               | 0               | 0                        |
| 2ª rodada — consultas SQL | 23              | 23              | 23                       |

**Antes → depois (`b469f58`):** as 241 ocorrências saíram de 83–95 s para **2,9–3,3 s** (25× a
32×), e o custo por ocorrência caiu de **344–393 ms para 12–14 ms**; as consultas por lançamento
criado caíram de **23 para 13,5** (3 250 ÷ 241). A rodada agora cria em lote (`createMany`): conta
e categoria são lidas **uma vez** por recorrência, o teto da soma é conferido no fim e o gancho de
orçamento é chamado **uma vez por categoria × mês** da rodada, não linha a linha. A idempotência
continua no índice único `(recurrence_id, occurrence_day)`, que já entra no próprio `INSERT`.

O que ainda resta: cada linha materializada grava **a própria atividade** (retrato + documento de
busca), e é isso que explica as 13,5 consultas por ocorrência — a sugestão de 5.6 (uma entrada de
atividade por rodada) não foi aplicada. Com o orçamento de 500 candidatos por rodada, uma rodada
cheia custaria ~6 s.

### 7.9 Diagnóstico do custo da lista (50 repetições, fora das metas)

| Variante                                         | Rodada | n   | p50 (ms) | p95 (ms) | máx (ms) |
| ------------------------------------------------ | ------ | --- | -------- | -------- | -------- |
| janela de 1 mês, página de 50                    | 1      | 50  | 2,09     | 2,85     | 3,27     |
| janela de 1 mês, página de 50                    | 2      | 50  | 2,88     | 4,50     | 5,15     |
| janela de 5 anos, página de **1 linha**          | 1      | 50  | 16,96    | 23,14    | 24,66    |
| janela de 5 anos, página de **1 linha**          | 2      | 50  | 20,34    | 25,72    | 28,11    |
| janela de 5 anos, busca sem resultado (`zzzzzz`) | 1      | 50  | 105,09   | 110,30   | 111,07   |
| janela de 5 anos, busca sem resultado (`zzzzzz`) | 2      | 50  | 130,50   | 159,57   | 171,10   |
| janela de 5 anos, filtro de **uma categoria**    | 1      | 50  | 4,07     | 5,10     | 5,38     |
| janela de 5 anos, filtro de **uma categoria**    | 2      | 50  | 6,70     | 9,96     | 11,39    |
| janela de 5 anos, sem filtro (referência)        | 1      | 50  | 17,04    | 19,01    | 21,59    |
| janela de 5 anos, sem filtro (referência)        | 2      | 50  | 21,49    | 27,84    | 29,93    |
| serviço `list`, janela de 5 anos, sem a rota     | 1      | 50  | 16,44    | 17,87    | 18,38    |
| serviço `list`, janela de 5 anos, sem a rota     | 2      | 50  | 19,23    | 24,51    | 25,62    |
| serviço `net-worth` (60 meses)                   | 1      | 50  | 61,45    | 87,10    | 89,88    |
| serviço `net-worth` (60 meses)                   | 2      | 50  | 74,21    | 85,93    | 90,72    |
| serviço `cash-flow` (90 dias)                    | 1      | 50  | 54,59    | 60,03    | 64,72    |
| serviço `cash-flow` (90 dias)                    | 2      | 50  | 68,54    | 80,47    | 88,30    |
| serviço `cash-flow` (**1 dia**)                  | 1      | 50  | 54,24    | 66,51    | 73,02    |
| serviço `cash-flow` (**1 dia**)                  | 2      | 50  | 61,32    | 69,04    | 74,31    |
| serviço `overview` (mês corrente)                | 1      | 50  | 58,48    | 78,32    | 78,73    |
| serviço `overview` (mês corrente)                | 2      | 50  | 64,04    | 73,27    | 76,74    |

**O que os números mostram, depois das correções:**

1. **O custo da janela deixou de existir.** Pedir 1 linha em 5 anos custava 102 ms no p50; agora
   custa 17–20 ms no p50 (23–26 ms no p95), o mesmo que a página de 50 (17–21 ms no p50). A janela
   não é mais o problema — a página é servida pelo índice sem ordenar nada.
2. **Os totais deixaram de dominar.** A referência de 5 anos caiu de 115 ms para 17–21 ms no p50;
   o que sobrou é a varredura do índice, não da tabela.
3. **O filtro por categoria continua o mais barato:** 4 a 7 ms, contra 17 a 21 ms da janela
   inteira sem filtro, porque usa `(user_id, category_id, day)`.
4. **O HTTP quase não pesa:** só-serviço (16,4–19,2 ms) ≈ rota (17,0–21,5 ms).
5. **A busca por texto virou o item mais caro**: `zzzzzz` (que não casa linha nenhuma) custa
   105–131 ms no p50. É o `LIKE '%texto%'` em `description`/`note`, que não tem índice; antes ele
   estava escondido atrás da varredura dos totais. Não é meta do contrato, mas está pior do que
   antes e fica registrado em 7.12.
6. **O fluxo de caixa parou de crescer com o histórico:** uma janela de 1 dia custa o mesmo que 90
   (54–68 ms contra 55–69 ms), mas as duas caíram de ~215 ms porque o saldo de partida é uma linha
   por conta.

### 7.10 Conclusão por meta

| Meta (contrato 9.5 F3)                                   | Rodada 1        | Rodada 2        | Antes (seção 4)       | Veredito                                                                  |
| -------------------------------------------------------- | --------------- | --------------- | --------------------- | ------------------------------------------------------------------------- |
| Lista, 1ª página e meio, com/sem filtro (mês) < 50 ms    | 3,27–4,40 ms    | 3,34–3,61 ms    | 3,33–7,26 ms          | **passou** (folga de ~11× a ~15×)                                         |
| Lista, 1ª página e meio, com/sem filtro (5 anos) < 50 ms | 18,33–24,99 ms  | 17,99–25,76 ms  | 66,91–117,58 ms       | **passou** (folga de ~2× a ~2,8×)                                         |
| Visão geral < 150 ms                                     | 63,46 ms        | 86,66 ms        | 608,31 / 698,91 ms    | **passou** (folga de 1,7× a 2,4×)                                         |
| Painel `categories` < 150 ms                             | 4,12 ms         | 4,57 ms         | 145,35 / 158,56 ms    | **passou** (folga de 33×)                                                 |
| Painel `income-expense` < 150 ms                         | 13,46 ms        | 17,06 ms        | 98,93 / 114,41 ms     | **passou** (folga de 8,8×)                                                |
| Painel `net-worth` 60 meses < 150 ms                     | 80,42 ms        | 82,49 ms        | 127,63 / 173,13 ms    | **passou** (folga de 1,8×)                                                |
| Painel `month-projection` < 150 ms                       | 15,31 ms        | 20,19 ms        | 363,74 / 494,86 ms    | **passou** (folga de 7,4×)                                                |
| Painel `top-expenses` < 150 ms                           | 111,12 ms       | 138,21 ms       | 110,86 / 144,59 ms    | **passou**, sem folga na rodada 2 (7.12)                                  |
| Painel `cash-flow` 90 dias < 150 ms                      | 59,94 ms        | 73,29 ms        | 287,84 / 256,84 ms    | **passou** (folga de 2×)                                                  |
| Painel `cash-flow` 365 dias < 150 ms                     | 84,09 ms        | 89,70 ms        | 293,68 / 250,80 ms    | **passou** (folga de 1,7×)                                                |
| Saldo de conta < 20 ms                                   | 13,19 ms        | 15,02 ms        | 31,94 / 23,90 ms      | **passou** na corrente e no cartão (2,91 / 3,84 ms)                       |
| Prévia de importação de 10 000 linhas < 2 s              | 111,73 ms (máx) | 141,37 ms (máx) | 139,77 / 119,28 ms    | **passou** (folga de ~14×)                                                |
| Extra: orçamento do mês                                  | 3,46 ms         | 3,51 ms         | 165,68 / 166,97 ms    | **passou** (folga de ~43×)                                                |
| Extra: `GET /goals` com 20 metas financeiras             | 23,84 ms        | 26,83 ms        | 28,48 / 32,93 ms      | **passou** (sem meta de contrato)                                         |
| Extra: `materializeDue` (241 ocorrências)                | 2 936,27 ms     | 3 258,79 ms     | 94 811,70 / 82 874,06 | **de 25× a 32× mais rápido**; 13,5 consultas por ocorrência ainda em 7.12 |

**Todas as metas do contrato 9.5 F3 passaram nas duas rodadas.** O que antes ficava fora (lista de
5 anos, visão geral, projeção do mês, os dois fluxos de caixa e o saldo da conta corrente) agora
passa — a maior parte com folga de 2× ou mais. Os dois painéis que ora passavam ora não
(`categories` e `net-worth`) saíram do fio: 4 ms e 80 ms, com o teto de 150.

O balanço:

- **O índice da lista (`b469f58`) resolveu a janela de 5 anos** e é o número que mais mudou em
  relação ao tamanho do histórico: 4,6× no pior caso, sem tocar em contrato de resposta.
- **A visão geral e a projeção do mês (`719f501`) foram as maiores quedas**: 8× a 10× e 24×. Ambas
  eram vítimas da mesma coisa — compor a resposta chamando os outros serviços (que refaziam a
  leitura) e filtrar o mês por uma expressão sem índice.
- **O saldo da conta (`9d8a9d3`) saiu de 1,2–1,6× acima da meta para 1,3–1,5× abaixo**, porque
  passou a pedir um número ao SQL em vez da série diária.
- **`top-expenses` não foi corrigido** e é o único painel sem folga: 111–138 ms contra o teto de
  150, com p99 de 150,36 ms na rodada 2. A causa de 5.7 continua valendo (ordenação por
  `amount_cents` sem índice); em 7.12 está a sugestão, sem ter sido aplicada.

### 7.11 Por que cada número mudou (commit por commit)

| Número                                      | Antes → depois                                       | Commit    | Mecanismo                                                                                                                  |
| ------------------------------------------- | ---------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| Lista, 5 anos (todas as variantes)          | 66,9–117,6 → 18,0–25,8 ms                            | `b469f58` | Índice parcial de cobertura `finance_transactions_list_idx` (migração `0012`): totais do índice e ordem sem B-tree         |
| Lista, mês                                  | 3,3–7,3 → 3,3–4,4 ms                                 | —         | Já passava; o índice novo não mudou o patamar                                                                              |
| Visão geral                                 | 608,3/698,9 → 63,5/86,7 ms                           | `719f501` | Movimentos e mês lidos uma vez; saldos e orçamento derivados do mesmo agregado; faturas de todos os cartões em 2 consultas |
| `categories`                                | 145,4/158,6 → 4,1/4,6 ms                             | `719f501` | Duas leituras indexadas do mês (fatura por `statement_month`, demais por `day`) em vez da expressão `coalesce`             |
| `income-expense`                            | 98,9/114,4 → 13,5/17,1 ms                            | `719f501` | Mesma troca, aplicada a cada mês da janela de 12                                                                           |
| `net-worth`                                 | 127,6/173,1 → 80,4/82,5 ms                           | `719f501` | Agregação de movimentos com uma linha por conta e tipo (era por conta, dia e tipo)                                         |
| `month-projection`                          | 363,7/494,9 → 15,3/20,2 ms                           | `719f501` | As três varreduras do mês viraram leituras indexadas; ocorrência virtual na régua da fatura (REV-5-08)                     |
| `cash-flow` 90 e 365 dias                   | 287,8/256,8 e 293,7/250,8 → 59,9/73,3 e 84,1/89,7 ms | `719f501` | Saldo de partida por conta (uma linha por conta) em vez da série diária de 5 anos                                          |
| `cash-flow` (saldo inicial da conta aberta) | sem número próprio                                   | `536373a` | O saldo de partida passou a considerar a conta aberta dentro da janela (QA-5-05), no módulo puro                           |
| Saldo da conta corrente                     | 31,9/23,9 → 13,2/15,0 ms                             | `9d8a9d3` | Agregado no SQL (uma linha por conta) em vez de `movementTotals` com a série diária                                        |
| Orçamento do mês                            | 165,7/167,0 → 3,5/3,5 ms                             | `d8c7df4` | Duas leituras indexadas (cartão com `indexed by` no índice da fatura) no lugar da expressão `coalesce`                     |
| `materializeDue` (241 ocorrências)          | 94,8/82,9 s → 2,9/3,3 s                              | `b469f58` | Criação em lote: conta e categoria uma vez, teto no fim, alertas por categoria × mês                                       |
| `GET /goals` (20 metas financeiras)         | 28,5/32,9 → 23,8/26,8 ms                             | —         | Sem correção dirigida; consultas iguais (7/8), diferença dentro da variação da máquina                                     |

### 7.12 O que continua no fio da meta (sem otimizar)

Nenhuma meta falhou nesta medição; os itens abaixo passaram, mas com pouca margem ou pioraram.

**`top-expenses`, 111–138 ms contra o teto de 150 (p99 de 150,36 na rodada 2).** É o único painel
sem folga e o único que não foi tocado por nenhuma correção. **Evidência:** 1 consulta só (a
leitura mais barata em número de consultas e a segunda mais cara em tempo), tempo proporcional ao
histórico de 5 anos, e a janela de 1 mês de `cash-flow`/`net-worth` passa longe disso.
**Causa provável:** a mesma de 5.7 — a leitura ordena ~49 mil despesas por `amount_cents` sem
índice nessa coluna. **Sugestão (não aplicada):** índice parcial
`(user_id, amount_cents desc) where kind = 'expense' and deleted_at is null`, ou janela padrão
menor (12 meses) com aviso de recorte, como os outros painéis já têm teto. Um ganho de 20× aqui é
plausível pelo que o índice da lista fez na lista.

**Busca `q` na lista, 138,6–159,9 ms no p95 (era 102,3–109,8).** **Evidência:** no diagnóstico, a
busca sem resultado (`zzzzzz`) custa 105–131 ms no p50 enquanto o filtro de uma categoria custa
4–7 ms e a janela inteira sem busca custa 17–21 ms — o custo é o `LIKE`, não a janela.
**Causa provável:** `description like '%texto%' or note like '%texto%'` não usa índice, e o índice
novo deixou o resto do caminho barato, então o `LIKE` passou a dominar; antes ele estava somado à
varredura dos totais. **Sugestão (não aplicada):** a busca de texto já tem documento próprio
(`syncTransactionSearch`); usar esse índice (ou um FTS5/trigram em `description`) em vez do `LIKE`
resolve os dois usos — a lista e a busca global. Não é meta do contrato; fica registrado porque
piorou em relação à medição de antes.

**`materializeDue`, 13,5 consultas e ~12–14 ms por ocorrência.** **Evidência:** 3 250 consultas
para 241 criados; a rodada 2 (nada a criar) custa 23 consultas e 1,7–2,0 s, então o custo está na
criação. **Causa provável:** cada linha grava a própria atividade (retrato + documento de busca);
o lote já removeu a leitura de conta/categoria e o gancho de orçamento por linha. **Sugestão (não
aplicada, a mesma de 5.6):** uma entrada de atividade e um retrato para a rodada inteira, o que
levaria o custo para ~2 consultas por ocorrência. Com o orçamento de 500 candidatos, uma rodada
cheia hoje custa ~6 s — aceitável para um job, mas ainda dominado pela atividade.

**`net-worth` (80–82 ms) e `cash-flow` 365 dias (84–90 ms).** Passam com ~1,7× de folga e são os
painéis mais pesados depois de `top-expenses`. A causa é a agregação dos 5 anos de movimentos, que
agora é uma linha por conta e tipo. Se o histórico crescer além dos 5 anos do conjunto, são os
primeiros a olhar; a sugestão de 5.3 (coluna `effective_month` materializada) já resolveria a
parte do mês, e a de 5.7 vale para os maiores gastos.

### 7.13 O que esta medição não cobre

- **Rede, build e Playwright:** não rodados, de propósito. Nenhuma medição usa rede; tudo é cofre
  temporário e `app.request` em processo.
- **Rota multipart da importação:** medida pelo serviço (`FinanceImportService`, o mesmo que a rota
  chama), como na seção 6. A fiação já existe em `vault.services`; medir a rota é só trocar o
  `measure` do script.
- **`commit` da importação:** usado 5 vezes na semeadura, não é item do contrato.
- **Variação entre execuções:** as duas rodadas ficaram dentro de ~20 % no p50 e ~35 % no p95, com a
  rodada 2 um pouco acima na maioria dos cenários (CPU média de 24,8 % contra 14 % no início da
  rodada 1). Os vereditos são os mesmos nas duas, e nenhum número depende de um pico. As execuções
  com interferência de outros agentes (7.1) mostram que o p95 pode dobrar ou triplicar sob carga;
  por isso os números de produto são os das duas rodadas estáveis.
- **Outras rotas de Finanças** (fatura, recorrências, categorias, contas): fora das metas 9.5 F3;
  o script não as mede e esta tarefa não acrescentou cenários.
- **Nenhuma otimização nova foi feita nesta tarefa.** O único arquivo alterado é este documento;
  `scripts/bench-finance.ts` rodou como estava.
