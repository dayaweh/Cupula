import type { CalendarPalette, ProjectPriority, ProjectStatusKind } from '@cupula/contracts';
import type { MessageKey, Translate } from '@cupula/i18n';
import type { AreaId } from '@cupula/ui';

/**
 * Rótulos e formatos do quadro, da lista e do arquivo de Projetos (contrato da fase 6,
 * seções 2.3, 7.2, 7.3 e 7.8).
 *
 * O **tipo** do status é a fonte de verdade da leitura; o nome é só o rótulo que a pessoa deu.
 * Por isso o quadro, a lista e o editor mostram o tipo junto do nome, e o filtro fala em tipo.
 * A paleta vira `data-area` sobre os tokens do design system — nunca `#RRGGBB`.
 */

export const KIND_LABEL_KEY = {
  not_started: 'projetos.kind.not_started',
  active: 'projetos.kind.active',
  paused: 'projetos.kind.paused',
  done: 'projetos.kind.done',
  cancelled: 'projetos.kind.cancelled',
} as const satisfies Record<ProjectStatusKind, MessageKey>;

export const KIND_PLURAL_KEY = {
  not_started: 'projetos.kindPlural.not_started',
  active: 'projetos.kindPlural.active',
  paused: 'projetos.kindPlural.paused',
  done: 'projetos.kindPlural.done',
  cancelled: 'projetos.kindPlural.cancelled',
} as const satisfies Record<ProjectStatusKind, MessageKey>;

export const PALETTE_LABEL_KEY = {
  blue: 'projetos.palette.blue',
  amber: 'projetos.palette.amber',
  orange: 'projetos.palette.orange',
  green: 'projetos.palette.green',
  violet: 'projetos.palette.violet',
  red: 'projetos.palette.red',
  teal: 'projetos.palette.teal',
  magenta: 'projetos.palette.magenta',
} as const satisfies Record<CalendarPalette, MessageKey>;

export const PRIORITY_LABEL_KEY = {
  none: 'calendar.tasks.priority.none',
  low: 'calendar.tasks.priority.low',
  medium: 'calendar.tasks.priority.medium',
  high: 'calendar.tasks.priority.high',
} as const satisfies Record<ProjectPriority, MessageKey>;

export const AREA_BY_PALETTE = {
  blue: 'calendar',
  amber: 'notes',
  orange: 'goals',
  green: 'finance',
  violet: 'projects',
  red: 'people',
  teal: 'travel',
  magenta: 'dreams',
} as const satisfies Record<CalendarPalette, AreaId>;

/** As oito paletas do contrato, na ordem dos tokens. */
export const PROJECT_PALETTE_OPTIONS = [
  'blue',
  'amber',
  'orange',
  'green',
  'violet',
  'red',
  'teal',
  'magenta',
] as const satisfies readonly CalendarPalette[];

export const KIND_OPTIONS = [
  'not_started',
  'active',
  'paused',
  'done',
  'cancelled',
] as const satisfies readonly ProjectStatusKind[];

/** Ordem dos grupos da lista (2.3): cancelado só no arquivo. */
export const LIST_KIND_ORDER = [
  'not_started',
  'active',
  'paused',
  'done',
] as const satisfies readonly ProjectStatusKind[];

export function kindLabel(t: Translate, kind: ProjectStatusKind): string {
  return t(KIND_LABEL_KEY[kind]);
}

export function kindPluralLabel(t: Translate, kind: ProjectStatusKind): string {
  return t(KIND_PLURAL_KEY[kind]);
}

export function paletteLabel(t: Translate, palette: CalendarPalette): string {
  return t(PALETTE_LABEL_KEY[palette]);
}

export function priorityLabel(t: Translate, priority: ProjectPriority): string {
  return t(PRIORITY_LABEL_KEY[priority]);
}

/** `2026-11-19` → `19/11/2026`, sem depender do fuso da máquina. */
export function formatProjectDay(day: string): string {
  const [year, month, date] = day.split('-');
  if (year === undefined || month === undefined || date === undefined) return day;
  return `${date}/${month}/${year}`;
}
