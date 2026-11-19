import type { Goal } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import {
  currentValue,
  idealAt,
  percent,
  projection,
  series,
  status,
  type GoalProgressInput,
} from './progress.ts';

interface GoalOverrides {
  readonly kind?: Goal['kind'];
  readonly startValue?: number | null;
  readonly targetValue?: number | null;
  readonly unit?: string | null;
  readonly startDay?: string;
  readonly dueDay?: string | null;
  readonly completedAt?: number | null;
}

function makeGoal(overrides: GoalOverrides = {}): Goal {
  const kind = overrides.kind ?? 'numeric';
  const numeric = kind === 'numeric';
  return {
    id: 'goal-1',
    title: 'Meta de teste',
    description: null,
    lifeAreaId: null,
    kind,
    unit: overrides.unit === undefined ? (numeric ? 'páginas' : null) : overrides.unit,
    startValue: overrides.startValue === undefined ? (numeric ? 0 : null) : overrides.startValue,
    targetValue:
      overrides.targetValue === undefined ? (numeric ? 100 : null) : overrides.targetValue,
    source: 'manual',
    habitId: null,
    habitMetric: null,
    financeMetric: null,
    financeAccountIds: [],
    projectId: null,
    projectRemoved: false,
    projectCancelled: false,
    startDay: overrides.startDay ?? '2026-01-01',
    dueDay: overrides.dueDay === undefined ? '2026-01-11' : overrides.dueDay,
    completedAt: overrides.completedAt === undefined ? null : overrides.completedAt,
    archivedAt: null,
    pageId: null,
    position: 0,
    revision: 1,
    habitRemoved: false,
    financeAccountWarning: false,
    createdAt: 0,
    updatedAt: 0,
    progress: { currentValue: 0, percent: 0, status: 'on_track' },
  };
}

function goalInput(
  goal: Goal,
  current: number,
  today: string,
  milestoneTotal?: number,
): GoalProgressInput {
  return milestoneTotal === undefined
    ? { goal, current, today }
    : { goal, current, today, milestoneTotal };
}

describe('progresso da meta: currentValue', () => {
  it('numérica devolve o valor da fonte', () => {
    expect(currentValue(goalInput(makeGoal(), 42, '2026-01-06'))).toBe(42);
  });

  it('sim/não normaliza para 0 ou 1', () => {
    const goal = makeGoal({ kind: 'boolean' });
    expect(currentValue(goalInput(goal, 0, '2026-01-06'))).toBe(0);
    expect(currentValue(goalInput(goal, 2, '2026-01-06'))).toBe(1);
  });

  it('marcos usa a quantidade concluída, limitada ao total', () => {
    const goal = makeGoal({ kind: 'milestones' });
    expect(currentValue(goalInput(goal, 3, '2026-01-06', 4))).toBe(3);
    expect(currentValue(goalInput(goal, 9, '2026-01-06', 4))).toBe(4);
    expect(currentValue(goalInput(goal, 2, '2026-01-06', 0))).toBe(2);
  });
});

describe('progresso da meta: percentual', () => {
  const cases = [
    { name: 'numérica na metade', goal: makeGoal(), current: 50, expected: 50 },
    { name: 'numérica parada no início', goal: makeGoal(), current: 0, expected: 0 },
    { name: 'numérica acima do alvo satura em 100', goal: makeGoal(), current: 150, expected: 100 },
    { name: 'numérica abaixo do inicial satura em 0', goal: makeGoal(), current: -10, expected: 0 },
    {
      name: 'meta de redução na metade',
      goal: makeGoal({ startValue: 100, targetValue: 80 }),
      current: 90,
      expected: 50,
    },
    {
      name: 'meta de redução no alvo',
      goal: makeGoal({ startValue: 100, targetValue: 80 }),
      current: 80,
      expected: 100,
    },
    {
      name: 'meta de redução abaixo do alvo satura em 100',
      goal: makeGoal({ startValue: 100, targetValue: 80 }),
      current: 70,
      expected: 100,
    },
    { name: 'sim/não concluída', goal: makeGoal({ kind: 'boolean' }), current: 1, expected: 100 },
    { name: 'sim/não aberta', goal: makeGoal({ kind: 'boolean' }), current: 0, expected: 0 },
  ];

  it.each(cases)('$name', ({ goal, current, expected }) => {
    expect(percent(goalInput(goal, current, '2026-01-06'))).toBe(expected);
  });

  it.each([
    { name: 'um de quatro marcos', current: 1, total: 4, expected: 25 },
    { name: 'nenhum marco', current: 0, total: 0, expected: 0 },
    { name: 'todos os marcos', current: 4, total: 4, expected: 100 },
  ])('marcos: $name', ({ current, total, expected }) => {
    const goal = makeGoal({ kind: 'milestones' });
    expect(percent(goalInput(goal, current, '2026-01-06', total))).toBe(expected);
  });
});

describe('progresso da meta: ritmo ideal', () => {
  it('interpola a reta entre início e prazo', () => {
    expect(idealAt(makeGoal(), '2026-01-06')).toBe(50);
  });

  it('antes do início vale o valor inicial', () => {
    expect(idealAt(makeGoal(), '2025-12-31')).toBe(0);
  });

  it('depois do prazo vale o alvo', () => {
    expect(idealAt(makeGoal(), '2026-01-12')).toBe(100);
  });

  it('sem prazo não há reta', () => {
    expect(idealAt(makeGoal({ dueDay: null }), '2026-01-06')).toBeNull();
  });

  it('meta que não é numérica não tem reta', () => {
    expect(idealAt(makeGoal({ kind: 'boolean' }), '2026-01-06')).toBeNull();
  });

  it('interpola descendo na meta de redução', () => {
    expect(idealAt(makeGoal({ startValue: 100, targetValue: 80 }), '2026-01-06')).toBe(90);
  });

  it('prazo no mesmo dia do início vale o alvo', () => {
    expect(idealAt(makeGoal({ dueDay: '2026-01-01' }), '2026-01-01')).toBe(100);
  });
});

describe('progresso da meta: projeção', () => {
  interface ProjectionCase {
    readonly name: string;
    readonly overrides: GoalOverrides;
    readonly current: number;
    readonly today: string;
    readonly expected: { readonly day: string; readonly value: number } | null;
  }

  const cases: readonly ProjectionCase[] = [
    {
      name: 'velocidade média projeta a chegada',
      overrides: {},
      current: 25,
      today: '2026-01-06',
      expected: { day: '2026-01-21', value: 100 },
    },
    {
      name: 'sem velocidade não há projeção',
      overrides: {},
      current: 0,
      today: '2026-01-06',
      expected: null,
    },
    {
      name: 'andando para o lado errado não há projeção',
      overrides: {},
      current: -5,
      today: '2026-01-06',
      expected: null,
    },
    {
      name: 'no primeiro dia ainda não há velocidade',
      overrides: {},
      current: 10,
      today: '2026-01-01',
      expected: null,
    },
    {
      name: 'alvo já atingido projeta hoje',
      overrides: {},
      current: 100,
      today: '2026-01-06',
      expected: { day: '2026-01-06', value: 100 },
    },
    {
      name: 'meta de redução projeta descendo',
      overrides: { startValue: 100, targetValue: 80 },
      current: 90,
      today: '2026-01-06',
      expected: { day: '2026-01-11', value: 80 },
    },
    {
      name: 'meta de redução parada não projeta',
      overrides: { startValue: 100, targetValue: 80 },
      current: 100,
      today: '2026-01-06',
      expected: null,
    },
    {
      name: 'meta que não é numérica não projeta',
      overrides: { kind: 'boolean' },
      current: 1,
      today: '2026-01-06',
      expected: null,
    },
    {
      // SEG-4: 1e9 de alvo com 1 por dia projetaria uma data fora do calendário
      // (`0NaN-NaN-NaN`). Acima de 100 anos a resposta é "sem projeção".
      name: 'projeção além de 100 anos vira sem projeção',
      overrides: { startValue: 0, targetValue: 1_000_000_000, startDay: '2026-01-05' },
      current: 1,
      today: '2026-01-06',
      expected: null,
    },
    {
      name: 'projeção dentro de 100 anos continua valendo',
      overrides: { startValue: 0, targetValue: 365_000, startDay: '2026-01-05' },
      current: 1_000,
      today: '2026-01-06',
      expected: { day: '2027-01-05', value: 365_000 },
    },
  ];

  it.each(cases)('$name', ({ overrides, current, today, expected }) => {
    expect(projection(goalInput(makeGoal(overrides), current, today))).toEqual(expected);
  });
});

describe('progresso da meta: status', () => {
  interface StatusCase {
    readonly name: string;
    readonly overrides: GoalOverrides;
    readonly current: number;
    readonly today: string;
    readonly milestoneTotal?: number;
    readonly expected: string;
  }

  const cases: readonly StatusCase[] = [
    {
      name: 'on_track exatamente cinco pontos abaixo do ideal',
      overrides: {},
      current: 45,
      today: '2026-01-06',
      expected: 'on_track',
    },
    {
      name: 'behind por mais de cinco pontos',
      overrides: {},
      current: 44.99,
      today: '2026-01-06',
      expected: 'behind',
    },
    {
      name: 'on_track no ritmo',
      overrides: {},
      current: 50,
      today: '2026-01-06',
      expected: 'on_track',
    },
    {
      name: 'completed ao atingir o alvo',
      overrides: {},
      current: 100,
      today: '2026-01-06',
      expected: 'completed',
    },
    {
      name: 'completed mesmo com o prazo vencido',
      overrides: {},
      current: 100,
      today: '2026-01-12',
      expected: 'completed',
    },
    {
      name: 'behind quando o prazo venceu sem atingir',
      overrides: {},
      current: 90,
      today: '2026-01-12',
      expected: 'behind',
    },
    {
      name: 'no_due sem prazo',
      overrides: { dueDay: null },
      current: 50,
      today: '2026-01-06',
      expected: 'no_due',
    },
    {
      name: 'sim/não antes do prazo fica on_track',
      overrides: { kind: 'boolean' },
      current: 0,
      today: '2026-01-06',
      expected: 'on_track',
    },
    {
      name: 'sim/não marcada pelo dono fica completed',
      overrides: { kind: 'boolean', completedAt: 1_768_000_000_000 },
      current: 0,
      today: '2026-01-06',
      expected: 'completed',
    },
    {
      name: 'sim/não com prazo vencido fica behind',
      overrides: { kind: 'boolean' },
      current: 0,
      today: '2026-01-12',
      expected: 'behind',
    },
    {
      name: 'marcos com prazo vencido fica behind',
      overrides: { kind: 'milestones' },
      current: 2,
      today: '2026-01-12',
      milestoneTotal: 4,
      expected: 'behind',
    },
    {
      name: 'meta de redução atrasada',
      overrides: { startValue: 100, targetValue: 0 },
      current: 60,
      today: '2026-01-06',
      expected: 'behind',
    },
    {
      name: 'meta de redução no ritmo',
      overrides: { startValue: 100, targetValue: 0 },
      current: 50,
      today: '2026-01-06',
      expected: 'on_track',
    },
  ];

  it.each(cases)('$name', ({ overrides, current, today, milestoneTotal, expected }) => {
    const goal = makeGoal(overrides);
    expect(status(goalInput(goal, current, today, milestoneTotal))).toBe(expected);
  });
});

describe('progresso da meta: série', () => {
  it('filtra o intervalo, ordena, mantém o último ponto do dia e desenha a reta ideal', () => {
    const goal = makeGoal({ startDay: '2026-01-01', dueDay: '2026-03-31' });
    const result = series({
      goal,
      today: '2026-03-01',
      real: [
        { day: '2026-02-01', value: 150 },
        { day: '2025-12-31', value: 999 },
        { day: '2026-01-05', value: 50 },
        { day: '2026-01-05', value: 60 },
        { day: '2026-05-01', value: 500 },
      ],
    });
    expect(result.real).toEqual([
      { day: '2026-01-05', value: 60 },
      { day: '2026-02-01', value: 150 },
    ]);
    expect(result.ideal).toEqual([
      { day: '2026-01-01', value: 0 },
      { day: '2026-03-31', value: 100 },
    ]);
  });

  it('sem prazo não há reta ideal', () => {
    const result = series({
      goal: makeGoal({ dueDay: null }),
      today: '2026-01-06',
      real: [{ day: '2026-01-05', value: 10 }],
    });
    expect(result.ideal).toEqual([]);
    expect(result.real).toEqual([{ day: '2026-01-05', value: 10 }]);
  });

  it('meta que não é numérica não tem reta ideal', () => {
    const result = series({
      goal: makeGoal({ kind: 'boolean' }),
      today: '2026-01-06',
      real: [{ day: '2026-01-05', value: 1 }],
    });
    expect(result.ideal).toEqual([]);
    expect(result.real).toEqual([{ day: '2026-01-05', value: 1 }]);
  });

  it('prazo no mesmo dia do início devolve um ponto só', () => {
    const result = series({
      goal: makeGoal({ dueDay: '2026-01-01' }),
      today: '2026-01-06',
      real: [],
    });
    expect(result.ideal).toEqual([{ day: '2026-01-01', value: 0 }]);
  });
});
