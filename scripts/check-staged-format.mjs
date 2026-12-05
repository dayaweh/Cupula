import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const BATCH_SIZE = 100;
const PRETTIER = 'node_modules/prettier/bin/prettier.cjs';

const staged = execFileSync(
  'git',
  ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'],
  {
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter(Boolean);

if (staged.length > 0 && !existsSync(PRETTIER)) {
  console.error('formatação: o Prettier não está instalado. Rode "npm ci" e tente de novo.');
  process.exit(2);
}

let failed = false;
for (let start = 0; start < staged.length; start += BATCH_SIZE) {
  const batch = staged.slice(start, start + BATCH_SIZE);
  const result = spawnSync(process.execPath, [PRETTIER, '--check', '--ignore-unknown', ...batch], {
    stdio: 'inherit',
  });
  if (result.error || result.status === null || (result.status !== 0 && result.status !== 1)) {
    console.error(
      `formatação: não foi possível rodar o Prettier (${result.error?.message ?? `saída ${String(result.status)}`}). Rode "npm ci" e tente de novo.`,
    );
    process.exit(2);
  }
  if (result.status === 1) {
    failed = true;
  }
}

if (failed) {
  console.error('formatação: rode "npx prettier --write" nos arquivos acima e adicione de novo.');
  process.exit(1);
}
