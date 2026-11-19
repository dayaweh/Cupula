/**
 * Utilidades compartilhadas pelos scripts da skill `verify-cupula`.
 *
 * Nada aqui sobe o app: são leitura de estado, HTTP contra a instância isolada, portas,
 * processos e formatação. As regras de isolamento vivem em `launch.mjs` (pasta temporária e
 * porta própria) e são conferidas por `doctor.mjs`.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

/** Raiz da skill (`.../.claude/skills/verify-cupula`), independente da pasta de onde rodou. */
export const SKILL_DIR = path.resolve(import.meta.dirname, '..');
/** Raiz do repositório da Cúpula. */
export const REPO_ROOT = path.resolve(SKILL_DIR, '..', '..', '..');
/** Estado efêmero de cada execução (gitignored). */
export const STATE_DIR = path.join(SKILL_DIR, '.state');
/** Evidências das provas (gitignored, mas preservadas pelo encerramento). */
export const EVIDENCE_DIR = path.join(SKILL_DIR, 'evidence');

/** Senha mestra descartável do cofre de verificação. O cofre morre com a pasta temporária. */
export const PASSWORD = 'cupula verificacao 2026';

/** Nome canônico exigido pelo servidor (ver `apps/server/src/config.ts`). */
export const CANONICAL_HOST = 'cupula.localhost';

/**
 * Portas que nunca podem ser usadas pela verificação:
 * 4317 é o app de verdade do dono; 4450–4455 são dos servidores do e2e e do falso do Google.
 */
export const FORBIDDEN_PORTS = Object.freeze([4317, 4450, 4451, 4452, 4453, 4454, 4455]);
export const PORT_RANGE_START = 4460;
export const PORT_RANGE_END = 4479;

export function say(text = '') {
  process.stdout.write(`${text}\n`);
}

export function warn(text) {
  process.stderr.write(`${text}\n`);
}

export function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** `R$ 1.954,10`, como `formatCurrency` do app (espaço comum, sem espaço fino). */
export function brl(cents) {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
  return `${negative ? '-' : ''}R$ ${whole},${String(abs % 100).padStart(2, '0')}`;
}

/** `AAAA-MM-DD` no fuso de São Paulo, com deslocamento em milissegundos. */
export function localDayInput(offsetMs = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(Date.now() + offsetMs));
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Valor de `<input type="datetime-local">` para um dia e hora de parede. */
export function dateTimeInput(day, time) {
  return `${day}T${time}`;
}

function wallClockAsUtc(instant) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const value = (type) => Number(parts.find((part) => part.type === type)?.value ?? '0');
  return Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
}

/** Instante UTC de um dia (`AAAA-MM-DD`) e hora (`HH:MM`) de parede em São Paulo. */
export function instantOf(day, time) {
  const dayParts = day.split('-');
  const timeParts = time.split(':');
  const target = Date.UTC(
    Number(dayParts[0] ?? '0'),
    Number(dayParts[1] ?? '1') - 1,
    Number(dayParts[2] ?? '1'),
    Number(timeParts[0] ?? '0'),
    Number(timeParts[1] ?? '0'),
  );
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = target - wallClockAsUtc(guess);
    if (offset === 0) break;
    guess += offset;
  }
  return guess;
}

/** `20261118-143005-a1b2c3`: ordena por tempo e evita colisão entre execuções. */
export function newRunId() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const random = Math.random().toString(36).slice(2, 8);
  return `${stamp}-${random}`;
}

/** `--run latest` resolve a execução mais recente com estado em disco. */
export function resolveRunId(input = 'latest') {
  if (typeof input === 'string' && input !== '' && input !== 'latest') return input;
  if (!existsSync(STATE_DIR)) {
    throw new Error('Nenhuma execução de verificação encontrada. Rode `launch.mjs` primeiro.');
  }
  const files = readdirSync(STATE_DIR).filter((file) => file.endsWith('.json'));
  if (files.length === 0) {
    throw new Error('Nenhuma execução de verificação encontrada. Rode `launch.mjs` primeiro.');
  }
  const newest = files
    .map((file) => ({ file, mtime: statSync(path.join(STATE_DIR, file)).mtimeMs }))
    .sort((left, right) => right.mtime - left.mtime)[0];
  return newest.file.slice(0, -'.json'.length);
}

export function statePathOf(runId) {
  return path.join(STATE_DIR, `${runId}.json`);
}

export function evidenceRootOf(runId) {
  return path.join(EVIDENCE_DIR, runId);
}

export function flowDirOf(runId, flow) {
  return path.join(evidenceRootOf(runId), flow);
}

export function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function writeText(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, value, 'utf8');
}

export function loadRun(input = 'latest') {
  const runId = resolveRunId(input);
  const file = statePathOf(runId);
  if (!existsSync(file)) {
    throw new Error(
      `A execução "${runId}" não tem estado em ${path.relative(REPO_ROOT, file)}. ` +
        'Rode `launch.mjs` ou confira o --run.',
    );
  }
  return { runId, state: readJson(file), statePath: file };
}

/** Interpreta flags simples (`--run x`, `--flow=y`, `--lista`). */
export function parseArgs(argv) {
  const parsed = { rest: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      parsed.rest.push(arg);
      continue;
    }
    const withoutDashes = arg.slice(2);
    const equals = withoutDashes.indexOf('=');
    if (equals !== -1) {
      parsed[withoutDashes.slice(0, equals)] = withoutDashes.slice(equals + 1);
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      parsed[withoutDashes] = next;
      index += 1;
    } else {
      parsed[withoutDashes] = true;
    }
  }
  return parsed;
}

/** Pedido HTTP para o loopback com o `Host` canônico (o servidor recusa outros nomes na API). */
export function httpRequest(port, method, requestPath, options = {}) {
  const headers = {
    Host: `${CANONICAL_HOST}:${port}`,
    Accept: 'application/json, text/html;q=0.9',
    ...options.headers,
  };
  const body = options.body;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port, path: requestPath, method, headers },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          text += chunk;
        });
        response.on('end', () => {
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: text });
        });
      },
    );
    request.setTimeout(5_000, () => {
      request.destroy(new Error(`tempo esgotado em ${method} ${requestPath}`));
    });
    request.on('error', reject);
    request.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

export function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function waitFor(check, options = {}) {
  const timeoutMs = options.timeoutMs ?? 40_000;
  const intervalMs = options.intervalMs ?? 250;
  const label = options.label ?? 'condição';
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
      lastError = null;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, intervalMs);
    });
  }
  const suffix = lastError === null ? '' : ` Último erro: ${lastError.message}`;
  throw new Error(`Esperei ${label} por ${String(timeoutMs)} ms e não aconteceu.${suffix}`);
}

export function portIsFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => {
      resolve(false);
    });
    server.once('listening', () => {
      server.close(() => {
        resolve(true);
      });
    });
    server.listen(port, '127.0.0.1');
  });
}

/** Primeira porta livre da faixa da skill, sempre fora da faixa do e2e e da 4317. */
export async function findFreePort() {
  for (let port = PORT_RANGE_START; port <= PORT_RANGE_END; port += 1) {
    if (FORBIDDEN_PORTS.includes(port)) continue;
    if (await portIsFree(port)) return port;
  }
  throw new Error(
    `Nenhuma porta livre entre ${String(PORT_RANGE_START)} e ${String(PORT_RANGE_END)}. ` +
      'Encerre execuções antigas com `cleanup.mjs --run <id>`.',
  );
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * PIDs que escutam na porta, segundo o sistema operacional.
 * `null` quando não há ferramenta para conferir; lista vazia quando ninguém escuta.
 */
export function portOwners(port) {
  try {
    if (process.platform === 'win32') {
      const output = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
      const owners = new Set();
      for (const line of output.split(/\r?\n/u)) {
        const parts = line.trim().split(/\s+/u);
        if (parts.length < 5) continue;
        if (parts[0].toUpperCase() !== 'TCP') continue;
        if (parts[3].toUpperCase() !== 'LISTENING') continue;
        if (!parts[1].endsWith(`:${port}`)) continue;
        const pid = Number(parts[4]);
        if (Number.isInteger(pid)) owners.add(pid);
      }
      return [...owners];
    }
    const output = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], {
      encoding: 'utf8',
    });
    return output
      .split(/\r?\n/u)
      .map((line) => Number(line.trim()))
      .filter((pid) => Number.isInteger(pid) && pid > 0);
  } catch {
    return null;
  }
}

export function distInfo() {
  const index = path.join(REPO_ROOT, 'apps', 'web', 'dist', 'index.html');
  if (!existsSync(index)) return null;
  const stat = statSync(index);
  return { path: index, mtimeMs: Math.round(stat.mtimeMs), size: stat.size };
}

export function removeDirSafe(directory) {
  const resolved = path.resolve(directory);
  const tmp = path.resolve(os.tmpdir());
  const repoData = path.join(REPO_ROOT, 'data');
  const insideTmp = resolved.startsWith(`${tmp}${path.sep}`);
  const looksLikeRun = path.basename(resolved).startsWith('cupula-verify-');
  const isRepoData = resolved === repoData || resolved.startsWith(`${repoData}${path.sep}`);
  if (!insideTmp || !looksLikeRun || isRepoData) {
    throw new Error(
      `Recusei apagar "${resolved}": não é uma pasta cupula-verify-* dentro de os.tmpdir().`,
    );
  }
  rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Nova pasta temporária de dados, uma por execução. Nunca a `data/` do repositório. */
export function makeTempDataDir(runId) {
  return mkdtempSync(path.join(os.tmpdir(), `cupula-verify-${runId}-`));
}
