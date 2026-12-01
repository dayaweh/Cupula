import { expect, test as base } from '@playwright/test';
import { ensureTestVault } from './helpers.ts';

export interface PageHealth {
  consoleErrors: string[];
  pageErrors: string[];
  cspViolations: string[];
  foreignRequests: string[];
}

interface HealthFixtures {
  externalHosts: string[];
  pageHealth: PageHealth;
}

const CANONICAL_HOST = 'cupula.localhost';

const FIRST_ACCESS_SPEC = '01-primeiro-acesso.spec.ts';

export const test = base.extend<HealthFixtures>({
  externalHosts: [[], { option: true }],
  page: async ({ page }, use, testInfo) => {
    const baseURL = testInfo.project.use.baseURL;
    if (typeof baseURL === 'string' && baseURL !== '') {
      process.env.CUPULA_E2E_ORIGIN = baseURL;
    }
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
