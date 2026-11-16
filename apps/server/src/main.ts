import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createCupula, sanitizeError } from '@cupula/domain';
import { createApp } from './app.ts';
import { canonicalOrigin, LOOPBACK_HOST, resolveDataDir, resolvePort } from './config.ts';
import { googleCredentialsFromEnv, googleRedirectUri, loadProjectEnv } from './env.ts';
import { createLineLogger } from './logger.ts';

function readVersion(): string {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8'),
    );
    const version: unknown =
      typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'version') : undefined;
    return typeof version === 'string' ? version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const logger = createLineLogger((line) => {
  process.stdout.write(`${line}\n`);
});

// O .env da raiz vale para o servidor; o terminal tem prioridade. Arquivo malformado
// impede a subida em vez de deixar a configuração pela metade (valores não vão para o log).
try {
  loadProjectEnv();
} catch {
  logger.error('Não foi possível ler o arquivo .env da raiz. Confira o formato.');
  process.exit(1);
}

const port = resolvePort(process.env);
const dataDir = resolveDataDir(process.env);
// Fase 3 (2.2 e 4.4): as credenciais do cliente Desktop vêm do `.env` e nunca vão para log;
// sem elas o servidor sobe do mesmo jeito e o status responde `configured: false`.
const googleCredentials = googleCredentialsFromEnv(process.env);

// O agendador liga sozinho quando o cofre abre (setup ou login).
const vault = createCupula({
  dataDir,
  logger,
  scheduler: { autoStart: true },
  google: {
    clientId: googleCredentials.clientId,
    clientSecret: googleCredentials.clientSecret, // scan-secrets: allow (identificador, não é valor)
    redirectUri: googleRedirectUri(port),
  },
});
const app = createApp({ vault, port, logger, version: readVersion() });

// Só em 127.0.0.1, sem opção de ambiente para outro endereço: a Cúpula não é exposta na rede.
const server = serve({ fetch: app.fetch, port, hostname: LOOPBACK_HOST }, (info) => {
  // Escuta em 127.0.0.1, mas o endereço para abrir no navegador é o canônico.
  logger.info('Servidor no ar.', {
    url: canonicalOrigin(info.port),
    address: info.address,
    port: info.port,
    state: vault.state,
  });
});

server.on('error', (error: unknown) => {
  logger.error('O servidor não subiu.', { error: sanitizeError(error) });
  process.exitCode = 1;
});

let stopping = false;
function shutdown(signal: string): void {
  if (stopping) {
    return;
  }
  stopping = true;
  logger.info('Encerrando.', { signal });
  let jobDone = Promise.resolve();
  if (vault.state === 'open') {
    vault.scheduler.stop();
    // Backup ou exportação em andamento termina antes de o banco fechar e as chaves serem
    // zeradas; o limite de 3 s abaixo continua valendo (REV-0-13).
    jobDone = vault.scheduler.idle();
  }
  // Para de aceitar conexões; as abertas terminam e o processo sai sozinho.
  server.close(() => {
    void jobDone.then(() => {
      vault.close();
    });
  });
  // Conexão ociosa do navegador não pode segurar o encerramento.
  setTimeout(() => {
    vault.close();
    process.exit(0);
  }, 3_000).unref();
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
