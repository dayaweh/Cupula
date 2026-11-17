import type {
  HabitCreateInput,
  HabitToday,
  HabitTodayItem,
  HabitUpdateInput,
  HabitWeekProgress,
} from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as habitsApi from './habits.ts';
import type { HabitStatsRequest } from './habits.ts';
import { goalsKeys } from './goals-hooks.ts';

/**
 * Hooks de Hábitos (contrato da fase 4, seções 2.3, 2.5, 5.1, 5.5 e I2/I4).
 *
 * Regra de cache: nada de invalidação global e **uma chave por dia** (`['habits','today',dia]`,
 * com o dia resolvido no fuso do usuário; nunca `null`). Cada escrita invalida só o que mudou:
 * - **registrar** (definir, incrementar ou zerar) é **otimista** no retrato do dia e, no erro,
 *   devolve o retrato anterior (REV-4-03). Ao assentar, refaz o dia inteiro, as estatísticas do
 *   hábito, a agenda (o chip mostra o valor, I1) e as metas (a meta de hábito lê o registro, I4);
 * - **criar, editar, arquivar, reordenar ou excluir** refaz a lista, o dia, a agenda, as metas,
 *   a atividade e a busca;
 * - **editar com `baseRevision`** deixa o `HabitConflictError` subir, como nas rotinas: o cache
 *   não é tocado em conflito, para a tela recarregar do servidor.
 *
 * Este arquivo é o único lugar de hábitos com React: `habits.ts` é cliente puro.
 */

export const habitsKeys = {
  /** Prefixo de tudo que é hábito (5.5). */
  all: ['habits'] as const,
  lists: ['habits', 'list'] as const,
  list: (includeArchived: boolean) => ['habits', 'list', includeArchived] as const,
  todayAll: ['habits', 'today'] as const,
  /**
   * Retrato do dia. A chave é **canônica**: sempre o dia resolvido no fuso do usuário
   * (`todayInZone`), nunca `null`. As telas pedem o mesmo dia que o registro vai mutar, então
   * o otimista encontra o retrato em cache (REV-4-03).
   */
  today: (day: string) => ['habits', 'today', day] as const,
  details: ['habits', 'item'] as const,
  detail: (id: string) => ['habits', 'item', id] as const,
  /** Prefixo das estatísticas de um hábito: uma chave por janela e balde (5.5). */
  statsAll: (id: string) => ['habits', id, 'stats'] as const,
  stats: (id: string, query: HabitStatsRequest) =>
    ['habits', id, 'stats', query.from, query.to, query.bucket ?? 'day'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/** Escritas que mudam a identidade do hábito: listas, dia, agenda, metas, atividade e busca. */
function habitWriteKeys(id?: string): QueryKey[] {
  return [
    habitsKeys.all,
    ...(id === undefined ? [] : [habitsKeys.detail(id)]),
    agendaKeys.feeds,
    goalsKeys.all,
    agendaKeys.activity,
    agendaKeys.search,
  ];
}

/**
 * Depois de um registro, o dia e as estatísticas do hábito mudam; a agenda mostra o valor
 * (I1) e a meta ligada lê o registro (I4), então as três famílias são refeitas.
 */
function habitLogKeys(id: string): QueryKey[] {
  return [habitsKeys.todayAll, habitsKeys.statsAll(id), agendaKeys.feeds, goalsKeys.all];
}

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5.1)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /habits`: a lista na ordem manual; arquivados ficam de fora por padrão (2.4). */
export function useHabits(includeArchived = false) {
  return useQuery({
    queryKey: habitsKeys.list(includeArchived),
    queryFn: ({ signal }) => habitsApi.listHabits(includeArchived, signal),
  });
}

/** `GET /habits/today`: os hábitos agendados no dia, para a Início e a tela de hábitos. */
export function useHabitToday(day: string) {
  return useQuery({
    queryKey: habitsKeys.today(day),
    queryFn: ({ signal }) => habitsApi.listHabitToday(day, signal),
  });
}

export function useHabit(id: string, enabled = true) {
  return useQuery({
    queryKey: habitsKeys.detail(id),
    queryFn: ({ signal }) => habitsApi.getHabit(id, signal),
    enabled: enabled && id.length > 0,
  });
}

/** `GET /habits/:id/stats`: calor, sequência, taxa, série e comparação (4.1). */
export function useHabitStats(id: string, query: HabitStatsRequest, enabled = true) {
  return useQuery({
    queryKey: habitsKeys.stats(id, query),
    queryFn: ({ signal }) => habitsApi.getHabitStats(id, query, signal),
    enabled: enabled && id.length > 0,
  });
}

/* ------------------------------------------------------------------------------------------------
 * Registro do dia: otimista, com reversão (7.3)
 * ---------------------------------------------------------------------------------------------- */

/** Cumprido com a meta **atual** (2.3): caixa em 1, quantidade em `value >= target`. */
export function isHabitDone(
  kind: HabitTodayItem['kind'],
  target: number | null,
  value: number,
): boolean {
  if (kind === 'check') return value >= 1;
  return target !== null && value >= target;
}

/** A semana anda junto com o dia: cumprir soma 1, desfazer tira 1, dentro de 0–7 (2.5). */
export function shiftWeekProgress(
  week: HabitWeekProgress,
  wasDone: boolean,
  done: boolean,
): HabitWeekProgress {
  if (wasDone === done) return week;
  return { ...week, done: Math.min(7, Math.max(0, week.done + (done ? 1 : -1))) };
}

/**
 * Aplica o valor **absoluto** do dia no retrato de `GET /habits/today` já em cache. O item que
 * não está no dia fica intocado: só o hábito acionado muda, como no servidor.
 */
export function applyHabitValue(today: HabitToday, habitId: string, value: number): HabitToday {
  const items = today.items.map((item) => {
    if (item.habitId !== habitId) return item;
    const done = isHabitDone(item.kind, item.target, value);
    return {
      ...item,
      value,
      done,
      week: shiftWeekProgress(item.week, item.done, done),
    };
  });
  return { ...today, items };
}

/**
 * Aplica um incremento no retrato em cache, com piso em 0 (4.2: o resultado nunca é negativo).
 * Sem o item no dia, devolve o retrato como veio.
 */
export function applyHabitIncrement(today: HabitToday, habitId: string, delta: number): HabitToday {
  const item = today.items.find((entry) => entry.habitId === habitId);
  if (item === undefined) return today;
  return applyHabitValue(today, habitId, Math.max(0, item.value + delta));
}

interface HabitLogSnapshot {
  readonly key: QueryKey;
  readonly previous: HabitToday;
}

interface HabitLogContext {
  readonly snapshots: readonly HabitLogSnapshot[];
}

/**
 * Retratos de `today` em cache cujo dia é o mutado. A chave canônica é uma só, mas uma tela
 * antiga pode ter deixado um retrato do mesmo dia em outra chave; atualizar todos mantém o
 * cache coerente. Outro dia nunca é tocado.
 */
function snapshotsOfDay(client: QueryClient, day: string): HabitLogSnapshot[] {
  const snapshots: HabitLogSnapshot[] = [];
  for (const [key, data] of client.getQueriesData<HabitToday>({
    queryKey: habitsKeys.todayAll,
  })) {
    if (data !== undefined && data.day === day) snapshots.push({ key, previous: data });
  }
  return snapshots;
}

/** Os três registros compartilham o mesmo retrato otimista e a mesma reversão. */
function useHabitLogMutation<TVariables extends { readonly habitId: string; readonly day: string }>(
  mutationFn: (variables: TVariables) => Promise<unknown>,
  optimistic: (today: HabitToday, variables: TVariables) => HabitToday,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onMutate: async (variables: TVariables): Promise<HabitLogContext> => {
      const key = habitsKeys.today(variables.day);
      await client.cancelQueries({ queryKey: key });
      const snapshots = snapshotsOfDay(client, variables.day);
      for (const snapshot of snapshots) {
        client.setQueryData<HabitToday>(snapshot.key, optimistic(snapshot.previous, variables));
      }
      return { snapshots };
    },
    onError: (
      _error: unknown,
      _variables: TVariables,
      context: HabitLogContext | undefined,
    ): void => {
      for (const snapshot of context?.snapshots ?? []) {
        client.setQueryData(snapshot.key, snapshot.previous);
      }
    },
    onSettled: (_result: unknown, _error: unknown, variables: TVariables): Promise<unknown> =>
      invalidate(client, habitLogKeys(variables.habitId)),
  });
}

export interface SetHabitLogVariables {
  readonly habitId: string;
  readonly day: string;
  /** Valor absoluto do dia (2.3). */
  readonly value: number;
}

/** `PUT /habits/:id/logs/:day`: define o dia; a tela aplica o valor antes da resposta. */
export function useSetHabitLog() {
  return useHabitLogMutation<SetHabitLogVariables>(
    (variables) =>
      habitsApi.setHabitLog(variables.habitId, variables.day, { value: variables.value }),
    (today, variables) => applyHabitValue(today, variables.habitId, variables.value),
  );
}

export interface IncrementHabitLogVariables {
  readonly habitId: string;
  readonly day: string;
  /** Pode ser negativo (botão −); o servidor nunca deixa o dia abaixo de 0 (4.2). */
  readonly delta: number;
}

/** `POST …/increment`: o toque rápido; soma no servidor e a tela anda junto (2.3). */
export function useIncrementHabitLog() {
  return useHabitLogMutation<IncrementHabitLogVariables>(
    (variables) =>
      habitsApi.incrementHabitLog(variables.habitId, variables.day, {
        delta: variables.delta,
      }),
    (today, variables) => applyHabitIncrement(today, variables.habitId, variables.delta),
  );
}

export interface ClearHabitLogVariables {
  readonly habitId: string;
  readonly day: string;
}

/** `DELETE …/logs/:day`: zera o dia; o item volta a 0 e a semana recua um, se era cumprido. */
export function useClearHabitLog() {
  return useHabitLogMutation<ClearHabitLogVariables>(
    (variables) => habitsApi.clearHabitLog(variables.habitId, variables.day),
    (today, variables) => applyHabitValue(today, variables.habitId, 0),
  );
}

/* ------------------------------------------------------------------------------------------------
 * Escritas de cadastro (seção 5.1)
 * ---------------------------------------------------------------------------------------------- */

export function useCreateHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: HabitCreateInput) => habitsApi.createHabit(input),
    onSuccess: (habit) => {
      client.setQueryData(habitsKeys.detail(habit.id), habit);
      return invalidate(client, habitWriteKeys(habit.id));
    },
  });
}

export interface UpdateHabitVariables {
  readonly id: string;
  readonly input: HabitUpdateInput;
}

/** Conflito de revisão sobe como `HabitConflictError`; o cache só é tocado no sucesso. */
export function useUpdateHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateHabitVariables) => habitsApi.updateHabit(id, input),
    onSuccess: (habit, variables) => {
      client.setQueryData(habitsKeys.detail(variables.id), habit);
      return invalidate(client, habitWriteKeys(habit.id));
    },
  });
}

export function useArchiveHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => habitsApi.archiveHabit(id),
    onSuccess: (habit) => {
      client.setQueryData(habitsKeys.detail(habit.id), habit);
      return invalidate(client, habitWriteKeys(habit.id));
    },
  });
}

export function useUnarchiveHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => habitsApi.unarchiveHabit(id),
    onSuccess: (habit) => {
      client.setQueryData(habitsKeys.detail(habit.id), habit);
      return invalidate(client, habitWriteKeys(habit.id));
    },
  });
}

/** Reordenar muda só a ordem da lista: o dia e as estatísticas continuam valendo. */
export function useReorderHabits() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => habitsApi.reorderHabits(orderedIds),
    onSuccess: () => invalidate(client, [habitsKeys.lists, agendaKeys.activity]),
  });
}

export function useDeleteHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => habitsApi.deleteHabit(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: habitsKeys.detail(id), exact: true });
      return invalidate(client, habitWriteKeys(id));
    },
  });
}
