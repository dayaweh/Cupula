import { and, asc, eq, gte, isNull, lte } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  LifeWheelList,
  LifeWheelMonth,
  LifeWheelSaveInput,
  LifeWheelScore,
} from '@cupula/contracts';
import { lifeAreas, lifeWheelScores, newId, scoped, softDelete, touch } from '@cupula/db';
import type {
  CupulaDatabase,
  JsonObject,
  LifeArea as LifeAreaRow,
  LifeWheelScore as LifeWheelScoreRow,
} from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import type { UndoHandler } from '../registry.ts';
import { userTimeZone } from './settings.ts';

/**
 * `LifeWheelService` (contrato da fase 4, seções 2.7, 4.4 e 5.3).
 *
 * A Roda usa as áreas da vida do usuário, na ordem delas, com **uma avaliação por mês**
 * (`AAAA-MM`): nota inteira de 0 a 10 e nota de texto opcional por área. Pode avaliar o mês
 * atual e os passados; mês futuro é recusado no fuso do usuário. Área apagada depois
 * continua no histórico com o nome que tinha, porque `life_wheel_scores` guarda o id e o
 * nome é lido da própria área, mesmo excluída logicamente (2.7).
 *
 * `save` substitui o mês inteiro dentro de uma transação (a do `Core.mutate`), com uma
 * entrada de atividade só e um retrato do mês inteiro: o desfazer devolve exatamente a
 * avaliação anterior (I8).
 */

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const SCORE_MIN = 0;
const SCORE_MAX = 10;
const FUTURE_MONTH_MESSAGE = 'Não dá para avaliar um mês futuro.';

/** Tipo sem tabela própria para o retrato do mês; o id da entidade é o próprio `AAAA-MM`. */
export const LIFE_WHEEL_MONTH_TYPE = 'life_wheel_month';

/* ------------------------------------------------------------------------------------------------
 * Meses
 * ---------------------------------------------------------------------------------------------- */

function assertMonth(month: string): string {
  if (!MONTH_PATTERN.test(month)) {
    throw new ValidationError('Mês inválido: use AAAA-MM, de 01 a 12.');
  }
  return month;
}

/** Índice absoluto do mês, para medir a distância sem `Date` (mesma conta do contrato). */
function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

function monthOfIndex(index: number): string {
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return `${pad(year, 4)}-${pad(month)}`;
}

function nextMonth(month: string): string {
  return monthOfIndex(monthIndex(month) + 1);
}

/* ------------------------------------------------------------------------------------------------
 * Áreas e notas
 * ---------------------------------------------------------------------------------------------- */

interface AreaInfo {
  readonly name: string;
  readonly order: number;
}

/**
 * Todas as áreas do usuário, inclusive excluídas logicamente: o histórico precisa do nome
 * que a área tinha e da posição que ocupava (2.7).
 */
function areasOfUser(db: CupulaDatabase, userId: string): Map<string, AreaInfo> {
  const rows = db
    .select()
    .from(lifeAreas)
    .where(eq(lifeAreas.userId, userId))
    .orderBy(asc(lifeAreas.position), asc(lifeAreas.createdAt), asc(lifeAreas.id))
    .all();
  const areas = new Map<string, AreaInfo>();
  rows.forEach((row: LifeAreaRow, order) => {
    areas.set(row.id, { name: row.name, order });
  });
  return areas;
}

/**
 * Áreas **vivas** do usuário. Uma área apagada logicamente continua no histórico da Roda
 * com o nome que tinha, mas não entra numa avaliação nova nem é removida de um mês antigo
 * por um salvamento posterior (2.7 e REV-4-02).
 */
function liveAreaIds(db: CupulaDatabase, userId: string): Set<string> {
  const rows = db
    .select({ id: lifeAreas.id })
    .from(lifeAreas)
    .where(and(eq(lifeAreas.userId, userId), isNull(lifeAreas.deletedAt)))
    .all();
  return new Set(rows.map((row) => row.id));
}

function scoresOfRows(
  rows: readonly LifeWheelScoreRow[],
  areas: ReadonlyMap<string, AreaInfo>,
): LifeWheelScore[] {
  return rows
    .filter((row) => areas.has(row.lifeAreaId))
    .map((row) => {
      const area = areas.get(row.lifeAreaId);
      return {
        lifeAreaId: row.lifeAreaId,
        lifeAreaName: area?.name ?? '',
        score: row.score,
        note: row.note,
      };
    })
    .sort((left, right) => {
      const leftOrder = areas.get(left.lifeAreaId)?.order ?? Number.MAX_SAFE_INTEGER;
      const rightOrder = areas.get(right.lifeAreaId)?.order ?? Number.MAX_SAFE_INTEGER;
      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }
      return left.lifeAreaId < right.lifeAreaId ? -1 : left.lifeAreaId > right.lifeAreaId ? 1 : 0;
    });
}

function readMonth(
  db: CupulaDatabase,
  userId: string,
  month: string,
  areas: ReadonlyMap<string, AreaInfo>,
): LifeWheelMonth {
  const rows = db
    .select()
    .from(lifeWheelScores)
    .where(and(scoped(lifeWheelScores, userId), eq(lifeWheelScores.month, month)))
    .all();
  return { month, scores: scoresOfRows(rows, areas) };
}

/* ------------------------------------------------------------------------------------------------
 * Retrato do mês e desfazer
 * ---------------------------------------------------------------------------------------------- */

/** Uma nota no retrato do mês: só o que a avaliação guarda. */
interface SnapshotScore {
  readonly lifeAreaId: string;
  readonly score: number;
  readonly note: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readSnapshot(snapshot: JsonObject): SnapshotScore[] {
  const { scores } = snapshot;
  if (!Array.isArray(scores)) {
    throw new ValidationError('Retrato da Roda da Vida inválido.');
  }
  return scores.map((entry) => {
    if (!isRecord(entry)) {
      throw new ValidationError('Retrato da Roda da Vida inválido.');
    }
    const { lifeAreaId, score, note } = entry;
    if (
      typeof lifeAreaId !== 'string' ||
      typeof score !== 'number' ||
      !Number.isInteger(score) ||
      (note !== null && typeof note !== 'string')
    ) {
      throw new ValidationError('Retrato da Roda da Vida inválido.');
    }
    return { lifeAreaId, score, note };
  });
}

/** O mês inteiro, em ordem estável de área, como o desfazer precisa comparar. */
function monthSnapshot(db: CupulaDatabase, userId: string, month: string): JsonObject {
  const rows = db
    .select()
    .from(lifeWheelScores)
    .where(and(scoped(lifeWheelScores, userId), eq(lifeWheelScores.month, month)))
    .orderBy(asc(lifeWheelScores.lifeAreaId))
    .all();
  return {
    month,
    scores: rows.map((row) => ({
      lifeAreaId: row.lifeAreaId,
      score: row.score,
      note: row.note,
    })),
  };
}

/**
 * Substitui as notas do mês pelo conjunto pedido. Linha viva é atualizada; linha excluída
 * da mesma área é restaurada (o índice único vale só para as vivas); área que saiu é
 * excluída logicamente **quando a área ainda existe** (REV-4-02). A nota de uma área
 * apagada é histórico: sai do radar dos meses novos e continua no mês em que foi avaliada
 * (2.7), então nenhum salvamento posterior a remove. Roda dentro da transação do
 * `Core.mutate`.
 */
function replaceMonth(
  db: CupulaDatabase,
  userId: string,
  month: string,
  scores: readonly SnapshotScore[],
  now: number,
): void {
  const rows = db
    .select()
    .from(lifeWheelScores)
    .where(and(eq(lifeWheelScores.userId, userId), eq(lifeWheelScores.month, month)))
    .orderBy(asc(lifeWheelScores.createdAt), asc(lifeWheelScores.id))
    .all();

  const live = new Map<string, LifeWheelScoreRow>();
  const deleted = new Map<string, LifeWheelScoreRow[]>();
  for (const row of rows) {
    if (row.deletedAt === null) {
      live.set(row.lifeAreaId, row);
      continue;
    }
    const list = deleted.get(row.lifeAreaId);
    if (list === undefined) {
      deleted.set(row.lifeAreaId, [row]);
    } else {
      list.push(row);
    }
  }

  const desired = new Set(scores.map((score) => score.lifeAreaId));
  for (const score of scores) {
    const current = live.get(score.lifeAreaId);
    if (current !== undefined) {
      db.update(lifeWheelScores)
        .set({ score: score.score, note: score.note, ...touch(now) })
        .where(and(eq(lifeWheelScores.userId, userId), eq(lifeWheelScores.id, current.id)))
        .run();
      continue;
    }
    const recycled = deleted.get(score.lifeAreaId)?.shift();
    if (recycled !== undefined) {
      db.update(lifeWheelScores)
        .set({ score: score.score, note: score.note, deletedAt: null, ...touch(now) })
        .where(and(eq(lifeWheelScores.userId, userId), eq(lifeWheelScores.id, recycled.id)))
        .run();
      continue;
    }
    db.insert(lifeWheelScores)
      .values({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        month,
        lifeAreaId: score.lifeAreaId,
        score: score.score,
        note: score.note,
      })
      .run();
  }

  const liveAreas = liveAreaIds(db, userId);
  for (const [lifeAreaId, row] of live) {
    if (desired.has(lifeAreaId)) {
      continue;
    }
    // Área apagada logicamente: a linha dela no mês é histórico e fica como está (2.7).
    if (!liveAreas.has(lifeAreaId)) {
      continue;
    }
    db.update(lifeWheelScores)
      .set(softDelete(now))
      .where(and(eq(lifeWheelScores.userId, userId), eq(lifeWheelScores.id, row.id)))
      .run();
  }
}

/** Desfazer de `save`: restaura o mês anterior inteiro (ou apaga o que não existia). */
export const lifeWheelMonthUndo: UndoHandler = {
  type: LIFE_WHEEL_MONTH_TYPE,
  snapshot(db, userId, entityId) {
    return monthSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    replaceMonth(db, userId, entityId, readSnapshot(snapshot), now);
  },
};

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

export interface LifeWheelService {
  /** `GET /life-wheel/:month`: a avaliação do mês, vazia quando ainda não existe. */
  get(ctx: Ctx, month: string): LifeWheelMonth;
  /** `GET /life-wheel?from=&to=`: até 24 meses, incluindo os meses sem avaliação. */
  range(ctx: Ctx, from: string, to: string): LifeWheelList;
  /** `PUT /life-wheel/:month`: substitui o mês inteiro numa transação (4.4). */
  save(ctx: Ctx, month: string, input: LifeWheelSaveInput): LifeWheelMonth;
}

export function createLifeWheelService(core: Core): LifeWheelService {
  const { db } = core;

  if (core.registry.findUndoHandler(LIFE_WHEEL_MONTH_TYPE) === undefined) {
    core.registry.registerUndoHandler(lifeWheelMonthUndo);
  }

  function thisMonth(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId)).slice(0, 7);
  }

  function assertNotFuture(ctx: Ctx, month: string): void {
    if (month > thisMonth(ctx)) {
      throw new ValidationError(FUTURE_MONTH_MESSAGE);
    }
  }

  return {
    get(ctx, month) {
      assertMonth(month);
      assertNotFuture(ctx, month);
      return readMonth(db, ctx.userId, month, areasOfUser(db, ctx.userId));
    },

    range(ctx, from, to) {
      assertMonth(from);
      assertMonth(to);
      const span = monthIndex(to) - monthIndex(from);
      if (span < 0) {
        throw new ValidationError('O mês final precisa ser o inicial ou depois.');
      }
      if (span + 1 > LIMITS.lifeWheelMonths) {
        throw new ValidationError(
          `A leitura da Roda cobre no máximo ${String(LIMITS.lifeWheelMonths)} meses.`,
        );
      }
      assertNotFuture(ctx, to);

      const areas = areasOfUser(db, ctx.userId);
      const rows = db
        .select()
        .from(lifeWheelScores)
        .where(
          and(
            scoped(lifeWheelScores, ctx.userId),
            gte(lifeWheelScores.month, from),
            lte(lifeWheelScores.month, to),
          ),
        )
        .all();
      const byMonth = new Map<string, LifeWheelScoreRow[]>();
      for (const row of rows) {
        const list = byMonth.get(row.month);
        if (list === undefined) {
          byMonth.set(row.month, [row]);
        } else {
          list.push(row);
        }
      }

      const items: LifeWheelMonth[] = [];
      for (let month = from; month <= to; month = nextMonth(month)) {
        items.push({ month, scores: scoresOfRows(byMonth.get(month) ?? [], areas) });
      }
      return { items };
    },

    save(ctx, month, input) {
      assertMonth(month);
      assertNotFuture(ctx, month);

      const seen = new Set<string>();
      const scores: SnapshotScore[] = [];
      for (const score of input.scores) {
        if (seen.has(score.lifeAreaId)) {
          throw new ValidationError('Área da vida repetida na avaliação.');
        }
        seen.add(score.lifeAreaId);
        if (!Number.isInteger(score.score) || score.score < SCORE_MIN || score.score > SCORE_MAX) {
          throw new ValidationError('A nota precisa ser um inteiro de 0 a 10.');
        }
        const note = score.note ?? null;
        if (note !== null && note.length > LIMITS.note) {
          throw new ValidationError(`A nota vai até ${String(LIMITS.note)} caracteres.`);
        }
        scores.push({ lifeAreaId: score.lifeAreaId, score: score.score, note });
      }

      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: LIFE_WHEEL_MONTH_TYPE,
          entityId: month,
          summary: 'Roda da Vida avaliada',
          snapshot: () => monthSnapshot(db, ctx.userId, month),
        },
        () => {
          // Área apagada não recebe avaliação nova: some do radar, fica no histórico (2.7).
          for (const score of scores) {
            const row = db
              .select({ id: lifeAreas.id })
              .from(lifeAreas)
              .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, score.lifeAreaId)))
              .get();
            if (row === undefined) {
              throw new NotFoundError('Área da vida não encontrada.');
            }
          }
          replaceMonth(db, ctx.userId, month, scores, ctx.now());
        },
      );

      // Lido de novo, já com as notas na ordem das áreas vivas e apagadas que têm histórico.
      return readMonth(db, ctx.userId, month, areasOfUser(db, ctx.userId));
    },
  };
}
