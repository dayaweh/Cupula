import { describe, expect, it } from 'vitest';
import {
  HABIT_FREQUENCIES,
  HABIT_KINDS,
  HABIT_STATS_BUCKETS,
  HABIT_STREAK_UNITS,
  habitComparisonSchema,
  habitCheckLogInputSchema,
  habitCheckValueSchema,
  habitCreateInputSchema,
  habitHeatDaySchema,
  habitIncrementInputSchema,
  habitListQuerySchema,
  habitListSchema,
  habitLogInputSchema,
  habitLogResultSchema,
  habitOrderInputSchema,
  habitSchema,
  habitStatsQuerySchema,
  habitStatsSchema,
  habitTodayItemSchema,
  habitTodayQuerySchema,
  habitTodaySchema,
  habitUpdateInputSchema,
  habitWeekProgressSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

const daily = { title: 'Beber água', kind: 'quantity', target: 3, unit: 'L', frequency: 'daily' };

const habit = {
  id: ID,
  title: 'Beber água',
  icon: '💧',
  lifeAreaId: OTHER_ID,
  kind: 'quantity',
  target: 3,
  unit: 'L',
  step: 0.25,
  frequency: 'daily',
  daysOfWeek: null,
  timesPerWeek: null,
  reminderTime: '09:00',
  startDay: '2026-11-01',
  archivedAt: null,
  pageId: null,
  position: 0,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
};

describe('hábitos — listas fechadas', () => {
  it('tipo, frequência, unidade de sequência e baldes são os do contrato', () => {
    expect(HABIT_KINDS).toEqual(['check', 'quantity']);
    expect(HABIT_FREQUENCIES).toEqual(['daily', 'weekdays', 'weekly']);
    expect(HABIT_STREAK_UNITS).toEqual(['day', 'week']);
    expect(HABIT_STATS_BUCKETS).toEqual(['day', 'week', 'month']);
  });
});

describe('hábitos — entrada', () => {
  it('criação aceita caixa diária e quantidade semanal', () => {
    expect(
      habitCreateInputSchema.safeParse({ title: 'Meditar', kind: 'check', frequency: 'daily' })
        .success,
    ).toBe(true);
    expect(
      habitCreateInputSchema.safeParse({
        title: 'Ler',
        kind: 'quantity',
        target: 20,
        unit: 'páginas',
        frequency: 'weekly',
        timesPerWeek: 5,
      }).success,
    ).toBe(true);
    expect(habitCreateInputSchema.safeParse(daily).success).toBe(true);
  });

  it('caixa não tem meta, unidade nem incremento (2.3)', () => {
    const check = { title: 'Meditar', kind: 'check', frequency: 'daily' } as const;
    expect(habitCreateInputSchema.safeParse({ ...check, target: 1 }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...check, unit: 'min' }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...check, step: 1 }).success).toBe(false);
    // Nulo limpa o campo e é aceito.
    expect(habitCreateInputSchema.safeParse({ ...check, target: null }).success).toBe(true);
  });

  it('quantidade exige meta maior que zero (2.3 e 3.1)', () => {
    expect(habitCreateInputSchema.safeParse({ ...daily, target: undefined }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 0 }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, target: -1 }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 1_000_001 }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 1_000_000 }).success).toBe(true);
  });

  it('meta, valor e incremento têm até três casas decimais (6.1)', () => {
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 0.25 }).success).toBe(true);
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 0.2505 }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 0.0001 }).success).toBe(false);
    expect(habitLogInputSchema.safeParse({ value: 1.234 }).success).toBe(true);
    expect(habitLogInputSchema.safeParse({ value: 1.2345 }).success).toBe(false);
    expect(habitIncrementInputSchema.safeParse({ delta: 0.25 }).success).toBe(true);
    expect(habitIncrementInputSchema.safeParse({ delta: 0.2501 }).success).toBe(false);
  });

  it('o incremento não passa de dez vezes a meta (3.1)', () => {
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 3, step: 30 }).success).toBe(true);
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 3, step: 31 }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, target: 3, step: 0 }).success).toBe(false);
  });

  it('`weekdays` exige dias, sem repetição e de 0 a 6 (2.4)', () => {
    const weekdays = { title: 'Correr', kind: 'check', frequency: 'weekdays' } as const;
    expect(habitCreateInputSchema.safeParse({ ...weekdays, daysOfWeek: [1, 3, 5] }).success).toBe(
      true,
    );
    expect(habitCreateInputSchema.safeParse(weekdays).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...weekdays, daysOfWeek: [] }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...weekdays, daysOfWeek: [1, 1] }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...weekdays, daysOfWeek: [7] }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...weekdays, daysOfWeek: [0, 6] }).success).toBe(
      true,
    );
  });

  it('`weekly` exige de 1 a 7 vezes na semana (2.4)', () => {
    const weekly = { title: 'Ler', kind: 'check', frequency: 'weekly' } as const;
    expect(habitCreateInputSchema.safeParse({ ...weekly, timesPerWeek: 5 }).success).toBe(true);
    expect(habitCreateInputSchema.safeParse(weekly).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...weekly, timesPerWeek: 0 }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...weekly, timesPerWeek: 8 }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...weekly, timesPerWeek: 1.5 }).success).toBe(false);
  });

  it('os campos de agenda não vazam para a frequência errada', () => {
    expect(habitCreateInputSchema.safeParse({ ...daily, daysOfWeek: [1, 2] }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, timesPerWeek: 3 }).success).toBe(false);
    expect(
      habitCreateInputSchema.safeParse({
        title: 'Correr',
        kind: 'check',
        frequency: 'weekdays',
        daysOfWeek: [1],
        timesPerWeek: 2,
      }).success,
    ).toBe(false);
    expect(
      habitCreateInputSchema.safeParse({
        title: 'Ler',
        kind: 'check',
        frequency: 'weekly',
        timesPerWeek: 2,
        daysOfWeek: [1],
      }).success,
    ).toBe(false);
  });

  it('o horário do lembrete é HH:MM (2.9)', () => {
    expect(habitCreateInputSchema.safeParse({ ...daily, reminderTime: '07:30' }).success).toBe(
      true,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, reminderTime: '24:00' }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, reminderTime: '7:30' }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, reminderTime: '07:60' }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, reminderTime: null }).success).toBe(true);
  });

  it('dia de início precisa existir no calendário (2.2)', () => {
    expect(habitCreateInputSchema.safeParse({ ...daily, startDay: '2026-11-01' }).success).toBe(
      true,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, startDay: '2026-02-30' }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, startDay: '2026-13-01' }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, startDay: '01/11/2026' }).success).toBe(
      false,
    );
  });

  it('dia de início respeita o piso de MIN_START_DAY (SEG-4-01)', () => {
    // Sem piso, `0100-01-01` faria sequência, recorde e `days` varrerem ~700 mil dias.
    expect(habitCreateInputSchema.safeParse({ ...daily, startDay: '0100-01-01' }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, startDay: '1999-12-31' }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, startDay: '2000-01-01' }).success).toBe(
      true,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, startDay: '2000-02-29' }).success).toBe(
      true,
    );
    // A edição tem o mesmo piso.
    expect(
      habitUpdateInputSchema.safeParse({ baseRevision: 1, startDay: '0100-01-01' }).success,
    ).toBe(false);
    expect(
      habitUpdateInputSchema.safeParse({ baseRevision: 1, startDay: '2000-01-01' }).success,
    ).toBe(true);
  });

  it('ícone é um emoji ou um nome do design system, nunca URL (6.1)', () => {
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: '💧' }).success).toBe(true);
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: '👨‍👩‍👧' }).success).toBe(true);
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: 'sunrise' }).success).toBe(true);
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: 'circle-check' }).success).toBe(true);
    expect(
      habitCreateInputSchema.safeParse({ ...daily, icon: 'https://exemplo.com/i.svg' }).success,
    ).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: '//cdn/i.png' }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: '<svg>' }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: 'Sunrise' }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: 'água' }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, icon: 'a'.repeat(17) }).success).toBe(
      false,
    );
  });

  it('título e unidade têm teto (6.3)', () => {
    expect(habitCreateInputSchema.safeParse({ ...daily, title: 'a'.repeat(121) }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, title: '   ' }).success).toBe(false);
    expect(habitCreateInputSchema.safeParse({ ...daily, unit: 'a'.repeat(25) }).success).toBe(
      false,
    );
    expect(habitCreateInputSchema.safeParse({ ...daily, unit: 'a'.repeat(24) }).success).toBe(true);
  });

  it('nenhum campo calculado entra na criação', () => {
    for (const extra of [
      { revision: 2 },
      { archivedAt: 1 },
      { completedAt: 1 },
      { streak: 3 },
      { rate: 0.5 },
      { position: -1 },
    ]) {
      expect(habitCreateInputSchema.safeParse({ ...daily, ...extra }).success).toBe(false);
    }
  });

  it('edição exige baseRevision e ao menos um campo', () => {
    expect(habitUpdateInputSchema.safeParse({ title: 'Nova' }).success).toBe(false);
    expect(habitUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(habitUpdateInputSchema.safeParse({ baseRevision: 0, title: 'Nova' }).success).toBe(
      false,
    );
    expect(habitUpdateInputSchema.safeParse({ baseRevision: 1, title: 'Nova' }).success).toBe(true);
    expect(habitUpdateInputSchema.safeParse({ baseRevision: 1, archivedAt: 1 }).success).toBe(
      false,
    );
  });

  it('edição recusa contradição entre os campos enviados', () => {
    expect(
      habitUpdateInputSchema.safeParse({ baseRevision: 1, kind: 'check', target: 3 }).success,
    ).toBe(false);
    expect(
      habitUpdateInputSchema.safeParse({ baseRevision: 1, kind: 'check', target: null }).success,
    ).toBe(true);
    expect(
      habitUpdateInputSchema.safeParse({ baseRevision: 1, frequency: 'daily', daysOfWeek: [1] })
        .success,
    ).toBe(false);
    expect(
      habitUpdateInputSchema.safeParse({
        baseRevision: 1,
        frequency: 'weekly',
        timesPerWeek: 2,
        daysOfWeek: [1],
      }).success,
    ).toBe(false);
    expect(
      habitUpdateInputSchema.safeParse({
        baseRevision: 1,
        frequency: 'weekdays',
        daysOfWeek: [1, 1],
      }).success,
    ).toBe(false);
    // Só os dias mudam: não há frequência no patch para contradizer (4.2).
    expect(habitUpdateInputSchema.safeParse({ baseRevision: 1, daysOfWeek: [1, 2] }).success).toBe(
      true,
    );
  });

  it('registro do dia: valor absoluto e incremento com sinal', () => {
    expect(habitLogInputSchema.safeParse({ value: 0 }).success).toBe(true);
    expect(habitLogInputSchema.safeParse({ value: 3.5 }).success).toBe(true);
    expect(habitLogInputSchema.safeParse({ value: -0.5 }).success).toBe(false);
    expect(habitLogInputSchema.safeParse({ value: 1_000_001 }).success).toBe(false);
    expect(habitLogInputSchema.safeParse({ value: Number.NaN }).success).toBe(false);
    expect(habitLogInputSchema.safeParse({ value: Number.POSITIVE_INFINITY }).success).toBe(false);
    expect(habitLogInputSchema.safeParse({ value: 1, done: true }).success).toBe(false);
    expect(habitIncrementInputSchema.safeParse({ delta: -0.25 }).success).toBe(true);
    expect(habitIncrementInputSchema.safeParse({ delta: 250 }).success).toBe(true);
    expect(habitIncrementInputSchema.safeParse({ delta: -1_000_001 }).success).toBe(false);
    expect(habitIncrementInputSchema.safeParse({ delta: Number.NaN }).success).toBe(false);
    expect(habitIncrementInputSchema.safeParse({}).success).toBe(false);
  });

  it('caixa só aceita 0 ou 1 no registro do dia (2.3 e REV-4-09)', () => {
    expect(habitCheckLogInputSchema.safeParse({ value: 0 }).success).toBe(true);
    expect(habitCheckLogInputSchema.safeParse({ value: 1 }).success).toBe(true);
    expect(habitCheckLogInputSchema.safeParse({ value: 2 }).success).toBe(false);
    expect(habitCheckLogInputSchema.safeParse({ value: 0.5 }).success).toBe(false);
    expect(habitCheckLogInputSchema.safeParse({ value: 1_000_000 }).success).toBe(false);
    expect(habitCheckLogInputSchema.safeParse({ value: '1' }).success).toBe(false);
    expect(habitCheckValueSchema.safeParse(1).success).toBe(true);
    expect(habitCheckValueSchema.safeParse(-1).success).toBe(false);
  });

  it('reordenação recusa lista repetida e acima do teto', () => {
    expect(habitOrderInputSchema.safeParse({ ids: [ID, OTHER_ID] }).success).toBe(true);
    expect(habitOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
    expect(habitOrderInputSchema.safeParse({ ids: [] }).success).toBe(false);
    const tooMany = Array.from(
      { length: 301 },
      (_, index) => `01938f3e-7b2a-7c41-9d3e-${String(index).padStart(12, '0')}`,
    );
    expect(habitOrderInputSchema.safeParse({ ids: tooMany }).success).toBe(false);
  });
});

describe('hábitos — consultas', () => {
  it('a lista inclui arquivados só quando pedido', () => {
    expect(habitListQuerySchema.parse({})).toEqual({ archived: false });
    expect(habitListQuerySchema.parse({ archived: 'true' }).archived).toBe(true);
    expect(habitListQuerySchema.parse({ archived: '0' }).archived).toBe(false);
    expect(habitListQuerySchema.safeParse({ archived: 'sim' }).success).toBe(false);
    expect(habitListQuerySchema.safeParse({ includeArchived: true }).success).toBe(false);
  });

  it('o dia de hoje aceita data real e recusa o resto', () => {
    expect(habitTodayQuerySchema.parse({}).day).toBeUndefined();
    expect(habitTodayQuerySchema.safeParse({ day: '2026-11-17' }).success).toBe(true);
    expect(habitTodayQuerySchema.safeParse({ day: '2026-02-30' }).success).toBe(false);
    expect(habitTodayQuerySchema.safeParse({ day: '2026-13-01' }).success).toBe(false);
  });

  it('a estatística cobre no máximo três anos (6.3)', () => {
    expect(
      habitStatsQuerySchema.parse({
        from: '2023-11-17',
        to: '2026-11-16',
        bucket: 'week',
      }),
    ).toEqual({ from: '2023-11-17', to: '2026-11-16', bucket: 'week' });
    expect(habitStatsQuerySchema.parse({ from: '2026-11-01', to: '2026-11-17' }).bucket).toBe(
      'day',
    );
    expect(habitStatsQuerySchema.safeParse({ from: '2023-11-16', to: '2026-11-17' }).success).toBe(
      false,
    );
    expect(habitStatsQuerySchema.safeParse({ from: '2026-11-17', to: '2026-11-01' }).success).toBe(
      false,
    );
    expect(
      habitStatsQuerySchema.safeParse({ from: '2026-11-01', to: '2026-11-02', bucket: 'year' })
        .success,
    ).toBe(false);
    expect(habitStatsQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success).toBe(
      false,
    );
    expect(habitStatsQuerySchema.safeParse({ to: '2026-03-01' }).success).toBe(false);
  });
});

describe('hábitos — respostas', () => {
  it('o hábito e a lista validam', () => {
    expect(habitSchema.safeParse(habit).success).toBe(true);
    expect(habitSchema.safeParse({ ...habit, kind: 'binary' }).success).toBe(false);
    expect(habitSchema.safeParse({ ...habit, daysOfWeek: [] }).success).toBe(false);
    expect(habitListSchema.safeParse({ items: [habit] }).success).toBe(true);
    expect(
      habitListSchema.safeParse({
        items: Array.from({ length: 301 }, () => habit),
      }).success,
    ).toBe(false);
  });

  it('o item do dia traz valor, meta, cumprido e a semana (5.1)', () => {
    const item = {
      habitId: ID,
      title: 'Beber água',
      icon: '💧',
      lifeAreaId: null,
      kind: 'quantity',
      unit: 'L',
      step: 0.25,
      frequency: 'daily',
      day: '2026-11-17',
      value: 1.5,
      target: 3,
      done: false,
      week: { done: 2, target: 7 },
      position: 0,
      revision: 1,
    };
    expect(habitTodayItemSchema.safeParse(item).success).toBe(true);
    expect(habitTodayItemSchema.safeParse({ ...item, done: 'não' }).success).toBe(false);
    expect(habitTodayItemSchema.safeParse({ ...item, day: '2026-02-30' }).success).toBe(false);
    expect(habitTodayItemSchema.safeParse({ ...item, week: { done: 8, target: 7 } }).success).toBe(
      false,
    );
    expect(habitTodaySchema.safeParse({ day: '2026-11-17', items: [item] }).success).toBe(true);
    expect(habitWeekProgressSchema.safeParse({ done: 0, target: 1 }).success).toBe(true);
    expect(habitWeekProgressSchema.safeParse({ done: 0, target: 0 }).success).toBe(false);
    expect(
      habitLogResultSchema.safeParse({
        habitId: ID,
        day: '2026-11-17',
        value: 0,
        target: 3,
        done: false,
        week: { done: 0, target: 7 },
      }).success,
    ).toBe(true);
  });

  it('o calor é nível 0 a 4 (4.1)', () => {
    expect(habitHeatDaySchema.safeParse({ day: '2026-11-17', value: 3, level: 4 }).success).toBe(
      true,
    );
    expect(habitHeatDaySchema.safeParse({ day: '2026-11-17', value: 0, level: 0 }).success).toBe(
      true,
    );
    expect(habitHeatDaySchema.safeParse({ day: '2026-11-17', value: 3, level: 5 }).success).toBe(
      false,
    );
    expect(habitHeatDaySchema.safeParse({ day: '2026-11-17', value: 3, level: -1 }).success).toBe(
      false,
    );
    expect(habitHeatDaySchema.safeParse({ day: '2026-02-30', value: 3, level: 2 }).success).toBe(
      false,
    );
  });

  it('a estatística valida calendário, sequência, série e comparação', () => {
    const period = {
      from: '2026-11-11',
      to: '2026-11-17',
      value: 12.5,
      scheduled: 7,
      done: 5,
      rate: 5 / 7,
    };
    const stats = {
      habitId: ID,
      from: '2026-11-11',
      to: '2026-11-17',
      bucket: 'day',
      heatmap: [{ day: '2026-11-17', value: 3, level: 4 }],
      streak: { unit: 'day', current: 3, best: 9 },
      period,
      rates: {
        week: { ...period, from: '2026-11-15', to: '2026-11-17', value: 6, done: 2 },
        month: { ...period, from: '2026-11-01', value: 40 },
        year: { ...period, from: '2026-01-01', value: 120 },
      },
      series: [
        {
          key: '2026-11-17',
          from: '2026-11-17',
          to: '2026-11-17',
          value: 3,
          scheduled: 1,
          done: 1,
          rate: 1,
        },
      ],
      comparison: {
        current: period,
        previous: { ...period, value: 8 },
        rateDelta: 0.2,
        valueDelta: 4.5,
      },
    };
    expect(habitStatsSchema.safeParse(stats).success).toBe(true);
    expect(
      habitStatsSchema.safeParse({ ...stats, streak: { unit: 'month', current: 1, best: 1 } })
        .success,
    ).toBe(false);
    expect(
      habitStatsSchema.safeParse({ ...stats, comparison: { ...stats.comparison, rateDelta: 2 } })
        .success,
    ).toBe(false);
    expect(
      habitStatsSchema.safeParse({
        ...stats,
        series: [
          {
            key: '2026-11-17',
            from: '2026-11-17',
            to: '2026-11-17',
            value: 3,
            scheduled: 1,
            done: 1,
            rate: 1.5,
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      habitStatsSchema.safeParse({
        ...stats,
        heatmap: Array.from({ length: 372 }, () => ({ day: '2026-11-17', value: 1, level: 4 })),
      }).success,
    ).toBe(false);
    expect(habitComparisonSchema.safeParse(stats.comparison).success).toBe(true);
    // As três taxas correntes são obrigatórias e seguem a forma de `habitPeriod` (2.5).
    expect(
      habitStatsSchema.safeParse({
        ...stats,
        rates: { ...stats.rates, week: { ...stats.rates.week, rate: 1.5 } },
      }).success,
    ).toBe(false);
    expect(
      habitStatsSchema.safeParse({ ...stats, rates: { week: stats.rates.week } }).success,
    ).toBe(false);
  });
});
