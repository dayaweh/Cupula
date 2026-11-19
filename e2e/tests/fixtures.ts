import { expect, test as base } from '@playwright/test';
import { ensureTestVault } from './helpers.ts';

/**
 * O que a página fez de errado durante um teste. A ideia é que qualquer prova de tela volte
 * com estas listas vazias: sem erro de console, sem violação de CSP, sem requisição para
 * fora da origem canônica.
 */
export interface PageHealth {
  consoleErrors: string[];
  pageErrors: string[];
  cspViolations: string[];
  foreignRequests: string[];
}

interface HealthFixtures {
  /** Hosts aceitos além de `cupula.localhost` (o teste do redirecionamento usa 127.0.0.1). */
  externalHosts: string[];
  pageHealth: PageHealth;
}

const CANONICAL_HOST = 'cupula.localhost';

/**
 * Cofre de teste: criado uma vez, antes de a página abrir, por todo spec que não seja o do
 * primeiro acesso.
 *
 * O `01-primeiro-acesso.spec.ts` é o único que precisa do cofre **não inicializado** (ele
 * fotografa e exercita a tela de boas-vindas) e é o primeiro arquivo dos projetos `desktop` e
 * `mobile` — a ordem dos arquivos é a do Playwright, e `01` vem antes de tudo. Por isso ele é a
 * exceção explícita aqui, e não um caso especial em cada spec: quando a suíte inteira roda, o
 * `01` cria o cofre pela tela; quando só um spec de Finanças roda, este fixture o cria pela API
 * (mesma senha), e as chamadas seguintes não fazem nada.
 */
const FIRST_ACCESS_SPEC = '01-primeiro-acesso.spec.ts';

export const test = base.extend<HealthFixtures>({
  externalHosts: [[], { option: true }],
  // Sobrescreve o `page` padrão para o cofre existir antes de qualquer navegação: sem isso,
  // cada spec que roda sozinho teria de repetir o `ensureTestVault` no `beforeEach`.
  page: async ({ page }, use, testInfo) => {
    if (!testInfo.file.endsWith(FIRST_ACCESS_SPEC)) await ensureTestVault(page);
    await use(page);
  },
  pageHealth: async ({ page, externalHosts }, use) => {
    const health: PageHealth = {
      consoleErrors: [],
      pageErrors: [],
      cspViolations: [],
      foreignRequests: [],
    };
    const allowedHosts = new Set([CANONICAL_HOST, ...externalHosts]);

    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const text = message.text();
      health.consoleErrors.push(text);
      if (/content security policy|refused to (load|apply|execute|connect)/i.test(text)) {
        health.cspViolations.push(text);
      }
    });
    page.on('pageerror', (error) => {
      health.pageErrors.push(error.message);
    });
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
      if (!allowedHosts.has(url.hostname)) health.foreignRequests.push(request.url());
    });

    await use(health);

    expect(health.pageErrors, 'erros de JavaScript na página').toEqual([]);
    expect(health.cspViolations, 'violações de CSP').toEqual([]);
    expect(health.consoleErrors, 'erros no console').toEqual([]);
    expect(health.foreignRequests, 'requisições para fora de cupula.localhost').toEqual([]);
  },
});

export { expect };
