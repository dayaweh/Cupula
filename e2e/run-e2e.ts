import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
  spawnSync(process.execPath, [CLEANUP_SCRIPT, dataDir], { stdio: 'inherit' });
}

process.exitCode = result.status ?? 1;
