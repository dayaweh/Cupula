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

/*
 * Uma função por rota. Entradas e saídas são os tipos de `@cupula/contracts`; toda resposta
 * passa pelo schema antes de chegar às telas.
 */

/* ---------- Sessão ---------- */

// As chamadas de sessão são `silent`: quem chama trata o 401 (senha errada) e o 423.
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

/* ---------- Preferências ---------- */

export const getSettings = () => apiRequest({ path: '/settings', schema: settingsSchema });

// Com senha (troca da pasta de backup), o 401 é senha errada e fica com quem chamou.
export const patchSettings = (patch: SettingsPatch) =>
  apiRequest({
    method: 'PATCH',
    path: '/settings',
    body: patch,
    schema: settingsSchema,
    silent: patch.password !== undefined,
  });

/* ---------- Atividades ---------- */

export const listActivity = (cursor: string | undefined, limit: number) =>
  apiRequest({ path: '/activity', query: { cursor, limit }, schema: activityPageSchema });

export const undoActivity = (id: string) =>
  apiRequest({ method: 'POST', path: `/activity/${id}/undo`, schema: activityEntrySchema });

/* ---------- Tags ---------- */

export const listTags = () => apiRequest({ path: '/tags', schema: tagListSchema });

export const createTag = (input: TagCreateInput) =>
  apiRequest({ method: 'POST', path: '/tags', body: input, schema: tagSchema });

export const updateTag = (id: string, input: TagUpdateInput) =>
  apiRequest({ method: 'PATCH', path: `/tags/${id}`, body: input, schema: tagSchema });

export const deleteTag = (id: string) =>
  apiRequest({ method: 'DELETE', path: `/tags/${id}`, schema: okSchema });

/* ---------- Áreas da vida ---------- */

export const listLifeAreas = () => apiRequest({ path: '/life-areas', schema: lifeAreaListSchema });

export const createLifeArea = (input: LifeAreaCreateInput) =>
  apiRequest({ method: 'POST', path: '/life-areas', body: input, schema: lifeAreaSchema });

export const updateLifeArea = (id: string, input: LifeAreaUpdateInput) =>
  apiRequest({ method: 'PATCH', path: `/life-areas/${id}`, body: input, schema: lifeAreaSchema });

export const deleteLifeArea = (id: string) =>
  apiRequest({ method: 'DELETE', path: `/life-areas/${id}`, schema: okSchema });

/** Reordena todas as áreas em uma transação, com uma única entrada de atividade. */
export const reorderLifeAreas = (ids: readonly string[]) =>
  apiRequest({
    method: 'PUT',
    path: '/life-areas/order',
    body: { ids },
    schema: lifeAreaListSchema,
  });

/* ---------- Lembretes ---------- */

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

/* ---------- Notificações ---------- */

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

/* ---------- Busca ---------- */

export const search = (q: string, signal?: AbortSignal) =>
  apiRequest({
    path: '/search',
    query: { q },
    schema: searchResultSchema,
    ...(signal ? { signal } : {}),
  });

/* ---------- Backup, exportação e sistema ---------- */

export const listBackups = () => apiRequest({ path: '/backups', schema: backupListSchema });

export const createBackup = () =>
  apiRequest({ method: 'POST', path: '/backups', schema: backupSchema });

export const verifyBackup = (id: string) =>
  apiRequest({ method: 'POST', path: `/backups/${id}/verify`, schema: backupVerifyResultSchema });

// A exportação pede a senha; o 401 é senha errada e fica com quem chamou.
export const exportData = (password: string) =>
  apiRequest({
    method: 'POST',
    path: '/export',
    body: { password },
    schema: exportResultSchema,
    silent: true,
  });

export const listJobs = () => apiRequest({ path: '/system/jobs', schema: jobListSchema });
