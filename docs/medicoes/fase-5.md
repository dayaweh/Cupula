# Medições de desempenho — Finanças (fase 5, seção 9.5 F3)

Data: 18/11/2026. Contrato: `docs/contratos/fase-5.md`, seções 9.5 (metas F3) e 6.4 (tetos e
custo). Commit base: `5fa10f2` (`docs(seguranca): auditoria de seguranca da fase 5 (SEG5)`), com
a árvore de trabalho desta tarefa — os arquivos de Finanças das pistas B5/C1
(`services/finance-import.ts`, `routes/finance-*.ts` e respectivos testes) ainda não estavam
commitados. Nada em `src` foi alterado por esta tarefa: o script, este documento e a linha
`bench:finance` do `package.json` da raiz são os arquivos novos/alterados.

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

## 6. O que ficou de fora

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
