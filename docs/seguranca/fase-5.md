# Auditoria de segurança: fase 5 (Finanças)

Data: 18/11/2026. Escopo: os 19 commits de `e6782ab` (contrato aprovado, decisão 15) a `fa407e3`
(HEAD na hora da auditoria), na base `84d97a6`, na árvore de trabalho **com as pistas C1b/B5b
ainda não commitadas**
(`packages/domain/src/services/finance-import.ts` e `.test.ts`,
`apps/server/src/routes/finance-import.ts` e `.test.ts`, `finance-planning.ts` e `.test.ts`), com
as alterações de `app.ts`, `routes.test.ts` e `security.test.ts` e com um arquivo não rastreado
de outra tarefa em andamento (`scripts/bench-finance.ts`). A superfície nova é `packages/contracts/src/{finance,finance-import,money}.ts`
e os acréscimos em `{goals,agenda,reminders,activity,files,pages,common}.ts`,
`packages/db/drizzle/0011_finance.sql` e `packages/db/src/schema/finance.ts`,
`packages/domain/src/finance/**`, `packages/domain/src/services/finance-*.ts`,
`finance-jobs.ts`, `agenda/providers/finance.ts`, `services/{files,search,pages,reminders,reminder-horizon,goals,exporter}.ts`,
`goals/sources.ts`, `apps/server/src/routes/finance*.ts`, `apps/server/src/security.ts`,
`apps/web/src/api/finance*.ts` e `apps/web/src/pages/finance/**`.

Referências: `SECURITY.md`, `docs/seguranca/fase-4.md` (formato e régua), `docs/contratos/fase-5.md`
(seções 2, 3, 5 e 6 inteiras), decisão 15 do `PROGRESSO.md`, OWASP ASVS nível 2 e OWASP Top 10
adaptados a um app local de um usuário.

Método: leitura do código sem confiar em comentários e ataque ao servidor montado com
`createApp` + `app.request`, passando pela pilha real (Host, Origin, `Sec-Fetch-Site`, CSRF,
cabeçalho próprio, tipo de conteúdo, teto de corpo, sessão, Zod, serviço, SQLite). Para a
importação, que **não chega ao serviço pelo HTTP** (SEG-5-01), o ataque foi feito nos módulos
puros (`decode`, `csv`, `ofx`, `dedupe`, `export-csv`) e a importação de backup foi exercitada
com `setupFromExport` sobre uma exportação real adulterada. Cofre real em pasta temporária
(`os.tmpdir()`), com as sondas em `%TEMP%\opencode\seg5\`. A pasta `data/` do repositório **não**
foi tocada e nenhuma sonda abriu socket para fora do loopback.

## 1. Resumo

| Severidade  | Quantidade |
| ----------- | ---------- |
| Crítica     | 0          |
| Alta        | 1          |
| Média       | 1          |
| Baixa       | 4          |
| Informativo | 3          |

Veredito de segurança: **não pode avançar de fase ainda**. Não há achado crítico nem
vulnerabilidade explorável de leitura entre usuários, mas **SEG-5-01** é um bloqueio de
implementação: a importação de extrato — a última pista da fase e a única superfície que lê
arquivo não confiável — está no disco sem ligação no servidor, a prévia multipart responde
`415` e o `npm run typecheck` está vermelho. As defesas centrais do resto da fase resistiram:
centavos inteiros com teto, `parseBrl` por texto, entrada estrita sem campo calculado, isolamento
por usuário em toda leitura e escrita (com a exceção do `pageId` na edição do lançamento,
SEG-5-02), CSRF/Origin/cabeçalho próprio e sessão em todas as rotas que alteram, CSV sem
injeção de fórmula, nenhum valor ou descrição em log, migração sem perda, nenhuma dependência
nova e CSP exatamente a da fase 4.

Recomendação: fechar **SEG-5-01** (ligar `financeImport` em `Services`, abrir a exceção estreita
de multipart **só** para `POST /api/v1/finance/imports/preview` com teto próprio de 5 MiB, e
corrigir os testes que mandam categoria de despesa para linha de receita) e **SEG-5-02**
(`assertPage` na edição do lançamento) antes do fechamento. Os baixos são de integridade e de
contrato, com correção pequena; os informativos ficam registrados.

## 2. Tabela de achados

| Id       | Severidade  | Título                                                                                                                                   | Onde                                                                                                                                            | Estado                    |
| -------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| SEG-5-01 | Alta        | Importação não está ligada: prévia multipart responde `415`, o serviço não existe em `Services` e o teto de 5 MB não está na cadeia      | `apps/server/src/security.ts:75-77,277-291`; `apps/server/src/routes/finance-import.ts:99-150`; `packages/domain/src/services/index.ts:310-319` | confirmado por exploração |
| SEG-5-02 | Média       | Edição de lançamento não confere a nota: `500` com id inexistente e vínculo com nota de outro dono, que trava a purga da nota do dono    | `packages/domain/src/services/finance-transactions.ts:1010,1378`                                                                                | confirmado por exploração |
| SEG-5-03 | Baixa       | Saldo, patrimônio, gasto e totais de relatório usam o teto **por valor**; acima de R$ 999.999.999,99 o cliente recusa a resposta inteira | `packages/contracts/src/finance.ts:278,1032,1086,1138,1275,1278`                                                                                | confirmado por exploração |
| SEG-5-04 | Baixa       | Importação de backup aceita `csv_mapping` fora do schema fechado e `rrule` fora da gramática                                             | `packages/domain/src/vault.ts:599-625,748-834`                                                                                                  | confirmado por exploração |
| SEG-5-05 | Baixa       | Pagamento de fatura não tem teto: dois cliques pagam duas vezes e deixam `paidCents` maior que o total                                   | `packages/domain/src/services/finance-transactions.ts:1481-1499`                                                                                | confirmado por exploração |
| SEG-5-06 | Baixa       | Excluir categoria ou conta usada por recorrência não move nem bloqueia a recorrência; a materialização passa a falhar em silêncio        | `packages/domain/src/services/finance-categories.ts:629-709`; `finance-accounts.ts:580-600`                                                     | confirmado por exploração |
| SEG-5-07 | Informativo | Rótulo de texto do usuário no SVG dos gráficos sem isolamento bidi (as tabelas e listas têm `<bdi>`)                                     | `packages/ui/src/components/charts/bar-chart.tsx:252-255`; `apps/web/src/pages/finance/report-categories.tsx:76-80`                             | confirmado por leitura    |
| SEG-5-08 | Informativo | `parseBrl` aceita sinal e prefixo repetidos (`++5`, `+-5`, `--5`, `R$R$5`) e zero à esquerda com milhar                                  | `packages/contracts/src/money.ts:63-78`                                                                                                         | confirmado por sonda      |
| SEG-5-09 | Informativo | Soma acima de `MAX_SAFE_INTEGER` responde `400` e deixa a lista de contas e a visão geral presas                                         | `packages/domain/src/finance/money.ts:57-65`; `packages/domain/src/finance/balances.ts:172-184`                                                 | confirmado por leitura    |

## 3. Achados

### SEG-5-01 (Alta): a importação de extrato não está ligada ao app

**Descrição.** A pista B5b está no disco, mas não fecha o caminho. Três peças faltam:

1. **O guard de conteúdo não conhece a prévia.** `isUploadRequest`
   (`security.ts:75-77`) só aceita `POST /api/v1/files`; `contentTypeGuard`
   (`security.ts:309-328`) exige `application/json` em toda outra escrita da `/api`. A prévia
   manda `multipart/form-data`, então **toda** requisição à rota responde `415
validation_error` ("Envie o corpo como application/json.") antes de chegar ao handler.
2. **O teto de corpo é o de JSON.** `bodyLimits` (`security.ts:277-291`) escolhe o limite pelo
   mesmo `isUploadRequest`: a prévia leva o limite de **1 MiB**, não o de 5 MB. Uma sonda de
   3 MB responde `413` com "O corpo da requisição passa do limite de 1 MiB". A conferência de
   `file.size > FINANCE_IMPORT_MAX_BYTES` (`routes/finance-import.ts:114-118`) é código morto.
   Pior: se a correção for só acrescentar o caminho a `isUploadRequest`, o limite passa a ser
   `MAX_UPLOAD_BODY_BYTES` = **50 MiB + 1 MiB** (`security.ts:17`), e o corpo inteiro seria lido
   antes do teto de 5 MB. A importação precisa de um terceiro limitador próprio (5 MiB mais a
   moldura do multipart).
3. **O serviço não existe em `Services`.** `packages/domain/src/services/index.ts:310-319`
   termina em `financeReports`; não há `financeImport`. `routes/finance-import.ts:139,154,163`
   chamam `vault.services.financeImport`, o que faz `npm run typecheck` falhar com
   `TS2551: Property 'financeImport' does not exist on type 'Services'` (também em
   `scripts/bench-finance.ts`, arquivo não rastreado de outra pista).

Consequência para a fase: **2.9 e 6.3 não são auditáveis pelo HTTP**. O teto de 5 MB, o de
10 000 linhas, a prévia em memória, o token de sessão e o duplicado certo só existem nos módulos
puros e no serviço não ligado.

**Como reproduzir.** Sonda `probe1.ts`, com o app montado como nos testes de rota:

```
POST /api/v1/finance/imports/preview (multipart, arquivo de 80 bytes)  → 415 validation_error
POST /api/v1/finance/imports/preview (multipart, 3 MB)                 → 413 payload_too_large
POST /api/v1/finance/imports/preview (JSON)                            → 400 "Use multipart/form-data."
```

`npx vitest run apps/server/src/routes/finance-import.test.ts` → **12 de 12 falham** (a primeira
asserção de status espera `200` e recebe `415`). No serviço, 10 dos 23 testes de
`packages/domain/src/services/finance-import.test.ts` também falham, mas por outro motivo: o
auxiliar `commitRows` manda a categoria de **despesa** (`mercado.id`) para todas as linhas,
inclusive a de receita, e o serviço recusa com "A categoria precisa ser do mesmo tipo do
lançamento" — comportamento correto; o teste é que precisa escolher a categoria por tipo de
linha (ou a tela precisa definir o que fazer quando o dono escolhe uma categoria incompatível).

**Recomendação.**

1. Ligar `financeImport: createFinanceImportService(core)` em `Services` e exportar o tipo.
2. Criar em `security.ts` uma constante própria da prévia (`FINANCE_IMPORT_BODY_BYTES =
FINANCE_IMPORT_MAX_BYTES + 1 MiB`), com `isFinanceImportRequest(method, path)` exigindo
   `POST` e o caminho **exato**, e um terceiro `bodyLimit` em `bodyLimits`; `contentTypeGuard`
   passa a aceitar multipart **só** nesse caminho. Nada de curinga, prefixo ou `startsWith`.
3. Acrescentar a rota ao teste de segurança de corpo (multipart aceito só na prévia; JSON na
   prévia `415`; `multipart` em qualquer outra rota `415`; 6 MB `413` antes de ler).
4. Corrigir o auxiliar dos dois testes de importação para escolher a categoria pelo sinal da
   linha, e cobrir explicitamente "categoria de tipo errado → `400` fechado".

### SEG-5-02 (Média): a edição do lançamento não confere a nota

**Descrição.** `FinanceTransactionsService.create` chama `assertPage` antes de gravar
(`finance-transactions.ts:1010`), e conta (`finance-accounts.ts:491-493`) e recorrência
(`finance-recurrences.ts:704-706`) repetem a conferência na edição. A **edição do lançamento**
não: `update` grava `pageId: input.pageId === undefined ? target.pageId : input.pageId`
(`finance-transactions.ts:1378`) sem `assertPage`. Sobram três efeitos:

- **`500` com id inexistente.** A FK `finance_transactions.page_id → pages.id` barra o `UPDATE`,
  e o erro do SQLite não é traduzido: `PATCH /finance/transactions/{id}` com `pageId` aleatório
  responde `500 internal_error`.
- **Nota na lixeira aceita.** `assertPage` usa `findLive`, que recusa nota apagada; sem a
  conferência, o `PATCH` responde `200` e o lançamento fica ligado a uma nota que não existe
  para a tela.
- **Nota de outro dono aceita.** Como não há filtro de dono nenhum, o id de uma nota de outro
  usuário passa. O painel da nota do dono não vaza o lançamento (a consulta filtra `user_id`),
  mas a purga da nota do dono falha: `unlinkPageItems` desliga só as linhas do **próprio** dono
  (`pages.ts:623-780`), a linha alheia continua apontando para a página, e o `DELETE`/`emptyTrash`
  morre em `FOREIGN KEY constraint failed` — a nota fica presa na lixeira.

**Como reproduzir.** Sondas `probe7.ts` e `probe8b.ts`:

```
PATCH /finance/transactions/{id} {"baseRevision":1,"pageId":"<uuid inexistente>"}  → 500 internal_error
DELETE /pages/{nota}                                                              → 200 (lixeira)
PATCH /finance/transactions/{id} {"baseRevision":1,"pageId":"<nota na lixeira>"}  → 200 (aceita)
conta com pageId inexistente                                                      → 404 not_found (contraste)
recorrência com pageId inexistente                                                → 404 (contraste)
lançamento de A com pageId de nota de B                                           → aceito
B manda a própria nota para a lixeira e purga                                     → SqliteError: FOREIGN KEY constraint failed
B esvazia a lixeira                                                               → SqliteError: FOREIGN KEY constraint failed
```

**Recomendação.** Chamar `assertPage(ctx, input.pageId ?? null)` no começo de `update` (antes do
laço dos alvos, porque o `pageId` é um só), do mesmo jeito que `create`; acrescentar os três
casos (inexistente, na lixeira, de outro dono) ao teste de referência alheia de
`finance.test.ts`. A FK continua como rede de segurança, e o teste de rota passa a exigir
`404`, nunca `500`.

### SEG-5-03 (Baixa): os agregados usam o teto por valor e o cliente recusa a resposta

**Descrição.** O contrato 2.1 separa o teto de **um valor** (`MONEY_MAX_CENTS` = R$
999.999.999,99) do teto de **uma soma** (`Number.isSafeInteger`, conferido). O domínio respeita
a separação (`addCents`), e os totais do filtro já usam `MAX_SAFE_INTEGER`
(`financeTransactionTotalsSchema`, `packages/contracts/src/finance.ts:560`), mas os campos de
**saída** que são soma continuam com o schema de valor isolado: `balanceCents`
(`finance.ts:278`), `totalSpentCents` do orçamento
(`:1032`), `totalCents` do painel de categorias (`:1086`), `incomeCents`/`expenseCents` dos
painéis (`:1100,1157`), `balanceCents` do patrimônio (`:1138`), `netWorthCents` e
`incomeCents`/`expenseCents` da visão geral (`:1275,1278`), `availableCents` do cartão. Passando
de R$ 999.999.999,99, o servidor responde `200` com o número certo e o **cliente** (que valida
a resposta com o schema do contrato) recusa o corpo inteiro: a lista de contas, a visão geral, o
orçamento e os painéis mostram "O servidor respondeu em um formato inesperado."

**Como reproduzir.** Sonda `probe5.ts`, com duas receitas no valor máximo:

```
POST /finance/transactions {"amountCents":99999999999,"kind":"income",...}  (× 2)  → 201, 201
GET  /finance/accounts                                                             → 200, balanceCents 199999999998
  financeAccountListSchema.safeParse → false: items[0].balanceCents too_big (máx. 99999999999)
GET  /finance/overview                                                             → 200, netWorthCents 199999999998
  financeOverviewSchema.safeParse → false: netWorthCents, accounts[0].balanceCents, incomeCents
PUT  /finance/budgets/default/{categoria} {"amountCents":100000,...} + 2 despesas máximas
GET  /finance/budgets/2026-11                                                      → 200, spentCents 199999999998
  financeBudgetMonthSchema.safeParse → false: items[0].spentCents e totalSpentCents
GET  /finance/reports/categories?month=2026-11                                     → 200, totalCents 199999999998
```

Duas linhas bastam; não é preciso chegar perto do `MAX_SAFE_INTEGER`. O caminho também é
alcançável por uma importação com valores altos (10 000 linhas × o teto = R$ 10 trilhões).

**Recomendação.** Criar no contrato schemas de **agregado** (`aggregateCentsSchema`,
`nonNegativeAggregateCentsSchema`) limitados a `Number.MAX_SAFE_INTEGER`, no mesmo desenho de
`financeTransactionTotalsSchema`, e usá-los só nos campos de soma; ou limitar a soma no serviço
com mensagem fechada. Teste de contrato com valor acima de `MONEY_MAX_CENTS` e teste de tela
com o schema do cliente.

### SEG-5-04 (Baixa): a importação de backup aceita `csv_mapping` e `rrule` fora do contrato

**Descrição.** A conferência de importação da fase 4 (`IMPORT_VALIDATED_TABLES`) ganhou as oito
tabelas de Finanças e recusa `kind` inválido, valor fora do teto e FK entre donos (bom). Mas dois
campos de texto que o contrato trata como **schema fechado** passam com qualquer conteúdo:

- `importCsvMapping` (`vault.ts:599-625`) só exige "é um objeto JSON"; não aplica
  `financeCsvMappingSchema`. Uma exportação hostil grava `{"evil":true,"headerRows":"muitas",
"dateColumn":-1}` e a conta fica com um `csvMapping` que o cliente recusa — **a lista de contas
  e a visão geral passam a mostrar "O servidor respondeu em um formato inesperado."** até a
  linha ser corrigida. O mesmo objeto entra em `preview` (`mappingFromJson`) e é usado como
  mapeamento na próxima importação.
- `validateFinanceRecurrencesRow` (`vault.ts:797-834`) confere `rrule` só por tamanho; uma regra
  fora da gramática (`FREQ=HOURLY;INTERVAL=1`) é importada e depois pulada com `warn` no feed e
  na materialização (mesma classe do SEG-2-02, sem vazamento).

**Como reproduzir.** Sonda `probe4.ts`, exportação real gerada por `services.exporter` e
`data.json` adulterado:

```
csv_mapping {"evil":true,"headerRows":"muitas","dateColumn":-1}  → importou (30 linhas)
csv_mapping "{nao é json"                                        → recusou ("linha inválida em finance_accounts")
kind "evil"                                                      → recusou (linha inválida)
amount_cents 100000000000                                        → recusou (linha inválida)
account_id de usuário inexistente                                → recusou ("referência entre donos diferentes")
goal_finance_accounts com conta de outro dono                    → recusou (referência entre donos)
rrule FREQ=HOURLY;INTERVAL=1                                     → importou
```

E a sonda `probe6b.ts` confirma o efeito no cliente: `financeAccountSchema.safeParse` recusa o
objeto com `csvMapping` inválido (separator, decimal, dateFormat, headerRows, dateColumn,
descriptionColumn e `unrecognized_keys`).

**Recomendação.** No validador de importação, rodar `financeCsvMappingSchema.safeParse` no
`csv_mapping` (e `parseRruleGrammar` no `rrule`), recusando a linha com a mensagem fechada que já
existe. Acrescentar os dois casos ao teste de importação hostil de `backup.test.ts`.

### SEG-5-05 (Baixa): pagar a fatura duas vezes debita duas vezes

**Descrição.** `payStatement` (`finance-transactions.ts:1481-1499`) só confere que o cartão
existe, que o mês é válido e que a conta pagadora não é o cartão; **não olha o que falta pagar**
nem tem chave de idempotência. Dois cliques (ou duas abas, sem nem precisar de concorrência real)
criam duas transferências, o saldo da conta pagadora cai duas vezes e a fatura fica com
`paidCents = 60 000` para `totalCents = 30 000`, ainda com estado `paid`. O extrato mostra dois
"Pagamento da fatura"; o dono precisa desfazer um. Não há bypass de autorização nem vazamento —
é integridade de dinheiro.

**Como reproduzir.** Sonda `probe3.ts`:

```
POST /finance/transactions (compra de 30 000 no cartão, fatura 2026-11)          → 201
Promise.all([POST .../statements/2026-11/pay (30 000), POST ... (30 000)])       → 200, 200
GET  /finance/cards/{id}/statements/2026-11  → { total: 30000, paid: 60000, state: "paid" }
```

**Recomendação.** Recusar (ou avisar com confirmação explícita) pagamento acima do que falta,
calculando `totalCents − paidCents` dentro da transação, e incluir a fatura na revisão
otimista/idempotência (por exemplo, um `statement_payment` com único por `(cartão, mês)` quando o
pagamento cobre o total). Teste com `Promise.all` dos dois pagamentos.

### SEG-5-06 (Baixa): excluir categoria ou conta usada por recorrência quebra a materialização

**Descrição.** `FinanceCategoriesService.remove` move lançamentos e orçamentos para o `moveTo`
(`finance-categories.ts:660-704`), mas **não toca nas recorrências** que apontam para a
categoria. `FinanceAccountsService.remove` só recusa conta com lançamentos
(`countLiveTransactions`, `finance-accounts.ts:591`), não com recorrências. Como `scoped` esconde
a linha apagada, a próxima materialização falha em `findCategory`/`findAccount`, cai no `catch`
que só registra `warn` com o id (`finance-recurrences.ts:986-996`) e segue. O vencimento continua
no calendário e no sino (o provedor não lê categoria) e nunca vira lançamento; o orçamento e a
meta financeira param de receber aquele gasto. É integridade/disponibilidade, sem vazamento.

**Como reproduzir.** Sonda `probe9.ts`:

```
recorrência mensal na categoria "Aluguel" → criada
DELETE da categoria (sem lançamento)     → aceito
materializeDue(2026-11-17)               → { created: 0, iterations: 11, conflicts: 0 }
lançamentos                              → 0
recorrência em conta 2 → DELETE da conta 2 → materializeDue → { created: 0, iterations: 22 }
```

**Recomendação.** (a) Em `remove` da categoria, atualizar também `finance_recurrences.category_id`
para o `moveTo` (e recusar sem `moveTo` quando houver recorrência); (b) em `remove` da conta,
contar recorrências e responder `409` com "arquive a conta" ou mover; (c) teste de materialização
depois da exclusão, com o aviso no sino.

### SEG-5-07 (Informativo): rótulo de gráfico sem isolamento bidi

**Descrição.** As telas de Finanças usam `<bdi>` em nomes de conta, categoria, descrição, tag e
nota (por exemplo `transaction-row.tsx:71,123,131`, `budget-row.tsx:40`,
`report-categories.tsx:128`), como o SEG-4-04 pediu. Mas o **rótulo dentro do SVG** vai como nó de
texto cru: `BarChart` desenha `horizontalLabel(bar.label)` sem a classe
`[unicode-bidi:isolate]` que o calendário usa no FullCalendar (`bar-chart.tsx:252-255`), e o
painel de categorias passa o nome do usuário como `label` (`report-categories.tsx:76-80`). Não há
script: React escapa texto e atributo, e a tabela equivalente tem `<bdi>`. O risco que sobra é o
spoofing visual de sempre (RLO/PDF inverter o nome ao lado do valor).

**Recomendação.** Reaproveitar a classe `[unicode-bidi:isolate]` do calendário no `<text>` dos
gráficos (ou remover marcas de direção só na exibição do rótulo). Teste com RLO como
`agenda-item.test.tsx:143`.

### SEG-5-08 (Informativo): `parseBrl` aceita sinais e prefixos repetidos

**Descrição.** O laço de prefixo (`money.ts:63-78`) não conta repetições: `++5`, `+-5`, `--5`,
`R$R$5`, `R$-5` e `-R$5` são aceitos e devolvem um valor coerente com o **último** sinal lido
(`+-5` e `--5` viram `-500`). `000.000.001` também é aceito como R$ 1,00. Nenhum caso produz
valor fora do teto, fração, `NaN` ou estouro — é a mesma superfície do formulário, sem
consequência de segurança. A gramática é mais frouxa do que o texto de 2.1 sugere.

**Recomendação.** Recusar segundo sinal/prefixo (uma bandeira `sawSign`/`sawPrefix`) e exigir que
o primeiro grupo do milhar não seja `000`; testes de tabela com os seis casos.

### SEG-5-09 (Informativo): saldo acima de `MAX_SAFE_INTEGER` deixa a leitura em `400`

**Descrição.** `addCents` recusa o resultado fora do inteiro seguro (`finance/money.ts:57-65`), e
`accountBalance`/`netWorth`/`nonCardBalance` usam `addCents` a cada movimento
(`balances.ts:172-184,214-240,301-329`). Com lançamentos suficientes no teto (≈90 mil de
R$ 999.999.999,99 no mesmo saldo), a **leitura** de `GET /finance/accounts`, `/finance/overview`
e dos painéis passa a responder `400 "A soma passou do limite seguro de centavos."` para sempre,
porque nada é gravado de forma inválida — o dado é legal, a soma é que não cabe. O mesmo
`addCents` está no caminho da importação, então a importação que ultrapassar o limite também
responde `400` no meio. O teto de 200 000 lançamentos permite chegar lá (200 000 × 1e11 = 2e16).
Não há vazamento; é disponibilidade do próprio dado.

**Recomendação.** Decidir o comportamento no limite: recusar a **escrita** que levaria a soma
acima de `MAX_SAFE_INTEGER` (com `409` fechado, como os outros tetos), ou trocar a soma de
leitura por `BigInt` na agregação e converter só na saída. O primeiro é mais barato e cabe na
régua da fase.

## 4. Testes obrigatórios da 6.6

Todos os itens da seção 6.6 do contrato, mais os que esta tarefa pediu. "Coberto" aponta o teste
principal; as sondas confirmaram por fora. A importação aparece como **Parcial** porque o caminho
HTTP não funciona (SEG-5-01).

| Item da 6.6 / da tarefa                                                                   | Status            | Cobertura                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Valor fracionário, negativo, zero e acima do teto recusados                               | Coberto           | `apps/server/src/routes/finance.test.ts:701` (`45.9`, `0`, `-1`, `100000000000`, `1e400`, `"100"`, `true`, `null`); `packages/domain/src/finance/money.test.ts:73,173`; `packages/contracts/src/finance.test.ts` (centavos, listas). Sonda `probe1.ts`: todos `400`. Ajuste `0` → `400`, `±1` → `201`.                  |
| Soma que estoura `MAX_SAFE_INTEGER` recusada                                              | Parcial           | Módulo: `money.test.ts:168` (`addCents`, `sumCents`) e `finance-transactions.ts:445-451` (`409` nos totais do filtro). Na leitura de saldo vira `400` e prende a tela — **SEG-5-09**; o cliente já recusa bem antes — **SEG-5-03**.                                                                                     |
| Referência de outro usuário em toda rota (conta, destino, categoria, tag, arquivo, meta)  | Parcial           | `finance.test.ts:829` (conta, destino, categoria, tag, `moveTo`, ordem), `finance-planning.test.ts:370,496` (recorrência, orçamento), `files.test.ts:688` (anexo), `goals.test.ts:1197` (conta da meta), sondas `probe3.ts` (meta `404`). **Falta** a nota na edição do lançamento — **SEG-5-02**.                      |
| OFX com DTD/entidade externa e CSV gigante recusados sem travar                           | Parcial           | Módulo: `ofx.test.ts:173,193,206` (DTD, `<!ENTITY>` em cadeia, comentário), `csv.test.ts:330,339,348,356` (10 000/10 001, teto na leitura), `decode.test.ts` (byte nulo, 5 MB). Sondas `probe2b.ts`: `&xxe;` literal, 10 MB numa linha em 40 ms, 10 001 `STMTTRN` → `too_many_rows`. **Pelo HTTP não roda** — SEG-5-01. |
| Exportação com `=HYPERLINK(...)` sai neutralizada                                         | Coberto           | `export-csv.test.ts:57,62`; `finance.test.ts:557` (cabeçalho, BOM, `'=HYPERLINK`, valor não neutralizado). Sonda `probe3.ts` com descrição, nota, conta e categoria hostis: todas as células de texto saem com `'`.                                                                                                     |
| Transferência para a mesma conta recusada                                                 | Coberto           | `finance.test.ts:732`; `contracts/src/finance.test.ts` (regra cruzada); sonda `probe3.ts` → `400`.                                                                                                                                                                                                                      |
| Nenhum valor ou descrição em log                                                          | Coberto           | `finance.test.ts:947`; sonda `probe3.ts` (nome de conta, descrição, nota, valor e categoria ausentes de `logs`); `reminder-horizon` e `finance-recurrences` logam só o id; `routes/finance-import.test.ts:559` existe mas não roda (SEG-5-01).                                                                          |
| Importação: 5 MB e 10 000 linhas antes de ler tudo                                        | Parcial           | Módulo: `decode.test.ts` e sonda `probe2b.ts` (5 MB + 1 → `too_large`; 10 001 → `too_many_rows`; 10 000 em 35 ms). HTTP: `413` de 1 MiB / `415` — **SEG-5-01**.                                                                                                                                                         |
| Importação: prévia em memória (teto por sessão, expiração, token, reuso, outra sessão)    | Parcial (código)  | Código em `finance-import.ts:656-712` (3 por sessão, 20 no total, 15 min, `randomBytes(32)`, `previews.delete` após commit, 404 para outra sessão). Testes do serviço existem (`finance-import.test.ts:559-636`) mas 10 falham pelo auxiliar de categoria; sonda não executável sem o serviço ligado.                   |
| Importação: duplicado certo forçado no commit                                             | Parcial (código)  | `finance-import.ts:893-917` (nunca entra, mesmo marcado; `FITID` do banco e do próprio arquivo) + único `(account_id, external_id)` na 0011; `dedupe.test.ts` e `ofx.test.ts`; teste de serviço em `finance-import.test.ts:403,437`.                                                                                    |
| Concorrência: materialização duas vezes, `following` simultâneo, revisão otimista, alerta | Coberto / 1 baixa | `finance-recurrences.test.ts:218,245` (duas rodadas e a corrida do índice único), `finance-accounts.test.ts`/`finance-transactions.test.ts` (409), `finance-planning.test.ts:558` (alerta único por 80/100). Pagamento de fatura duplicado → **SEG-5-05**.                                                              |
| Migração 0011: reconstrução de `goals` sem perda, FKs, tabelas novas                      | Coberto           | `packages/db/src/migrate.test.ts` (caso "aplica 0011 (Finanças) sobre banco 0010 com metas e dados de todas as áreas sem perder linha"; 27 testes de `migrate`+`export` verdes).                                                                                                                                        |
| Backup/importação hostil (FK alheia, `kind` inválido, valor acima do teto)                | Parcial           | `vault.ts:224-280,748-880` recusa os três (sonda `probe4.ts`); `csv_mapping` e `rrule` entram — **SEG-5-04**.                                                                                                                                                                                                           |
| Front: sem `innerHTML`/`eval`, texto como texto, sem dependência nova, CSP igual à fase 4 | Coberto           | Varredura de `apps/web/src`, `packages/ui/src` e `packages/editor/src` (só o `paste.ts` histórico do DOMPurify); `git diff 84d97a6..HEAD -- "*package.json" "*package-lock.json"` vazio; `no-fixed-colors.test.ts`; CSP abaixo. Bidi do SVG é **SEG-5-07**.                                                             |
| Desfazer/atividade sem valor além do necessário                                           | Herdado (aceito)  | O retrato do `finance_transaction_edit` leva a linha inteira (descrição, nota, valor), como o das fases 2–4; `SECURITY.md` já aceita o retrato no banco cifrado e na exportação a pedido. Desfazer de lote/grupo de outro usuário: `404` (sonda `probe3.ts`, `scoped`).                                                 |

## 5. CSP

Texto exato, em `apps/server/src/security.ts:39-44` (afirmado pelo S14,
`apps/server/src/security.test.ts:745-752` e `:420`):

```
default-src 'self'; script-src 'self'; style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='; style-src-attr 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```

**Continua idêntica à da fase 4.** `git diff 84d97a6..HEAD -- apps/server/src/security.ts`
vem vazio (nenhuma diretiva, host ou exceção nova), e `Permissions-Policy` também não mudou. A
fase 5 não injeta `<style>`: os painéis reutilizam os gráficos da fase 4 (SVG do React com
classes de token) e os arquivos de `apps/web/src/pages/finance` não têm `style=`, `<style>` nem
cor fixa (busca por `style={`, `#RRGGBB`, `rgb(` e `hsl(` vem vazia; `no-fixed-colors.test.ts`
varre `apps/web` e `packages/ui` inteiros). A exportação CSV baixa por navegação
(`<a download>`) para a própria origem, com `Content-Disposition: attachment` e a CSP de
conteúdo do usuário (`sandbox; default-src 'none'; frame-ancestors 'none'`), então
`connect-src 'self'` continua fechado e nenhuma diretiva nova é necessária. Nenhuma dependência
entrou (`package.json` e `package-lock.json` sem mudança em toda a fase). O `dist` não foi
inspecionado (a tarefa não pediu build), mas nenhum arquivo novo referencia `http(s)://` em
código.

## 6. O que foi atacado e resistiu

### 6.1 Entrada (6.1)

- **Centavos**: `45.9`, `0`, `-1`, `99 999 999 999 + 1`, `1e400`/`1e999` (`Infinity`), `"100"`,
  `true` e `null` → `400` pela rota; o ajuste recusa `0` e aceita `±1`; o teto exato
  `99 999 999 999` → `201`. `centsSchema`/`positiveCentsSchema`/`nonNegativeCentsSchema` usam
  `z.int()` com mínimo e máximo, e o serviço repete a conferência (`assertAmount`,
  `finance-transactions.ts:687-700`).
- **`parseBrl` hostil**: `45.90`, `1,2,3`, `1.23`, `12.34`, `1..000`, `1.000.00`, `1e5`, `1E5`,
  `NaN`, `Infinity`, dígitos árabes e fullwidth, zero-width space, espaço não separável, espaço
  interno, vazio, `,`, `,50`, `50,`, `0,001`, `1.000.000.000` → todos recusados com mensagem
  fechada; `45,90`, `1.500`, `1.500,5`, `R$ 3,00`, `-2,10`, `R$ -2,10`, `− 5,00`,
  `999.999.999,99` → valores certos (sonda `probe2b.ts`). Nota: sinais repetidos passam —
  **SEG-5-08**.
- **Dia e mês**: `daySchema`/`monthSchema` têm regex **e** calendário; `2026-02-30`, `2026-13-01`,
  `2026-2-3`, `0000-01-01`, `2026-13` e `2026-00` → `400` (contrato e serviço; `parseDay` no
  serviço). `monthIndex` recusa ano fora de 1000–9999 mesmo quando o regex aceita `0001-01`
  (`ValidationError` → `400`).
- **Regras cruzadas**: transferência sem destino, com categoria ou para a mesma conta → `400`;
  receita/despesa sem categoria ou com categoria de outro tipo → `400`; ajuste com categoria ou
  zero → `400`; parcela fora de `expense`/cartão → `400`; `statement_month` em conta que não é
  cartão → `400`; cartão sem fechamento/vencimento → `400`; conta não-cartão com fechamento,
  vencimento ou limite → `400`; `csvMapping` com colunas repetidas ou os dois caminhos de valor
  → `400`; `rrule` fora de `WEEKLY`/`MONTHLY`/`YEARLY` → `400`; assinatura que não é despesa →
  `400`; pausa longa além de 500 exceções → `409`.
- **Campos calculados**: `balanceCents`, `debtCents`, `availableCents`, `revision` de saída,
  `progress`, `percent`, `state`, `totalCents`/`paidCents` (fatura), `duplicate`, `nextOccurrences`
  e `tagIds` calculado não entram: os schemas de entrada são `strictObject` e a revisão só existe
  em `baseRevision`.
- **Texto**: descrição 1–200 sem caractere de controle (`singleLineText`), nota até 1 000 com
  quebra de linha permitida (`multilineText`), ícone só emoji único ou nome do design system,
  cor `#RRGGBB`, `csvColumn` ≤ 200, `headerRows` ≤ 20, `remindDaysBefore` 0–30. Nada disso é
  interpretado como HTML em lugar nenhum do front.

### 6.2 Isolamento e referências (6.2)

- Conta, conta de destino, categoria, `moveTo`, tag, nota, arquivo, recorrência, lote e conta de
  meta de outro usuário respondem `404` (nunca `403`) nas rotas cobertas por
  `finance.test.ts:829`, `finance-planning.test.ts:370,496`, `files.test.ts:688` e
  `goals.test.ts:1197`, além das sondas `probe3.ts` (meta com conta alheia → `404`; desfazer de
  atividade alheia → `404`). A **ressalva** é o `pageId` na edição do lançamento — **SEG-5-02**.
- Listas, totais, extrato, faturas, painéis, visão geral, assinaturas, agenda, lembretes e busca
  partem sempre de `scoped(userId)`/`eq(userId)`; a exportação CSV monta os nomes de conta e
  categoria com consultas filtradas pelo dono e a lista tem os mesmos filtros da tela. Nenhuma
  sonda achou item ou número de outra conta.
- O painel da nota (`attachedOf`, `pages.ts:819-880`) filtra `user_id` além de `page_id`, então
  o vínculo forjado do SEG-5-02 não vaza o lançamento para o dono da nota.
- Anexo de lançamento: `createFilesService` confere `financeTransactions` com `scoped` antes de
  gravar (`services/files.ts:146-183`), aplica o teto de 5 e grava `entity_type =
'finance_transaction'`; `pageId` e `transactionId` juntos → `400` (`fileUploadFieldsSchema`).
- **Arquivo órfão**: apagar o lançamento recolhe o anexo (`finance-transactions.ts:1418-1430`) e
  o desfazer devolve o blob (`restoreEditState`), como o I7 pede.

### 6.3 Arquivos importados (6.3)

- **Bytes**: teto de 5 MB conferido antes de decodificar; byte nulo e UTF-16 → `binary`;
  UTF-8 inválido cai para Windows-1252 pela tabela própria (nenhum byte adivinhado).
- **CSV**: RFC 4180 com aspas, aspas duplicadas e quebra dentro de aspas; 256 colunas no máximo
  (`too_many_columns`); 10 000 registros de dados (10 001 → `too_many_rows` na leitura, sem
  varrer o resto); campo de 5 MB vira descrição de 200 e leva 352 ms; aspas sem fechar não
  trava; separador misto vira linha `invalid_amount` com código fechado.
- **OFX**: DTD, `<!ENTITY>` em cadeia, instrução de processamento e comentário são trocados por
  espaços antes da leitura; só as cinco entidades do XML, uma vez (`&amp;lt;` fica `&lt;`);
  `FITID` e descrição cortados nos tetos; 10 MB numa linha em 40 ms; 10 001 `STMTTRN` →
  `too_many_rows`. Nenhuma expansão de entidade e nenhum leitor XML genérico.
- **Nome do arquivo**: `safeImportFileName` pega só o último segmento, remove `\p{Cc}` e colapsa
  espaços; `..\..\Windows\evil.csv` vira `evil.csv`; o nome nunca é usado como caminho. Marcas
  de direção (`\u202E`) continuam no nome — exibição, mesmo resíduo de bidi do **SEG-5-07**.
- **Prévia**: ligada a `userId` **e** `sessionId`, token de 256 bits, 15 min, 3 por sessão, 20 no
  processo, apagada no commit; desconhecida/expirada → `409`, de outra sessão/dono → `404`.
  Nenhum conteúdo do extrato em log (só o id da recorrência quando uma regra antiga é pulada).

### 6.4 Tetos e custo (6.4)

- **Tetos**: 50 contas, 200 categorias, 300 recorrências, 200 000 lançamentos, 48 parcelas,
  5 anexos, 10 000 linhas, 24 faturas, 60 meses de patrimônio, 365 dias de fluxo, 12 meses de
  receita × despesa, 10 maiores gastos — todos com `409`/`400` fechados e conferidos dentro da
  transação (`assertBelowLimit`/`assertBelowTransactionLimit`; rota em
  `finance.test.ts:311`, contrato em `contracts/src/finance.ts`).
- **Consultas**: saldos e painéis são `SUM ... GROUP BY` nos índices da 0011 (conta/dia/tipo,
  categoria/dia, fatura); a lista pagina por cursor estável; a importação compara duplicados só
  no intervalo de dias do arquivo; a sugestão de categoria varre no máximo 5 000 linhas.
- **Painéis**: `pendingOccurrences` expande cada recorrência com o teto de 400 ocorrências/1 000
  iterações da fase 2; a janela de 365 dias com 300 recorrências diárias chega a ~109 mil itens,
  e o fluxo de caixa processa isso em memória. É o mesmo desenho de custo da fase 2 (SEG-2-01
  agregado continua herdado).
- **Importação**: a prévia lê no máximo 10 000 linhas e 5 MB; o commit grava tudo numa transação.
  O `file_name` é o único texto do arquivo que fica no banco.

### 6.5 Concorrência, desfazer e atividade

- **Materialização**: o único parcial `(recurrence_id, occurrence_day)` e o `catch` de
  `isUniqueViolation` tornam duas rodadas (ou duas chamadas) idempotentes — coberto por
  `finance-recurrences.test.ts:218,245`, com a simulação de corrida via `beforeCreate`. Um
  `planned` materializado com `auto_clear` é efetivado na rodada seguinte.
- **Pagamento de fatura**: duas chamadas simultâneas pagam duas vezes — **SEG-5-05**.
- **Parcelas `following`**: o segundo `PATCH` concorrente encontra a revisão do âncora já subida e
  responde `409`; os alvos são atualizados na mesma transação (`finance-transactions.ts:1285-1400`).
- **Revisão otimista**: conta, lançamento e recorrência com `baseRevision` velha → `409` com
  `details.currentRevision` e `updatedAt` (rota e domínio); sonda `probe3.ts` (`200` e `409`).
- **Alerta de orçamento**: único `(user, categoria, mês, limiar)` na 0011 + `alertExists` antes do
  `insert`, dentro da transação da despesa; `finance-planning.test.ts:558` cobre 80 % e 100 %.
- **Desfazer**: lote, grupo de parcelas, conta, categoria (com `moveTo`), orçamento e recorrência
  têm retrato próprio; desfazer atividade/lote de outro usuário → `404` (`scoped`). A entrada de
  atividade leva o retrato necessário ao desfazer (linha inteira do lançamento, como nas fases
  2–4), nunca para o log.

### 6.6 CSRF, Origin, sessão e 429

- **Todas as rotas que alteram** da fase 5 (contas, categorias, lançamentos, cartão,
  recorrências, orçamento, importação): sem `X-Cupula-Request`, com `Origin` hostil
  (`http://evil.example`) ou sem cookie → `403`/`403`/`401`. A sonda `probe1.ts` confirma o
  comportamento em `POST /finance/recurrences`, `PUT /finance/budgets/default/{id}`,
  `POST /finance/cards/{id}/statements/{month}/pay` e `POST /finance/imports/commit`; o teste
  `security.test.ts:1087-1106` cobre as 18 escritas listadas (as demais, como `PATCH`/`DELETE` de
  conta, categoria e lançamento, passam pelo mesmo `csrfGuard`/`originCheck` globais). O
  `csrfGuard` e o `originCheck` vêm antes do `contentTypeGuard`, então valem também para o
  multipart.
- **Tipo de conteúdo**: `contentTypeGuard` recusa `text/plain`/formulário com `415` em todo
  método com corpo; o upload só aceita `multipart/form-data` em `/api/v1/files` — é justamente
  a exceção que falta para a prévia (**SEG-5-01**). `DELETE` com corpo também passa pelo guard.
- **429**: as rotas de Finanças não têm trava de taxa (o contrato não pede); a única `429` da
  fase continua sendo a do login (limite global de tentativas).
- **Sessão bloqueada**: `423` pelo `sessionGuard` global; nenhuma rota nova abre exceção. O
  Host allowlist e o `308` de `127.0.0.1`/`localhost` não mudaram.

### 6.7 Front, CSP e XSS

- **Nenhum `innerHTML`, `dangerouslySetInnerHTML`, `eval` ou `new Function`** no código de
  produção de `apps/web`, `packages/ui` e `packages/editor` (só o `holder.innerHTML` do
  `paste.ts` da fase 1, sobre conteúdo já passado pelo DOMPurify). Nenhum `<style>` nos
  arquivos de Finanças e nenhum script inline.
- **Texto do usuário**: descrição, nota, nome de conta, categoria, tag e arquivo vão como nó de
  texto do React (e `<bdi>` nas listas e tabelas); a tabela equivalente de cada gráfico repete o
  valor como texto. O rótulo **dentro** do SVG não isola bidi — **SEG-5-07**.
- **Cor só por token**: nenhum `#RRGGBB`, `rgb()`/`hsl()` ou `style=` em `pages/finance`;
  `data-area="finance"` e as classes vêm dos tokens.
- **Download sem CSP nova**: o CSV é gerado no servidor e baixa por `<a download>` na própria
  origem, com `Content-Disposition`, `nosniff` e `Cache-Control: private, no-store`; não há
  `blob:` no cliente e `connect-src 'self'` continua fechado.
- **Dependências**: `package.json` e `package-lock.json` sem mudança em toda a fase (diff
  vazio); nenhuma biblioteca de CSV, OFX ou gráfico foi adicionada.

### 6.8 Exportação, backup e migração

- **Exportação CSV**: UTF-8 com BOM, `;`, decimal vírgula, CRLF, cabeçalho fixo, nome
  `lancamentos-AAAA-MM-DD.csv`; toda célula de texto do usuário (descrição, categoria, conta,
  nota) neutralizada contra fórmula quando começa com `=`, `+`, `-`, `@`, tab ou CR; a coluna
  Valor é gerada pelo código e fica numérica. Sonda `probe3.ts` e `finance.test.ts:557`.
- **Backup/exportação**: `exportAll` é genérica e leva as oito tabelas novas (sonda
  `probe4.ts`); `setupFromExport` confere dono e limites das oito (`IMPORT_VALIDATED_TABLES`),
  inclusive `goal_finance_accounts`. Uma linha hostil derruba a importação inteira com
  mensagem fechada, sem citar dado. Resíduos em **SEG-5-04**.
- **Migração 0011**: `CREATE TABLE`/`CREATE INDEX` das oito, reconstrução de `goals` com cópia de
  todas as colunas e `finance_metric` nula, `goal_checkins`/`goal_milestones` preservados via
  tabelas temporárias, índices recriados. `migrate.test.ts` aplica 0011 sobre um banco 0010 com
  metas `manual`/`habit`, check-ins, marcos e dados de todas as áreas e confere contagem, ids,
  `revision` e FKs — 27 testes de `migrate`+`export` verdes.

## 7. Herdados e riscos aceitos

- **SEG-2-01** (custo agregado do feed) continua; o provedor `finance` entra no mesmo orçamento
  de candidatos e consome a fatia de trabalho da fonte.
- **Retrato da atividade**: o `activity_log` de Finanças leva a linha inteira do lançamento (ou
  do lote), porque é o que o desfazer genérico precisa; fica no banco cifrado e sai na exportação
  em claro a pedido — o mesmo risco aceito das fases 1–4 (`SECURITY.md:457-458`).
- **Bidi**: o dado aceita marcas de direção e o isolamento é de exibição; as telas de Finanças
  isolam listas e tabelas, e o rótulo do SVG fica como resíduo (**SEG-5-07**).
- **Regra de recorrência corrompida**: uma linha com `rrule` fora da gramática (restaurada de
  backup, SEG-5-04) deixa de materializar e de avisar, com `warn` só com o id, e a série some do
  calendário e do sino até ser corrigida — a mesma disponibilidade do SEG-2-02, sem vazamento.
- **Multiusuário**: o app é de um usuário; o isolamento é exercitado com usuário sintético no
  mesmo banco, não por uma API multiusuário. O efeito do SEG-5-02 na purga só aparece nesse
  cenário sintético; com um usuário só, o efeito visível é o `500` e o vínculo com nota na
  lixeira.
- **Importação é manual**: exige a senha mestra e uma pasta vazia; o risco de uma exportação
  hostil é de integridade/disponibilidade (SEG-5-04), não de execução de código.
- **`SECURITY.md` não foi atualizado** com a linha da fase 5 na tabela de relatórios nem com os
  riscos novos. É pendência de documentação de quem fecha a fase, não achado de código; esta
  auditoria só podia criar `docs/seguranca/fase-5.md`.

## 8. Fora do escopo de segurança (pendências de implementação)

Não entram na contagem nem na régua; ficam registrados porque impedem o critério de pronto.

1. **`npm run typecheck` vermelho** por causa da B5b: `financeImport` ausente em `Services`
   (três erros em `routes/finance-import.ts`), `Uint8Array<ArrayBufferLike>` como `BlobPart` em
   `routes/finance-import.test.ts:131` e mais três erros em `scripts/bench-finance.ts` (arquivo
   **não rastreado, de outra tarefa em andamento**, com `financeImport` e parâmetro implícito
   `any`) — **7 erros** no total. Como o primeiro `tsc` para, o `typecheck` do front e do e2e nem
   roda.
2. **Testes da importação vermelhos**: 12 de 12 em `apps/server/src/routes/finance-import.test.ts`
   (415 na prévia) e 10 de 23 em `packages/domain/src/services/finance-import.test.ts` (o
   auxiliar manda categoria de despesa para linha de receita). Os dois arquivos são novos e não
   commitados; não substituem nem enfraquecem teste existente, mas precisam ficar verdes antes do
   fechamento.
3. **O agendador de benchmarks** (`scripts/bench-finance.ts`), não rastreado, não é desta
   auditoria: foi lido só para entender o erro de `typecheck` e não foi alterado.

## 9. Sondas exploratórias

Ficaram em `%TEMP%\opencode\seg5\` (fora do repositório), com cofre em `os.tmpdir()` e limpeza
no fim. Rodaram com `node <sonda>.ts` (Node 26 executa `.ts` direto), importando o repositório
por `file://`; nenhuma usou a pasta `data/` nem abriu socket fora do loopback.

| Sonda                    | O que cobre                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `probe1.ts`              | Prévia multipart (415), corpo de 3 MB (413), entrada de dinheiro, CSRF/Origin/sessão em rotas novas                                               |
| `probe2.ts`              | Tentativa de usar o serviço de importação pelo cofre — parou em `services.financeImport` inexistente (SEG-5-01)                                   |
| `probe2b.ts`             | Módulos puros: decode, CSV (10 000/10 001, 5 MB, aspas, colunas), OFX (DTD/entidade, 10 MB, 10 001), dedupe, CSV de exportação, `parseBrl` hostil |
| `probe3.ts`              | Exportação CSV com dados hostis, cabeçalhos, atividade, desfazer alheio, meta com conta alheia, dois pagamentos, 409, log                         |
| `probe4.ts`              | Agregados no teto; exportação real adulterada (csv_mapping, kind, valor, FK, rrule, meta)                                                         |
| `probe5.ts`              | Schemas do cliente para saldo/visão geral/orçamento acima de `MONEY_MAX_CENTS`                                                                    |
| `probe6.ts`/`probe6b.ts` | `csv_mapping` hostil importado e recusado pelo schema da conta                                                                                    |
| `probe7.ts`              | `PATCH` com `pageId` inexistente (500), na lixeira (200), e o contraste de conta/recorrência                                                      |
| `probe8.ts`/`probe8b.ts` | Vínculo com nota de outro dono e a purga da nota do dono falhando em FK                                                                           |
| `probe9.ts`              | Excluir categoria/conta usada por recorrência e a materialização silenciosa                                                                       |

## 10. Verificações

Execução em 18/11/2026, na árvore de trabalho com a B5b não commitada e
`scripts/bench-finance.ts` de outra pista:

- `npm run typecheck`: **falhou** (5 erros, todos da B5b; ver seção 8). O `tsc` do web e do e2e
  não chegou a rodar.
- `npx vitest run apps/server/src/routes/finance.test.ts apps/server/src/routes/finance-planning.test.ts apps/server/src/security.test.ts`:
  **3 arquivos, 126 testes, todos verdes** (11,9 s).
- `npx vitest run packages/domain/src/finance packages/domain/src/services/finance-{transactions,accounts,categories,recurrences,budgets,reports}.test.ts packages/domain/src/finance-jobs.test.ts packages/domain/src/agenda/registry.test.ts`:
  **21 arquivos, 486 testes, verdes** (8,2 s). Na primeira rodada, com muitos workers, um teste
  de abertura de cofre falhou de forma transitória; a rodada seguinte e uma repetição do arquivo
  passaram — não reproduzi.
- `npx vitest run packages/db/src/migrate.test.ts packages/db/src/export.test.ts`: **2 arquivos,
  27 testes, verdes** (1,5 s), incluindo o caso da 0011 com metas da fase 4.
- `npx vitest run apps/server/src/routes/finance-import.test.ts`: **12 de 12 falham** (415, SEG-5-01).
- `npx vitest run packages/domain/src/services/finance-import.test.ts`: **10 de 23 falham**
  (categoria de tipo errado, seção 8).
- `npx prettier --write docs/seguranca/fase-5.md`: aplicado depois deste texto.
- `npx eslint docs/seguranca/fase-5.md`: não há regra para Markdown no `eslint.config.js`;
  responde "File ignored because no matching configuration was supplied", como nas fases 2–4.
- A suíte inteira não foi rodada (a tarefa dispensou). Nenhum arquivo do repositório foi alterado
  por esta auditoria além deste relatório; nenhum `git add`/`commit`/`checkout` foi executado. As
  sondas fecharam os cofres e apagaram as pastas de importação temporárias.

## 11. Arquivos lidos

Integralmente: `SECURITY.md`; `docs/contratos/fase-5.md` (seções 1 a 6 e 11);
`docs/seguranca/fase-4.md`; `PROGRESSO.md` (decisão 15);
`packages/contracts/src/{finance,finance-import,money,common}.ts` e os acréscimos em
`{goals,agenda,reminders,activity,files,pages}.ts`; `packages/db/drizzle/0011_finance.sql`;
`packages/db/src/schema/finance.ts`; `packages/domain/src/finance/{money,card,months,balances,categories,budgets,recurrences,reports,export-csv,index}.ts`;
`packages/domain/src/finance/import/{decode,csv,ofx,dedupe}.ts`;
`packages/domain/src/services/finance-{accounts,categories,transactions,recurrences,budgets,reports,import}.ts`;
`packages/domain/src/{finance-jobs,entities}.ts`; `packages/domain/src/agenda/providers/finance.ts`;
`packages/domain/src/goals/sources.ts` (fonte `finance`) e o diff de `services/goals.ts`;
diffs de `services/{files,file-refs,pages,reminders,reminder-horizon,vault}.ts`;
`apps/server/src/{app,security,test-helpers}.ts` e `routes/{finance,finance-transactions,finance-planning,finance-import}.ts`;
`apps/web/src/api/{finance,finance-import}.ts`; `apps/web/src/pages/finance/export-csv-panel.tsx`,
`money-input.ts` e `import-model.tsx`; `packages/ui/src/components/charts/bar-chart.tsx`.

Consultados por trechos, assinaturas ou busca: `packages/contracts/src/{habits,goals}.ts`;
`packages/db/src/{export,schema/index}.ts`;
`packages/domain/src/{vault,core,registry,transaction-guard}.ts`;
`packages/domain/src/services/{tags,settings,search,exporter,backups,life-areas,pages-tree}.ts`;
`packages/domain/src/finance/{card,budgets}.test.ts` e os testes de `finance/**`;
`apps/server/src/{errors,session,env}.ts`; `apps/web/src/pages/finance/**` (nomes e asserções);
`packages/ui/src/components/charts/**`; `apps/web/src/no-fixed-colors.test.ts`;
`vitest.config.ts`; `package.json`.

## 12. Status depois das correções

Data: 18/11/2026. Base conferida: `f47473f`, com os commits `f385501`, `ad187f9`, `0b22466`, `f2815a4`, `2d22f2a`, `9eb3880`, `0dd1339`, `aa9f705`, `ae7d40d` e os de teste/CI `611431a`, `7db19ef`. O estado foi conferido **no código e nos testes**, não só na mensagem do commit.

| Id       | Estado    | Correção / motivo                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-5-01 | Corrigido | `0b22466`: `isFinanceImportPreviewRequest` exige `POST` no caminho **exato**; `contentTypeGuard` aceita multipart só nele; `bodyLimits` ganhou o terceiro teto de `FINANCE_IMPORT_MAX_BYTES + 1 MiB`, sem herdar os 50 MiB do upload; `financeImport` está em `Services` e em `createServices`. `routes/finance-import.test.ts` passa a suíte inteira (14 casos hoje) e `security.test.ts` cobre 6 MB → 413, 4 MB → 200, JSON na prévia → 415 e multipart fora dela → 415. |
| SEG-5-02 | Corrigido | `f2815a4`: `FinanceTransactionsService.update` chama `assertPage` antes dos alvos; nota inexistente, na lixeira ou de outro dono responde `404` (nunca `500`), e a FK deixou de ser o único guarda. `routes/finance.test.ts` cobre os três casos no `PATCH`; o vínculo alheio que travava a purga da nota não é mais gravável.                                                                                                                                             |
| SEG-5-03 | Corrigido | `ad187f9`: os campos de **soma** (saldo, patrimônio, gasto, totais de painel, fatura, visão geral e custo de assinatura) passaram a `aggregateCentsSchema`/`nonNegativeAggregateCentsSchema`, limitados a `Number.MAX_SAFE_INTEGER`, e o teto por valor ficou só onde é valor isolado. `contracts/src/finance.test.ts` valida acima de `MONEY_MAX_CENTS` e o cliente aceita o corpo.                                                                                       |
| SEG-5-04 | Corrigido | `ad187f9`: `importCsvMapping` valida `financeCsvMappingSchema` e `validateFinanceRecurrencesRow` passa o `rrule` pela gramática da fase 2; linha fora do schema derruba a importação com a mensagem fechada que já existia. `backup.test.ts` cobre os dois campos hostis.                                                                                                                                                                                                  |
| SEG-5-05 | Corrigido | `f2815a4`: `payStatement` calcula `totalCents − paidCents` **dentro da transação** e recusa o que passa do que falta, com mensagem própria; dois cliques (ou `Promise.all`) não debitam duas vezes. `finance-transactions.test.ts` cobre o pagamento duplicado e o parcial.                                                                                                                                                                                                |
| SEG-5-06 | Corrigido | `f385501`: `remove` da categoria move também `finance_recurrences.category_id` para o `moveTo` (e exige `moveTo` quando há recorrência); `remove` da conta conta as recorrências e responde `409` com "arquive a conta". `finance-categories.test.ts` e `finance-accounts.test.ts` cobrem a materialização depois da exclusão.                                                                                                                                             |
| SEG-5-07 | Corrigido | `2d22f2a`: o `<text>` do `BarChart` usa `[unicode-bidi:isolate]` no rótulo horizontal e no curto, como o calendário; `charts.test.tsx` cobre o nome com RLO. As listas e tabelas continuam com `<bdi>`.                                                                                                                                                                                                                                                                    |
| SEG-5-08 | Corrigido | `ad187f9`: `parseBrl` recusa segundo sinal/prefixo (`++5`, `+-5`, `--5`, `R$R$5`) e o milhar com zero à esquerda (`000.000.001`); `contracts/src/money.test.ts` e `finance/money.test.ts` cobrem os seis casos, e os valores válidos continuam iguais.                                                                                                                                                                                                                     |
| SEG-5-09 | Corrigido | `ad187f9` e `9eb3880`: `addCents` passou a lançar `ConflictError` (`409`, não `400`), e a escrita confere o saldo das contas tocadas (`assertSumsSafe`) em criação, edição, efetivação, importação e materialização — a leitura não fica mais presa. `finance-transactions.test.ts` cobre o teto da soma sem semear 90 mil linhas (`611431a`) e `finance-import.test.ts` o lote que estouraria.                                                                            |

**Veredito depois das correções:** os **nove** achados estão fechados no código, com teste que reproduzia o defeito ou foi ajustado junto; nenhum foi aceito como risco. O bloqueio de implementação da SEG-5-01 deixou de existir, o `npm run typecheck` volta a passar (o `f47473f` e os commits anteriores fecham a B5b) e a exceção de multipart ficou restrita à prévia. A auditoria não reexecutou as sondas; os números de tempo e consulta citados no relatório de medições são os de `docs/medicoes/fase-5.md`, seção 7.
