import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { BASE_URL, PORT } from './support.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DATA_PREFIX = 'cupula-e2e-';

/**
 * Pasta temporária nova por execução. O nome vai por variável de ambiente para os testes
 * (para conferir backup e exportação no disco) e para o servidor.
 *
 * O Playwright avalia esta configuração mais de uma vez (processo principal e cada
 * trabalhador). O primeiro processo cria a pasta; os seguintes herdam a mesma variável de
 * ambiente, para que todo mundo — servidor e testes — olhe a mesma pasta.
 */
const inherited = process.env.CUPULA_E2E_DATA_DIR?.trim() ?? '';
const dataDir = inherited === '' ? mkdtempSync(path.join(os.tmpdir(), DATA_PREFIX)) : inherited;
process.env.CUPULA_E2E_DATA_DIR = dataDir;

/**
 * Restos de execuções interrompidas: o Playwright pode encerrar o servidor à força no
 * Windows, e aí a limpeza do encerramento não roda. Só pastas com mais de 2 horas saem,
 * para nunca apagar a execução de outro processo que esteja começando.
 */
function sweepOldDataDirs(): void {
  const cutoff = Date.now() - 2 * 60 * 60_000;
  for (const entry of readdirSync(os.tmpdir())) {
    if (!entry.startsWith(DATA_PREFIX)) continue;
    const candidate = path.join(os.tmpdir(), entry);
    if (candidate === dataDir) continue;
    try {
      if (statSync(candidate).mtimeMs > cutoff) continue;
      rmSync(candidate, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // Em uso ou sem permissão: fica para a próxima execução.
    }
  }
}

sweepOldDataDirs();

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  globalTeardown: './global-teardown.ts',
  // Um trabalhador só: as telas compartilham o mesmo cofre, e a ordem dos testes importa.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      maxDiffPixelRatio: 0.01,
    },
  },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    channel: 'chrome',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'desktop',
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    // O front é servido de `apps/web/dist`; o build garante que o teste vê o código atual.
    command: 'npm run build -w @cupula/web && node apps/server/src/main.ts',
    cwd: REPO_ROOT,
    url: `${BASE_URL}/api/v1/status`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: {
      CUPULA_PORT: String(PORT),
      CUPULA_DATA_DIR: dataDir,
    },
  },
});
