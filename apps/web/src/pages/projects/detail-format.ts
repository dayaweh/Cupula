import type {
  CalendarPalette,
  ProjectDetail,
  ProjectMilestone,
  ProjectPriority,
} from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import type { AreaId } from '@cupula/ui';

/**
 * Formatos da página de detalhe do projeto (contrato da fase 6, seções 2.2, 2.5 e 7.4).
 *
 * As datas chegam como `AAAA-MM-DD` local e são formatadas sem passar pelo fuso da máquina.
 * As paletas do contrato viram `data-area` sobre os tokens do design system, nunca hex livre.
 * As chaves de rótulo ficam num bloco próprio (`projetos.detail.*`) para não depender do
 * bloco da pista D2, que é dona do quadro, da lista e do arquivo.
 */

export const DETAIL_AREA_BY_PALETTE = {
  blue: 'calendar',
  amber: 'notes',
  orange: 'goals',
  green: 'finance',
  violet: 'projects',
  red: 'people',
  teal: 'travel',
  magenta: 'dreams',
} as const satisfies Record<CalendarPalette, AreaId>;

export const DETAIL_PRIORITY_KEY = {
  none: 'calendar.tasks.priority.none',
  low: 'calendar.tasks.priority.low',
  medium: 'calendar.tasks.priority.medium',
  high: 'calendar.tasks.priority.high',
} as const satisfies Record<ProjectPriority, MessageKey>;

export const DETAIL_PRIORITY_ORDER = ['none', 'low', 'medium', 'high'] as const;
export const DETAIL_PRIORITY_VALUES = ['low', 'medium', 'high'] as const;

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `2026-11-19` → `19/11/2026`; texto devolvido como veio quando não é dia. */
export function formatDetailDay(day: string): string {
  const match = DAY_PATTERN.exec(day);
  if (match === null) return day;
  const [, year, month, date] = match;
  if (year === undefined || month === undefined || date === undefined) return day;
  return `${date}/${month}/${year}`;
}

/** Dia real do calendário (`2026-02-30` é recusado), como o contrato da 6.1 exige. */
export function isValidDetailDay(day: string): boolean {
  const match = DAY_PATTERN.exec(day);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, date, 12));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === date
  );
}

/** Soma dias a uma chave `AAAA-MM-DD` (aritmética de calendário, sem fuso). */
export function addDetailDays(day: string, days: number): string {
  const match = DAY_PATTERN.exec(day);
  if (match === null) return day;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  return new Date(Date.UTC(year, month - 1, date + days, 12)).toISOString().slice(0, 10);
}

const dayKeyFormatters = new Map<string, Intl.DateTimeFormat>();

function dayKeyFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = dayKeyFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  dayKeyFormatters.set(timeZone, formatter);
  return formatter;
}

/** O dia local (`AAAA-MM-DD`) de um instante no fuso do usuário. */
export function detailDayKeyOf(instant: number, timeZone: string): string {
  return dayKeyFormatter(timeZone).format(new Date(instant));
}

const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();

function wallClockAsUtc(instant: number, timeZone: string): number {
  let formatter = wallClockFormatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    wallClockFormatters.set(timeZone, formatter);
  }
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(instant))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return Date.UTC(
    parts['year'] ?? 0,
    (parts['month'] ?? 1) - 1,
    parts['day'] ?? 1,
    parts['hour'] ?? 0,
    parts['minute'] ?? 0,
    parts['second'] ?? 0,
  );
}

/** Meia-noite local do dia, em UTC ms (duas passadas acertam o deslocamento e o DST). */
export function detailDayStartOf(day: string, timeZone: string): number {
  const match = DAY_PATTERN.exec(day);
  if (match === null) return Number.NaN;
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = target - wallClockAsUtc(guess, timeZone);
    if (offset === 0) break;
    guess += offset;
  }
  return guess;
}

/** Janela máxima do feed da agenda: 62 dias (2.7). */
export const DETAIL_AGENDA_DAYS = 62;

/** Um prazo futuro do projeto: o prazo final ou um marco, para a aba Agenda. */
export interface ProjectDeadline {
  readonly key: string;
  readonly kind: 'deadline' | 'milestone';
  readonly title: string;
  readonly day: string;
  readonly milestoneId: string | null;
}

/**
 * Próximos prazos do projeto a partir de hoje, em ordem de dia: o prazo final e cada marco.
 * Marco já passado fica de fora; o prazo atrasado continua na lista porque ainda importa.
 */
export function upcomingDeadlines(
  project: Pick<ProjectDetail, 'dueDay' | 'milestones'>,
  today: string,
): ProjectDeadline[] {
  const items: ProjectDeadline[] = [];
  if (project.dueDay !== null && project.dueDay >= today) {
    items.push({
      key: 'deadline',
      kind: 'deadline',
      title: '',
      day: project.dueDay,
      milestoneId: null,
    });
  }
  for (const milestone of project.milestones) {
    if (milestone.day < today) continue;
    items.push(milestoneDeadline(milestone));
  }
  return items.sort((left, right) => left.day.localeCompare(right.day));
}

function milestoneDeadline(milestone: ProjectMilestone): ProjectDeadline {
  return {
    key: `milestone:${milestone.id}`,
    kind: 'milestone',
    title: milestone.title,
    day: milestone.day,
    milestoneId: milestone.id,
  };
}
