import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createCupula, sanitizeError } from '@cupula/domain';
import type { TravelExternalClients } from '@cupula/domain';
import { createApp } from './app.ts';
import { canonicalOrigin, LOOPBACK_HOST, resolveDataDir, resolvePort } from './config.ts';
import { googleCredentialsFromEnv, googleRedirectUri, loadProjectEnv } from './env.ts';
import { createLineLogger } from './logger.ts';

export interface StartServerOptions {
  readonly external?: TravelExternalClients;
}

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

export function startServer(options: StartServerOptions = {}): void {
  if (options.external !== undefined && process.env.CUPULA_E2E !== '1') {
    throw new Error('Os clientes externos falsos só valem no e2e.');
  }

  const logger = createLineLogger((line) => {
    process.stdout.write(`${line}\n`);
  });

  try {
    loadProjectEnv();
  } catch {
    logger.error('Não foi possível ler o arquivo .env da raiz. Confira o formato.');
    process.exit(1);
  }

  const port = resolvePort(process.env);
  const dataDir = resolveDataDir(process.env);
  const googleCredentials = googleCredentialsFromEnv(process.env);

  const vault = createCupula({
    dataDir,
    logger,
    scheduler: { autoStart: true },
    google: {
      clientId: googleCredentials.clientId,
      clientSecret: googleCredentials.clientSecret, // scan-secrets: allow (identificador, não é valor)
      redirectUri: googleRedirectUri(port),
    },
    ...(options.external === undefined ? {} : { external: options.external }),
  });
  const app = createApp({ vault, port, logger, version: readVersion() });

  const server = serve({ fetch: app.fetch, port, hostname: LOOPBACK_HOST }, (info) => {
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
      jobDone = vault.scheduler.idle();
    }
    server.close(() => {
      void jobDone.then(() => {
        vault.close();
      });
    });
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
}
