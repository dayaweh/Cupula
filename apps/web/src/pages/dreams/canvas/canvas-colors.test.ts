import { describe, expect, it } from 'vitest';
import { meanLuminanceOf, readCanvasPalette, veilAlpha } from './canvas-colors.ts';

const TOKENS: Record<string, string> = {
  '--paper': 'token-paper',
  '--surface': 'token-surface',
  '--surface-2': 'token-surface-2',
  '--line': 'token-line',
  '--ink': 'token-ink',
  '--ink-2': 'token-ink-2',
  '--ink-3': 'token-ink-3',
  '--area-dreams-soft': 'token-area-soft',
  '--area-dreams-mid': 'token-area-mid',
  '--area-dreams-deep': 'token-area-deep',
  '--area-dreams-wash': 'token-area-wash',
  '--font-display': "'Fraunces', Georgia, serif",
  '--font-sans': "'Figtree', system-ui, sans-serif",
};

function fakeStyle(values: Record<string, string>) {
  return {
    getPropertyValue: (name: string) => values[name] ?? '',
  };
}

describe('cores do quadro lidas das variáveis CSS', () => {
  it('lê os tokens da área e da tinta', () => {
    const palette = readCanvasPalette(fakeStyle(TOKENS));
    expect(palette.paper).toBe('token-paper');
    expect(palette.ink).toBe('token-ink');
    expect(palette.areaSoft).toBe('token-area-soft');
    expect(palette.areaMid).toBe('token-area-mid');
    expect(palette.wash).toBe('token-area-wash');
  });

  it('usa as fontes do app quando o token falta', () => {
    const palette = readCanvasPalette(fakeStyle({}));
    expect(palette.fontDisplay).toContain('Fraunces');
    expect(palette.fontSans).toContain('Figtree');
    expect(palette.ink).toBe('');
  });
});

describe('véu de contraste do fundo com imagem', () => {
  it('calcula a luminância média dos pixels', () => {
    expect(meanLuminanceOf(new Uint8ClampedArray([0, 0, 0, 255]))).toBe(0);
    expect(meanLuminanceOf(new Uint8ClampedArray([255, 255, 255, 255]))).toBe(1);
    expect(meanLuminanceOf(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]))).toBeCloseTo(
      (0.2126 + 0.7152) / 2,
      4,
    );
  });

  it('usa o véu compartilhado e fica sempre entre 0,35 e 0,7', () => {
    for (const mean of [0, 0.25, 0.5, 0.75, 1]) {
      for (const text of [0, 0.5, 1]) {
        const alpha = veilAlpha(mean, text);
        expect(alpha).toBeGreaterThanOrEqual(0.35);
        expect(alpha).toBeLessThanOrEqual(0.7);
      }
    }
    expect(veilAlpha(0.4, 0.9)).toBeGreaterThan(veilAlpha(0.3, 0.9));
  });
});
