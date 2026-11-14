import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Executa o Playwright e garante a limpeza da pasta de dados.
 *
 * O Playwright encerra o servidor *depois* dos ganchos de teste; se a exclusão dependesse só
 * dele, arquivos ainda abertos no Windows fariam a pasta sobrar. Aqui a pasta é criada antes
 * e apagada depois que o processo do Playwright termina, que é quando o servidor já saiu.
 */
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLAYWRIGHT_CLI = path.join(REPO_ROOT, 'node_modules', 'playwright', 'cli.js');
const CLEANUP_SCRIPT = path.join(import.meta.dirname, 'cleanup-data-dir.ts');

const inherited = process.env.CUPULA_E2E_DATA_DIR?.trim() ?? '';
const ownsDataDir = inherited === '';
const dataDir = ownsDataDir ? mkdtempSync(path.join(os.tmpdir(), 'cupula-e2e-')) : inherited;

const result = spawnSync(process.execPath, [PLAYWRIGHT_CLI, 'test', ...process.argv.slice(2)], {
  cwd: import.meta.dirname,
  stdio: 'inherit',
  env: { ...process.env, CUPULA_E2E_DATA_DIR: dataDir },
});

if (ownsDataDir) {
  // O script de limpeza tenta até conseguir; o servidor já foi encerrado neste ponto.
  spawnSync(process.execPath, [CLEANUP_SCRIPT, dataDir], { stdio: 'inherit' });
}

process.exitCode = result.status ?? 1;
