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

export function isAllowedHost(hostname: string): boolean {
  return ALLOWED_HOSTS.has(normalizeHost(hostname));
}

export function assertAllowedHost(hostname: string, context = 'requisição'): void {
  if (hostname.trim().length === 0) return;
  if (isAllowedHost(hostname)) return;
  throw new Error(
    `${GUARD_TAG}: ${context} tentou o host "${hostname}", que não é loopback. ` +
      'Nenhum teste acessa a internet: use o servidor falso em 127.0.0.1 (test-support/google-fake-server.ts).',
  );
}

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

export function installNetworkGuard(): void {
  if (installed) return;
  installed = true;
  installFetchGuard();
  installDnsGuard();
  installHttpGuard();
}

export function uninstallNetworkGuard(): void {
  for (const patch of patches.splice(0).reverse()) {
    Reflect.set(patch.target, patch.key, patch.previous);
  }
  installed = false;
}

installNetworkGuard();
