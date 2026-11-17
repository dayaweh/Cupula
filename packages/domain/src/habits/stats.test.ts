import type { Habit, HabitStreakUnit } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { addDays } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import {
  compare,
  completionRate,
  dayValues,
  heatmap,
  isDone,
  series,
  streaks,
  type HabitDayValues,
  type HabitLogLike,
} from './stats.ts';

/** Mapa dia → valor que conta cada leitura, para provar que o mapa não é remontado. */
class CountingValues extends Map<string, number> implements HabitDayValues {
  reads = 0;

  override get(day: string): number | undefined {
    this.reads += 1;
    return super.get(day);
  }

  reset(): void {
    this.reads = 0;
  }
}

interface HabitOverrides {
  readonly kind?: Habit['kind'];
  readonly target?: number | null;
  readonly unit?: string | null;
  readonly step?: number | null;
  readonly frequency?: Habit['frequency'];
  readonly daysOfWeek?: readonly number[] | null;
  readonly timesPerWeek?: number | null;
  readonly startDay?: string;
  readonly archivedAt?: number | null;
}

function makeHabit(overrides: HabitOverrides = {}): Habit {
  const kind = overrides.kind ?? 'check';
  const quantity = kind === 'quantity';
  return {
    id: 'habit-1',
    title: 'Hábito de teste',
    icon: null,
    lifeAreaId: null,
    kind,
    target: overrides.target === undefined ? (quantity ? 1 : null) : overrides.target,
    unit: overrides.unit === undefined ? (quantity ? 'un' : null) : overrides.unit,
    step: overrides.step === undefined ? (quantity ? 1 : null) : overrides.step,
    frequency: overrides.frequency ?? 'daily',
    daysOfWeek: overrides.daysOfWeek === undefined ? null : [...(overrides.daysOfWeek ?? [])],
    timesPerWeek: overrides.timesPerWeek === undefined ? null : overrides.timesPerWeek,
    reminderTime: null,
    startDay: overrides.startDay ?? '2026-01-01',
    archivedAt: overrides.archivedAt === undefined ? null : overrides.archivedAt,
    pageId: null,
    position: 0,
    revision: 1,
    createdAt: 0,
    updatedAt: 0,
  };
}

function logs(...entries: readonly (readonly [string, number])[]): HabitLogLike[] {
  return entries.map(([day, value]) => ({ day, value }));
}

describe('estatísticas: isDone', () => {
  const cases = [
    { name: 'caixa com 1', kind: 'check' as const, target: null, value: 1, expected: true },
    { name: 'caixa com 0', kind: 'check' as const, target: null, value: 0, expected: false },
    { name: 'quantidade na meta', kind: 'quantity' as const, target: 3, value: 3, expected: true },
    {
      name: 'quantidade acima da meta',
      kind: 'quantity' as const,
      target: 3,
      value: 3.5,
      expected: true,
    },
    {
      name: 'quantidade abaixo da meta',
      kind: 'quantity' as const,
      target: 3,
      value: 2.999,
      expected: false,
    },
    {
      name: 'quantidade negativa',
      kind: 'quantity' as const,
      target: 3,
      value: -1,
      expected: false,
    },
  ];

  it.each(cases)('$name', ({ kind, target, value, expected }) => {
    expect(isDone(makeHabit({ kind, target }), value)).toBe(expected);
  });
});

describe('estatísticas: sequência', () => {
  interface StreakCase {
    readonly name: string;
    readonly overrides: HabitOverrides;
    readonly logs: readonly HabitLogLike[];
    readonly today: string;
    readonly weekStartsOn: number;
    readonly timeZone?: string;
    readonly unit: HabitStreakUnit;
    readonly current: number;
    readonly best: number;
  }

  const cases: readonly StreakCase[] = [
    {
      name: 'hoje cumprido entra na sequência',
      overrides: { startDay: '2026-03-01' },
      logs: logs(['2026-03-08', 1], ['2026-03-09', 1], ['2026-03-10', 1]),
      today: '2026-03-10',
      weekStartsOn: 0,
      unit: 'day',
      current: 3,
      best: 3,
    },
    {
      name: 'hoje vazio não quebra',
      overrides: { startDay: '2026-03-01' },
      logs: logs(['2026-03-08', 1], ['2026-03-09', 1]),
      today: '2026-03-10',
      weekStartsOn: 0,
      unit: 'day',
      current: 2,
      best: 2,
    },
    {
      name: 'falha ontem zera a sequência atual',
      overrides: { startDay: '2026-03-01' },
      logs: logs(['2026-03-08', 1]),
      today: '2026-03-10',
      weekStartsOn: 0,
      unit: 'day',
      current: 0,
      best: 1,
    },
    {
      name: 'dia fora da agenda não quebra',
      overrides: { frequency: 'weekdays', daysOfWeek: [1], startDay: '2026-03-01' },
      logs: logs(['2026-03-02', 1], ['2026-03-09', 1]),
      today: '2026-03-11',
      weekStartsOn: 0,
      unit: 'day',
      current: 2,
      best: 2,
    },
    {
      name: 'weekdays conta só os dias marcados e pula o resto',
      overrides: { frequency: 'weekdays', daysOfWeek: [1, 3, 5], startDay: '2026-03-01' },
      logs: logs(['2026-03-04', 1], ['2026-03-06', 1], ['2026-03-09', 1]),
      today: '2026-03-11',
      weekStartsOn: 0,
      unit: 'day',
      current: 3,
      best: 3,
    },
    {
      name: 'quantidade abaixo da meta quebra a sequência',
      overrides: { kind: 'quantity', target: 3, startDay: '2026-03-01' },
      logs: logs(['2026-03-08', 3], ['2026-03-09', 2]),
      today: '2026-03-10',
      weekStartsOn: 0,
      unit: 'day',
      current: 0,
      best: 1,
    },
    {
      name: 'recorde fica no meio do histórico',
      overrides: { startDay: '2026-03-01' },
      logs: logs(
        ['2026-03-01', 1],
        ['2026-03-02', 1],
        ['2026-03-03', 1],
        ['2026-03-04', 1],
        ['2026-03-05', 1],
        ['2026-03-19', 1],
        ['2026-03-20', 1],
      ),
      today: '2026-03-20',
      weekStartsOn: 0,
      unit: 'day',
      current: 2,
      best: 5,
    },
    {
      name: 'weekly: semanas cumpridas seguidas',
      overrides: { frequency: 'weekly', timesPerWeek: 3, startDay: '2026-02-22' },
      logs: logs(
        ['2026-03-08', 1],
        ['2026-03-09', 1],
        ['2026-03-10', 1],
        ['2026-03-01', 1],
        ['2026-03-02', 1],
        ['2026-03-03', 1],
        ['2026-02-22', 1],
      ),
      today: '2026-03-11',
      weekStartsOn: 0,
      unit: 'week',
      current: 2,
      best: 2,
    },
    {
      name: 'weekly: semana corrente incompleta não quebra',
      overrides: { frequency: 'weekly', timesPerWeek: 3, startDay: '2026-02-22' },
      logs: logs(
        ['2026-03-08', 1],
        ['2026-03-09', 1],
        ['2026-03-01', 1],
        ['2026-03-02', 1],
        ['2026-03-03', 1],
        ['2026-02-22', 1],
        ['2026-02-23', 1],
        ['2026-02-24', 1],
      ),
      today: '2026-03-11',
      weekStartsOn: 0,
      unit: 'week',
      current: 2,
      best: 2,
    },
    {
      name: 'weekly: recorde no meio com a semana corrente vazia',
      overrides: { frequency: 'weekly', timesPerWeek: 3, startDay: '2026-02-01' },
      logs: logs(
        ['2026-02-01', 1],
        ['2026-02-02', 1],
        ['2026-02-03', 1],
        ['2026-02-08', 1],
        ['2026-02-09', 1],
        ['2026-02-10', 1],
      ),
      today: '2026-03-15',
      weekStartsOn: 0,
      unit: 'week',
      current: 0,
      best: 2,
    },
    {
      name: 'weekStartsOn domingo separa sábado e domingo em semanas diferentes',
      overrides: { frequency: 'weekly', timesPerWeek: 2, startDay: '2026-03-01' },
      logs: logs(['2026-03-07', 1], ['2026-03-08', 1]),
      today: '2026-03-08',
      weekStartsOn: 0,
      unit: 'week',
      current: 0,
      best: 0,
    },
    {
      name: 'weekStartsOn segunda junta sábado e domingo na mesma semana',
      overrides: { frequency: 'weekly', timesPerWeek: 2, startDay: '2026-03-01' },
      logs: logs(['2026-03-07', 1], ['2026-03-08', 1]),
      today: '2026-03-08',
      weekStartsOn: 1,
      unit: 'week',
      current: 1,
      best: 1,
    },
    {
      name: 'arquivado congela a sequência no último dia agendado',
      overrides: { startDay: '2026-03-01', archivedAt: Date.UTC(2026, 2, 8, 12) },
      logs: logs(['2026-03-07', 1], ['2026-03-08', 1]),
      today: '2026-03-12',
      weekStartsOn: 0,
      unit: 'day',
      current: 2,
      best: 2,
    },
    {
      name: 'arquivamento às 01:30 UTC em São Paulo congela no dia anterior local',
      overrides: { startDay: '2026-03-01', archivedAt: Date.UTC(2026, 2, 9, 1, 30) },
      logs: logs(['2026-03-06', 1], ['2026-03-07', 1], ['2026-03-08', 1]),
      today: '2026-03-12',
      weekStartsOn: 0,
      timeZone: 'America/Sao_Paulo',
      unit: 'day',
      current: 3,
      best: 3,
    },
    {
      name: 'hábito que ainda não começou não tem sequência',
      overrides: { startDay: '2026-03-01' },
      logs: logs(),
      today: '2026-02-28',
      weekStartsOn: 0,
      unit: 'day',
      current: 0,
      best: 0,
    },
  ];

  it.each(cases)(
    '$name',
    ({ overrides, logs: entries, today, weekStartsOn, timeZone, unit, current, best }) => {
      expect(
        streaks(makeHabit(overrides), entries, today, weekStartsOn, timeZone ?? 'UTC'),
      ).toEqual({
        unit,
        current,
        best,
      });
    },
  );
});

describe('estatísticas: taxa de cumprimento', () => {
  interface RateCase {
    readonly name: string;
    readonly overrides: HabitOverrides;
    readonly logs: readonly HabitLogLike[];
    readonly from: string;
    readonly to: string;
    readonly today: string;
    readonly weekStartsOn?: number;
    readonly timeZone?: string;
    readonly value: number;
    readonly scheduled: number;
    readonly done: number;
    readonly rate: number;
  }

  const cases: readonly RateCase[] = [
    {
      name: 'período antes do início não tem dias agendados',
      overrides: { startDay: '2026-03-01' },
      logs: logs(),
      from: '2026-02-01',
      to: '2026-02-10',
      today: '2026-03-10',
      value: 0,
      scheduled: 0,
      done: 0,
      rate: 0,
    },
    {
      name: 'dias futuros ficam fora dos dois lados',
      overrides: { kind: 'quantity', target: 10, startDay: '2026-03-01' },
      logs: logs(['2026-03-08', 10], ['2026-03-09', 5], ['2026-03-11', 10]),
      from: '2026-03-08',
      to: '2026-03-15',
      today: '2026-03-10',
      value: 15,
      scheduled: 3,
      done: 1,
      rate: 1 / 3,
    },
    {
      name: 'daily: dias agendados cumpridos dividem os agendados',
      overrides: { startDay: '2026-03-01' },
      logs: logs(
        ['2026-03-01', 1],
        ['2026-03-02', 1],
        ['2026-03-03', 1],
        ['2026-03-04', 1],
        ['2026-03-05', 1],
      ),
      from: '2026-03-01',
      to: '2026-03-05',
      today: '2026-03-10',
      value: 5,
      scheduled: 5,
      done: 5,
      rate: 1,
    },
    {
      name: 'weekdays ignora registro em dia fora da agenda',
      overrides: { frequency: 'weekdays', daysOfWeek: [1, 3, 5], startDay: '2026-03-01' },
      logs: logs(['2026-03-02', 1], ['2026-03-03', 1], ['2026-03-04', 1]),
      from: '2026-03-02',
      to: '2026-03-08',
      today: '2026-03-10',
      value: 3,
      scheduled: 3,
      done: 2,
      rate: 2 / 3,
    },
    {
      name: 'weekly: min(cumpridos, meta) dividido pela meta das semanas',
      overrides: { frequency: 'weekly', timesPerWeek: 3, startDay: '2026-03-01' },
      logs: logs(
        ['2026-03-01', 1],
        ['2026-03-02', 1],
        ['2026-03-08', 1],
        ['2026-03-09', 1],
        ['2026-03-10', 1],
        ['2026-03-11', 1],
        ['2026-03-12', 1],
      ),
      from: '2026-03-01',
      to: '2026-03-14',
      today: '2026-04-15',
      value: 7,
      scheduled: 6,
      done: 5,
      rate: 5 / 6,
    },
    {
      name: 'weekly: semana parcial proporcional',
      overrides: { frequency: 'weekly', timesPerWeek: 5, startDay: '2026-03-01' },
      logs: logs(['2026-03-01', 1], ['2026-03-02', 1]),
      from: '2026-03-01',
      to: '2026-03-04',
      today: '2026-03-10',
      value: 2,
      scheduled: 3,
      done: 2,
      rate: 0.7,
    },
    {
      name: 'weekly: semana parcial toda cumprida fecha em 100%',
      overrides: { frequency: 'weekly', timesPerWeek: 7, startDay: '2026-03-01' },
      logs: logs(['2026-03-01', 1], ['2026-03-02', 1], ['2026-03-03', 1]),
      from: '2026-03-01',
      to: '2026-03-03',
      today: '2026-03-10',
      value: 3,
      scheduled: 3,
      done: 3,
      rate: 1,
    },
    {
      name: 'arquivamento recorta o fim do período',
      overrides: { startDay: '2026-03-01', archivedAt: Date.UTC(2026, 2, 8, 12) },
      logs: logs(['2026-03-05', 1], ['2026-03-06', 1], ['2026-03-07', 1], ['2026-03-08', 1]),
      from: '2026-03-05',
      to: '2026-03-12',
      today: '2026-03-12',
      value: 4,
      scheduled: 4,
      done: 4,
      rate: 1,
    },
    {
      name: 'arquivamento às 01:30 UTC em São Paulo recorta no dia anterior local',
      overrides: { startDay: '2026-03-01', archivedAt: Date.UTC(2026, 2, 9, 1, 30) },
      logs: logs(['2026-03-05', 1], ['2026-03-06', 1], ['2026-03-07', 1], ['2026-03-08', 1]),
      from: '2026-03-05',
      to: '2026-03-12',
      today: '2026-03-12',
      timeZone: 'America/Sao_Paulo',
      value: 4,
      scheduled: 4,
      done: 4,
      rate: 1,
    },
    {
      name: 'período inteiro depois do arquivamento zera',
      overrides: { startDay: '2026-03-01', archivedAt: Date.UTC(2026, 2, 8, 12) },
      logs: logs(),
      from: '2026-03-10',
      to: '2026-03-12',
      today: '2026-03-12',
      value: 0,
      scheduled: 0,
      done: 0,
      rate: 0,
    },
    {
      name: 'período inteiro no futuro zera',
      overrides: { startDay: '2026-03-01' },
      logs: logs(),
      from: '2026-03-08',
      to: '2026-03-10',
      today: '2026-03-05',
      value: 0,
      scheduled: 0,
      done: 0,
      rate: 0,
    },
  ];

  it.each(cases)(
    '$name',
    ({
      overrides,
      logs: entries,
      from,
      to,
      today,
      weekStartsOn,
      timeZone,
      value,
      scheduled,
      done,
      rate,
    }) => {
      const result = completionRate(
        makeHabit(overrides),
        entries,
        from,
        to,
        today,
        weekStartsOn ?? 0,
        timeZone ?? 'UTC',
      );
      expect(result.from).toBe(from);
      expect(result.to).toBe(to);
      expect(result.value).toBe(value);
      expect(result.scheduled).toBe(scheduled);
      expect(result.done).toBe(done);
      expect(result.rate).toBeCloseTo(rate, 10);
    },
  );
});

describe('estatísticas: calendário de calor', () => {
  it('divide a fração da meta em três faixas', () => {
    const habit = makeHabit({ kind: 'quantity', target: 100, startDay: '2026-03-01' });
    const entries = logs(
      ['2026-03-02', 1],
      ['2026-03-03', 33],
      ['2026-03-04', 34],
      ['2026-03-05', 67],
      ['2026-03-06', 100],
      ['2026-03-07', 150],
    );
    expect(heatmap(habit, entries, '2026-03-01', '2026-03-07').map((day) => day.level)).toEqual([
      0, 1, 1, 2, 3, 4, 4,
    ]);
  });

  it('caixa só tem 0 ou 4', () => {
    const habit = makeHabit({ startDay: '2026-03-01' });
    const entries = logs(['2026-03-01', 1], ['2026-03-03', 1], ['2026-03-05', 0]);
    expect(heatmap(habit, entries, '2026-03-01', '2026-03-07').map((day) => day.level)).toEqual([
      4, 0, 4, 0, 0, 0, 0,
    ]);
  });

  it('devolve um registro por dia, com valor e dia, na ordem da janela', () => {
    const habit = makeHabit({ kind: 'quantity', target: 3, startDay: '2026-03-01' });
    const days = heatmap(habit, logs(['2026-03-02', 3.5]), '2026-03-01', '2026-03-03');
    expect(days).toEqual([
      { day: '2026-03-01', value: 0, level: 0 },
      { day: '2026-03-02', value: 3.5, level: 4 },
      { day: '2026-03-03', value: 0, level: 0 },
    ]);
  });
});

describe('estatísticas: série', () => {
  const entries = logs(['2026-01-31', 10], ['2026-02-01', 5], ['2026-02-28', 7], ['2026-03-15', 2]);

  it('soma por mês, com todos os meses do intervalo', () => {
    expect(series(entries, '2026-01-01', '2026-03-31', 'month')).toEqual([
      { key: '2026-01', from: '2026-01-01', to: '2026-01-31', value: 10 },
      { key: '2026-02', from: '2026-02-01', to: '2026-02-28', value: 12 },
      { key: '2026-03', from: '2026-03-01', to: '2026-03-31', value: 2 },
    ]);
  });

  it('recorta o primeiro e o último mês da janela', () => {
    expect(series(entries, '2026-01-31', '2026-02-01', 'month')).toEqual([
      { key: '2026-01', from: '2026-01-31', to: '2026-01-31', value: 10 },
      { key: '2026-02', from: '2026-02-01', to: '2026-02-01', value: 5 },
    ]);
  });

  it('por dia, inclui dias sem registro', () => {
    expect(series(entries, '2026-03-01', '2026-03-03', 'day')).toEqual([
      { key: '2026-03-01', from: '2026-03-01', to: '2026-03-01', value: 0 },
      { key: '2026-03-02', from: '2026-03-02', to: '2026-03-02', value: 0 },
      { key: '2026-03-03', from: '2026-03-03', to: '2026-03-03', value: 0 },
    ]);
  });

  it('por semana na segunda, com chave estável e semanas vazias', () => {
    const weekly = logs(['2026-03-03', 2], ['2026-03-08', 3]);
    expect(series(weekly, '2026-03-02', '2026-03-15', 'week', 1)).toEqual([
      { key: '2026-W10', from: '2026-03-02', to: '2026-03-08', value: 5 },
      { key: '2026-W11', from: '2026-03-09', to: '2026-03-15', value: 0 },
    ]);
  });
});

describe('estatísticas: comparação entre períodos', () => {
  it('devolve os dois períodos e as diferenças', () => {
    expect(
      compare(
        { from: '2026-03-08', to: '2026-03-14', value: 10, scheduled: 7, done: 4, rate: 4 / 7 },
        { from: '2026-03-01', to: '2026-03-07', value: 4, scheduled: 7, done: 2, rate: 2 / 7 },
      ),
    ).toEqual({
      current: {
        from: '2026-03-08',
        to: '2026-03-14',
        value: 10,
        scheduled: 7,
        done: 4,
        rate: 4 / 7,
      },
      previous: {
        from: '2026-03-01',
        to: '2026-03-07',
        value: 4,
        scheduled: 7,
        done: 2,
        rate: 2 / 7,
      },
      rateDelta: 2 / 7,
      valueDelta: 6,
    });
  });
});

describe('estatísticas: mapa por dia reutilizado (REV-4-08)', () => {
  it('as funções aceitam o mapa montado uma vez e dão o mesmo resultado', () => {
    const habit = makeHabit({ kind: 'quantity', target: 3, startDay: '2026-03-01' });
    const entries = logs(
      ['2026-03-01', 3],
      ['2026-03-02', 1],
      ['2026-03-03', 2.5],
      ['2026-03-05', 4],
    );
    const map = dayValues(entries);

    expect(heatmap(habit, map, '2026-03-01', '2026-03-05')).toEqual(
      heatmap(habit, entries, '2026-03-01', '2026-03-05'),
    );
    expect(completionRate(habit, map, '2026-03-01', '2026-03-05', '2026-03-05', 0, 'UTC')).toEqual(
      completionRate(habit, entries, '2026-03-01', '2026-03-05', '2026-03-05', 0, 'UTC'),
    );
    expect(series(map, '2026-03-01', '2026-03-05', 'day')).toEqual(
      series(entries, '2026-03-01', '2026-03-05', 'day'),
    );
    expect(streaks(habit, map, '2026-03-05', 0, 'UTC')).toEqual(
      streaks(habit, entries, '2026-03-05', 0, 'UTC'),
    );
  });

  /**
   * Prova o custo O(dias + registros) de REV-4-08: com o mapa pronto, cada balde só percorre
   * os próprios dias. Antes, `completionRate` remontava o mapa a cada balde (1 096 baldes ×
   * 1 096 registros na janela de três anos).
   */
  it('cada balde lê só os próprios dias, não a lista inteira', () => {
    const habit = makeHabit({ kind: 'check', startDay: '2026-01-01' });
    const counting = new CountingValues();
    for (let offset = 0; offset < 400; offset += 1) {
      counting.set(addDays('2026-01-01', offset), 1);
    }
    counting.reset();

    // Quatro baldes semanais cobrindo 28 dias: no máximo uma leitura por dia do balde.
    const buckets = series(counting, '2026-01-04', '2026-01-31', 'week', 0);
    expect(buckets).toHaveLength(4);
    expect(counting.reads).toBeLessThanOrEqual(28);
    // A taxa de um balde também só percorre os dias dele (duas leituras por dia: soma e
    // "cumprido"), nunca os 400 registros do mapa inteiro.
    counting.reset();
    completionRate(habit, counting, '2026-01-01', '2026-01-07', '2026-01-28', 0, 'UTC');
    expect(counting.reads).toBeLessThanOrEqual(14);
  });
});

describe('estatísticas: teto da janela', () => {
  it('recusa janela acima de três anos no calor', () => {
    expect(() => heatmap(makeHabit(), logs(), '2020-01-01', '2024-01-01')).toThrow(ValidationError);
  });

  it('recusa janela acima de três anos na taxa', () => {
    expect(() =>
      completionRate(makeHabit(), logs(), '2020-01-01', '2024-01-01', '2026-01-01', 0, 'UTC'),
    ).toThrow(ValidationError);
  });

  it('recusa janela acima de três anos na série', () => {
    expect(() => series(logs(), '2020-01-01', '2024-01-01', 'month')).toThrow(ValidationError);
  });

  it('recusa janela invertida', () => {
    expect(() => heatmap(makeHabit(), logs(), '2026-03-10', '2026-03-09')).toThrow(ValidationError);
  });
});
