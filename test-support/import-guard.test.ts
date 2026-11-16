import * as dns from 'node:dns';
import { readdirSync, readFileSync } from 'node:fs';
import * as net from 'node:net';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { startGoogleFakeServer } from './google-fake-server.ts';
import {
  assertAllowedHost,
  isAllowedHost,
  isNetworkGuardInstalled,
} from './network-guard.setup.ts';

/**
 * Guarda de arquitetura e de rede dos testes (fase 3, 6.9).
 *
 * Duas defesas independentes:
 *
 * 1. Varredura estática: nenhum arquivo de produção (`apps/<app>/src`, `packages/<pkg>/src`, fora
 *    de teste) importa `test-support`; e nenhum arquivo chama a rede com host literal do Google
 *    (o host só pode existir em `GOOGLE_ENDPOINTS`, e a chamada passa pelo cliente injetável).
 * 2. Guarda de rede em tempo de execução: `test-support/network-guard.setup.ts` está registrado em
 *    `setupFiles` e barra qualquer host que não seja loopback, de qualquer teste. Aqui provamos
 *    que ela está ativa e que o loopback continua livre (o servidor falso responde).
 *
 * O teste NUNCA chega a abrir socket para fora: a guarda lança antes de qualquer DNS/conexão.
 */

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SCAN_ROOTS = ['apps', 'packages', 'scripts', 'test-support', 'e2e'] as const;
const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  'coverage',
  'data',
  'playwright-report',
  'test-results',
  '.git',
]);
const SOURCE_FILE = /\.(?:ts|tsx|mts|cts)$/u;
const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx)$/u;
const TEST_SUPPORT_IMPORT = /from\s*['"][^'"]*test-support|import\s*\(\s*['"][^'"]*test-support/u;
const GOOGLE_HOST = String.raw`(?:accounts\.google\.com|oauth2\.googleapis\.com|www\.googleapis\.com)`;
const DIRECT_GOOGLE_CALL = new RegExp(
  String.raw`(?:fetch|request|get|connect|lookup|resolve4?|lookupService)\s*\(\s*(?:new\s+URL\(\s*)?[\x60'"](?:https?:\/\/)?${GOOGLE_HOST}`,
  'u',
);
const GOOGLE_HOST_OPTION = new RegExp(
  String.raw`\bhost(?:name)?\s*:\s*['"]${GOOGLE_HOST}['"]`,
  'u',
);
const THIS_FILE = path.join(import.meta.dirname, 'import-guard.test.ts');

interface Violation {
  rule: string;
  file: string;
  line: number | null;
}

function listSourceFiles(directory: string, output: string[]): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (SKIPPED_DIRS.has(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      listSourceFiles(full, output);
      continue;
    }
    if (SOURCE_FILE.test(entry.name)) output.push(full);
  }
}

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function collectViolations(): Violation[] {
  const files: string[] = [];
  for (const root of SCAN_ROOTS) {
    listSourceFiles(path.join(REPO_ROOT, root), files);
  }
  const violations: Violation[] = [];
  for (const file of files) {
    if (file === THIS_FILE) continue;
    const relative = path.relative(REPO_ROOT, file).replaceAll('\\', '/');
    const text = readFileSync(file, 'utf8');
    const isProductionSource =
      /^(?:apps|packages)\/[^/]+\/src\//u.test(relative) && !TEST_FILE.test(relative);
    if (isProductionSource && TEST_SUPPORT_IMPORT.test(text)) {
      violations.push({ rule: 'import de test-support em produção', file: relative, line: null });
    }
    const directCall = DIRECT_GOOGLE_CALL.exec(text);
    if (directCall !== null) {
      violations.push({
        rule: 'chamada de rede direta a host do Google',
        file: relative,
        line: lineAt(text, directCall.index),
      });
    }
    const hostOption = GOOGLE_HOST_OPTION.exec(text);
    if (hostOption !== null) {
      violations.push({
        rule: 'host do Google em opção de conexão',
        file: relative,
        line: lineAt(text, hostOption.index),
      });
    }
  }
  return violations;
}

function describeViolation(violation: Violation): string {
  const location =
    violation.line === null ? violation.file : `${violation.file}:${String(violation.line)}`;
  return `${violation.rule} — ${location}`;
}

describe('import-guard: produção não importa test-support', () => {
  it('nenhum arquivo de src (fora de teste) importa test-support', () => {
    const violations = collectViolations().filter((violation) =>
      violation.rule.startsWith('import de test-support'),
    );
    expect(violations.map(describeViolation)).toEqual([]);
  });
});

describe('import-guard: nenhum código chama o Google de verdade', () => {
  it('não há chamada de rede com host literal do Google em lugar nenhum', () => {
    const violations = collectViolations().filter((violation) =>
      violation.rule.includes('host do Google'),
    );
    expect(violations.map(describeViolation)).toEqual([]);
  });
});

describe('import-guard: a guarda de rede está ativa em todos os testes', () => {
  it('o setupFiles do Vitest instalou a guarda', () => {
    expect(isNetworkGuardInstalled()).toBe(true);
  });

  it('só aceita loopback e explica qual host foi recusado', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]', 'LOCALHOST']) {
      expect(isAllowedHost(host)).toBe(true);
    }
    for (const host of [
      'accounts.google.com',
      'oauth2.googleapis.com',
      'www.googleapis.com',
      'example.com',
      '10.0.0.1',
      '127.0.0.1.evil.com',
    ]) {
      expect(isAllowedHost(host)).toBe(false);
    }
    expect(() => {
      assertAllowedHost('127.0.0.1');
    }).not.toThrow();
    expect(() => {
      assertAllowedHost('accounts.google.com', 'teste do guard');
    }).toThrow(/accounts\.google\.com/u);
    expect(() => {
      assertAllowedHost('example.com');
    }).toThrow(/não é loopback/u);
  });

  it('o fetch global barra host real antes de qualquer socket', () => {
    expect(() => fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList')).toThrow(
      /www\.googleapis\.com/u,
    );
    expect(() => fetch(new URL('https://accounts.google.com/o/oauth2/v2/auth'))).toThrow(
      /accounts\.google\.com/u,
    );
    expect(() => fetch('http://example.com/dados')).toThrow(/example\.com/u);
  });

  it('o dns.promises barra host real antes de resolver', () => {
    expect(() => {
      void dns.promises.lookup('accounts.google.com');
    }).toThrow(/accounts\.google\.com/u);
    expect(() => {
      void dns.promises.resolve4('www.googleapis.com');
    }).toThrow(/www\.googleapis\.com/u);
  });

  it('o socket TCP barra host real antes de conectar', () => {
    expect(() => {
      net.connect({ host: 'accounts.google.com', port: 443 });
    }).toThrow(/accounts\.google\.com/u);
    expect(() => {
      net.connect(443, 'www.googleapis.com');
    }).toThrow(/www\.googleapis\.com/u);
  });

  it('loopback continua livre: o servidor falso responde', async () => {
    const fake = await startGoogleFakeServer();
    try {
      const response = await fetch(fake.url);
      expect(response.status).toBe(404);
    } finally {
      await fake.close();
    }
  });
});
