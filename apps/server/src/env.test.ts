import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolvePort } from './config.ts';
import { googleCredentialsFromEnv, googleRedirectUri, loadProjectEnv } from './env.ts';

const dirs: string[] = [];

function tempEnvFile(content: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'cupula-env-'));
  dirs.push(dir);
  const file = path.join(dir, '.env');
  writeFileSync(file, content);
  return file;
}

function withoutEnv(name: string, run: () => void): void {
  const saved = process.env[name];
  Reflect.deleteProperty(process.env, name);
  try {
    run();
  } finally {
    if (saved === undefined) {
      Reflect.deleteProperty(process.env, name);
    } else {
      process.env[name] = saved;
    }
  }
}

afterEach(() => {
  Reflect.deleteProperty(process.env, 'CUPULA_TESTE_PORTA');
  Reflect.deleteProperty(process.env, 'CUPULA_TESTE_PASTA');
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('loadProjectEnv', () => {
  it('carrega o .env da raiz e deixa o terminal ganhar', () => {
    const file = tempEnvFile('CUPULA_TESTE_PORTA=4400\nCUPULA_TESTE_PASTA=valor-do-arquivo\n');
    delete process.env.CUPULA_TESTE_PORTA;
    process.env.CUPULA_TESTE_PASTA = 'valor-do-terminal';

    expect(loadProjectEnv(file)).toBe(true);
    expect(process.env.CUPULA_TESTE_PORTA).toBe('4400');
    expect(process.env.CUPULA_TESTE_PASTA).toBe('valor-do-terminal');
  });

  it('não muda o ambiente quando o arquivo não existe', () => {
    withoutEnv('CUPULA_TESTE_PORTA', () => {
      const missing = path.join(tmpdir(), 'cupula-env-que-nao-existe', '.env');
      expect(loadProjectEnv(missing)).toBe(false);
      expect(process.env.CUPULA_TESTE_PORTA).toBeUndefined();
    });
  });

  it('o valor do arquivo já vale quando a configuração é lida', () => {
    const file = tempEnvFile('CUPULA_PORT=4400\n');
    withoutEnv('CUPULA_PORT', () => {
      loadProjectEnv(file);
      expect(resolvePort(process.env)).toBe(4400);
    });
  });
});

describe('credenciais do Google (fase 3, 2.2)', () => {
  it('sem as variáveis, o app sobe com as duas nulas', () => {
    expect(googleCredentialsFromEnv({})).toEqual({ clientId: null, clientSecret: null });
    // Variável vazia ou só com espaços não é credencial.
    expect(
      googleCredentialsFromEnv({ GOOGLE_CLIENT_ID: '   ', GOOGLE_CLIENT_SECRET: '' }), // scan-secrets: allow (identificador, não é valor)
    ).toEqual({ clientId: null, clientSecret: null });
  });

  it('lê as duas com trim, sem inventar a que falta', () => {
    const env = {
      GOOGLE_CLIENT_ID: '  cliente-de-teste.apps.googleusercontent.com  ',
      GOOGLE_CLIENT_SECRET: '  segredo-ficticio  ', // scan-secrets: allow (valor fictício de teste)
    };
    expect(googleCredentialsFromEnv(env)).toEqual({
      clientId: 'cliente-de-teste.apps.googleusercontent.com',
      clientSecret: 'segredo-ficticio', // scan-secrets: allow (valor fictício de teste)
    });
    expect(
      googleCredentialsFromEnv({ GOOGLE_CLIENT_ID: 'cliente-de-teste' }).clientSecret,
    ).toBeNull();
  });

  it('monta o redirect_uri de loopback na porta do servidor', () => {
    expect(googleRedirectUri(4317)).toBe(
      'http://127.0.0.1:4317/api/v1/integrations/google/callback',
    );
    expect(googleRedirectUri(5000)).toContain('http://127.0.0.1:5000/api/v1/');
  });
});
