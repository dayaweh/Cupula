/**
 * Guarda de rede dos testes — contrato da fase 3 (6.9): **nenhum teste fala com a internet**.
 *
 * Este arquivo é registrado em `setupFiles` dos projetos `node` e `web` do Vitest (ver
 * `vitest.config.ts`). Ao ser importado, ele instala a guarda; não é preciso chamar nada nos testes.
 *
 * Regra: só `127.0.0.1`, `localhost` e `::1` podem ser acessados (o servidor falso e os testes de
 * servidor usam porta 0 em loopback). Qualquer outro host falha com mensagem clara dizendo qual
 * host foi tentado, antes de qualquer socket/DNS. URLs relativas (mesma origem do ambiente de
 * teste) e esquemas sem rede (`data:`, `blob:`) passam.
 *
 * A guarda cobre `fetch`, `dns.promises`, o `connect` de `net.Socket` (o funil de qualquer socket
 * TCP, inclusive `http`/`https`/`net`) e, quando o runner deixa, os objetos CJS de `node:dns`,
 * `node:http`, `node:https` e `node:net`. Importações ESM de módulos embutidos são namespaces
 * somente leitura no Node; por isso o fallback no protótipo do socket é o que garante o bloqueio
 * mesmo quando a troca da função exportada não é possível.
 *
 * O falso do Google (`google-fake-server.ts`) é a única forma de exercitar OAuth/Calendar nos
 * testes.
 */

import * as dns from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import * as net from 'node:net';

const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const GUARD_TAG = 'guarda de rede dos testes';

interface GuardPatch {
  target: object;
  key: string;
  previous: unknown;
}

const patches: GuardPatch[] = [];
let installed = false;

function normalizeHost(hostname: string): string {
  const lower = hostname.trim().toLowerCase();
  const withoutBrackets = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
  return withoutBrackets.endsWith('.') ? withoutBrackets.slice(0, -1) : withoutBrackets;
}

/** `true` para loopback (127.0.0.1, localhost, ::1). Exportado para os testes do guard. */
export function isAllowedHost(hostname: string): boolean {
  return ALLOWED_HOSTS.has(normalizeHost(hostname));
}

/**
 * Falha com mensagem clara quando o host não é loopback. Host vazio (socket de arquivo) passa.
 * Exportado para o teste do guard verificar a política sem tocar na rede.
 */
export function assertAllowedHost(hostname: string, context = 'requisição'): void {
  if (hostname.trim().length === 0) return;
  if (isAllowedHost(hostname)) return;
  throw new Error(
    `${GUARD_TAG}: ${context} tentou o host "${hostname}", que não é loopback. ` +
      'Nenhum teste acessa a internet: use o servidor falso em 127.0.0.1 (test-support/google-fake-server.ts).',
  );
}

/** Verdadeiro depois que o setup instalou a guarda (o teste do guard afirma isso). */
export function isNetworkGuardInstalled(): boolean {
  return installed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tryPatch(target: object, key: string, value: unknown): boolean {
  const previous: unknown = Reflect.get(target, key);
  let applied = false;
  try {
    applied = Reflect.set(target, key, value);
  } catch {
    applied = false;
  }
  if (!applied) return false;
  patches.push({ target, key, previous });
  return true;
}

/** Objetos mutáveis de um módulo embutido: o namespace ESM e o objeto CJS padrão, se houver. */
function moduleTargets(moduleNamespace: object): object[] {
  const targets: object[] = [moduleNamespace];
  const fallback: unknown = Reflect.get(moduleNamespace, 'default');
  if (isRecord(fallback)) targets.push(fallback);
  return targets;
}

function patchFunction(
  targets: readonly object[],
  name: string,
  wrap: (original: unknown) => unknown,
): boolean {
  for (const target of targets) {
    const original: unknown = Reflect.get(target, name);
    if (typeof original !== 'function') continue;
    if (tryPatch(target, name, wrap(original))) return true;
  }
  return false;
}

function hostOfUrlLike(value: unknown): string | null {
  if (typeof value === 'string') {
    try {
      return new URL(value).hostname;
    } catch {
      // Caminho de socket de arquivo (`net.connect('/run/x.sock')`) ou URL relativa.
      return null;
    }
  }
  if (value instanceof URL) return value.hostname;
  return null;
}

function hostOfConnectionTarget(target: unknown, extra?: unknown): string | null {
  const fromUrl = hostOfUrlLike(target);
  if (fromUrl !== null) return fromUrl;
  if (isRecord(target)) {
    const host = target['hostname'] ?? target['host'];
    if (typeof host === 'string') return host;
    // Sem host: socket de arquivo ou o padrão do Node (localhost) — não sai da máquina.
    return null;
  }
  if (typeof target === 'number') {
    if (typeof extra === 'string') return extra;
    if (isRecord(extra)) return hostOfConnectionTarget(extra);
    return 'localhost';
  }
  return null;
}

function guardNetworkCall(
  context: string,
  original: unknown,
  hostOfArgs: (args: unknown[]) => string | null,
): unknown {
  if (typeof original !== 'function') return original;
  return function guarded(this: unknown, ...args: unknown[]): unknown {
    const host = hostOfArgs(args);
    if (host !== null) assertAllowedHost(host, context);
    const result: unknown = Reflect.apply(original, this, args);
    return result;
  };
}

function guardDnsFunction(context: string, original: unknown): unknown {
  return guardNetworkCall(context, original, (args) => {
    const [first] = args;
    return typeof first === 'string' ? first : null;
  });
}

function installFetchGuard(): void {
  const original = globalThis.fetch;
  if (typeof original !== 'function') return;
  const guarded = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      // URL relativa: mesma origem do ambiente de teste, sem host externo.
      return original(input, init);
    }
    if (url.protocol === 'data:' || url.protocol === 'blob:') {
      return original(input, init);
    }
    assertAllowedHost(url.hostname, `fetch ${url.href}`);
    return original(input, init);
  };
  if (!tryPatch(globalThis, 'fetch', guarded)) {
    throw new Error(`${GUARD_TAG}: não foi possível instalar a guarda no fetch global`);
  }
}

const DNS_FUNCTIONS = [
  'lookup',
  'lookupService',
  'resolve',
  'resolve4',
  'resolve6',
  'resolveAny',
  'resolveCname',
  'resolveMx',
  'resolveNaptr',
  'resolveNs',
  'resolvePtr',
  'resolveSoa',
  'resolveSrv',
  'resolveTxt',
  'reverse',
] as const;

function installDnsGuard(): void {
  const targets = moduleTargets(dns);
  for (const name of DNS_FUNCTIONS) {
    const context = `dns.${name}`;
    patchFunction(targets, name, (original) => guardDnsFunction(context, original));
  }
  // `dns.promises` é um objeto comum (mutável); é o caminho mais usado por código moderno.
  const promises: unknown = Reflect.get(dns, 'promises');
  if (isRecord(promises)) {
    for (const name of DNS_FUNCTIONS) {
      const context = `dns.promises.${name}`;
      patchFunction([promises], name, (original) => guardDnsFunction(context, original));
    }
  }
}

function installHttpGuard(): void {
  for (const [module, label] of [
    [http, 'http'],
    [https, 'https'],
  ] as const) {
    const targets = moduleTargets(module);
    for (const name of ['request', 'get'] as const) {
      const context = `${label}.${name}`;
      patchFunction(targets, name, (original) =>
        guardNetworkCall(context, original, (args) => {
          const [first, second] = args;
          return hostOfConnectionTarget(first, second);
        }),
      );
    }
  }

  const netTargets = moduleTargets(net);
  for (const name of ['connect', 'createConnection'] as const) {
    const context = `net.${name}`;
    patchFunction(netTargets, name, (original) =>
      guardNetworkCall(context, original, (args) => {
        const [first, second] = args;
        return hostOfConnectionTarget(first, second);
      }),
    );
  }

  // Qualquer socket TCP passa por aqui — inclusive quando a função exportada do módulo não pode
  // ser trocada (namespace ESM somente leitura). O objeto `Socket` e seu protótipo são mutáveis.
  const socket: unknown = Reflect.get(net, 'Socket');
  if (typeof socket === 'function') {
    const prototype: unknown = Reflect.get(socket, 'prototype');
    if (isRecord(prototype)) {
      const original: unknown = Reflect.get(prototype, 'connect');
      if (typeof original === 'function') {
        tryPatch(
          prototype,
          'connect',
          guardNetworkCall('net.Socket.connect', original, (args) => {
            const [first, second] = args;
            return hostOfConnectionTarget(first, second);
          }),
        );
      }
    }
  }
}

/** Instala a guarda. Idempotente: o `setupFiles` chama uma vez por worker. */
export function installNetworkGuard(): void {
  if (installed) return;
  installed = true;
  installFetchGuard();
  installDnsGuard();
  installHttpGuard();
}

/** Desfaz as trocas (usado só por quem precisa testar a própria guarda). */
export function uninstallNetworkGuard(): void {
  for (const patch of patches.splice(0).reverse()) {
    Reflect.set(patch.target, patch.key, patch.previous);
  }
  installed = false;
}

installNetworkGuard();
