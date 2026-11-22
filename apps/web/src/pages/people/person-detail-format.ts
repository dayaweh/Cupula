import type {
  CalendarPalette,
  PersonBirthday,
  PersonInteractionKind,
  EventSummary,
} from '@cupula/contracts';
import type { MessageKey, Translate } from '@cupula/i18n';
import { formatMonthDay, monthDay } from './people-format.ts';

export const INTERACTION_KIND_LABEL_KEY = {
  call: 'people.interactions.kindCall',
  message: 'people.interactions.kindMessage',
  meeting: 'people.interactions.kindMeeting',
  email: 'people.interactions.kindEmail',
  other: 'people.interactions.kindOther',
} as const satisfies Record<PersonInteractionKind, MessageKey>;

export const CIRCLE_PALETTE_LABEL_KEY = {
  blue: 'projetos.palette.blue',
  amber: 'projetos.palette.amber',
  orange: 'projetos.palette.orange',
  green: 'projetos.palette.green',
  violet: 'projetos.palette.violet',
  red: 'projetos.palette.red',
  teal: 'projetos.palette.teal',
  magenta: 'projetos.palette.magenta',
} as const satisfies Record<CalendarPalette, MessageKey>;

export const CIRCLE_PALETTE_OPTIONS = [
  'blue',
  'amber',
  'orange',
  'green',
  'violet',
  'red',
  'teal',
  'magenta',
] as const satisfies readonly CalendarPalette[];

export function interactionKindLabel(t: Translate, kind: PersonInteractionKind): string {
  return t(INTERACTION_KIND_LABEL_KEY[kind]);
}

export function circlePaletteLabel(t: Translate, palette: CalendarPalette): string {
  return t(CIRCLE_PALETTE_LABEL_KEY[palette]);
}

export function formatBirthday(birthday: PersonBirthday | null): string {
  if (birthday === null) return '';
  const day = formatMonthDay(monthDay(birthday.month, birthday.day));
  return birthday.year === null || birthday.year === undefined ? day : `${day} de ${birthday.year}`;
}

export function formatDay(day: string): string {
  const [year, month, date] = day.split('-');
  if (year === undefined || month === undefined || date === undefined) return day;
  return `${date}/${month}/${year}`;
}

export function formatTimestampDay(instant: number): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(instant));
}

export function formatEventWhen(event: EventSummary): string {
  if (event.allDay) {
    const lastDay = event.endDate ?? event.startDate;
    const start = event.startDate ?? formatTimestampDay(event.startAt);
    if (lastDay === null || lastDay === event.startDate) {
      return formatDay(start);
    }
    return `${formatDay(start)} – ${formatDay(lastDay)}`;
  }
  const date = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(event.startAt));
  const time = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(event.startAt));
  return `${date}, ${time}`;
}

export function personInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toLocaleUpperCase('pt-BR');
}
