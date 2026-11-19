/**
 * Sobe uma instância da Cúpula só para verificação.
 *
 * Isolamento obrigatório:
 * - pasta de dados nova em `os.tmpdir()` (nunca `data/` do repositório);
 * - porta própria entre 4460 e 4479 (nunca 4317 nem as do e2e: 4450–4455);
 * - processo próprio, com PID guardado para o encerramento matar só ele;
 * - credenciais do Google neutralizadas, para nenhuma prova falar com a conta real.
 *
 * O front é servido de `apps/web/dist`, que já precisa existir. Esta skill nunca roda build
 * no repositório compartilhado.
 */
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import {
  FORBIDDEN_PORTS,
  PASSWORD,
  REPO_ROOT,
  assert,
  distInfo,
  evidenceRootOf,
  findFreePort,
  httpRequest,
  makeTempDataDir,
  newRunId,
  parseArgs,
  parseJson,
  pidAlive,
  removeDirSafe,
  say,
  statePathOf,
  waitFor,
  warn,
  writeJson,
} from './lib.mjs';

const flags = parseArgs(process.argv.slice(2));

function lastLogLines(file, count = 20) {
  try {
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    return text.split(/\r?\n/u).slice(-count).join('\n');
  } catch {
    return '(não deu para ler o log)';
  }
}

async function main() {
  const runId = typeof flags.run === 'string' && flags.run !== 'latest' ? flags.run : newRunId();
  assert(
    /^[A-Za-z0-9._-]+$/u.test(runId),
    'O --run aceita apenas letras, números, ponto, hífen e sublinhado.',
  );

  const stateFile = statePathOf(runId);
  if (existsSync(stateFile)) {
    warn(`Já existe estado para a execução "${runId}" em ${stateFile}.`);
    warn('Use outro --run ou encerre a anterior com `cleanup.mjs --run ' + runId + '`.');
    process.exitCode = 1;
    return;
  }

  const dist = distInfo();
  if (dist === null) {
    throw new Error(
      'apps/web/dist/index.html não existe. A skill não roda build: peça ao dono ou ao ' +
        'orquestrador um `npm run build` antes de verificar.',
    );
  }

  const port = await findFreePort();
  assert(!FORBIDDEN_PORTS.includes(port), `A porta ${String(port)} é proibida para a verificação.`);

  const dataDir = makeTempDataDir(runId);
  const evidenceRoot = evidenceRootOf(runId);
  mkdirSync(evidenceRoot, { recursive: true });
  const logPath = path.join(evidenceRoot, 'server.log');
  const logFd = openSync(logPath, 'a');

  const env = {
    ...process.env,
    CUPULA_PORT: String(port),
    CUPULA_DATA_DIR: dataDir,
    // O `.env` real do dono não pode ligar o Google nesta instância (o servidor lê o arquivo
    // sozinho e variável já definida no ambiente tem prioridade; um espaço é "não configurado").
    GOOGLE_CLIENT_ID: ' ',
    GOOGLE_CLIENT_SECRET: ' ', // scan-secrets: allow (espaço, nenhum valor)
    CUPULA_E2E: '',
  };

  const child = spawn(
    process.execPath,
    [path.join(REPO_ROOT, 'apps', 'server', 'src', 'main.ts')],
    {
      cwd: REPO_ROOT,
      env,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
    },
  );
  closeSync(logFd);
  child.unref();

  const pid = child.pid;
  if (pid === undefined) {
    removeDirSafe(dataDir);
    throw new Error('O processo do servidor não subiu (sem PID).');
  }

  let commit = null;
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim();
  } catch {
    commit = null;
  }

  const state = {
    runId,
    version: 1,
    phase: 'starting',
    createdAt: new Date().toISOString(),
    url: `http://cupula.localhost:${String(port)}`,
    port,
    pid,
    dataDir,
    logPath,
    evidenceRoot,
    password: PASSWORD,
    repoRoot: REPO_ROOT,
    platform: process.platform,
    nodeVersion: process.version,
    commit,
    dist,
  };
  writeJson(stateFile, state);

  const startedAt = Date.now();
  try {
    const status = await waitFor(
      async () => {
        const response = await httpRequest(port, 'GET', '/api/v1/status', {
          headers: { Origin: state.url },
        });
        if (response.status !== 200) return null;
        const body = parseJson(response.body);
        if (body === null || typeof body.state !== 'string') return null;
        return body;
      },
      { timeoutMs: 40_000, intervalMs: 300, label: 'o servidor responder /api/v1/status' },
    );

    const document = await httpRequest(port, 'GET', '/', {
      headers: { Accept: 'text/html' },
    });
    assert(
      document.status === 200 && document.body.includes('<div id="root">'),
      `A raiz não devolveu o index do app (HTTP ${String(document.status)}). O build pode estar quebrado.`,
    );
    assert(
      document.body.includes('<title>Cúpula</title>'),
      'A raiz não parece ser a Cúpula (título ausente).',
    );

    state.phase = 'ready';
    state.readyAt = new Date().toISOString();
    state.readyMs = Date.now() - startedAt;
    state.statusAtLaunch = status;
    writeJson(stateFile, state);
    writeJson(path.join(evidenceRoot, 'run.json'), state);

    say(`Cúpula de verificação no ar em ${String(state.readyMs)} ms.`);
    say(`  run:        ${runId}`);
    say(`  URL:        ${state.url}`);
    say(`  PID:        ${String(pid)}`);
    say(`  dados:      ${dataDir}`);
    say(`  estado do cofre: ${status.state}`);
    say(`  evidências: ${path.relative(REPO_ROOT, evidenceRoot)}`);
    say(`  log:        ${path.relative(REPO_ROOT, logPath)}`);
    say('');
    say(`Próximo passo: node .claude/skills/verify-cupula/scripts/doctor.mjs --run ${runId}`);
  } catch (error) {
    warn(`A instância não ficou pronta: ${error.message}`);
    if (pidAlive(pid)) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // Já saiu.
      }
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 1_000);
    });
    const tail = lastLogLines(logPath);
    if (tail.trim() !== '') warn(`Últimas linhas do servidor:\n${tail}`);
    if (pidAlive(pid)) {
      warn(
        `O PID ${String(pid)} ainda está vivo; a pasta ${dataDir} e o estado ficaram para o ` +
          'cleanup.mjs.',
      );
    } else {
      try {
        if (existsSync(stateFile)) unlinkSync(stateFile);
      } catch {
        // Fica para o cleanup.
      }
      try {
        removeDirSafe(dataDir);
      } catch {
        warn(`A pasta temporária ficou em ${dataDir}; rode cleanup.mjs para removê-la.`);
      }
    }
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  warn(`Falha ao subir a instância: ${error.message}`);
  process.exitCode = 1;
}
