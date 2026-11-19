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

/**
 * Cliente de Cúpulas (contrato da fase 6, seções 5.1 e 5.8).
 *
 * A cúpula é o espaço com dono, membros e papéis; a pessoal nasce sozinha e não se apaga
 * (2.1). Renomear e mexer em membros levam `baseRevision` e o `409` vira
 * `CupolaConflictError`, no mesmo formato do conflito de meta.
 */

const encode = encodeURIComponent;

/** Recurso que sobe `revision` a cada alteração efetiva (3.1). */
export const CUPOLA_ENTITY = 'cupola' as const;

export interface CupolaConflictOptions {
  readonly cupolaId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

/** `409` de revisão otimista da cúpula ou do membro. */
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

/** Traduz o `409` de revisão; qualquer outro erro volta como veio. */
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

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5.1)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /cupolas`: lista com papel, pessoal, nº de membros e de projetos. */
export const listCupolas = (signal?: AbortSignal): Promise<CupolaList> =>
  apiRequest({ path: '/cupolas', schema: cupolaListSchema, ...(signal ? { signal } : {}) });

export const getCupola = (id: string, signal?: AbortSignal): Promise<CupolaSummary> =>
  apiRequest({
    path: `/cupolas/${encode(id)}`,
    schema: cupolaSummarySchema,
    ...(signal ? { signal } : {}),
  });

/** `GET /cupolas/:id/members`: membros com papel, inclusive o dono. */
export const listCupolaMembers = (id: string, signal?: AbortSignal): Promise<CupolaMemberList> =>
  apiRequest({
    path: `/cupolas/${encode(id)}/members`,
    schema: cupolaMemberListSchema,
    ...(signal ? { signal } : {}),
  });

/* ------------------------------------------------------------------------------------------------
 * Escritas (seção 5.1)
 * ---------------------------------------------------------------------------------------------- */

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

/** Exclusão lógica; a pessoal e a cúpula com projeto vivo são recusadas (2.1). */
export const deleteCupola = (id: string): Promise<CupolaDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/cupolas/${encode(id)}`,
    schema: cupolaDeleteResultSchema,
  });

/** `PATCH /cupolas/:id/members/:userId`: só o papel muda; o dono nunca é rebaixado (5.1). */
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

/** `DELETE /cupolas/:id/members/:userId`: remover o dono é recusado (5.1). */
export const removeCupolaMember = (id: string, userId: string): Promise<CupolaDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/cupolas/${encode(id)}/members/${encode(userId)}`,
    schema: cupolaDeleteResultSchema,
  });
