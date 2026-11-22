import type {
  TravelPlaceCreateInput,
  TravelPlaceTripInput,
  TravelPlaceUpdateInput,
  TravelPlaceVisitInput,
} from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import { geocodeTravelPlace, getTravelWorld } from './map.ts';
import * as travelApi from './travel.ts';
import type { TravelPlacesRequest } from './travel.ts';
import { travelKeys } from './travel-hooks.ts';

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function placeWriteKeys(): QueryKey[] {
  return [travelKeys.placesAll, travelKeys.timeline, agendaKeys.search];
}

export function travelPlaceSearchKey(term: string) {
  return ['travel', 'places', 'search', term] as const;
}

export function useTravelPlaces(query: TravelPlacesRequest = {}) {
  return useQuery({
    queryKey: travelKeys.places(query.kind ?? null),
    queryFn: ({ signal }) => travelApi.listTravelPlaces(query, signal),
  });
}

export function useTravelWishlist() {
  return useTravelPlaces({ kind: 'wish' });
}

export function useTravelVisited() {
  return useTravelPlaces({ kind: 'visited' });
}

export function useTravelTimeline() {
  return useQuery({
    queryKey: travelKeys.timeline,
    queryFn: ({ signal }) => travelApi.getTravelPlacesTimeline(signal),
  });
}

export function useTravelPlaceSearch(term: string) {
  const q = term.trim();
  return useQuery({
    queryKey: travelPlaceSearchKey(q),
    queryFn: ({ signal }) => travelApi.searchTravelPlaces(q, undefined, signal),
    enabled: q.length > 0,
  });
}

export function useTravelWorld() {
  return useQuery({
    queryKey: travelKeys.world,
    queryFn: ({ signal }) => getTravelWorld(signal),
    staleTime: Infinity,
  });
}

export function useGeocodeTravelPlace() {
  return useMutation({
    mutationFn: (term: string) => geocodeTravelPlace(term),
  });
}

export function useCreateTravelPlace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: TravelPlaceCreateInput) => travelApi.createTravelPlace(input),
    onSuccess: () => invalidate(client, placeWriteKeys()),
  });
}

export interface UpdateTravelPlaceVariables {
  readonly id: string;
  readonly input: TravelPlaceUpdateInput;
}

export function useUpdateTravelPlace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateTravelPlaceVariables) =>
      travelApi.updateTravelPlace(id, input),
    onSuccess: () => invalidate(client, placeWriteKeys()),
  });
}

export function useRemoveTravelPlace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => travelApi.removeTravelPlace(id),
    onSuccess: () => invalidate(client, placeWriteKeys()),
  });
}

export interface VisitTravelPlaceVariables {
  readonly id: string;
  readonly input: TravelPlaceVisitInput;
}

export function useVisitTravelPlace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: VisitTravelPlaceVariables) => travelApi.visitTravelPlace(id, input),
    onSuccess: () => invalidate(client, placeWriteKeys()),
  });
}

export function useWishTravelPlace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => travelApi.wishTravelPlace(id),
    onSuccess: () => invalidate(client, placeWriteKeys()),
  });
}

export interface CreateTripFromTravelPlaceVariables {
  readonly id: string;
  readonly input: TravelPlaceTripInput;
}

export function useCreateTripFromTravelPlace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: CreateTripFromTravelPlaceVariables) =>
      travelApi.createTripFromTravelPlace(id, input),
    onSuccess: (trip) => {
      client.setQueryData(travelKeys.detail(trip.id), trip);
      return invalidate(client, [
        ...placeWriteKeys(),
        travelKeys.all,
        travelKeys.overview,
        agendaKeys.feeds,
      ]);
    },
  });
}
