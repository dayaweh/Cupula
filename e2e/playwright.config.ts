import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { BASE_URL, NOTES_VISUAL_BASE_URL, NOTES_VISUAL_PORT, PORT } from './support.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DATA_PREFIX = 'cupula-e2e-';

// O Playwright avalia esta configuração no processo principal e em cada trabalhador.
const inherited = process.env.CUPULA_E2E_DATA_DIR?.trim() ?? '';
const dataDir = inherited === '' ? mkdtempSync(path.join(os.tmpdir(), DATA_PREFIX)) : inherited;
process.env.CUPULA_E2E_DATA_DIR = dataDir;

const VISUAL_DATA_DIR_NAME = 'anotacoes-visuais';
const visualDataDir = path.join(dataDir, VISUAL_DATA_DIR_NAME);
mkdirSync(visualDataDir, { recursive: true });
process.env.CUPULA_E2E_NOTES_DATA_DIR = visualDataDir;

const integracoesVisualDataDir = path.join(dataDir, 'integracoes-visuais');
const integracoesSemCredencialDataDir = path.join(dataDir, 'integracoes-sem-credencial');
mkdirSync(integracoesVisualDataDir, { recursive: true });
mkdirSync(integracoesSemCredencialDataDir, { recursive: true });

const NOTAS_VISUAL_MATCH = /91-regressao-visual-anotacoes\.spec\.ts/;

const VIAGENS_VISUAL_MATCH = /98-regressao-visual-viagens\.spec\.ts/;

const INTEGRACOES_VISUAL_MATCH = /93-regressao-visual-google\.spec\.ts/;

const GOOGLE_FAKE_PORT = 4452;
const INTEGRACOES_VISUAL_PORT = 4453;
const INTEGRACOES_VISUAL_FAKE_PORT = 4454;
const INTEGRACOES_SEM_CREDENCIAL_PORT = 4455;

const INTEGRACOES_VISUAL_URL = `http://cupula.localhost:${String(INTEGRACOES_VISUAL_PORT)}`;
const INTEGRACOES_SEM_CREDENCIAL_URL = `http://cupula.localhost:${String(
  INTEGRACOES_SEM_CREDENCIAL_PORT,
)}`;

function sweepOldDataDirs(): void {
  const cutoff = Date.now() - 2 * 60 * 60_000;
  for (const entry of readdirSync(os.tmpdir())) {
    if (!entry.startsWith(DATA_PREFIX)) continue;
    const candidate = path.join(os.tmpdir(), entry);
    if (candidate === dataDir) continue;
    try {
      if (statSync(candidate).mtimeMs > cutoff) continue;
      rmSync(candidate, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {}
  }
}

sweepOldDataDirs();

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  globalTeardown: './global-teardown.ts',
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
      testIgnore: [NOTAS_VISUAL_MATCH, INTEGRACOES_VISUAL_MATCH, VIAGENS_VISUAL_MATCH],
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      testIgnore: [NOTAS_VISUAL_MATCH, INTEGRACOES_VISUAL_MATCH, VIAGENS_VISUAL_MATCH],
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'viagens-visual',
      testMatch: VIAGENS_VISUAL_MATCH,
      use: {
        viewport: { width: 1280, height: 800 },
        reducedMotion: 'reduce',
        launchOptions: { args: ['--enable-unsafe-swiftshader'] },
      },
    },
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
    {
      name: 'integracoes-visual',
      testMatch: INTEGRACOES_VISUAL_MATCH,
      use: {
        baseURL: INTEGRACOES_VISUAL_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: [
    {
      command: 'npm run build -w @cupula/web && node e2e/server.ts',
      cwd: REPO_ROOT,
      url: `${BASE_URL}/api/v1/status`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        CUPULA_PORT: String(PORT),
        CUPULA_DATA_DIR: dataDir,
        CUPULA_E2E: '1',
        CUPULA_GOOGLE_TEST_ENDPOINTS: `http://127.0.0.1:${String(GOOGLE_FAKE_PORT)}`,
        GOOGLE_CLIENT_ID: 'test-client-id',
        GOOGLE_CLIENT_SECRET: 'test-client-secret', // scan-secrets: allow (valor fictício do falso)
      },
    },
    {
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
        GOOGLE_CLIENT_ID: ' ',
        GOOGLE_CLIENT_SECRET: ' ', // scan-secrets: allow (espaço, valor nenhum)
      },
    },
    {
      command: 'node apps/server/src/main.ts',
      cwd: REPO_ROOT,
      url: `${INTEGRACOES_VISUAL_URL}/api/v1/status`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        CUPULA_PORT: String(INTEGRACOES_VISUAL_PORT),
        CUPULA_DATA_DIR: integracoesVisualDataDir,
        CUPULA_E2E: '1',
        CUPULA_GOOGLE_TEST_ENDPOINTS: `http://127.0.0.1:${String(INTEGRACOES_VISUAL_FAKE_PORT)}`,
        GOOGLE_CLIENT_ID: 'test-client-id',
        GOOGLE_CLIENT_SECRET: 'test-client-secret', // scan-secrets: allow (valor fictício do falso)
      },
    },
    {
      command: 'node apps/server/src/main.ts',
      cwd: REPO_ROOT,
      url: `${INTEGRACOES_SEM_CREDENCIAL_URL}/api/v1/status`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        CUPULA_PORT: String(INTEGRACOES_SEM_CREDENCIAL_PORT),
        CUPULA_DATA_DIR: integracoesSemCredencialDataDir,
        GOOGLE_CLIENT_ID: ' ',
        GOOGLE_CLIENT_SECRET: ' ', // scan-secrets: allow (espaço, valor nenhum)
      },
    },
  ],
});
