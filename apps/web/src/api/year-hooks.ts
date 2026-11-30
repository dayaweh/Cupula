import { useQuery } from '@tanstack/react-query';
import * as yearApi from './year.ts';

export const yearKeys = {
  all: ['year'] as const,
  summary: (year: number) => ['year', year] as const,
} as const;

export function useYearSummary(year: number, enabled = true) {
  return useQuery({
    queryKey: yearKeys.summary(year),
    queryFn: ({ signal }) => yearApi.getYearSummary(year, signal),
    enabled,
  });
}
