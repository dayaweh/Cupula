// Gera (e confere) o hash de CSP do `<style>` que o FullCalendar 6.1.22 injeta.
//
// Spike P1 da fase 2 (`docs/seguranca/fase-2-spike-csp.md`). O FullCalendar 6 não publica
// CSS: ele cria **um** elemento `<style data-fullcalendar>` (sem texto) e insere as regras
// por `sheet.insertRule`. O navegador confere a CSP no texto do elemento — que é vazio —,
// então o hash que autoriza o calendário é o SHA-256 da string vazia, e não o do CSS.
// Este script mede exatamente isso a partir dos pacotes instalados:
//
//   node scripts/calendar-csp-hashes.mjs            # mede e mostra o texto final da CSP
//   node scripts/calendar-csp-hashes.mjs --per-package
//   node scripts/calendar-csp-hashes.mjs --check    # falha se `security.ts` divergir
//
// Ao subir a versão do FullCalendar, rode de novo e atualize `CALENDAR_STYLE_HASH` em
// `apps/server/src/security.ts` (o teste S14 também quebra quando o hash não bate).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SECURITY_FILE = join(ROOT, 'apps', 'server', 'src', 'security.ts');
const SELF = fileURLToPath(import.meta.url);

/** Pacotes usados pelo app (`apps/web/src/pages/calendar/fullcalendar-adapter.tsx`). */
const PACKAGES = {
  daygrid: '@fullcalendar/daygrid',
  timegrid: '@fullcalendar/timegrid',
  list: '@fullcalendar/list',
  interaction: '@fullcalendar/interaction',
};
const ALL = ['daygrid', 'timegrid', 'list', 'interaction'];
const VIEW = {
  daygrid: 'dayGridMonth',
  timegrid: 'timeGridWeek',
  list: 'listMonth',
  interaction: 'dayGridMonth',
};

const EMPTY_TEXT_HASH = 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';

function sha256Base64(text) {
  return `sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}`;
}

/** Monta um calendário de verdade no jsdom e lê a folha de estilo que o FullCalendar criou. */
async function measure(names) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const globals = {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    Element: window.Element,
    Node: window.Node,
    getComputedStyle: window.getComputedStyle.bind(window),
    MutationObserver: window.MutationObserver,
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }

  const { Calendar } = await import('@fullcalendar/core');
  const plugins = [];
  for (const name of names) {
    plugins.push((await import(PACKAGES[name])).default);
  }
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const calendar = new Calendar(container, {
    plugins,
    initialView: VIEW[names[0]],
    initialDate: '2026-11-15',
  });
  calendar.render();

  const styleEl = window.document.querySelector('style[data-fullcalendar]');
  if (styleEl === null) throw new Error('O FullCalendar não injetou o <style> esperado.');
  const sheet = styleEl.sheet;
  if (sheet === null) throw new Error('O jsdom não criou a folha de estilo do FullCalendar.');

  const text = styleEl.textContent;
  const rules = [...sheet.cssRules].map((rule) => rule.cssText);
  const result = {
    packages: names,
    styleElements: window.document.querySelectorAll('style').length,
    textLength: text.length,
    textHash: sha256Base64(text),
    ruleCount: rules.length,
    rulesHash: sha256Base64(rules.join('\n')),
    rulesWithVariable: rules.filter((rule) => rule.includes('var(--fc-')).length,
    rulesWithHexColor: rules.filter((rule) => /#[0-9a-f]{3,8}\b/i.test(rule)).length,
    rulesWithDataUrl: rules.filter((rule) => rule.includes('data:')).length,
  };

  calendar.destroy();
  // Segunda montagem no mesmo documento: o elemento é reaproveitado, sem duplicar regras.
  const again = new Calendar(container, {
    plugins,
    initialView: VIEW[names[0]],
    initialDate: '2026-11-15',
  });
  again.render();
  const remounted = window.document.querySelector('style[data-fullcalendar]');
  result.ruleCountAfterRemount = remounted?.sheet?.cssRules.length ?? -1;
  result.styleElementsAfterRemount = window.document.querySelectorAll('style').length;
  again.destroy();
  dom.window.close();
  return result;
}

/** Roda cada conjunto num processo próprio: o estado do FullCalendar é de módulo. */
function perPackage() {
  const rows = [];
  for (const name of ALL) {
    const names = name === 'daygrid' ? ['daygrid'] : ['daygrid', name];
    const child = spawnSync(process.execPath, [SELF, '--only', names.join(',')], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    if (child.status !== 0) throw new Error(`Falha ao medir ${name}: ${child.stderr}`);
    rows.push(JSON.parse(child.stdout));
  }
  return rows;
}

async function main() {
  const args = process.argv.slice(2);
  const onlyIndex = args.indexOf('--only');
  if (onlyIndex >= 0) {
    // Modo interno: uma medição só, em JSON, para o processo pai.
    const names = (args[onlyIndex + 1] ?? '').split(',').filter(Boolean);
    process.stdout.write(`${JSON.stringify(await measure(names))}\n`);
    return;
  }

  const result = await measure(ALL);
  const lines = [];
  for (const row of args.includes('--per-package') ? perPackage() : []) {
    lines.push(
      `  ${row.packages.join('+').padEnd(26)} regras=${String(row.ruleCount).padStart(3)} ` +
        `var(--fc-)=${String(row.rulesWithVariable).padStart(3)} ` +
        `cor literal=${row.rulesWithHexColor} data:=${row.rulesWithDataUrl}`,
    );
  }

  const cspDirective = `style-src 'self' '${result.textHash}'; style-src-attr 'unsafe-inline';`;
  process.stdout.write(
    [
      'Spike P1 — FullCalendar 6.1.22 e CSP',
      '',
      `elementos <style> injetados: ${result.styleElements}`,
      `texto do <style> (caracteres): ${result.textLength}`,
      `hash do texto (o que vai na CSP): ${result.textHash}`,
      `regras na folha (CSSOM): ${result.ruleCount}`,
      `hash do texto das regras (estabilidade): ${result.rulesHash}`,
      `regras com var(--fc-): ${result.rulesWithVariable}`,
      `regras com cor literal: ${result.rulesWithHexColor}`,
      `regras com data: (fonte de ícones): ${result.rulesWithDataUrl}`,
      `regras depois de remontar: ${result.ruleCountAfterRemount}`,
      ...(lines.length > 0 ? ['', 'por pacote (todos com daygrid, que é a base):', ...lines] : []),
      '',
      `texto final: ${cspDirective}`,
      '',
    ].join('\n'),
  );

  if (result.textHash !== EMPTY_TEXT_HASH) {
    process.exitCode = 1;
    process.stderr.write(
      `O texto do <style> deixou de ser vazio (${result.textLength} caracteres). ` +
        'A CSP precisa do hash do texto, não do hash do vazio: recalcule.\n',
    );
    return;
  }

  if (args.includes('--check')) {
    const security = readFileSync(SECURITY_FILE, 'utf8');
    if (!security.includes(result.textHash)) {
      process.exitCode = 1;
      process.stderr.write(`O hash ${result.textHash} não está em apps/server/src/security.ts.\n`);
      return;
    }
    process.stdout.write('security.ts confere com o FullCalendar instalado.\n');
  }
}

await main();
