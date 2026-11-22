import type {
  TravelChecklist,
  TravelReservationType,
  TravelStatus,
  TravelStop,
} from '@cupula/contracts';
import { travelCurrencyInfo, TRAVEL_CURRENCIES } from '@cupula/contracts';
import type { MessageKey, Translate } from '@cupula/i18n';
import { parseBrl } from '../finance/money-input.ts';

export type TravelStatusTone = 'neutral' | 'area' | 'info' | 'success' | 'warning' | 'danger';

export const TRAVEL_STATUS_LABEL_KEY = {
  dream: 'travel.status.dream',
  planning: 'travel.status.planning',
  booked: 'travel.status.booked',
  ongoing: 'travel.status.ongoing',
  done: 'travel.status.done',
  cancelled: 'travel.status.cancelled',
} as const satisfies Record<TravelStatus, MessageKey>;

export const TRAVEL_STATUS_TONE = {
  dream: 'area',
  planning: 'info',
  booked: 'success',
  ongoing: 'warning',
  done: 'neutral',
  cancelled: 'danger',
} as const satisfies Record<TravelStatus, TravelStatusTone>;

export const RESERVATION_TYPE_LABEL_KEY = {
  flight: 'travel.reservationTypes.flight',
  stay: 'travel.reservationTypes.stay',
  car: 'travel.reservationTypes.car',
  train: 'travel.reservationTypes.train',
  tour: 'travel.reservationTypes.tour',
  restaurant: 'travel.reservationTypes.restaurant',
  other: 'travel.reservationTypes.otherKind',
} as const satisfies Record<TravelReservationType, MessageKey>;

export const TRAVEL_CURRENCY_OPTIONS = TRAVEL_CURRENCIES.map((currency) => currency.code);

export function travelStatusLabel(t: Translate, status: TravelStatus): string {
  return t(TRAVEL_STATUS_LABEL_KEY[status]);
}

export function reservationTypeLabel(t: Translate, type: TravelReservationType): string {
  return t(RESERVATION_TYPE_LABEL_KEY[type]);
}

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function dayParts(day: string): DayParts | null {
  const [year, month, date] = day.split('-').map(Number);
  if (
    year === undefined ||
    month === undefined ||
    date === undefined ||
    Number.isNaN(year) ||
    Number.isNaN(month) ||
    Number.isNaN(date)
  ) {
    return null;
  }
  return { year, month, day: date };
}

const MONTH_SHORT = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });
const DAY_LONG = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const DAY_WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' });

function monthShort(month: number): string {
  return MONTH_SHORT.format(new Date(Date.UTC(2026, month - 1, 15))).replace('.', '');
}

function dayNoon(day: string): Date {
  const parts = dayParts(day);
  if (parts === null) return new Date(Number.NaN);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12));
}

export function formatTripDay(day: string): string {
  const parts = dayParts(day);
  if (parts === null) return day;
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${String(parts.year).padStart(4, '0')}`;
}

export function formatDayShort(day: string): string {
  const parts = dayParts(day);
  if (parts === null) return day;
  return `${parts.day} ${monthShort(parts.month)} ${parts.year}`;
}

export function formatDayLong(day: string): string {
  const parts = dayParts(day);
  if (parts === null) return day;
  return DAY_LONG.format(Date.UTC(parts.year, parts.month - 1, parts.day, 12));
}

export function formatDayWeekday(day: string): string {
  const parts = dayParts(day);
  if (parts === null) return day;
  return DAY_WEEKDAY.format(Date.UTC(parts.year, parts.month - 1, parts.day, 12));
}

export function formatTripRange(startDay: string | null, endDay: string | null): string | null {
  if (startDay === null || endDay === null) return null;
  const start = dayParts(startDay);
  const end = dayParts(endDay);
  if (start === null || end === null) return null;
  if (startDay === endDay) return formatDayShort(startDay);
  if (start.year === end.year && start.month === end.month) {
    return `${start.day}–${end.day} ${monthShort(end.month)} ${end.year}`;
  }
  if (start.year === end.year) {
    return `${start.day} ${monthShort(start.month)} – ${end.day} ${monthShort(end.month)} ${end.year}`;
  }
  return `${formatDayShort(startDay)} – ${formatDayShort(endDay)}`;
}

export function tripDayCount(startDay: string | null, endDay: string | null): number {
  if (startDay === null || endDay === null) return 0;
  const distance = dayNoon(endDay).getTime() - dayNoon(startDay).getTime();
  if (Number.isNaN(distance) || distance < 0) return 0;
  return Math.round(distance / 86_400_000) + 1;
}

export interface TripDestination {
  readonly city: string;
  readonly country: string;
}

export function tripDestination(stops: readonly TravelStop[]): TripDestination | null {
  const first = [...stops].sort((a, b) => a.position - b.position)[0];
  if (first === undefined) return null;
  return { city: first.city, country: first.country };
}

export function formatTravelAmount(amountMinor: number, currency: string): string {
  const info = travelCurrencyInfo(currency);
  if (info === undefined) return `${amountMinor} ${currency}`;
  return `${info.symbol} ${travelAmountText(amountMinor, currency)}`;
}

export function travelAmountText(amountMinor: number, currency: string): string {
  const minorUnits = travelCurrencyInfo(currency)?.minorUnits ?? 2;
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: minorUnits,
  }).format(amountMinor / 10 ** minorUnits);
}

export function travelAmountMinorFromText(text: string, currency: string): number | null {
  const cents = parseBrl(text);
  if (cents === null) return null;
  const minorUnits = travelCurrencyInfo(currency)?.minorUnits ?? 2;
  if (minorUnits === 0) return cents % 100 === 0 ? cents / 100 : null;
  return cents;
}

export function travelYears(today = new Date()): number[] {
  const current = today.getFullYear();
  return Array.from({ length: 8 }, (_, index) => current + 3 - index);
}

export function formatRate(rateScaled: number): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 8,
  }).format(rateScaled / 100_000_000);
}

const ZONED_CLOCK = new Map<string, Intl.DateTimeFormat>();

function zonedClockFormat(timeZone: string): Intl.DateTimeFormat {
  const cached = ZONED_CLOCK.get(timeZone);
  if (cached !== undefined) return cached;
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  ZONED_CLOCK.set(timeZone, format);
  return format;
}

export function formatZonedClock(instant: number, timeZone: string): string {
  return zonedClockFormat(timeZone).format(new Date(instant));
}

export function formatZonedDay(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

export interface ChecklistProgress {
  readonly name: string;
  readonly checkedCount: number;
  readonly itemCount: number;
}

export function checklistProgress(
  checklists: readonly TravelChecklist[],
): ChecklistProgress | null {
  const chosen = checklists.find((item) => item.name === 'Mala') ?? checklists[0];
  if (chosen === undefined) return null;
  return {
    name: chosen.name,
    checkedCount: chosen.checkedCount,
    itemCount: chosen.itemCount,
  };
}
