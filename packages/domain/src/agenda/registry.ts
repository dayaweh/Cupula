import { AGENDA_SOURCE_IDS, CALENDAR_PALETTES } from '@cupula/contracts';
import type {
  AgendaIconName,
  AgendaOccurrence,
  AgendaSource,
  AgendaSourceId,
  CalendarPalette,
} from '@cupula/contracts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import type { RecurrenceWork } from '../recurrence.ts';

export interface AgendaRange {
  readonly from: number;
  readonly to: number;
}

export interface AgendaBudget {
  readonly limit: number;
  readonly remaining: number;
  readonly work: RecurrenceWork;
}

export const AGENDA_ITERATION_BUDGET = 1_500;

export const AGENDA_MIN_SOURCE_ITERATIONS = 100;

export interface AgendaProvider {
  readonly id: AgendaSourceId;
  readonly label: string;
  readonly palettes: readonly CalendarPalette[];
  readonly icon: AgendaIconName;
  expand(ctx: Ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[];
}

export function compareAgendaOccurrences(left: AgendaOccurrence, right: AgendaOccurrence): number {
  if (left.start !== right.start) {
    return left.start - right.start;
  }
  if (left.id !== right.id) {
    return left.id < right.id ? -1 : 1;
  }
  if (left.occurrenceAt !== right.occurrenceAt) {
    return left.occurrenceAt - right.occurrenceAt;
  }
  if (left.kind === right.kind) {
    return 0;
  }
  return left.kind < right.kind ? -1 : 1;
}

function isAgendaSourceId(value: string): value is AgendaSourceId {
  return AGENDA_SOURCE_IDS.some((id) => id === value);
}

function isCalendarPalette(value: CalendarPalette): boolean {
  return CALENDAR_PALETTES.some((palette) => palette === value);
}

export class AgendaRegistry {
  readonly #providers = new Map<AgendaSourceId, AgendaProvider>();

  register(provider: AgendaProvider): void {
    if (this.#providers.has(provider.id)) {
      throw new Error(`Fonte de agenda registrada duas vezes: ${provider.id}`);
    }
    if (provider.label.trim().length === 0) {
      throw new Error(`Fonte de agenda sem rótulo: ${provider.id}`);
    }
    if (provider.palettes.length === 0) {
      throw new Error(`Fonte de agenda sem paleta: ${provider.id}`);
    }
    for (const palette of provider.palettes) {
      if (!isCalendarPalette(palette)) {
        throw new Error(`Fonte de agenda com paleta desconhecida: ${provider.id}`);
      }
    }
    this.#providers.set(provider.id, provider);
  }

  find(id: string): AgendaProvider | undefined {
    return isAgendaSourceId(id) ? this.#providers.get(id) : undefined;
  }

  get(id: string): AgendaProvider {
    const provider = this.find(id);
    if (provider === undefined) {
      throw new ValidationError('Fonte de agenda desconhecida.');
    }
    return provider;
  }

  has(id: string): boolean {
    return this.find(id) !== undefined;
  }

  list(): readonly AgendaProvider[] {
    return [...this.#providers.values()];
  }

  ids(): AgendaSourceId[] {
    return [...this.#providers.keys()];
  }

  sources(): AgendaSource[] {
    return this.list().map((provider) => ({
      id: provider.id,
      label: provider.label,
      icon: provider.icon,
      palettes: [...provider.palettes],
    }));
  }
}
