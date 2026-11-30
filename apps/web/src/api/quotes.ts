import {
  okSchema,
  quoteCreateInputSchema,
  quoteListSchema,
  quoteOrderInputSchema,
  quoteSchema,
  quoteUpdateInputSchema,
  type Quote,
  type QuoteCreateInput,
  type QuoteList,
  type QuoteOrderInput,
  type QuoteUpdateInput,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export const getTodayQuote = (signal?: AbortSignal): Promise<Quote | null> =>
  apiRequest({
    path: '/quotes/today',
    schema: quoteSchema,
    emptyAsNull: true,
    ...(signal ? { signal } : {}),
  });

export const listQuotes = (signal?: AbortSignal): Promise<QuoteList> =>
  apiRequest({
    path: '/quotes',
    schema: quoteListSchema,
    ...(signal ? { signal } : {}),
  });

export const createQuote = (input: QuoteCreateInput): Promise<Quote> =>
  apiRequest({
    method: 'POST',
    path: '/quotes',
    body: quoteCreateInputSchema.parse(input),
    schema: quoteSchema,
  });

export const updateQuote = (id: string, input: QuoteUpdateInput): Promise<Quote> =>
  apiRequest({
    method: 'PATCH',
    path: `/quotes/${encode(id)}`,
    body: quoteUpdateInputSchema.parse(input),
    schema: quoteSchema,
  });

export const deleteQuote = (id: string): Promise<{ ok: true }> =>
  apiRequest({ method: 'DELETE', path: `/quotes/${encode(id)}`, schema: okSchema });

export const reorderQuotes = (ids: readonly string[]): Promise<QuoteList> =>
  apiRequest({
    method: 'PUT',
    path: '/quotes/order',
    body: quoteOrderInputSchema.parse({ ids }),
    schema: quoteListSchema,
  });

export type { Quote, QuoteCreateInput, QuoteList, QuoteOrderInput, QuoteUpdateInput };
