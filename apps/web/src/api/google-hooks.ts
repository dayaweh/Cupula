import type {
  GoogleCalendarsInput,
  GoogleConflict,
  GoogleDisconnectInput,
} from '@cupula/contracts';
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as calendarApi from './calendar.ts';
import * as googleApi from './google.ts';
import { queryKeys } from './hooks.ts';

const EVENTS_PREFIX: QueryKey = ['events'];

export const googleKeys = {
  all: ['google'] as const,
  status: ['google', 'status'] as const,
  calendars: ['google', 'calendars'] as const,
  conflicts: ['google', 'conflicts'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

export function useGoogleStatus(enabled = true) {
  return useQuery({
    queryKey: googleKeys.status,
    queryFn: ({ signal }) => googleApi.getGoogleStatus(signal),
    enabled,
  });
}

export function useGoogleCalendars(enabled = true) {
  return useQuery({
    queryKey: googleKeys.calendars,
    queryFn: ({ signal }) => googleApi.getGoogleCalendars(signal),
    enabled,
  });
}

export function useGoogleConflicts(limit?: number, enabled = true) {
  return useQuery({
    queryKey: googleKeys.conflicts,
    queryFn: ({ signal }) => googleApi.getGoogleConflicts(limit, signal),
    enabled,
  });
}

export interface GoogleConflictView {
  readonly id: string;
  readonly title: string | null;
  readonly winner: GoogleConflict['winner'];
  readonly resolvedAt: number;
}

const EMPTY_CONFLICTS: readonly GoogleConflict[] = [];

export function useGoogleConflictItems(
  limit = 20,
  enabled = true,
): {
  readonly items: readonly GoogleConflictView[];
  readonly loading: boolean;
} {
  const conflicts = useGoogleConflicts(limit, enabled);
  const rows = conflicts.data?.items ?? EMPTY_CONFLICTS;
  const details = useQueries({
    queries: rows.map((conflict) => ({
      queryKey: agendaKeys.event(conflict.eventId),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        calendarApi.getEvent(conflict.eventId, {}, signal),
      staleTime: 60_000,
      enabled,
    })),
  });
  const items: GoogleConflictView[] = rows.map((conflict, index) => ({
    id: conflict.id,
    title: details[index]?.data?.title ?? null,
    winner: conflict.winner,
    resolvedAt: conflict.resolvedAt,
  }));
  return { items, loading: conflicts.isPending };
}

export function useStartGoogleConnect() {
  return useMutation({
    mutationFn: () => googleApi.startGoogleConnect(),
  });
}

export function useSetGoogleCalendars() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GoogleCalendarsInput) => googleApi.putGoogleCalendars(input),
    onSuccess: () =>
      invalidate(client, [
        googleKeys.status,
        googleKeys.calendars,
        agendaKeys.calendars,
        agendaKeys.feeds,
      ]),
  });
}

export function useSyncNow() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => googleApi.syncGoogleNow(),
    onSuccess: () =>
      invalidate(client, [
        googleKeys.all,
        agendaKeys.feeds,
        EVENTS_PREFIX,
        queryKeys.notifications,
      ]),
  });
}

export function useDisconnectGoogle() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GoogleDisconnectInput) => googleApi.disconnectGoogle(input),
    onSuccess: () =>
      invalidate(client, [
        googleKeys.status,
        agendaKeys.calendars,
        agendaKeys.feeds,
        EVENTS_PREFIX,
        agendaKeys.activity,
      ]),
  });
}
