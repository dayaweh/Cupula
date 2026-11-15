import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import type { RoutineDetail } from '@cupula/contracts';
import { newId, pages, routineChecks, routines, routineSteps, tagNameKey, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, formatDay, weekdayOfDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createRoutinesService } from './routines.ts';
import type { RoutinesService } from './routines.ts';

/**
 * `RoutinesService` (contrato da fase 2, tarefa B4 e seções 2.5, 2.8, 2.9, 4.5 e 6.6):
 * dias da semana normalizados, passos substituídos por lista, marcação por dia idempotente,
 * `day()` com contagem, revisão otimista (S7), isolamento por usuário (S6) e desfazer.
 */

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let service: RoutinesService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-rotinas-teste')),
    filesKey: Buffer.alloc(32, 5),
    dbKey: Buffer.alloc(32, 6),
    logger: silentLogger,
    now: env.clock.now,
  });
  service = createRoutinesService(core);
  activity = createActivityService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

/** Dia local de hoje no fuso padrão do usuário (`America/Sao_Paulo`). */
function today(): string {
  return formatDay(env.clock.now(), 'America/Sao_Paulo');
}

function createRoutine(overrides: Partial<Parameters<RoutinesService['create']>[1]> = {}) {
  return service.create(ctx, {
    title: 'Rotina da manhã',
    startTime: '07:00',
    daysOfWeek: [weekdayOfDay(today())],
    ...overrides,
  });
}

function stepTitles(detail: RoutineDetail): string[] {
  return detail.steps.map((step) => step.title);
}

function entries() {
  return activity.list(ctx, { limit: 100 }).items;
}

function entryOf(entityType: string, action: string) {
  const found = entries().find(
    (entry) => entry.entityType === entityType && entry.action === action,
  );
  if (found === undefined) {
    throw new Error(`nenhuma entrada de atividade ${entityType}/${action}`);
  }
  return found;
}

function conflictOf(run: () => unknown): ConflictError {
  try {
    run();
  } catch (error) {
    if (error instanceof ConflictError) {
      return error;
    }
    throw error;
  }
  throw new Error('esperava ConflictError');
}

/** Semeia uma rotina direto na tabela, para teto, isolamento e ordem sem passar pelo serviço. */
function seedRoutine(userId: string, title: string, position: number, days = '0,1,2,3,4,5,6') {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(routines)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      title,
      startTime: '08:00',
      durationMinutes: 60,
      daysOfWeek: days,
      position,
    })
    .run();
  return id;
}

function seedStep(userId: string, routineId: string, title: string, position = 0): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(routineSteps)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      routineId,
      title,
      position,
    })
    .run();
  return id;
}

function seedPage(userId: string, title: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(pages)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      title,
      titleKey: tagNameKey(title),
    })
    .run();
  return id;
}

function seedUser(name: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName: name, createdAt: now, updatedAt: now }).run();
  return id;
}

function checkedRows(stepId: string, day: string) {
  return handle.db
    .select()
    .from(routineChecks)
    .where(and(eq(routineChecks.stepId, stepId), eq(routineChecks.day, day)))
    .all();
}

describe('rotina: criação e dias da semana', () => {
  it('normaliza os dias (únicos e em ordem) e grava como dígitos separados por vírgula', () => {
    const routine = createRoutine({ daysOfWeek: [5, 1, 3, 1], durationMinutes: 45 });

    expect(routine.daysOfWeek).toEqual([1, 3, 5]);
    expect(routine).toMatchObject({
      title: 'Rotina da manhã',
      startTime: '07:00',
      durationMinutes: 45,
      reminderOffsetMinutes: null,
      isActive: true,
      pageId: null,
      position: 0,
      revision: 1,
      steps: [],
    });
    const row = handle.db.select().from(routines).where(eq(routines.id, routine.id)).get();
    expect(row?.daysOfWeek).toBe('1,3,5');
  });

  it('usa duração padrão de 60 minutos, aceita ícone e liga a nota do usuário', () => {
    const page = seedPage(ctx.userId, 'Ritual');
    const routine = createRoutine({ icon: 'sun', pageId: page });

    expect(routine.durationMinutes).toBe(60);
    expect(routine.icon).toBe('sun');
    expect(routine.pageId).toBe(page);
  });

  it('recusa lista de dias vazia e dia fora de 0–6', () => {
    expect(() => createRoutine({ daysOfWeek: [] })).toThrow(ValidationError);
    expect(() => createRoutine({ daysOfWeek: [7] })).toThrow(ValidationError);
    expect(() => createRoutine({ daysOfWeek: [-1] })).toThrow(ValidationError);
    expect(() => createRoutine({ daysOfWeek: [1.5] })).toThrow(ValidationError);
  });

  it('respeita o teto de 50 rotinas vivas', () => {
    for (let index = 0; index < LIMITS.routines; index += 1) {
      seedRoutine(ctx.userId, `Rotina ${index}`, index);
    }
    expect(() => createRoutine()).toThrow(ConflictError);
  });

  it('põe no fim por padrão e respeita a posição pedida', () => {
    const first = createRoutine({ title: 'Primeira' });
    const second = createRoutine({ title: 'Segunda' });
    const third = createRoutine({ title: 'Depois', position: 5 });

    expect([first.position, second.position, third.position]).toEqual([0, 1, 5]);
    expect(service.list(ctx).items.map((item) => item.title)).toEqual([
      'Primeira',
      'Segunda',
      'Depois',
    ]);
  });
});

describe('rotina: leitura', () => {
  it('lista com passos e devolve o detalhe na ordem de posição', () => {
    const routine = createRoutine();
    const withSteps = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }, { title: 'Alongar', durationMinutes: 5 }],
    });
    expect(withSteps.revision).toBe(2);

    const list = service.list(ctx);
    expect(list.items).toHaveLength(1);
    expect(stepTitles(list.items[0] ?? withSteps)).toEqual(['Água', 'Alongar']);
    expect(service.get(ctx, routine.id)).toMatchObject({ id: routine.id, revision: 2 });
  });

  it('rotina inexistente ou excluída é 404', () => {
    expect(() => service.get(ctx, newId())).toThrow(NotFoundError);

    const routine = createRoutine();
    service.delete(ctx, routine.id);
    expect(() => service.get(ctx, routine.id)).toThrow(NotFoundError);
    expect(service.list(ctx).items).toEqual([]);
  });
});

describe('rotina: atualização e revisão (S7)', () => {
  it('altera campos, renormaliza os dias e sobe a revisão', () => {
    const page = seedPage(ctx.userId, 'Nota');
    const routine = createRoutine();
    const updated = service.update(ctx, routine.id, {
      baseRevision: 1,
      title: 'Manhã curta',
      startTime: '06:30',
      daysOfWeek: [6, 0, 0],
      reminderOffsetMinutes: 15,
      pageId: page,
    });

    expect(updated).toMatchObject({
      title: 'Manhã curta',
      startTime: '06:30',
      daysOfWeek: [0, 6],
      reminderOffsetMinutes: 15,
      pageId: page,
      revision: 2,
    });

    const cleared = service.update(ctx, routine.id, { baseRevision: 2, pageId: null });
    expect(cleared.pageId).toBeNull();
    expect(cleared.revision).toBe(3);
  });

  it('S7: a segunda escrita com a mesma baseRevision recebe 409 e nada é sobrescrito', () => {
    const routine = createRoutine();
    const saved = service.update(ctx, routine.id, { baseRevision: 1, title: 'Manhã nova' });

    const error = conflictOf(() =>
      service.update(ctx, routine.id, { baseRevision: 1, title: 'Perdida' }),
    );
    expect(error.details).toEqual({
      currentRevision: saved.revision,
      updatedAt: saved.updatedAt,
    });
    expect(service.get(ctx, routine.id)).toMatchObject({ title: 'Manhã nova', revision: 2 });
    expect(entries().filter((entry) => entry.action === 'update')).toHaveLength(1);
  });

  it('S7: replaceSteps com revisão velha não mexe em passo nem em revisão', () => {
    const routine = createRoutine();
    const withSteps = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }],
    });

    expect(() =>
      service.replaceSteps(ctx, routine.id, { baseRevision: 1, steps: [{ title: 'Nada' }] }),
    ).toThrow(ConflictError);

    const current = service.get(ctx, routine.id);
    expect(current.revision).toBe(withSteps.revision);
    expect(stepTitles(current)).toEqual(['Água']);
  });

  it('guarda a posição alterada e lista na ordem dela', () => {
    const a = createRoutine({ title: 'A' });
    createRoutine({ title: 'B' });
    createRoutine({ title: 'C' });
    expect(service.list(ctx).items.map((item) => item.title)).toEqual(['A', 'B', 'C']);

    const moved = service.update(ctx, a.id, { baseRevision: 1, position: 9 });
    expect(moved.position).toBe(9);
    expect(service.list(ctx).items.map((item) => item.title)).toEqual(['B', 'C', 'A']);
  });

  it('desfazer uma alteração devolve a rotina ao estado anterior', () => {
    const routine = createRoutine();
    service.update(ctx, routine.id, { baseRevision: 1, title: 'Outro nome' });

    activity.undo(ctx, entryOf('routine', 'update').id);

    expect(service.get(ctx, routine.id)).toMatchObject({
      title: 'Rotina da manhã',
      revision: 1,
    });
  });
});

describe('rotina: passos substituídos por lista', () => {
  it('mantém o id do passo que ficou, reordena e numera de novo', () => {
    const routine = createRoutine();
    const first = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }, { title: 'Alongar' }],
    });
    const kept = first.steps[0];
    expect(kept).toBeDefined();
    if (kept === undefined) {
      return;
    }

    const second = service.replaceSteps(ctx, routine.id, {
      baseRevision: 2,
      steps: [{ title: 'Ler' }, { id: kept.id, title: 'Água com limão' }],
    });

    expect(second.steps.map((step) => [step.title, step.position])).toEqual([
      ['Ler', 0],
      ['Água com limão', 1],
    ]);
    expect(second.steps[1]?.id).toBe(kept.id);
    expect(second.revision).toBe(3);
  });

  it('passo que saiu da lista é excluído logicamente e some do dia, sem apagar a marcação', () => {
    const routine = createRoutine();
    const withSteps = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Acordar' }, { title: 'Alongar' }, { title: 'Sair' }],
    });
    const [acordar, alongar, sair] = withSteps.steps;
    expect(acordar && alongar && sair).toBeDefined();
    if (acordar === undefined || alongar === undefined || sair === undefined) {
      return;
    }

    service.check(ctx, routine.id, { stepId: alongar.id, day: today(), checked: true });
    service.replaceSteps(ctx, routine.id, {
      baseRevision: 2,
      steps: [
        { id: acordar.id, title: 'Acordar' },
        { id: sair.id, title: 'Sair' },
      ],
    });

    const row = handle.db.select().from(routineSteps).where(eq(routineSteps.id, alongar.id)).get();
    expect(row?.deletedAt).not.toBeNull();
    // A rotina perde a contagem do passo excluído, mas o histórico do dia continua lá.
    const day = service.day(ctx, today()).items[0];
    expect(day?.steps.map((step) => step.title)).toEqual(['Acordar', 'Sair']);
    expect(day).toMatchObject({ total: 2, checked: 0, done: false });
    expect(checkedRows(alongar.id, today())).toHaveLength(1);
  });

  it('recusa passo de outra rotina, id repetido, texto vazio e lista acima do teto', () => {
    const routine = createRoutine();
    const other = createRoutine({ title: 'Outra' });
    const otherStep = service.replaceSteps(ctx, other.id, {
      baseRevision: 1,
      steps: [{ title: 'Passo alheio' }],
    }).steps[0];
    expect(otherStep).toBeDefined();
    if (otherStep === undefined) {
      return;
    }

    expect(() =>
      service.replaceSteps(ctx, routine.id, {
        baseRevision: 1,
        steps: [{ id: otherStep.id, title: 'Passo alheio' }],
      }),
    ).toThrow(NotFoundError);
    expect(() =>
      service.replaceSteps(ctx, routine.id, {
        baseRevision: 1,
        steps: [{ title: 'Um' }, { title: 'Dois' }],
      }),
    ).not.toThrow();

    const current = service.get(ctx, routine.id);
    const firstId = current.steps[0]?.id;
    expect(firstId).toBeDefined();
    if (firstId === undefined) {
      return;
    }
    expect(() =>
      service.replaceSteps(ctx, routine.id, {
        baseRevision: current.revision,
        steps: [
          { id: firstId, title: 'Um' },
          { id: firstId, title: 'De novo' },
        ],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.replaceSteps(ctx, routine.id, {
        baseRevision: current.revision,
        steps: [{ title: '   ' }],
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.replaceSteps(ctx, routine.id, {
        baseRevision: current.revision,
        steps: Array.from({ length: LIMITS.routineSteps + 1 }, (_, index) => ({
          title: `Passo ${index}`,
        })),
      }),
    ).toThrow(ValidationError);
    // Nenhuma das recusas mexeu na lista.
    expect(stepTitles(service.get(ctx, routine.id))).toEqual(['Um', 'Dois']);
  });

  it('lista idêntica não grava nada nem sobe a revisão', () => {
    const routine = createRoutine();
    const first = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }],
    });
    const step = first.steps[0];
    expect(step).toBeDefined();
    if (step === undefined) {
      return;
    }

    const same = service.replaceSteps(ctx, routine.id, {
      baseRevision: first.revision,
      steps: [{ id: step.id, title: 'Água' }],
    });

    expect(same.revision).toBe(first.revision);
    expect(same.steps.map((item) => item.id)).toEqual([step.id]);
    expect(
      entries().filter((entry) => entry.summary === 'Passos da rotina alterados'),
    ).toHaveLength(1);
  });

  it('desfazer a exclusão de um passo devolve o passo à rotina', () => {
    const routine = createRoutine();
    const withSteps = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }, { title: 'Alongar' }],
    });
    const removed = withSteps.steps[1];
    expect(removed).toBeDefined();
    if (removed === undefined) {
      return;
    }
    service.replaceSteps(ctx, routine.id, { baseRevision: 2, steps: [{ title: 'Água' }] });

    const deletion = entries().find(
      (entry) => entry.entityType === 'routine_step' && entry.entityId === removed.id,
    );
    expect(deletion?.action).toBe('delete');
    if (deletion === undefined) {
      return;
    }
    activity.undo(ctx, deletion.id);

    expect(stepTitles(service.get(ctx, routine.id))).toContain('Alongar');
  });
});

describe('rotina: marcação de passo por dia', () => {
  it('marca uma vez por passo e dia e é idempotente nas duas direções', () => {
    const routine = createRoutine();
    const withSteps = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }, { title: 'Alongar' }],
    });
    const [agua, alongar] = withSteps.steps;
    expect(agua && alongar).toBeDefined();
    if (agua === undefined || alongar === undefined) {
      return;
    }

    const marked = service.check(ctx, routine.id, {
      stepId: agua.id,
      day: today(),
      checked: true,
    });
    expect(marked).toMatchObject({ total: 2, checked: 1, done: false });
    expect(marked.steps[0]).toMatchObject({ stepId: agua.id, checked: true });
    expect(marked.steps[0]?.checkedAt).not.toBeNull();
    expect(checkedRows(agua.id, today())).toHaveLength(1);

    // Marcar de novo devolve o mesmo estado e não cria uma segunda linha.
    const again = service.check(ctx, routine.id, {
      stepId: agua.id,
      day: today(),
      checked: true,
    });
    expect(again.checked).toBe(1);
    expect(again.steps[0]?.checkedAt).toBe(marked.steps[0]?.checkedAt);
    expect(checkedRows(agua.id, today())).toHaveLength(1);

    // Desmarcar exclui logicamente; desmarcar de novo não muda nada.
    const unmarked = service.check(ctx, routine.id, {
      stepId: agua.id,
      day: today(),
      checked: false,
    });
    expect(unmarked).toMatchObject({ total: 2, checked: 0, done: false });
    const stillUnmarked = service.check(ctx, routine.id, {
      stepId: agua.id,
      day: today(),
      checked: false,
    });
    expect(stillUnmarked.checked).toBe(0);
    expect(checkedRows(agua.id, today())).toHaveLength(1);

    // Marcar de novo restaura a mesma linha, sem duplicar.
    const restored = service.check(ctx, routine.id, {
      stepId: agua.id,
      day: today(),
      checked: true,
    });
    expect(restored.checked).toBe(1);
    expect(checkedRows(agua.id, today())).toHaveLength(1);
  });

  it('rotina com todos os passos marcados fica "done" e rotina sem passo não fica', () => {
    const routine = createRoutine();
    expect(service.day(ctx, today()).items[0]).toMatchObject({ total: 0, checked: 0, done: false });

    const withSteps = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }, { title: 'Alongar' }],
    });
    const statuses = withSteps.steps.map((step) =>
      service.check(ctx, routine.id, { stepId: step.id, day: today(), checked: true }),
    );
    expect(statuses[1]).toMatchObject({ total: 2, checked: 2, done: true });
  });

  it('marcações de dias diferentes não se misturam', () => {
    const day = today();
    const tomorrow = addDays(day, 1);
    const routine = createRoutine({
      daysOfWeek: [weekdayOfDay(day), weekdayOfDay(tomorrow)],
    });
    const step = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }],
    }).steps[0];
    expect(step).toBeDefined();
    if (step === undefined) {
      return;
    }

    service.check(ctx, routine.id, { stepId: step.id, day, checked: true });
    expect(service.day(ctx, day).items[0]).toMatchObject({ checked: 1, done: true });
    expect(service.day(ctx, tomorrow).items[0]).toMatchObject({ checked: 0, done: false });
    expect(checkedRows(step.id, tomorrow)).toHaveLength(0);
  });

  it('recusa dia inexistente, dia fora de ±1 ano e passo de outra rotina', () => {
    const routine = createRoutine();
    const step = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }],
    }).steps[0];
    expect(step).toBeDefined();
    if (step === undefined) {
      return;
    }
    const other = createRoutine({ title: 'Outra' });
    const otherStep = service.replaceSteps(ctx, other.id, {
      baseRevision: 1,
      steps: [{ title: 'De outra rotina' }],
    }).steps[0];
    expect(otherStep).toBeDefined();
    if (otherStep === undefined) {
      return;
    }

    expect(() =>
      service.check(ctx, routine.id, { stepId: step.id, day: '2026-02-30', checked: true }),
    ).toThrow(ValidationError);
    expect(() =>
      service.check(ctx, routine.id, { stepId: step.id, day: '15/11/2026', checked: true }),
    ).toThrow(ValidationError);
    expect(() =>
      service.check(ctx, routine.id, {
        stepId: step.id,
        day: addDays(today(), 400),
        checked: true,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      service.check(ctx, routine.id, {
        stepId: step.id,
        day: addDays(today(), 365),
        checked: true,
      }),
    ).not.toThrow();
    expect(() =>
      service.check(ctx, routine.id, { stepId: otherStep.id, day: today(), checked: true }),
    ).toThrow(NotFoundError);
  });
});

describe('rotina: day()', () => {
  it('lista só as rotinas ativas do dia da semana, com contagem por rotina', () => {
    const day = today();
    const weekday = weekdayOfDay(day);
    const otherWeekday = (weekday + 1) % 7;

    const morning = createRoutine({ title: 'Manhã', daysOfWeek: [weekday] });
    createRoutine({ title: 'Outro dia', daysOfWeek: [otherWeekday] });
    createRoutine({ title: 'Desligada', daysOfWeek: [weekday], isActive: false });

    const withSteps = service.replaceSteps(ctx, morning.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }, { title: 'Alongar' }, { title: 'Diário' }],
    });
    const [agua, alongar] = withSteps.steps;
    expect(agua && alongar).toBeDefined();
    if (agua === undefined || alongar === undefined) {
      return;
    }
    service.check(ctx, morning.id, { stepId: agua.id, day, checked: true });
    service.check(ctx, morning.id, { stepId: alongar.id, day, checked: true });

    const list = service.day(ctx, day);
    expect(list.items.map((item) => item.title)).toEqual(['Manhã']);
    expect(list.items[0]).toMatchObject({
      routineId: morning.id,
      day,
      startTime: '07:00',
      total: 3,
      checked: 2,
      done: false,
    });

    expect(service.day(ctx, addDays(day, 1)).items.map((item) => item.title)).toEqual([
      'Outro dia',
    ]);
    expect(service.day(ctx, addDays(day, 2)).items).toEqual([]);
  });

  it('respeita a ordem de posição e recusa data inválida', () => {
    const day = today();
    const weekday = weekdayOfDay(day);
    createRoutine({ title: 'Segunda', daysOfWeek: [weekday], position: 1 });
    createRoutine({ title: 'Primeira', daysOfWeek: [weekday], position: 0 });

    expect(service.day(ctx, day).items.map((item) => item.title)).toEqual(['Primeira', 'Segunda']);
    expect(() => service.day(ctx, '2026-13-01')).toThrow(ValidationError);
    expect(() => service.day(ctx, 'hoje')).toThrow(ValidationError);
  });
});

describe('rotina: exclusão e desfazer', () => {
  it('excluir rotina some da lista e do dia; desfazer devolve com os passos', () => {
    const routine = createRoutine();
    service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }, { title: 'Alongar' }],
    });
    service.delete(ctx, routine.id);
    expect(service.list(ctx).items).toEqual([]);
    expect(service.day(ctx, today()).items).toEqual([]);
    expect(() => {
      service.delete(ctx, routine.id);
    }).toThrow(NotFoundError);

    const deletion = entries().find(
      (entry) => entry.entityType === 'routine' && entry.action === 'delete',
    );
    expect(deletion).toBeDefined();
    if (deletion === undefined) {
      return;
    }
    activity.undo(ctx, deletion.id);

    const restored = service.get(ctx, routine.id);
    expect(stepTitles(restored)).toEqual(['Água', 'Alongar']);
    expect(service.day(ctx, today()).items).toHaveLength(1);
  });

  it('desfazer marcar e desmarcar passo (2.9)', () => {
    const routine = createRoutine();
    const step = service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }],
    }).steps[0];
    expect(step).toBeDefined();
    if (step === undefined) {
      return;
    }
    const day = today();

    // Marcar cria; desfazer desmarca.
    service.check(ctx, routine.id, { stepId: step.id, day, checked: true });
    activity.undo(ctx, entryOf('routine_check', 'create').id);
    expect(service.day(ctx, day).items[0]).toMatchObject({ checked: 0, done: false });

    // Marcar de novo restaura a linha (não cria outra); desfazer volta a desmarcar.
    service.check(ctx, routine.id, { stepId: step.id, day, checked: true });
    activity.undo(ctx, entryOf('routine_check', 'restore').id);
    expect(service.day(ctx, day).items[0]).toMatchObject({ checked: 0 });

    // Desmarcar exclui; desfazer volta a marcar.
    service.check(ctx, routine.id, { stepId: step.id, day, checked: true });
    service.check(ctx, routine.id, { stepId: step.id, day, checked: false });
    activity.undo(ctx, entryOf('routine_check', 'delete').id);
    expect(service.day(ctx, day).items[0]).toMatchObject({ checked: 1, done: true });
    expect(checkedRows(step.id, day)).toHaveLength(1);
  });

  it('desfazer a criação apaga a rotina', () => {
    const routine = createRoutine();
    const creation = entryOf('routine', 'create');

    activity.undo(ctx, creation.id);

    expect(() => service.get(ctx, routine.id)).toThrow(NotFoundError);
    expect(service.list(ctx).items).toEqual([]);
  });

  it('desfazer a criação é recusado quando a rotina mudou depois', () => {
    const routine = createRoutine();
    const creation = entryOf('routine', 'create');
    service.replaceSteps(ctx, routine.id, {
      baseRevision: 1,
      steps: [{ title: 'Água' }],
    });

    // O retrato da criação não confere mais com o estado atual (revisão 2): o desfazer
    // genérico recusa em vez de apagar uma rotina que já foi editada.
    expect(() => activity.undo(ctx, creation.id)).toThrow(ConflictError);
    expect(service.get(ctx, routine.id)).toMatchObject({ revision: 2 });
  });
});

describe('rotina: isolamento por usuário (S6)', () => {
  it('S6: rotina, passo e página de outro usuário não são lidos nem tocados', () => {
    const otherUser = seedUser('Outra pessoa');
    const theirs = seedRoutine(otherUser, 'Rotina alheia', 0);
    const theirStep = seedStep(otherUser, theirs, 'Passo alheio');
    const theirPage = seedPage(otherUser, 'Nota alheia');
    const mine = createRoutine();
    const myStep = service.replaceSteps(ctx, mine.id, {
      baseRevision: 1,
      steps: [{ title: 'Meu passo' }],
    }).steps[0];
    expect(myStep).toBeDefined();
    if (myStep === undefined) {
      return;
    }

    expect(service.list(ctx).items.map((item) => item.id)).toEqual([mine.id]);
    expect(service.day(ctx, today()).items.map((item) => item.routineId)).toEqual([mine.id]);
    expect(() => service.get(ctx, theirs)).toThrow(NotFoundError);
    expect(() => service.update(ctx, theirs, { baseRevision: 1, title: 'x' })).toThrow(
      NotFoundError,
    );
    expect(() => {
      service.delete(ctx, theirs);
    }).toThrow(NotFoundError);
    expect(() => service.replaceSteps(ctx, theirs, { baseRevision: 1, steps: [] })).toThrow(
      NotFoundError,
    );
    expect(() =>
      service.check(ctx, theirs, { stepId: theirStep, day: today(), checked: true }),
    ).toThrow(NotFoundError);
    expect(() =>
      service.check(ctx, mine.id, { stepId: theirStep, day: today(), checked: true }),
    ).toThrow(NotFoundError);

    // `pageId` de outro usuário é 404 no criar e no atualizar (6.6).
    expect(() => createRoutine({ pageId: theirPage })).toThrow(NotFoundError);
    expect(() =>
      service.update(ctx, mine.id, {
        baseRevision: service.get(ctx, mine.id).revision,
        pageId: theirPage,
      }),
    ).toThrow(NotFoundError);

    // Nada do outro usuário foi alterado.
    const theirRow = handle.db.select().from(routines).where(eq(routines.id, theirs)).get();
    expect(theirRow?.deletedAt).toBeNull();
    expect(theirRow?.title).toBe('Rotina alheia');
    expect(theirRow?.revision).toBe(1);
  });
});
