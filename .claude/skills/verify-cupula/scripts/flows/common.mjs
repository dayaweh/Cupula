import { expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PASSWORD, REPO_ROOT, assert } from '../lib.mjs';

export async function api(page, method, apiPath, body) {
  const result = await page.evaluate(
    async ({ method: httpMethod, target, payload, withBody }) => {
      const headers = { 'X-Cupula-Request': '1' };
      const init = { method: httpMethod, headers, credentials: 'same-origin' };
      if (withBody) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(payload);
      }
      const response = await fetch(target, init);
      const text = await response.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      return {
        status: response.status,
        body: json === null ? { texto: text } : json,
      };
    },
    { method, target: apiPath, payload: body, withBody: body !== undefined },
  );
  return result;
}

export async function apiExpect(page, method, apiPath, expected, body) {
  const response = await api(page, method, apiPath, body);
  assert(
    response.status === expected,
    `${method} ${apiPath} devolveu ${String(response.status)}, esperava ${String(expected)}: ` +
      JSON.stringify(response.body),
  );
  return response;
}

export async function ensureVault(page, state) {
  await page.goto(`${state.url}/`, { waitUntil: 'domcontentloaded' });
  const status = await apiExpect(page, 'GET', '/api/v1/status', 200);
  assert(
    typeof status.body.state === 'string',
    'GET /api/v1/status sem campo state; a instância não parece ser a Cúpula.',
  );
  if (status.body.state === 'uninitialized') {
    await apiExpect(page, 'POST', '/api/v1/auth/setup', 200, { password: PASSWORD });
  }
  const after = await apiExpect(page, 'GET', '/api/v1/status', 200);
  if (after.body.authenticated !== true) {
    await apiExpect(page, 'POST', '/api/v1/auth/login', 200, { password: PASSWORD });
  }
  const signed = await apiExpect(page, 'GET', '/api/v1/status', 200);
  assert(
    signed.body.authenticated === true,
    'A sessão não abriu: o cofre existe mas o cookie não foi aceito.',
  );
  await page.goto(`${state.url}/`, { waitUntil: 'domcontentloaded' });
  await expect(
    page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/u }),
  ).toBeVisible();
  return signed.body;
}

export async function expectHome(page) {
  await expect(
    page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/u }),
  ).toBeVisible();
  await expect(page.getByText(/^Hoje é /u)).toBeVisible();
}

export async function capture(page, directory, name) {
  mkdirSync(directory, { recursive: true });
  const png = path.join(directory, `${name}.png`);
  const aria = path.join(directory, `${name}.aria.txt`);
  await page.screenshot({ path: png, fullPage: true });
  const snapshot = await page.locator('body').ariaSnapshot();
  writeFileSync(aria, `${snapshot}\n`, 'utf8');
  return [relative(png), relative(aria)];
}

export function saveApi(directory, name, request, response) {
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `${name}.json`);
  writeFileSync(file, `${JSON.stringify({ request, response }, null, 2)}\n`, 'utf8');
  return relative(file);
}

export function relative(file) {
  return path.relative(REPO_ROOT, file).split(path.sep).join('/');
}

export function findItemBy(body, field, value) {
  if (body === null || typeof body !== 'object') return null;
  const items = body.items;
  if (!Array.isArray(items)) return null;
  for (const item of items) {
    if (item !== null && typeof item === 'object' && item[field] === value) return item;
  }
  return null;
}
