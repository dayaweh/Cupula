import { CALENDAR_PALETTES } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import {
  GOOGLE_CALENDAR_COLORS,
  PALETTE_SAMPLE_COLORS,
  paletteFromGoogleColor,
} from './palette.ts';

/**
 * Cor do calendário do Google → paleta da fase 2 (contrato da fase 3, 2.9).
 */

describe('paletteFromGoogleColor (2.9)', () => {
  it('mapeia as 24 cores do Google para uma das oito paletas', () => {
    expect(GOOGLE_CALENDAR_COLORS).toHaveLength(24);
    for (const color of GOOGLE_CALENDAR_COLORS) {
      const palette = paletteFromGoogleColor(color);
      expect(CALENDAR_PALETTES).toContain(palette);
    }
  });

  it('ida e volta: a cor representativa de cada paleta devolve a própria paleta', () => {
    for (const palette of CALENDAR_PALETTES) {
      expect(paletteFromGoogleColor(PALETTE_SAMPLE_COLORS[palette])).toBe(palette);
    }
  });

  it('acerta as cores conhecidas do Google', () => {
    expect(paletteFromGoogleColor('#039be5')).toBe('blue');
    expect(paletteFromGoogleColor('#d50000')).toBe('red');
    expect(paletteFromGoogleColor('#0b8043')).toBe('green');
    expect(paletteFromGoogleColor('#f6bf26')).toBe('amber');
    expect(paletteFromGoogleColor('#8e24aa')).toBe('violet');
    expect(paletteFromGoogleColor('#e67c73')).toBe('red');
    expect(paletteFromGoogleColor('#f4511e')).toBe('orange');
  });

  it('não distingue caixa nem exige o #', () => {
    expect(paletteFromGoogleColor('#039BE5')).toBe('blue');
    expect(paletteFromGoogleColor('039be5')).toBe('blue');
  });

  it('cinza e valor inválido caem em blue, sem lançar', () => {
    expect(paletteFromGoogleColor('#616161')).toBe('blue');
    expect(paletteFromGoogleColor('#cabdbf')).not.toBeUndefined();
    expect(paletteFromGoogleColor('')).toBe('blue');
    expect(paletteFromGoogleColor('vermelho')).toBe('blue');
    expect(paletteFromGoogleColor('#12345')).toBe('blue');
    expect(paletteFromGoogleColor('#gggggg')).toBe('blue');
  });

  it('é determinística para as 24 cores', () => {
    for (const color of GOOGLE_CALENDAR_COLORS) {
      expect(paletteFromGoogleColor(color)).toBe(paletteFromGoogleColor(color.toUpperCase()));
    }
  });
});
