import {
  circleDeleteResultSchema,
  circleListSchema,
  circleSchema,
  pageContentConflictDetailsSchema,
  type Circle,
  type CircleCreateInput,
  type CircleDeleteResult,
  type CircleList,
  type CircleUpdateInput,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { apiRequest, isApiError, type ApiError } from './client.ts';

const encode = encodeURIComponent;

export const CIRCLE_ENTITY = 'circle' as const;

export interface CircleConflictOptions {
  readonly circleId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class CircleConflictError extends Error {
  readonly entity: typeof CIRCLE_ENTITY = CIRCLE_ENTITY;
  readonly circleId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: CircleConflictOptions) {
    super(t('errors.saveFailed'), { cause: options.cause });
    this.name = 'CircleConflictError';
    this.circleId = options.circleId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export function isCircleConflict(error: unknown): error is CircleConflictError {
  return error instanceof CircleConflictError;
}

function circleConflict(id: string, error: unknown): CircleConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = pageContentConflictDetailsSchema.safeParse(error.details);
  if (!details.success) return null;
  return new CircleConflictError({
    circleId: id,
    currentRevision: details.data.currentRevision,
    updatedAt: details.data.updatedAt,
    cause: error,
  });
}

async function writeCircle<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = circleConflict(id, error);
    throw conflict ?? error;
  }
}

export const listCircles = (signal?: AbortSignal): Promise<CircleList> =>
  apiRequest({
    path: '/circles',
    schema: circleListSchema,
    ...(signal ? { signal } : {}),
  });

export const createCircle = (input: CircleCreateInput): Promise<Circle> =>
  apiRequest({
    method: 'POST',
    path: '/circles',
    body: input,
    schema: circleSchema,
  });

export const updateCircle = (id: string, input: CircleUpdateInput): Promise<Circle> =>
  writeCircle(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/circles/${encode(id)}`,
      body: input,
      schema: circleSchema,
    }),
  );

export const deleteCircle = (id: string): Promise<CircleDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/circles/${encode(id)}`,
    schema: circleDeleteResultSchema,
  });

export const reorderCircles = (orderedIds: readonly string[]): Promise<CircleList> =>
  apiRequest({
    method: 'PUT',
    path: '/circles/order',
    body: { ids: [...orderedIds] },
    schema: circleListSchema,
  });
