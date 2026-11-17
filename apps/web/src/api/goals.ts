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

/**
 * Cliente de Metas (contrato da fase 4, seções 2.6, 4.3, 5.2 e 5.5).
 *
 * Meta tem tipo (numérica, sim/não ou por marcos) e fonte (manual ou por hábito). Progresso,
 * percentual, ritmo e projeção são **cálculo do servidor**: o cliente só lê (2.6). A edição
 * leva `baseRevision` e o `409` vira `GoalConflictError`, no formato do conflito de rotina.
 *
 * O conflito de revisão de `calendar.ts` é fechado em evento, tarefa e rotina
 * (`REVISION_ENTITIES`), então a meta mapeia o dela aqui, com o mesmo `details` do envelope.
 */

const encode = encodeURIComponent;

/** Recurso que sobe `revision` a cada alteração efetiva (3.1, como na fase 2). */
export const GOAL_ENTITY = 'goal' as const;

export interface GoalConflictOptions {
  readonly goalId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

/** `409` de revisão otimista da meta: a tela oferece "manter a minha" ou "usar a do servidor". */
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

/** Traduz o `409` de revisão; qualquer outro erro volta como veio. */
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

/** Toda escrita de meta com `baseRevision` mapeia o `409`, como as de rotina. */
async function writeGoal<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = goalConflict(id, error);
    throw conflict ?? error;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

export interface GoalListRequest {
  readonly status?: GoalStatus;
  readonly includeArchived?: boolean;
}

/** `GET /goals?status=&archived=`: lista curta com o progresso resumido (teto de 200). */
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

/** `GET /goals/:id`: a meta com os marcos e os check-ins. */
export const getGoal = (id: string, signal?: AbortSignal): Promise<GoalDetail> =>
  apiRequest({
    path: `/goals/${encode(id)}`,
    schema: goalDetailSchema,
    ...(signal ? { signal } : {}),
  });

/** `GET /goals/:id/progress`: série real, reta ideal, projeção e status (4.1 e 5.2). */
export const getGoalProgress = (id: string, signal?: AbortSignal): Promise<GoalProgress> =>
  apiRequest({
    path: `/goals/${encode(id)}/progress`,
    schema: goalProgressSchema,
    ...(signal ? { signal } : {}),
  });

/* ------------------------------------------------------------------------------------------------
 * Escritas (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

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

/** Arquivar some das listas ativas sem apagar o histórico (2.6). */
export const archiveGoal = (id: string): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: `/goals/${encode(id)}/archive`, schema: goalDetailSchema });

export const unarchiveGoal = (id: string): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: `/goals/${encode(id)}/unarchive`, schema: goalDetailSchema });

/** Só `boolean` e `milestones` concluem à mão; a numérica conclui ao atingir o alvo (2.6). */
export const completeGoal = (id: string): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: `/goals/${encode(id)}/complete`, schema: goalDetailSchema });

export const reopenGoal = (id: string): Promise<GoalDetail> =>
  apiRequest({ method: 'POST', path: `/goals/${encode(id)}/reopen`, schema: goalDetailSchema });

/** `PUT /goals/order`: a lista inteira, na nova ordem. */
export const reorderGoals = (orderedIds: readonly string[]): Promise<GoalList> =>
  apiRequest({
    method: 'PUT',
    path: '/goals/order',
    body: { ids: [...orderedIds] },
    schema: goalListSchema,
  });

export const deleteGoal = (id: string): Promise<GoalDeleteResult> =>
  apiRequest({ method: 'DELETE', path: `/goals/${encode(id)}`, schema: goalDeleteResultSchema });

/**
 * Escritas de progresso devolvem **a meta inteira** (`goalDetailSchema`), como as demais
 * escritas da 5.2: as rotas de marco e de check-in respondem o detalhe atualizado
 * (`apps/server/src/routes/goals.ts`), e é ele que a tela aplica no cache (QA-4-01).
 * Progresso, percentual e status vêm calculados de novo, então a escrita já chega pronta.
 */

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

/** `PUT /goals/:id/milestones/order`: a lista de marcos, na ordem final; devolve a meta. */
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
