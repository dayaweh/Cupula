import { describe, expect, it } from 'vitest';
import {
  routineCheckInputSchema,
  routineCreateInputSchema,
  routineDayListSchema,
  routineDayStatusSchema,
  routineDetailSchema,
  routineListSchema,
  routineStepSchema,
  routineStepsInputSchema,
  routineSummarySchema,
  routineUpdateInputSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

const step = {
  id: ID,
  routineId: OTHER_ID,
  title: 'Alongar',
  durationMinutes: 5,
  position: 0,
};

const summary = {
  id: OTHER_ID,
  title: 'Rotina da manhã',
  icon: 'sunrise',
  startTime: '07:00',
  durationMinutes: 60,
  daysOfWeek: [1, 2, 3, 4, 5],
  reminderOffsetMinutes: 10,
  isActive: true,
  pageId: null,
  position: 0,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
};

describe('rotinas — entrada', () => {
  it('criação exige título, horário e ao menos um dia', () => {
    const valid = { title: 'Rotina da manhã', startTime: '07:00', daysOfWeek: [1, 2, 3, 4, 5] };
    expect(routineCreateInputSchema.safeParse(valid).success).toBe(true);
    expect(routineCreateInputSchema.safeParse({ ...valid, daysOfWeek: [] }).success).toBe(false);
    expect(routineCreateInputSchema.safeParse({ ...valid, daysOfWeek: [1, 1] }).success).toBe(
      false,
    );
    expect(routineCreateInputSchema.safeParse({ ...valid, daysOfWeek: [7] }).success).toBe(false);
    expect(routineCreateInputSchema.safeParse({ ...valid, startTime: '7:00' }).success).toBe(false);
    expect(routineCreateInputSchema.safeParse({ ...valid, title: 'a'.repeat(121) }).success).toBe(
      false,
    );
    expect(routineCreateInputSchema.safeParse({ ...valid, rrule: 'FREQ=DAILY' }).success).toBe(
      false,
    );
  });

  it('duração e deslocamento têm teto', () => {
    const valid = { title: 'Rotina', startTime: '07:00', daysOfWeek: [1] };
    expect(routineCreateInputSchema.safeParse({ ...valid, durationMinutes: 4 }).success).toBe(
      false,
    );
    expect(routineCreateInputSchema.safeParse({ ...valid, durationMinutes: 721 }).success).toBe(
      false,
    );
    expect(routineCreateInputSchema.safeParse({ ...valid, durationMinutes: 720 }).success).toBe(
      true,
    );
    expect(
      routineCreateInputSchema.safeParse({ ...valid, reminderOffsetMinutes: 1_441 }).success,
    ).toBe(false);
    expect(
      routineCreateInputSchema.safeParse({ ...valid, reminderOffsetMinutes: null }).success,
    ).toBe(true);
  });

  it('atualização exige baseRevision e ao menos um campo', () => {
    expect(routineUpdateInputSchema.safeParse({ title: 'Nova' }).success).toBe(false);
    expect(routineUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(routineUpdateInputSchema.safeParse({ baseRevision: 1, isActive: false }).success).toBe(
      true,
    );
    expect(routineUpdateInputSchema.safeParse({ baseRevision: 1, daysOfWeek: [] }).success).toBe(
      false,
    );
  });

  it('substituição de passos aceita lista vazia e recusa id repetido', () => {
    expect(routineStepsInputSchema.safeParse({ baseRevision: 1, steps: [] }).success).toBe(true);
    expect(
      routineStepsInputSchema.safeParse({
        baseRevision: 1,
        steps: [{ title: 'Alongar' }, { title: 'Café' }],
      }).success,
    ).toBe(true);
    expect(
      routineStepsInputSchema.safeParse({
        baseRevision: 1,
        steps: [
          { id: ID, title: 'Alongar' },
          { id: ID, title: 'Café' },
        ],
      }).success,
    ).toBe(false);
    expect(
      routineStepsInputSchema.safeParse({
        baseRevision: 1,
        steps: [{ title: 'a'.repeat(201) }],
      }).success,
    ).toBe(false);
    expect(
      routineStepsInputSchema.safeParse({
        baseRevision: 1,
        steps: Array.from({ length: 31 }, () => ({ title: 'Passo' })),
      }).success,
    ).toBe(false);
  });

  it('marcação exige passo, dia real e estado', () => {
    expect(
      routineCheckInputSchema.safeParse({ stepId: ID, day: '2026-11-15', checked: true }).success,
    ).toBe(true);
    expect(
      routineCheckInputSchema.safeParse({ stepId: ID, day: '2026-02-30', checked: true }).success,
    ).toBe(false);
    expect(routineCheckInputSchema.safeParse({ stepId: ID, day: '2026-11-15' }).success).toBe(
      false,
    );
  });
});

describe('rotinas — respostas', () => {
  it('passo, resumo e detalhe com teto de passos', () => {
    expect(routineStepSchema.safeParse(step).success).toBe(true);
    expect(routineSummarySchema.safeParse(summary).success).toBe(true);
    expect(routineSummarySchema.safeParse({ ...summary, daysOfWeek: [] }).success).toBe(false);
    expect(routineDetailSchema.safeParse({ ...summary, steps: [step] }).success).toBe(true);
    expect(
      routineDetailSchema.safeParse({
        ...summary,
        steps: Array.from({ length: 31 }, () => step),
      }).success,
    ).toBe(false);
  });

  it('lista curta de rotinas e estado do dia', () => {
    expect(routineListSchema.safeParse({ items: [{ ...summary, steps: [] }] }).success).toBe(true);
    const day = {
      routineId: OTHER_ID,
      title: 'Rotina da manhã',
      icon: null,
      day: '2026-11-15',
      startTime: '07:00',
      durationMinutes: 60,
      total: 2,
      checked: 1,
      done: false,
      steps: [
        { ...step, stepId: step.id, checked: true, checkedAt: 1_700_000_000_000 },
        {
          ...step,
          stepId: OTHER_ID,
          id: OTHER_ID,
          checked: false,
          checkedAt: null,
        },
      ],
    };
    expect(routineDayStatusSchema.safeParse(day).success).toBe(true);
    expect(routineDayStatusSchema.safeParse({ ...day, done: 'não' }).success).toBe(false);
    expect(routineDayListSchema.safeParse({ items: [day] }).success).toBe(true);
    expect(
      routineDayListSchema.safeParse({
        items: Array.from({ length: 51 }, () => day),
      }).success,
    ).toBe(false);
  });
});
