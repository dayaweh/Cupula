import { describe, expect, it } from 'vitest';
import {
  adjustmentCentsSchema,
  aggregateCentsSchema,
  centsSchema,
  FINANCE_ACCOUNT_KINDS,
  FINANCE_BUDGET_THRESHOLDS,
  FINANCE_CATEGORY_KINDS,
  FINANCE_CSV_DATE_FORMATS,
  FINANCE_CSV_DECIMALS,
  FINANCE_CSV_SEPARATORS,
  FINANCE_DUPLICATE_STATES,
  FINANCE_EDIT_SCOPES,
  FINANCE_NEXT_OCCURRENCES,
  FINANCE_OVERVIEW_BILLS,
  FINANCE_PAYMENT_METHODS,
  FINANCE_STATEMENT_STATES,
  FINANCE_STATUSES,
  FINANCE_TRANSACTION_KINDS,
  financeAccountAdjustInputSchema,
  financeAccountCreateInputSchema,
  financeAccountListQuerySchema,
  financeAccountListSchema,
  financeAccountOrderInputSchema,
  financeAccountSchema,
  financeAccountUpdateInputSchema,
  financeBudgetDefaultInputSchema,
  financeBudgetMonthInputSchema,
  financeBudgetMonthItemSchema,
  financeBudgetMonthSchema,
  financeCardStatementsQuerySchema,
  financeCardStatementsSchema,
  financeCashFlowQuerySchema,
  financeCashFlowReportSchema,
  financeCategoriesReportQuerySchema,
  financeCategoriesReportSchema,
  financeCategoryCreateInputSchema,
  financeCategoryDeleteQuerySchema,
  financeCategoryListSchema,
  financeCategoryOrderInputSchema,
  financeCategorySchema,
  financeCategoryUpdateInputSchema,
  financeCsvMappingSchema,
  financeIncomeExpenseQuerySchema,
  financeIncomeExpensePointSchema,
  financeMonthProjectionSchema,
  financeNetWorthPointSchema,
  financeNetWorthQuerySchema,
  financeOverviewQuerySchema,
  financeOverviewSchema,
  financeOverviewStatementSchema,
  financeRecurrenceCreateInputSchema,
  financeRecurrenceListSchema,
  financeRecurrenceSchema,
  financeRecurrenceSkipInputSchema,
  financeRecurrenceUpdateInputSchema,
  financeStatementItemSchema,
  financeStatementPayInputSchema,
  financeStatementPaymentResultSchema,
  financeStatementSchema,
  financeStatementSummarySchema,
  financeSubscriptionsSchema,
  financeTopExpensesQuerySchema,
  financeTransactionClearInputSchema,
  financeTransactionCreateInputSchema,
  financeTransactionExportQuerySchema,
  financeTransactionListQuerySchema,
  financeTransactionListSchema,
  financeTransactionScopeQuerySchema,
  financeTransactionSchema,
  financeTransactionUpdateInputSchema,
  LIMITS,
  MONEY_MAX_CENTS,
  nonNegativeAggregateCentsSchema,
  nonNegativeCentsSchema,
  positiveCentsSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';
const THIRD_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e61';

// ---------------------------------------------------------------------------------------
// Fixtures de saída
// ---------------------------------------------------------------------------------------

const account = {
  id: ID,
  name: 'Nubank',
  kind: 'checking',
  openingBalanceCents: 200_000,
  openingDay: '2026-01-01',
  balanceCents: 155_410,
  color: '#12abEF',
  icon: 'wallet',
  closingDay: null,
  dueDay: null,
  creditLimitCents: null,
  debtCents: null,
  availableCents: null,
  csvMapping: null,
  archivedAt: null,
  pageId: null,
  position: 0,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
};

const cardAccount = {
  ...account,
  kind: 'credit_card',
  openingBalanceCents: 0,
  balanceCents: -60_000,
  closingDay: 3,
  dueDay: 10,
  creditLimitCents: 100_000,
  debtCents: 60_000,
  availableCents: 40_000,
};

const transaction = {
  id: ID,
  kind: 'expense',
  day: '2026-11-05',
  amountCents: 4_590,
  accountId: ID,
  transferAccountId: null,
  categoryId: OTHER_ID,
  description: 'Mercado',
  note: null,
  paymentMethod: 'pix',
  status: 'cleared',
  statementMonth: null,
  installmentGroupId: null,
  installmentIndex: null,
  installmentCount: null,
  recurrenceId: null,
  occurrenceDay: null,
  importBatchId: null,
  autoClear: false,
  pageId: null,
  revision: 1,
  tagIds: [],
  attachmentCount: 1,
  createdAt: 1,
  updatedAt: 1,
};

const statementSummary = {
  month: '2026-11',
  closingDate: '2026-11-03',
  dueDate: '2026-11-10',
  totalCents: 60_000,
  paidCents: 0,
  state: 'open',
};

const recurrence = {
  id: ID,
  kind: 'expense',
  amountCents: 150_000,
  accountId: ID,
  transferAccountId: null,
  categoryId: OTHER_ID,
  description: 'Aluguel',
  note: null,
  paymentMethod: 'boleto',
  rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
  startDay: '2026-01-05',
  endDay: null,
  remindDaysBefore: 2,
  autoClear: false,
  isSubscription: false,
  paused: false,
  nextOccurrences: ['2026-12-05'],
  pageId: null,
  tagIds: [],
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
};

const budgetItem = {
  categoryId: OTHER_ID,
  categoryName: 'Alimentação',
  budgetCents: 80_000,
  defaultCents: 80_000,
  monthCents: null,
  spentCents: 64_000,
  percent: 80,
  thresholdReached: 80,
};

const csvMapping = {
  separator: ';',
  decimal: 'comma',
  dateFormat: 'DD/MM/AAAA',
  headerRows: 1,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
};

// ---------------------------------------------------------------------------------------
// Listas e dinheiro
// ---------------------------------------------------------------------------------------

describe('finanças — listas fechadas (2.2 a 2.5)', () => {
  it('tipo de conta, lançamento, categoria e as demais listas são as do contrato', () => {
    expect(FINANCE_ACCOUNT_KINDS).toEqual([
      'checking',
      'savings',
      'cash',
      'investment',
      'credit_card',
    ]);
    expect(FINANCE_TRANSACTION_KINDS).toEqual(['income', 'expense', 'transfer', 'adjustment']);
    expect(FINANCE_CATEGORY_KINDS).toEqual(['income', 'expense']);
    expect(FINANCE_PAYMENT_METHODS).toEqual([
      'pix',
      'debit',
      'credit',
      'cash',
      'boleto',
      'transfer',
      'other',
    ]);
    expect(FINANCE_STATUSES).toEqual(['cleared', 'planned']);
    expect(FINANCE_STATEMENT_STATES).toEqual(['open', 'closed', 'paid', 'partial', 'overdue']);
    expect(FINANCE_EDIT_SCOPES).toEqual(['one', 'following']);
    expect(FINANCE_DUPLICATE_STATES).toEqual(['none', 'certain', 'probable']);
    expect(FINANCE_CSV_SEPARATORS).toEqual([',', ';', '\t']);
    expect(FINANCE_CSV_DECIMALS).toEqual(['comma', 'dot']);
    expect(FINANCE_CSV_DATE_FORMATS).toEqual(['DD/MM/AAAA', 'AAAA-MM-DD']);
    expect(FINANCE_BUDGET_THRESHOLDS).toEqual([80, 100]);
  });

  it('os tetos da seção 6.4 estão em LIMITS', () => {
    expect(LIMITS).toMatchObject({
      financeAccounts: 50,
      financeCategories: 200,
      financeRecurrences: 300,
      financeTransactions: 200_000,
      financeInstallments: 48,
      financeImportRows: 10_000,
      financeAttachmentsPerTransaction: 5,
      financeReportMonths: 60,
      financeCashFlowDays: 365,
      financeDescription: 200,
      financeAccountName: 80,
      financeCategoryName: 60,
      financeNote: 1_000,
    });
  });
});

describe('finanças — centavos (2.1 e 6.1)', () => {
  it('aceita inteiro no módulo do teto e recusa fração e estouro', () => {
    expect(MONEY_MAX_CENTS).toBe(99_999_999_999);
    expect(centsSchema.safeParse(0).success).toBe(true);
    expect(centsSchema.safeParse(MONEY_MAX_CENTS).success).toBe(true);
    expect(centsSchema.safeParse(-MONEY_MAX_CENTS).success).toBe(true);
    expect(centsSchema.safeParse(MONEY_MAX_CENTS + 1).success).toBe(false);
    expect(centsSchema.safeParse(-MONEY_MAX_CENTS - 1).success).toBe(false);
    expect(centsSchema.safeParse(45.9).success).toBe(false);
    expect(centsSchema.safeParse(0.1).success).toBe(false);
    expect(centsSchema.safeParse('4590').success).toBe(false);
  });

  it('a variante positiva recusa zero e negativo; a não negativa aceita zero', () => {
    expect(positiveCentsSchema.safeParse(1).success).toBe(true);
    expect(positiveCentsSchema.safeParse(0).success).toBe(false);
    expect(positiveCentsSchema.safeParse(-1).success).toBe(false);
    expect(positiveCentsSchema.safeParse(1.5).success).toBe(false);
    expect(nonNegativeCentsSchema.safeParse(0).success).toBe(true);
    expect(nonNegativeCentsSchema.safeParse(-1).success).toBe(false);
  });

  it('o ajuste tem sinal e nunca é zero', () => {
    expect(adjustmentCentsSchema.safeParse(-500).success).toBe(true);
    expect(adjustmentCentsSchema.safeParse(500).success).toBe(true);
    expect(adjustmentCentsSchema.safeParse(0).success).toBe(false);
    expect(adjustmentCentsSchema.safeParse(0.5).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------
// Contas
// ---------------------------------------------------------------------------------------

describe('finanças — contas (2.2 e 2.4)', () => {
  const checking = {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents: 200_000,
    openingDay: '2026-01-01',
    color: '#12abEF',
  };

  const card = {
    ...checking,
    kind: 'credit_card',
    openingBalanceCents: 0,
    closingDay: 3,
    dueDay: 10,
    creditLimitCents: 100_000,
  };

  it('cria conta comum e cartão com as regras de cada tipo', () => {
    expect(financeAccountCreateInputSchema.safeParse(checking).success).toBe(true);
    expect(financeAccountCreateInputSchema.safeParse(card).success).toBe(true);
    expect(
      financeAccountCreateInputSchema.safeParse({ ...card, creditLimitCents: undefined }).success,
    ).toBe(true);
    expect(
      financeAccountCreateInputSchema.safeParse({ ...card, creditLimitCents: null }).success,
    ).toBe(true);
    // Cartão exige fechamento e vencimento.
    expect(
      financeAccountCreateInputSchema.safeParse({ ...card, closingDay: undefined }).success,
    ).toBe(false);
    expect(financeAccountCreateInputSchema.safeParse({ ...card, dueDay: undefined }).success).toBe(
      false,
    );
    expect(financeAccountCreateInputSchema.safeParse({ ...card, closingDay: 29 }).success).toBe(
      false,
    );
    expect(financeAccountCreateInputSchema.safeParse({ ...card, dueDay: 0 }).success).toBe(false);
    // Fora do cartão, fechamento, vencimento e limite são proibidos.
    for (const extra of [{ closingDay: 3 }, { dueDay: 10 }, { creditLimitCents: 100_000 }]) {
      expect(financeAccountCreateInputSchema.safeParse({ ...checking, ...extra }).success).toBe(
        false,
      );
    }
    // O saldo inicial do cartão nunca é positivo.
    expect(
      financeAccountCreateInputSchema.safeParse({ ...card, openingBalanceCents: 1 }).success,
    ).toBe(false);
    expect(
      financeAccountCreateInputSchema.safeParse({ ...card, openingBalanceCents: -1 }).success,
    ).toBe(true);
    expect(
      financeAccountCreateInputSchema.safeParse({ ...card, openingBalanceCents: -1.5 }).success,
    ).toBe(false);
    // Limite negativo é recusado em qualquer tipo.
    expect(
      financeAccountCreateInputSchema.safeParse({ ...card, creditLimitCents: -1 }).success,
    ).toBe(false);
  });

  it('nome, dia e cor têm limites', () => {
    // A cor é opcional na entrada: o serviço aplica o padrão da área (2.2).
    expect(
      financeAccountCreateInputSchema.safeParse({
        name: 'Nubank',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2026-01-01',
      }).success,
    ).toBe(true);
    expect(
      financeAccountCreateInputSchema.safeParse({
        ...checking,
        name: 'a'.repeat(LIMITS.financeAccountName),
      }).success,
    ).toBe(true);
    expect(
      financeAccountCreateInputSchema.safeParse({
        ...checking,
        name: 'a'.repeat(LIMITS.financeAccountName + 1),
      }).success,
    ).toBe(false);
    expect(financeAccountCreateInputSchema.safeParse({ ...checking, name: '   ' }).success).toBe(
      false,
    );
    expect(
      financeAccountCreateInputSchema.safeParse({ ...checking, openingDay: '2026-02-30' }).success,
    ).toBe(false);
    expect(financeAccountCreateInputSchema.safeParse({ ...checking, color: 'verde' }).success).toBe(
      false,
    );
    expect(financeAccountCreateInputSchema.safeParse({ ...checking, icon: 'Wallet' }).success).toBe(
      false,
    );
    expect(
      financeAccountCreateInputSchema.safeParse({ ...checking, icon: 'carteira' }).success,
    ).toBe(true);
  });

  it('nenhum campo calculado entra na criação ou na edição', () => {
    for (const extra of [
      { balanceCents: 1 },
      { debtCents: 1 },
      { availableCents: 1 },
      { revision: 2 },
      { archivedAt: 1 },
      { createdAt: 1 },
    ]) {
      expect(financeAccountCreateInputSchema.safeParse({ ...checking, ...extra }).success).toBe(
        false,
      );
      expect(financeAccountUpdateInputSchema.safeParse({ baseRevision: 1, ...extra }).success).toBe(
        false,
      );
    }
  });

  it('a edição exige revisão, um campo e coerência de cartão', () => {
    expect(financeAccountUpdateInputSchema.safeParse({ name: 'Outra' }).success).toBe(false);
    expect(financeAccountUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      financeAccountUpdateInputSchema.safeParse({ baseRevision: 1, name: 'Outra' }).success,
    ).toBe(true);
    expect(
      financeAccountUpdateInputSchema.safeParse({
        baseRevision: 1,
        kind: 'credit_card',
        closingDay: 3,
      }).success,
    ).toBe(false);
    expect(
      financeAccountUpdateInputSchema.safeParse({
        baseRevision: 1,
        kind: 'credit_card',
        closingDay: 3,
        dueDay: 10,
      }).success,
    ).toBe(true);
    expect(
      financeAccountUpdateInputSchema.safeParse({ baseRevision: 1, kind: 'cash', dueDay: 10 })
        .success,
    ).toBe(false);
    expect(financeAccountUpdateInputSchema.safeParse({ baseRevision: 1, dueDay: 10 }).success).toBe(
      true,
    );
    expect(
      financeAccountUpdateInputSchema.safeParse({
        baseRevision: 1,
        kind: 'credit_card',
        openingBalanceCents: 10,
      }).success,
    ).toBe(false);
  });

  it('ajuste de saldo tem dia e alvo com sinal', () => {
    expect(
      financeAccountAdjustInputSchema.safeParse({
        day: '2026-11-18',
        targetBalanceCents: -12_345,
      }).success,
    ).toBe(true);
    expect(
      financeAccountAdjustInputSchema.safeParse({ day: '2026-02-30', targetBalanceCents: 1 })
        .success,
    ).toBe(false);
    expect(
      financeAccountAdjustInputSchema.safeParse({ day: '2026-11-18', targetBalanceCents: 1.5 })
        .success,
    ).toBe(false);
  });

  it('a saída tem saldo e, no cartão, dívida e disponível', () => {
    expect(financeAccountSchema.safeParse(account).success).toBe(true);
    expect(financeAccountSchema.safeParse(cardAccount).success).toBe(true);
    expect(financeAccountSchema.safeParse({ ...cardAccount, availableCents: null }).success).toBe(
      true,
    );
    expect(financeAccountSchema.safeParse({ ...account, kind: 'credit_card' }).success).toBe(true);
    expect(financeAccountSchema.safeParse({ ...account, balanceCents: 1.5 }).success).toBe(false);
    expect(financeAccountListSchema.safeParse({ items: [account] }).success).toBe(true);
    expect(
      financeAccountListSchema.safeParse({
        items: Array.from({ length: LIMITS.financeAccounts + 1 }, () => account),
      }).success,
    ).toBe(false);
  });

  it('a lista inclui arquivadas só quando pedido', () => {
    expect(financeAccountListQuerySchema.parse({})).toEqual({ archived: false });
    expect(financeAccountListQuerySchema.parse({ archived: '1' }).archived).toBe(true);
    expect(financeAccountListQuerySchema.safeParse({ archive: true }).success).toBe(false);
  });

  it('a ordem recusa repetição e o teto de contas', () => {
    expect(financeAccountOrderInputSchema.safeParse({ ids: [ID, OTHER_ID] }).success).toBe(true);
    expect(financeAccountOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
    expect(financeAccountOrderInputSchema.safeParse({ ids: [] }).success).toBe(false);
    expect(
      financeAccountOrderInputSchema.safeParse({
        ids: Array.from({ length: LIMITS.financeAccounts + 1 }, () => ID),
      }).success,
    ).toBe(false);
  });

  it('o mapeamento CSV é fechado e escolhe um caminho de valor (2.9)', () => {
    expect(financeCsvMappingSchema.safeParse(csvMapping).success).toBe(true);
    expect(
      financeCsvMappingSchema.safeParse({
        ...csvMapping,
        amountColumn: null,
        debitColumn: 2,
        creditColumn: 3,
      }).success,
    ).toBe(true);
    // Coluna de valor e par débito/crédito juntos: recusado.
    expect(
      financeCsvMappingSchema.safeParse({
        ...csvMapping,
        debitColumn: 2,
        creditColumn: 3,
      }).success,
    ).toBe(false);
    // Nenhum caminho de valor: recusado.
    expect(financeCsvMappingSchema.safeParse({ ...csvMapping, amountColumn: null }).success).toBe(
      false,
    );
    // Só um dos dois lados do par: recusado.
    expect(
      financeCsvMappingSchema.safeParse({
        ...csvMapping,
        amountColumn: null,
        debitColumn: 2,
      }).success,
    ).toBe(false);
    // Colunas repetidas ou iguais a data/descrição: recusado.
    expect(financeCsvMappingSchema.safeParse({ ...csvMapping, descriptionColumn: 0 }).success).toBe(
      false,
    );
    expect(
      financeCsvMappingSchema.safeParse({
        ...csvMapping,
        amountColumn: 0,
      }).success,
    ).toBe(false);
    expect(
      financeCsvMappingSchema.safeParse({
        ...csvMapping,
        debitColumn: 3,
        creditColumn: 3,
        amountColumn: null,
      }).success,
    ).toBe(false);
    // Separador, decimal, data e cabeçalho dentro da lista.
    expect(financeCsvMappingSchema.safeParse({ ...csvMapping, separator: '|' }).success).toBe(
      false,
    );
    expect(financeCsvMappingSchema.safeParse({ ...csvMapping, decimal: 'dot' }).success).toBe(true);
    expect(
      financeCsvMappingSchema.safeParse({ ...csvMapping, dateFormat: 'AAAA-MM-DD' }).success,
    ).toBe(true);
    expect(financeCsvMappingSchema.safeParse({ ...csvMapping, headerRows: 21 }).success).toBe(
      false,
    );
    expect(financeCsvMappingSchema.safeParse({ ...csvMapping, extra: true }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------
// Categorias
// ---------------------------------------------------------------------------------------

describe('finanças — categorias (2.3)', () => {
  const category = {
    id: ID,
    name: 'Mercado',
    kind: 'expense',
    parentId: OTHER_ID,
    color: '#8fae7e',
    icon: null,
    position: 0,
  };

  it('cria e edita categoria com um nível de filha', () => {
    expect(
      financeCategoryCreateInputSchema.safeParse({
        name: 'Sem cor',
        kind: 'expense',
      }).success,
    ).toBe(true);
    expect(
      financeCategoryCreateInputSchema.safeParse({
        name: 'Alimentação',
        kind: 'expense',
        color: '#8fae7e',
      }).success,
    ).toBe(true);
    expect(
      financeCategoryCreateInputSchema.safeParse({
        name: 'Mercado',
        kind: 'expense',
        parentId: OTHER_ID,
        color: '#8fae7e',
      }).success,
    ).toBe(true);
    expect(
      financeCategoryCreateInputSchema.safeParse({
        name: 'Mercado',
        kind: 'transfer',
        color: '#8fae7e',
      }).success,
    ).toBe(false);
    expect(
      financeCategoryCreateInputSchema.safeParse({
        name: 'a'.repeat(LIMITS.financeCategoryName + 1),
        kind: 'expense',
        color: '#8fae7e',
      }).success,
    ).toBe(false);
    expect(financeCategoryUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(financeCategoryUpdateInputSchema.safeParse({ name: 'Casa' }).success).toBe(true);
    expect(financeCategoryUpdateInputSchema.safeParse({ revision: 2 }).success).toBe(false);
  });

  it('a exclusão aceita moveTo opcional na query (o domínio decide)', () => {
    expect(financeCategoryDeleteQuerySchema.safeParse({}).success).toBe(true);
    expect(financeCategoryDeleteQuerySchema.safeParse({ moveTo: OTHER_ID }).success).toBe(true);
    expect(financeCategoryDeleteQuerySchema.safeParse({ moveTo: 'x' }).success).toBe(false);
    expect(
      financeCategoryDeleteQuerySchema.safeParse({ moveTo: OTHER_ID, force: true }).success,
    ).toBe(false);
  });

  it('a saída é uma árvore de um nível', () => {
    expect(financeCategorySchema.safeParse({ ...category, children: [] }).success).toBe(true);
    expect(
      financeCategorySchema.safeParse({
        id: OTHER_ID,
        name: 'Alimentação',
        kind: 'expense',
        parentId: null,
        color: '#8fae7e',
        icon: null,
        position: 0,
        children: [category],
      }).success,
    ).toBe(true);
    expect(
      financeCategorySchema.safeParse({ ...category, children: [{ ...category, children: [] }] })
        .success,
    ).toBe(false);
    expect(
      financeCategoryListSchema.safeParse({
        items: Array.from({ length: LIMITS.financeCategories + 1 }, () => ({
          ...category,
          children: [],
        })),
      }).success,
    ).toBe(false);
  });

  it('a ordem recusa repetição e o teto', () => {
    expect(financeCategoryOrderInputSchema.safeParse({ ids: [ID, OTHER_ID] }).success).toBe(true);
    expect(financeCategoryOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
    expect(
      financeCategoryOrderInputSchema.safeParse({
        ids: Array.from({ length: LIMITS.financeCategories + 1 }, () => ID),
      }).success,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------
// Lançamentos
// ---------------------------------------------------------------------------------------

describe('finanças — lançamentos (2.3 e 2.4)', () => {
  const expense = {
    kind: 'expense',
    day: '2026-11-05',
    amountCents: 4_590,
    accountId: ID,
    categoryId: OTHER_ID,
    description: 'Mercado',
  };

  const income = { ...expense, kind: 'income' };

  const transfer = {
    kind: 'transfer',
    day: '2026-11-05',
    amountCents: 10_000,
    accountId: ID,
    transferAccountId: OTHER_ID,
    description: 'Para a carteira',
  };

  const adjustment = {
    kind: 'adjustment',
    day: '2026-11-30',
    amountCents: -1_200,
    accountId: ID,
    description: 'Saldo do investimento',
  };

  it('aceita receita, despesa, transferência e ajuste válidos', () => {
    expect(financeTransactionCreateInputSchema.safeParse(expense).success).toBe(true);
    expect(financeTransactionCreateInputSchema.safeParse(income).success).toBe(true);
    expect(financeTransactionCreateInputSchema.safeParse(transfer).success).toBe(true);
    expect(financeTransactionCreateInputSchema.safeParse(adjustment).success).toBe(true);
    expect(
      financeTransactionCreateInputSchema.safeParse({
        ...expense,
        installmentCount: 3,
        status: 'planned',
        autoClear: true,
        statementMonth: '2026-11',
        paymentMethod: 'credit',
        tagIds: [OTHER_ID],
      }).success,
    ).toBe(true);
  });

  it('transferência exige destino diferente e não tem categoria', () => {
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...transfer, transferAccountId: undefined })
        .success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...transfer, transferAccountId: ID }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...transfer, categoryId: OTHER_ID }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, transferAccountId: OTHER_ID })
        .success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...adjustment, transferAccountId: OTHER_ID })
        .success,
    ).toBe(false);
  });

  it('receita e despesa exigem categoria; ajuste e transferência a proíbem', () => {
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, categoryId: undefined }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...income, categoryId: undefined }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...adjustment, categoryId: OTHER_ID })
        .success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...adjustment, amountCents: 0 }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...adjustment, amountCents: 500 }).success,
    ).toBe(true);
  });

  it('só despesa é parcelada, de 2 a 48 parcelas', () => {
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, installmentCount: 2 }).success,
    ).toBe(true);
    expect(
      financeTransactionCreateInputSchema.safeParse({
        ...expense,
        installmentCount: LIMITS.financeInstallments,
      }).success,
    ).toBe(true);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, installmentCount: 1 }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, installmentCount: 49 }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...income, installmentCount: 3 }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...transfer, installmentCount: 3 }).success,
    ).toBe(false);
  });

  it('valor positivo, menos o ajuste; fração, zero e teto são recusados', () => {
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, amountCents: 0 }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, amountCents: -10 }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, amountCents: 10.5 }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({
        ...expense,
        amountCents: MONEY_MAX_CENTS + 1,
      }).success,
    ).toBe(false);
  });

  it('descrição, nota e data seguem o contrato', () => {
    expect(
      financeTransactionCreateInputSchema.safeParse({
        ...expense,
        description: 'a'.repeat(LIMITS.financeDescription + 1),
      }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, description: '   ' }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({
        ...expense,
        note: 'a'.repeat(LIMITS.financeNote),
      }).success,
    ).toBe(true);
    expect(
      financeTransactionCreateInputSchema.safeParse({
        ...expense,
        note: 'a'.repeat(LIMITS.financeNote + 1),
      }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, day: '2026-02-30' }).success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, statementMonth: '2026-13' })
        .success,
    ).toBe(false);
    expect(
      financeTransactionCreateInputSchema.safeParse({ ...expense, paymentMethod: 'cheque' })
        .success,
    ).toBe(false);
  });

  it('nenhum campo calculado entra na criação', () => {
    for (const extra of [
      { revision: 2 },
      { installmentIndex: 1 },
      { installmentGroupId: ID },
      { recurrenceId: ID },
      { occurrenceDay: '2026-11-05' },
      { importBatchId: ID },
      { attachmentCount: 1 },
      { externalId: 'x' },
    ]) {
      expect(financeTransactionCreateInputSchema.safeParse({ ...expense, ...extra }).success).toBe(
        false,
      );
    }
  });

  it('a edição exige revisão e um campo, e mantém as regras cruzadas', () => {
    expect(financeTransactionUpdateInputSchema.safeParse({ day: '2026-11-06' }).success).toBe(
      false,
    );
    expect(financeTransactionUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      financeTransactionUpdateInputSchema.safeParse({ baseRevision: 1, description: 'Feira' })
        .success,
    ).toBe(true);
    expect(
      financeTransactionUpdateInputSchema.safeParse({
        baseRevision: 1,
        kind: 'transfer',
        accountId: ID,
        transferAccountId: ID,
      }).success,
    ).toBe(false);
    expect(
      financeTransactionUpdateInputSchema.safeParse({
        baseRevision: 1,
        kind: 'income',
        installmentCount: 3,
      }).success,
    ).toBe(false);
    expect(
      financeTransactionUpdateInputSchema.safeParse({
        baseRevision: 1,
        kind: 'income',
        categoryId: null,
      }).success,
    ).toBe(false);
    expect(
      financeTransactionUpdateInputSchema.safeParse({
        baseRevision: 1,
        kind: 'transfer',
        accountId: ID,
        transferAccountId: null,
      }).success,
    ).toBe(false);
  });

  it('a consulta de lista valida o período e os filtros', () => {
    expect(
      financeTransactionListQuerySchema.parse({ from: '2026-11-01', to: '2026-11-30' }),
    ).toMatchObject({ limit: 50 });
    expect(
      financeTransactionListQuerySchema.safeParse({ from: '2026-11-30', to: '2026-11-01' }).success,
    ).toBe(false);
    expect(
      financeTransactionListQuerySchema.safeParse({
        from: '2026-11-01',
        to: '2026-11-30',
        q: 'a'.repeat(201),
      }).success,
    ).toBe(false);
    expect(
      financeTransactionListQuerySchema.safeParse({
        from: '2026-11-01',
        to: '2026-11-30',
        limit: 101,
      }).success,
    ).toBe(false);
    expect(
      financeTransactionListQuerySchema.safeParse({
        from: '2026-11-01',
        to: '2026-11-30',
        status: 'late',
      }).success,
    ).toBe(false);
    expect(
      financeTransactionListQuerySchema.safeParse({
        from: '2026-11-01',
        to: '2026-11-30',
        accountId: ID,
        categoryId: OTHER_ID,
        tagId: THIRD_ID,
        status: 'planned',
        kind: 'expense',
        q: 'mercado',
        cursor: 'abc',
      }).success,
    ).toBe(true);
  });

  it('a exportação usa os mesmos filtros, sem cursor', () => {
    expect(
      financeTransactionExportQuerySchema.safeParse({ from: '2026-11-01', to: '2026-11-30' })
        .success,
    ).toBe(true);
    expect(
      financeTransactionExportQuerySchema.safeParse({ from: '2026-11-30', to: '2026-11-01' })
        .success,
    ).toBe(false);
    expect(
      financeTransactionExportQuerySchema.safeParse({
        from: '2026-11-01',
        to: '2026-11-30',
        cursor: 'abc',
      }).success,
    ).toBe(false);
  });

  it('o escopo padrão é "one" e o clear aceita valor opcional', () => {
    expect(financeTransactionScopeQuerySchema.parse({})).toEqual({ scope: 'one' });
    expect(financeTransactionScopeQuerySchema.parse({ scope: 'following' }).scope).toBe(
      'following',
    );
    expect(financeTransactionScopeQuerySchema.safeParse({ scope: 'all' }).success).toBe(false);
    expect(financeTransactionClearInputSchema.safeParse({}).success).toBe(true);
    expect(financeTransactionClearInputSchema.safeParse({ amountCents: 4_590 }).success).toBe(true);
    expect(financeTransactionClearInputSchema.safeParse({ amountCents: 0 }).success).toBe(false);
  });

  it('a saída traz parcelas, recorrência, lote, tags e anexos', () => {
    expect(financeTransactionSchema.safeParse(transaction).success).toBe(true);
    expect(
      financeTransactionSchema.safeParse({
        ...transaction,
        installmentGroupId: ID,
        installmentIndex: 1,
        installmentCount: 3,
        recurrenceId: OTHER_ID,
        occurrenceDay: '2026-11-05',
        importBatchId: THIRD_ID,
        tagIds: [OTHER_ID],
        attachmentCount: LIMITS.financeAttachmentsPerTransaction,
      }).success,
    ).toBe(true);
    expect(financeTransactionSchema.safeParse({ ...transaction, attachmentCount: 6 }).success).toBe(
      false,
    );
    expect(
      financeTransactionSchema.safeParse({ ...transaction, installmentCount: 1 }).success,
    ).toBe(false);
    expect(financeTransactionSchema.safeParse({ ...transaction, status: 'pending' }).success).toBe(
      false,
    );
    expect(
      financeTransactionListSchema.safeParse({
        items: [transaction],
        nextCursor: null,
        totals: { incomeCents: 500_000, expenseCents: 4_590, netCents: 495_410 },
      }).success,
    ).toBe(true);
    // Os totais do filtro inteiro são obrigatórios e aceitam soma acima do teto de um valor.
    expect(
      financeTransactionListSchema.safeParse({ items: [transaction], nextCursor: null }).success,
    ).toBe(false);
    expect(
      financeTransactionListSchema.safeParse({
        items: [],
        nextCursor: null,
        totals: {
          incomeCents: Number.MAX_SAFE_INTEGER,
          expenseCents: 0,
          netCents: Number.MAX_SAFE_INTEGER,
        },
      }).success,
    ).toBe(true);
    expect(
      financeTransactionListSchema.safeParse({
        items: [],
        nextCursor: null,
        totals: { incomeCents: -1, expenseCents: 0, netCents: -1 },
      }).success,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------
// Cartão
// ---------------------------------------------------------------------------------------

describe('finanças — cartão (2.4)', () => {
  const statementItem = {
    transactionId: ID,
    day: '2026-10-20',
    description: 'Mercado',
    amountCents: 20_000,
    categoryId: OTHER_ID,
    installmentIndex: 1,
    installmentCount: 3,
  };

  it('a fatura valida itens, datas e estado', () => {
    expect(financeStatementItemSchema.safeParse(statementItem).success).toBe(true);
    expect(financeStatementSummarySchema.safeParse(statementSummary).success).toBe(true);
    expect(
      financeStatementSummarySchema.safeParse({ ...statementSummary, state: 'pending' }).success,
    ).toBe(false);
    expect(
      financeStatementSummarySchema.safeParse({ ...statementSummary, month: '2026-13' }).success,
    ).toBe(false);
    expect(
      financeStatementSummarySchema.safeParse({ ...statementSummary, dueDate: '2026-02-30' })
        .success,
    ).toBe(false);
    expect(
      financeStatementSchema.safeParse({
        ...statementSummary,
        items: [statementItem, { ...statementItem, installmentIndex: 2 }],
      }).success,
    ).toBe(true);
    expect(financeCardStatementsSchema.safeParse({ items: [statementSummary] }).success).toBe(true);
    expect(
      financeCardStatementsSchema.safeParse({
        items: Array.from({ length: LIMITS.financeStatements + 1 }, () => statementSummary),
      }).success,
    ).toBe(false);
  });

  it('a lista de faturas cobre até 24 meses', () => {
    expect(
      financeCardStatementsQuerySchema.safeParse({ from: '2025-01', to: '2026-12' }).success,
    ).toBe(true);
    expect(
      financeCardStatementsQuerySchema.safeParse({ from: '2024-12', to: '2026-12' }).success,
    ).toBe(false);
    expect(
      financeCardStatementsQuerySchema.safeParse({ from: '2026-12', to: '2026-01' }).success,
    ).toBe(false);
    expect(
      financeCardStatementsQuerySchema.safeParse({ from: '2026-00', to: '2026-01' }).success,
    ).toBe(false);
  });

  it('o pagamento exige conta, valor positivo e dia válido', () => {
    expect(
      financeStatementPayInputSchema.safeParse({
        fromAccountId: ID,
        amountCents: 30_000,
        day: '2026-11-10',
      }).success,
    ).toBe(true);
    expect(
      financeStatementPayInputSchema.safeParse({
        fromAccountId: ID,
        amountCents: 0,
        day: '2026-11-10',
      }).success,
    ).toBe(false);
    expect(
      financeStatementPayInputSchema.safeParse({
        fromAccountId: ID,
        amountCents: 1,
        day: '2026-11-31',
      }).success,
    ).toBe(false);
    expect(
      financeStatementPaymentResultSchema.safeParse({
        transaction: {
          ...transaction,
          kind: 'transfer',
          transferAccountId: OTHER_ID,
          categoryId: null,
        },
        statement: { ...statementSummary, items: [] },
      }).success,
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------
// Recorrências e assinaturas
// ---------------------------------------------------------------------------------------

describe('finanças — recorrências (2.5)', () => {
  const create = {
    kind: 'expense',
    amountCents: 150_000,
    accountId: ID,
    categoryId: OTHER_ID,
    description: 'Aluguel',
    rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
    startDay: '2026-01-05',
  };

  it('só aceita a gramática restrita da fase 2', () => {
    expect(financeRecurrenceCreateInputSchema.safeParse(create).success).toBe(true);
    for (const rrule of [
      'FREQ=DAILY',
      'FREQ=MINUTELY',
      'FREQ=WEEKLY;BYDAY=MO',
      'FREQ=MONTHLY;BYMONTHDAY=5',
      'FREQ=YEARLY;BYMONTH=1;BYMONTHDAY=5',
    ]) {
      expect(financeRecurrenceCreateInputSchema.safeParse({ ...create, rrule }).success).toBe(
        rrule === 'FREQ=DAILY' || rrule === 'FREQ=MINUTELY' ? false : true,
      );
    }
    expect(
      financeRecurrenceCreateInputSchema.safeParse({ ...create, rrule: 'RRULE:FREQ=MONTHLY' })
        .success,
    ).toBe(false);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({
        ...create,
        rrule: 'FREQ=MONTHLY;COUNT=100000',
      }).success,
    ).toBe(false);
  });

  it('mantém as regras cruzadas do lançamento', () => {
    expect(
      financeRecurrenceCreateInputSchema.safeParse({ ...create, categoryId: undefined }).success,
    ).toBe(false);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({
        ...create,
        kind: 'transfer',
        transferAccountId: undefined,
        categoryId: undefined,
      }).success,
    ).toBe(false);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({
        ...create,
        kind: 'transfer',
        transferAccountId: ID,
        categoryId: undefined,
      }).success,
    ).toBe(false);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({
        ...create,
        kind: 'adjustment',
        amountCents: 0,
        categoryId: null,
      }).success,
    ).toBe(false);
  });

  it('assiantura só vale em despesa e o fim não é antes do início', () => {
    expect(
      financeRecurrenceCreateInputSchema.safeParse({
        ...create,
        isSubscription: true,
        endDay: '2026-12-31',
      }).success,
    ).toBe(true);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({
        ...create,
        kind: 'income',
        categoryId: OTHER_ID,
        isSubscription: true,
      }).success,
    ).toBe(false);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({ ...create, endDay: '2026-01-04' }).success,
    ).toBe(false);
  });

  it('lembrete fica entre 0 e 30 dias, com padrão 2', () => {
    expect(financeRecurrenceCreateInputSchema.parse(create).remindDaysBefore).toBe(2);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({ ...create, remindDaysBefore: 0 }).success,
    ).toBe(true);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({ ...create, remindDaysBefore: 30 }).success,
    ).toBe(true);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({ ...create, remindDaysBefore: 31 }).success,
    ).toBe(false);
  });

  it('o início tem o piso de 2000-01-01', () => {
    expect(
      financeRecurrenceCreateInputSchema.safeParse({ ...create, startDay: '1999-12-31' }).success,
    ).toBe(false);
    expect(
      financeRecurrenceCreateInputSchema.safeParse({ ...create, startDay: '2026-02-30' }).success,
    ).toBe(false);
  });

  it('a edição exige revisão e um campo', () => {
    expect(financeRecurrenceUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(financeRecurrenceUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      financeRecurrenceUpdateInputSchema.safeParse({ baseRevision: 1, amountCents: 160_000 })
        .success,
    ).toBe(true);
    expect(
      financeRecurrenceUpdateInputSchema.safeParse({
        baseRevision: 1,
        startDay: '2026-03-05',
        endDay: '2026-03-01',
      }).success,
    ).toBe(false);
    expect(
      financeRecurrenceUpdateInputSchema.safeParse({ baseRevision: 1, rrule: 'FREQ=DAILY' })
        .success,
    ).toBe(false);
    expect(
      financeRecurrenceUpdateInputSchema.safeParse({ baseRevision: 1, startDay: '1999-12-31' })
        .success,
    ).toBe(false);
  });

  it('pular uma ocorrência grava o dia', () => {
    expect(financeRecurrenceSkipInputSchema.safeParse({ day: '2026-11-05' }).success).toBe(true);
    expect(financeRecurrenceSkipInputSchema.safeParse({ day: '2026-02-30' }).success).toBe(false);
    expect(financeRecurrenceSkipInputSchema.safeParse({}).success).toBe(false);
  });

  it('a saída traz pausa e as próximas ocorrências com teto', () => {
    expect(financeRecurrenceSchema.safeParse(recurrence).success).toBe(true);
    expect(financeRecurrenceSchema.safeParse({ ...recurrence, paused: true }).success).toBe(true);
    expect(
      financeRecurrenceSchema.safeParse({
        ...recurrence,
        nextOccurrences: Array.from({ length: FINANCE_NEXT_OCCURRENCES + 1 }, () => '2026-12-05'),
      }).success,
    ).toBe(false);
    expect(financeRecurrenceSchema.safeParse({ ...recurrence, remindDaysBefore: 31 }).success).toBe(
      false,
    );
    expect(financeRecurrenceListSchema.safeParse({ items: [recurrence] }).success).toBe(true);
    expect(
      financeRecurrenceListSchema.safeParse({
        items: Array.from({ length: LIMITS.financeRecurrences + 1 }, () => recurrence),
      }).success,
    ).toBe(false);
  });

  it('o painel de assinaturas tem próxima cobrança e custo anual', () => {
    const subscription = {
      recurrenceId: ID,
      description: 'Netflix',
      accountId: OTHER_ID,
      amountCents: 5_590,
      nextChargeDay: '2026-12-01',
      monthlyCents: 5_590,
      annualCents: 67_080,
    };
    expect(
      financeSubscriptionsSchema.safeParse({ items: [subscription], totalAnnualCents: 67_080 })
        .success,
    ).toBe(true);
    expect(
      financeSubscriptionsSchema.safeParse({ items: [subscription], totalAnnualCents: -1 }).success,
    ).toBe(false);
    expect(
      financeSubscriptionsSchema.safeParse({
        items: [{ ...subscription, amountCents: 0 }],
        totalAnnualCents: 0,
      }).success,
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------
// Orçamento e painéis
// ---------------------------------------------------------------------------------------

describe('finanças — orçamento (2.6)', () => {
  it('a saída do mês tem orçado, gasto, percentual e limiar', () => {
    expect(
      financeBudgetMonthSchema.safeParse({
        month: '2026-11',
        items: [budgetItem, { ...budgetItem, thresholdReached: 100, percent: 120 }],
        totalBudgetCents: 80_000,
        totalSpentCents: 96_000,
      }).success,
    ).toBe(true);
    expect(
      financeBudgetMonthSchema.safeParse({
        month: '2026-11',
        items: [{ ...budgetItem, thresholdReached: 50 }],
        totalBudgetCents: 0,
        totalSpentCents: 0,
      }).success,
    ).toBe(false);
    expect(
      financeBudgetMonthSchema.safeParse({
        month: '2026-11',
        items: [{ ...budgetItem, percent: -1 }],
        totalBudgetCents: 0,
        totalSpentCents: 0,
      }).success,
    ).toBe(false);
    expect(
      financeBudgetMonthSchema.safeParse({
        month: '2026-11',
        items: Array.from({ length: LIMITS.financeCategories + 1 }, () => budgetItem),
        totalBudgetCents: 0,
        totalSpentCents: 0,
      }).success,
    ).toBe(false);
  });

  it('o item traz o padrão vigente e o ajuste do mês além do efetivo', () => {
    expect(financeBudgetMonthItemSchema.safeParse(budgetItem).success).toBe(true);
    expect(
      financeBudgetMonthItemSchema.safeParse({
        ...budgetItem,
        budgetCents: 40_000,
        monthCents: 40_000,
      }).success,
    ).toBe(true);
    expect(
      financeBudgetMonthItemSchema.safeParse({ ...budgetItem, defaultCents: null }).success,
    ).toBe(true);
    expect(
      financeBudgetMonthItemSchema.safeParse({ ...budgetItem, defaultCents: -1 }).success,
    ).toBe(false);
    expect(financeBudgetMonthItemSchema.safeParse({ ...budgetItem, monthCents: -1 }).success).toBe(
      false,
    );
    // Os dois campos são obrigatórios na saída: a tela sempre sabe de onde vem o orçado.
    const withoutDefault: Record<string, unknown> = { ...budgetItem };
    delete withoutDefault['defaultCents'];
    expect(financeBudgetMonthItemSchema.safeParse(withoutDefault).success).toBe(false);
  });

  it('o padrão exige valor não negativo e mês inicial', () => {
    expect(
      financeBudgetDefaultInputSchema.safeParse({ amountCents: 80_000, startMonth: '2026-01' })
        .success,
    ).toBe(true);
    expect(
      financeBudgetDefaultInputSchema.safeParse({ amountCents: 0, startMonth: '2026-01' }).success,
    ).toBe(true);
    expect(
      financeBudgetDefaultInputSchema.safeParse({ amountCents: -1, startMonth: '2026-01' }).success,
    ).toBe(false);
    expect(
      financeBudgetDefaultInputSchema.safeParse({ amountCents: 1, startMonth: '2026-13' }).success,
    ).toBe(false);
  });

  it('o ajuste do mês aceita nulo para remover e recusa negativo', () => {
    expect(financeBudgetMonthInputSchema.safeParse({ amountCents: null }).success).toBe(true);
    expect(financeBudgetMonthInputSchema.safeParse({ amountCents: 0 }).success).toBe(true);
    expect(financeBudgetMonthInputSchema.safeParse({ amountCents: -1 }).success).toBe(false);
    expect(financeBudgetMonthInputSchema.safeParse({}).success).toBe(false);
  });
});

describe('finanças — painéis (2.8 e 6.4)', () => {
  it('gastos por categoria pedem um mês válido', () => {
    expect(financeCategoriesReportQuerySchema.safeParse({ month: '2026-11' }).success).toBe(true);
    expect(financeCategoriesReportQuerySchema.safeParse({ month: '2026-13' }).success).toBe(false);
    expect(financeCategoriesReportQuerySchema.safeParse({}).success).toBe(false);
  });

  it('receita × despesa cobre até 12 meses, padrão 12', () => {
    expect(financeIncomeExpenseQuerySchema.parse({})).toEqual({ months: 12 });
    expect(financeIncomeExpenseQuerySchema.safeParse({ months: 1 }).success).toBe(true);
    expect(financeIncomeExpenseQuerySchema.safeParse({ months: 13 }).success).toBe(false);
  });

  it('os números da query são lidos como texto no contrato (REV-5-20)', () => {
    // O fio sempre entrega texto (`?months=6`); a coerção e os limites são do contrato, e a
    // rota não mantém cópia própria (REV-5-20).
    expect(financeIncomeExpenseQuerySchema.parse({ months: '6' })).toEqual({ months: 6 });
    expect(financeIncomeExpenseQuerySchema.safeParse({ months: '13' }).success).toBe(false);
    expect(financeIncomeExpenseQuerySchema.safeParse({ months: 'seis' }).success).toBe(false);
    expect(
      financeTopExpensesQuerySchema.parse({
        from: '2026-11-01',
        to: '2026-11-30',
        limit: '5',
      }),
    ).toMatchObject({ limit: 5 });
    expect(
      financeTopExpensesQuerySchema.safeParse({
        from: '2026-11-01',
        to: '2026-11-30',
        limit: '11',
      }).success,
    ).toBe(false);
  });

  it('patrimônio cobre até 60 meses e recusa janela invertida', () => {
    expect(financeNetWorthQuerySchema.safeParse({ from: '2021-01', to: '2025-12' }).success).toBe(
      true,
    );
    expect(financeNetWorthQuerySchema.safeParse({ from: '2020-12', to: '2025-12' }).success).toBe(
      false,
    );
    expect(financeNetWorthQuerySchema.safeParse({ from: '2025-12', to: '2021-01' }).success).toBe(
      false,
    );
  });

  it('os maiores gastos têm teto de 10 e período coerente', () => {
    expect(
      financeTopExpensesQuerySchema.parse({ from: '2026-11-01', to: '2026-11-30' }),
    ).toMatchObject({ limit: 10 });
    expect(
      financeTopExpensesQuerySchema.safeParse({
        from: '2026-11-01',
        to: '2026-11-30',
        limit: 11,
      }).success,
    ).toBe(false);
    expect(
      financeTopExpensesQuerySchema.safeParse({ from: '2026-11-30', to: '2026-11-01' }).success,
    ).toBe(false);
  });

  it('o fluxo de caixa cobre até 365 dias, padrão 90 quando ausente', () => {
    expect(financeCashFlowQuerySchema.safeParse({}).success).toBe(true);
    expect(
      financeCashFlowQuerySchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success,
    ).toBe(true);
    expect(
      financeCashFlowQuerySchema.safeParse({ from: '2026-01-01', to: '2027-01-01' }).success,
    ).toBe(false);
    expect(financeCashFlowQuerySchema.safeParse({ from: '2026-01-01' }).success).toBe(false);
    expect(financeCashFlowQuerySchema.safeParse({ to: '2026-01-01' }).success).toBe(false);
    expect(
      financeCashFlowQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success,
    ).toBe(false);
  });

  it('a projeção e a visão geral aceitam o mês opcional', () => {
    expect(financeOverviewQuerySchema.safeParse({}).success).toBe(true);
    expect(financeOverviewQuerySchema.safeParse({ month: '2026-11' }).success).toBe(true);
    expect(financeOverviewQuerySchema.safeParse({ month: '2026-00' }).success).toBe(false);
  });

  it('a visão geral reúne saldos, orçamento, vencimentos e faturas', () => {
    const overview = {
      today: '2026-11-18',
      month: '2026-11',
      netWorthCents: 155_410,
      accounts: [account, cardAccount],
      incomeCents: 500_000,
      expenseCents: 96_000,
      budgets: [budgetItem],
      upcomingBills: [
        {
          day: '2026-11-20',
          description: 'Aluguel',
          amountCents: 150_000,
          accountId: ID,
          kind: 'expense',
        },
      ],
      statements: [{ ...statementSummary, accountId: ID, accountName: 'Visa' }],
    };
    expect(financeOverviewSchema.safeParse(overview).success).toBe(true);
    // A fatura da visão geral leva o cartão dono junto (7.1).
    expect(
      financeOverviewStatementSchema.safeParse({
        ...statementSummary,
        accountId: ID,
        accountName: 'Visa',
      }).success,
    ).toBe(true);
    expect(
      financeOverviewStatementSchema.safeParse({ ...statementSummary, accountId: ID }).success,
    ).toBe(false);
    expect(
      financeOverviewSchema.safeParse({
        ...overview,
        statements: [statementSummary],
      }).success,
    ).toBe(false);
    expect(
      financeOverviewSchema.safeParse({
        ...overview,
        upcomingBills: Array.from({ length: FINANCE_OVERVIEW_BILLS + 1 }, () => ({
          day: '2026-11-20',
          description: 'Aluguel',
          amountCents: 1,
          accountId: ID,
          kind: 'expense',
        })),
      }).success,
    ).toBe(false);
    expect(
      financeOverviewSchema.safeParse({
        ...overview,
        upcomingBills: [{ ...overview.upcomingBills[0], amountCents: 0 }],
      }).success,
    ).toBe(false);
  });
});

/*
 * SEG-5-03: saldo, patrimônio, gasto e total de relatório são **somas**, e a régua delas é o
 * inteiro seguro (2.1 e 6.6), não o teto de um valor isolado. Duas parcelas do teto já passam
 * de `MONEY_MAX_CENTS`; com o schema antigo o servidor respondia 200 e o cliente recusava o
 * corpo inteiro ("formato inesperado").
 */
describe('finanças — tetos de soma na saída (SEG-5-03)', () => {
  const aboveValueCeiling = 2 * MONEY_MAX_CENTS;
  const aboveSafeInteger = Number.MAX_SAFE_INTEGER + 1;

  it('os schemas de agregado aceitam acima do teto por valor e recusam acima do inteiro seguro', () => {
    expect(aggregateCentsSchema.safeParse(aboveValueCeiling).success).toBe(true);
    expect(aggregateCentsSchema.safeParse(-aboveValueCeiling).success).toBe(true);
    expect(aggregateCentsSchema.safeParse(Number.MAX_SAFE_INTEGER).success).toBe(true);
    expect(aggregateCentsSchema.safeParse(aboveSafeInteger).success).toBe(false);
    expect(nonNegativeAggregateCentsSchema.safeParse(aboveValueCeiling).success).toBe(true);
    expect(nonNegativeAggregateCentsSchema.safeParse(-1).success).toBe(false);
    expect(nonNegativeAggregateCentsSchema.safeParse(aboveSafeInteger).success).toBe(false);
  });

  it('a conta aceita saldo, dívida e disponível de soma', () => {
    expect(
      financeAccountSchema.safeParse({ ...account, balanceCents: aboveValueCeiling }).success,
    ).toBe(true);
    expect(
      financeAccountSchema.safeParse({ ...account, balanceCents: aboveSafeInteger }).success,
    ).toBe(false);
    expect(
      financeAccountSchema.safeParse({
        ...cardAccount,
        debtCents: aboveValueCeiling,
        availableCents: -aboveValueCeiling,
      }).success,
    ).toBe(true);
  });

  it('fatura, assinaturas e orçamento aceitam totais de soma', () => {
    expect(
      financeStatementSummarySchema.safeParse({
        ...statementSummary,
        totalCents: aboveValueCeiling,
        paidCents: aboveValueCeiling,
      }).success,
    ).toBe(true);
    expect(
      financeSubscriptionsSchema.safeParse({
        items: [
          {
            recurrenceId: ID,
            description: 'Netflix',
            accountId: ID,
            amountCents: 3_000,
            nextChargeDay: '2026-11-20',
            monthlyCents: aboveValueCeiling,
            annualCents: aboveValueCeiling,
          },
        ],
        totalAnnualCents: aboveValueCeiling,
      }).success,
    ).toBe(true);
    expect(
      financeBudgetMonthSchema.safeParse({
        month: '2026-11',
        items: [{ ...budgetItem, spentCents: aboveValueCeiling }],
        totalBudgetCents: aboveValueCeiling,
        totalSpentCents: aboveValueCeiling,
      }).success,
    ).toBe(true);
    // A entrada continua com o teto por valor: o agregado é só da saída.
    expect(
      financeBudgetDefaultInputSchema.safeParse({
        amountCents: MONEY_MAX_CENTS + 1,
        startMonth: '2026-11',
      }).success,
    ).toBe(false);
  });

  it('os painéis aceitam patrimônio, gasto e totais de soma', () => {
    expect(
      financeCategoriesReportSchema.safeParse({
        month: '2026-11',
        totalCents: aboveValueCeiling,
        items: [
          {
            categoryId: OTHER_ID,
            categoryName: 'Alimentação',
            totalCents: aboveValueCeiling,
            percent: 100,
            children: [{ categoryId: ID, categoryName: 'Mercado', totalCents: aboveValueCeiling }],
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      financeIncomeExpensePointSchema.safeParse({
        month: '2026-11',
        incomeCents: aboveValueCeiling,
        expenseCents: aboveValueCeiling,
        netCents: aboveValueCeiling,
      }).success,
    ).toBe(true);
    expect(
      financeNetWorthPointSchema.safeParse({ month: '2026-11', balanceCents: aboveValueCeiling })
        .success,
    ).toBe(true);
    expect(
      financeMonthProjectionSchema.safeParse({
        month: '2026-11',
        today: '2026-11-18',
        incomeCents: aboveValueCeiling,
        expenseCents: aboveValueCeiling,
        plannedIncomeCents: aboveValueCeiling,
        plannedExpenseCents: aboveValueCeiling,
        variableExpenseCents: aboveValueCeiling,
        projectedExpenseCents: aboveValueCeiling,
        projectedBalanceCents: aboveValueCeiling,
      }).success,
    ).toBe(true);
    expect(
      financeCashFlowReportSchema.safeParse({
        from: '2026-11-01',
        to: '2026-11-30',
        initialBalanceCents: aboveValueCeiling,
        items: [
          {
            day: '2026-11-01',
            balanceCents: aboveValueCeiling,
            inflowCents: aboveValueCeiling,
            outflowCents: aboveValueCeiling,
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      financeOverviewSchema.safeParse({
        today: '2026-11-18',
        month: '2026-11',
        netWorthCents: aboveValueCeiling,
        accounts: [{ ...account, balanceCents: aboveValueCeiling }],
        incomeCents: aboveValueCeiling,
        expenseCents: aboveValueCeiling,
        budgets: [budgetItem],
        upcomingBills: [],
        statements: [],
      }).success,
    ).toBe(true);
  });
});
