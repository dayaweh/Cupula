// Confere as licenças das dependências de produção contra uma lista permitida.
// Lê o package-lock.json para não precisar de dependência extra.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ALLOWED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'Unlicense',
  'OFL-1.1',
  'MPL-2.0',
  'Python-2.0',
]);

const root = process.cwd();
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const problems = [];

for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path.includes('node_modules/') || entry.dev || entry.link) continue;
  const manifestPath = join(root, path, 'package.json');
  // Pacotes opcionais de outra plataforma não ficam instalados.
  if (!existsSync(manifestPath)) continue;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const license = typeof manifest.license === 'string' ? manifest.license : 'DESCONHECIDA';
  const parts = license.replace(/[()]/g, '').split(/\s+(?:OR|AND)\s+/);
  if (!parts.some((part) => ALLOWED.has(part))) problems.push(`${path}: ${license}`);
}

if (problems.length > 0) {
  console.error('Licenças fora da lista permitida:\n' + problems.join('\n'));
  process.exit(1);
}
console.warn('Licenças das dependências de produção conferidas.');
