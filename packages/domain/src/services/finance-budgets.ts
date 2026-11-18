import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { LIMITS, MONEY_MAX_CENTS } from '@cupula/contracts';
import type { FinanceBudgetMonth } from '@cupula/contracts';
import {
  financeAccounts,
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
import { endOfMonth, monthIndex } from '../finance/months.ts';

/**
 * `FinanceBudgetsService` (contrato da fase 5, seções 2.6, 4.5, 6.4 e I10).
 *
 * Orçamento é por **categoria de despesa** (2.6): um padrão que vale de `startMonth` em
 * diante e um ajuste opcional do mês. A regra do orçado efetivo, do progresso e dos limiares
 * mora em `finance/budgets.ts`; aqui ficam só a leitura e a escrita no banco.
 *
 * **Gasto do mês.** O banco soma as despesas (efetivadas **e** previstas) com
 * `SUM ... GROUP BY`, uma linha por categoria, nunca um lançamento por vez (6.4). O mês de
 * uma parcela de cartão é o da **fatura**
 * (`statement_month`), não o do dia da compra — a compra parcelada cai na fatura certa (2.4 e
 * 2.6); nas demais contas o mês é o do `day`. A subcategoria soma na mãe pelo módulo puro
 * (`finance/categories.ts`). A regra do mês em duas leituras **indexadas** — fatura igual ao
 * mês e, separadamente, `statement_month IS NULL` com o `day` no intervalo — evita a expressão
 * `coalesce(...)`, que varria a tabela (item 2 da rodada 2).
 *
 * **Alertas (I10).** `checkBudgetAlerts` é a função que a fiação liga ao gancho
 * `onExpenseChanged` de `finance-transactions` (dentro da escrita do lançamento, na mesma
 * transação). Ela avalia a categoria do gasto e, quando ele é uma subcategoria, também a mãe
 * (o orçamento pode estar em qualquer uma das duas): qualquer limiar atingido (80 % e 100 %)
 * vira **uma** linha em `finance_budget_alerts` — o único `(categoria, mês, limiar)` impede o
 * aviso repetido, inclusive ao editar o lançamento — e **um** aviso no sino. Mês seguinte
 * começa zerado porque o único inclui o mês. A avaliação faz no máximo **seis leituras**
 * (categorias, regras, contas de cartão, as duas do gasto e os avisos já enviados), sem N+1
 * por limiar. O aviso não leva valor em log: nada aqui é registrado no log.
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
 * Gasto por categoria no mês, em centavos (2.6), na forma usada pelo painel e pelos alertas:
 * `SUM ... GROUP BY` numa linha por categoria, com o mês da **fatura** quando houver e o do
 * dia nas demais contas. A subcategoria vem no próprio id: quem soma na mãe é
 * `finance/categories.ts`.
 *
 * A regra do mês vira **duas leituras indexadas** (6.4 e 5.3): as parcelas de cartão por
 * `statement_month = :month`, restritas às contas de cartão e com `indexed by` no índice
 * `(user_id, account_id, statement_month)` — sem `ANALYZE`, o planejador preferiria varrer o
 * índice de categoria pelo `user_id` —, e as demais pelo intervalo de `day` com
 * `statement_month IS NULL`, que usa `(user_id, day)`. A expressão única
 * `coalesce(statement_month, substr(day, 1, 7))` obrigava a varrer a tabela inteira a cada
 * leitura (item 2 da rodada 2); o resultado é o mesmo, pela mesma regra.
 */
function expenseTotals(
  db: CupulaDatabase,
  userId: string,
  month: string,
  status: 'all' | 'cleared',
  categoryIds?: readonly string[],
): CategoryTotal[] {
  monthIndex(month);
  if (categoryIds !== undefined && categoryIds.length === 0) {
    return [];
  }
  const statusFilter = status === 'cleared' ? eq(financeTransactions.status, 'cleared') : undefined;
  const categoryFilter =
    categoryIds === undefined
      ? undefined
      : inArray(financeTransactions.categoryId, [...categoryIds]);
  const selectTotal = {
    categoryId: financeTransactions.categoryId,
    totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
  };

  // `statement_month` só existe em despesa de cartão (2.4): restringir às contas de cartão
  // faz a leitura cair no índice da fatura em vez de varrer o usuário inteiro. Contas
  // arquivadas ou apagadas continuam entrando, como antes.
  const cardIds = db
    .select({ id: financeAccounts.id })
    .from(financeAccounts)
    .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.kind, 'credit_card')))
    .all()
    .map((row) => row.id);
  const cardIdList = sql.join(
    cardIds.map((cardId) => sql`${cardId}`),
    sql`, `,
  );
  const categoryIdList =
    categoryIds === undefined
      ? sql``
      : sql`and category_id in (${sql.join(
          categoryIds.map((categoryId) => sql`${categoryId}`),
          sql`, `,
        )})`;
  const statusCondition = status === 'cleared' ? sql`and status = 'cleared'` : sql``;

  // Cartão: a compra, inclusive a parcelada, conta no mês da fatura (2.4 e 2.6). O
  // `indexed by` é necessário porque, sem `ANALYZE`, o planejador prefere varrer o índice de
  // categoria pelo `user_id`; com o índice da fatura a leitura vira uma busca por conta e mês.
  const cardRows =
    cardIds.length === 0
      ? []
      : db.all<{ categoryId: string | null; totalCents: number }>(sql`
          select category_id as "categoryId",
            coalesce(sum(amount_cents), 0) as "totalCents"
          from finance_transactions indexed by finance_transactions_statement_idx
          where user_id = ${userId}
            and deleted_at is null
            and kind = 'expense'
            ${statusCondition}
            ${categoryIdList}
            and account_id in (${cardIdList})
            and statement_month = ${month}
          group by category_id
        `);

  // Demais contas: o mês é o do dia, dentro do intervalo que o índice cobre.
  const dayRows = db
    .select(selectTotal)
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.kind, 'expense'),
        statusFilter,
        categoryFilter,
        isNull(financeTransactions.statementMonth),
        gte(financeTransactions.day, `${month}-01`),
        lte(financeTransactions.day, endOfMonth(month)),
      ),
    )
    .groupBy(financeTransactions.categoryId)
    .all();

  const totals = new Map<string, number>();
  for (const row of [...cardRows, ...dayRows]) {
    if (row.categoryId === null) {
      continue;
    }
    totals.set(row.categoryId, addCents(totals.get(row.categoryId) ?? 0, row.totalCents));
  }
  return [...totals].map(([categoryId, totalCents]) => ({ categoryId, totalCents }));
}

/**
 * Gasto por categoria no mês, em centavos (2.6): inclui previstos (orçamento) ou só efetivados
 * (painel de gastos, 2.8), conforme `status`.
 */
export function financeExpenseTotals(
  db: CupulaDatabase,
  userId: string,
  month: string,
  status: 'all' | 'cleared' = 'all',
): CategoryTotal[] {
  return expenseTotals(db, userId, month, status);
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
function budgetRules(
  db: CupulaDatabase,
  userId: string,
  categoryIds?: readonly string[],
): BudgetRule[] {
  return db
    .select()
    .from(financeBudgets)
    .where(
      and(
        eq(financeBudgets.userId, userId),
        // Linhas vivas (padrão e ajustes) mais os padrões recolhidos.
        or(isNull(financeBudgets.deletedAt), isNull(financeBudgets.month)),
        categoryIds === undefined
          ? undefined
          : inArray(financeBudgets.categoryId, [...categoryIds]),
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
     *
     * A função roda a cada despesa gravada e na materialização (~8 consultas por categoria ×
     * mês no desenho antigo). Agora ela lê **uma vez** a árvore de categorias (que já traz a
     * categoria do gasto), só as regras, as contas de cartão e só o gasto das categorias
     * candidatas, e confere os avisos existentes numa consulta só — no máximo **seis
     * leituras**, sem laço por limiar (item 2 da rodada 2).
     */
    checkBudgetAlerts(ctx, change) {
      monthIndex(change.month);
      const categories = financeExpenseCategories(db, ctx.userId);
      const byId = new Map(categories.map((node) => [node.categoryId, node]));
      const category = byId.get(change.categoryId);
      if (category === undefined) {
        return;
      }

      const candidates = [category.categoryId];
      if (category.parentId !== null && byId.has(category.parentId)) {
        candidates.push(category.parentId);
      }

      const rules = budgetRules(db, ctx.userId, candidates);
      const withBudget = candidates.filter(
        (candidateId) => effectiveBudget(rules, candidateId, change.month) !== null,
      );
      if (withBudget.length === 0) {
        return;
      }

      const childrenByParent = new Map<string, string[]>();
      for (const node of categories) {
        if (node.parentId === null) {
          continue;
        }
        const list = childrenByParent.get(node.parentId) ?? [];
        list.push(node.categoryId);
        childrenByParent.set(node.parentId, list);
      }

      // Só as categorias avaliadas (e as filhas que somam na mãe) entram no gasto do mês.
      const ids = new Set<string>();
      for (const candidateId of withBudget) {
        ids.add(candidateId);
        for (const child of childrenByParent.get(candidateId) ?? []) {
          ids.add(child);
        }
      }
      const totals = expenseTotals(db, ctx.userId, change.month, 'all', [...ids]);

      // Uma leitura para todos os limiares: o único (3.1) continua sendo a garantia.
      const sent = new Set(
        db
          .select({
            categoryId: financeBudgetAlerts.categoryId,
            threshold: financeBudgetAlerts.threshold,
          })
          .from(financeBudgetAlerts)
          .where(
            and(
              scoped(financeBudgetAlerts, ctx.userId),
              eq(financeBudgetAlerts.month, change.month),
              inArray(financeBudgetAlerts.categoryId, withBudget),
            ),
          )
          .all()
          .map((row) => `${row.categoryId}#${String(row.threshold)}`),
      );

      for (const candidateId of withBudget) {
        const budgetCents = effectiveBudget(rules, candidateId, change.month);
        if (budgetCents === null) {
          continue;
        }
        const candidateIds = new Set<string>([
          candidateId,
          ...(childrenByParent.get(candidateId) ?? []),
        ]);
        const spentCents = spentOf(totals, candidateIds);
        const reached = thresholdReached(spentCents, budgetCents);
        if (reached === null) {
          continue;
        }
        const name = byId.get(candidateId)?.name ?? category.name;
        const thresholds: readonly BudgetThreshold[] = reached === 100 ? [80, 100] : [80];
        for (const threshold of thresholds) {
          const key = `${candidateId}#${String(threshold)}`;
          if (sent.has(key)) {
            continue;
          }
          writeAlert(ctx, candidateId, name, change.month, threshold);
          sent.add(key);
        }
      }
    },
  };
}
