import { useQuery } from '@tanstack/react-query';
import * as homeApi from './home.ts';

export const homeKeys = {
  all: ['home'] as const,
  finance: ['home', 'finance'] as const,
  goals: ['home', 'goals'] as const,
} as const;

export function useHomeFinance(enabled = true) {
  return useQuery({
    queryKey: homeKeys.finance,
    queryFn: ({ signal }) => homeApi.getHomeFinance(signal),
    enabled,
  });
}

export function useHomeGoals(enabled = true) {
  return useQuery({
    queryKey: homeKeys.goals,
    queryFn: ({ signal }) => homeApi.getHomeGoals(signal),
    enabled,
  });
}
