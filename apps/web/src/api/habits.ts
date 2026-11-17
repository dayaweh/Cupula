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

/**
 * Cliente de Hábitos (contrato da fase 4, seções 2.3, 2.4, 5.1 e 5.5).
 *
 * Hábito é modelo próprio (ADR 0010): o dia é uma linha com o valor somado, e o registro
 * rápido **incrementa** no servidor (`POST …/increment`), nunca lê-e-grava aqui — dois toques
 * em duas abas somam os dois (2.3). A edição leva `baseRevision` e o `409` vira
 * `HabitConflictError`, no mesmo formato do conflito de rotina.
 *
 * O conflito de revisão de `calendar.ts` é fechado em evento, tarefa e rotina
 * (`REVISION_ENTITIES`), então o hábito mapeia o dele aqui, com o mesmo `details` do envelope.
 */

const encode = encodeURIComponent;

/** Recurso que sobe `revision` a cada alteração efetiva (2.3, como na fase 2). */
export const HABIT_ENTITY = 'habit' as const;

export interface HabitConflictOptions {
  readonly habitId: string;
  /** Revisão atual no servidor; é a `baseRevision` de um novo envio "manter a minha". */
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

/** `409` de revisão otimista do hábito: a tela oferece "manter a minha" ou "usar a do servidor". */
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

/** Traduz o `409` de revisão; qualquer outro erro volta como veio. */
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

/** Toda escrita de hábito com `baseRevision` mapeia o `409`, como as de rotina. */
async function writeHabit<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = habitConflict(id, error);
    throw conflict ?? error;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5.1)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /habits?archived=`: lista curta, sem paginação, na ordem manual (teto de 300). */
export const listHabits = (includeArchived = false, signal?: AbortSignal): Promise<HabitList> =>
  apiRequest({
    path: '/habits',
    query: includeArchived ? { archived: true } : {},
    schema: habitListSchema,
    ...(signal ? { signal } : {}),
  });

/**
 * `GET /habits/today?day=`: os hábitos agendados no dia com valor, meta, cumprido e a semana.
 * Sem `day`, o servidor usa o dia local de hoje (2.2).
 */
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

/** Janela de estatística: até três anos (2.6 do contrato), com a série agrupada por balde. */
export interface HabitStatsRequest {
  readonly from: string;
  readonly to: string;
  /** Ausente, o servidor usa `day`. */
  readonly bucket?: HabitStatsBucket;
}

/** `GET /habits/:id/stats`: calor, sequências, taxa, série e comparação (5.1). */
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

/* ------------------------------------------------------------------------------------------------
 * Escritas (seção 5.1)
 * ---------------------------------------------------------------------------------------------- */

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

/** Arquivar some das listas ativas sem apagar o histórico (2.4). */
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

/** `PUT /habits/order`: a lista inteira, na nova ordem (mesmo padrão das rotinas). */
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

/** `PUT /habits/:id/logs/:day`: define o valor **absoluto** do dia (2.3). */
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

/** `POST …/increment`: soma no banco; `delta` pode ser negativo e o resultado nunca é < 0. */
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

/** `DELETE …/logs/:day`: zera o dia; "sem linha" e "zero" significam a mesma coisa (2.3). */
export const clearHabitLog = (id: string, day: string): Promise<HabitLogResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/habits/${encode(id)}/logs/${encode(day)}`,
    schema: habitLogResultSchema,
  });
