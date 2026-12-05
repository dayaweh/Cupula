import { execFileSync, spawnSync } from 'node:child_process';

const staged = execFileSync(
  'git',
  ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'],
  {
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter(Boolean);

if (staged.length > 0) {
  const result = spawnSync(
    process.execPath,
    ['node_modules/prettier/bin/prettier.cjs', '--check', '--ignore-unknown', ...staged],
    { stdio: 'inherit' },
  );
  if (result.status !== 0) {
    console.error('formatação: rode "npx prettier --write" nos arquivos acima e adicione de novo.');
    process.exit(result.status ?? 1);
  }
}
