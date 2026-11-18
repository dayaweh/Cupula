import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import {
  FINANCE_REMIND_DAYS_DEFAULT,
  LIMITS,
  MIN_START_DAY,
  MONEY_MAX_CENTS,
} from '@cupula/contracts';
import type {
  FinanceRecurrence,
  FinanceRecurrenceCreateInput,
  FinanceRecurrenceList,
  FinanceRecurrenceUpdateInput,
  FinanceSubscription,
  FinanceSubscriptions,
  FinanceTransactionKind,
  FinancePaymentMethod,
} from '@cupula/contracts';
import {
  financeAccounts,
  financeCategories,
  financeRecurrences,
  financeTransactions,
  newId,
  scoped,
  softDelete,
  taggings,
  tags,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  FinanceAccount as FinanceAccountRow,
  FinanceCategory as FinanceCategoryRow,
  FinanceRecurrence as FinanceRecurrenceRow,
} from '@cupula/db';
import { addDays, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError, isUniqueViolation } from '../errors.ts';
import { nextOccurrence, occurrences, recurrenceCost } from '../finance/recurrences.ts';
import type { FinanceRecurrenceSeries } from '../finance/recurrences.ts';
import { assertBelowLimit } from '../registry.ts';
import { findLive } from './pages-tree.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceExpenseChange, FinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionBatchItem } from './finance-transactions.ts';
import { createRemindersService } from './reminders.ts';
import { createTagsService } from './tags.ts';
import { userTimeZone } from './settings.ts';

/**
 * `FinanceRecurrencesService` (contrato da fase 5, seções 2.1, 2.5, 4.4, 4.7 e 6.2).
 *
 * A recorrência guarda o **modelo do lançamento** (tipo, valor, conta, categoria, descrição e
 * forma de pagamento) e a regra da fase 2, restrita a `WEEKLY`, `MONTHLY` e `YEARLY`. Nada de
 * motor novo: a expansão é a de `finance/recurrences.ts`, que fala com `expandSeries`.
 *
 * A ocorrência é **virtual** até o dia dela. O job diário (`finance.materialize`, 4.7) cria o
 * lançamento ligado por `recurrence_id`/`occurrence_day`: `planned`, ou já `cleared` quando a
 * recorrência pede "efetivar automaticamente". A criação não reimplementa validação nenhuma:
 * delega ao `FinanceTransactionsService`, que é quem conhece conta, categoria, fatura e
 * limites. A rodada cria em **lote** (`createMany`): conta e categoria são lidas uma vez,
 * cada linha grava a própria atividade e o gancho de orçamento é chamado uma vez por
 * categoria × mês da rodada (5.6 das medições). O único parcial `(recurrence_id,
 * occurrence_day)` torna a materialização idempotente: se outra execução ganhar a corrida
 * entre a conferência e a gravação, o lote volta e cada dia é tentado sozinho, contando como
 * já materializado só o par que a outra execução gravou.
 *
 * O orçamento de candidatos por rodada é o mesmo desenho do horizonte de lembretes
 * (SEG-2-01): a rodada para no teto e o ponto de retomada é gravado no `payload_json` da
 * tarefa, pela camada do job (`finance-jobs.ts`).
 *
 * **Pausa e retomada.** Pausar não apaga nem materializa nada: a ocorrência do próprio dia da
 * pausa continua visível (pode já ter sido materializada) e as seguintes somem da série. Ao
 * retomar, as ocorrências do período pausado são gravadas como **exceções** (o mesmo registro
 * de "pular"): o atraso não vira lançamento e a próxima ocorrência é a primeira depois da
 * retomada. É a regra que o contrato pede para documentar em 2.5.
 *
 * Toda escrita de recorrência passa por `Core.mutate` com atividade e desfazer (I8). A
 * materialização é efeito de sistema: o lote de uma recorrência chama `createMany` do serviço
 * de lançamentos, que abre **uma** `Core.transaction` para o lote inteiro. Ali dentro, conta e
 * categoria são lidas uma vez, cada lançamento criado grava a **própria** atividade e o
 * documento de busca, o teto da soma é conferido no fim e o gancho de orçamento é chamado uma
 * vez por categoria × mês da rodada. O único parcial `(recurrence_id, occurrence_day)` segue
 * sendo a idempotência: uma corrida com outra execução volta e tenta dia a dia, contando como
 * conflito só o par que a outra gravou. Nenhum valor, descrição ou nome de conta vai para log.
 */

const MISSING_MESSAGE = 'Recorrência não encontrada.';
const CONFLICT_MESSAGE = 'A recorrência mudou em outra aba. Recarregue antes de salvar.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.financeRecurrences)} recorrências.`;
const ACCOUNT_MESSAGE = 'Conta não encontrada.';
const CATEGORY_MESSAGE = 'Categoria não encontrada.';
const AMOUNT_MESSAGE = 'Valor inválido para este tipo de lançamento.';
const DESCRIPTION_MESSAGE = `A descrição precisa ter de 1 a ${String(LIMITS.financeDescription)} caracteres.`;
const NOTE_MESSAGE = `A nota vai até ${String(LIMITS.financeNote)} caracteres.`;
const START_MESSAGE = `O início da recorrência não pode ser anterior a ${MIN_START_DAY}.`;
const END_MESSAGE = 'O fim da recorrência precisa ser no dia inicial ou depois.';
const SAME_ACCOUNT_MESSAGE = 'A conta de destino precisa ser diferente da conta de origem.';
const REMIND_MESSAGE = 'O aviso antecede o vencimento em 0 a 30 dias.';
const SKIP_MESSAGE = 'Este dia não é uma ocorrência da recorrência.';
const LIMIT_EXCEPTIONS_MESSAGE = 'A recorrência já tem o máximo de dias pulados.';
const LONG_PAUSE_MESSAGE =
  'A pausa foi longa demais para registrar os dias sem cobrança. Ajuste o início da recorrência.';
const SUBSCRIPTION_MESSAGE = 'Assinatura é uma recorrência de despesa.';
const NEXT_OCCURRENCES = 12;
const MAX_EXCEPTIONS = 500;
const MAX_REMIND_DAYS = 30;
/** Candidatos de expansão por rodada da materialização (mesmo desenho do horizonte). */
export const FINANCE_MATERIALIZE_BUDGET = 500;
/** Efetivações automáticas por rodada: consulta indexada e barata, independente da expansão. */
const AUTO_CLEAR_BATCH = 100;

/** Tipo da recorrência: mesma lista fechada do lançamento (2.3). */
export type FinanceRecurrenceKind = FinanceTransactionKind;

/**
 * Entrada de criação vista pelo serviço: o contrato traz `remindDaysBefore` já com o padrão
 * aplicado pela rota (`FINANCE_REMIND_DAYS_DEFAULT`), e chamadas diretas de domínio (testes,
 * importação) podem omiti-lo — o serviço aplica o mesmo padrão.
 */
export type FinanceRecurrenceCreate = Omit<FinanceRecurrenceCreateInput, 'remindDaysBefore'> & {
  readonly remindDaysBefore?: number;
};

/** Ponto de retomada da materialização entre rodadas (SEG-2-01). */
export interface FinanceMaterializeCursor {
  readonly recurrenceId: string;
  readonly occurrenceDay: string;
}

export interface FinanceMaterializeOptions {
  /** Retomada da rodada anterior; ausente começa do início da lista. */
  readonly after?: FinanceMaterializeCursor | null;
  /**
   * Só para teste: chamado logo **depois** da conferência de ocorrência já materializada e
   * antes da transação que cria o lançamento. É o que permite simular a outra execução
   * ganhando a corrida do índice único.
   */
  readonly beforeCreate?: (recurrenceId: string, occurrenceDay: string) => void;
}

export interface FinanceMaterializeResult {
  /** Lançamentos criados nesta rodada. */
  readonly created: number;
  /** Previstos com `auto_clear` efetivados nesta rodada. */
  readonly cleared: number;
  /** Ocorrências já materializadas encontradas na corrida (tratadas como sucesso). */
  readonly conflicts: number;
  /** Candidatos de expansão consumidos nesta rodada. */
  readonly iterations: number;
  /** Onde a rodada seguinte retoma; `null` quando o ciclo foi percorrido inteiro. */
  readonly nextCursor: FinanceMaterializeCursor | null;
  /** `true` quando o orçamento deixou ocorrências para a rodada seguinte. */
  readonly more: boolean;
}

export interface FinanceRecurrencesOptions {
  /** Só para teste: baixa o orçamento de candidatos por rodada. */
  readonly iterationBudget?: number;
  /**
   * Só para teste: gancho chamado antes de criar o lançamento da ocorrência, para simular a
   * outra execução ganhando a corrida do índice único.
   */
  readonly beforeCreate?: (recurrenceId: string, occurrenceDay: string) => void;
  /**
   * Gancho de orçamento (2.6/I10) repassado ao serviço de lançamentos: a materialização é uma
   * escrita de despesa como outra qualquer e precisa avaliar os alertas de 80 % e 100 %
   * (REV-5-06). A fiação liga em `services/index.ts`, como na instância das rotas.
   */
  readonly onExpenseChanged?: (ctx: Ctx, change: FinanceExpenseChange) => void;
}

export interface FinanceRecurrencesService {
  /** `GET /finance/recurrences`: todas as recorrências vivas, com as próximas ocorrências. */
  list(ctx: Ctx): FinanceRecurrenceList;
  get(ctx: Ctx, id: string): FinanceRecurrence;
  create(ctx: Ctx, input: FinanceRecurrenceCreate): FinanceRecurrence;
  update(ctx: Ctx, id: string, input: FinanceRecurrenceUpdateInput): FinanceRecurrence;
  /** Pausa sem apagar: a série some da agenda e do job até retomar. */
  pause(ctx: Ctx, id: string): FinanceRecurrence;
  /**
   * Retoma sem materializar o atraso: as ocorrências do período pausado viram exceções
   * (documentado no cabeçalho). Não faz nada quando a recorrência já está ativa.
   */
  resume(ctx: Ctx, id: string): FinanceRecurrence;
  remove(ctx: Ctx, id: string): void;
  /**
   * `POST /finance/recurrences/:id/skip`: grava a exceção e apaga o previsto do dia. Pular de
   * novo o mesmo dia é idempotente. O desfazer devolve a exceção; o lançamento previsto
   * daquele dia é recriado pela próxima rodada do job, porque a materialização é derivada.
   */
  skip(ctx: Ctx, id: string, day: string): FinanceRecurrence;
  /**
   * Job diário (4.7): materializa as ocorrências vencidas até `today` (padrão: hoje no fuso
   * do usuário) e efetiva os previstos com `auto_clear` cujo dia chegou. Idempotente e seguro
   * contra duas execuções pelo índice único; com orçamento, retoma na rodada seguinte.
   */
  materializeDue(
    ctx: Ctx,
    today?: string,
    options?: FinanceMaterializeOptions,
  ): FinanceMaterializeResult;
  /** Painel de Assinaturas (2.5): próxima cobrança e custo mensal e anual. */
  subscriptions(ctx: Ctx): FinanceSubscriptions;
}

/* ------------------------------------------------------------------------------------------------
 * Leitura de linhas e mapeamento do contrato
 * ---------------------------------------------------------------------------------------------- */

function findRow(db: CupulaDatabase, userId: string, id: string): FinanceRecurrenceRow | undefined {
  return db
    .select()
    .from(financeRecurrences)
    .where(and(scoped(financeRecurrences, userId), eq(financeRecurrences.id, id)))
    .get();
}

function findRecurrence(db: CupulaDatabase, userId: string, id: string): FinanceRecurrenceRow {
  const row = findRow(db, userId, id);
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

function findAccount(db: CupulaDatabase, userId: string, id: string): FinanceAccountRow {
  const row = db
    .select()
    .from(financeAccounts)
    .where(and(scoped(financeAccounts, userId), eq(financeAccounts.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(ACCOUNT_MESSAGE);
  }
  return row;
}

function findCategory(db: CupulaDatabase, userId: string, id: string): FinanceCategoryRow {
  const row = db
    .select()
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(CATEGORY_MESSAGE);
  }
  return row;
}

/**
 * Série vista pelo módulo puro: a pausa é resolvida aqui, no fuso do usuário, porque o banco
 * guarda o instante e a regra é de dia inteiro (2.5).
 */
function seriesOf(row: FinanceRecurrenceRow, timeZone: string): FinanceRecurrenceSeries {
  return {
    rrule: row.rrule,
    startDay: row.startDay,
    endDay: row.endDay,
    exceptions: row.exceptions ?? [],
    pausedFrom: row.pausedAt === null ? null : formatDay(row.pausedAt, timeZone),
    timeZone,
  };
}

/** Tags vivas de várias recorrências numa consulta só (I6). */
function tagIdsOf(
  db: CupulaDatabase,
  userId: string,
  ids: readonly string[],
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  if (ids.length === 0) {
    return result;
  }
  const rows = db
    .select({ entityId: taggings.entityId, tagId: taggings.tagId })
    .from(taggings)
    .innerJoin(tags, and(eq(tags.id, taggings.tagId), scoped(tags, userId)))
    .where(
      and(
        scoped(taggings, userId),
        eq(taggings.entityType, 'finance_recurrence'),
        inArray(taggings.entityId, [...ids]),
      ),
    )
    .orderBy(asc(taggings.tagId))
    .all();
  for (const row of rows) {
    const list = result.get(row.entityId) ?? [];
    list.push(row.tagId);
    result.set(row.entityId, list);
  }
  return result;
}

function tagIdsFor(db: CupulaDatabase, userId: string, id: string): string[] {
  return tagIdsOf(db, userId, [id]).get(id) ?? [];
}

/**
 * Próximas ocorrências a partir de hoje, até 12 (2.5). Inclui a de hoje: `nextOccurrence`
 * recebe o dia anterior como âncora.
 */
function nextOccurrencesOf(row: FinanceRecurrenceRow, timeZone: string, today: string): string[] {
  const series = seriesOf(row, timeZone);
  const days: string[] = [];
  let after = addDays(today, -1);
  for (let index = 0; index < NEXT_OCCURRENCES; index += 1) {
    const next = nextOccurrence(series, after);
    if (next === null) {
      break;
    }
    days.push(next);
    after = next;
  }
  return days;
}

function toRecurrence(
  row: FinanceRecurrenceRow,
  tagIds: readonly string[],
  nextOccurrences: readonly string[],
): FinanceRecurrence {
  return {
    id: row.id,
    kind: row.kind,
    amountCents: row.amountCents,
    accountId: row.accountId,
    transferAccountId: row.transferAccountId,
    categoryId: row.categoryId,
    description: row.description,
    note: row.note,
    paymentMethod: row.paymentMethod,
    rrule: row.rrule,
    startDay: row.startDay,
    endDay: row.endDay,
    remindDaysBefore: row.remindDaysBefore,
    autoClear: row.autoClear,
    isSubscription: row.isSubscription,
    paused: row.pausedAt !== null,
    nextOccurrences: [...nextOccurrences],
    pageId: row.pageId,
    tagIds: [...tagIds],
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Validação do modelo (2.3 e 2.5), sem duplicar a do lançamento na materialização
 * ---------------------------------------------------------------------------------------------- */

interface RecurrenceModel {
  readonly kind: FinanceTransactionKind;
  readonly amountCents: number;
  readonly accountId: string;
  readonly transferAccountId: string | null;
  readonly categoryId: string | null;
  readonly description: string;
  readonly note: string | null;
  readonly paymentMethod: FinancePaymentMethod | null;
  readonly rrule: string;
  readonly startDay: string;
  readonly endDay: string | null;
  readonly remindDaysBefore: number;
  readonly autoClear: boolean;
  readonly isSubscription: boolean;
}

function assertAmount(kind: FinanceTransactionKind, amountCents: number): void {
  if (!Number.isSafeInteger(amountCents)) {
    throw new ValidationError(AMOUNT_MESSAGE);
  }
  if (kind === 'adjustment') {
    if (amountCents === 0 || Math.abs(amountCents) > MONEY_MAX_CENTS) {
      throw new ValidationError(AMOUNT_MESSAGE);
    }
    return;
  }
  if (amountCents < 1 || amountCents > MONEY_MAX_CENTS) {
    throw new ValidationError(AMOUNT_MESSAGE);
  }
}

function assertText(description: string, note: string | null): void {
  if (description.trim().length === 0 || description.length > LIMITS.financeDescription) {
    throw new ValidationError(DESCRIPTION_MESSAGE);
  }
  if (note !== null && note.length > LIMITS.financeNote) {
    throw new ValidationError(NOTE_MESSAGE);
  }
}

/** Regra e datas da série, pela mesma validação que a expansão usa (2.5). */
function assertRule(model: RecurrenceModel, timeZone: string): void {
  parseDay(model.startDay);
  if (model.startDay < MIN_START_DAY) {
    throw new ValidationError(START_MESSAGE);
  }
  if (model.endDay !== null) {
    parseDay(model.endDay);
    if (model.endDay < model.startDay) {
      throw new ValidationError(END_MESSAGE);
    }
  }
  if (
    !Number.isInteger(model.remindDaysBefore) ||
    model.remindDaysBefore < 0 ||
    model.remindDaysBefore > MAX_REMIND_DAYS
  ) {
    throw new ValidationError(REMIND_MESSAGE);
  }
  if (model.isSubscription && model.kind !== 'expense') {
    throw new ValidationError(SUBSCRIPTION_MESSAGE);
  }
  // `occurrences` confere a gramática, o fim, as exceções e a pausa; um dia basta para ler a
  // regra, e nenhuma ocorrência no dia inicial (BYDAY que não casa) também é regra válida.
  occurrences(
    {
      rrule: model.rrule,
      startDay: model.startDay,
      endDay: model.endDay,
      exceptions: [],
      pausedFrom: null,
      timeZone,
    },
    model.startDay,
    model.startDay,
  );
}

/** Conta, destino e categoria do mesmo usuário, e coerência de tipo (2.3 e 6.2). */
function assertReferences(db: CupulaDatabase, userId: string, model: RecurrenceModel): void {
  assertAmount(model.kind, model.amountCents);
  assertText(model.description, model.note);

  findAccount(db, userId, model.accountId);
  if (model.kind === 'transfer') {
    if (model.transferAccountId === null) {
      throw new ValidationError('Transferência exige a conta de destino.');
    }
    if (model.transferAccountId === model.accountId) {
      throw new ValidationError(SAME_ACCOUNT_MESSAGE);
    }
    findAccount(db, userId, model.transferAccountId);
    if (model.categoryId !== null) {
      throw new ValidationError('Transferência não tem categoria.');
    }
  } else if (model.transferAccountId !== null) {
    throw new ValidationError('Só transferência tem conta de destino.');
  }

  if (model.kind === 'adjustment') {
    if (model.categoryId !== null) {
      throw new ValidationError('Ajuste não tem categoria.');
    }
  } else if (model.kind === 'income' || model.kind === 'expense') {
    if (model.categoryId === null) {
      throw new ValidationError('Receita e despesa exigem a categoria.');
    }
    const category = findCategory(db, userId, model.categoryId);
    if (category.kind !== model.kind) {
      throw new ValidationError('A categoria precisa ser do mesmo tipo do lançamento.');
    }
  }
  // A conta do cartão precisa de fechamento e vencimento só na materialização, quando a
  // fatura é calculada; aqui a simples existência dela basta (2.4).
}

function modelFromInput(input: FinanceRecurrenceCreate): RecurrenceModel {
  return {
    kind: input.kind,
    amountCents: input.amountCents,
    accountId: input.accountId,
    transferAccountId: input.transferAccountId ?? null,
    categoryId: input.categoryId ?? null,
    description: input.description,
    note: input.note ?? null,
    paymentMethod: input.paymentMethod ?? null,
    rrule: input.rrule,
    startDay: input.startDay,
    endDay: input.endDay ?? null,
    remindDaysBefore: input.remindDaysBefore ?? FINANCE_REMIND_DAYS_DEFAULT,
    autoClear: input.autoClear ?? false,
    isSubscription: input.isSubscription ?? false,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

export function createFinanceRecurrencesService(
  core: Core,
  options: FinanceRecurrencesOptions = {},
): FinanceRecurrencesService {
  const { db } = core;
  // A materialização cria despesa pelo serviço de lançamentos, com o mesmo gancho de orçamento
  // da instância das rotas (REV-5-06): sem ele, a assinatura de débito automático nunca avisa.
  const transactions: FinanceTransactionsService = createFinanceTransactionsService(core, {
    ...(options.onExpenseChanged === undefined
      ? {}
      : { onExpenseChanged: options.onExpenseChanged }),
  });
  const remindersService = createRemindersService(core);
  const tagsService = createTagsService(core);
  const iterationBudget = options.iterationBudget ?? FINANCE_MATERIALIZE_BUDGET;

  function todayOf(ctx: Ctx): { today: string; timeZone: string } {
    const timeZone = userTimeZone(db, ctx.userId);
    return { today: formatDay(ctx.now(), timeZone), timeZone };
  }

  function detailOf(ctx: Ctx, id: string): FinanceRecurrence {
    const row = findRecurrence(db, ctx.userId, id);
    const { today, timeZone } = todayOf(ctx);
    return toRecurrence(
      row,
      tagIdsFor(db, ctx.userId, id),
      nextOccurrencesOf(row, timeZone, today),
    );
  }

  function assertPage(ctx: Ctx, pageId: string | null): void {
    if (pageId === null) {
      return;
    }
    findLive(db, ctx.userId, pageId);
  }

  /** Apaga o previsto de um dia da recorrência, sem tocar no que já foi efetivado. */
  function discardPlannedDay(ctx: Ctx, recurrenceId: string, day: string | null): void {
    db.update(financeTransactions)
      .set(softDelete(ctx.now()))
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.recurrenceId, recurrenceId),
          eq(financeTransactions.status, 'planned'),
          day === null ? undefined : eq(financeTransactions.occurrenceDay, day),
        ),
      )
      .run();
  }

  /** Efetiva os previstos com `auto_clear` cujo dia chegou (4.7). */
  function autoClearDue(ctx: Ctx, today: string): number {
    const rows = db
      .select({ id: financeTransactions.id })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.status, 'planned'),
          eq(financeTransactions.autoClear, true),
          lte(financeTransactions.day, today),
        ),
      )
      .orderBy(asc(financeTransactions.day), asc(financeTransactions.createdAt))
      .limit(AUTO_CLEAR_BATCH)
      .all();
    let cleared = 0;
    for (const row of rows) {
      transactions.clear(ctx, row.id, {});
      cleared += 1;
    }
    return cleared;
  }

  /**
   * Materializa as ocorrências de **uma** recorrência num lote só (5.6 das medições).
   *
   * A criação em lote do serviço de lançamentos lê conta e categoria uma vez, grava uma
   * atividade por linha e confere o teto da soma no fim; o par `(recurrence_id,
   * occurrence_day)` entra no próprio `INSERT`, então o índice único continua sendo a
   * idempotência. O gancho de orçamento não é chamado linha a linha: os pares categoria × mês
   * voltam para a rodada avaliar uma vez (REV-5-06).
   *
   * A corrida com outra execução é tratada em duas etapas: se o lote inteiro voltar com o
   * único violado, cada dia é tentado sozinho, para contar como conflito só o par que a outra
   * execução gravou sem perder os demais.
   */
  function materializeDays(
    ctx: Ctx,
    row: FinanceRecurrenceRow,
    days: readonly string[],
    beforeCreate: FinanceMaterializeOptions['beforeCreate'],
  ): { created: number; conflicts: number; expenses: FinanceExpenseChange[] } {
    const inputs = days.map((day): FinanceTransactionBatchItem => ({
      kind: row.kind,
      day,
      amountCents: row.amountCents,
      accountId: row.accountId,
      description: row.description,
      note: row.note,
      paymentMethod: row.paymentMethod,
      status: row.autoClear ? 'cleared' : 'planned',
      autoClear: row.autoClear,
      recurrenceId: row.id,
      occurrenceDay: day,
      ...(row.transferAccountId === null ? {} : { transferAccountId: row.transferAccountId }),
      ...(row.categoryId === null ? {} : { categoryId: row.categoryId }),
      ...(row.pageId === null ? {} : { pageId: row.pageId }),
    }));
    // A simulação de corrida entra antes do lote: quem inserir o par aqui vence o índice único.
    for (const day of days) {
      beforeCreate?.(row.id, day);
    }
    try {
      const batch = transactions.createMany(ctx, inputs);
      return { created: batch.items.length, conflicts: 0, expenses: [...batch.expenses] };
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      let created = 0;
      let conflicts = 0;
      const expenses = new Map<string, FinanceExpenseChange>();
      for (const input of inputs) {
        try {
          const one = transactions.createMany(ctx, [input]);
          created += one.items.length;
          for (const change of one.expenses) {
            expenses.set(`${change.categoryId}\u0000${change.month}`, change);
          }
        } catch (inner) {
          if (!isUniqueViolation(inner)) {
            throw inner;
          }
          conflicts += 1;
        }
      }
      return { created, conflicts, expenses: [...expenses.values()] };
    }
  }

  return {
    list(ctx) {
      const { today, timeZone } = todayOf(ctx);
      const rows = db
        .select()
        .from(financeRecurrences)
        .where(scoped(financeRecurrences, ctx.userId))
        .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
        .limit(LIMITS.financeRecurrences)
        .all();
      const tagsById = tagIdsOf(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return {
        items: rows.map((row) =>
          toRecurrence(row, tagsById.get(row.id) ?? [], nextOccurrencesOf(row, timeZone, today)),
        ),
      };
    },

    get(ctx, id) {
      return detailOf(ctx, id);
    },

    create(ctx, input) {
      const id = newId();
      const { timeZone } = todayOf(ctx);
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência criada',
        },
        () => {
          assertBelowLimit(
            db,
            financeRecurrences,
            ctx.userId,
            LIMITS.financeRecurrences,
            TOO_MANY_MESSAGE,
          );
          assertPage(ctx, input.pageId ?? null);
          const model = modelFromInput(input);
          assertRule(model, timeZone);
          assertReferences(db, ctx.userId, model);
          const now = ctx.now();
          db.insert(financeRecurrences)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              kind: model.kind,
              amountCents: model.amountCents,
              accountId: model.accountId,
              transferAccountId: model.transferAccountId,
              categoryId: model.categoryId,
              description: model.description,
              note: model.note,
              paymentMethod: model.paymentMethod,
              rrule: model.rrule,
              startDay: model.startDay,
              endDay: model.endDay,
              exceptions: [],
              remindDaysBefore: model.remindDaysBefore,
              autoClear: model.autoClear,
              isSubscription: model.isSubscription,
              pausedAt: null,
              pageId: input.pageId ?? null,
              revision: 1,
            })
            .run();
          if (input.tagIds !== undefined) {
            tagsService.setTaggings(ctx, {
              entityType: 'finance_recurrence',
              entityId: id,
              tagIds: input.tagIds,
            });
          }
          return detailOf(ctx, id);
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência alterada',
        },
        () => {
          const row = findRecurrence(db, ctx.userId, id);
          if (row.revision !== input.baseRevision) {
            throw new ConflictError(CONFLICT_MESSAGE, {
              currentRevision: row.revision,
              updatedAt: row.updatedAt,
            });
          }
          if (input.pageId !== undefined && input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }
          const { timeZone } = todayOf(ctx);
          const model: RecurrenceModel = {
            kind: input.kind ?? row.kind,
            amountCents: input.amountCents ?? row.amountCents,
            accountId: input.accountId ?? row.accountId,
            transferAccountId:
              input.transferAccountId === undefined
                ? row.transferAccountId
                : input.transferAccountId,
            categoryId: input.categoryId === undefined ? row.categoryId : input.categoryId,
            description: input.description ?? row.description,
            note: input.note === undefined ? row.note : input.note,
            paymentMethod:
              input.paymentMethod === undefined ? row.paymentMethod : input.paymentMethod,
            rrule: input.rrule ?? row.rrule,
            startDay: input.startDay ?? row.startDay,
            endDay: input.endDay === undefined ? row.endDay : input.endDay,
            remindDaysBefore: input.remindDaysBefore ?? row.remindDaysBefore,
            autoClear: input.autoClear ?? row.autoClear,
            isSubscription: input.isSubscription ?? row.isSubscription,
          };
          assertRule(model, timeZone);
          assertReferences(db, ctx.userId, model);

          db.update(financeRecurrences)
            .set({
              kind: model.kind,
              amountCents: model.amountCents,
              accountId: model.accountId,
              transferAccountId: model.transferAccountId,
              categoryId: model.categoryId,
              description: model.description,
              note: model.note,
              paymentMethod: model.paymentMethod,
              rrule: model.rrule,
              startDay: model.startDay,
              endDay: model.endDay,
              remindDaysBefore: model.remindDaysBefore,
              autoClear: model.autoClear,
              isSubscription: model.isSubscription,
              pageId: input.pageId === undefined ? row.pageId : input.pageId,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
            .run();
          if (input.tagIds !== undefined) {
            tagsService.setTaggings(ctx, {
              entityType: 'finance_recurrence',
              entityId: id,
              tagIds: input.tagIds,
            });
          }
          return detailOf(ctx, id);
        },
      );
    },

    pause(ctx, id) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência pausada',
        },
        () => {
          const row = findRecurrence(db, ctx.userId, id);
          if (row.pausedAt === null) {
            db.update(financeRecurrences)
              .set({ pausedAt: ctx.now(), revision: row.revision + 1, ...touch(ctx.now()) })
              .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
              .run();
          }
          return detailOf(ctx, id);
        },
      );
    },

    resume(ctx, id) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência retomada',
        },
        () => {
          const row = findRecurrence(db, ctx.userId, id);
          if (row.pausedAt === null) {
            return detailOf(ctx, id);
          }
          const { today, timeZone } = todayOf(ctx);
          const pausedDay = formatDay(row.pausedAt, timeZone);
          // A regra documentada em 2.5: o período pausado não gera atraso. As ocorrências
          // dele viram exceções, então o job não materializa e a série segue do dia seguinte.
          const missed =
            pausedDay < today
              ? occurrences(
                  { ...seriesOf(row, timeZone), pausedFrom: null },
                  addDays(pausedDay, 1),
                  today,
                )
              : [];
          const merged = [...new Set([...(row.exceptions ?? []), ...missed])].sort();
          if (merged.length > MAX_EXCEPTIONS) {
            throw new ConflictError(LONG_PAUSE_MESSAGE);
          }
          db.update(financeRecurrences)
            .set({
              pausedAt: null,
              exceptions: merged,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
            .run();
          return detailOf(ctx, id);
        },
      );
    },

    remove(ctx, id) {
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Recorrência excluída',
        },
        () => {
          findRecurrence(db, ctx.userId, id);
          // Os vencimentos previstos e ainda não efetivados somem com a recorrência; o que
          // já foi efetivado fica como histórico (2.2).
          discardPlannedDay(ctx, id, null);
          // O aviso do vencimento não pode sobrar para uma recorrência que não existe mais.
          remindersService.clearPendingForItem(ctx, 'finance', id);
          db.update(financeRecurrences)
            .set(softDelete(ctx.now()))
            .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
            .run();
        },
      );
    },

    skip(ctx, id, day) {
      parseDay(day);
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_recurrence',
          entityId: id,
          summary: 'Ocorrência pulada',
        },
        () => {
          const row = findRecurrence(db, ctx.userId, id);
          const { timeZone } = todayOf(ctx);
          const series = seriesOf(row, timeZone);
          const exceptions = row.exceptions ?? [];
          if (!exceptions.includes(day) && occurrences(series, day, day).length === 0) {
            throw new ValidationError(SKIP_MESSAGE);
          }
          if (!exceptions.includes(day)) {
            if (exceptions.length >= MAX_EXCEPTIONS) {
              throw new ConflictError(LIMIT_EXCEPTIONS_MESSAGE);
            }
            db.update(financeRecurrences)
              .set({
                exceptions: [...exceptions, day].sort(),
                revision: row.revision + 1,
                ...touch(ctx.now()),
              })
              .where(and(scoped(financeRecurrences, ctx.userId), eq(financeRecurrences.id, id)))
              .run();
          }
          // Pular apaga o previsto daquele dia, se ainda não foi efetivado (2.5).
          discardPlannedDay(ctx, id, day);
          return detailOf(ctx, id);
        },
      );
    },

    materializeDue(ctx, today, materializeOptions = {}) {
      const { timeZone, today: todayOfClock } = todayOf(ctx);
      const todayDay = today ?? todayOfClock;
      parseDay(todayDay);

      const cleared = autoClearDue(ctx, todayDay);
      const rows = db
        .select()
        .from(financeRecurrences)
        .where(scoped(financeRecurrences, ctx.userId))
        .orderBy(asc(financeRecurrences.id))
        .limit(LIMITS.financeRecurrences)
        .all();

      const after = materializeOptions.after ?? null;
      const beforeCreate = materializeOptions.beforeCreate ?? options.beforeCreate;
      let budget = iterationBudget;
      let created = 0;
      let conflicts = 0;
      let iterations = 0;
      let more = false;
      let cursor: FinanceMaterializeCursor | null = null;
      /** Pares categoria × mês da rodada inteira: uma chamada do gancho por par (2.6). */
      const expenses = new Map<string, FinanceExpenseChange>();

      for (const row of rows) {
        if (after !== null && row.id < after.recurrenceId) {
          continue;
        }
        const from =
          after !== null && row.id === after.recurrenceId ? after.occurrenceDay : row.startDay;
        if (from > todayDay) {
          continue;
        }
        if (budget <= 0) {
          more = true;
          break;
        }
        const series = seriesOf(row, timeZone);
        let days: string[];
        const probe = Math.min(budget + 2, LIMITS.occurrencesPerSeries);
        try {
          days = occurrences(series, from, todayDay, probe);
        } catch (error) {
          if (!(error instanceof ValidationError)) {
            throw error;
          }
          // Regra gravada fora da validação (banco restaurado): a rodada segue, e o log leva
          // só o id da recorrência, nunca a descrição ou a regra.
          core.logger.warn('Recorrência com regra inválida; materialização ignorada.', {
            requestId: ctx.requestId,
            recurrenceId: row.id,
          });
          continue;
        }
        if (days.length === 0) {
          continue;
        }
        const resumeDay =
          after !== null && row.id === after.recurrenceId ? after.occurrenceDay : null;
        const existing = db
          .select({ occurrenceDay: financeTransactions.occurrenceDay })
          .from(financeTransactions)
          .where(
            and(
              scoped(financeTransactions, ctx.userId),
              eq(financeTransactions.recurrenceId, row.id),
            ),
          )
          .all();
        const materialized = new Set(
          existing
            .map((entry) => entry.occurrenceDay)
            .filter((entry): entry is string => entry !== null),
        );
        let handled = 0;
        let cut = false;
        const pending: string[] = [];
        for (const day of days) {
          // O expansor recomeça no dia do cursor (ele conta candidatos desde um pouco antes
          // da janela); o dia já processado é pulado sem gastar orçamento.
          if (resumeDay !== null && day <= resumeDay) {
            continue;
          }
          if (handled >= budget) {
            cut = true;
            break;
          }
          handled += 1;
          cursor = { recurrenceId: row.id, occurrenceDay: day };
          if (materialized.has(day)) {
            continue;
          }
          pending.push(day);
        }
        if (pending.length > 0) {
          try {
            const result = materializeDays(ctx, row, pending, beforeCreate);
            created += result.created;
            conflicts += result.conflicts;
            for (const change of result.expenses) {
              expenses.set(`${change.categoryId}\u0000${change.month}`, change);
            }
          } catch (error) {
            // Conta ou categoria apagada depois da recorrência, ou modelo antigo fora da
            // regra: a rodada segue com as outras séries. O log leva só o id.
            if (!(error instanceof NotFoundError) && !(error instanceof ValidationError)) {
              throw error;
            }
            core.logger.warn('Ocorrência não materializada; recorrência ignorada na rodada.', {
              requestId: ctx.requestId,
              recurrenceId: row.id,
            });
          }
        }
        budget -= handled;
        iterations += handled;
        // A sonda era `budget + 2`: ou o orçamento cortou, ou a expansão veio cheia e pode
        // haver mais dia depois dela. Nos dois casos a próxima rodada retoma no cursor.
        if (cut || days.length === probe) {
          more = true;
          break;
        }
      }

      // REV-5-06 (2.6 e I10): o alerta de orçamento é avaliado **uma vez por categoria × mês
      // da rodada**, depois de todas as inserções, e não a cada ocorrência.
      if (options.onExpenseChanged !== undefined) {
        for (const change of expenses.values()) {
          options.onExpenseChanged(ctx, change);
        }
      }
      if (!more) {
        cursor = null;
      }
      return { created, cleared, conflicts, iterations, nextCursor: cursor, more };
    },

    subscriptions(ctx) {
      const { today, timeZone } = todayOf(ctx);
      const rows = db
        .select()
        .from(financeRecurrences)
        .where(
          and(
            scoped(financeRecurrences, ctx.userId),
            eq(financeRecurrences.isSubscription, true),
            eq(financeRecurrences.kind, 'expense'),
          ),
        )
        .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
        .limit(LIMITS.financeRecurrences)
        .all();
      const items: FinanceSubscription[] = [];
      let totalAnnualCents = 0;
      for (const row of rows) {
        const next = nextOccurrence(seriesOf(row, timeZone), addDays(today, -1));
        if (next === null) {
          continue;
        }
        const cost = recurrenceCost(row.amountCents, row.rrule);
        items.push({
          recurrenceId: row.id,
          description: row.description,
          accountId: row.accountId,
          amountCents: row.amountCents,
          nextChargeDay: next,
          monthlyCents: cost.monthlyCents,
          annualCents: cost.annualCents,
        });
        totalAnnualCents += cost.annualCents;
        if (!Number.isSafeInteger(totalAnnualCents)) {
          throw new ValidationError('O total anual das assinaturas passou do limite.');
        }
      }
      return { items, totalAnnualCents };
    },
  };
}
