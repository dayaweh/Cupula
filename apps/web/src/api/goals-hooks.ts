import type {
  GoalCheckinInput,
  GoalCreateInput,
  GoalMilestoneCreateInput,
  GoalMilestoneUpdateInput,
  GoalUpdateInput,
} from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as goalsApi from './goals.ts';
import type { GoalListRequest } from './goals.ts';

/**
 * Hooks de Metas (contrato da fase 4, seções 2.6, 4.3, 5.2 e 5.5).
 *
 * Regra de cache: nada de invalidação global. Toda escrita de meta refaz a lista (o progresso
 * resumido acompanha, 5.2), o detalhe, o progresso e a atividade; **editar com `baseRevision`**
 * deixa o `GoalConflictError` subir, como nas rotinas, sem tocar no cache — a tela recarrega do
 * servidor e oferece "manter a minha" ou "usar a do servidor".
 *
 * Meta alimentada por hábito (I4) não tem invalidação aqui: quem registra o hábito refaz
 * `['goals']` em `habits-hooks.ts`, porque o registro é que muda o valor.
 *
 * Este arquivo é o único lugar de metas com React: `goals.ts` é cliente puro.
 */

export const goalsKeys = {
  /** Prefixo de tudo que é meta (5.5). */
  all: ['goals'] as const,
  lists: ['goals', 'list'] as const,
  list: (query: GoalListRequest) =>
    ['goals', 'list', query.status ?? null, query.includeArchived === true] as const,
  details: ['goals', 'item'] as const,
  detail: (id: string) => ['goals', 'item', id] as const,
  /** `['goals', id, 'progress']`: série real, ideal e projeção (5.5). */
  progress: (id: string) => ['goals', id, 'progress'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/**
 * Escritas que mudam o progresso da meta: lista, detalhe e a série. O progresso também
 * depende dos marcos e dos check-ins, então os três caminhos usam a mesma lista de chaves.
 */
function goalWriteKeys(id?: string): QueryKey[] {
  return [
    goalsKeys.all,
    ...(id === undefined ? [] : [goalsKeys.detail(id), goalsKeys.progress(id)]),
    agendaKeys.activity,
    agendaKeys.search,
  ];
}

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /goals?status=&archived=`: lista com o progresso resumido. */
export function useGoals(query: GoalListRequest = {}) {
  return useQuery({
    queryKey: goalsKeys.list(query),
    queryFn: ({ signal }) => goalsApi.listGoals(query, signal),
  });
}

export function useGoal(id: string, enabled = true) {
  return useQuery({
    queryKey: goalsKeys.detail(id),
    queryFn: ({ signal }) => goalsApi.getGoal(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useGoalProgress(id: string, enabled = true) {
  return useQuery({
    queryKey: goalsKeys.progress(id),
    queryFn: ({ signal }) => goalsApi.getGoalProgress(id, signal),
    enabled: enabled && id.length > 0,
  });
}

/* ------------------------------------------------------------------------------------------------
 * Escritas (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

export function useCreateGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GoalCreateInput) => goalsApi.createGoal(input),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export interface UpdateGoalVariables {
  readonly id: string;
  readonly input: GoalUpdateInput;
}

/** Conflito de revisão sobe como `GoalConflictError`; o cache só é tocado no sucesso. */
export function useUpdateGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateGoalVariables) => goalsApi.updateGoal(id, input),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(variables.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export function useArchiveGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.archiveGoal(id),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export function useUnarchiveGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.unarchiveGoal(id),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

/** Concluir à mão (`boolean`/`milestones`): o detalhe e a série refletem o estado novo. */
export function useCompleteGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.completeGoal(id),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export function useReopenGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.reopenGoal(id),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

/** Reordenar muda só a ordem das listas; progresso e detalhe continuam valendo. */
export function useReorderGoals() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => goalsApi.reorderGoals(orderedIds),
    onSuccess: () => invalidate(client, [goalsKeys.lists, agendaKeys.activity]),
  });
}

export function useDeleteGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.deleteGoal(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: goalsKeys.detail(id), exact: true });
      client.removeQueries({ queryKey: goalsKeys.progress(id), exact: true });
      return invalidate(client, [goalsKeys.all, agendaKeys.activity, agendaKeys.search]);
    },
  });
}

/* ------------------------------------------------------------------------------------------------
 * Progresso manual: registros e marcos (seções 2.6 e 5.2)
 * ---------------------------------------------------------------------------------------------- */

export interface AddGoalCheckinVariables {
  readonly id: string;
  readonly input: GoalCheckinInput;
}

/**
 * `POST /goals/:id/checkins`: o último registro vira o valor atual (2.6). A rota devolve a
 * meta inteira, então a resposta já semeia o detalhe e a série é refeita (QA-4-01).
 */
export function useAddGoalCheckin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AddGoalCheckinVariables) => goalsApi.addGoalCheckin(id, input),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface RemoveGoalCheckinVariables {
  readonly id: string;
  readonly checkinId: string;
}

export function useRemoveGoalCheckin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, checkinId }: RemoveGoalCheckinVariables) =>
      goalsApi.removeGoalCheckin(id, checkinId),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface AddGoalMilestoneVariables {
  readonly id: string;
  readonly input: GoalMilestoneCreateInput;
}

/** Marco novo muda o percentual da meta por marcos (2.6); a resposta é a meta atualizada. */
export function useAddGoalMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AddGoalMilestoneVariables) => goalsApi.addGoalMilestone(id, input),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface UpdateGoalMilestoneVariables {
  readonly id: string;
  readonly milestoneId: string;
  readonly input: GoalMilestoneUpdateInput;
}

export function useUpdateGoalMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, milestoneId, input }: UpdateGoalMilestoneVariables) =>
      goalsApi.updateGoalMilestone(id, milestoneId, input),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface RemoveGoalMilestoneVariables {
  readonly id: string;
  readonly milestoneId: string;
}

export function useRemoveGoalMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, milestoneId }: RemoveGoalMilestoneVariables) =>
      goalsApi.removeGoalMilestone(id, milestoneId),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface ReorderGoalMilestonesVariables {
  readonly id: string;
  readonly orderedIds: readonly string[];
}

export function useReorderGoalMilestones() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, orderedIds }: ReorderGoalMilestonesVariables) =>
      goalsApi.reorderGoalMilestones(id, orderedIds),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(variables.id), goal);
      return invalidate(client, [goalsKeys.all, agendaKeys.activity]);
    },
  });
}
