import type { QuoteCreateInput, QuoteUpdateInput } from '@cupula/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as quotesApi from './quotes.ts';

export const quotesKeys = {
  all: ['quotes'] as const,
  list: ['quotes', 'list'] as const,
  today: ['quotes', 'today'] as const,
} as const;

export function useTodayQuote(enabled = true) {
  return useQuery({
    queryKey: quotesKeys.today,
    queryFn: ({ signal }) => quotesApi.getTodayQuote(signal),
    enabled,
  });
}

export function useQuotes(enabled = true) {
  return useQuery({
    queryKey: quotesKeys.list,
    queryFn: ({ signal }) => quotesApi.listQuotes(signal),
    enabled,
  });
}

export function useCreateQuote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: QuoteCreateInput) => quotesApi.createQuote(input),
    onSuccess: () => client.invalidateQueries({ queryKey: quotesKeys.all }),
  });
}

export interface UpdateQuoteVariables {
  readonly id: string;
  readonly input: QuoteUpdateInput;
}

export function useUpdateQuote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateQuoteVariables) => quotesApi.updateQuote(id, input),
    onSuccess: () => client.invalidateQueries({ queryKey: quotesKeys.all }),
  });
}

export function useDeleteQuote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => quotesApi.deleteQuote(id),
    onSuccess: () => client.invalidateQueries({ queryKey: quotesKeys.all }),
  });
}

export function useReorderQuotes() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly string[]) => quotesApi.reorderQuotes(ids),
    onSuccess: (list) => {
      client.setQueryData(quotesKeys.list, list);
      return client.invalidateQueries({ queryKey: quotesKeys.all });
    },
  });
}
