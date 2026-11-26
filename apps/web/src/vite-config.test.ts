import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = path.resolve(import.meta.dirname, '..');
const SECURITY_FILE = path.resolve(WEB_ROOT, '../server/src/security.ts');
const VITE_CONFIG_FILE = path.join(WEB_ROOT, 'vite.config.ts');

function directive(source: string, name: string): string {
  const match = new RegExp(`\\b${name} ([^;"]+)`).exec(source);
  if (match?.[1] === undefined) {
    throw new Error(`A CSP não declara ${name}.`);
  }
  return match[1];
}

function acceptsData(value: string): boolean {
  return value.split(/\s+/).includes('data:');
}

function assetsInlineLimit(source: string): number {
  const match = /\bassetsInlineLimit:\s*(\d+)/.exec(source);
  if (match?.[1] === undefined) {
    throw new Error('O vite.config.ts não declara assetsInlineLimit.');
  }
  return Number(match[1]);
}

describe('assetsInlineLimit preso à CSP', () => {
  it('fica em 0 enquanto img-src ou font-src não aceitarem data:', () => {
    const csp = readFileSync(SECURITY_FILE, 'utf8');
    const limit = assetsInlineLimit(readFileSync(VITE_CONFIG_FILE, 'utf8'));
    const inlineAllowed =
      acceptsData(directive(csp, 'img-src')) && acceptsData(directive(csp, 'font-src'));

    if (inlineAllowed) {
      expect(limit).toBeGreaterThan(0);
    } else {
      expect(limit).toBe(0);
    }
  });
});
