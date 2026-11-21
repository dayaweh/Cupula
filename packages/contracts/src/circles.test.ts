import { describe, expect, it } from 'vitest';
import {
  CIRCLE_PALETTES,
  circleCreateInputSchema,
  circleDeleteResultSchema,
  circleListSchema,
  circleOrderInputSchema,
  circleSchema,
  circleUpdateInputSchema,
  LIMITS,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

const circle = {
  id: ID,
  name: 'Família',
  palette: 'magenta',
  position: 0,
  personCount: 2,
  revision: 1,
};

describe('círculo — entrada (2.2 e 5.7)', () => {
  it('as paletas são as oito do app', () => {
    expect(CIRCLE_PALETTES).toEqual([
      'blue',
      'amber',
      'orange',
      'green',
      'violet',
      'red',
      'teal',
      'magenta',
    ]);
  });

  it('o nome vai de 1 a 40 e a paleta é da lista', () => {
    expect(circleCreateInputSchema.safeParse({ name: 'Vizinhança', palette: 'teal' }).success).toBe(
      true,
    );
    expect(
      circleCreateInputSchema.safeParse({ name: '  Vizinhança  ', palette: 'teal' }).success,
    ).toBe(true);
    expect(circleCreateInputSchema.safeParse({ name: '', palette: 'teal' }).success).toBe(false);
    expect(circleCreateInputSchema.safeParse({ name: '   ', palette: 'teal' }).success).toBe(false);
    expect(
      circleCreateInputSchema.safeParse({ name: 'a'.repeat(40), palette: 'teal' }).success,
    ).toBe(true);
    expect(
      circleCreateInputSchema.safeParse({ name: 'a'.repeat(41), palette: 'teal' }).success,
    ).toBe(false);
    expect(
      circleCreateInputSchema.safeParse({ name: 'Casa\nFamília', palette: 'teal' }).success,
    ).toBe(false);
    expect(
      circleCreateInputSchema.safeParse({ name: 'Vizinhança', palette: '#1f6feb' }).success,
    ).toBe(false);
    expect(
      circleCreateInputSchema.safeParse({ name: 'Vizinhança', palette: 'verde' }).success,
    ).toBe(false);
    expect(
      circleCreateInputSchema.safeParse({ name: 'Vizinhança', palette: 'teal', personCount: 1 })
        .success,
    ).toBe(false);
  });

  it('a edição renomeia e recolore com baseRevision, sem campo de mais', () => {
    expect(circleUpdateInputSchema.safeParse({ baseRevision: 1, name: 'Amigos' }).success).toBe(
      true,
    );
    expect(circleUpdateInputSchema.safeParse({ baseRevision: 1, palette: 'red' }).success).toBe(
      true,
    );
    expect(circleUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(circleUpdateInputSchema.safeParse({ name: 'Amigos' }).success).toBe(false);
    expect(circleUpdateInputSchema.safeParse({ baseRevision: 1, name: '' }).success).toBe(false);
    expect(circleUpdateInputSchema.safeParse({ baseRevision: 1, position: 3 }).success).toBe(false);
  });

  it('a ordem é uma lista única de ids, com teto de 30', () => {
    expect(circleOrderInputSchema.safeParse({ ids: [ID, OTHER_ID] }).success).toBe(true);
    expect(circleOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
    expect(circleOrderInputSchema.safeParse({ ids: [] }).success).toBe(false);
    expect(
      circleOrderInputSchema.safeParse({
        ids: Array.from(
          { length: LIMITS.circles + 1 },
          (_, index) => `01938f3e-7b2a-7c41-9d3e-5a1b2c3d4${String(index).padStart(3, '0')}`,
        ),
      }).success,
    ).toBe(false);
  });
});

describe('círculo — saída (5.6)', () => {
  it('a lista conta as pessoas e mantém a ordem', () => {
    expect(circleSchema.safeParse(circle).success).toBe(true);
    expect(circleSchema.safeParse({ ...circle, personCount: -1 }).success).toBe(false);
    expect(circleSchema.safeParse({ ...circle, palette: '#1f6feb' }).success).toBe(false);
    expect(circleListSchema.safeParse({ items: [circle] }).success).toBe(true);
    expect(
      circleListSchema.safeParse({
        items: Array.from({ length: LIMITS.circles + 1 }, () => circle),
      }).success,
    ).toBe(false);
  });

  it('apagar círculo responde quantas pessoas saíram', () => {
    expect(circleDeleteResultSchema.safeParse({ ok: true, personCount: 3 }).success).toBe(true);
    expect(circleDeleteResultSchema.safeParse({ ok: true, personCount: 0 }).success).toBe(true);
    expect(circleDeleteResultSchema.safeParse({ ok: true }).success).toBe(false);
    expect(circleDeleteResultSchema.safeParse({ ok: true, personCount: -1 }).success).toBe(false);
  });
});
