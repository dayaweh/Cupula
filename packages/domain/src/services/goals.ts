import { and, asc, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import { LIMITS, MIN_START_DAY } from '@cupula/contracts';
import type {
  Goal,
  GoalCheckin,
  GoalCheckinInput,
  GoalCreateInput,
  GoalDetail,
  GoalFinanceMetric,
  GoalHabitMetric,
  GoalKind,
  GoalList,
  GoalListQuery,
  GoalMilestone,
  GoalMilestoneCreateInput,
  GoalMilestoneOrderInput,
  GoalMilestoneUpdateInput,
  GoalOrderInput,
  GoalProgress,
  GoalProgressSummary,
  GoalSeriesPoint,
  GoalSource,
  GoalUpdateInput,
} from '@cupula/contracts';
import {
  cupolaMembers,
  financeAccounts,
  goalCheckins,
  goalFinanceAccounts,
  goalMilestones,
  goals,
  habits,
  lifeAreas,
  newId,
  pages,
  projects,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  Goal as GoalRow,
  GoalCheckin as GoalCheckinRow,
  GoalMilestone as GoalMilestoneRow,
  JsonObject,
} from '@cupula/db';
import { formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import {
  currentValue as normalizedCurrentValue,
  percent as percentOf,
  projection as projectionOf,
  series as seriesOf,
  status as statusOf,
} from '../goals/progress.ts';
import type { GoalProgressInput } from '../goals/progress.ts';
import { createGoalSourceRegistry } from '../goals/sources.ts';
import type { GoalSourceRegistry, GoalSourceResult } from '../goals/sources.ts';
import { assertBelowLimit } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { userTimeZone } from './settings.ts';

/**
 * `GoalsService` (contrato da fase 4, seções 2.6, 3.4, 4.3, 5.2, 6.2 e 6.3).
 *
 * Decisões que valem para o arquivo inteiro:
 *
 * - **Progresso é cálculo de leitura.** Nenhum valor, percentual ou status é denormalizado
 *   na linha da meta: `get`, `list` e `progress` resolvem a fonte (`goals/sources.ts`) e
 *   aplicam `goals/progress.ts` na hora. A meta alimentada por hábito muda sozinha quando o
 *   hábito registra, sem o serviço de hábitos conhecer metas (I4). A lista lê as fontes e os
 *   marcos em lote, sem N+1 (REV-4-07).
 * - **`completed_at` é a única marca gravada.** Ao atingir o alvo (ou todos os marcos) ele é
 *   gravado; corrigir um registro para baixo do alvo reabre e limpa a data. Na meta numérica
 *   a data é derivada do valor, então a sincronização acontece em toda avaliação — inclusive
 *   na leitura, porque o registro do hábito muda a meta sem uma escrita dela (REV-4-16). Em
 *   `boolean` e `milestones` o dono também conclui e reabre pelos métodos próprios.
 * - **Toda escrita passa por `Core.mutate`** (I8), com atividade e desfazer. O `goal_order`
 *   tem retrato próprio (ordem inteira) e manipulador registrado na construção, como
 *   `task_move`; `services/index.ts` não registra de novo.
 * - **Referências do mesmo dono** (`life_area_id`, `habit_id`, `page_id`, marco e check-in)
 *   são conferidas antes da escrita; id de outro usuário responde não encontrado (6.2).
 * - **Tetos**: 200 metas vivas, 50 marcos por meta e 2 000 check-ins por meta (6.3).
 */

const MISSING_MESSAGE = 'Meta não encontrada.';
const MILESTONE_MISSING_MESSAGE = 'Marco da meta não encontrado.';
const CHECKIN_MISSING_MESSAGE = 'Registro de progresso não encontrado.';
const LIFE_AREA_MESSAGE = 'Área da vida não encontrada.';
const HABIT_MESSAGE = 'Hábito não encontrado.';
const FINANCE_ACCOUNT_MESSAGE = 'Conta não encontrada.';
const PAGE_MESSAGE = 'Nota não encontrada.';
const PROJECT_MESSAGE = 'Projeto não encontrado.';
const CONFLICT_MESSAGE = 'A meta mudou em outra aba. Recarregue antes de salvar.';
const TOO_MANY_GOALS_MESSAGE = 'Limite de metas atingido.';
const TOO_MANY_MILESTONES_MESSAGE = `Uma meta vai até ${String(LIMITS.goalMilestones)} marcos.`;
const TOO_MANY_CHECKINS_MESSAGE = `Uma meta vai até ${String(LIMITS.goalCheckins)} registros de progresso.`;

/** Tipo de atividade da reordenação de metas, sem tabela própria (padrão de `task_move`). */
export const GOAL_ORDER_TYPE = 'goal_order';

/* ------------------------------------------------------------------------------------------------
 * Leitura de linhas
 * ---------------------------------------------------------------------------------------------- */

function goalRow(db: CupulaDatabase, userId: string, id: string): GoalRow | undefined {
  return db
    .select()
    .from(goals)
    .where(and(scoped(goals, userId), eq(goals.id, id)))
    .get();
}

function findGoal(db: CupulaDatabase, userId: string, id: string): GoalRow {
  const row = goalRow(db, userId, id);
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

/** Metas vivas (arquivadas incluídas) na ordem da lista, com o teto do contrato. */
function liveGoalsInOrder(db: CupulaDatabase, userId: string): GoalRow[] {
  return db
    .select()
    .from(goals)
    .where(scoped(goals, userId))
    .orderBy(asc(goals.position), asc(goals.id))
    .limit(LIMITS.goals)
    .all();
}

function milestonesOf(db: CupulaDatabase, userId: string, goalId: string): GoalMilestoneRow[] {
  return db
    .select()
    .from(goalMilestones)
    .where(and(scoped(goalMilestones, userId), eq(goalMilestones.goalId, goalId)))
    .orderBy(asc(goalMilestones.position), asc(goalMilestones.id))
    .limit(LIMITS.goalMilestones)
    .all();
}

function checkinsOf(db: CupulaDatabase, userId: string, goalId: string): GoalCheckinRow[] {
  return db
    .select()
    .from(goalCheckins)
    .where(and(scoped(goalCheckins, userId), eq(goalCheckins.goalId, goalId)))
    .orderBy(asc(goalCheckins.day), asc(goalCheckins.createdAt), asc(goalCheckins.id))
    .limit(LIMITS.goalCheckins)
    .all();
}

/**
 * Marcos de várias metas numa consulta só (REV-4-07): a lista não paga um `select` por meta.
 * O teto por meta continua valendo, e a ordem é a mesma de `milestonesOf`.
 */
function milestonesOfMany(
  db: CupulaDatabase,
  userId: string,
  goalIds: readonly string[],
): Map<string, GoalMilestoneRow[]> {
  const byGoal = new Map<string, GoalMilestoneRow[]>();
  if (goalIds.length === 0) {
    return byGoal;
  }
  const rows = db
    .select()
    .from(goalMilestones)
    .where(and(scoped(goalMilestones, userId), inArray(goalMilestones.goalId, [...goalIds])))
    .orderBy(asc(goalMilestones.goalId), asc(goalMilestones.position), asc(goalMilestones.id))
    .all();
  for (const row of rows) {
    const list = byGoal.get(row.goalId);
    if (list === undefined) {
      byGoal.set(row.goalId, [row]);
    } else {
      list.push(row);
    }
  }
  return byGoal;
}

function findMilestone(
  db: CupulaDatabase,
  userId: string,
  goalId: string,
  milestoneId: string,
): GoalMilestoneRow {
  const row = db
    .select()
    .from(goalMilestones)
    .where(
      and(
        scoped(goalMilestones, userId),
        eq(goalMilestones.goalId, goalId),
        eq(goalMilestones.id, milestoneId),
      ),
    )
    .get();
  if (row === undefined) {
    throw new NotFoundError(MILESTONE_MISSING_MESSAGE);
  }
  return row;
}

function findCheckin(
  db: CupulaDatabase,
  userId: string,
  goalId: string,
  checkinId: string,
): GoalCheckinRow {
  const row = db
    .select()
    .from(goalCheckins)
    .where(
      and(
        scoped(goalCheckins, userId),
        eq(goalCheckins.goalId, goalId),
        eq(goalCheckins.id, checkinId),
      ),
    )
    .get();
  if (row === undefined) {
    throw new NotFoundError(CHECKIN_MISSING_MESSAGE);
  }
  return row;
}

function countMilestones(db: CupulaDatabase, userId: string, goalId: string): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(goalMilestones)
    .where(and(scoped(goalMilestones, userId), eq(goalMilestones.goalId, goalId)))
    .get();
  return row?.n ?? 0;
}

function countCheckins(db: CupulaDatabase, userId: string, goalId: string): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(goalCheckins)
    .where(and(scoped(goalCheckins, userId), eq(goalCheckins.goalId, goalId)))
    .get();
  return row?.n ?? 0;
}

/* ------------------------------------------------------------------------------------------------
 * Contas ligadas à meta financeira (contrato da fase 5, 2.7)
 * ---------------------------------------------------------------------------------------------- */

/** Contas de uma meta `finance` no contrato de saída e o aviso de conta removida ou arquivada. */
interface FinanceLinks {
  readonly accountIds: readonly string[];
  readonly warning: boolean;
}

const NO_FINANCE_LINKS: FinanceLinks = { accountIds: [], warning: false };

interface FinanceLinkRow {
  readonly accountId: string;
  readonly archivedAt: number | null;
  readonly deletedAt: number | null;
}

function linksFromRows(rows: readonly FinanceLinkRow[]): FinanceLinks {
  return {
    accountIds: rows.map((row) => row.accountId),
    warning: rows.some((row) => row.archivedAt !== null || row.deletedAt !== null),
  };
}

/** Contas ligadas a uma meta, com o estado de cada conta numa consulta só (índice do par). */
function financeLinksOf(db: CupulaDatabase, userId: string, goalId: string): FinanceLinks {
  const rows = db
    .select({
      accountId: goalFinanceAccounts.accountId,
      archivedAt: financeAccounts.archivedAt,
      deletedAt: financeAccounts.deletedAt,
    })
    .from(goalFinanceAccounts)
    .innerJoin(
      financeAccounts,
      and(
        eq(financeAccounts.id, goalFinanceAccounts.accountId),
        eq(financeAccounts.userId, userId),
      ),
    )
    .where(and(scoped(goalFinanceAccounts, userId), eq(goalFinanceAccounts.goalId, goalId)))
    .orderBy(asc(goalFinanceAccounts.createdAt), asc(goalFinanceAccounts.id))
    .all();
  return linksFromRows(rows);
}

/** Contas de várias metas numa consulta só, para a lista não pagar N+1 (REV-4-07). */
function financeLinksOfMany(
  db: CupulaDatabase,
  userId: string,
  goalIds: readonly string[],
): Map<string, FinanceLinks> {
  const byGoal = new Map<string, FinanceLinkRow[]>();
  if (goalIds.length === 0) {
    return new Map();
  }
  const rows = db
    .select({
      goalId: goalFinanceAccounts.goalId,
      accountId: goalFinanceAccounts.accountId,
      archivedAt: financeAccounts.archivedAt,
      deletedAt: financeAccounts.deletedAt,
    })
    .from(goalFinanceAccounts)
    .innerJoin(
      financeAccounts,
      and(
        eq(financeAccounts.id, goalFinanceAccounts.accountId),
        eq(financeAccounts.userId, userId),
      ),
    )
    .where(
      and(scoped(goalFinanceAccounts, userId), inArray(goalFinanceAccounts.goalId, [...goalIds])),
    )
    .orderBy(
      asc(goalFinanceAccounts.goalId),
      asc(goalFinanceAccounts.createdAt),
      asc(goalFinanceAccounts.id),
    )
    .all();
  for (const row of rows) {
    const entry = {
      accountId: row.accountId,
      archivedAt: row.archivedAt,
      deletedAt: row.deletedAt,
    };
    const list = byGoal.get(row.goalId);
    if (list === undefined) {
      byGoal.set(row.goalId, [entry]);
    } else {
      list.push(entry);
    }
  }
  const result = new Map<string, FinanceLinks>();
  for (const [goalId, list] of byGoal) {
    result.set(goalId, linksFromRows(list));
  }
  return result;
}

/* ------------------------------------------------------------------------------------------------
 * Conversão para o contrato
 * ---------------------------------------------------------------------------------------------- */

function toMilestone(row: GoalMilestoneRow): GoalMilestone {
  return {
    id: row.id,
    goalId: row.goalId,
    title: row.title,
    dueDay: row.dueDay,
    doneAt: row.doneAt,
    position: row.position,
  };
}

function toCheckin(row: GoalCheckinRow): GoalCheckin {
  return {
    id: row.id,
    goalId: row.goalId,
    day: row.day,
    value: row.value,
    note: row.note,
    createdAt: row.createdAt,
  };
}

/**
 * A linha no formato do contrato, com um progresso provisório. As funções puras de
 * `progress.ts` só leem os campos da meta; o progresso de verdade é calculado logo depois
 * e substitui o provisório.
 */
function goalContract(row: GoalRow, links: FinanceLinks = NO_FINANCE_LINKS): Goal {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    lifeAreaId: row.lifeAreaId,
    kind: row.kind,
    unit: row.unit,
    startValue: row.startValue,
    targetValue: row.targetValue,
    source: row.source,
    habitId: row.habitId,
    habitMetric: row.habitMetric,
    financeMetric: row.financeMetric,
    financeAccountIds: [...links.accountIds],
    // Fase 6 (2.8): a fonte `project` resolve projeto e flags na pista B6; até lá, a saída
    // mantém o contrato com projeto nulo e as duas flags falsas.
    projectId: row.projectId,
    projectRemoved: false,
    projectCancelled: false,
    startDay: row.startDay,
    dueDay: row.dueDay,
    completedAt: row.completedAt,
    archivedAt: row.archivedAt,
    pageId: row.pageId,
    position: row.position,
    revision: row.revision,
    habitRemoved: false,
    financeAccountWarning: links.warning,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    progress: { currentValue: 0, percent: 0, status: 'on_track' },
  };
}

/* ------------------------------------------------------------------------------------------------
 * Reordenação de metas e desfazer
 * ---------------------------------------------------------------------------------------------- */

function applyGoalOrder(
  db: CupulaDatabase,
  userId: string,
  ids: readonly string[],
  now: number,
): void {
  const positions = new Map(liveGoalsInOrder(db, userId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) === position) {
      return;
    }
    db.update(goals)
      .set({ position, ...touch(now) })
      .where(and(eq(goals.userId, userId), eq(goals.id, id)))
      .run();
  });
}

function readIds(snapshot: Record<string, unknown>): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem das metas inválido.');
  }
  return ids.filter((id): id is string => typeof id === 'string');
}

/**
 * Desfazer da reordenação: o retrato é a ordem inteira das metas vivas. Criar, excluir ou
 * mover uma meta depois faz o desfazer recusar em vez de embaralhar a lista (mesmo padrão
 * de `life_area_order`).
 */
export const goalOrderUndo: UndoHandler = {
  type: GOAL_ORDER_TYPE,
  snapshot(db, userId) {
    return { ids: liveGoalsInOrder(db, userId).map((row) => row.id) };
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyGoalOrder(db, userId, readIds(snapshot), now);
  },
};

/* ------------------------------------------------------------------------------------------------
 * Conversão para manual: meta, check-in e desfazer numa entrada só (REV-4-06)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Tipo da conversão de meta por hábito para manual. Não tem tabela própria: o retrato leva os
 * campos da meta que a conversão altera **e** os ids dos check-ins vivos, para o desfazer
 * devolver a meta a `source = habit` e remover o registro que a conversão criou — tudo na
 * mesma entrada de atividade (I8). Um tipo próprio evita trocar o retrato da meta inteira
 * (com até 2 000 check-ins) em toda alteração comum.
 */
export const GOAL_CONVERT_TYPE = 'goal_convert';

interface GoalConvertSnapshot {
  readonly source: GoalSource;
  readonly habitId: string | null;
  readonly habitMetric: GoalHabitMetric | null;
  readonly projectId: string | null;
  readonly completedAt: number | null;
  readonly revision: number;
  readonly checkinIds: readonly string[];
}

function liveCheckinIds(db: CupulaDatabase, userId: string, goalId: string): string[] {
  return db
    .select({ id: goalCheckins.id })
    .from(goalCheckins)
    .where(and(scoped(goalCheckins, userId), eq(goalCheckins.goalId, goalId)))
    .orderBy(asc(goalCheckins.id))
    .all()
    .map((row) => row.id);
}

/**
 * Retrato determinístico da conversão: os campos da meta que mudam e o conjunto de check-ins
 * vivos. Antes da escrita o conjunto tem os registros anteriores; depois, mais o criado.
 */
function goalConvertSnapshot(
  db: CupulaDatabase,
  userId: string,
  goalId: string,
): JsonObject | null {
  const row = goalRow(db, userId, goalId);
  if (row === undefined) {
    return null;
  }
  return {
    source: row.source,
    habitId: row.habitId,
    habitMetric: row.habitMetric,
    projectId: row.projectId,
    completedAt: row.completedAt,
    revision: row.revision,
    checkinIds: liveCheckinIds(db, userId, goalId),
  };
}

function readConvertSnapshot(snapshot: JsonObject): GoalConvertSnapshot {
  const { source, habitId, habitMetric, projectId, completedAt, revision, checkinIds } = snapshot;
  if (
    (source !== 'manual' && source !== 'habit' && source !== 'project') ||
    (habitId !== null && typeof habitId !== 'string') ||
    (habitMetric !== null && habitMetric !== 'sum' && habitMetric !== 'days') ||
    (projectId !== null && typeof projectId !== 'string') ||
    (completedAt !== null && typeof completedAt !== 'number') ||
    typeof revision !== 'number' ||
    !Array.isArray(checkinIds) ||
    !checkinIds.every((id) => typeof id === 'string')
  ) {
    throw new ValidationError('Retrato da conversão da meta inválido.');
  }
  return {
    source,
    habitId,
    habitMetric,
    projectId,
    completedAt,
    revision,
    checkinIds: checkinIds.filter((id): id is string => typeof id === 'string'),
  };
}

/** Volta a meta ao estado do retrato e apaga o check-in que a conversão criou. */
function applyGoalConvertState(
  db: CupulaDatabase,
  userId: string,
  goalId: string,
  snapshot: GoalConvertSnapshot,
  now: number,
): void {
  db.update(goals)
    .set({
      source: snapshot.source,
      habitId: snapshot.habitId,
      habitMetric: snapshot.habitMetric,
      projectId: snapshot.projectId,
      completedAt: snapshot.completedAt,
      revision: snapshot.revision,
      ...touch(now),
    })
    .where(and(eq(goals.userId, userId), eq(goals.id, goalId)))
    .run();

  const keep = new Set(snapshot.checkinIds);
  const live = db
    .select({ id: goalCheckins.id })
    .from(goalCheckins)
    .where(and(scoped(goalCheckins, userId), eq(goalCheckins.goalId, goalId)))
    .all();
  for (const row of live) {
    if (keep.has(row.id)) {
      continue;
    }
    db.update(goalCheckins)
      .set(softDelete(now))
      .where(and(eq(goalCheckins.userId, userId), eq(goalCheckins.id, row.id)))
      .run();
  }
}

/** Desfazer da conversão: meta de volta a `habit` e check-in da conversão apagado (I8). */
export const goalConvertUndo: UndoHandler = {
  type: GOAL_CONVERT_TYPE,
  snapshot(db, userId, entityId) {
    return goalConvertSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    applyGoalConvertState(db, userId, entityId, readConvertSnapshot(snapshot), now);
  },
};

/* ------------------------------------------------------------------------------------------------
 * Validação dos campos da meta
 * ---------------------------------------------------------------------------------------------- */

interface GoalFields {
  readonly kind: GoalKind;
  readonly source: GoalSource;
  readonly unit: string | null;
  readonly startValue: number | null;
  readonly targetValue: number | null;
  readonly habitId: string | null;
  readonly habitMetric: GoalHabitMetric | null;
  readonly financeMetric: GoalFinanceMetric | null;
  readonly financeAccountCount: number;
  readonly projectId: string | null;
  readonly startDay: string;
  readonly dueDay: string | null;
}

function assertFiniteValue(value: number): number {
  if (!Number.isFinite(value)) {
    throw new ValidationError('Valor de meta inválido.');
  }
  return value;
}

/**
 * Coerência entre campos depois de aplicar o patch (o contrato confere o que veio; aqui o
 * estado inteiro é conferido, porque a linha gravada precisa continuar válida).
 */
function assertGoalFields(fields: GoalFields): void {
  // Piso do dia de início (6.1 e SEG-4-01): o contrato recusa cedo, e o serviço repete para
  // a chamada direta e para a importação. Sem ele a métrica `days` varreria séculos.
  if (fields.startDay < MIN_START_DAY) {
    throw new ValidationError(`O início da meta não pode ser anterior a ${MIN_START_DAY}.`);
  }
  if (fields.kind === 'numeric') {
    if (fields.startValue === null || fields.targetValue === null) {
      throw new ValidationError('Meta numérica exige valor inicial e alvo.');
    }
    assertFiniteValue(fields.startValue);
    assertFiniteValue(fields.targetValue);
    if (fields.startValue === fields.targetValue) {
      throw new ValidationError('O alvo precisa ser diferente do valor inicial.');
    }
  } else {
    if (fields.startValue !== null || fields.targetValue !== null) {
      throw new ValidationError('Só meta numérica tem valor inicial e alvo.');
    }
    if (fields.unit !== null) {
      throw new ValidationError('Só meta numérica tem unidade.');
    }
  }

  if (fields.source === 'habit') {
    if (fields.kind !== 'numeric') {
      throw new ValidationError('Meta alimentada por hábito só pode ser numérica.');
    }
    if (fields.habitId === null) {
      throw new ValidationError('Meta alimentada por hábito exige o hábito.');
    }
    if (fields.habitMetric === null) {
      throw new ValidationError('Meta alimentada por hábito exige a métrica.');
    }
  } else if (fields.habitId !== null || fields.habitMetric !== null) {
    throw new ValidationError('Só meta alimentada por hábito tem hábito e métrica.');
  }

  // Fonte `finance` (contrato da fase 5, 2.7): só numérica, com métrica e ao menos uma conta.
  // A conta em si é conferida no serviço, que responde 404 para id de outro dono (6.2).
  if (fields.source === 'finance') {
    if (fields.kind !== 'numeric') {
      throw new ValidationError('Meta financeira só pode ser numérica.');
    }
    if (fields.financeMetric === null) {
      throw new ValidationError('Meta financeira exige a métrica.');
    }
    if (fields.financeAccountCount === 0) {
      throw new ValidationError('Meta financeira exige ao menos uma conta.');
    }
    if (fields.unit !== null && fields.unit !== 'R$') {
      throw new ValidationError('A unidade da meta financeira é "R$".');
    }
  } else if (fields.financeMetric !== null || fields.financeAccountCount > 0) {
    throw new ValidationError('Só meta financeira tem métrica e contas de finanças.');
  }

  // Fonte `project` (contrato da fase 6, 2.8): só numérica, com a unidade fixa "tarefas" e
  // um projeto acessível ao dono da meta (o 404 da referência é do serviço).
  if (fields.source === 'project') {
    if (fields.kind !== 'numeric') {
      throw new ValidationError('Meta de projeto só pode ser numérica.');
    }
    if (fields.projectId === null) {
      throw new ValidationError('Meta de projeto exige o projeto.');
    }
    if (fields.unit !== null && fields.unit !== 'tarefas') {
      throw new ValidationError('A unidade da meta de projeto é "tarefas".');
    }
  } else if (fields.projectId !== null) {
    throw new ValidationError('Só meta de projeto tem projeto ligado.');
  }

  if (fields.dueDay !== null && fields.dueDay < fields.startDay) {
    throw new ValidationError('O prazo precisa ser no mesmo dia do início ou depois.');
  }
}

function assertTitle(title: string, max: number): string {
  const trimmed = title.trim();
  if (trimmed.length === 0) {
    throw new ValidationError('O título precisa de um texto.');
  }
  if (trimmed.length > max) {
    throw new ValidationError(`O título vai até ${String(max)} caracteres.`);
  }
  return trimmed;
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

/** Fontes injetáveis; sem elas o serviço monta o registro da fase 4 (I10). */
export interface GoalsServiceOptions {
  readonly sources?: GoalSourceRegistry;
}

export interface GoalsService {
  /** `GET /goals`: lista com progresso resumido, filtrada por status e arquivamento. */
  list(ctx: Ctx, query: GoalListQuery): GoalList;
  get(ctx: Ctx, id: string): GoalDetail;
  create(ctx: Ctx, input: GoalCreateInput): GoalDetail;
  update(ctx: Ctx, id: string, input: GoalUpdateInput): GoalDetail;
  archive(ctx: Ctx, id: string): GoalDetail;
  unarchive(ctx: Ctx, id: string): GoalDetail;
  /** Exclusão lógica da meta; marcos e check-ins ficam para o desfazer e o histórico. */
  remove(ctx: Ctx, id: string): void;
  reorder(ctx: Ctx, input: GoalOrderInput): GoalList;
  /** Conclui `boolean` e `milestones`; a numérica conclui ao atingir o alvo. */
  complete(ctx: Ctx, id: string): GoalDetail;
  reopen(ctx: Ctx, id: string): GoalDetail;
  /** Registro manual de progresso; meta de hábito recusa (2.6). */
  addCheckin(ctx: Ctx, id: string, input: GoalCheckinInput): GoalDetail;
  removeCheckin(ctx: Ctx, id: string, checkinId: string): GoalDetail;
  addMilestone(ctx: Ctx, id: string, input: GoalMilestoneCreateInput): GoalDetail;
  updateMilestone(
    ctx: Ctx,
    id: string,
    milestoneId: string,
    input: GoalMilestoneUpdateInput,
  ): GoalDetail;
  removeMilestone(ctx: Ctx, id: string, milestoneId: string): GoalDetail;
  reorderMilestones(ctx: Ctx, id: string, input: GoalMilestoneOrderInput): GoalDetail;
  /** `GET /goals/:id/progress`: série real, reta ideal, projeção e status (4.1 e 5.2). */
  progress(ctx: Ctx, id: string): GoalProgress;
}

interface EvaluatedGoal {
  readonly goal: Goal;
  readonly milestones: readonly GoalMilestoneRow[];
  readonly real: readonly GoalSeriesPoint[];
  readonly habitRemoved: boolean;
  readonly input: GoalProgressInput;
}

export function createGoalsService(core: Core, options: GoalsServiceOptions = {}): GoalsService {
  const { db } = core;
  const sources = options.sources ?? createGoalSourceRegistry();

  // `services/index.ts` é do orquestrador (B2 nesta onda): o manipulador da ordem nasce
  // aqui, uma vez por cofre, como em `createTasksService`.
  if (core.registry.findUndoHandler(GOAL_ORDER_TYPE) === undefined) {
    core.registry.registerUndoHandler(goalOrderUndo);
  }
  // A conversão para manual tem retrato próprio (meta + check-in), então também nasce aqui.
  if (core.registry.findUndoHandler(GOAL_CONVERT_TYPE) === undefined) {
    core.registry.registerUndoHandler(goalConvertUndo);
  }

  function todayIn(ctx: Ctx): { readonly today: string; readonly timeZone: string } {
    const timeZone = userTimeZone(db, ctx.userId);
    return { today: formatDay(ctx.now(), timeZone), timeZone };
  }

  function assertRevision(row: GoalRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError(CONFLICT_MESSAGE, {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  function assertLifeArea(ctx: Ctx, lifeAreaId: string): void {
    const row = db
      .select({ id: lifeAreas.id })
      .from(lifeAreas)
      .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, lifeAreaId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(LIFE_AREA_MESSAGE);
    }
  }

  function assertHabit(ctx: Ctx, habitId: string): void {
    const row = db
      .select({ id: habits.id })
      .from(habits)
      .where(and(scoped(habits, ctx.userId), eq(habits.id, habitId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(HABIT_MESSAGE);
    }
  }

  /** Conta da meta financeira: id de outro dono ou inexistente responde 404 (6.2). */
  function assertFinanceAccount(ctx: Ctx, accountId: string): void {
    const row = db
      .select({ id: financeAccounts.id })
      .from(financeAccounts)
      .where(and(scoped(financeAccounts, ctx.userId), eq(financeAccounts.id, accountId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(FINANCE_ACCOUNT_MESSAGE);
    }
  }

  function assertPage(ctx: Ctx, pageId: string): void {
    const row = db
      .select({ id: pages.id })
      .from(pages)
      .where(and(scoped(pages, ctx.userId), eq(pages.id, pageId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(PAGE_MESSAGE);
    }
  }

  /**
   * Projeto da meta (fase 6, 2.8): precisa existir, estar vivo e o dono da meta ser membro da
   * cúpula dele. Id de cúpula alheia responde 404, como toda referência de outro dono (6.2).
   */
  function assertProject(ctx: Ctx, projectId: string): void {
    const row = db
      .select({ id: projects.id })
      .from(projects)
      .innerJoin(
        cupolaMembers,
        and(
          eq(cupolaMembers.cupolaId, projects.cupolaId),
          eq(cupolaMembers.userId, ctx.userId),
          isNull(cupolaMembers.deletedAt),
        ),
      )
      .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(PROJECT_MESSAGE);
    }
  }

  /** Valor atual e série real entregues pela fonte registrada em `goals.source`. */
  function readSource(
    ctx: Ctx,
    row: GoalRow,
    today: string,
    timeZone: string,
    links: FinanceLinks = NO_FINANCE_LINKS,
  ): GoalSourceResult {
    return sources.get(row.source).read({
      db,
      userId: ctx.userId,
      goal: goalContract(row, links),
      today,
      timeZone,
    });
  }

  /**
   * Resolve as fontes de todas as metas numéricas da lista: uma leitura em lote por fonte
   * (REV-4-07), com uma consulta por família, em vez de uma por meta. Fonte sem `readMany`
   * cai no `read` meta a meta, como uma fonte nova das fases 5 e 6 pode fazer.
   */
  function readSources(
    ctx: Ctx,
    rows: readonly GoalRow[],
    today: string,
    timeZone: string,
    links: Map<string, FinanceLinks>,
  ): Map<string, GoalSourceResult> {
    const results = new Map<string, GoalSourceResult>();
    const bySource = new Map<string, Goal[]>();
    for (const row of rows) {
      if (row.kind !== 'numeric') {
        continue;
      }
      const goal = goalContract(row, links.get(row.id) ?? NO_FINANCE_LINKS);
      const list = bySource.get(row.source);
      if (list === undefined) {
        bySource.set(row.source, [goal]);
      } else {
        list.push(goal);
      }
    }

    for (const [sourceId, goals] of bySource) {
      const source = sources.get(sourceId);
      if (source.readMany !== undefined) {
        for (const [goalId, result] of source.readMany({
          db,
          userId: ctx.userId,
          goals,
          today,
          timeZone,
        })) {
          results.set(goalId, result);
        }
        continue;
      }
      for (const goal of goals) {
        results.set(goal.id, source.read({ db, userId: ctx.userId, goal, today, timeZone }));
      }
    }
    return results;
  }

  /**
   * Grava `completed_at` quando o cálculo cruza o alvo e limpa quando volta abaixo (2.6).
   *
   * Nas metas numéricas a marca é **derivada do valor**: a meta alimentada por hábito muda
   * quando o registro do hábito entra, sem que nenhuma escrita da meta aconteça (REV-4-16).
   * Por isso a sincronização roda em toda avaliação — lista, detalhe e progresso —, sempre
   * idempotente: só grava na transição. Não cria entrada de atividade: a data é consequência
   * do valor, não uma ação do dono (o registro do hábito já tem a sua).
   *
   * `boolean` e `milestones` ficam de fora: neles a conclusão é uma ação do dono
   * (`complete`/`reopen`) e é sincronizada nas escritas da meta por `syncCompletion`.
   */
  function persistNumericCompletion(ctx: Ctx, row: GoalRow, percent: number): number | null {
    if (row.kind !== 'numeric') {
      return row.completedAt;
    }
    const reached = percent >= 100;
    if (reached === (row.completedAt !== null)) {
      return row.completedAt;
    }
    const now = ctx.now();
    db.update(goals)
      .set({ completedAt: reached ? now : null, ...touch(now) })
      .where(and(eq(goals.userId, ctx.userId), eq(goals.id, row.id)))
      .run();
    return reached ? now : null;
  }

  /**
   * Avalia a meta na leitura: resolve o valor atual pelo tipo (reaproveitando a fonte já
   * resolvida em lote, quando houver), aplica as fórmulas puras e devolve a meta do
   * contrato já com o progresso resumido e `completed_at` sincronizado.
   */
  function evaluateGoal(
    ctx: Ctx,
    row: GoalRow,
    today: string,
    timeZone: string,
    milestones: readonly GoalMilestoneRow[],
    links: FinanceLinks = NO_FINANCE_LINKS,
    resolved?: GoalSourceResult,
  ): EvaluatedGoal {
    const base = goalContract(row, links);
    const doneMilestones = milestones.filter((milestone) => milestone.doneAt !== null).length;

    let current = 0;
    let real: readonly GoalSeriesPoint[] = [];
    let habitRemoved = false;
    let projectRemoved = false;
    let projectCancelled = false;
    if (row.kind === 'numeric') {
      const source = resolved ?? readSource(ctx, row, today, timeZone, links);
      current = source.currentValue;
      real = source.series;
      habitRemoved = source.habitRemoved;
      projectRemoved = source.projectRemoved ?? false;
      projectCancelled = source.projectCancelled ?? false;
    } else if (row.kind === 'boolean') {
      current = row.completedAt === null ? 0 : 1;
    } else {
      current = doneMilestones;
    }

    const input: GoalProgressInput = {
      goal: base,
      current,
      today,
      milestoneTotal: milestones.length,
    };
    const progress: GoalProgressSummary = {
      currentValue: normalizedCurrentValue(input),
      percent: percentOf(input),
      status: statusOf(input),
    };
    const completedAt = persistNumericCompletion(ctx, row, progress.percent);
    return {
      goal: { ...base, completedAt, habitRemoved, projectRemoved, projectCancelled, progress },
      milestones,
      real,
      habitRemoved,
      input,
    };
  }

  /** Marcos da meta em uma consulta só, usada por `get`, `list` e `progress`. */
  function evaluatedOf(ctx: Ctx, row: GoalRow): EvaluatedGoal {
    const { today, timeZone } = todayIn(ctx);
    const links = row.source === 'finance' ? financeLinksOf(db, ctx.userId, row.id) : undefined;
    return evaluateGoal(
      ctx,
      row,
      today,
      timeZone,
      milestonesOf(db, ctx.userId, row.id),
      links ?? NO_FINANCE_LINKS,
    );
  }

  function detailOf(ctx: Ctx, row: GoalRow): GoalDetail {
    const evaluated = evaluatedOf(ctx, row);
    return {
      ...evaluated.goal,
      milestones: evaluated.milestones.map(toMilestone),
      checkins: checkinsOf(db, ctx.userId, row.id).map(toCheckin),
    };
  }

  /**
   * Lista com o progresso resumido sem N+1 (REV-4-07): fuso uma vez, marcos de todas as
   * metas numa consulta, fontes em lote e a mesma avaliação pura para cada linha.
   */
  function listOf(
    ctx: Ctx,
    includeArchived: boolean,
    onlyStatus?: Goal['progress']['status'],
  ): GoalList {
    const rows = liveGoalsInOrder(db, ctx.userId).filter(
      (row) => includeArchived || row.archivedAt === null,
    );
    if (rows.length === 0) {
      return { items: [] };
    }
    const { today, timeZone } = todayIn(ctx);
    const milestones = milestonesOfMany(
      db,
      ctx.userId,
      rows.map((row) => row.id),
    );
    const links = rows.some((row) => row.source === 'finance')
      ? financeLinksOfMany(
          db,
          ctx.userId,
          rows.filter((row) => row.source === 'finance').map((row) => row.id),
        )
      : new Map<string, FinanceLinks>();
    const resolved = readSources(ctx, rows, today, timeZone, links);

    const items: Goal[] = [];
    for (const row of rows) {
      const evaluated = evaluateGoal(
        ctx,
        row,
        today,
        timeZone,
        milestones.get(row.id) ?? [],
        links.get(row.id) ?? NO_FINANCE_LINKS,
        resolved.get(row.id),
      );
      if (onlyStatus !== undefined && evaluated.goal.progress.status !== onlyStatus) {
        continue;
      }
      items.push(evaluated.goal);
    }
    return { items };
  }

  /**
   * Sincroniza `completed_at` de `milestones` nas escritas da meta. Não sobe `revision`: a
   * data é derivada e o formulário aberto em outra aba não precisa recarregar por causa
   * dela. `boolean` fica de fora porque a conclusão é sempre uma ação do dono; a numérica
   * é sincronizada pela própria avaliação (`persistNumericCompletion`), inclusive na
   * leitura de uma meta por hábito (REV-4-16).
   */
  function syncCompletion(ctx: Ctx, id: string): void {
    const row = findGoal(db, ctx.userId, id);
    if (row.kind !== 'milestones') {
      return;
    }
    const evaluated = evaluatedOf(ctx, row);
    const reached = evaluated.goal.progress.percent >= 100;
    const fresh = findGoal(db, ctx.userId, id);
    if (reached === (fresh.completedAt !== null)) {
      return;
    }
    const now = ctx.now();
    db.update(goals)
      .set({ completedAt: reached ? now : null, ...touch(now) })
      .where(and(eq(goals.userId, ctx.userId), eq(goals.id, id)))
      .run();
  }

  function nextGoalPosition(ctx: Ctx): number {
    const row = db
      .select({ value: max(goals.position) })
      .from(goals)
      .where(scoped(goals, ctx.userId))
      .get();
    return (row?.value ?? -1) + 1;
  }

  return {
    list(ctx, query) {
      return listOf(ctx, query.archived, query.status);
    },

    get(ctx, id) {
      return detailOf(ctx, findGoal(db, ctx.userId, id));
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'goal', entityId: id, summary: 'Meta criada' },
        () => {
          assertBelowLimit(db, goals, ctx.userId, LIMITS.goals, TOO_MANY_GOALS_MESSAGE);
          const { today } = todayIn(ctx);
          const kind = input.kind;
          const source = input.source ?? 'manual';
          const startDay = input.startDay ?? today;
          parseDay(startDay);
          const dueDay = input.dueDay ?? null;
          if (dueDay !== null) {
            parseDay(dueDay);
          }
          const numeric = kind === 'numeric';
          const startValue = numeric ? (input.startValue ?? null) : null;
          const targetValue = numeric ? (input.targetValue ?? null) : null;
          const unit = numeric ? (input.unit ?? null) : null;
          const habitId = source === 'habit' ? (input.habitId ?? null) : null;
          const habitMetric = source === 'habit' ? (input.habitMetric ?? null) : null;
          const financeMetric = source === 'finance' ? (input.financeMetric ?? null) : null;
          const financeAccountIds = source === 'finance' ? (input.financeAccountIds ?? []) : [];
          const projectId = source === 'project' ? (input.projectId ?? null) : null;

          assertGoalFields({
            kind,
            source,
            unit,
            startValue,
            targetValue,
            habitId,
            habitMetric,
            financeMetric,
            financeAccountCount: financeAccountIds.length,
            projectId,
            startDay,
            dueDay,
          });

          if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
            assertLifeArea(ctx, input.lifeAreaId);
          }
          if (habitId !== null) {
            assertHabit(ctx, habitId);
          }
          for (const accountId of financeAccountIds) {
            assertFinanceAccount(ctx, accountId);
          }
          if (projectId !== null) {
            assertProject(ctx, projectId);
          }
          if (input.pageId !== undefined && input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }

          const now = ctx.now();
          db.insert(goals)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              title: assertTitle(input.title, LIMITS.goalTitle),
              description: input.description ?? null,
              lifeAreaId: input.lifeAreaId ?? null,
              kind,
              unit,
              startValue,
              targetValue,
              source,
              habitId,
              habitMetric,
              financeMetric,
              startDay,
              dueDay,
              completedAt: null,
              archivedAt: null,
              pageId: input.pageId ?? null,
              projectId,
              position: input.position ?? nextGoalPosition(ctx),
              revision: 1,
            })
            .run();
          // As contas ligadas entram na mesma transação da meta (2.7).
          for (const accountId of financeAccountIds) {
            db.insert(goalFinanceAccounts)
              .values({
                id: newId(),
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                goalId: id,
                accountId,
              })
              .run();
          }
          syncCompletion(ctx, id);
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    update(ctx, id, input) {
      // A conversão de meta por hábito (ou por projeto removido) para manual cria um check-in
      // na mesma escrita; ela ganha tipo e retrato próprios para o desfazer remover meta
      // **e** registro (REV-4-06 e fase 6, 2.8).
      const current = findGoal(db, ctx.userId, id);
      const conversion =
        (current.source === 'habit' || current.source === 'project') &&
        (input.source ?? current.source) === 'manual';
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: conversion ? GOAL_CONVERT_TYPE : 'goal',
          entityId: id,
          summary: conversion ? 'Meta convertida para manual' : 'Meta alterada',
          ...(conversion ? { snapshot: () => goalConvertSnapshot(db, ctx.userId, id) } : {}),
        },
        () => {
          const row = findGoal(db, ctx.userId, id);
          assertRevision(row, input.baseRevision);

          const kind = input.kind ?? row.kind;
          const source = input.source ?? row.source;
          const startDay = input.startDay ?? row.startDay;
          parseDay(startDay);
          const dueDay = input.dueDay === undefined ? row.dueDay : input.dueDay;
          if (dueDay !== null) {
            parseDay(dueDay);
          }

          // Trocar de tipo limpa os campos do tipo antigo; voltar para numérica exige os
          // dois valores no patch, porque o contrato proíbe carregá-los nos outros tipos.
          let unit = input.unit === undefined ? row.unit : input.unit;
          let startValue = input.startValue === undefined ? row.startValue : input.startValue;
          let targetValue = input.targetValue === undefined ? row.targetValue : input.targetValue;
          if (kind !== 'numeric') {
            unit = null;
            startValue = null;
            targetValue = null;
          }

          // Sair de `habit` limpa hábito e métrica; entrar exige os dois (o contrato só os
          // cobra na criação, então a coerência final é conferida aqui).
          let habitId = input.habitId === undefined ? row.habitId : input.habitId;
          let habitMetric = input.habitMetric === undefined ? row.habitMetric : input.habitMetric;
          if (source === 'manual') {
            habitId = null;
            habitMetric = null;
          } else if (row.source !== 'habit' && input.habitId === undefined) {
            habitId = null;
          }

          // Fonte `finance` (contrato da fase 5, 2.7): sair limpa a métrica e as contas;
          // entrar exige as duas coisas. A lista vigente vale quando o patch não manda outra.
          const previousLinks =
            row.source === 'finance' ? financeLinksOf(db, ctx.userId, id) : NO_FINANCE_LINKS;
          const requestedFinanceMetric =
            input.financeMetric === undefined ? row.financeMetric : input.financeMetric;
          const financeMetric = source === 'finance' ? requestedFinanceMetric : null;
          const financeAccountIds =
            source !== 'finance' ? [] : (input.financeAccountIds ?? previousLinks.accountIds);
          const replaceFinanceLinks =
            source !== row.source || input.financeAccountIds !== undefined;

          // Fonte `project` (contrato da fase 6, 2.8): sair limpa o projeto; entrar exige um
          // projeto acessível. A lista vigente vale quando o patch não manda outro.
          const requestedProjectId =
            input.projectId === undefined ? row.projectId : input.projectId;
          const projectId = source === 'project' ? requestedProjectId : null;

          assertGoalFields({
            kind,
            source,
            unit,
            startValue,
            targetValue,
            habitId,
            habitMetric,
            financeMetric,
            financeAccountCount: financeAccountIds.length,
            projectId,
            startDay,
            dueDay,
          });

          if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
            assertLifeArea(ctx, input.lifeAreaId);
          }
          // Referência antiga a hábito excluído continua válida; só a nova é conferida.
          if (habitId !== null && (input.habitId !== undefined || row.source !== 'habit')) {
            assertHabit(ctx, habitId);
          }
          // Conta antiga removida ou arquivada continua válida (a meta só avisa); a lista
          // nova é conferida e responde 404 para id de outro dono (6.2).
          if (replaceFinanceLinks) {
            for (const accountId of financeAccountIds) {
              assertFinanceAccount(ctx, accountId);
            }
          }
          // Referência antiga a projeto removido continua válida (a meta só avisa); só a nova
          // é conferida, com 404 para projeto de cúpula alheia (2.8 e 6.2).
          if (projectId !== null && (input.projectId !== undefined || row.source !== 'project')) {
            assertProject(ctx, projectId);
          }
          if (input.pageId !== undefined && input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }

          // "Converter para manual": o valor atual vira o primeiro check-in, para a meta não
          // voltar ao valor inicial quando deixa de ler o hábito ou o projeto. O valor é lido
          // da fonte dentro da transação e o registro entra pelo mesmo caminho de
          // `addCheckin`: teto de 2 000 e dia nunca anterior ao início da meta. Só meta
          // numérica tem registro de progresso; converter para `boolean`/`milestones` não cria
          // linha.
          const converting =
            (row.source === 'habit' || row.source === 'project') &&
            source === 'manual' &&
            kind === 'numeric';
          let convertedValue = converting ? evaluatedOf(ctx, row).goal.progress.currentValue : null;
          const { today } = todayIn(ctx);
          if (converting && today < startDay) {
            // Meta com início futuro não tem progresso a preservar: o valor atual é o
            // inicial e o check-in nasceria antes do início, que o serviço recusaria.
            convertedValue = null;
          }
          if (converting && convertedValue !== null) {
            if (countCheckins(db, ctx.userId, id) >= LIMITS.goalCheckins) {
              throw new ConflictError(TOO_MANY_CHECKINS_MESSAGE);
            }
          }

          const now = ctx.now();
          db.update(goals)
            .set({
              title:
                input.title === undefined ? row.title : assertTitle(input.title, LIMITS.goalTitle),
              description: input.description === undefined ? row.description : input.description,
              lifeAreaId: input.lifeAreaId === undefined ? row.lifeAreaId : input.lifeAreaId,
              kind,
              unit,
              startValue,
              targetValue,
              source,
              habitId,
              habitMetric,
              financeMetric,
              startDay,
              dueDay,
              projectId,
              // Mudar de tipo zera a conclusão do tipo antigo; o cálculo da leitura decide.
              completedAt: kind === row.kind ? row.completedAt : null,
              pageId: input.pageId === undefined ? row.pageId : input.pageId,
              position: input.position === undefined ? row.position : input.position,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(and(eq(goals.userId, ctx.userId), eq(goals.id, id)))
            .run();

          // Contas ligadas: a lista nova substitui a antiga na mesma transação (2.7). Sair da
          // fonte apaga as ligações; a conta que some fica só no aviso da meta, nunca órfã.
          if (replaceFinanceLinks) {
            db.update(goalFinanceAccounts)
              .set(softDelete(now))
              .where(
                and(eq(goalFinanceAccounts.userId, ctx.userId), eq(goalFinanceAccounts.goalId, id)),
              )
              .run();
            for (const accountId of financeAccountIds) {
              db.insert(goalFinanceAccounts)
                .values({
                  id: newId(),
                  userId: ctx.userId,
                  createdAt: now,
                  updatedAt: now,
                  goalId: id,
                  accountId,
                })
                .run();
            }
          }

          if (convertedValue !== null) {
            db.insert(goalCheckins)
              .values({
                id: newId(),
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                goalId: id,
                day: today,
                value: convertedValue,
                note: null,
              })
              .run();
          }

          syncCompletion(ctx, id);
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    archive(ctx, id) {
      const current = findGoal(db, ctx.userId, id);
      if (current.archivedAt !== null) {
        return detailOf(ctx, current);
      }
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'goal', entityId: id, summary: 'Meta arquivada' },
        () => {
          const row = findGoal(db, ctx.userId, id);
          db.update(goals)
            .set({ archivedAt: ctx.now(), revision: row.revision + 1, ...touch(ctx.now()) })
            .where(and(eq(goals.userId, ctx.userId), eq(goals.id, id)))
            .run();
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    unarchive(ctx, id) {
      const current = findGoal(db, ctx.userId, id);
      if (current.archivedAt === null) {
        return detailOf(ctx, current);
      }
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'goal', entityId: id, summary: 'Meta desarquivada' },
        () => {
          const row = findGoal(db, ctx.userId, id);
          db.update(goals)
            .set({ archivedAt: null, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(and(eq(goals.userId, ctx.userId), eq(goals.id, id)))
            .run();
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    remove(ctx, id) {
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'goal', entityId: id, summary: 'Meta excluída' },
        () => {
          const row = findGoal(db, ctx.userId, id);
          // Marcos e check-ins ficam vivos: o desfazer devolve a meta com o histórico
          // intacto, como em rotina e passo.
          db.update(goals)
            .set(softDelete(ctx.now()))
            .where(and(eq(goals.userId, ctx.userId), eq(goals.id, row.id)))
            .run();
        },
      );
    },

    reorder(ctx, input) {
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: GOAL_ORDER_TYPE,
          entityId: ctx.userId,
          summary: 'Metas reordenadas',
          snapshot: () => goalOrderUndo.snapshot(db, ctx.userId, ctx.userId),
        },
        () => {
          const live = liveGoalsInOrder(db, ctx.userId).map((row) => row.id);
          const liveSet = new Set(live);
          const given = new Set(input.ids);
          if (given.size !== input.ids.length) {
            throw new ValidationError('A lista tem metas repetidas.');
          }
          // Id que não é meta viva do usuário (alheio ou inexistente) responde 404, como toda
          // referência de outro dono (6.2 e SEG-4-03).
          for (const id of input.ids) {
            if (!liveSet.has(id)) {
              throw new NotFoundError(MISSING_MESSAGE);
            }
          }
          if (given.size !== liveSet.size) {
            throw new ValidationError(
              'A nova ordem precisa conter todas as suas metas, cada uma uma vez só.',
            );
          }
          applyGoalOrder(db, ctx.userId, input.ids, ctx.now());
        },
      );
      return listOf(ctx, false);
    },

    complete(ctx, id) {
      const current = findGoal(db, ctx.userId, id);
      if (current.kind === 'numeric') {
        throw new ValidationError('Meta numérica conclui ao atingir o alvo.');
      }
      if (current.completedAt !== null) {
        return detailOf(ctx, current);
      }
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'goal', entityId: id, summary: 'Meta concluída' },
        () => {
          const row = findGoal(db, ctx.userId, id);
          db.update(goals)
            .set({ completedAt: ctx.now(), revision: row.revision + 1, ...touch(ctx.now()) })
            .where(and(eq(goals.userId, ctx.userId), eq(goals.id, id)))
            .run();
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    reopen(ctx, id) {
      const current = findGoal(db, ctx.userId, id);
      if (current.completedAt === null) {
        return detailOf(ctx, current);
      }
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'goal', entityId: id, summary: 'Meta reaberta' },
        () => {
          const row = findGoal(db, ctx.userId, id);
          db.update(goals)
            .set({ completedAt: null, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(and(eq(goals.userId, ctx.userId), eq(goals.id, id)))
            .run();
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    addCheckin(ctx, id, input) {
      const checkinId = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'goal_checkin',
          entityId: checkinId,
          summary: 'Registro de progresso adicionado',
        },
        () => {
          const row = findGoal(db, ctx.userId, id);
          if (row.source === 'habit') {
            throw new ValidationError('Meta alimentada por hábito não aceita registro manual.');
          }
          if (row.kind !== 'numeric') {
            throw new ValidationError('Só meta numérica tem registro de progresso.');
          }
          parseDay(input.day);
          const { today } = todayIn(ctx);
          if (input.day < row.startDay) {
            throw new ValidationError('O registro não pode ser anterior ao início da meta.');
          }
          if (input.day > today) {
            throw new ValidationError('Não dá para registrar progresso futuro.');
          }
          if (input.note !== undefined && input.note !== null && input.note.length > LIMITS.note) {
            throw new ValidationError(`A nota vai até ${String(LIMITS.note)} caracteres.`);
          }
          if (countCheckins(db, ctx.userId, id) >= LIMITS.goalCheckins) {
            throw new ConflictError(TOO_MANY_CHECKINS_MESSAGE);
          }
          const now = ctx.now();
          db.insert(goalCheckins)
            .values({
              id: checkinId,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              goalId: id,
              day: input.day,
              value: assertFiniteValue(input.value),
              note: input.note ?? null,
            })
            .run();
          syncCompletion(ctx, id);
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    removeCheckin(ctx, id, checkinId) {
      return core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'goal_checkin',
          entityId: checkinId,
          summary: 'Registro de progresso removido',
        },
        () => {
          findGoal(db, ctx.userId, id);
          const row = findCheckin(db, ctx.userId, id, checkinId);
          db.update(goalCheckins)
            .set(softDelete(ctx.now()))
            .where(and(eq(goalCheckins.userId, ctx.userId), eq(goalCheckins.id, row.id)))
            .run();
          syncCompletion(ctx, id);
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    addMilestone(ctx, id, input) {
      const milestoneId = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'goal_milestone',
          entityId: milestoneId,
          summary: 'Marco adicionado',
        },
        () => {
          const row = findGoal(db, ctx.userId, id);
          if (row.kind !== 'milestones') {
            throw new ValidationError('Só meta por marcos tem marcos.');
          }
          if (countMilestones(db, ctx.userId, id) >= LIMITS.goalMilestones) {
            throw new ConflictError(TOO_MANY_MILESTONES_MESSAGE);
          }
          const dueDay = input.dueDay ?? null;
          if (dueDay !== null) {
            parseDay(dueDay);
          }
          const last = db
            .select({ value: max(goalMilestones.position) })
            .from(goalMilestones)
            .where(and(scoped(goalMilestones, ctx.userId), eq(goalMilestones.goalId, id)))
            .get();
          const now = ctx.now();
          db.insert(goalMilestones)
            .values({
              id: milestoneId,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              goalId: id,
              title: assertTitle(input.title, LIMITS.goalMilestoneTitle),
              dueDay,
              doneAt: null,
              position: (last?.value ?? -1) + 1,
            })
            .run();
          syncCompletion(ctx, id);
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    updateMilestone(ctx, id, milestoneId, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'goal_milestone',
          entityId: milestoneId,
          summary: 'Marco alterado',
        },
        () => {
          findGoal(db, ctx.userId, id);
          const row = findMilestone(db, ctx.userId, id, milestoneId);
          const dueDay = input.dueDay === undefined ? row.dueDay : input.dueDay;
          if (dueDay !== null) {
            parseDay(dueDay);
          }
          const title =
            input.title === undefined
              ? row.title
              : assertTitle(input.title, LIMITS.goalMilestoneTitle);
          const doneAt =
            input.done === undefined ? row.doneAt : input.done ? (row.doneAt ?? ctx.now()) : null;
          db.update(goalMilestones)
            .set({ title, dueDay, doneAt, ...touch(ctx.now()) })
            .where(and(eq(goalMilestones.userId, ctx.userId), eq(goalMilestones.id, row.id)))
            .run();
          syncCompletion(ctx, id);
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    removeMilestone(ctx, id, milestoneId) {
      return core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'goal_milestone',
          entityId: milestoneId,
          summary: 'Marco excluído',
        },
        () => {
          findGoal(db, ctx.userId, id);
          const row = findMilestone(db, ctx.userId, id, milestoneId);
          db.update(goalMilestones)
            .set(softDelete(ctx.now()))
            .where(and(eq(goalMilestones.userId, ctx.userId), eq(goalMilestones.id, row.id)))
            .run();
          syncCompletion(ctx, id);
          return detailOf(ctx, findGoal(db, ctx.userId, id));
        },
      );
    },

    reorderMilestones(ctx, id, input) {
      // Meta alheia ou inexistente responde 404 antes de olhar os marcos (SEG-4-03).
      findGoal(db, ctx.userId, id);
      const rows = milestonesOf(db, ctx.userId, id);
      const live = new Set(rows.map((row) => row.id));
      const given = new Set(input.ids);
      if (given.size !== input.ids.length) {
        throw new ValidationError('A lista tem marcos repetidos.');
      }
      // Marco de outra meta, de outro dono ou inexistente: 404, como toda referência (6.2).
      for (const milestoneId of input.ids) {
        if (!live.has(milestoneId)) {
          throw new NotFoundError(MILESTONE_MISSING_MESSAGE);
        }
      }
      if (given.size !== live.size) {
        throw new ValidationError(
          'A nova ordem precisa conter todos os marcos da meta, cada um uma vez só.',
        );
      }
      rows.forEach((row) => {
        const position = input.ids.indexOf(row.id);
        if (position === row.position) {
          return;
        }
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'goal_milestone',
            entityId: row.id,
            summary: 'Marcos reordenados',
          },
          () => {
            db.update(goalMilestones)
              .set({ position, ...touch(ctx.now()) })
              .where(and(eq(goalMilestones.userId, ctx.userId), eq(goalMilestones.id, row.id)))
              .run();
          },
        );
      });
      return detailOf(ctx, findGoal(db, ctx.userId, id));
    },

    progress(ctx, id) {
      const row = findGoal(db, ctx.userId, id);
      const evaluated = evaluatedOf(ctx, row);
      const built = seriesOf({
        goal: evaluated.goal,
        today: evaluated.input.today,
        real: evaluated.real,
      });
      return {
        goalId: row.id,
        currentValue: evaluated.goal.progress.currentValue,
        percent: evaluated.goal.progress.percent,
        status: evaluated.goal.progress.status,
        habitRemoved: evaluated.habitRemoved,
        real: [...built.real],
        ideal: [...built.ideal],
        projection: projectionOf(evaluated.input),
      };
    },
  };
}
