import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { goals } from './goals.ts';
import { pages } from './notes.ts';

/**
 * Finanças (contrato da fase 5, seções 2.1 a 2.9 e 3.1). Só tabelas novas: a `0011` cria
 * estas tabelas e reconstrói `goals` para aceitar a fonte `finance` (3.2).
 *
 * Dinheiro é **inteiro em centavos** (2.1): nenhuma coluna monetária é `real`, e o teto de
 * módulo é conferido pelo banco. Os valores calculados (saldo, dívida, progresso, estado da
 * fatura) não têm coluna: são `SUM` na leitura (2.2, 2.4 e 2.6).
 *
 * O teto abaixo espelha `MONEY_MAX_CENTS` de `@cupula/contracts` (2.1); ele entra literal nos
 * `CHECK` porque DDL não aceita parâmetro. O pacote `db` não depende de `contracts`.
 */

// ---------------------------------------------------------------------------------------
// Listas fechadas (2.2 a 2.6)
// ---------------------------------------------------------------------------------------

/** Tipo da conta (2.2). */
export const FINANCE_ACCOUNT_KINDS = [
  'checking',
  'savings',
  'cash',
  'investment',
  'credit_card',
] as const;
export type FinanceAccountKind = (typeof FINANCE_ACCOUNT_KINDS)[number];

/** Categoria é de receita ou de despesa; não existe categoria neutra (2.3). */
export const FINANCE_CATEGORY_KINDS = ['income', 'expense'] as const;
export type FinanceCategoryKind = (typeof FINANCE_CATEGORY_KINDS)[number];

/** Tipo do lançamento (2.3): transferência é uma linha só, com origem e destino. */
export const FINANCE_TRANSACTION_KINDS = ['income', 'expense', 'transfer', 'adjustment'] as const;
export type FinanceTransactionKind = (typeof FINANCE_TRANSACTION_KINDS)[number];

/** Forma de pagamento, opcional (2.3). */
export const FINANCE_PAYMENT_METHODS = [
  'pix',
  'debit',
  'credit',
  'cash',
  'boleto',
  'transfer',
  'other',
] as const;
export type FinancePaymentMethod = (typeof FINANCE_PAYMENT_METHODS)[number];

/** Efetivado entra no saldo; previsto só na projeção (2.3 e 2.5). */
export const FINANCE_STATUSES = ['cleared', 'planned'] as const;
export type FinanceStatus = (typeof FINANCE_STATUSES)[number];

/** Formato do extrato importado; o arquivo em si não é guardado (2.9). */
export const FINANCE_IMPORT_FORMATS = ['csv', 'ofx'] as const;
export type FinanceImportFormat = (typeof FINANCE_IMPORT_FORMATS)[number];

/** Limiares de aviso do orçamento, no máximo um por categoria, mês e limiar (2.6). */
export const FINANCE_BUDGET_THRESHOLDS = [80, 100] as const;
export type FinanceBudgetThreshold = (typeof FINANCE_BUDGET_THRESHOLDS)[number];

/** Parcelas: até 48, e o índice nunca passa da contagem (2.4). */
export const FINANCE_INSTALLMENTS_MAX = 48;

/** Aviso antes do vencimento da recorrência: 0 a 30 dias (2.5). */
export const FINANCE_REMIND_DAYS_MAX = 30;

/**
 * Mapeamento do extrato CSV lembrado por conta (2.9). O schema fechado e as regras cruzadas
 * vivem em `@cupula/contracts`; aqui só o formato do JSON gravado.
 */
export interface FinanceCsvMappingJson {
  readonly separator: ',' | ';' | '\t';
  readonly decimal: 'comma' | 'dot';
  readonly dateFormat: 'DD/MM/AAAA' | 'AAAA-MM-DD';
  readonly headerRows: number;
  readonly dateColumn: number;
  readonly descriptionColumn: number;
  readonly amountColumn?: number | null;
  readonly debitColumn?: number | null;
  readonly creditColumn?: number | null;
}

/**
 * Conta ou carteira (2.2). `opening_balance_cents` pode ser negativo (e é, no cartão);
 * `closing_day`/`due_day`/`credit_limit_cents` só existem em `credit_card` — a coerência
 * entre `kind` e essas colunas fica no serviço, como nas demais tabelas com invariantes
 * entre colunas. Arquivar (`archived_at`) some das listas sem perder histórico.
 */
export const financeAccounts = sqliteTable(
  'finance_accounts',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    kind: text('kind', { enum: FINANCE_ACCOUNT_KINDS }).notNull(),
    openingBalanceCents: integer('opening_balance_cents').notNull(),
    openingDay: text('opening_day').notNull(),
    color: text('color').notNull(),
    icon: text('icon'),
    // Só cartão: dia do fechamento e do vencimento, 1 a 28 (2.4).
    closingDay: integer('closing_day'),
    dueDay: integer('due_day'),
    // Só cartão: limite opcional; nulo = sem limite (2.4).
    creditLimitCents: integer('credit_limit_cents'),
    // Mapeamento do último extrato CSV, validado pelo contrato (2.9).
    csvMapping: text('csv_mapping', { mode: 'json' }).$type<FinanceCsvMappingJson>(),
    archivedAt: integer('archived_at'),
    pageId: text('page_id').references(() => pages.id),
    position: integer('position').notNull().default(0),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('finance_accounts_pos_idx').on(t.userId, t.position).where(notDeletedSql),
    index('finance_accounts_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    enumCheck('finance_accounts_kind_ck', 'kind', FINANCE_ACCOUNT_KINDS),
    check(
      'finance_accounts_closing_day_ck',
      sql`"closing_day" is null or ("closing_day" >= 1 and "closing_day" <= 28)`,
    ),
    check(
      'finance_accounts_due_day_ck',
      sql`"due_day" is null or ("due_day" >= 1 and "due_day" <= 28)`,
    ),
    check(
      'finance_accounts_credit_limit_ck',
      sql`"credit_limit_cents" is null or ("credit_limit_cents" >= 0 and "credit_limit_cents" <= 99999999999)`,
    ),
  ],
);

/**
 * Categoria de receita ou de despesa, com um nível de subcategoria (2.3). A profundidade de
 * um nível é conferida no serviço: o banco não distingue pai de avô numa auto-referência.
 */
export const financeCategories = sqliteTable(
  'finance_categories',
  {
    ...baseColumns(),
    name: text('name').notNull(),
    kind: text('kind', { enum: FINANCE_CATEGORY_KINDS }).notNull(),
    parentId: text('parent_id').references((): AnySQLiteColumn => financeCategories.id),
    color: text('color').notNull(),
    icon: text('icon'),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    index('finance_categories_pos_idx').on(t.userId, t.parentId, t.position).where(notDeletedSql),
    enumCheck('finance_categories_kind_ck', 'kind', FINANCE_CATEGORY_KINDS),
  ],
);

/**
 * Recorrência (2.5): o modelo do lançamento sem `day`, a regra RRULE da fase 2 e o aviso
 * antes do vencimento. `exceptions` guarda os dias pulados (JSON validado, até 500) e
 * `paused_at` pausa sem apagar. A ocorrência é virtual até o dia dela; materializar grava o
 * lançamento com `recurrence_id` e `occurrence_day`, e o único parcial torna isso idempotente.
 */
export const financeRecurrences = sqliteTable(
  'finance_recurrences',
  {
    ...baseColumns(),
    kind: text('kind', { enum: FINANCE_TRANSACTION_KINDS }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => financeAccounts.id),
    transferAccountId: text('transfer_account_id').references(() => financeAccounts.id),
    categoryId: text('category_id').references(() => financeCategories.id),
    description: text('description').notNull(),
    note: text('note'),
    paymentMethod: text('payment_method', { enum: FINANCE_PAYMENT_METHODS }),
    rrule: text('rrule').notNull(),
    startDay: text('start_day').notNull(),
    endDay: text('end_day'),
    exceptions: text('exceptions', { mode: 'json' }).$type<readonly string[]>(),
    remindDaysBefore: integer('remind_days_before').notNull().default(2),
    autoClear: integer('auto_clear', { mode: 'boolean' }).notNull().default(false),
    isSubscription: integer('is_subscription', { mode: 'boolean' }).notNull().default(false),
    pausedAt: integer('paused_at'),
    pageId: text('page_id').references(() => pages.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('finance_recurrences_page_idx')
      .on(t.userId, t.pageId)
      .where(sql`"page_id" is not null and "deleted_at" is null`),
    enumCheck('finance_recurrences_kind_ck', 'kind', FINANCE_TRANSACTION_KINDS),
    enumCheck('finance_recurrences_payment_method_ck', 'payment_method', FINANCE_PAYMENT_METHODS),
    check(
      'finance_recurrences_amount_ck',
      sql`case when "kind" = 'adjustment'
            then "amount_cents" <> 0 and abs("amount_cents") <= 99999999999
            else "amount_cents" > 0 and "amount_cents" <= 99999999999 end`,
    ),
    check(
      'finance_recurrences_transfer_ck',
      sql`"transfer_account_id" is null or "transfer_account_id" <> "account_id"`,
    ),
    check(
      'finance_recurrences_category_ck',
      sql`("kind" in ('income', 'expense') and "category_id" is not null)
          or ("kind" in ('transfer', 'adjustment') and "category_id" is null)`,
    ),
    check(
      'finance_recurrences_remind_ck',
      sql`"remind_days_before" >= 0 and "remind_days_before" <= 30`,
    ),
    check('finance_recurrences_auto_clear_ck', sql`"auto_clear" in (0, 1)`),
    check('finance_recurrences_subscription_ck', sql`"is_subscription" in (0, 1)`),
  ],
);

/**
 * Lote de importação confirmado (2.9). É ele que o desfazer apaga inteiro; o arquivo não é
 * guardado em lugar nenhum, só o nome seguro (sem caminho) e as contagens.
 */
export const financeImportBatches = sqliteTable(
  'finance_import_batches',
  {
    ...baseColumns(),
    accountId: text('account_id')
      .notNull()
      .references(() => financeAccounts.id),
    format: text('format', { enum: FINANCE_IMPORT_FORMATS }).notNull(),
    fileName: text('file_name').notNull(),
    rowCount: integer('row_count').notNull(),
    importedCount: integer('imported_count').notNull(),
    duplicateCount: integer('duplicate_count').notNull(),
  },
  (t) => [
    index('finance_import_batches_account_idx')
      .on(t.userId, t.accountId, t.createdAt)
      .where(notDeletedSql),
    enumCheck('finance_import_batches_format_ck', 'format', FINANCE_IMPORT_FORMATS),
    check(
      'finance_import_batches_counts_ck',
      sql`"row_count" >= 0 and "imported_count" >= 0 and "duplicate_count" >= 0`,
    ),
  ],
);

/**
 * Lançamento (2.3): receita, despesa, transferência ou ajuste. O valor é positivo em tudo
 * menos `adjustment`, que tem sinal e nunca é zero (2.1). `statement_month` (`AAAA-MM`) é a
 * fatura da compra no cartão e o mês pago na transferência da fatura, gravado na escrita (2.4).
 * Os únicos parciais garantem a materialização idempotente da recorrência (R4) e a importação
 * sem duplicar o `FITID` do OFX (2.9).
 */
export const financeTransactions = sqliteTable(
  'finance_transactions',
  {
    ...baseColumns(),
    kind: text('kind', { enum: FINANCE_TRANSACTION_KINDS }).notNull(),
    day: text('day').notNull(),
    amountCents: integer('amount_cents').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => financeAccounts.id),
    // Destino da transferência: sempre diferente da origem.
    transferAccountId: text('transfer_account_id').references(() => financeAccounts.id),
    categoryId: text('category_id').references(() => financeCategories.id),
    description: text('description').notNull(),
    note: text('note'),
    paymentMethod: text('payment_method', { enum: FINANCE_PAYMENT_METHODS }),
    status: text('status', { enum: FINANCE_STATUSES }).notNull(),
    // Fatura (`AAAA-MM`), calculada pelo domínio na escrita (2.4).
    statementMonth: text('statement_month'),
    installmentGroupId: text('installment_group_id'),
    installmentIndex: integer('installment_index'),
    installmentCount: integer('installment_count'),
    // Ocorrência de recorrência materializada: o par é único (2.5).
    recurrenceId: text('recurrence_id').references(() => financeRecurrences.id),
    occurrenceDay: text('occurrence_day'),
    importBatchId: text('import_batch_id').references(() => financeImportBatches.id),
    // `FITID` do OFX; no CSV fica nulo (2.9).
    externalId: text('external_id'),
    autoClear: integer('auto_clear', { mode: 'boolean' }).notNull().default(false),
    pageId: text('page_id').references(() => pages.id),
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    // Leituras de saldo e extrato por conta, dia (2.2 e 6.4).
    index('finance_transactions_account_idx').on(t.userId, t.accountId, t.day).where(notDeletedSql),
    index('finance_transactions_transfer_idx')
      .on(t.userId, t.transferAccountId, t.day)
      .where(notDeletedSql),
    index('finance_transactions_day_idx').on(t.userId, t.day).where(notDeletedSql),
    // Lista em janela grande (5.1 das medições): um índice só, que cobre os totais do filtro
    // (receita e despesa saem do próprio índice) e serve a ordem da página (`day desc,
    // created_at desc, id desc`), que o SQLite percorre ao contrário sem B-tree temporário.
    index('finance_transactions_list_idx')
      .on(
        t.userId,
        t.day,
        t.createdAt,
        t.id,
        t.kind,
        t.status,
        t.amountCents,
        t.accountId,
        t.transferAccountId,
      )
      .where(notDeletedSql),
    index('finance_transactions_category_idx')
      .on(t.userId, t.categoryId, t.day)
      .where(notDeletedSql),
    index('finance_transactions_statement_idx')
      .on(t.userId, t.accountId, t.statementMonth)
      .where(notDeletedSql),
    index('finance_transactions_installment_idx')
      .on(t.userId, t.installmentGroupId)
      .where(notDeletedSql),
    // R4: uma linha por ocorrência de recorrência, mesmo com o job rodando duas vezes.
    uniqueIndex('finance_transactions_recurrence_uq')
      .on(t.recurrenceId, t.occurrenceDay)
      .where(
        sql`"recurrence_id" is not null and "occurrence_day" is not null and "deleted_at" is null`,
      ),
    // 2.9: o mesmo `FITID` não entra duas vezes na mesma conta.
    uniqueIndex('finance_transactions_external_uq')
      .on(t.accountId, t.externalId)
      .where(sql`"external_id" is not null and "deleted_at" is null`),
    enumCheck('finance_transactions_kind_ck', 'kind', FINANCE_TRANSACTION_KINDS),
    enumCheck('finance_transactions_status_ck', 'status', FINANCE_STATUSES),
    enumCheck('finance_transactions_payment_method_ck', 'payment_method', FINANCE_PAYMENT_METHODS),
    check(
      'finance_transactions_amount_ck',
      sql`case when "kind" = 'adjustment'
            then "amount_cents" <> 0 and abs("amount_cents") <= 99999999999
            else "amount_cents" > 0 and "amount_cents" <= 99999999999 end`,
    ),
    check(
      'finance_transactions_transfer_ck',
      sql`"transfer_account_id" is null or "transfer_account_id" <> "account_id"`,
    ),
    check(
      'finance_transactions_category_ck',
      sql`("kind" in ('income', 'expense') and "category_id" is not null)
          or ("kind" in ('transfer', 'adjustment') and "category_id" is null)`,
    ),
    check(
      'finance_transactions_installments_ck',
      sql`("installment_index" is null and "installment_count" is null)
          or ("installment_index" between 1 and 48 and "installment_count" between 2 and 48
              and "installment_index" <= "installment_count")`,
    ),
    check('finance_transactions_auto_clear_ck', sql`"auto_clear" in (0, 1)`),
  ],
);

/**
 * Orçamento por categoria de despesa (2.6): `month` nulo é o valor padrão que vale de
 * `start_month` em diante e `month` preenchido é o ajuste daquele mês. São dois únicos
 * parciais: um para o padrão (uma linha por categoria) e outro para o mês (uma por mês).
 */
export const financeBudgets = sqliteTable(
  'finance_budgets',
  {
    ...baseColumns(),
    categoryId: text('category_id')
      .notNull()
      .references(() => financeCategories.id),
    month: text('month'),
    startMonth: text('start_month').notNull(),
    amountCents: integer('amount_cents').notNull(),
  },
  (t) => [
    // O SQLite não trata dois `NULL` como iguais: o padrão precisa do índice próprio.
    uniqueIndex('finance_budgets_month_uq')
      .on(t.userId, t.categoryId, t.month)
      .where(sql`"month" is not null and "deleted_at" is null`),
    uniqueIndex('finance_budgets_default_uq')
      .on(t.userId, t.categoryId)
      .where(sql`"month" is null and "deleted_at" is null`),
    index('finance_budgets_month_idx').on(t.userId, t.month).where(notDeletedSql),
    check('finance_budgets_amount_ck', sql`"amount_cents" >= 0 and "amount_cents" <= 99999999999`),
  ],
);

/** Aviso de orçamento já enviado (2.6): um por categoria, mês e limiar, para não repetir. */
export const financeBudgetAlerts = sqliteTable(
  'finance_budget_alerts',
  {
    ...baseColumns(),
    categoryId: text('category_id')
      .notNull()
      .references(() => financeCategories.id),
    month: text('month').notNull(),
    threshold: integer('threshold').notNull(),
  },
  (t) => [
    uniqueIndex('finance_budget_alerts_uq')
      .on(t.userId, t.categoryId, t.month, t.threshold)
      .where(notDeletedSql),
    check('finance_budget_alerts_threshold_ck', sql`"threshold" in (80, 100)`),
  ],
);

/**
 * Contas ligadas a uma meta financeira (2.7): uma meta pode somar várias contas, e apagar ou
 * arquivar uma conta ligada é avisado na meta, como "hábito removido" na fase 4.
 */
export const goalFinanceAccounts = sqliteTable(
  'goal_finance_accounts',
  {
    ...baseColumns(),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id),
    accountId: text('account_id')
      .notNull()
      .references(() => financeAccounts.id),
  },
  (t) => [
    uniqueIndex('goal_finance_accounts_uq')
      .on(t.userId, t.goalId, t.accountId)
      .where(notDeletedSql),
    // I3: achar as metas afetadas por um lançamento numa conta.
    index('goal_finance_accounts_account_idx').on(t.userId, t.accountId).where(notDeletedSql),
  ],
);

export type FinanceAccount = typeof financeAccounts.$inferSelect;
export type NewFinanceAccount = typeof financeAccounts.$inferInsert;
export type FinanceCategory = typeof financeCategories.$inferSelect;
export type NewFinanceCategory = typeof financeCategories.$inferInsert;
export type FinanceRecurrence = typeof financeRecurrences.$inferSelect;
export type NewFinanceRecurrence = typeof financeRecurrences.$inferInsert;
export type FinanceImportBatch = typeof financeImportBatches.$inferSelect;
export type NewFinanceImportBatch = typeof financeImportBatches.$inferInsert;
export type FinanceTransaction = typeof financeTransactions.$inferSelect;
export type NewFinanceTransaction = typeof financeTransactions.$inferInsert;
export type FinanceBudget = typeof financeBudgets.$inferSelect;
export type NewFinanceBudget = typeof financeBudgets.$inferInsert;
export type FinanceBudgetAlert = typeof financeBudgetAlerts.$inferSelect;
export type NewFinanceBudgetAlert = typeof financeBudgetAlerts.$inferInsert;
export type GoalFinanceAccount = typeof goalFinanceAccounts.$inferSelect;
export type NewGoalFinanceAccount = typeof goalFinanceAccounts.$inferInsert;
