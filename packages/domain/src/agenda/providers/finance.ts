import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type { AgendaOccurrence, AgendaOccurrenceMeta } from '@cupula/contracts';
import { financeAccounts, financeRecurrences, financeTransactions, scoped } from '@cupula/db';
import type { FinanceAccount as FinanceAccountRow } from '@cupula/db';
import { addDays, dayStartMs, formatDay } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import { ValidationError } from '../../errors.ts';
import { statementDates, statementState } from '../../finance/card.ts';
import { monthFromIndex, monthIndex, monthOfDay } from '../../finance/months.ts';
import { occurrences } from '../../finance/recurrences.ts';
import { userTimeZone } from '../../services/settings.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

/**
 * Provedor de vencimentos do feed (contrato da fase 5, seção 2.5 e I1).
 *
 * Três origens, todas de dia inteiro e com `kind: 'bill'`:
 *
 * 1. **Ocorrência virtual** de recorrência ativa dentro da janela: aparece no calendário
 *    antes de existir como linha, para o dono ver o aluguel ou o salário antes do dia;
 * 2. **Lançamento previsto** (`planned`), materializado pelo job ou agendado à mão;
 * 3. **Vencimento de fatura** de cartão com saldo a pagar (total maior que zero e ainda não
 *    coberto pelos pagamentos).
 *
 * A ocorrência já materializada **não** aparece duas vezes: o par
 * `(recurrence_id, occurrence_day)` existente exclui a virtual, e o lançamento previsto entra
 * pela origem 2. Ocorrência efetivada não é conta a pagar e some do feed. A janela e o
 * orçamento são os do serviço: no máximo 400 itens da fonte, 1 500 candidatos agregados
 * (SEG-2-01), e a varredura de recorrências consome a fatia de trabalho da fonte.
 *
 * O valor da fatura é o que **falta pagar**: o total líquido do mês (compras menos estornos
 * lançados como receita no cartão, com piso zero — 2.4 e REV-5-22) menos os pagamentos já
 * efetivados. Fatura coberta por inteiro não vira item.
 *
 * Transferência e ajuste não viram conta a pagar: o contrato do `meta` só conhece receita e
 * despesa (`kind`). Nenhum texto do usuário vai para log — só o id da recorrência.
 */

/** A fonte veste a área das Finanças (sálvia): `green` na paleta do calendário. */
const FINANCE_PALETTE = 'green' as const;
const FINANCE_ICON = 'wallet' as const;

type BillKind = 'income' | 'expense';

function billKindOf(kind: string): BillKind | null {
  return kind === 'income' || kind === 'expense' ? kind : null;
}

function isBillKind(kind: string): kind is BillKind {
  return kind === 'income' || kind === 'expense';
}

function occurrenceItem(input: {
  readonly id: string;
  readonly title: string;
  readonly day: string;
  readonly timeZone: string;
  readonly meta: AgendaOccurrenceMeta;
}): AgendaOccurrence {
  const start = dayStartMs(input.day, input.timeZone);
  return {
    kind: 'bill',
    id: input.id,
    occurrenceAt: start,
    title: input.title,
    start,
    end: dayStartMs(addDays(input.day, 1), input.timeZone),
    allDay: true,
    timeZone: input.timeZone,
    palette: FINANCE_PALETTE,
    icon: FINANCE_ICON,
    sourceId: null,
    navigable: true,
    meta: input.meta,
  };
}

/** Título da fatura: nome do cartão, sem repetir dado que não está na linha. */
function statementTitle(card: FinanceAccountRow): string {
  return `Fatura · ${card.name}`;
}

export function createFinanceProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'finance',
    label: 'Finanças',
    palettes: [FINANCE_PALETTE],
    icon: FINANCE_ICON,

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      // `range.to` é exclusivo: o último dia coberto é o dia anterior ao instante final.
      const firstDay = formatDay(range.from, timeZone);
      const lastDay = formatDay(range.to - 1, timeZone);
      const today = formatDay(ctx.now(), timeZone);
      const result: AgendaOccurrence[] = [];

      const push = (item: AgendaOccurrence): void => {
        if (result.length > budget.limit) {
          return;
        }
        result.push(item);
      };

      /* -------------------------------------------------------------------------------------
       * 1. Ocorrências virtuais das recorrências na janela
       * ----------------------------------------------------------------------------------- */
      const recurrences = db
        .select()
        .from(financeRecurrences)
        .where(scoped(financeRecurrences, ctx.userId))
        .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
        .limit(LIMITS.financeRecurrences)
        .all();

      // Ocorrências já materializadas na janela, numa consulta só, para a virtual não
      // duplicar o lançamento que já existe.
      const materialized = new Set<string>();
      if (recurrences.length > 0) {
        const linked = db
          .select({
            recurrenceId: financeTransactions.recurrenceId,
            occurrenceDay: financeTransactions.occurrenceDay,
          })
          .from(financeTransactions)
          .where(
            and(
              scoped(financeTransactions, ctx.userId),
              isNotNull(financeTransactions.recurrenceId),
              isNotNull(financeTransactions.occurrenceDay),
              gte(financeTransactions.occurrenceDay, firstDay),
              lte(financeTransactions.occurrenceDay, lastDay),
            ),
          )
          .all();
        for (const row of linked) {
          if (row.recurrenceId !== null && row.occurrenceDay !== null) {
            materialized.add(`${row.recurrenceId}|${row.occurrenceDay}`);
          }
        }
      }

      let virtualTruncated = false;
      for (const row of recurrences) {
        const kind = billKindOf(row.kind);
        if (kind === null) {
          continue;
        }
        const from = firstDay > today ? firstDay : today;
        if (from > lastDay || row.startDay > lastDay) {
          continue;
        }
        if (budget.work.remaining <= 0) {
          budget.work.exhausted = true;
          virtualTruncated = true;
          break;
        }
        const series = {
          rrule: row.rrule,
          startDay: row.startDay,
          endDay: row.endDay,
          exceptions: row.exceptions ?? [],
          pausedFrom: row.pausedAt === null ? null : formatDay(row.pausedAt, timeZone),
          timeZone,
        };
        let days: string[];
        try {
          const before = budget.work.remaining;
          days = occurrences(
            series,
            from,
            lastDay,
            Math.min(before + 1, LIMITS.occurrencesPerSeries),
          );
          if (days.length > before) {
            budget.work.exhausted = true;
            budget.work.remaining = 0;
            virtualTruncated = true;
          } else {
            budget.work.remaining -= days.length;
          }
        } catch (error) {
          if (!(error instanceof ValidationError)) {
            throw error;
          }
          // Regra antiga fora da gramática não derruba o feed; o log leva só o id.
          core.logger.warn('Recorrência com regra inválida; vencimentos não gerados.', {
            provider: 'finance',
            recurrenceId: row.id,
          });
          continue;
        }
        for (const day of days) {
          if (materialized.has(`${row.id}|${day}`)) {
            continue;
          }
          push(
            occurrenceItem({
              id: row.id,
              title: row.description,
              day,
              timeZone,
              meta: {
                billOrigin: 'recurrence',
                recurrenceId: row.id,
                accountId: row.accountId,
                amountCents: row.amountCents,
                kind,
              },
            }),
          );
        }
        if (result.length > budget.limit || virtualTruncated) {
          break;
        }
      }

      /* -------------------------------------------------------------------------------------
       * 2. Lançamentos previstos na janela
       * ----------------------------------------------------------------------------------- */
      if (result.length <= budget.limit) {
        const planned = db
          .select()
          .from(financeTransactions)
          .where(
            and(
              scoped(financeTransactions, ctx.userId),
              eq(financeTransactions.status, 'planned'),
              gte(financeTransactions.day, firstDay),
              lte(financeTransactions.day, lastDay),
              inArray(financeTransactions.kind, ['income', 'expense']),
            ),
          )
          .orderBy(
            asc(financeTransactions.day),
            asc(financeTransactions.createdAt),
            asc(financeTransactions.id),
          )
          .limit(Math.min(budget.limit + 1, LIMITS.agendaItemsPerSource))
          .all();
        for (const row of planned) {
          if (!isBillKind(row.kind)) {
            continue;
          }
          push(
            occurrenceItem({
              id: row.id,
              title: row.description,
              day: row.day,
              timeZone,
              meta: {
                billOrigin: 'planned',
                transactionId: row.id,
                accountId: row.accountId,
                amountCents: row.amountCents,
                kind: row.kind,
              },
            }),
          );
        }
      }

      /* -------------------------------------------------------------------------------------
       * 3. Vencimento de fatura de cartão com valor a pagar
       * ----------------------------------------------------------------------------------- */
      if (result.length <= budget.limit) {
        const cards = db
          .select()
          .from(financeAccounts)
          .where(
            and(
              scoped(financeAccounts, ctx.userId),
              eq(financeAccounts.kind, 'credit_card'),
              isNull(financeAccounts.archivedAt),
            ),
          )
          .orderBy(asc(financeAccounts.position), asc(financeAccounts.id))
          .limit(LIMITS.financeAccounts)
          .all();
        const cardIds = cards.map((card) => card.id);
        if (cardIds.length > 0) {
          const fromMonth = monthOfDay(firstDay);
          const toMonth = monthOfDay(lastDay);
          const months: string[] = [];
          for (let index = monthIndex(fromMonth); index <= monthIndex(toMonth); index += 1) {
            months.push(monthFromIndex(index));
          }
          const movements = db
            .select({
              accountId: financeTransactions.accountId,
              month: financeTransactions.statementMonth,
              total: sql<number>`coalesce(sum(case when ${financeTransactions.kind} = 'expense' then ${financeTransactions.amountCents} else -${financeTransactions.amountCents} end), 0)`,
            })
            .from(financeTransactions)
            .where(
              and(
                scoped(financeTransactions, ctx.userId),
                inArray(financeTransactions.kind, ['expense', 'income']),
                inArray(financeTransactions.accountId, cardIds),
                inArray(financeTransactions.statementMonth, months),
              ),
            )
            .groupBy(financeTransactions.accountId, financeTransactions.statementMonth)
            .all();
          const payments = db
            .select({
              accountId: financeTransactions.transferAccountId,
              month: financeTransactions.statementMonth,
              total: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
            })
            .from(financeTransactions)
            .where(
              and(
                scoped(financeTransactions, ctx.userId),
                eq(financeTransactions.kind, 'transfer'),
                eq(financeTransactions.status, 'cleared'),
                inArray(financeTransactions.transferAccountId, cardIds),
                inArray(financeTransactions.statementMonth, months),
              ),
            )
            .groupBy(financeTransactions.transferAccountId, financeTransactions.statementMonth)
            .all();
          const totals = new Map<string, number>();
          for (const row of movements) {
            // Total **líquido** da fatura: o estorno (receita no cartão) abate as compras do
            // mês dele, com o mesmo sinal da dívida, e nunca deixa a fatura negativa
            // (2.4, REV-5-22). É a regra do total da fatura em `finance-transactions.ts`.
            totals.set(`${row.accountId}|${row.month}`, Math.max(0, row.total));
          }
          const paidTotals = new Map<string, number>();
          for (const row of payments) {
            paidTotals.set(`${row.accountId}|${row.month}`, row.total);
          }
          for (const card of cards) {
            if (card.closingDay === null || card.dueDay === null) {
              continue;
            }
            for (const month of months) {
              const key = `${card.id}|${month}`;
              const total = totals.get(key) ?? 0;
              const paid = paidTotals.get(key) ?? 0;
              const remaining = total - paid;
              if (total <= 0 || remaining <= 0) {
                continue;
              }
              const dates = statementDates(month, card.closingDay, card.dueDay);
              if (dates.dueDate < firstDay || dates.dueDate > lastDay) {
                continue;
              }
              // Estado coerente com a leitura da fatura: paga não vira conta a pagar.
              const state = statementState({
                totalCents: total,
                paidCents: paid,
                closingDate: dates.closingDate,
                dueDate: dates.dueDate,
                today,
              });
              if (state === 'paid') {
                continue;
              }
              push(
                occurrenceItem({
                  id: card.id,
                  title: statementTitle(card),
                  day: dates.dueDate,
                  timeZone,
                  meta: {
                    billOrigin: 'statement',
                    accountId: card.id,
                    amountCents: remaining,
                    kind: 'expense',
                  },
                }),
              );
              if (result.length > budget.limit) {
                break;
              }
            }
            if (result.length > budget.limit) {
              break;
            }
          }
        }
      }

      // A varredura é por origem; a grade é por início. Ordena antes de cortar (2.7).
      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
