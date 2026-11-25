import type { DreamRevisit } from '@cupula/contracts';
import { addDays, formatDay } from '../calendar-time.ts';

const INTERVAL_DAYS: Record<Exclude<DreamRevisit, 'off'>, number> = {
  monthly: 30,
  quarterly: 90,
};

export function revisitDueDay(
  lastVisitAt: number | null,
  interval: DreamRevisit,
  timeZone: string,
): string | null {
  if (lastVisitAt === null || interval === 'off') {
    return null;
  }
  const day = formatDay(lastVisitAt, timeZone);
  return addDays(day, INTERVAL_DAYS[interval]);
}
