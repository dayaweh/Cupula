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

/**
 * Cofres das baselines de Integrações (fase 3), dentro da pasta da execução: um com as
 * credenciais fictícias do falso (conectado/erro) e um sem credencial nenhuma (estado
 * "não configurado", que só existe quando o processo sobe sem `GOOGLE_CLIENT_*`).
 */
const integracoesVisualDataDir = path.join(dataDir, 'integracoes-visuais');
const integracoesSemCredencialDataDir = path.join(dataDir, 'integracoes-sem-credencial');
mkdirSync(integracoesVisualDataDir, { recursive: true });
mkdirSync(integracoesSemCredencialDataDir, { recursive: true });

/** Arquivo das baselines visuais de Anotações: só os projetos `notas-*` o executam. */
const NOTAS_VISUAL_MATCH = /91-regressao-visual-anotacoes\.spec\.ts/;

/**
 * Baselines visuais da fase 3 (Integrações do Google). Projeto próprio, com cofre próprio,
 * porque os estados fotografados (conectado e erro) dependem de uma conta sincronizada contra
 * o servidor falso — e não podem depender do que os fluxos de outras suítes deixaram no cofre.
 */
const INTEGRACOES_VISUAL_MATCH = /93-regressao-visual-google\.spec\.ts/;

/** Portas do e2e da fase 3. O falso usa a porta fixa do contrato (6.9); as outras são nossas. */
const GOOGLE_FAKE_PORT = 4452;
const INTEGRACOES_VISUAL_PORT = 4453;
const INTEGRACOES_VISUAL_FAKE_PORT = 4454;
const INTEGRACOES_SEM_CREDENCIAL_PORT = 4455;

const INTEGRACOES_VISUAL_URL = `http://cupula.localhost:${String(INTEGRACOES_VISUAL_PORT)}`;
const INTEGRACOES_SEM_CREDENCIAL_URL = `http://cupula.localhost:${String(
  INTEGRACOES_SEM_CREDENCIAL_PORT,
)}`;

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
      testIgnore: [NOTAS_VISUAL_MATCH, INTEGRACOES_VISUAL_MATCH],
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      testIgnore: [NOTAS_VISUAL_MATCH, INTEGRACOES_VISUAL_MATCH],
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
    // Baselines visuais de Integrações (fase 3). As duas larguras são capturadas dentro do
    // próprio spec (`test.use` por bloco), como em `92`, para o cofre e o servidor falso
    // viverem uma única vez. O estado "não configurado" usa o servidor sem credencial.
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
      // O front é servido de `apps/web/dist`; o build garante que o teste vê o código atual.
      // As variáveis do Google apontam para o servidor falso (contrato 6.9): `google.spec.ts`
      // conecta e sincroniza de verdade, sem nenhuma rede externa.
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
        CUPULA_E2E: '1',
        CUPULA_GOOGLE_TEST_ENDPOINTS: `http://127.0.0.1:${String(GOOGLE_FAKE_PORT)}`,
        GOOGLE_CLIENT_ID: 'test-client-id',
        GOOGLE_CLIENT_SECRET: 'test-client-secret', // scan-secrets: allow (valor fictício do falso)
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
        // Anotações não usa o Google: o espaço neutraliza o `.env` real do dono (ver o
        // servidor sem credencial, abaixo), para nenhum servidor do e2e ficar configurado.
        GOOGLE_CLIENT_ID: ' ',
        GOOGLE_CLIENT_SECRET: ' ', // scan-secrets: allow (espaço, valor nenhum)
      },
    },
    {
      // Cofre das baselines de Integrações, com as credenciais fictícias: o cartão conectado
      // e o cartão com erro são fotografados depois de conectar e sincronizar com o falso da
      // porta 4454 (que o próprio spec sobe no `beforeAll`).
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
      // Sem credencial do Google: é o estado 7.3 "sem .env", que não existe em outro servidor.
      // O `main.ts` lê o `.env` da raiz por conta própria, e o Node **não** sobrescreve
      // variável já definida no ambiente — mas valor vazio conta como ausente e o arquivo
      // vence. Um espaço é preservado, e `env.ts` o lê como "não configurado" (trim → null):
      // assim o `.env` real do dono nunca liga a integração neste servidor (nada do `.env` é
      // aberto, copiado ou impresso aqui).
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
