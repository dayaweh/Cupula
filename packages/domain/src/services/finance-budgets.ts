import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { LIMITS, MONEY_MAX_CENTS } from '@cupula/contracts';
import type { FinanceBudgetMonth } from '@cupula/contracts';
import {
  financeBudgetAlerts,
  financeBudgets,
  financeCategories,
  financeTransactions,
  newId,
  notifications,
  scoped,
  touch,
} from '@cupula/db';
import type { CupulaDatabase, FinanceBudget as FinanceBudgetRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { budgetMonth, effectiveBudget, thresholdReached } from '../finance/budgets.ts';
import type { BudgetRule, BudgetThreshold } from '../finance/budgets.ts';
import type { CategoryNode, CategoryTotal } from '../finance/categories.ts';
import { addCents } from '../finance/money.ts';
import { monthIndex } from '../finance/months.ts';

/**
 * `FinanceBudgetsService` (contrato da fase 5, seções 2.6, 4.5, 6.4 e I10).
 *
 * Orçamento é por **categoria de despesa** (2.6): um padrão que vale de `startMonth` em
 * diante e um ajuste opcional do mês. A regra do orçado efetivo, do progresso e dos limiares
 * mora em `finance/budgets.ts`; aqui ficam só a leitura e a escrita no banco.
 *
 * **Gasto do mês.** O banco soma as despesas (efetivadas **e** previstas) com
 * `SUM ... GROUP BY` no índice `finance_transactions_category_idx` (6.4), uma linha por
 * categoria, nunca um lançamento por vez. O mês de uma parcela de cartão é o da **fatura**
 * (`statement_month`), não o do dia da compra — a compra parcelada cai na fatura certa (2.4 e
 * 2.6); nas demais contas o mês é o do `day`. A subcategoria soma na mãe pelo módulo puro
 * (`finance/categories.ts`).
 *
 * **Alertas (I10).** `checkBudgetAlerts` é a função que a fiação liga ao gancho
 * `onExpenseChanged` de `finance-transactions` (dentro da escrita do lançamento, na mesma
 * transação). Ela avalia a categoria do gasto e, quando ele é uma subcategoria, também a mãe
 * (o orçamento pode estar em qualquer uma das duas): qualquer limiar atingido (80 % e 100 %)
 * vira **uma** linha em `finance_budget_alerts` — o único `(categoria, mês, limiar)` impede o
 * aviso repetido, inclusive ao editar o lançamento — e **um** aviso no sino. Mês seguinte
 * começa zerado porque o único inclui o mês. O aviso não leva valor em log: nada aqui é
 * registrado no log.
 *
 * Toda escrita de orçamento passa por `core.mutate` com a entidade `finance_budget`, então
 * entra na atividade e no desfazer (I8). Nenhum valor, nome de categoria ou descrição vai
 * para log.
 */

const CATEGORY_MESSAGE = 'Categoria não encontrada.';
const KIND_MESSAGE = 'O orçamento é só para categoria de despesa.';
const AMOUNT_MESSAGE = `O orçamento vai de zero a ${String(MONEY_MAX_CENTS)} centavos.`;

/** Mudança de despesa que o gancho de `finance-transactions` entrega (2.6). */
export interface BudgetAlertChange {
  readonly categoryId: string;
  readonly month: string;
}

export interface FinanceBudgetsService {
  /** `GET /finance/budgets/:month`: orçado, gasto e progresso por categoria (2.6). */
  month(ctx: Ctx, month: string): FinanceBudgetMonth;
  /** `PUT /finance/budgets/default/:categoryId`: padrão a partir de `startMonth`. */
  setDefault(
    ctx: Ctx,
    categoryId: string,
    amountCents: number,
    startMonth: string,
  ): FinanceBudgetMonth;
  /** `PUT /finance/budgets/:month/:categoryId`: ajuste do mês, ou `null` para removê-lo. */
  setMonth(
    ctx: Ctx,
    categoryId: string,
    month: string,
    amountCents: number | null,
  ): FinanceBudgetMonth;
  /**
   * Avalia os limiares de 80 % e 100 % depois de uma despesa criada ou editada (I10) e cria
   * no máximo um aviso por categoria, mês e limiar. Chamada pela fiação em
   * `services/index.ts`, dentro do gancho `onExpenseChanged`.
   */
  checkBudgetAlerts(ctx: Ctx, change: BudgetAlertChange): void;
}

/* ------------------------------------------------------------------------------------------------
 * Leitura agregada (2.6, 2.8 e 6.4)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Categorias de **despesa** vivas, como o orçamento e o painel de gastos as veem (2.6 e 2.8).
 * A árvore tem um nível só, então `parentId` basta.
 */
export function financeExpenseCategories(db: CupulaDatabase, userId: string): CategoryNode[] {
  return db
    .select({
      categoryId: financeCategories.id,
      name: financeCategories.name,
      parentId: financeCategories.parentId,
    })
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.kind, 'expense')))
    .orderBy(
      asc(financeCategories.position),
      asc(financeCategories.createdAt),
      asc(financeCategories.id),
    )
    .limit(LIMITS.financeCategories)
    .all();
}

/**
 * Gasto por categoria no mês, em centavos (2.6): `SUM ... GROUP BY` no índice
 * `finance_transactions_category_idx`, com o mês da **fatura** quando houver e o do dia nas
 * demais contas. `status` escolhe entre incluir os previstos (orçamento, 2.6) ou só os
 * efetivados (painel de gastos, 2.8). A subcategoria vem no próprio id: quem soma na mãe é
 * `finance/categories.ts`.
 */
export function financeExpenseTotals(
  db: CupulaDatabase,
  userId: string,
  month: string,
  status: 'all' | 'cleared' = 'all',
): CategoryTotal[] {
  monthIndex(month);
  const monthExpression = sql<string>`coalesce(${financeTransactions.statementMonth}, substr(${financeTransactions.day}, 1, 7))`;
  const rows = db
    .select({
      categoryId: financeTransactions.categoryId,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.kind, 'expense'),
        status === 'cleared' ? eq(financeTransactions.status, 'cleared') : undefined,
        sql`${monthExpression} = ${month}`,
      ),
    )
    .groupBy(financeTransactions.categoryId)
    .all();
  const totals: CategoryTotal[] = [];
  for (const row of rows) {
    if (row.categoryId === null) {
      continue;
    }
    totals.push({ categoryId: row.categoryId, totalCents: row.totalCents });
  }
  return totals;
}

/**
 * Regras de orçamento do usuário (2.6): os **ajustes de mês vivos** e **todas as versões do
 * padrão** — inclusive as substituídas, que o banco guarda recolhidas (`deleted_at`
 * preenchido) para preservar o orçado dos meses anteriores (REV-5-05). A versão que vale no
 * mês é escolhida pela regra única do módulo puro.
 *
 * Um ajuste de mês apagado não volta: apagar o ajuste significa "este mês usa o padrão".
 * Já o padrão não tem rota de exclusão; a linha recolhida que sobra é histórico, e o painel
 * a ignora quando a categoria também foi apagada (o chamador filtra pelas categorias vivas).
 */
function budgetRules(db: CupulaDatabase, userId: string): BudgetRule[] {
  return db
    .select()
    .from(financeBudgets)
    .where(
      and(
        eq(financeBudgets.userId, userId),
        // Linhas vivas (padrão e ajustes) mais os padrões recolhidos.
        or(isNull(financeBudgets.deletedAt), isNull(financeBudgets.month)),
      ),
    )
    .all()
    .map((row) => ({
      categoryId: row.categoryId,
      month: row.month,
      startMonth: row.startMonth,
      amountCents: row.amountCents,
    }));
}

function findCategoryRow(db: CupulaDatabase, userId: string, categoryId: string) {
  const row = db
    .select()
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.id, categoryId)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(CATEGORY_MESSAGE);
  }
  if (row.kind !== 'expense') {
    throw new ValidationError(KIND_MESSAGE);
  }
  return row;
}

function findBudgetRow(
  db: CupulaDatabase,
  userId: string,
  categoryId: string,
  month: string | null,
): FinanceBudgetRow | undefined {
  return db
    .select()
    .from(financeBudgets)
    .where(
      and(
        scoped(financeBudgets, userId),
        eq(financeBudgets.categoryId, categoryId),
        month === null ? isNull(financeBudgets.month) : eq(financeBudgets.month, month),
      ),
    )
    .get();
}

function assertAmount(amountCents: number): void {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0 || amountCents > MONEY_MAX_CENTS) {
    throw new ValidationError(AMOUNT_MESSAGE);
  }
}

/** Nome do mês em pt-BR, sem depender do fuso: o mês já é texto `AAAA-MM` (2.2). */
const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

function monthLabel(month: string): string {
  const name = MONTH_NAMES[monthIndex(month) % 12] ?? month;
  return `${name} de ${month.slice(0, 4)}`;
}

export function createFinanceBudgetsService(core: Core): FinanceBudgetsService {
  const { db } = core;

  /** Painel do mês: categorias com orçado efetivo, gasto e progresso (2.6). */
  function monthView(ctx: Ctx, month: string): FinanceBudgetMonth {
    monthIndex(month);
    const categories = financeExpenseCategories(db, ctx.userId);
    const known = new Set(categories.map((category) => category.categoryId));
    // Regra de categoria removida (ou que virou receita) não derruba a tela: ela só sai.
    const rules = budgetRules(db, ctx.userId).filter((rule) => known.has(rule.categoryId));
    const totals = financeExpenseTotals(db, ctx.userId, month).filter((total) =>
      known.has(total.categoryId),
    );
    // O módulo puro já devolve o efetivo, o padrão vigente e o ajuste do mês: o serviço não
    // reimplementa a escolha (REV-5-21). O contrato publica arrays mutáveis; o módulo puro
    // devolve `readonly`.
    const view = budgetMonth({ month, categories, rules, totals });
    return {
      month: view.month,
      items: view.items.map((item) => ({ ...item })),
      totalBudgetCents: view.totalBudgetCents,
      totalSpentCents: view.totalSpentCents,
    };
  }

  /**
   * Guarda a versão atual do padrão como **histórico** (linha recolhida) para os meses
   * anteriores continuarem com o valor que valia neles (REV-5-05). É idempotente por
   * `startMonth`: repetir a operação (ou desfazer e refazer) não empilha versões iguais.
   */
  function keepVersion(
    userId: string,
    categoryId: string,
    startMonth: string,
    amountCents: number,
    now: number,
  ): void {
    const previous = db
      .select()
      .from(financeBudgets)
      .where(
        and(
          eq(financeBudgets.userId, userId),
          eq(financeBudgets.categoryId, categoryId),
          isNull(financeBudgets.month),
          eq(financeBudgets.startMonth, startMonth),
          isNotNull(financeBudgets.deletedAt),
        ),
      )
      .get();
    if (previous === undefined) {
      db.insert(financeBudgets)
        .values({
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          deletedAt: now,
          categoryId,
          month: null,
          startMonth,
          amountCents,
        })
        .run();
      return;
    }
    if (previous.amountCents !== amountCents) {
      db.update(financeBudgets)
        .set({ amountCents, ...touch(now) })
        .where(eq(financeBudgets.id, previous.id))
        .run();
    }
  }

  /**
   * Grava o **padrão** e devolve o painel do mês em que ele começa (2.6, REV-5-05). O padrão
   * novo vale de `startMonth` em diante; a versão que valia antes vira **histórico** (linha
   * recolhida), então os meses anteriores mantêm o valor que tinham.
   *
   * A linha viva é sempre a versão recém-definida, e o desfazer genérico devolve a ela o
   * `startMonth`/valor anteriores — o histórico continua lá, com os mesmos valores, e a
   * escolha do módulo puro (maior `startMonth` que já começou) fica correta dos dois lados.
   */
  function writeDefault(
    ctx: Ctx,
    categoryId: string,
    amountCents: number,
    startMonth: string,
  ): FinanceBudgetMonth {
    const live = findBudgetRow(db, ctx.userId, categoryId, null);
    const id = live?.id ?? newId();
    return core.mutate(
      ctx,
      {
        action: live === undefined ? 'create' : 'update',
        entityType: 'finance_budget',
        entityId: id,
        summary: live === undefined ? 'Orçamento padrão definido' : 'Orçamento padrão alterado',
      },
      () => {
        const now = ctx.now();
        if (live === undefined) {
          db.insert(financeBudgets)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              categoryId,
              month: null,
              startMonth,
              amountCents,
            })
            .run();
        } else {
          if (live.startMonth !== startMonth) {
            keepVersion(ctx.userId, categoryId, live.startMonth, live.amountCents, now);
          }
          db.update(financeBudgets)
            .set({ amountCents, startMonth, ...touch(now) })
            .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.id, live.id)))
            .run();
        }
        return monthView(ctx, startMonth);
      },
    );
  }

  /**
   * Grava (ou atualiza) o **ajuste do mês** e devolve o painel do mês afetado. O `entityId` é
   * o da linha: quando ela já existe, o desfazer genérico devolve os valores anteriores;
   * quando nasce, o desfazer apaga a linha criada.
   */
  function writeMonthBudget(
    ctx: Ctx,
    categoryId: string,
    month: string,
    amountCents: number,
  ): FinanceBudgetMonth {
    const existing = findBudgetRow(db, ctx.userId, categoryId, month);
    const id = existing?.id ?? newId();
    return core.mutate(
      ctx,
      {
        action: existing === undefined ? 'create' : 'update',
        entityType: 'finance_budget',
        entityId: id,
        summary: 'Ajuste de orçamento definido',
      },
      () => {
        const now = ctx.now();
        if (existing === undefined) {
          db.insert(financeBudgets)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              categoryId,
              month,
              startMonth: month,
              amountCents,
            })
            .run();
        } else {
          db.update(financeBudgets)
            .set({ amountCents, ...touch(now) })
            .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.id, existing.id)))
            .run();
        }
        return monthView(ctx, month);
      },
    );
  }

  /**
   * Soma o gasto das categorias informadas (a própria e, quando ela é mãe, as filhas) no
   * mês, já com o mês da fatura (2.6).
   */
  function spentOf(totals: readonly CategoryTotal[], ids: ReadonlySet<string>): number {
    let total = 0;
    for (const item of totals) {
      if (ids.has(item.categoryId)) {
        total = addCents(total, item.totalCents);
      }
    }
    return total;
  }

  /** Aviso já enviado para a categoria, o mês e o limiar? (único da 3.1) */
  function alertExists(
    ctx: Ctx,
    categoryId: string,
    month: string,
    threshold: BudgetThreshold,
  ): boolean {
    const row = db
      .select({ id: financeBudgetAlerts.id })
      .from(financeBudgetAlerts)
      .where(
        and(
          scoped(financeBudgetAlerts, ctx.userId),
          eq(financeBudgetAlerts.categoryId, categoryId),
          eq(financeBudgetAlerts.month, month),
          eq(financeBudgetAlerts.threshold, threshold),
        ),
      )
      .get();
    return row !== undefined;
  }

  /**
   * Um aviso no sino para a categoria, o mês e o limiar (I10). O texto não tem valor
   * monetário e nada vai para log (6.3). A gravação é direta porque roda dentro da
   * transação da escrita do lançamento que disparou o gancho; o aviso não é desfazível, como
   * o contrato manda (editar um lançamento para baixo não "descruza" um aviso já gravado).
   */
  function writeAlert(
    ctx: Ctx,
    categoryId: string,
    categoryName: string,
    month: string,
    threshold: BudgetThreshold,
  ): void {
    const now = ctx.now();
    db.insert(financeBudgetAlerts)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        categoryId,
        month,
        threshold,
      })
      .run();
    db.insert(notifications)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: `Orçamento de ${categoryName}: ${String(threshold)}%`,
        body: `O gasto de ${categoryName} chegou a ${String(threshold)}% do orçamento de ${monthLabel(month)}.`,
        link: '/financas/orcamento',
      })
      .run();
  }

  return {
    month(ctx, month) {
      return monthView(ctx, month);
    },

    setDefault(ctx, categoryId, amountCents, startMonth) {
      monthIndex(startMonth);
      assertAmount(amountCents);
      findCategoryRow(db, ctx.userId, categoryId);
      return writeDefault(ctx, categoryId, amountCents, startMonth);
    },

    setMonth(ctx, categoryId, month, amountCents) {
      monthIndex(month);
      findCategoryRow(db, ctx.userId, categoryId);
      const existing = findBudgetRow(db, ctx.userId, categoryId, month);

      if (amountCents === null) {
        if (existing === undefined) {
          return monthView(ctx, month);
        }
        const now = ctx.now();
        return core.mutate(
          ctx,
          {
            action: 'delete',
            entityType: 'finance_budget',
            entityId: existing.id,
            summary: 'Ajuste de orçamento removido',
          },
          () => {
            db.update(financeBudgets)
              .set({ deletedAt: now, ...touch(now) })
              .where(and(scoped(financeBudgets, ctx.userId), eq(financeBudgets.id, existing.id)))
              .run();
            return monthView(ctx, month);
          },
        );
      }

      assertAmount(amountCents);
      return writeMonthBudget(ctx, categoryId, month, amountCents);
    },

    /**
     * I10: cruza os limiares depois de uma despesa. O orçamento pode estar na categoria do
     * gasto ou na mãe; os dois são avaliados. Como a linha do alerta é única por categoria,
     * mês e limiar, criar duas vezes (editar a despesa, lançar outra no mesmo mês) não repete
     * o aviso, e o mês seguinte não herda nada.
     */
    checkBudgetAlerts(ctx, change) {
      monthIndex(change.month);
      const category = db
        .select()
        .from(financeCategories)
        .where(
          and(scoped(financeCategories, ctx.userId), eq(financeCategories.id, change.categoryId)),
        )
        .get();
      if (category === undefined || category.kind !== 'expense') {
        return;
      }

      const categories = financeExpenseCategories(db, ctx.userId);
      const byId = new Map(categories.map((node) => [node.categoryId, node]));
      const candidates = [category.id];
      if (category.parentId !== null && byId.has(category.parentId)) {
        candidates.push(category.parentId);
      }

      const rules = budgetRules(db, ctx.userId);
      const totals = financeExpenseTotals(db, ctx.userId, change.month);
      const childrenByParent = new Map<string, string[]>();
      for (const node of categories) {
        if (node.parentId === null) {
          continue;
        }
        const list = childrenByParent.get(node.parentId) ?? [];
        list.push(node.categoryId);
        childrenByParent.set(node.parentId, list);
      }

      for (const candidateId of candidates) {
        const budgetCents = effectiveBudget(rules, candidateId, change.month);
        if (budgetCents === null) {
          continue;
        }
        const ids = new Set<string>([candidateId, ...(childrenByParent.get(candidateId) ?? [])]);
        const spentCents = spentOf(totals, ids);
        const reached = thresholdReached(spentCents, budgetCents);
        if (reached === null) {
          continue;
        }
        const name = byId.get(candidateId)?.name ?? category.name;
        const thresholds: readonly BudgetThreshold[] = reached === 100 ? [80, 100] : [80];
        for (const threshold of thresholds) {
          if (!alertExists(ctx, candidateId, change.month, threshold)) {
            writeAlert(ctx, candidateId, name, change.month, threshold);
          }
        }
      }
    },
  };
}
