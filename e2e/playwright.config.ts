import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { BASE_URL, NOTES_VISUAL_BASE_URL, NOTES_VISUAL_PORT, PORT } from './support.ts';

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
 * Cofre próprio das baselines visuais de Anotações, dentro da pasta da execução. Separado do
 * cofre principal para que os dados montados pela captura não se misturem com os testes de
 * fluxo — e para que a limpeza da pasta da execução leve os dois juntos.
 */
const VISUAL_DATA_DIR_NAME = 'anotacoes-visuais';
const visualDataDir = path.join(dataDir, VISUAL_DATA_DIR_NAME);
mkdirSync(visualDataDir, { recursive: true });
process.env.CUPULA_E2E_NOTES_DATA_DIR = visualDataDir;

/** Arquivo das baselines visuais de Anotações: só os projetos `notas-*` o executam. */
const NOTAS_VISUAL_MATCH = /91-regressao-visual-anotacoes\.spec\.ts/;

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
      testIgnore: NOTAS_VISUAL_MATCH,
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      testIgnore: NOTAS_VISUAL_MATCH,
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
    // Baselines visuais de Anotações. Projetos próprios e por último: usam o cofre isolado
    // (`visualDataDir`) e as telas fotografadas não dependem dos dados criados pelos fluxos.
    {
      name: 'notas-desktop',
      testMatch: NOTAS_VISUAL_MATCH,
      use: {
        baseURL: NOTES_VISUAL_BASE_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'notas-360',
      testMatch: NOTAS_VISUAL_MATCH,
      use: {
        baseURL: NOTES_VISUAL_BASE_URL,
        viewport: { width: 360, height: 800 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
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
    {
      // Mesma aplicação, cofre próprio das baselines de Anotações; o build já foi feito acima.
      command: 'node apps/server/src/main.ts',
      cwd: REPO_ROOT,
      url: `${NOTES_VISUAL_BASE_URL}/api/v1/status`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        CUPULA_PORT: String(NOTES_VISUAL_PORT),
        CUPULA_DATA_DIR: visualDataDir,
      },
    },
  ],
});
