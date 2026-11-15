import { and, asc, eq, inArray, max } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  RoutineCheckInput,
  RoutineCreateInput,
  RoutineDayList,
  RoutineDayStatus,
  RoutineDetail,
  RoutineDayStep,
  RoutineList,
  RoutineStep,
  RoutineStepsInput,
  RoutineSummary,
  RoutineUpdateInput,
} from '@cupula/contracts';
import {
  newId,
  restore as restoreRow,
  routineChecks,
  routines,
  routineSteps,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  Routine as RoutineRow,
  RoutineCheck as RoutineCheckRow,
  RoutineStep as RoutineStepRow,
} from '@cupula/db';
import { daysBetween, formatDay, parseDay, weekdayOfDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import { findLive } from './pages-tree.ts';
import { createRemindersService } from './reminders.ts';
import { userTimeZone } from './settings.ts';

/**
 * `RoutinesService` (contrato da fase 2, seções 2.5, 2.8, 2.9, 4.5 e 5.4).
 *
 * Rotina é ritual do dia, não evento nem hábito (2.5): horário, dias da semana e passos
 * marcáveis **por dia** em `routine_checks`. Não há `rrule` nem exceção por ocorrência —
 * se hoje não deu, os passos ficam sem marcar e o dia fica registrado assim.
 *
 * Toda escrita passa por `Core.mutate` (2.9): rotina, passo e marcação são entidades do
 * registro (3.4), então o desfazer genérico devolve cada uma ao estado anterior. A marcação
 * é idempotente por `(passo, dia)`: marcar de novo devolve o mesmo estado, e a linha já
 * excluída é restaurada em vez de duplicada.
 */

const MISSING_MESSAGE = 'Rotina não encontrada.';
const STEP_MISSING_MESSAGE = 'Passo da rotina não encontrado.';
const CONFLICT_MESSAGE = 'A rotina mudou em outra aba. Recarregue antes de salvar.';
const TOO_MANY_ROUTINES_MESSAGE = 'Limite de rotinas atingido.';
const TOO_MANY_STEPS_MESSAGE = `Uma rotina vai até ${LIMITS.routineSteps} passos.`;

/**
 * Raio de dias em que marcar um passo vale (4.5: "recusa `day` fora do intervalo de ±1 ano de
 * hoje"). O ano bissexto entra na conta, então o limite é 366 e não 365.
 */
const CHECK_DAY_RADIUS = 366;

/* ------------------------------------------------------------------------------------------------
 * Dias da semana
 * ---------------------------------------------------------------------------------------------- */

/**
 * `days_of_week` normalizado: inteiros 0–6, únicos e em ordem crescente (4.5). O contrato já
 * recusa repetição, mas o serviço é a última linha antes do banco e normaliza de novo.
 */
function normalizeDaysOfWeek(days: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const day of days) {
    if (!Number.isInteger(day) || day < 0 || day > 6) {
      throw new ValidationError('Dia da semana inválido.');
    }
    unique.add(day);
  }
  if (unique.size === 0) {
    throw new ValidationError('Escolha ao menos um dia.');
  }
  return [...unique].sort((left, right) => left - right);
}

/**
 * Lê a coluna `days_of_week` (`1,2,3`). Valor corrompido é ignorado em vez de derrubar a
 * leitura: a rotina some do dia, mas o resto da lista continua funcionando.
 */
function storedDaysOfWeek(row: RoutineRow): number[] {
  const days = new Set<number>();
  for (const token of row.daysOfWeek.split(',')) {
    if (!/^[0-6]$/.test(token)) {
      continue;
    }
    days.add(Number(token));
  }
  return [...days].sort((left, right) => left - right);
}

/* ------------------------------------------------------------------------------------------------
 * Leitura de linhas
 * ---------------------------------------------------------------------------------------------- */

function findRoutine(db: CupulaDatabase, userId: string, id: string): RoutineRow {
  const row = db
    .select()
    .from(routines)
    .where(and(scoped(routines, userId), eq(routines.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

/** Passo do usuário e **desta** rotina; id de outra rotina ou de outro usuário é 404 (6.6). */
function findStep(
  db: CupulaDatabase,
  userId: string,
  routineId: string,
  stepId: string,
): RoutineStepRow {
  const row = db
    .select()
    .from(routineSteps)
    .where(
      and(
        scoped(routineSteps, userId),
        eq(routineSteps.routineId, routineId),
        eq(routineSteps.id, stepId),
      ),
    )
    .get();
  if (row === undefined) {
    throw new NotFoundError(STEP_MISSING_MESSAGE);
  }
  return row;
}

function stepsOfRoutine(db: CupulaDatabase, userId: string, routineId: string): RoutineStepRow[] {
  return db
    .select()
    .from(routineSteps)
    .where(and(scoped(routineSteps, userId), eq(routineSteps.routineId, routineId)))
    .orderBy(asc(routineSteps.position), asc(routineSteps.id))
    .all();
}

/** Passos das rotinas da lista, em uma consulta só (a lista curta vai até 50 rotinas). */
function stepsByRoutine(
  db: CupulaDatabase,
  userId: string,
  routineIds: readonly string[],
): Map<string, RoutineStepRow[]> {
  const result = new Map<string, RoutineStepRow[]>();
  if (routineIds.length === 0) {
    return result;
  }
  const rows = db
    .select()
    .from(routineSteps)
    .where(and(scoped(routineSteps, userId), inArray(routineSteps.routineId, [...routineIds])))
    .orderBy(asc(routineSteps.position), asc(routineSteps.id))
    .all();
  for (const row of rows) {
    const list = result.get(row.routineId);
    if (list === undefined) {
      result.set(row.routineId, [row]);
    } else {
      list.push(row);
    }
  }
  return result;
}

function liveRoutinesInOrder(db: CupulaDatabase, userId: string): RoutineRow[] {
  return db
    .select()
    .from(routines)
    .where(scoped(routines, userId))
    .orderBy(asc(routines.position), asc(routines.id))
    .limit(LIMITS.routines)
    .all();
}

/* ------------------------------------------------------------------------------------------------
 * Conversão para o contrato
 * ---------------------------------------------------------------------------------------------- */

function toSummary(row: RoutineRow): RoutineSummary {
  return {
    id: row.id,
    title: row.title,
    icon: row.icon,
    startTime: row.startTime,
    durationMinutes: row.durationMinutes,
    daysOfWeek: storedDaysOfWeek(row),
    reminderOffsetMinutes: row.reminderOffsetMinutes,
    isActive: row.isActive,
    pageId: row.pageId,
    position: row.position,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toStep(row: RoutineStepRow): RoutineStep {
  return {
    id: row.id,
    routineId: row.routineId,
    title: row.title,
    durationMinutes: row.durationMinutes,
    position: row.position,
  };
}

function toDetail(row: RoutineRow, steps: readonly RoutineStepRow[]): RoutineDetail {
  return { ...toSummary(row), steps: steps.map(toStep) };
}

function detailOf(db: CupulaDatabase, userId: string, id: string): RoutineDetail {
  const row = findRoutine(db, userId, id);
  return toDetail(row, stepsOfRoutine(db, userId, row.id));
}

/** Uma marcação viva por passo no dia pedido. */
function checksOfDay(
  db: CupulaDatabase,
  userId: string,
  day: string,
): Map<string, RoutineCheckRow> {
  const rows = db
    .select()
    .from(routineChecks)
    .where(and(scoped(routineChecks, userId), eq(routineChecks.day, day)))
    .all();
  return new Map(rows.map((row) => [row.stepId, row]));
}

/**
 * Estado de um dia: os passos **vivos** e quais estão marcados. Passo excluído sai da conta
 * e a marcação antiga dele continua no banco, coerente com o histórico (4.5).
 */
function dayStatusOf(
  row: RoutineRow,
  day: string,
  steps: readonly RoutineStepRow[],
  checks: ReadonlyMap<string, RoutineCheckRow>,
): RoutineDayStatus {
  const stepItems: RoutineDayStep[] = steps.map((step) => {
    const check = checks.get(step.id);
    return {
      stepId: step.id,
      title: step.title,
      durationMinutes: step.durationMinutes,
      position: step.position,
      checked: check !== undefined,
      checkedAt: check?.checkedAt ?? null,
    };
  });
  const checked = stepItems.filter((step) => step.checked).length;
  return {
    routineId: row.id,
    title: row.title,
    icon: row.icon,
    day,
    startTime: row.startTime,
    durationMinutes: row.durationMinutes,
    total: stepItems.length,
    checked,
    // Rotina sem passo não está "feita": não há o que marcar, e dizer que sim esconderia
    // uma rotina que a pessoa esqueceu de montar.
    done: stepItems.length > 0 && checked === stepItems.length,
    steps: stepItems,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Revisão otimista (2.8)
 * ---------------------------------------------------------------------------------------------- */

function assertRevision(row: RoutineRow, baseRevision: number): void {
  if (row.revision !== baseRevision) {
    throw new ConflictError(CONFLICT_MESSAGE, {
      currentRevision: row.revision,
      updatedAt: row.updatedAt,
    });
  }
}

/**
 * Dia aceitável para marcar: existe no calendário e está a até um ano de hoje, no fuso do
 * usuário (4.5). Hoje sai do relógio da requisição, não de `Date.now()`, para o teste controlar.
 */
function assertCheckableDay(db: CupulaDatabase, userId: string, day: string, now: number): void {
  parseDay(day);
  const today = formatDay(now, userTimeZone(db, userId));
  if (Math.abs(daysBetween(today, day)) > CHECK_DAY_RADIUS) {
    throw new ValidationError('Só dá para marcar passos de até um ano atrás ou à frente.');
  }
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

export interface RoutinesService {
  /** `GET /routines`: lista curta com os passos de cada rotina (4.5). */
  list(ctx: Ctx): RoutineList;
  get(ctx: Ctx, id: string): RoutineDetail;
  create(ctx: Ctx, input: RoutineCreateInput): RoutineDetail;
  update(ctx: Ctx, id: string, input: RoutineUpdateInput): RoutineDetail;
  /** Exclusão lógica da rotina. Passos e marcações ficam para o desfazer e para o histórico. */
  delete(ctx: Ctx, id: string): void;
  /** `PUT /routines/:id/steps`: a lista completa na ordem final (4.5). */
  replaceSteps(ctx: Ctx, id: string, input: RoutineStepsInput): RoutineDetail;
  /** `POST /routines/:id/check`: marca ou desmarca um passo no dia, idempotente. */
  check(ctx: Ctx, id: string, input: RoutineCheckInput): RoutineDayStatus;
  /** `GET /routines/today`: rotinas ativas no dia, na ordem da lista, com o estado dos passos. */
  day(ctx: Ctx, date: string): RoutineDayList;
}

/** Passo pedido por `replaceSteps`; ausência de `id` cria um passo novo. */
type StepPlan = RoutineStepsInput['steps'][number];

export function createRoutinesService(core: Core): RoutinesService {
  const { db } = core;
  // Editar horário, dias ou offset invalida as pendentes futuras (2.11); o job do horizonte
  // recria as que continuarem valendo.
  const reminders = createRemindersService(core);

  /** Valida um passo da lista antes de qualquer escrita (a transação é de cada `mutate`). */
  function validateStepPlan(plan: StepPlan, seen: Set<string>): void {
    if (plan.title.trim() === '') {
      throw new ValidationError('O passo precisa de um texto.');
    }
    if (plan.title.length > LIMITS.routineStepTitle) {
      throw new ValidationError(`O texto do passo vai até ${LIMITS.routineStepTitle} caracteres.`);
    }
    if (
      plan.durationMinutes !== undefined &&
      plan.durationMinutes !== null &&
      (!Number.isInteger(plan.durationMinutes) ||
        plan.durationMinutes < 1 ||
        plan.durationMinutes > LIMITS.routineDurationMinutesMax)
    ) {
      throw new ValidationError('Duração do passo inválida.');
    }
    if (plan.id !== undefined) {
      if (seen.has(plan.id)) {
        throw new ValidationError('Passo repetido na lista.');
      }
      seen.add(plan.id);
    }
  }

  return {
    list(ctx) {
      const rows = liveRoutinesInOrder(db, ctx.userId);
      const steps = stepsByRoutine(
        db,
        ctx.userId,
        rows.map((row) => row.id),
      );
      return { items: rows.map((row) => toDetail(row, steps.get(row.id) ?? [])) };
    },

    get(ctx, id) {
      return detailOf(db, ctx.userId, id);
    },

    create(ctx, input) {
      const id = newId();
      const now = ctx.now();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'routine', entityId: id, summary: 'Rotina criada' },
        () => {
          assertBelowLimit(db, routines, ctx.userId, LIMITS.routines, TOO_MANY_ROUTINES_MESSAGE);
          const days = normalizeDaysOfWeek(input.daysOfWeek);
          if (input.pageId !== undefined && input.pageId !== null) {
            findLive(db, ctx.userId, input.pageId);
          }

          // Entra no fim por padrão; `position` explícita é gravada como veio (o contrato não
          // tem reordenação de rotina nesta fase, só a ordem da lista).
          const last = db
            .select({ value: max(routines.position) })
            .from(routines)
            .where(scoped(routines, ctx.userId))
            .get();
          const position = input.position ?? (last?.value ?? -1) + 1;

          db.insert(routines)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              title: input.title,
              icon: input.icon ?? null,
              startTime: input.startTime,
              durationMinutes: input.durationMinutes ?? 60,
              daysOfWeek: days.join(','),
              reminderOffsetMinutes: input.reminderOffsetMinutes ?? null,
              isActive: input.isActive ?? true,
              pageId: input.pageId ?? null,
              position,
              revision: 1,
            })
            .run();
          return detailOf(db, ctx.userId, id);
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'routine', entityId: id, summary: 'Rotina alterada' },
        () => {
          const row = findRoutine(db, ctx.userId, id);
          // Revisão conferida **antes** de qualquer `set`: divergência não grava nada (2.8).
          assertRevision(row, input.baseRevision);
          if (input.pageId !== undefined && input.pageId !== null) {
            findLive(db, ctx.userId, input.pageId);
          }
          const days =
            input.daysOfWeek === undefined ? null : normalizeDaysOfWeek(input.daysOfWeek);
          db.update(routines)
            .set({
              ...(input.title === undefined ? {} : { title: input.title }),
              ...(input.icon === undefined ? {} : { icon: input.icon }),
              ...(input.startTime === undefined ? {} : { startTime: input.startTime }),
              ...(input.durationMinutes === undefined
                ? {}
                : { durationMinutes: input.durationMinutes }),
              ...(days === null ? {} : { daysOfWeek: days.join(',') }),
              ...(input.reminderOffsetMinutes === undefined
                ? {}
                : { reminderOffsetMinutes: input.reminderOffsetMinutes }),
              ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
              ...(input.pageId === undefined ? {} : { pageId: input.pageId }),
              ...(input.position === undefined ? {} : { position: input.position }),
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(eq(routines.userId, ctx.userId), eq(routines.id, id)))
            .run();
          // Editar a rotina apaga as pendentes futuras na mesma transação (2.11).
          reminders.clearPendingForItem(ctx, 'routine', id);
          return detailOf(db, ctx.userId, id);
        },
      );
    },

    delete(ctx, id) {
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'routine', entityId: id, summary: 'Rotina excluída' },
        () => {
          findRoutine(db, ctx.userId, id);
          // Só a rotina sai: os passos ficam vivos para o desfazer genérico devolver a
          // rotina com a lista intacta, e as marcações ficam como histórico do dia.
          db.update(routines)
            .set(softDelete(ctx.now()))
            .where(and(eq(routines.userId, ctx.userId), eq(routines.id, id)))
            .run();
          // Apagar o item apaga as pendentes na mesma transação (2.11).
          reminders.clearPendingForItem(ctx, 'routine', id);
        },
      );
    },

    replaceSteps(ctx, id, input) {
      const routine = findRoutine(db, ctx.userId, id);
      assertRevision(routine, input.baseRevision);
      if (input.steps.length > LIMITS.routineSteps) {
        throw new ValidationError(TOO_MANY_STEPS_MESSAGE);
      }

      const current = stepsOfRoutine(db, ctx.userId, id);
      const currentById = new Map(current.map((step) => [step.id, step]));
      const seen = new Set<string>();
      for (const plan of input.steps) {
        validateStepPlan(plan, seen);
        if (plan.id !== undefined && !currentById.has(plan.id)) {
          throw new NotFoundError(STEP_MISSING_MESSAGE);
        }
      }

      const removed = current.filter((step) => !seen.has(step.id));

      // Lista idêntica não é alteração efetiva: nada é gravado e a revisão não sobe (2.8).
      const unchanged =
        removed.length === 0 &&
        input.steps.every((plan, position) => {
          const existing = plan.id === undefined ? undefined : currentById.get(plan.id);
          return (
            existing !== undefined &&
            existing.title === plan.title &&
            existing.durationMinutes === (plan.durationMinutes ?? null) &&
            existing.position === position
          );
        });
      if (unchanged) {
        return detailOf(db, ctx.userId, id);
      }

      // A revisão sobe primeiro: assim a entrada do desfazer que a pessoa vê por último é a
      // de um passo, e quem ficou com a revisão velha já recebe 409 no meio do caminho.
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'routine',
          entityId: id,
          summary: 'Passos da rotina alterados',
        },
        () => {
          const fresh = findRoutine(db, ctx.userId, id);
          assertRevision(fresh, input.baseRevision);
          db.update(routines)
            .set({ revision: fresh.revision + 1, ...touch(ctx.now()) })
            .where(and(eq(routines.userId, ctx.userId), eq(routines.id, id)))
            .run();
        },
      );

      for (const step of removed) {
        core.mutate(
          ctx,
          {
            action: 'delete',
            entityType: 'routine_step',
            entityId: step.id,
            summary: 'Passo excluído',
          },
          () => {
            db.update(routineSteps)
              .set(softDelete(ctx.now()))
              .where(
                and(
                  eq(routineSteps.userId, ctx.userId),
                  eq(routineSteps.id, step.id),
                  eq(routineSteps.routineId, id),
                ),
              )
              .run();
          },
        );
      }

      input.steps.forEach((plan, position) => {
        const existing = plan.id === undefined ? undefined : currentById.get(plan.id);
        const duration = plan.durationMinutes ?? null;
        if (existing === undefined) {
          const stepId = newId();
          const now = ctx.now();
          core.mutate(
            ctx,
            {
              action: 'create',
              entityType: 'routine_step',
              entityId: stepId,
              summary: 'Passo criado',
            },
            () => {
              db.insert(routineSteps)
                .values({
                  id: stepId,
                  userId: ctx.userId,
                  createdAt: now,
                  updatedAt: now,
                  routineId: id,
                  title: plan.title,
                  durationMinutes: duration,
                  position,
                })
                .run();
            },
          );
          return;
        }
        if (
          existing.title === plan.title &&
          existing.durationMinutes === duration &&
          existing.position === position
        ) {
          return;
        }
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'routine_step',
            entityId: existing.id,
            summary: 'Passo alterado',
          },
          () => {
            db.update(routineSteps)
              .set({ title: plan.title, durationMinutes: duration, position, ...touch(ctx.now()) })
              .where(
                and(
                  eq(routineSteps.userId, ctx.userId),
                  eq(routineSteps.id, existing.id),
                  eq(routineSteps.routineId, id),
                ),
              )
              .run();
          },
        );
      });

      // O documento de busca da rotina é o título mais o texto dos passos (3.5); a revisão
      // foi gravada antes das mudanças nos passos, então o índice é refeito agora.
      core.syncSearch(ctx.userId, 'routine', id, toJsonObject(findRoutine(db, ctx.userId, id)));
      return detailOf(db, ctx.userId, id);
    },

    check(ctx, id, input) {
      const routine = findRoutine(db, ctx.userId, id);
      assertCheckableDay(db, ctx.userId, input.day, ctx.now());
      findStep(db, ctx.userId, id, input.stepId);

      // Sem `scoped`: a linha excluída também interessa, para ser restaurada em vez de
      // duplicada (o índice único vale só para as vivas).
      const existing = db
        .select()
        .from(routineChecks)
        .where(
          and(
            eq(routineChecks.userId, ctx.userId),
            eq(routineChecks.stepId, input.stepId),
            eq(routineChecks.day, input.day),
          ),
        )
        .get();

      if (input.checked) {
        if (existing !== undefined && existing.deletedAt !== null) {
          core.mutate(
            ctx,
            {
              action: 'restore',
              entityType: 'routine_check',
              entityId: existing.id,
              summary: 'Passo marcado',
            },
            () => {
              db.update(routineChecks)
                .set(restoreRow(ctx.now()))
                .where(and(eq(routineChecks.userId, ctx.userId), eq(routineChecks.id, existing.id)))
                .run();
            },
          );
        } else if (existing === undefined) {
          const checkId = newId();
          const now = ctx.now();
          core.mutate(
            ctx,
            {
              action: 'create',
              entityType: 'routine_check',
              entityId: checkId,
              summary: 'Passo marcado',
            },
            () => {
              db.insert(routineChecks)
                .values({
                  id: checkId,
                  userId: ctx.userId,
                  createdAt: now,
                  updatedAt: now,
                  routineId: id,
                  stepId: input.stepId,
                  day: input.day,
                  checkedAt: now,
                })
                .run();
            },
          );
        }
      } else if (existing !== undefined && existing.deletedAt === null) {
        core.mutate(
          ctx,
          {
            action: 'delete',
            entityType: 'routine_check',
            entityId: existing.id,
            summary: 'Passo desmarcado',
          },
          () => {
            db.update(routineChecks)
              .set(softDelete(ctx.now()))
              .where(and(eq(routineChecks.userId, ctx.userId), eq(routineChecks.id, existing.id)))
              .run();
          },
        );
      }

      const checks = checksOfDay(db, ctx.userId, input.day);
      return dayStatusOf(routine, input.day, stepsOfRoutine(db, ctx.userId, id), checks);
    },

    day(ctx, date) {
      parseDay(date);
      const weekday = weekdayOfDay(date);
      const active = liveRoutinesInOrder(db, ctx.userId).filter(
        (row) => row.isActive && storedDaysOfWeek(row).includes(weekday),
      );
      if (active.length === 0) {
        return { items: [] };
      }
      const steps = stepsByRoutine(
        db,
        ctx.userId,
        active.map((row) => row.id),
      );
      const checks = checksOfDay(db, ctx.userId, date);
      return {
        items: active.map((row) => dayStatusOf(row, date, steps.get(row.id) ?? [], checks)),
      };
    },
  };
}
