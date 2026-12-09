import { chromium } from 'playwright';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assert, distInfo, loadRun, parseArgs, pidAlive, say, warn, writeJson } from '../lib.mjs';
import { api, apiExpect, relative } from './common.mjs';
import { forgetSecrets, knownSecrets, maskPage, maskText, sessionFile } from './ia-comum.mjs';

const FLOWS = {
  ia: () => import('./ia.mjs'),
  'ia-pedidos': () => import('./ia-pedidos.mjs'),
  'ia-atividade': () => import('./ia-atividade.mjs'),
  'ia-bloqueio': () => import('./ia-bloqueio.mjs'),
  'ia-revogar': () => import('./ia-revogar.mjs'),
  'ia-ctrlk': () => import('./ia-ctrlk.mjs'),
  'ia-telas': () => import('./ia-telas.mjs'),
};

const flags = parseArgs(process.argv.slice(2));

async function main() {
  if (flags.limpar === true) {
    const removed = forgetSecrets();
    say(`Token e sessões da IA apagados do temporário: ${removed.length} arquivo(s).`);
    return;
  }
  const flowName = typeof flags.flow === 'string' ? flags.flow : '';
  if (!Object.hasOwn(FLOWS, flowName)) {
    say(`Fluxos da IA conectada: ${Object.keys(FLOWS).join(', ')}`);
    throw new Error(`Fluxo "${flowName}" não existe.`);
  }
  const { runId, state } = loadRun(typeof flags.run === 'string' ? flags.run : 'latest');
  assert(state.phase === 'ready', `A execução ${runId} não chegou a "ready".`);
  assert(pidAlive(state.pid), `O PID ${String(state.pid)} não está vivo.`);
  const currentDist = distInfo();
  assert(
    currentDist !== null &&
      state.dist !== null &&
      currentDist.mtimeMs === state.dist.mtimeMs &&
      currentDist.size === state.dist.size,
    'apps/web/dist mudou depois do launch; suba outra instância.',
  );

  const module = await FLOWS[flowName]();
  const flowDir = path.join(state.evidenceRoot, flowName);
  mkdirSync(flowDir, { recursive: true });
  const storage = sessionFile(runId);

  const browser = await chromium.launch({ channel: 'chrome', headless: flags.headed !== true });
  const context = await browser.newContext({
    baseURL: state.url,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    ...(existsSync(storage) ? { storageState: storage } : {}),
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const cspViolations = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    consoleErrors.push({ text, url: message.location().url ?? '' });
    if (/content security policy|refused to (load|apply|execute|connect)/iu.test(text)) {
      cspViolations.push(text);
    }
  });
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  const startedAt = new Date().toISOString();
  let outcome = null;
  let failure = null;
  try {
    outcome = await module.run({
      page,
      context,
      state,
      runId,
      flowDir,
      api,
      apiExpect,
      log: (...parts) => say(`  ${parts.join(' ')}`),
    });
    assert(pageErrors.length === 0, `erros de JavaScript na página: ${pageErrors.join(' | ')}`);
    assert(cspViolations.length === 0, `violações de CSP: ${cspViolations.join(' | ')}`);
    const allowed = module.allowedConsoleErrors ?? [];
    const unexpected = consoleErrors.filter(
      (entry) => !allowed.some((pattern) => entry.text.includes(pattern)),
    );
    assert(
      unexpected.length === 0,
      `erros no console: ${unexpected.map((entry) => entry.text).join(' | ')}`,
    );
  } catch (error) {
    failure = error;
    try {
      await maskPage(page);
      await page.screenshot({ path: path.join(flowDir, 'falha.png'), fullPage: true });
      const aria = await page.locator('body').ariaSnapshot();
      writeFileSync(
        path.join(flowDir, 'falha.aria.txt'),
        `${maskText(aria, knownSecrets())}\n`,
        'utf8',
      );
    } catch {}
  } finally {
    try {
      await context.storageState({ path: storage });
    } catch {}
    await context.close();
    await browser.close();
  }

  const summary = {
    runId,
    flow: flowName,
    description: module.description,
    passed: failure === null,
    startedAt,
    finishedAt: new Date().toISOString(),
    url: state.url,
    artifacts: outcome?.artifacts ?? [],
    result: outcome?.summary ?? null,
    consoleErrors,
    consoleErrorsAllowed: (module.allowedConsoleErrors ?? []).length,
    pageErrors,
    cspViolations,
    failure: failure === null ? null : { message: failure.message },
  };
  writeJson(
    path.join(flowDir, 'summary.json'),
    JSON.parse(maskText(JSON.stringify(summary), knownSecrets())),
  );
  if (failure === null) {
    say(`Fluxo "${flowName}" PASSOU (${runId}).`);
    if (outcome?.summary !== undefined) say(`  resultado: ${JSON.stringify(outcome.summary)}`);
    say(`  resumo: ${relative(path.join(flowDir, 'summary.json'))}`);
  } else {
    warn(`Fluxo "${flowName}" FALHOU (${runId}): ${failure.message}`);
    warn(`  resumo: ${relative(path.join(flowDir, 'summary.json'))}`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  warn(`Falha ao dirigir: ${error.message}`);
  process.exitCode = 1;
}
