import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_NOW } from './clock.ts';
import { moduleNow } from './fixed-clock.fixture.ts';

const SAO_PAULO = 'America/Sao_Paulo';

function zoned(instant: number): Record<string, string> {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SAO_PAULO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

describe('relógio fixo do setup', () => {
  it('começa em 31/12/2026, 23:30 em São Paulo, na virada do mês e do ano', () => {
    expect(FIXED_NOW).toBe(Date.parse('2026-12-31T23:30:00-03:00'));
    const parts = zoned(Date.now());
    expect(parts['year']).toBe('2026');
    expect(parts['month']).toBe('12');
    expect(parts['day']).toBe('31');
    expect(parts['hour']).toBe('23');
    expect(parts['minute']).toBe('30');
  });

  it('o mesmo instante já é 01/01/2027 em UTC', () => {
    expect(new Date(FIXED_NOW).toISOString()).toBe('2027-01-01T02:30:00.000Z');
  });

  it('new Date() sem argumento lê o relógio fixo', () => {
    expect(new Date().getUTCFullYear()).toBe(2027);
    expect(new Date().getUTCMonth()).toBe(0);
  });

  it('módulos importados pelo teste já veem o relógio fixo', () => {
    expect(moduleNow).toBe(FIXED_NOW);
  });

  it('o relógio anda com o tempo real', async () => {
    const start = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(Date.now() - start).toBeGreaterThanOrEqual(20);
  });

  it('setTimeout e debounce continuam disparando', async () => {
    let fired = false;
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        fired = true;
        resolve();
      }, 5);
    });
    expect(fired).toBe(true);
  });

  it('um teste pode fixar a própria hora com vi.setSystemTime', () => {
    vi.setSystemTime(Date.UTC(2026, 0, 2, 12, 0));
    expect(new Date().toISOString()).toBe('2026-01-02T12:00:00.000Z');
  });
});

const hookReads: number[] = [];

describe('relógio fixo entre blocos de testes', () => {
  describe('bloco anterior', () => {
    afterAll(() => {
      hookReads.push(Date.now());
    });

    it('roda com o relógio fixo', () => {
      expect(Date.now()).toBeGreaterThanOrEqual(FIXED_NOW);
    });
  });

  describe('bloco seguinte', () => {
    beforeAll(() => {
      hookReads.push(Date.now());
    });

    it('os ganchos entre testes leem o instante fixo', () => {
      expect(hookReads).toEqual([FIXED_NOW, FIXED_NOW]);
    });
  });
});
