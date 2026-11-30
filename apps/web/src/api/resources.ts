import {
  activityEntrySchema,
  activityPageSchema,
  backupListSchema,
  backupSchema,
  backupVerifyResultSchema,
  exportResultSchema,
  jobListSchema,
  lifeAreaListSchema,
  lifeAreaSchema,
  notificationPageSchema,
  notificationSchema,
  okSchema,
  reminderListSchema,
  reminderSchema,
  searchResultSchema,
  sessionInfoSchema,
  settingsPatchSchema,
  settingsSchema,
  statusSchema,
  tagListSchema,
  tagSchema,
  type ChangePasswordInput,
  type LifeAreaCreateInput,
  type LifeAreaUpdateInput,
  type ReminderCreateInput,
  type ReminderUpdateInput,
  type SettingsPatch,
  type TagCreateInput,
  type TagUpdateInput,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

export const getStatus = (signal?: AbortSignal) =>
  apiRequest({
    path: '/status',
    schema: statusSchema,
    silent: true,
    background: true,
    ...(signal ? { signal } : {}),
  });

export const setupVault = (password: string) =>
  apiRequest({
    method: 'POST',
    path: '/auth/setup',
    body: { password },
    schema: sessionInfoSchema,
    silent: true,
  });

export const login = (password: string) =>
  apiRequest({
    method: 'POST',
    path: '/auth/login',
    body: { password },
    schema: sessionInfoSchema,
    silent: true,
  });

export const unlock = (password: string) =>
  apiRequest({
    method: 'POST',
    path: '/auth/unlock',
    body: { password },
    schema: sessionInfoSchema,
    silent: true,
  });

export const lock = () =>
  apiRequest({ method: 'POST', path: '/auth/lock', schema: okSchema, silent: true });

export const logout = () =>
  apiRequest({ method: 'POST', path: '/auth/logout', schema: okSchema, silent: true });

export const changePassword = (input: ChangePasswordInput) =>
  apiRequest({
    method: 'POST',
    path: '/auth/change-password',
    body: input,
    schema: okSchema,
    silent: true,
  });

export const getSettings = () => apiRequest({ path: '/settings', schema: settingsSchema });

export const patchSettings = (patch: SettingsPatch) =>
  apiRequest({
    method: 'PATCH',
    path: '/settings',
    body: settingsPatchSchema.parse(patch),
    schema: settingsSchema,
    silent: patch.password !== undefined,
  });

export const listActivity = (cursor: string | undefined, limit: number) =>
  apiRequest({ path: '/activity', query: { cursor, limit }, schema: activityPageSchema });

export const undoActivity = (id: string) =>
  apiRequest({ method: 'POST', path: `/activity/${id}/undo`, schema: activityEntrySchema });

export const listTags = () => apiRequest({ path: '/tags', schema: tagListSchema });

export const createTag = (input: TagCreateInput) =>
  apiRequest({ method: 'POST', path: '/tags', body: input, schema: tagSchema });

export const updateTag = (id: string, input: TagUpdateInput) =>
  apiRequest({ method: 'PATCH', path: `/tags/${id}`, body: input, schema: tagSchema });

export const deleteTag = (id: string) =>
  apiRequest({ method: 'DELETE', path: `/tags/${id}`, schema: okSchema });

export const listLifeAreas = () => apiRequest({ path: '/life-areas', schema: lifeAreaListSchema });

export const createLifeArea = (input: LifeAreaCreateInput) =>
  apiRequest({ method: 'POST', path: '/life-areas', body: input, schema: lifeAreaSchema });

export const updateLifeArea = (id: string, input: LifeAreaUpdateInput) =>
  apiRequest({ method: 'PATCH', path: `/life-areas/${id}`, body: input, schema: lifeAreaSchema });

export const deleteLifeArea = (id: string) =>
  apiRequest({ method: 'DELETE', path: `/life-areas/${id}`, schema: okSchema });

export const reorderLifeAreas = (ids: readonly string[]) =>
  apiRequest({
    method: 'PUT',
    path: '/life-areas/order',
    body: { ids },
    schema: lifeAreaListSchema,
  });

export const listReminders = (query: { status?: string; cursor?: string; limit: number }) =>
  apiRequest({
    path: '/reminders',
    query: { status: query.status, cursor: query.cursor, limit: query.limit },
    schema: reminderListSchema,
  });

export const createReminder = (input: ReminderCreateInput) =>
  apiRequest({ method: 'POST', path: '/reminders', body: input, schema: reminderSchema });

export const updateReminder = (id: string, input: ReminderUpdateInput) =>
  apiRequest({ method: 'PATCH', path: `/reminders/${id}`, body: input, schema: reminderSchema });

export const deleteReminder = (id: string) =>
  apiRequest({ method: 'DELETE', path: `/reminders/${id}`, schema: okSchema });

export const listNotifications = (options: {
  unreadOnly: boolean;
  limit: number;
  background?: boolean;
}) =>
  apiRequest({
    path: '/notifications',
    query: { unreadOnly: options.unreadOnly ? true : undefined, limit: options.limit },
    schema: notificationPageSchema,
    background: options.background === true,
  });

export const markNotificationRead = (id: string) =>
  apiRequest({ method: 'POST', path: `/notifications/${id}/read`, schema: notificationSchema });

export const search = (q: string, signal?: AbortSignal) =>
  apiRequest({
    path: '/search',
    query: { q },
    schema: searchResultSchema,
    ...(signal ? { signal } : {}),
  });

export const listBackups = () => apiRequest({ path: '/backups', schema: backupListSchema });

export const createBackup = () =>
  apiRequest({ method: 'POST', path: '/backups', schema: backupSchema });

export const verifyBackup = (id: string) =>
  apiRequest({ method: 'POST', path: `/backups/${id}/verify`, schema: backupVerifyResultSchema });

export const exportData = (password: string) =>
  apiRequest({
    method: 'POST',
    path: '/export',
    body: { password },
    schema: exportResultSchema,
    silent: true,
  });

export const listJobs = () => apiRequest({ path: '/system/jobs', schema: jobListSchema });
