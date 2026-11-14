// `npm run dev`: sobe o servidor da Cúpula (com --watch) e o Vite juntos,
// repassa a saída de cada um com prefixo e encerra os dois quando um cair
// ou com Ctrl+C.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';

const root = path.resolve(import.meta.dirname, '..');

// O Node roda os dois direto (sem npm nem shell no meio): menos processos
// para encerrar e nenhum problema com espaços no caminho.
const targets = [
  {
    name: 'servidor',
    args: ['--watch', path.join('apps', 'server', 'src', 'main.ts')],
    cwd: root,
  },
  {
    name: 'vite',
    args: [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')],
    cwd: path.join(root, 'apps', 'web'),
  },
];

const width = Math.max(...targets.map((target) => target.name.length));
const children = [];
let stopping = false;

function relay(stream, name, output) {
  const prefix = `[${name.padEnd(width)}] `;
  createInterface({ input: stream }).on('line', (line) => {
    output.write(`${prefix}${line}\n`);
  });
}

function killTree(child) {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') {
    // No Windows, `kill` derruba só o processo pai: `node --watch` e o Vite
    // deixariam filhos órfãos segurando as portas.
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
}

function stopAll(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const child of children) killTree(child);
}

for (const target of targets) {
  const child = spawn(process.execPath, target.args, {
    cwd: target.cwd,
    env: { ...process.env, FORCE_COLOR: process.env.FORCE_COLOR ?? '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  relay(child.stdout, target.name, process.stdout);
  relay(child.stderr, target.name, process.stderr);

  child.on('error', (error) => {
    process.stderr.write(`[${target.name}] não iniciou: ${error.message}\n`);
    stopAll(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      process.stderr.write(
        `[${target.name}] saiu (${signal ?? `código ${String(code)}`}). Encerrando o outro.\n`,
      );
    }
    // Se um cai, o outro não tem por que continuar.
    stopAll(code ?? 1);
  });
}

// O app só atende pelo nome canônico (ver ADR 0003); 127.0.0.1 e localhost redirecionam.
const apiPort = process.env.CUPULA_PORT?.trim() || '4317';
process.stdout.write(
  `
Cúpula em desenvolvimento: abra http://cupula.localhost:5173 ` +
    `(API em http://cupula.localhost:${apiPort}).

`,
);

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stopAll(0);
  });
}
