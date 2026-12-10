import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
} from '../test-support/google-fake-server.ts';
import {
  BASE_URL,
  FINANCAS_VISUAL_BASE_URL,
  FINANCAS_VISUAL_PORT,
  HOJE_VISUAL_BASE_URL,
  HOJE_VISUAL_PORT,
  NOTES_VISUAL_BASE_URL,
  NOTES_VISUAL_PORT,
  PESSOAS_VISUAL_BASE_URL,
  PESSOAS_VISUAL_PORT,
  PORT,
  PROJETOS_VISUAL_BASE_URL,
  PROJETOS_VISUAL_PORT,
  VIAGENS_VISUAL_BASE_URL,
  VIAGENS_VISUAL_PORT,
} from './support.ts';
import { instanteFixo } from './relogio-fixo.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DATA_PREFIX = 'cupula-e2e-';

const inherited = process.env.CUPULA_E2E_DATA_DIR?.trim() ?? '';
const dataDir = inherited === '' ? mkdtempSync(path.join(os.tmpdir(), DATA_PREFIX)) : inherited;
process.env.CUPULA_E2E_DATA_DIR = dataDir;
process.env.CUPULA_E2E_INICIO_REAL =
  process.env.CUPULA_E2E_INICIO_REAL?.trim() || String(Date.now());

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

const GERAL_VISUAL_MATCH = /90-regressao-visual\.spec\.ts/;

const CALENDARIO_VISUAL_MATCH = /92-regressao-visual-calendario\.spec\.ts/;

const METAS_VISUAL_MATCH = /94-regressao-visual-metas\.spec\.ts/;

const SONHOS_VISUAL_MATCH = /99-regressao-visual-sonhos\.spec\.ts/;

const FINANCAS_VISUAL_MATCH = /95-regressao-visual-financas\.spec\.ts/;

const PROJETOS_VISUAL_MATCH = /96-regressao-visual-projetos\.spec\.ts/;

const PESSOAS_VISUAL_MATCH = /97-regressao-visual-pessoas\.spec\.ts/;

const HOJE_VISUAL_MATCH = /100-regressao-visual-hoje\.spec\.ts/;

const TELAS_MATCH = /12-telas\.spec\.ts/;

const GOOGLE_TEST_ENV = {
  GOOGLE_CLIENT_ID: FAKE_GOOGLE_CLIENT_ID,
  ['GOOGLE_CLIENT_SECRET']: FAKE_GOOGLE_CLIENT_SECRET,
};

const GOOGLE_FAKE_PORT = 4452;
const INTEGRACOES_VISUAL_PORT = 4453;
const INTEGRACOES_VISUAL_FAKE_PORT = 4454;
const INTEGRACOES_SEM_CREDENCIAL_PORT = 4455;

const INTEGRACOES_VISUAL_URL = `http://cupula.localhost:${String(INTEGRACOES_VISUAL_PORT)}`;
const INTEGRACOES_SEM_CREDENCIAL_URL = `http://cupula.localhost:${String(
  INTEGRACOES_SEM_CREDENCIAL_PORT,
)}`;

const GERAL_DESKTOP_PORT = 4460;
const GERAL_MOBILE_PORT = 4461;
const CALENDARIO_VISUAL_PORT = 4462;
const METAS_VISUAL_PORT = 4463;
const SONHOS_VISUAL_PORT = 4464;
const TELAS_DESKTOP_PORT = 4466;
const TELAS_360_PORT = 4467;

function visualUrl(port: number): string {
  return `http://cupula.localhost:${String(port)}`;
}

const GERAL_DESKTOP_URL = visualUrl(GERAL_DESKTOP_PORT);
const GERAL_MOBILE_URL = visualUrl(GERAL_MOBILE_PORT);
const CALENDARIO_VISUAL_URL = visualUrl(CALENDARIO_VISUAL_PORT);
const METAS_VISUAL_URL = visualUrl(METAS_VISUAL_PORT);
const SONHOS_VISUAL_URL = visualUrl(SONHOS_VISUAL_PORT);
const TELAS_DESKTOP_URL = visualUrl(TELAS_DESKTOP_PORT);
const TELAS_360_URL = visualUrl(TELAS_360_PORT);

function visualServer(port: number, dirName: string, comRelogioFixo = false) {
  const dir = path.join(dataDir, dirName);
  mkdirSync(dir, { recursive: true });
  return {
    command: 'node e2e/server.ts',
    cwd: REPO_ROOT,
    url: `${visualUrl(port)}/api/v1/status`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'pipe' as const,
    stderr: 'pipe' as const,
    env: {
      CUPULA_PORT: String(port),
      CUPULA_DATA_DIR: dir,
      CUPULA_E2E: '1',
      GOOGLE_CLIENT_ID: ' ',
      ['GOOGLE_CLIENT_SECRET']: ' ',
      ...(comRelogioFixo
        ? {
            CUPULA_E2E_RELOGIO_FIXO_DO_SERVIDOR: '1',
            CUPULA_E2E_RELOGIO_FIXO: new Date(instanteFixo()).toISOString(),
          }
        : {}),
    },
  };
}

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
      maxDiffPixels: 20,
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
      testIgnore: [
        NOTAS_VISUAL_MATCH,
        INTEGRACOES_VISUAL_MATCH,
        VIAGENS_VISUAL_MATCH,
        GERAL_VISUAL_MATCH,
        CALENDARIO_VISUAL_MATCH,
        METAS_VISUAL_MATCH,
        SONHOS_VISUAL_MATCH,
        FINANCAS_VISUAL_MATCH,
        PROJETOS_VISUAL_MATCH,
        PESSOAS_VISUAL_MATCH,
        HOJE_VISUAL_MATCH,
        TELAS_MATCH,
      ],
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      testIgnore: [
        NOTAS_VISUAL_MATCH,
        INTEGRACOES_VISUAL_MATCH,
        VIAGENS_VISUAL_MATCH,
        GERAL_VISUAL_MATCH,
        CALENDARIO_VISUAL_MATCH,
        METAS_VISUAL_MATCH,
        SONHOS_VISUAL_MATCH,
        FINANCAS_VISUAL_MATCH,
        PROJETOS_VISUAL_MATCH,
        PESSOAS_VISUAL_MATCH,
        HOJE_VISUAL_MATCH,
        TELAS_MATCH,
      ],
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'geral-desktop',
      testMatch: GERAL_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-desktop-{platform}{ext}',
      use: {
        baseURL: GERAL_DESKTOP_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'geral-mobile',
      testMatch: GERAL_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-mobile-{platform}{ext}',
      use: {
        baseURL: GERAL_MOBILE_URL,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'calendario-visual',
      testMatch: CALENDARIO_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-desktop-{platform}{ext}',
      use: {
        baseURL: CALENDARIO_VISUAL_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'metas-visual',
      testMatch: METAS_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-desktop-{platform}{ext}',
      use: {
        baseURL: METAS_VISUAL_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'sonhos-visual',
      testMatch: SONHOS_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-desktop-{platform}{ext}',
      use: {
        baseURL: SONHOS_VISUAL_URL,
        viewport: { width: 1280, height: 900 },
        reducedMotion: 'reduce',
      },
    },
    {
      name: 'viagens-visual',
      testMatch: VIAGENS_VISUAL_MATCH,
      use: {
        baseURL: VIAGENS_VISUAL_BASE_URL,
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
    {
      name: 'financas-visual',
      testMatch: FINANCAS_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-desktop-{platform}{ext}',
      use: {
        baseURL: FINANCAS_VISUAL_BASE_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'projetos-visual',
      testMatch: PROJETOS_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-desktop-{platform}{ext}',
      use: {
        baseURL: PROJETOS_VISUAL_BASE_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'pessoas-visual',
      testMatch: PESSOAS_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-desktop-{platform}{ext}',
      use: {
        baseURL: PESSOAS_VISUAL_BASE_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'hoje-visual',
      testMatch: HOJE_VISUAL_MATCH,
      snapshotPathTemplate:
        '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-desktop-{platform}{ext}',
      use: {
        baseURL: HOJE_VISUAL_BASE_URL,
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'telas-desktop',
      testMatch: TELAS_MATCH,
      use: {
        baseURL: TELAS_DESKTOP_URL,
        viewport: { width: 1280, height: 800 },
        reducedMotion: 'reduce',
      },
    },
    {
      name: 'telas-360',
      testMatch: TELAS_MATCH,
      use: {
        baseURL: TELAS_360_URL,
        viewport: { width: 360, height: 800 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
        reducedMotion: 'reduce',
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
        ...GOOGLE_TEST_ENV,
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
        GOOGLE_CLIENT_SECRET: ' ',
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
        ...GOOGLE_TEST_ENV,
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
        GOOGLE_CLIENT_SECRET: ' ',
      },
    },
    visualServer(GERAL_DESKTOP_PORT, 'geral-desktop'),
    visualServer(GERAL_MOBILE_PORT, 'geral-mobile'),
    visualServer(CALENDARIO_VISUAL_PORT, 'calendario-visual'),
    visualServer(METAS_VISUAL_PORT, 'metas-visual'),
    visualServer(SONHOS_VISUAL_PORT, 'sonhos-visual'),
    visualServer(VIAGENS_VISUAL_PORT, 'viagens-visual'),
    visualServer(FINANCAS_VISUAL_PORT, 'financas-visual'),
    visualServer(PROJETOS_VISUAL_PORT, 'projetos-visual'),
    visualServer(PESSOAS_VISUAL_PORT, 'pessoas-visual'),
    visualServer(HOJE_VISUAL_PORT, 'hoje-visual'),
    visualServer(TELAS_DESKTOP_PORT, 'telas-desktop', true),
    visualServer(TELAS_360_PORT, 'telas-360', true),
  ],
});
