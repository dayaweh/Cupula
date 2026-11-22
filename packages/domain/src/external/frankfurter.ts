import { LIMITS } from '@cupula/contracts';
import { ExternalError, EXTERNAL_HOSTS, fetchJson } from './http.ts';
import {
  addDays,
  assertDay,
  assertPair,
  assertWindowDays,
  isRealDay,
  isRecord,
  scaledFromDecimal,
} from './parse.ts';
import type { TravelRateClient, TravelRatePoint } from './types.ts';

const HOST = EXTERNAL_HOSTS.frankfurter;
const MAX_BYTES = 64 * 1_024;

export interface FrankfurterRateDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
  readonly today?: (() => string) | undefined;
}

function todayOf(deps: FrankfurterRateDeps): string {
  const day = deps.today?.() ?? new Date().toISOString().slice(0, 10);
  return assertDay(day);
}

function rateOf(rates: unknown): number | null {
  if (!isRecord(rates)) {
    return null;
  }
  return scaledFromDecimal(rates['BRL']);
}

export function createFrankfurterRateClient(deps: FrankfurterRateDeps = {}): TravelRateClient {
  const http = { fetch: deps.fetch, timeoutMs: deps.timeoutMs };

  async function daily(pair: string, days: number): Promise<TravelRatePoint[]> {
    const { base } = assertPair(pair);
    assertWindowDays(days, LIMITS.travelRatesWindowDays);
    const end = todayOf(deps);
    const start = addDays(end, -(days - 1));
    const json = await fetchJson(http, {
      host: HOST,
      path: start === end ? `/v1/${end}` : `/v1/${start}..${end}`,
      query: { base, symbols: 'BRL' },
      maxBytes: MAX_BYTES,
    });
    if (!isRecord(json)) {
      throw new ExternalError('network');
    }
    const byDay = json['rates'];
    if (!isRecord(byDay)) {
      throw new ExternalError('network');
    }
    const points: TravelRatePoint[] = [];
    for (const [day, rates] of Object.entries(byDay)) {
      if (!isRealDay(day)) {
        continue;
      }
      const rateScaled = rateOf(rates);
      if (rateScaled === null) {
        continue;
      }
      points.push({ day, rateScaled, source: 'frankfurter' });
    }
    points.sort((left, right) => (left.day < right.day ? -1 : left.day > right.day ? 1 : 0));
    return points;
  }

  return {
    daily,

    async on(pair: string, day: string): Promise<TravelRatePoint | null> {
      const { base } = assertPair(pair);
      assertDay(day);
      const json = await fetchJson(http, {
        host: HOST,
        path: `/v1/${day}`,
        query: { base, symbols: 'BRL' },
        maxBytes: MAX_BYTES,
      });
      if (!isRecord(json)) {
        throw new ExternalError('network');
      }
      const rateScaled = rateOf(json['rates']);
      if (rateScaled === null) {
        throw new ExternalError('network');
      }
      const reported = json['date'];
      const rateDay = typeof reported === 'string' && isRealDay(reported) ? reported : day;
      return { day: rateDay, rateScaled, source: 'frankfurter' };
    },
  };
}
