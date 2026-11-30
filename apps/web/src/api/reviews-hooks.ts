import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import { focusKeys } from './focus-hooks.ts';
import { homeKeys } from './home-hooks.ts';
import { queryKeys } from './hooks.ts';
import * as reviewsApi from './reviews.ts';
import type { ReviewCompleteRequest } from './reviews.ts';

export const reviewKeys = {
  all: ['reviews'] as const,
  pending: ['reviews', 'pending'] as const,
  list: (year: string) => ['reviews', 'list', year] as const,
  detail: (weekStart: string) => ['reviews', weekStart] as const,
  summary: (weekStart: string) => ['reviews', weekStart, 'summary'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function reviewWriteKeys(): QueryKey[] {
  return [
    reviewKeys.all,
    reviewKeys.pending,
    focusKeys.all,
    homeKeys.all,
    agendaKeys.tasksAll,
    queryKeys.notifications,
    queryKeys.unreadNotifications,
    queryKeys.recentNotifications,
    ['pages'],
    ['search'],
  ];
}

export function usePendingReview(enabled = true) {
  return useQuery({
    queryKey: reviewKeys.pending,
    queryFn: ({ signal }) => reviewsApi.getPendingReview(signal),
    enabled,
  });
}

export function useReviews(year: string, enabled = true) {
  return useQuery({
    queryKey: reviewKeys.list(year),
    queryFn: ({ signal }) => reviewsApi.listReviews(year, signal),
    enabled: enabled && year.length > 0,
  });
}

export function useReview(weekStart: string, enabled = true) {
  return useQuery({
    queryKey: reviewKeys.detail(weekStart),
    queryFn: ({ signal }) => reviewsApi.getReview(weekStart, signal),
    enabled: enabled && weekStart.length > 0,
  });
}

export function useReviewSummary(weekStart: string, enabled = true) {
  return useQuery({
    queryKey: reviewKeys.summary(weekStart),
    queryFn: ({ signal }) => reviewsApi.getReviewSummary(weekStart, signal),
    enabled: enabled && weekStart.length > 0,
  });
}

export interface CompleteReviewVariables {
  readonly weekStart: string;
  readonly input: ReviewCompleteRequest;
}

export function useCompleteReview() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ weekStart, input }: CompleteReviewVariables) =>
      reviewsApi.completeReview(weekStart, input),
    onSuccess: (review, variables) => {
      client.setQueryData(reviewKeys.detail(variables.weekStart), review);
      return invalidate(client, reviewWriteKeys());
    },
  });
}

export function useSkipReview() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (weekStart: string) => reviewsApi.skipReview(weekStart),
    onSuccess: (review, weekStart) => {
      client.setQueryData(reviewKeys.detail(weekStart), review);
      return invalidate(client, reviewWriteKeys());
    },
  });
}
