import {
  routineDayListSchema,
  routineDayStatusSchema,
  routineDeleteResultSchema,
  routineDetailSchema,
  routineListSchema,
  type RoutineCheckInput,
  type RoutineCreateInput,
  type RoutineDayList,
  type RoutineDayStatus,
  type RoutineDetail,
  type RoutineList,
  type RoutineStepsInput,
  type RoutineUpdateInput,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';
import { isRevisionConflict, revisionConflict, type RevisionConflictError } from './calendar.ts';

/**
 * Cliente de Rotinas (contrato da fase 2, seções 5.4 e 5.7).
 *
 * Rotina é ritual do dia, não evento: `days_of_week` no lugar de `rrule`, passos ordenados e
 * uma marcação por passo e por dia (2.5). As escritas levam `baseRevision` e o `409` de
 * revisão (2.8) vira `RevisionConflictError` com `entity: 'routine'`.
 */

const encode = encodeURIComponent;

export function isRoutineConflict(error: unknown): error is RevisionConflictError {
  return isRevisionConflict(error) && error.entity === 'routine';
}

/** Toda escrita de rotina mapeia o `409` de revisão, como as de evento e tarefa. */
async function writeRoutine<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = revisionConflict('routine', id, error);
    throw conflict ?? error;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5.4)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /routines`: lista curta (teto de 50), sem paginação, com os passos de cada rotina. */
export const listRoutines = (signal?: AbortSignal): Promise<RoutineList> =>
  apiRequest({
    path: '/routines',
    schema: routineListSchema,
    ...(signal ? { signal } : {}),
  });

/**
 * `GET /routines/today`: as rotinas ativas no dia, com o estado de cada passo. Sem `date`,
 * o servidor usa o dia local de hoje.
 */
export const listRoutineDay = (date?: string, signal?: AbortSignal): Promise<RoutineDayList> =>
  apiRequest({
    path: '/routines/today',
    query: { date },
    schema: routineDayListSchema,
    ...(signal ? { signal } : {}),
  });

export const getRoutine = (id: string, signal?: AbortSignal): Promise<RoutineDetail> =>
  apiRequest({
    path: `/routines/${encode(id)}`,
    schema: routineDetailSchema,
    ...(signal ? { signal } : {}),
  });

/* ------------------------------------------------------------------------------------------------
 * Escritas (seção 5.4)
 * ---------------------------------------------------------------------------------------------- */

export const createRoutine = (input: RoutineCreateInput): Promise<RoutineDetail> =>
  apiRequest({ method: 'POST', path: '/routines', body: input, schema: routineDetailSchema });

export const updateRoutine = (id: string, input: RoutineUpdateInput): Promise<RoutineDetail> =>
  writeRoutine(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/routines/${encode(id)}`,
      body: input,
      schema: routineDetailSchema,
    }),
  );

/**
 * `PUT /routines/:id/steps`: a lista completa, na ordem final. Passo sem `id` é criado; o que
 * não veio na lista é excluído (as marcações antigas continuam no histórico do dia).
 */
export const replaceRoutineSteps = (id: string, input: RoutineStepsInput): Promise<RoutineDetail> =>
  writeRoutine(id, () =>
    apiRequest({
      method: 'PUT',
      path: `/routines/${encode(id)}/steps`,
      body: input,
      schema: routineDetailSchema,
    }),
  );

/** `POST /routines/:id/check`: marca ou desmarca um passo num dia e devolve o dia inteiro. */
export const checkRoutineStep = (id: string, input: RoutineCheckInput): Promise<RoutineDayStatus> =>
  apiRequest({
    method: 'POST',
    path: `/routines/${encode(id)}/check`,
    body: input,
    schema: routineDayStatusSchema,
  });

export const deleteRoutine = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/routines/${encode(id)}`,
    schema: routineDeleteResultSchema,
  });
