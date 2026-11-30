import {
  reviewCompleteInputSchema,
  reviewSummarySchema,
  weeklyReviewSchema,
  weekStartSchema,
  type ReviewCompleteInput,
  type ReviewSummary,
  type WeeklyReview,
} from '@cupula/contracts';
import { z } from 'zod';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export const pendingReviewSchema = z.object({ weekStart: weekStartSchema });
export type PendingReview = z.infer<typeof pendingReviewSchema>;
export type ReviewCompleteRequest = z.input<typeof reviewCompleteInputSchema>;

export const weeklyReviewListSchema = z.object({ items: z.array(weeklyReviewSchema) });
export type WeeklyReviewList = z.infer<typeof weeklyReviewListSchema>;

export const getPendingReview = (signal?: AbortSignal): Promise<PendingReview | null> =>
  apiRequest({
    path: '/reviews/pending',
    schema: pendingReviewSchema,
    emptyAsNull: true,
    ...(signal ? { signal } : {}),
  });

export const listReviews = (year: string, signal?: AbortSignal): Promise<WeeklyReviewList> =>
  apiRequest({
    path: '/reviews',
    query: { year },
    schema: weeklyReviewListSchema,
    ...(signal ? { signal } : {}),
  });

export const getReview = (weekStart: string, signal?: AbortSignal): Promise<WeeklyReview> =>
  apiRequest({
    path: `/reviews/${encode(weekStart)}`,
    schema: weeklyReviewSchema,
    ...(signal ? { signal } : {}),
  });

export const getReviewSummary = (weekStart: string, signal?: AbortSignal): Promise<ReviewSummary> =>
  apiRequest({
    path: `/reviews/${encode(weekStart)}/summary`,
    schema: reviewSummarySchema,
    ...(signal ? { signal } : {}),
  });

export const completeReview = (
  weekStart: string,
  input: ReviewCompleteRequest,
): Promise<WeeklyReview> =>
  apiRequest({
    method: 'POST',
    path: `/reviews/${encode(weekStart)}/complete`,
    body: reviewCompleteInputSchema.parse(input),
    schema: weeklyReviewSchema,
  });

export const skipReview = (weekStart: string): Promise<WeeklyReview> =>
  apiRequest({
    method: 'POST',
    path: `/reviews/${encode(weekStart)}/skip`,
    schema: weeklyReviewSchema,
  });

export type { ReviewCompleteInput, ReviewSummary, WeeklyReview };
