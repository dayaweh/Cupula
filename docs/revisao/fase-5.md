# Revisão de código — Fase 5 (Finanças)

Data: 18/11/2026. Escopo: tudo o que entrou na fase 5 — `git log --oneline 84d97a6..HEAD` (19 commits, de `e6782ab` a `fa407e3`) e `git diff 84d97a6..HEAD --stat` (196 arquivos, 57 522 inserções, 881 remoções): `packages/contracts` (`finance.ts`, `finance-import.ts`, `money.ts`, `goals.ts`, `agenda.ts`, `reminders.ts`, `files.ts`, `activity.ts`), `packages/db` (migração `0011`, tabelas de finanças, reconstrução de `goals`), `packages/domain` (módulos puros `finance/*`, importadores CSV/OFX, exportação; serviços de contas, categorias, lançamentos, recorrências, orçamento, relatórios e importação; provedor da agenda, horizonte de lembretes, fonte `finance` de meta, busca, arquivos, backup), `apps/server` (rotas de contas, categorias, lançamentos, cartão, recorrências, orçamento, painéis e importação) e `apps/web` (cliente, hooks, fake-api, telas de visão geral, lançamentos, contas/cartão, orçamento, recorrências, relatórios e importação) — mais os arquivos **ainda sem commit no disco** no momento da revisão: `services/finance-import.ts`, `routes/finance-import.ts` (+ testes) e `routes/finance-planning.ts` (+ teste). Contrato de referência: `docs/contratos/fase-5.md`; decisão 15 do `PROGRESSO.md`.

Base: `84d97a6` (contrato) até `fa407e3` (`HEAD`), mais o estado do disco. Nenhum arquivo do repositório foi alterado por esta revisão além deste relatório. As sondas rodaram em `packages/domain/src/__revisao-temp.test.ts` (cofre em `os.tmpdir()`, sem rede) e o arquivo foi apagado ao fim; `git status` ficou com os mesmos arquivos de antes. **Atenção:** outro agente estava trabalhando nos mesmos arquivos durante a revisão (`scripts/bench-finance.ts` apareceu no meio dela), então o retrato abaixo é do disco no instante indicado, não uma sentença sobre o estado final da fase.

Legenda de estado: **confirmado** (reproduzido em sonda ou fixado por teste/leitura determinística), **provável** (verificado por leitura, sem reprodução), **sugestão** (melhoria, não defeito).

## 1. Resumo

Veredito: **o núcleo de Finanças está no lugar certo — dinheiro inteiro em centavos, regra de saldo/fatura/orçamento em módulos puros, serviços finos e telas que só formatam —, mas a fase ainda não fecha por dois lados.** O primeiro é a **importação de extrato**: o serviço e as rotas existem no disco, porém a rota multipart é recusada pelo próprio servidor (`415`, porque o `contentTypeGuard` só conhece `POST /files`) e o serviço não está ligado em `Services` (`commit` responde `500`); como consequência, `npm run typecheck` falha com 4 erros e os 12 testes da rota falham, e os 23 testes de domínio da importação estão vermelhos em 10 por um erro do próprio auxiliar de teste. O segundo é a **meta financeira**: o servidor implementa `finance` com `balance`/`saved`, várias contas e aviso de conta removida, mas o formulário de meta no front só oferece `manual` e `habit` — o critério de pronto ("criar a meta 'Reserva de emergência' ligada à poupança e ver o percentual mudar") não é realizável pela interface.

Fora desses dois blocos, o que a fase entrega é sólido: os sinais de saldo (receita soma, despesa subtrai, transferência nas duas pontas, ajuste com o próprio sinal, previsto fora) estão num módulo puro com tabela de casos e são os mesmos na conta, no patrimônio, no fluxo futuro e na meta; a fatura é calculada em `card.ts` com virada de ano, fevereiro e fechamento depois do vencimento; as parcelas dividem o resto na primeira e cada uma cai na fatura seguinte; a materialização de recorrência é idempotente pelo índice único; o orçamento soma a subcategoria na mãe, usa o mês da fatura e não repete o aviso; os painéis descartam transferência e ajuste; e o `fake-api` cobre a área inteira.

Em volta disso, a fase acumula dívida de **regra única**: três caminhos escrevem lançamento sem passar pelo gancho de orçamento (recorrência materializada, importação e o serviço interno de contas), o padrão de orçamento é sobrescrito no lugar e apaga o orçado dos meses anteriores, a edição "esta e as próximas" com dia novo colapsa as faturas, a projeção conta a ocorrência de cartão no mês do dia e muda de mês ao materializar, o `PATCH` de lançamento aceita `pageId` alheio, e o front carrega **duas** implementações de leitura de reais e **dois** conjuntos de helpers de data/fuso (um no fuso do produto, outro no do usuário).

| Prioridade | Quantidade |
| ---------- | ---------- |
| Alta       | 2          |
| Média      | 12         |
| Baixa      | 12         |
| **Total**  | **26**     |

Resultado dos comandos (rodados nesta revisão, no estado do disco descrito):

| Comando                                                                                                                                                                                                                                                        | Resultado                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`                                                                                                                                                                                                                                            | **falha (exit 1)**: 3 erros `financeImport does not exist on type 'Services'` em `routes/finance-import.ts` e 1 `Uint8Array`/`BlobPart` em `routes/finance-import.test.ts` |
| `npx vitest run apps/server/src/routes/finance.test.ts apps/server/src/routes/finance-planning.test.ts apps/server/src/routes.test.ts`                                                                                                                         | ok: 3 arquivos, 45 testes, 5,80 s                                                                                                                                          |
| `npx vitest run apps/server/src/routes/finance-import.test.ts`                                                                                                                                                                                                 | **falha: 12 de 12** (prévia responde `415`; `commit` responde `500`)                                                                                                       |
| `npx vitest run packages/domain/src/finance packages/domain/src/services/finance-*.test.ts packages/domain/src/finance-jobs.test.ts packages/contracts/src/finance.test.ts packages/contracts/src/finance-import.test.ts packages/contracts/src/money.test.ts` | **falha: 1 arquivo, 10 testes** (`services/finance-import.test.ts`, todos pelo mesmo motivo); 23 arquivos e 597 testes passam (607 no total)                               |
| `npx vitest run apps/web/src/pages/finance apps/web/src/api/finance-hooks.test.tsx apps/web/src/api/finance.test.ts apps/web/src/api/finance-import.test.ts apps/web/src/api/finance-import-hooks.test.tsx apps/web/src/test/fake-api.test.ts`                 | ok: 19 arquivos, 165 testes, 12,24 s                                                                                                                                       |
| `npx prettier --write docs/revisao/fase-5.md`                                                                                                                                                                                                                  | executado; `--check` no arquivo passa depois da formatação (seção 7)                                                                                                       |
| `npx eslint docs/revisao/fase-5.md`                                                                                                                                                                                                                            | 0 erros; 1 aviso ("File ignored because no matching configuration"): o ESLint do projeto não cobre Markdown (seção 7)                                                      |
| sondas fora da suíte                                                                                                                                                                                                                                           | `packages/domain/src/__revisao-temp.test.ts`, 4 sondas (A–D) + 1 medição de consultas; arquivo temporário removido ao fim (1.1)                                            |

A suíte inteira não foi rodada: a tarefa diz que não é preciso, e o disco estava sendo editado por outro agente (rodar tudo capturaria falhas de trabalho em andamento, não da fase). Os números acima são dos pacotes e arquivos diretamente afetados.

### 1.1 Sondas do teste temporário

| Caso | O que fazia                                                                                                                                         | Resultado                                                                                                                                                            |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | Compra de R$ 300,00 em 3× no cartão (fecha dia 3), parcelas em fev/mar/abr; `update` da 2ª parcela com `{ day: '2026-03-04' }` e escopo `following` | **confirmou o defeito**: as parcelas 2 e 3 ficam com o mesmo dia `2026-03-04` e **ambas** com `statement_month = 2026-04` — duas parcelas na mesma fatura (REV-5-04) |
| B    | `setDefault(Alimentação, 800, 2026-01)`, leitura de janeiro; depois `setDefault(…, 900, 2026-03)` e leitura de janeiro e fevereiro                  | **confirmou o defeito**: janeiro e fevereiro passam a devolver `items: []` — o orçado dos meses anteriores desaparece (REV-5-05)                                     |
| C    | Recorrência de despesa no cartão (dia 20) no mês de maio; projeção de maio e junho antes e depois de `materializeDue('2026-05-20')`                 | **confirmou o defeito**: antes, maio previsto = 12 000 e junho = 0; depois de materializada, maio = 0 e junho = 12 000 (REV-5-08)                                    |
| D    | Orçamento de 10 000 em "Assinaturas"; recorrência de 9 000 com `autoClear` materializada no dia; mesma despesa criada direto em outra categoria     | **confirmou o defeito**: a despesa direta gera aviso no sino (80 %); a recorrência materializada leva a categoria a 90 % **sem** aviso (REV-5-06)                    |
| E    | Contagem de `sqlite.prepare` em `overview()` com 1 conta sem cartão e com 5 cartões                                                                 | 15 consultas → 25 consultas (2 por cartão): N+1 na visão geral (REV-5-13)                                                                                            |

## 2. Tabela de achados

| Id       | Prioridade | Título                                                                                                     | Local                                                                                                                                                                                                     | Estado     |
| -------- | ---------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| REV-5-01 | Alta       | Importação inalcançável: prévia responde 415, commit 500, typecheck e testes da rota vermelhos (2.9/5/6.3) | `apps/server/src/security.ts:75,290-291,312-324`; `packages/domain/src/services/index.ts:105-161,310-319`; `apps/server/src/routes/finance-import.ts:139,154,163`; `routes/finance-import.test.ts:131`    | confirmado |
| REV-5-02 | Alta       | Meta financeira sem formulário: só `manual` e `habit` na tela (2.7/I3)                                     | `apps/web/src/pages/goals/goal-form.tsx:243-280,540-548`; `pages/goals/goal-status.tsx:52`                                                                                                                | confirmado |
| REV-5-03 | Média      | Testes de domínio da importação vermelhos: um `categoryId` para linhas de sinais opostos (2.9)             | `packages/domain/src/services/finance-import.test.ts:205-218`; `services/finance-import.ts:923-934`                                                                                                       | confirmado |
| REV-5-04 | Média      | "Esta e as próximas" com dia novo colapsa as faturas (2.4)                                                 | `packages/domain/src/services/finance-transactions.ts:1308-1347`                                                                                                                                          | confirmado |
| REV-5-05 | Média      | Padrão novo de orçamento apaga o orçado dos meses anteriores (2.6)                                         | `packages/domain/src/services/finance-budgets.ts:298-341`; `finance/budgets.ts:78-114`; `apps/web/src/pages/finance/budget-editor.tsx:65-79`                                                              | confirmado |
| REV-5-06 | Média      | Materializar recorrência não avalia alerta de orçamento (2.6/I10)                                          | `packages/domain/src/services/finance-recurrences.ts:489`; `services/index.ts:312-314`                                                                                                                    | confirmado |
| REV-5-07 | Média      | Importação grava despesas sem avaliar alertas de orçamento (2.6/I10)                                       | `packages/domain/src/services/finance-import.ts:987-1017`                                                                                                                                                 | provável   |
| REV-5-08 | Média      | Projeção conta ocorrência de cartão no mês do dia e a move para o mês da fatura ao materializar (2.8)      | `packages/domain/src/services/finance-reports.ts:246-278,617-632`                                                                                                                                         | confirmado |
| REV-5-09 | Média      | `PATCH` de lançamento aceita `pageId` de outro usuário (6.2)                                               | `packages/domain/src/services/finance-transactions.ts:1378` (contraste `:883,1010`)                                                                                                                       | provável   |
| REV-5-10 | Média      | Dois leitores de reais no front; o orçamento usa o duplicado (2.1)                                         | `apps/web/src/pages/finance/overview-shared.tsx:47,168-182`; `pages/finance/money-input.ts:24-30`                                                                                                         | confirmado |
| REV-5-11 | Média      | Dois conjuntos de helpers de data/mês e dois fusos: `finance-format` usa o do produto (2.2/7.3)            | `apps/web/src/pages/finance/finance-format.ts:17-20,64-71`; `overview-shared.tsx:110-122`; `transactions-page.tsx:77`                                                                                     | provável   |
| REV-5-12 | Média      | Tela de contas soma os saldos e mostra o patrimônio por conta própria (2.2/2.8)                            | `apps/web/src/pages/finance/accounts-page.tsx:78,259-264`                                                                                                                                                 | confirmado |
| REV-5-13 | Média      | Visão geral e fluxo de caixa fazem N+1 por cartão e repetem consultas (6.4)                                | `packages/domain/src/services/finance-reports.ts:457-487,820-838,844-847`                                                                                                                                 | confirmado |
| REV-5-14 | Média      | Mudar fechamento/vencimento do cartão não avisa que as compras antigas ficam (2.4)                         | `apps/web/src/pages/finance/account-form.tsx:360-402`; `pt-BR.ts` (`statementDayHint`)                                                                                                                    | confirmado |
| REV-5-15 | Baixa      | Atividades mostra o tipo cru das escritas de finanças (`_edit`, `_order`, `_delete`) (I8)                  | `packages/contracts/src/activity.ts:63-71`; `apps/web/src/pages/activity.tsx:95-102,125`; `finance-transactions.ts:109`; `finance-import.ts:121`; `finance-categories.ts:54-56`; `finance-accounts.ts:64` | confirmado |
| REV-5-16 | Baixa      | `fake-api` diverge no estado da fatura (parcial/vencida, dia do fechamento) (2.4)                          | `apps/web/src/test/fake-api.ts:2214-2220`; `packages/domain/src/finance/card.ts:108-131`                                                                                                                  | confirmado |
| REV-5-17 | Baixa      | `fake-api` cria parcelas em dias diferentes e ignora `statementMonth` explícito (2.4)                      | `apps/web/src/test/fake-api.ts:7665-7702,2379-2390`; `services/finance-transactions.ts:1037-1074`                                                                                                         | confirmado |
| REV-5-18 | Baixa      | `fake-api` tira a conta arquivada de todo o histórico do patrimônio (2.2)                                  | `apps/web/src/test/fake-api.ts:8336-8338`; `packages/domain/src/finance/balances.ts:337-388`                                                                                                              | confirmado |
| REV-5-19 | Baixa      | Migração `0011` não semeia as categorias padrão dos usuários existentes; só a leitura semeia (3.3)         | `packages/db/drizzle/0011_finance.sql` (sem `INSERT` em `finance_categories`); `services/finance-categories.ts:528-537`; `vault.ts:1274-1276`                                                             | confirmado |
| REV-5-20 | Baixa      | Schemas de query do contrato (`months`, `limit`) não aceitam texto; a rota duplica os dois (5)             | `packages/contracts/src/finance.ts:1093-1096,1170-1181`; `apps/server/src/routes/finance-planning.ts:66-92`                                                                                               | confirmado |
| REV-5-21 | Baixa      | `ruleAmounts` reimplementa a escolha do padrão de `effectiveBudget` (2.6)                                  | `packages/domain/src/services/finance-budgets.ts:229-263`; `finance/budgets.ts:83-114`                                                                                                                    | confirmado |
| REV-5-22 | Baixa      | Total da fatura ignora receita/estorno no cartão (2.4)                                                     | `packages/domain/src/services/finance-transactions.ts:1095-1149`                                                                                                                                          | provável   |
| REV-5-23 | Baixa      | Prévia da importação aceita conta arquivada; o commit recusa (2.9)                                         | `packages/domain/src/services/finance-import.ts:725-736,843-846`                                                                                                                                          | confirmado |
| REV-5-24 | Baixa      | Código morto e comentários desatualizados (`signedAmount`, "nesta fase não faz nada")                      | `packages/domain/src/services/finance-import.ts:355-358`; `services/finance-transactions.ts:788-800`                                                                                                      | confirmado |
| REV-5-25 | Baixa      | Botões das etapas da importação têm 36 px de altura no celular (7.3)                                       | `apps/web/src/pages/finance/import-steps.tsx:50-61`                                                                                                                                                       | confirmado |
| REV-5-26 | Baixa      | Rótulo "nesta página" conta todas as páginas já carregadas (7.1)                                           | `apps/web/src/pages/finance/transactions-page.tsx:233,565`; `pt-BR.ts` (`totals.wholeFilter`)                                                                                                             | confirmado |

## 3. Detalhe dos achados

### REV-5-01 — Importação inalcançável: prévia responde 415, commit 500, typecheck e testes da rota vermelhos (Alta, confirmado)

**Local:** `apps/server/src/security.ts:75` (`isUploadRequest` só reconhece `POST /api/v1/files`), `:290-291` (o limite de corpo escolhe o teto de 1 MiB para tudo que não é `/files`) e `:312-324` (o `contentTypeGuard` exige `application/json` em toda escrita da API que não seja o upload de arquivo); `packages/domain/src/services/index.ts:105-161` (a interface `Services` não tem `financeImport`) e `:278-346` (o objeto devolvido por `createServices` também não); `apps/server/src/routes/finance-import.ts:139,154,163` (as três rotas chamam `vault.services.financeImport`).

**Problema:** reproduzido. `POST /api/v1/finance/imports/preview` chega com `Content-Type: multipart/form-data; boundary=…`; como o caminho não é `/files`, o `contentTypeGuard` responde **415** antes de a rota rodar — os 12 testes de `routes/finance-import.test.ts` falham já na primeira asserção (`expected 415 to be 200`). Mesmo se o tipo de conteúdo passasse, o `bodyLimits` aplicaria o teto de JSON de **1 MiB**, e não o de 5 MB que o contrato fixa para o extrato (6.3): qualquer arquivo acima de 1 MiB seria recusado. E, no caminho do `commit`, `vault.services.financeImport` é `undefined`: `npm run typecheck` acusa três erros `Property 'financeImport' does not exist on type 'Services'` e os testes que chegam ao `commit` respondem **500**. Há ainda um quarto erro de tipo no próprio teste (`new Blob([new Uint8Array(...)])` não é `BlobPart`), na linha 131.

**Por que importa:** é a última pista da fase (B5/D5) e uma promessa explícita do critério de pronto ("importar um OFX e um CSV de exemplo, com os duplicados detectados"). No estado do disco, o recurso não funciona nem compila; os testes que deveriam provar o contrário nunca passaram.

**Correção:** ensinar `isUploadRequest` (ou um `isMultipartRequest`) a reconhecer `POST /api/v1/finance/imports/preview`, com o teto do corpo de 5 MB + moldura multipart — não os 50 MiB do upload de anexos —, e permitir `multipart/form-data` para esse caminho no `contentTypeGuard` sem afrouxar o resto. Ligar `createFinanceImportService(core)` em `createServices`, registrando-o na interface `Services` e na lista exportada, e corrigir o `Blob` do teste. Teste de rota (já existe) mais um teste de middleware conferindo 413 para 6 MB e 200 para 4 MB, para o teto ficar amarelo se alguém mexer no limite.

### REV-5-02 — Meta financeira sem formulário: só `manual` e `habit` na tela (Alta, confirmado)

**Local:** `apps/web/src/pages/goals/goal-form.tsx:540-548` (o seletor de fonte só oferece as opções `manual` e `habit`, e o `onChange` rejeita qualquer outro valor); `:243-266` (a validação só conhece `habitSource`); `:272-280` (o corpo enviado tem `habitId`/`habitMetric`, mas nunca `financeMetric`/`financeAccountIds`); `apps/web/src/pages/goals/goal-status.tsx:52` (o único ponto da fase 5 nas telas de meta é o rótulo "Por finanças").

**Problema:** cenário do critério de pronto: o dono quer criar "Reserva de emergência, R$ 10.000" ligada à poupança. No formulário não existe a fonte "Por finanças", nem seletor de métrica (`balance`/`saved`), nem escolha de contas; a API aceita (`financeGoalSource`, `goal_finance_accounts`, validação "Meta financeira exige a métrica/ao menos uma conta" em `services/goals.ts:647-663`), mas a tela não tem como montar esse corpo. Também não há exibição do aviso `financeAccountWarning` em nenhuma tela de meta, embora o contrato 2.7 o peça ("como 'hábito removido'"): o serviço calcula o aviso e o contrato o expõe, mas ele morre na resposta.

**Por que importa:** é uma das cinco metas da seção 1 do contrato e o I3 inteiro. Sem a tela, o recurso existe só para clientes de API; o `finance-format` de percentual/ritmo/série nunca é exercitado no produto, e o aviso de conta arquivada/apagada — a parte que mais protege o usuário de achar que a reserva "sumiu" — nunca aparece.

**Correção:** acrescentar a fonte `finance` ao seletor, com métrica (duas opções), seletor múltiplo de contas (o mesmo padrão do seletor de hábito, com busca e estado vazio) e validação local espelhando a do contrato; no detalhe da meta, mostrar as contas ligadas, o aviso `financeAccountWarning` e o caminho para Contas. Teste de tela: criar meta `balance` com duas contas, conferir o corpo enviado, e arquivar uma conta vendo o aviso.

### REV-5-03 — Testes de domínio da importação vermelhos: um `categoryId` para linhas de sinais opostos (Média, confirmado)

**Local:** `packages/domain/src/services/finance-import.test.ts:205-218` (`commitRows(result, categoryId)` aplica **a mesma** categoria a todas as linhas); o extrato de exemplo tem `-45,90` (despesa) e `+1.500,00` (receita); `packages/domain/src/services/finance-import.ts:923-934` recusa categoria de tipo diferente do sinal.

**Problema:** rodando o arquivo, **10 dos 23 testes falham**, todos com `ValidationError: A categoria precisa ser do mesmo tipo do lançamento.` — inclusive "prévia lê, sugere mapeamento e não grava nada", "duplicado certo nunca entra" e "a atividade desfaz de volta". O serviço está certo (2.9: a categoria é por linha e precisa casar com o tipo); o auxiliar de teste é que escolhe "Mercado" (despesa) para a linha positiva de R$ 1.500,00. O teste que deveria validar duplicados e desfazer nunca chega lá.

**Por que importa:** a suíte do pacote fica vermelha e esconde regressões reais da importação; quem for corrigir a fiação da REV-5-01 vai encontrar 10 falhas que parecem do serviço e não são. É exatamente a categoria "teste que não testa o que diz".

**Correção:** no auxiliar, escolher a categoria pelo sinal de cada linha (ou aceitar um mapa `line → categoryId`, como a tela faz com `initialChoices`), e acrescentar uma asserção de que a linha de receita foi para a categoria de receita. Depois de corrigir, os testes devem passar sem tocar no serviço.

### REV-5-04 — "Esta e as próximas" com dia novo colapsa as faturas (Média, confirmado)

**Local:** `packages/domain/src/services/finance-transactions.ts:1308-1347`: no laço de `targetsOf(..., 'following')`, `const day = input.day ?? target.day` aplica o **mesmo dia** a todas as parcelas e, quando o dia mudou, `statementMonth` é recalculado por `statementMonthOf(account, day, undefined)` — com o mesmo dia para todas.

**Problema:** sonda A. Compra de R$ 300,00 em 3× no cartão que fecha dia 3, comprada em `2026-01-04`: parcelas em `2026-02`, `2026-03` e `2026-04`. Editando a **segunda** parcela com `{ day: '2026-03-04' }` e escopo `following`, as parcelas 2 e 3 passam a `day = 2026-03-04` **e** `statement_month = 2026-04` — duas parcelas na mesma fatura, e a fatura de março fica vazia. O contrato 2.4 diz que a parcelada gera "um por fatura seguida" e que mover de fatura é edição explícita; a edição em grupo não deveria reescrever o mês de cada parcela.

**Por que importa:** é a operação natural de quem comprou 10× e quer corrigir a descrição ou o valor das restantes; o resultado é uma fatura com duas parcelas e outra sem nenhuma, e o limite usado/parcelas futuras deixa de refletir a compra. O teste existente ("editar e apagar 'esta e as seguintes'") só muda o valor, então passa.

**Correção:** no escopo `following`, tratar o dia como deslocamento relativo (a parcela-alvo recebe o dia escolhido e as seguintes mantêm a diferença de meses/índice), ou recusar `day` no escopo `following` com a mesma clareza de `statementMonth` ("para mover a fatura, edite uma parcela por vez") e deixar o dia intacto. Teste: editar o dia da 2ª parcela com `following` e conferir `day` e `statement_month` das três.

### REV-5-05 — Padrão novo de orçamento apaga o orçado dos meses anteriores (Média, confirmado)

**Local:** `packages/domain/src/services/finance-budgets.ts:298-341` (`findBudgetRow(..., null)` encontra o padrão existente e o `UPDATE` grava `startMonth` novo **na mesma linha**); `packages/domain/src/finance/budgets.ts:8-16` e `:78-114` documentam o contrário ("padrão novo não reescreve meses antigos"; "entre vários padrões, vale o de `startMonth` mais recente que já começou"); `apps/web/src/pages/finance/budget-editor.tsx:65-79` envia sempre `startMonth: month` (o mês aberto).

**Problema:** sonda B. Padrão de R$ 800 em "Alimentação" a partir de `2026-01`; em março a pessoa reajusta para R$ 900 abrindo o editor de março. O `PUT /finance/budgets/default/...` atualiza a linha (não cria outra) para `startMonth = 2026-03`; `effectiveBudget(regras, categoria, '2026-01')` passa a devolver `null` e janeiro e fevereiro **perdem a categoria do painel de orçamento**. O índice único de `finance_budgets` (`month` nulo) garante que só exista um padrão, então o ramo "vários padrões" do módulo puro é inalcançável pela API.

**Por que importa:** o histórico do orçamento muda sozinho ao reajustar o valor, contra o texto do próprio módulo; quem compara março com janeiro perde a referência. É perda de dado silenciosa (não há aviso nem desfazer específico além do genérico).

**Correção:** decidir e escrever no contrato: ou o padrão é único e o reajuste vale retroativo (então remover a promessa "não reescreve meses antigos" e mostrar na tela "os meses anteriores passam a usar o novo valor"), ou o padrão é versionado (nova linha por `startMonth`, com o índice único passando a incluir `start_month`) e o editor abre com o mês em que o valor mudou. Teste: reajustar em março e conferir janeiro/fevereiro.

### REV-5-06 — Materializar recorrência não avalia alerta de orçamento (Média, confirmado)

**Local:** `packages/domain/src/services/finance-recurrences.ts:489` cria a **própria** instância de `createFinanceTransactionsService(core)`, sem o gancho `onExpenseChanged`; `packages/domain/src/services/index.ts:312-314` liga o gancho só na instância que as rotas usam; `services/finance-accounts.ts:315` faz o mesmo (hoje só para ajuste, então sem efeito).

**Problema:** sonda D. Orçamento de R$ 100,00 em "Assinaturas"; recorrência de R$ 90,00 com "efetivar automaticamente" é materializada pelo job como `cleared`. O gasto da categoria fica em 90 %, mas **nenhum aviso** entra no sino nem em `finance_budget_alerts`. A mesma despesa criada pela rota (`POST /finance/transactions`) em outra categoria gera o aviso de 80 % normalmente. Para uma despesa materializada como `planned`, o alerta só aparece quando o dono toca em "Pagar" (aí a escrita passa pela instância com gancho) — ou seja, assinatura de débito automático nunca avisa.

**Por que importa:** é o I10 e a 2.6 ("gerado na escrita do lançamento") aplicados ao caminho que mais gera despesa recorrente. O usuário descobre o estouro do orçamento só na tela de Orçamento.

**Correção:** injetar o gancho também nas instâncias internas (passar `onExpenseChanged` de `services/index.ts` para `createFinanceRecurrencesService`, que repassa ao serviço de lançamentos; o mesmo para contas), ou expor uma função única `createFinanceWriteServices(core)` usada por todos. Teste: orçamento + recorrência com `autoClear` materializada e aviso no sino.

### REV-5-07 — Importação grava despesas sem avaliar alertas de orçamento (Média, provável)

**Local:** `packages/domain/src/services/finance-import.ts:987-1017`: o `commit` insere as linhas direto em `finance_transactions` dentro de `core.transaction`, sem `onExpenseChanged`/`checkBudgetAlerts`; o desfazer (`:1050-1086`) também não reconcilia alertas.

**Problema:** importar um extrato de um mês em que a categoria já está em 70 % e trazer R$ 300,00 de mercado para um orçamento de R$ 400,00 deixa o gasto em 145 % sem aviso de 80 %/100 %. O painel mostra o estouro; o sino, não. É o mesmo buraco da REV-5-06 por outro caminho: a importação escreve lançamento "por fora" do serviço que dispara a regra.

**Por que importa:** a importação é justamente o caminho em massa — a chance de cruzar um limiar sem passar por uma escrita individual é a maior de todas.

**Correção:** no `commit`, depois de inserir as linhas, chamar `financeBudgets.checkBudgetAlerts` para cada `(categoria, mês)` distinto do lote (uma vez por par, não por linha), dentro da mesma transação; no desfazer, não "descruzar" (como o contrato manda), mas deixar o gasto recalculado. Teste: importar duas despesas que cruzam 80 % e conferir um único aviso.

### REV-5-08 — Projeção conta ocorrência de cartão no mês do dia e a move para o mês da fatura ao materializar (Média, confirmado)

**Local:** `packages/domain/src/services/finance-reports.ts:617-632` (a ocorrência virtual entra em `plannedExpenseCents` do mês pedido, sem olhar o `statement_month` que ela terá) e `:246-278` (`plannedKindTotals` usa `coalesce(statement_month, day)` para os previstos já materializados).

**Problema:** sonda C. Recorrência de R$ 120,00 no cartão, dia 20 de maio, cartão que fecha dia 3: a projeção de **maio** mostra R$ 120,00 previstos e junho mostra zero. Quando o job materializa, o lançamento nasce com `statement_month = 2026-06`; a projeção de maio cai para zero e a de junho sobe para R$ 120,00. O valor "muda de mês" no dia do vencimento, sem nenhum fato novo — a fatura sempre foi de junho.

**Por que importa:** o painel de projeção é uma das seis promessas da 2.8 e serve para decidir gasto; um salto de mês no dia da materialização faz o usuário achar que a despesa desapareceu (ou que apareceu duas vezes, se comparar os dois meses).

**Correção:** ao somar as ocorrências virtuais, calcular o mês efetivo como o dos previstos — `statementFor(dia, closing, due)` quando a conta é cartão (o serviço já tem a regra em `finance/card.ts`) — e agrupar por esse mês; alternativamente, expor `effectiveMonth` na ocorrência do módulo puro. Teste: a mesma recorrência antes e depois de `materializeDue`, com os dois meses estáveis.

### REV-5-09 — `PATCH` de lançamento aceita `pageId` de outro usuário (Média, provável)

**Local:** `packages/domain/src/services/finance-transactions.ts:1378` (`pageId: input.pageId === undefined ? target.pageId : input.pageId`) sem a chamada de `assertPage` que existe em `create` (`:1010`, com `:883-888`).

**Problema:** `POST /finance/transactions` confere que a nota existe e é do dono (`findLive`), e o `PATCH` de recorrência (`finance-recurrences.ts:704-706`) também. O `PATCH` de lançamento não: um corpo `{ baseRevision, pageId: "<nota de outro usuário>" }` é gravado. O vínculo cruzado passa pela chave estrangeira (a nota existe), e a nota de quem recebeu o vínculo não mostra o lançamento (as leituras são escopadas por dono), mas o item fica apontando para uma nota alheia até alguém apagá-la — e a 6.2 exige que "nota ... conferida como do mesmo usuário; id de outro usuário responde 404".

**Por que importa:** é a mesma classe do REV-4-10/I7 da fase 4 e uma quebra de isolamento por referência; o teste de rota de referência alheia não cobre `pageId` no `PATCH`.

**Correção:** chamar `assertPage(ctx, input.pageId)` no `update`, como no `create` e no `update` da recorrência, e acrescentar o caso ao teste "referência de outro usuário responde 404 em toda rota com id".

### REV-5-10 — Dois leitores de reais no front; o orçamento usa o duplicado (Média, confirmado)

**Local:** `apps/web/src/pages/finance/overview-shared.tsx:47` (`const MAX_CENTS = 99_999_999_999`) e `:168-182` (`parseBrlInput`, com regex própria, sem `-`, com `R$` só no começo), usado por `pages/finance/budget-editor.tsx:19,59-60`; o leitor único está em `pages/finance/money-input.ts:24-30` (que delega a `@cupula/contracts` `parseBrl`) e é o usado por lançamento, conta, ajuste, recorrência e pagamento de fatura.

**Problema:** o contrato 2.1 diz que "a conversão para centavos é feita por texto" e o próprio módulo `contracts/money.ts` se apresenta como "a regra é uma só para o domínio e para o front"; aqui há duas. Elas já diferem: `parseBrlInput` aceita `0` (bom para orçamento, que usa `allowZero`), recusa negativo sempre e não aceita sinal antes de `R$`; `parseBrl` aceita `-R$ 2,10` com `allowNegative` e recusa zero por padrão. O teto também está duplicado como literal. Qualquer correção na leitura (mais casas, espaço não separável, sinal) vale numa tela e não na outra.

**Por que importa:** dinheiro é o dado mais sensível da fase; duas leituras é exatamente o que a 2.1 quis evitar, e o teste de tela do orçamento não compara com o do formulário.

**Correção:** apagar `parseBrlInput` e `MAX_CENTS` de `overview-shared.tsx`, usar `parseBrl(text, { allowZero: true })` de `money-input.ts` no editor de orçamento (e onde mais precisar), importando `MONEY_MAX_CENTS` do contrato. Um teste único com a tabela de casos do `money.test.ts` cobre as duas telas.

### REV-5-11 — Dois conjuntos de helpers de data/mês e dois fusos: `finance-format` usa o do produto (Média, provável)

**Local:** `apps/web/src/pages/finance/finance-format.ts:17-20` (`todayDay` usa `zonedParts` = São Paulo fixo), `:64-71` (`shiftMonth`) e `:76-84` (`monthLabel` curto); `apps/web/src/pages/finance/overview-shared.tsx:110-122` (`useCurrentMonth`/`useTodayKey` com `useFinanceTimeZone()` = fuso do usuário) e `:50-63` (outro `shiftMonth`), além de outro `monthLabel` longo. As telas de lançamentos, contas, cartão, recorrências e exportação usam o primeiro (`transactions-page.tsx:77`, `transaction-form.tsx:51`, `statement-panel.tsx:14`, `export-csv-panel.tsx:13`); visão geral, orçamento e relatórios usam o segundo.

**Problema:** o servidor decide o dia e o status no **fuso do usuário** (`statusFor`/`todayOf` em `finance-transactions.ts:864-870`), e a tela de visão geral/orçamento também. Já a lista de lançamentos abre no mês de São Paulo e o formulário rápido propõe o "hoje" de São Paulo. Um usuário em `America/Manaus` (UTC−4), às 23h do dia 31, vê a visão geral em dezembro e a lista em novembro; ou o formulário propõe um dia que o servidor considera futuro e grava como `planned` sem o dono pedir. É o mesmo defeito do REV-4-20, reintroduzido por dois módulos paralelos.

**Por que importa:** a 2.2 e a 7.3 mandam usar o fuso do usuário; a divergência aparece numa faixa estreita, mas é justamente a virada de dia/mês, quando o erro é mais confuso. E a duplicação dos helpers garante que a correção precise ser feita duas vezes.

**Correção:** um módulo só de data/mês de Finanças, recebendo o fuso (como `habits`), e as telas usando o hook do fuso do usuário; `todayDay()` fica apenas como padrão de teste. Teste com dois fusos e a virada do mês.

### REV-5-12 — Tela de contas soma os saldos e mostra o patrimônio por conta própria (Média, confirmado)

**Local:** `apps/web/src/pages/finance/accounts-page.tsx:78` (`const netWorthCents = active.reduce((sum, account) => sum + account.balanceCents, 0)`) e `:259-264` (mostra o valor como "Patrimônio líquido"); o próprio cabeçalho do arquivo diz "a tela nunca recalcula" (`:40`).

**Problema:** o patrimônio é uma regra do servidor (2.2/2.8: "Tudo calculado na leitura; servidor e telas nunca recalculam") e a visão geral já o recebe pronto em `overview.netWorthCents`. A tela de contas refaz a soma no cliente, ignorando contas arquivadas por conta própria, e pode divergir do valor da visão geral se a regra do servidor mudar (por exemplo, congelar a conta arquivada no mês do arquivamento, como a meta financeira faz). Os testes de tela comparam com a soma que o fake calcula, então a divergência não aparece.

**Por que importa:** são dois valores com o mesmo nome em duas telas da mesma área, calculados por duas implementações; a regra de arquivamento é a primeira que vai divergir.

**Correção:** expor o patrimônio no `GET /finance/accounts` (ou usar `overview.netWorthCents` numa chamada à visão geral) e formatar só o que o servidor manda; se a tela quiser o valor "das contas visíveis", nomear diferente ("soma das contas abertas") e derivar de um campo do servidor. Teste de tela: arquivar uma conta e conferir o mesmo número na visão geral e em Contas.

### REV-5-13 — Visão geral e fluxo de caixa fazem N+1 por cartão e repetem consultas (Média, confirmado)

**Local:** `packages/domain/src/services/finance-reports.ts:820-838` (`overview` chama `statementTotals` **por cartão**, e a função faz duas consultas em `:373-430`), `:457-487` (idem em `cardStatementDues`, para o fluxo de caixa) e `:844-847` (`overview` chama `accountsService.list(ctx)` — que refaz fuso, contas e os dois agregados de movimento — e `budgetsService.month(ctx, month)` — que refaz categorias, regras e gasto).

**Problema:** medido na sonda E: `overview()` com 1 conta e nenhum cartão prepara **15** consultas; com 5 cartões, **25** — duas por cartão. Com o teto de 50 cartões, passa de 115 consultas por abertura da visão geral, numa rota que o contrato desenha como "a tela em uma chamada" e mede com p95 < 150 ms (9.5). O fluxo de caixa tem o mesmo padrão (2 por cartão) e ainda pede movimentos até `to` quando só precisa até `from − 1` (`:688-693`). O teste "o número de consultas não cresce com o volume de lançamentos" compara volume de lançamentos, não número de cartões — por isso o custo passa.

**Por que importa:** a visão geral é a porta de entrada de `/financas`; o custo cresce com uma dimensão que o usuário controla (quantos cartões tem) e que a F3 não mediu.

**Correção:** agregar as faturas de todos os cartões numa consulta só (grupo por `account_id` e `statement_month`, como já se faz no provedor da agenda e no horizonte), reusar a lista de contas e o orçamento já calculados em `overview` (passar `totals`/`movementTotals` para `list`, ou montar a saída a partir dos mesmos agregados) e cortar os movimentos em `from − 1` no fluxo. Teste de custo com 1 e 10 cartões, como o do teste atual.

### REV-5-14 — Mudar fechamento/vencimento do cartão não avisa que as compras antigas ficam (Média, confirmado)

**Local:** `apps/web/src/pages/finance/account-form.tsx:360-402` (os dois `Field` de fechamento e vencimento têm por ajuda apenas `statementDayHint` = "De 1 a 28."); não há chave de i18n sobre o efeito da mudança (busca por "compras novas"/"fechamento" no `pt-BR.ts` não encontra nada).

**Problema:** o serviço faz a coisa certa — o `update` só recalcula `statement_month` quando o dia, a conta ou o tipo mudam (`finance-transactions.ts:1335-1347`), então compras já lançadas ficam onde estão. Mas o contrato 2.4 é explícito: "Mudar o fechamento do cartão vale para compras novas; as já lançadas ficam onde estão (**a tela avisa**)". Quem troca o fechamento de 3 para 20 espera que as faturas antigas se reorganizem; elas não se mexem, e a tela não diz isso em lugar nenhum.

**Por que importa:** é uma divergência de contrato visível na tela e a origem de uma dúvida cara ("por que a compra de ontem está na fatura do mês que vem?").

**Correção:** na edição de cartão com lançamentos, mostrar um aviso (texto + ícone, nunca só cor) perto dos campos: "As compras já lançadas continuam na fatura em que estavam; o novo fechamento vale para as próximas." Se o usuário quiser mover, apontar para o lançamento ("mover de fatura é edição explícita"). Teste de tela com o cartão que já tem compra.

### REV-5-15 — Atividades mostra o tipo cru das escritas de finanças (Baixa, confirmado)

**Local:** `packages/contracts/src/activity.ts:63-71` declara só `finance_account`, `finance_category`, `finance_transaction`, `finance_recurrence`, `finance_budget` e `finance_import_batch`; os serviços emitem **tipos próprios com sufixo**: `finance_transaction_edit` (`services/finance-transactions.ts:109`), `finance_import_batch_edit` (`services/finance-import.ts:121`), `finance_category_delete`/`finance_category_order` (`services/finance-categories.ts:54-56`) e `finance_account_order` (`services/finance-accounts.ts:64`). O front só tem rótulo para os seis tipos simples (`apps/web/src/pages/activity.tsx:95-102`) e, quando não reconhece, renderiza o texto cru (`:125`).

**Problema:** criar, editar ou apagar um lançamento — a escrita mais comum da fase — aparece na tela Atividades como "Criar · finance_transaction_edit"; importar aparece como "finance_import_batch_edit"; reordenar contas como "finance_account_order". É exatamente o REV-4-18 (corrigido na fase 4) voltando por outro caminho; nenhum teste de tela de atividade cobre os tipos de finanças.

**Por que importa:** vaza identificador técnico para o usuário e quebra o I8 ("toda escrita entra na atividade") na apresentação — a entrada existe e é desfazível, mas o dono não sabe o que ela é.

**Correção:** acrescentar os cinco tipos com sufixo a `ACTIVITY_ENTITY_TYPES` e a `ENTITY_LABELS`, com chaves em `pt-BR.ts` no bloco da pista D ("Lançamento", "Importação", "Exclusão de categoria", "Ordem das contas", "Ordem das categorias"), e um teste da tela de Atividades com uma escrita de lançamento.

### REV-5-16 — `fake-api` diverge no estado da fatura (Baixa, confirmado)

**Local:** `apps/web/src/test/fake-api.ts:2214-2220`; a regra do servidor está em `packages/domain/src/finance/card.ts:108-131`.

**Problema:** as ordens de prioridade são diferentes. O servidor: `paid` → `overdue` (venceu e falta pagar) → `partial` → `closed` → `open` (no dia do fechamento ainda `open`). O fake: `paid` → `open` enquanto `today < closingDate` → `closed` se total zero → `partial` se houve pagamento → `overdue` → `closed`. Consequências em teste: uma fatura com pagamento parcial **antes** do fechamento é `partial` no servidor e `open` no fake; uma fatura **parcial e vencida** é `overdue` no servidor e `partial` no fake; no **dia do fechamento** o servidor diz `open` e o fake diz `closed`. Os testes de tela ("aceita pagamento parcial e fecha a fatura depois") passam porque exercitam só o caminho em que as duas ordens coincidem.

**Por que importa:** o selo de estado é a informação que o dono usa para decidir pagar; testar contra um duplo com regra diferente deixa a tela livre para divergir do servidor.

**Correção:** portar `statementState` (ou chamar a regra pura equivalente no fake) e acrescentar casos de tabela no `fake-api.test.ts`: parcial antes do fechamento, parcial vencida, total zero, no dia do fechamento e no dia do vencimento.

### REV-5-17 — `fake-api` cria parcelas em dias diferentes e ignora `statementMonth` explícito (Baixa, confirmado)

**Local:** `apps/web/src/test/fake-api.ts:7682` (`const day = count === 1 ? data.day : this.#financeInstallmentDay(data.day, index - 1)`) e `:2379-2390` (`#financeInstallmentDay`); `:7683-7689` recalcula o mês a partir do dia deslocado, ignorando o `data.statementMonth`; o servidor mantém o **mesmo dia** em todas as parcelas e usa `installmentMonths(statementMonth inicial, count)` (`services/finance-transactions.ts:1037-1074`).

**Problema:** comprar em 04/01 em 3× cria no fake parcelas em 04/01, 04/02 e 04/03; no servidor, todas em 04/01 com `statement_month` fev/mar/abr. A tela que ordena por dia (extrato, fatura) e a que mostra o dia da parcela recebem sequências diferentes; e o mover explícito de fatura (`statementMonth` no corpo) é honrado só para compra à vista no fake.

**Por que importa:** os testes de tela de parcelas validam contra uma sequência que o servidor nunca produz.

**Correção:** manter o dia da compra em todas as parcelas e derivar o mês pela mesma regra de `statementFor`/mês inicial (com `statementMonth` explícito como primeiro mês), como o serviço faz; teste do fake com 3× conferindo dias iguais e meses seguidos.

### REV-5-18 — `fake-api` tira a conta arquivada de todo o histórico do patrimônio (Baixa, confirmado)

**Local:** `apps/web/src/test/fake-api.ts:8336-8338` (pula `account.archivedAt !== null` em **todos** os meses da série); `packages/domain/src/finance/balances.ts:337-388` (a conta entra nos meses até o do arquivamento e sai a partir do seguinte).

**Problema:** arquivar uma conta hoje faz o gráfico de evolução do patrimônio **reescrever o passado** no fake: os meses em que a conta existia e tinha saldo perdem o valor. No servidor, o histórico fica e só o futuro exclui. O teste do painel de patrimônio não arquiva conta, então a diferença não aparece.

**Por que importa:** a série histórica é justamente o que o painel promete (2.2); o duplo ensina o comportamento errado para quem for testar a tela.

**Correção:** calcular o saldo no fim do mês com a mesma regra de `isActiveAt` (arquivada só a partir do dia seguinte ao arquivamento) e acrescentar o caso ao `fake-api.test.ts`.

### REV-5-19 — Migração `0011` não semeia as categorias padrão dos usuários existentes (Baixa, confirmado)

**Local:** `packages/db/drizzle/0011_finance.sql` cria `finance_categories` e os índices, mas não tem nenhum `INSERT` nela; a semeadura existe em `services/finance-categories.ts:528-537` (primeira leitura de `GET /finance/categories`) e em `vault.ts:1274-1276` (cofre novo).

**Problema:** o contrato 3.3 pede explicitamente "a semeadura das categorias padrão para usuários existentes (idempotente)" **dentro da migração**. Quem migra de 0010 e abre o cofre tem zero categorias até a primeira leitura da lista; um cliente que só chame `POST /finance/transactions`, o backup automático ou a exportação logo após migrar vê a área sem o conjunto padrão. O teste de migração confere que as tabelas existem e que os dados antigos sobrevivem, mas não que as categorias foram criadas.

**Por que importa:** é uma divergência entre o contrato e o código com efeito observável (backup/exportação de um cofre recém-migrado sem categorias), ainda que mitigada pela semeadura preguiçosa na tela.

**Correção:** acrescentar o `INSERT` idempotente na `0011` (para cada usuário vivo, o conjunto da 2.3, com `NOT EXISTS` por nome/tipo) **ou** atualizar o contrato 3.3 registrando que a semeadura de migração passou a ser preguiçosa e por quê. Em qualquer caso, um teste de migração que conte as categorias depois de aplicar 0011.

### REV-5-20 — Schemas de query do contrato (`months`, `limit`) não aceitam texto; a rota duplica os dois (Baixa, confirmado)

**Local:** `packages/contracts/src/finance.ts:1093-1096` (`financeIncomeExpenseQuerySchema` com `months: z.int()`) e `:1170-1181` (`financeTopExpensesQuerySchema` com `limit: z.int()`); a rota cria versões próprias com `z.coerce` em `apps/server/src/routes/finance-planning.ts:66-92` e o comentário admite que o ajuste definitivo é do contrato.

**Problema:** um schema `z.int()` usado em `?months=6` recusa o texto que a query sempre traz; o contrato que documenta a rota não é o schema que a valida. A duplicação (dois `topExpensesQuerySchema`, com a mesma janela e o mesmo teto) significa que uma mudança de limite no contrato não chega à rota, e o `openapi` mostra a forma do schema local. Nenhum teste compara os dois.

**Correção:** trocar `z.int()` por `pageLimitSchema`/`z.coerce.number().int()` no contrato para os campos de query e apagar as cópias da rota; um teste de contrato que faça `safeParse` de `{ months: '6' }` e `{ limit: '5' }`.

### REV-5-21 — `ruleAmounts` reimplementa a escolha do padrão de `effectiveBudget` (Baixa, confirmado)

**Local:** `packages/domain/src/services/finance-budgets.ts:229-263` (`ruleAmounts` percorre as regras e escolhe "o `startMonth` mais recente que já começou") vs `packages/domain/src/finance/budgets.ts:83-114` (`effectiveBudget`, a regra única).

**Problema:** a mesma decisão (qual padrão vale no mês, se o ajuste vence) está escrita duas vezes, com dois laços e dois critérios de desempate. Hoje concordam; uma mudança na regra (por exemplo, o padrão versionado da REV-5-05) precisa ser feita nos dois lugares, e o teste do módulo puro não cobre o serviço.

**Por que importa:** é a duplicação "módulo puro × serviço" que o contrato 2.6/4.1 quer evitar; o serviço deveria só publicar `defaultCents`/`monthCents` que o módulo puro calculou.

**Correção:** fazer `effectiveBudget` devolver também a origem (`{ budgetCents, defaultCents, monthCents }`) ou expor um `budgetBreakdown(rules, categoryId, month)` puro, e o serviço só mapear para o contrato. Teste do módulo puro cobrindo o desempate.

### REV-5-22 — Total da fatura ignora receita/estorno no cartão (Baixa, provável)

**Local:** `packages/domain/src/services/finance-transactions.ts:1103-1124` (total soma só `kind = 'expense'`); a dívida do cartão, em `finance/balances.ts:247-263`, soma **todos** os movimentos efetivados, inclusive receita.

**Problema:** o contrato permite receita em conta de cartão (2.3 não proíbe, e a 2.4 fala em "compras"), e um estorno lançado como receita no cartão reduz a dívida mas **não** o total da fatura. Resultado: a fatura pode aparecer `overdue`/`partial` para sempre mesmo com o valor já devolvido, e a soma das faturas em aberto na agenda é maior que a dívida real. Os testes de fatura só usam despesas.

**Por que importa:** estorno é comum (compra cancelada, devolução); o número que a tela pede para pagar fica maior que a dívida.

**Correção:** subtrair as receitas do cartão do total da fatura (com a mesma regra de sinal da dívida), no serviço e no provedor da agenda/horizonte, e documentar no contrato 2.4. Teste: compra de 100 mais estorno de 30 na mesma fatura, com estado e "falta pagar" coerentes.

### REV-5-23 — Prévia da importação aceita conta arquivada; o commit recusa (Baixa, confirmado)

**Local:** `packages/domain/src/services/finance-import.ts:725-736` (`preview` só busca a conta) vs `:843-846` (o `commit` responde `ConflictError` se `archivedAt !== null`).

**Problema:** a pessoa envia o extrato para uma conta arquivada, faz o mapeamento e escolhe as linhas; só no "Confirmar" recebe 409. O contrato 6.2/2.9 não fixa o momento, mas a tela de envio lista as contas — se listar as arquivadas (o `useFinanceAccounts` da importação não pede arquivadas, então normalmente não acontece) ou se a conta for arquivada em outra aba entre o envio e a confirmação, o trabalho é perdido sem aviso na prévia.

**Por que importa:** é um erro que poderia ser dito no primeiro passo, com a conta já escolhida; hoje ele aparece no último.

**Correção:** recusar a conta arquivada também no `preview`, com a mesma mensagem ("desarquive antes de importar") e 409, e testar o fluxo; ou marcar a conta como arquivada na lista do envio.

### REV-5-24 — Código morto e comentários desatualizados (Baixa, confirmado)

**Local:** `packages/domain/src/services/finance-import.ts:355-358` (`signedAmount` não é chamado — a mesma conta é refeita inline em `:389-395`); `packages/domain/src/services/finance-transactions.ts:788-800` ("Nesta fase não faz nada; a B4 liga os alertas de 80 % e 100 %"), quando a B4 já ligou (`services/index.ts:312-314`).

**Problema:** a função morta e o comentário que descreve um estado que não existe mais fazem o leitor achar que o gancho de orçamento ainda é opcional e não ligado — exatamente o mal-entendido que a REV-5-06 explora. O `signedAmount` também é a única outra cópia da regra de sinal no arquivo, o que convida a usá-la e divergir.

**Por que importa:** comentário errado em ponto sensível custa mais que código morto; o próximo agente pode "ligar" de novo o que já está ligado, ou achar que está.

**Correção:** apagar `signedAmount` (e usar a regra inline só onde precisa), atualizar o comentário do gancho para "ligado em `createServices`; as instâncias internas ainda não o recebem — REV-5-06/07" e conferir as demais referências a "B4".

### REV-5-25 — Botões das etapas da importação têm 36 px de altura no celular (Baixa, confirmado)

**Local:** `apps/web/src/pages/finance/import-steps.tsx:50-61`: `<button className="inline-flex min-h-9 …">`, sem `max-sm:min-h-11` (o padrão que as outras telas de finanças usam, por exemplo `accounts-page.tsx:249`, `transactions-page.tsx:357`, `statement-panel.tsx:168`).

**Problema:** os três botões de etapa (Envio, Mapeamento, Prévia) são alvos de toque de 36 px de altura em 360 px, abaixo dos 44 px que a 7.3 e a revisão da fase 4 adotaram; o teste da importação confere a tabela em 360 px, mas não o tamanho dos botões.

**Por que importa:** é o único caminho de navegação para trás no fluxo de importação; errar o toque em pé, no celular, reabre a etapa errada.

**Correção:** `max-sm:min-h-11` no botão da etapa (mantendo o espaçamento), como nas outras telas, e uma asserção de classe no teste de 360 px.

### REV-5-26 — Rótulo "nesta página" conta todas as páginas já carregadas (Baixa, confirmado)

**Local:** `apps/web/src/pages/finance/transactions-page.tsx:233` (`items` = todas as páginas carregadas) e `:565` (`t('finance.transactions.totals.wholeFilter', { count: items.length })`); a mensagem em `pt-BR.ts` diz "Sobre o filtro inteiro, com {count} lançamento(s) nesta página".

**Problema:** a primeira página mostra 50 e diz "com 50 lançamentos nesta página"; depois de "Carregar mais" e 100 carregados, diz "com 100 lançamentos nesta página". O número dos totais está certo (vem do servidor, filtro inteiro); só a frase confunde paginação com total.

**Por que importa:** é texto que mistura dois conceitos num lugar onde o usuário está justamente tentando entender o que é total e o que é página.

**Correção:** mudar a chave para "… com {count} carregados até aqui" (ou expor a contagem do filtro no `totals` e dizer "de {total}") e ajustar o teste que confere o texto.

## 4. Invariantes e contrato × código conferidos

- **Dinheiro em centavos (2.1):** `parseBrl` puro em `@cupula/contracts` (sem `parseFloat`), rearitulado como `ValidationError` no domínio; `splitInstallments` põe o resto na primeira; `addCents`/`sumCents` conferem `Number.isSafeInteger`; `divideCents` arredonda meio para cima no módulo; `percentOf` isola o ponto flutuante na exibição. `centsSchema` e `positiveCentsSchema` recusam fração, `NaN` e acima do teto; o formulário converte por texto. O `parseBrl` do contrato aceita negativo só com `allowNegative`, usado por saldo inicial e ajuste. Ok — a exceção é a segunda leitura no front (REV-5-10).
- **Contas e saldo (2.2):** o saldo nunca é gravado; `movementTotals` agrega por `(conta, dia, tipo)` num `SUM` indexado; `signedMovementCents` implementa a regra de sinais (receita soma, despesa subtrai, transferência nas duas pontas, ajuste com o próprio sinal) e recusa combinações inválidas; previsto fica fora (o agregado filtra `status = 'cleared'`); antes de `openingDay` a conta contribui com zero; conta arquivada sai das listas e mostra o saldo do dia do arquivamento (`effectiveDay`); `adjustBalance` calcula a diferença no dia pedido e delega ao serviço de lançamentos, sem gravar nada quando a diferença é zero. Ok.
- **Patrimônio (2.2/2.8):** `netWorth`, `nonCardBalance` e `netWorthSeries` usam os mesmos agregados; o cartão entra negativo (a dívida); a série é mensal, no máximo 60 meses, numa varredura só. Ok — a tela de contas soma por fora (REV-5-12) e o fake reescreve o histórico (REV-5-18).
- **Lançamentos (2.3):** transferência é uma linha com origem e destino e a 6.6 (mesma conta) recusada no contrato e no serviço; categoria obrigatória em receita/despesa, proibida em transferência/ajuste, com `kind` conferido; `status` nasce `cleared` para hoje/passado e `planned` para o futuro **no fuso do usuário**; `autoClear` é só o sinalizador do job; cartão grava `statement_month` calculado; parcelada só em despesa no cartão; `clear` é idempotente e aceita valor novo. Ok.
- **Fatura (2.4):** `statementFor` (até o dia do fechamento, inclusive, na fatura que fecha no mês; senão na seguinte), `statementDates` (vencimento depois do fechamento, com `dueDay ≤ closingDay` caindo no mês seguinte), `installmentMonths` (N faturas seguidas, até 48) e `statementState` (paid → overdue → partial → closed → open) com tabela de casos no teste e nas bordas (fevereiro, virada de ano, fechamento depois do vencimento). O pagamento é transferência com o `statement_month` da fatura e pode ser parcial. O total ignora receita no cartão (REV-5-22) e o fake diverge na ordem (REV-5-16).
- **Parcelas e "seguintes" (2.4):** `splitInstallments` + `installmentMonths` no `create`; `targetsOf` usa `installment_index >= alvo`; o desfazer do conjunto é o `finance_transaction_edit` com retrato de lançamentos, anexos e tags; o teste cobre edição de valor e exclusão seguintes com desfazer. A edição de **dia** no escopo `following` colapsa as faturas (REV-5-04).
- **Recorrências (2.5):** gramática da fase 2 restrita a `WEEKLY`/`MONTHLY`/`YEARLY`; dia 31 vira `-1` (último dia do mês) e uma regra mensal sem `BYMONTHDAY` que começa no dia 31 recebe `-1`; pausa é `day <= pausedFrom` (a do dia da pausa continua visível); retomar grava o período pausado como exceções (sem materializar atraso) e recusa pausa longa demais com 409; pular valida que o dia é ocorrência, apaga o previsto e é idempotente; `materializeDue` materializa `planned` (ou `cleared` com `autoClear`), é idempotente pelo índice único (com a corrida tratada), tem orçamento de 500 candidatos e cursor no `payload_json`; `autoClearDue` efetiva os previstos do dia em lote; `subscriptions` calcula próxima cobrança, mensal e anual pela regra escrita e exclui pausada. Ok — a materialização não passa pelo gancho de orçamento (REV-5-06).
- **Assinaturas (2.5):** `recurrenceCost` (semanal × 52 ÷ intervalo, mensal × 12 ÷ intervalo, anual ÷ intervalo; mensal equivalente com os divisores certos) e o total anual conferido em `Number.isSafeInteger`. Só despesa pode ser assinatura, no contrato e no serviço. Ok.
- **Orçamento (2.6):** orçado efetivo (ajuste do mês vence; padrão de `startMonth` mais recente que já começou), progresso, limiares em comparação inteira, gasto somando subcategorias na mãe, mês da fatura pela mesma expressão do painel, previstos contando, alerta único por categoria/mês/limiar e a mãe avaliada quando o gasto é na filha. O teste cobre 80/100, não repetir ao editar e zerar no mês seguinte. Divergências: histórico do padrão (REV-5-05) e os dois caminhos sem alerta (REV-5-06/07).
- **Painéis (2.8):** transferência e ajuste descartados em receita × despesa (filtro no módulo puro, mesmo que os agregados venham com todos os tipos), gastos por categoria com a subcategoria na mãe e fatia sobre o total, patrimônio com o cartão negativo, projeção com efetivado + previstos + média diária, maiores gastos com ordem estável e teto de 10, fluxo de caixa com previstos, recorrências e vencimento de fatura (despesa no cartão não mexe no caixa; o pagamento, sim), janelas de 60 meses e 365 dias recusadas antes de materializar. O mês da ocorrência de cartão (REV-5-08) e o custo (REV-5-13) são os pontos.
- **Meta financeira (2.7/I3):** fonte `finance` no registro aberto, `balance` (saldo somado hoje, conta arquivada congelada no dia) e `saved` (entrada líquida desde `start_day`), `readMany` em lote (contas + dois lados da transferência, independente do número de metas), conta apagada fora do cálculo e aviso `financeAccountWarning` calculado; meta só numérica, unidade "R$" e ao menos uma conta no contrato. O servidor está pronto; a tela não (REV-5-02).
- **Importação (2.9):** decodificação UTF-8 com fallback Windows-1252 antes de ler, teto de 5 MB e 10 000 linhas (o CSV recusa na leitura sem varrer o resto e o `applyMapping` confere a contagem exata), OFX próprio que ignora DTD/entidade/instrução, mapeamento salvo por conta com prioridade para o enviado, detecção de separador/decimal, duplicado certo (FITID) que nunca entra e provável desmarcado, categoria sugerida pela última usada da mesma descrição normalizada e do mesmo tipo, nome de arquivo sem caminho/controle, prévia só em memória presa à sessão com TTL de 15 min e teto por sessão, commit numa transação com lote e `import_batch_id`, desfazer que apaga lote e lançamentos com retrato próprio. O serviço e os módulos puros estão certos; a rota não chega (REV-5-01) e o teste está vermelho (REV-5-03).
- **Exportação CSV (2.9/6.6):** BOM, `;`, decimal vírgula, CRLF, aspas RFC 4180, formula neutralizada em toda célula de texto do usuário e coluna Valor gerada a partir dos centavos (documentadamente **não** neutralizada, para o Excel somar a coluna). A resposta é download com `nosniff`, `no-store` e CSP de conteúdo do usuário. Ok.
- **Semeadura de categorias (2.3/3.3):** cofre novo recebe o conjunto em `vault.ts`; cofre antigo recebe na primeira leitura (`everHadCategories`, idempotente). A migração não semeia, contra a 3.3 (REV-5-19).
- **Rotas, schemas e códigos (5/6):** contas, categorias, lançamentos, cartão, recorrências, orçamento, painéis e visão geral existem na ordem do contrato (`order` e `export.csv` antes de `{id}`; `budgets/default` antes de `budgets/{month}`), nenhuma rota toca o banco, os schemas são estritos e nenhum campo calculado entra; `day`/`month` têm regex e calendário; sessão/CSRF/`Origin` têm teste em toda rota (exceto a importação, que não chega ao teste); referência alheia responde 404 nas rotas de id (com a lacuna do `pageId` no `PATCH`, REV-5-09); tetos respondem 409, como a decisão da fase 4. Divergência: os schemas de query `months`/`limit` (REV-5-20).
- **I1–I10:** I1 provedor `finance` com três origens (virtual, previsto e fatura), sem duplicar a materializada, `kind = 'bill'`, paleta/ícone e teste da Agenda ok; I2 horizonte com aviso `remindDaysBefore` e da fatura 2 dias antes, efetivar suprime pela reconciliação (a pendente sai na rodada seguinte do horizonte, que roda de hora em hora) ok; I3 servidor ok, tela ausente (REV-5-02); I4 `page_id` em lançamento/conta/recorrência, painel da nota com as três listas e teste de rota ok (com a lacuna do `PATCH`, REV-5-09); I5 busca por descrição/nota, conta e recorrência, paleta com "Novo lançamento" e a tela lendo `novo`/`lancamento` ok; I6 tags genéricas com filtro e leitura em lote ok; I7 anexo pela tabela genérica, `file-refs` conta o comprovante e o apagar solta a referência ok; I8 atividade/desfazer em todas as escritas de finanças, com retratos próprios para parcelas, conjunto de categoria e lote — a apresentação dos tipos com sufixo falta (REV-5-15); I9 exportação/importação de backup genérica com validador das tabelas novas e teste ok; I10 alertas ok com os dois caminhos cegos (REV-5-06/07).
- **Duplicação servidor × front:** o front **não** recalcula saldo de conta, total de fatura (só `total − paid` para exibir "falta pagar", em `statement-panel.tsx:135-138` e `statement-pay-dialog.tsx:83`, uma subtração de exibição), progresso ou estado da fatura — recebe pronto. As exceções são o patrimônio somado na tela de contas (REV-5-12), o leitor de reais duplicado (REV-5-10) e os helpers de data/fuso duplicados (REV-5-11).
- **Acoplamento proibido:** nenhum arquivo de `apps/web` importa `@cupula/domain`, `@cupula/db` ou `apps/server`; nenhum módulo puro importa Hono ou `apps/*`; o bloco `/financas` é lazy no `router.tsx` e o fake-api é o único duplo dos testes de tela. Ok.
- **i18n, tokens e CSP:** nenhuma cor fixa nas telas de finanças (varredura por `#rrggbb` no diretório não achou nada; cores de conta/categoria são **dado** no contrato, não estilo), nenhum `<style>`/`innerHTML`/`dangerouslySetInnerHTML`, nenhum script inline; textos por `t`, com as chaves dinâmicas (`kind.*`, `state.*`) existentes no `pt-BR.ts`; nomes de usuário em `<bdi>`. O ponto é o tipo cru em Atividades (REV-5-15).
- **Acessibilidade:** abas em `nav` + `NavLink` com `aria-current` e 44 px no celular; tabela da importação com `data-label` e `max-sm:block`; tabela equivalente nos gráficos (`BarChart`/`LineChart` com `tableLabel`, `tableCaption`, coluna e valor) e na categoria (tabela própria com `caption`); valores com sinal **e** seta/rótulo (`Amount`), situação por texto em `Badge`; formulário rápido com `label` do `Field`, `inputMode="decimal"`, foco no valor e atalho `N`; foco visível. Lacunas: botões de etapa com 36 px (REV-5-25) e nenhuma verificação de 44 px nos novos cartões/diálogos de Relatórios e Importação além dos testes existentes.
- **Desempenho:** lista = 1 consulta de totais + 1 de página + tags + anexos, no cursor `(day, created_at, id)`; conta = 1 consulta de movimentos por conta/dia/tipo; painéis = uma consulta de agregados cada, sem carregar lançamentos; horizonte com orçamento agregado e o provedor da agenda com fatia de trabalho; o `overview` é a exceção medida (REV-5-13). Os índices da 3.1 batem com as consultas: `(user_id, account_id, day)`, `(user_id, transfer_account_id, day)`, `(user_id, day)`, `(user_id, category_id, day)`, `(user_id, account_id, statement_month)`, `(user_id, installment_group_id)`, todos parciais.

## 5. O que está bom e deve virar padrão

- **A regra de sinais num módulo puro:** `finance/balances.ts` recebe agregados e aplica os sinais uma vez; o mesmo resultado serve ao saldo da conta, ao patrimônio, ao fluxo futuro e à meta. O portão de combinação inválida (ajuste com lado de transferência, receita com destino) é o tipo de checagem que impede o serviço de inventar uma regra paralela.
- **A fatura com tabela de casos:** `statementFor`/`statementDates`/`statementState` são puros, recebem `today` por parâmetro e cobrem virada de ano, fevereiro, fechamento depois do vencimento e o dia exato do fechamento. O `statement_month` gravado na escrita e o mover explícito de fatura são a decisão certa para o R2.
- **A materialização idempotente:** criação do lançamento e `UPDATE` do vínculo na mesma transação, índice único parcial `(recurrence_id, occurrence_day)` e a corrida tratada como sucesso; cursor no `payload_json` com retomada, no mesmo desenho do horizonte da fase 2.
- **O orçamento com limiares inteiros:** `spent * 100 >= budget * threshold` em vez de percentual fracionário; a mãe avaliada junto com a filha; o aviso único por categoria/mês/limiar, sem repetir ao editar; o gasto no mês da fatura pela mesma expressão do painel.
- **Os importadores próprios:** CSV RFC 4180 com aspas, BOM, separador e decimal detectados, teto de linhas na leitura e erro por linha com código fechado; OFX sem XML genérico e sem expansão de entidade; dedupe com FITID e chave normalizada; a prévia sem tocar o disco e presa à sessão.
- **A exportação protegida:** BOM + `;` + vírgula decimal, aspas corretas, fórmula neutralizada nas células do usuário e a coluna de valor gerada pelo próprio módulo — a decisão está escrita no cabeçalho, com o porquê.
- **A segurança de referência:** `scoped(userId)` em toda consulta e 404 em toda referência alheia, com teste por rota; conta, conta de destino, categoria, recorrência, tag, arquivo e lote conferidos; o upload importado com teto antes de decodificar e nome saneado.
- **O desfazer do conjunto:** o retrato cobre lançamentos, anexos, tags, lote e o conjunto categoria + lançamentos + orçamentos; o `setDeleted` recolhe o que nasceu depois; a atividade é uma linha por escrita de domínio, com resumo em português.
- **`fake-api` como duplo de verdade:** cobre contas, categorias, lançamentos, faturas, recorrências, orçamento, seis painéis, visão geral e importação, com teste próprio (911 linhas de teste) — a estrutura é a certa; faltam os pontos das REV-5-16 a 18.
- **Os testes de tela:** 165 testes na área, com fluxo de importação em três passos por teclado, tabela que vira cartão em 360 px, foco no valor do lançamento rápido, totais do filtro, "esta e as próximas", desfazer pelo aviso e acesso aos cartões. A cobertura é boa; o que falta é o caso de borda que reproduz os achados.

## 6. O que não foi revisado

- **e2e (F2), medições (F3) e QA no navegador (F4)** não fazem parte do intervalo revisado: não houve execução no Chrome, nem medição de p95 da lista, da visão geral ou dos painéis. As metas da 9.5 continuam sem número (a sonda E mede só contagem de consultas).
- **`packages/db/drizzle/meta/0011_snapshot.json`** (7 929 linhas) é gerado; conferi a migração SQL, o schema Drizzle e os testes de migração/exportação, não o snapshot linha a linha.
- **Testes grandes** (`apps/server/src/routes/finance.test.ts`, `routes/finance-import.test.ts`, `packages/domain/src/services/finance-transactions.test.ts`, `finance-recurrences.test.ts`, `finance-reports.test.ts`, `packages/contracts/src/finance.test.ts`) foram lidos por amostragem (nomes e asserções ligadas aos achados), não integralmente.
- **`packages/i18n/src/locales/pt-BR.ts`** não foi revisado chave a chave; o typecheck das chaves usadas, a varredura de texto literal e a conferência das chaves dinâmicas cobrem a superfície.
- **`apps/web/src/test/fake-api.ts`** foi lido nas rotas e nos helpers de finanças e nos caminhos citados, não em todas as ~4 300 linhas adicionadas.
- **Acessibilidade com leitor de tela real** (NVDA/VoiceOver) e a renderização visual em 360/1280 não foram medidas; os achados de a11y são de código/teste.
- **A suíte inteira** não foi rodada (a tarefa dispensa e o disco estava em edição por outro agente). `npm run typecheck` **falha** no estado do disco, pelos motivos da REV-5-01.
- **`scripts/bench-finance.ts`** apareceu no disco durante a revisão (outro agente); não foi lido nem executado.

## 7. Correções aplicadas

Nenhuma. Esta revisão só lê e relata: o único arquivo escrito foi este relatório. As sondas viveram em `packages/domain/src/__revisao-temp.test.ts`, apagado ao fim; usaram cofre em `os.tmpdir()` (com limpeza) e não abriram rede. `npx prettier --write docs/revisao/fase-5.md` foi executado; `npx prettier --check docs/revisao/fase-5.md` passa. `npx eslint docs/revisao/fase-5.md` responde 0 erros e 1 aviso de arquivo ignorado (o projeto não tem configuração para Markdown).

Recomendação de ordem para a correção, se o dono quiser fechar a fase: **REV-5-01** (fiação e middleware da importação, que destrava o typecheck) → **REV-5-02** (meta financeira na tela, que é critério de pronto) → **REV-5-05, 06, 07, 08** (as quatro regras que gravam número errado no histórico ou deixam de avisar) → **REV-5-04, 09, 14** (fatura, isolamento e aviso) → o resto.
