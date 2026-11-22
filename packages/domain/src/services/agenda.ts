import { agendaRangeBounds, agendaRangeErrorMessage, AGENDA_LIMITS } from '@cupula/contracts';
import type {
  AgendaFeed,
  AgendaFeedQuery,
  AgendaOccurrence,
  AgendaSourceList,
} from '@cupula/contracts';
import {
  AGENDA_ITERATION_BUDGET,
  AGENDA_MIN_SOURCE_ITERATIONS,
  AgendaRegistry,
  compareAgendaOccurrences,
} from '../agenda/registry.ts';
import type { AgendaProvider, AgendaRange } from '../agenda/registry.ts';
import { createEventsProvider } from '../agenda/providers/events.ts';
import { createFinanceProvider } from '../agenda/providers/finance.ts';
import { createHabitsProvider } from '../agenda/providers/habits.ts';
import { createPeopleProvider } from '../agenda/providers/people.ts';
import { createProjectsProvider } from '../agenda/providers/projects.ts';
import { createRemindersProvider } from '../agenda/providers/reminders.ts';
import { createRoutinesProvider } from '../agenda/providers/routines.ts';
import { createTasksProvider } from '../agenda/providers/tasks.ts';
import { createTravelProvider } from '../agenda/providers/travel.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { createRecurrenceWork } from '../recurrence.ts';

export interface AgendaService {
  feed(ctx: Ctx, query: AgendaFeedQuery): AgendaFeed;
  sources(ctx: Ctx): AgendaSourceList;
}

export interface AgendaServiceOptions {
  readonly onSeriesWork?: (candidates: number) => void;
}

interface FeedCursor {
  readonly start: number;
  readonly id: string;
  readonly occurrenceAt: number;
  readonly kind: string;
}

const CURSOR_PATTERN =
  /^(\d{1,16})\.([0-9a-f-]{36})\.(\d{1,16})\.(event|task|routine|reminder|habit|bill|project|person|trip|trip_reservation|trip_item)$/;

function encodeFeedCursor(item: AgendaOccurrence): string {
  return Buffer.from(`${item.start}.${item.id}.${item.occurrenceAt}.${item.kind}`, 'utf8').toString(
    'base64url',
  );
}

function decodeFeedCursor(raw: string): FeedCursor {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const match = CURSOR_PATTERN.exec(text);
  const start = Number(match?.[1]);
  const id = match?.[2];
  const occurrenceAt = Number(match?.[3]);
  const kind = match?.[4];
  if (
    id === undefined ||
    kind === undefined ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(occurrenceAt)
  ) {
    throw new ValidationError('Cursor de paginação inválido.');
  }
  return { start, id, occurrenceAt, kind };
}

function isAfterCursor(item: AgendaOccurrence, cursor: FeedCursor): boolean {
  if (item.start !== cursor.start) {
    return item.start > cursor.start;
  }
  if (item.id !== cursor.id) {
    return item.id > cursor.id;
  }
  if (item.occurrenceAt !== cursor.occurrenceAt) {
    return item.occurrenceAt > cursor.occurrenceAt;
  }
  return item.kind > cursor.kind;
}

export function resolveAgendaProviders(
  registry: AgendaRegistry,
  sources: readonly string[] | undefined,
): readonly AgendaProvider[] {
  if (sources === undefined) {
    return registry.list();
  }
  const seen = new Set<string>();
  const providers: AgendaProvider[] = [];
  for (const id of sources) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    providers.push(registry.get(id));
  }
  return providers;
}

export function createDefaultAgendaRegistry(core: Core): AgendaRegistry {
  const registry = new AgendaRegistry();
  registry.register(createEventsProvider(core));
  registry.register(createTasksProvider(core));
  registry.register(createRoutinesProvider(core));
  registry.register(createRemindersProvider(core));
  registry.register(createHabitsProvider(core));
  registry.register(createFinanceProvider(core));
  registry.register(createProjectsProvider(core));
  registry.register(createPeopleProvider(core));
  registry.register(createTravelProvider(core));
  return registry;
}

export function createAgendaService(
  core: Core,
  registry: AgendaRegistry = createDefaultAgendaRegistry(core),
  options: AgendaServiceOptions = {},
): AgendaService {
  return {
    feed(ctx, query) {
      const bounds = agendaRangeBounds(query.from, query.to);
      if (!bounds.ok) {
        throw new ValidationError(agendaRangeErrorMessage(bounds.reason));
      }
      const range: AgendaRange = { from: bounds.from, to: bounds.to };
      const providers = resolveAgendaProviders(registry, query.sources);
      const collected: AgendaOccurrence[] = [];
      let remaining: number = AGENDA_LIMITS.items;
      let workRemaining = AGENDA_ITERATION_BUDGET;
      let truncated = false;

      for (const [index, provider] of providers.entries()) {
        if (remaining <= 0) {
          truncated = true;
          break;
        }
        if (workRemaining <= 0) {
          truncated = true;
          break;
        }
        const limit = Math.min(AGENDA_LIMITS.itemsPerSource, remaining);
        const reserve = (providers.length - index - 1) * AGENDA_MIN_SOURCE_ITERATIONS;
        const share = Math.max(1, workRemaining - reserve);
        const work = createRecurrenceWork(share, options.onSeriesWork);
        let items: AgendaOccurrence[];
        try {
          items = provider.expand(ctx, range, { limit, remaining, work });
        } catch (error) {
          core.logger.error('Provedor da agenda falhou.', { provider: provider.id });
          throw error;
        }
        if (work.exhausted) {
          truncated = true;
        }
        workRemaining = Math.max(0, workRemaining - (share - work.remaining));
        if (items.length > limit) {
          truncated = true;
          items = items.slice(0, limit);
        }
        collected.push(...items);
        remaining -= items.length;
        if (remaining <= 0 && index < providers.length - 1) {
          truncated = true;
        }
      }

      collected.sort(compareAgendaOccurrences);
      const cursor = query.cursor === undefined ? null : decodeFeedCursor(query.cursor);
      const after =
        cursor === null ? collected : collected.filter((item) => isAfterCursor(item, cursor));
      const items = after.slice(0, query.limit);
      const last = items.at(-1);
      return {
        items,
        truncated,
        nextCursor:
          after.length > query.limit && last !== undefined ? encodeFeedCursor(last) : null,
      };
    },

    sources() {
      return { items: registry.sources() };
    },
  };
}
