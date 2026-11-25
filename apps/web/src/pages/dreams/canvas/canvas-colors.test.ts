import { describe, expect, it } from 'vitest';
import { meanLuminanceOf, readCanvasPalette, veilAlpha } from './canvas-colors.ts';

const TOKENS: Record<string, string> = {
  '--paper': 'oklch(96.6% 0.013 85)',
  '--surface': 'oklch(99.2% 0.006 88)',
  '--surface-2': 'oklch(96.2% 0.012 85)',
  '--line': 'oklch(90.5% 0.015 82)',
  '--ink': 'oklch(26% 0.016 60)',
  '--ink-2': 'oklch(42% 0.016 65)',
  '--ink-3': 'oklch(49% 0.016 70)',
  '--area-dreams-soft': 'oklch(93.5% 0.028 300)',
  '--area-dreams-mid': 'oklch(66% 0.065 300)',
  '--area-dreams-deep': 'oklch(42% 0.075 300)',
  '--area-dreams-wash': 'oklch(93.5% 0.032 300)',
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
    expect(palette.paper).toBe('oklch(96.6% 0.013 85)');
    expect(palette.ink).toBe('oklch(26% 0.016 60)');
    expect(palette.areaSoft).toBe('oklch(93.5% 0.028 300)');
    expect(palette.areaMid).toBe('oklch(66% 0.065 300)');
    expect(palette.wash).toBe('oklch(93.5% 0.032 300)');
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
