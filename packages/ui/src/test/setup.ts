import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { installToastHold } from './toast-hold.ts';

configure({ asyncUtilTimeout: 5000 });

let stopToastHold: () => void = () => undefined;

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

export const systemDark = {
  value: false,
  listeners: new Set<() => void>(),
  set(next: boolean): void {
    this.value = next;
    for (const listener of this.listeners) listener();
  },
};

beforeEach(() => {
  stopToastHold = installToastHold();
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
  stopToastHold();
  stopToastHold = () => undefined;
  cleanup();
  window.localStorage.clear();
  systemDark.value = false;
  systemDark.listeners.clear();
  for (const name of ['data-theme', 'data-density', 'data-theme-transition']) {
    document.documentElement.removeAttribute(name);
  }
  vi.unstubAllGlobals();
});
