import { describe, expect, it } from 'vitest';
import { veilAlpha } from './contrast.ts';

function contrastWith(alpha: number, meanLuminance: number, textLuminance: number): number {
  const wash = textLuminance > 0.5 ? 0 : 1;
  const effective = meanLuminance * (1 - alpha) + wash * alpha;
  const lighter = Math.max(effective, textLuminance);
  const darker = Math.min(effective, textLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('véu: veilAlpha', () => {
  it('nunca desce de 0,35', () => {
    expect(veilAlpha(0.1, 0)).toBe(0.35);
    expect(veilAlpha(0, 1)).toBe(0.35);
  });

  it('sobe até o necessário para 4,5:1', () => {
    expect(veilAlpha(0.4, 0.9)).toBe(0.6);
    expect(contrastWith(0.6, 0.4, 0.9)).toBeGreaterThanOrEqual(4.5);
  });

  it('quanto mais clara a foto com texto claro, mais véu', () => {
    expect(veilAlpha(0.3, 0.9)).toBe(0.47);
    expect(veilAlpha(0.3, 0.9)).toBeLessThan(veilAlpha(0.5, 0.9));
  });

  it('para no teto de 0,7', () => {
    expect(veilAlpha(0.6, 0.8)).toBe(0.7);
    expect(veilAlpha(0.95, 0.9)).toBe(0.7);
  });

  it('fica sempre entre 0,35 e 0,7', () => {
    for (const mean of [0, 0.05, 0.2, 0.35, 0.5, 0.7, 0.9, 1]) {
      for (const text of [0, 0.1, 0.4, 0.6, 0.9, 1]) {
        const alpha = veilAlpha(mean, text);
        expect(alpha).toBeGreaterThanOrEqual(0.35);
        expect(alpha).toBeLessThanOrEqual(0.7);
      }
    }
  });

  it('com texto escuro o véu claro já resolve', () => {
    expect(veilAlpha(0.5, 0.05)).toBe(0.35);
    expect(contrastWith(0.35, 0.5, 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});
