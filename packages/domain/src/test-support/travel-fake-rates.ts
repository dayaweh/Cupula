import { ExternalError } from '../external/http.ts';
import type { TravelRateClient, TravelRatePoint } from '../external/types.ts';

export type FakeRateCall =
  | { readonly method: 'daily'; readonly pair: string; readonly days: number }
  | { readonly method: 'on'; readonly pair: string; readonly day: string };

export const FAKE_RATES: readonly TravelRatePoint[] = Object.freeze([
  { day: '2026-11-21', rateScaled: 612_000_000, source: 'awesomeapi' },
  { day: '2026-11-20', rateScaled: 610_000_000, source: 'awesomeapi' },
  { day: '2026-11-19', rateScaled: 605_000_000, source: 'awesomeapi' },
]);

export interface FakeTravelRateClientOptions {
  readonly points?: readonly TravelRatePoint[] | undefined;
  readonly fail?: 'network' | 'timeout' | undefined;
}

export interface FakeTravelRateClient {
  readonly client: TravelRateClient;
  readonly calls: FakeRateCall[];
  readonly callCount: () => number;
  readonly reset: () => void;
}

export function createFakeTravelRateClient(
  options: FakeTravelRateClientOptions = {},
): FakeTravelRateClient {
  const calls: FakeRateCall[] = [];
  const points = options.points ?? FAKE_RATES;

  function failure(): Promise<never> | null {
    return options.fail === undefined ? null : Promise.reject(new ExternalError(options.fail));
  }

  const client: TravelRateClient = {
    daily(pair, days) {
      calls.push({ method: 'daily', pair, days });
      return failure() ?? Promise.resolve(points.slice(0, days));
    },
    on(pair, day) {
      calls.push({ method: 'on', pair, day });
      return failure() ?? Promise.resolve(points.find((point) => point.day === day) ?? null);
    },
  };

  return {
    client,
    calls,
    callCount: () => calls.length,
    reset: () => {
      calls.length = 0;
    },
  };
}
