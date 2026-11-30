import {
  focusListSchema,
  focusMarkInputSchema,
  okSchema,
  type Focus,
  type FocusList,
  type FocusMarkInput,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export const listFocus = (weekStart?: string, signal?: AbortSignal): Promise<FocusList> =>
  apiRequest({
    path: '/tasks/focus',
    query: { weekStart },
    schema: focusListSchema,
    ...(signal ? { signal } : {}),
  });

export const markTaskFocus = (taskId: string, input: FocusMarkInput): Promise<{ ok: true }> =>
  apiRequest({
    method: 'PUT',
    path: `/tasks/${encode(taskId)}/focus`,
    body: focusMarkInputSchema.parse(input),
    schema: okSchema,
  });

export const unmarkTaskFocus = (taskId: string, weekStart: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/tasks/${encode(taskId)}/focus`,
    query: { weekStart },
    schema: okSchema,
  });

export type { Focus, FocusList, FocusMarkInput };
