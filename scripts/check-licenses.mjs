// Confere as licenças das dependências de produção contra uma lista permitida.
// Lê o package-lock.json para não precisar de dependência extra.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ALLOWED = new Set([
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

/**
 * Avalia uma expressão SPDX com a precedência da especificação: `AND` antes de `OR`,
 * parênteses para agrupar. Em `MIT AND GPL-3.0` as duas licenças valem, então a
 * expressão só é aceita se todas estiverem na lista; em `MIT OR GPL-3.0`, basta uma
 * (REV-0-12).
 */
export function licenseAllowed(expression, allowed = ALLOWED) {
  const tokens = expression.match(/\(|\)|[A-Za-z0-9.+-]+/g) ?? [];
  let index = 0;

  function parseAtom() {
    const token = tokens[index];
    index += 1;
    if (token === '(') {
      const value = parseOr();
      if (tokens[index] === ')') index += 1;
      return value;
    }
    // `WITH` (exceção de licença) não muda a lista permitida: a licença base decide.
    if (token === undefined || token === ')') return false;
    return allowed.has(token);
  }

  function parseAnd() {
    let value = parseAtom();
    while (tokens[index] === 'AND') {
      index += 1;
      value = parseAtom() && value;
    }
    return value;
  }

  function parseOr() {
    let value = parseAnd();
    while (tokens[index] === 'OR') {
      index += 1;
      value = parseAnd() || value;
    }
    return value;
  }

  const result = parseOr();
  // Sobrou token sem operador: expressão malformada não é aceita por engano.
  return index === tokens.length && result;
}

function main() {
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
    if (!licenseAllowed(license)) problems.push(`${path}: ${license}`);
  }

  if (problems.length > 0) {
    console.error('Licenças fora da lista permitida:\n' + problems.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.warn('Licenças das dependências de produção conferidas.');
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) main();
