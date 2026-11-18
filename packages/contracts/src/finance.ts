import { z } from 'zod';
import {
  colorSchema,
  cursorSchema,
  daySchema,
  idSchema,
  LIMITS,
  MIN_START_DAY,
  monthSchema,
  pageLimitSchema,
  pageSchema,
  singleLineText,
  timestampSchema,
} from './common.ts';
import { rruleInputSchema } from './events.ts';

/**
 * Finanças (contrato da fase 5, seções 2.1 a 2.9, 3.1, 5 e 6).
 *
 * Dinheiro é **inteiro em centavos** (2.1): nenhum schema aceita fração, e o teto de módulo é
 * `MONEY_MAX_CENTS`. Divisão de parcelas, médias e projeções é do domínio, com a regra de
 * arredondamento escrita. Nenhum campo calculado — saldo, dívida, disponível, estado de fatura,
 * progresso de orçamento, `revision` de saída — entra pela porta da frente: a entrada é
 * estrita e o cálculo vive só na saída.
 *
 * Uma conta `credit_card` tem `closingDay` e `dueDay` (1–28, pergunta 3) e limite opcional; o
 * saldo dela é a dívida (negativa). A fatura é identificada pelo mês do vencimento
 * (`AAAA-MM`) e o extrato traz as datas de fechamento e vencimento já calculadas pelo domínio.
 */

// ---------------------------------------------------------------------------------------
// Listas fechadas (2.2 a 2.5)
// ---------------------------------------------------------------------------------------

export const FINANCE_ACCOUNT_KINDS = [
  'checking',
  'savings',
  'cash',
  'investment',
  'credit_card',
] as const;
export const financeAccountKindSchema = z.enum(FINANCE_ACCOUNT_KINDS);
export type FinanceAccountKind = z.infer<typeof financeAccountKindSchema>;

export const FINANCE_TRANSACTION_KINDS = ['income', 'expense', 'transfer', 'adjustment'] as const;
export const financeTransactionKindSchema = z.enum(FINANCE_TRANSACTION_KINDS);
export type FinanceTransactionKind = z.infer<typeof financeTransactionKindSchema>;

/** Categoria é de receita ou de despesa (2.3); não existe categoria neutra. */
export const FINANCE_CATEGORY_KINDS = ['income', 'expense'] as const;
export const financeCategoryKindSchema = z.enum(FINANCE_CATEGORY_KINDS);
export type FinanceCategoryKind = z.infer<typeof financeCategoryKindSchema>;

export const FINANCE_PAYMENT_METHODS = [
  'pix',
  'debit',
  'credit',
  'cash',
  'boleto',
  'transfer',
  'other',
] as const;
export const financePaymentMethodSchema = z.enum(FINANCE_PAYMENT_METHODS);
export type FinancePaymentMethod = z.infer<typeof financePaymentMethodSchema>;

/** Efetivado entra no saldo; previsto só na projeção (2.3 e 2.5). */
export const FINANCE_STATUSES = ['cleared', 'planned'] as const;
export const financeStatusSchema = z.enum(FINANCE_STATUSES);
export type FinanceStatus = z.infer<typeof financeStatusSchema>;

/** Estado da fatura, calculado na leitura (2.4). */
export const FINANCE_STATEMENT_STATES = ['open', 'closed', 'paid', 'partial', 'overdue'] as const;
export const financeStatementStateSchema = z.enum(FINANCE_STATEMENT_STATES);
export type FinanceStatementState = z.infer<typeof financeStatementStateSchema>;

/** Escopo de edição ou exclusão de uma parcela/ocorrência (2.4). */
export const FINANCE_EDIT_SCOPES = ['one', 'following'] as const;
export const financeEditScopeSchema = z.enum(FINANCE_EDIT_SCOPES);
export type FinanceEditScope = z.infer<typeof financeEditScopeSchema>;

/** Duplicidade detectada na prévia da importação (2.9). */
export const FINANCE_DUPLICATE_STATES = ['none', 'certain', 'probable'] as const;
export const financeDuplicateStateSchema = z.enum(FINANCE_DUPLICATE_STATES);
export type FinanceDuplicateState = z.infer<typeof financeDuplicateStateSchema>;

// ---------------------------------------------------------------------------------------
// Dinheiro (2.1 e 6.1)
// ---------------------------------------------------------------------------------------

/**
 * Teto por valor: R$ 999.999.999,99. Somas ficam em `Number.isSafeInteger` e são conferidas
 * pelo domínio; aqui só se recusa o valor isolado fora do teto.
 */
export const MONEY_MAX_CENTS = 99_999_999_999;

const MONEY_MAX_MESSAGE = `Use no máximo ${String(MONEY_MAX_CENTS)} centavos.`;
const MONEY_MIN_MESSAGE = `Use no mínimo ${String(-MONEY_MAX_CENTS)} centavos.`;

/**
 * Centavos com sinal, em módulo até o teto. `z.int()` recusa fração, `NaN` e `Infinity`;
 * texto de valor só chega aqui depois do `parseBrl` do domínio (2.1).
 */
export const centsSchema = z
  .int()
  .min(-MONEY_MAX_CENTS, MONEY_MIN_MESSAGE)
  .max(MONEY_MAX_CENTS, MONEY_MAX_MESSAGE);

/** Valor de receita, despesa e transferência: sempre positivo (2.3). */
export const positiveCentsSchema = z
  .int()
  .min(1, 'O valor precisa ser maior que zero.')
  .max(MONEY_MAX_CENTS, MONEY_MAX_MESSAGE);

/** Limite de cartão e orçamento: zero é válido (2.4 e 2.6). */
export const nonNegativeCentsSchema = z
  .int()
  .min(0, 'O valor não pode ser negativo.')
  .max(MONEY_MAX_CENTS, MONEY_MAX_MESSAGE);

/** Ajuste de saldo: tem sinal, mas nunca é zero (2.2). */
export const adjustmentCentsSchema = centsSchema.refine(
  (value) => value !== 0,
  'O ajuste precisa ser diferente de zero.',
);

/**
 * Teto de uma **soma** (2.1 e 6.6): `Number.MAX_SAFE_INTEGER`. Um valor isolado nunca passa
 * de `MONEY_MAX_CENTS`, mas saldo, patrimônio, gasto e total de relatório são agregados
 * (2.2, 2.4, 2.6 e 2.8) e podem somar várias parcelas do teto; a régua deles é o inteiro
 * seguro, nunca o teto por valor — senão o cliente recusaria o corpo inteiro da resposta.
 */
export const AGGREGATE_MAX_CENTS = Number.MAX_SAFE_INTEGER;

const AGGREGATE_MAX_MESSAGE = 'A soma passou do limite seguro de centavos.';

/** Agregado com sinal (saldo, patrimônio, líquido): até o inteiro seguro. */
export const aggregateCentsSchema = z
  .int()
  .min(-AGGREGATE_MAX_CENTS, AGGREGATE_MAX_MESSAGE)
  .max(AGGREGATE_MAX_CENTS, AGGREGATE_MAX_MESSAGE);

/** Agregado sem sinal (gasto, receita, dívida, total): zero até o inteiro seguro. */
export const nonNegativeAggregateCentsSchema = z
  .int()
  .min(0, 'O valor não pode ser negativo.')
  .max(AGGREGATE_MAX_CENTS, AGGREGATE_MAX_MESSAGE);

// ---------------------------------------------------------------------------------------
// Texto, ícone e colunas do CSV (2.3, 2.9 e 6.1)
// ---------------------------------------------------------------------------------------

const revisionSchema = z.int().min(1);
const positionSchema = z.int().min(0).max(100_000);

const financeAccountNameSchema = singleLineText(LIMITS.financeAccountName);
const financeCategoryNameSchema = singleLineText(LIMITS.financeCategoryName);
const financeDescriptionSchema = singleLineText(LIMITS.financeDescription);

/** Nota do lançamento aceita quebras de linha; o resto dos controles é recusado (6.1). */
function multilineText(max: number) {
  return z
    .string()
    .max(max, `Use no máximo ${String(max)} caracteres.`)
    .refine(
      (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
      'Caracteres de controle não são aceitos.',
    );
}

const financeNoteSchema = multilineText(LIMITS.financeNote);

const ICON_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const GRAPHEME_SEGMENTER = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

function isEmoji(value: string): boolean {
  if ([...GRAPHEME_SEGMENTER.segment(value)].length !== 1) {
    return false;
  }
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value);
}

/**
 * Cor inicial de conta e categoria quando a entrada não traz uma (`#RRGGBB`).
 *
 * A cor é **dado** do item, não estilo de tela: o formulário não oferece paleta nesta fase e
 * o servidor grava este tom da área de Finanças. Ficar no contrato evita que o front carregue
 * um literal de cor e permite ao serviço aplicar o mesmo padrão em conta e categoria.
 */
export const DEFAULT_FINANCE_COLOR = '#7f9c84';

/** Ícone de conta ou categoria: emoji ou nome do design system, nunca URL (6.1). */
function isFinanceIcon(value: string): boolean {
  if (value.length === 0 || value.length > LIMITS.iconName) {
    return false;
  }
  return ICON_NAME_PATTERN.test(value) || isEmoji(value);
}

const financeIconSchema = z
  .string()
  .refine(isFinanceIcon, 'Ícone inválido: use um emoji ou um nome de ícone.');

/** Dia de fechamento e de vencimento do cartão: 1 a 28 (pergunta 3). */
const statementDaySchema = z.int().min(1).max(28);

/** Índice de coluna do extrato: generoso para planilhas com colunas vazias à esquerda. */
const csvColumnSchema = z.int().min(0).max(200);

export const FINANCE_CSV_SEPARATORS = [',', ';', '\t'] as const;
export const financeCsvSeparatorSchema = z.enum(FINANCE_CSV_SEPARATORS);
export type FinanceCsvSeparator = z.infer<typeof financeCsvSeparatorSchema>;

export const FINANCE_CSV_DECIMALS = ['comma', 'dot'] as const;
export const financeCsvDecimalSchema = z.enum(FINANCE_CSV_DECIMALS);
export type FinanceCsvDecimal = z.infer<typeof financeCsvDecimalSchema>;

export const FINANCE_CSV_DATE_FORMATS = ['DD/MM/AAAA', 'AAAA-MM-DD'] as const;
export const financeCsvDateFormatSchema = z.enum(FINANCE_CSV_DATE_FORMATS);
export type FinanceCsvDateFormat = z.infer<typeof financeCsvDateFormatSchema>;

/**
 * Mapeamento do extrato CSV, salvo por conta (2.9). Fechado: só as chaves listadas, com
 * separador e decimal detectados, data em `DD/MM/AAAA` ou `AAAA-MM-DD`, e **ou** a coluna de
 * valor **ou** o par débito e crédito — nunca os dois caminhos. `headerRows` são as linhas de
 * cabeçalho a pular (0 a 20).
 */
export const financeCsvMappingSchema = z
  .strictObject({
    separator: financeCsvSeparatorSchema,
    decimal: financeCsvDecimalSchema,
    dateFormat: financeCsvDateFormatSchema,
    headerRows: z.int().min(0).max(20),
    dateColumn: csvColumnSchema,
    descriptionColumn: csvColumnSchema,
    amountColumn: csvColumnSchema.nullable().optional(),
    debitColumn: csvColumnSchema.nullable().optional(),
    creditColumn: csvColumnSchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    const hasAmount = value.amountColumn !== undefined && value.amountColumn !== null;
    const hasDebit = value.debitColumn !== undefined && value.debitColumn !== null;
    const hasCredit = value.creditColumn !== undefined && value.creditColumn !== null;

    if (hasAmount === (hasDebit || hasCredit)) {
      ctx.addIssue({
        code: 'custom',
        path: ['amountColumn'],
        message: 'Escolha a coluna de valor ou o par débito e crédito, não os dois.',
      });
    }
    if (!hasAmount && hasDebit !== hasCredit) {
      ctx.addIssue({
        code: 'custom',
        path: ['debitColumn'],
        message: 'Informe as colunas de débito e crédito juntas.',
      });
    }

    const valueColumns = [value.amountColumn, value.debitColumn, value.creditColumn].filter(
      (column): column is number => column !== undefined && column !== null,
    );
    if (new Set(valueColumns).size !== valueColumns.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['amountColumn'],
        message: 'As colunas de valor precisam ser diferentes entre si.',
      });
    }
    for (const column of valueColumns) {
      if (column === value.dateColumn || column === value.descriptionColumn) {
        ctx.addIssue({
          code: 'custom',
          path: ['amountColumn'],
          message: 'As colunas de valor precisam ser diferentes de data e descrição.',
        });
      }
    }
    if (value.dateColumn === value.descriptionColumn) {
      ctx.addIssue({
        code: 'custom',
        path: ['descriptionColumn'],
        message: 'As colunas de data e descrição precisam ser diferentes.',
      });
    }
  });
export type FinanceCsvMapping = z.infer<typeof financeCsvMappingSchema>;

// ---------------------------------------------------------------------------------------
// Contas (2.2)
// ---------------------------------------------------------------------------------------

/** Conta como a API devolve, com o saldo calculado na leitura. */
export const financeAccountSchema = z.object({
  id: idSchema,
  name: z.string(),
  kind: financeAccountKindSchema,
  openingBalanceCents: centsSchema,
  openingDay: daySchema,
  /** Saldo do dia: inicial + lançamentos efetivados. No cartão, é a dívida (negativa). */
  balanceCents: aggregateCentsSchema,
  color: colorSchema,
  icon: z.string().nullable(),
  /** Só no cartão: dia do fechamento, 1 a 28 (2.4). */
  closingDay: z.int().min(1).max(28).nullable(),
  /** Só no cartão: dia do vencimento, 1 a 28 (2.4). */
  dueDay: z.int().min(1).max(28).nullable(),
  /** Só no cartão: limite opcional; `null` = sem limite. */
  creditLimitCents: nonNegativeCentsSchema.nullable(),
  /** Só no cartão: dívida total, parcelas futuras incluídas (2.4). */
  debtCents: nonNegativeAggregateCentsSchema.nullable(),
  /** Só no cartão: limite menos dívida; `null` quando não há limite. */
  availableCents: aggregateCentsSchema.nullable(),
  /** Mapeamento do último extrato importado, lembrado por conta (2.9). */
  csvMapping: financeCsvMappingSchema.nullable(),
  archivedAt: timestampSchema.nullable(),
  pageId: idSchema.nullable(),
  position: z.int(),
  revision: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type FinanceAccount = z.infer<typeof financeAccountSchema>;

/** `GET /finance/accounts`: lista curta, com as arquivadas quando pedidas (6.4). */
export const financeAccountListSchema = z.object({
  items: z.array(financeAccountSchema).max(LIMITS.financeAccounts),
});
export type FinanceAccountList = z.infer<typeof financeAccountListSchema>;

export const financeAccountListQuerySchema = z.strictObject({
  archived: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .transform((value) => value === true || value === 'true' || value === '1')
    .default(false),
});
export type FinanceAccountListQuery = z.infer<typeof financeAccountListQuerySchema>;

interface AccountCrossFields {
  readonly kind?: FinanceAccountKind | undefined;
  readonly openingBalanceCents?: number | undefined;
  readonly closingDay?: number | null | undefined;
  readonly dueDay?: number | null | undefined;
  readonly creditLimitCents?: number | null | undefined;
}

function isFilled(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/**
 * Regras cruzadas da conta (2.2 e 2.4). Na criação o tipo inteiro é conhecido; na edição só o
 * que veio no patch é conferido, e a coerência com o que já está gravado fica com o serviço.
 */
function accountIssues(value: AccountCrossFields, creating: boolean): string[] {
  const issues: string[] = [];

  if (value.kind === 'credit_card') {
    if (creating) {
      if (!isFilled(value.closingDay)) {
        issues.push('Cartão de crédito exige o dia de fechamento.');
      }
      if (!isFilled(value.dueDay)) {
        issues.push('Cartão de crédito exige o dia de vencimento.');
      }
    } else if (isFilled(value.closingDay) !== isFilled(value.dueDay)) {
      issues.push('Informe o fechamento e o vencimento juntos.');
    }
    if (value.openingBalanceCents !== undefined && value.openingBalanceCents > 0) {
      issues.push('O saldo inicial do cartão não pode ser positivo.');
    }
  } else if (value.kind !== undefined) {
    if (isFilled(value.closingDay)) {
      issues.push('Só cartão de crédito tem dia de fechamento.');
    }
    if (isFilled(value.dueDay)) {
      issues.push('Só cartão de crédito tem dia de vencimento.');
    }
    if (isFilled(value.creditLimitCents)) {
      issues.push('Só cartão de crédito tem limite.');
    }
  }

  return issues;
}

function addIssues(ctx: z.RefinementCtx, issues: readonly string[]): void {
  for (const message of issues) {
    ctx.addIssue({ code: 'custom', message });
  }
}

function requireSomeField(value: Record<string, unknown>, ctx: z.RefinementCtx): void {
  const fields: Record<string, unknown> = { ...value };
  delete fields['baseRevision'];
  if (Object.keys(fields).length === 0) {
    ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
  }
}

export const financeAccountCreateInputSchema = z
  .strictObject({
    name: financeAccountNameSchema,
    kind: financeAccountKindSchema,
    openingBalanceCents: centsSchema,
    openingDay: daySchema,
    /** Ausente = `DEFAULT_FINANCE_COLOR`, aplicado pelo serviço (2.2). */
    color: colorSchema.optional(),
    icon: financeIconSchema.nullable().optional(),
    /** Só cartão: 1 a 28 (2.4). */
    closingDay: statementDaySchema.nullable().optional(),
    /** Só cartão: 1 a 28 (2.4). */
    dueDay: statementDaySchema.nullable().optional(),
    /** Só cartão: limite opcional, ≥ 0 (2.4). */
    creditLimitCents: nonNegativeCentsSchema.nullable().optional(),
    csvMapping: financeCsvMappingSchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    addIssues(ctx, accountIssues(value, true));
  });
export type FinanceAccountCreateInput = z.infer<typeof financeAccountCreateInputSchema>;

export const financeAccountUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: financeAccountNameSchema.optional(),
    kind: financeAccountKindSchema.optional(),
    openingBalanceCents: centsSchema.optional(),
    openingDay: daySchema.optional(),
    color: colorSchema.optional(),
    icon: financeIconSchema.nullable().optional(),
    closingDay: statementDaySchema.nullable().optional(),
    dueDay: statementDaySchema.nullable().optional(),
    creditLimitCents: nonNegativeCentsSchema.nullable().optional(),
    csvMapping: financeCsvMappingSchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    requireSomeField(value, ctx);
    addIssues(ctx, accountIssues(value, false));
  });
export type FinanceAccountUpdateInput = z.infer<typeof financeAccountUpdateInputSchema>;

/** `POST /finance/accounts/:id/adjust`: diferença vira lançamento de ajuste (2.2). */
export const financeAccountAdjustInputSchema = z.strictObject({
  day: daySchema,
  targetBalanceCents: centsSchema,
});
export type FinanceAccountAdjustInput = z.infer<typeof financeAccountAdjustInputSchema>;

/** `PUT /finance/accounts/order`: todas as contas vivas, na nova ordem (5). */
export const financeAccountOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.financeAccounts)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem contas repetidas.'),
});
export type FinanceAccountOrderInput = z.infer<typeof financeAccountOrderInputSchema>;

// ---------------------------------------------------------------------------------------
// Categorias (2.3)
// ---------------------------------------------------------------------------------------

/** Categoria filha, sem netos: a árvore tem só um nível (2.3). */
export const financeCategoryChildSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  kind: financeCategoryKindSchema,
  parentId: idSchema.nullable(),
  color: colorSchema,
  icon: z.string().nullable(),
  position: z.int(),
});
export type FinanceCategoryChild = z.infer<typeof financeCategoryChildSchema>;

/** Categoria como a API devolve, já com as filhas (árvore de um nível). */
export const financeCategorySchema = financeCategoryChildSchema.extend({
  children: z.array(financeCategoryChildSchema).max(LIMITS.financeCategories),
});
export type FinanceCategory = z.infer<typeof financeCategorySchema>;

export const financeCategoryListSchema = z.object({
  items: z.array(financeCategorySchema).max(LIMITS.financeCategories),
});
export type FinanceCategoryList = z.infer<typeof financeCategoryListSchema>;

export const financeCategoryCreateInputSchema = z.strictObject({
  name: financeCategoryNameSchema,
  kind: financeCategoryKindSchema,
  /** Nulo ou ausente = categoria mãe; o serviço confere a profundidade de um nível. */
  parentId: idSchema.nullable().optional(),
  /** Ausente = `DEFAULT_FINANCE_COLOR`, aplicado pelo serviço (2.3). */
  color: colorSchema.optional(),
  icon: financeIconSchema.nullable().optional(),
  position: positionSchema.optional(),
});
export type FinanceCategoryCreateInput = z.infer<typeof financeCategoryCreateInputSchema>;

/**
 * Categoria não tem `revision` na tabela (3.1): a edição não pede `baseRevision`, e a
 * conferência de concorrência fica com o serviço, que vê a linha inteira.
 */
export const financeCategoryUpdateInputSchema = z
  .strictObject({
    name: financeCategoryNameSchema.optional(),
    kind: financeCategoryKindSchema.optional(),
    parentId: idSchema.nullable().optional(),
    color: colorSchema.optional(),
    icon: financeIconSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type FinanceCategoryUpdateInput = z.infer<typeof financeCategoryUpdateInputSchema>;

/**
 * `DELETE /finance/categories/:id?moveTo=`: o domínio decide quando `moveTo` é obrigatório
 * (categoria com lançamentos), porque só ele conhece o uso da categoria.
 */
export const financeCategoryDeleteQuerySchema = z.strictObject({
  moveTo: idSchema.optional(),
});
export type FinanceCategoryDeleteQuery = z.infer<typeof financeCategoryDeleteQuerySchema>;

/** `PUT /finance/categories/order`: todas as categorias vivas, na nova ordem (5). */
export const financeCategoryOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.financeCategories)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem categorias repetidas.'),
});
export type FinanceCategoryOrderInput = z.infer<typeof financeCategoryOrderInputSchema>;

// ---------------------------------------------------------------------------------------
// Lançamentos (2.3)
// ---------------------------------------------------------------------------------------

/** Lançamento como a API devolve. */
export const financeTransactionSchema = z.object({
  id: idSchema,
  kind: financeTransactionKindSchema,
  day: daySchema,
  /** Positivo, menos em `adjustment`, que tem sinal e nunca é zero (2.3). */
  amountCents: centsSchema,
  accountId: idSchema,
  /** Só em transferência, sempre diferente da origem (2.3). */
  transferAccountId: idSchema.nullable(),
  /** Obrigatória em receita e despesa; proibida em transferência e ajuste (2.3). */
  categoryId: idSchema.nullable(),
  description: z.string(),
  note: z.string().nullable(),
  paymentMethod: financePaymentMethodSchema.nullable(),
  status: financeStatusSchema,
  /** Mês da fatura (`AAAA-MM`), calculado na escrita e visível na leitura (2.4). */
  statementMonth: monthSchema.nullable(),
  installmentGroupId: idSchema.nullable(),
  installmentIndex: z.int().min(1).max(LIMITS.financeInstallments).nullable(),
  installmentCount: z.int().min(2).max(LIMITS.financeInstallments).nullable(),
  recurrenceId: idSchema.nullable(),
  occurrenceDay: daySchema.nullable(),
  importBatchId: idSchema.nullable(),
  autoClear: z.boolean(),
  pageId: idSchema.nullable(),
  revision: z.int(),
  tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity),
  attachmentCount: z.int().min(0).max(LIMITS.financeAttachmentsPerTransaction),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type FinanceTransaction = z.infer<typeof financeTransactionSchema>;

/**
 * Totais do **filtro inteiro** da lista (contrato da fase 5, seção 7.1): receita menos
 * despesa, sem transferência nem ajuste, agregados no SQL sobre todos os lançamentos que
 * casam com o filtro — não só a página carregada. A soma pode passar do teto de um valor
 * isolado, por isso a régua aqui é o inteiro seguro, e não `MONEY_MAX_CENTS` (2.1 e 6.6).
 */
export const financeTransactionTotalsSchema = z.object({
  incomeCents: nonNegativeAggregateCentsSchema,
  expenseCents: nonNegativeAggregateCentsSchema,
  netCents: aggregateCentsSchema,
});
export type FinanceTransactionTotals = z.infer<typeof financeTransactionTotalsSchema>;

/** `GET /finance/transactions`: página por cursor, com os filtros do contrato (5). */
export const financeTransactionListSchema = pageSchema(financeTransactionSchema).extend({
  totals: financeTransactionTotalsSchema,
});
export type FinanceTransactionList = z.infer<typeof financeTransactionListSchema>;

/** Campos de filtro comuns à lista e à exportação CSV (5 e 2.9). */
const transactionFilterFields = {
  from: daySchema,
  to: daySchema,
  accountId: idSchema.optional(),
  categoryId: idSchema.optional(),
  tagId: idSchema.optional(),
  status: financeStatusSchema.optional(),
  kind: financeTransactionKindSchema.optional(),
  q: singleLineText(LIMITS.searchQuery).optional(),
};

function transactionWindowIssues(from: string, to: string): string[] {
  return to < from ? ['O fim do período precisa ser o mesmo dia do início ou depois.'] : [];
}

export const financeTransactionListQuerySchema = z
  .strictObject({
    ...transactionFilterFields,
    cursor: cursorSchema.optional(),
    limit: pageLimitSchema,
  })
  .superRefine((value, ctx) => {
    for (const message of transactionWindowIssues(value.from, value.to)) {
      ctx.addIssue({ code: 'custom', path: ['to'], message });
    }
  });
export type FinanceTransactionListQuery = z.infer<typeof financeTransactionListQuerySchema>;

/** `GET /finance/transactions/export.csv`: os mesmos filtros da lista, sem cursor (2.9). */
export const financeTransactionExportQuerySchema = z
  .strictObject(transactionFilterFields)
  .superRefine((value, ctx) => {
    for (const message of transactionWindowIssues(value.from, value.to)) {
      ctx.addIssue({ code: 'custom', path: ['to'], message });
    }
  });
export type FinanceTransactionExportQuery = z.infer<typeof financeTransactionExportQuerySchema>;

interface TransactionCrossFields {
  readonly kind?: FinanceTransactionKind | undefined;
  readonly amountCents?: number | undefined;
  readonly accountId?: string | undefined;
  readonly transferAccountId?: string | null | undefined;
  readonly categoryId?: string | null | undefined;
  readonly installmentCount?: number | null | undefined;
}

/**
 * Regras cruzadas do lançamento (2.3 e 2.4). Na edição só o que veio no patch é conferido; a
 * coerência com o que está gravado — inclusive se a conta é cartão para aceitar parcelas — é
 * do serviço, que lê a linha inteira.
 */
function transactionIssues(value: TransactionCrossFields, creating: boolean): string[] {
  const issues: string[] = [];

  if (value.amountCents !== undefined) {
    if (value.kind === 'adjustment') {
      if (value.amountCents === 0) {
        issues.push('O ajuste precisa ser diferente de zero.');
      }
    } else if (value.kind !== undefined && value.amountCents < 1) {
      issues.push('O valor precisa ser maior que zero.');
    }
  }

  if (value.kind === 'transfer') {
    if (creating) {
      if (!isFilled(value.transferAccountId)) {
        issues.push('Transferência exige a conta de destino.');
      }
    } else if (value.transferAccountId === null) {
      issues.push('Transferência exige a conta de destino.');
    }
    if (isFilled(value.transferAccountId) && value.transferAccountId === value.accountId) {
      issues.push('A conta de destino precisa ser diferente da conta de origem.');
    }
    if (isFilled(value.categoryId)) {
      issues.push('Transferência não tem categoria.');
    }
  } else if (value.kind !== undefined) {
    if (isFilled(value.transferAccountId)) {
      issues.push('Só transferência tem conta de destino.');
    }
    if (value.kind === 'adjustment') {
      if (isFilled(value.categoryId)) {
        issues.push('Ajuste não tem categoria.');
      }
    } else if (creating) {
      if (!isFilled(value.categoryId)) {
        issues.push('Receita e despesa exigem a categoria.');
      }
    } else if (value.categoryId === null) {
      issues.push('Receita e despesa exigem a categoria.');
    }
  }

  if (isFilled(value.installmentCount) && value.kind !== undefined && value.kind !== 'expense') {
    issues.push('Só despesa pode ser parcelada.');
  }

  return issues;
}

export const financeTransactionCreateInputSchema = z
  .strictObject({
    kind: financeTransactionKindSchema,
    day: daySchema,
    /** Positivo, menos em `adjustment` (com sinal e diferente de zero). */
    amountCents: centsSchema,
    accountId: idSchema,
    transferAccountId: idSchema.nullable().optional(),
    categoryId: idSchema.nullable().optional(),
    description: financeDescriptionSchema,
    note: financeNoteSchema.nullable().optional(),
    paymentMethod: financePaymentMethodSchema.nullable().optional(),
    /** O padrão (`planned` ou `cleared`) é decisão do domínio (2.3). */
    status: financeStatusSchema.optional(),
    /** Efetiva sozinho no dia, pelo job diário (2.3 e 4.7). */
    autoClear: z.boolean().optional(),
    /** Mover a compra de fatura é edição explícita (2.4). */
    statementMonth: monthSchema.nullable().optional(),
    /** 2 a 48, só em despesa; o domínio confere se a conta é cartão (2.4). */
    installmentCount: z.int().min(2).max(LIMITS.financeInstallments).nullable().optional(),
    tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity).optional(),
    pageId: idSchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    addIssues(ctx, transactionIssues(value, true));
  });
export type FinanceTransactionCreateInput = z.infer<typeof financeTransactionCreateInputSchema>;

export const financeTransactionUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    kind: financeTransactionKindSchema.optional(),
    day: daySchema.optional(),
    amountCents: centsSchema.optional(),
    accountId: idSchema.optional(),
    transferAccountId: idSchema.nullable().optional(),
    categoryId: idSchema.nullable().optional(),
    description: financeDescriptionSchema.optional(),
    note: financeNoteSchema.nullable().optional(),
    paymentMethod: financePaymentMethodSchema.nullable().optional(),
    status: financeStatusSchema.optional(),
    autoClear: z.boolean().optional(),
    statementMonth: monthSchema.nullable().optional(),
    installmentCount: z.int().min(2).max(LIMITS.financeInstallments).nullable().optional(),
    tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity).optional(),
    pageId: idSchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    requireSomeField(value, ctx);
    addIssues(ctx, transactionIssues(value, false));
  });
export type FinanceTransactionUpdateInput = z.infer<typeof financeTransactionUpdateInputSchema>;

/** `?scope=` da edição e da exclusão de parcela ou ocorrência (2.4). */
export const financeTransactionScopeQuerySchema = z.strictObject({
  scope: financeEditScopeSchema.default('one'),
});
export type FinanceTransactionScopeQuery = z.infer<typeof financeTransactionScopeQuerySchema>;

/** `POST /finance/transactions/:id/clear`: previsto vira efetivado, com valor opcional (4.3). */
export const financeTransactionClearInputSchema = z.strictObject({
  amountCents: positiveCentsSchema.optional(),
});
export type FinanceTransactionClearInput = z.infer<typeof financeTransactionClearInputSchema>;

// ---------------------------------------------------------------------------------------
// Cartão de crédito (2.4)
// ---------------------------------------------------------------------------------------

/** Item da fatura: a compra, a parcela e a categoria agrupada. */
export const financeStatementItemSchema = z.object({
  transactionId: idSchema,
  day: daySchema,
  description: z.string(),
  amountCents: positiveCentsSchema,
  categoryId: idSchema.nullable(),
  installmentIndex: z.int().min(1).max(LIMITS.financeInstallments).nullable(),
  installmentCount: z.int().min(2).max(LIMITS.financeInstallments).nullable(),
});
export type FinanceStatementItem = z.infer<typeof financeStatementItemSchema>;

/** Resumo da fatura, usado na lista do cartão e na visão geral (2.4). */
export const financeStatementSummarySchema = z.object({
  month: monthSchema,
  /** Data do fechamento (`AAAA-MM-DD`), calculada pelo domínio. */
  closingDate: daySchema,
  /** Data do vencimento (`AAAA-MM-DD`), calculada pelo domínio. */
  dueDate: daySchema,
  totalCents: nonNegativeAggregateCentsSchema,
  paidCents: nonNegativeAggregateCentsSchema,
  state: financeStatementStateSchema,
});
export type FinanceStatementSummary = z.infer<typeof financeStatementSummarySchema>;

/**
 * Fatura na **visão geral** (7.1), com o cartão dono: a tela mostra o nome e navega para a
 * conta do cartão sem uma segunda chamada. O resumo das rotas do cartão
 * (`financeStatementSummarySchema`) continua sem esses campos, porque o cartão já está na URL.
 */
export const financeOverviewStatementSchema = financeStatementSummarySchema.extend({
  accountId: idSchema,
  accountName: z.string(),
});
export type FinanceOverviewStatement = z.infer<typeof financeOverviewStatementSchema>;

/** `GET /finance/cards/:id/statements/:month`: a fatura com os itens (2.4). */
export const financeStatementSchema = financeStatementSummarySchema.extend({
  items: z.array(financeStatementItemSchema).max(LIMITS.financeTransactions),
});
export type FinanceStatement = z.infer<typeof financeStatementSchema>;

/** `GET /finance/cards/:id/statements?from=&to=`: até 24 faturas (6.4). */
export const financeCardStatementsQuerySchema = z
  .strictObject({
    from: monthSchema,
    to: monthSchema,
  })
  .superRefine((value, ctx) => {
    const span = monthIndex(value.to) - monthIndex(value.from);
    if (span < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'O mês final precisa ser o inicial ou depois.',
      });
    } else if (span + 1 > LIMITS.financeStatements) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: `A lista traz no máximo ${String(LIMITS.financeStatements)} faturas.`,
      });
    }
  });
export type FinanceCardStatementsQuery = z.infer<typeof financeCardStatementsQuerySchema>;

export const financeCardStatementsSchema = z.object({
  items: z.array(financeStatementSummarySchema).max(LIMITS.financeStatements),
});
export type FinanceCardStatements = z.infer<typeof financeCardStatementsSchema>;

/** `POST /finance/cards/:id/statements/:month/pay`: transferência da conta pagadora (2.4). */
export const financeStatementPayInputSchema = z.strictObject({
  fromAccountId: idSchema,
  /** Pagamento parcial é permitido (2.4). */
  amountCents: positiveCentsSchema,
  day: daySchema,
});
export type FinanceStatementPayInput = z.infer<typeof financeStatementPayInputSchema>;

/** Resposta do pagamento: o lançamento criado e a fatura com o novo estado. */
export const financeStatementPaymentResultSchema = z.object({
  transaction: financeTransactionSchema,
  statement: financeStatementSchema,
});
export type FinanceStatementPaymentResult = z.infer<typeof financeStatementPaymentResultSchema>;

// ---------------------------------------------------------------------------------------
// Recorrências e assinaturas (2.5)
// ---------------------------------------------------------------------------------------

/** Quantas próximas ocorrências o detalhe da recorrência traz (2.5). */
export const FINANCE_NEXT_OCCURRENCES = 12;

/** Por quanto tempo o aviso antecede o vencimento, em dias (2.5). */
export const FINANCE_REMIND_DAYS_DEFAULT = 2;
const FINANCE_REMIND_DAYS_MAX = 30;

/**
 * Regra da recorrência financeira: a gramática da fase 2, restrita a `WEEKLY`, `MONTHLY` e
 * `YEARLY` (2.5). Nada de motor novo; o domínio expande com `expandSeries`. Exportada para a
 * importação de backup validar o `rrule` com a **mesma** regra da API (SEG-5-04).
 */
export const financeRruleSchema = rruleInputSchema.refine(
  (value) => /(?:^|;)FREQ=(?:WEEKLY|MONTHLY|YEARLY)(?:;|$)/.test(value),
  'A recorrência financeira só aceita FREQ WEEKLY, MONTHLY ou YEARLY.',
);

/** Primeiro dia da série, com o mesmo piso dos hábitos e metas (SEG-4-01). */
const recurrenceStartDaySchema = daySchema.refine(
  (day) => day >= MIN_START_DAY,
  `O início da recorrência não pode ser anterior a ${MIN_START_DAY}.`,
);

/** Recorrência como a API devolve: modelo do lançamento, regra e próximas ocorrências. */
export const financeRecurrenceSchema = z.object({
  id: idSchema,
  kind: financeTransactionKindSchema,
  amountCents: centsSchema,
  accountId: idSchema,
  transferAccountId: idSchema.nullable(),
  categoryId: idSchema.nullable(),
  description: z.string(),
  note: z.string().nullable(),
  paymentMethod: financePaymentMethodSchema.nullable(),
  rrule: z.string().max(LIMITS.rrule),
  startDay: daySchema,
  endDay: daySchema.nullable(),
  remindDaysBefore: z.int().min(0).max(FINANCE_REMIND_DAYS_MAX),
  autoClear: z.boolean(),
  /** Assinatura é recorrência de despesa; só ela entra no painel (2.5). */
  isSubscription: z.boolean(),
  paused: z.boolean(),
  /** Próximos vencimentos, do mais próximo ao mais distante (2.5). */
  nextOccurrences: z.array(daySchema).max(FINANCE_NEXT_OCCURRENCES),
  pageId: idSchema.nullable(),
  tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity),
  revision: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type FinanceRecurrence = z.infer<typeof financeRecurrenceSchema>;

export const financeRecurrenceListSchema = z.object({
  items: z.array(financeRecurrenceSchema).max(LIMITS.financeRecurrences),
});
export type FinanceRecurrenceList = z.infer<typeof financeRecurrenceListSchema>;

interface RecurrenceCrossFields {
  readonly kind?: FinanceTransactionKind | undefined;
  readonly amountCents?: number | undefined;
  readonly accountId?: string | undefined;
  readonly transferAccountId?: string | null | undefined;
  readonly categoryId?: string | null | undefined;
  readonly isSubscription?: boolean | undefined;
  readonly startDay?: string | undefined;
  readonly endDay?: string | null | undefined;
}

function recurrenceIssues(value: RecurrenceCrossFields, creating: boolean): string[] {
  const issues: string[] = transactionIssues(value, creating);

  if (value.isSubscription === true && value.kind !== undefined && value.kind !== 'expense') {
    issues.push('Assinatura é uma recorrência de despesa.');
  }
  if (value.startDay !== undefined && typeof value.endDay === 'string') {
    if (value.endDay < value.startDay) {
      issues.push('O fim da recorrência precisa ser no dia inicial ou depois.');
    }
  }

  return issues;
}

export const financeRecurrenceCreateInputSchema = z
  .strictObject({
    kind: financeTransactionKindSchema,
    amountCents: centsSchema,
    accountId: idSchema,
    transferAccountId: idSchema.nullable().optional(),
    categoryId: idSchema.nullable().optional(),
    description: financeDescriptionSchema,
    note: financeNoteSchema.nullable().optional(),
    paymentMethod: financePaymentMethodSchema.nullable().optional(),
    rrule: financeRruleSchema,
    /** Primeiro dia da série; tem o mesmo piso dos hábitos e metas (SEG-4-01). */
    startDay: recurrenceStartDaySchema,
    endDay: daySchema.nullable().optional(),
    remindDaysBefore: z
      .int()
      .min(0)
      .max(FINANCE_REMIND_DAYS_MAX)
      .default(FINANCE_REMIND_DAYS_DEFAULT),
    autoClear: z.boolean().optional(),
    /** Só em despesa (2.5). */
    isSubscription: z.boolean().optional(),
    tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity).optional(),
    pageId: idSchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    addIssues(ctx, recurrenceIssues(value, true));
  });
export type FinanceRecurrenceCreateInput = z.infer<typeof financeRecurrenceCreateInputSchema>;

export const financeRecurrenceUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    kind: financeTransactionKindSchema.optional(),
    amountCents: centsSchema.optional(),
    accountId: idSchema.optional(),
    transferAccountId: idSchema.nullable().optional(),
    categoryId: idSchema.nullable().optional(),
    description: financeDescriptionSchema.optional(),
    note: financeNoteSchema.nullable().optional(),
    paymentMethod: financePaymentMethodSchema.nullable().optional(),
    rrule: financeRruleSchema.optional(),
    startDay: recurrenceStartDaySchema.optional(),
    endDay: daySchema.nullable().optional(),
    remindDaysBefore: z.int().min(0).max(FINANCE_REMIND_DAYS_MAX).optional(),
    autoClear: z.boolean().optional(),
    isSubscription: z.boolean().optional(),
    tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity).optional(),
    pageId: idSchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    requireSomeField(value, ctx);
    addIssues(ctx, recurrenceIssues(value, false));
  });
export type FinanceRecurrenceUpdateInput = z.infer<typeof financeRecurrenceUpdateInputSchema>;

/** `POST /finance/recurrences/:id/skip`: grava a exceção e não materializa o dia (2.5). */
export const financeRecurrenceSkipInputSchema = z.strictObject({
  day: daySchema,
});
export type FinanceRecurrenceSkipInput = z.infer<typeof financeRecurrenceSkipInputSchema>;

/** Item do painel de Assinaturas (2.5). */
export const financeSubscriptionSchema = z.object({
  recurrenceId: idSchema,
  description: z.string(),
  accountId: idSchema,
  /** Valor da próxima cobrança e o dia dela. */
  amountCents: positiveCentsSchema,
  nextChargeDay: daySchema,
  /** Custo mensal equivalente: semanal × 52 ÷ 12, mensal ÷ intervalo, anual ÷ 12. */
  monthlyCents: nonNegativeAggregateCentsSchema,
  /** Custo anual: semanal × 52, mensal × 12 ÷ intervalo, anual ÷ intervalo. */
  annualCents: nonNegativeAggregateCentsSchema,
});
export type FinanceSubscription = z.infer<typeof financeSubscriptionSchema>;

export const financeSubscriptionsSchema = z.object({
  items: z.array(financeSubscriptionSchema).max(LIMITS.financeRecurrences),
  /** Soma do custo anual das assinaturas ativas (2.5). */
  totalAnnualCents: nonNegativeAggregateCentsSchema,
});
export type FinanceSubscriptions = z.infer<typeof financeSubscriptionsSchema>;

// ---------------------------------------------------------------------------------------
// Orçamento mensal (2.6)
// ---------------------------------------------------------------------------------------

/** Limiar de alerta cruzado no mês; nulo abaixo de 80 % (2.6). */
export const FINANCE_BUDGET_THRESHOLDS = [80, 100] as const;
export const financeBudgetThresholdSchema = z.union([z.literal(80), z.literal(100)]);

export const financeBudgetMonthItemSchema = z.object({
  categoryId: idSchema,
  categoryName: z.string(),
  /** Orçado efetivo do mês: o ajuste vence o padrão (2.6). */
  budgetCents: nonNegativeCentsSchema,
  /** Valor padrão vigente no mês, sem o ajuste; nulo quando o mês só tem ajuste (2.6). */
  defaultCents: nonNegativeCentsSchema.nullable(),
  /** Ajuste do mês; nulo quando o mês usa o padrão (2.6). */
  monthCents: nonNegativeCentsSchema.nullable(),
  spentCents: nonNegativeAggregateCentsSchema,
  /** Gasto ÷ orçado, em pontos percentuais; passa de 100 quando estoura (2.6). */
  percent: z.number().min(0),
  /** Maior limiar já atingido; `null` abaixo de 80 %. */
  thresholdReached: financeBudgetThresholdSchema.nullable(),
});
export type FinanceBudgetMonthItem = z.infer<typeof financeBudgetMonthItemSchema>;

/** `GET /finance/budgets/:month`: orçado, gasto e progresso por categoria de despesa (2.6). */
export const financeBudgetMonthSchema = z.object({
  month: monthSchema,
  items: z.array(financeBudgetMonthItemSchema).max(LIMITS.financeCategories),
  totalBudgetCents: nonNegativeAggregateCentsSchema,
  totalSpentCents: nonNegativeAggregateCentsSchema,
});
export type FinanceBudgetMonth = z.infer<typeof financeBudgetMonthSchema>;

/** `PUT /finance/budgets/default/:categoryId`: valor que vale de `startMonth` em diante (2.6). */
export const financeBudgetDefaultInputSchema = z.strictObject({
  amountCents: nonNegativeCentsSchema,
  startMonth: monthSchema,
});
export type FinanceBudgetDefaultInput = z.infer<typeof financeBudgetDefaultInputSchema>;

/** `PUT /finance/budgets/:month/:categoryId`: ajuste do mês ou remoção do ajuste (2.6). */
export const financeBudgetMonthInputSchema = z.strictObject({
  amountCents: nonNegativeCentsSchema.nullable(),
});
export type FinanceBudgetMonthInput = z.infer<typeof financeBudgetMonthInputSchema>;

// ---------------------------------------------------------------------------------------
// Painéis (2.8)
// ---------------------------------------------------------------------------------------

function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const end = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((end - start) / (24 * 60 * 60 * 1_000));
}

/** `GET /finance/reports/categories?month=`: gastos por categoria no mês (2.8). */
export const financeCategoriesReportQuerySchema = z.strictObject({
  month: monthSchema,
});
export type FinanceCategoriesReportQuery = z.infer<typeof financeCategoriesReportQuerySchema>;

/** Subcategoria dentro da categoria mãe, com o detalhe do painel (2.8). */
export const financeCategorySpendingChildSchema = z.object({
  categoryId: idSchema,
  categoryName: z.string(),
  totalCents: nonNegativeAggregateCentsSchema,
});
export type FinanceCategorySpendingChild = z.infer<typeof financeCategorySpendingChildSchema>;

export const financeCategorySpendingSchema = financeCategorySpendingChildSchema.extend({
  /** Fatia do total de despesas do mês, de 0 a 100 (2.8). */
  percent: z.number().min(0).max(100),
  children: z.array(financeCategorySpendingChildSchema).max(LIMITS.financeCategories),
});
export type FinanceCategorySpending = z.infer<typeof financeCategorySpendingSchema>;

export const financeCategoriesReportSchema = z.object({
  month: monthSchema,
  totalCents: nonNegativeAggregateCentsSchema,
  /** Maior primeiro, com as subcategorias agrupadas na mãe (2.8). */
  items: z.array(financeCategorySpendingSchema).max(LIMITS.financeCategories),
});
export type FinanceCategoriesReport = z.infer<typeof financeCategoriesReportSchema>;

/**
 * `GET /finance/reports/income-expense`: receita × despesa, últimos 12 meses (2.8).
 *
 * `months` chega como **texto** na query (`?months=6`); a coerção é do contrato, com os
 * mesmos limites de antes, para a rota não duplicar a regra (REV-5-20).
 */
export const financeIncomeExpenseQuerySchema = z.strictObject({
  months: z.coerce.number().int().min(1).max(12).default(12),
});
export type FinanceIncomeExpenseQuery = z.infer<typeof financeIncomeExpenseQuerySchema>;

export const financeIncomeExpensePointSchema = z.object({
  month: monthSchema,
  incomeCents: nonNegativeAggregateCentsSchema,
  expenseCents: nonNegativeAggregateCentsSchema,
  /** Receita menos despesa; transferência e ajuste não entram (2.8). */
  netCents: aggregateCentsSchema,
});
export type FinanceIncomeExpensePoint = z.infer<typeof financeIncomeExpensePointSchema>;

export const financeIncomeExpenseReportSchema = z.object({
  items: z.array(financeIncomeExpensePointSchema).max(12),
});
export type FinanceIncomeExpenseReport = z.infer<typeof financeIncomeExpenseReportSchema>;

/** `GET /finance/reports/net-worth?from=&to=`: patrimônio no fim de cada mês (2.8 e 6.4). */
export const financeNetWorthQuerySchema = z
  .strictObject({
    from: monthSchema,
    to: monthSchema,
  })
  .superRefine((value, ctx) => {
    const span = monthIndex(value.to) - monthIndex(value.from);
    if (span < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'O mês final precisa ser o inicial ou depois.',
      });
    } else if (span + 1 > LIMITS.financeReportMonths) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: `O painel cobre no máximo ${String(LIMITS.financeReportMonths)} meses.`,
      });
    }
  });
export type FinanceNetWorthQuery = z.infer<typeof financeNetWorthQuerySchema>;

export const financeNetWorthPointSchema = z.object({
  month: monthSchema,
  balanceCents: aggregateCentsSchema,
});
export type FinanceNetWorthPoint = z.infer<typeof financeNetWorthPointSchema>;

export const financeNetWorthReportSchema = z.object({
  items: z.array(financeNetWorthPointSchema).max(LIMITS.financeReportMonths),
});
export type FinanceNetWorthReport = z.infer<typeof financeNetWorthReportSchema>;

/** `GET /finance/reports/month-projection?month=`: projeção do mês (2.8, pergunta 8). */
export const financeMonthProjectionQuerySchema = z.strictObject({
  month: monthSchema.optional(),
});
export type FinanceMonthProjectionQuery = z.infer<typeof financeMonthProjectionQuerySchema>;

export const financeMonthProjectionSchema = z.object({
  month: monthSchema,
  today: daySchema,
  /** Efetivado até hoje, no mês. */
  incomeCents: nonNegativeAggregateCentsSchema,
  expenseCents: nonNegativeAggregateCentsSchema,
  /** Previstos e ocorrências de recorrência até o fim do mês. */
  plannedIncomeCents: nonNegativeAggregateCentsSchema,
  plannedExpenseCents: nonNegativeAggregateCentsSchema,
  /** Despesa variável projetada pela média diária dos últimos 3 meses (pergunta 8). */
  variableExpenseCents: nonNegativeAggregateCentsSchema,
  projectedExpenseCents: nonNegativeAggregateCentsSchema,
  projectedBalanceCents: aggregateCentsSchema,
});
export type FinanceMonthProjection = z.infer<typeof financeMonthProjectionSchema>;

/**
 * `GET /finance/reports/top-expenses?from=&to=&limit=`: até 10 maiores despesas (2.8).
 * `limit` chega como texto na query; a coerção e o teto são do contrato (REV-5-20).
 */
export const financeTopExpensesQuerySchema = z
  .strictObject({
    from: daySchema,
    to: daySchema,
    limit: z.coerce.number().int().min(1).max(10).default(10),
  })
  .superRefine((value, ctx) => {
    for (const message of transactionWindowIssues(value.from, value.to)) {
      ctx.addIssue({ code: 'custom', path: ['to'], message });
    }
  });
export type FinanceTopExpensesQuery = z.infer<typeof financeTopExpensesQuerySchema>;

export const financeTopExpenseSchema = z.object({
  transactionId: idSchema,
  day: daySchema,
  description: z.string(),
  amountCents: positiveCentsSchema,
  categoryId: idSchema.nullable(),
  accountId: idSchema,
});
export type FinanceTopExpense = z.infer<typeof financeTopExpenseSchema>;

export const financeTopExpensesReportSchema = z.object({
  from: daySchema,
  to: daySchema,
  items: z.array(financeTopExpenseSchema).max(10),
});
export type FinanceTopExpensesReport = z.infer<typeof financeTopExpensesReportSchema>;

/**
 * `GET /finance/reports/cash-flow?from=&to=`: saldo dia a dia dos próximos dias (2.8).
 * Sem os dois dias, o serviço usa a janela padrão de 90 dias; com eles, a janela vai até 365.
 */
export const financeCashFlowQuerySchema = z
  .strictObject({
    from: daySchema.optional(),
    to: daySchema.optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.from === undefined) !== (value.to === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'Informe o início e o fim da janela juntos.',
      });
      return;
    }
    if (value.from === undefined || value.to === undefined) {
      return;
    }
    const span = daysBetween(value.from, value.to);
    if (span < 0) {
      for (const message of transactionWindowIssues(value.from, value.to)) {
        ctx.addIssue({ code: 'custom', path: ['to'], message });
      }
    } else if (span + 1 > LIMITS.financeCashFlowDays) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: `O fluxo de caixa cobre no máximo ${String(LIMITS.financeCashFlowDays)} dias.`,
      });
    }
  });
export type FinanceCashFlowQuery = z.infer<typeof financeCashFlowQuerySchema>;

export const financeCashFlowPointSchema = z.object({
  day: daySchema,
  balanceCents: aggregateCentsSchema,
  inflowCents: nonNegativeAggregateCentsSchema,
  outflowCents: nonNegativeAggregateCentsSchema,
});
export type FinanceCashFlowPoint = z.infer<typeof financeCashFlowPointSchema>;

export const financeCashFlowReportSchema = z.object({
  from: daySchema,
  to: daySchema,
  initialBalanceCents: aggregateCentsSchema,
  items: z.array(financeCashFlowPointSchema).max(LIMITS.financeCashFlowDays),
});
export type FinanceCashFlowReport = z.infer<typeof financeCashFlowReportSchema>;

/** `GET /finance/overview?month=`: a visão geral da tela em uma chamada (7.1). */
export const financeOverviewQuerySchema = z.strictObject({
  month: monthSchema.optional(),
});
export type FinanceOverviewQuery = z.infer<typeof financeOverviewQuerySchema>;

/** Próximo vencimento mostrado na visão geral (7.1). */
export const financeOverviewBillSchema = z.object({
  day: daySchema,
  description: z.string(),
  amountCents: positiveCentsSchema,
  accountId: idSchema,
  kind: z.enum(['income', 'expense']),
});
export type FinanceOverviewBill = z.infer<typeof financeOverviewBillSchema>;

/** Quantos vencimentos e faturas a visão geral traz, no máximo (7.1). */
export const FINANCE_OVERVIEW_BILLS = 50;
const FINANCE_OVERVIEW_STATEMENTS = LIMITS.financeStatements;

export const financeOverviewSchema = z.object({
  today: daySchema,
  month: monthSchema,
  netWorthCents: aggregateCentsSchema,
  accounts: z.array(financeAccountSchema).max(LIMITS.financeAccounts),
  /** Receita e despesa efetivadas do mês, sem transferência nem ajuste (2.8). */
  incomeCents: nonNegativeAggregateCentsSchema,
  expenseCents: nonNegativeAggregateCentsSchema,
  budgets: z.array(financeBudgetMonthItemSchema).max(LIMITS.financeCategories),
  upcomingBills: z.array(financeOverviewBillSchema).max(FINANCE_OVERVIEW_BILLS),
  statements: z.array(financeOverviewStatementSchema).max(FINANCE_OVERVIEW_STATEMENTS),
});
export type FinanceOverview = z.infer<typeof financeOverviewSchema>;

// ---------------------------------------------------------------------------------------
// Respostas de exclusão (5)
// ---------------------------------------------------------------------------------------

/** Resposta das rotas de exclusão de conta, categoria, lançamento e recorrência. */
export const financeDeleteResultSchema = z.object({ ok: z.literal(true) });
export type FinanceDeleteResult = z.infer<typeof financeDeleteResultSchema>;
