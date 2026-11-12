import { describe, expect, it } from 'vitest';
import { isId, newId } from './id.ts';

describe('newId', () => {
  it('gera UUIDv7 em minúsculas', () => {
    const id = newId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(isId(id)).toBe(true);
  });

  it('carrega o instante atual nos 48 primeiros bits', () => {
    const before = Date.now();
    const id = newId();
    const after = Date.now();
    const ms = Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16);
    expect(ms).toBeGreaterThanOrEqual(before);
    // O relógio lógico pode adiantar alguns milissegundos quando o contador esgota.
    expect(ms).toBeLessThanOrEqual(after + 50);
  });

  it('não colide e sai em ordem crescente em 10 mil gerações', () => {
    const ids = Array.from({ length: 10_000 }, () => newId());
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
  });
});

describe('isId', () => {
  it('recusa o que não é UUIDv7 em minúsculas', () => {
    expect(isId(newId().toUpperCase())).toBe(false);
    expect(isId('00000000-0000-4000-8000-000000000000')).toBe(false);
    expect(isId('../etc/passwd')).toBe(false);
    expect(isId('')).toBe(false);
    expect(isId(42)).toBe(false);
    expect(isId(null)).toBe(false);
  });
});
