import { spawn } from 'node:child_process';
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Fumaça de processo do servidor entregue (QA-2-01).
 *
 * O Vitest transforma os módulos e resolve a interoperabilidade do CJS sozinho; por isso um
 * `import { RRule } from 'rrule'` passava nos testes e derrubava `node apps/server/src/main.ts`
 * com `SyntaxError` no processo de verdade. Este teste sobe o `main.ts` pelo Node nativo, com
 * pasta de dados temporária e porta livre, e só passa quando o servidor anuncia que está no ar.
 */

const MAIN = path.join(import.meta.dirname, 'main.ts');
/** O `main.ts` sobe sem stdin (`ignore`) e com as duas saídas em pipe. */
type ServerProcess = ChildProcessByStdio<null, Readable, Readable>;
const READY_LINE = 'Servidor no ar.';
const BOOT_TIMEOUT_MS = 15_000;
const EXIT_TIMEOUT_MS = 10_000;

const dirs: string[] = [];
const children: ServerProcess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
    }
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

function tempDataDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'cupula-servidor-'));
  dirs.push(dir);
  return dir;
}

/** Porta livre: o SO escolhe, o teste lê e fecha antes de entregar ao servidor. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => {
        if (port < 1) {
          reject(new Error('Não foi possível reservar uma porta livre.'));
          return;
        }
        resolve(port);
      });
    });
  });
}

interface Booted {
  readonly child: ServerProcess;
  readonly ready: boolean;
  readonly stdout: string;
  readonly stderr: string;
}

/** Sobe `node apps/server/src/main.ts` e espera o anúncio de "no ar" ou o processo morrer. */
async function boot(dataDir: string, port: number): Promise<Booted> {
  const child = spawn(process.execPath, [MAIN], {
    env: { ...process.env, CUPULA_PORT: String(port), CUPULA_DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  let stdout = '';
  let stderr = '';

  const ready = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      resolve(false);
    }, BOOT_TIMEOUT_MS);
    const finish = (value: boolean): void => {
      clearTimeout(timer);
      resolve(value);
    };
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      if (stdout.includes(READY_LINE)) {
        finish(true);
      }
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('exit', () => {
      finish(false);
    });
    child.on('error', () => {
      finish(false);
    });
  });
  return { child, ready, stdout, stderr };
}

/** Encerra como o operador encerraria (SIGTERM) e espera o processo sair. */
function stop(child: ServerProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, EXIT_TIMEOUT_MS);
    child.on('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    // No Windows o Node não entrega SIGTERM ao manipulador: o processo é terminado e
    // `exitCode` fica nulo, com `signalCode`. O que importa aqui é que ele sai.
    child.kill('SIGTERM');
  });
}

describe('processo do servidor (QA-2-01)', () => {
  it('sobe com `node main.ts` e atende no endereço canônico', async () => {
    const dataDir = tempDataDir();
    const port = await freePort();
    const server = await boot(dataDir, port);

    // O `SyntaxError` do `rrule` morria no import, antes de qualquer linha de log: a saída
    // padrão e a de erro entram na mensagem para o defeito nunca mais ficar invisível.
    expect(server.stderr).not.toContain('SyntaxError');
    expect(server.ready, `saída do servidor:\n${server.stdout}\n${server.stderr}`).toBe(true);
    expect(server.stdout).toContain('http://cupula.localhost:');

    // O servidor está de fato atendendo: qualquer resposta HTTP abaixo de 500 prova que a
    // porta está aberta (a recusa de host/CSRF também é resposta do app).
    const response = await fetch(`http://127.0.0.1:${String(port)}/api/v1/status`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5_000),
    });
    expect(response.status).toBeGreaterThanOrEqual(200);
    expect(response.status).toBeLessThan(500);

    await stop(server.child);
    expect(server.child.exitCode !== null || server.child.signalCode !== null).toBe(true);
  });
});
