/**
 * Dirige a instância já subida e conferida pelo doctor, executa UM fluxo mapeado e grava a
 * evidência em `.claude/skills/verify-cupula/evidence/<run>/<fluxo>/`.
 *
 * O navegador é o Chrome do Playwright que o repositório já instala (`@playwright/test` +
 * `playwright`); nenhuma dependência nova. O fechamento de processos é do `cleanup.mjs`.
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  REPO_ROOT,
  assert,
  distInfo,
  httpRequest,
  loadRun,
  parseArgs,
  parseJson,
  pidAlive,
  say,
  warn,
  writeJson,
} from './lib.mjs';
import { api, apiExpect, relative } from './flows/common.mjs';

const FLOWS = {
  acesso: () => import('./flows/acesso.mjs'),
  notas: () => import('./flows/notas.mjs'),
  calendario: () => import('./flows/calendario.mjs'),
  metas: () => import('./flows/metas.mjs'),
  financas: () => import('./flows/financas.mjs'),
  projetos: () => import('./flows/projetos.mjs'),
  'projetos-detalhe': () => import('./flows/projetos-detalhe.mjs'),
  'projetos-fim': () => import('./flows/projetos-fim.mjs'),
  'projetos-bloco': () => import('./flows/projetos-bloco.mjs'),
  'projetos-papeis': () => import('./flows/projetos-papeis.mjs'),
  'projetos-360': () => import('./flows/projetos-360.mjs'),
  'projetos-escuro': () => import('./flows/projetos-escuro.mjs'),
};

const flags = parseArgs(process.argv.slice(2));

async function listFlows() {
  say('Fluxos de verificação disponíveis:');
  for (const [name, load] of Object.entries(FLOWS)) {
    const module = await load();
    say(`  ${name.padEnd(12)} ${module.description}`);
  }
  say('');
  say('Uso: node .claude/skills/verify-cupula/scripts/drive.mjs --run <id> --flow <nome>');
}

async function main() {
  if (flags.list === true) {
    await listFlows();
    return;
  }

  const flowName = typeof flags.flow === 'string' ? flags.flow : '';
  if (!Object.hasOwn(FLOWS, flowName)) {
    await listFlows();
    throw new Error(`Fluxo "${flowName}" não existe. Escolha um da lista acima.`);
  }

  const { runId, state } = loadRun(typeof flags.run === 'string' ? flags.run : 'latest');
  assert(
    state.phase === 'ready',
    `A execução ${runId} não chegou a "ready" (fase ${String(state.phase)}). Rode launch de novo.`,
  );
  assert(
    pidAlive(state.pid),
    `O PID ${String(state.pid)} não está vivo. Rode doctor e, se falhar, cleanup + launch.`,
  );

  const status = parseJson(
    (await httpRequest(state.port, 'GET', '/api/v1/status', { headers: { Origin: state.url } }))
      .body,
  );
  assert(
    status !== null && typeof status.state === 'string',
    'A instância não responde /api/v1/status; rode doctor antes de dirigir.',
  );

  const currentDist = distInfo();
  const distChanged =
    currentDist === null ||
    state.dist === null ||
    currentDist.mtimeMs !== state.dist.mtimeMs ||
    currentDist.size !== state.dist.size;
  assert(
    !distChanged,
    'apps/web/dist mudou depois do launch (outro processo pode estar regravando o build). ' +
      'Encerre com cleanup e suba outra instância para a evidência ser de um build só.',
  );

  const load = FLOWS[flowName];
  const module = await load();
  const flowDir = path.join(state.evidenceRoot, flowName);
  mkdirSync(flowDir, { recursive: true });

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: flags.headed !== true,
  });
  const context = await browser.newContext({
    baseURL: state.url,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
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
      const failedPng = path.join(flowDir, 'falha.png');
      await page.screenshot({ path: failedPng, fullPage: true });
      const aria = await page.locator('body').ariaSnapshot();
      writeFileSync(path.join(flowDir, 'falha.aria.txt'), `${aria}\n`, 'utf8');
    } catch {
      // A página pode ter morrido; o erro original é o que importa.
    }
  } finally {
    await context.close();
    await browser.close();
  }

  const finishedAt = new Date().toISOString();
  const summary = {
    runId,
    flow: flowName,
    description: module.description,
    passed: failure === null,
    startedAt,
    finishedAt,
    url: state.url,
    dataDir: state.dataDir,
    artifacts: outcome?.artifacts ?? [],
    result: outcome?.summary ?? null,
    consoleErrors,
    consoleErrorsAllowed: (module.allowedConsoleErrors ?? []).length,
    pageErrors,
    cspViolations,
    failure:
      failure === null
        ? null
        : {
            message: failure.message,
            stack: typeof failure.stack === 'string' ? failure.stack : null,
          },
  };
  writeJson(path.join(flowDir, 'summary.json'), summary);

  if (failure === null) {
    say(`Fluxo "${flowName}" PASSOU (${runId}).`);
    if (outcome?.summary !== undefined) say(`  resultado: ${JSON.stringify(outcome.summary)}`);
    for (const artifact of summary.artifacts) say(`  evidência: ${artifact}`);
    say(`  resumo: ${relative(path.join(flowDir, 'summary.json'))}`);
    say('');
    say(
      `Encerre quando a prova estiver conferida: node .claude/skills/verify-cupula/scripts/cleanup.mjs --run ${runId}`,
    );
  } else {
    warn(`Fluxo "${flowName}" FALHOU (${runId}): ${failure.message}`);
    warn(`  resumo: ${relative(path.join(flowDir, 'summary.json'))}`);
    if (summary.artifacts.length > 0) {
      warn('  artefatos capturados antes da falha:');
      for (const artifact of summary.artifacts) warn(`    ${artifact}`);
    }
    warn(`  falha: ${relative(path.join(flowDir, 'falha.png'))} (quando a página ainda respondia)`);
    warn(
      `Rode cleanup.mjs --run ${runId} mesmo assim; tentativas quebradas não podem deixar processo nem porta.`,
    );
    warn(`Diretório do repositório: ${REPO_ROOT}`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  warn(`Falha ao dirigir: ${error.message}`);
  process.exitCode = 1;
}
