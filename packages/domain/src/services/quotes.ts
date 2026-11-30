import { createHash } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  Quote,
  QuoteCreateInput,
  QuoteList,
  QuoteOrderInput,
  QuoteUpdateInput,
} from '@cupula/contracts';
import { newId, quotes, scoped, softDelete, touch } from '@cupula/db';
import type { Quote as QuoteRow } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { assertBelowLimit } from '../registry.ts';
import { pick } from '../today/quote-of-day.ts';
import { BUILT_IN_QUOTES } from '../today/quotes.ts';
import { userTimeZone, cachedSettings } from './settings.ts';

const MISSING_MESSAGE = 'Frase não encontrada.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.quotes)} frases.`;

export interface QuotesService {
  list(ctx: Ctx): QuoteList;
  create(ctx: Ctx, input: QuoteCreateInput): Quote;
  update(ctx: Ctx, id: string, input: QuoteUpdateInput): Quote;
  remove(ctx: Ctx, id: string): void;
  reorder(ctx: Ctx, input: QuoteOrderInput): QuoteList;
  today(ctx: Ctx): Quote | null;
}

function toQuote(row: QuoteRow): Quote {
  return { id: row.id, text: row.text, author: row.author, position: row.position };
}

function builtInId(text: string): string {
  const hex = createHash('sha256').update(`cupula:frase:${text}`, 'utf8').digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function ownQuotesText(text: string): string {
  return text.trim();
}

function ownQuotesAuthor(author: string | null | undefined): string | null {
  if (author === undefined || author === null) {
    return null;
  }
  const trimmed = author.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function createQuotesService(core: Core): QuotesService {
  const { db } = core;

  function ownRow(ctx: Ctx, id: string): QuoteRow {
    const row = db
      .select()
      .from(quotes)
      .where(and(scoped(quotes, ctx.userId), eq(quotes.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return row;
  }

  function liveRows(ctx: Ctx): QuoteRow[] {
    return db
      .select()
      .from(quotes)
      .where(scoped(quotes, ctx.userId))
      .orderBy(asc(quotes.position), asc(quotes.createdAt), asc(quotes.id))
      .all();
  }

  function nextPosition(ctx: Ctx): number {
    const row = db
      .select({ value: sql<number>`coalesce(max(${quotes.position}), -1)` })
      .from(quotes)
      .where(scoped(quotes, ctx.userId))
      .get();
    return (row?.value ?? -1) + 1;
  }

  return {
    list(ctx) {
      return { items: liveRows(ctx).map(toQuote) };
    },

    create(ctx, input) {
      assertBelowLimit(db, quotes, ctx.userId, LIMITS.quotes, TOO_MANY_MESSAGE);
      const id = newId();
      const now = ctx.now();
      db.insert(quotes)
        .values({
          id,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          text: ownQuotesText(input.text),
          author: ownQuotesAuthor(input.author),
          position: nextPosition(ctx),
        })
        .run();
      return toQuote(ownRow(ctx, id));
    },

    update(ctx, id, input) {
      const row = ownRow(ctx, id);
      db.update(quotes)
        .set({
          text: input.text === undefined ? row.text : ownQuotesText(input.text),
          author: input.author === undefined ? row.author : ownQuotesAuthor(input.author),
          ...touch(ctx.now()),
        })
        .where(and(scoped(quotes, ctx.userId), eq(quotes.id, id)))
        .run();
      return toQuote(ownRow(ctx, id));
    },

    remove(ctx, id) {
      ownRow(ctx, id);
      db.update(quotes)
        .set(softDelete(ctx.now()))
        .where(and(scoped(quotes, ctx.userId), eq(quotes.id, id)))
        .run();
    },

    reorder(ctx, input) {
      const rows = liveRows(ctx);
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const id of input.ids) {
        if (!byId.has(id)) {
          throw new NotFoundError(MISSING_MESSAGE);
        }
      }
      const chosen = new Set(input.ids);
      const order = [
        ...input.ids,
        ...rows.filter((row) => !chosen.has(row.id)).map((row) => row.id),
      ];
      const now = ctx.now();
      core.transaction(() => {
        order.forEach((id, position) => {
          const row = byId.get(id);
          if (row === undefined || row.position === position) {
            return;
          }
          db.update(quotes)
            .set({ position, ...touch(now) })
            .where(and(scoped(quotes, ctx.userId), eq(quotes.id, id)))
            .run();
        });
      });
      return { items: liveRows(ctx).map(toQuote) };
    },

    today(ctx) {
      const own = liveRows(ctx).map(toQuote);
      const builtIn = cachedSettings(core, ctx.userId).quotes.builtIn
        ? BUILT_IN_QUOTES.map((quote, index) => ({
            id: builtInId(quote.text),
            text: quote.text,
            author: quote.author,
            position: own.length + index,
          }))
        : [];
      const day = formatDay(ctx.now(), userTimeZone(core.db, ctx.userId));
      return pick(ctx.userId, day, [...own, ...builtIn]);
    },
  };
}
