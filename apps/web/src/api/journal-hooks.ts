import type { JournalDay, JournalDayUpdateInput } from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { homeKeys } from './home-hooks.ts';
import { queryKeys } from './hooks.ts';
import * as journalApi from './journal.ts';

export const journalKeys = {
  all: ['journal'] as const,
  month: (month: string) => ['journal', 'month', month] as const,
  day: (day: string) => ['journal', 'day', day] as const,
  summary: (day: string) => ['journal', 'day', day, 'summary'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function bellKeys(): QueryKey[] {
  return [queryKeys.notifications, queryKeys.unreadNotifications, queryKeys.recentNotifications];
}

function journalWriteKeys(day: string): QueryKey[] {
  return [journalKeys.day(day), journalKeys.month(day.slice(0, 7)), homeKeys.all, ...bellKeys()];
}

export function useJournalMonth(month: string, enabled = true) {
  return useQuery({
    queryKey: journalKeys.month(month),
    queryFn: ({ signal }) => journalApi.listJournalDays(month, signal),
    enabled: enabled && month.length > 0,
  });
}

export function useJournalDay(day: string, enabled = true) {
  return useQuery({
    queryKey: journalKeys.day(day),
    queryFn: ({ signal }) => journalApi.getJournalDay(day, signal),
    enabled: enabled && day.length > 0,
  });
}

export function useJournalSummary(day: string, enabled = true) {
  return useQuery({
    queryKey: journalKeys.summary(day),
    queryFn: ({ signal }) => journalApi.getJournalSummary(day, signal),
    enabled: enabled && day.length > 0,
  });
}

export function useOpenJournalDay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (day: string) => journalApi.openJournalDay(day),
    onSuccess: (result) => {
      client.setQueryData<JournalDay | null>(journalKeys.day(result.day), (current) => ({
        day: result.day,
        pageId: result.pageId,
        mood: current?.mood ?? null,
        starred: current?.starred ?? false,
        highlight: current?.highlight ?? null,
      }));
      return invalidate(client, [...journalWriteKeys(result.day), ['pages'], ['search']]);
    },
  });
}

export interface UpdateJournalDayVariables {
  readonly day: string;
  readonly input: JournalDayUpdateInput;
}

export function useUpdateJournalDay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ day, input }: UpdateJournalDayVariables) =>
      journalApi.updateJournalDay(day, input),
    onSuccess: (journalDay, variables) => {
      client.setQueryData(journalKeys.day(variables.day), journalDay);
      return invalidate(client, journalWriteKeys(variables.day));
    },
  });
}
