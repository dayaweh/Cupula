import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';
import { queryKeys } from './hooks.ts';
import { notesKeys } from './notes-hooks.ts';
import { createProject as createProjectRequest, updateProject } from './projects.ts';
import {
  projectsKeys,
  useCreateProject,
  useCreateProjectStatus,
  useCreateTimeBlock,
  useProjectBoard,
  useProjectOverview,
  useSetProjectArea,
  useUpdateProject,
} from './projects-hooks.ts';

/*
 * Hooks de Projetos (contrato da fase 6, seção 5.8).
 *
 * O que está em teste: as chaves, a lista do quadro e as invalidações. Escrita de projeto e
 * status refaz `['projects']`, `['agenda']` e `['search']`; escrita de tarefa (o bloco)
 * refaz também `['goals']`; a área refaz `['projects']` e `['life-areas']`; o `409` sobe sem
 * tocar no cache.
 */

function setup() {
  const api = new FakeApi().install();
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { api, client, wrapper };
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('chaves de cache de projetos (5.8)', () => {
  it('usa o prefixo `projects`, a view com filtros, o detalhe e as chaves derivadas', () => {
    expect(projectsKeys.all).toEqual(['projects']);
    expect(projectsKeys.board({ cupolaId: 'c1', statusKind: 'active', q: 'reforma' })).toEqual([
      'projects',
      'c1',
      'board',
      'active',
      null,
      null,
      'reforma',
    ]);
    expect(projectsKeys.list({})).toEqual(['projects', null, 'list', null, null, null, null]);
    expect(projectsKeys.detail('p1')).toEqual(['projects', 'p1']);
    expect(projectsKeys.tasks('p1')).toEqual(['projects', 'p1', 'tasks']);
    expect(projectsKeys.agenda('p1', { from: 1, to: 2 })).toEqual([
      'projects',
      'p1',
      'agenda',
      1,
      2,
    ]);
    expect(projectsKeys.overview).toEqual(['projects', 'overview']);
    expect(projectsKeys.statuses('c1')).toEqual(['project-statuses', 'c1']);
  });
});

describe('hooks de projetos: consultas', () => {
  it('carrega o quadro com o progresso calculado no servidor', async () => {
    const { api, wrapper } = setup();
    const project = api.addProject('Reforma');
    api.addTask('Demolir', { projectId: project.id, status: 'done' });
    api.addTask('Pintar', { projectId: project.id });

    const board = renderHook(() => useProjectBoard(), { wrapper });
    await waitFor(() => {
      expect(board.result.current.isSuccess).toBe(true);
    });
    const card = board.result.current.data?.statuses
      .flatMap((group) => group.projects)
      .find((item) => item.name === 'Reforma');
    expect(card?.progress).toEqual({ percent: 50, mode: 'tasks', done: 1, total: 2 });
    expect(card?.tasksOpen).toBe(1);
  });

  it('carrega o cartão da Início', async () => {
    const { api, wrapper } = setup();
    api.addProject('Reforma', { dueDay: '2026-11-25' });

    const overview = renderHook(() => useProjectOverview(), { wrapper });
    await waitFor(() => {
      expect(overview.result.current.isSuccess).toBe(true);
    });
    expect(overview.result.current.data?.upcoming[0]?.title).toBe('Reforma');
  });
});

describe('hooks de projetos: invalidação', () => {
  it('criar projeto semeia o detalhe e refaz projetos, agenda e busca', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(projectsKeys.board({}), { statuses: [] });
    client.setQueryData(agendaKeys.feeds, { items: [] });
    client.setQueryData(agendaKeys.search, { items: [] });
    client.setQueryData(goalsKeys.all, { items: [] });

    const create = renderHook(() => useCreateProject(), { wrapper });
    let createdId = '';
    await act(async () => {
      const created = await create.result.current.mutateAsync({ name: 'Reforma' });
      createdId = created.id;
    });

    expect(client.getQueryData(projectsKeys.detail(createdId))).toBeDefined();
    expect(invalidated(client, projectsKeys.board({}))).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(true);
    expect(invalidated(client, agendaKeys.search)).toBe(true);
    expect(invalidated(client, goalsKeys.all)).toBe(false);
  });

  it('editar com baseRevision vencida sobe o conflito e não invalida o quadro', async () => {
    const { api, client, wrapper } = setup();
    const project = await createProjectRequest({ name: 'Reforma' });
    await updateProject(project.id, { baseRevision: 1, name: 'Reforma 2' });
    client.setQueryData(projectsKeys.board({}), { statuses: [] });

    const update = renderHook(() => useUpdateProject(), { wrapper });
    const error = await failureOf(
      update.result.current.mutateAsync({
        id: project.id,
        input: { baseRevision: 1, name: 'Outra aba' },
      }),
    );

    expect(error).not.toBeNull();
    expect(invalidated(client, projectsKeys.board({}))).toBe(false);
    expect(api.projects[0]?.name).toBe('Reforma 2');
  });

  it('mudar a área refaz projetos e áreas da vida, sem tocar em notas', async () => {
    const { api, client, wrapper } = setup();
    const project = api.addProject('Reforma');
    client.setQueryData(projectsKeys.board({}), { statuses: [] });
    client.setQueryData(queryKeys.lifeAreas, { items: [] });
    client.setQueryData(notesKeys.trash, { items: [] });

    const setArea = renderHook(() => useSetProjectArea(), { wrapper });
    await act(async () => {
      await setArea.result.current.mutateAsync({ id: project.id, input: { lifeAreaId: null } });
    });

    expect(invalidated(client, projectsKeys.board({}))).toBe(true);
    expect(invalidated(client, queryKeys.lifeAreas)).toBe(true);
    expect(invalidated(client, notesKeys.trash)).toBe(false);
  });

  it('vincular a nota pela edição do projeto refaz as listas de Anotações e a página', async () => {
    const { api, client, wrapper } = setup();
    const project = await createProjectRequest({ name: 'Reforma' });
    const page = api.addPage('Diário da obra');
    client.setQueryData(['pages', 'children', null], { items: [] });
    client.setQueryData(notesKeys.page(page.id), {});
    client.setQueryData(notesKeys.pageContent(page.id), {});

    const update = renderHook(() => useUpdateProject(), { wrapper });
    await act(async () => {
      await update.result.current.mutateAsync({
        id: project.id,
        input: { baseRevision: project.revision, pageId: page.id },
      });
    });

    expect(invalidated(client, ['pages', 'children', null])).toBe(true);
    expect(invalidated(client, notesKeys.page(page.id))).toBe(true);
    expect(invalidated(client, notesKeys.pageContent(page.id))).toBe(true);
  });

  it('status novo refaz a lista de status, o quadro e a busca', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(projectsKeys.statuses(), { items: [] });
    client.setQueryData(projectsKeys.board({}), { statuses: [] });
    client.setQueryData(agendaKeys.search, { items: [] });

    const create = renderHook(() => useCreateProjectStatus(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({
        name: 'Em revisão',
        kind: 'active',
        palette: 'teal',
      });
    });

    expect(invalidated(client, projectsKeys.statuses())).toBe(true);
    expect(invalidated(client, projectsKeys.board({}))).toBe(true);
    expect(invalidated(client, agendaKeys.search)).toBe(true);
  });
});

describe('hooks de projetos: bloco de tempo', () => {
  it('criar bloco refaz projetos, agenda, metas, busca e eventos; hábitos ficam intactos', async () => {
    const { api, client, wrapper } = setup();
    const project = api.addProject('Reforma');
    const task = api.addTask('Demolir', { projectId: project.id });
    client.setQueryData(projectsKeys.detail(project.id), {});
    client.setQueryData(agendaKeys.feeds, { items: [] });
    client.setQueryData(agendaKeys.eventLists, { items: [] });
    client.setQueryData(goalsKeys.all, { items: [] });
    client.setQueryData(notesKeys.search, { items: [] });
    client.setQueryData(queryKeys.settings, {});

    const create = renderHook(() => useCreateTimeBlock(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({
        taskId: task.id,
        projectId: project.id,
        input: {
          startAt: Date.UTC(2026, 10, 19, 14, 0),
          endAt: Date.UTC(2026, 10, 19, 15, 0),
        },
      });
    });

    expect(invalidated(client, projectsKeys.detail(project.id))).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(true);
    expect(invalidated(client, agendaKeys.eventLists)).toBe(true);
    expect(invalidated(client, goalsKeys.all)).toBe(true);
    expect(invalidated(client, notesKeys.search)).toBe(true);
    expect(invalidated(client, queryKeys.settings)).toBe(false);
  });
});
