import { connect } from 'node:net';
import { createInterface } from 'node:readline/promises';
import { DomainError, sanitizeError } from '@cupula/domain';

export class TerminalError extends Error {}

export function describeFailure(error: unknown, prefix: string): string {
  if (error instanceof DomainError || error instanceof TerminalError) {
    return error.message;
  }
  return `${prefix} ${sanitizeError(error)}`;
}

export function say(message: string): void {
  process.stdout.write(`${message}\n`);
}

export function fail(message: string): void {
  process.stderr.write(`${message}\n`);
}

export async function ask(question: string): Promise<string> {
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await reader.question(question)).trim();
  } catch {
    return '';
  } finally {
    reader.close();
  }
}

export async function confirmTyped(word: string, warning: string): Promise<boolean> {
  say(warning);
  return (await ask(`Digite ${word} para continuar: `)) === word;
}

const CTRL_C = '\u0003';
const CTRL_D = '\u0004';
const BACKSPACE = new Set(['\u007f', '\b']);

export function askHidden(question: string): Promise<string> {
  const { stdin } = process;
  if (!stdin.isTTY) {
    return Promise.reject(
      new TerminalError(
        'A senha precisa ser digitada no terminal. Rode o comando direto, sem redirecionar.',
      ),
    );
  }
  return new Promise((resolve, reject) => {
    let typed = '';
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const finish = (): void => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
    };
    const onData = (chunk: string): void => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n' || char === CTRL_D) {
          finish();
          resolve(typed);
          return;
        }
        if (char === CTRL_C) {
          finish();
          reject(new TerminalError('Cancelado.'));
          return;
        }
        if (BACKSPACE.has(char)) {
          typed = Array.from(typed).slice(0, -1).join('');
        } else if (char >= ' ') {
          typed += char;
        }
      }
    };
    stdin.on('data', onData);
  });
}

export function isPortInUse(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    const done = (inUse: boolean): void => {
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(1_000, () => {
      done(false);
    });
    socket.once('connect', () => {
      done(true);
    });
    socket.once('error', () => {
      done(false);
    });
  });
}
