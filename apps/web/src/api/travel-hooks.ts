import type {
  TravelChecklistApplyInput,
  TravelChecklistCreateInput,
  TravelChecklistItemCreateInput,
  TravelChecklistItemUpdateInput,
  TravelChecklistTemplateCreateInput,
  TravelChecklistTemplateUpdateInput,
  TravelChecklistUpdateInput,
  TravelCompanionInput,
  TravelItineraryItemCreateInput,
  TravelItineraryItemUpdateInput,
  TravelItineraryMoveInput,
  TravelPhotoUpdateInput,
  TravelReservationCreateInput,
  TravelReservationPaidInput,
  TravelReservationUpdateInput,
  TravelTripAccountInput,
  TravelTripAreaInput,
  TravelTripCoverInput,
  TravelTripCreateInput,
  TravelTripGoalInput,
  TravelTripUpdateInput,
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
import { financeKeys } from './finance-hooks.ts';
import * as travelApi from './travel.ts';
import type {
  TravelExpensesRequest,
  TravelReservationsRequest,
  TravelTripsRequest,
} from './travel.ts';
import * as moneyApi from './travel-money.ts';
import type { TravelRateRequest } from './travel-money.ts';

export const TRAVEL_TRIPS_PAGE_SIZE = travelApi.TRAVEL_TRIPS_PAGE_SIZE;
export const TRAVEL_EXPENSES_PAGE_SIZE = travelApi.TRAVEL_EXPENSES_PAGE_SIZE;
export const TRAVEL_PLACE_SEARCH_LIMIT = travelApi.TRAVEL_PLACE_SEARCH_LIMIT;

export const travelKeys = {
  all: ['travel'] as const,
  list: (query: TravelTripsRequest) =>
    [
      'travel',
      'list',
      query.status ?? null,
      query.cupolaId ?? null,
      query.areaId ?? null,
      query.tagId ?? null,
      query.year ?? null,
      query.q ?? null,
      query.sort ?? null,
    ] as const,
  detail: (id: string) => ['travel', id] as const,
  impact: (id: string) => ['travel', id, 'impact'] as const,
  itinerary: (id: string) => ['travel', id, 'itinerary'] as const,
  reservations: (id: string) => ['travel', id, 'reservations'] as const,
  budget: (id: string) => ['travel', id, 'budget'] as const,
  expenses: (id: string) => ['travel', id, 'expenses'] as const,
  checklists: (id: string) => ['travel', id, 'checklists'] as const,
  companions: (id: string) => ['travel', id, 'companions'] as const,
  photos: (id: string) => ['travel', id, 'photos'] as const,
  map: (id: string) => ['travel', id, 'map'] as const,
  overview: ['travel', 'overview'] as const,
  rates: (currency: string, day?: string) => ['travel', 'rates', currency, day ?? null] as const,
  placesAll: ['travel', 'places'] as const,
  places: (kind: string | null) => ['travel', 'places', kind] as const,
  timeline: ['travel', 'timeline'] as const,
  checklistTemplates: ['travel', 'checklist-templates'] as const,
  world: ['travel', 'world'] as const,
} as const;

const FIRST_PAGE: string | undefined = undefined;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function tripWriteKeys(): QueryKey[] {
  return [travelKeys.all, agendaKeys.feeds, agendaKeys.search, travelKeys.overview];
}

function expenseWriteKeys(id: string): QueryKey[] {
  return [travelKeys.budget(id), travelKeys.detail(id), financeKeys.all];
}

function reservationWriteKeys(id: string): QueryKey[] {
  return [...tripWriteKeys(), travelKeys.detail(id), travelKeys.reservations(id)];
}

function photoWriteKeys(id: string): QueryKey[] {
  return [travelKeys.photos(id), travelKeys.detail(id)];
}

export function useTravelTrips(query: TravelTripsRequest = {}) {
  return useInfiniteQuery({
    queryKey: travelKeys.list(query),
    queryFn: ({ pageParam, signal }) =>
      travelApi.listTravelTrips(
        pageParam === undefined ? query : { ...query, cursor: pageParam },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useTravelTrip(id: string, enabled = true) {
  return useQuery({
    queryKey: travelKeys.detail(id),
    queryFn: ({ signal }) => travelApi.getTravelTrip(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelOverview(enabled = true) {
  return useQuery({
    queryKey: travelKeys.overview,
    queryFn: ({ signal }) => travelApi.getTravelOverview(signal),
    enabled,
  });
}

export function useTravelTripImpact(id: string, enabled = true) {
  return useQuery({
    queryKey: travelKeys.impact(id),
    queryFn: ({ signal }) => travelApi.getTravelTripImpact(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelItinerary(id: string, enabled = true) {
  return useQuery({
    queryKey: travelKeys.itinerary(id),
    queryFn: ({ signal }) => travelApi.getTravelItinerary(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelReservations(
  id: string,
  query: TravelReservationsRequest = {},
  enabled = true,
) {
  return useQuery({
    queryKey: [
      ...travelKeys.reservations(id),
      query.type ?? null,
      query.status ?? null,
      query.paid ?? null,
    ],
    queryFn: ({ signal }) => travelApi.listTravelReservations(id, query, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelBudget(id: string, enabled = true) {
  return useQuery({
    queryKey: travelKeys.budget(id),
    queryFn: ({ signal }) => moneyApi.getTravelBudget(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelExpenses(id: string, query: TravelExpensesRequest = {}, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...travelKeys.expenses(id), query.category ?? null],
    queryFn: ({ pageParam, signal }) =>
      moneyApi.listTravelExpenses(
        id,
        pageParam === undefined ? query : { ...query, cursor: pageParam },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: enabled && id.length > 0,
  });
}

export function useTravelChecklists(id: string, enabled = true) {
  return useQuery({
    queryKey: travelKeys.checklists(id),
    queryFn: ({ signal }) => travelApi.listTravelChecklists(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelCompanions(id: string, enabled = true) {
  return useQuery({
    queryKey: travelKeys.companions(id),
    queryFn: ({ signal }) => travelApi.listTravelCompanions(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelPhotos(id: string, enabled = true) {
  return useQuery({
    queryKey: travelKeys.photos(id),
    queryFn: ({ signal }) => travelApi.listTravelPhotos(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelMap(id: string, enabled = true) {
  return useQuery({
    queryKey: travelKeys.map(id),
    queryFn: ({ signal }) => travelApi.getTravelMap(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useTravelChecklistTemplates() {
  return useQuery({
    queryKey: travelKeys.checklistTemplates,
    queryFn: ({ signal }) => travelApi.listTravelChecklistTemplates(signal),
  });
}

export function useTravelRate(query: TravelRateRequest, enabled = true) {
  return useQuery({
    queryKey: travelKeys.rates(query.currency, query.day),
    queryFn: ({ signal }) => moneyApi.getTravelRate(query, signal),
    enabled,
  });
}

export function useTravelPersonTrips(personId: string, enabled = true) {
  return useQuery({
    queryKey: ['people', personId, 'trips'] as const,
    queryFn: ({ signal }) => travelApi.listPersonTravelTrips(personId, signal),
    enabled: enabled && personId.length > 0,
  });
}

export function useCreateTravelTrip() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: TravelTripCreateInput) => travelApi.createTravelTrip(input),
    onSuccess: (trip) => {
      client.setQueryData(travelKeys.detail(trip.id), trip);
      return invalidate(client, tripWriteKeys());
    },
  });
}

export interface UpdateTravelTripVariables {
  readonly id: string;
  readonly input: TravelTripUpdateInput;
}

export function useUpdateTravelTrip() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateTravelTripVariables) => travelApi.updateTravelTrip(id, input),
    onSuccess: (trip, variables) => {
      client.setQueryData(travelKeys.detail(variables.id), trip);
      return invalidate(client, [...tripWriteKeys(), travelKeys.itinerary(variables.id)]);
    },
  });
}

export function useDeleteTravelTrip() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => travelApi.deleteTravelTrip(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: travelKeys.detail(id) });
      return invalidate(client, tripWriteKeys());
    },
  });
}

export function useReorderTravelTrips() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly string[]) => travelApi.reorderTravelTrips(ids),
    onSuccess: () => invalidate(client, tripWriteKeys()),
  });
}

export interface SetTravelTripFieldVariables<T> {
  readonly id: string;
  readonly input: T;
}

export function useSetTravelTripCover() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SetTravelTripFieldVariables<TravelTripCoverInput>) =>
      travelApi.setTravelTripCover(id, input),
    onSuccess: (trip, variables) => {
      client.setQueryData(travelKeys.detail(variables.id), trip);
      return invalidate(client, [...tripWriteKeys(), travelKeys.photos(variables.id)]);
    },
  });
}

export function useSetTravelTripArea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SetTravelTripFieldVariables<TravelTripAreaInput>) =>
      travelApi.setTravelTripArea(id, input),
    onSuccess: (trip, variables) => {
      client.setQueryData(travelKeys.detail(variables.id), trip);
      return invalidate(client, tripWriteKeys());
    },
  });
}

export function useSetTravelTripGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SetTravelTripFieldVariables<TravelTripGoalInput>) =>
      travelApi.setTravelTripGoal(id, input),
    onSuccess: (trip, variables) => {
      client.setQueryData(travelKeys.detail(variables.id), trip);
      return invalidate(client, [...tripWriteKeys(), travelKeys.budget(variables.id)]);
    },
  });
}

export function useSetTravelTripAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SetTravelTripFieldVariables<TravelTripAccountInput>) =>
      travelApi.setTravelTripAccount(id, input),
    onSuccess: (trip, variables) => {
      client.setQueryData(travelKeys.detail(variables.id), trip);
      return invalidate(client, tripWriteKeys());
    },
  });
}

export interface CreateTravelItineraryItemVariables {
  readonly tripId: string;
  readonly input: TravelItineraryItemCreateInput;
}

export function useCreateTravelItineraryItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, input }: CreateTravelItineraryItemVariables) =>
      travelApi.createTravelItineraryItem(tripId, input),
    onSuccess: (_item, variables) =>
      invalidate(client, [
        travelKeys.itinerary(variables.tripId),
        travelKeys.detail(variables.tripId),
        travelKeys.overview,
        agendaKeys.feeds,
        agendaKeys.search,
      ]),
  });
}

export interface UpdateTravelItineraryItemVariables {
  readonly tripId: string;
  readonly itemId: string;
  readonly input: TravelItineraryItemUpdateInput;
}

export function useUpdateTravelItineraryItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, itemId, input }: UpdateTravelItineraryItemVariables) =>
      travelApi.updateTravelItineraryItem(tripId, itemId, input),
    onSuccess: (_item, variables) =>
      invalidate(client, [
        travelKeys.itinerary(variables.tripId),
        travelKeys.overview,
        agendaKeys.feeds,
      ]),
  });
}

export interface RemoveTravelItineraryItemVariables {
  readonly tripId: string;
  readonly itemId: string;
}

export function useRemoveTravelItineraryItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, itemId }: RemoveTravelItineraryItemVariables) =>
      travelApi.removeTravelItineraryItem(tripId, itemId),
    onSuccess: (_result, variables) =>
      invalidate(client, [
        travelKeys.itinerary(variables.tripId),
        travelKeys.overview,
        agendaKeys.feeds,
      ]),
  });
}

export interface MoveTravelItineraryItemVariables {
  readonly tripId: string;
  readonly itemId: string;
  readonly input: TravelItineraryMoveInput;
}

export function useMoveTravelItineraryItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, itemId, input }: MoveTravelItineraryItemVariables) =>
      travelApi.moveTravelItineraryItem(tripId, itemId, input),
    onSuccess: (itinerary, variables) => {
      client.setQueryData(travelKeys.itinerary(variables.tripId), itinerary);
      return invalidate(client, [travelKeys.overview, agendaKeys.feeds, agendaKeys.activity]);
    },
  });
}

export interface TravelItineraryItemTaskVariables {
  readonly tripId: string;
  readonly itemId: string;
}

export function useTravelItineraryItemToTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, itemId }: TravelItineraryItemTaskVariables) =>
      travelApi.travelItineraryItemToTask(tripId, itemId),
    onSuccess: () => invalidate(client, [agendaKeys.tasksAll, agendaKeys.activity]),
  });
}

export interface CreateTravelReservationVariables {
  readonly tripId: string;
  readonly input: TravelReservationCreateInput;
}

export function useCreateTravelReservation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, input }: CreateTravelReservationVariables) =>
      travelApi.createTravelReservation(tripId, input),
    onSuccess: (_reservation, variables) =>
      invalidate(client, reservationWriteKeys(variables.tripId)),
  });
}

export interface UpdateTravelReservationVariables {
  readonly tripId: string;
  readonly reservationId: string;
  readonly input: TravelReservationUpdateInput;
}

export function useUpdateTravelReservation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, reservationId, input }: UpdateTravelReservationVariables) =>
      travelApi.updateTravelReservation(tripId, reservationId, input),
    onSuccess: (_reservation, variables) =>
      invalidate(client, reservationWriteKeys(variables.tripId)),
  });
}

export interface RemoveTravelReservationVariables {
  readonly tripId: string;
  readonly reservationId: string;
}

export function useRemoveTravelReservation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, reservationId }: RemoveTravelReservationVariables) =>
      travelApi.removeTravelReservation(tripId, reservationId),
    onSuccess: (_result, variables) => invalidate(client, reservationWriteKeys(variables.tripId)),
  });
}

export interface SetTravelReservationPaidVariables {
  readonly tripId: string;
  readonly reservationId: string;
  readonly input: TravelReservationPaidInput;
}

export function useSetTravelReservationPaid() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, reservationId, input }: SetTravelReservationPaidVariables) =>
      travelApi.setTravelReservationPaid(tripId, reservationId, input),
    onSuccess: (_reservation, variables) =>
      invalidate(client, [
        ...reservationWriteKeys(variables.tripId),
        travelKeys.budget(variables.tripId),
        travelKeys.expenses(variables.tripId),
        financeKeys.all,
      ]),
  });
}

export interface UploadTravelReservationFileVariables {
  readonly tripId: string;
  readonly reservationId: string;
  readonly file: File;
}

export function useUploadTravelReservationFile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, reservationId, file }: UploadTravelReservationFileVariables) =>
      travelApi.uploadTravelReservationFile(tripId, reservationId, file),
    onSuccess: (_reservation, variables) =>
      invalidate(client, [
        travelKeys.reservations(variables.tripId),
        travelKeys.detail(variables.tripId),
      ]),
  });
}

export interface RemoveTravelReservationFileVariables {
  readonly tripId: string;
  readonly reservationId: string;
  readonly fileId: string;
}

export function useRemoveTravelReservationFile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, reservationId, fileId }: RemoveTravelReservationFileVariables) =>
      travelApi.removeTravelReservationFile(tripId, reservationId, fileId),
    onSuccess: (_reservation, variables) =>
      invalidate(client, [
        travelKeys.reservations(variables.tripId),
        travelKeys.detail(variables.tripId),
      ]),
  });
}

export interface SetTravelBudgetVariables {
  readonly tripId: string;
  readonly input: Parameters<typeof moneyApi.setTravelBudget>[1];
}

export function useSetTravelBudget() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, input }: SetTravelBudgetVariables) =>
      moneyApi.setTravelBudget(tripId, input),
    onSuccess: (budget, variables) => {
      client.setQueryData(travelKeys.budget(variables.tripId), budget);
      return invalidate(client, [travelKeys.detail(variables.tripId), agendaKeys.activity]);
    },
  });
}

export interface RefreshTravelRateVariables {
  readonly currency: TravelRateRequest['currency'];
  readonly day?: string;
}

export function useRefreshTravelRate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ currency, day }: RefreshTravelRateVariables) =>
      moneyApi.refreshTravelRate({ currency, ...(day === undefined ? {} : { day }) }),
    onSuccess: (rate) => {
      client.setQueryData(travelKeys.rates(rate.currency, rate.day), rate);
      return invalidate(client, [['travel', 'rates']]);
    },
  });
}

export interface CreateTravelExpenseVariables {
  readonly tripId: string;
  readonly input: Parameters<typeof moneyApi.createTravelExpense>[1];
}

export function useCreateTravelExpense() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, input }: CreateTravelExpenseVariables) =>
      moneyApi.createTravelExpense(tripId, input),
    onSuccess: (_expense, variables) => invalidate(client, expenseWriteKeys(variables.tripId)),
  });
}

export interface UpdateTravelExpenseVariables {
  readonly tripId: string;
  readonly expenseId: string;
  readonly input: Parameters<typeof moneyApi.updateTravelExpense>[2];
}

export function useUpdateTravelExpense() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, expenseId, input }: UpdateTravelExpenseVariables) =>
      moneyApi.updateTravelExpense(tripId, expenseId, input),
    onSuccess: (_expense, variables) => invalidate(client, expenseWriteKeys(variables.tripId)),
  });
}

export interface RemoveTravelExpenseVariables {
  readonly tripId: string;
  readonly expenseId: string;
}

export function useRemoveTravelExpense() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, expenseId }: RemoveTravelExpenseVariables) =>
      moneyApi.removeTravelExpense(tripId, expenseId),
    onSuccess: (_result, variables) => invalidate(client, expenseWriteKeys(variables.tripId)),
  });
}

export interface SetTravelExpenseRateVariables {
  readonly tripId: string;
  readonly expenseId: string;
  readonly input: Parameters<typeof moneyApi.setTravelExpenseRate>[2];
}

export function useSetTravelExpenseRate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, expenseId, input }: SetTravelExpenseRateVariables) =>
      moneyApi.setTravelExpenseRate(tripId, expenseId, input),
    onSuccess: (_expense, variables) => invalidate(client, expenseWriteKeys(variables.tripId)),
  });
}

export interface RecreateTravelExpenseTransactionVariables {
  readonly tripId: string;
  readonly expenseId: string;
}

export function useRecreateTravelExpenseTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, expenseId }: RecreateTravelExpenseTransactionVariables) =>
      moneyApi.recreateTravelExpenseTransaction(tripId, expenseId),
    onSuccess: (_expense, variables) => invalidate(client, expenseWriteKeys(variables.tripId)),
  });
}

export interface CreateTravelChecklistVariables {
  readonly tripId: string;
  readonly input: TravelChecklistCreateInput;
}

export function useCreateTravelChecklist() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, input }: CreateTravelChecklistVariables) =>
      travelApi.createTravelChecklist(tripId, input),
    onSuccess: (_checklist, variables) =>
      invalidate(client, [
        travelKeys.checklists(variables.tripId),
        travelKeys.detail(variables.tripId),
        travelKeys.overview,
      ]),
  });
}

export interface ApplyTravelChecklistTemplateVariables {
  readonly tripId: string;
  readonly input: TravelChecklistApplyInput;
}

export function useApplyTravelChecklistTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, input }: ApplyTravelChecklistTemplateVariables) =>
      travelApi.applyTravelChecklistTemplate(tripId, input),
    onSuccess: (_checklist, variables) =>
      invalidate(client, [
        travelKeys.checklists(variables.tripId),
        travelKeys.detail(variables.tripId),
        travelKeys.overview,
      ]),
  });
}

export interface UpdateTravelChecklistVariables {
  readonly tripId: string;
  readonly checklistId: string;
  readonly input: TravelChecklistUpdateInput;
}

export function useUpdateTravelChecklist() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, checklistId, input }: UpdateTravelChecklistVariables) =>
      travelApi.updateTravelChecklist(tripId, checklistId, input),
    onSuccess: (_checklist, variables) =>
      invalidate(client, [
        travelKeys.checklists(variables.tripId),
        travelKeys.detail(variables.tripId),
      ]),
  });
}

export interface RemoveTravelChecklistVariables {
  readonly tripId: string;
  readonly checklistId: string;
}

export function useRemoveTravelChecklist() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, checklistId }: RemoveTravelChecklistVariables) =>
      travelApi.removeTravelChecklist(tripId, checklistId),
    onSuccess: (_result, variables) =>
      invalidate(client, [
        travelKeys.checklists(variables.tripId),
        travelKeys.detail(variables.tripId),
        travelKeys.overview,
      ]),
  });
}

export interface AddTravelChecklistItemVariables {
  readonly tripId: string;
  readonly checklistId: string;
  readonly input: TravelChecklistItemCreateInput;
}

export function useAddTravelChecklistItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, checklistId, input }: AddTravelChecklistItemVariables) =>
      travelApi.addTravelChecklistItem(tripId, checklistId, input),
    onSuccess: (_item, variables) =>
      invalidate(client, [
        travelKeys.checklists(variables.tripId),
        travelKeys.detail(variables.tripId),
      ]),
  });
}

export interface UpdateTravelChecklistItemVariables {
  readonly tripId: string;
  readonly checklistId: string;
  readonly itemId: string;
  readonly input: TravelChecklistItemUpdateInput;
}

export function useUpdateTravelChecklistItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, checklistId, itemId, input }: UpdateTravelChecklistItemVariables) =>
      travelApi.updateTravelChecklistItem(tripId, checklistId, itemId, input),
    onSuccess: (_item, variables) =>
      invalidate(client, [
        travelKeys.checklists(variables.tripId),
        travelKeys.detail(variables.tripId),
        travelKeys.overview,
      ]),
  });
}

export interface RemoveTravelChecklistItemVariables {
  readonly tripId: string;
  readonly checklistId: string;
  readonly itemId: string;
}

export function useRemoveTravelChecklistItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, checklistId, itemId }: RemoveTravelChecklistItemVariables) =>
      travelApi.removeTravelChecklistItem(tripId, checklistId, itemId),
    onSuccess: (_result, variables) =>
      invalidate(client, [
        travelKeys.checklists(variables.tripId),
        travelKeys.detail(variables.tripId),
        travelKeys.overview,
      ]),
  });
}

export interface TravelChecklistItemTaskVariables {
  readonly tripId: string;
  readonly checklistId: string;
  readonly itemId: string;
}

export function useTravelChecklistItemToTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, checklistId, itemId }: TravelChecklistItemTaskVariables) =>
      travelApi.travelChecklistItemToTask(tripId, checklistId, itemId),
    onSuccess: (_link, variables) =>
      invalidate(client, [
        travelKeys.checklists(variables.tripId),
        agendaKeys.tasksAll,
        agendaKeys.activity,
      ]),
  });
}

export function useCreateTravelChecklistTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: TravelChecklistTemplateCreateInput) =>
      travelApi.createTravelChecklistTemplate(input),
    onSuccess: () => invalidate(client, [travelKeys.checklistTemplates]),
  });
}

export interface UpdateTravelChecklistTemplateVariables {
  readonly id: string;
  readonly input: TravelChecklistTemplateUpdateInput;
}

export function useUpdateTravelChecklistTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateTravelChecklistTemplateVariables) =>
      travelApi.updateTravelChecklistTemplate(id, input),
    onSuccess: () => invalidate(client, [travelKeys.checklistTemplates]),
  });
}

export function useRemoveTravelChecklistTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => travelApi.removeTravelChecklistTemplate(id),
    onSuccess: () => invalidate(client, [travelKeys.checklistTemplates]),
  });
}

export interface UploadTravelPhotoVariables {
  readonly tripId: string;
  readonly file: File;
}

export function useUploadTravelPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, file }: UploadTravelPhotoVariables) =>
      travelApi.uploadTravelPhoto(tripId, file),
    onSuccess: (_photo, variables) => invalidate(client, photoWriteKeys(variables.tripId)),
  });
}

export interface UpdateTravelPhotoVariables {
  readonly tripId: string;
  readonly photoId: string;
  readonly input: TravelPhotoUpdateInput;
}

export function useUpdateTravelPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, photoId, input }: UpdateTravelPhotoVariables) =>
      travelApi.updateTravelPhoto(tripId, photoId, input),
    onSuccess: (_photo, variables) => invalidate(client, photoWriteKeys(variables.tripId)),
  });
}

export interface RemoveTravelPhotoVariables {
  readonly tripId: string;
  readonly photoId: string;
}

export function useRemoveTravelPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, photoId }: RemoveTravelPhotoVariables) =>
      travelApi.removeTravelPhoto(tripId, photoId),
    onSuccess: (_result, variables) => invalidate(client, photoWriteKeys(variables.tripId)),
  });
}

export interface ReorderTravelPhotosVariables {
  readonly tripId: string;
  readonly ids: readonly string[];
}

export function useReorderTravelPhotos() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, ids }: ReorderTravelPhotosVariables) =>
      travelApi.reorderTravelPhotos(tripId, ids),
    onSuccess: (_result, variables) => invalidate(client, photoWriteKeys(variables.tripId)),
  });
}

export interface AddTravelCompanionVariables {
  readonly tripId: string;
  readonly input: TravelCompanionInput;
}

export function useAddTravelCompanion() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, input }: AddTravelCompanionVariables) =>
      travelApi.addTravelCompanion(tripId, input),
    onSuccess: (_companion, variables) =>
      invalidate(client, [
        travelKeys.companions(variables.tripId),
        travelKeys.detail(variables.tripId),
      ]),
  });
}

export interface RemoveTravelCompanionVariables {
  readonly tripId: string;
  readonly personId: string;
}

export function useRemoveTravelCompanion() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, personId }: RemoveTravelCompanionVariables) =>
      travelApi.removeTravelCompanion(tripId, personId),
    onSuccess: (_result, variables) =>
      invalidate(client, [
        travelKeys.companions(variables.tripId),
        travelKeys.detail(variables.tripId),
      ]),
  });
}
