import { describe, expect, it } from 'vitest';
import {
  lifeWheelListSchema,
  lifeWheelMonthSchema,
  lifeWheelRangeQuerySchema,
  lifeWheelSaveInputSchema,
  lifeWheelScoreInputSchema,
  lifeWheelScoreSchema,
  monthSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

const score = { lifeAreaId: ID, lifeAreaName: 'Saúde', score: 7, note: null };

describe('roda da vida — mês (2.7)', () => {
  it('aceita AAAA-MM com mês de 01 a 12', () => {
    expect(monthSchema.safeParse('2026-11').success).toBe(true);
    expect(monthSchema.safeParse('2026-01').success).toBe(true);
    expect(monthSchema.safeParse('2026-12').success).toBe(true);
    expect(monthSchema.safeParse('2026-13').success).toBe(false);
    expect(monthSchema.safeParse('2026-00').success).toBe(false);
    expect(monthSchema.safeParse('2026-1').success).toBe(false);
    expect(monthSchema.safeParse('26-11').success).toBe(false);
    expect(monthSchema.safeParse('2026-11-01').success).toBe(false);
  });
});

describe('roda da vida — entrada', () => {
  it('a nota vai de 0 a 10 em inteiro', () => {
    expect(lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 0 }).success).toBe(true);
    expect(lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 10 }).success).toBe(true);
    expect(lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 11 }).success).toBe(false);
    expect(lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: -1 }).success).toBe(false);
    expect(lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 7.5 }).success).toBe(false);
    expect(lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: '7' }).success).toBe(false);
    expect(lifeWheelScoreInputSchema.safeParse({ score: 7 }).success).toBe(false);
    expect(
      lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 7, lifeAreaName: 'Saúde' })
        .success,
    ).toBe(false);
  });

  it('a nota de texto tem teto e recusa controles', () => {
    expect(
      lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 7, note: 'a'.repeat(500) })
        .success,
    ).toBe(true);
    expect(
      lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 7, note: 'a'.repeat(501) })
        .success,
    ).toBe(false);
    expect(
      lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 7, note: 'a\u0000b' }).success,
    ).toBe(false);
    expect(
      lifeWheelScoreInputSchema.safeParse({ lifeAreaId: ID, score: 7, note: 'a\nb' }).success,
    ).toBe(true);
  });

  it('o mês recusa área repetida e aceita lista vazia', () => {
    expect(
      lifeWheelSaveInputSchema.safeParse({
        scores: [
          { lifeAreaId: ID, score: 7 },
          { lifeAreaId: OTHER_ID, score: 4, note: 'Mês corrido' },
        ],
      }).success,
    ).toBe(true);
    expect(lifeWheelSaveInputSchema.safeParse({ scores: [] }).success).toBe(true);
    expect(
      lifeWheelSaveInputSchema.safeParse({
        scores: [
          { lifeAreaId: ID, score: 7 },
          { lifeAreaId: ID, score: 4 },
        ],
      }).success,
    ).toBe(false);
    expect(
      lifeWheelSaveInputSchema.safeParse({
        scores: [{ lifeAreaId: ID, score: 7 }],
        month: '2026-11',
      }).success,
    ).toBe(false);
  });
});

describe('roda da vida — intervalo (6.3)', () => {
  it('vai do mês inicial ao final, no máximo 24 meses', () => {
    expect(lifeWheelRangeQuerySchema.safeParse({ from: '2026-01', to: '2027-12' }).success).toBe(
      true,
    );
    expect(lifeWheelRangeQuerySchema.safeParse({ from: '2026-11', to: '2026-11' }).success).toBe(
      true,
    );
    expect(lifeWheelRangeQuerySchema.safeParse({ from: '2026-01', to: '2028-01' }).success).toBe(
      false,
    );
    expect(lifeWheelRangeQuerySchema.safeParse({ from: '2026-11', to: '2026-01' }).success).toBe(
      false,
    );
    expect(lifeWheelRangeQuerySchema.safeParse({ from: '2026-13', to: '2026-12' }).success).toBe(
      false,
    );
    expect(lifeWheelRangeQuerySchema.safeParse({ from: '2026-01' }).success).toBe(false);
    expect(
      lifeWheelRangeQuerySchema.safeParse({ from: '2026-01', to: '2026-12', extra: 1 }).success,
    ).toBe(false);
    // Exatamente 24 meses, contando o mês inicial e o final.
    expect(lifeWheelRangeQuerySchema.safeParse({ from: '2026-01', to: '2027-12' }).success).toBe(
      true,
    );
  });
});

describe('roda da vida — respostas', () => {
  it('o mês traz as notas com o nome da área', () => {
    const month = { month: '2026-11', scores: [score] };
    expect(lifeWheelMonthSchema.safeParse(month).success).toBe(true);
    expect(lifeWheelScoreSchema.safeParse(score).success).toBe(true);
    expect(lifeWheelScoreSchema.safeParse({ ...score, score: 11 }).success).toBe(false);
    expect(lifeWheelScoreSchema.safeParse({ ...score, lifeAreaName: undefined }).success).toBe(
      false,
    );
    expect(lifeWheelMonthSchema.safeParse({ ...month, month: '2026-13' }).success).toBe(false);
    expect(lifeWheelListSchema.safeParse({ items: [month] }).success).toBe(true);
    expect(
      lifeWheelListSchema.safeParse({ items: Array.from({ length: 25 }, () => month) }).success,
    ).toBe(false);
  });
});
