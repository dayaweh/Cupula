import type {
  LifeAreaCreateInput,
  LifeAreaUpdateInput,
  ReminderCreateInput,
  ReminderUpdateInput,
  SettingsPatch,
  TagCreateInput,
  TagUpdateInput,
} from '@cupula/contracts';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import * as api from './resources.ts';
import { habitsKeys } from './habits-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';
import { lifeWheelKeys } from './life-wheel-hooks.ts';

/** Chaves de cache, uma por recurso. */
export const queryKeys = {
  settings: ['settings'],
  activity: ['activity'],
  tags: ['tags'],
  lifeAreas: ['life-areas'],
  reminders: ['reminders'],
  notifications: ['notifications'],
  unreadNotifications: ['notifications', 'unread'],
  recentNotifications: ['notifications', 'recent'],
  search: ['search'],
  backups: ['backups'],
  jobs: ['jobs'],
} as const satisfies Record<string, QueryKey>;

const ACTIVITY_PAGE_SIZE = 30;
/** Cursor da primeira página do log: nenhum. */
const FIRST_PAGE: string | undefined = undefined;
const NOTIFICATION_LIMIT = 30;
/** Teto do contador do sino: acima disso mostra "99+". */
export const UNREAD_LIMIT = 100;
export const NOTIFICATION_POLL_MS = 60_000;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/* ---------- Preferências ---------- */

export function useSettings() {
  return useQuery({ queryKey: queryKeys.settings, queryFn: api.getSettings });
}

export function usePatchSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsPatch) => api.patchSettings(patch),
    onSuccess: (settings) => {
      client.setQueryData(queryKeys.settings, settings);
      return invalidate(client, [queryKeys.activity, queryKeys.jobs]);
    },
  });
}

/* ---------- Atividades ---------- */

export function useActivity() {
  return useInfiniteQuery({
    queryKey: queryKeys.activity,
    queryFn: ({ pageParam }) => api.listActivity(pageParam, ACTIVITY_PAGE_SIZE),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useUndoActivity() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.undoActivity(id),
    // Desfazer pode mexer em qualquer recurso: todas as listas são refeitas.
    onSuccess: () => client.invalidateQueries(),
  });
}

/* ---------- Tags ---------- */

export function useTags() {
  return useQuery({ queryKey: queryKeys.tags, queryFn: api.listTags });
}

const tagKeys = [queryKeys.tags, queryKeys.activity];

export function useCreateTag() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: TagCreateInput) => api.createTag(input),
    onSuccess: () => invalidate(client, tagKeys),
  });
}

export function useUpdateTag() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: TagUpdateInput }) => api.updateTag(id, input),
    onSuccess: () => invalidate(client, tagKeys),
  });
}

export function useDeleteTag() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteTag(id),
    onSuccess: () => invalidate(client, tagKeys),
  });
}

/* ---------- Áreas da vida ---------- */

export function useLifeAreas() {
  return useQuery({ queryKey: queryKeys.lifeAreas, queryFn: api.listLifeAreas });
}

const lifeAreaKeys = [queryKeys.lifeAreas, queryKeys.activity];

export function useCreateLifeArea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: LifeAreaCreateInput) => api.createLifeArea(input),
    onSuccess: () => invalidate(client, lifeAreaKeys),
  });
}

export function useUpdateLifeArea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: LifeAreaUpdateInput }) =>
      api.updateLifeArea(id, input),
    onSuccess: () => invalidate(client, lifeAreaKeys),
  });
}

export function useDeleteLifeArea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteLifeArea(id),
    // Apagar área não apaga hábito nem meta (I7): eles ficam "sem área". O cache deles
    // precisa acompanhar na hora, senão o formulário reenvia o `lifeAreaId` antigo e recebe
    // 404 (REV-4-10). A Roda também lê as áreas.
    onSuccess: () =>
      invalidate(client, [...lifeAreaKeys, habitsKeys.all, goalsKeys.all, lifeWheelKeys.all]),
  });
}

/** Grava a ordem inteira de uma vez: uma transação e uma entrada de atividade. */
export function useReorderLifeAreas() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => api.reorderLifeAreas(orderedIds),
    onSettled: () => invalidate(client, lifeAreaKeys),
  });
}

/* ---------- Lembretes ---------- */

export const REMINDER_PAGE_SIZE = 20;
/** Só os que ainda pedem ação: concluídos e dispensados ficam fora do cartão. */
export const OPEN_REMINDER_STATUSES = 'pending,fired';

export function useReminders() {
  return useInfiniteQuery({
    queryKey: queryKeys.reminders,
    queryFn: ({ pageParam }) =>
      api.listReminders(
        pageParam === undefined
          ? { status: OPEN_REMINDER_STATUSES, limit: REMINDER_PAGE_SIZE }
          : { status: OPEN_REMINDER_STATUSES, limit: REMINDER_PAGE_SIZE, cursor: pageParam },
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

const reminderKeys = [queryKeys.reminders, queryKeys.activity, queryKeys.search];

export function useCreateReminder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ReminderCreateInput) => api.createReminder(input),
    onSuccess: () => invalidate(client, reminderKeys),
  });
}

export function useUpdateReminder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ReminderUpdateInput }) =>
      api.updateReminder(id, input),
    onSuccess: () => invalidate(client, reminderKeys),
  });
}

export function useDeleteReminder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteReminder(id),
    onSuccess: () => invalidate(client, reminderKeys),
  });
}

/* ---------- Notificações ---------- */

/**
 * Não lidas, para o contador do sino: refaz a cada 60 s e quando a janela volta ao foco.
 * Toda busca do contador é de fundo: não renova a sessão no servidor.
 */
export function useUnreadNotifications() {
  return useQuery({
    queryKey: queryKeys.unreadNotifications,
    queryFn: () =>
      api.listNotifications({ unreadOnly: true, limit: UNREAD_LIMIT, background: true }),
    refetchInterval: NOTIFICATION_POLL_MS,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
}

/** As mais recentes, lidas ou não, para a lista do popover. */
export function useRecentNotifications(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.recentNotifications,
    queryFn: () => api.listNotifications({ unreadOnly: false, limit: NOTIFICATION_LIMIT }),
    enabled,
    staleTime: 0,
  });
}

export function useMarkNotificationRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.markNotificationRead(id),
    onSuccess: () => invalidate(client, [queryKeys.notifications, queryKeys.activity]),
  });
}

/* ---------- Busca ---------- */

export function useSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: [...queryKeys.search, q],
    queryFn: ({ signal }) => api.search(q, signal),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
  });
}

/* ---------- Backup, exportação e sistema ---------- */

export function useBackups() {
  return useQuery({ queryKey: queryKeys.backups, queryFn: api.listBackups });
}

export function useCreateBackup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.createBackup(),
    onSuccess: () => invalidate(client, [queryKeys.backups, queryKeys.activity]),
  });
}

export function useVerifyBackup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.verifyBackup(id),
    onSuccess: () => invalidate(client, [queryKeys.backups, queryKeys.activity]),
  });
}

export function useExportData() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (password: string) => api.exportData(password),
    onSuccess: () => invalidate(client, [queryKeys.activity]),
  });
}

export function useJobs() {
  return useQuery({ queryKey: queryKeys.jobs, queryFn: api.listJobs });
}
