/**
 * Doctor: uma conferência somente-leitura que responde "esta instância merece ser dirigida?".
 *
 * Confere processo vivo, dono da porta, resposta de `/api/v1/status`, versão do servidor,
 * pasta de dados temporária (nunca a `data/` do repositório) e se o `apps/web/dist` não mudou
 * desde a subida. Uma falha aqui invalida qualquer prova: encerre e suba outra instância.
 */
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CANONICAL_HOST,
  FORBIDDEN_PORTS,
  PORT_RANGE_END,
  PORT_RANGE_START,
  REPO_ROOT,
  distInfo,
  httpRequest,
  loadRun,
  parseArgs,
  parseJson,
  pidAlive,
  portOwners,
  readJson,
  say,
  warn,
  writeJson,
} from './lib.mjs';

const flags = parseArgs(process.argv.slice(2));

function insideTmp(directory) {
  const resolved = path.resolve(directory);
  const tmp = path.resolve(os.tmpdir());
  return resolved.startsWith(`${tmp}${path.sep}`);
}

function insideRepoData(directory) {
  const resolved = path.resolve(directory);
  const repoData = path.join(REPO_ROOT, 'data');
  return resolved === repoData || resolved.startsWith(`${repoData}${path.sep}`);
}

function serverVersion() {
  try {
    const manifest = readJson(path.join(REPO_ROOT, 'apps', 'server', 'package.json'));
    return typeof manifest.version === 'string' ? manifest.version : null;
  } catch {
    return null;
  }
}

async function main() {
  const { runId, state } = loadRun(typeof flags.run === 'string' ? flags.run : 'latest');
  const checks = [];
  const add = (name, ok, detail) => {
    checks.push({ name, ok, detail });
  };

  add('run id', /^[A-Za-z0-9._-]+$/u.test(runId), runId);
  add(
    'URL canônica igual à porta',
    state.url === `http://${CANONICAL_HOST}:${String(state.port)}`,
    `state.url=${String(state.url)} state.port=${String(state.port)}`,
  );
  add(
    'porta fora das reservadas (4317 e 4450–4455)',
    Number.isInteger(state.port) &&
      !FORBIDDEN_PORTS.includes(state.port) &&
      state.port >= PORT_RANGE_START &&
      state.port <= PORT_RANGE_END,
    `porta ${String(state.port)}; faixa da skill ${String(PORT_RANGE_START)}–${String(PORT_RANGE_END)}`,
  );

  const alive = pidAlive(state.pid);
  add('processo do servidor vivo', alive, `PID ${String(state.pid)}`);

  const owners = portOwners(state.port);
  if (owners === null) {
    add(
      'dono da porta é o PID guardado',
      false,
      'não consegui conferir a porta (netstat/lsof indisponível); sem isso não dá para garantir que a instância é a nossa',
    );
  } else {
    add(
      'dono da porta é o PID guardado',
      owners.length === 1 && owners[0] === state.pid,
      `donos=${JSON.stringify(owners)} esperado=${String(state.pid)}`,
    );
  }

  const dataDirOk =
    typeof state.dataDir === 'string' &&
    existsSync(state.dataDir) &&
    insideTmp(state.dataDir) &&
    path.basename(path.resolve(state.dataDir)).startsWith('cupula-verify-') &&
    !insideRepoData(state.dataDir);
  add('pasta de dados temporária e isolada', dataDirOk, String(state.dataDir));

  let statusBody = null;
  try {
    const response = await httpRequest(state.port, 'GET', '/api/v1/status', {
      headers: { Origin: state.url },
    });
    statusBody = parseJson(response.body);
    add(
      'GET /api/v1/status responde 200',
      response.status === 200,
      `HTTP ${String(response.status)}`,
    );
  } catch (error) {
    add('GET /api/v1/status responde 200', false, error.message);
  }
  add(
    'estado do cofre legível',
    statusBody !== null && typeof statusBody.state === 'string',
    statusBody === null ? 'corpo não é JSON' : `state=${String(statusBody.state)}`,
  );

  const expectedVersion = serverVersion();
  add(
    'versão do servidor confere',
    statusBody !== null &&
      expectedVersion !== null &&
      String(statusBody.version) === expectedVersion,
    `status=${String(statusBody === null ? null : statusBody.version)} package=${String(expectedVersion)}`,
  );

  const currentDist = distInfo();
  const distOk =
    currentDist !== null &&
    state.dist !== null &&
    typeof state.dist === 'object' &&
    currentDist.mtimeMs === state.dist.mtimeMs &&
    currentDist.size === state.dist.size;
  add(
    'build servido é o mesmo da subida',
    distOk,
    currentDist === null
      ? 'apps/web/dist/index.html desapareceu'
      : distOk
        ? `index.html ${String(currentDist.size)} bytes, mtime ${String(currentDist.mtimeMs)}`
        : `mudou desde o launch (agora mtime=${String(currentDist.mtimeMs)}, size=${String(currentDist.size)}; ` +
          `no launch mtime=${String(state.dist === null ? '?' : state.dist.mtimeMs)}). ` +
          'O front foi regravado: encerre esta instância e suba outra.',
  );

  try {
    const document = await httpRequest(state.port, 'GET', '/', {
      headers: { Accept: 'text/html' },
    });
    add(
      'a raiz serve o app (título Cúpula)',
      document.status === 200 &&
        document.body.includes('<title>Cúpula</title>') &&
        document.body.includes('<div id="root">'),
      `HTTP ${String(document.status)}, ${String(document.body.length)} bytes`,
    );
  } catch (error) {
    add('a raiz serve o app (título Cúpula)', false, error.message);
  }

  const failed = checks.filter((check) => !check.ok);
  writeJson(path.join(state.evidenceRoot, 'doctor.json'), {
    runId,
    checkedAt: new Date().toISOString(),
    passed: failed.length === 0,
    checks,
  });

  say(`Doctor da Cúpula — execução ${runId}`);
  say(`  URL: ${state.url}`);
  say(`  dados: ${state.dataDir}`);
  for (const check of checks) {
    say(`  [${check.ok ? 'ok' : 'FALHA'}] ${check.name}: ${check.detail}`);
  }
  say('');
  if (failed.length === 0) {
    say('PRONTO: a instância é desta skill e pode ser dirigida.');
  } else {
    warn(`NÃO PRONTO: ${String(failed.length)} conferência(s) falharam.`);
    warn('Encerre com `cleanup.mjs` e suba outra instância antes de capturar evidência.');
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  warn(`Doctor não rodou: ${error.message}`);
  process.exitCode = 1;
}
