import type {
  PersonCadenceInput,
  PersonCreateInput,
  PersonDateInput,
  PersonDateUpdateInput,
  PersonInteractionCreateInput,
  PersonInteractionUpdateInput,
  PersonNoteInput,
  PersonSnoozeInput,
  PersonUpdateInput,
} from '@cupula/contracts';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import { notesKeys } from './notes-hooks.ts';
import * as peopleApi from './people.ts';
import type { PeopleListRequest, PersonEventsWindow, PersonTasksRequest } from './people.ts';
import type { PeopleExportRequest } from './people.ts';

export const PEOPLE_PAGE_SIZE = peopleApi.PEOPLE_PAGE_SIZE;
export const PERSON_COLLECTION_PAGE_SIZE = peopleApi.PERSON_COLLECTION_PAGE_SIZE;

export const peopleKeys = {
  all: ['people'] as const,
  list: (query: PeopleListRequest) =>
    [
      'people',
      'list',
      query.q ?? null,
      query.circleId ?? null,
      query.tagId ?? null,
      query.areaId ?? null,
      query.cadence ?? null,
      query.sort ?? null,
    ] as const,
  detail: (id: string) => ['people', id] as const,
  impact: (id: string) => ['people', id, 'impact'] as const,
  interactions: (id: string) => ['people', id, 'interactions'] as const,
  dates: (id: string) => ['people', id, 'dates'] as const,
  tasks: (id: string, status: PersonTasksRequest['status'] = 'all') =>
    ['people', id, 'tasks', status] as const,
  events: (id: string, window: PersonEventsWindow) =>
    ['people', id, 'events', window.from, window.to] as const,
  notes: (id: string) => ['people', id, 'notes'] as const,
  overview: ['people', 'overview'] as const,
  toContact: ['people', 'to-contact'] as const,
  birthdays: (month: number) => ['people', 'birthdays', month] as const,
  mentionTargets: (term: string) => ['people', 'mention-targets', term] as const,
} as const;

const FIRST_PAGE: string | undefined = undefined;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function personWriteKeys(): QueryKey[] {
  return [peopleKeys.all, agendaKeys.feeds, notesKeys.search, peopleKeys.overview];
}

function peopleAfterDeleteKeys(): QueryKey[] {
  return [
    ['people', 'list'],
    ['people', 'birthdays'],
    ['people', 'mention-targets'],
    peopleKeys.overview,
    peopleKeys.toContact,
    agendaKeys.feeds,
    notesKeys.search,
  ];
}

function personDetailWriteKeys(id: string): QueryKey[] {
  return [peopleKeys.detail(id), peopleKeys.toContact, peopleKeys.overview, agendaKeys.feeds];
}

function personInteractionKeys(id: string): QueryKey[] {
  return [...personDetailWriteKeys(id), peopleKeys.interactions(id)];
}

export function usePeopleList(query: PeopleListRequest = {}) {
  return useQuery({
    queryKey: peopleKeys.list(query),
    queryFn: ({ signal }) => peopleApi.listPeople(query, signal),
  });
}

export function usePerson(id: string, enabled = true) {
  return useQuery({
    queryKey: peopleKeys.detail(id),
    queryFn: ({ signal }) => peopleApi.getPerson(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function usePeopleOverview(enabled = true) {
  return useQuery({
    queryKey: peopleKeys.overview,
    queryFn: ({ signal }) => peopleApi.getPeopleOverview(signal),
    enabled,
  });
}

export function useToContact(enabled = true) {
  return useQuery({
    queryKey: peopleKeys.toContact,
    queryFn: ({ signal }) => peopleApi.listToContact(signal),
    enabled,
  });
}

export function useBirthdays(month: number) {
  return useQuery({
    queryKey: peopleKeys.birthdays(month),
    queryFn: ({ signal }) => peopleApi.listBirthdays(month, signal),
    enabled: Number.isInteger(month) && month >= 1 && month <= 12,
  });
}

export function useMentionTargets(term: string) {
  const q = term.trim();
  return useQuery({
    queryKey: peopleKeys.mentionTargets(q),
    queryFn: ({ signal }) => peopleApi.listMentionTargets(q, undefined, signal),
    enabled: q.length > 0,
  });
}

export function usePersonImpact(id: string, enabled = true) {
  return useQuery({
    queryKey: peopleKeys.impact(id),
    queryFn: ({ signal }) => peopleApi.getPersonImpact(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function usePersonInteractions(id: string) {
  return useInfiniteQuery({
    queryKey: peopleKeys.interactions(id),
    queryFn: ({ pageParam, signal }) =>
      peopleApi.listPersonInteractions(
        id,
        pageParam === undefined ? {} : { cursor: pageParam },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: id.length > 0,
  });
}

export function usePersonDates(id: string) {
  return useQuery({
    queryKey: peopleKeys.dates(id),
    queryFn: ({ signal }) => peopleApi.listPersonDates(id, signal),
    enabled: id.length > 0,
  });
}

export function usePersonTasks(id: string, status: PersonTasksRequest['status'] = 'all') {
  return useInfiniteQuery({
    queryKey: peopleKeys.tasks(id, status),
    queryFn: ({ pageParam, signal }) =>
      peopleApi.listPersonTasks(
        id,
        pageParam === undefined ? { status } : { status, cursor: pageParam },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: id.length > 0,
  });
}

export function usePersonEvents(id: string, window: PersonEventsWindow, enabled = true) {
  return useQuery({
    queryKey: peopleKeys.events(id, window),
    queryFn: ({ signal }) => peopleApi.listPersonEvents(id, window, signal),
    enabled: enabled && id.length > 0 && window.to > window.from,
  });
}

export function usePersonNotes(id: string) {
  return useInfiniteQuery({
    queryKey: peopleKeys.notes(id),
    queryFn: ({ pageParam, signal }) =>
      peopleApi.listPersonNotes(id, pageParam === undefined ? {} : { cursor: pageParam }, signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: id.length > 0,
  });
}

export function useCreatePerson() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: PersonCreateInput) => peopleApi.createPerson(input),
    onSuccess: (person) => {
      client.setQueryData(peopleKeys.detail(person.id), person);
      return invalidate(client, personWriteKeys());
    },
  });
}

export interface UpdatePersonVariables {
  readonly id: string;
  readonly input: PersonUpdateInput;
}

export function useUpdatePerson() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdatePersonVariables) => peopleApi.updatePerson(id, input),
    onSuccess: (person, variables) => {
      client.setQueryData(peopleKeys.detail(variables.id), person);
      return invalidate(client, personWriteKeys());
    },
  });
}

export function useDeletePerson() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => peopleApi.deletePerson(id),
    onSuccess: () => {
      return invalidate(client, peopleAfterDeleteKeys());
    },
  });
}

export function useMarkPersonContacted() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => peopleApi.markPersonContacted(id),
    onSuccess: (person) => {
      client.setQueryData(peopleKeys.detail(person.id), person);
      return invalidate(client, [
        ...personDetailWriteKeys(person.id),
        peopleKeys.interactions(person.id),
      ]);
    },
  });
}

export interface SnoozePersonVariables {
  readonly id: string;
  readonly input: PersonSnoozeInput;
}

export function useSnoozePerson() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SnoozePersonVariables) => peopleApi.snoozePerson(id, input),
    onSuccess: (person, variables) => {
      client.setQueryData(peopleKeys.detail(variables.id), person);
      return invalidate(client, personDetailWriteKeys(variables.id));
    },
  });
}

export interface SetPersonCadenceVariables {
  readonly id: string;
  readonly input: PersonCadenceInput;
}

export function useSetPersonCadence() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SetPersonCadenceVariables) => peopleApi.setPersonCadence(id, input),
    onSuccess: (person, variables) => {
      client.setQueryData(peopleKeys.detail(variables.id), person);
      return invalidate(client, personDetailWriteKeys(variables.id));
    },
  });
}

export interface LinkPersonNoteVariables {
  readonly id: string;
  readonly input: PersonNoteInput;
}

export function useLinkPersonNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: LinkPersonNoteVariables) => peopleApi.linkPersonNote(id, input),
    onSuccess: (person, variables) => {
      client.setQueryData(peopleKeys.detail(variables.id), person);
      return invalidate(client, [
        ...personDetailWriteKeys(variables.id),
        peopleKeys.notes(variables.id),
        ['pages'],
      ]);
    },
  });
}

export interface AddPersonInteractionVariables {
  readonly id: string;
  readonly input: PersonInteractionCreateInput;
}

export function useAddPersonInteraction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AddPersonInteractionVariables) =>
      peopleApi.addPersonInteraction(id, input),
    onSuccess: (_interaction, variables) => invalidate(client, personInteractionKeys(variables.id)),
  });
}

export interface UpdatePersonInteractionVariables {
  readonly id: string;
  readonly interactionId: string;
  readonly input: PersonInteractionUpdateInput;
}

export function useUpdatePersonInteraction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, interactionId, input }: UpdatePersonInteractionVariables) =>
      peopleApi.updatePersonInteraction(id, interactionId, input),
    onSuccess: (_interaction, variables) => invalidate(client, personInteractionKeys(variables.id)),
  });
}

export interface RemovePersonInteractionVariables {
  readonly id: string;
  readonly interactionId: string;
}

export function useRemovePersonInteraction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, interactionId }: RemovePersonInteractionVariables) =>
      peopleApi.removePersonInteraction(id, interactionId),
    onSuccess: (_result, variables) => invalidate(client, personInteractionKeys(variables.id)),
  });
}

export interface AddPersonDateVariables {
  readonly id: string;
  readonly input: PersonDateInput;
}

export function useAddPersonDate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AddPersonDateVariables) => peopleApi.addPersonDate(id, input),
    onSuccess: (_date, variables) =>
      invalidate(client, [
        peopleKeys.dates(variables.id),
        peopleKeys.detail(variables.id),
        peopleKeys.overview,
        agendaKeys.feeds,
      ]),
  });
}

export interface UpdatePersonDateVariables {
  readonly id: string;
  readonly dateId: string;
  readonly input: PersonDateUpdateInput;
}

export function useUpdatePersonDate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dateId, input }: UpdatePersonDateVariables) =>
      peopleApi.updatePersonDate(id, dateId, input),
    onSuccess: (_date, variables) =>
      invalidate(client, [
        peopleKeys.dates(variables.id),
        peopleKeys.detail(variables.id),
        peopleKeys.overview,
        agendaKeys.feeds,
      ]),
  });
}

export interface RemovePersonDateVariables {
  readonly id: string;
  readonly dateId: string;
}

export function useRemovePersonDate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dateId }: RemovePersonDateVariables) =>
      peopleApi.removePersonDate(id, dateId),
    onSuccess: (_result, variables) =>
      invalidate(client, [
        peopleKeys.dates(variables.id),
        peopleKeys.detail(variables.id),
        peopleKeys.overview,
        agendaKeys.feeds,
      ]),
  });
}

export interface UploadPersonPhotoVariables {
  readonly id: string;
  readonly file: File;
  readonly baseRevision: number;
}

export function useUploadPersonPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file, baseRevision }: UploadPersonPhotoVariables) =>
      peopleApi.uploadPersonPhoto(id, file, baseRevision),
    onSuccess: (person, variables) => {
      client.setQueryData(peopleKeys.detail(variables.id), person);
      return invalidate(client, personDetailWriteKeys(variables.id));
    },
  });
}

export interface DeletePersonPhotoVariables {
  readonly id: string;
  readonly baseRevision: number;
}

export function useDeletePersonPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, baseRevision }: DeletePersonPhotoVariables) =>
      peopleApi.deletePersonPhoto(id, baseRevision),
    onSuccess: (person, variables) => {
      client.setQueryData(peopleKeys.detail(variables.id), person);
      return invalidate(client, personDetailWriteKeys(variables.id));
    },
  });
}

export function usePreviewPeopleImport() {
  return useMutation({
    mutationFn: (file: File) => peopleApi.previewPeopleImport(file),
  });
}

export function useCommitPeopleImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof peopleApi.commitPeopleImport>[0]) =>
      peopleApi.commitPeopleImport(input),
    onSuccess: () => invalidate(client, [...personWriteKeys(), peopleKeys.toContact]),
  });
}

export function useUndoPeopleImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => peopleApi.undoPeopleImport(id),
    onSuccess: () => invalidate(client, [...personWriteKeys(), peopleKeys.toContact]),
  });
}

export function useExportPeopleVCard() {
  return useMutation({
    mutationFn: (query?: PeopleExportRequest) => peopleApi.exportPeopleVCard(query ?? {}),
  });
}
