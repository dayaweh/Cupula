const DAY_LONG_FORMATS = new Map<string, Intl.DateTimeFormat>();

export function dayInstant(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year ?? 2000, (month ?? 1) - 1, date ?? 1, 12);
}

export function longDay(day: string, timeZone: string): string {
  let formatter = DAY_LONG_FORMATS.get(timeZone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('pt-BR', {
        timeZone,
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      formatter = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'UTC',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    }
    DAY_LONG_FORMATS.set(timeZone, formatter);
  }
  return formatter.format(new Date(dayInstant(day)));
}

export function plusDays(day: string, days: number): string {
  return new Date(dayInstant(day) + days * 24 * 60 * 60 * 1_000).toISOString().slice(0, 10);
}
