// SEG-0-07: a varredura de segredos do pre-commit, rodada de verdade num repositório
// temporário. Os segredos falsos são montados em tempo de execução, para este arquivo não
// disparar o próprio verificador.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = path.join(import.meta.dirname, 'scan-secrets.mjs');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

function repo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'cupula-scan-'));
  dirs.push(dir);
  const init = spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8' });
  expect(init.status).toBe(0);
  return dir;
}

function stage(dir: string, files: Readonly<Record<string, string>>): void {
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), content);
  }
  const add = spawnSync('git', ['add', '--', ...Object.keys(files)], {
    cwd: dir,
    encoding: 'utf8',
  });
  expect(add.status).toBe(0);
}

function scan(dir: string) {
  // PATH sem gitleaks não importa: os padrões próprios bastam para o teste.
  return spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8' });
}

const fake = {
  anthropic: ['sk', 'ant', 'api03', 'A'.repeat(40)].join('-'),
  github: ['ghp', 'B1'.repeat(18)].join('_'),
  aws: ['AK', 'IA', 'Z'.repeat(16)].join(''),
  pem: ['-----BEGIN', 'RSA', 'PRIVATE', 'KEY-----'].join(' '),
  literal: ['s3nh4', 'Sup3r', 'Secr3ta', '2026'].join(''),
};

describe('scan-secrets.mjs', () => {
  it('passa limpo quando não há segredo em stage', () => {
    const dir = repo();
    stage(dir, {
      'ok.ts': "export const PASSWORD = 'senha mestra de teste';\nconst token = `--x-${'a'}`;\n",
      '.env.example': 'ANTHROPIC_API_KEY=\n',
    });
    const result = scan(dir);
    expect(result.status).toBe(0);
  });

  it('falha listando arquivo, linha e tipo, sem imprimir o segredo', () => {
    const dir = repo();
    stage(dir, {
      'config.ts': [
        'const nada = 1;',
        `const key = '${fake.anthropic}';`,
        `const gh = "${fake.github}";`,
        `const aws = '${fake.aws}';`,
        fake.pem,
        `const db_password = "${fake.literal}";`,
        `client_secret: "${fake.literal}"`,
      ].join('\n'),
      '.env': `ANTHROPIC_API_KEY=${fake.anthropic}\n`,
    });
    const result = scan(dir);
    expect(result.status).toBe(1);
    const output = `${result.stdout}${result.stderr}`;
    expect(output).toContain('config.ts:2: chave da Anthropic');
    expect(output).toContain('config.ts:3: token do GitHub');
    expect(output).toContain('config.ts:4: chave de acesso da AWS');
    expect(output).toContain('config.ts:5: chave privada PEM');
    expect(output).toContain('config.ts:6: senha, segredo ou token em literal');
    expect(output).toContain('config.ts:7: client_secret com valor');
    expect(output).toContain('.env: arquivo .env real');
    for (const secret of Object.values(fake)) {
      expect(output).not.toContain(secret);
    }
  });

  it('lê o que está em stage, não a pasta; a marca de permissão vale por linha', () => {
    const dir = repo();
    stage(dir, { 'a.ts': `const key = '${fake.anthropic}'; // scan-secrets: allow\n` });
    // Depois do `git add`, o arquivo na pasta ganha um segredo que não foi para o stage.
    writeFileSync(path.join(dir, 'a.ts'), `const key = '${fake.anthropic}';\n`);
    expect(scan(dir).status).toBe(0);
  });
});
