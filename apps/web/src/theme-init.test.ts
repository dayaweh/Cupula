import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DENSITY_STORAGE_KEY, THEME_STORAGE_KEY } from '@cupula/ui';
import { describe, expect, it } from 'vitest';

const THEME_INIT = path.resolve(import.meta.dirname, '../public/theme-init.js');

function storedKeys(source: string): string[] {
  return [...source.matchAll(/localStorage\.getItem\('([^']*)'\)/g)].map((match) => match[1] ?? '');
}

describe('theme-init.js', () => {
  it('lê as mesmas chaves de THEME_STORAGE_KEY e DENSITY_STORAGE_KEY', () => {
    expect(storedKeys(readFileSync(THEME_INIT, 'utf8'))).toEqual([
      THEME_STORAGE_KEY,
      DENSITY_STORAGE_KEY,
    ]);
  });
});
