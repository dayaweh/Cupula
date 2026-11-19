/**
 * Encerra somente a instância que `launch.mjs` subiu.
 *
 * Nunca mata por nome de processo: usa o PID guardado no estado e confere a porta antes e
 * depois. Remove a pasta de dados temporária e o estado efêmero; as evidências ficam.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import {
  REPO_ROOT,
  loadRun,
  parseArgs,
  pidAlive,
  portOwners,
  removeDirSafe,
  say,
  statePathOf,
  waitFor,
  warn,
  writeJson,
} from './lib.mjs';

const flags = parseArgs(process.argv.slice(2));

async function stopProcess(pid) {
  if (!pidAlive(pid)) return { killed: false, forced: false };
  let forced = false;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return { killed: false, forced: false };
  }
  try {
    await waitFor(() => !pidAlive(pid), {
      timeoutMs: 6_000,
      intervalMs: 150,
      label: `o PID ${String(pid)} sair`,
    });
  } catch {
    forced = true;
    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        process.kill(pid, 'SIGKILL');
      }
    } catch {
      // Sem permissão ou já saiu.
    }
    await waitFor(() => !pidAlive(pid), {
      timeoutMs: 4_000,
      intervalMs: 150,
      label: `o PID ${String(pid)} sair à força`,
    }).catch(() => undefined);
  }
  return { killed: true, forced };
}

async function main() {
  const input = typeof flags.run === 'string' ? flags.run : 'latest';
  let loaded;
  try {
    loaded = loadRun(input);
  } catch (error) {
    say(`Nada a encerrar: ${error.message}`);
    return;
  }
  const { runId, state } = loaded;

  const stop = await stopProcess(state.pid);

  let portReleased = true;
  try {
    await waitFor(
      () => {
        const owners = portOwners(state.port);
        if (owners === null) return false;
        return !owners.includes(state.pid);
      },
      { timeoutMs: 6_000, intervalMs: 150, label: `a porta ${String(state.port)} ser liberada` },
    );
  } catch {
    portReleased = false;
  }

  let dataRemoved = false;
  let dataError = null;
  if (pidAlive(state.pid)) {
    dataError = `o PID ${String(state.pid)} continua vivo; a pasta ${state.dataDir} foi mantida`;
  } else {
    try {
      removeDirSafe(state.dataDir);
      dataRemoved = !existsSync(state.dataDir);
    } catch (error) {
      dataError = error.message;
    }
  }

  const summary = {
    runId,
    cleanedAt: new Date().toISOString(),
    pid: state.pid,
    port: state.port,
    url: state.url,
    processKilled: stop.killed,
    processForced: stop.forced,
    processStillAlive: pidAlive(state.pid),
    portReleased,
    dataDir: state.dataDir,
    dataRemoved,
    dataError,
    evidencePreservedAt: state.evidenceRoot,
    evidencePreserved: existsSync(state.evidenceRoot),
  };
  writeJson(path.join(state.evidenceRoot, 'cleanup.json'), summary);

  say(`Encerramento da execução ${runId}:`);
  say(
    `  PID ${String(state.pid)}: ${stop.killed ? (stop.forced ? 'encerrado à força' : 'encerrado') : 'já não estava rodando'}`,
  );
  say(`  porta ${String(state.port)}: ${portReleased ? 'liberada' : 'AINDA OCUPADA'}`);
  say(`  dados temporários: ${dataRemoved ? 'removidos' : 'MANTIDOS'} (${state.dataDir})`);
  say(`  evidências: ${path.relative(REPO_ROOT, state.evidenceRoot)} (preservadas)`);
  if (dataError !== null) warn(`  aviso: ${dataError}`);

  if (!pidAlive(state.pid) && portReleased) {
    try {
      unlinkSync(statePathOf(runId));
    } catch {
      // Já saiu.
    }
    say('Pronto. A prova continua em ' + path.relative(REPO_ROOT, state.evidenceRoot) + '.');
  } else {
    warn('A instância não foi encerrada por inteiro; o estado ficou para uma nova tentativa.');
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  warn(`Falha ao encerrar: ${error.message}`);
  process.exitCode = 1;
}
