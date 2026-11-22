import { LIMITS } from '@cupula/contracts';
import { ExternalError, EXTERNAL_HOSTS, fetchJson } from './http.ts';
import {
  assertDay,
  assertPair,
  assertWindowDays,
  isRealDay,
  isRecord,
  scaledFromDecimal,
} from './parse.ts';
import type { TravelRateClient, TravelRatePoint } from './types.ts';

const HOST = EXTERNAL_HOSTS.awesomeapi;
const MAX_BYTES = 64 * 1_024;

export interface AwesomeApiRateDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

function dayOf(item: Record<string, unknown>): string | null {
  const createdAt = item['create_date'];
  if (typeof createdAt === 'string') {
    const day = createdAt.slice(0, 10);
    if (isRealDay(day)) {
      return day;
    }
  }
  const timestamp = item['timestamp'];
  if (typeof timestamp === 'string' || typeof timestamp === 'number') {
    const seconds = Number(timestamp);
    if (Number.isFinite(seconds) && seconds > 0) {
      return new Date(seconds * 1_000).toISOString().slice(0, 10);
    }
  }
  return null;
}

function parseSeries(json: unknown): TravelRatePoint[] {
  if (!Array.isArray(json)) {
    throw new ExternalError('network');
  }
  const points: TravelRatePoint[] = [];
  const seen = new Set<string>();
  for (const item of json) {
    if (!isRecord(item)) {
      continue;
    }
    const rateScaled = scaledFromDecimal(item['bid']);
    const day = dayOf(item);
    if (rateScaled === null || day === null || seen.has(day)) {
      continue;
    }
    seen.add(day);
    points.push({ day, rateScaled, source: 'awesomeapi' });
  }
  return points;
}

export function createAwesomeApiRateClient(deps: AwesomeApiRateDeps = {}): TravelRateClient {
  const http = { fetch: deps.fetch, timeoutMs: deps.timeoutMs };

  async function daily(pair: string, days: number): Promise<TravelRatePoint[]> {
    assertPair(pair);
    assertWindowDays(days, LIMITS.travelRatesWindowDays);
    const json = await fetchJson(http, {
      host: HOST,
      path: `/json/daily/${pair}/${days}`,
      maxBytes: MAX_BYTES,
    });
    return parseSeries(json);
  }

  return {
    daily,

    async on(pair: string, day: string): Promise<TravelRatePoint | null> {
      assertPair(pair);
      assertDay(day);
      const points = await daily(pair, LIMITS.travelRatesWindowDays);
      return points.find((point) => point.day === day) ?? null;
    },
  };
}
