import {
  pageContentConflictDetailsSchema,
  type CupolaCreateInput,
  type CupolaDeleteResult,
  type CupolaList,
  type CupolaMember,
  type CupolaMemberList,
  type CupolaMemberRoleInput,
  type CupolaRenameInput,
  type CupolaSummary,
  cupolaDeleteResultSchema,
  cupolaListSchema,
  cupolaMemberListSchema,
  cupolaMemberSchema,
  cupolaSummarySchema,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { apiRequest, isApiError, type ApiError } from './client.ts';

const encode = encodeURIComponent;

export const CUPOLA_ENTITY = 'cupola' as const;

export interface CupolaConflictOptions {
  readonly cupolaId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class CupolaConflictError extends Error {
  readonly entity: typeof CUPOLA_ENTITY = CUPOLA_ENTITY;
  readonly cupolaId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: CupolaConflictOptions) {
    super(t('errors.saveFailed'), { cause: options.cause });
    this.name = 'CupolaConflictError';
    this.cupolaId = options.cupolaId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export function isCupolaConflict(error: unknown): error is CupolaConflictError {
  return error instanceof CupolaConflictError;
}

function cupolaConflict(id: string, error: unknown): CupolaConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = pageContentConflictDetailsSchema.safeParse(error.details);
  if (!details.success) return null;
  return new CupolaConflictError({
    cupolaId: id,
    currentRevision: details.data.currentRevision,
    updatedAt: details.data.updatedAt,
    cause: error,
  });
}

async function writeCupola<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = cupolaConflict(id, error);
    throw conflict ?? error;
  }
}

export const listCupolas = (signal?: AbortSignal): Promise<CupolaList> =>
  apiRequest({ path: '/cupolas', schema: cupolaListSchema, ...(signal ? { signal } : {}) });

export const getCupola = (id: string, signal?: AbortSignal): Promise<CupolaSummary> =>
  apiRequest({
    path: `/cupolas/${encode(id)}`,
    schema: cupolaSummarySchema,
    ...(signal ? { signal } : {}),
  });

export const listCupolaMembers = (id: string, signal?: AbortSignal): Promise<CupolaMemberList> =>
  apiRequest({
    path: `/cupolas/${encode(id)}/members`,
    schema: cupolaMemberListSchema,
    ...(signal ? { signal } : {}),
  });

export const createCupola = (input: CupolaCreateInput): Promise<CupolaSummary> =>
  apiRequest({ method: 'POST', path: '/cupolas', body: input, schema: cupolaSummarySchema });

export const renameCupola = (id: string, input: CupolaRenameInput): Promise<CupolaSummary> =>
  writeCupola(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/cupolas/${encode(id)}`,
      body: input,
      schema: cupolaSummarySchema,
    }),
  );

export const deleteCupola = (id: string): Promise<CupolaDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/cupolas/${encode(id)}`,
    schema: cupolaDeleteResultSchema,
  });

export const setCupolaMemberRole = (
  id: string,
  userId: string,
  input: CupolaMemberRoleInput,
): Promise<CupolaMember> =>
  writeCupola(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/cupolas/${encode(id)}/members/${encode(userId)}`,
      body: input,
      schema: cupolaMemberSchema,
    }),
  );

export const removeCupolaMember = (id: string, userId: string): Promise<CupolaDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/cupolas/${encode(id)}/members/${encode(userId)}`,
    schema: cupolaDeleteResultSchema,
  });
