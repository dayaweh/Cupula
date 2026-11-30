import {
  daySchema,
  idSchema,
  journalDaySchema,
  journalDaySummarySchema,
  journalDayUpdateInputSchema,
  type JournalDay,
  type JournalDaySummary,
  type JournalDayUpdateInput,
} from '@cupula/contracts';
import { z } from 'zod';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export const journalMonthSchema = z.object({ items: z.array(journalDaySchema) });
export type JournalMonth = z.infer<typeof journalMonthSchema>;

export const journalOpenResultSchema = z.object({ pageId: idSchema, day: daySchema });
export type JournalOpenResult = z.infer<typeof journalOpenResultSchema>;

export const listJournalDays = (month: string, signal?: AbortSignal): Promise<JournalMonth> =>
  apiRequest({
    path: '/journal',
    query: { month },
    schema: journalMonthSchema,
    ...(signal ? { signal } : {}),
  });

export const getJournalDay = (day: string, signal?: AbortSignal): Promise<JournalDay> =>
  apiRequest({
    path: `/journal/${encode(day)}`,
    schema: journalDaySchema,
    ...(signal ? { signal } : {}),
  });

export const openJournalDay = (day: string): Promise<JournalOpenResult> =>
  apiRequest({
    method: 'POST',
    path: `/journal/${encode(day)}/open`,
    schema: journalOpenResultSchema,
  });

export const updateJournalDay = (day: string, input: JournalDayUpdateInput): Promise<JournalDay> =>
  apiRequest({
    method: 'PUT',
    path: `/journal/${encode(day)}`,
    body: journalDayUpdateInputSchema.parse(input),
    schema: journalDaySchema,
  });

export const getJournalSummary = (day: string, signal?: AbortSignal): Promise<JournalDaySummary> =>
  apiRequest({
    path: `/journal/${encode(day)}/summary`,
    schema: journalDaySummarySchema,
    ...(signal ? { signal } : {}),
  });

export type { JournalDay, JournalDaySummary, JournalDayUpdateInput };
