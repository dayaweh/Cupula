import {
  googleCalendarListSchema,
  googleConflictListSchema,
  googleConnectResultSchema,
  googleDisconnectResultSchema,
  googleStatusSchema,
  googleSyncResultSchema,
  type GoogleCalendarList,
  type GoogleCalendarsInput,
  type GoogleConflictList,
  type GoogleConnectResult,
  type GoogleDisconnectInput,
  type GoogleDisconnectResult,
  type GoogleStatus,
  type GoogleSyncResult,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

export const getGoogleStatus = (signal?: AbortSignal): Promise<GoogleStatus> =>
  apiRequest({
    path: '/integrations/google/status',
    schema: googleStatusSchema,
    ...(signal ? { signal } : {}),
  });

export const startGoogleConnect = (): Promise<GoogleConnectResult> =>
  apiRequest({
    method: 'POST',
    path: '/integrations/google/connect',
    schema: googleConnectResultSchema,
  });

export const getGoogleCalendars = (signal?: AbortSignal): Promise<GoogleCalendarList> =>
  apiRequest({
    path: '/integrations/google/calendars',
    schema: googleCalendarListSchema,
    ...(signal ? { signal } : {}),
  });

export const putGoogleCalendars = (input: GoogleCalendarsInput): Promise<GoogleCalendarList> =>
  apiRequest({
    method: 'PUT',
    path: '/integrations/google/calendars',
    body: input,
    schema: googleCalendarListSchema,
  });

export const syncGoogleNow = (): Promise<GoogleSyncResult> =>
  apiRequest({
    method: 'POST',
    path: '/integrations/google/sync',
    schema: googleSyncResultSchema,
  });

export const disconnectGoogle = (input: GoogleDisconnectInput): Promise<GoogleDisconnectResult> =>
  apiRequest({
    method: 'POST',
    path: '/integrations/google/disconnect',
    body: input,
    schema: googleDisconnectResultSchema,
  });

export const getGoogleConflicts = (
  limit?: number,
  signal?: AbortSignal,
): Promise<GoogleConflictList> =>
  apiRequest({
    path: '/integrations/google/conflicts',
    query: { limit },
    schema: googleConflictListSchema,
    ...(signal ? { signal } : {}),
  });
