const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isoWeekNumber(day: string): number {
  const match = DAY_KEY.exec(day);
  if (match === null) return 0;
  const [, year, month, date] = match;
  const target = new Date(Date.UTC(Number(year), Number(month) - 1, Number(date)));
  const offset = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - offset + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstOffset = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstOffset + 3);
  const days = Math.round((target.getTime() - firstThursday.getTime()) / 86_400_000);
  return 1 + Math.floor(days / 7);
}
