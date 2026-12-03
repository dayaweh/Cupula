import { afterEach, beforeEach, vi } from 'vitest';
import { FIXED_NOW } from './clock.ts';

function freezeAtFixedNow(): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(FIXED_NOW);
}

function startAdvancingClock(): void {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(FIXED_NOW);
}

freezeAtFixedNow();

beforeEach(startAdvancingClock);

afterEach(() => {
  vi.useRealTimers();
  freezeAtFixedNow();
});
