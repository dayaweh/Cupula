const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

export function isDayKey(day: string): boolean {
  const match = DAY_KEY.exec(day);
  if (match === null) return false;
  const [, year, month, date] = match;
  const instant = Date.UTC(Number(year), Number(month) - 1, Number(date));
  return new Date(instant).toISOString().slice(0, 10) === day;
}

export function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00.000Z`).getUTCDay();
}

export function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, (date ?? 1) + days))
    .toISOString()
    .slice(0, 10);
}

export function isMonday(day: string): boolean {
  return isDayKey(day) && weekdayOf(day) === 1;
}

export function weekStartOf(day: string): string {
  const weekday = weekdayOf(day);
  return shiftDay(day, -((weekday + 6) % 7));
}

export function weekEndOf(weekStart: string): string {
  return shiftDay(weekStart, 6);
}

export function weekNumber(weekStart: string): number {
  const weekday = weekdayOf(weekStart);
  const thursday = shiftDay(weekStart, weekday === 0 ? -3 : 4 - weekday);
  const year = Number(thursday.slice(0, 4));
  const first = `${String(year).padStart(4, '0')}-01-01`;
  const days = Math.round(
    (Date.parse(`${thursday}T00:00:00.000Z`) - Date.parse(`${first}T00:00:00.000Z`)) / 86_400_000,
  );
  return Math.floor(days / 7) + 1;
}

export function weekRangeLabel(weekStart: string): string {
  const end = weekEndOf(weekStart);
  const [startYear, startMonth, startDate] = weekStart.split('-');
  const [endYear, endMonth, endDate] = end.split('-');
  const startName = MONTHS[Number(startMonth) - 1] ?? '';
  const endName = MONTHS[Number(endMonth) - 1] ?? '';
  const startDay = Number(startDate);
  const endDay = Number(endDate);
  if (startYear === endYear && startMonth === endMonth) {
    return `${startDay} a ${endDay} de ${endName} de ${endYear}`;
  }
  if (startYear === endYear) {
    return `${startDay} de ${startName} a ${endDay} de ${endName} de ${endYear}`;
  }
  return `${startDay} de ${startName} de ${startYear} a ${endDay} de ${endName} de ${endYear}`;
}

export function monthNameOf(day: string): string {
  return MONTHS[Number(day.slice(5, 7)) - 1] ?? '';
}
