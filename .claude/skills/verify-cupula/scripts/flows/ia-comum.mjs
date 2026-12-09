import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT } from '../lib.mjs';
import { relative } from './common.mjs';

export const NOTE_TITLE = 'Receita de pão de fermentação QA';
export const NOTE_MARKER = 'QA-PAO-77';
export const TASK_A = 'Regar as plantas da varanda QA';
export const TASK_B = 'Trocar o filtro do ar QA';
export const CLIENT_NAME = 'Claude Code QA';
export const TOKEN_MASK = 'cmcp_…';

export function scratchDir() {
  const fromEnv = process.env.CUPULA_QA_SCRATCH?.trim() ?? '';
  const dir = fromEnv === '' ? path.join(os.tmpdir(), 'cupula-verify-ia') : fromEnv;
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function tokenFile() {
  return path.join(scratchDir(), 'cupula-token.txt');
}

export function sessionFile(runId) {
  return path.join(scratchDir(), `sessao-${runId}.json`);
}

export function knownSecrets() {
  const file = tokenFile();
  if (!existsSync(file)) return [];
  const token = readFileSync(file, 'utf8').trim();
  return token === '' ? [] : [token];
}

export function forgetSecrets() {
  const dir = scratchDir();
  const removed = [];
  for (const name of readdirSync(dir)) {
    if (name === 'cupula-token.txt' || /^sessao-.+\.json$/u.test(name)) {
      rmSync(path.join(dir, name), { force: true });
      removed.push(name);
    }
  }
  return removed;
}

export function readToken() {
  const file = tokenFile();
  if (!existsSync(file)) throw new Error('Arquivo do token não existe; rode o fluxo "ia" antes.');
  return readFileSync(file, 'utf8').trim();
}

export function maskText(text, secrets = []) {
  let out = String(text);
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) out = out.split(secret).join(TOKEN_MASK);
  }
  out = out.replace(/cmcp_[A-Za-z0-9_-]{4,}/gu, TOKEN_MASK);
  out = out.replace(/[A-Za-z]:\\{1,2}Users\\{1,2}[^"'<\n]*/gu, '<caminho>');
  out = out.replace(/\/(?:Users|home)\/[^"'<\n]*/gu, '<caminho>');
  return out;
}

export function maskDeep(value, secrets = []) {
  if (typeof value === 'string') return maskText(value, secrets);
  if (Array.isArray(value)) return value.map((item) => maskDeep(item, secrets));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, maskDeep(item, secrets)]),
    );
  }
  return value;
}

export async function maskPage(page) {
  await page.evaluate((mask) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const value = node.nodeValue ?? '';
      const next = value
        .replace(/cmcp_[A-Za-z0-9_-]{4,}/gu, mask)
        .replace(/[A-Za-z]:\\{1,2}Users\\{1,2}[^"'<\n]*/gu, '<caminho>');
      if (next !== value) node.nodeValue = next;
    }
  }, TOKEN_MASK);
}

export async function captureMasked(page, directory, name, secrets = [], fullPage = false) {
  mkdirSync(directory, { recursive: true });
  await maskPage(page);
  const png = path.join(directory, `${name}.png`);
  const aria = path.join(directory, `${name}.aria.txt`);
  await page.screenshot({ path: png, fullPage });
  const snapshot = await page.locator('body').ariaSnapshot();
  const clean = maskText(snapshot, secrets);
  if (/cmcp_[A-Za-z0-9_-]{4,}|Users\\/u.test(clean)) {
    throw new Error('A árvore ARIA ainda tem token ou caminho pessoal.');
  }
  writeFileSync(aria, `${clean}\n`, 'utf8');
  return [relative(png), relative(aria)];
}

export function saveJsonMasked(directory, name, value, secrets = []) {
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `${name}.json`);
  writeFileSync(file, `${maskText(JSON.stringify(value, null, 2), secrets)}\n`, 'utf8');
  return relative(file);
}

export function callBridge(state, messages, options = {}) {
  const env = { ...process.env };
  delete env.CUPULA_MCP_TOKEN;
  delete env.CUPULA_MCP_TOKEN_FILE;
  env.CUPULA_MCP_TOKEN_FILE = options.tokenFile ?? tokenFile();
  env.CUPULA_MCP_URL = options.url ?? `http://127.0.0.1:${String(state.port)}/mcp`;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(REPO_ROOT, 'scripts', 'mcp-ponte.ts')], {
      cwd: REPO_ROOT,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('A ponte não terminou em 60 s.'));
    }, 60_000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const responses = stdout
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return { linhaCrua: line };
          }
        });
      resolve({ code, responses, stderr: maskText(stderr) });
    });
    for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
    child.stdin.end();
  });
}

export function rpc(id, method, params) {
  return params === undefined
    ? { jsonrpc: '2.0', id, method }
    : { jsonrpc: '2.0', id, method, params };
}

export const INITIALIZE = rpc(1, 'initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'qa-fase-11', version: '0.0.0' },
});

export function toolCall(id, name, args) {
  return rpc(id, 'tools/call', { name, arguments: args });
}

export function toolText(response) {
  const content = response?.result?.content;
  if (!Array.isArray(content)) return '';
  return content.map((item) => (typeof item?.text === 'string' ? item.text : '')).join('\n');
}

export async function findTask(api, page, title) {
  const response = await api(page, 'GET', '/api/v1/tasks?limit=100');
  const items = response.body?.items ?? [];
  return items.find((item) => item.title === title) ?? null;
}

export async function assertNoSideScroll(page, where) {
  const size = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (size.scrollWidth > size.innerWidth) {
    throw new Error(`${where} rola para o lado: ${size.scrollWidth} > ${size.innerWidth}`);
  }
  return size;
}

export async function focusInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (el === null || el === document.body) return { tag: 'body' };
    const labelled = el.getAttribute('aria-labelledby');
    const labelText =
      el.getAttribute('aria-label') ??
      (labelled === null ? null : document.getElementById(labelled)?.textContent) ??
      (el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : null) ??
      el.textContent?.slice(0, 60) ??
      '';
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role'),
      type: el.getAttribute('type'),
      label: labelText,
      insideDialog: el.closest('[role="dialog"],[role="alertdialog"]') !== null,
    };
  });
}
