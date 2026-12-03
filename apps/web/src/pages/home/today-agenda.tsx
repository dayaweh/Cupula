import type { AgendaOccurrence } from '@cupula/contracts';
import { TIME_ZONE } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Card, CardHeader, CardTitle, EmptyState } from '@cupula/ui';
import { CalendarDays } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { selectAgendaItems, useAgendaFeed, useCalendars } from '../../api/agenda-hooks.ts';
import { useSettings } from '../../api/hooks.ts';
import {
  AgendaItem,
  agendaSummary,
  billDestination,
  internalOccurrenceLink,
} from '../calendar/agenda-item.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const dayKeyFormatters = new Map<string, Intl.DateTimeFormat>();
const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();

function dayKeyFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = dayKeyFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }
  dayKeyFormatters.set(timeZone, formatter);
  return formatter;
}

function wallClockFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = wallClockFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  };
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
  } catch {
    formatter = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
  }
  wallClockFormatters.set(timeZone, formatter);
  return formatter;
}

function wallClockAsUtc(instant: number, timeZone: string): number {
  const parts: Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number> = {
    year: 0,
    month: 1,
    day: 1,
    hour: 0,
    minute: 0,
    second: 0,
  };
  for (const part of wallClockFormatter(timeZone).formatToParts(new Date(instant))) {
    if (
      part.type === 'year' ||
      part.type === 'month' ||
      part.type === 'day' ||
      part.type === 'hour' ||
      part.type === 'minute' ||
      part.type === 'second'
    ) {
      parts[part.type] = Number(part.value);
    }
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

function parseDayKey(day: string): DayParts | null {
  const match = DAY_KEY.exec(day);
  if (match === null) return null;
  const [, year, month, date] = match;
  if (year === undefined || month === undefined || date === undefined) return null;
  return { year: Number(year), month: Number(month), day: Number(date) };
}

export function dayKeyOf(instant: number, timeZone: string): string {
  return dayKeyFormatter(timeZone).format(new Date(instant));
}

export function addDays(day: string, days: number): string {
  const parts = parseDayKey(day);
  if (parts === null) return day;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
    .toISOString()
    .slice(0, 10);
}

export function dayStartOf(day: string, timeZone: string): number {
  const parts = parseDayKey(day);
  if (parts === null) return Number.NaN;
  const target = Date.UTC(parts.year, parts.month - 1, parts.day);
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = target - wallClockAsUtc(guess, timeZone);
    if (offset === 0) break;
    guess += offset;
  }
  return guess;
}

export interface TodayClock {
  readonly day: string;
  readonly from: number;
  readonly to: number;
}

export function todayClock(now: number, timeZone: string): TodayClock {
  const day = dayKeyOf(now, timeZone);
  return { day, from: dayStartOf(day, timeZone), to: dayStartOf(addDays(day, 1), timeZone) };
}

export function occurrenceDestination(occurrence: AgendaOccurrence, day: string): string | null {
  if (!occurrence.navigable) return null;
  const fromServer = internalOccurrenceLink(occurrence);
  if (fromServer !== null) return fromServer;
  switch (occurrence.kind) {
    case 'event':
      return `/calendario?view=day&evento=${encodeURIComponent(occurrence.id)}&data=${day}`;
    case 'task':
      return `/calendario/tarefas?tarefa=${encodeURIComponent(occurrence.id)}`;
    case 'routine':
      return `/calendario/rotinas?rotina=${encodeURIComponent(occurrence.id)}&dia=${day}`;
    case 'reminder': {
      const pageId = occurrence.meta.pageId;
      if (pageId === null || pageId === undefined) return null;
      const blockId = occurrence.meta.blockId;
      const hash =
        blockId === null || blockId === undefined ? '' : `#b-${encodeURIComponent(blockId)}`;
      return `/anotacoes/${encodeURIComponent(pageId)}${hash}`;
    }
    case 'habit':
      return `/metas/habitos/${encodeURIComponent(occurrence.id)}`;
    case 'bill':
      return billDestination(occurrence);
    case 'project': {
      const projectId = occurrence.meta.projectId;
      if (projectId === undefined) return null;
      return `/projetos/${encodeURIComponent(projectId)}`;
    }
    case 'person': {
      const personId = occurrence.meta.personId ?? occurrence.id;
      return `/pessoas/${encodeURIComponent(personId)}?aba=datas`;
    }
    case 'trip': {
      const tripId = occurrence.meta.tripId ?? occurrence.id;
      return `/viagens/${encodeURIComponent(tripId)}`;
    }
    case 'trip_reservation': {
      const tripId = occurrence.meta.tripId;
      if (tripId === undefined) return null;
      const reservationId = occurrence.meta.reservationId ?? occurrence.id;
      return `/viagens/${encodeURIComponent(tripId)}?aba=reservas&reserva=${encodeURIComponent(reservationId)}`;
    }
    case 'trip_item': {
      const tripId = occurrence.meta.tripId;
      if (tripId === undefined) return null;
      return `/viagens/${encodeURIComponent(tripId)}?aba=roteiro&dia=${encodeURIComponent(day)}`;
    }
  }
}

export function belongsInAgenda(occurrence: AgendaOccurrence): boolean {
  return occurrence.kind !== 'task' || !occurrence.allDay;
}

function occurrenceKey(occurrence: AgendaOccurrence): string {
  return `${occurrence.kind}:${occurrence.id}:${String(occurrence.occurrenceAt)}`;
}

export function useUserTimeZone(): string {
  const settings = useSettings();
  return settings.data?.calendar.timeZone ?? TIME_ZONE;
}

export function TodayAgenda() {
  const t = useT();
  const navigate = useNavigate();
  const timeZone = useUserTimeZone();
  const [now] = useState(() => Date.now());
  const clock = useMemo(() => todayClock(now, timeZone), [now, timeZone]);
  const feed = useAgendaFeed({ from: clock.from, to: clock.to });
  const calendars = useCalendars();

  const items = selectAgendaItems(feed.data).filter(belongsInAgenda);
  const sourceLabels = useMemo(
    () => new Map((calendars.data?.items ?? []).map((calendar) => [calendar.id, calendar.name])),
    [calendars.data],
  );
  const truncated = feed.data?.pages.some((page) => page.truncated) ?? false;
  const dayDestination = `/calendario?view=day&data=${clock.day}`;

  return (
    <Card padding="lg" role="region" aria-labelledby="inicio-agenda-titulo">
      <CardHeader>
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <CalendarDays aria-hidden="true" className="size-5" />
        </span>
        <div className="@container flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <CardTitle id="inicio-agenda-titulo" className="flex-none whitespace-nowrap">
            {t('home.agenda.title')}
          </CardTitle>
          {feed.isSuccess ? (
            <span className="text-sm text-ink-3 @max-[20rem]:basis-full">
              {agendaSummary(items, t)}
            </span>
          ) : null}
        </div>
      </CardHeader>

      {feed.isPending ? (
        <LoadingRows label={t('home.agenda.loading')} />
      ) : feed.isError ? (
        <LoadError
          size="sm"
          title={t('home.agenda.errorTitle')}
          error={feed.error}
          onRetry={() => {
            void feed.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('home.agenda.emptyTitle')}
          description={t('home.agenda.emptyDescription')}
        />
      ) : (
        <>
          <ul className="grid gap-1.5">
            {items.map((occurrence) => {
              const destination = occurrenceDestination(occurrence, clock.day);
              return (
                <li key={occurrenceKey(occurrence)} className="min-w-0">
                  <AgendaItem
                    occurrence={occurrence}
                    displayTimeZone={timeZone}
                    sourceLabel={
                      occurrence.sourceId === null
                        ? null
                        : (sourceLabels.get(occurrence.sourceId) ?? null)
                    }
                    onOpen={
                      destination === null
                        ? undefined
                        : () => {
                            void navigate(destination);
                          }
                    }
                  />
                </li>
              );
            })}
          </ul>
          {truncated ? (
            <p className="mt-3 text-sm text-ink-3">
              {t('home.agenda.truncated')}{' '}
              <Link to={dayDestination} className="rounded-sm underline hover:text-ink">
                {t('home.agenda.openDay')}
              </Link>
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}
