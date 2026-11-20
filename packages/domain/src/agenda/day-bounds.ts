import { addDays, dayStartMs } from '../calendar-time.ts';

export interface DayBounds {
  readonly start: number;
  readonly end: number;
}

export function createDayBounds(timeZone: string): (day: string) => DayBounds {
  const days = new Map<string, DayBounds>();
  return (day) => {
    const cached = days.get(day);
    if (cached !== undefined) {
      return cached;
    }
    const bounds: DayBounds = {
      start: dayStartMs(day, timeZone),
      end: dayStartMs(addDays(day, 1), timeZone),
    };
    days.set(day, bounds);
    return bounds;
  };
}
