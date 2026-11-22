import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { queryKeys } from './hooks.ts';
import { notesKeys } from './notes-hooks.ts';
import { createPerson } from './people.ts';
import {
  peopleKeys,
  useAddPersonDate,
  useAddPersonInteraction,
  useCreatePerson,
  useDeletePerson,
  usePeopleList,
  usePerson,
  useSetPersonCadence,
  usePersonDates,
  useUpdatePerson,
} from './people-hooks.ts';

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

describe('chaves de cache de Pessoas (5.8)', () => {
  it('usa o prefixo `people`, a lista com filtros e as chaves derivadas', () => {
    expect(peopleKeys.all).toEqual(['people']);
    expect(peopleKeys.list({ q: 'hel', circleId: 'c1' })).toEqual([
      'people',
      'list',
      'hel',
      'c1',
      null,
      null,
      null,
      null,
    ]);
    expect(peopleKeys.list({})).toEqual(['people', 'list', null, null, null, null, null, null]);
    expect(peopleKeys.detail('p1')).toEqual(['people', 'p1']);
    expect(peopleKeys.interactions('p1')).toEqual(['people', 'p1', 'interactions']);
    expect(peopleKeys.dates('p1')).toEqual(['people', 'p1', 'dates']);
    expect(peopleKeys.tasks('p1', 'open')).toEqual(['people', 'p1', 'tasks', 'open']);
    expect(peopleKeys.events('p1', { from: 1, to: 2 })).toEqual(['people', 'p1', 'events', 1, 2]);
    expect(peopleKeys.notes('p1')).toEqual(['people', 'p1', 'notes']);
    expect(peopleKeys.overview).toEqual(['people', 'overview']);
    expect(peopleKeys.toContact).toEqual(['people', 'to-contact']);
    expect(peopleKeys.birthdays(11)).toEqual(['people', 'birthdays', 11]);
    expect(peopleKeys.mentionTargets('hel')).toEqual(['people', 'mention-targets', 'hel']);
  });
});

describe('hooks de Pessoas: consultas', () => {
  it('carrega a lista e o detalhe', async () => {
    const { api, wrapper } = setup();
    const person = api.addPerson('Helena Prado', { nickname: 'Lena' });

    const list = renderHook(() => usePeopleList({ q: 'hel' }), { wrapper });
    await waitFor(() => {
      expect(list.result.current.isSuccess).toBe(true);
    });
    expect(list.result.current.data?.items.map((item) => item.name)).toEqual(['Helena Prado']);

    const detail = renderHook(() => usePerson(person.id), { wrapper });
    await waitFor(() => {
      expect(detail.result.current.isSuccess).toBe(true);
    });
    expect(detail.result.current.data?.nickname).toBe('Lena');
  });

  it('carrega as datas da pessoa', async () => {
    const { api, wrapper } = setup();
    const person = api.addPerson('Helena Prado');
    api.addPersonDate(person.id, { label: 'Casamento', month: 5, day: 3, yearly: true });

    const dates = renderHook(() => usePersonDates(person.id), { wrapper });
    await waitFor(() => {
      expect(dates.result.current.isSuccess).toBe(true);
    });
    expect(dates.result.current.data?.items.map((item) => item.label)).toEqual(['Casamento']);
  });
});

describe('hooks de Pessoas: invalidação', () => {
  it('criar pessoa semeia o detalhe e refaz pessoas, agenda, busca e Início', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(peopleKeys.list({}), { items: [] });
    client.setQueryData(peopleKeys.overview, { birthdays: [], toContact: [] });
    client.setQueryData(agendaKeys.feeds, { items: [] });
    client.setQueryData(notesKeys.search, { items: [] });
    client.setQueryData(queryKeys.settings, {});

    const create = renderHook(() => useCreatePerson(), { wrapper });
    let createdId = '';
    await act(async () => {
      const person = await create.result.current.mutateAsync({ name: 'Helena Prado' });
      createdId = person.id;
    });

    expect(client.getQueryData(peopleKeys.detail(createdId))).toBeDefined();
    expect(invalidated(client, peopleKeys.list({}))).toBe(true);
    expect(invalidated(client, peopleKeys.overview)).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(true);
    expect(invalidated(client, notesKeys.search)).toBe(true);
    expect(invalidated(client, queryKeys.settings)).toBe(false);
  });

  it('editar com revisão vencida sobe o conflito e não invalida nada', async () => {
    const { api, client, wrapper } = setup();
    const person = await createPerson({ name: 'Helena Prado' });
    api.addPerson('Tomás Alves');
    client.setQueryData(peopleKeys.list({}), { items: [] });

    const update = renderHook(() => useUpdatePerson(), { wrapper });
    const error = await failureOf(
      update.result.current.mutateAsync({
        id: person.id,
        input: { baseRevision: 99, name: 'Outra aba' },
      }),
    );

    expect(error).not.toBeNull();
    expect(invalidated(client, peopleKeys.list({}))).toBe(false);
  });

  it('interação e cadência refazem detalhe, a contatar, Início e agenda, sem mexer na lista', async () => {
    const { api, client, wrapper } = setup();
    const person = api.addPerson('Helena Prado');
    client.setQueryData(peopleKeys.detail(person.id), {});
    client.setQueryData(peopleKeys.toContact, { items: [] });
    client.setQueryData(peopleKeys.overview, { birthdays: [], toContact: [] });
    client.setQueryData(agendaKeys.feeds, { items: [] });
    client.setQueryData(peopleKeys.list({}), { items: [] });

    const addInteraction = renderHook(() => useAddPersonInteraction(), { wrapper });
    await act(async () => {
      await addInteraction.result.current.mutateAsync({
        id: person.id,
        input: { kind: 'call', occurredOn: '2026-11-10', summary: 'Ligação' },
      });
    });

    expect(invalidated(client, peopleKeys.detail(person.id))).toBe(true);
    expect(invalidated(client, peopleKeys.toContact)).toBe(true);
    expect(invalidated(client, peopleKeys.overview)).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(true);
    expect(invalidated(client, peopleKeys.list({}))).toBe(false);

    const current = api.people.find((item) => item.id === person.id);
    if (current === undefined) throw new Error('Pessoa ausente.');
    const cadence = renderHook(() => useSetPersonCadence(), { wrapper });
    await act(async () => {
      await cadence.result.current.mutateAsync({
        id: person.id,
        input: { everyDays: 30, baseRevision: current.revision },
      });
    });
    expect(invalidated(client, peopleKeys.detail(person.id))).toBe(true);
    expect(invalidated(client, peopleKeys.toContact)).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(true);
  });

  it('datas novas refazem o detalhe, as datas e a agenda', async () => {
    const { api, client, wrapper } = setup();
    const person = api.addPerson('Helena Prado');
    client.setQueryData(peopleKeys.detail(person.id), {});
    client.setQueryData(peopleKeys.dates(person.id), { items: [] });
    client.setQueryData(agendaKeys.feeds, { items: [] });

    const addDate = renderHook(() => useAddPersonDate(), { wrapper });
    await act(async () => {
      await addDate.result.current.mutateAsync({
        id: person.id,
        input: { label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true },
      });
    });

    expect(invalidated(client, peopleKeys.detail(person.id))).toBe(true);
    expect(invalidated(client, peopleKeys.dates(person.id))).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(true);
  });

  it('apagar refaz as visões sem tocar nas consultas da pessoa apagada', async () => {
    const { api, client, wrapper } = setup();
    const person = api.addPerson('Helena Prado');
    client.setQueryData(peopleKeys.detail(person.id), {});
    client.setQueryData(peopleKeys.impact(person.id), {});
    client.setQueryData(peopleKeys.tasks(person.id), { items: [] });
    client.setQueryData(peopleKeys.events(person.id, { from: 1, to: 2 }), { items: [] });
    client.setQueryData(peopleKeys.list({}), { items: [] });
    client.setQueryData(peopleKeys.toContact, { items: [] });
    client.setQueryData(peopleKeys.overview, { birthdays: [], toContact: [] });
    client.setQueryData(agendaKeys.feeds, { items: [] });
    client.setQueryData(notesKeys.search, { items: [] });

    const remove = renderHook(() => useDeletePerson(), { wrapper });
    await act(async () => {
      await remove.result.current.mutateAsync(person.id);
    });

    expect(client.getQueryData(peopleKeys.detail(person.id))).toEqual({});
    expect(invalidated(client, peopleKeys.detail(person.id))).toBeFalsy();
    expect(invalidated(client, peopleKeys.impact(person.id))).toBeFalsy();
    expect(invalidated(client, peopleKeys.tasks(person.id))).toBeFalsy();
    expect(invalidated(client, peopleKeys.events(person.id, { from: 1, to: 2 }))).toBeFalsy();
    expect(invalidated(client, peopleKeys.list({}))).toBe(true);
    expect(invalidated(client, peopleKeys.toContact)).toBe(true);
    expect(invalidated(client, peopleKeys.overview)).toBe(true);
    expect(invalidated(client, agendaKeys.feeds)).toBe(true);
    expect(invalidated(client, notesKeys.search)).toBe(true);
  });
});
