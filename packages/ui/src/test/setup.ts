import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// O jsdom não traz estas APIs de navegador, usadas pelo Radix e pelo cmdk.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

/** matchMedia controlável: os testes de tema trocam `systemDark.value` e disparam a mudança. */
export const systemDark = {
  value: false,
  listeners: new Set<() => void>(),
  set(next: boolean): void {
    this.value = next;
    for (const listener of this.listeners) listener();
  },
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return query.includes('prefers-color-scheme: dark') ? systemDark.value : false;
    },
    addEventListener: (_type: string, listener: () => void) => {
      systemDark.listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      systemDark.listeners.delete(listener);
    },
  }));
  vi.stubGlobal('scrollTo', () => undefined);
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => undefined;
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  systemDark.value = false;
  systemDark.listeners.clear();
  for (const name of ['data-theme', 'data-density', 'data-theme-transition']) {
    document.documentElement.removeAttribute(name);
  }
  vi.unstubAllGlobals();
});
