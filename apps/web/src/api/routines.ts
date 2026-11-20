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

const encode = encodeURIComponent;

export function isRoutineConflict(error: unknown): error is RevisionConflictError {
  return isRevisionConflict(error) && error.entity === 'routine';
}

async function writeRoutine<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = revisionConflict('routine', id, error);
    throw conflict ?? error;
  }
}

export const listRoutines = (signal?: AbortSignal): Promise<RoutineList> =>
  apiRequest({
    path: '/routines',
    schema: routineListSchema,
    ...(signal ? { signal } : {}),
  });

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

export const replaceRoutineSteps = (id: string, input: RoutineStepsInput): Promise<RoutineDetail> =>
  writeRoutine(id, () =>
    apiRequest({
      method: 'PUT',
      path: `/routines/${encode(id)}/steps`,
      body: input,
      schema: routineDetailSchema,
    }),
  );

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
