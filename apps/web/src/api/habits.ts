import {
  pageContentConflictDetailsSchema,
  type HabitCreateInput,
  type HabitDeleteResult,
  type HabitDetail,
  type HabitIncrementInput,
  type HabitList,
  type HabitLogInput,
  type HabitLogResult,
  type HabitStats,
  type HabitStatsBucket,
  type HabitToday,
  type HabitUpdateInput,
  habitDeleteResultSchema,
  habitDetailSchema,
  habitListSchema,
  habitLogResultSchema,
  habitStatsSchema,
  habitTodaySchema,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { apiRequest, isApiError, type ApiError } from './client.ts';

const encode = encodeURIComponent;

export const HABIT_ENTITY = 'habit' as const;

export interface HabitConflictOptions {
  readonly habitId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class HabitConflictError extends Error {
  readonly entity = HABIT_ENTITY;
  readonly habitId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: HabitConflictOptions) {
    super(t('errors.saveFailed'), { cause: options.cause });
    this.name = 'HabitConflictError';
    this.habitId = options.habitId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export function isHabitConflict(error: unknown): error is HabitConflictError {
  return error instanceof HabitConflictError;
}

function habitConflict(id: string, error: unknown): HabitConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = pageContentConflictDetailsSchema.safeParse(error.details);
  if (!details.success) return null;
  return new HabitConflictError({
    habitId: id,
    currentRevision: details.data.currentRevision,
    updatedAt: details.data.updatedAt,
    cause: error,
  });
}

async function writeHabit<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = habitConflict(id, error);
    throw conflict ?? error;
  }
}

export const listHabits = (includeArchived = false, signal?: AbortSignal): Promise<HabitList> =>
  apiRequest({
    path: '/habits',
    query: includeArchived ? { archived: true } : {},
    schema: habitListSchema,
    ...(signal ? { signal } : {}),
  });

export const listHabitToday = (day?: string, signal?: AbortSignal): Promise<HabitToday> =>
  apiRequest({
    path: '/habits/today',
    query: { day },
    schema: habitTodaySchema,
    ...(signal ? { signal } : {}),
  });

export const getHabit = (id: string, signal?: AbortSignal): Promise<HabitDetail> =>
  apiRequest({
    path: `/habits/${encode(id)}`,
    schema: habitDetailSchema,
    ...(signal ? { signal } : {}),
  });

export interface HabitStatsRequest {
  readonly from: string;
  readonly to: string;
  readonly bucket?: HabitStatsBucket;
}

export const getHabitStats = (
  id: string,
  query: HabitStatsRequest,
  signal?: AbortSignal,
): Promise<HabitStats> =>
  apiRequest({
    path: `/habits/${encode(id)}/stats`,
    query: { from: query.from, to: query.to, bucket: query.bucket },
    schema: habitStatsSchema,
    ...(signal ? { signal } : {}),
  });

export const createHabit = (input: HabitCreateInput): Promise<HabitDetail> =>
  apiRequest({ method: 'POST', path: '/habits', body: input, schema: habitDetailSchema });

export const updateHabit = (id: string, input: HabitUpdateInput): Promise<HabitDetail> =>
  writeHabit(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/habits/${encode(id)}`,
      body: input,
      schema: habitDetailSchema,
    }),
  );

export const archiveHabit = (id: string): Promise<HabitDetail> =>
  apiRequest({
    method: 'POST',
    path: `/habits/${encode(id)}/archive`,
    schema: habitDetailSchema,
  });

export const unarchiveHabit = (id: string): Promise<HabitDetail> =>
  apiRequest({
    method: 'POST',
    path: `/habits/${encode(id)}/unarchive`,
    schema: habitDetailSchema,
  });

export const reorderHabits = (orderedIds: readonly string[]): Promise<HabitList> =>
  apiRequest({
    method: 'PUT',
    path: '/habits/order',
    body: { ids: [...orderedIds] },
    schema: habitListSchema,
  });

export const deleteHabit = (id: string): Promise<HabitDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/habits/${encode(id)}`,
    schema: habitDeleteResultSchema,
  });

export const setHabitLog = (
  id: string,
  day: string,
  input: HabitLogInput,
): Promise<HabitLogResult> =>
  apiRequest({
    method: 'PUT',
    path: `/habits/${encode(id)}/logs/${encode(day)}`,
    body: input,
    schema: habitLogResultSchema,
  });

export const incrementHabitLog = (
  id: string,
  day: string,
  input: HabitIncrementInput,
): Promise<HabitLogResult> =>
  apiRequest({
    method: 'POST',
    path: `/habits/${encode(id)}/logs/${encode(day)}/increment`,
    body: input,
    schema: habitLogResultSchema,
  });

export const clearHabitLog = (id: string, day: string): Promise<HabitLogResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/habits/${encode(id)}/logs/${encode(day)}`,
    schema: habitLogResultSchema,
  });
