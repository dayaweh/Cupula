import {
  pageContentConflictDetailsSchema,
  type GoalCheckinInput,
  type GoalCreateInput,
  type GoalDeleteResult,
  type GoalDetail,
  type GoalList,
  type GoalMilestoneCreateInput,
  type GoalMilestoneUpdateInput,
  type GoalProgress,
  type GoalStatus,
  type GoalUpdateInput,
  goalDeleteResultSchema,
  goalDetailSchema,
  goalListSchema,
  goalProgressSchema,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { apiRequest, isApiError, type ApiError } from './client.ts';

const encode = encodeURIComponent;

export const GOAL_ENTITY = 'goal' as const;

export interface GoalConflictOptions {
  readonly goalId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class GoalConflictError extends Error {
  readonly entity = GOAL_ENTITY;
  readonly goalId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: GoalConflictOptions) {
    super(t('errors.saveFailed'), { cause: options.cause });
    this.name = 'GoalConflictError';
    this.goalId = options.goalId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export function isGoalConflict(error: unknown): error is GoalConflictError {
  return error instanceof GoalConflictError;
}

function goalConflict(id: string, error: unknown): GoalConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = pageContentConflictDetailsSchema.safeParse(error.details);
  if (!details.success) return null;
  return new GoalConflictError({
    goalId: id,
    currentRevision: details.data.currentRevision,
    updatedAt: details.data.updatedAt,
    cause: error,
  });
}

async function writeGoal<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = goalConflict(id, error);
    throw conflict ?? error;
  }
}

export interface GoalListRequest {
  readonly status?: GoalStatus;
  readonly includeArchived?: boolean;
}

export const listGoals = (query: GoalListRequest = {}, signal?: AbortSignal): Promise<GoalList> =>
  apiRequest({
    path: '/goals',
    query: {
      status: query.status,
      ...(query.includeArchived === true ? { archived: true } : {}),
    },
    schema: goalListSchema,
    ...(signal ? { signal } : {}),
  });

export const getGoal = (id: string, signal?: AbortSignal): Promise<GoalDetail> =>
  apiRequest({
    path: `/goals/${encode(id)}`,
    schema: goalDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const getGoalProgress = (id: string, signal?: AbortSignal): Promise<GoalProgress> =>
  apiRequest({
    path: `/goals/${encode(id)}/progress`,
    schema: goalProgressSchema,
    ...(signal ? { signal } : {}),
  });

export const createGoal = (input: GoalCreateInput): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: '/goals', body: input, schema: goalDetailSchema });

export const updateGoal = (id: string, input: GoalUpdateInput): Promise<GoalDetail> =>
  writeGoal(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/goals/${encode(id)}`,
      body: input,
      schema: goalDetailSchema,
    }),
  );

export const archiveGoal = (id: string): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: `/goals/${encode(id)}/archive`, schema: goalDetailSchema });

export const unarchiveGoal = (id: string): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: `/goals/${encode(id)}/unarchive`, schema: goalDetailSchema });

export const completeGoal = (id: string): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: `/goals/${encode(id)}/complete`, schema: goalDetailSchema });

export const reopenGoal = (id: string): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: `/goals/${encode(id)}/reopen`, schema: goalDetailSchema });

export const reorderGoals = (orderedIds: readonly string[]): Promise<GoalList> =>
  apiRequest({
    method: 'PUT',
    path: '/goals/order',
    body: { ids: [...orderedIds] },
    schema: goalListSchema,
  });

export const deleteGoal = (id: string): Promise<GoalDeleteResult> =>
  apiRequest({ method: 'DELETE', path: `/goals/${encode(id)}`, schema: goalDeleteResultSchema });

export const addGoalCheckin = (id: string, input: GoalCheckinInput): Promise<GoalDetail> =>
  apiRequest({
    method: 'POST',
    path: `/goals/${encode(id)}/checkins`,
    body: input,
    schema: goalDetailSchema,
  });

export const removeGoalCheckin = (id: string, checkinId: string): Promise<GoalDetail> =>
  apiRequest({
    method: 'DELETE',
    path: `/goals/${encode(id)}/checkins/${encode(checkinId)}`,
    schema: goalDetailSchema,
  });

export const addGoalMilestone = (
  id: string,
  input: GoalMilestoneCreateInput,
): Promise<GoalDetail> =>
  apiRequest({
    method: 'POST',
    path: `/goals/${encode(id)}/milestones`,
    body: input,
    schema: goalDetailSchema,
  });

export const updateGoalMilestone = (
  id: string,
  milestoneId: string,
  input: GoalMilestoneUpdateInput,
): Promise<GoalDetail> =>
  apiRequest({
    method: 'PATCH',
    path: `/goals/${encode(id)}/milestones/${encode(milestoneId)}`,
    body: input,
    schema: goalDetailSchema,
  });

export const removeGoalMilestone = (id: string, milestoneId: string): Promise<GoalDetail> =>
  apiRequest({
    method: 'DELETE',
    path: `/goals/${encode(id)}/milestones/${encode(milestoneId)}`,
    schema: goalDetailSchema,
  });

export const reorderGoalMilestones = (
  id: string,
  orderedIds: readonly string[],
): Promise<GoalDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/goals/${encode(id)}/milestones/order`,
    body: { ids: [...orderedIds] },
    schema: goalDetailSchema,
  });
