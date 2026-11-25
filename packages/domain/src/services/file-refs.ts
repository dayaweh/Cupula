import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import {
  attachments,
  customFieldValues,
  dreamBoardItems,
  dreamBoards,
  dreams,
  noteDbRows,
  noteTemplates,
  pageContents,
  pages,
  pageVersions,
  people,
  travelPhotos,
  travelTrips,
} from '@cupula/db';
import type { CupulaDatabase } from '@cupula/db';

export function jsonMentions(column: AnySQLiteColumn, fileId: string) {
  return sql`instr(${column}, ${fileId}) > 0`;
}

export function fileHasLiveReference(db: CupulaDatabase, fileId: string): boolean {
  const total = sql<number>`count(*)`;
  const checks = [
    db
      .select({ n: total })
      .from(attachments)
      .where(and(eq(attachments.fileId, fileId), isNull(attachments.deletedAt)))
      .get(),
    db.select({ n: total }).from(pages).where(eq(pages.coverFileId, fileId)).get(),
    db
      .select({ n: total })
      .from(pageContents)
      .where(and(jsonMentions(pageContents.contentJson, fileId), isNull(pageContents.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(pageVersions)
      .where(
        and(
          or(
            jsonMentions(pageVersions.contentJson, fileId),
            jsonMentions(pageVersions.dataJson, fileId),
          ),
          isNull(pageVersions.deletedAt),
        ),
      )
      .get(),
    db
      .select({ n: total })
      .from(noteDbRows)
      .where(and(jsonMentions(noteDbRows.valuesJson, fileId), isNull(noteDbRows.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(noteTemplates)
      .where(and(jsonMentions(noteTemplates.contentJson, fileId), isNull(noteTemplates.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(customFieldValues)
      .where(
        and(jsonMentions(customFieldValues.valueJson, fileId), isNull(customFieldValues.deletedAt)),
      )
      .get(),
    db
      .select({ n: total })
      .from(people)
      .where(and(eq(people.photoFileId, fileId), isNull(people.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(travelPhotos)
      .where(and(eq(travelPhotos.fileId, fileId), isNull(travelPhotos.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(travelTrips)
      .where(and(eq(travelTrips.coverFileId, fileId), isNull(travelTrips.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(dreams)
      .where(
        and(
          or(
            eq(dreams.imageFileId, fileId),
            eq(dreams.imageThumbFileId, fileId),
            eq(dreams.realizedFileId, fileId),
            eq(dreams.realizedThumbFileId, fileId),
          ),
          isNull(dreams.deletedAt),
        ),
      )
      .get(),
    db
      .select({ n: total })
      .from(dreamBoards)
      .where(
        and(
          or(
            eq(dreamBoards.backgroundFileId, fileId),
            eq(dreamBoards.backgroundThumbFileId, fileId),
          ),
          isNull(dreamBoards.deletedAt),
        ),
      )
      .get(),
    db
      .select({ n: total })
      .from(dreamBoardItems)
      .where(
        and(
          or(eq(dreamBoardItems.imageFileId, fileId), eq(dreamBoardItems.imageThumbFileId, fileId)),
          isNull(dreamBoardItems.deletedAt),
        ),
      )
      .get(),
  ];
  return checks.some((row) => (row?.n ?? 0) > 0);
}
