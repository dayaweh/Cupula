import { describe, expect, it } from 'vitest';
import {
  CALENDAR_PALETTES,
  calendarCreateInputSchema,
  calendarListSchema,
  calendarOrderInputSchema,
  calendarPaletteSchema,
  calendarSchema,
  calendarUpdateInputSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

describe('calendários', () => {
  it('a paleta é a lista fechada de oito nomes do design system', () => {
    expect(CALENDAR_PALETTES).toHaveLength(8);
    for (const palette of CALENDAR_PALETTES) {
      expect(calendarPaletteSchema.safeParse(palette).success).toBe(true);
    }
    expect(calendarPaletteSchema.safeParse('#1f6feb').success).toBe(false);
    expect(calendarPaletteSchema.safeParse('Calendar').success).toBe(false);
  });

  it('criação exige nome e paleta e recusa campo extra', () => {
    const valid = { name: 'Pessoal', palette: 'blue' };
    expect(calendarCreateInputSchema.safeParse(valid).success).toBe(true);
    expect(calendarCreateInputSchema.safeParse({ ...valid, isDefault: true }).success).toBe(true);
    expect(calendarCreateInputSchema.safeParse({ ...valid, googleCalendarId: 'x' }).success).toBe(
      false,
    );
    expect(calendarCreateInputSchema.safeParse({ name: 'Pessoal' }).success).toBe(false);
    expect(calendarCreateInputSchema.safeParse({ name: '   ', palette: 'blue' }).success).toBe(
      false,
    );
    expect(
      calendarCreateInputSchema.safeParse({ name: 'a'.repeat(61), palette: 'blue' }).success,
    ).toBe(false);
    expect(calendarCreateInputSchema.safeParse({ name: 'a\u0000b', palette: 'blue' }).success).toBe(
      false,
    );
  });

  it('atualização com patch vazio é recusada', () => {
    expect(calendarUpdateInputSchema.safeParse({ isVisible: false }).success).toBe(true);
    expect(calendarUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(calendarUpdateInputSchema.safeParse({ name: 'Trabalho' }).success).toBe(true);
  });

  it('ordem precisa de ids únicos dentro do teto', () => {
    expect(calendarOrderInputSchema.safeParse({ ids: [ID, OTHER_ID] }).success).toBe(true);
    expect(calendarOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
    expect(calendarOrderInputSchema.safeParse({ ids: [] }).success).toBe(false);
    const tooMany = Array.from(
      { length: 21 },
      (_, index) => `01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e${String(index).padStart(2, '0')}`,
    );
    expect(calendarOrderInputSchema.safeParse({ ids: tooMany }).success).toBe(false);
  });

  it('a resposta do calendário valida o formato da API', () => {
    const calendar = {
      id: ID,
      name: 'Pessoal',
      palette: 'blue',
      position: 0,
      isVisible: true,
      isDefault: true,
      origin: 'local',
      googleCalendarId: null,
      createdAt: 1,
      updatedAt: 2,
    };
    expect(calendarSchema.safeParse(calendar).success).toBe(true);
    expect(calendarSchema.safeParse({ ...calendar, palette: 'black' }).success).toBe(false);
    expect(calendarSchema.safeParse({ ...calendar, origin: 'outro' }).success).toBe(false);
    expect(calendarListSchema.safeParse({ items: [calendar] }).success).toBe(true);
    expect(
      calendarListSchema.safeParse({ items: Array.from({ length: 21 }, () => calendar) }).success,
    ).toBe(false);
  });
});
