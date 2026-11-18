# Contrato da fase 5 — Finanças

Status: aprovado em 18/11/2026 (decisão 15 do `PROGRESSO.md`: as 9 recomendações da seção 11 aceitas).

Fonte: seção 4.5 do pedido original ("Finanças, manual, sem conexão com banco"), decisões 10 (áreas integradas), 12 (só evento vai ao Google) e 14 do `PROGRESSO.md`, contrato e ADR 0012 da fase 4 (registro de fontes de meta, gráficos em SVG), ADR 0009 (feed por provedores), QA-0-04 (moeda e fuso) e o protótipo Ateliê (`data-area="finance"`, tons sálvia).

## 1. Escopo e critério de pronto

Entra (tudo da seção 4.5 do pedido):

- **Contas e carteiras**: corrente, poupança, dinheiro, investimento e cartão de crédito, com saldo inicial e saldo calculado; **patrimônio líquido** ao longo do tempo.
- **Lançamentos**: receita, despesa e transferência, com data, valor, conta, categoria/subcategoria, descrição, tags, forma de pagamento e **anexo** (foto de comprovante ou nota).
- **Cartão de crédito**: faturas com fechamento e vencimento; compra parcelada (3/10) gera as parcelas futuras; cada lançamento cai na fatura certa; pagar a fatura.
- **Recorrências** (aluguel, assinaturas, salário): geram lançamentos, avisam antes do vencimento e aparecem no calendário; **painel de Assinaturas** com a próxima cobrança e o custo anual.
- **Orçamento mensal** por categoria, com barra de progresso e alertas.
- **Metas financeiras** (reserva, viagem) com gráfico, pela fonte `finance` do registro de metas da fase 4.
- **Painéis**: gastos por categoria, receita × despesa, evolução mensal, projeção do mês, maiores gastos, fluxo de caixa futuro.
- **Importar extrato CSV/OFX** (mapeamento de colunas, detecção de duplicados) e **exportar CSV**.
- Valores em **centavos inteiros**; testes unitários em todos os cálculos.

Não entra: conexão com banco ou Open Finance (o pedido diz "manual"; nenhum dado sai da máquina); cotação online de investimentos ou câmbio; mais de uma moeda (pergunta 1); dívidas e empréstimos entre pessoas (fase 7, Pessoas, "ligados às Finanças"); orçamento de viagem por moeda (fase 8); cartão "Finanças do mês" na Início (fase 10, junto com o resto da Início); enviar vencimentos ao Google (decisão 12); notificação do sistema operacional (continua o sino); imposto de renda e relatórios fiscais. Vão para "Ideias futuras" se o dono quiser.

**Critério de pronto**: criar as contas "Nubank" (corrente, saldo inicial R$ 2.000,00), "Carteira" (dinheiro) e o cartão "Visa" (fecha dia 3, vence dia 10); lançar uma despesa de R$ 45,90 em "Alimentação › Mercado" com foto do cupom; transferir R$ 100,00 da corrente para a carteira e ver os dois saldos mudarem; comprar R$ 600,00 em 3× no cartão e ver as três parcelas, cada uma na fatura certa; pagar a fatura pela corrente; criar a recorrência "Aluguel, R$ 1.500,00, todo dia 5", ver o vencimento no calendário e o aviso no sino antes do dia, e confirmar o pagamento; criar "Netflix" como assinatura e vê-la no painel com o custo anual; definir orçamento de R$ 800,00 em Alimentação e ver a barra e o alerta de 80 %; criar a meta "Reserva de emergência R$ 10.000" ligada à poupança e ver o percentual mudar com um depósito; importar um OFX e um CSV de exemplo, com os duplicados detectados; exportar CSV; ver os seis painéis; desfazer um lançamento. Tudo em claro/escuro, 1280 e 360 px, por teclado. App sobe, testes e e2e verdes, nenhum achado crítico ou alto aberto.

## 2. Decisões

### 2.1 Dinheiro é inteiro em centavos, numa moeda só

Todo valor é `integer` em **centavos** (`amount_cents`), nunca `real`. Pergunta 1 confirma: moeda única **BRL**, a de `formatCurrency` (`packages/i18n/src/format.ts`, que já recebe centavos inteiros). Divisão (parcelas, médias, projeções) só em módulo puro, com regra de arredondamento escrita: parcelas dividem o total em partes iguais e o **resto em centavos vai para a primeira**; médias e projeções arredondam meio para cima no último passo. Teto por valor: `1 ≤ |valor| ≤ 99 999 999 999` centavos (R$ 999.999.999,99); somas em `Number.isSafeInteger`, conferidas.

O formulário aceita o valor em reais com vírgula ("45,90", "1.500"), e a conversão para centavos é feita por texto, sem `parseFloat` (nenhum 0,1 + 0,2).

### 2.2 Contas: tipo, saldo inicial e saldo calculado

Tipos, lista fechada: `checking` (corrente), `savings` (poupança), `cash` (dinheiro), `investment` (investimento), `credit_card` (cartão). Cada conta tem `opening_balance_cents` (pode ser negativo, menos no cartão), `opening_day`, cor e ícone, e pode ser **arquivada** (some das listas, histórico fica; com saldo diferente de zero, a tela avisa).

**Saldo** de uma conta num dia = saldo inicial + Σ lançamentos **efetivados** até aquele dia (receita soma, despesa subtrai, transferência subtrai na origem e soma no destino, ajuste soma o próprio sinal). Lançamento **previsto** (2.5) não entra no saldo, só na projeção. O saldo nunca é gravado: é `SUM` indexado na leitura (6.4).

**Investimento** (pergunta 5): sem cotação. "Atualizar saldo" grava um lançamento do tipo `adjustment` com a diferença, que muda o saldo e o patrimônio mas **não** conta como receita nem despesa nos painéis.

**Patrimônio líquido** num dia = Σ saldos de todas as contas não arquivadas (o cartão entra negativo, 2.4). A série é mensal (fim de cada mês), calculada na leitura.

### 2.3 Lançamentos

Tipos, lista fechada: `income`, `expense`, `transfer`, `adjustment`. Uma transferência é **uma linha** com `account_id` (origem) e `transfer_account_id` (destino), nunca duas linhas que podem ficar desencontradas. O valor é sempre positivo em `income`, `expense` e `transfer`; só `adjustment` tem sinal.

Campos: `day` (`AAAA-MM-DD` local, como hábitos), `amount_cents`, `account_id`, `category_id` (obrigatória em receita/despesa, proibida em transferência/ajuste), `description` (1–200), `note` (≤ 1 000), `payment_method` (lista fechada: `pix`, `debit`, `credit`, `cash`, `boleto`, `transfer`, `other`, opcional), `status` (`cleared` efetivado | `planned` previsto), tags pela tabela genérica `taggings` e anexos pela tabela genérica `attachments` (arquivos cifrados da fase 1, mesma validação de tipo). Data futura é permitida (lançamento agendado); ela nasce `planned` e vira `cleared` quando o dono confirma ou, se marcada "efetivar automaticamente", no dia (job 4.7).

**Categorias** em dois níveis (`parent_id`): categoria e subcategoria, cada uma marcada como de receita ou de despesa. A conta vem com um conjunto padrão editável (Moradia, Alimentação › Mercado/Restaurante, Transporte, Saúde, Educação, Lazer, Assinaturas, Compras, Impostos e taxas, Outros; Salário, Renda extra, Rendimentos, Outros). Apagar categoria com lançamentos exige escolher outra para recebê-los (sem lançamento órfão).

### 2.4 Cartão de crédito: fatura, parcelas e pagamento

Conta `credit_card` tem `closing_day` e `due_day` (1–28, pergunta 3) e limite opcional. O saldo do cartão é a **dívida** (negativa).

- **Fatura** é identificada pelo mês do vencimento (`statement_month`, `AAAA-MM`). Compra no dia `d`: se `d` ≤ dia do fechamento daquele mês, cai na fatura que fecha nesse mês; senão, na seguinte. O vencimento é o `due_day` depois do fechamento. A regra vive em `finance/card.ts`, pura, com tabela de casos (virada de ano, fevereiro, fechamento depois do vencimento no mês).
- O `statement_month` é **calculado e gravado na escrita** (consulta de fatura indexada). Mudar o fechamento do cartão vale para compras novas; as já lançadas ficam onde estão (a tela avisa). Mover uma compra de fatura é edição explícita.
- **Parcelada**: compra de R$ 600,00 em 3× gera 3 lançamentos `expense` com o mesmo `installment_group_id`, `installment_index` 1..3 e `installment_count` 3, um por fatura seguida, todos `cleared` no cartão (a dívida existe desde a compra, como no banco). Até 48 parcelas. Editar ou apagar oferece "só esta" ou "esta e as próximas", com desfazer do grupo.
- **Pagar a fatura** é uma transferência da conta pagadora para o cartão, com `statement_month` da fatura paga. Estado da fatura (na leitura): `open` antes do fechamento, `closed` depois, `paid` quando os pagamentos daquela fatura ≥ total, `partial` se houver pagamento menor, `overdue` vencida sem pagar.
- Painel do cartão: fatura atual, próximas faturas (parcelas futuras), limite usado (= dívida total, inclusive parcelas futuras) e disponível.

### 2.5 Recorrências e assinaturas

Tabela própria `finance_recurrences`, com o modelo do lançamento (tipo, valor, conta, categoria, descrição, forma de pagamento) e a regra. A regra reutiliza a gramática RRULE da fase 2 (`packages/contracts/src/rrule.ts`, `packages/domain/src/recurrence.ts`), restrita a `WEEKLY`, `MONTHLY` (com `BYMONTHDAY`; dia 31 cai no último dia do mês) e `YEARLY`, com `INTERVAL`, início e fim opcionais. Nada de motor novo.

Pergunta 2 confirma. Proposta:

- A ocorrência é **virtual** até o dia dela: aparece no fluxo de caixa futuro, no calendário e no painel de Assinaturas, mas não é linha.
- No dia, o job diário (4.7) **materializa** o lançamento como `planned` (previsto, fora do saldo), ligado por `recurrence_id` e `occurrence_day`. Um toque em "Pagar"/"Receber" o torna `cleared` (pode editar o valor antes: conta de luz varia). Com "efetivar automaticamente" (débito automático, salário), nasce `cleared`.
- Materializar é idempotente: único `(recurrence_id, occurrence_day)`. Pular uma ocorrência grava a exceção e não gera lançamento.
- **Aviso** antes do vencimento: N dias antes (padrão 2, 0–30) pelo horizonte de lembretes da fase 2, com `source = 'finance'` em `REMINDER_SOURCES`. Efetivar antes cancela o aviso do dia.
- **Assinatura** é uma recorrência de despesa com `is_subscription = 1`. Painel: próxima cobrança, valor, custo mensal equivalente e **custo anual** (semanal × 52, mensal × 12 ÷ intervalo, anual × 1 ÷ intervalo), total anual das assinaturas ativas.

### 2.6 Orçamento mensal

Pergunta 7 confirma. Orçamento é por **categoria de despesa**: um valor padrão que vale para todo mês a partir de um mês inicial, mais ajuste opcional num mês específico (`finance_budgets`, `month` nulo = padrão). Gasto da categoria no mês = Σ despesas efetivadas **e previstas** do mês na categoria e nas subcategorias (a parcela conta no mês da **fatura**, `statement_month`, não no dia da compra). Progresso = gasto ÷ orçado. **Alertas** no sino ao passar de **80 %** e de **100 %**, no máximo um aviso por categoria, mês e limiar, gerado na escrita do lançamento.

### 2.7 Meta financeira (fonte `finance`)

Pergunta 4 confirma. A fase 4 deixou o registro de fontes aberto (I10). Fonte nova `finance` com `finance_metric`:

- `balance`: saldo somado de **uma ou mais contas** escolhidas (reserva de emergência, viagem). Valor atual = saldo de hoje; série = saldo no fim de cada dia com movimento, desde `start_day`.
- `saved`: quanto entrou líquido nessas contas desde `start_day` (útil quando a conta já tinha dinheiro antes da meta).

Meta financeira só pode ser `numeric`, com unidade "R$" fixa e valores em centavos convertidos na fonte (o resto da meta, percentual, ritmo e projeção, é o da fase 4, sem mudança). Contas da meta ficam em `goal_finance_accounts`. Apagar ou arquivar uma conta ligada mostra o aviso na meta, como "hábito removido".

### 2.8 Painéis (regra única, em módulo puro)

`packages/domain/src/finance/reports.ts`, puro, com tabela de casos:

| Painel                | Regra                                                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gastos por categoria  | despesas efetivadas do mês por categoria (subcategoria agrupada na mãe, com detalhe), maior primeiro                                                        |
| Receita × despesa     | por mês, últimos 12 meses; transferência e ajuste não entram                                                                                                |
| Evolução mensal       | patrimônio líquido no fim de cada mês, até 60 meses                                                                                                         |
| Projeção do mês       | efetivado até hoje + previstos e ocorrências de recorrência até o fim do mês; despesa variável projetada pela média diária dos últimos 3 meses (pergunta 8) |
| Maiores gastos        | 10 maiores despesas do período                                                                                                                              |
| Fluxo de caixa futuro | saldo das contas não-cartão dia a dia nos próximos 90 dias: previstos, recorrências e vencimentos de fatura                                                 |

Tudo calculado na leitura; servidor e telas nunca recalculam. Gráficos com os componentes da fase 4 (`BarChart`, `LineChart`), cada um com tabela equivalente; um componente novo só se nenhum servir (8).

### 2.9 Importar extrato e exportar CSV

Fluxo em três passos, sem dependência nova (pergunta 6):

1. **Envio** do arquivo para uma conta escolhida (≤ 5 MB, ≤ 10 000 linhas). O servidor lê o arquivo, nunca o grava em claro, e devolve uma prévia.
2. **Mapeamento** (só CSV): separador (`,` `;` tab) e decimal (vírgula ou ponto) detectados, data em `DD/MM/AAAA` ou `AAAA-MM-DD`, colunas data, descrição, valor (ou débito e crédito separados). O mapeamento escolhido fica salvo por conta para o próximo extrato. **OFX** 1.x (SGML) e 2.x (XML) leem `STMTTRN` (`DTPOSTED`, `TRNAMT`, `FITID`, `NAME`/`MEMO`), sem DTD, sem entidade externa, sem XML genérico.
3. **Duplicados**: no OFX, `FITID` igual na mesma conta é duplicado certo; no CSV (e no OFX sem `FITID`), mesmo dia, mesmo valor e descrição normalizada igual é "provável duplicado", desmarcado por padrão na prévia. O dono confere, escolhe a categoria (sugerida pela última categoria usada para a mesma descrição) e confirma.

A confirmação grava tudo numa transação, com `import_batch_id`. **Desfazer a importação** apaga o lote inteiro. **Exportar CSV**: lançamentos do filtro atual, UTF-8 com BOM, separador `;` e decimal vírgula (abre no Excel em português), e célula que começa com `=`, `+`, `-`, `@`, tab ou CR recebe `'` na frente (injeção de fórmula).

### 2.10 Integração com outras áreas (resumo e testes)

| Id  | Ligação                                                                                                             | Teste obrigatório                                |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| I1  | Vencimentos (ocorrências de recorrência, previstos e vencimento de fatura) no feed da agenda (fonte `finance`)      | `packages/domain`: provedor; `apps/web`: Agenda  |
| I2  | Aviso antes do vencimento no sino; efetivar antes cancela o do dia                                                  | `packages/domain`: horizonte                     |
| I3  | Meta financeira (`finance`) muda quando um lançamento entra nas contas dela                                         | `packages/domain`: integração com `GoalsService` |
| I4  | Lançamento, conta e recorrência ligados a nota (`page_id`); a nota mostra os itens no painel existente              | `packages/domain` + `apps/web`                   |
| I5  | Busca acha lançamento (descrição e nota), conta e recorrência; paleta de comandos abre e tem "Novo lançamento"      | `packages/domain`: busca                         |
| I6  | Tags genéricas nos lançamentos; filtro por tag na lista                                                             | `packages/domain`                                |
| I7  | Anexo de comprovante pelos arquivos cifrados da fase 1; apagar o lançamento solta a referência (job de órfãos)      | `packages/domain`: `file-refs`                   |
| I8  | Atividade e desfazer em toda escrita (lançamento, grupo de parcelas, lote importado, recorrência, orçamento)        | `packages/domain`                                |
| I9  | Exportação e backup incluem as tabelas novas; importação restaura com conferência de dono e limites (como a fase 4) | `packages/domain`: export                        |
| I10 | Alerta de orçamento no sino                                                                                         | `packages/domain`                                |

## 3. Esquema

### 3.1 Tabelas novas (migração `0011_finance.sql`)

Todas com `baseColumns()` e índices parciais `deleted_at is null`, como nas fases anteriores; valores em `integer` (centavos).

**`finance_accounts`**: `name` 1–80, `kind` (`CHECK` da lista 2.2), `opening_balance_cents` integer, `opening_day`, `color`, `icon` null, `closing_day`/`due_day` integer null (só cartão, 1–28, `CHECK`), `credit_limit_cents` null (só cartão, ≥ 0), `csv_mapping` text null (JSON validado, 2.9), `archived_at`, `page_id` null, `position`, `revision`.

**`finance_categories`**: `name` 1–60, `kind` (`income` | `expense`, `CHECK`), `parent_id` null → `finance_categories` (só um nível de filho, conferido no serviço), `color`, `icon` null, `position`.

**`finance_transactions`**

| Coluna                                       | Tipo                   | Regra                                                         |
| -------------------------------------------- | ---------------------- | ------------------------------------------------------------- |
| `kind`                                       | text                   | `income` \| `expense` \| `transfer` \| `adjustment` (`CHECK`) |
| `day`                                        | text                   | `AAAA-MM-DD`                                                  |
| `amount_cents`                               | integer                | > 0, menos `adjustment` (≠ 0); teto 2.1 (`CHECK`)             |
| `account_id`                                 | text → accounts        | do mesmo usuário                                              |
| `transfer_account_id`                        | text null → accounts   | só `transfer`, ≠ `account_id` (`CHECK`)                       |
| `category_id`                                | text null → categories | obrigatória em `income`/`expense`, mesmo `kind`               |
| `description` / `note`                       | text / text null       | 1–200 / ≤ 1 000                                               |
| `payment_method`                             | text null              | lista 2.3                                                     |
| `status`                                     | text                   | `cleared` \| `planned` (`CHECK`)                              |
| `statement_month`                            | text null              | `AAAA-MM`, só conta cartão (ou pagamento de fatura)           |
| `installment_group_id` / `_index` / `_count` | text null / int / int  | parcelas, 1–48                                                |
| `recurrence_id` / `occurrence_day`           | text null / text null  | único `(recurrence_id, occurrence_day)` parcial               |
| `import_batch_id` / `external_id`            | text null / text null  | `FITID`; único `(account_id, external_id)` parcial            |
| `auto_clear`                                 | integer                | 0/1                                                           |
| `page_id`, `revision`                        |                        |                                                               |

Índices: `(user_id, account_id, day)`, `(user_id, transfer_account_id, day)`, `(user_id, day)`, `(user_id, category_id, day)`, `(user_id, account_id, statement_month)`, `(user_id, installment_group_id)`, todos parciais.

**`finance_recurrences`**: modelo do lançamento (colunas de 2.3 sem `day`), `rrule`, `start_day`, `end_day` null, `exceptions` (dias pulados, JSON validado, ≤ 500), `remind_days_before` 0–30, `auto_clear`, `is_subscription`, `paused_at`, `page_id`, `revision`.

**`finance_budgets`**: `category_id` → categorias de despesa, `month` text null (nulo = padrão), `start_month`, `amount_cents` ≥ 0. Único `(user_id, category_id, month)` parcial (com `month` nulo tratado por índice próprio).

**`finance_import_batches`**: `account_id`, `format` (`csv` | `ofx`), `file_name` (nome seguro, sem caminho), `row_count`, `imported_count`, `duplicate_count`. O arquivo não é guardado.

**`finance_budget_alerts`**: `category_id`, `month`, `threshold` (80 | 100); único, para o aviso não repetir.

**`goal_finance_accounts`**: `goal_id`, `account_id`; único por par.

### 3.2 Colunas novas e reconstrução

- `goals`: `finance_metric` text null (`balance` | `saved`). O `CHECK` `goals_source_ck` da `0010` fecha `('manual', 'habit')`: acrescentar `finance` exige **reconstruir a tabela `goals`** (padrão SQLite: tabela nova, cópia, troca, índices), dentro da migração, com o backup `pre_migration` de sempre.
- `REMINDER_SOURCES` ganha `finance`, `AGENDA_SOURCE_IDS` ganha `finance` e `AGENDA_KINDS` ganha `bill`, só no contrato (sem `CHECK` no banco).

### 3.3 Migração

`CREATE TABLE`/`CREATE INDEX` das tabelas novas, a reconstrução de `goals` e a semeadura das categorias padrão para usuários existentes (idempotente). `migrate.test.ts`: banco com 0000–0010 e dados de todas as áreas, **inclusive metas com check-ins, marcos e fonte `habit`**, recebe 0011 e nada some; os ids, `revision` e chaves estrangeiras de `goal_checkins`/`goal_milestones` continuam válidos.

### 3.4 Registro de entidades

| Tipo                   | Tabela                   | `linkable` | `undoable` | `searchDoc`      |
| ---------------------- | ------------------------ | ---------- | ---------- | ---------------- |
| `finance_account`      | `finance_accounts`       | sim        | sim        | nome             |
| `finance_category`     | `finance_categories`     | não        | sim        | —                |
| `finance_transaction`  | `finance_transactions`   | sim        | sim        | descrição + nota |
| `finance_recurrence`   | `finance_recurrences`    | sim        | sim        | descrição        |
| `finance_budget`       | `finance_budgets`        | não        | sim        | —                |
| `finance_import_batch` | `finance_import_batches` | não        | sim        | —                |

Escritas em mais de uma tabela (parcelas, transferência com fatura, importação, apagar categoria movendo lançamentos, materialização) passam por `Core.transaction` e entram em `transaction-guard.test.ts`.

## 4. Serviços de domínio

### 4.1 Módulos puros (sem banco), em `packages/domain/src/finance/`

- `money.ts`: `parseBrl(text)` → centavos (sem `parseFloat`), `splitInstallments(total, n)`, somas seguras.
- `card.ts`: `statementFor(day, closingDay, dueDay)`, `statementDates(month, …)`, `statementState(total, paid, today, …)`.
- `balances.ts`: saldo por conta e dia a partir de totais agregados, patrimônio, série mensal.
- `recurrences.ts`: ocorrências num intervalo (sobre `expandSeries` da fase 2), custo mensal e anual.
- `budgets.ts`: orçado efetivo do mês (padrão × ajuste), progresso, limiares cruzados.
- `reports.ts`: os seis painéis de 2.8.
- `import/csv.ts`, `import/ofx.ts`, `import/dedupe.ts`: leitura sem dependência, normalização da descrição, chave de duplicado.
- `export-csv.ts`: escape e proteção contra fórmula.

### 4.2 `FinanceAccountsService` e `FinanceCategoriesService`

Contas: `list`, `get` (com saldo), `create`, `update` (`baseRevision`), `archive`, `unarchive`, `remove` (recusa conta com lançamento; sugere arquivar), `reorder`, `adjustBalance(id, day, targetCents)` (2.2). Categorias: `list` (árvore), `create`, `update`, `remove(id, moveTo)`, `reorder`, semeadura padrão.

### 4.3 `FinanceTransactionsService`

`list({ from, to, accountId?, categoryId?, tagId?, status?, q?, cursor, limit })` paginado por cursor, `get`, `create` (com parcelas e fatura), `update(id, baseRevision, patch, scope: 'one'|'following')`, `remove(id, scope)`, `clear(id, { amountCents? })` (previsto → efetivado), `payStatement(cardId, month, fromAccountId, amountCents, day)`, `statement(cardId, month)`, `statements(cardId, fromMonth, toMonth)`. Toda escrita por `core.mutate*`; criar ou editar despesa avalia os alertas de orçamento (2.6).

### 4.4 `FinanceRecurrencesService`

`list`, `get` (com próximas ocorrências), `create`, `update`, `pause`, `resume`, `remove`, `skip(id, day)`, `materializeDue(today)` (job), `subscriptions()` (painel 2.5).

### 4.5 `FinanceBudgetsService`, `FinanceReportsService`, `FinanceImportService`

Orçamento: `month(month)` (categorias com orçado, gasto e progresso), `setDefault(categoryId, amountCents, startMonth)`, `setMonth(categoryId, month, amountCents | null)`. Relatórios: um método por painel, com janela máxima (6.4). Importação: `preview(accountId, file, format, mapping?)`, `commit(previewToken, rows[])`, `undoBatch(id)`; a prévia vive só na memória do servidor por 15 minutos, ligada à sessão.

### 4.6 Ajustes em serviços existentes

- `agenda/providers/finance.ts` + registro + `AGENDA_SOURCE_IDS`/`AGENDA_KINDS` (I1).
- `reminder-horizon.ts`: itens `finance` (I2).
- `goals/sources.ts`: fonte `finance` com `read` e `readMany` (I3).
- `search.ts`, `exporter.ts` e importação, `pages` (painel de itens ligados), `file-refs.ts` (anexo de lançamento conta como referência viva).
- `life-areas`: nada (Finanças é uma área da Roda, sem vínculo por lançamento).

### 4.7 Jobs

Um job novo diário, `finance.materialize`: materializa ocorrências vencidas até hoje (idempotente, com orçamento de itens por rodada, como o horizonte de lembretes) e efetiva os `planned` com `auto_clear` do dia. Roda também ao abrir o cofre, para cobrir dias com o app fechado.

## 5. API (`/api/v1`, mesmas regras de sessão, CSRF, `Origin` e cota)

| Área         | Rotas                                                                                                                                                      |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contas       | `GET/POST /finance/accounts`, `GET/PATCH/DELETE /finance/accounts/:id`, `POST …/:id/archive`, `/unarchive`, `/adjust`, `PUT /finance/accounts/order`       |
| Categorias   | `GET/POST /finance/categories`, `PATCH /finance/categories/:id`, `DELETE /finance/categories/:id?moveTo=`, `PUT /finance/categories/order`                 |
| Lançamentos  | `GET/POST /finance/transactions`, `GET/PATCH/DELETE /finance/transactions/:id?scope=`, `POST …/:id/clear`, `GET /finance/transactions/export.csv?…`        |
| Cartão       | `GET /finance/cards/:id/statements?from=&to=`, `GET /finance/cards/:id/statements/:month`, `POST /finance/cards/:id/statements/:month/pay`                 |
| Recorrências | `GET/POST /finance/recurrences`, `GET/PATCH/DELETE /finance/recurrences/:id`, `POST …/:id/pause`, `/resume`, `/skip`, `GET /finance/subscriptions`         |
| Orçamento    | `GET /finance/budgets/:month`, `PUT /finance/budgets/default/:categoryId`, `PUT /finance/budgets/:month/:categoryId`                                       |
| Painéis      | `GET /finance/reports/{categories,income-expense,net-worth,month-projection,top-expenses,cash-flow}?…`, `GET /finance/overview` (visão geral numa chamada) |
| Importação   | `POST /finance/imports/preview` (multipart), `POST /finance/imports/commit`, `DELETE /finance/imports/:id`                                                 |

Anexos e tags usam as rotas genéricas existentes. Contratos em `packages/contracts/src/finance.ts` (e `finance-import.ts`), com listas fechadas (`FINANCE_ACCOUNT_KINDS`, `FINANCE_TRANSACTION_KINDS`, `FINANCE_PAYMENT_METHODS`, `FINANCE_STATUSES`, `FINANCE_STATEMENT_STATES`, `GOAL_FINANCE_METRICS`) e tetos em `LIMITS`. Nenhum campo calculado (saldo, estado de fatura, progresso) aceito na entrada. Cliente `apps/web/src/api/finance*.ts` + hooks; uma escrita de lançamento invalida `['finance']`, `['agenda']` e `['goals']`.

## 6. Segurança

### 6.1 Entrada

Centavos por `z.int()` com teto (2.1), nunca número fracionário; texto de valor só pelo `parseBrl` puro. `day`/`month` com regex estrita **e** validação de calendário. Listas fechadas para tipo, status, forma de pagamento. `rrule` pela gramática da fase 2, com os limites dela. `csv_mapping` e `exceptions` com schema fechado. Texto com tetos, renderizado como texto, nomes de usuário em `<bdi>` (como a fase 4).

### 6.2 Isolamento e referências

`scoped(userId)` em toda consulta. Conta, conta de destino, categoria (e o `kind` dela), recorrência, nota, tag, arquivo, lote e conta de meta são conferidos como do mesmo usuário; id de outro usuário responde 404.

### 6.3 Arquivos importados

Arquivo não confiável: teto de 5 MB e 10 000 linhas antes de ler tudo; decodificação UTF-8 com fallback para Windows-1252 (bancos brasileiros); OFX por leitor próprio que ignora DTD, entidade e instrução de processamento; nenhum caminho do nome do arquivo é usado; erro de linha relatado por número, nunca ecoando o conteúdo no log. **Logs nunca levam valor, descrição nem nome de conta.**

### 6.4 Tetos e custo

50 contas, 200 categorias, 300 recorrências, 200 000 lançamentos por usuário, 48 parcelas, 10 000 linhas por importação, 5 anexos por lançamento, janela de painel ≤ 60 meses e fluxo futuro ≤ 365 dias. Estourar responde com o mesmo código de conflito das fases anteriores (`409`, decisão registrada na fase 4). Saldos e painéis por `SUM ... GROUP BY` nos índices de 3.1, nunca carregando todos os lançamentos em memória; metas em `docs/medicoes/fase-5.md` (9.5).

### 6.5 Front e CSP

Sem biblioteca nova, gráficos dos componentes da fase 4, sem `innerHTML`; o CSV é gerado no servidor e baixado com `Content-Disposition: attachment`. CSP inalterada.

### 6.6 Testes de segurança obrigatórios

Valor fracionário, negativo, zero e acima do teto recusados; soma que estoura `MAX_SAFE_INTEGER` recusada; referência de outro usuário em toda rota (conta, destino, categoria, tag, arquivo, meta); OFX com DTD/entidade externa e CSV gigante recusados sem travar; exportação com `=HYPERLINK(...)` sai neutralizada; transferência para a mesma conta recusada; nenhum valor ou descrição em log.

## 7. Front

### 7.1 Rotas (substituem o `AreaPlaceholderPage` de `/financas`)

`/financas` (visão geral: saldos, patrimônio, receita × despesa do mês, orçamento resumido, próximos vencimentos, faturas), `/financas/lancamentos` (lista com filtros, busca e totais), `/financas/contas` e `/financas/contas/:id` (extrato e saldo; no cartão, faturas e pagamento), `/financas/orcamento`, `/financas/recorrencias` (com a aba Assinaturas), `/financas/relatorios` (os seis painéis), `/financas/importar`. Bloco lazy próprio, `data-area="finance"`.

### 7.2 Lançamento rápido

Atalho "Novo lançamento" na paleta e na tela (tecla `N`): valor primeiro, com teclado numérico no celular, tipo em três botões, conta e categoria lembradas do último uso, data hoje. Parcelas e anexo ficam em "mais opções". Salvar mantém o formulário aberto para o próximo (lançar a fatura de uma vez).

### 7.3 Estados, teclado e celular

Vazio, carregando e erro em toda tela. Valores com `formatCurrency` e sinal + cor (receita/despesa) **e** texto ou ícone, nunca só cor. Tabelas viram cartões em 360 px; gráficos com rolagem própria.

## 8. Dependências novas

Nenhuma. CSV e OFX por leitores próprios (custo: dois leitores pequenos com testes de casos reais anonimizados; benefício: nenhuma superfície XML genérica, nenhum pacote novo lendo arquivo não confiável). Gráficos reutilizam a fase 4; se o painel de categorias precisar de rosca, ela entra em `packages/ui` como os outros, em SVG próprio.

## 9. Plano de implementação

### 9.1 Pista A — contratos, banco e registro (bloqueia o resto)

- **A1** `packages/contracts`: `finance.ts`, `finance-import.ts`, `goals.ts` (fonte `finance`), `agenda.ts`, `reminders.ts`, `LIMITS` + testes.
- **A2** `packages/db`: `schema/finance.ts`, `0011_finance.sql` (tabelas, reconstrução de `goals`, semeadura) + snapshot/journal, `migrate.test.ts`, `export.test.ts`.
- **A3** `entities.ts` (3.4).

### 9.2 Pista B — domínio (depende de A)

- **B1** módulos puros (4.1, sem a importação) com tabelas de casos.
- **B2** contas, categorias e lançamentos, com cartão, parcelas e fatura.
- **B3** recorrências, job, provedor da agenda e horizonte (I1, I2).
- **B4** orçamento e alertas, relatórios, fonte de meta (I3, I10).
- **B5** importação CSV/OFX e exportação CSV.
- **B6** busca, exportação/importação do backup, anexos, painel da nota (I4–I9).

### 9.3 Pista C — servidor

- **C1** `routes/finance*.ts` + testes de rota e de segurança (6.6) + OpenAPI.

### 9.4 Pista D — front (começa contra `fake-api`)

- **D1** cliente, hooks e `fake-api`.
- **D2** contas, categorias e lançamentos (lista, formulário rápido, parcelas, anexo).
- **D3** cartão (faturas e pagamento), recorrências e Assinaturas.
- **D4** visão geral, orçamento e relatórios.
- **D5** importação (envio, mapeamento, prévia com duplicados) e exportação.

### 9.5 Pista E/F — fechamento

Segurança, revisão e QA no Chrome em paralelo; correções; **F2** e2e `financas.spec.ts` (critério de pronto) e baselines `95-regressao-visual-financas.spec.ts` (visão geral, lançamentos, fatura, orçamento, relatórios; claro/escuro; 1280/360); **F3** medições (`docs/medicoes/fase-5.md`): com 50 000 lançamentos em 5 anos, lista paginada p95 < 50 ms, visão geral p95 < 150 ms, cada painel p95 < 150 ms, saldo de conta p95 < 20 ms, prévia de importação de 10 000 linhas < 2 s; **E** documentação (`docs/arquitetura.md`, ADR 0013, `SECURITY.md`, `PROGRESSO.md`).

### 9.6 Ordem e paralelismo

A1 → (A2 ∥ D1) → A3 → (B1 ∥ D2 esqueleto) → (B2 ∥ C1 esqueleto) → (B3 ∥ B4 ∥ B5 ∥ D2 ∥ D3) → (B6 ∥ D4 ∥ D5) → auditorias → correções → F2/F3 → E. Nenhum par de pistas paralelas edita o mesmo arquivo; `pt-BR.ts` só recebe acréscimos, em blocos por pista.

## 10. Riscos

| Id  | Risco                                                     | Mitigação                                                                                                   |
| --- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| R1  | Erro de centavo (ponto flutuante, arredondamento)         | só inteiros, `parseBrl` por texto, regra do resto escrita (2.1), testes de propriedade nas somas e parcelas |
| R2  | Fatura errada na virada do fechamento                     | `card.ts` puro com tabela de casos; `statement_month` gravado e visível; mover compra é explícito           |
| R3  | Reconstruir `goals` perder dado da fase 4                 | migração testada com metas reais de todas as fontes, backup `pre_migration`, contagem antes/depois          |
| R4  | Duplicar lançamento de recorrência (job duas vezes, abas) | único `(recurrence_id, occurrence_day)`; materialização idempotente                                         |
| R5  | Extrato de banco com formato inesperado                   | prévia antes de gravar, erro por linha, mapeamento salvo por conta, exemplos reais anonimizados nos testes  |
| R6  | Painéis lentos com anos de lançamentos                    | agregação no SQL com índices, teto de janela, medição F3                                                    |
| R7  | Escopo grande demais para uma fase                        | pergunta 9: importação é a última pista e pode virar uma fase 5b sem mexer no resto                         |

## 11. Perguntas para o dono do produto

1. **Moeda**: recomendação: **só real (BRL)** nesta fase, com valores em centavos. Conta em dólar ou euro fica para "Ideias futuras"; câmbio entra na fase 8 (Viagens), como o pedido descreve.
2. **Recorrência gera lançamento como?** Recomendação: no dia do vencimento ela gera o lançamento como **previsto** (aparece, mas não mexe no saldo) até você tocar em "Pagar"/"Receber", podendo corrigir o valor (conta de luz varia). Na recorrência dá para marcar **"efetivar automaticamente"** para débito automático e salário. Aviso no sino **2 dias antes** (ajustável por recorrência).
3. **Cartão de crédito**: recomendação: fechamento e vencimento entre os dias **1 e 28**; compra parcelada gera **todas as parcelas na hora**, cada uma na fatura do seu mês, e a dívida do cartão (limite usado) conta todas; pagar a fatura é uma transferência da conta que paga para o cartão, podendo pagar só uma parte.
4. **Meta financeira**: recomendação: a meta acompanha o **saldo de uma ou mais contas** que você escolhe (ex.: poupança + investimento = reserva), com a opção "contar só o que entrou desde o início da meta". Percentual, ritmo e projeção iguais aos das outras metas.
5. **Investimentos**: recomendação: sem cotação automática (nada sai da máquina); você **atualiza o saldo** quando quiser e a diferença vira um ajuste, que muda o patrimônio mas não aparece como receita ou despesa.
6. **Importar extrato**: recomendação: **CSV e OFX**, com prévia antes de gravar, duplicados detectados (o OFX traz um código por lançamento; no CSV, mesmo dia, valor e descrição), categoria sugerida pela última usada para a mesma descrição, e "desfazer a importação" apagando o lote inteiro. Sem biblioteca nova.
7. **Orçamento**: recomendação: valor **por categoria de despesa** que se repete todo mês, com ajuste para um mês específico quando quiser; alertas no sino em **80 % e 100 %**; parcela de cartão conta no mês da **fatura**.
8. **Projeção do mês**: recomendação: o que já foi gasto + o que está previsto (recorrências, parcelas, agendados) + o gasto do dia a dia projetado pela **média dos últimos 3 meses** para os dias que faltam.
9. **Calendário e tamanho da fase**: recomendação: vencimentos (contas a pagar e faturas) aparecem na visão Agenda, na Agenda de hoje **e na grade** (são poucos e importantes), com a fonte "Finanças" na barra lateral para esconder. Fazer **tudo numa fase só** (estimativa 16–20 h de trabalho), com a importação de extrato como última pista; se você preferir entregar antes, a importação vira uma fase 5b (−3 h nesta).

## 12. Anexo — o que foi conferido no código

- `formatCurrency(cents)` em `packages/i18n/src/format.ts` já recebe centavos inteiros e recusa não inteiro; moeda `BRL` e fuso `America/Sao_Paulo` fixos (QA-0-04).
- Tabelas genéricas `taggings` e `attachments` (`packages/db/src/schema/relations.ts`) com `entity_type`/`entity_id`; trava de referência de arquivo em `services/file-refs.ts`.
- Gramática RRULE (`packages/contracts/src/rrule.ts`) e motor `expandSeries`/`nextAfter` (`packages/domain/src/recurrence.ts`), com `rrule` já instalado.
- Registro de fontes de meta com `read`/`readMany` (`packages/domain/src/goals/sources.ts`); `goals_source_ck` fechado em `('manual', 'habit')` na `0010_goals_habits.sql` (por isso a reconstrução de 3.2).
- `REMINDER_SOURCES` (`packages/contracts/src/reminders.ts`), `AGENDA_SOURCE_IDS`/`AGENDA_KINDS` (`packages/contracts/src/agenda.ts`), provedores em `packages/domain/src/agenda/providers/`.
- Rota `/financas` hoje é `AreaPlaceholderPage area="finance"` (`apps/web/src/router.tsx:139`); tokens `--area-finance-*` e `[data-area='finance']` em `packages/ui/src/styles/tokens.css`.
- Gráficos `BarChart`, `LineChart`, `Heatmap`, `RadarChart` em `packages/ui/src/components/charts/` (fase 4).
- Última migração: `0010_goals_habits.sql`.
