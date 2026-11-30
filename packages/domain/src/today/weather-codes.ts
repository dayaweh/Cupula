import type { WeatherCondition } from '@cupula/contracts';

const RANGES: readonly {
  readonly from: number;
  readonly to: number;
  readonly condition: WeatherCondition;
}[] = [
  { from: 0, to: 0, condition: 'clear' },
  { from: 1, to: 2, condition: 'partly_cloudy' },
  { from: 3, to: 3, condition: 'cloudy' },
  { from: 45, to: 48, condition: 'fog' },
  { from: 51, to: 57, condition: 'drizzle' },
  { from: 61, to: 67, condition: 'rain' },
  { from: 71, to: 77, condition: 'snow' },
  { from: 80, to: 82, condition: 'showers' },
  { from: 85, to: 86, condition: 'snow' },
  { from: 95, to: 99, condition: 'thunderstorm' },
];

export function weatherConditionFromCode(code: number): WeatherCondition {
  for (const range of RANGES) {
    if (code >= range.from && code <= range.to) {
      return range.condition;
    }
  }
  return 'cloudy';
}
