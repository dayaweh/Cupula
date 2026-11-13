import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { call, cleanup, createHarness, HOST, tempDir } from './test-helpers.ts';
import type { Harness } from './test-helpers.ts';

afterEach(cleanup);

const INDEX = '<!doctype html><title>Cúpula de teste</title><div id="root"></div>';
const SECRET = 'SEGREDO-FORA-DO-DIST';
const CSP_START = "default-src 'self'; script-src 'self';";

/** `dist` de teste dentro de uma pasta que também tem um arquivo que não pode vazar. */
function withDist(): Harness & { outside: string } {
  const outside = tempDir('cupula-web-');
  const dist = path.join(outside, 'dist');
  mkdirSync(path.join(dist, 'assets'), { recursive: true });
  mkdirSync(path.join(dist, '.oculto'), { recursive: true });
  writeFileSync(path.join(dist, 'index.html'), INDEX);
  writeFileSync(path.join(dist, 'assets', 'app-abc123.js'), 'console.log("app")');
  writeFileSync(path.join(dist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(path.join(dist, '.oculto', 'env.txt'), SECRET);
  writeFileSync(path.join(outside, 'segredo.txt'), SECRET);
  writeFileSync(path.join(outside, 'package.json'), `{"name":"${SECRET}"}`);
  return { ...createHarness({ webDist: dist }), outside };
}

describe('estáticos', () => {
  it('/ e rotas do aplicativo devolvem o index.html, com os cabeçalhos de segurança', async () => {
    const { app } = withDist();
    for (const target of ['/', '/rota-do-app', '/financas/contas/123', '/index.html']) {
      const response = await call(app, target);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('no-cache');
      expect(response.headers.get('content-security-policy')).toContain(CSP_START);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(await response.text()).toBe(INDEX);
    }
  });

  it('serve os arquivos do dist com o tipo certo', async () => {
    const { app } = withDist();
    const script = await call(app, '/assets/app-abc123.js');
    expect(script.status).toBe(200);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(script.headers.get('cache-control')).toContain('immutable');
    expect(script.headers.get('content-security-policy')).toContain(CSP_START);
    expect(await script.text()).toBe('console.log("app")');

    const icon = await call(app, '/favicon.svg');
    expect(icon.headers.get('content-type')).toBe('image/svg+xml');
    expect(icon.headers.get('cache-control')).toBe('no-cache');
  });

  it('arquivo que não existe dá 404 em vez do index.html', async () => {
    const { app } = withDist();
    const response = await call(app, '/assets/nao-existe.js');
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain('root');
  });

  it.each([
    ['/%2e%2e/%2e%2e/package.json'],
    ['/%2e%2e/package.json'],
    ['/../package.json'],
    ['/../segredo.txt'],
    ['/..%2fsegredo.txt'],
    ['/..%2Fsegredo.txt'],
    ['/%2e%2e%2fsegredo.txt'],
    ['/..%5csegredo.txt'],
    ['/..\\segredo.txt'],
    ['/assets/..%2f..%2fsegredo.txt'],
    ['/assets/%2e%2e/%2e%2e/segredo.txt'],
    ['/assets/..%5c..%5csegredo.txt'],
    ['/assets/....//....//segredo.txt'],
    ['/%252e%252e/segredo.txt'],
    ['//segredo.txt'],
    ['/assets/app-abc123.js/../../../segredo.txt'],
    ['/.oculto/env.txt'],
    ['/%2eoculto/env.txt'],
    ['/segredo.txt%00.js'],
  ])('%s não vaza arquivo de fora do dist', async (target) => {
    const { app } = withDist();
    const response = await call(app, target);
    const body = await response.text();
    expect(body).not.toContain(SECRET);
    expect([200, 404]).toContain(response.status);
    if (response.status === 200) {
      expect(body).toBe(INDEX);
    }
  });

  it('caminho absoluto ou com unidade do Windows não sai do dist', async () => {
    const { app, outside } = withDist();
    const absolute = path.join(outside, 'segredo.txt').replaceAll('\\', '/');
    for (const target of [`/${absolute}`, `/${encodeURIComponent(absolute)}`]) {
      const response = await call(app, target);
      expect(await response.text()).not.toContain(SECRET);
    }
  });

  it('a API nunca cai no index.html', async () => {
    const { app } = withDist();
    for (const target of ['/api', '/api/', '/api/v1', '/api/v1/nao-existe']) {
      const response = await call(app, target);
      expect(response.status).toBe(401);
      expect(response.headers.get('content-type')).toContain('application/json');
    }
  });

  it('sem dist, a raiz avisa em texto que o front não foi compilado', async () => {
    const { app } = createHarness();
    const root = await call(app, '/');
    expect(root.status).toBe(200);
    expect(root.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(root.headers.get('content-security-policy')).toContain(CSP_START);
    expect(await root.text()).toContain('não foi compilado');
    expect((await call(app, '/rota-do-app')).status).toBe(404);
  });

  it('estático só atende GET e HEAD', async () => {
    const { app } = withDist();
    const head = await app.request(`http://${HOST}/`, { method: 'HEAD', headers: { Host: HOST } });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect((await call(app, '/', { method: 'POST' })).status).toBe(404);
    expect((await call(app, '/', { method: 'POST', headers: { Origin: null } })).status).toBe(403);
  });
});
