// Varredura de segredos antes do commit, sem dependências. Roda pelo hook `.githooks/pre-commit`
// (ative uma vez com `npm run prepare`). Lê o conteúdo que está em stage, não o da pasta, e
// falha listando arquivo, linha e tipo, sem imprimir o segredo. Se o `gitleaks` estiver no
// PATH, roda `gitleaks protect --staged` também.
//
// Uso: node scripts/scan-secrets.mjs           (arquivos em stage)
//      node scripts/scan-secrets.mjs --all     (todos os arquivos versionados; para conferir)
//
// Linha que precisa de um valor parecido com segredo e não é segredo (ex.: documentação)
// pode levar o comentário `scan-secrets: allow`.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/** Padrões de segredo. A ordem não importa; cada linha é reportada uma vez por tipo. */
export const PATTERNS = [
  { kind: 'chave privada PEM', regex: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  { kind: 'chave da Anthropic', regex: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { kind: 'token do GitHub', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/ },
  { kind: 'token do GitHub', regex: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
  { kind: 'chave de acesso da AWS', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  {
    kind: 'client_secret com valor',
    regex: /client[_-]?secret["']?\s*[:=]\s*["'`]?[A-Za-z0-9_\-./+=~]{8,}/i,
  },
  {
    // Atribuição com literal longo, sem espaço, com letra e dígito: `password = "..."`,
    // `api_key: '...'`. Frases de teste (`'senha-mestra-de-teste'`) e modelos com `${}` passam.
    kind: 'senha, segredo ou token em literal',
    regex:
      /(?:password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key)["']?\s*[:=]\s*["'`](?=[^"'`\s]*\d)(?=[^"'`\s]*[A-Za-z])[^"'`\s${}]{16,}["'`]/i,
  },
];

const ALLOW_MARKER = 'scan-secrets: allow';
// `.env` de verdade nunca entra; os modelos sem valores, sim.
const ENV_FILE = /^\.env(?:\..+)?$/i;
const ENV_TEMPLATE = /^\.env\.(?:example|sample|template|dist)$/i;

/** Achados de um arquivo: `{ line, kind }`, sem o valor encontrado. */
export function scanText(text) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (line.includes(ALLOW_MARKER)) continue;
    const kinds = new Set();
    for (const { kind, regex } of PATTERNS) {
      if (regex.test(line)) kinds.add(kind);
    }
    for (const kind of kinds) findings.push({ line: index + 1, kind });
  }
  return findings;
}

/** Verdadeiro para um `.env` real (não os modelos `.env.example` e afins). */
export function isRealEnvFile(file) {
  const name = path.basename(file);
  return ENV_FILE.test(name) && !ENV_TEMPLATE.test(name);
}

function git(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`git ${args[0]} falhou: ${result.stderr.toString('utf8').trim()}`);
  }
  return result.stdout;
}

function listFiles(all, cwd) {
  const args = all
    ? ['ls-files', '-z']
    : ['diff', '--cached', '--name-only', '--diff-filter=ACM', '-z'];
  return git(args, cwd)
    .toString('utf8')
    .split('\0')
    .filter((name) => name !== '');
}

function readContent(file, all, cwd) {
  // Em stage, o que vai para o commit é o índice (`:arquivo`), não a pasta.
  return git(['show', all ? `HEAD:${file}` : `:${file}`], cwd);
}

function isBinary(buffer) {
  return buffer.subarray(0, 8000).includes(0);
}

/** Roda a varredura e devolve o código de saída (0 limpo, 1 com achados). */
export function run({
  all = false,
  cwd = process.cwd(),
  out = process.stdout,
  err = process.stderr,
} = {}) {
  const problems = [];
  for (const file of listFiles(all, cwd)) {
    if (isRealEnvFile(file)) {
      problems.push(`${file}: arquivo .env real (fica fora do git; use .env.example sem valores)`);
      continue;
    }
    let content;
    try {
      content = readContent(file, all, cwd);
    } catch {
      continue;
    }
    if (isBinary(content)) continue;
    for (const { line, kind } of scanText(content.toString('utf8'))) {
      problems.push(`${file}:${line}: ${kind}`);
    }
  }

  let code = 0;
  if (problems.length > 0) {
    err.write('Possíveis segredos encontrados (o valor não é mostrado):\n');
    for (const problem of problems) err.write(`  ${problem}\n`);
    err.write(
      'Tire o segredo do arquivo (use variável de ambiente). Se não for segredo, marque a linha com "scan-secrets: allow".\n',
    );
    code = 1;
  }

  const probe = spawnSync('gitleaks', ['version'], { cwd, encoding: 'utf8' });
  if (probe.error === undefined && probe.status === 0) {
    const args = all
      ? ['detect', '--redact', '--no-banner']
      : ['protect', '--staged', '--redact', '--no-banner'];
    const leaks = spawnSync('gitleaks', args, { cwd, stdio: 'inherit' });
    if (leaks.status !== 0) code = 1;
  } else if (code === 0) {
    out.write(
      'scan-secrets: nenhum segredo encontrado (gitleaks não está instalado; só os padrões próprios).\n',
    );
  }
  return code;
}

if (import.meta.main) {
  process.exitCode = run({ all: process.argv.includes('--all') });
}
